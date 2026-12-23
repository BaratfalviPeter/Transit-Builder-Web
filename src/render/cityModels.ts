/**
 * cityModels — the town's buildings, in cell units (one lot = 1 × 1, front +Z,
 * ground y = 0): five levels (cottage, house, tenement with a shop, apartment
 * block, tower) in VARIANTS looks each. Built once with modelKit; CityBuildings
 * draws every kind instanced. Windows are flat quads in the 'glow' slot (drawn
 * with the city's own material, which lights up at night).
 */

import * as THREE from 'three';
import { Kit, rnd, type Geoms } from './modelKit';
import { C, gable, tree } from './modelParts';

export const LEVELS = 5;
export const VARIANTS = 4;

const GRASS = '#7f9a4c', PATH = '#cfc6b4', PAVING = '#c9c1b2', TRIM = '#f3ecdc', GLASS = '#5d8391', LIT = '#ffd57d', FRAME = '#f3ecdc';
const HOUSE = ['#efe2c4', '#e3a67c', '#c4d2cf', '#e9cf8b'], TILES = ['#a84a35', '#6b4a3c', '#3f706d', '#8c3f33'];
const BLOCK = ['#b5684a', '#dcc79c', '#9db3b5', '#c98b5c'], AWNING = ['#3b7d7a', '#c4452f', '#d9772f', '#4f7fae'];
const TOWER = ['#dcd8cc', '#8fa9b3', '#c08a63', '#b9c4bd'], ACCENT = ['#3b7d7a', '#c4452f', '#e3a72c', '#4f7fae'];

type Side = 0 | 1 | 2 | 3; // front, right, back, left

/** A flat rectangle on a wall: side, half depth of the building there, along / up, size. */
function quad(k: Kit, color: string, side: Side, half: number, u: number, y: number, w: number, h: number, off: number): void {
  k.add(new THREE.PlaneGeometry(w, h).translate(u, y, half + off).rotateY((side * Math.PI) / 2), color);
}
function win(k: Kit, side: Side, half: number, u: number, y: number, w: number, h: number, seed: number): void {
  quad(k, FRAME, side, half, u, y, w + 0.03, h + 0.03, 0.004);
  k.as('glow', () => quad(k, rnd(seed) < 0.3 ? LIT : GLASS, side, half, u, y, w, h, 0.008));
}
/** Rows of windows round a block: w × d wide, `n` per side; `skip` leaves out ground-floor front ones. */
function windows(k: Kit, w: number, d: number, y0: number, fh: number, floors: number, n: number, seed: number, size: [number, number], first = 0): void {
  for (let f = first; f < floors; f++)
    for (const s of [0, 1, 2, 3] as Side[]) {
      const len = s % 2 ? d : w, half = (s % 2 ? w : d) / 2;
      for (let i = 0; i < n; i++) win(k, s, half, ((i + 0.5) / n - 0.5) * (len - 0.06), y0 + fh * (f + 0.55), size[0], size[1], seed + f * 31 + s * 7 + i);
    }
}

function garden(k: Kit, v: number): void {
  k.box(GRASS, [0, 0.01, 0], [0.96, 0.02, 0.96]);
  k.box(PATH, [0, 0.013, 0.36], [0.13, 0.02, 0.24]);
  // Hedge or picket fence along the street.
  for (const s of [-1, 1]) {
    if (v % 2) k.box('#5f7d3a', [s * 0.27, 0.05, 0.45], [0.38, 0.08, 0.05]);
    else {
      k.box(TRIM, [s * 0.27, 0.075, 0.45], [0.38, 0.014, 0.01]);
      for (let i = 0; i < 6; i++) k.box(TRIM, [s * (0.1 + i * 0.07), 0.055, 0.45], [0.022, 0.09, 0.012]);
    }
  }
  tree(k, v % 2 ? 0.37 : -0.37, 0.02, v < 2 ? 0.27 : -0.33, 0.34, v === 2, v);
}

function chimney(k: Kit, x: number, y: number, z: number, h: number): void {
  k.box('#9c5a40', [x, y + h / 2, z], [0.07, h, 0.07]);
  k.box(TRIM, [x, y + h, z], [0.09, 0.018, 0.09]);
}

function cottage(k: Kit, v: number): void {
  garden(k, v);
  const w = 0.6, d = 0.46, h = 0.27, z = -0.06;
  k.at([0, 0, z], 0, () => {
    gable(k, 0, 0.02, 0, [w, h, d], 0.24, { wall: HOUSE[v], foot: '#a59a86', roof: TILES[v], rib: TILES[v], trim: TRIM }, 0.05);
    chimney(k, 0.17, 0.36, -0.09, 0.22);
    quad(k, TRIM, 0, d / 2, 0, 0.12, 0.13, 0.2, 0.004);
    quad(k, AWNING[v], 0, d / 2, 0, 0.115, 0.1, 0.18, 0.008);
    k.box(TILES[v], [0, 0.24, d / 2 + 0.05], [0.18, 0.018, 0.11], [0.3, 0, 0]);
    for (const s of [-1, 1]) {
      win(k, 0, d / 2, s * 0.19, 0.16, 0.1, 0.1, v * 9 + s);
      win(k, 2, d / 2, s * 0.17, 0.16, 0.1, 0.1, v * 9 + s + 4);
      for (const e of [-1, 1]) quad(k, AWNING[v], 0, d / 2, s * 0.19 + e * 0.08, 0.16, 0.035, 0.12, 0.006);
    }
    for (const s of [1, 3] as Side[]) win(k, s, w / 2, 0, 0.2, 0.11, 0.11, v * 5 + s);
  });
}

function house(k: Kit, v: number): void {
  garden(k, v);
  const w = 0.62, d = 0.5, h = 0.5, z = -0.07;
  k.at([0, 0, z], 0, () => {
    gable(k, 0, 0.02, 0, [w, h, d], 0.26, { wall: HOUSE[(v + 1) % 4], foot: '#a59a86', roof: TILES[(v + 2) % 4], rib: TILES[(v + 2) % 4], trim: TRIM }, 0.05);
    k.box(TRIM, [0, 0.275, 0], [w + 0.02, 0.022, d + 0.02]);
    chimney(k, -0.2, 0.58, -0.08, 0.26);
    // A bay with its own little gable over the door.
    k.wall(HOUSE[(v + 1) % 4], 0, 0.02, d / 2 + 0.05, [0.24, 0.5, 0.12], 0.85);
    k.plate(TRIM, [[-0.15, 0], [0.15, 0], [0, 0.15]], 0.14, [0, 0.52, d / 2 + 0.045]);
    for (const s of [-1, 1]) k.box(TILES[(v + 2) % 4], [s * 0.078, 0.6, d / 2 + 0.03], [0.225, 0.022, 0.2], [0, 0, -s * 0.785]);
    quad(k, TRIM, 0, d / 2 + 0.11, 0, 0.13, 0.14, 0.22, 0.004);
    quad(k, AWNING[(v + 1) % 4], 0, d / 2 + 0.11, 0, 0.125, 0.11, 0.2, 0.008);
    win(k, 0, d / 2 + 0.11, 0, 0.41, 0.13, 0.12, v);
    for (const y of [0.16, 0.4]) {
      for (const s of [-1, 1]) {
        win(k, 0, d / 2, s * 0.215, y, 0.1, 0.12, v * 9 + s + y * 10);
        win(k, 2, d / 2, s * 0.17, y, 0.1, 0.12, v * 9 + s + y * 20);
      }
      for (const s of [1, 3] as Side[]) for (const u of [-0.12, 0.12]) win(k, s, w / 2, u, y, 0.09, 0.12, v * 5 + s + y * 9 + u);
    }
  });
}

function rooftop(k: Kit, v: number, y: number, w: number): void {
  k.box('#8b9198', [w * 0.2, y + 0.05, -w * 0.18], [w * 0.28, 0.1, w * 0.24]);
  k.cyl('#3d434b', [w * 0.2, y + 0.1, -w * 0.18], 0.05, 0.05, 0.008, 8);
  if (v % 2) {
    // Water tank on legs.
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box('#4b4f56', [-w * 0.22 + a * 0.05, y + 0.05, -w * 0.15 + b * 0.05], [0.015, 0.1, 0.015]);
    k.cyl('#9c6b43', [-w * 0.22, y + 0.1, -w * 0.15], 0.075, 0.08, 0.13, 10);
    k.cyl('#5d6670', [-w * 0.22, y + 0.23, -w * 0.15], 0.006, 0.088, 0.06, 10);
  } else {
    k.box(GRASS, [-w * 0.18, y + 0.012, w * 0.05], [w * 0.42, 0.024, w * 0.55]);
    tree(k, -w * 0.18, y + 0.02, w * 0.1, 0.2, false, v);
  }
}

/** Paved lot with a street tree; a tenement with a shop on the ground floor. */
function tenement(k: Kit, v: number): void {
  k.box(PAVING, [0, 0.01, 0], [0.98, 0.02, 0.98]);
  const w = 0.76, d = 0.7, h = 0.86, z = -0.06, wall = BLOCK[v];
  tree(k, v % 2 ? 0.4 : -0.4, 0.02, 0.4, 0.3, false, v);
  k.at([0, 0.02, z], 0, () => {
    k.wall(wall, 0, 0, 0, [w, h, d]);
    k.box(TRIM, [0, 0.3, 0], [w + 0.025, 0.026, d + 0.025]);
    k.box(TRIM, [0, h + 0.012, 0], [w + 0.05, 0.05, d + 0.05]);
    k.box('#6d747c', [0, h + 0.036, 0], [w - 0.02, 0.008, d - 0.02]);
    for (const [x, zz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) k.box(TRIM, [(x * w) / 2, h / 2, (zz * d) / 2], [0.045, h, 0.045]);
    // Shop front with a striped awning.
    quad(k, '#3d3a38', 0, d / 2, 0, 0.14, w - 0.1, 0.26, 0.004);
    for (const x of [-0.21, 0.21]) k.as('glow', () => quad(k, LIT, 0, d / 2, x, 0.14, 0.2, 0.19, 0.008));
    quad(k, AWNING[v], 0, d / 2, 0, 0.125, 0.13, 0.23, 0.009);
    for (let i = 0; i < 8; i++) k.box(i % 2 ? TRIM : AWNING[v], [(i - 3.5) * 0.083, 0.265, d / 2 + 0.065], [0.083, 0.014, 0.15], [0.42, 0, 0]);
    windows(k, w, d, 0.29, 0.28, 2, 3, v * 17, [0.11, 0.16]);
    for (const s of [1, 2, 3] as Side[]) for (const u of [-0.17, 0.17]) win(k, s, (s % 2 ? w : d) / 2, u, 0.16, 0.11, 0.14, v + s + u);
    rooftop(k, v, h + 0.04, w);
  });
}

function apartments(k: Kit, v: number): void {
  k.box(PAVING, [0, 0.01, 0], [0.98, 0.02, 0.98]);
  const w = 0.74, d = 0.72, h = 1.34, z = -0.05, wall = BLOCK[(v + 1) % 4], fh = 0.262;
  for (const s of [-1, 1]) {
    k.box('#5f7d3a', [s * 0.32, 0.05, 0.42], [0.22, 0.07, 0.07]);
  }
  k.at([0, 0.02, z], 0, () => {
    k.wall(wall, 0, 0, 0, [w, h, d], 0.8);
    k.wall('#8d8375', 0, 0, 0, [w + 0.03, 0.25, d + 0.03], 0.85);
    k.box(TRIM, [0, 0.255, 0], [w + 0.05, 0.026, d + 0.05]);
    k.box(TRIM, [0, h + 0.012, 0], [w + 0.05, 0.05, d + 0.05]);
    k.box('#6d747c', [0, h + 0.036, 0], [w - 0.02, 0.008, d - 0.02]);
    windows(k, w, d, 0, fh, 5, 3, v * 23, [0.1, 0.14], 1);
    // Balconies up the front.
    for (let f = 1; f < 5; f++) for (const s of [-1, 1]) {
      const x = s * 0.225, y = fh * f + 0.03, zz = d / 2 + 0.05;
      k.box(TRIM, [x, y, zz], [0.2, 0.016, 0.1]);
      k.box(ACCENT[v], [x, y + 0.045, zz + 0.045], [0.2, 0.07, 0.01]);
      for (const e of [-1, 1]) k.box(ACCENT[v], [x + e * 0.095, y + 0.045, zz], [0.01, 0.07, 0.1]);
    }
    // Entrance.
    quad(k, '#3d3a38', 0, d / 2 + 0.015, 0, 0.11, 0.2, 0.21, 0.004);
    k.as('glow', () => quad(k, LIT, 0, d / 2 + 0.015, 0, 0.11, 0.15, 0.17, 0.008));
    k.box(ACCENT[v], [0, 0.23, d / 2 + 0.07], [0.28, 0.022, 0.13]);
    for (const s of [1, 2, 3] as Side[]) for (const u of [-0.19, 0.19]) win(k, s, (s % 2 ? w : d) / 2 + 0.015, u, 0.13, 0.13, 0.1, v + s + u);
    rooftop(k, v + 1, h + 0.04, w);
  });
}

/** A tower: glazed base, piers up the shaft, a set-back crown with a mast. */
function tower(k: Kit, v: number): void {
  k.box(PAVING, [0, 0.01, 0], [0.98, 0.02, 0.98]);
  const wall = TOWER[v], w = 0.66, h1 = 1.62, w2 = 0.48, h2 = 0.42, base = 0.26, fh = (h1 - base) / 6;
  for (const x of [-0.41, 0.41]) tree(k, x, 0.02, 0.41, 0.24, v % 2 === 1, v + x);
  k.at([0, 0.02, -0.03], 0, () => {
    k.wall('#4d5761', 0, 0, 0, [w + 0.06, base, w + 0.06], 0.9);
    for (const s of [0, 1, 2, 3] as Side[]) for (let i = 0; i < 4; i++) k.as('glow', () => quad(k, s === 0 || i % 2 ? LIT : GLASS, s, w / 2 + 0.03, (i - 1.5) * 0.165, base / 2 - 0.01, 0.135, base - 0.08, 0.004));
    k.box(ACCENT[v], [0, base + 0.01, 0], [w + 0.1, 0.03, w + 0.1]);
    k.wall(wall, 0, base, 0, [w, h1 - base, w], 0.85);
    for (let f = 0; f < 6; f++) for (const s of [0, 1, 2, 3] as Side[]) for (let i = 0; i < 4; i++)
      k.as('glow', () => quad(k, rnd(v * 97 + f * 13 + s * 5 + i) < 0.25 ? LIT : GLASS, s, w / 2, (i - 1.5) * 0.152, base + fh * (f + 0.55), 0.115, fh * 0.66, 0.004));
    // Piers between the windows, corners in the accent colour.
    for (let q = 0; q < 4; q++) k.at([0, 0, 0], (q * Math.PI) / 2, () => {
      for (const u of [-0.152, 0, 0.152]) k.box(wall, [u, (base + h1) / 2, w / 2 + 0.008], [0.028, h1 - base, 0.022]);
      k.box(v % 2 ? TRIM : ACCENT[v], [w / 2, (base + h1) / 2, w / 2], [0.04, h1 - base, 0.04]);
    });
    k.box(TRIM, [0, h1 + 0.01, 0], [w + 0.05, 0.045, w + 0.05]);
    k.box('#6d747c', [0, h1 + 0.034, 0], [w - 0.02, 0.006, w - 0.02]);
    const top = h1 + h2;
    k.wall(wall, 0, h1, 0, [w2, h2, w2], 0.9);
    for (const y of [0.13, 0.29]) for (const s of [0, 1, 2, 3] as Side[]) k.as('glow', () => quad(k, y < 0.2 ? GLASS : LIT, s, w2 / 2, 0, h1 + y, w2 - 0.08, 0.09, 0.004));
    k.box(ACCENT[v], [0, top + 0.012, 0], [w2 + 0.04, 0.04, w2 + 0.04]);
    if (v % 2) k.cyl(ACCENT[v], [0, top + 0.03, 0], 0.01, w2 * 0.66, 0.24, 4, Math.PI / 4);
    else {
      k.cyl('#5a626b', [0.06, top + 0.03, 0.04], 0.13, 0.13, 0.03, 16);
      k.box('#8b9198', [-0.12, top + 0.07, -0.1], [0.14, 0.09, 0.16]);
    }
    k.bar('#5a626b', [0, top, 0], [0, top + 0.52, 0], 0.022);
    k.add(new THREE.SphereGeometry(0.025, 8, 6).translate(0, top + 0.53, 0), '#e0442f');
  });
}

const BUILDERS = [cottage, house, tenement, apartments, tower];
const cache = new Map<number, Geoms>();

/** The building of a level (1–5) and look (0 … VARIANTS − 1). */
export function cityBuilding(level: number, variant: number): Geoms {
  const l = Math.max(1, Math.min(LEVELS, level)) - 1, id = l * VARIANTS + variant;
  let g = cache.get(id);
  if (!g) {
    const k = new Kit();
    BUILDERS[l](k, variant);
    cache.set(id, (g = k.build()));
  }
  return g;
}
