/**
 * LumberMillModel — the sawmill (fatelep) on a 3×3-cell lot, 2nd version
 * (modelKit): makes planks out of logs, and shows it.
 *
 *   log stacks (front) → a derrick drops them in the pond (front left) → the
 *   log chain climbs into the timber hall → the big saw in front of it →
 *   planks drying under little roofs (right). A water wheel turns on the
 *   stream beside the hall; behind: sawdust cyclone and silo, saplings.
 *
 * Built in CELL UNITS, scaled by `cellSize`; the slab's top is Y = 0.1.
 * −Z = back, +Z = front, +X = right.
 */

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Kit, Parts, rnd, type Geoms, type V3 } from './modelKit';
import { barrel, C, crate, gable, girder, gridWindow, lamp, mast, person, planks, railing, tree } from './modelParts';
import { Steam } from './PowerPlantModel';

export interface LumberMillModelProps {
  position?: V3;
  scale?: number;
  rotationY?: number;
  /** Animation time offset (seconds). */
  phase?: number;
}

const WOOD = '#b0683c', WOOD_D = '#8a4d2b', BEAM = '#6d3d24', GREEN = '#4d7a55', GREEN_D = '#3e6446', PAVE = '#ddd0b2';
const BARK = '#7b4f30', BARK_D = '#65402a', CUT = '#e3b77b', DUST = '#e2bd80', WATER = '#5f9db0', WATER_L = '#8cc0cb';
const Y = 0.1;
const HALL = { x: -0.2, z: -0.86, w: 1.34, d: 0.72, h: 0.5, rise: 0.36 };
const FRONT = HALL.z + HALL.d / 2;
/** The saw: blade centre, radius; the carriage's run along X on the line z. */
const SAW = { x: 0.3, z: -0.2, r: 0.2, y: 0.13 };
const WHEEL = { x: -1.13, z: -0.62, r: 0.3 };
const CRANE = { x: -0.16, z: 0.42, h: 0.62, reach: 0.72 };
/** Crane angles over the log stack and over the pond. */
const PICK = Math.atan2(-(1.02 - CRANE.z), 0.24 - CRANE.x), DROP = Math.atan2(-(0.72 - CRANE.z), -0.81 - CRANE.x);
const POND_Y = 0.05;
/** The log chain: foot in the pond, head at the hall's door. */
const CHAIN: [V3, V3] = [[-0.62, 0.05, 0.42], [-0.62, 0.36, FRONT - 0.02]];

/** A log along X (or Z), its cut ends pale: centre p. */
function log(k: Kit, p: V3, r: number, len: number, alongZ: boolean, seed: number): void {
  const turn = (g: THREE.BufferGeometry) => (alongZ ? g.rotateX(Math.PI / 2) : g.rotateZ(Math.PI / 2)).translate(...p);
  k.add(turn(new THREE.CylinderGeometry(r, r, len, 9, 1, true)), rnd(seed) > 0.45 ? BARK : BARK_D);
  for (const s of [-1, 1]) {
    k.add(turn(new THREE.CylinderGeometry(r, r, 0.004, 9).translate(0, (s * len) / 2, 0)), BARK_D);
    k.add(turn(new THREE.CylinderGeometry(r * 0.86, r * 0.86, 0.006, 9).translate(0, s * (len / 2 + 0.001), 0)), CUT);
    k.add(turn(new THREE.CylinderGeometry(r * 0.42, r * 0.42, 0.007, 7).translate(0, s * (len / 2 + 0.002), 0)), '#cf9a5c');
  }
}

/** A stack of logs lying along X between posts. */
function logs(k: Kit, x: number, z: number, n: number, rows: number, len: number, seed: number, r = 0.044): void {
  let j = 0;
  for (let row = 0; row < rows; row++)
    for (let i = 0; i < n - row; i++, j++) {
      const q = rnd(seed + j * 3);
      log(k, [x + (q - 0.5) * 0.04, Y + r + 0.014 + row * r * 1.72, z + (i - (n - row - 1) / 2) * r * 2], r * (0.92 + q * 0.08), len, false, seed + j);
    }
  for (const s of [-1, 1]) {
    k.box(BEAM, [x + s * len * 0.33, Y + 0.008, z], [0.025, 0.016, n * r * 2 + 0.05]);
    for (const e of [-1, 1]) k.box(BEAM, [x + s * len * 0.33, Y + rows * r * 0.95, z + e * (n * r + 0.013)], [0.022, rows * r * 1.9, 0.022]);
  }
}

// ---------------------------------------------------------------- ground

/** The pond's bank, and the stream's (x, z), one outline. */
const BANK: Array<[number, number]> = [
  [-1.22, -1.5], [-1.04, -1.5], [-1.04, -0.2], [-0.98, 0.12], [-0.78, 0.26], [-0.46, 0.3], [-0.38, 0.5], [-0.42, 0.95], [-0.52, 1.24], [-0.8, 1.36], [-1.12, 1.33], [-1.33, 1.12], [-1.38, 0.7], [-1.32, 0.3], [-1.22, -0.1],
];

function ground(k: Kit): void {
  const S = 1.5;
  const shape = new THREE.Shape([[-S, -S], [S, -S], [S, S], [-S, S]].map(([x, z]) => new THREE.Vector2(x, -z)));
  const hole = BANK.map(([x, z]) => new THREE.Vector2(x, -Math.max(-1.44, z)));
  shape.holes.push(new THREE.Path(hole));
  k.add(new THREE.ExtrudeGeometry(shape, { depth: Y, bevelEnabled: false }).rotateX(-Math.PI / 2), PAVE);
  k.add(new THREE.ShapeGeometry(new THREE.Shape(hole)).rotateX(-Math.PI / 2).translate(0, POND_Y, 0), WATER);
  // Stones along the bank, reeds, ripples.
  for (let i = 0; i < BANK.length; i++) {
    const a = BANK[i], b = BANK[(i + 1) % BANK.length];
    if (a[1] < -1.4 && b[1] < -1.4) continue;
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.085));
    for (let j = 0; j < n; j++) {
      const u = (j + 0.5) / n, x = a[0] + (b[0] - a[0]) * u, z = a[1] + (b[1] - a[1]) * u;
      if (z < -1.38 || (Math.abs(x + 0.62) < 0.1 && z < 0.4)) continue;
      const r = 0.032 + rnd(i * 9 + j) * 0.016;
      k.add(new THREE.IcosahedronGeometry(r, 0).scale(1.15, 0.7, 1).rotateY(i + j).translate(x, Y, z), ['#a8a49a', '#8f8b82', '#bcb7ab'][(i + j) % 3]);
    }
  }
  for (const [x, z, w] of [[-0.95, 0.5, 0.16], [-0.75, 1.12, 0.2], [-1.15, 0.85, 0.14], [-1.12, -1.1, 0.06], [-1.14, -0.2, 0.08], [-0.6, 0.62, 0.12]]) k.box(WATER_L, [x, POND_Y + 0.002, z], [w, 0.003, 0.012]);
  for (let i = 0; i < 9; i++) {
    const x = -1.3 + (i % 3) * 0.025 + rnd(i) * 0.02, z = 1.02 + Math.floor(i / 3) * 0.04;
    k.cyl(C.leaf, [x, POND_Y, z], 0.003, 0.005, 0.1 + rnd(i + 5) * 0.05, 4);
    if (i % 2) k.cyl(BEAM, [x, POND_Y + 0.1 + rnd(i + 5) * 0.04, z], 0.007, 0.007, 0.03, 5);
  }
  for (const x of [0, 0.5, 1]) k.box('#c6b893', [x, Y, 0.35], [0.012, 0.004, 2.2]);
  for (const z of [0, 0.5, 1]) k.box('#c6b893', [0.55, Y, z], [1.8, 0.004, 0.012]);
  k.box(C.grass, [0.42, Y + 0.002, -1.35], [2.06, 0.01, 0.16]);
  k.box(C.curb, [0.22, 0.13, -1.47], [2.5, 0.07, 0.06]);
  k.box(C.curb, [-1.36, 0.13, -1.47], [0.26, 0.07, 0.06]);
  k.box(C.curb, [-1.47, 0.13, 0], [0.06, 0.07, 2.88]);
  k.box(C.curb, [1.47, 0.13, 0], [0.06, 0.07, 2.88]);
  k.box(C.curb, [-0.42, 0.13, 1.47], [2.16, 0.07, 0.06]);
  k.box(C.curb, [1.36, 0.13, 1.47], [0.28, 0.07, 0.06]);
  // A trodden way from the gate between the drying stacks.
  k.box('#c2a67c', [0.92, Y + 0.002, 0.7], [0.22, 0.008, 1.56]);
}

// ---------------------------------------------------------------- the hall

function hall(k: Kit): void {
  const { x, z, w, d, h, rise } = HALL;
  // Stone foot, boarded walls, beams, a big green roof with dormers.
  k.box('#a8a49a', [x, Y + 0.04, z], [w + 0.05, 0.08, d + 0.05]);
  gable(k, x, Y, z, [w, h, d], rise, { wall: WOOD, roof: GREEN, rib: GREEN_D }, 0.07);
  for (let i = 0; i <= 26; i++) for (const s of [-1, 1]) k.box(WOOD_D, [x - w / 2 + (i * w) / 26, Y + 0.08 + (h - 0.08) / 2, z + s * (d / 2 + 0.002)], [0.007, h - 0.08, 0.007]);
  for (const s of [-1, 1])
    for (let i = 0; i <= 14; i++) {
      const u = -d / 2 + (i * d) / 14, top = h + rise * (1 - Math.abs(u) / (d / 2));
      k.box(WOOD_D, [x + s * (w / 2 + 0.002), Y + (0.08 + top) / 2, z + u], [0.007, top - 0.09, 0.007]);
    }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(C.cream, [x + (sx * w) / 2, Y + h / 2 + 0.03, z + (sz * d) / 2], [0.045, h - 0.06, 0.045]);
  for (const s of [-1, 1]) k.box(C.cream, [x + s * (w / 2 + 0.004), Y + h, z], [0.014, 0.03, d]);
  // The chain's door (left), the saw's wide doorway (right), windows between.
  for (const [dx, dw, dh] of [[-0.62 - x, 0.26, 0.4], [SAW.x - x - 0.02, 0.42, 0.36]]) {
    k.box(C.cream, [x + dx, Y + dh / 2 + 0.02, FRONT + 0.004], [dw + 0.05, dh + 0.05, 0.02]);
    k.as('glow', () => k.box('#c98336', [x + dx, Y + dh / 2 + 0.01, FRONT + 0.012], [dw, dh, 0.008]));
    k.box(BEAM, [x + dx, Y + dh - 0.02, FRONT + 0.018], [dw, 0.04, 0.01]);
    for (const s of [-1, 1]) k.box(BEAM, [x + dx + s * dw * 0.38, Y + dh * 0.5, FRONT + 0.017], [0.012, dh, 0.008]);
    k.box(GREEN, [x + dx, Y + dh + 0.07, FRONT + 0.07], [dw + 0.1, 0.016, 0.16], [0.3, 0, 0]);
  }
  gridWindow(k, [x - 0.03, Y + 0.28, FRONT], 0.2, 0.2, 'z+', 1, 3, 3, BEAM);
  for (let i = 0; i < 4; i++) gridWindow(k, [x + (i - 1.5) * 0.31, Y + 0.28, z - d / 2], 0.18, 0.2, 'z-', 3 + i, 3, 3, BEAM);
  for (const s of [-1, 1] as const) {
    gridWindow(k, [x + (s * w) / 2, Y + 0.6, z], 0.16, 0.15, s > 0 ? 'x+' : 'x-', 12 + s, 3, 3, BEAM);
    if (s > 0) for (const e of [-1, 1]) gridWindow(k, [x + w / 2, Y + 0.27, z + e * 0.19], 0.17, 0.2, 'x+', 15 + e, 3, 3, BEAM);
  }
  // Dormers on the front slope.
  for (const dx of [-0.38, 0.3]) {
    const zz = z + 0.2, y = Y + h + 0.12;
    k.box(WOOD, [x + dx, y + 0.05, zz], [0.2, 0.16, 0.16]);
    gridWindow(k, [x + dx, y + 0.055, zz + 0.08], 0.12, 0.08, 'z+', 20 + dx, 3, 2, BEAM);
    for (const s of [-1, 1]) k.box(GREEN_D, [x + dx + s * 0.058, y + 0.155, zz - 0.01], [0.145, 0.016, 0.24], [0, 0, -s * 0.55]);
    k.plate(WOOD, [[-0.1, 0], [0.1, 0], [0, 0.06]], 0.15, [x + dx, y + 0.13, zz]);
  }
  // Brick chimney.
  const cx = x + 0.5, cz = z - 0.12;
  k.wall('#9a4a35', cx, Y + h + 0.1, cz, [0.12, 0.46, 0.12], 0.85);
  k.box(C.cream, [cx, Y + h + 0.56, cz], [0.15, 0.03, 0.15]);
  k.box(C.black, [cx, Y + h + 0.577, cz], [0.08, 0.006, 0.08]);
  // The wheel's axle, its bearing.
  k.as('metal', () => k.bar(C.dark, [WHEEL.x - 0.09, Y + 0.17, WHEEL.z], [x - w / 2, Y + 0.17, WHEEL.z], 0.032));
  k.box(BEAM, [WHEEL.x - 0.1, Y + 0.08, WHEEL.z], [0.05, 0.2, 0.09]);
}

function chain(k: Kit): void {
  const [a, b] = CHAIN;
  for (const s of [-1, 1]) {
    k.bar(BEAM, [a[0] + s * 0.09, a[1], a[2]], [b[0] + s * 0.09, b[1], b[2]], 0.022, 0.05);
    for (const u of [0.35, 0.68]) k.bar(BEAM, [a[0] + s * 0.09, Y - 0.05, a[2] + (b[2] - a[2]) * u], [a[0] + s * 0.09, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u], 0.024);
  }
  for (let i = 0; i < 13; i++) {
    const u = (i + 0.5) / 13;
    k.bar(i % 2 ? WOOD_D : BEAM, [a[0] - 0.09, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u], [a[0] + 0.09, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u], 0.022, 0.014);
  }
  k.as('metal', () => k.bar(C.dark, [a[0], a[1] + 0.016, a[2]], [b[0], b[1] + 0.016, b[2]], 0.018, 0.01));
}

function sawBench(k: Kit): void {
  const { x, z, r } = SAW;
  // Rails along X, the blade's green casing, sawdust under it.
  k.as('metal', () => {
    for (const s of [-1, 1]) k.box(C.steel, [x + 0.03, Y + 0.02, z + 0.09 + s * 0.045], [1.3, 0.014, 0.012]);
    k.box(GREEN, [x, Y + 0.035, z - 0.05], [0.26, 0.07, 0.07]);
    k.box(C.yellow, [x, Y + 0.075, z - 0.05], [0.27, 0.012, 0.075]);
    k.box(C.dark, [x + 0.19, Y + 0.05, z - 0.06], [0.1, 0.1, 0.09]);
    k.pipe(C.pipe, [[x - 0.08, Y + 0.04, z - 0.09], [x - 0.08, Y + 0.04, FRONT + 0.05], [x - 0.08, Y + 0.3, FRONT + 0.05]], 0.02, 0.04, 8);
  });
  for (let i = 0; i < 11; i++) k.box(BEAM, [x - 0.57 + i * 0.12, Y + 0.008, z + 0.09], [0.026, 0.012, 0.13]);
  k.add(new THREE.ConeGeometry(0.1, 0.045, 9).scale(1.3, 1, 0.7).translate(x + 0.02, Y + 0.022, z + r * 0.2), DUST);
  // What it has cut: slabs beside the line.
  planks(k, 0.82, -0.3, 4, 0.36, 31);
  person(k, x - 0.24, z - 0.06, C.blue, C.white);
  person(k, x + 0.42, z + 0.21, C.orange);
}

// ---------------------------------------------------------------- yards

/** Planks drying under a little roof: along Z, layers held apart. */
function dryingStack(k: Kit, x: number, z: number, layers: number, len: number, seed: number): void {
  for (const s of [-1, 1]) for (const e of [-1, 1]) k.box(BEAM, [x + s * 0.125, Y + 0.17, z + e * len * 0.42], [0.018, 0.34, 0.018]);
  for (let l = 0; l < layers; l++) {
    for (const e of [-1, 0, 1]) k.box(BEAM, [x, Y + 0.012 + l * 0.036, z + e * len * 0.36], [0.23, 0.012, 0.016]);
    for (let i = 0; i < 4; i++) {
      const r = rnd(seed * 17 + l * 4 + i);
      k.box(r > 0.55 ? '#e6bc82' : r > 0.25 ? C.plank : C.plankB, [x - 0.081 + i * 0.054, Y + 0.028 + l * 0.036, z + (r - 0.5) * 0.025], [0.048, 0.02, len]);
    }
  }
  k.box(GREEN, [x, Y + 0.355, z], [0.34, 0.014, len + 0.09], [0, 0, seed % 2 ? 0.14 : -0.14]);
  for (let i = 0; i < 6; i++) k.box(GREEN_D, [x, Y + 0.363, z - len / 2 + (i * len) / 5], [0.34, 0.012, 0.012], [0, 0, seed % 2 ? 0.14 : -0.14]);
}

function yards(k: Kit): void {
  for (const [z, l, seed] of [[0.18, 7, 1], [0.68, 6, 3], [1.18, 8, 5]] as const) dryingStack(k, 1.25, z, l, 0.4, seed);
  for (const [z, l, seed] of [[0.52, 8, 2], [1.02, 5, 4]] as const) dryingStack(k, 0.63, z, l, 0.42, seed);
  // Log stacks.
  logs(k, 0.17, 1.0, 5, 4, 0.5, 1);
  logs(k, 0.17, 0.44, 4, 2, 0.46, 40);
  logs(k, 1.12, -1.1, 4, 3, 0.4, 60);
  // Floating logs.
  for (const [i, [x, z, t]] of ([[-1.06, 0.62, 0.3], [-1.0, 0.95, -0.2], [-0.72, 1.06, 0.15], [-0.78, 0.6, 1.2]] as const).entries())
    k.at([x, POND_Y + 0.008, z], t, () => log(k, [0, 0, 0], 0.04, 0.36, false, i + 80));
  // A jetty for the man with the hook.
  k.box(WOOD_D, [-0.45, Y + 0.012, 0.72], [0.24, 0.016, 0.12]);
  person(k, -0.52, 0.72, C.red, C.yellow, Y + 0.02);
  k.bar(BEAM, [-0.53, Y + 0.05, 0.73], [-0.68, POND_Y + 0.02, 0.82], 0.006);
  // Sawdust: cyclone and silo with a pipe from the hall, a heap beside.
  const sx = 0.86, sz = -0.72;
  k.as('metal', () => {
    for (const a of [-1, 1]) for (const b of [-1, 1]) k.bar(C.dark, [sx + a * 0.1, Y, sz + b * 0.1], [sx + a * 0.1, Y + 0.24, sz + b * 0.1], 0.02);
    k.cyl(C.yellow, [sx, Y + 0.13, sz], 0.13, 0.035, 0.12, 14);
    k.cyl(C.yellow, [sx, Y + 0.25, sz], 0.13, 0.13, 0.3, 16);
    for (const v of [0.02, 0.27]) k.cyl('#c99c22', [sx, Y + 0.25 + v, sz], 0.137, 0.137, 0.014, 16);
    k.cyl(GREEN, [sx, Y + 0.55, sz], 0.03, 0.145, 0.07, 16);
    k.cyl(C.pipe, [sx, Y + 0.61, sz], 0.035, 0.035, 0.07, 10);
    k.pipe(C.pipe, [[HALL.x + HALL.w / 2 - 0.02, Y + 0.44, sz - 0.02], [sx - 0.12, Y + 0.49, sz - 0.02]], 0.032, 0.03, 9);
  });
  k.add(new THREE.ConeGeometry(0.12, 0.09, 10).translate(sx, Y + 0.045, sz), DUST);
  k.add(new THREE.ConeGeometry(0.17, 0.13, 11).translate(1.24, Y + 0.065, -0.6), DUST);
  k.add(new THREE.ConeGeometry(0.1, 0.07, 9).translate(1.1, Y + 0.035, -0.45), '#d3a968');
  // Saplings, trees.
  for (let i = 0; i < 11; i++) tree(k, -0.52 + i * 0.115, Y + 0.005, -1.35 + (i % 2) * 0.03, 0.09 + rnd(i) * 0.05, true, i);
  tree(k, 0.98, Y, -1.35, 0.42, true, 2);
  tree(k, 1.36, Y, -1.36, 0.5, true, 4);
  tree(k, 1.18, Y, -1.38, 0.32, true, 3);
  tree(k, -1.37, Y, -0.98, 0.46, true, 6);
  tree(k, -1.36, Y, -1.27, 0.34, true, 7);
  tree(k, -1.38, Y, -0.35, 0.3, false, 5);
  tree(k, -1.38, Y, 1.38, 0.28, false, 9);
  // Small things.
  barrel(k, 0.5, Y, -0.42, GREEN);
  barrel(k, 0.57, Y, -0.45, C.blue);
  crate(k, 1.35, Y, -0.22, 0.085, 0.2);
  crate(k, 1.25, Y, -0.2, 0.07, 0.6);
  lamp(k, 0.4, Y, 1.38, 1);
  lamp(k, 1.41, Y, -0.09, -1);
  lamp(k, -0.3, Y, 1.38, -1);
  person(k, 0.92, 0.55, C.blue);
  person(k, 0.4, 0.72, C.orange, C.white);
  railing(k, [[-1.0, Y, -0.3], [-1.0, Y, -0.02], [-0.8, Y, 0.18]], 0.07);
  // Gate posts: carved logs with a beam and the sign, a saw blade.
  for (const x of [0.72, 1.18]) k.cyl(BARK, [x, Y, 1.44], 0.028, 0.034, 0.4, 8);
  k.add(new THREE.CylinderGeometry(0.024, 0.024, 0.6, 8).rotateZ(Math.PI / 2).translate(0.95, Y + 0.41, 1.44), BARK_D);
  k.box(C.cream, [0.95, Y + 0.32, 1.44], [0.26, 0.09, 0.014]);
  k.as('metal', () => k.add(bladeGeom(0.036, 12).translate(0.95, Y + 0.32, 1.45), C.steel));
  // The derrick's foot and mast.
  k.wall('#a8a49a', CRANE.x, Y, CRANE.z, [0.2, 0.05, 0.2]);
  k.as('metal', () => mast(k, C.yellow, [CRANE.x, Y + 0.05, CRANE.z], 0.06, 0.045, CRANE.h - 0.05, 5, 0.014, 0.007));
}

// ---------------------------------------------------------------- moving parts

/** A saw blade facing ±Z. */
function bladeGeom(r: number, teeth: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < teeth; i++)
    for (const [t, q] of [[0, 0.86], [0.75, 1]] as const) {
      const a = ((i + t) / teeth) * Math.PI * 2;
      pts.push(new THREE.Vector2(Math.cos(a) * r * q, Math.sin(a) * r * q));
    }
  return new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 0.008, bevelEnabled: false }).translate(0, 0, -0.004);
}

interface Built {
  mill: Geoms;
  wheel: Geoms;
  blade: Geoms;
  log: Geoms;
  carriage: Geoms;
  jib: Geoms;
  grab: Geoms;
}
let cache: Built | null = null;

function geoms(): Built {
  if (cache) return cache;
  const make = (f: (q: Kit) => void) => {
    const q = new Kit();
    f(q);
    return q.build();
  };
  cache = {
    mill: make((k) => {
      ground(k);
      hall(k);
      chain(k);
      sawBench(k);
      yards(k);
    }),
    // The water wheel turns about X.
    wheel: make((k) => {
      const { r } = WHEEL, n = 14;
      for (const s of [-1, 1]) {
        for (const q of [r * 0.93, r * 0.72]) k.add(new THREE.TorusGeometry(q, 0.012, 4, 24).rotateY(Math.PI / 2).translate(s * 0.058, 0, 0), BEAM);
        for (let i = 0; i < 4; i++) k.box(WOOD_D, [s * 0.058, 0, 0], [0.014, r * 1.86, 0.022], [(i * Math.PI) / 4, 0, 0]);
      }
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        k.box(i % 2 ? WOOD : WOOD_D, [0, Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86], [0.13, r * 0.3, 0.012], [a + 0.25, 0, 0]);
      }
      k.add(new THREE.CylinderGeometry(0.036, 0.036, 0.15, 10).rotateZ(Math.PI / 2), C.dark);
    }),
    blade: make((k) => {
      k.slot = 'metal';
      k.add(bladeGeom(SAW.r, 22), '#c3c8ce');
      k.add(new THREE.CylinderGeometry(0.045, 0.045, 0.022, 12).rotateX(Math.PI / 2), C.red);
      for (let i = 0; i < 4; i++) k.box(C.steel, [0, 0, 0], [SAW.r * 1.3, 0.008, 0.0095], [0, 0, (i * Math.PI) / 4]);
    }),
    log: make((k) => log(k, [0, 0, 0], 0.042, 0.36, false, 3)),
    carriage: make((k) => {
      k.box(GREEN, [0, 0.035, 0], [0.4, 0.022, 0.12]);
      for (const x of [-0.14, 0.14]) {
        k.box(C.yellow, [x, 0.08, 0.055], [0.02, 0.09, 0.014]);
        for (const s of [-1, 1]) k.add(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 9).rotateX(Math.PI / 2).translate(x, 0.026, s * 0.045), C.black);
      }
    }),
    // The derrick's top, its jib along +X; y = 0 is the slab.
    jib: make((k) => {
      const h = CRANE.h, R = CRANE.reach;
      k.slot = 'metal';
      k.cyl(C.dark, [0, h, 0], 0.06, 0.06, 0.02, 12);
      k.box(C.yellow, [0.02, h + 0.06, 0], [0.11, 0.09, 0.09]);
      k.box('#3d4a55', [0.077, h + 0.068, 0], [0.004, 0.05, 0.07]);
      girder(k, C.yellow, [0.02, h + 0.125, 0], [R + 0.05, h + 0.125, 0], 0.022, 11);
      girder(k, C.yellow, [-0.24, h + 0.125, 0], [0.02, h + 0.125, 0], 0.022, 4);
      k.box(C.dark, [-0.21, h + 0.09, 0], [0.08, 0.09, 0.08]);
      k.bar(C.yellow, [0, h + 0.1, 0], [0, h + 0.27, 0], 0.018);
      for (const x of [R * 0.75, -0.22]) k.bar(C.black, [0, h + 0.265, 0], [x, h + 0.145, 0], 0.006);
    }),
    grab: make((k) => {
      k.slot = 'metal';
      k.box(C.dark, [0, 0.07, 0], [0.05, 0.025, 0.03]);
      for (const s of [-1, 1]) {
        k.bar(C.dark, [0, 0.065, s * 0.012], [0, 0.03, s * 0.055], 0.012);
        k.bar(C.dark, [0, 0.03, s * 0.055], [0, -0.025, s * 0.03], 0.012);
      }
    }),
  };
  return cache;
}

const ease = (u: number) => {
  const t = Math.min(1, Math.max(0, u));
  return t * t * (3 - 2 * t);
};
const CHAIN_LOGS = 2;
/** Seconds of a carriage run, of a crane round. */
const RUN = 7, LIFT = 14;

function Machines({ phase }: { phase: number }) {
  const g = geoms();
  const wheel = useRef<THREE.Group>(null), blade = useRef<THREE.Group>(null), carriage = useRef<THREE.Group>(null), sawn = useRef<THREE.Group>(null);
  const jib = useRef<THREE.Group>(null), grab = useRef<THREE.Group>(null), rope = useRef<THREE.Mesh>(null), held = useRef<THREE.Group>(null);
  const climbing = useRef<Array<THREE.Group | null>>([]);
  useFrame(({ clock }) => {
    const t = clock.getElapsedTime() + phase;
    if (wheel.current) wheel.current.rotation.x = t * 0.7;
    if (blade.current) blade.current.rotation.z = -t * 9;
    // The carriage pushes the log past the blade slowly, comes back quickly empty.
    const u = (t % RUN) / RUN;
    if (carriage.current) carriage.current.position.x = SAW.x - 0.36 + 0.74 * (u < 0.7 ? ease(u / 0.7) : 1 - ease((u - 0.76) / 0.2));
    if (sawn.current) sawn.current.visible = u < 0.73;
    climbing.current.forEach((o, i) => {
      if (!o) return;
      const v = (t * 0.075 + i / CHAIN_LOGS) % 1;
      const [a, b] = CHAIN;
      o.position.set(a[0], a[1] + (b[1] - a[1]) * v + 0.055, a[2] + (b[2] - a[2]) * v);
      o.scale.setScalar(v < 0.93 ? 1 : Math.max(0.01, (1 - v) / 0.07));
    });
    // The derrick: down on the stack, swing, down to the pond, swing back.
    const c = (t % LIFT) / LIFT;
    const angle = c < 0.5 ? ease((c - 0.16) / 0.26) : 1 - ease((c - 0.62) / 0.3);
    const down = Math.max(1 - Math.abs(c - 0.08) / 0.08, 1 - Math.abs(c - 0.52) / 0.08, 0);
    const low = c < 0.3 ? 0.34 : 0.03;
    const y = 0.46 + (low - 0.46) * ease(down);
    if (jib.current) jib.current.rotation.y = PICK + (DROP - PICK) * angle;
    if (grab.current) grab.current.position.y = y;
    if (rope.current) {
      const top = CRANE.h + 0.1;
      rope.current.position.y = (top + y + 0.08) / 2;
      rope.current.scale.y = top - y - 0.08;
    }
    if (held.current) held.current.visible = c > 0.08 && c < 0.52;
  });
  return (
    <>
      <group ref={wheel} name="wheel" position={[WHEEL.x, Y + 0.17, WHEEL.z]}>
        <Parts g={g.wheel} cast={false} />
      </group>
      <group ref={blade} name="blade" position={[SAW.x, Y + SAW.y, SAW.z]}>
        <Parts g={g.blade} cast={false} />
      </group>
      <group ref={carriage} name="carriage" position={[SAW.x, Y, SAW.z + 0.09]}>
        <Parts g={g.carriage} cast={false} />
        <group ref={sawn} position={[0, 0.088, -0.02]}>
          <Parts g={g.log} cast={false} />
        </group>
      </group>
      {Array.from({ length: CHAIN_LOGS }, (_, i) => (
        <group key={i} name="log" ref={(o) => (climbing.current[i] = o)} rotation-y={Math.PI / 2}>
          <Parts g={g.log} cast={false} />
        </group>
      ))}
      <group ref={jib} name="crane" position={[CRANE.x, Y, CRANE.z]}>
        <Parts g={g.jib} cast={false} />
        <group position={[CRANE.reach, 0, 0]}>
          <mesh ref={rope} geometry={ROPE} material={ROPE_MAT} />
          <group ref={grab}>
            <Parts g={g.grab} cast={false} />
            <group ref={held} position={[0, -0.005, 0]}>
              <Parts g={g.log} cast={false} />
            </group>
          </group>
        </group>
      </group>
    </>
  );
}
const ROPE = new THREE.BoxGeometry(0.007, 1, 0.007);
const ROPE_MAT = new THREE.MeshStandardMaterial({ color: C.black });

export function LumberMillModel({ position = [0, 0, 0], scale = 1, rotationY = 0, phase = 0 }: LumberMillModelProps) {
  return (
    <group position={position} scale={scale} rotation={[0, rotationY, 0]}>
      <Parts g={geoms().mill} />
      <Machines phase={phase} />
      <Steam origin={[HALL.x + 0.5, Y + HALL.h + 0.62, HALL.z - 0.12]} count={6} rise={0.7} spread={0.22} size={0.07} color="#d5d6d6" phase={phase} />
      <Steam origin={[SAW.x + 0.05, Y + 0.14, SAW.z + 0.02]} count={4} rise={0.16} spread={0.12} size={0.022} color="#e8c890" phase={phase + 0.7} />
    </group>
  );
}
