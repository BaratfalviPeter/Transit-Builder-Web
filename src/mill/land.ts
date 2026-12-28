/** The land of a lumber mill's inside: its shape, colours, water, and what grows between the trees. */

import * as THREE from 'three';
import { APART, CROSS_L, CROSS_R, LANE_A, LANE_B, PLOTS, bank, isFarBank, middle, riverAt, tipOf, type MillSim, type Plot } from '../sim/mill';
import { Kit, rnd, type Geoms, type V3 } from '../render/modelKit';

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const ease = (x: number) => {
  const u = clamp(x);
  return u * u * (3 - 2 * u);
};
export const mix = (a: number, b: number, u: number) => a + (b - a) * u;
export const kit = (f: (k: Kit) => void): Geoms => {
  const k = new Kit();
  f(k);
  return k.build();
};
export const flat = (g: THREE.BufferGeometry) => {
  const n = g.index ? g.toNonIndexed() : g;
  n.computeVertexNormals();
  return n;
};
const noise = (x: number, y: number) => Math.sin(x * 1.7 + y * 0.6) * 0.5 + Math.sin(x * 0.63 - y * 1.9 + 2) * 0.35 + Math.sin(x * 3.1 + y * 2.7 + 5) * 0.15;

export const X0 = -30.4;
export const X1 = 30;
export const Z0 = -21;
export const Z1 = 12.7;
const DEEP = -2.8;
/** The water's surface. */
export const WATER = -0.32;
/** The hall: its floor, and how high that is. */
export const HALL = { x0: 5.8, x1: 19, z0: 1, z1: 9.2 };
export const FLOOR = 0.3;
/** The road in front of the hall, where the planks leave: along x, then a bend towards the viewer. */
export const FRONT = 10.75;
export const BEND = 18.1;
export const BEND_R = 1.7;

const inside = (p: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number, m = 0) => x > p.x0 - m && x < p.x1 + m && z > p.z0 - m && z < p.z1 + m;
/** Half the width of the trucks' road, the horses' path. */
const ROAD_W = 1.22, PATH_W = 0.92;
/** The middles of the two on lanes A and B (the horses are on the inner side). */
const A_ROAD = LANE_A + APART, A_PATH = LANE_A - APART, B_ROAD = LANE_B - APART, B_PATH = LANE_B + APART;

/** Distance from the middle of the lane it is on; null: not a lane. `far`: how far each lane is used. */
interface Lanes {
  /** Lane A reaches to this x on the left; lane B on the left and on the right; the cross lane on the right. */
  a: number;
  left: number;
  right: number;
  cross: boolean;
  bridge: boolean;
}
/** The paths there are now: they grow with the plots. */
export function lanesOf(mill: MillSim): Lanes {
  const l: Lanes = { a: -4, left: 0, right: 0, cross: false, bridge: mill.bridge };
  for (const p of mill.plots) {
    if (!p.owned) continue;
    const { def } = p, [mx] = middle(def), at = tipOf(def);
    if (at === 'pond') l.a = Math.min(l.a, mx - 2);
    else if (def.type !== 'river') {
      if (at === 'left') l.left = Math.min(l.left, mx - 2);
      else l.right = Math.max(l.right, def.col === 5 && def.row <= 1 ? CROSS_R : mx + 2);
      if (def.col === 5 && def.row <= 1) l.cross = true;
    }
  }
  // (The two halves of the left bank are joined when both have a lane.)
  if (l.left < 0) l.a = Math.min(l.a, -13.5);
  if (l.bridge) {
    l.left = Math.min(l.left, -5.5);
    l.right = Math.max(l.right, 5);
  }
  return l;
}
/** How far off the middle of a road or a path, 0…1 of its half width (null: not on one). */
function onLane(l: Lanes, x: number, z: number): number | null {
  const n = noise(x, z) * 0.08;
  const by = (d: number, w: number) => (Math.abs(d) < w + n ? Math.abs(d) / w : null);
  if (x < 1.5 && x > l.a) {
    const at = by(z - A_ROAD, ROAD_W) ?? by(z - A_PATH, PATH_W);
    if (at !== null) return at;
  }
  if (x < 0 ? x > l.left && l.left < 0 : x < l.right && l.right > 0) {
    const at = by(z - B_ROAD, ROAD_W) ?? by(z - B_PATH, PATH_W);
    if (at !== null) return at;
  }
  if (l.left < 0 && z < A_ROAD && z > B_ROAD) {
    const at = by(x - CROSS_L + 1, ROAD_W * 0.95) ?? by(x - CROSS_L - 1, PATH_W * 0.9);
    if (at !== null) return at;
  }
  if (l.cross && z > B_ROAD && z < 9) {
    const at = by(x - CROSS_R, ROAD_W * 0.85);
    if (at !== null) return at;
  }
  // In front of the hall.
  if (Math.abs(z - FRONT) < 1.05 && x > 6.5 && x < BEND) return Math.abs(z - FRONT) / 1.05;
  if (x >= BEND) {
    const d = Math.hypot(x - BEND, z - FRONT - BEND_R) - BEND_R;
    if (Math.abs(d) < 1.05 && z < FRONT + BEND_R + 0.4) return Math.abs(d) / 1.05;
  }
  return null;
}

/** The ground's height. (It does not change with the paths: they lie on it.) */
export function ground(x: number, z: number): number {
  const f = bank(x, z);
  if (f < 0) return Math.max(-1.1, -0.42 + f * 0.7);
  const shore = mix(-0.42, 0, ease(f / 0.7));
  const dry = ease((f - 1.1) / 6);
  const hill = ease((-5.5 - z) / 15) * dry * (x < 0 ? 3 : 3.6);
  const sides = (ease((-19 - x) / 11) * 0.9 * ease((3 - z) / 5) + ease((x - 20) / 9) * 0.8 * ease((2 - z) / 5)) * dry;
  const lane = Math.max(0, Math.min(Math.abs(z - LANE_A), Math.abs(z - LANE_B), Math.abs(x - CROSS_L) + (z > LANE_A ? 9 : 0)) - 1.6);
  const side = Math.abs(x - CROSS_R);
  const calm = inside(HALL, x, z, 1) || z > 9.4 && x > 5 ? 0.015 : mix(0.015, 0.075, ease((Math.min(lane, side) - 0.6) / 0.8));
  return shore + hill + sides + noise(x * 0.9, z * 0.9) * calm * ease(f);
}

const D = 0.4;
const NX = Math.round((X1 - X0) / D);
const NZ = Math.round((Z1 - Z0) / D);
const node = (i: number, j: number): V3 => {
  const e = i === 0 || j === 0 || i === NX || j === NZ;
  const x = X0 + ((X1 - X0) * i) / NX + (e ? 0 : (rnd(i * 13 + j * 7) - 0.5) * 0.22), z = Z0 + ((Z1 - Z0) * j) / NZ + (e ? 0 : (rnd(i * 5 + j * 17) - 0.5) * 0.22);
  return [x, ground(x, z), z];
};
const LAYERS: Array<[number, string]> = [[0, '#8a9a42'], [0.22, '#a5734a'], [0.9, '#8a5a38'], [1.7, '#6f4730'], [99, '#5d3a28']];

/** The surface (its colours are painted by `paintLand`) and the cut sides, one geometry. */
export function landGeometry(): { g: THREE.BufferGeometry; top: number } {
  const pos: number[] = [], cs: number[] = [], tint = new THREE.Color();
  const tri = (a: V3, b: V3, c: V3) => pos.push(...a, ...b, ...c);
  const net = Array.from({ length: NX + 1 }, (_, i) => Array.from({ length: NZ + 1 }, (_, j) => node(i, j)));
  for (let i = 0; i < NX; i++)
    for (let j = 0; j < NZ; j++) {
      const a = net[i][j], b = net[i + 1][j], c = net[i][j + 1], d = net[i + 1][j + 1];
      if ((i + j) % 2) {
        tri(a, c, b);
        tri(b, c, d);
      } else {
        tri(a, c, d);
        tri(a, d, b);
      }
    }
  const top = pos.length / 9;
  for (let i = 0; i < pos.length; i++) cs.push(1);
  let n = 0;
  const side = (a: V3, b: V3) => {
    const wet = bank((a[0] + b[0]) / 2, (a[2] + b[2]) / 2) < 0;
    for (let l = 0; l < LAYERS.length - 1; l++) {
      const y = (p: V3, k: number) => (k === 0 ? p[1] : k === LAYERS.length - 1 ? DEEP : Math.max(DEEP + 0.1 * (3 - k), p[1] - LAYERS[k][0] + noise(p[0] * 1.4 + k * 3, p[2] * 1.4) * 0.1));
      const A: V3 = [a[0], y(a, l), a[2]], B: V3 = [b[0], y(b, l), b[2]], E: V3 = [a[0], y(a, l + 1), a[2]], F: V3 = [b[0], y(b, l + 1), b[2]];
      for (const t of [[A, E, B], [B, E, F]]) {
        tri(t[0], t[1], t[2]);
        tint.set(LAYERS[wet && l === 0 ? 1 : l][1]).multiplyScalar(0.9 + rnd(n++) * 0.2);
        for (let i = 0; i < 3; i++) cs.push(tint.r, tint.g, tint.b);
      }
    }
  };
  for (let i = 0; i < NX; i++) {
    side(net[i][NZ], net[i + 1][NZ]);
    side(net[i + 1][0], net[i][0]);
  }
  for (let j = 0; j < NZ; j++) {
    side(net[0][j], net[0][j + 1]);
    side(net[NX][j + 1], net[NX][j]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3));
  g.computeVertexNormals();
  return { g, top };
}

const colors = (...c: string[]) => c.map((s) => new THREE.Color(s));
const [GRASS, GRASS2, SAND, BED, ROAD, RUT, SOIL, SOIL2, MOSS, MOSS2, NEEDLE, NEEDLE2, WILD, WILD2] = colors('#a3b052', '#8ea047', '#dcc48f', '#7c8360', '#dfc596', '#c9aa78', '#94623b', '#7f5230', '#8c9a45', '#77883c', '#a08a4c', '#8a8445', '#74873c', '#617536');
export const plotAt = (x: number, z: number, m = 0) => PLOTS.find((p) => inside(p, x, z, m)) ?? null;
/** What the floor of a plot is like: bare earth while it is young or cut. */
export type FloorKind = 'wild' | 'soil' | 'moss' | 'needles';
export function floorOf(p: Plot): FloorKind {
  if (!p.owned) return 'wild';
  let small = 0, oak = 0;
  for (const t of p.trees) {
    if (!t.kind || t.age < 1) small++;
    if (t.kind === 'oak') oak++;
  }
  return small > p.trees.length * 0.6 ? 'soil' : oak > p.trees.length / 2 ? 'moss' : 'needles';
}

/** Paint the surface as the land is now. */
export function paintLand(g: THREE.BufferGeometry, top: number, floors: readonly FloorKind[], lanes: Lanes): void {
  const pos = g.getAttribute('position'), cs = g.getAttribute('color') as THREE.BufferAttribute, tint = new THREE.Color();
  for (let n = 0; n < top; n++) {
    let x = 0, z = 0;
    for (let i = 0; i < 3; i++) {
      x += pos.getX(n * 3 + i) / 3;
      z += pos.getZ(n * 3 + i) / 3;
    }
    const f = bank(x, z), r = rnd(n * 1.7), q = noise(x * 0.8, z * 0.8) * 0.5 + 0.5;
    const lane = onLane(lanes, x, z);
    if (f < -0.1) tint.copy(BED);
    else if (f < 0.42) tint.copy(SAND);
    else if (lane !== null) tint.copy(Math.abs(lane - 0.5) < 0.17 ? RUT : ROAD);
    else {
      const p = plotAt(x, z), kind = p && floors[p.id];
      if (kind === 'soil') tint.copy(Math.abs(((z - p!.z0) / 1.55) % 1 - 0.5) < 0.24 ? SOIL2 : SOIL);
      else {
        const [a, b] = !kind ? [GRASS, GRASS2] : kind === 'moss' ? [MOSS, MOSS2] : kind === 'needles' ? [NEEDLE, NEEDLE2] : [WILD, WILD2];
        tint.copy(a).lerp(b, clamp(q * 0.8 + r * 0.4));
      }
    }
    tint.multiplyScalar(0.93 + r * 0.13);
    for (let i = 0; i < 3; i++) cs.setXYZ(n * 3 + i, tint.r, tint.g, tint.b);
  }
  cs.needsUpdate = true;
}

/** Water: facets, lighter near the bank. */
export function waterGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], cs: number[] = [], E = 0.36, tint = new THREE.Color();
  const [deep, shoal] = colors('#3f93a6', '#82c6c8');
  const A = -8, B = 8;
  const at = (i: number, j: number): V3 => {
    const x = A + i * E, z = Math.min(Z1, Z0 + j * E);
    return [x + (j % 2 && z < Z1 ? E / 2 : 0), WATER + noise(x * 2.3, z * 2.1) * 0.022, z];
  };
  let n = 0;
  for (let i = 0; A + i * E < B; i++)
    for (let j = 0; j * E < Z1 - Z0; j++) {
      const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
      if (Math.min(...[a, b, c, d].map((p) => bank(p[0], p[2]))) > 0.45) continue;
      for (const t of [[a, c, b], [b, c, d]]) {
        pos.push(...t[0], ...t[1], ...t[2]);
        const f = bank((t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][2] + t[1][2] + t[2][2]) / 3);
        tint.copy(shoal).lerp(deep, ease(-f / 1.1)).multiplyScalar(0.94 + rnd(n++) * 0.14);
        for (let q = 0; q < 3; q++) cs.push(tint.r, tint.g, tint.b);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3));
  g.computeVertexNormals();
  return g;
}
/** The river pours over the front edge. */
export const waterfall = () =>
  kit((k) => {
    for (let i = 0; i < 20; i++) {
      const x = riverAt(Z1) - 1.7 + i * 0.17;
      if (bank(x, Z1) > -0.05) continue;
      const l = 1.3 + rnd(i) * 0.8;
      k.box(['#5fb0ba', '#8fd0d0', '#d9f1ec'][i % 3], [x, WATER - l / 2 + 0.02, Z1 + 0.05], [0.16, l, 0.06 + rnd(i * 5) * 0.05]);
    }
  });

// ---------------------------------------------------------------- small things

/** Everything small and always there: one merged model. */
export const decor = () =>
  kit((k) => {
    const at = (x: number, z: number, i: number, f: () => void, s = 1, y = ground(x, z)) => k.at([x, y, z], rnd(i) * 6.28, f, s);
    for (let i = 0; i < 1250; i++) {
      const x = mix(X0 + 0.3, X1 - 0.3, rnd(i * 1.13 + 4)), z = mix(Z0 + 0.3, Z1 - 0.3, rnd(i * 2.71 + 9));
      if (bank(x, z) < 0.3 || inside(HALL, x, z, 0.6) || Math.abs(z - LANE_A) < 2.6 && x < 0 || Math.abs(z - LANE_B) < 2.6 || Math.abs(x - CROSS_L) < 2.1 && z < LANE_A || Math.abs(x - CROSS_R) < 1 || z > 9.4 && x > 5 && x < 21.5) continue;
      const wood = plotAt(x, z);
      if (i % 23 === 0)
        at(x, z, i, () => {
          k.add(flat(new THREE.IcosahedronGeometry(0.22, 0).scale(1.2, 0.7, 1).translate(0, 0.06, 0)), i % 2 ? '#a8a294' : '#8f8a80');
          k.add(flat(new THREE.IcosahedronGeometry(0.12, 0).translate(0.24, 0.04, 0.08)), '#b9b3a4');
        }, 0.7 + rnd(i + 3) * 0.8);
      else if (wood && i % 17 === 0)
        at(x, z, i, () => {
          for (const [mx, mz, s] of [[0, 0, 1], [0.13, 0.06, 0.7], [-0.06, 0.12, 0.55]]) {
            k.cyl('#f2e8d2', [mx, 0, mz], 0.028 * s, 0.035 * s, 0.13 * s, 5);
            k.add(flat(new THREE.ConeGeometry(0.09 * s, 0.08 * s, 7).translate(mx, 0.15 * s, mz)), '#d9503a');
          }
        }, 1.2);
      else if (!wood && i % 5 === 0)
        at(x, z, i, () => {
          for (let j = 0; j < 4; j++) {
            const q = j * 1.7, r = 0.1 + rnd(j) * 0.08, h = 0.12 + rnd(j + 4) * 0.07;
            k.bar('#7d9340', [Math.cos(q) * r, 0, Math.sin(q) * r], [Math.cos(q) * r, h, Math.sin(q) * r], 0.016);
            k.box(['#fff3d2', '#f0a5a0', '#f6cd57'][i % 3], [Math.cos(q) * r, h, Math.sin(q) * r], [0.055, 0.035, 0.055]);
          }
        });
      else if (wood && i % 5 === 0)
        at(x, z, i, () => {
          for (let j = 0; j < 7; j++) k.bar(j % 2 ? '#6f8f3c' : '#85a148', [0, 0.03, 0], [Math.cos(j * 0.9) * 0.24, 0.2 - (j % 3) * 0.04, Math.sin(j * 0.9) * 0.24], 0.06, 0.015);
        }, 0.9 + rnd(i + 5) * 0.5);
      else
        at(x, z, i, () => {
          for (let j = 0; j < 4; j++) k.add(flat(new THREE.ConeGeometry(0.025, 0.2 + rnd(j + i) * 0.08, 3, 1, true).rotateZ(Math.cos(j * 1.6) * 0.35).rotateX(Math.sin(j * 1.6) * 0.35).translate(Math.cos(j * 1.6) * 0.05, 0.08, Math.sin(j * 1.6) * 0.05)), i % 2 ? '#8fa446' : '#a9b85a');
        });
    }
    // Stones and reeds along the bank.
    for (let i = 0; i < 700; i++) {
      const x = mix(-5, 5.6, rnd(i * 1.9)), z = mix(Z0 + 0.3, Z1 - 0.3, rnd(i * 3.7 + 1)), f = bank(x, z);
      if (f < -0.2 || f > 0.3 || (x > 3.2 && z > 2.6 && z < 6.4) || (x < 0 && z > 1.1 && z < 6.2) || Math.abs(z - LANE_B) < 2.5) continue;
      if (i % 4 === 0)
        at(x, z, i, () => {
          for (let j = 0; j < 7; j++) {
            const q = j * 0.9, h = 0.45 + rnd(j) * 0.35, p: V3 = [Math.cos(q) * 0.16, h, Math.sin(q) * 0.16];
            k.bar(j % 2 ? '#7f9a42' : '#96ab50', [Math.cos(q) * 0.08, 0, Math.sin(q) * 0.08], p, 0.016);
            if (j % 3 === 0) k.cyl('#7a4a2e', p, 0.03, 0.03, 0.14, 5);
          }
        }, 1, WATER - 0.05);
      else at(x, z, i, () => k.add(flat(new THREE.IcosahedronGeometry(0.17, 0).scale(1.2, 0.75, 1)), ['#b3ada0', '#97928a', '#c9c2b2'][i % 3]), 0.6 + rnd(i + 2) * 0.9, ground(x, z) + 0.02);
    }
    // A camp fire by the pond, where the people wait.
    k.at([-3.1, ground(-3.1, 7.1), 7.1], 0.4, () => {
      for (let i = 0; i < 8; i++) k.add(flat(new THREE.IcosahedronGeometry(0.1, 0).translate(Math.cos(i * 0.785) * 0.3, 0.05, Math.sin(i * 0.785) * 0.3)), '#a8a294');
      for (let i = 0; i < 4; i++) k.bar('#6d3d24', [Math.cos(i * 1.57) * 0.22, 0.02, Math.sin(i * 1.57) * 0.22], [0, 0.26, 0], 0.07);
      k.as('glow', () => {
        k.add(new THREE.ConeGeometry(0.11, 0.34, 6).translate(0, 0.24, 0), '#ffb347');
        k.add(new THREE.ConeGeometry(0.06, 0.22, 6).translate(0.03, 0.24, 0.05), '#ffe28a');
      });
      for (const [x, z, a] of [[0.85, 0.2, 1.3], [-0.6, 0.65, 0.5]]) k.at([x, 0.14, z], a, () => k.add(flat(new THREE.CylinderGeometry(0.13, 0.13, 0.9, 8).rotateZ(Math.PI / 2)), '#8a5d3a'));
    });
    // The lumberjacks' cabin behind the hall.
    k.at([9.4, ground(9.4, -1.9), -1.9], 0, () => {
      for (let i = 0; i < 8; i++) k.box(i % 2 ? '#a5764a' : '#93663f', [0, 0.12 + i * 0.2, 0], [2.6, 0.2, 1.8]);
      k.box('#5b3a26', [0.5, 0.6, 0.92], [0.55, 1.1, 0.05]);
      k.as('glow', () => k.box('#ffe3a0', [-0.55, 0.95, 0.92], [0.55, 0.45, 0.03]));
      k.box('#f1e8d2', [-0.55, 0.95, 0.94], [0.05, 0.5, 0.03]);
      for (const s of [-1, 1]) k.box(s > 0 ? '#4d7a55' : '#3e6446', [0, 2.02, s * 0.56], [3, 0.09, 1.45], [s * 0.62, 0, 0]);
      for (const s of [-1, 1]) k.plate('#93663f', [[-0.9, 1.6], [0.9, 1.6], [0, 2.3]], 0.12, [s * 1.24, 0, 0], Math.PI / 2);
      k.wall('#a8a294', 0.85, 1.6, -0.35, [0.36, 1.15, 0.36]);
    });
  });

/** Posts with a rope round a plot; its colour tells its type. */
export const fence = (id: number) =>
  kit((k) => {
    const p = PLOTS[id], color = { near: '#d9674a', river: '#5b86a8', far: '#efb83a', hill: '#8f8a80', oak: '#62a86a', giant: '#a86bb0' }[p.type];
    const edge = (ax: number, az: number, bx: number, bz: number) => {
      const n = Math.round(Math.hypot(bx - ax, bz - az) / 1.35);
      let was: V3 | null = null;
      for (let i = 0; i <= n; i++) {
        const x = mix(ax, bx, i / n), z = mix(az, bz, i / n);
        if (bank(x, z) < 0.1) {
          was = null;
          continue;
        }
        const y = ground(x, z);
        k.box('#8a5a36', [x, y + 0.17, z], [0.09, 0.4, 0.09]);
        k.box(color, [x, y + 0.38, z], [0.1, 0.07, 0.1]);
        if (was) k.bar('#e9d9b4', [was[0], was[1] + 0.27, was[2]], [x, y + 0.27, z], 0.022);
        was = [x, y, z];
      }
    };
    edge(p.x0, p.z0, p.x1, p.z0);
    edge(p.x1, p.z0, p.x1, p.z1);
    edge(p.x0, p.z1, p.x1, p.z1);
    edge(p.x0, p.z0, p.x0, p.z1);
  });

/** The bridges of the upper lane: a wide one for the trucks, a narrow one for the horses. */
interface Span { z: number; half: number; x0: number; x1: number }
const span = (z: number, half: number): Span => ({ z, half, x0: riverAt(z) - 2.35, x1: riverAt(z) + 2.35 });
const SPANS: readonly Span[] = [span(B_ROAD, 1.25), span(B_PATH, 0.95)];
function spanY(s: Span, x: number): number {
  const u = clamp((x - s.x0) / (s.x1 - s.x0));
  return mix(ground(s.x0, s.z), ground(s.x1, s.z), u) + 0.1 + Math.sin(u * Math.PI) * 0.45;
}
export const bridge = () =>
  kit((k) => {
    for (const sp of SPANS) {
      const { x0: a, x1: b, z, half } = sp, n = 18, y = (x: number) => spanY(sp, x);
      for (let i = 0; i < n; i++) {
        const x = mix(a, b, (i + 0.5) / n), slope = (y(x + 0.05) - y(x - 0.05)) / 0.1;
        k.box(i % 2 ? '#c08f57' : '#b3824c', [x, y(x) - 0.05, z], [(b - a) / n + 0.01, 0.1, half * 2], [0, 0, Math.atan(slope)]);
      }
      for (const s of [-1, 1]) {
        let was: V3 | null = null;
        for (let i = 0; i <= 6; i++) {
          const x = mix(a, b, i / 6), p: V3 = [x, y(x) + 0.55, z + s * (half - 0.03)];
          k.bar('#8a5a36', [x, i === 0 || i === 6 ? y(x) - 0.3 : y(x) - 0.12, p[2]], p, 0.1);
          if (was) k.bar('#a5764a', was, p, 0.08);
          was = p;
        }
        for (const u of [0.28, 0.72]) k.bar('#6d3d24', [mix(a, b, u), -1.1, z + s * (half - 0.2)], [mix(a, b, u), y(mix(a, b, u)) - 0.08, z + s * (half - 0.2)], 0.17);
      }
    }
  });

/** The height people and vehicles go at. */
export const roadY = (x: number, z: number, hasBridge: boolean) => {
  const s = hasBridge ? SPANS.find((q) => Math.abs(z - q.z) < q.half && x > q.x0 && x < q.x1) : undefined;
  return s ? spanY(s, x) : Math.max(WATER, ground(x, z));
};

/** The place of a plot's landing: at its edge towards the path; turned if that runs to the front. */
export function landing(id: number): { x: number; z: number; turn: number } {
  const p = PLOTS[id], [mx, mz] = middle(p);
  if (p.col === 5 && p.row <= 1) return { x: p.x0 + 0.1, z: mz + 1.6, turn: Math.PI / 2 };
  const front = p.row === 1 || p.row === 3 ? p.z1 - 0.45 : p.z0 + 0.45;
  return { x: p.col === 0 ? p.x0 + 2.9 : mx + (isFarBank(p) ? -1.5 : 1.5), z: front, turn: 0 };
}
