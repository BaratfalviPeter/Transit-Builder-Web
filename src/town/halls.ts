/**
 * The city's levels to look at: the town hall of each, the empty plot with the
 * building site on it, and what a holiday needs (garlands, stalls, people).
 * In cell units round the middle of the square, y = 0 the grass.
 */

import * as THREE from 'three';
import { rnd, type Geoms, type Kit, type V3 } from '../render/modelKit';
import { crate, gable, girder, lamp, mast, tree } from '../render/modelParts';
import { cylZ, flat } from '../plant/models';
import { cached, hall, kit } from './models';

const CREAM = '#efe6cf', LIT = '#ffd98a', GLASS = '#6fa9bd', DARK = '#3a3d44', RED = '#c8493a', TEAL = '#3b7d7a', GOLD = '#e6b64a', WOOD = '#8a5a38', STONE = '#cfc4ae', WHITE = '#f6f2e9', BEAM = '#dba766';

const ball = (k: Kit, c: string, p: V3, r: number, d = 1) => k.add(flat(new THREE.IcosahedronGeometry(r, d)).translate(...p), c);
const dome = (k: Kit, c: string, p: V3, r: number, tall: number, seg: number) => k.add(flat(new THREE.SphereGeometry(r, seg, 8, 0, Math.PI * 2, 0, Math.PI / 2)).scale(1, tall, 1).translate(...p), c);
/** Rows of windows on a front (+Z), `lit` of them with light. */
function wins(k: Kit, x: number, y: number, z: number, w: number, h: number, nx: number, ny: number, s: V3, seed = 1, lit = 0.45): void {
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const u = x + (nx > 1 ? (i / (nx - 1) - 0.5) * w : 0), v = y + (ny > 1 ? (j / (ny - 1)) * h : 0);
      k.box(CREAM, [u, v, z + 0.008], [s[0] + 0.05, s[1] + 0.05, 0.02]);
      k.as('glow', () => k.box(rnd(seed + i * 7 + j * 13) < lit ? LIT : GLASS, [u, v, z + 0.018], [s[0], s[1], 0.02]));
    }
}
function square(k: Kit): void {
  k.box('#e6d3b4', [0, 0.015, 0], [2.94, 0.03, 2.94]);
  for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) if ((i + j) % 2) k.box('#dcbf9f', [-1.2 + i * 0.4, 0.032, -1.2 + j * 0.4], [0.39, 0.012, 0.39]);
}
/** A clock on all four sides of a tower. */
function clock(k: Kit, y: number, r: number, d: number): void {
  for (let q = 0; q < 4; q++)
    k.at([0, y, 0], (q * Math.PI) / 2, () => {
      cylZ(k, '#c9973a', 0, 0, d, r * 1.2, 0.03, 20);
      cylZ(k, '#fffaf0', 0, 0, d + 0.018, r, 0.02, 20);
      k.box(DARK, [0, r * 0.32, d + 0.032], [0.02, r * 0.75, 0.008]);
      k.box(DARK, [r * 0.25, 0, d + 0.032], [r * 0.6, 0.02, 0.008]);
    });
}
function fountain(k: Kit, z: number, s: number, tiers = 1): void {
  k.at([0, 0.03, z], 0, () => {
    k.cyl(STONE, [0, 0, 0], 0.4, 0.43, 0.11, 22);
    k.cyl('#7ecbd0', [0, 0.1, 0], 0.35, 0.35, 0.02, 22);
    k.cyl(STONE, [0, 0.03, 0], 0.05, 0.08, 0.3, 10);
    for (let i = 0; i < tiers; i++) k.cyl('#c8ecec', [0, 0.3 + i * 0.16, 0], 0.16 - i * 0.05, 0.05, 0.05, 12);
    k.cyl('#eefafa', [0, 0.3 + tiers * 0.13, 0], 0.01, 0.05, 0.2, 7);
  }, s);
}
function flag(k: Kit, x: number, y: number, z: number, c: string, h: number): void {
  k.bar('#e9e2d0', [x, y, z], [x, y + h, z], 0.02);
  k.box(c, [x + 0.12, y + h - 0.08, z], [0.24, 0.14, 0.012]);
}

// ---------------------------------------------------------------- the town halls

const village = () =>
  kit((k) => {
    square(k);
    gable(k, 0, 0.03, -0.55, [1.35, 0.5, 0.75], 0.36, { wall: '#e9d3a8', foot: '#b7a88e', roof: '#a3683f', rib: '#8a5633', trim: CREAM }, 0.08);
    wins(k, 0, 0.32, -0.175, 0.95, 0, 4, 1, [0.13, 0.17, 0]);
    k.box(WOOD, [0, 0.2, -0.165], [0.2, 0.34, 0.03]);
    for (const x of [-0.1, 0.1]) for (const z of [-0.65, -0.45]) k.bar(WOOD, [x, 0.8, z], [x, 1.12, z], 0.035);
    k.cyl(RED, [0, 1.12, -0.55], 0.01, 0.22, 0.2, 4, Math.PI / 4);
    k.cyl(GOLD, [0, 0.93, -0.55], 0.03, 0.07, 0.1, 8);
    for (const x of [-1.05, 1.05]) tree(k, x, 0.03, 0.6, 0.6, false, x);
    k.cyl(STONE, [0, 0.03, 0.7], 0.2, 0.22, 0.16, 12);
    k.bar(WOOD, [-0.18, 0.1, 0.7], [-0.18, 0.5, 0.7], 0.03);
    k.bar(WOOD, [0.18, 0.1, 0.7], [0.18, 0.5, 0.7], 0.03);
    k.cyl('#a3683f', [0, 0.5, 0.7], 0.01, 0.3, 0.16, 4, Math.PI / 4);
  });

const city = () =>
  kit((k) => {
    square(k);
    k.at([0, 0.03, -0.6], 0, () => {
      for (const x of [-0.85, 0.85]) {
        gable(k, x, 0, 0, [0.95, 0.95, 1.0], 0.4, { wall: '#efdcb8', foot: '#b7a88e', roof: '#3f7d7a', rib: '#33696a', trim: CREAM }, 0.07);
        wins(k, x, 0.3, 0.5, 0.6, 0.38, 3, 2, [0.14, 0.2, 0], x + 4, 0.6);
      }
      k.wall('#efd3a4', 0, 0, 0.12, [0.85, 1.25, 0.95], 0.9);
      k.box(CREAM, [0, 1.27, 0.12], [0.95, 0.06, 1.05]);
      k.wall('#efd3a4', 0, 1.28, 0.05, [0.6, 1.05, 0.6]);
      k.box(CREAM, [0, 2.34, 0.05], [0.72, 0.07, 0.72]);
      k.at([0, 0, 0.05], 0, () => clock(k, 1.95, 0.17, 0.31));
      k.cyl('#3f7d7a', [0, 2.37, 0.05], 0.02, 0.5, 0.75, 4, Math.PI / 4);
      ball(k, GOLD, [0, 3.14, 0.05], 0.05);
      for (let i = 0; i < 4; i++) k.cyl(WHITE, [-0.33 + i * 0.22, 0.06, 0.68], 0.035, 0.045, 0.6, 10);
      k.box(CREAM, [0, 0.7, 0.66], [0.85, 0.08, 0.2]);
      k.box(WOOD, [0, 0.28, 0.605], [0.24, 0.44, 0.02]);
      k.box(STONE, [0, 0.03, 0.78], [0.95, 0.06, 0.3]);
    });
    fountain(k, 0.85, 1.1);
    for (const x of [-1.2, 1.2]) for (const z of [0.45, 1.2]) tree(k, x, 0.03, z, 0.62, false, x + z);
    for (const x of [-0.75, 0.75]) lamp(k, x, 0.03, 1.25, x > 0 ? -1 : 1, 0.55);
  });

const bigCity = () =>
  kit((k) => {
    square(k);
    k.at([0, 0.03, -0.6], 0, () => {
      k.wall('#f1e2c4', 0, 0, 0, [2.6, 1.15, 1.15], 0.86);
      k.box(CREAM, [0, 1.18, 0], [2.75, 0.09, 1.3]);
      wins(k, -0.88, 0.32, 0.575, 0.55, 0.5, 3, 2, [0.14, 0.24, 0], 1, 0.6);
      wins(k, 0.88, 0.32, 0.575, 0.55, 0.5, 3, 2, [0.14, 0.24, 0], 9, 0.6);
      for (let i = 0; i < 4; i++) k.box(STONE, [0, 0.03 + i * 0.05, 1.05 - i * 0.1], [1.2, 0.055, 0.35]);
      for (let i = 0; i < 6; i++) k.cyl(WHITE, [-0.45 + i * 0.18, 0.2, 0.72], 0.04, 0.05, 0.85, 10);
      k.box(CREAM, [0, 1.08, 0.68], [1.15, 0.1, 0.34]);
      k.plate(CREAM, [[-0.58, 0], [0.58, 0], [0, 0.28]], 0.32, [0, 1.13, 0.68]);
      k.cyl('#f1e2c4', [0, 1.2, 0], 0.46, 0.48, 0.42, 20);
      for (let i = 0; i < 10; i++) k.at([0, 1.42, 0], i * 0.628, () => k.as('glow', () => k.box(LIT, [0, 0, 0.47], [0.1, 0.2, 0.02])));
      k.ring(CREAM, [0, 1.62, 0], 0.48, 0.05, 24);
      dome(k, '#3f7d7a', [0, 1.64, 0], 0.48, 1.1, 24);
      k.cyl(CREAM, [0, 2.14, 0], 0.1, 0.12, 0.2, 10);
      k.cyl(GOLD, [0, 2.34, 0], 0.01, 0.12, 0.34, 10);
      for (const x of [-1.15, 1.15]) {
        k.wall('#efd3a4', x, 1.2, 0.2, [0.42, 0.5, 0.42]);
        k.cyl('#3f7d7a', [x, 1.7, 0.2], 0.02, 0.34, 0.46, 4, Math.PI / 4);
        flag(k, x, 2.1, 0.2, x > 0 ? RED : '#4f7fae', 0.4);
      }
    });
    fountain(k, 0.98, 1.1, 2);
    for (const x of [-1.25, 1.25]) for (const z of [0.6, 1.25]) tree(k, x, 0.03, z, 0.62, false, x + z);
    for (const x of [-0.7, 0.7]) lamp(k, x, 0.03, 1.3, x > 0 ? -1 : 1, 0.55);
  });

const countyTown = () =>
  kit((k) => {
    square(k);
    k.at([0, 0.03, -0.55], 0, () => {
      k.wall('#f6ead0', 0, 0, 0, [2.75, 1.45, 1.3], 0.87);
      k.box(CREAM, [0, 1.49, 0], [2.9, 0.1, 1.45]);
      for (const x of [-0.93, 0.93]) wins(k, x, 0.3, 0.65, 0.58, 0.85, 4, 3, [0.11, 0.22, 0], x + 3, 0.7);
      for (let i = 0; i < 5; i++) k.box(STONE, [0, 0.03 + i * 0.05, 1.18 - i * 0.1], [1.35, 0.055, 0.35]);
      for (let i = 0; i < 6; i++) k.cyl(WHITE, [-0.5 + i * 0.2, 0.25, 0.8], 0.045, 0.055, 1.05, 10);
      k.box(GOLD, [0, 1.33, 0.76], [1.28, 0.04, 0.4]);
      k.box(CREAM, [0, 1.4, 0.76], [1.25, 0.1, 0.38]);
      k.plate(CREAM, [[-0.63, 0], [0.63, 0], [0, 0.32]], 0.36, [0, 1.45, 0.76]);
      k.cyl('#f6ead0', [0, 1.5, 0], 0.6, 0.63, 0.62, 24);
      for (let i = 0; i < 12; i++) {
        k.at([0, 1.8, 0], (i * Math.PI) / 6, () => {
          k.as('glow', () => k.box(LIT, [0, 0, 0.61], [0.12, 0.32, 0.02]));
        });
        k.cyl(WHITE, [Math.cos((i * Math.PI) / 6 + 0.26) * 0.63, 1.54, Math.sin((i * Math.PI) / 6 + 0.26) * 0.63], 0.025, 0.03, 0.55, 6);
      }
      k.ring(GOLD, [0, 2.13, 0], 0.64, 0.05, 28);
      dome(k, GOLD, [0, 2.15, 0], 0.62, 1.15, 28);
      k.cyl(CREAM, [0, 2.8, 0], 0.13, 0.15, 0.28, 12);
      k.cyl(GOLD, [0, 3.08, 0], 0.01, 0.16, 0.5, 12);
      for (const x of [-1.2, 1.2]) for (const z of [-0.45, 0.45]) {
        k.wall('#efd3a4', x, 1.5, z, [0.4, 0.62, 0.4]);
        k.cyl('#3f7d7a', [x, 2.12, z], 0.02, 0.33, 0.55, 4, Math.PI / 4);
        ball(k, GOLD, [x, 2.69, z], 0.04);
        if (z > 0) {
          k.at([x, 0, z], 0, () => {
            cylZ(k, '#fffaf0', 0, 1.88, 0.2, 0.12, 0.02, 18);
            k.box(DARK, [0, 1.92, 0.215], [0.015, 0.08, 0.008]);
          });
          flag(k, x, 2.68, z, x > 0 ? RED : '#4f7fae', 0.45);
        }
      }
    });
    fountain(k, 1.12, 1.0, 3);
    for (const x of [-0.75, 0.75]) {
      k.cyl(STONE, [x, 0.03, 1.05], 0.13, 0.15, 0.3, 10);
      k.as('metal', () => {
        k.cyl(GOLD, [x, 0.33, 1.05], 0.05, 0.08, 0.26, 8);
        ball(k, GOLD, [x, 0.65, 1.05], 0.07);
      });
    }
    for (const x of [-1.28, 1.28]) for (const z of [0.55, 0.92, 1.3]) tree(k, x, 0.03, z, 0.5, true, x + z);
  });

/** The town hall of a level (1–5) and its square. */
export const hallAt = cached((level: number): Geoms => (level <= 1 ? village() : level === 2 ? hall() : level === 3 ? city() : level === 4 ? bigCity() : countyTown()));
/** How high the scaffold round it goes. */
export const hallTop = (level: number): number => [0, 1.25, 2.2, 2.9, 2.9, 3.3][level] ?? 3.3;

/** The scaffold round a new hall, one unit high (stretched to it). */
export const scaffold = cached(() =>
  kit((k) => {
    for (const x of [-1.5, -0.5, 0.5, 1.5]) for (const z of [-1.3, 0.25]) k.bar('#b8824c', [x, 0, z], [x, 1, z], 0.045);
    for (const y of [0.25, 0.5, 0.75, 0.98]) {
      for (const z of [-1.3, 0.25]) k.box('#d9a868', [0, y, z], [3.2, 0.014, 0.24]);
      for (const x of [-1.5, 1.5]) k.box('#d9a868', [x, y, -0.52], [0.24, 0.014, 1.6]);
    }
    for (let i = 0; i < 3; i++) k.bar('#b8824c', [-1.5 + i, i % 2 ? 0.5 : 0, 0.3], [-0.5 + i, i % 2 ? 0.75 : 0.25, 0.3], 0.03);
  }));

// ---------------------------------------------------------------- the empty plot, and the building site

/** The sign on the empty plot: a little house on it. */
export function board(k: Kit, x: number, z: number, a = 0, s = 1): void {
  k.at([x, 0, z], a, () => {
    for (const X of [-0.5, 0.5]) k.box(WOOD, [X, 0.42, 0], [0.07, 0.86, 0.07]);
    k.box('#c98d52', [0, 0.72, 0.03], [1.35, 0.56, 0.05]);
    k.box('#fbf3df', [0, 0.72, 0.06], [1.24, 0.45, 0.02]);
    k.box('#7ba05a', [-0.36, 0.72, 0.075], [0.3, 0.26, 0.01]);
    k.plate(RED, [[-0.2, 0], [0.2, 0], [0, 0.16]], 0.012, [-0.36, 0.82, 0.08]);
    for (const [y, w] of [[0.83, 0.55], [0.73, 0.46], [0.63, 0.5]]) k.box('#6b5a48', [0.2, y, 0.075], [w, 0.04, 0.01]);
    k.box(RED, [0, 1.03, 0.03], [1.42, 0.07, 0.12]);
  }, s);
}
/** A plot pegged out with string. */
export function rope(k: Kit, x0: number, z0: number, x1: number, z1: number): void {
  const P: Array<[number, number]> = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  P.forEach(([x, z], i) => {
    const [a, b] = P[(i + 1) % 4];
    k.box('#f4ead2', [x, 0.09, z], [0.035, 0.18, 0.035]);
    k.box(RED, [x, 0.19, z], [0.05, 0.05, 0.05]);
    k.bar('#fffaf0', [x, 0.15, z], [a, 0.15, b], 0.012);
  });
}
/** A house in the making: 0 its slab, 1 the frame, 2 with the first walls and tiles. */
export function frame(k: Kit, x: number, z: number, stage: number, a = 0): void {
  k.at([x, 0, z], a, () => {
    k.box('#d6cfc0', [0, 0.03, 0], [0.78, 0.06, 0.7]);
    if (!stage) return;
    for (const X of [-0.32, 0, 0.32]) for (const Z of [-0.27, 0.27]) k.bar(BEAM, [X, 0.05, Z], [X, 0.45, Z], 0.022);
    for (const Z of [-0.27, 0.27]) k.bar(BEAM, [-0.33, 0.45, Z], [0.33, 0.45, Z], 0.022);
    for (const X of [-0.32, -0.1, 0.1, 0.32]) for (const Z of [-0.3, 0.3]) k.bar(BEAM, [X, 0.45, Z], [X, 0.72, 0], 0.018);
    k.bar(BEAM, [-0.34, 0.72, 0], [0.34, 0.72, 0], 0.022);
    if (stage < 2) return;
    k.box('#efe0bd', [0, 0.24, -0.27], [0.64, 0.4, 0.03]);
    k.box('#efe0bd', [-0.32, 0.24, 0], [0.03, 0.4, 0.54]);
    for (let i = 0; i < 4; i++) k.box(RED, [0, 0.5 + i * 0.055, -0.25 + i * 0.062], [0.72, 0.02, 0.075], [-0.73, 0, 0]);
  });
}
/** One of them on its own: a home of the inside going up. */
export const houseFrame = cached((stage: number) => kit((k) => frame(k, 0, 0, stage)));
/** The builders' hut. */
export function hut(k: Kit, x: number, z: number, a: number, s = 1): void {
  k.at([x, 0, z], a, () => {
    k.box('#4f8f8b', [0, 0.32, 0], [1.3, 0.5, 0.55]);
    k.box(CREAM, [0, 0.59, 0], [1.4, 0.06, 0.65]);
    k.box(LIT, [-0.3, 0.36, 0.285], [0.3, 0.2, 0.02]);
    k.box(WOOD, [0.35, 0.28, 0.285], [0.2, 0.4, 0.02]);
    for (const X of [-0.42, 0.42]) cylZ(k, DARK, X, 0.07, 0.2, 0.08, 0.1, 10);
  }, s);
}
/** A stack of planks, five high. */
export function stack(k: Kit, x: number, z: number, seed: number): void {
  for (let y = 0; y < 5; y++) for (let q = 0; q < 4; q++) k.box((y + q + seed) % 3 ? BEAM : '#cf9651', [x - 0.2 + q * 0.13, 0.06 + y * 0.07, z], [0.115, 0.055, 0.92]);
}
export function crane(k: Kit, x: number, z: number, s = 1): void {
  k.at([x, 0, z], 0, () => {
    mast(k, '#f0b53c', [0, 0, 0], 0.14, 0.14, 4.4, 9, 0.028, 0.013);
    girder(k, '#f0b53c', [1.3, 4.5, -0.5], [-4.3, 4.5, 1.5], 0.12, 10, 0.024, 0.012);
    k.box('#6b6f78', [1.1, 4.3, -0.42], [0.5, 0.35, 0.4]);
    k.box('#f0b53c', [0, 4.35, 0.15], [0.3, 0.35, 0.3]);
    k.bar(DARK, [-3.2, 4.4, 1.1], [-3.2, 2.9, 1.1], 0.014);
    for (let q = 0; q < 4; q++) k.box(BEAM, [-3.2, 2.75 + (q % 2) * 0.06, 1.04 + Math.floor(q / 2) * 0.13], [0.9, 0.05, 0.11]);
  }, s);
}
/** Where the first houses will stand (as TownSim.found puts them), from the square's middle. */
export const PLOTS: ReadonlyArray<readonly [number, number]> = [[-6, 4], [-5, 2], [-3, 4], [-1, 4], [1, 4], [5, 2], [-4, -2], [-4, 0], [0, -4], [4, -1], [4, 1], [2, 6]];
/** How far a house of the site is at `u` (0–1): -1 only pegged out. */
export const houseStage = (i: number, u: number): number => (u > 0 ? Math.min(2, Math.max(-1, Math.floor(u * 4.6 - i * 0.24))) : -1);
/** So many steps the site is drawn in. */
export const SITE_STEPS = 16;
/** The plot inside: pegged out, then a building site, as far as `step` of SITE_STEPS. */
export const site = cached((step: number) =>
  kit((k) => {
    const u = step / SITE_STEPS, on = u > 0;
    const dirt = (x0: number, z0: number, x1: number, z1: number) => {
      const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.45), along = x0 !== x1;
      for (let i = 0; i <= n; i++) {
        const v = i / n, q = (rnd(i + x0 * 3 + z0) - 0.5) * 0.12;
        k.box(i % 3 ? '#b8976a' : '#c0a075', [x0 + (x1 - x0) * v + (along ? 0 : q), 0.012 + (i % 4) * 0.0012, z0 + (z1 - z0) * v + (along ? q : 0)], along ? [0.62, 0.012, 0.62 + q] : [0.62 + q, 0.012, 0.62]);
      }
    };
    dirt(-19.2, 3, 3, 3);
    if (on) {
      dirt(3, 3, 3, -3);
      dirt(-3, 3, -3, -3);
      dirt(-3, -3, 3, -3);
    } else {
      // The streets, chalked out.
      const dash = (x0: number, z0: number, x1: number, z1: number) => {
        const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 0.5);
        for (let i = 0; i < n; i++) k.box('#fffdf4', [x0 + ((x1 - x0) * (i + 0.4)) / n, 0.014, z0 + ((z1 - z0) * (i + 0.4)) / n], x0 !== x1 ? [0.28, 0.01, 0.05] : [0.05, 0.01, 0.28]);
      };
      for (const q of [-0.36, 0.36]) {
        dash(3 + q, 2.6, 3 + q, -3);
        dash(-3 + q, 2.6, -3 + q, -3);
        dash(-3, -3 + q, 3, -3 + q);
      }
      for (let i = 0; i < 9; i++) {
        const x = rnd(i + 40) * 12 - 6, z = -5.5 + rnd(i + 60) * 1.6;
        k.cyl('#8a6242', [x, 0, z], 0.09, 0.11, 0.1, 8);
        k.cyl('#d8b27c', [x, 0.1, z], 0.085, 0.085, 0.008, 8);
      }
    }
    PLOTS.forEach(([x, z], i) => {
      const s = houseStage(i, u);
      if (s < 0) rope(k, x - 0.42, z - 0.4, x + 0.42, z + 0.4);
      else frame(k, x, z, s, (i * Math.PI) / 2);
    });
    if (u < 0.12) rope(k, -1.45, -1.45, 1.45, 1.45);
    else k.box('#d6cfc0', [0, 0.03, -0.1], [2.9, 0.06, 2.6]);
    board(k, on ? -1.75 : 0, on ? 2.2 : 0.2, 0.25, on ? 0.75 : 1.25);
    hut(k, 5.6, 4.6, -0.5);
    if (!on) return;
    // Planks and crates: as much of them as has come.
    const planks = Math.round(14 * u), crates = Math.round(34 * u);
    for (let i = 0; i < 14; i++) {
      const x = -11.6 + (i % 7) * 0.62, z = 4.3 + Math.floor(i / 7) * 1.15;
      if (i < planks) stack(k, x, z, i);
      else k.box('#d9cfae', [x, 0.008, z], [0.5, 0.01, 0.92]);
    }
    for (let i = 0; i < crates; i++) {
      const l = i < 18 ? 0 : i < 28 ? 1 : 2, q = i - [0, 18, 28][l], w = 6 - l;
      crate(k, -9.1 + (q % w) * 0.4 + l * 0.2, 0.01 + l * 0.31, 0.3 + Math.floor(q / w) * 0.4 + l * 0.2, 0.3, 0);
    }
    for (const [x, z] of [[-4.7, 5.3], [1.9, 2.3], [6.2, 0.2]]) {
      k.cyl('#e9a13a', [x, 0.2, z], 0.12, 0.17, 0.26, 12);
      for (const d of [-0.12, 0.12]) k.bar(DARK, [x + d, 0, z], [x, 0.25, z], 0.03);
    }
    crane(k, 2.1, -1.9);
  }));

// ---------------------------------------------------------------- the holiday

const COATS: ReadonlyArray<readonly [string, string]> = [['#c9694f', '#5a3b28'], ['#5b86a8', '#d9a441'], ['#7c9a5b', '#33363d'], ['#e0a83a', '#7a4a2e'], ['#8d6a94', '#5a3b28'], ['#f1ede2', '#5a3b28']];
export const FOLK = COATS.length;
export const folk = cached((look: number) =>
  kit((k) => {
    const [coat, hat] = COATS[look];
    k.cyl('#3b3f4a', [0, 0, 0], 0.045, 0.05, 0.19, 6);
    k.cyl(coat, [0, 0.17, 0], 0.05, 0.085, 0.24, 8);
    ball(k, '#e3b48c', [0, 0.49, 0], 0.075);
    k.cyl(hat, [0, 0.52, 0], 0.04, 0.08, 0.06, 8);
    for (const s of [-1, 1]) k.bar(coat, [0, 0.38, s * 0.07], [0.05, 0.22, s * 0.1], 0.04);
  }));
export const STALLS = [RED, TEAL, GOLD, '#8d6a94'];
export const stall = cached((look: number) =>
  kit((k) => {
    k.box(WOOD, [0, 0.12, 0], [0.55, 0.22, 0.24]);
    for (const x of [-0.26, 0.26]) k.bar(WOOD, [x, 0, -0.14], [x, 0.55, -0.14], 0.025);
    for (let i = 0; i < 6; i++) k.box(i % 2 ? WHITE : STALLS[look], [-0.25 + i * 0.1, 0.55, 0.02], [0.1, 0.02, 0.44], [0.3, 0, 0]);
    for (let i = 0; i < 5; i++) ball(k, ['#e2543d', '#f0b53c', '#c98236'][i % 3], [-0.2 + i * 0.1, 0.26, 0], 0.04, 0);
  }));
/** A post for the garlands, a lamp at its top. */
export const post = cached(() =>
  kit((k) => {
    k.cyl('#6d5140', [0, 0, 0], 0.02, 0.03, 1.15, 6);
    k.as('glow', () => ball(k, '#ffe6a0', [0, 1.18, 0], 0.06));
  }));
/** A bulb, or a spark (white: painted). */
export const spark = cached(() => kit((k) => k.as('glow', () => ball(k, '#ffffff', [0, 0, 0], 0.034, 0))));
/** A street lamp. */
export const streetLamp = cached(() =>
  kit((k) => {
    k.bar('#4a4a55', [0, 0, 0], [0, 0.85, 0], 0.03);
    k.as('glow', () => ball(k, '#ffe9ad', [0, 0.9, 0], 0.09));
  }));
