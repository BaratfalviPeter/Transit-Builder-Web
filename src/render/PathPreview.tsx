/**
 * PathPreview — the translucent "hologram" of the planned road / rail route:
 * the shape it will have, laid on the terrain, with a bright centre line and a
 * beacon on its start (A) and end (B).
 *   - GREEN: the route reaches the cursor and is affordable.
 *   - RED:   blocked (only the possible part is shown) or not enough money.
 *
 * No pointer handlers and `depthWrite=false`: it never steals clicks from the
 * terrain underneath. A gentle opacity pulse makes it read as a hologram.
 */

import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import {
  interiorAt,
  interiorOf,
  levelAt,
  type GridCell,
  type HighwayPlan,
  type InterchangePlan,
  type PlannedSpan,
  type PlanStep,
  type TerrainMap,
} from '../sim';
import { landOf } from './land/survey';
import { groundAtGrid, sampleTrack, sweepBar, toGeometry } from './railGeometry';
import { buildHighwayHologram, buildRoadHologram } from './roadMesh';

export const HOLO_GREEN = '#3ccf6a';
export const HOLO_RED = '#e5483b';


export interface PathPreviewProps {
  path: PlanStep[];
  red: boolean;
  map: TerrainMap;
  cellSize: number;
  /** Rail route: draw the track-shaped hologram along this centre-line. */
  rail?: boolean;
  railPts?: number[];
  /** Bridges / underpasses the route builds. */
  spans?: ReadonlyArray<PlannedSpan>;
  /** It is a motorway: its cells etc. */
  highway?: HighwayPlan | null;
  /** Point A (always marked, even before the route has any piece). */
  start?: GridCell | null;
  /** Rail: the route branches off / merges into existing track at its start / end (a switch). */
  switchAtStart?: boolean;
  switchAtEnd?: boolean;
}

export function PathPreview(props: PathPreviewProps) {
  return props.rail ? <RailHologram {...props} /> : <RoadHologram {...props} />;
}

function holoMaterials() {
  const slab = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.38, depthWrite: false, toneMapped: false });
  const glow = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false });
  return { slab, glow };
}

/** Pulse + colour the two hologram materials. */
function useHolo(red: boolean) {
  const mats = useMemo(holoMaterials, []);
  const color = red ? HOLO_RED : HOLO_GREEN;
  mats.slab.color.set(color);
  mats.glow.color.set(color).lerp(new THREE.Color('#ffffff'), 0.35);
  useFrame(({ clock }) => {
    const k = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 4);
    mats.slab.opacity = 0.3 + 0.14 * k;
    mats.glow.opacity = 0.7 + 0.25 * k;
  });
  return mats;
}

/**
 * The drawn land may stand above the simulation's ground (craggy hills): lifts
 * a plan's points by the difference, so it never disappears into a hillside.
 */
function overLand(map: TerrainMap, g: THREE.BufferGeometry | null): THREE.BufferGeometry | null {
  if (!g) return g;
  const land = landOf(map), half = (map.size - 1) / 2, p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), over = land.top(x, z) - groundAtGrid(map, x + half, z + half);
    if (over > 0) p.setY(i, p.getY(i) + over);
  }
  return g;
}

const BEACON_GEO = new THREE.CylinderGeometry(0.16, 0.16, 1.4, 10);
/** Beacon pillars on the given cells. */
function Beacons({ cells, map, cellSize, mat }: { cells: Array<{ x: number; z: number }>; map: TerrainMap; cellSize: number; mat: THREE.Material }) {
  const half = (map.size - 1) / 2;
  return (
    <>
      {cells.map((c, i) => (
        <mesh
          key={i}
          geometry={BEACON_GEO}
          material={mat}
          position={[(c.x - half) * cellSize, (groundAtGrid(map, c.x, c.z) + 0.8) * cellSize, (c.z - half) * cellSize]}
          scale={cellSize}
          raycast={() => null}
          renderOrder={11}
        />
      ))}
    </>
  );
}

/**
 * Rail hologram: a translucent track bed + bright centre line swept along the
 * planned centre-line (same sampling/grade smoothing as the real track).
 */
/** A flat arrow (chevron + shaft), pointing +X, 1 cell long. */
export const ARROW_GEO = (() => {
  const sh = new THREE.Shape();
  sh.moveTo(0.5, 0);
  sh.lineTo(0.05, 0.3);
  sh.lineTo(0.05, 0.12);
  sh.lineTo(-0.5, 0.12);
  sh.lineTo(-0.5, -0.12);
  sh.lineTo(0.05, -0.12);
  sh.lineTo(0.05, -0.3);
  sh.closePath();
  return new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2);
})();
export const ARROW_MAT = new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.95, depthWrite: false, depthTest: false, toneMapped: false });

/**
 * Where trains can go at a switch the route makes: an arrow on the existing
 * track, pointing the way a train takes into the new branch (at the start)
 * or the way it carries on after merging (at the end). Building a loop, the
 * arrows show whether the branch faces the right way.
 */
function SwitchArrows({ railPts, map, cellSize, switchAtStart, switchAtEnd }: PathPreviewProps) {
  if (!railPts || railPts.length < 4) return null;
  const half = (map.size - 1) / 2;
  const n = railPts.length;
  const arrows: Array<{ x: number; z: number; yaw: number }> = [];
  const unit = (dx: number, dz: number) => {
    const l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  };
  if (switchAtStart) {
    const [tx, tz] = unit(railPts[2] - railPts[0], railPts[3] - railPts[1]);
    // On the old track just before the switch, pointing into it.
    arrows.push({ x: railPts[0] - tx * 0.9, z: railPts[1] - tz * 0.9, yaw: Math.atan2(-tz, tx) });
  }
  if (switchAtEnd) {
    const [tx, tz] = unit(railPts[n - 2] - railPts[n - 4], railPts[n - 1] - railPts[n - 3]);
    // On the old track just past the merge, pointing on.
    arrows.push({ x: railPts[n - 2] + tx * 0.9, z: railPts[n - 1] + tz * 0.9, yaw: Math.atan2(-tz, tx) });
  }
  return (
    <>
      {arrows.map((a, i) => (
        <mesh
          key={i}
          geometry={ARROW_GEO}
          material={ARROW_MAT}
          position={[(a.x - half) * cellSize, (groundAtGrid(map, a.x, a.z) + 0.26) * cellSize, (a.z - half) * cellSize]}
          rotation-y={a.yaw}
          scale={cellSize * 1.1}
          raycast={() => null}
          renderOrder={12}
        />
      ))}
    </>
  );
}

function RailHologram(props: PathPreviewProps) {
  const { railPts, red, map, cellSize } = props;
  const mats = useHolo(red);
  const half = (map.size - 1) / 2;
  const geo = useMemo(() => {
    const bed: number[] = [];
    const line: number[] = [];
    if (railPts && railPts.length >= 4) {
      // Coarser pitch than the real track is plenty for a smooth hologram.
      const s = sampleTrack(map, railPts, 0.25);
      const world: Array<[number, number]> = [];
      const ys: number[] = [];
      const w0 = [railPts[0], railPts[1]], w1 = [railPts[railPts.length - 2], railPts[railPts.length - 1]];
      const push = (x: number, z: number, h: number) => {
        world.push([(x - half) * cellSize, (z - half) * cellSize]);
        ys.push(h * cellSize);
      };
      push(w0[0], w0[1], s.h[0]);
      for (let i = 0; i < s.n; i++) push(s.x[i], s.z[i], s.h[i]);
      push(w1[0], w1[1], s.h[s.n - 1]);
      sweepBar(bed, world, ys, 0.34 * cellSize, 0.34 * cellSize, 0.04 * cellSize, 0.16 * cellSize);
      sweepBar(line, world, ys, 0.05 * cellSize, 0.05 * cellSize, 0.165 * cellSize, 0.18 * cellSize);
    }
    return { bed: overLand(map, toGeometry(bed)), line: overLand(map, toGeometry(line)) };
  }, [railPts, map, cellSize, half]);
  useLayoutEffect(() => () => {
    geo.bed?.dispose();
    geo.line?.dispose();
  }, [geo]);

  const ends: Array<{ x: number; z: number }> = [];
  if (railPts && railPts.length >= 4) {
    ends.push({ x: railPts[0], z: railPts[1] });
    ends.push({ x: railPts[railPts.length - 2], z: railPts[railPts.length - 1] });
  }
  return (
    <group>
      {geo.bed && <mesh geometry={geo.bed} material={mats.slab} raycast={() => null} renderOrder={10} />}
      {geo.line && <mesh geometry={geo.line} material={mats.glow} raycast={() => null} renderOrder={11} />}
      <Beacons cells={ends} map={map} cellSize={cellSize} mat={mats.glow} />
      <SwitchArrows {...props} />
    </group>
  );
}

/** Road hologram: the planned road's own shape, with a bright centre line; bridges at their deck's height. */
function RoadHologram({ path, red, map, cellSize, spans, highway }: PathPreviewProps) {
  const mats = useHolo(red);
  const geo = useMemo(() => {
    const lifted = (g: { top: THREE.BufferGeometry | null; line: THREE.BufferGeometry | null }) => ({ top: overLand(map, g.top), line: overLand(map, g.line) });
    if (highway) return lifted(buildHighwayHologram(map, cellSize, highway));
    const level = new Map<number, number>();
    for (const s of spans ?? []) for (const [x, z] of interiorOf(s)) level.set(x * map.size + z, levelAt(map, s.a));
    return lifted(buildRoadHologram(map, cellSize, path, (x, z) => level.get(x * map.size + z) ?? interiorAt(map, x, z)?.level));
  }, [path, spans, highway, map, cellSize]);
  useLayoutEffect(() => () => {
    geo.top?.dispose();
    geo.line?.dispose();
  }, [geo]);
  if (path.length === 0) return null;
  const ends = highway ? [] : path.length > 1 ? [path[0], path[path.length - 1]] : [path[0]];
  return (
    <group>
      {geo.top && <mesh geometry={geo.top} material={mats.slab} raycast={() => null} renderOrder={10} />}
      {geo.line && <mesh geometry={geo.line} material={mats.glow} raycast={() => null} renderOrder={11} />}
      <Beacons cells={ends} map={map} cellSize={cellSize} mat={mats.glow} />
    </group>
  );
}

/** The slip roads / motorway junction a click would build (or a mark on the spot where it can't). */
export function InterchangePreview({ map, cellSize, plan, label, canAfford }: { map: TerrainMap; cellSize: number; plan: InterchangePlan; label: string; canAfford: boolean }) {
  const reason = plan.problem ?? (canAfford ? null : 'Nincs elég pénz');
  const mats = useHolo(reason !== null);
  const { ways, x, z } = plan;
  const geo = useMemo(() => buildHighwayHologram(map, cellSize, { ways: ways.length ? ways : [[{ x: x - 0.4, z }, { x: x + 0.4, z }]] }), [map, cellSize, ways, x, z]);
  useLayoutEffect(() => () => {
    geo.top?.dispose();
    geo.line?.dispose();
  }, [geo]);
  const half = (map.size - 1) / 2;
  return (
    <group>
      {geo.top && <mesh geometry={geo.top} material={mats.slab} raycast={() => null} renderOrder={10} />}
      {geo.line && <mesh geometry={geo.line} material={mats.glow} raycast={() => null} renderOrder={11} />}
      <Html zIndexRange={[10, 0]} position={[(x - half) * cellSize, (groundAtGrid(map, x, z) + 0.9) * cellSize, (z - half) * cellSize]} center style={{ pointerEvents: 'none' }}>
        <div className={'station-tip' + (reason ? ' is-bad' : '')}>{reason ?? `${label} · $${plan.cost}`}</div>
      </Html>
    </group>
  );
}
