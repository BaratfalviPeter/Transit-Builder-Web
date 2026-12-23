/**
 * DepotModel — the freight depot (raktár / átrakó): a 6×6 lot that takes in
 * any cargo, sorts and stores it, and hands it on, by rail and by road.
 *
 * Built in the industry models' design units (the game scales it by
 * INDUSTRY_MODEL_SCALE × cellSize: 3 × 3 units = 6 × 6 cells; one cell row
 * is 0.5 units). Along X: the lot's length. Rows along Z:
 *
 *   z ∈ [−1.5, −1.0]  track 1  ┐ drawn by Rails.tsx (rail cells), under a
 *   z ∈ [−1.0, −0.5]  track 2  ┘ gantry crane
 *   z ∈ [−0.5,  0.5]  the hall: five gables side by side, each its own colour
 *                     and number — a dock door on the road side, a sliding
 *                     door to the rail platform; the office and the sign with
 *                     the turning crate at the east
 *   z ∈ [ 0.5,  1.0]  loading bays: trucks back in to a dock door (painted
 *                     bay lines, wheel stops); a lamp over each door shows
 *                     free (green) / taken (red)
 *   z ∈ [ 1.0,  1.5]  the one-lane drive (road cells, Roads.tsx): in at the
 *                     west end past the gatehouse and a signal that is red
 *                     while every bay is taken, out at the east end
 *
 * Y = 0 is the ground. Nothing may reach the trains' room (|z + 0.75|,
 * |z + 1.25| < 0.11, y < 0.36) or the bays above the wheel stops. Static parts
 * are merged (modelKit); the crane, the forklift and the crate move.
 */

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Kit, Parts, rnd, type Geoms, type V3 } from './modelKit';
import { barrel, C, crate, digit, gable, girder, gridWindow, lamp, person, railing, tree } from './modelParts';
import { CAR_GAP, CAR_LEN, Locomotive, LOCO_COLORS, LOCO_LEN, Wagon } from './TrainModel';
import { Tractor, Trailer, truckColors, type TruckColors } from './TruckModel';

export interface DepotModelProps {
  position?: V3;
  scale?: number;
  rotationY?: number;
  phase?: number;
  /** How full the store is (0…1): pallets pile up on the platform. */
  fill?: number;
  /** Which loading bays hold a truck (west → east); missing = free. */
  bays?: readonly boolean[];
  /** Leave out the parts that change with the game state (lamps, pallets): <DepotDynamic> draws them. */
  staticOnly?: boolean;
}

/** Loading bays (dock doors) on the road side. */
export const BAY_COUNT = 5;
/** Bay centres along X (units) and the bays' depth range along Z. */
const BAY_W = 0.47;
export const BAY_X: readonly number[] = Array.from({ length: BAY_COUNT }, (_, i) => -1.12 + i * BAY_W);
export const BAY_Z: readonly [number, number] = [0.44, 1.0];
/** The entrance signal (and its stop line) along X, past the gatehouse. */
const SIGNAL_X = -1.2;

const GRAVEL = '#7d7468', APRON = '#55585d', WALL = '#e6ddc8', RIB = '#d3c9b1', FOOT = '#8b8478', ROOF = '#5f6872', ROOF_D = '#505862';
/** Each gable's colour. */
const HUES = ['#c4513a', '#dd8f2d', '#3b7d7a', '#4f7fae', '#7a5a94'];

/** Hall footprint (units). */
const HALL = { x0: BAY_X[0] - BAY_W / 2, x1: BAY_X[BAY_COUNT - 1] + BAY_W / 2, z0: -0.3, z1: 0.42, h: 0.42, rise: 0.17 };
const PLAT_H = 0.06;
const PYLON = { x: 1.27, z: -0.3, h: 0.98 };
const GANTRY = { x: -0.95, h: 0.76, w: 0.17 };

// ---------------------------------------------------------------- static parts

function ground(k: Kit): void {
  k.box(GRAVEL, [0, 0.004, -1.0], [3, 0.008, 1.0]);
  k.box(C.slab, [0, 0.01, 0], [3, 0.02, 1.0]);
  for (let i = 0; i < 30; i++) k.box(i % 2 ? C.black : C.yellow, [-1.45 + i * 0.1, 0.021, -0.49], [0.1, 0.003, 0.02]);
  const [bz0, bz1] = BAY_Z;
  k.box(APRON, [0, 0.008, (bz0 + bz1) / 2 + 0.03], [3, 0.016, bz1 - bz0 + 0.06]);
  for (let i = 0; i <= BAY_COUNT; i++) k.box(C.line, [HALL.x0 + i * BAY_W, 0.017, (bz0 + bz1) / 2 + 0.02], [0.012, 0.002, bz1 - bz0 - 0.04]);
  k.box(C.line, [(HALL.x0 + HALL.x1) / 2, 0.017, bz1 - 0.02], [BAY_COUNT * BAY_W, 0.002, 0.012]);
  // The drive's stop line and arrows: in at the west, out at the east.
  k.box(C.line, [SIGNAL_X - 0.03, 0.003, 1.25], [0.02, 0.002, 0.46]);
  for (const x of [-0.95, 1.15]) {
    k.box(C.line, [x, 0.003, 1.25], [0.12, 0.002, 0.012]);
    for (const s of [-1, 1]) k.box(C.line, [x + 0.05, 0.003, 1.25 + s * 0.015], [0.04, 0.002, 0.012], [0, s * -0.7, 0]);
  }
}

function hall(k: Kit): void {
  const { x0, x1, z0, z1, h, rise } = HALL;
  const cz = (z0 + z1) / 2, D = z1 - z0, cx = (x0 + x1) / 2, L = x1 - x0;
  // The rail platform.
  k.box(C.slab, [cx, PLAT_H / 2, -0.4], [L + 0.1, PLAT_H, 0.2]);
  k.box(FOOT, [cx, PLAT_H / 2 - 0.006, -0.503], [L + 0.1, PLAT_H - 0.012, 0.006]);
  k.box(C.yellow, [cx, PLAT_H + 0.001, -0.482], [L + 0.06, 0.003, 0.012]);
  for (let i = 0; i < 3; i++) k.box(C.joint, [x1 + 0.065 + i * 0.03, 0.05 - i * 0.02, -0.4], [0.03, 0.02, 0.16]);
  BAY_X.forEach((x, i) => {
    const hue = HUES[i], dark = `#${new THREE.Color(hue).multiplyScalar(0.72).getHexString()}`;
    // The bay's own gable, its ridge along Z.
    k.at([x, 0.01, cz], Math.PI / 2, () => gable(k, 0, 0, 0, [D, h, BAY_W - 0.004], rise, { wall: WALL, roof: ROOF, rib: ROOF_D, trim: hue }, 0.012));
    for (const [z, s] of [[z1, 1], [z0, -1]] as const) {
      for (const e of [-1, 1]) for (let j = 0; j < 3; j++) k.box(RIB, [x + e * (0.17 + j * 0.026), 0.22, z + s * 0.002], [0.008, 0.36, 0.005]);
      k.box(hue, [x, h - 0.012, z + s * 0.004], [BAY_W, 0.03, 0.01]);
      k.wall(dark, x - BAY_W / 2, 0.01, z + s * 0.004, [0.024, h + 0.02, 0.016], 0.85);
    }
    // Road side: number in the gable, dock door, seal, canopy, leveller, stops.
    k.add(new THREE.CylinderGeometry(0.058, 0.058, 0.01, 18).rotateX(Math.PI / 2).translate(x, h + 0.066, z1 + 0.004), hue);
    digit(k, i + 1, x, h + 0.066, z1 + 0.011, 0.056);
    k.box(C.black, [x, 0.165, z1 + 0.012], [0.3, 0.25, 0.024]);
    k.box('#7a828b', [x, 0.16, z1 + 0.021], [0.24, 0.215, 0.01]);
    for (let j = 0; j < 5; j++) k.box('#666e77', [x, 0.085 + j * 0.043, z1 + 0.027], [0.24, 0.005, 0.004]);
    k.box(hue, [x, 0.302, z1 + 0.035], [0.33, 0.014, 0.075], [0.12, 0, 0]);
    k.box(C.slab, [x, 0.03, z1 + 0.03], [0.28, 0.06, 0.06]);
    k.as('metal', () => k.box(C.steel, [x, 0.061, z1 + 0.03], [0.2, 0.004, 0.056]));
    for (const e of [-1, 1]) {
      k.box(C.black, [x + e * 0.15, 0.08, z1 + 0.018], [0.03, 0.06, 0.03]);
      k.box(C.yellow, [x + e * 0.06, 0.012, z1 + 0.13], [0.06, 0.016, 0.02]);
      k.as('metal', () => k.cyl(C.yellow, [x + e * 0.2, 0.016, z1 + 0.05], 0.012, 0.012, 0.075, 8));
    }
    k.box(C.black, [x, 0.335, z1 + 0.01], [0.07, 0.03, 0.02]); // the lamps' housing
    // Rail side: sliding door on its rail, warm light through the gap, round window.
    k.as('glow', () => {
      k.box('#e0a04a', [x, 0.165, z0 - 0.003], [0.26, 0.21, 0.006]);
      k.add(new THREE.CylinderGeometry(0.04, 0.04, 0.01, 14).rotateX(Math.PI / 2).translate(x, h + 0.066, z0 - 0.004), C.window);
    });
    k.add(new THREE.TorusGeometry(0.042, 0.008, 4, 14).translate(x, h + 0.066, z0 - 0.007), C.cream);
    k.box(hue, [x + (i % 2 ? 0.075 : -0.075), 0.165, z0 - 0.01], [0.17, 0.215, 0.01]);
    for (const a of [-1, 1]) k.box(dark, [x + (i % 2 ? 0.075 : -0.075), 0.165, z0 - 0.016], [0.24, 0.012, 0.004], [0, 0, a * 0.86]);
    k.as('metal', () => k.box(C.dark, [x, 0.285, z0 - 0.012], [0.38, 0.012, 0.014]));
    // Skylights on both slopes, a vent on the ridge.
    const tilt = Math.atan2(rise, BAY_W / 2);
    k.as('metal', () => {
      for (const e of [-1, 1]) for (const z of [-0.1, 0.22]) {
        const u = BAY_W * 0.26;
        k.box(C.cream, [x + e * u, 0.01 + h + rise * (1 - u / (BAY_W / 2)) + 0.032, z], [0.13, 0.014, 0.16], [0, 0, -e * tilt]);
        k.box(C.glass, [x + e * u, 0.01 + h + rise * (1 - u / (BAY_W / 2)) + 0.036, z], [0.106, 0.014, 0.136], [0, 0, -e * tilt]);
      }
      k.cyl(C.pipe, [x, h + rise + 0.02, 0.06], 0.02, 0.02, 0.055, 10);
      k.cyl(C.steel, [x, h + rise + 0.075, 0.06], 0.008, 0.034, 0.02, 10);
    });
  });
  k.wall(FOOT, x1, 0.01, cz, [0.02, 0.1, D]);
  // West wall: windows.
  for (const z of [-0.12, 0.24]) gridWindow(k, [x0, 0.24, z], 0.2, 0.15, 'x-', 3 + z, 3, 2);
  // Glass canopy over the platform.
  k.as('metal', () => {
    k.box(C.glass, [cx, h - 0.06, -0.405], [L, 0.01, 0.21], [0.1, 0, 0]);
    for (let i = 0; i <= 10; i++) k.box(C.teal, [x0 + (i * L) / 10, h - 0.055, -0.405], [0.012, 0.018, 0.215], [0.1, 0, 0]);
    for (let i = 0; i <= 5; i++) k.bar(C.teal, [x0 + 0.01 + (i * (L - 0.02)) / 5, PLAT_H, -0.475], [x0 + 0.01 + (i * (L - 0.02)) / 5, h - 0.065, -0.475], 0.016);
    k.box(C.tealDark, [cx, h - 0.068, -0.508], [L + 0.01, 0.026, 0.012]);
  });
}

function office(k: Kit): void {
  const x = 1.235, w = 0.45, z = 0.19, d = 0.46, h = 0.62;
  k.wall(C.brick, x, 0.01, z, [w, h, d], 0.8);
  k.box(C.brickDark, [x, 0.04, z], [w + 0.02, 0.06, d + 0.02]);
  for (const y of [0.215, 0.41, h + 0.005]) k.box(C.cream, [x, y, z], [w + 0.03, 0.018, d + 0.03]);
  for (let f = 0; f < 3; f++) {
    const y = 0.125 + f * 0.195;
    if (f) gridWindow(k, [x, y, z + d / 2], 0.34, 0.1, 'z+', 40 + f, 5, 2);
    gridWindow(k, [x + w / 2, y, z], 0.34, 0.1, 'x+', 50 + f, 5, 2);
    gridWindow(k, [x, y, z - d / 2], 0.3, 0.1, 'z-', 60 + f, 4, 2);
  }
  // Entrance under an awning, a roof garden, the air unit.
  k.as('glow', () => k.box(C.window, [x + 0.02, 0.095, z + d / 2 + 0.004], [0.13, 0.15, 0.01]));
  k.box(C.tealDark, [x + 0.02, 0.095, z + d / 2 + 0.01], [0.008, 0.15, 0.006]);
  k.box(C.teal, [x + 0.02, 0.187, z + d / 2 + 0.035], [0.2, 0.012, 0.08], [0.15, 0, 0]);
  gridWindow(k, [x - 0.15, 0.125, z + d / 2], 0.07, 0.08, 'z+', 71, 2, 2);
  const top = h + 0.014;
  k.box(C.roof, [x, top + 0.002, z], [w - 0.02, 0.008, d - 0.02]);
  k.box(C.leaf, [x - 0.1, top + 0.014, z + 0.12], [0.16, 0.022, 0.14]);
  tree(k, x - 0.12, top + 0.02, z + 0.13, 0.12, false, 4);
  k.as('metal', () => {
    k.box(C.pipe, [x + 0.09, top + 0.035, z - 0.1], [0.14, 0.06, 0.11]);
    k.cyl(C.dark, [x + 0.09, top + 0.065, z - 0.1], 0.036, 0.036, 0.008, 12);
  });
  railing(k, [[x - w / 2 + 0.01, top, z + d / 2 - 0.01], [x + w / 2 - 0.01, top, z + d / 2 - 0.01], [x + w / 2 - 0.01, top, z - d / 2 + 0.01], [x - w / 2 + 0.01, top, z - d / 2 + 0.01]], 0.05);
}

function gatehouse(k: Kit): void {
  k.wall(C.brick, -1.41, 0.01, 0.82, [0.12, 0.17, 0.18]);
  k.as('glow', () => {
    k.box(C.window, [-1.347, 0.12, 0.82], [0.006, 0.055, 0.12]);
    k.box(C.window, [-1.41, 0.12, 0.912], [0.08, 0.055, 0.006]);
  });
  k.box(C.teal, [-1.41, 0.188, 0.82], [0.16, 0.016, 0.22]);
  k.box(C.dark, [-1.36, 0.06, 0.95], [0.03, 0.12, 0.03]);
  for (let i = 0; i < 6; i++) k.box(i % 2 ? C.white : C.red, [-1.36, 0.13 + i * 0.058, 0.963 + i * 0.007], [0.012, 0.058, 0.012], [0.12, 0, 0]); // the arm, up
  k.as('metal', () => k.bar(C.dark, [SIGNAL_X, 0, 1.47], [SIGNAL_X, 0.33, 1.47], 0.015));
  k.box(C.black, [SIGNAL_X, 0.36, 1.47], [0.04, 0.1, 0.04]);
}

function gantry(k: Kit): void {
  const { x, h, w } = GANTRY;
  k.as('metal', () => {
    for (const z of [-1.46, -0.54]) {
      for (const s of [-1, 1]) {
        k.bar(C.yellow, [x + s * (w + 0.05), 0.03, z], [x + s * w, h, z], 0.032);
        k.box(C.dark, [x + s * (w + 0.05), 0.022, z], [0.075, 0.034, 0.045]);
      }
      k.bar(C.yellow, [x - w - 0.03, h * 0.42, z], [x + w + 0.03, h * 0.42, z], 0.016);
      k.bar(C.yellow, [x - w, h - 0.02, z], [x + w, h - 0.02, z], 0.03);
    }
    for (const s of [-1, 1]) girder(k, C.yellow, [x + s * w, h, -1.5], [x + s * w, h, -0.5], 0.026, 10, 0.014, 0.008);
    k.box(C.steel, [x, 0.004, -1.46], [1.0, 0.01, 0.012]);
  });
  railing(k, [[x + w + 0.045, h + 0.025, -1.48], [x + w + 0.045, h + 0.025, -0.52]], 0.05);
}

function props(k: Kit): void {
  const { x, z, h } = PYLON;
  // The sign's mast; its crate turns on top.
  k.wall(C.slab, x, 0.02, z, [0.16, 0.05, 0.16]);
  k.as('metal', () => {
    girder(k, C.teal, [x, 0.07, z + 0.0001], [x, h, z], 0.032, 9, 0.013, 0.007);
    k.cyl(C.tealDark, [x, h, z], 0.05, 0.05, 0.016, 14);
  });
  for (const [bx, bz, c] of [[0.88, -0.36, C.blue], [0.93, -0.42, HUES[0]], [0.86, -0.43, C.teal]] as const) barrel(k, bx, PLAT_H, bz, c);
  crate(k, -1.33, PLAT_H, -0.36, 0.07, 0.2);
  person(k, -1.36, -0.44, C.blue, C.yellow, PLAT_H);
  person(k, 0.75, -0.45, C.orange, C.white, PLAT_H);
  person(k, 1.08, 0.52, C.blue, C.white, 0.02);
  lamp(k, -1.44, 0.02, -0.42, 1, 0.42);
  lamp(k, 1.42, 0.02, 0.9, -1, 0.42);
  tree(k, 1.42, 0.02, -0.2, 0.2, false, 2);
  tree(k, 1.43, 0.02, 0.56, 0.17, false, 7);
  tree(k, 1.12, 0.02, -0.12, 0.15, false, 9);
  k.box(C.grass, [1.3, 0.021, 0.62], [0.32, 0.012, 0.13]);
}

let staticCache: Geoms | null = null;
function staticGeoms(): Geoms {
  if (staticCache) return staticCache;
  const k = new Kit();
  ground(k);
  hall(k);
  office(k);
  gatehouse(k);
  gantry(k);
  props(k);
  return (staticCache = k.build());
}

/** Stock pallets along the platform's edge, two layers, as the store fills. */
const STOCK = 24;
const stocks = new Map<number, Geoms>();
function stockGeoms(n: number): Geoms {
  let g = stocks.get(n);
  if (!g) {
    const k = new Kit();
    for (let i = 0; i < n; i++) {
      const c = i % 12, layer = Math.floor(i / 12), x = -1.02 + c * 0.145, s = 0.082 - rnd(i) * 0.008, y = PLAT_H + 0.014 + layer * 0.084;
      if (!layer) k.box(C.pallet, [x, PLAT_H + 0.007, -0.435], [0.1, 0.014, 0.085]);
      if (i % 4 === 1) for (const a of [-1, 1]) k.cyl(HUES[i % 5], [x + a * 0.022, y, -0.435], 0.02, 0.02, 0.07, 9);
      else if (i % 4 === 3) {
        k.box(C.card, [x, y + s / 2, -0.435], [s, s, s]);
        k.box(HUES[(i * 2) % 5], [x, y + s / 2, -0.435], [s + 0.003, 0.02, s + 0.003]);
      } else crate(k, x, y, -0.435, s);
    }
    stocks.set(n, (g = k.build()));
  }
  return g;
}

// ---------------------------------------------------------------- moving parts

interface Moving {
  trolley: Geoms;
  lift: Geoms;
  sign: Geoms;
}
let movingCache: Moving | null = null;
function movingGeoms(): Moving {
  if (movingCache) return movingCache;
  const make = (f: (q: Kit) => void) => {
    const q = new Kit();
    f(q);
    return q.build();
  };
  return (movingCache = {
    trolley: make((k) => {
      k.slot = 'metal';
      k.box(HUES[0], [0, 0.045, 0], [GANTRY.w * 2 + 0.06, 0.05, 0.1]);
      k.box(C.dark, [0, 0.08, 0], [0.12, 0.05, 0.07]);
      for (const s of [-1, 1]) k.bar(C.black, [s * 0.04, 0.02, 0], [s * 0.04, -0.17, 0], 0.006);
      k.box(C.dark, [0, -0.18, 0], [0.13, 0.018, 0.06]);
      k.as('matte', () => {
        k.box(HUES[3], [0, -0.24, 0], [0.2, 0.1, 0.09]);
        for (let i = 0; i < 6; i++) for (const s of [-1, 1]) k.box('#3f678f', [-0.08 + i * 0.032, -0.24, s * 0.046], [0.01, 0.084, 0.004]);
      });
    }),
    // The forklift heads +X, wheels on y = 0.
    lift: make((k) => {
      k.box(C.yellow, [-0.008, 0.026, 0], [0.07, 0.026, 0.045]);
      k.box(C.dark, [-0.04, 0.034, 0], [0.016, 0.034, 0.043]);
      for (const s of [-1, 1]) {
        k.bar(C.dark, [-0.03, 0.036, s * 0.019], [-0.024, 0.085, s * 0.019], 0.005);
        k.bar(C.dark, [0.022, 0.036, s * 0.019], [0.012, 0.085, s * 0.019], 0.005);
        k.bar(C.steel, [0.036, 0.006, s * 0.013], [0.036, 0.1, s * 0.013], 0.006);
        k.box(C.dark, [0.065, 0.016, s * 0.012], [0.056, 0.004, 0.008]);
        for (const [x, r] of [[0.018, 0.013], [-0.03, 0.011]]) k.add(new THREE.CylinderGeometry(r, r, 0.009, 9).rotateX(Math.PI / 2).translate(x, r, s * 0.021), C.black);
      }
      k.box(C.yellow, [-0.006, 0.087, 0], [0.044, 0.005, 0.044]);
      k.cyl(C.orange, [-0.012, 0.044, 0], 0.008, 0.011, 0.02, 7);
      k.add(new THREE.SphereGeometry(0.008, 7, 5).translate(-0.012, 0.07, 0), C.skin);
      crate(k, 0.07, 0.019, 0, 0.05);
    }),
    // The sign: a big crate with a coloured band.
    sign: make((k) => {
      crate(k, 0, 0.02, 0, 0.19);
      k.box(HUES[0], [0, 0.115, 0], [0.196, 0.05, 0.196]);
      for (let i = 0; i < 4; i++) k.at([0, 0, 0], (i * Math.PI) / 2, () => {
        k.box(C.white, [0, 0.115, 0.1], [0.075, 0.014, 0.004]);
        for (const s of [-1, 1]) k.box(C.white, [0.03, 0.115 + s * 0.009, 0.1], [0.036, 0.012, 0.004], [0, 0, -s * 0.75]);
      });
    }),
  });
}

function Machines({ phase }: { phase: number }) {
  const g = movingGeoms();
  const trolley = useRef<THREE.Group>(null), lift = useRef<THREE.Group>(null), sign = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = clock.getElapsedTime() + phase;
    if (trolley.current) trolley.current.position.z = -1.0 + Math.sin(t * 0.25) * 0.32;
    if (sign.current) sign.current.rotation.y = t * 0.5;
    if (lift.current) {
      // Along the platform and back, turning round at both ends.
      const T = 24, u = t % (T / 2), back = t % T >= T / 2;
      const ease = (v: number) => v * v * (3 - 2 * v);
      const run = ease(Math.min(1, u / 10)), turn = ease(Math.max(0, (u - 10) / 2));
      lift.current.position.x = back ? 0.6 - 1.75 * run : -1.15 + 1.75 * run;
      lift.current.rotation.y = (back ? Math.PI : 0) + turn * Math.PI;
    }
  });
  return (
    <>
      <group ref={trolley} name="trolley" position={[GANTRY.x, GANTRY.h, -1]}>
        <Parts g={g.trolley} cast={false} />
      </group>
      <group ref={lift} name="forklift" position={[-1.15, PLAT_H, -0.348]}>
        <Parts g={g.lift} cast={false} />
      </group>
      <group ref={sign} name="sign" position={[PYLON.x, PYLON.h, PYLON.z]}>
        <Parts g={g.sign} cast={false} />
      </group>
    </>
  );
}

/** Lamp materials: lit / dark, red / green (shared by every depot). */
const LIT_RED = new THREE.MeshStandardMaterial({ color: '#ff3b2f', emissive: '#ff3b2f', emissiveIntensity: 2, toneMapped: false });
const LIT_GREEN = new THREE.MeshStandardMaterial({ color: '#36e06a', emissive: '#36e06a', emissiveIntensity: 2, toneMapped: false });
const UNLIT = new THREE.MeshStandardMaterial({ color: '#3a3a3a', roughness: 0.5 });
const LAMP_GEO = new THREE.BoxGeometry(0.022, 0.018, 0.006);
const SIG_GEO = new THREE.SphereGeometry(0.014, 10, 8);

/** Green / red lamp over each dock door. */
function BayLamps({ bays }: { bays: readonly boolean[] }) {
  return (
    <>
      {BAY_X.map((x, i) => (
        <group key={i} position={[x, 0.335, HALL.z1 + 0.021]}>
          <mesh geometry={LAMP_GEO} material={bays[i] ? UNLIT : LIT_GREEN} position={[-0.014, 0, 0]} />
          <mesh geometry={LAMP_GEO} material={bays[i] ? LIT_RED : UNLIT} position={[0.014, 0, 0]} />
        </group>
      ))}
    </>
  );
}

/** The entrance signal: red while every bay is taken, else green. */
function EntranceSignal({ open }: { open: boolean }) {
  return (
    <group position={[SIGNAL_X - 0.021, 0.36, 1.47]}>
      <mesh geometry={SIG_GEO} material={open ? UNLIT : LIT_RED} position={[0, 0.025, 0]} />
      <mesh geometry={SIG_GEO} material={open ? LIT_GREEN : UNLIT} position={[0, -0.025, 0]} />
    </group>
  );
}

// ---------------------------------------------------------------- model

export function DepotModel({ position = [0, 0, 0], scale = 1, rotationY = 0, phase = 0, fill = 0.5, bays = [], staticOnly = false }: DepotModelProps) {
  return (
    <group position={position} scale={scale} rotation={[0, rotationY, 0]}>
      <Parts g={staticGeoms()} />
      {!staticOnly && <DepotDynamic fill={fill} bays={bays} />}
      <Machines phase={phase} />
    </group>
  );
}

let gateCache: Geoms | null = null;
/** An open dock door (drawn over the closed one): the lit hall, goods, the shutter rolled up. */
function openGate(): Geoms {
  if (gateCache) return gateCache;
  const k = new Kit(), z = HALL.z1 + 0.03;
  k.as('glow', () => {
    k.box('#e8a84e', [0, 0.16, z], [0.236, 0.21, 0.005]);
    k.box('#c98a3c', [0, 0.075, z + 0.002], [0.236, 0.04, 0.004]);
    k.box('#ffe2a0', [0, 0.235, z + 0.002], [0.16, 0.012, 0.004]);
  });
  for (const [x, y, w, c] of [[-0.075, 0.09, 0.06, C.card], [-0.07, 0.146, 0.05, '#4f7fae'], [0.08, 0.085, 0.05, C.card]] as const) k.box(c, [x, y, z + 0.006], [w, w - 0.004, 0.012]);
  for (let i = 0; i < 2; i++) k.box(i ? '#666e77' : '#7a828b', [0, 0.258 - i * 0.012, z + 0.006], [0.24, i ? 0.006 : 0.03, 0.014]);
  return (gateCache = k.build());
}

/**
 * The depot's state-driven parts — bay lamps, open dock doors where a truck stands, the entrance signal, the stock
 * pallets — in the model's frame (place it like the model).
 */
export function DepotDynamic({ fill, bays, open }: { fill: number; bays: readonly boolean[]; open?: boolean }) {
  const taken = BAY_X.map((_, i) => !!bays[i]);
  const shown = Math.round(Math.max(0, Math.min(1, fill)) * STOCK);
  return (
    <>
      {shown > 0 && <Parts g={stockGeoms(shown)} />}
      {BAY_X.map((x, i) => taken[i] && (
        <group key={i} position={[x, 0, 0]}>
          <Parts g={openGate()} cast={false} />
        </group>
      ))}
      <BayLamps bays={taken} />
      <EntranceSignal open={open ?? taken.some((b) => !b)} />
    </>
  );
}

// ---------------------------------------------------------------- viewer

/**
 * Model viewer: the depot with its two tracks and the drive drawn in
 * (in the game those are real rail / road cells).
 */
const PREVIEW_BAYS = [true, true, true, true, true];

export function DepotPreview({ phase }: { phase?: number }) {
  return (
    <group>
      {[-1.25, -0.75].map((z) => (
        <group key={z} position={[0, 0, z]}>
          <mesh position={[0, 0.012, 0]} receiveShadow>
            <boxGeometry args={[3, 0.024, 0.22]} />
            <meshStandardMaterial color="#6b6256" roughness={1} />
          </mesh>
          {Array.from({ length: 30 }).map((_, i) => (
            <mesh key={i} position={[-1.45 + i * 0.1, 0.03, 0]}>
              <boxGeometry args={[0.035, 0.012, 0.15]} />
              <meshStandardMaterial color="#5a3f27" />
            </mesh>
          ))}
          {[-0.0375, 0.0375].map((dz) => (
            <mesh key={dz} position={[0, 0.045, dz]}>
              <boxGeometry args={[3, 0.018, 0.012]} />
              <meshStandardMaterial color="#a3a9b0" metalness={0.3} roughness={0.5} />
            </mesh>
          ))}
        </group>
      ))}
      {[1.25].map((z) => (
        <group key={z} position={[0, 0, z]}>
          <mesh position={[0, 0.006, 0]} receiveShadow>
            <boxGeometry args={[3, 0.012, 0.5]} />
            <meshStandardMaterial color="#3a3d42" roughness={1} />
          </mesh>
          {Array.from({ length: 23 }).map((_, i) => (
            <mesh key={i} position={[-1.43 + i * 0.13, 0.013, 0]}>
              <boxGeometry args={[0.07, 0.002, 0.016]} />
              <meshStandardMaterial color="#e8e2c8" />
            </mesh>
          ))}
        </group>
      ))}
      <DepotModel phase={phase} fill={0.6} bays={PREVIEW_BAYS} />
      {/* Trucks backed into every bay (so the entrance shows red), one waiting at the gate. */}
      {BAY_X.map((x, i) => {
        const c: TruckColors = { ...truckColors(i + 3), stripe: '#e74c3c' };
        return (
          <group key={i} position={[x, 0.013, 0.79]} rotation-y={-Math.PI / 2} scale={0.5}>
            <Tractor colors={c} />
            <Trailer colors={c} />
          </group>
        );
      })}
      <group position={[-1.38, 0.013, 1.29]} scale={0.5}>
        <Tractor colors={{ ...truckColors(9), stripe: '#3498db' }} />
        <Trailer colors={{ ...truckColors(9), stripe: '#3498db' }} />
      </group>
      {/* A train on track 1 for scale (vehicles are in cells: × ½ unit). */}
      <group position={[0.2, 0.054, -1.25]} scale={0.5}>
        <group position={[1.6, 0, 0]}>
          <Locomotive color={LOCO_COLORS[0]} stripe="#3498db" />
        </group>
        <group position={[1.6 - (LOCO_LEN + CAR_LEN) / 2 - CAR_GAP, 0, 0]}>
          <Wagon kind="box" />
        </group>
        <group position={[1.6 - (LOCO_LEN + CAR_LEN) / 2 - CAR_LEN - 2 * CAR_GAP, 0, 0]}>
          <Wagon kind="tank" />
        </group>
      </group>
    </group>
  );
}
