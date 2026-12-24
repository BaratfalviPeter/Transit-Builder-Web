/**
 * Transport rendering: the trucks on the roads, the "+$" of deliveries, and
 * the NETWORK VIEW — a top-down, greyed-out map where the stops are markers
 * and every line is a coloured route. Lines sharing a road run side by side
 * like on a metro map; a new line is drafted by clicking stops in order.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html, Line as DreiLine } from '@react-three/drei';
import * as THREE from 'three';
import type { MapControls as MapControlsImpl } from 'three-stdlib';
import {
  type TruckPose,
  INDUSTRY_MODEL_SCALE,
  CellType,
  isDepot,
  LOCO_LEN,
  isOilLot,
  oilCells,
  stopLabel,
  stopCenter,
  stopKind,
  laneAt,
  roundArm,
  signalsOf,
  spanUnder,
  floorOf,
  tunnelDark,
  tunnelDepth,
  isUnderpass,
  TRAILER_AXLE,
  TRUCK_HITCH,
  useTransport,
  useTransportSnapshot,
  type Item,
  type Line,
  type TerrainMap,
} from '../sim';
import { groundAtGrid } from './railGeometry';
import { DECK_LIFT, GHOST } from './Structures';
import { CELL_STYLE } from './terrainStyle';
import { TANK_COLORS, Tractor, Trailer, truckColors, type TrailerKind, type TruckColors } from './TruckModel';
import { lineCargo } from './lineCargo';
import { OIL_DRIVE_TOP } from './OilDepotModel';
import './transport.css';

/** Height (world) of the grey veil over the map. */
const VEIL_Y = 12;
/** The network is drawn this high above the ground (cells) — on the roads,
 *  like a highlight of them — and over the veil (no depth test). */
const NET_LIFT = 0.12;
/** Line width (cells, world units: it scales with the zoom like the road). */
const LINE_WIDTH = 0.38;
/** Gap between lines sharing a road (cells). */
const LINE_GAP = 0.42;

type Cell = [number, number];
/** Top of the road coat above the ground (cells): the trucks drive on it. */
const ROAD_TOP = 0.026;
/** A truck's height over the ground on an oil depot's lot (its asphalt, the model sunk into the ground). */
const OIL_SLAB = OIL_DRIVE_TOP * INDUSTRY_MODEL_SCALE;

const FLAT_TOP = CELL_STYLE[CellType.Empty].scaleY;
const GHOST_BOX = new THREE.BoxGeometry(1, 1, 1);

// ---------------------------------------------------------------- trucks

/** The trailer may swing at most this far off the tractor's heading (no jackknife). */
const MAX_SWING = 1.25;

/**
 * The trailer's heading, dragged like a real one: its axle is pulled straight
 * toward the fifth wheel (a tractrix), so in a bend it cuts inside the
 * tractor's track and swings back in line after it. Backing up (or a jump —
 * a new route, just shown) puts it back on the lane: the simulation's pose.
 */
function trailerYaw(
  drag: { current: { ax: number; az: number; hx: number; hz: number } | null },
  p: TruckPose,
  backing: boolean,
): number {
  const L = TRAILER_AXLE;
  const onLane = () => {
    drag.current = { ax: p.x - Math.cos(p.trailerYaw) * L, az: p.z + Math.sin(p.trailerYaw) * L, hx: p.x, hz: p.z };
    return p.trailerYaw;
  };
  const d = drag.current;
  if (!d || backing) return onLane();
  const mx = p.x - d.hx, mz = p.z - d.hz;
  const dx = p.x - d.ax, dz = p.z - d.az;
  // Jumped, or the hitch moves back toward the axle: off the drag.
  if (Math.hypot(mx, mz) > 0.6 || mx * dx + mz * dz < -1e-4) return onLane();
  let yaw = Math.atan2(-dz, dx);
  // Not round past the tractor (a jackknife): clamp the swing.
  let rel = yaw - p.yaw;
  rel = Math.atan2(Math.sin(rel), Math.cos(rel));
  if (Math.abs(rel) > MAX_SWING) yaw = p.yaw + Math.sign(rel) * MAX_SWING;
  else yaw = p.yaw + rel;
  d.ax = p.x - Math.cos(yaw) * L;
  d.az = p.z + Math.sin(yaw) * L;
  d.hx = p.x;
  d.hz = p.z;
  return yaw;
}

/** The trailer that carries each kind of cargo. */
const TRAILER_FOR: Record<Item, TrailerKind> = { ore: 'tipper', crushed: 'tipper', log: 'flat', plank: 'flat', oil: 'tank', fuel: 'tank', goods: 'box' };

/** What a truck carries most of (null = empty). */
function mainCargo(cargo: Partial<Record<Item, number>>): Item | null {
  let best: Item | null = null;
  for (const k of Object.keys(cargo) as Item[]) if ((cargo[k] ?? 0) > (best ? (cargo[best] ?? 0) : 0)) best = k;
  return best;
}

/** One articulated truck, placed every frame from the simulation. */
function TruckView({ id, colors, home, map, cellSize }: { id: number; colors: TruckColors; home: TrailerKind; map: TerrainMap; cellSize: number }) {
  // The trailer goes with the cargo; empty, it keeps the last one's.
  const [show, setShow] = useState<{ kind: TrailerKind | null; loaded: boolean }>({ kind: null, loaded: false });
  const sim = useTransport();
  const root = useRef<THREE.Group>(null);
  const tractor = useRef<THREE.Group>(null);
  const trailer = useRef<THREE.Group>(null);
  const ghost = useRef<THREE.Mesh>(null);
  /**
   * The trailer, dragged by the fifth wheel (not on the lane): its axle `a`
   * and the hitch `h` it was pulled from last frame. Null: start again from
   * the lane (just shown, out of a tunnel).
   */
  const drag = useRef<{ ax: number; az: number; hx: number; hz: number } | null>(null);
  const half = (map.size - 1) / 2;
  const oilLot = useMemo(() => {
    const set = new Set<number>();
    for (const st of map.stations ?? []) if (isOilLot(st)) for (const c of oilCells(st)) set.add(c.x * map.size + c.z);
    return set;
  }, [map]);
  useFrame(() => {
    const g = root.current, tr = tractor.current, tl = trailer.current;
    const t = sim.allTrucks().find((q) => q.id === id);
    if (!g || !tr || !tl || !t) return;
    const item = mainCargo(t.cargo);
    const kind = item ? TRAILER_FOR[item] : show.kind;
    if (kind !== show.kind || !!item !== show.loaded) setShow({ kind, loaded: !!item });
    const p = sim.drawPose(t);
    g.visible = !!p; // in the depot: not on the map yet
    if (!p) return;
    // Up on a bridge: the deck's height; inside a tunnel: not seen.
    const span = spanUnder(map, p.x, p.z, Math.cos(p.yaw), -Math.sin(p.yaw), 'road');
    const ghostMesh = ghost.current;
    // An underpass is an open cutting: the truck is seen, down on its floor.
    // In a hill tunnel it runs into the dark mouth: hidden only once wholly inside.
    const rx = p.x - Math.cos(p.trailerYaw) * (TRAILER_AXLE + 0.15), rz = p.z + Math.sin(p.trailerYaw) * (TRAILER_AXLE + 0.15);
    const past = (x: number, z: number) => !!span && span.kind === 'tunnel' && !isUnderpass(map, span) && tunnelDepth(span, x, z) > tunnelDark(span);
    const hidden = past(p.front[0], p.front[1]) && past(rx, rz);
    if (ghostMesh) ghostMesh.visible = past(p.x, p.z);
    if (ghostMesh?.visible) {
      // Centred a little behind the hitch (over the trailer), along the heading.
      ghostMesh.position.set(-Math.cos(p.yaw) * 0.2, 0.12, Math.sin(p.yaw) * 0.2);
      ghostMesh.rotation.set(0, p.yaw, 0);
    }
    if (span && hidden) {
      // In a tunnel: a see-through stand-in instead of the truck.
      drag.current = null;
      tr.visible = tl.visible = false;
      g.position.set((p.x - half) * cellSize, (FLAT_TOP + floorOf(map, span)) * cellSize, (p.z - half) * cellSize);
      return;
    }
    tr.visible = tl.visible = true;
    const deck = span ? (span.kind === 'bridge' ? FLAT_TOP + span.level + DECK_LIFT + 0.008 : FLAT_TOP + floorOf(map, span) + ROAD_TOP) : null;
    // On an oil depot's lot the trucks drive on its asphalt (a hair above the road's).
    const ground = (x: number, z: number) => deck ?? groundAtGrid(map, x, z) + (oilLot.has(Math.round(x) * map.size + Math.round(z)) ? OIL_SLAB : ROAD_TOP);
    const gh = ground(p.x, p.z);
    const ty = trailerYaw(drag, p, t.depot?.phase === 'back');
    const ax = p.x - Math.cos(ty) * TRAILER_AXLE, az = p.z + Math.sin(ty) * TRAILER_AXLE;
    // Both parts pivot at the fifth wheel; they pitch with the ground.
    g.position.set((p.x - half) * cellSize, gh * cellSize, (p.z - half) * cellSize);
    tr.rotation.set(0, p.yaw, Math.atan2(ground(p.front[0], p.front[1]) - gh, TRUCK_HITCH));
    tl.rotation.set(0, ty, Math.atan2(gh - ground(ax, az), TRAILER_AXLE));
  });
  return (
    <group ref={root} scale={cellSize} visible={false}>
      <Tractor ref={tractor} colors={colors} />
      <Trailer ref={trailer} colors={colors} kind={show.kind ?? home} loaded={show.loaded} />
      <mesh ref={ghost} geometry={GHOST_BOX} material={GHOST.vehicle} scale={[0.75, 0.22, 0.2]} visible={false} renderOrder={20} />
    </group>
  );
}

export function Trucks({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const sim = useTransport();
  const snap = useTransportSnapshot(); // re-render on fleet / line changes
  const colors = new Map(snap.lines.map((l) => [l.id, l.color]));
  const homes = new Map(snap.lines.map((l) => [l.id, TRAILER_FOR[lineCargo(l, map) ?? 'goods']]));
  return (
    <group>
      {sim.allTrucks().map((t) => (
        <TruckView
          key={t.id}
          id={t.id}
          colors={{ ...truckColors(t.id), stripe: colors.get(t.lineId) ?? '#888', tank: TANK_COLORS[t.id % TANK_COLORS.length] }}
          home={homes.get(t.lineId) ?? 'box'}
          map={map}
          cellSize={cellSize}
        />
      ))}
      <Payments map={map} cellSize={cellSize} />
      <FullMarks map={map} cellSize={cellSize} />
    </group>
  );
}

/** A red disc with a "!" (drawn once, shared by all the marks). */
let markMat: THREE.SpriteMaterial | null = null;
function markMaterial(): THREE.SpriteMaterial {
  if (markMat) return markMat;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.beginPath();
  g.arc(32, 32, 28, 0, Math.PI * 2);
  g.fillStyle = '#e5383b';
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = '#fff';
  g.stroke();
  g.fillStyle = '#fff';
  g.beginPath();
  g.roundRect(28, 14, 8, 22, 4);
  g.arc(32, 45, 4.6, 0, Math.PI * 2);
  g.fill();
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  markMat = new THREE.SpriteMaterial({ map, depthTest: false, depthWrite: false, toneMapped: false });
  return markMat;
}

/** At most this many marks at once. */
const MARKS = 40;

/** A "!" over every truck / train whose cargo finds no room (a full depot or industry). */
function FullMarks({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const sim = useTransport();
  const half = (map.size - 1) / 2;
  // (Larger on the network view: seen from high up.)
  const size = (useTransportSnapshot().view ? 1.3 : 0.5) * cellSize;
  const sprites = useRef<Array<THREE.Sprite | null>>([]);
  useFrame(({ clock }) => {
    let n = 0;
    const bob = Math.sin(clock.elapsedTime * 4) * 0.05;
    const put = (x: number, z: number, up: number) => {
      const s = sprites.current[n++];
      if (!s) return;
      s.visible = true;
      s.position.set((x - half) * cellSize, (groundAtGrid(map, x, z) + up + bob) * cellSize, (z - half) * cellSize);
    };
    for (const t of sim.allTrucks()) {
      const p = t.full && n < MARKS ? sim.drawPose(t) : null;
      if (p) put(p.x, p.z, 0.75);
    }
    for (const t of sim.allTrains()) {
      if (!t.full || !t.path || n >= MARKS) continue;
      const [x, z] = laneAt(t.path, sim.trainDrawS(t) - LOCO_LEN / 2);
      put(x, z, 1.05);
    }
    for (; n < MARKS; n++) {
      const s = sprites.current[n];
      if (s) s.visible = false;
    }
  });
  return (
    <group>
      {Array.from({ length: MARKS }).map((_, i) => (
        <sprite key={i} ref={(s) => (sprites.current[i] = s)} material={markMaterial()} scale={size} visible={false} renderOrder={30} />
      ))}
    </group>
  );
}

/** Floating "+$" over stops that just got a delivery. */
function Payments({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const sim = useTransport();
  const half = (map.size - 1) / 2;
  // A few pooled labels, moved imperatively (no React re-render per frame).
  const pool = 6;
  const labels = useRef<Array<HTMLDivElement | null>>([]);
  const anchors = useRef<Array<THREE.Group | null>>([]);
  useFrame(() => {
    for (let i = 0; i < pool; i++) {
      const p = sim.payments[sim.payments.length - 1 - i];
      const a = anchors.current[i];
      const el = labels.current[i];
      if (!a || !el) continue;
      if (!p) {
        el.style.opacity = '0';
        continue;
      }
      a.position.set((p.x - half) * cellSize, (1.5 + p.age * 0.8) * cellSize, (p.z - half) * cellSize);
      el.textContent = `+$${p.amount}`;
      el.style.opacity = String(Math.max(0, 1 - p.age / 3));
    }
  });
  return (
    <group>
      {Array.from({ length: pool }).map((_, i) => (
        <group key={i} ref={(g) => (anchors.current[i] = g)}>
          <Html zIndexRange={[10, 0]} center style={{ pointerEvents: 'none' }}>
            <div ref={(d) => (labels.current[i] = d)} className="pay-pop" style={{ opacity: 0 }} />
          </Html>
        </group>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- network view

/**
 * Polylines of all lines with metro-style offsets: every road segment used by
 * several lines gets them side by side, in line-id order.
 */
/** A route with the ring of the large roundabouts it goes through drawn in (it jumps from arm to arm). */
function roundTheRings(map: TerrainMap, leg: Cell[]): Cell[] {
  if (!map.rounds?.length) return leg;
  const out: Cell[] = [];
  leg.forEach((c, i) => {
    const p = leg[i - 1], a = p && roundArm(map, ...p), b = a && roundArm(map, ...c);
    if (a && b && a.r === b.r)
      for (const f of [1, 2]) {
        const t = Math.atan2(p[1] - a.r.z, p[0] - a.r.x) - (f * Math.PI) / 6;
        out.push([a.r.x + Math.cos(t) * 2, a.r.z + Math.sin(t) * 2]);
      }
    out.push(c);
  });
  return out;
}

function metroLines(lines: readonly Line[], paths: Map<number, Cell[]>): Map<number, Array<[number, number]>> {
  const key = (a: Cell, b: Cell) => (a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? `${a[0]},${a[1]}|${b[0]},${b[1]}` : `${b[0]},${b[1]}|${a[0]},${a[1]}`);
  const users = new Map<string, number[]>();
  for (const l of lines) {
    const p = paths.get(l.id) ?? [];
    for (let i = 0; i + 1 < p.length; i++) {
      const k = key(p[i], p[i + 1]);
      const u = users.get(k) ?? [];
      if (!u.includes(l.id)) u.push(l.id);
      users.set(k, u);
    }
  }
  const out = new Map<number, Array<[number, number]>>();
  for (const l of lines) {
    const p = paths.get(l.id) ?? [];
    const pts: Array<[number, number]> = [];
    for (let i = 0; i + 1 < p.length; i++) {
      const [a, b] = [p[i], p[i + 1]];
      const u = (users.get(key(a, b)) ?? [l.id]).slice().sort((x, y) => x - y);
      const off = (u.indexOf(l.id) - (u.length - 1) / 2) * LINE_GAP;
      // Perpendicular of the segment in a fixed (sorted) direction, so a line
      // keeps its side whichever way it travels.
      const [s, e] = a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? [a, b] : [b, a];
      const dx = e[0] - s[0], dz = e[1] - s[1];
      const ox = -dz * off, oz = dx * off;
      const A: [number, number] = [a[0] + ox, a[1] + oz];
      const B: [number, number] = [b[0] + ox, b[1] + oz];
      const last = pts[pts.length - 1];
      if (!last || last[0] !== A[0] || last[1] !== A[1]) pts.push(A);
      pts.push(B);
    }
    out.set(l.id, pts);
  }
  return out;
}

/** Points the camera straight down while the network view is open. */
function TopDownCamera() {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as MapControlsImpl | null;
  useEffect(() => {
    if (!controls) return;
    const pos = camera.position.clone();
    const tgt = controls.target.clone();
    const dist = Math.max(70, pos.distanceTo(tgt));
    camera.position.set(tgt.x, tgt.y + dist, tgt.z + 0.01);
    controls.update();
    return () => {
      // Back to the same spot, from the old angle.
      const d = controls.target.clone().sub(tgt);
      camera.position.copy(pos).add(d);
      controls.update();
    };
  }, [camera, controls]);
  return null;
}

export function NetworkView({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const sim = useTransport();
  const snap = useTransportSnapshot();
  const half = (map.size - 1) / 2;
  const W = (x: number) => (x - half) * cellSize;
  const stops = map.stations ?? [];
  const nameOf = (id: number) => stopLabel(map, stops.find((s) => s.id === id));

  const paths = useMemo(() => {
    const m = new Map<number, Cell[]>();
    for (const l of snap.lines) {
      if (l.kind === 'rail') continue;
      const legs = sim.linePaths(map, l);
      const all: Cell[] = [];
      for (const leg of legs) if (leg) all.push(...roundTheRings(map, leg));
      m.set(l.id, all);
    }
    return m;
  }, [snap.lines, map, sim]);
  const drawn = useMemo(() => {
    const out = metroLines(
      snap.lines.filter((l) => l.kind !== 'rail'),
      paths,
    );
    // Rail lines: along the track itself.
    for (const l of snap.lines) if (l.kind === 'rail') out.set(l.id, sim.railLinePath(map, l.stops) ?? sim.railLinePath(map, l.stops, false) ?? []);
    return out;
  }, [snap.lines, paths, sim, map]);

  const draftPts = useMemo(() => {
    const d = snap.draft;
    if (!d || d.length < 2) return null;
    if (snap.draftKind === 'rail') return sim.railLinePath(map, d, false);
    const pts: Array<[number, number]> = [];
    for (let i = 0; i + 1 < d.length; i++) {
      const r = sim.route(map, stops.find((s) => s.id === d[i]) ?? null, stops.find((s) => s.id === d[i + 1]) ?? null);
      if (r) pts.push(...roundTheRings(map, r));
    }
    return pts.length > 1 ? pts : null;
  }, [snap.draft, snap.draftKind, map, sim, stops]);

  const y = VEIL_Y;
  /** World height of the network at grid point (x, z): just above the road. */
  const netY = (x: number, z: number, dy = 0) => (groundAtGrid(map, x, z) + NET_LIFT + dy) * cellSize;
  const toV = (pts: Array<[number, number]>, dy = 0) => pts.map(([x, z]) => new THREE.Vector3(W(x), netY(x, z, dy), W(z)));

  return (
    <group>
      <TopDownCamera />
      {/* Grey veil over the whole map */}
      <mesh position={[0, y, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={5}>
        <planeGeometry args={[map.size * cellSize * 6, map.size * cellSize * 6]} />
        <meshBasicMaterial color="#2b2f36" transparent opacity={0.66} depthWrite={false} />
      </mesh>
      {/* Lines */}
      {snap.lines.map((l) => {
        const pts = drawn.get(l.id);
        if (snap.traffic || !pts || pts.length < 2) return null;
        return <DreiLine key={l.id} points={toV(pts)} color={l.color} lineWidth={LINE_WIDTH * cellSize} worldUnits depthTest={false} renderOrder={10} />;
      })}
      {draftPts && <DreiLine points={toV(draftPts, 0.02)} color="#ffffff" lineWidth={LINE_WIDTH * 0.7 * cellSize} worldUnits dashed dashSize={0.8} gapSize={0.5} depthTest={false} renderOrder={11} />}
      {/* Stops */}
      {stops.map((s) => {
        const depot = isDepot(s);
        const oil = isOilLot(s);
        const truck = stopKind(s) === 'truck' || depot || oil;
        const rail = stopKind(s) === 'rail' || depot || oil;
        // Lit: stops of the kind being drafted (else the truck ones, as before).
        const lit = snap.draft ? (snap.draftKind === 'rail' ? rail : truck) : true;
        const [cx, cz] = stopCenter(s);
        const picked = snap.draft?.includes(s.id);
        return (
          <group key={s.id} position={[W(cx), netY(cx, cz, 0.04), W(cz)]}>
            <mesh
              rotation={[-Math.PI / 2, 0, 0]}
              renderOrder={12}
              onClick={(e) => {
                e.stopPropagation();
                if (lit && snap.draft) sim.addDraftStop(s.id);
              }}
            >
              <circleGeometry args={[1.1 * cellSize, 24]} />
              <meshBasicMaterial color={picked ? '#ffffff' : depot ? '#c084fc' : oil ? '#e8762b' : truck ? '#f0a03a' : '#5b8fd6'} depthTest={false} transparent opacity={lit ? 1 : 0.35} />
            </mesh>
            <Html zIndexRange={[10, 0]} center position={[0, 0.2, -2.6 * cellSize]} style={{ pointerEvents: 'none' }}>
              <div className={'net-stop' + (lit ? '' : ' is-rail') + (picked ? ' is-picked' : '')}>
                {depot || oil ? '' : truck ? '🚚 ' : '🚉 '}
                {nameOf(s.id)}
              </div>
            </Html>
          </group>
        );
      })}
      {snap.traffic && <NetTraffic map={map} cellSize={cellSize} />}
      <NetJams map={map} cellSize={cellSize} />
      <NetTrucks map={map} cellSize={cellSize} />
      <NetTrains map={map} cellSize={cellSize} />
      <NetSignals map={map} cellSize={cellSize} />
    </group>
  );
}

/** The colour of a road with `held` of its vehicles' time spent standing: green → yellow → red. */
const FLOW: Array<[number, THREE.Color]> = [
  [0.05, new THREE.Color('#35c46a')],
  [0.18, new THREE.Color('#ffd23f')],
  [0.4, new THREE.Color('#ff3b30')],
];
function flowColor(held: number, out: THREE.Color): THREE.Color {
  if (held <= FLOW[0][0]) return out.copy(FLOW[0][1]);
  for (let i = 1; i < FLOW.length; i++) if (held <= FLOW[i][0]) return out.lerpColors(FLOW[i - 1][1], FLOW[i][1], (held - FLOW[i - 1][0]) / (FLOW[i][0] - FLOW[i - 1][0]));
  return out.copy(FLOW[FLOW.length - 1][1]);
}
const FLOW_MAX = 6000;

/** The traffic view: every cell the vehicles use, coloured by how much they stand there. */
function NetTraffic({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const sim = useTransport();
  const half = (map.size - 1) / 2;
  const ref = useRef<THREE.InstancedMesh>(null);
  const since = useRef(Infinity);
  useFrame((_, dt) => {
    const mesh = ref.current;
    since.current += dt;
    if (!mesh || since.current < 1) return;
    since.current = 0;
    const m = new THREE.Matrix4(), c = new THREE.Color();
    let n = 0;
    for (const { x, z, held } of sim.trafficCells()) {
      if (n >= FLOW_MAX) break;
      m.makeRotationX(-Math.PI / 2).setPosition((x - half) * cellSize, (groundAtGrid(map, x, z) + NET_LIFT) * cellSize, (z - half) * cellSize);
      mesh.setMatrixAt(n, m);
      mesh.setColorAt(n++, flowColor(held, c));
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, FLOW_MAX]} frustumCulled={false} renderOrder={8}>
      <planeGeometry args={[0.94 * cellSize, 0.94 * cellSize]} />
      <meshBasicMaterial depthTest={false} transparent opacity={0.92} toneMapped={false} />
    </instancedMesh>
  );
}

/** Where the traffic stands most (TransportSim.hotspots): pulsing red rings, bigger for longer jams. */
function NetJams({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const sim = useTransport();
  const half = (map.size - 1) / 2;
  const [spots, setSpots] = useState(() => sim.hotspots());
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, depthTest: false }), []);
  const since = useRef(0);
  useFrame((state, dt) => {
    since.current += dt;
    if (since.current > 1) {
      since.current = 0;
      setSpots(sim.hotspots());
    }
    mat.opacity = 0.45 + 0.3 * Math.sin(state.clock.elapsedTime * 4);
  });
  return (
    <group>
      {spots.map(({ x, z, secs }) => {
        const r = Math.min(2.4, 0.8 + secs / 60);
        return (
          <mesh key={`${x},${z}`} material={mat} position={[(x - half) * cellSize, (groundAtGrid(map, x, z) + NET_LIFT + 0.03) * cellSize, (z - half) * cellSize]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={9}>
            <ringGeometry args={[r * 0.6 * cellSize, r * cellSize, 28]} />
          </mesh>
        );
      })}
    </group>
  );
}

const SIG_RED = new THREE.Color('#ff4a3d');
const SIG_GREEN = new THREE.Color('#3ddc6a');

/** Rail signals as small red / green dots beside the track (on the side they stand). */
function NetSignals({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const sim = useTransport();
  const half = (map.size - 1) / 2;
  const sigs = signalsOf(map);
  const all = map.signals ?? [];
  const mats = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  useFrame(() => {
    if (!sigs.length) return;
    const green = sim.signalGreens(map);
    sigs.forEach((sg, k) => mats.current[k]?.color.copy(green.has(`${all.indexOf(sg)}:${sg.mode === 'fwd' ? 1 : -1}`) ? SIG_GREEN : SIG_RED));
  });
  return (
    <group>
      {sigs.map((sg, k) => {
        // On the right of the trains it governs, like the mast.
        const dx = sg.mode === 'fwd' ? sg.tx : -sg.tx, dz = sg.mode === 'fwd' ? sg.tz : -sg.tz;
        const x = sg.x - dz * 0.55, z = sg.z + dx * 0.55;
        return (
          <mesh key={k} position={[(x - half) * cellSize, (groundAtGrid(map, x, z) + NET_LIFT + 0.08) * cellSize, (z - half) * cellSize]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={14}>
            <circleGeometry args={[0.24 * cellSize, 14]} />
            <meshBasicMaterial ref={(m) => (mats.current[k] = m)} color={SIG_RED} depthTest={false} />
          </mesh>
        );
      })}
    </group>
  );
}

/** Trains as (bigger) dots on the network view. */
function NetTrains({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const sim = useTransport();
  const snap = useTransportSnapshot();
  const half = (map.size - 1) / 2;
  const refs = useRef<Map<number, THREE.Mesh>>(new Map());
  useFrame(() => {
    for (const t of sim.allTrains()) {
      const m = refs.current.get(t.id);
      if (!m) continue;
      m.visible = !!t.path;
      if (!t.path) continue;
      const [x, z] = laneAt(t.path, sim.trainDrawS(t) - t.len / 2);
      m.position.set((x - half) * cellSize, (groundAtGrid(map, x, z) + NET_LIFT + 0.07) * cellSize, (z - half) * cellSize);
    }
  });
  const colors = new Map(snap.lines.map((l) => [l.id, l.color]));
  return (
    <group>
      {sim.allTrains().map((t) => (
        <mesh
          key={t.id}
          ref={(m) => {
            if (m) refs.current.set(t.id, m);
            else refs.current.delete(t.id);
          }}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={13}
        >
          <ringGeometry args={[0.3 * cellSize, 0.62 * cellSize, 20]} />
          <meshBasicMaterial color={colors.get(t.lineId) ?? '#888'} depthTest={false} />
        </mesh>
      ))}
    </group>
  );
}

/** Trucks as dots on the network view. */
function NetTrucks({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const sim = useTransport();
  const snap = useTransportSnapshot();
  const half = (map.size - 1) / 2;
  const refs = useRef<Map<number, THREE.Mesh>>(new Map());
  useFrame(() => {
    for (const t of sim.allTrucks()) {
      const m = refs.current.get(t.id);
      const p = sim.drawPose(t);
      if (m) m.visible = !!p;
      if (!m || !p) continue;
      m.position.set((p.x - half) * cellSize, (groundAtGrid(map, p.x, p.z) + NET_LIFT + 0.06) * cellSize, (p.z - half) * cellSize);
    }
  });
  const colors = new Map(snap.lines.map((l) => [l.id, l.color]));
  return (
    <group>
      {sim.allTrucks().map((t) => (
        <mesh
          key={t.id}
          ref={(m) => {
            if (m) refs.current.set(t.id, m);
            else refs.current.delete(t.id);
          }}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={13}
        >
          <circleGeometry args={[0.32 * cellSize, 16]} />
          <meshBasicMaterial color={colors.get(t.lineId) ?? '#888'} depthTest={false} />
        </mesh>
      ))}
    </group>
  );
}
