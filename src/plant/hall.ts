/**
 * hall — the hall of the power plant and what is around it: brick walls, tiled
 * floor (dark at the coal), the coal's bunker, the town board and the big gauge
 * on the back wall; outside the coal yard, the chimney, the transformer with its
 * pylon, and the cooling tower with its pond once it is bought. Built once
 * (modelKit); PlantStage puts it together.
 *
 * World units = tiles; the hall's middle is the origin.
 */

import * as THREE from 'three';
import { BUNKER, HALL_D, HALL_W } from '../sim/plant';
import { Kit, rnd, type Geoms, type V3 } from '../render/modelKit';
import { C, tree } from '../render/modelParts';
import { H, T, brickWall, kit, pot, type Hole } from '../factory/hall';
import { BRASS, COP, CREAM, IRON, IRON_D, RED, TEAL, TEAL_D, WAT, cylX, cylZ, flat } from './models';

export { H, T, kit as kitOf };
export const X0 = -HALL_W / 2;
export const X1 = HALL_W / 2;
export const Z0 = -HALL_D / 2;
export const Z1 = HALL_D / 2;

const BACK: Hole[] = [[6.3, 0.95, 2.4, 1.85], [15.6, 0.95, 2.6, 1.85]];
/** The coal comes in through the left wall. */
const LEFT: Hole[] = [[2.6, 0.95, 2.6, 1.85], [6.4, 0.95, 2.6, 1.85], [HALL_D - 1.5, 0.9, 1.7, 1.5]];
const FRONT: Hole[] = [[2.6, 0.95, 2.6, 1.85], [6.6, 0.95, 2.6, 1.85], [10.6, 0, 1.8, 2.2], [14.7, 0.95, 2.6, 1.85]];
const RIGHT: Hole[] = [[3, 0.95, 2.6, 1.85], [9, 0.95, 2.6, 1.85]];
/** Middle of the town board and of the gauge, on the back wall. */
export const BOARD: V3 = [2.1, 2.0, Z0 + 0.09];
export const DIAL: V3 = [-0.78, 2.15, Z0 + 0.1];
export const DIAL_R = 0.62;
export const CHIMNEY: V3 = [-6.4, 0, Z0 - 2];
export const CHIMNEY_H = 6.4;
export const TOWER: V3 = [X1 + 4.6, 0, -3.2];
const POND: V3 = [X1 + 4.4, 0, 4.6];

const LUMPS = ['#33343a', '#26272c', '#45464d', '#2d2e33'];
/** A heap of coal: middle, its radius, how many lumps. */
export function heap(k: Kit, x: number, y: number, z: number, r: number, n: number, seed: number, size = 1): void {
  k.add(flat(new THREE.ConeGeometry(r * 0.95, r * 0.6, 12).translate(x, y + r * 0.3, z)), '#2a2b30');
  for (let i = 0; i < n; i++) {
    const a = i * 2.4 + seed, d = r * Math.sqrt((i + 0.4) / n);
    k.add(new THREE.IcosahedronGeometry((0.1 + rnd(seed + i) * 0.1) * size, 0).rotateY(a).translate(x + Math.cos(a) * d, y + (1 - d / r) * r * 0.62 + 0.03, z + Math.sin(a) * d), LUMPS[i % 4]);
  }
}

/** The coal in the yard. */
function pile(k: Kit): void {
  heap(k, X0 - 4.9, 0, -2.6, 1.75, 150, 3);
  heap(k, X0 - 2.2, 0, 0.1, 0.95, 50, 9);
}

function yard(k: Kit): void {
  const xa = X0 - 7.4, xb = X1 + 8.2, za = Z0 - 4, zb = Z1 + 4, W = xb - xa, D = zb - za, cx = (xa + xb) / 2;
  k.box('#7a4629', [cx, -0.75, 0], [W - 0.06, 0.8, D - 0.06]);
  k.box('#8a5433', [cx, -0.3, 0], [W - 0.03, 0.3, D - 0.03]);
  k.box('#9aa554', [cx, -0.12, 0], [W, 0.16, D]);
  // Coal yard with its paving, its fence (the coal itself: `pile`).
  k.box('#8f8578', [X0 - 3.6, -0.03, -1.9], [6.6, 0.05, 6.4]);
  k.box('#c9bfac', [X0 - 3.6, -0.025, 4], [6.8, 0.05, 3.2]);
  for (let i = 0; i < 7; i++) k.box('#b7ad9a', [X0 - 6.6 + i, 0.002, 4], [0.03, 0.006, 3.2]);
  for (let i = 0; i < 6; i++) k.box('#b48a5a', [X0 - 6.9, 0.38, -5 + i * 1.05], [0.12, 0.76, 1.0]);
  for (let i = 0; i < 6; i++) k.box('#b48a5a', [X0 - 6.3 + i * 1.05, 0.38, -5.35], [1.0, 0.76, 0.12]);
  // A path to the door, the slab of the transformer.
  k.box('#cfc6b6', [X0 + 10.6, -0.03, Z1 + 1.1], [2, 0.05, 1.5]);
  for (let i = 0; i < 4; i++) k.box('#d8cfba', [X0 + 10.6 + (rnd(i) - 0.5) * 0.3, -0.02, Z1 + 2.25 + i * 0.6], [1.3 + rnd(i + 4) * 0.3, 0.05, 0.46], [0, (rnd(i + 8) - 0.5) * 0.2, 0]);
  for (let i = 0; i < 170; i++) {
    const x = cx + (rnd(i) - 0.5) * (W - 0.6), z = (rnd(i + 200) - 0.5) * (D - 0.6);
    if ((x > X0 - 7.2 && x < X1 + 0.5 && Math.abs(z) < Z1 + 0.5) || (x < X0 && z > 2) || Math.hypot(x - TOWER[0], z - TOWER[2]) < 2.6 || Math.hypot(x - POND[0], z - POND[2]) < 2.6 || (x > X1 && z > -0.4 && z < 2)) continue;
    k.add(new THREE.ConeGeometry(0.05, 0.16, 4).translate(x, 0.03, z), i % 3 ? '#7f9440' : '#b0b660');
    if (i % 5 === 0) k.add(new THREE.IcosahedronGeometry(0.05, 0).translate(x + 0.12, 0.08, z), ['#f1ede2', '#e8b440', '#d9674a'][i % 3]);
  }
  const trees: Array<[number, number, number, boolean]> = [
    [X0 - 6.4, Z0 - 2.6, 2.9, false], [X0 - 3.4, Z0 - 3, 2.3, true], [0.4, Z0 - 2.2, 2.6, false], [5.2, Z0 - 2.4, 2.9, false], [X1 + 1.6, Z0 - 2.2, 2.3, true],
    [X1 + 7.2, Z0 - 0.6, 2.6, false], [X1 + 1.6, Z1 + 2.6, 2.2, false], [X0 + 5.4, Z1 + 2.7, 1.9, false], [X0 - 5.6, Z1 + 2.6, 2.1, true],
  ];
  trees.forEach(([x, z, h, pine], i) => tree(k, x, -0.04, z, h, pine, i + 2));
  // Chimney.
  k.at(CHIMNEY, 0, () => {
    const h = CHIMNEY_H;
    k.cyl('#a4664a', [0, 0, 0], 0.42, 0.66, h, 14);
    k.wall('#8d5138', 0, -0.05, 0, [1.6, 0.85, 1.6]);
    k.box(CREAM, [0, 0.84, 0], [1.7, 0.1, 1.7]);
    for (const u of [0.55, 0.8]) k.cyl(CREAM, [0, h * u, 0], 0.68 - 0.24 * u, 0.7 - 0.24 * u, 0.24, 14);
    k.cyl(CREAM, [0, h - 0.05, 0], 0.54, 0.47, 0.26, 14);
    k.cyl('#2a2320', [0, h + 0.2, 0], 0.35, 0.35, 0.03, 12);
  });
  // Transformer behind its fence, a pylon and the wires to the hall.
  k.at([X1 + 2.4, 0, 0.9], 0, () => {
    k.box('#b9b0a0', [0, 0.02, 0], [2.1, 0.16, 1.9]);
    k.as('metal', () => {
      k.box('#6f8f6a', [0, 0.72, 0], [1.15, 1.1, 0.85]);
      for (let i = 0; i < 6; i++) for (const s of [-1, 1]) k.box('#5c7a58', [-0.45 + i * 0.18, 0.68, s * 0.53], [0.07, 0.9, 0.22]);
      cylX(k, '#83a37d', 0, 1.52, -0.15, 0.15, 0.15, 0.9, 12);
      for (const x of [-0.35, 0, 0.35]) {
        for (let j = 0; j < 3; j++) k.cyl('#a9563f', [x, 1.27 + j * 0.12, 0.2], 0.05, 0.1, 0.11, 9);
        k.add(new THREE.SphereGeometry(0.06, 8, 6).translate(x, 1.68, 0.2), BRASS);
      }
    });
    k.box('#f0c23e', [0, 0.85, 0.655], [0.34, 0.3, 0.02]);
    k.box(IRON_D, [0.025, 0.9, 0.668], [0.055, 0.15, 0.01], [0, 0, -0.4]);
    k.box(IRON_D, [-0.025, 0.81, 0.668], [0.055, 0.15, 0.01], [0, 0, -0.4]);
    for (const x of [-1.15, 1.15]) for (const z of [-1, 1]) k.box(CREAM, [x, 0.35, z], [0.08, 0.7, 0.08]);
    for (const y of [0.32, 0.6]) {
      for (const z of [-1, 1]) k.box(RED, [0, y, z], [2.3, 0.05, 0.04]);
      k.box(RED, [1.15, y, 0], [0.04, 0.05, 2]);
    }
  });
  k.at([X1 + 6, 0, 1], 0, () => {
    const at = (sx: number, sz: number, y: number): V3 => {
      const r = y < 4 ? 0.6 - (y / 4) * 0.44 : 0.16;
      return [sx * r, y, sz * r];
    };
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const, ys = [0, 1.2, 2.3, 3.2, 4, 4.8, 5.6];
    for (let i = 0; i < 4; i++) for (let j = 0; j + 1 < ys.length; j++) {
      const [ax, az] = q[i], [bx, bz] = q[(i + 1) % 4];
      k.bar('#7f868d', at(ax, az, ys[j]), at(ax, az, ys[j + 1]), 0.075);
      k.bar('#969da4', at(ax, az, ys[j]), at(bx, bz, ys[j + 1]), 0.035);
      k.bar('#969da4', at(bx, bz, ys[j]), at(ax, az, ys[j + 1]), 0.035);
    }
    for (const y of [4.2, 5.1]) {
      k.bar('#7f868d', [0, y, -1.2], [0, y, 1.2], 0.08);
      for (const s of [-1, 1]) for (let j = 0; j < 3; j++) k.cyl('#a9563f', [0, y - 0.18 - j * 0.1, s * 1.1], 0.04, 0.09, 0.08, 8);
    }
  });
  const wire = (a: V3, b: V3, sag: number) => {
    const at = (t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
    for (let i = 0; i < 8; i++) k.bar('#3a3d44', at(i / 8), at((i + 1) / 8), 0.028);
  };
  wire([X1 + 2.05, 1.75, 1.1], [X1 + 6, 3.9, -0.1], 0.3);
  wire([X1 + 2.75, 1.75, 1.1], [X1 + 6, 3.9, 2.1], 0.3);
  wire([X1, 3.1, 0.7], [X1 + 2.05, 1.75, 1.1], 0.12);
  wire([X1, 3.1, 1.2], [X1 + 2.75, 1.75, 1.1], 0.12);
  // The coal lorry, tipping.
  k.at([X0 - 3.2, 0, 4], 0, () => lorry(k), 0.72);
}

function lorry(k: Kit): void {
  k.box(IRON, [0, 0.42, 0], [4.4, 0.14, 0.7]);
  k.wall('#e0a63a', 1.75, 0.42, 0, [1.05, 1.15, 1.4], 0.85);
  k.box(CREAM, [1.73, 1.61, 0], [1.0, 0.09, 1.34]);
  k.box('#2f4a55', [2.285, 1.18, 0], [0.03, 0.44, 1.2]);
  for (const s of [-1, 1]) {
    k.box('#2f4a55', [1.88, 1.18, s * 0.705], [0.6, 0.4, 0.02]);
    k.as('glow', () => k.box('#fff0bd', [2.29, 0.72, s * 0.5], [0.03, 0.14, 0.2]));
    for (const x of [-1.65, -1.0, 1.65]) {
      cylZ(k, '#2f333a', x, 0.33, s * 0.58, 0.33, 0.24, 16);
      cylZ(k, CREAM, x, 0.33, s * 0.59, 0.16, 0.26, 10);
    }
  }
  const t = 0.42, L = 3.1, q = (u: number, v: number, z = 0): V3 => [Math.cos(t) * u - Math.sin(t) * v - 2.1, Math.sin(t) * u + Math.cos(t) * v + 0.55, z];
  k.box('#c9533c', q(L / 2, 0), [L, 0.1, 1.4], [0, 0, t]);
  for (const s of [-1, 1]) {
    k.box('#c9533c', q(L / 2, 0.36, s * 0.68), [L, 0.7, 0.07], [0, 0, t]);
    for (const u of [0.5, 1.5, 2.5]) k.box('#a63f2e', q(u, 0.36, s * 0.73), [0.09, 0.7, 0.06], [0, 0, t]);
  }
  k.box('#c9533c', q(L, 0.4), [0.08, 0.85, 1.4], [0, 0, t]);
  for (let i = 0; i < 24; i++) k.add(new THREE.IcosahedronGeometry(0.15 + rnd(i + 3) * 0.09, 0).translate(...q(0.2 + rnd(i) * 2.2, 0.2 + rnd(i + 40) * 0.2, (rnd(i + 80) - 0.5) * 1.1)), LUMPS[i % 4]);
  heap(k, -2.7, 0, 0, 0.7, 26, 4);
}

function floor(k: Kit): void {
  k.box('#cfc6b4', [0, 0, 0], [HALL_W + 0.5, 0.1, HALL_D + 0.5]);
  for (let i = 0; i < HALL_W; i++) for (let j = 0; j < HALL_D; j++) {
    const q = rnd(i * 13 + j * 7), hot = i <= BUNKER[2] + 3 && j <= BUNKER[3] + 1;
    const tones = hot ? ['#6f5a50', '#78625a', '#665148'] : (i + j) % 2 ? ['#efe3c8', '#e9dbbd', '#ece0c3'] : ['#d99b74', '#d18f68', '#d5956e'];
    k.box(tones[Math.floor(q * 3)], [X0 + i + 0.5, 0.06, Z0 + j + 0.5], [0.97, 0.05, 0.97]);
  }
  // The bunker: planks round the coal, open to the hall in the middle.
  const xb = X0 + BUNKER[2] + 1, zb = Z0 + BUNKER[3] + 1;
  for (let r = 0; r < 3; r++) {
    k.box(['#b48a5a', '#a97f50', '#bd9464'][r], [xb - 0.07, T + 0.13 + r * 0.25, Z0 + 0.5], [0.1, 0.22, 1]);
    k.box(['#a97f50', '#bd9464', '#b48a5a'][r], [X0 + 0.5, T + 0.13 + r * 0.25, zb - 0.07], [1, 0.22, 0.1]);
  }
  for (const [x, z] of [[xb - 0.07, Z0 + 1.02], [X0 + 1.02, zb - 0.07]]) k.box('#7a4a2e', [x, T + 0.45, z], [0.15, 0.9, 0.15]);
  for (const [a, b] of [[[xb, Z0 + 1.1], [xb, zb]], [[X0 + 1.1, zb], [xb, zb]]] as const) k.bar('#efc04a', [a[0], T + 0.005, a[1]], [b[0], T + 0.005, b[1]], 0.06, 0.01);
}

function walls(k: Kit): void {
  k.at([X0, 0.03, Z0], 0, () => brickWall(k, HALL_W, BACK));
  k.at([X0, 0.03, Z1], Math.PI / 2, () => brickWall(k, HALL_D, LEFT));
  for (let i = 0; i <= 4; i++) {
    const x = X0 + i * 4.5 + (i === 0 ? 0.1 : i === 4 ? -0.1 : 0);
    k.box(TEAL_D, [x, H / 2 + 0.05, Z0 + 0.1], [0.17, H, 0.16]);
    k.box(TEAL, [x, 0.25, Z0 + 0.12], [0.28, 0.32, 0.24]);
    k.bar(TEAL_D, [x, H - 0.75, Z0 + 0.12], [x, H - 0.05, Z0 + 0.8], 0.1);
  }
  // What is left of the near walls when they are down.
  k.box('#a86f50', [X1 + 0.13, 0.12, 0], [0.26, 0.18, HALL_D + 0.5]);
  k.box(C.cream, [X1 + 0.13, 0.24, 0], [0.34, 0.07, HALL_D + 0.56]);
  for (const [a, b] of [[X0 - 0.25, X0 + 9.7], [X0 + 11.5, X1 + 0.25]]) {
    k.box('#a86f50', [(a + b) / 2, 0.12, Z1 + 0.13], [b - a, 0.18, 0.26]);
    k.box(C.cream, [(a + b) / 2, 0.24, Z1 + 0.13], [b - a + 0.06, 0.07, 0.34]);
  }
  // The town, lit as well as it is supplied (its windows: PlantStage).
  k.at(BOARD, 0, () => {
    k.box('#6d4a33', [0, 0, -0.03], [3.44, 1.6, 0.08]);
    k.box('#22303f', [0, 0, 0.02], [3.24, 1.4, 0.03]);
    HOUSES.forEach((h, j) => k.box(['#3d5268', '#4a617a', '#36495d'][j % 3], [houseX(j), -0.68 + h / 2, 0.045], [0.32, h, 0.03]));
    k.add(new THREE.SphereGeometry(0.1, 12, 8).scale(1, 1, 0.3).translate(-1.35, 0.5, 0.04), '#e9e2c4');
  });
  // The gauge: dark, green, red.
  k.at(DIAL, 0, () => {
    k.as('metal', () => cylZ(k, BRASS, 0, 0, 0, DIAL_R, 0.12, 32));
    cylZ(k, '#f7f1df', 0, 0, 0.055, DIAL_R * 0.87, 0.03, 32);
    for (let i = 0; i <= 20; i++) {
      const a = dialAt(i / 20), big = i % 5 === 0;
      k.box(i < 7 ? '#5d6a78' : i > 15 ? RED : '#4f9d62', [Math.cos(a) * DIAL_R * 0.7, Math.sin(a) * DIAL_R * 0.7, 0.075], [big ? 0.12 : 0.08, big ? 0.035 : 0.045, 0.01], [0, 0, a]);
    }
    k.as('metal', () => k.pipe(COP, [[0, -DIAL_R, 0], [0, -1.35, 0], [0.55, -1.35, 0]], 0.045, 0.12));
  });
  for (const [x, z, s, i] of [[X1 - 0.55, Z0 + 0.2, 0.55, 4], [X0 + 6.3, Z0 + 0.02, 0.5, 5]] as const) pot(k, x, i === 4 ? 1.0 : 1.0, z - (i === 4 ? 0.18 : 0), s, i);
}
/** Angle of the gauge's hand for a pressure 0–1. */
export const dialAt = (p: number): number => 3.93 - p * 4.71;
export const HOUSES = [0.42, 0.66, 0.54, 0.94, 0.74, 1.08, 0.62, 0.86, 0.48];
export const houseX = (j: number): number => -1.42 + j * 0.355;

export const LAMPS: V3[] = [[-4.4, 2.75, -4.6], [4.6, 2.75, -4.6], [8, 2.75, -4.6]];

export interface PlantHall {
  still: Geoms;
  pile: Geoms;
  lamps: Geoms;
  roof: Geoms;
  front: Geoms;
  right: Geoms;
  tower: Geoms;
}
export const ROOFS = 5;
const RISE = 1.35;
let cache: PlantHall | null = null;
export function plantHall(): PlantHall {
  if (cache) return cache;
  const bay = HALL_W / ROOFS;
  return (cache = {
    pile: kit(pile),
    still: kit((k) => {
      yard(k);
      floor(k);
      walls(k);
    }),
    lamps: kit((k) => {
      for (const [x, y, z] of LAMPS) {
        k.bar('#3a332e', [x, y + 0.2, z], [x, y + 0.6, z], 0.018);
        k.bar('#3a332e', [x, H, Z0], [x, y + 0.6, z], 0.04);
        k.cyl(TEAL_D, [x, y, z], 0.07, 0.34, 0.22, 16);
        k.as('glow', () => k.add(new THREE.SphereGeometry(0.11, 12, 8).translate(x, y - 0.01, z), '#ffe3a0'));
      }
    }),
    roof: kit((k) => {
      const D = HALL_D + 0.7, tilt = Math.atan2(RISE, bay), hyp = Math.hypot(RISE, bay);
      k.box('#5d6b72', [bay / 2, RISE / 2, 0], [hyp + 0.05, 0.1, D], [0, 0, tilt]);
      for (let i = 0; i <= 18; i++) k.box('#4f5c63', [bay / 2 - 0.03, RISE / 2 + 0.07, -D / 2 + 0.08 + (i * (D - 0.16)) / 18], [hyp, 0.05, 0.07], [0, 0, tilt]);
      for (const s of [-1, 1]) k.plate(C.brick, [[0.1, 0], [bay - 0.05, 0], [bay - 0.05, RISE - 0.05]], 0.16, [0, 0, s * (D / 2 - 0.35)]);
      k.as('glow', () => {
        for (let i = 0; i < 16; i++) k.box(rnd(i) > 0.4 ? '#ffd68a' : '#eeb260', [bay, 0.62, -D / 2 + 0.5 + (i * (D - 1)) / 15], [0.04, 0.95, (D - 1) / 15 - 0.06]);
      });
      k.box(TEAL_D, [bay, RISE + 0.04, 0], [0.2, 0.1, D + 0.05]);
    }),
    front: kit((k) => k.at([X0, 0.03, Z1 + 0.26], 0, () => brickWall(k, HALL_W, FRONT, true))),
    right: kit((k) => k.at([X1 + 0.26, 0.03, Z1], Math.PI / 2, () => brickWall(k, HALL_D, RIGHT, true))),
    tower: kit((k) => {
      const at = (u: number) => 1.05 + 0.68 * (Math.abs(u - 0.74) / 0.74) ** 1.8, h = 4.2;
      k.at(TOWER, 0, () => {
        const pts = Array.from({ length: 15 }, (_, i) => new THREE.Vector2(at(i / 14), 0.55 + (i / 14) * h));
        k.add(flat(new THREE.LatheGeometry(pts, 22)), '#f0e7d2', undefined, (_x, y) => 0.86 + 0.14 * Math.min(1, y / 4));
        k.add(flat(new THREE.CylinderGeometry(at(0.96) + 0.03, at(0.88) + 0.03, 0.34, 22, 1, true).translate(0, 0.55 + 0.92 * h, 0)), RED);
        k.ring(CREAM, [0, 0.55 + h, 0], at(1), 0.05, 24);
        k.cyl('#5c5a58', [0, 0.4 + h, 0], at(1) - 0.04, at(1) - 0.04, 0.02, 20);
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          for (const s of [-0.19, 0.19]) k.bar('#d8cfba', [Math.cos(a) * 1.85, 0.05, Math.sin(a) * 1.85], [Math.cos(a + s) * 1.72, 0.62, Math.sin(a + s) * 1.72], 0.075);
        }
        k.cyl('#b9b0a0', [0, -0.05, 0], 2.08, 2.12, 0.2, 28);
        k.cyl('#57aab5', [0, 0.13, 0], 1.95, 1.95, 0.03, 28);
      });
      // Its pipes from the hall, its pond, and those who like the warm water.
      k.as('metal', () => {
        k.pipe(WAT, [[X1 + 0.2, 0.3, -2.9], [TOWER[0] - 1.9, 0.3, -2.9]], 0.12);
        k.pipe('#7fc4dc', [[X1 + 0.2, 0.3, -3.5], [TOWER[0] - 1.9, 0.3, -3.5]], 0.12);
        k.pipe(WAT, [[TOWER[0] + 1.4, 0.2, TOWER[2] + 1.4], [TOWER[0] + 1.4, 0.2, 2.2], [POND[0] + 0.9, 0.05, 3.3]], 0.12, 0.3);
      });
      k.add(new THREE.CircleGeometry(1, 36).rotateX(-Math.PI / 2).scale(2.3, 1, 1.75).translate(POND[0], -0.028, POND[2]), '#4fa3ad');
      for (let i = 0; i < 24; i++) {
        const a = i * 0.262, r = 1.02 + rnd(i) * 0.05;
        k.add(new THREE.IcosahedronGeometry(0.12 + rnd(i + 9) * 0.1, 0).scale(1.3, 0.7, 1).rotateY(i).translate(POND[0] + Math.cos(a) * 2.33 * r, 0, POND[2] + Math.sin(a) * 1.78 * r), ['#b9b2a4', '#a39c8f', '#cbc4b4'][i % 3]);
      }
    }),
  });
}

/** Ducks on the pond, swimming round. */
export const duck = (small: boolean): Geoms =>
  kit((k) => {
    const c = small ? '#f3cf5b' : '#f4efe2';
    k.add(new THREE.SphereGeometry(0.2, 9, 6).scale(1.4, 0.75, 0.9).translate(0, 0.08, 0), c);
    k.add(new THREE.SphereGeometry(0.12, 8, 6).translate(0.22, 0.3, 0), c);
    k.box('#e58a2c', [0.36, 0.28, 0], [0.12, 0.05, 0.09]);
    k.box(c, [-0.28, 0.18, 0], [0.14, 0.1, 0.12], [0, 0, 0.6]);
  });
export const pondAt = (a: number, r: number): V3 => [POND[0] + Math.cos(a) * 2.1 * r, -0.02, POND[2] + Math.sin(a) * 1.55 * r];
