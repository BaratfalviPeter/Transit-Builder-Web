/**
 * Everything that grows (or lies) on the land.
 *
 * WHAT stands where: `growTile` — a deterministic scatter per 12×12 cell tile,
 * so an edit only plants the tiles it touches again.
 *
 * HOW it is drawn: `Grove`. Every kind of plant has a detailed model and a
 * simple one. Tiles out of view aren't drawn at all, near ones get the detailed
 * models (and grass, flowers), far ones the simple trees. All plants of a model
 * are one draw call; the lists are only copied together again when a tile
 * comes into view, leaves it, or changes between near and far.
 */
import * as THREE from 'three';
import { CellType as T, structureOnGround } from '../../sim';
import { Kit, rnd } from '../modelKit';
import { PLANT } from './materials';
import { BUSY, Land, TILE, TOP, WATER_LEVEL, WET, clamp, hash, mix, noise } from './survey';

// --- Models -----------------------------------------------------------------

const facets = (g: THREE.BufferGeometry) => {
  const n = g.index ? g.toNonIndexed() : g;
  n.computeVertexNormals();
  return n;
};
/** A knobbly ball. */
const blob = (r: number, seed: number, sy: number) => {
  const g = new THREE.IcosahedronGeometry(r, 0), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), f = 0.86 + rnd(Math.round((x * 9) / r) * 3 + Math.round((y * 9) / r) * 7 + Math.round((z * 9) / r) * 11 + seed) * 0.28;
    p.setXYZ(i, x * f, y * f * sy, z * f);
  }
  return facets(g);
};
/** A cone with a jagged hem. */
const skirt = (r: number, h: number, seg: number, seed: number) => {
  const g = new THREE.ConeGeometry(r, h, seg, 1, true), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), d = Math.hypot(x, z);
    if (d < 0.001) continue;
    const a = (Math.round((Math.atan2(z, x) / 6.2832) * seg) + seg) % seg, f = (a % 2 ? 0.8 : 1.08) + (rnd(seed + a) - 0.5) * 0.14;
    p.setXYZ(i, x * f, p.getY(i) - (a % 2 ? 0 : h * 0.1), z * f);
  }
  return facets(g);
};
const stem = (top: number, foot: number, h: number, seg: number) => facets(new THREE.CylinderGeometry(top, foot, h, seg, 1, true).translate(0, h / 2, 0));

/**
 * The leaves' colour comes with each plant (its instance colour), so one model
 * serves green, golden and red trees: leaves are shades of white in the model.
 * Wood keeps its own colour, marked by a minus sign (see `PLANT`).
 */
const LEAF = { pine: '#568a50', oak: '#8fae4a', birch: '#b0c65a', bush: '#8aab48' };
class Tree {
  private readonly kit = new Kit();
  leaves(g: THREE.BufferGeometry, shade: (x: number, y: number, z: number) => number): void {
    this.kit.add(g, '#ffffff', undefined, shade);
  }
  wood(g: THREE.BufferGeometry, c: string): void {
    this.kit.add(g, c, undefined, () => -1);
  }
  build(): THREE.BufferGeometry {
    return this.kit.build().matte!;
  }
}
const BROWN = '#84583a', WHITE = '#efe6d2';

function pine(seed: number): THREE.BufferGeometry {
  const t = new Tree();
  for (let i = 0; i < 5; i++) {
    const u = i / 4, r = mix(0.27, 0.085, u), y = mix(0.32, 0.96, u), tone = 0.72 + 0.42 * u + (rnd(seed + i) - 0.5) * 0.12;
    t.leaves(skirt(r, mix(0.34, 0.25, u), 8, seed * 7 + i * 13).rotateY(i * 1.3).translate(0, y, 0), (x, _y, z) => tone * (0.7 + 0.4 * clamp(Math.hypot(x, z) / r)));
  }
  t.wood(stem(0.03, 0.045, 0.22, 4), BROWN);
  return t.build();
}
function pineFar(): THREE.BufferGeometry {
  const t = new Tree();
  for (const [r, y, h, tone] of [[0.27, 0.36, 0.44, 0.78], [0.2, 0.62, 0.4, 0.92], [0.12, 0.88, 0.36, 1.08]]) t.leaves(facets(new THREE.ConeGeometry(r, h, 5, 1, true).rotateY(y * 4).translate(0, y, 0)), () => tone);
  t.wood(stem(0.03, 0.045, 0.2, 3), BROWN);
  return t.build();
}
function oak(seed: number): THREE.BufferGeometry {
  const t = new Tree();
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4 + seed, q = i ? Math.sqrt(i / 6) : 0, y = mix(0.72, 0.48, q ** 1.5) + (rnd(seed + i) - 0.5) * 0.05, r = 0.165 * (0.88 + rnd(seed + i * 5) * 0.38);
    const tone = 0.78 + 0.28 * clamp((y - 0.45) / 0.3) + (rnd(seed + i * 7) - 0.5) * 0.14;
    t.leaves(blob(r, seed + i * 9, 0.86).translate(Math.cos(a) * 0.2 * q, y, Math.sin(a) * 0.2 * q), (_x, yy) => tone * (0.76 + 0.34 * clamp((yy - y + r) / (2 * r))));
  }
  t.wood(stem(0.03, 0.055, 0.42, 5), BROWN);
  return t.build();
}
function oakFar(): THREE.BufferGeometry {
  const t = new Tree();
  t.leaves(blob(0.31, 4, 0.72).translate(0, 0.59, 0), (_x, y) => 0.7 + 0.36 * clamp((y - 0.38) / 0.4));
  t.wood(stem(0.035, 0.055, 0.42, 3), BROWN);
  return t.build();
}
function birch(seed: number): THREE.BufferGeometry {
  const t = new Tree();
  for (let i = 0; i < 4; i++) {
    const u = i / 3, y = mix(0.38, 0.93, u), r = 0.14 * Math.sin(mix(0.95, 2.6, u)) + 0.03, tone = 0.8 + 0.3 * u + (rnd(seed + i * 7) - 0.5) * 0.12;
    t.leaves(blob(r, seed + i * 9, 1.3).translate((rnd(seed + i) - 0.5) * 0.12, y, (rnd(seed + i * 3) - 0.5) * 0.12), (_x, yy) => tone * (0.8 + 0.28 * clamp((yy - y + r) / (2 * r))));
  }
  t.wood(stem(0.018, 0.034, 0.5, 4), WHITE);
  return t.build();
}
function birchFar(): THREE.BufferGeometry {
  const t = new Tree();
  t.leaves(blob(0.16, 5, 2.2).translate(0, 0.66, 0), (_x, y) => 0.74 + 0.36 * clamp((y - 0.35) / 0.6));
  t.wood(stem(0.02, 0.034, 0.4, 3), WHITE);
  return t.build();
}
function bush(): THREE.BufferGeometry {
  const t = new Tree();
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + 1, r = 0.11 + rnd(i + 3) * 0.05;
    t.leaves(blob(r, 3 + i * 9, 0.8).translate(Math.cos(a) * 0.09, r * 0.55, Math.sin(a) * 0.09), (_x, y) => 0.76 + 0.34 * clamp(y / 0.2));
  }
  return t.build();
}
const bushFar = () => {
  const t = new Tree();
  t.leaves(facets(new THREE.OctahedronGeometry(0.19, 0).scale(1, 0.75, 1).translate(0, 0.06, 0)), (_x, y) => 0.76 + 0.3 * clamp(y / 0.2));
  return t.build();
};
function boulder(seed: number): THREE.BufferGeometry {
  const t = new Tree();
  for (let i = 0; i < 3; i++) {
    const r = [0.18, 0.11, 0.07][i], a = seed + i * 2.2, far = i ? 0.17 : 0;
    t.leaves(blob(r, seed + i, 0.75).rotateY(a * 3).translate(Math.cos(a) * far, r * 0.4, Math.sin(a) * far), (_x, y) => (0.92 + (i % 2) * 0.1) * (0.8 + 0.28 * clamp(y / 0.22)));
  }
  return t.build();
}
const boulderFar = () => {
  const t = new Tree();
  t.leaves(facets(new THREE.OctahedronGeometry(0.21, 0).rotateY(0.6).scale(1.1, 0.7, 1).translate(0, 0.05, 0)), (_x, y) => 0.82 + 0.25 * clamp(y / 0.2));
  return t.build();
};

/** Flat triangles seen from both sides, lit like the ground they grow from. */
class Blades {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  tri(p: number[], c: string, dark = 1): void {
    const q = new THREE.Color(c);
    for (const at of [[0, 1, 2], [0, 2, 1]]) for (const i of at) {
      this.pos.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      const k = p[i * 3 + 1] < 0.01 ? dark : 1;
      this.col.push(q.r * k, q.g * k, q.b * k);
    }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), up = new Float32Array(this.pos.length);
    for (let i = 1; i < up.length; i += 3) up[i] = 1;
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(up, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}
function tuft(c1: string, c2: string, bloom?: string): THREE.BufferGeometry {
  const b = new Blades();
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4, r = 0.015 + rnd(i) * 0.05, h = 0.08 + rnd(i * 3) * 0.06, x = Math.cos(a) * r, z = Math.sin(a) * r, w = 0.014, tx = x * 2.1, tz = z * 2.1;
    b.tri([x - w * Math.sin(a), 0, z + w * Math.cos(a), x + w * Math.sin(a), 0, z - w * Math.cos(a), tx, h, tz], i % 2 ? c1 : c2, 0.8);
    if (!bloom || i === 4) continue;
    const s = 0.026, y = h + 0.004;
    b.tri([tx - s, y, tz - s, tx + s, y, tz - s, tx, y + 0.012, tz + s * 1.3], bloom);
  }
  return b.build();
}
function reeds(): THREE.BufferGeometry {
  const b = new Blades();
  for (let i = 0; i < 8; i++) {
    const a = i * 2.4, r = Math.sqrt(i) * 0.045, h = 0.24 + rnd(i) * 0.16, x = Math.cos(a) * r, z = Math.sin(a) * r, w = 0.013, tx = x * 1.5, tz = z * 1.5;
    b.tri([x - w * Math.sin(a), -0.06, z + w * Math.cos(a), x + w * Math.sin(a), -0.06, z - w * Math.cos(a), tx, h, tz], i % 2 ? '#8ea34a' : '#a4b456', 0.75);
    if (i % 3 === 0) for (const t of [0, 1.57]) b.tri([tx - 0.02 * Math.cos(t), h - 0.08, tz - 0.02 * Math.sin(t), tx + 0.02 * Math.cos(t), h - 0.08, tz + 0.02 * Math.sin(t), tx, h + 0.05, tz], '#8a5a34');
  }
  return b.build();
}
function lily(): THREE.BufferGeometry {
  const b = new Blades();
  for (let i = 0; i < 5; i++) {
    const a = i * 1.9, r = 0.1 + rnd(i) * 0.14, x = Math.cos(a) * r, z = Math.sin(a) * r, s = 0.065, at = (k: number) => [x + Math.cos(a + k * 1.2566) * s, 0.012, z + Math.sin(a + k * 1.2566) * s];
    for (const [p, q, u] of [[0, 1, 2], [0, 2, 3], [0, 3, 4]]) b.tri([...at(p), ...at(q), ...at(u)], i % 2 ? '#7aa84e' : '#8fba58');
    if (i % 3 === 0) b.tri([x - 0.03, 0.02, z - 0.02, x + 0.03, 0.02, z - 0.02, x, 0.045, z + 0.03], i ? '#fff2ea' : '#f2b3c0');
  }
  return b.build();
}

interface Sort {
  near: () => THREE.BufferGeometry;
  /** Index into FAR; none = only seen from near. */
  far?: number;
}
const FAR = [pineFar, oakFar, birchFar, bushFar, boulderFar];
const SORTS = {
  pineA: { near: () => pine(3), far: 0 }, pineB: { near: () => pine(20), far: 0 },
  oakA: { near: () => oak(3), far: 1 }, oakB: { near: () => oak(20), far: 1 },
  birch: { near: () => birch(3), far: 2 }, bush: { near: bush, far: 3 },
  rockA: { near: () => boulder(1), far: 4 }, rockB: { near: () => boulder(4), far: 4 },
  grass: { near: () => tuft('#a3bc58', '#86a549') }, hay: { near: () => tuft('#d3bd6a', '#c0b35f') },
  white: { near: () => tuft('#8fae4c', '#a4bd57', '#fff4dc') }, yellow: { near: () => tuft('#8fae4c', '#a4bd57', '#f4c64e') },
  red: { near: () => tuft('#8fae4c', '#a4bd57', '#e2684b') }, lilac: { near: () => tuft('#8fae4c', '#a4bd57', '#a889c9') },
  reeds: { near: reeds }, lily: { near: lily },
} satisfies Record<string, Sort>;
export type PlantSort = keyof typeof SORTS;
const NAMES = Object.keys(SORTS) as PlantSort[];
const sortOf = (n: PlantSort): Sort => SORTS[n];

// --- What stands where ------------------------------------------------------

const tone = (h: string) => new THREE.Color(h);
const LEAVES = {
  pine: tone(LEAF.pine), oak: tone(LEAF.oak), birch: tone(LEAF.birch), bush: tone(LEAF.bush),
  gold: tone('#e0a843'), red: tone('#cf7038'), rock: tone('#b5ab9a'), own: tone('#ffffff'),
};

/** The plants of a tile, by sort: 16 numbers (matrix) and 3 (colour) each. */
export interface Bed {
  at: Map<PlantSort, { m: number[] | Float32Array; c: number[] | Float32Array }>;
}

export function growTile(l: Land, tile: number): Bed {
  const { map, S, kind, seed } = l, half = (S - 1) / 2, at: Bed['at'] = new Map();
  const [x0, z0, x1, z1] = Land.cells(tile, l.tiles, TILE, S);
  const put = (sort: PlantSort, gx: number, gz: number, s: number, tall: number, turn: number, c: THREE.Color, vary: number, y?: number) => {
    let q = at.get(sort);
    if (!q) at.set(sort, (q = { m: [], c: [] }));
    const wx = gx - half, wz = gz - half, cos = Math.cos(turn) * s, sin = Math.sin(turn) * s;
    (q.m as number[]).push(cos, 0, -sin, 0, 0, s * tall, 0, 0, sin, 0, cos, 0, wx, (y ?? l.at(l.y, wx, wz)) - 0.015, wz, 1);
    const r = hash(Math.round(gx * 50), Math.round(gz * 50), 5) - 0.5;
    (q.c as number[]).push(c.r * (1 + r * vary * 1.4), c.g * (1 + r * vary), c.b * (1 + r * vary * 0.6));
  };
  const plant = (gx: number, gz: number, k: 'pine' | 'oak' | 'birch' | 'bush', s: number, salt: number) => {
    const r = hash(salt, 9, seed), grove = noise(gx * 0.13, gz * 0.13, seed + 61), b = hash(salt, 7, seed) < 0.5;
    const c = k === 'pine' || k === 'bush' ? LEAVES[k] : grove > 0.74 && r >= 0.55 ? LEAVES.red : grove > 0.68 || r < 0.05 ? LEAVES.gold : LEAVES[k];
    put(k === 'pine' ? (b ? 'pineA' : 'pineB') : k === 'oak' ? (b ? 'oakA' : 'oakB') : k, gx, gz, s, 0.92 + hash(salt, 11, seed) * 0.25, hash(salt, 13, seed) * 6.28, c, 0.3);
  };
  for (let x = x0; x < x1; x++) for (let z = z0; z < z1; z++) {
    const id = x * S + z, t = map.cells[x][z], q = kind[id];
    // Nothing grows where something stands, at a tunnel's cutting or under a deck.
    if (structureOnGround(map, x, z)) continue;
    const r = (k: number) => hash(x, z, seed + 500 + k);
    const spot = (k: number, w = 0.9): [number, number] => [x + (r(k) - 0.5) * w, z + (r(k + 1) - 0.5) * w];
    const wx = x - half, wz = z - half, w = l.at(l.wet, wx, wz);
    if (q & WET) {
      if (t !== T.Water || w > 0.86 || noise(x * 0.17, z * 0.17, seed + 91) < 0.5) continue;
      if (w < 0.68 && r(1) < 0.75) {
        for (let k = 0; k < 2; k++) {
          const [a, b] = spot(2 + k * 2);
          put('reeds', a, b, 0.85 + r(7 + k) * 0.5, 1, r(9) * 6, LEAVES.own, 0.2, WATER_LEVEL);
        }
      } else if (w >= 0.64 && r(3) < 0.4) put('lily', ...spot(4, 0.5), 1.1, 1, r(5) * 6, LEAVES.own, 0.1, WATER_LEVEL + 0.02);
      continue;
    }
    if (t !== T.Forest && t !== T.Hill && t !== T.Empty) continue;
    // The player cleared this cell: only grass comes back.
    const bare = !!map.cleared?.has(id);
    const stone = (k: number, s: number) => put(id % 2 ? 'rockA' : 'rockB', ...spot(k), s, 1, r(9) * 6, LEAVES.rock, 0.25);
    if (t === T.Forest) {
      if (bare) continue;
      const pines = noise(x * 0.09, z * 0.09, seed + 95) > 0.45 ? 0.72 : 0.18, n = r(1) < 0.55 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const [a, b] = spot(10 + k * 2, 0.95), v = r(20 + k), sort = v < pines ? 'pine' : v < 0.85 ? 'oak' : 'birch';
        plant(a, b, sort, (sort === 'pine' ? 1.15 : 1.05) * (0.8 + r(30 + k) * 0.55), id * 3 + k);
      }
      if (r(40) < 0.22) plant(...spot(41), 'bush', 0.9, id * 3 + 2);
      continue;
    }
    if (t === T.Hill) {
      const h = l.at(l.y, wx, wz) - TOP;
      if (!bare && h < 1.9 && r(1) < 0.13 * (1 - h / 2.4) + (noise(x * 0.2, z * 0.2, seed + 97) > 0.62 ? 0.22 : 0)) plant(...spot(2), 'pine', 0.75 + r(4) * 0.5, id * 3);
      else if (!bare && r(5) < 0.05 + h * 0.035) stone(6, 0.8 + r(8) * 0.9 + h * 0.12);
      else if (h < 1.6 && r(10) < 0.5) put('hay', ...spot(11), 1.1, 1, r(12) * 6, LEAVES.own, 0.1);
      continue;
    }
    if (w > 0.45) continue;
    const grove = noise(x * 0.21, z * 0.21, seed + 99), meadow = noise(x * 0.14, z * 0.14, seed + 101), v = r(4);
    if (!bare) {
      if (l.at(l.wood, wx, wz) > 0.12 && r(1) < 0.3) plant(...spot(2), v < 0.4 ? 'oak' : v < 0.65 ? 'birch' : 'bush', 0.7 + r(5) * 0.45, id * 3);
      else if (w < 0.3 && r(1) < 0.012 + (grove > 0.66 ? 0.3 : 0)) plant(...spot(2), v < 0.45 ? 'oak' : v < 0.7 ? 'birch' : v < 0.82 ? 'pine' : 'bush', 0.85 + r(5) * 0.5, id * 3);
      // Stones lie in small fields, and along the shores.
      else if (r(6) < 0.015 + (w > 0.25 ? 0.05 : 0) + (grove < 0.16 ? 0.16 : 0)) stone(7, 0.6 + r(8) * 0.9);
      else if (r(6) < 0.045) plant(...spot(7), 'bush', 0.8 + r(8) * 0.5, id * 3);
    }
    if (q & BUSY || w > 0.35 || l.at(l.dust, wx, wz) > 0.35) continue;
    for (let k = 0; k < 2; k++) {
      if (r(50 + k) > (meadow > 0.52 ? 0.8 : 0.28)) continue;
      const bloom = meadow > 0.57 && r(70 + k) < 0.7;
      const sort: PlantSort = bloom ? (['white', 'yellow', 'red', 'lilac'] as const)[Math.floor(noise(x * 0.3, z * 0.3, seed + 103) * 3.99)] : 'grass';
      put(sort, ...spot(60 + k * 2, 1), 1 + r(80 + k) * 0.7, 1, r(90 + k) * 6, LEAVES.own, 0.1);
    }
  }
  for (const v of at.values()) {
    v.m = new Float32Array(v.m);
    v.c = new Float32Array(v.c);
  }
  return { at };
}

// --- Drawing them -----------------------------------------------------------

/** How a tile is drawn now. */
const OUT = 0, SIMPLE = 1, FULL = 2, GRASSY = 3;
/** From this near the detailed trees / the grass and flowers are drawn (world units). */
const TREES_FROM = 42, GRASS_FROM = 30;
/** A tile has to be this much further to change back: no flicker at the line. */
const SLACK = 3;

/** An instanced mesh that can be refilled and grows when needed. */
class Heap {
  mesh: THREE.InstancedMesh;
  private room = 0;
  constructor(private readonly parent: THREE.Group, private readonly geo: THREE.BufferGeometry, private readonly setUp: (m: THREE.InstancedMesh) => void) {
    this.mesh = this.make(1);
  }
  private make(n: number): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(this.geo, PLANT, n);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.count = 0;
    this.setUp(m);
    this.parent.add(m);
    this.room = n;
    return m;
  }
  fill(list: Array<{ m: ArrayLike<number>; c: ArrayLike<number> }>): number {
    let n = 0;
    for (const b of list) n += b.c.length / 3;
    if (n > this.room) {
      this.parent.remove(this.mesh);
      this.mesh.dispose();
      this.mesh = this.make(Math.ceil(n * 1.25));
    }
    const m = this.mesh, mat = m.instanceMatrix, col = m.instanceColor!;
    let i = 0;
    for (const b of list) {
      (mat.array as Float32Array).set(b.m, i * 16);
      (col.array as Float32Array).set(b.c, i * 3);
      i += b.c.length / 3;
    }
    mat.clearUpdateRanges();
    col.clearUpdateRanges();
    mat.addUpdateRange(0, n * 16);
    col.addUpdateRange(0, n * 3);
    mat.needsUpdate = col.needsUpdate = true;
    m.count = n;
    return n;
  }
  dispose(): void {
    this.mesh.dispose();
    this.geo.dispose();
  }
}

export class Grove {
  readonly group = new THREE.Group();
  private readonly beds: Bed[] = [];
  private readonly boxes: THREE.Box3[] = [];
  private readonly state: Uint8Array;
  private readonly near: Map<PlantSort, Heap>;
  private readonly far: Heap[];
  private readonly shade: Heap[];
  private stale = true;
  private readonly frustum = new THREE.Frustum();
  private readonly m = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3();

  constructor(private readonly land: Land) {
    this.state = new Uint8Array(land.tiles * land.tiles);
    const lit = (m: THREE.InstancedMesh) => {
      m.receiveShadow = true;
    };
    this.near = new Map(NAMES.map((n) => [n, new Heap(this.group, sortOf(n).near(), lit)]));
    this.far = FAR.map((f) => new Heap(this.group, f(), lit));
    // The shadows are baked for the WHOLE map, whatever is in view: from lists of
    // their own (simple models), which are empty except while the shadow map is drawn.
    this.shade = FAR.map((f) => new Heap(this.group, f(), (m) => {
      m.castShadow = true;
      m.onBeforeShadow = () => {
        m.count = m.userData.all as number;
      };
      m.onAfterShadow = () => {
        m.count = 0;
      };
    }));
  }

  /** Plants these tiles again. */
  grow(tiles: Iterable<number>): void {
    const { land } = this;
    let any = false;
    for (const t of tiles) {
      this.beds[t] = growTile(land, t);
      const [x0, z0, x1, z1] = Land.cells(t, land.tiles, TILE, land.S), h = land.S / 2;
      let top = TOP;
      for (let x = x0; x <= x1; x += 2) for (let z = z0; z <= z1; z += 2) top = Math.max(top, land.at(land.y, x - h, z - h));
      this.boxes[t] = new THREE.Box3(new THREE.Vector3(x0 - h - 1, WATER_LEVEL, z0 - h - 1), new THREE.Vector3(x1 - h + 1, top + 1.8, z1 - h + 1));
      any = true;
    }
    if (!any) return;
    this.stale = true;
    this.shade.forEach((heap, f) => {
      const n = heap.fill(NAMES.filter((s) => sortOf(s).far === f).flatMap((s) => this.beds.flatMap((b) => b.at.get(s) ?? [])));
      heap.mesh.userData.all = n;
      heap.mesh.count = 0;
    });
  }

  /** Before each frame: which tiles are in view, and how near. `detail` scales the distances. */
  look(camera: THREE.Camera, detail: number): void {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    let changed = this.stale;
    for (let t = 0; t < this.state.length; t++) {
      const was = this.state[t], box = this.boxes[t];
      let now = OUT;
      if (this.frustum.intersectsBox(box)) {
        const d = box.distanceToPoint(this.eye);
        now = d < GRASS_FROM * detail + (was === GRASSY ? SLACK : 0) ? GRASSY : d < TREES_FROM * detail + (was >= FULL ? SLACK : 0) ? FULL : SIMPLE;
      }
      if (now === was) continue;
      this.state[t] = now;
      changed = true;
    }
    if (!changed) return;
    this.stale = false;
    const pick = (s: PlantSort, want: (state: number) => boolean) => this.beds.flatMap((b, t) => (want(this.state[t]) ? b.at.get(s) ?? [] : []));
    for (const [s, heap] of this.near) heap.fill(pick(s, sortOf(s).far === undefined ? (v) => v === GRASSY : (v) => v >= FULL));
    this.far.forEach((heap, f) => heap.fill(NAMES.filter((s) => sortOf(s).far === f).flatMap((s) => pick(s, (v) => v === SIMPLE))));
  }

  dispose(): void {
    for (const h of [...this.near.values(), ...this.far, ...this.shade]) h.dispose();
  }
}
