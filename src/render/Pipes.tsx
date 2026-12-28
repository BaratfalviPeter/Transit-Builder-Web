/**
 * Oil pipelines (see sim/pipes.ts): a steel pipe with flanges, on wooden piles
 * over the water and on low concrete saddles over land. Under roads, tracks and
 * structures it dives into the ground and comes up again on the other side; at
 * the rig and the depots its end turns down too. One merged mesh, made again
 * only when the map changes. Plus the pipe tool's preview (an L from the start
 * to the cursor).
 */

import { Html } from '@react-three/drei';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CellType, hasRailAt, interiorAt, pipeCellOk, pipeCost, pipePath, structureOnGround, type TerrainMap } from '../sim';
import { groundAtGrid } from './railGeometry';
import { landOf, WATER_LEVEL } from './land/survey';
import { Kit, Parts, type Geoms, type V3 } from './modelKit';
import './stations.css';

const STEEL = '#c9cfd0', BAND = '#d98a2b', DARK = '#4a4f55', WOOD = '#7a5236', CONCRETE = '#b9b3a4';
/** The pipe's radius, and how high its middle is over the water / the ground. */
const RADIUS = 0.055, OVER_WATER = 0.2, OVER_LAND = 0.12;
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

/** Everything of the pipelines, in cells (the map's middle at 0, 0). */
function buildPipes(map: TerrainMap): Geoms | null {
  const n = map.size, cells = map.pipes ?? [];
  if (!cells.length) return null;
  const half = (n - 1) / 2, land = landOf(map), k = new Kit(), at = new Map<number, number>();
  const open = (x: number, z: number) => {
    const t = map.cells[x][z];
    return (t === CellType.Water || t === CellType.Empty || t === CellType.Hill || t === CellType.Forest) && !structureOnGround(map, x, z) && !interiorAt(map, x, z) && !hasRailAt(map, x, z);
  };
  // The middle of the pipe over every cell where it can be seen: over the highest ground of its cell.
  for (const c of cells) {
    const x = Math.floor(c / n), z = c % n;
    if (!open(x, z)) continue;
    if (map.cells[x][z] === CellType.Water) at.set(c, WATER_LEVEL + OVER_WATER);
    else {
      let top = 0;
      for (const [u, v] of [[0, 0], [0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]]) top = Math.max(top, land.top(x - half + u, z - half + v));
      at.set(c, top + OVER_LAND);
    }
  }
  const all = new Set(cells);
  const tube = (a: V3, b: V3) => {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), l = d.length();
    const m = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    m.setPosition((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    k.add(new THREE.CylinderGeometry(RADIUS, RADIUS, l, 10, 1, true), STEEL, m);
  };
  const flange = (p: V3, dir: V3, color = BAND, w = 0.05) => {
    const m = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...dir).normalize())).setPosition(...p);
    k.add(new THREE.CylinderGeometry(RADIUS * 1.4, RADIUS * 1.4, w, 10), color, m);
  };
  const knee = (p: V3) => k.add(new THREE.SphereGeometry(RADIUS * 1.12, 10, 7), STEEL, new THREE.Matrix4().makeTranslation(...p));
  for (const [c, y] of at) {
    const x = Math.floor(c / n), z = c % n, p: V3 = [x - half, y, z - half], wet = map.cells[x][z] === CellType.Water;
    let joints = 0, bend = false, first = -1;
    DIRS.forEach(([dx, dz], d) => {
      const a = x + dx, b = z + dz, q = a * n + b;
      const inside = a >= 0 && b >= 0 && a < n && b < n;
      const lot = inside && !pipeCellOk(map, a, b) && map.cells[a][b] !== CellType.CityCenter; // the rig, a depot: the pipe ends there
      if (!inside || (!all.has(q) && !lot)) return;
      const y2 = all.has(q) ? at.get(q) : undefined;
      if (all.has(q) || !DIRS.some(([ex, ez]) => (ex !== -dx || ez !== -dz) && (ex !== dx || ez !== dz) && all.has((x + ex) * n + z + ez))) {
        joints++;
        if (first < 0) first = d;
        else if ((d - first) % 2) bend = true;
      } else return;
      if (y2 !== undefined) {
        // Half of the way each: they meet at the cells' edge.
        const mid: V3 = [p[0] + dx / 2, (y + y2) / 2, p[2] + dz / 2];
        mid[1] = Math.max(mid[1], land.top(mid[0], mid[2]) + RADIUS + 0.03);
        tube(p, mid);
        if (d < 2) flange(mid, [dx, y2 - y, dz]);
        if (Math.abs(y2 - y) > 0.03) bend = true;
        return;
      }
      // Down into the ground (the water).
      const e: V3 = [p[0] + dx * 0.36, y, p[2] + dz * 0.36], foot: V3 = [e[0], (wet ? WATER_LEVEL : land.top(e[0], e[2])) - 0.12, e[2]];
      tube(p, e);
      knee(e);
      tube(e, foot);
      flange([e[0], y - RADIUS * 1.6, e[2]], [0, 1, 0], DARK, 0.03);
    });
    if (bend || joints < 2) knee(p);
    // What it stands on, across the pipe.
    const along = first >= 0 && first % 2 === 0, side = (s: number, h: number): V3 => (along ? [p[0], h, p[2] + s] : [p[0] + s, h, p[2]]);
    if (wet) {
      for (const s of [-0.12, 0.12]) k.cyl(WOOD, side(s, WATER_LEVEL - 0.5), 0.024, 0.028, 0.5 + OVER_WATER + 0.03, 6);
      k.bar(WOOD, side(-0.17, y - RADIUS - 0.02), side(0.17, y - RADIUS - 0.02), 0.045, 0.04);
    } else {
      const g = land.top(p[0], p[2]);
      k.wall(CONCRETE, p[0], g - 0.05, p[2], along ? [0.09, y - g + 0.03, 0.2] : [0.2, y - g + 0.03, 0.09]);
    }
  }
  return k.build();
}

export function Pipes({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const gl = useThree((s) => s.gl);
  const g = useMemo(() => buildPipes(map), [map]);
  useLayoutEffect(() => () => Object.values(g ?? {}).forEach((q) => q.dispose()), [g]);
  // The shadows are baked: theirs come with the next bake.
  useEffect(() => {
    gl.shadowMap.needsUpdate = true;
  }, [g, gl]);
  return g && <group scale={cellSize}><Parts g={g} /></group>;
}

/** The pipe tool's preview: the start, and an L of cells from it to the cursor. */
export function PipePreview({
  map,
  cellSize,
  start,
  end,
  money,
}: {
  map: TerrainMap;
  cellSize: number;
  start: [number, number] | null;
  end: [number, number] | null;
  money: number;
}) {
  const half = (map.size - 1) / 2;
  if (!end) return null;
  const path = start ? pipePath(start, end) : [end];
  const cost = start ? pipeCost(map, path) : 0;
  const yOf = (x: number, z: number) => (map.cells[x]?.[z] === CellType.Water ? WATER_LEVEL : groundAtGrid(map, x, z));
  const [ex, ez] = end;
  const ok = cost <= money;
  return (
    <group>
      {path.map(([x, z]) => {
        if (x < 0 || z < 0 || x >= map.size || z >= map.size) return null;
        const good = pipeCellOk(map, x, z) && ok;
        return (
          <mesh key={`${x},${z}`} position={[(x - half) * cellSize, (yOf(x, z) + 0.05) * cellSize, (z - half) * cellSize]}>
            <boxGeometry args={[cellSize * 0.4, cellSize * 0.05, cellSize * 0.4]} />
            <meshBasicMaterial color={good ? '#e8762b' : '#f87171'} transparent opacity={0.75} depthWrite={false} />
          </mesh>
        );
      })}
      {ex >= 0 && ez >= 0 && ex < map.size && ez < map.size && (
        <Html zIndexRange={[10, 0]} position={[(ex - half) * cellSize, (yOf(ex, ez) + 0.8) * cellSize, (ez - half) * cellSize]} center style={{ pointerEvents: 'none' }}>
          <div className={'station-tip' + (ok ? '' : ' is-bad')}>
            {start ? `〰️ Olajvezeték · $${cost}${ok ? '' : ' — nincs elég pénz'} · Esc: vége` : '〰️ Kattints a kezdőpontra (a fúró mellett)'}
          </div>
        </Html>
      )}
    </group>
  );
}
