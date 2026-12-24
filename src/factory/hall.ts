/**
 * hall — the factory hall itself: floor, brick walls with big windows, the
 * loading bay with its gate, the yard around, the saw-tooth roof. Built once
 * (modelKit); FactoryStage puts it together.
 *
 * World units = tiles; the hall's middle is the origin (tile (x, z) → x − 8.5,
 * z − 5.5), T = the top of the floor.
 */

import * as THREE from 'three';
import { BAY, FLOOR_D, FLOOR_W, INTAKE, PORT } from '../sim/factory';
import { Kit, rnd, type Geoms, type V3 } from '../render/modelKit';
import { C, tree } from '../render/modelParts';

export const X0 = -FLOOR_W / 2;
export const X1 = FLOOR_W / 2;
export const Z0 = -FLOOR_D / 2;
export const Z1 = FLOOR_D / 2;
/** Top of the floor / height of the walls. */
export const T = 0.085;
export const H = 3.3;
/** Middle of the bay's gate, where pallets and the lorry go. */
export const LANE_X = X0 + 1.5;
/** Where a pallet is loaded. */
export const PALLET_Z = Z1 - 1.7;

export const kit = (f: (k: Kit) => void): Geoms => {
  const k = new Kit();
  f(k);
  return k.build();
};

export type Hole = [centre: number, sill: number, width: number, height: number];
/** Windows of the back wall (from its left end), and of the left wall (from the front). */
export const BACK: Hole[] = [0, 1, 2, 3, 4].map((i) => [1.8 + i * 3.6, 0.95, 2.6, 1.85]);
const GATE_IN = Z1 - (Z0 + INTAKE[3] + 0.5);
export const LEFT: Hole[] = [[3.7, 0.95, 3, 1.85], [GATE_IN, 0, 1.4, 1.6]];
const FRONT: Hole[] = [[LANE_X - X0, 0, 2.5, 2.2], [6.3, 0.95, 2.6, 1.85], [10.5, 0.95, 2.6, 1.85], [14.7, 0.95, 2.6, 1.85]];
const RIGHT: Hole[] = [[3, 0.95, 2.6, 1.85], [9, 0.95, 2.6, 1.85]];

/** A brick wall along X from the origin, seen from +Z; `lit`: seen from outside, its windows glow. */
export function brickWall(k: Kit, len: number, holes: Hole[], lit = false): void {
  const th = 0.26, rowH = 0.15, bw = 0.42;
  const free = (a: number, b: number, y0: number, y1: number) =>
    !holes.some(([c, s, w, h]) => b > c - w / 2 && a < c + w / 2 && y1 > s + 0.01 && y0 < s + h - 0.01);
  const xs = [0, len, ...holes.flatMap(([c, , w]) => [c - w / 2, c + w / 2])].sort((a, b) => a - b);
  for (let i = 0; i + 1 < xs.length; i++) {
    const a = xs[i], b = xs[i + 1], m = (a + b) / 2;
    if (b - a < 0.01) continue;
    const o = holes.find(([c, , w]) => Math.abs(m - c) < w / 2);
    if (!o) k.box('#a86f50', [m, H / 2, -th / 2], [b - a, H, th]);
    else {
      if (o[1] > 0.02) k.box('#a86f50', [m, o[1] / 2, -th / 2], [b - a, o[1], th]);
      k.box('#a86f50', [m, (o[1] + o[3] + H) / 2, -th / 2], [b - a, H - o[1] - o[3], th]);
    }
  }
  // Some bricks stand out in other tones.
  for (let r = 0; r < Math.floor(H / rowH); r++)
    for (let i = 0; i < Math.ceil(len / bw); i++) {
      const q = rnd(r * 91 + i * 17 + len);
      const a = i * bw + (r % 2 ? bw / 2 : 0) + 0.02, b = a + bw - 0.04, y = r * rowH;
      if (q < 0.5 || b > len || !free(a, b, y, y + rowH)) continue;
      k.box(['#b97c5a', '#c28a66', '#9c6348', '#cf9a74'][Math.floor(q * 97) % 4], [(a + b) / 2, y + rowH / 2, 0.004], [b - a, rowH - 0.03, 0.022]);
    }
  if (!lit) for (let i = 0; i + 1 < xs.length; i++) {
    const m = (xs[i] + xs[i + 1]) / 2;
    if (free(m, m, 0, 0.2)) k.box('#7b5a45', [m, 0.12, 0.02], [xs[i + 1] - xs[i], 0.24, 0.05]);
  }
  k.box(C.cream, [len / 2, H + 0.04, -th / 2], [len + 0.06, 0.1, th + 0.12]);
  for (const [c, s, w, h] of holes) {
    for (const e of [-1, 1]) k.box(C.cream, [c + (e * w) / 2, s + h / 2, -th / 2], [0.09, h, th + 0.06]);
    k.box(C.cream, [c, s + h, -th / 2], [w + 0.18, 0.1, th + 0.08]);
    if (s < 0.1) continue; // a gate
    k.box(C.cream, [c, s, -th / 2 + 0.05], [w + 0.24, 0.07, th + 0.2]);
    const n = Math.round(w / 0.55);
    for (let i = 1; i < n; i++) k.box(C.teal, [c - w / 2 + (i * w) / n, s + h / 2, -th / 2], [0.045, h, 0.05]);
    for (let i = 1; i < 4; i++) k.box(C.teal, [c, s + (i * h) / 4, -th / 2], [w, 0.045, 0.05]);
    if (lit) k.as('glow', () => k.box('#ffc46b', [c, s + h / 2, -0.2], [w - 0.04, h - 0.04, 0.02]));
  }
}

function yard(k: Kit): void {
  const W = FLOOR_W + 5, D = FLOOR_D + 7.6, cz = 2;
  k.box('#8c6b4a', [0, -0.55, cz], [W, 0.7, D]);
  k.box('#86984f', [0, -0.13, cz], [W, 0.18, D]);
  k.box('#bdb4a4', [LANE_X, -0.03, Z1 + 2.95], [4.4, 0.06, 5.7]);
  k.box('#cfc6b6', [3, -0.03, Z1 + 1.3], [11, 0.05, 1.3]);
  for (let i = 0; i < 5; i++) k.box('#a89f8f', [LANE_X - 2 + i, 0.002, Z1 + 2.95], [0.03, 0.004, 5.7]);
  k.box('#bdb4a4', [X0 - 1.2, -0.03, Z0 + INTAKE[3] + 0.5], [2.3, 0.06, 2.2]);
  for (let i = 0; i < 130; i++) {
    const x = (rnd(i) - 0.5) * (W - 0.6), z = cz + (rnd(i + 200) - 0.5) * (D - 0.6);
    if ((Math.abs(x) < X1 + 0.5 && z < Z1 + 2.1 && z > Z0 - 0.5) || (Math.abs(x - LANE_X) < 2.4 && z > Z1) || (x < X0 && Math.abs(z - Z0 - 3.5) < 1.3)) continue;
    k.add(new THREE.ConeGeometry(0.05, 0.16, 4).translate(x, 0.03, z), i % 3 ? '#6f8440' : '#a3b05c');
    if (i % 5 === 0) k.add(new THREE.IcosahedronGeometry(0.05, 0).translate(x + 0.12, 0.08, z), ['#f3c9d2', '#ffe08a', '#ffffff'][i % 3]);
  }
  const trees: Array<[number, number, number, boolean]> = [
    [X1 + 1.4, -4.6, 2.8, false], [X1 + 1.5, 1.2, 1.9, true], [X1 + 1.2, 9.2, 2.6, true], [X0 - 1.4, 6.6, 2.2, false],
    [4.5, 10.2, 2, false], [X0 - 1.6, -6.4, 2.6, true], [-2, -7, 2.3, false], [5.2, -7, 2.1, true],
  ];
  trees.forEach(([x, z, h, pine], i) => tree(k, x, -0.04, z, h, pine, i + 2));
  k.at([5.6, 0, Z1 + 2.5], 0.1, () => {
    for (let i = 0; i < 3; i++) k.box(C.plankB, [0, 0.32, -0.12 + i * 0.12], [1.3, 0.04, 0.1]);
    for (const s of [-0.5, 0.5]) k.box(C.dark, [s, 0.15, 0], [0.06, 0.3, 0.32]);
  });
}

function floor(k: Kit): void {
  const TONES = ['#c99a68', '#c39262', '#cfa272', '#bd8b5a'];
  k.box('#6b5140', [0, 0, 0], [FLOOR_W + 0.5, 0.1, FLOOR_D + 0.5]);
  for (let i = 0; i < FLOOR_D * 3; i++) {
    const off = rnd(i) * 3;
    for (let j = 0; j * 3 - off < FLOOR_W; j++) {
      const a = Math.max(X0, X0 + j * 3 - off), b = Math.min(X1, X0 + (j + 1) * 3 - off);
      if (b - a > 0.05) k.box(TONES[Math.floor(rnd(i * 7 + j * 3) * 4)], [(a + b) / 2, 0.06, Z0 + (i + 0.5) / 3], [b - a - 0.02, 0.05, 0.318]);
    }
  }
  // The two fixed places are marked out in yellow.
  const mark = ([x0, z0, x1, z1]: readonly [number, number, number, number], open: string) => {
    const a = X0 + x0, b = X0 + x1 + 1, c = Z0 + z0, d = Z0 + z1 + 1, y = T + 0.004;
    if (!open.includes('n')) k.box('#efc04a', [(a + b) / 2, y, c], [b - a, 0.008, 0.06]);
    if (!open.includes('s')) k.box('#efc04a', [(a + b) / 2, y, d], [b - a, 0.008, 0.06]);
    k.box('#efc04a', [b, y, (c + d) / 2], [0.06, 0.008, d - c]);
  };
  mark(BAY, 's');
  mark(INTAKE, '');
  for (let i = 0; i < 8; i++) k.box(i % 2 ? C.dark : C.yellow, [LANE_X - 1.12 + i * 0.32, 0.09, Z1 + 0.14], [0.32, 0.03, 0.24]);
  // Pallet under the planks; the bay's roller table.
  k.box('#8a5a38', [X0 + 1, T + 0.045, Z0 + 1.95], [1.75, 0.09, 1.5]);
  const px = X0 + PORT[0] + 0.5, pz = Z0 + PORT[1] + 0.5;
  k.box('#4b8b86', [px, 0.52, pz], [0.96, 0.16, 0.96]);
  for (let i = 0; i < 6; i++) k.add(new THREE.CylinderGeometry(0.05, 0.05, 0.8, 8).rotateX(Math.PI / 2).translate(px - 0.38 + i * 0.152, 0.585, pz), '#c9ced3');
  for (const a of [-0.4, 0.4]) for (const b of [-0.4, 0.4]) k.box('#2b5c5b', [px + a, 0.26, pz + b], [0.08, 0.4, 0.08]);
}

/** Beams, clock, what is left of the near walls when they are down. */
function frame(k: Kit): void {
  for (let i = 0; i <= 5; i++) {
    const x = X0 + i * 3.6 + (i === 0 ? 0.1 : i === 5 ? -0.1 : 0);
    k.box('#6d4a33', [x, H / 2 + 0.05, Z0 + 0.1], [0.2, H, 0.16]);
    k.bar('#6d4a33', [x, H - 0.75, Z0 + 0.12], [x, H - 0.05, Z0 + 0.8], 0.12);
  }
  k.at([X0 + 0.03, 2.05, Z1 - 6.5], Math.PI / 2, () => {
    k.add(new THREE.CylinderGeometry(0.34, 0.34, 0.06, 24).rotateX(Math.PI / 2), '#efe6cf');
    k.add(new THREE.TorusGeometry(0.34, 0.04, 6, 24).translate(0, 0, 0.03), '#2b5c5b');
    k.box('#2f333a', [0, 0.09, 0.04], [0.035, 0.2, 0.01]);
    k.box('#2f333a', [0.08, 0, 0.04], [0.17, 0.035, 0.01]);
  });
  // Sills where the walls slide down; plants on the window sills.
  k.box('#a86f50', [X1 + 0.13, 0.12, 0], [0.26, 0.18, FLOOR_D + 0.5]);
  k.box(C.cream, [X1 + 0.13, 0.24, 0], [0.34, 0.07, FLOOR_D + 0.56]);
  const door = LANE_X + 1.25;
  k.box('#a86f50', [(door + X1) / 2 + 0.1, 0.12, Z1 + 0.13], [X1 - door + 0.2, 0.18, 0.26]);
  k.box(C.cream, [(door + X1) / 2 + 0.1, 0.24, Z1 + 0.13], [X1 - door + 0.3, 0.07, 0.34]);
  BACK.forEach(([c], i) => pot(k, X0 + c + (rnd(i + 3) - 0.5) * 1.4, 1.0, Z0 + 0.02, 0.55, i + 3));
}

export function pot(k: Kit, x: number, y: number, z: number, s: number, seed: number): void {
  k.cyl(['#d9674a', '#efe6cf', '#4b8b86'][seed % 3], [x, y, z], 0.17 * s, 0.12 * s, 0.26 * s, 10);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4 + seed, r = 0.1 + rnd(seed + i) * 0.16, h = 0.35 + rnd(seed * 3 + i) * 0.5;
    k.add(new THREE.ConeGeometry(0.075 * s, h * s, 4).translate(0, (h * s) / 2, 0).rotateZ(-r * 2.2).rotateY(a).translate(x, y + 0.24 * s, z), ['#5f7d3a', '#6f8d45', '#4c6b35', '#86a456'][i % 4]);
  }
}

/** Hanging lamps near the back and left walls (they light the hall, and don't hide the line). */
export const LAMPS: V3[] = [[-5.4, 2.6, -4.7], [0, 2.6, -4.7], [5.4, 2.6, -4.7]];

export interface HallGeoms {
  still: Geoms;
  lamps: Geoms;
  strings: Geoms;
  roof: Geoms;
  front: Geoms;
  right: Geoms;
}
export const ROOFS = 5;
const RISE = 1.35;
let cache: HallGeoms | null = null;
export function hallGeoms(): HallGeoms {
  if (cache) return cache;
  const bay = FLOOR_W / ROOFS;
  cache = {
    still: kit((k) => {
      yard(k);
      floor(k);
      k.at([X0, 0.03, Z0], 0, () => brickWall(k, FLOOR_W, BACK));
      k.at([X0, 0.03, Z1], Math.PI / 2, () => brickWall(k, FLOOR_D, LEFT));
      frame(k);
    }),
    lamps: kit((k) => {
      for (const [x, y, z] of LAMPS) {
        k.bar('#3a332e', [x, y + 0.2, z], [x, y + 0.75, z], 0.018);
        k.bar('#3a332e', [x, H, Z0], [x, y + 0.75, z], 0.04);
        k.cyl('#2b5c5b', [x, y, z], 0.07, 0.34, 0.22, 16);
        k.cyl('#efe6cf', [x, y + 0.2, z], 0.06, 0.08, 0.08, 10);
        k.as('glow', () => k.add(new THREE.SphereGeometry(0.11, 12, 8).translate(x, y - 0.01, z), '#ffe3a0'));
      }
    }),
    strings: kit((k) => {
      for (let b = 0; b < ROOFS; b++) {
        const n = 9, a = X0 + b * bay;
        const at = (t: number): V3 => [a + bay * t, 3.12 - 1.4 * t * (1 - t), Z0 + 0.85];
        for (let i = 0; i < n; i++) {
          k.bar('#3a332e', at(i / n), at((i + 1) / n), 0.018);
          const p = at((i + 0.5) / n);
          k.as('glow', () => k.add(new THREE.IcosahedronGeometry(0.05, 1).translate(p[0], p[1] - 0.05, p[2]), i % 2 ? '#ffd98a' : '#ffc27a'));
        }
      }
    }),
    roof: kit((k) => {
      const D = FLOOR_D + 0.7, tilt = Math.atan2(RISE, bay), hyp = Math.hypot(RISE, bay);
      k.box('#66707a', [bay / 2, RISE / 2, 0], [hyp + 0.05, 0.1, D], [0, 0, tilt]);
      for (let i = 0; i <= 18; i++) k.box('#565f69', [bay / 2 - 0.03, RISE / 2 + 0.07, -D / 2 + 0.08 + (i * (D - 0.16)) / 18], [hyp, 0.05, 0.07], [0, 0, tilt]);
      for (const s of [-1, 1]) {
        k.plate(C.brick, [[0.1, 0], [bay - 0.05, 0], [bay - 0.05, RISE - 0.05]], 0.16, [0, 0, s * (D / 2 - 0.35)]);
        k.box(C.cream, [bay / 2, RISE / 2 + 0.02, s * (D / 2)], [hyp + 0.05, 0.16, 0.06], [0, 0, tilt]);
      }
      k.as('glow', () => {
        for (let i = 0; i < 16; i++) k.box(rnd(i) > 0.4 ? '#ffd68a' : '#eeb260', [bay, 0.62, -D / 2 + 0.5 + (i * (D - 1)) / 15], [0.04, 0.95, (D - 1) / 15 - 0.06]);
      });
      k.box(C.teal, [bay + 0.01, 0.12, 0], [0.08, 0.1, D - 0.3]);
      k.box(C.teal, [bay + 0.01, 1.12, 0], [0.08, 0.1, D - 0.3]);
      k.box(C.tealDark, [bay, RISE + 0.04, 0], [0.2, 0.1, D + 0.05]);
    }),
    front: kit((k) => k.at([X0, 0.03, Z1 + 0.26], 0, () => brickWall(k, FLOOR_W, FRONT, true))),
    right: kit((k) => k.at([X1 + 0.26, 0.03, Z1], Math.PI / 2, () => brickWall(k, FLOOR_D, RIGHT, true))),
  };
  return cache;
}

/** Direction to the sun: low, through the back and left windows. */
export const SUN = new THREE.Vector3(-0.62, 0.8, -0.62).normalize();

/** Shafts of light through the windows. */
export function sunbeams(): THREE.BufferGeometry {
  const pos: number[] = [], a: number[] = [];
  const beam = (corners: V3[]) => {
    const far = corners.map((c) => new THREE.Vector3(...c).addScaledVector(SUN, -(c[1] - T) / SUN.y));
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, p = corners[i], q = corners[j], c = far[i], d = far[j];
      pos.push(...p, ...q, c.x, c.y, c.z, ...q, d.x, d.y, d.z, c.x, c.y, c.z);
      a.push(1, 1, 0.15, 1, 0.15, 0.15);
    }
  };
  for (const [c, s, w, h] of BACK) beam([[X0 + c - w / 2, s, Z0], [X0 + c + w / 2, s, Z0], [X0 + c + w / 2, s + h, Z0], [X0 + c - w / 2, s + h, Z0]]);
  const [c, s, w, h] = LEFT[0], z = Z1 - c;
  beam([[X0, s, z - w / 2], [X0, s, z + w / 2], [X0, s + h, z + w / 2], [X0, s + h, z - w / 2]]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('a', new THREE.Float32BufferAttribute(a, 1));
  return g;
}
