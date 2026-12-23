/**
 * RefineryModel — the process part of the refinery (finomító), on the oil
 * depot's lot (OilDepotModel.tsx draws the lot, the truck and the rail side).
 *
 * The chain it shows: crude tank → fired heater → distillation column (+ its
 * slim stripper, reflux drum, heat exchangers) → pipe rack with fan coolers on
 * top → petrol tank → manifold; a lattice flare and a gas sphere beside them.
 * Upgrades: unit 2 the squat vacuum column, unit 3 the catalytic cracker (two
 * vessels in a steel frame); until then marked, empty foundations.
 *
 * It lives (`status`, read every frame): the tanks' floating roofs and their
 * outside gauges stand at the stock's level; flame, smoke, fans, heater glow and lamps
 * follow how hard it works. Idle: a pilot flame only.
 *
 * Built with `Kit` (modelKit.tsx), once per number of units: 3 draw calls +
 * the moving parts. Design units (×2 in the game), −Z = back; the slab is at y = 0.1.
 */

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Kit, Parts, type Geoms, type V3 } from './modelKit';
import { Steam } from './PowerPlantModel';

export interface RefineryStatus {
  /** How hard it works, 0–1. */
  run: number;
  /** Crude / petrol in the tanks, 0–1. */
  oil: number;
  fuel: number;
}

const C = {
  slab: '#d8d2c6', pad: '#b5ada0', joint: '#9a9286', curb: '#ece6da', gravel: '#a49c8d',
  shell: '#b9c0ca', shellDark: '#98a1ae', seam: '#8b94a1', skirt: '#5b606a', white: '#ebe6da', whiteDark: '#cfc9bc',
  rust: '#a4532f', orange: '#d9772f', yellow: '#e8b82e', red: '#cf4030', blue: '#4f7fae', green: '#5f8f62',
  steel: '#7d828b', dark: '#33373f', pipe: '#a9afb6', brick: '#8f4a36', grate: '#565b64', oil: '#2b2724', petrol: '#d9a23a',
  glow: '#ff9a3d',
};
const Y = 0.1;

const MAIN = { x: -0.31, z: -0.87, r: 0.125, h: 1.5 };
const STRIP = { x: -0.085, z: -0.79, r: 0.048, h: 0.86 };
const VAC = { x: -0.01, z: -1.21, r: 0.14, h: 1.02 };
const REGEN = { x: -0.6, z: -1.22, r: 0.105, h: 1.0 };
const REACT = { x: -0.36, z: -1.27, r: 0.07, h: 1.22 };
const HEAT = { x0: -0.92, x1: -0.62, z0: -0.86, z1: -0.54, h: 0.3 };
const FLARE = { x: -0.84, z: -1.33, h: 1.9 };
const RACK_Z = -0.32;
const RACK_Y: [number, number] = [Y + 0.27, Y + 0.41];
const FAN_Y = Y + 0.56;
const FANS = [-0.72, -0.46, -0.2, 0.06];
const TANK = { r: 0.215, h: 0.4, z: 0.33 };
const TANKS: Array<{ x: number; liquid: string; item: 'oil' | 'fuel' }> = [
  { x: -0.68, liquid: C.oil, item: 'oil' },
  { x: -0.15, liquid: C.petrol, item: 'fuel' },
];
const SPHERE = { x: -0.72, z: 1.06, r: 0.16 };
const STACK: V3 = [(HEAT.x0 + HEAT.x1) / 2, Y + 1.0, (HEAT.z0 + HEAT.z1) / 2];
const REGEN_TOP: V3 = [REGEN.x, Y + 0.24 + REGEN.h + 0.26, REGEN.z];

// ---------------------------------------------------------------- parts

/** An upright vessel: `prof` = [radius, height above y0] from the foot up. */
function vessel(k: Kit, x: number, y0: number, z: number, prof: Array<[number, number]>, color: string, seg = 20): void {
  const g = new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), seg);
  // Weather streaks: a little darker to the foot, stripes round it.
  k.add(g.translate(x, y0, z), color, undefined, (px, _y, pz) => 0.93 + 0.07 * Math.sin(Math.atan2(pz - z, px - x) * 5 + x * 30));
}
const dome = (r: number, y: number, f = 0.55): Array<[number, number]> => [0, 0.4, 0.75, 1.1, 1.4, Math.PI / 2].map((a) => [Math.max(0.0001, Math.cos(a) * r), y + Math.sin(a) * r * f]);

/** A lying drum with domed ends, axis along x or z. */
function drum(k: Kit, p: V3, r: number, len: number, axis: 'x' | 'z', color: string): void {
  const g = new THREE.CapsuleGeometry(r, len, 4, 12);
  k.add((axis === 'x' ? g.rotateZ(Math.PI / 2) : g.rotateX(Math.PI / 2)).translate(...p), color);
  for (const s of [-1, 1]) {
    const b = new THREE.CylinderGeometry(r + 0.004, r + 0.004, 0.012, 12);
    const o = (s * len) / 3.2;
    k.add((axis === 'x' ? b.rotateZ(Math.PI / 2).translate(p[0] + o, p[1], p[2]) : b.rotateX(Math.PI / 2).translate(p[0], p[1], p[2] + o)), C.steel);
  }
}

/** A platform round a vessel over the arc a0…a1 (angle 0 = +x, to +z): grating, rail, posts, brackets. */
function deck(k: Kit, x: number, y: number, z: number, r: number, a0: number, a1: number): void {
  const R = r + 0.062, N = Math.max(4, Math.round((a1 - a0) / 0.42));
  const P = (a: number, q: number, h: number): V3 => [x + Math.cos(a) * q, y + h, z + Math.sin(a) * q];
  const g = new THREE.RingGeometry(r, R, N, 1, a0, a1 - a0);
  const under = g.clone().rotateX(Math.PI / 2).translate(x, y - 0.006, z);
  // (rotateX(+90°) sends the ring's y to +z: angles run as above, facing down; the top is its mirror.)
  const top = under.clone();
  const idx = top.index!;
  for (let i = 0; i < idx.count; i += 3) {
    const t = idx.getX(i);
    idx.setX(i, idx.getX(i + 1));
    idx.setX(i + 1, t);
  }
  top.translate(0, 0.008, 0);
  top.computeVertexNormals();
  k.add(under, C.grate);
  k.add(top, C.grate);
  const full = a1 - a0 > 6.2;
  for (let i = 0; i <= N; i++) {
    const a = a0 + ((a1 - a0) * i) / N;
    if (!full || i < N) k.bar(C.yellow, P(a, R, 0), P(a, R, 0.062), 0.0055);
    if (i % 2 === 0) k.bar(C.dark, P(a, r, -0.045), P(a, R - 0.008, -0.006), 0.008);
    if (i < N) {
      const b = a0 + ((a1 - a0) * (i + 1)) / N;
      k.bar(C.yellow, P(a, R, 0.062), P(b, R, 0.062), 0.0065);
      k.bar(C.yellow, P(a, R, 0.033), P(b, R, 0.033), 0.004);
      k.bar(C.dark, P(a, R, 0.0), P(b, R, 0.0), 0.009);
    }
  }
}

/** A caged ladder up a vessel at angle `a`, from y0 to y1. */
function ladder(k: Kit, x: number, z: number, r: number, a: number, y0: number, y1: number): void {
  const nx = Math.cos(a), nz = Math.sin(a);
  const P = (o: number, s: number, y: number): V3 => [x + nx * (r + o) - nz * s, y, z + nz * (r + o) + nx * s];
  for (const s of [-0.017, 0.017]) k.bar(C.yellow, P(0.016, s, y0), P(0.016, s, y1), 0.006);
  for (let y = y0 + 0.03; y < y1; y += 0.042) k.bar(C.yellow, P(0.016, -0.017, y), P(0.016, 0.017, y), 0.0045);
  for (let y = y0 + 0.12; y < y1; y += 0.085) {
    k.bar(C.yellow, P(0.016, -0.017, y), P(0.045, -0.02, y), 0.004);
    k.bar(C.yellow, P(0.045, -0.02, y), P(0.045, 0.02, y), 0.004);
    k.bar(C.yellow, P(0.045, 0.02, y), P(0.016, 0.017, y), 0.004);
  }
}

/** A flanged nozzle / manhole on a vessel's side. */
function nozzle(k: Kit, x: number, y: number, z: number, r: number, a: number, size = 0.02): void {
  const nx = Math.cos(a), nz = Math.sin(a);
  const at = (o: number): V3 => [x + nx * o, y, z + nz * o];
  k.pipe(C.steel, [at(r - 0.01), at(r + 0.025)], size);
  k.pipe(C.rust, [at(r + 0.024), at(r + 0.034)], size * 1.45);
}

/** A round footing with anchor bolts, the vessel's skirt with its door. */
function foot(k: Kit, x: number, z: number, r: number, h: number): void {
  k.cyl(C.slab, [x, Y, z], r + 0.035, r + 0.04, 0.035, 16);
  k.as('metal', () => {
    k.cyl(C.skirt, [x, Y + 0.035, z], r, r + 0.008, h - 0.035, 18);
    k.ring(C.dark, [x, Y + 0.04, z], r + 0.012, 0.008, 18);
  });
  k.box(C.dark, [x + r * 0.72, Y + 0.08, z + r * 0.72], [0.045, 0.07, 0.012], [0, Math.PI / 4, 0]);
}

/** A foundation kept for an upgrade: a slab in a yellow outline, bolts sticking out. */
function reserved(k: Kit, x0: number, x1: number, z0: number, z1: number): void {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  k.box(C.slab, [cx, Y + 0.018, cz], [x1 - x0, 0.024, z1 - z0]);
  for (const z of [z0 + 0.012, z1 - 0.012]) k.box(C.yellow, [cx, Y + 0.032, z], [x1 - x0, 0.004, 0.014]);
  for (const x of [x0 + 0.012, x1 - 0.012]) k.box(C.yellow, [x, Y + 0.032, cz], [0.014, 0.004, z1 - z0]);
  const r = Math.min(x1 - x0, z1 - z0) * 0.3;
  for (let i = 0; i < 8; i++) k.cyl(C.rust, [cx + Math.cos((i * Math.PI) / 4) * r, Y + 0.03, cz + Math.sin((i * Math.PI) / 4) * r], 0.005, 0.005, 0.03, 5);
}

// ---------------------------------------------------------------- the units

function mainColumn(k: Kit): void {
  const { x, z, r, h } = MAIN;
  foot(k, x, z, r, 0.13);
  const y0 = Y + 0.13, H = h - 0.13, r2 = r * 0.78;
  k.as('metal', () => {
    // Wide below, a cone, slim above.
    vessel(k, x, y0, z, [[r, 0], [r, H * 0.52], [r2, H * 0.62], [r2, H], ...dome(r2, H)], C.shell, 24);
    for (const f of [0.1, 0.2, 0.3, 0.4, 0.5]) k.ring(C.seam, [x, y0 + H * f, z], r, 0.0035, 24);
    for (const f of [0.64, 0.73, 0.82, 0.91]) k.ring(C.seam, [x, y0 + H * f, z], r2, 0.0035, 24);
    for (const [f, a, s] of [[0.14, 2.6, 0.026], [0.36, 0.4, 0.018], [0.46, -2.2, 0.026], [0.7, 0.5, 0.016], [0.86, 2.4, 0.022]] as const) nozzle(k, x, y0 + H * f, z, f < 0.55 ? r : r2, a, s);
  });
  // Coloured bands: the plant's marking.
  k.cyl(C.orange, [x, y0 + H * 0.945, z], r2 + 0.002, r2 + 0.002, 0.05, 24);
  const decks: Array<[number, number, number, number]> = [
    [0.27, r, 0.3, 3.5],
    [0.55, r, -0.6, 2.6],
    [0.78, r2, 0.3, 3.5],
    [0.985, r2, 0, Math.PI * 2],
  ];
  for (const [f, q, a0, a1] of decks) deck(k, x, y0 + H * f, z, q, a0, a1);
  ladder(k, x, z, r, 1.15, Y + 0.05, y0 + H * 0.27);
  ladder(k, x, z, r, 1.9, y0 + H * 0.27, y0 + H * 0.55);
  ladder(k, x, z, r2, 1.15, y0 + H * 0.55, y0 + H * 0.78);
  ladder(k, x, z, r2, 1.9, y0 + H * 0.78, y0 + H * 0.985);
  // Davit on top.
  k.bar(C.yellow, [x - 0.05, y0 + H, z - 0.05], [x - 0.05, y0 + H + 0.2, z - 0.05], 0.01);
  k.bar(C.yellow, [x - 0.05, y0 + H + 0.2, z - 0.05], [x - 0.13, y0 + H + 0.2, z - 0.09], 0.01);
  k.as('metal', () => {
    // Overhead vapour line: over the top and down the left side to the fan coolers.
    const top = y0 + H + r2 * 0.5, px = x - r - 0.045;
    k.pipe(C.pipe, [[x, top, z], [x, top + 0.1, z], [px, top + 0.1, z + 0.03], [px, FAN_Y + 0.08, z + 0.03], [px, FAN_Y + 0.08, RACK_Z]], 0.026, 0.05, 10);
    // Side draws to the stripper and the rack.
    k.pipe(C.rust, [[x + r, y0 + H * 0.44, z], [STRIP.x, y0 + H * 0.44, STRIP.z - 0.0]], 0.013);
    k.pipe(C.pipe, [[x + 0.02, y0 + H * 0.2, z + r], [x + 0.02, y0 + H * 0.2, -0.6], [x + 0.02, RACK_Y[1] + 0.02, -0.6], [x + 0.02, RACK_Y[1] + 0.02, RACK_Z]], 0.014);
  });
}

function stripper(k: Kit): void {
  const { x, z, r, h } = STRIP;
  foot(k, x, z, r, 0.1);
  k.as('metal', () => {
    vessel(k, x, Y + 0.1, z, [[r, 0], [r, h - 0.1], ...dome(r, h - 0.1)], C.shellDark, 14);
    for (const f of [0.25, 0.5, 0.75]) k.ring(C.seam, [x, Y + 0.1 + h * f * 0.88, z], r, 0.003, 14);
  });
  k.cyl(C.orange, [x, Y + h - 0.09, z], r + 0.002, r + 0.002, 0.03, 14);
  deck(k, x, Y + h * 0.62, z, r, 0.2, 3.6);
  deck(k, x, Y + h - 0.02, z, r, 0, Math.PI * 2);
  ladder(k, x, z, r, 1.0, Y + 0.05, Y + h - 0.02);
}

/** The fired heater: a ribbed steel box on legs, glowing burners, convection part, a banded stack. */
function heater(k: Kit): void {
  const { x0, x1, z0, z1, h } = HEAT;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0, yb = Y + 0.09;
  k.box(C.slab, [cx, Y + 0.015, cz], [w + 0.05, 0.03, d + 0.05]);
  for (const x of [x0 + 0.02, cx, x1 - 0.02]) for (const z of [z0 + 0.02, z1 - 0.02]) k.box(C.dark, [x, Y + 0.05, z], [0.022, 0.09, 0.022]);
  k.box(C.brick, [cx, yb + 0.03, cz], [w, 0.06, d]);
  k.wall(C.shellDark, cx, yb + 0.06, cz, [w, h - 0.06, d], 0.82);
  // Ribs, a girt, the inspection walk.
  for (let i = 0; i <= 4; i++) for (const z of [z0 - 0.004, z1 + 0.004]) k.box(C.steel, [x0 + (w * i) / 4, yb + h / 2, z], [0.014, h, 0.012]);
  for (let i = 1; i < 4; i++) for (const x of [x0 - 0.004, x1 + 0.004]) k.box(C.steel, [x, yb + h / 2, z0 + (d * i) / 4], [0.012, h, 0.014]);
  k.box(C.dark, [cx, yb + h + 0.008, cz], [w + 0.03, 0.018, d + 0.03]);
  k.box(C.grate, [cx, yb + 0.13, z1 + 0.03], [w + 0.02, 0.008, 0.055]);
  for (let i = 0; i <= 4; i++) k.bar(C.yellow, [x0 + (w * i) / 4, yb + 0.13, z1 + 0.055], [x0 + (w * i) / 4, yb + 0.19, z1 + 0.055], 0.005);
  k.bar(C.yellow, [x0, yb + 0.19, z1 + 0.055], [x1, yb + 0.19, z1 + 0.055], 0.006);
  // Convection section, transition, stack (red / white at the top).
  k.plate(C.shellDark, [[-w * 0.42, 0], [w * 0.42, 0], [w * 0.2, 0.07], [-w * 0.2, 0.07]], d * 0.62, [cx, yb + h + 0.017, cz]);
  k.box(C.shell, [cx, yb + h + 0.13, cz], [w * 0.42, 0.1, d * 0.5]);
  for (const o of [-0.03, 0, 0.03]) k.box(C.rust, [cx, yb + h + 0.13 + o, cz + d * 0.25 + 0.006], [w * 0.36, 0.012, 0.012]);
  const sy = yb + h + 0.18, top = STACK[1], sh = top - sy;
  k.cyl(C.steel, [cx, sy, cz], 0.042, 0.05, sh * 0.6, 14);
  for (let i = 0; i < 4; i++) k.cyl(i % 2 ? C.white : C.red, [cx, sy + sh * (0.6 + i * 0.1), cz], 0.0415 - i * 0.001, 0.042 - i * 0.001, sh * 0.1, 14);
  k.ring(C.dark, [cx, top, cz], 0.037, 0.006, 14);
  k.cyl('#1d1d20', [cx, top - 0.004, cz], 0.034, 0.034, 0.005, 12);
  k.as('metal', () => {
    // Crude in at the back, the hot line on to the column.
    k.pipe(C.rust, [[x1, yb + 0.2, cz + 0.06], [x1 + 0.09, yb + 0.2, cz + 0.06], [x1 + 0.09, yb + 0.2, MAIN.z - 0.02], [MAIN.x, yb + 0.2, MAIN.z - 0.02]], 0.022, 0.035, 10);
    k.pipe(C.oil, [[x0 + 0.06, yb + 0.24, z1 - 0.01], [x0 + 0.06, yb + 0.24, -0.42], [x0 + 0.06, RACK_Y[0] + 0.022, -0.42], [x0 + 0.06, RACK_Y[0] + 0.022, RACK_Z]], 0.018, 0.03);
  });
}

function exchangers(k: Kit): void {
  k.box(C.slab, [0.105, Y + 0.012, -0.8], [0.17, 0.024, 0.44]);
  for (const [i, x] of [0.065, 0.15].entries()) {
    for (const j of [0, 1]) {
      const y = Y + 0.085 + j * 0.105;
      k.as('metal', () => {
        k.pipe(j ? C.shell : C.blue, [[x, y, -0.95], [x, y, -0.66]], 0.037, 0, 14);
        for (const z of [-0.985, -0.945, -0.665]) k.pipe(C.rust, [[x, y, z], [x, y, z + 0.014]], 0.045, 0, 14);
        k.pipe(C.rust, [[x, y, -0.98], [x, y, -0.95]], 0.037, 0, 14);
      });
    }
    for (const z of [-0.88, -0.73]) k.box(C.dark, [x, Y + 0.09, z], [0.07, 0.15, 0.022]);
    k.as('metal', () => k.pipe(C.pipe, [[x, Y + 0.22, -0.72 - i * 0.12], [x, RACK_Y[1] + 0.02, -0.72 - i * 0.12], [x, RACK_Y[1] + 0.02, RACK_Z]], 0.012, 0.025));
  }
}

/** The reflux drum, up on a braced steel table with the pumps under it. */
function refluxDrum(k: Kit): void {
  const x0 = -0.2, x1 = 0.06, z0 = -0.63, z1 = -0.5, y = Y + 0.24;
  for (const x of [x0, x1]) for (const z of [z0, z1]) k.box(C.steel, [x, Y + 0.12, z], [0.016, 0.24, 0.016]);
  k.box(C.grate, [(x0 + x1) / 2, y, (z0 + z1) / 2], [x1 - x0 + 0.05, 0.012, z1 - z0 + 0.05]);
  for (const z of [z0, z1]) k.bar(C.steel, [x0, Y + 0.03, z], [x1, y - 0.01, z], 0.008);
  k.as('metal', () => {
    drum(k, [(x0 + x1) / 2, y + 0.07, (z0 + z1) / 2], 0.052, 0.17, 'x', C.white);
    k.pipe(C.pipe, [[(x0 + x1) / 2, y + 0.11, (z0 + z1) / 2], [(x0 + x1) / 2, FAN_Y + 0.03, (z0 + z1) / 2], [(x0 + x1) / 2, FAN_Y + 0.03, RACK_Z - 0.05]], 0.014, 0.03);
  });
  for (const x of [-0.145, 0.0]) pump(k, x, (z0 + z1) / 2);
}

function pump(k: Kit, x: number, z: number): void {
  k.box(C.slab, [x, Y + 0.012, z], [0.12, 0.024, 0.055]);
  k.as('metal', () => {
    k.pipe(C.green, [[x - 0.05, Y + 0.052, z], [x + 0.012, Y + 0.052, z]], 0.023, 0, 10);
    k.pipe(C.dark, [[x - 0.056, Y + 0.052, z], [x - 0.049, Y + 0.052, z]], 0.025, 0, 10);
    k.pipe(C.red, [[x + 0.026, Y + 0.052, z], [x + 0.05, Y + 0.052, z]], 0.026, 0, 10);
    k.pipe(C.pipe, [[x + 0.038, Y + 0.07, z], [x + 0.038, Y + 0.13, z]], 0.009);
  });
}

/** The pipe rack along the front of the pad: two levels of lines, the fan coolers on top. */
function pipeRack(k: Kit): void {
  const xs = [-0.88, -0.62, -0.36, -0.1, 0.16], xa = -0.93, xb = 0.2, w = 0.085;
  for (const x of xs) {
    k.box(C.slab, [x, Y + 0.012, RACK_Z], [0.05, 0.024, 0.24]);
    for (const s of [-1, 1]) k.box(C.steel, [x, Y + 0.225, RACK_Z + s * w], [0.02, 0.45, 0.022]);
    for (const y of [...RACK_Y, FAN_Y - 0.06]) k.box(C.steel, [x, y - 0.012, RACK_Z], [0.022, 0.022, w * 2]);
  }
  for (const y of [...RACK_Y, FAN_Y - 0.06]) for (const s of [-1, 1]) k.box(C.steel, [(xa + xb) / 2, y - 0.012, RACK_Z + s * w], [xb - xa, 0.018, 0.014]);
  // Bracing in the end bays.
  for (const [a, b] of [[0, 1], [3, 4]]) for (const s of [-1, 1]) {
    k.bar(C.steel, [xs[a], Y + 0.03, RACK_Z + s * w], [xs[b], RACK_Y[0] - 0.02, RACK_Z + s * w], 0.008);
    k.bar(C.steel, [xs[b], Y + 0.03, RACK_Z + s * w], [xs[a], RACK_Y[0] - 0.02, RACK_Z + s * w], 0.008);
  }
  k.as('metal', () => {
    const lines: Array<[0 | 1, number, number, string]> = [
      [0, -0.055, 0.02, C.oil], [0, -0.008, 0.017, C.pipe], [0, 0.028, 0.012, C.yellow], [0, 0.058, 0.014, C.pipe],
      [1, -0.055, 0.016, C.pipe], [1, -0.015, 0.02, C.rust], [1, 0.028, 0.014, C.green], [1, 0.06, 0.011, C.red],
    ];
    for (const [lv, dz, r, c] of lines) k.pipe(c, [[xa, RACK_Y[lv] + r, RACK_Z + dz], [xb, RACK_Y[lv] + r, RACK_Z + dz]], r);
  });
  // Fan coolers: a finned box, a round shroud each (the fans turn in them).
  k.wall(C.shell, (FANS[0] + FANS[3]) / 2, FAN_Y - 0.05, RACK_Z, [1.04, 0.06, 0.22], 0.7);
  for (let i = 0; i < 26; i++) for (const s of [-1, 1]) k.box(C.steel, [-0.83 + i * 0.04, FAN_Y - 0.02, RACK_Z + s * 0.112], [0.008, 0.05, 0.006]);
  k.as('metal', () => {
    for (const x of FANS) {
      k.add(new THREE.CylinderGeometry(0.093, 0.1, 0.035, 20, 1, true).translate(x, FAN_Y + 0.027, RACK_Z), C.white);
      k.ring(C.whiteDark, [x, FAN_Y + 0.045, RACK_Z], 0.093, 0.005, 20);
      k.cyl('#24272c', [x, FAN_Y + 0.009, RACK_Z], 0.09, 0.09, 0.004, 20);
    }
  });
  // From the rack down to the manifold in front, and to the two tanks.
  k.as('metal', () => {
    for (const [x, c] of [[-0.68, C.oil], [-0.15, C.pipe]] as const) {
      k.pipe(c, [[x, RACK_Y[0] + 0.02, RACK_Z + 0.05], [x, RACK_Y[0] + 0.02, -0.17], [x, 0.18, -0.17], [x, 0.18, TANK.z - TANK.r + 0.02]], 0.019, 0.03);
      k.pipe(C.dark, [[x, 0.18, -0.03], [x, 0.18, -0.005]], 0.03);
      k.pipe(C.red, [[x, 0.235, -0.0175], [x, 0.242, -0.0175]], 0.028, 0, 12);
      k.bar(C.steel, [x, 0.19, -0.0175], [x, 0.24, -0.0175], 0.008);
    }
  });
}

/** Tank with an open top for its floating roof, wind girder, spiral stairs, coloured band and level gauge. */
function tankShell(k: Kit, t: (typeof TANKS)[number]): void {
  const { r, h, z } = TANK, y0 = Y + 0.025;
  k.cyl(C.slab, [t.x, Y, z], r + 0.03, r + 0.035, 0.025, 28);
  k.add(new THREE.CylinderGeometry(r, r, h, 32, 1, true).translate(t.x, y0 + h / 2, z), C.white, undefined, (_x, y) => 0.86 + 0.14 * Math.min(1, (y - y0) / 0.12));
  // Inside of the shell (seen above the roof).
  const inner = new THREE.CylinderGeometry(r - 0.008, r - 0.008, h, 32, 1, true).toNonIndexed();
  const p = inner.getAttribute('position');
  for (let i = 0; i < p.count; i += 3) {
    const v = [p.getX(i), p.getY(i), p.getZ(i)];
    p.setXYZ(i, p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1));
    p.setXYZ(i + 1, v[0], v[1], v[2]);
  }
  inner.computeVertexNormals();
  k.add(inner.translate(t.x, y0 + h / 2, z), C.whiteDark);
  // (Open band: a disc would hide the floating roof.)
  k.add(new THREE.CylinderGeometry(r + 0.002, r + 0.002, 0.045, 32, 1, true).translate(t.x, y0 + h * 0.72, z), t.liquid);
  for (const f of [0.22, 0.45]) k.ring(C.whiteDark, [t.x, y0 + h * f, z], r, 0.0035, 32);
  k.ring(C.steel, [t.x, y0 + h, z], r, 0.007, 32);
  deck(k, t.x, y0 + h - 0.015, z, r, -0.5, 1.6);
  // Stairs winding up the front.
  const N = 18;
  for (let i = 0; i < N; i++) {
    const a = 2.95 - (i / (N - 1)) * 1.35, y = y0 + 0.02 + (i / (N - 1)) * (h - 0.04);
    k.box(C.grate, [t.x + Math.cos(a) * (r + 0.03), y, z + Math.sin(a) * (r + 0.03)], [0.055, 0.007, 0.026], [0, -a, 0]);
    if (i % 3 === 0) k.bar(C.yellow, [t.x + Math.cos(a) * (r + 0.055), y, z + Math.sin(a) * (r + 0.055)], [t.x + Math.cos(a) * (r + 0.055), y + 0.055, z + Math.sin(a) * (r + 0.055)], 0.005);
    if (i) {
      const b = 2.95 - ((i - 1) / (N - 1)) * 1.35, yb = y0 + 0.02 + ((i - 1) / (N - 1)) * (h - 0.04);
      k.bar(C.yellow, [t.x + Math.cos(b) * (r + 0.055), yb + 0.055, z + Math.sin(b) * (r + 0.055)], [t.x + Math.cos(a) * (r + 0.055), y + 0.055, z + Math.sin(a) * (r + 0.055)], 0.006);
    }
  }
  // The gauge board (its marker moves, see RefineryPlant).
  const gx = t.x + Math.cos(GAUGE_A) * (r + 0.009), gz = z + Math.sin(GAUGE_A) * (r + 0.009);
  k.box(C.dark, [gx, y0 + h / 2, gz], [0.01, h * 0.88, 0.046], [0, -GAUGE_A, 0]);
  for (let i = 0; i <= 8; i++) k.box(C.white, [gx + Math.cos(GAUGE_A) * 0.005, y0 + h * (0.1 + i * 0.1), gz + Math.sin(GAUGE_A) * 0.005], [0.004, 0.004, i % 4 ? 0.014 : 0.03], [0, -GAUGE_A, 0]);
}
const GAUGE_A = 0.75;

function tankFarm(k: Kit): void {
  // Bund: a low wall round both, gravel in it.
  const x0 = -0.94, x1 = 0.12, z0 = 0.03, z1 = 0.64, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  k.box(C.gravel, [cx, Y + 0.004, cz], [x1 - x0, 0.008, z1 - z0]);
  for (const z of [z0, z1]) k.box(C.curb, [cx, Y + 0.035, z], [x1 - x0 + 0.03, 0.07, 0.03]);
  for (const x of [x0, x1]) k.box(C.curb, [x, Y + 0.035, cz], [0.03, 0.07, z1 - z0]);
  k.box(C.curb, [-0.415, Y + 0.025, cz], [0.024, 0.05, z1 - z0]);
  // Steps over the wall.
  for (const i of [0, 1, 2]) k.box(C.grate, [-0.415, Y + 0.03 + i * 0.018, z1 + 0.075 - i * 0.03], [0.07, 0.008, 0.028]);
  for (const t of TANKS) tankShell(k, t);
}

/** The gas sphere on raking legs. */
function sphere(k: Kit): void {
  const { x, z, r } = SPHERE, cy = Y + 0.12 + r;
  k.cyl(C.gravel, [x, Y, z], r + 0.045, r + 0.045, 0.008, 24);
  const g = new THREE.SphereGeometry(r, 24, 16).translate(x, cy, z);
  k.as('metal', () => k.add(g, C.white));
  k.as('metal', () => {
    k.cyl(C.orange, [x, cy - 0.013, z], r + 0.003, r + 0.003, 0.026, 28);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4, b = a + Math.PI / 4, q = r * 0.98;
      const A: V3 = [x + Math.cos(a) * q, Y, z + Math.sin(a) * q], B: V3 = [x + Math.cos(a) * q, cy, z + Math.sin(a) * q];
      k.bar(C.steel, A, B, 0.016);
      k.bar(C.steel, [A[0], Y + 0.02, A[2]], [x + Math.cos(b) * q, cy - 0.07, z + Math.sin(b) * q], 0.006);
      k.bar(C.steel, [x + Math.cos(b) * q, Y + 0.02, z + Math.sin(b) * q], [A[0], cy - 0.07, A[2]], 0.006);
    }
    k.pipe(C.yellow, [[x, cy - r, z], [x, Y + 0.05, z], [x + r + 0.1, Y + 0.05, z]], 0.01);
  });
  deck(k, x, cy + r * 0.93, z, 0.03, 0, Math.PI * 2);
  // Stairs up the side of the sphere to it.
  const a = -0.7;
  const S = (t: number, o: number): V3 => {
    const e = -0.55 + t * 1.75; // elevation
    return [x + Math.cos(a) * Math.cos(e) * (r + o), cy + Math.sin(e) * (r + o), z + Math.sin(a) * Math.cos(e) * (r + o)];
  };
  for (let i = 0; i < 12; i++) k.bar(C.yellow, S(i / 12, 0.015), S((i + 1) / 12, 0.015), 0.03, 0.008);
}

/** The flare: a square lattice mast, red and white by sections, the riser inside. */
function flareMast(k: Kit): void {
  const { x, z, h } = FLARE, N = 9, H = h - 0.12;
  const w = (t: number) => 0.075 - 0.055 * t;
  k.box(C.slab, [x, Y + 0.012, z], [0.2, 0.024, 0.2]);
  const c = (i: number, t: number): V3 => [x + (i === 0 || i === 3 ? -1 : 1) * w(t), Y + t * H, z + (i < 2 ? -1 : 1) * w(t)];
  for (let j = 0; j < N; j++) {
    const t0 = j / N, t1 = (j + 1) / N, col = j % 2 ? C.white : C.red;
    for (let i = 0; i < 4; i++) {
      const n = (i + 1) % 4;
      k.bar(col, c(i, t0), c(i, t1), 0.011);
      k.bar(col, c(i, t1), c(n, t1), 0.007);
      k.bar(col, j % 2 ? c(i, t0) : c(n, t0), j % 2 ? c(n, t1) : c(i, t1), 0.006);
    }
  }
  k.as('metal', () => {
    k.cyl(C.pipe, [x, Y, z], 0.014, 0.016, h, 10);
    k.cyl(C.dark, [x, Y + h - 0.06, z], 0.027, 0.02, 0.06, 12);
    // Knock-out drum and its line from the rack.
    drum(k, [x, Y + 0.085, z + 0.22], 0.04, 0.09, 'z', C.shell);
    k.pipe(C.pipe, [[x, Y + 0.085, z + 0.14], [x, Y + 0.085, z]], 0.014);
    k.pipe(C.pipe, [[x - 0.09, RACK_Y[1] + 0.03, RACK_Z], [x - 0.09, RACK_Y[1] + 0.03, z + 0.22], [x - 0.09, Y + 0.09, z + 0.22], [x, Y + 0.09, z + 0.22]], 0.013, 0.03);
  });
  for (const s of [-0.05, 0.05]) k.box(C.slab, [x, Y + 0.025, z + 0.22 + s], [0.07, 0.05, 0.02]);
  deck(k, x, Y + h - 0.13, z, 0.02, 0, Math.PI * 2);
}

/** Unit 2: the vacuum column — a fat middle between two slim ends, on a tall skirt. */
function vacuumColumn(k: Kit): void {
  const { x, z, r, h } = VAC;
  foot(k, x, z, r * 0.62, 0.17);
  const y0 = Y + 0.17, H = h - 0.17;
  k.as('metal', () => {
    vessel(k, x, y0, z, [[r * 0.6, 0], [r * 0.6, H * 0.14], [r, H * 0.28], [r, H * 0.7], [r * 0.62, H * 0.84], [r * 0.62, H], ...dome(r * 0.62, H)], C.shell, 24);
    for (const f of [0.36, 0.45, 0.54, 0.63]) k.ring(C.seam, [x, y0 + H * f, z], r, 0.0035, 24);
    nozzle(k, x, y0 + H * 0.42, z, r, 0.4, 0.028);
    nozzle(k, x, y0 + H * 0.58, z, r, 2.7, 0.018);
    const top = y0 + H + r * 0.34;
    k.pipe(C.pipe, [[x, top, z], [x, top + 0.09, z], [x + 0.145, top + 0.09, z], [x + 0.145, RACK_Y[1] + 0.09, z], [x + 0.145, RACK_Y[1] + 0.09, RACK_Z]], 0.024, 0.045, 10);
    k.pipe(C.rust, [[x - 0.05, y0 + 0.05, z], [x - 0.05, y0 + 0.05, z + 0.17], [MAIN.x + 0.05, y0 + 0.05, z + 0.17], [MAIN.x + 0.05, y0 + 0.05, MAIN.z]], 0.015, 0.03);
  });
  k.cyl(C.orange, [x, y0 + H * 0.655, z], r + 0.002, r + 0.002, 0.03, 24);
  deck(k, x, y0 + H * 0.3, z, r, 0.2, 3.3);
  deck(k, x, y0 + H * 0.72, z, r, -0.4, 3.3);
  deck(k, x, y0 + H * 0.99, z, r * 0.62, 0, Math.PI * 2);
  ladder(k, x, z, r, 1.2, Y + 0.05, y0 + H * 0.72);
  ladder(k, x, z, r * 0.62, 1.9, y0 + H * 0.72, y0 + H * 0.99);
}

/** Unit 3: the catalytic cracker — regenerator and riser-reactor in a steel frame, joined by slanted pipes. */
function cracker(k: Kit): void {
  const x0 = -0.735, x1 = -0.27, z0 = -1.36, z1 = -1.1, top = Y + 1.02;
  k.box(C.slab, [(x0 + x1) / 2, Y + 0.015, (z0 + z1) / 2], [x1 - x0 + 0.05, 0.03, z1 - z0 + 0.05]);
  const mid = (REGEN.x + REACT.x) / 2 + 0.02, xs = [x0, mid, x1], ys = [Y + 0.24, Y + 0.62, top];
  for (const x of xs) for (const z of [z0, z1]) k.box(C.rust, [x, (Y + top) / 2, z], [0.018, top - Y, 0.018]);
  for (const y of ys) {
    for (const z of [z0, z1]) k.box(C.rust, [(x0 + x1) / 2, y, z], [x1 - x0, 0.02, 0.016]);
    for (const x of xs) k.box(C.rust, [x, y, (z0 + z1) / 2], [0.016, 0.02, z1 - z0]);
    // Rail along the front and the back.
    for (const z of [z0 - 0.012, z1 + 0.012]) {
      k.bar(C.yellow, [x0, y + 0.062, z], [x1, y + 0.062, z], 0.006);
      for (let i = 0; i <= 5; i++) k.bar(C.yellow, [x0 + ((x1 - x0) * i) / 5, y, z], [x0 + ((x1 - x0) * i) / 5, y + 0.062, z], 0.005);
    }
  }
  for (let i = 0; i < 2; i++) for (const z of [z0, z1]) {
    k.bar(C.rust, [x0, ys[i], z], [mid, ys[i + 1], z], 0.009);
    k.bar(C.rust, [mid, ys[i + 1], z], [x1, ys[i], z], 0.009);
  }
  k.as('metal', () => {
    const a = REGEN, y0 = Y + 0.24;
    vessel(k, a.x, y0, a.z, [[0.03, -0.12], [0.05, -0.05], [a.r, 0.08], [a.r, a.h * 0.78], [a.r * 0.96, a.h * 0.8], ...dome(a.r * 0.96, a.h * 0.8, 0.8)], C.shell, 22);
    for (const f of [0.2, 0.35, 0.5, 0.65]) k.ring(C.seam, [a.x, y0 + a.h * f, a.z], a.r, 0.0035, 22);
    k.cyl(C.steel, [a.x, y0 + a.h * 0.86, a.z], 0.03, 0.034, REGEN_TOP[1] - y0 - a.h * 0.86, 12);
    k.ring(C.dark, REGEN_TOP, 0.03, 0.006, 12);
    const b = REACT;
    vessel(k, b.x, Y + 0.3, b.z, [[0.028, -0.2], [0.028, 0.18], [b.r, 0.3], [b.r, b.h - 0.32], ...dome(b.r, b.h - 0.32, 0.8)], C.shellDark, 18);
    // Slanted standpipes between them, the overhead line to the column.
    k.pipe(C.orange, [[a.x + 0.06, y0 + 0.28, a.z], [b.x, Y + 0.17, b.z]], 0.024, 0, 10);
    k.pipe(C.orange, [[b.x - 0.03, Y + 0.72, b.z], [a.x + 0.06, y0 + 0.36, a.z]], 0.024, 0, 10);
    const ty = Y + b.h + 0.04;
    k.pipe(C.pipe, [[b.x, ty, b.z], [b.x, ty + 0.09, b.z], [b.x, ty + 0.09, MAIN.z - 0.03]], 0.02, 0.04, 10);
  });
  ladder(k, x1 - 0.0, z1 - 0.06, 0.01, 0, Y + 0.03, top);
}

const cache = new Map<number, Geoms>();
function plantGeoms(units: number): Geoms {
  const hit = cache.get(units);
  if (hit) return hit;
  const k = new Kit();
  // The process pad: joints, drain, curb.
  k.box(C.pad, [-0.375, Y + 0.003, -0.825], [1.15, 0.008, 1.25]);
  for (const x of [-0.6, -0.2]) k.box(C.joint, [x, Y + 0.008, -0.825], [0.01, 0.003, 1.2]);
  k.box(C.joint, [-0.375, Y + 0.008, -0.45], [1.1, 0.004, 0.022]);
  for (const z of [-1.433, -0.217]) k.box(C.curb, [-0.375, Y + 0.022, z], [1.15, 0.044, 0.034]);
  for (const x of [-0.933, 0.183]) k.box(C.curb, [x, Y + 0.022, -0.825], [0.034, 0.044, 1.25]);
  mainColumn(k);
  stripper(k);
  heater(k);
  exchangers(k);
  refluxDrum(k);
  pipeRack(k);
  tankFarm(k);
  sphere(k);
  flareMast(k);
  if (units >= 2) vacuumColumn(k);
  else reserved(k, -0.15, 0.13, -1.35, -1.07);
  if (units >= 3) cracker(k);
  else reserved(k, -0.71, -0.29, -1.36, -1.12);
  const g = k.build();
  cache.set(units, g);
  return g;
}

// ---------------------------------------------------------------- moving parts

const fan = (() => {
  const k = new Kit();
  k.as('metal', () => {
    for (let i = 0; i < 5; i++) k.box(C.pipe, [Math.cos(i * 1.2566) * 0.045, 0, Math.sin(i * 1.2566) * 0.045], [0.076, 0.004, 0.022], [0.35, -i * 1.2566, 0]);
    k.cyl(C.dark, [0, -0.006, 0], 0.014, 0.016, 0.014, 8);
  });
  return k.build();
})();
/** Floating roof: a pontoon disc in the product's colour, with ribs and hatches. */
const roofOf = (color: string): Geoms => {
  const k = new Kit();
  const r = TANK.r - 0.01;
  k.as('metal', () => {
    k.cyl(color, [0, -0.012, 0], r, r, 0.012, 32);
    k.ring(C.steel, [0, 0.002, 0], r - 0.02, 0.008, 28);
    for (let i = 0; i < 4; i++) k.box(C.steel, [0, 0.002, 0], [r * 1.8, 0.006, 0.006], [0, (i * Math.PI) / 4, 0]);
    k.cyl(C.yellow, [0.05, 0, 0.09], 0.014, 0.014, 0.018, 8);
    k.cyl(C.yellow, [-0.1, 0, -0.04], 0.014, 0.014, 0.018, 8);
  });
  return k.build();
};
const ROOFS = TANKS.map((t) => roofOf(t.item === 'oil' ? '#4a4038' : C.petrol));
const MARK_GEO = new THREE.BoxGeometry(0.014, 0.016, 0.05);
const MARK_MAT = new THREE.MeshBasicMaterial({ color: '#ff5a3c', toneMapped: false });
const FLAME = new THREE.ConeGeometry(0.055, 0.24, 7).translate(0, 0.12, 0);
const FLAME_MAT = new THREE.MeshBasicMaterial({ color: '#ff8a2b', toneMapped: false, transparent: true, opacity: 0.9 });
const CORE_MAT = new THREE.MeshBasicMaterial({ color: '#ffe27a', toneMapped: false });
const BURNER_GEO = new THREE.BoxGeometry(0.036, 0.03, 0.006);
const LAMP_GEO = new THREE.SphereGeometry(0.013, 8, 6);
const RED = new THREE.MeshBasicMaterial({ color: '#ff4a35', toneMapped: false });
/** Aircraft warning lamps. */
const LAMPS: V3[] = [
  [MAIN.x + 0.05, Y + MAIN.h + 0.12, MAIN.z],
  [FLARE.x + 0.035, Y + FLARE.h - 0.06, FLARE.z],
];
const IDLE: RefineryStatus = { run: 1, oil: 0.55, fuel: 0.7 };

export function RefineryPlant({ units = 1, phase = 0, x = 0, status }: { units?: number; phase?: number; x?: number; status?: () => RefineryStatus }) {
  const n = Math.max(1, Math.min(3, Math.round(units)));
  const g = useMemo(() => plantGeoms(n), [n]);
  const fans = useRef<Array<THREE.Group | null>>([]);
  const roofs = useRef<Array<THREE.Group | null>>([]);
  const marks = useRef<Array<THREE.Mesh | null>>([]);
  const flame = useRef<THREE.Group>(null);
  const smoke = useRef<THREE.Group>(null);
  const lamps = useRef<THREE.Group>(null);
  const spin = useRef(0);
  const level = useRef<[number, number] | null>(null);
  // Each plant's own burner glow (it dims with the work).
  const burn = useMemo(() => new THREE.MeshBasicMaterial({ color: C.glow, toneMapped: false }), []);
  useFrame((state, dt) => {
    const s = status?.() ?? IDLE;
    const t = state.clock.getElapsedTime() + phase;
    spin.current += Math.min(dt, 0.1) * 9 * s.run;
    for (const f of fans.current) if (f) f.rotation.y = spin.current;
    // The roofs glide to the stock's level (kept in the upper part, where they can be seen from the side; the gauges run the full height).
    const want: [number, number] = [s.oil, s.fuel];
    const e = level.current ? 1 - Math.exp(-dt * 2) : 1;
    const lv = (level.current ??= [...want]);
    want.forEach((w, i) => {
      lv[i] += (w - lv[i]) * e;
      const y = Y + 0.025 + TANK.h * (0.36 + 0.58 * Math.max(0, Math.min(1, lv[i])));
      const r = roofs.current[i], m = marks.current[i];
      if (r) r.position.y = y;
      if (m) m.position.y = Y + 0.025 + TANK.h * (0.1 + 0.8 * Math.max(0, Math.min(1, lv[i])));
    });
    if (flame.current) {
      const k = 0.28 + 0.85 * s.run; // idle: the pilot flame
      flame.current.scale.set(k * (1 + Math.sin(t * 13) * 0.08), k * (1 + Math.sin(t * 9) * 0.12 + Math.sin(t * 23 + 1) * 0.08), k * (1 + Math.cos(t * 11) * 0.08));
      flame.current.rotation.z = -0.12 + Math.sin(t * 2.3) * 0.06;
    }
    if (smoke.current) smoke.current.visible = s.run > 0.08;
    burn.color.setRGB(0.14 + 0.86 * s.run, 0.1 + 0.22 * s.run * (1 + Math.sin(t * 17) * 0.15), 0.08);
    if (lamps.current) lamps.current.visible = t % 1.6 < 0.8;
  });
  const cx = (HEAT.x0 + HEAT.x1) / 2;
  return (
    <group position-x={x}>
      <Parts g={g} />
      {FANS.map((fx, i) => (
        <group key={fx} position={[fx, FAN_Y + 0.032, RACK_Z]}>
          <group ref={(o) => (fans.current[i] = o)}>
            <Parts g={fan} cast={false} />
          </group>
        </group>
      ))}
      {TANKS.map((q, i) => (
        <group key={q.item}>
          <group ref={(o) => (roofs.current[i] = o)} position={[q.x, Y + 0.2, TANK.z]}>
            <Parts g={ROOFS[i]} cast={false} />
          </group>
          <mesh
            ref={(o) => (marks.current[i] = o)}
            geometry={MARK_GEO}
            material={MARK_MAT}
            position={[q.x + Math.cos(GAUGE_A) * (TANK.r + 0.014), Y + 0.2, TANK.z + Math.sin(GAUGE_A) * (TANK.r + 0.014)]}
            rotation-y={-GAUGE_A}
          />
        </group>
      ))}
      {[-0.09, 0, 0.09].map((o) => (
        <mesh key={o} geometry={BURNER_GEO} material={burn} position={[cx + o, Y + 0.125, HEAT.z1 + 0.004]} />
      ))}
      <group ref={flame} position={[FLARE.x, Y + FLARE.h, FLARE.z]}>
        <mesh geometry={FLAME} material={FLAME_MAT} />
        <mesh geometry={FLAME} material={CORE_MAT} scale={0.55} />
      </group>
      <group ref={smoke}>
        <Steam origin={STACK} count={4} rise={0.6} spread={0.12} size={0.07} phase={phase} color="#d9dbde" />
        {n >= 3 && <Steam origin={REGEN_TOP} count={4} rise={0.5} spread={0.1} size={0.06} phase={phase + 1.7} />}
      </group>
      <group ref={lamps}>
        {LAMPS.map((p) => (
          <mesh key={p[0]} geometry={LAMP_GEO} material={RED} position={p} />
        ))}
      </group>
    </group>
  );
}
