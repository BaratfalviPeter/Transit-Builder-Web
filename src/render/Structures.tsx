/**
 * Structures — bridges and tunnels (sim/structures.ts), and the placement
 * preview of the Híd / Alagút tools.
 *
 * Bridge: a concrete deck at the abutments' height from one abutment's edge
 * to the other's, a pillar under every spanned cell (down to the ground or
 * the river bed), railings; a road surface with a centre line when it
 * carries a road (a rail is drawn by Rails.tsx at the deck height).
 * Tunnel: at each end a walled cutting into the foot of the hill, then a
 * stone portal and a lined tube that fades into the dark. Underpass: an open
 * concrete trench.
 *
 * Built in world units from the cell grid ((x − half)·cellSize); one small
 * group of boxes per structure — there are only a handful.
 */

import { Html } from '@react-three/drei';
import { useMemo } from 'react';
import * as THREE from 'three';
import { axisOf, CellType, cornerHeightAt, floorOf, hasRailAt, hwAt, interiorOf, isUnderpass, RAMP_CELLS, tunnelDark, type Structure, type StructureKind, type TerrainMap } from '../sim';
import { CELL_STYLE } from './terrainStyle';
import { patchCloudShadows } from './cloudShadows';
import { Kit, Parts } from './modelKit';
import { groundAtGrid } from './railGeometry';
import { StaticBatch } from './StaticBatch';
import { WATER_LEVEL } from './land/survey';
import './stations.css';

const FLAT_TOP = CELL_STYLE[CellType.Empty].scaleY;
/** Deck top above the abutments' ground (the road / rail surface sits here). */
export const DECK_LIFT = 0.03;
const DECK_T = 0.11;

const std = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...extra });
  patchCloudShadows(m);
  return m;
};
const M = {
  concrete: std('#b9b3a6'),
  concreteDark: std('#9a9488'),
  rail: std('#5f656d', { roughness: 0.5, metalness: 0.4 }),
  asphalt: std('#565960', { roughness: 1 }),
  line: new THREE.MeshBasicMaterial({ color: '#e8e4d6' }),
  steel: std('#4f5d63', { roughness: 0.55, metalness: 0.35 }),
  // Two-sided: the ramp solids are built by hand (winding not guaranteed).
  bank: std('#9a9488', { side: THREE.DoubleSide }),
  ramp: std('#565960', { roughness: 1, side: THREE.DoubleSide }),
  lamp: new THREE.MeshBasicMaterial({ color: '#ffe3a1', toneMapped: false }),
};

/** See-through stand-in for the vehicles inside a hill tunnel (no depth test, drawn last). */
export const GHOST = {
  vehicle: new THREE.MeshBasicMaterial({ color: '#ffe08a', transparent: true, opacity: 0.7, depthTest: false, depthWrite: false }),
};
const BOX = new THREE.BoxGeometry(1, 1, 1);

/** The plan the Híd / Alagút tool shows while dragging. */
export interface StructPlan {
  kind: StructureKind;
  /** The cells the player picked; `a`, `b`: where its ends would stand (snapSpan). */
  from: [number, number];
  to: [number, number];
  a: [number, number];
  b: [number, number];
  problem: string | null;
  cost: number;
}

type V3 = [number, number, number];
function Box({ p, s, m, rotY = 0 }: { p: V3; s: V3; m: THREE.Material; rotY?: number }) {
  return <mesh geometry={BOX} material={m} position={p} scale={s} rotation-y={rotY} castShadow receiveShadow />;
}

export function Structures({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const list = map.structures ?? [];
  if (!list.length) return null;
  return (
    <group>
      {list.map((s) => (s.kind === 'bridge' ? (
        // Some thirty parts that never move: merged into a few draw calls.
        <StaticBatch key={`${s.id} ${s.carries}`}>
          <Bridge map={map} cellSize={cellSize} s={s} />
        </StaticBatch>
      ) : <Tunnel key={s.id} map={map} cellSize={cellSize} s={s} />))}
    </group>
  );
}

/** Local frame of a span: centre, length, yaw (+x of the group runs a → b). */
function frameOf(map: TerrainMap, s: Pick<Structure, 'a' | 'b'>, cellSize: number) {
  const half = (map.size - 1) / 2;
  const [dx, dz] = axisOf(s);
  const cx = (s.a[0] + s.b[0]) / 2, cz = (s.a[1] + s.b[1]) / 2;
  const len = Math.abs(s.b[0] - s.a[0]) + Math.abs(s.b[1] - s.a[1]) - 1; // spanned cells
  return { pos: [(cx - half) * cellSize, 0, (cz - half) * cellSize] as V3, len, yaw: Math.atan2(-dz, dx) };
}

/**
 * The deck's side profile (x along the span, y up), extruded across its
 * width: flat on top; underneath, an arch over each bay between the piers.
 */
function deckGeometry(len: number, top: number, bays: number, rise: number, width: number): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  const x0 = -len / 2, x1 = len / 2, under = top - DECK_T;
  sh.moveTo(x0, top);
  sh.lineTo(x1, top);
  sh.lineTo(x1, under - rise);
  const bay = len / bays;
  for (let k = bays - 1; k >= 0; k--) {
    const a = x0 + bay * (k + 1), b = x0 + bay * k;
    // From pier a back to pier b: up to the crown and down again (half an ellipse).
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      sh.lineTo(a + (b - a) * t, under - rise + Math.sin(Math.PI * t) * rise);
    }
  }
  sh.lineTo(x0, top);
  const g = new THREE.ExtrudeGeometry(sh, { depth: width, bevelEnabled: false, curveSegments: 4 });
  g.translate(0, 0, -width / 2);
  return g;
}

/**
 * The other bridge of a motorway next to `s`: the two are drawn as one wide
 * bridge. Which side it is on (1: +z of the span's frame, 0: none), and
 * whether `s` is the one to draw the low wall between them.
 */
function twinOf(map: TerrainMap, s: Structure): { side: number; wall: boolean } {
  const none = { side: 0, wall: false };
  if (s.carries !== 'road' || hwAt(map, s.a[0], s.a[1]) < 0) return none;
  const dx = Math.sign(s.b[0] - s.a[0]), dz = Math.sign(s.b[1] - s.a[1]);
  // Along the span / across it (+: right of a → b), from its first end.
  const at = ([x, z]: readonly [number, number]) => [(x - s.a[0]) * dx + (z - s.a[1]) * dz, (z - s.a[1]) * dx - (x - s.a[0]) * dz];
  const long = at(s.b)[0];
  for (const o of map.structures ?? []) {
    if (o === s || o.kind !== s.kind || o.carries !== 'road' || o.level !== s.level || hwAt(map, o.a[0], o.a[1]) < 0) continue;
    const [p, side] = at(o.a), [q, side2] = at(o.b), l = Math.abs(q - p);
    // (They needn't be equally long: where the bank runs aslant.)
    if (Math.abs(side) === 1 && side === side2 && Math.min(long, Math.max(p, q)) - Math.max(0, Math.min(p, q)) > 1) return { side, wall: long > l || (long === l && s.id < o.id) };
  }
  return none;
}

function Bridge({ map, cellSize, s }: { map: TerrainMap; cellSize: number; s: Structure }) {
  const parts = useMemo(() => {
    const { pos, len, yaw } = frameOf(map, s, cellSize);
    const top = FLAT_TOP + s.level + DECK_LIFT;
    const rail = s.carries === 'rail';
    const W = rail ? 0.78 : 1;
    const cells = interiorOf(s);
    const bottomAt = (x: number, z: number) => (map.cells[x][z] === CellType.Water ? WATER_LEVEL - 0.3 : groundAtGrid(map, x, z) - 0.05);
    // The lowest ground under the span: how deep the arches may reach.
    const low = Math.min(...cells.map(([x, z]) => bottomAt(x, z)));
    const bays = Math.max(1, Math.round(len / 2.4));
    const rise = Math.max(0, Math.min(0.22, len / bays / 4, top - DECK_T - low - 0.12));
    const deck = deckGeometry(len, top, bays, rise, W);
    // Piers between the bays, down to the ground / river bed under them.
    const piers: Array<{ t: number; g: number }> = [];
    for (let k = 1; k < bays; k++) {
      const t = -len / 2 + (len * k) / bays;
      const ci = Math.min(cells.length - 1, Math.max(0, Math.round(t + (cells.length - 1) / 2)));
      const [x, z] = cells[ci];
      // In water down to the bed.
      piers.push({ t, g: bottomAt(x, z) - (map.cells[x][z] === CellType.Water ? 0.7 : 0) });
    }
    return { twin: twinOf(map, s), pos, len, yaw, top, W, rail, deck, piers, spring: top - DECK_T - rise, ends: [s.a, s.b].map(([x, z]) => bottomAt(x, z)) };
  }, [map, s, cellSize]);
  const { twin, pos, len, yaw, top, W, rail, deck, piers, spring, ends } = parts;
  return (
    <group position={pos} rotation-y={yaw} scale={cellSize}>
      <mesh geometry={deck} material={M.concrete} castShadow receiveShadow />
      {/* piers with a cap */}
      {piers.map(({ t, g }) => {
        const h = spring - g;
        if (h <= 0.02) return null;
        return (
          <group key={t}>
            <Box p={[t, g + h / 2, 0]} s={[0.2, h, W * 0.8]} m={M.concreteDark} />
            <Box p={[t, spring - 0.02, 0]} s={[0.28, 0.05, W + 0.04]} m={M.concrete} />
          </group>
        );
      })}
      {/* bridge heads at both ends */}
      {[-1, 1].map((sd, i) => {
        const h = top - ends[i];
        return h > 0.02 ? <Box key={sd} p={[(sd * len) / 2, ends[i] + h / 2, 0]} s={[0.14, h, W + 0.12]} m={M.concreteDark} /> : null;
      })}
      {rail ? <Truss len={len} top={top} W={W} /> : <Parapets len={len} top={top} W={W} twin={twin} />}
      {/* road surface + centre dashes */}
      {s.carries === 'road' && (
        <>
          <Box p={[0, top + 0.004, twin.side * 0.04]} s={[len, 0.008, 0.84 + Math.abs(twin.side) * 0.08]} m={M.asphalt} />
          {Array.from({ length: Math.max(1, Math.floor(len / 0.26)) }, (_, k) => (
            <Box key={k} p={[-len / 2 + 0.13 + k * 0.26, top + 0.01, 0]} s={[0.14, 0.004, 0.032]} m={M.line} />
          ))}
        </>
      )}
    </group>
  );
}

/** Road bridge: low concrete parapets with a coping and small lamp posts at the ends. */
function Parapets({ len, top, W, twin }: { len: number; top: number; W: number; twin: { side: number; wall: boolean } }) {
  return (
    <group>
      {twin.wall && <Box p={[0, top + 0.03, (twin.side * W) / 2]} s={[len, 0.06, 0.052]} m={M.concrete} />}
      {[-1, 1].filter((sd) => sd !== twin.side).map((sd) => (
        <group key={sd}>
          <Box p={[0, top + 0.045, (sd * W) / 2]} s={[len, 0.09, 0.05]} m={M.concrete} />
          <Box p={[0, top + 0.095, (sd * W) / 2]} s={[len, 0.015, 0.07]} m={M.concreteDark} />
          {/* lamps at the span's ends, just outside the parapet (off the road) */}
          {[-1, 1].map((e) => (
            <group key={e} position={[(e * len) / 2 - e * 0.06, top, (sd * (W + 0.12)) / 2]}>
              <Box p={[0, 0.2, 0]} s={[0.025, 0.4, 0.025]} m={M.rail} />
              <Box p={[0, 0.41, 0]} s={[0.06, 0.04, 0.06]} m={M.lamp} />
            </group>
          ))}
        </group>
      ))}
    </group>
  );
}

/** Rail bridge: a steel through truss on each side (chords, posts, diagonals) with cross bracing on top. */
function Truss({ len, top, W }: { len: number; top: number; W: number }) {
  const H = 0.85; // tall enough for the trains (they're ~0.6 high)
  const panels = Math.max(2, Math.round(len / 0.5));
  const pw = len / panels;
  const diag = Math.hypot(pw, H);
  const ang = Math.atan2(H, pw);
  return (
    <group>
      {[-1, 1].map((sd) => {
        const z = (sd * W) / 2;
        return (
          <group key={sd}>
            <Box p={[0, top + 0.02, z]} s={[len, 0.04, 0.045]} m={M.steel} />
            <Box p={[0, top + H, z]} s={[len - pw, 0.04, 0.045]} m={M.steel} />
            {Array.from({ length: panels + 1 }, (_, k) => {
              const x = -len / 2 + k * pw;
              const inner = k > 0 && k < panels;
              return inner ? <Box key={`v${k}`} p={[x, top + H / 2, z]} s={[0.03, H, 0.035]} m={M.steel} /> : null;
            })}
            {Array.from({ length: panels }, (_, k) => {
              const x = -len / 2 + (k + 0.5) * pw;
              // Diagonals lean towards the middle of the span (a Pratt / Howe-like look).
              const a = k < panels / 2 ? ang : -ang;
              return (
                <mesh key={`d${k}`} geometry={BOX} material={M.steel} position={[x, top + H / 2, z]} rotation-z={a} scale={[diag, 0.028, 0.03]} castShadow />
              );
            })}
          </group>
        );
      })}
      {/* top cross bracing */}
      {Array.from({ length: panels - 1 }, (_, k) => (
        <Box key={k} p={[-len / 2 + (k + 1) * pw, top + H, 0]} s={[0.025, 0.025, W]} m={M.steel} />
      ))}
    </group>
  );
}

/** A solid with a flat bottom at y0 and its top corners at the given heights (x0..x1 × z0..z1). */
function wedgeGeometry(x0: number, x1: number, z0: number, z1: number, y0: number, top: [number, number, number, number]): THREE.BufferGeometry {
  // top: [x0z0, x1z0, x1z1, x0z1]
  const v = [
    [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
    [x0, top[0], z0], [x1, top[1], z0], [x1, top[2], z1], [x0, top[3], z1],
  ];
  // top (up) + four sides (outwards)
  const f = [4, 7, 6, 4, 6, 5, 0, 5, 1, 0, 4, 5, 1, 6, 2, 1, 5, 6, 2, 7, 3, 2, 6, 7, 3, 4, 0, 3, 7, 4];
  const pos: number[] = [];
  for (const i of f) pos.push(...v[i]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** The tube's opening (across, spring line, rise): a train fits (0.7 high, 0.38 wide). */
const MOUTH = { w: 0.84, spring: 0.42, rise: 0.35 };
/** Half the width of the road surface in a cutting / tunnel. */
const ROAD_HW = 0.42;
const MASONRY = { stone: ['#a39b8c', '#978f81', '#aca493', '#9c9486'], dark: '#6f6a61', cap: '#c2baa9', joint: '#857e72', soot: '#5d594f', asphalt: '#565960', gravel: '#77695a', line: '#e8e4d6', lamp: '#ffd98a' };

/** The outline of the arch at height ratio: from the right foot over the crown to the left foot (z, y). */
function archLine(w: number, spring: number, rise: number, n = 14): Array<[number, number]> {
  const out: Array<[number, number]> = [[w / 2, 0]];
  for (let i = 0; i <= n; i++) {
    const a = (Math.PI * i) / n;
    out.push([(Math.cos(a) * w) / 2, spring + Math.sin(a) * rise]);
  }
  out.push([-w / 2, 0]);
  return out;
}

/** Quads (each four corners, seen from both sides) as a geometry. */
function quads(list: V3[][]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const [a, b, c, d] of list) pos.push(...a, ...b, ...c, ...a, ...c, ...d, ...a, ...c, ...b, ...a, ...d, ...c);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * One end of a hill tunnel. Local frame: x = 0 where the span begins, +x into
 * the hill, the floor at y = 0. The first cell is an open cutting between
 * retaining walls that climb with the hillside (`hill`: the ground at its far
 * corners, z = −½ and +½; three heights: a mouth two cells wide, for both
 * directions of a motorway); at x = 1 stands the portal, and behind it the lined
 * tube fades into the dark (`dark` cells in). `covered` false: a cutting only.
 */
function tunnelEnd(k: Kit, hill: readonly number[], dark: number, covered: boolean, carries: Structure['carries']): void {
  const wide = hill.length - 1, half = wide / 2, lanes = wide > 1 ? [-0.5, 0.5] : [0];
  const { spring, rise } = MOUTH, w = MOUTH.w + wide - 1;
  // Retaining walls: courses of stone, a coping, an end post.
  for (const sd of [-1, 1] as const) {
    const h = hill[sd < 0 ? 0 : wide], z = sd * (half - 0.02);
    const N = 5;
    for (let i = 0; i < N; i++) {
      const x0 = i / N, x1 = (i + 1) / N;
      const t0 = h * x0 + 0.03, t1 = h * x1 + 0.03;
      k.add(wedgeGeometry(x0, x1, z - 0.05, z + 0.05, -0.1, [t0, t1, t1, t0]), MASONRY.stone[(i + (sd > 0 ? 1 : 0)) % 4]);
    }
    // Joints on the side one sees, only where there is wall.
    for (let y = 0.15; y < h - 0.05; y += 0.15) k.box(MASONRY.joint, [(y / h + 1) / 2, y, z - sd * 0.051], [1 - y / h, 0.012, 0.004]);
    const len = Math.hypot(1, h);
    k.box(MASONRY.cap, [0.5, h / 2 + 0.045, z], [len, 0.035, 0.135], [0, 0, Math.atan2(h, 1)]);
    k.wall(MASONRY.stone[0], 0.03, -0.05, z, [0.15, 0.2, 0.15], 0.85);
    k.box(MASONRY.cap, [0.03, 0.165, z], [0.18, 0.035, 0.18]);
  }
  // Floor: the road, or the track's bed (Rails.tsx lays the track on it); it darkens inside.
  const fade = (x: number) => (x <= 1 ? 1 : Math.max(0, 1 - (x - 1) / dark) ** 1.6);
  k.box(MASONRY.gravel, [0.5, -0.05, 0], [1, 0.1, wide - 0.04]);
  if (carries === 'road') k.box(MASONRY.asphalt, [0.5, 0.0, 0], [1, 0.026, ROAD_HW * 2 + wide - 1]);
  if (carries === 'road') for (const z of lanes) for (let x = 0.13; x < 1; x += 0.26) k.box(MASONRY.line, [x, 0.0145, z], [0.14, 0.003, 0.032]);
  // (The low wall between the two directions.)
  if (wide > 1) k.box(MASONRY.cap, [0.5, 0.04, 0], [1, 0.07, 0.052]);
  if (!covered) return;
  k.as('glow', () => {
    const STEP = 6;
    const color = carries === 'road' ? '#17191b' : '#3a332c';
    const floor: V3[][] = [];
    const tube: V3[][] = [];
    const line = archLine(w, spring, rise);
    for (let i = 0; i < STEP; i++) {
      const x0 = 1 + (dark * i) / STEP, x1 = 1 + (dark * (i + 1)) / STEP;
      floor.push([[x0, 0.008, -w / 2], [x1, 0.008, -w / 2], [x1, 0.008, w / 2], [x0, 0.008, w / 2]]);
      for (let j = 1; j < line.length; j++) {
        const [z0, y0] = line[j - 1], [z1, y1] = line[j];
        tube.push([[x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1]]);
      }
    }
    k.add(quads(floor), color, undefined, fade);
    if (wide > 1) k.box(MASONRY.soot, [1.2, 0.04, 0], [0.4, 0.07, 0.052]);
    k.add(quads(tube), MASONRY.soot, undefined, (x, y) => fade(x) * (0.55 + 0.45 * Math.min(1, y / 0.6)));
    // The dark, and a lamp or two under the crown.
    k.add(new THREE.ShapeGeometry(new THREE.Shape(line.map(([z, y]) => new THREE.Vector2(z, y)))).rotateY(-Math.PI / 2).translate(1 + dark, 0, 0), '#050506');
    k.add(new THREE.ShapeGeometry(new THREE.Shape(line.map(([z, y]) => new THREE.Vector2(z, y)))).rotateY(Math.PI / 2).translate(1 + dark, 0, 0), '#050506');
    for (let x = 1.35; x < 1 + dark - 0.1; x += 0.5) for (const z of lanes) k.box(MASONRY.lamp, [x, spring + Math.sqrt(1 - ((2 * z) / w) ** 2) * rise - 0.022, z], [0.07, 0.02, 0.05]);
  });
  // The portal: a wall as high as the ground behind it, with the arched opening.
  const F = 0.93, T = 0.13; // its face, its thickness
  const wall = new THREE.Shape();
  wall.moveTo(-half, -0.1);
  wall.lineTo(-w / 2, -0.1);
  for (const [z, y] of [...archLine(w, spring, rise)].reverse()) wall.lineTo(z, y);
  wall.lineTo(w / 2, -0.1);
  wall.lineTo(half, -0.1);
  for (let i = wide; i >= 0; i--) wall.lineTo(i - half, hill[i] + 0.05);
  // Shape x → z (across), extrusion → x (into the hill).
  const place = (g: THREE.BufferGeometry, x: number, depth: number) => g.rotateY(-Math.PI / 2).translate(x + depth, 0, 0);
  k.add(place(new THREE.ExtrudeGeometry(wall, { depth: T, bevelEnabled: false }), F, T), MASONRY.stone[1], undefined, (_x, y) => 0.8 + 0.2 * Math.min(1, Math.max(0, y) / 0.8));
  // Voussoirs round the arch, one by one, a keystone at the crown; quoins down the jambs.
  const N = wide > 1 ? 21 : 11;
  for (let i = 0; i < N; i++) {
    const a0 = (Math.PI * i) / N + 0.012, a1 = (Math.PI * (i + 1)) / N - 0.012, key = i === (N - 1) / 2;
    const out = key ? 0.115 : 0.075;
    const at = (a: number, o: number): THREE.Vector2 => new THREE.Vector2(Math.cos(a) * (w / 2 + o * 0.75), spring + Math.sin(a) * (rise + o));
    const sh = new THREE.Shape([at(a0, -0.004), at(a0, out), at(a1, out), at(a1, -0.004)]);
    const d = key ? 0.05 : 0.03;
    k.add(place(new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false }), F - d, d), key ? MASONRY.cap : i % 2 ? MASONRY.dark : '#7c766b');
  }
  for (const sd of [-1, 1]) for (let j = 0; j < 4; j++) k.box(j % 2 ? MASONRY.dark : '#7c766b', [F - 0.012, 0.0525 + j * 0.105, sd * (w / 2 + 0.028)], [0.036, 0.098, 0.064]);
  // The coping along its top.
  for (let i = 0; i < wide; i++) {
    const hl = hill[i], hr = hill[i + 1], z = i + 0.5 - half, slope = Math.atan2(hr - hl, 1), long = Math.hypot(1, hr - hl);
    k.box(MASONRY.cap, [F + T / 2 - 0.02, (hl + hr) / 2 + 0.075, z], [T + 0.09, 0.055, long + 0.1], [-slope, 0, 0]);
    k.box(MASONRY.dark, [F + T / 2 - 0.02, (hl + hr) / 2 + 0.036, z], [T + 0.05, 0.03, long + 0.06], [-slope, 0, 0]);
  }
}

function Tunnel({ map, cellSize, s }: { map: TerrainMap; cellSize: number; s: Structure }) {
  if (isUnderpass(map, s)) return <Underpass map={map} cellSize={cellSize} s={s} />;
  return <HillTunnel map={map} cellSize={cellSize} s={s} />;
}

/** Whether another road tunnel (a motorway's other direction) has its mouth on a cell, going the same way (ix, iz) into the hill. */
function mouthBeside(map: TerrainMap, s: Structure, x: number, z: number, ix: number, iz: number): boolean {
  if (s.carries !== 'road') return false;
  const long = (o: Structure) => interiorOf(o).length > 2;
  return (map.structures ?? []).some((o) => {
    if (o === s || o.kind !== 'tunnel' || o.carries !== 'road' || o.level !== s.level || long(o) !== long(s)) return false;
    return [[o.a, o.b], [o.b, o.a]].some(([p, q]) => p[0] === x && p[1] === z && Math.sign(q[0] - p[0]) === ix && Math.sign(q[1] - p[1]) === iz);
  });
}

/** A tunnel through a hill: two ends (see `tunnelEnd`), facing each other. */
function HillTunnel({ map, cellSize, s }: { map: TerrainMap; cellSize: number; s: Structure }) {
  const { pos, len, yaw } = frameOf(map, s, cellSize);
  const [dx, dz] = axisOf(s);
  // The ground at the far corners of each cutting (above the floor), left / right of the way in.
  // Beside the motorway's other direction the two mouths are ONE wide portal: this one draws both, or neither (null).
  const corners = ([s.a, s.b] as const).map(([x, z], i) => {
    const e = i ? -1 : 1, ix = dx * e, iz = dz * e;
    const at = (sd: number) => cornerHeightAt(map, x + 1.5 * ix - iz * sd * 0.5 + 0.5, z + 1.5 * iz + ix * sd * 0.5 + 0.5) - s.level;
    // (More than two in a row: in pairs.)
    let before = 0;
    while (mouthBeside(map, s, x + iz * (before + 1), z - ix * (before + 1), ix, iz)) before++;
    if (before % 2) return null;
    return mouthBeside(map, s, x - iz, z + ix, ix, iz) ? [at(-1), at(1), at(3)] : [at(-1), at(1)];
  });
  const key = JSON.stringify(corners);
  const parts = useMemo(
    () =>
      corners.map((hill) => {
        if (!hill) return null;
        const k = new Kit();
        tunnelEnd(k, hill, tunnelDark(s), len > 2, s.carries);
        return k.build();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, len, s],
  );
  return (
    <group position={pos} rotation-y={yaw} scale={cellSize}>
      {parts.map((g, i) => {
        const aside = (corners[i]?.length ?? 2) > 2 ? 0.5 : 0;
        return (
          g && (
            <group key={i} position={[((i ? 1 : -1) * len) / 2, FLAT_TOP + s.level, i ? -aside : aside]} rotation-y={i ? Math.PI : 0}>
              <Parts g={g} />
            </group>
          )
        );
      })}
    </group>
  );
}

const SLAB_T = 0.12;
const WALL_T = 0.1;
const COPING = 0.05;

/**
 * An underpass: an open trench cut into the ground (TerrainSurface leaves a
 * hole) — a two-cell ramp down at either end, a flat floor along the span,
 * concrete retaining walls all along, and a concrete slab under each crossing
 * road / rail (which stays at ground level). Local frame: x along the span
 * (portals at ±len/2), the floor at y = 0.
 */
function Underpass({ map, cellSize, s }: { map: TerrainMap; cellSize: number; s: Structure }) {
  const { pos, len, yaw } = frameOf(map, s, cellSize);
  const floor = FLAT_TOP + floorOf(map, s);
  const d = s.level - floorOf(map, s); // depth
  const road = s.carries === 'road';
  const geo = useMemo(() => {
    const L = len / 2, R = RAMP_CELLS;
    const slab = interiorOf(s).map(([x, z]) => map.cells[x][z] === CellType.Road || map.cells[x][z] === CellType.Rail || hasRailAt(map, x, z));
    const parts: { g: THREE.BufferGeometry; m: THREE.Material; shadow?: boolean }[] = [];
    const flat4 = (h: number): [number, number, number, number] => [h, h, h, h];
    // Floor along the span, ramps at both ends (top: [x0z0, x1z0, x1z1, x0z1]).
    parts.push({ g: wedgeGeometry(-L, L, -0.5, 0.5, -1.2, flat4(0)), m: M.bank });
    parts.push({ g: wedgeGeometry(-L - R, -L, -0.5, 0.5, -1.2, [d, 0, 0, d]), m: M.bank });
    parts.push({ g: wedgeGeometry(L, L + R, -0.5, 0.5, -1.2, [0, d, d, 0]), m: M.bank });
    if (road) {
      const a = 0.012, w = 0.42;
      parts.push({ g: wedgeGeometry(-L, L, -w, w, -0.02, flat4(a)), m: M.ramp });
      parts.push({ g: wedgeGeometry(-L - R, -L, -w, w, -0.02, [d + a, a, a, d + a]), m: M.ramp });
      parts.push({ g: wedgeGeometry(L, L + R, -w, w, -0.02, [a, d + a, d + a, a]), m: M.ramp });
      // The centre line goes on down and through.
      const at = (x: number) => a + 0.003 + (Math.max(0, Math.abs(x) - L) * d) / R;
      for (let x = -L - R + 0.06; x + 0.14 < L + R; x += 0.26) {
        const x1 = x + 0.14;
        parts.push({ g: wedgeGeometry(x, x1, -0.016, 0.016, -0.01, [at(x), at(x1), at(x1), at(x)]), m: M.line });
      }
    }
    // Retaining walls: along the ramps and the open cells, a coping just above
    // the ground; under a slab only up to its underside.
    for (const sd of [-1, 1]) {
      const z0 = sd * 0.5 - WALL_T / 2, z1 = sd * 0.5 + WALL_T / 2;
      const wall = (x0: number, x1: number, h: number) => parts.push({ g: wedgeGeometry(x0, x1, z0, z1, -0.1, flat4(h)), m: M.concrete, shadow: true });
      wall(-L - R, -L, d + COPING);
      wall(L, L + R, d + COPING);
      slab.forEach((on, i) => wall(-L + i, -L + i + 1, on ? d - SLAB_T : d + COPING));
    }
    // Slabs under what crosses, with an edge beam over the open trench.
    slab.forEach((on, i) => {
      if (!on) return;
      const x0 = -L + i, x1 = x0 + 1;
      parts.push({ g: wedgeGeometry(x0, x1, -0.5 - WALL_T, 0.5 + WALL_T, d - SLAB_T, flat4(d - 0.004)), m: M.concrete, shadow: true });
      for (const [e, open] of [[x0, i === 0 || !slab[i - 1]], [x1, i === slab.length - 1 || !slab[i + 1]]] as const) {
        if (!open) continue;
        const o = e === x0 ? 0 : -0.06;
        parts.push({ g: wedgeGeometry(e + o, e + o + 0.06, -0.5 - WALL_T, 0.5 + WALL_T, d - SLAB_T - 0.05, flat4(d + 0.07)), m: M.concrete, shadow: true });
      }
    });
    return parts;
  }, [map, s, len, d, road]);
  return (
    <group position={pos} rotation-y={yaw} scale={cellSize}>
      <group position={[0, floor, 0]}>
        {geo.map((p, i) => (
          <mesh key={i} geometry={p.g} material={p.m} castShadow={p.shadow} receiveShadow />
        ))}
      </group>
    </group>
  );
}

/** The Híd / Alagút tool's plan: the cells it spans (green / red) and a label. */
export function StructurePreview({ map, cellSize, plan, canAfford }: { map: TerrainMap; cellSize: number; plan: StructPlan; canAfford: boolean }) {
  const half = (map.size - 1) / 2;
  const ok = !plan.problem && canAfford;
  const color = ok ? '#46d36a' : '#e5484d';
  const span = interiorOf({ a: plan.a, b: plan.b });
  const ends = plan.a[0] === plan.b[0] && plan.a[1] === plan.b[1] ? [plan.a] : [plan.a, plan.b];
  const y = (x: number, z: number) => (groundAtGrid(map, x, z) + 0.06) * cellSize;
  const mid: V3 = [((plan.a[0] + plan.b[0]) / 2 - half) * cellSize, y(plan.a[0], plan.a[1]) + 1.2 * cellSize, ((plan.a[1] + plan.b[1]) / 2 - half) * cellSize];
  const icon = plan.kind === 'bridge' ? '🌉 Híd' : '🚇 Alagút';
  return (
    <group>
      {span.map(([x, z]) => (
        <mesh key={`${x},${z}`} position={[(x - half) * cellSize, y(x, z), (z - half) * cellSize]} rotation-x={-Math.PI / 2} renderOrder={12}>
          <planeGeometry args={[cellSize * 0.92, cellSize * 0.92]} />
          <meshBasicMaterial color={color} transparent opacity={0.45} depthTest={false} />
        </mesh>
      ))}
      {ends.map(([x, z]) => (
        <mesh key={`e${x},${z}`} position={[(x - half) * cellSize, y(x, z), (z - half) * cellSize]} rotation-x={-Math.PI / 2} renderOrder={12}>
          <ringGeometry args={[cellSize * 0.28, cellSize * 0.42, 24]} />
          <meshBasicMaterial color={color} transparent opacity={0.85} depthTest={false} />
        </mesh>
      ))}
      <Html zIndexRange={[10, 0]} position={mid} center style={{ pointerEvents: 'none' }}>
        <div className={'station-tip' + (ok ? '' : ' is-bad')}>
          {plan.problem ?? (canAfford ? `${icon} · ${span.length} cella · $${plan.cost.toLocaleString('hu-HU')}` : `${icon} · nincs elég pénz ($${plan.cost.toLocaleString('hu-HU')})`)}
        </div>
      </Html>
    </group>
  );
}
