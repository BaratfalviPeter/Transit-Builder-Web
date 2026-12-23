/**
 * TrainModel — a six-axle diesel locomotive and the freight wagons:
 *
 *   - Locomotive: a road-switcher — raked low nose, cab with a raised roof,
 *     long hood with doors, intake grilles and radiator fans, handrails,
 *     snowplough. Body colour per train; the line's colour as a band all round;
 *   - wagons by cargo (WAGON_FOR): hopper (coal), tank (oil, petrol), boxcar
 *     (goods), stake flat car (planks), each with a mark in the line's colour.
 *     The hopper's and the flat car's load is its own mesh.
 *
 * Units: design units (the game scales them by TRAIN_SCALE). Origin: the car's centre at RAIL-TOP
 * height, +X forward. Every car is CAR_LEN long (the loco LOCO_LEN), its
 * bogies CAR_BOGIE / LOCO_BOGIE from the centre — a renderer places each car
 * by putting its two bogies on the track. Keep within z ±0.15, y ≤ 0.56
 * (the station's shed, the tunnels and the filling rack count on it).
 *
 * Draw calls: merged vertex-coloured parts (modelKit), cached per colours:
 * loco 2, wagon 1, load 1, and a contact shadow under each car.
 */

import { forwardRef, useMemo } from 'react';
import * as THREE from 'three';
import { paintMat } from './lowPoly';
import { coalHeap, contactShadow, Kit, Parts, rnd, SHADOW_MAT, type Geoms } from './modelKit';
import type { Item } from '../sim';

// Design units (the game draws trains ×TRAIN_SCALE, see sim/rail.ts).
export const LOCO_LEN = 1.45;
export const CAR_LEN = 1.15;
/** Gap between two cars' couplers. */
export const CAR_GAP = 0.05;
/** Bogie centres from a car's centre (loco / wagon). */
export const LOCO_BOGIE = 0.47;
export const CAR_BOGIE = 0.4;
/** Track half-gauge (the wheels sit on the rails; see Rails.tsx). */
export const HALF_GAUGE = 0.075;

export type WagonKind = 'hopper' | 'tank' | 'box' | 'flat';

/** Which wagon carries what. */
export const WAGON_FOR: Record<Item, WagonKind> = {
  ore: 'hopper',
  crushed: 'hopper',
  oil: 'tank',
  goods: 'box',
  fuel: 'tank',
  log: 'flat',
  plank: 'flat',
};

/** Locomotive body colours (a train's pick depends on its id). */
export const LOCO_COLORS = ['#3d86b0', '#c9472f', '#3c9160', '#e09a2c', '#737b92', '#3a63b5'];

const DARK = '#25272b';
const FRAME = '#34373c';
const STEEL = '#8a9096';
const CHROME = '#c0c5ca';
const WHEEL = '#54585d';
const YELLOW = '#e8bb2c';
const GLASS = '#1d2a35';
const SHINE = '#56748a';
const CREAM = '#efe8d6';
const LAMP = '#fff0bd';
const RED = '#d8291f';
const GRILLE = '#1f2226';
const WOOD = '#a57a4d';

const SIDES = [1, -1] as const;

/** `color` made darker (< 1) or lighter (> 1). */
const shade = (color: string, f: number) => `#${new THREE.Color(color).multiplyScalar(f).getHexString()}`;

/** A drum along X (radius, length) / along Z. */
const drumX = (k: Kit, color: string, x: number, y: number, z: number, r: number, len: number, seg = 12) =>
  k.add(new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, z), color);
const drumZ = (k: Kit, color: string, x: number, y: number, z: number, r: number, len: number, seg = 12) =>
  k.add(new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2).translate(x, y, z), color);

// ---------------------------------------------------------------- running gear

/** A bogie centred at x: wheels on the rails, side frames with springs and axle boxes. */
function bogie(k: Kit, x: number, axles: number[], r: number): void {
  const end = axles[axles.length - 1];
  for (const dx of axles) {
    drumX(k, DARK, x + dx, r, 0, 0.008, 0.012, 6);
    for (const s of SIDES) {
      drumZ(k, WHEEL, x + dx, r, s * HALF_GAUGE, r, 0.018, 16);
      drumZ(k, STEEL, x + dx, r, s * (HALF_GAUGE + 0.0095), r * 0.78, 0.002, 14);
      drumZ(k, FRAME, x + dx, r, s * (HALF_GAUGE + 0.011), r * 0.62, 0.002, 12);
      // Axle box with its bright cap.
      k.box(DARK, [x + dx, r + 0.002, s * 0.107], [0.032, 0.032, 0.016]);
      drumZ(k, STEEL, x + dx, r, s * 0.1165, 0.01, 0.006, 8);
    }
    k.box(DARK, [x + dx, r, 0], [0.012, 0.012, HALF_GAUGE * 2]);
  }
  for (const s of SIDES) {
    // Side frame: a beam, cranked down to the axle boxes at its ends.
    k.plate(FRAME, [[-end - 0.034, 0.05], [-end - 0.02, 0.05], [-end + 0.03, 0.036], [end - 0.03, 0.036], [end + 0.02, 0.05], [end + 0.034, 0.05], [end + 0.034, 0.064], [end - 0.01, 0.075], [-end + 0.01, 0.075], [-end - 0.034, 0.064]], 0.012, [x, 0, s * 0.106]);
    for (let i = 0; i + 1 < axles.length; i++) {
      const mid = x + (axles[i] + axles[i + 1]) / 2;
      for (const d of [-0.012, 0.012]) k.cyl(STEEL, [mid + d, 0.036, s * 0.113], 0.0075, 0.0075, 0.034, 8);
      k.box(DARK, [mid, 0.036, s * 0.113], [0.044, 0.006, 0.018]);
    }
  }
  k.box(DARK, [x, 0.064, 0], [end * 1.2, 0.03, 0.19]);
}

/** Knuckle coupler, air hose and the end beam (sign: +1 front, −1 back). */
function coupler(k: Kit, half: number, sign: number, y = 0.1): void {
  const x = sign * half;
  k.box(DARK, [x - sign * 0.012, y, 0], [0.026, 0.044, 0.25]);
  k.box(STEEL, [x + sign * 0.018, y - 0.006, 0], [0.045, 0.02, 0.024]);
  k.box(STEEL, [x + sign * 0.043, y - 0.006, 0.006], [0.02, 0.03, 0.034]);
  k.pipe(DARK, [[x + sign * 0.002, y - 0.01, 0.05], [x + sign * 0.026, y - 0.02, 0.05], [x + sign * 0.03, y - 0.055, 0.046]], 0.005, 0.012, 5);
}

/** Wagon underframe: sills, bogies, brake gear, couplers, tail lamps. */
function underframe(k: Kit, deck: number, sill = FRAME): void {
  const h = CAR_LEN / 2;
  k.box(DARK, [0, deck - 0.026, 0], [CAR_LEN - 0.06, 0.034, 0.07]);
  for (const s of SIDES) k.box(sill, [0, deck - 0.012, s * 0.126], [CAR_LEN - 0.05, 0.028, 0.012]);
  for (const x of [-CAR_BOGIE, 0, CAR_BOGIE]) k.box(DARK, [x, deck - 0.018, 0], [0.05, 0.024, 0.24]);
  for (const x of [-CAR_BOGIE, CAR_BOGIE]) bogie(k, x, [-0.066, 0.066], 0.036);
  drumX(k, STEEL, -0.13, 0.07, 0.07, 0.022, 0.11, 10);
  k.box(DARK, [0.12, 0.072, -0.07], [0.07, 0.034, 0.04]);
  k.bar(STEEL, [-0.28, 0.062, 0], [0.28, 0.062, 0], 0.008);
  for (const e of SIDES) {
    coupler(k, h, e);
    for (const s of SIDES) {
      k.box(YELLOW, [e * (h - 0.02), 0.052, s * 0.128], [0.036, 0.006, 0.02]); // foot step
      k.box(FRAME, [e * (h - 0.004), 0.074, s * 0.128], [0.004, 0.046, 0.018]);
    }
  }
  for (const s of SIDES) k.box(RED, [-h - 0.0015, 0.102, s * 0.1], [0.004, 0.018, 0.022]);
}

/** A ladder flat against a side (z) from y0 to y1 at x. */
function ladder(k: Kit, x: number, z: number, y0: number, y1: number, color = STEEL): void {
  for (const d of [-0.018, 0.018]) k.bar(color, [x + d, y0, z], [x + d, y1, z], 0.005);
  for (let y = y0 + 0.02; y < y1; y += 0.034) k.box(color, [x, y, z], [0.036, 0.005, 0.005]);
}

// ---------------------------------------------------------------- locomotive

function locoKit(paint: string, stripe: string): Kit {
  const k = new Kit();
  k.slot = 'metal';
  const h = LOCO_LEN / 2;
  const deep = shade(paint, 0.6), roof = '#7b8188';
  const deck = 0.15;
  const HW = 0.19, CW = 0.27, NW = 0.204; // hood, cab, nose widths
  const H0 = -h + 0.055, H1 = 0.2; // long hood
  const C1 = 0.44, N1 = h - 0.055; // cab front, nose front
  const hx = (H0 + H1) / 2, hl = H1 - H0;

  // Frame with a cream edge, walkway, hazard-striped end beams, snowplough.
  k.box(FRAME, [0, deck - 0.022, 0], [LOCO_LEN - 0.03, 0.044, 0.29]);
  k.box('#494d53', [0, deck + 0.001, 0], [LOCO_LEN - 0.05, 0.003, 0.284]);
  for (const s of SIDES) k.box(CREAM, [0, deck - 0.012, s * 0.1455], [LOCO_LEN - 0.04, 0.014, 0.002]);
  for (const e of SIDES) {
    k.box(DARK, [e * (h - 0.012), 0.096, 0], [0.026, 0.1, 0.27]);
    for (let i = 0; i < 9; i++) k.box(i % 2 ? CREAM : RED, [e * (h + 0.0015), 0.13, (i - 4) * 0.03], [0.002, 0.028, 0.03]);
    coupler(k, h, e, 0.095);
    k.plate(YELLOW, [[-0.125, 0.018], [0.125, 0.018], [0.135, 0.062], [-0.135, 0.062]], 0.008, [e * (h + 0.006), 0, 0], Math.PI / 2);
    k.box(DARK, [e * (h + 0.0105), 0.04, 0], [0.002, 0.044, 0.006]);
  }

  // Long hood: chamfered top edges, line band between cream lines, doors.
  const hood = (color: string, x: number, len: number, w: number, top: number) => {
    const a = w / 2;
    k.plate(color, [[-a, deck], [a, deck], [a, top - 0.026], [a - 0.022, top], [-a + 0.022, top], [-a, top - 0.026]], len, [x, 0, 0], Math.PI / 2);
  };
  hood(paint, hx, hl, HW, 0.43);
  hood(roof, hx - 0.03, hl - 0.1, 0.13, 0.436);
  /** The livery along a side: line band with cream edges. */
  const band = (x0: number, x1: number, w: number) => {
    for (const s of SIDES) {
      const x = (x0 + x1) / 2, l = x1 - x0;
      k.box(stripe, [x, 0.226, s * (w / 2 + 0.0012)], [l, 0.036, 0.003]);
      for (const y of [0.204, 0.248]) k.box(CREAM, [x, y, s * (w / 2 + 0.001)], [l, 0.007, 0.003]);
    }
  };
  band(H0, H1, HW);
  band(H1, C1, CW);
  for (const s of SIDES) {
    const z = s * (HW / 2 + 0.001);
    for (let i = 0; i < 8; i++) {
      const x = H0 + 0.27 + i * 0.073;
      k.box(deep, [x, 0.3, z], [0.003, 0.19, 0.002]);
      for (const y of [0.17, 0.27, 0.34]) k.box(CHROME, [x + 0.01, y, z + s * 0.001], [0.008, 0.004, 0.003]);
      if (i % 2 === 0) for (let q = 0; q < 3; q++) k.box(deep, [x + 0.036, 0.29 + q * 0.012, z], [0.042, 0.005, 0.003]);
    }
    // Radiator intake at the rear, dynamic-brake grille, engine-air filter.
    for (const [x, w, y, hh] of [[H0 + 0.14, 0.21, 0.34, 0.1], [H0 + 0.56, 0.17, 0.377, 0.046], [H1 - 0.06, 0.08, 0.365, 0.07]]) {
      k.box(CHROME, [x, y, z], [w + 0.008, hh + 0.008, 0.003]);
      k.box(GRILLE, [x, y, z + s * 0.001], [w, hh, 0.003]);
      const n = Math.round(w / 0.014);
      for (let i = 1; i < n; i++) k.box('#555a61', [x - w / 2 + (i * w) / n, y, z + s * 0.0025], [0.004, hh, 0.002]);
    }
  }
  // Roof: three fans under guards, brake blister, exhaust, lifting eyes.
  for (const x of [H0 + 0.1, H0 + 0.225, H0 + 0.35]) {
    k.cyl('#494d53', [x, 0.434, 0], 0.052, 0.055, 0.014, 18);
    k.cyl(GRILLE, [x, 0.448, 0], 0.046, 0.046, 0.001, 18);
    for (let i = 0; i < 4; i++) k.box(STEEL, [x, 0.451, 0], [0.088, 0.002, 0.007], [0, (i * Math.PI) / 4 + 0.2, 0]);
    k.ring(CHROME, [x, 0.4525, 0], 0.03, 0.0018, 16);
    k.cyl(CHROME, [x, 0.45, 0], 0.01, 0.01, 0.006, 8);
  }
  k.plate(paint, [[-0.09, 0.4], [0.09, 0.4], [0.09, 0.44], [0.065, 0.458], [-0.065, 0.458], [-0.09, 0.44]], 0.19, [H0 + 0.56, 0, 0], Math.PI / 2);
  for (const x of [-0.045, 0.045]) k.cyl(GRILLE, [H0 + 0.56 + x, 0.458, 0], 0.034, 0.036, 0.007, 14);
  k.box(DARK, [H0 + 0.71, 0.45, 0], [0.07, 0.034, 0.05]);
  k.box('#0f1012', [H0 + 0.71, 0.4675, 0], [0.054, 0.002, 0.034]);
  for (const x of [H0 + 0.02, H1 - 0.03]) for (const s of SIDES) k.box(YELLOW, [x, 0.436, s * 0.062], [0.014, 0.012, 0.004]);

  // Cab: raked front, arched roof with overhang, window bands.
  k.plate(paint, [[H1, deck], [C1, deck], [C1, 0.365], [C1 - 0.018, 0.492], [H1, 0.492]], CW, [0, 0, 0]);
  const cx = (H1 + C1) / 2, arch: Array<[number, number]> = [[-0.146, 0.484], [0.146, 0.484], [0.142, 0.498], [0.095, 0.516], [0.04, 0.523], [-0.04, 0.523], [-0.095, 0.516], [-0.142, 0.498]];
  k.plate(roof, arch, C1 - H1 + 0.036, [cx - 0.002, 0, 0], Math.PI / 2);
  const lean = Math.atan2(0.018, 0.127);
  const onFront = (y: number, off: number, z: number): [number, number, number] => [C1 - (y - 0.365) * Math.tan(lean) + off, y, z];
  for (const s of SIDES) {
    k.box(DARK, onFront(0.425, 0, s * 0.066), [0.004, 0.086, 0.118], [0, 0, lean]);
    k.box(GLASS, onFront(0.425, 0.0015, s * 0.066), [0.004, 0.074, 0.106], [0, 0, lean]);
    k.box(SHINE, onFront(0.425, 0.0035, s * 0.066 + 0.02), [0.002, 0.066, 0.012], [0.4, 0, lean]);
    k.box(DARK, onFront(0.402, 0.004, s * 0.05), [0.002, 0.004, 0.07], [s * 0.4, 0, lean]);
    // Rear windows over the walkway, side windows, sunshade, door, mirror.
    k.box(GLASS, [H1 - 0.001, 0.425, s * 0.116], [0.003, 0.07, 0.026]);
    const z = s * (CW / 2 + 0.001);
    k.box(DARK, [cx - 0.01, 0.415, z], [0.15, 0.088, 0.003]);
    for (const d of [-0.037, 0.037]) {
      k.box(GLASS, [cx - 0.01 + d, 0.415, z + s * 0.001], [0.066, 0.076, 0.003]);
      k.box(SHINE, [cx - 0.01 + d, 0.415, z + s * 0.002], [0.009, 0.066, 0.003], [0, 0, -0.35]);
    }
    k.box(CREAM, [cx - 0.01, 0.365, z + s * 0.004], [0.14, 0.008, 0.01]);
    k.box(deep, [cx - 0.01, 0.468, z + s * 0.007], [0.16, 0.004, 0.018], [s * 0.35, 0, 0]);
    k.box(CREAM, [cx - 0.01, 0.305, z + s * 0.0005], [0.082, 0.04, 0.003]);
    for (const d of [-0.024, -0.008, 0.008, 0.024]) k.box(deep, [cx - 0.01 + d, 0.305, z + s * 0.002], [0.008, 0.026, 0.003]);
    k.box(DARK, [C1 - 0.022, 0.425, s * 0.146], [0.005, 0.04, 0.016]);
  }
  // Horn cluster, antenna dome, rotating beacon's foot.
  for (const [dz, l] of [[-0.016, 0.05], [0, 0.066], [0.016, 0.05]]) k.add(new THREE.CylinderGeometry(0.0085, 0.003, l, 8).rotateZ(-Math.PI / 2).translate(cx + 0.03 + l / 2, 0.536, dz), CHROME);
  k.box(DARK, [cx + 0.03, 0.529, 0], [0.012, 0.012, 0.04]);
  k.cyl(CREAM, [cx - 0.06, 0.521, 0.05], 0.016, 0.02, 0.014, 10);
  k.cyl(DARK, [cx - 0.06, 0.521, -0.05], 0.013, 0.014, 0.008, 10);

  // Short nose: raked and rounded, bands wrapping round its front, chevron.
  k.plate(paint, [[C1, deck], [N1, deck], [N1, 0.262], [N1 - 0.012, 0.296], [N1 - 0.045, 0.326], [N1 - 0.09, 0.342], [C1, 0.352]], NW, [0, 0, 0]);
  band(C1, N1, NW);
  k.box(stripe, [N1 + 0.0012, 0.226, 0], [0.003, 0.036, NW + 0.005]);
  for (const y of [0.204, 0.248]) k.box(CREAM, [N1 + 0.001, y, 0], [0.003, 0.007, NW + 0.004]);
  k.box(deep, [N1 + 0.001, 0.176, 0.045], [0.002, 0.04, 0.07]);
  k.box(CHROME, [N1 + 0.003, 0.176, 0.075], [0.003, 0.01, 0.004]);
  for (const s of SIDES) k.box(GRILLE, [(C1 + N1) / 2 + 0.01, 0.295, s * (NW / 2 + 0.001)], [0.09, 0.04, 0.002]);
  // Headlights in a housing over the windscreen; number boards beside.
  k.box(DARK, [C1 + 0.002, 0.489, 0], [0.026, 0.03, 0.08]);
  for (const s of SIDES) k.box(CREAM, [C1 + 0.004, 0.49, s * 0.082], [0.016, 0.02, 0.058]);
  for (const s of SIDES) for (const i of [-1, 0, 1]) k.box(DARK, [C1 + 0.0125, 0.49, s * 0.082 + i * 0.013], [0.002, 0.012, 0.006]);
  k.box(DARK, [H0 - 0.004, 0.385, 0], [0.012, 0.03, 0.07]);

  // Handrails with stanchions, end railings, corner steps.
  for (const s of SIDES) {
    const z = s * 0.137, top = 0.262;
    k.bar(YELLOW, [H0 + 0.01, top, z], [H1 - 0.012, top, z], 0.007);
    for (let i = 0; i <= 6; i++) k.bar(YELLOW, [H0 + 0.01 + (i * (hl - 0.022)) / 6, deck, z], [H0 + 0.01 + (i * (hl - 0.022)) / 6, top, z], 0.0065);
    k.bar(YELLOW, [C1 + 0.03, top, z], [N1, top, z], 0.007);
    for (const x of [C1 + 0.03, N1]) k.bar(YELLOW, [x, deck, z], [x, top, z], 0.0065);
    for (const e of SIDES) {
      const x = e * (h - 0.016);
      k.bar(YELLOW, [x, 0.07, z], [x, top, z], 0.007);
      k.bar(YELLOW, [x, top, z], [x, top, s * 0.035], 0.007);
      k.bar(YELLOW, [x, deck, s * 0.035], [x, top, s * 0.035], 0.0065);
      k.box(DARK, [e * (h - 0.043), 0.085, s * 0.132], [0.05, 0.09, 0.02]);
      for (let i = 0; i < 3; i++) k.box(CREAM, [e * (h - 0.043), 0.046 + i * 0.034, s * 0.143], [0.046, 0.005, 0.012]);
    }
  }
  // Belly: fuel tank with bevelled sides and filler, air reservoirs, bogies.
  k.plate(FRAME, [[-0.09, 0.03], [0.09, 0.03], [0.124, 0.058], [0.124, 0.12], [-0.124, 0.12], [-0.124, 0.058]], 0.34, [0, 0, 0], Math.PI / 2);
  for (const x of [-0.11, 0, 0.11]) k.plate(DARK, [[-0.0915, 0.0285], [0.0915, 0.0285], [0.1265, 0.057], [0.1265, 0.12], [-0.1265, 0.12], [-0.1265, 0.057]], 0.007, [x, 0, 0], Math.PI / 2);
  for (const s of SIDES) {
    drumX(k, STEEL, 0.06, 0.11, s * 0.133, 0.012, 0.18, 8);
    k.box(RED, [-0.07, 0.095, s * 0.126], [0.022, 0.022, 0.005]);
  }
  for (const x of [-LOCO_BOGIE, LOCO_BOGIE]) bogie(k, x, [-0.1, 0, 0.1], 0.043);

  k.as('glow', () => {
    for (const s of SIDES) {
      drumX(k, LAMP, C1 + 0.0155, 0.489, s * 0.018, 0.0125, 0.003, 12);
      drumX(k, LAMP, h + 0.001, 0.165, s * 0.1, 0.011, 0.006, 10); // ditch lights
      drumX(k, LAMP, H0 - 0.011, 0.385, s * 0.017, 0.011, 0.003, 10);
      k.box(RED, [H0 - 0.001, 0.3, s * 0.07], [0.003, 0.016, 0.016]);
    }
    k.cyl('#ffa52e', [cx - 0.06, 0.529, -0.05], 0.009, 0.011, 0.016, 10);
  });
  return k;
}

// ---------------------------------------------------------------- wagons

/** Open hopper (coal): raked ends, ribbed sides, three discharge chutes. */
const HOP = { t: CAR_LEN / 2 - 0.03, b: 0.33, y0: 0.15, ym: 0.215, y1: 0.4, W: 0.268 };
function hopperKit(stripe: string): Kit {
  const k = new Kit();
  k.slot = 'metal';
  const paint = '#96503a', deep = shade(paint, 0.62);
  const { t, b, y0, ym, y1, W } = HOP;
  underframe(k, 0.12, deep);
  // Body: two sides, sloping ends and floor inside (open top).
  for (const s of SIDES) k.plate(paint, [[-t, ym + 0.03], [-b, y0], [b, y0], [t, ym + 0.03], [t, y1], [-t, y1]], 0.008, [0, 0, s * (W / 2 - 0.004)]);
  for (const e of SIDES) {
    k.bar(paint, [e * t, ym + 0.026, 0], [e * b, y0, 0], W - 0.012, 0.008);
    k.box(paint, [e * (t - 0.003), (ym + 0.03 + y1) / 2, 0], [0.007, y1 - ym - 0.03, W - 0.006]);
    // End posts, slope braces, brake wheel.
    for (const z of [-0.075, 0, 0.075]) k.box(deep, [e * (t + 0.003), (ym + y1) / 2 + 0.014, z], [0.008, y1 - ym - 0.03, 0.014]);
    for (const s of SIDES) k.bar(FRAME, [e * (t - 0.006), 0.13, s * 0.11], [e * (t - 0.006), ym + 0.035, s * 0.11], 0.014);
    for (const s of SIDES) ladder(k, e * (t - 0.036), s * (W / 2 + 0.0085), 0.13, y1 - 0.01, CHROME);
  }
  k.box(deep, [0, y1 - 0.035, 0], [t * 2 - 0.02, 0.004, W - 0.02]); // the hold, seen empty
  k.box(shade(paint, 0.4), [0, y1 - 0.0325, 0], [t * 1.3, 0.003, W - 0.05]);
  for (const s of SIDES) {
    const z = s * (W / 2 + 0.003);
    for (let i = 0; i <= 8; i++) {
      const x = -0.44 + i * 0.11;
      const foot = Math.abs(x) <= b ? y0 : y0 + ((Math.abs(x) - b) / (t - b)) * (ym + 0.03 - y0);
      k.box(deep, [x, (foot + y1) / 2, z], [0.012, y1 - foot, 0.008]);
    }
    // The line's band on a cream field, rims.
    k.box(CREAM, [0, 0.322, s * (W / 2 + 0.0055)], [0.42, 0.058, 0.004]);
    k.box(stripe, [0, 0.322, s * (W / 2 + 0.007)], [0.41, 0.046, 0.003]);
    for (let i = 0; i < 5; i++) k.box(CREAM, [-0.06 + i * 0.03, 0.322, s * (W / 2 + 0.0085)], [0.016, 0.02, 0.002]);
    k.box(deep, [0, y1 + 0.003, z - s * 0.003], [2 * t + 0.01, 0.014, 0.016]);
  }
  for (const e of SIDES) k.box(deep, [e * t, y1 + 0.003, 0], [0.016, 0.014, W + 0.006]);
  // Chutes with gates between the bogies.
  for (const x of [-0.17, 0, 0.17]) {
    k.plate(deep, [[-0.07, 0.155], [0.07, 0.155], [0.036, 0.075], [-0.036, 0.075]], 0.16, [x, 0, 0]);
    k.box(STEEL, [x, 0.073, 0], [0.076, 0.008, 0.172]);
    for (const s of SIDES) drumZ(k, YELLOW, x + 0.028, 0.095, s * 0.086, 0.011, 0.006, 8);
  }
  return k;
}
function hopperLoad(): Kit {
  const k = new Kit();
  coalHeap(k, 0, HOP.y1 - 0.006, HOP.t * 2 - 0.02, HOP.W - 0.02, 0.062);
  return k;
}

/** Tank car (oil, petrol): barrel on saddles, manway with a railed platform. */
function tankKit(stripe: string): Kit {
  const k = new Kit();
  k.slot = 'metal';
  const paint = '#cdd0d0', half = CAR_LEN / 2 - 0.1, y = 0.262, r = 0.122;
  underframe(k, 0.12);
  for (const s of SIDES) k.box(STEEL, [0, 0.126, s * 0.115], [CAR_LEN - 0.06, 0.005, 0.04]);
  const drum = (color: string, x: number, len: number, R: number) => k.add(new THREE.CylinderGeometry(R, R, len, 26, 1, true).rotateZ(Math.PI / 2).translate(x, y, 0), color);
  drum(paint, 0, half * 2, r);
  for (const e of SIDES) {
    k.add(new THREE.SphereGeometry(1, 26, 7, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ((-e * Math.PI) / 2).scale(0.05, r, r).translate(e * half, y, 0), shade(paint, 0.9));
    drum(STEEL, e * half, 0.008, r + 0.002);
    // Saddles, end railing.
    k.plate(FRAME, [[-0.105, 0.12], [0.105, 0.12], [0.115, 0.2], [0.07, 0.165], [0, 0.15], [-0.07, 0.165], [-0.115, 0.2]], 0.05, [e * 0.36, 0, 0], Math.PI / 2);
    drum(FRAME, e * 0.36, 0.016, r + 0.003);
    for (const s of SIDES) k.bar(YELLOW, [e * (CAR_LEN / 2 - 0.03), 0.12, s * 0.12], [e * (CAR_LEN / 2 - 0.03), 0.215, s * 0.12], 0.006);
    k.bar(YELLOW, [e * (CAR_LEN / 2 - 0.03), 0.215, -0.12], [e * (CAR_LEN / 2 - 0.03), 0.215, 0.12], 0.006);
  }
  // The line's colour: a wide belt round the middle, cream edges, drop badges.
  drum(stripe, 0, 0.21, r + 0.0015);
  for (const x of [-0.11, 0.11]) drum(CREAM, x, 0.012, r + 0.002);
  const drop: Array<[number, number]> = [[0, 0.03]];
  for (let i = 0; i <= 8; i++) {
    const a = 0.5 - (i / 8) * (Math.PI + 1);
    drop.push([Math.cos(a) * 0.0175, -0.008 + Math.sin(a) * 0.0175]);
  }
  for (const s of SIDES) {
    drumZ(k, CREAM, 0.055, y, s * (r + 0.001), 0.036, 0.008, 20);
    k.plate(DARK, drop, 0.003, [0.055, y - 0.001, s * (r + 0.0065)]);
    ladder(k, -0.045, s * (r + 0.011), 0.128, y + r + 0.012);
    k.box('#e8762b', [half - 0.075, y + 0.01, s * (r + 0.001)], [0.044, 0.032, 0.004]);
    k.box(DARK, [half - 0.075, y + 0.01, s * (r + 0.0025)], [0.044, 0.003, 0.002]);
    for (const [w, dy] of [[0.1, 0.03], [0.07, 0.014], [0.085, -0.002]]) k.box('#5b6066', [-0.27, y + dy, s * (r - 0.0015 + 0.0005)], [w, 0.006, 0.006]);
    // Platform rail.
    const z = s * 0.078, ty = y + r + 0.006;
    k.bar(YELLOW, [-0.12, ty + 0.044, z], [0.12, ty + 0.044, z], 0.0055);
    for (const x of [-0.12, 0, 0.12]) k.bar(YELLOW, [x, ty, z], [x, ty + 0.044, z], 0.0055);
  }
  k.box(FRAME, [0, y + r + 0.005, 0], [0.25, 0.006, 0.164]);
  k.cyl(paint, [0, y + r, 0], 0.042, 0.045, 0.03, 16);
  k.cyl(STEEL, [0, y + r + 0.03, 0], 0.036, 0.046, 0.006, 16);
  k.cyl(RED, [0.078, y + r, 0.02], 0.011, 0.013, 0.03, 8);
  k.cyl(STEEL, [-0.078, y + r, -0.02], 0.014, 0.016, 0.022, 8);
  // Bottom outlet.
  k.cyl(DARK, [0, 0.08, 0], 0.02, 0.014, 0.07, 10);
  return k;
}

/** Boxcar (goods): corrugated sides, sliding door, arched roof, parcel badge. */
function boxKit(stripe: string): Kit {
  const k = new Kit();
  k.slot = 'metal';
  const paint = '#c98a3c', deep = shade(paint, 0.66), roof = '#a9adb0';
  const L = CAR_LEN - 0.05, y0 = 0.13, y1 = 0.42, W = 0.262;
  underframe(k, 0.12);
  k.box(shade(paint, 0.9), [0, (y0 + y1) / 2, 0], [L, y1 - y0, W]);
  k.plate(roof, [[-W / 2 - 0.007, y1 - 0.006], [W / 2 + 0.007, y1 - 0.006], [W / 2 + 0.005, y1 + 0.006], [0.09, y1 + 0.026], [0.03, y1 + 0.037], [-0.03, y1 + 0.037], [-0.09, y1 + 0.026], [-W / 2 - 0.005, y1 + 0.006]], L + 0.012, [0, 0, 0], Math.PI / 2);
  for (let i = 0; i < 10; i++) {
    const x = -L / 2 + 0.03 + (i * (L - 0.06)) / 9;
    k.plate(shade(roof, 0.75), [[-W / 2 - 0.007, y1 + 0.006], [-0.09, y1 + 0.026], [-0.03, y1 + 0.037], [0.03, y1 + 0.037], [0.09, y1 + 0.026], [W / 2 + 0.007, y1 + 0.006], [0.09, y1 + 0.029], [0.03, y1 + 0.041], [-0.03, y1 + 0.041], [-0.09, y1 + 0.029]], 0.007, [x, 0, 0], Math.PI / 2);
  }
  k.box(FRAME, [0, y1 + 0.043, 0], [L - 0.04, 0.005, 0.034]);
  const D = 0.15; // half the door's width
  for (const s of SIDES) {
    const z = s * (W / 2);
    for (const e of SIDES)
      for (let i = 0; i < 9; i++) k.box(paint, [e * (D + 0.028 + i * 0.043), (y0 + y1) / 2, z], [0.023, y1 - y0 - 0.03, 0.01]);
    for (const y of [y0 + 0.007, y1 - 0.01]) k.box(deep, [0, y, z + s * 0.002], [L, 0.014, 0.012]);
    // Door on its rails, two leaves with bracing and handles.
    k.box(CREAM, [0, (y0 + y1) / 2, z + s * 0.004], [D * 2, y1 - y0 - 0.034, 0.008]);
    k.box(stripe, [0, (y0 + y1) / 2, z + s * 0.0065], [D * 2 - 0.016, y1 - y0 - 0.05, 0.006]);
    k.box(CREAM, [0, (y0 + y1) / 2, z + s * 0.009], [0.005, y1 - y0 - 0.05, 0.003]);
    for (const x of [-0.016, 0.016]) k.box(CHROME, [x, 0.245, z + s * 0.011], [0.006, 0.05, 0.004]);
    // Parcel badge across the door.
    k.box(CREAM, [0, 0.32, z + s * 0.01], [0.082, 0.072, 0.004]);
    k.box(paint, [0, 0.32, z + s * 0.012], [0.066, 0.056, 0.003]);
    k.box(CREAM, [0, 0.32, z + s * 0.0135], [0.011, 0.056, 0.002]);
    k.box(CREAM, [0, 0.33, z + s * 0.0135], [0.066, 0.009, 0.002]);
    k.box(FRAME, [0.08, y1 - 0.014, z + s * 0.011], [0.48, 0.007, 0.007]);
    k.box(FRAME, [0.08, y0 + 0.012, z + s * 0.011], [0.48, 0.007, 0.007]);
    for (const e of SIDES) ladder(k, e * (L / 2 - 0.026), z + s * 0.011, 0.12, e < 0 ? y1 : 0.25, CHROME);
  }
  for (const e of SIDES) {
    // Ribbed ends, corner posts, brake wheel.
    for (let i = 0; i < 6; i++) k.box(paint, [e * (L / 2 + 0.002), y0 + 0.03 + i * 0.046, 0], [0.012, 0.024, W - 0.03]);
    for (const s of SIDES) k.box(deep, [e * (L / 2), (y0 + y1) / 2, s * (W / 2 - 0.004)], [0.012, y1 - y0, 0.014]);
    drumX(k, YELLOW, e * (L / 2 + 0.012), 0.33, -0.07, 0.024, 0.004, 12);
    drumX(k, deep, e * (L / 2 + 0.0135), 0.33, -0.07, 0.015, 0.004, 10);
  }
  return k;
}

/** Stake flat car (planks): boarded deck, fish-bellied sills in the line's colour. */
const FLAT_Y = 0.146;
function flatKit(stripe: string): Kit {
  const k = new Kit();
  k.slot = 'metal';
  const L = CAR_LEN - 0.05;
  underframe(k, 0.125);
  for (let i = 0; i < 20; i++) k.box(i % 2 ? WOOD : shade(WOOD, 0.8 + rnd(i) * 0.12), [-L / 2 + ((i + 0.5) * L) / 20, FLAT_Y - 0.007, 0], [L / 20 - 0.003, 0.014, 0.262]);
  for (const s of SIDES) {
    k.plate(stripe, [[-L / 2, 0.15], [-L / 2, 0.122], [-0.3, 0.122], [-0.2, 0.094], [0.2, 0.094], [0.3, 0.122], [L / 2, 0.122], [L / 2, 0.15]], 0.01, [0, 0, s * 0.137]);
    k.box(CREAM, [0, 0.145, s * 0.1425], [L, 0.006, 0.002]);
    for (let i = 0; i < 6; i++) k.box(CREAM, [-0.05 + i * 0.02, 0.115, s * 0.1425], [0.01, 0.015, 0.002]);
    for (const x of [-0.5, -0.3, -0.1, 0.1, 0.3, 0.5]) {
      k.box(DARK, [x, 0.137, s * 0.142], [0.026, 0.022, 0.012]);
      k.box(YELLOW, [x, 0.25, s * 0.138], [0.014, 0.21, 0.011]);
      k.box(CHROME, [x, 0.357, s * 0.138], [0.017, 0.006, 0.014]);
    }
  }
  // Bulkheads.
  for (const e of SIDES) {
    for (const z of [-0.12, -0.04, 0.04, 0.12]) k.box(FRAME, [e * (L / 2 - 0.008), 0.25, z], [0.014, 0.21, 0.014]);
    for (let i = 0; i < 5; i++) k.box(shade(WOOD, 0.9), [e * (L / 2 - 0.017), 0.175 + i * 0.038, 0], [0.008, 0.03, 0.25]);
    k.box(FRAME, [e * (L / 2 - 0.01), 0.36, 0], [0.018, 0.01, 0.258]);
  }
  return k;
}
/** The flat car's load: strapped bundles of planks. */
function plankLoad(): Kit {
  const k = new Kit();
  const y0 = FLAT_Y, len = 0.325;
  for (const cx of [-0.345, 0, 0.345])
    for (const [layer, n] of [[0, 5], [1, 4]]) {
      const b = y0 + layer * 0.112;
      for (const d of [-0.11, 0.11]) k.box('#7d5634', [cx + d, b + 0.006, 0], [0.014, 0.012, 0.25]);
      for (let l = 0; l < n; l++)
        for (let i = 0; i < 7; i++) {
          const r = rnd(l * 7 + i + cx * 50 + layer * 31);
          k.box(r > 0.5 ? '#dcae72' : '#cc9a5c', [cx + (r - 0.5) * 0.012, b + 0.022 + l * 0.02, (i - 3) * 0.035], [len, 0.017, 0.0325]);
        }
      for (const d of [-0.085, 0.085]) {
        k.box(DARK, [cx + d, b + 0.012 + n * 0.01, 0], [0.008, n * 0.02 + 0.003, 0.249]);
      }
    }
  return k;
}

// ---------------------------------------------------------------- caches + components

const cache = new Map<string, Geoms>();
function cached(key: string, make: () => Kit): Geoms {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = make().build()));
  return g;
}
const WAGON_KIT: Record<WagonKind, (stripe: string) => Kit> = { hopper: hopperKit, tank: tankKit, box: boxKit, flat: flatKit };

/** Contact shadows on the track bed (a moving train can't cast into the baked shadow map). */
const LOCO_SHADOW = contactShadow(-LOCO_LEN / 2, LOCO_LEN / 2, 0.15, -0.026);
const WAGON_SHADOW = contactShadow(-CAR_LEN / 2, CAR_LEN / 2, 0.14, -0.026);

/** The locomotive (origin: centre at rail-top height, +X forward). */
export const Locomotive = forwardRef<THREE.Group, { color: string; stripe: string }>(function Locomotive({ color, stripe }, ref) {
  return (
    <group ref={ref} rotation-order="YZX">
      <Parts g={cached(`loco|${color}|${stripe}`, () => locoKit(color, stripe))} cast={false} />
      <mesh geometry={LOCO_SHADOW} material={SHADOW_MAT} />
    </group>
  );
});

/** A freight wagon; `loaded` shows its cargo, `stripe` is the line's colour. */
export const Wagon = forwardRef<THREE.Group, { kind: WagonKind; loaded?: boolean; stripe?: string }>(function Wagon({ kind, loaded = true, stripe = '#4f7f9c' }, ref) {
  return (
    <group ref={ref} rotation-order="YZX">
      <Parts g={cached(`${kind}|${stripe}`, () => WAGON_KIT[kind](stripe))} cast={false} />
      {loaded && kind === 'hopper' && <Parts g={cached('load|hopper', hopperLoad)} cast={false} />}
      {loaded && kind === 'flat' && <Parts g={cached('load|flat', plankLoad)} cast={false} />}
      <mesh geometry={WAGON_SHADOW} material={SHADOW_MAT} />
    </group>
  );
});

/** Model viewer close-ups: the loco + a hopper, and the other three wagons. */
export function LocoPreview() {
  return (
    <group scale={3.2} position={[0.3, 0.105 * 3.2, 0]}>
      <PreviewTrack len={2.8} />
      <group position={[0.3, 0, 0]}>
        <Locomotive color={LOCO_COLORS[0]} stripe="#e74c3c" />
      </group>
      <group position={[0.3 - (LOCO_LEN + CAR_LEN) / 2 - CAR_GAP, 0, 0]}>
        <Wagon kind="hopper" stripe="#e74c3c" />
      </group>
    </group>
  );
}
export function WagonsPreview() {
  const step = CAR_LEN + CAR_GAP;
  return (
    <group scale={2.4} position={[0, 0.105 * 2.4, 0]}>
      <PreviewTrack len={3.7} />
      <group position={[step, 0, 0]}>
        <Wagon kind="tank" stripe="#3498db" />
      </group>
      <Wagon kind="box" stripe="#f1c40f" />
      <group position={[-step, 0, 0]}>
        <Wagon kind="flat" stripe="#2ecc71" />
      </group>
    </group>
  );
}

/**
 * Model viewer: a loco + hopper on one track, a tank, boxcar and flat car on
 * the other (on short track pieces), scaled ×2 to the viewer's size.
 */
export function TrainPreview() {
  const step = CAR_LEN + CAR_GAP;
  return (
    <group scale={2}>
      {/* Lift the track bed onto the ground (rail top 0.105 above it). */}
      <group position={[0, 0.105, 0]}>
        <group position={[-0.55, 0, -0.32]}>
          <PreviewTrack len={3.0} />
          <group position={[0.62, 0, 0]}>
            <Locomotive color={LOCO_COLORS[0]} stripe="#e74c3c" />
          </group>
          <group position={[0.62 - (LOCO_LEN + CAR_LEN) / 2 - CAR_GAP, 0, 0]}>
            <Wagon kind="hopper" stripe="#e74c3c" />
          </group>
        </group>
        <group position={[-0.55, 0, 0.32]}>
          <PreviewTrack len={3.8} />
          <group position={[step, 0, 0]}>
            <Wagon kind="tank" stripe="#3498db" />
          </group>
          <Wagon kind="box" stripe="#f1c40f" />
          <group position={[-step, 0, 0]}>
            <Wagon kind="flat" stripe="#2ecc71" />
          </group>
        </group>
      </group>
    </group>
  );
}

const PT_MAT = {
  ballast: paintMat('#7d7468', 0.95),
  sleeper: paintMat('#5a3f27', 0.9),
  rail: paintMat('#a3a9b0', 0.4),
};
/** A short straight track for the preview (rail top at y = 0). */
function PreviewTrack({ len }: { len: number }) {
  const sleepers = useMemo(() => {
    const out: number[] = [];
    for (let x = -len / 2 + 0.06; x < len / 2; x += 0.13) out.push(x);
    return out;
  }, [len]);
  return (
    <group position={[0, -0.1, 0]}>
      <mesh material={PT_MAT.ballast} position={[0, 0.02, 0]} receiveShadow castShadow>
        <boxGeometry args={[len, 0.05, 0.42]} />
      </mesh>
      {sleepers.map((x) => (
        <mesh key={x} material={PT_MAT.sleeper} position={[x, 0.055, 0]} receiveShadow>
          <boxGeometry args={[0.06, 0.025, 0.3]} />
        </mesh>
      ))}
      {[-HALF_GAUGE, HALF_GAUGE].map((z) => (
        <mesh key={z} material={PT_MAT.rail} position={[0, 0.085, z]} receiveShadow>
          <boxGeometry args={[len, 0.03, 0.022]} />
        </mesh>
      ))}
    </group>
  );
}
