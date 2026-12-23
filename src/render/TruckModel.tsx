/**
 * TruckModel — an articulated semi truck (low-poly): a cab-over tractor and
 * a trailer, each its own group so they can bend at the fifth wheel. Four
 * trailers, by what they carry: tarp (goods), flatbed (planks), tipper
 * (coal), tank (oil, petrol); the flatbed's and the tipper's load shows.
 *
 * Units: cells. Both groups have their origin at the HITCH (fifth wheel),
 * +X forward: the tractor reaches TRUCK_HITCH ahead of it, the trailer's
 * axles sit TRAILER_AXLE behind it (see transport.ts). The outline must stay
 * within x −0.63…0.28, z ±0.11, y ≤ 0.28 (the traffic rules, the docks and
 * the oil depot's canopies count on it).
 *
 * Draw calls: every part is vertex-coloured and merged (modelKit), one
 * geometry set per colour combination, cached and shared by the trucks:
 * tractor 2, trailer 1, load 1, and a soft contact shadow under each half
 * (the game's shadow map is baked, so a moving truck can't cast into it).
 */

import { forwardRef } from 'react';
import * as THREE from 'three';
import { Kit, Parts, rnd, type Geoms } from './modelKit';

/** Cab paints and tarp colours (a truck's pick depends on its id). */
export const CAB_COLORS = ['#d2532a', '#2f72bd', '#e6e1d3', '#bd2f2c', '#3a9152', '#e8b32c', '#6a5aa6', '#33464f'];
export const TARP_COLORS = ['#7f9db8', '#98ae7c', '#bd7a62', '#e2dcc9', '#6282b0', '#ccb27c'];
/** Tank shell colours (a tanker's pick depends on its id). */
export const TANK_COLORS = ['#cfd3d7', '#e9e7e1', '#d9752e', '#b8bdc2', '#e0b42e'];

export function truckColors(id: number): { cab: string; tarp: string } {
  const h = (id * 2654435761) >>> 0;
  return { cab: CAB_COLORS[h % CAB_COLORS.length], tarp: TARP_COLORS[(h >>> 8) % TARP_COLORS.length] };
}

export type TrailerKind = 'box' | 'flat' | 'tipper' | 'tank';

export interface TruckColors {
  cab: string;
  tarp: string;
  /** The line's colour (band on the trailer). */
  stripe: string;
  /** Tank shell colour (tanker trailer). */
  tank?: string;
}

const C = {
  dark: '#2a2c30', frame: '#3a3e44', tire: '#1b1c1f', tread: '#27292d', chrome: '#c3c8cd', steel: '#8d9399', alu: '#b4bac0',
  glass: '#22303c', shine: '#5b7a90', cream: '#f0eadb', white: '#efece4', lamp: '#fff0bd', amber: '#ffb13b', red: '#d8291f',
  yellow: '#e8c21e', wood: '#a9794a', woodDark: '#7d5634', plank: '#dcae72', plankB: '#cc9a5c', coal: '#2b2c31', plate: '#e8762b',
};

/** `color` made darker (< 1) or lighter (> 1). */
const shade = (color: string, f: number) => `#${new THREE.Color(color).multiplyScalar(f).getHexString()}`;

const TWO_SIDES = [1, -1] as const;

// ---------------------------------------------------------------- shared parts

/** A road wheel standing on the ground: tyre, rim, hub. `w`: its width. */
function wheel(k: Kit, x: number, z: number, w = 0.03, r = 0.036): void {
  const s = Math.sign(z);
  const disc = (color: string, rr: number, off: number, t: number, seg: number) =>
    k.add(new THREE.CylinderGeometry(rr, rr, t, seg).rotateX(Math.PI / 2).translate(x, r, z + s * off), color);
  disc(C.tire, r, 0, w, 16);
  disc(C.tread, r * 0.8, w / 2, 0.002, 14);
  disc(C.alu, r * 0.6, w / 2 + 0.001, 0.003, 12);
  disc(C.frame, r * 0.4, w / 2 + 0.002, 0.003, 10);
  disc(C.chrome, r * 0.2, w / 2 + 0.004, 0.005, 6);
}

/** A mudguard: a thin arc over a wheel at x. */
function mudguard(k: Kit, x: number, z: number, w: number, r: number, color: string, from = 0.12, to = Math.PI - 0.12): void {
  const pts: Array<[number, number]> = [];
  const N = 6;
  for (let i = 0; i <= N; i++) pts.push([Math.cos(from + ((to - from) * i) / N) * r, Math.sin(from + ((to - from) * i) / N) * r]);
  for (let i = N; i >= 0; i--) pts.push([Math.cos(from + ((to - from) * i) / N) * (r - 0.004), Math.sin(from + ((to - from) * i) / N) * (r - 0.004)]);
  k.plate(color, pts, w, [x, 0.036, z]);
}

// ---------------------------------------------------------------- tractor

function tractorKit(paint: string): Kit {
  const k = new Kit();
  k.slot = 'metal';
  const deep = shade(paint, 0.62);
  // Chassis rails, cross members, fifth wheel with its ramp.
  for (const s of TWO_SIDES) k.box(C.frame, [0.05, 0.056, s * 0.034], [0.23, 0.022, 0.012]);
  for (const x of [-0.055, 0.0, 0.07]) k.box(C.dark, [x, 0.056, 0], [0.014, 0.016, 0.07]);
  k.cyl(C.dark, [0, 0.067, 0], 0.036, 0.036, 0.009, 14);
  k.box(C.steel, [-0.034, 0.068, 0], [0.034, 0.007, 0.04], [0, 0, 0.2]);

  // Cab: its side view extruded — raked windscreen, short nose — on a dark sill.
  k.plate(paint, [[0.142, 0.062], [0.264, 0.062], [0.27, 0.075], [0.27, 0.128], [0.25, 0.213], [0.24, 0.223], [0.142, 0.223]], 0.186, [0, 0, 0]);
  k.box(deep, [0.205, 0.06, 0], [0.126, 0.014, 0.188]);
  // Raised roof with an air deflector.
  k.plate(paint, [[0.143, 0.22], [0.236, 0.22], [0.212, 0.243], [0.196, 0.25], [0.143, 0.25]], 0.168, [0, 0, 0]);
  k.plate(C.cream, [[0.2, 0.2493], [0.2335, 0.2235], [0.2365, 0.2235], [0.202, 0.2515]], 0.13, [0, 0, 0]);
  // Two-tone: a cream band round the cab with the paint's dark edge below.
  for (const s of TWO_SIDES) {
    k.box(C.cream, [0.206, 0.123, s * 0.0935], [0.127, 0.016, 0.002]);
    k.box(deep, [0.206, 0.112, s * 0.0935], [0.127, 0.004, 0.002]);
  }
  k.box(C.cream, [0.2705, 0.123, 0], [0.002, 0.014, 0.184]);

  // Windscreen in its frame, split by a post, with a slanted glint, wipers, visor.
  const tilt = Math.atan2(0.02, 0.085); // the screen leans back
  const onScreen = (up: number, off: number, z: number): [number, number, number] => [0.27 - up * Math.sin(tilt) + off * Math.cos(tilt), 0.128 + up * Math.cos(tilt) + off * Math.sin(tilt), z];
  k.box(C.dark, onScreen(0.046, 0.0005, 0), [0.003, 0.071, 0.17], [0, 0, tilt]);
  for (const s of TWO_SIDES) k.box(C.glass, onScreen(0.046, 0.002, s * 0.0405), [0.003, 0.062, 0.076], [0, 0, tilt]);
  k.box(C.shine, onScreen(0.052, 0.0038, 0.05), [0.001, 0.042, 0.012], [0.45, 0, tilt]);
  k.box(C.shine, onScreen(0.052, 0.0038, 0.032), [0.001, 0.034, 0.005], [0.45, 0, tilt]);
  for (const z of [0.018, -0.055]) k.box(C.dark, onScreen(0.022, 0.005, z), [0.002, 0.004, 0.05], [0.35, 0, tilt]);
  k.box(deep, [0.262, 0.214, 0], [0.026, 0.005, 0.176], [0, 0, -0.35]);

  // Grille: chrome surround, slats, badge; the bumper with lamps and a plate.
  k.box(C.chrome, [0.2705, 0.095, 0], [0.004, 0.036, 0.108]);
  k.box(C.dark, [0.272, 0.095, 0], [0.003, 0.029, 0.1]);
  for (let i = 0; i < 4; i++) k.box(C.chrome, [0.2735, 0.0845 + i * 0.007, 0], [0.002, 0.0022, 0.1]);
  k.box(paint, [0.2745, 0.095, 0], [0.002, 0.012, 0.022]);
  k.box(C.dark, [0.268, 0.052, 0], [0.024, 0.03, 0.196]);
  k.box(C.chrome, [0.2705, 0.0665, 0], [0.02, 0.004, 0.198]);
  k.box(C.white, [0.2805, 0.047, 0], [0.0015, 0.01, 0.036]);
  for (const s of TWO_SIDES) {
    k.add(new THREE.CylinderGeometry(0.0125, 0.0125, 0.004, 12).rotateZ(Math.PI / 2).translate(0.271, 0.095, s * 0.073), C.chrome);
    // Doors: outline, window with a glint, handle, steps, mirror on its arm.
    const z = s * 0.0935;
    for (const x of [0.167, 0.24]) k.box(deep, [x, 0.14, z], [0.0018, 0.15, 0.0015]);
    k.plate(C.dark, [[0.172, 0.138], [0.245, 0.138], [0.24, 0.203], [0.172, 0.203]], 0.0015, [0, 0, z]);
    k.plate(C.glass, [[0.176, 0.142], [0.24, 0.142], [0.2355, 0.199], [0.176, 0.199]], 0.002, [0, 0, z + s * 0.0005]);
    k.plate(C.shine, [[0.187, 0.146], [0.196, 0.146], [0.211, 0.196], [0.202, 0.196]], 0.0015, [0, 0, z + s * 0.0012]);
    k.box(C.chrome, [0.178, 0.131, z + s * 0.001], [0.012, 0.004, 0.003]);
    for (const [y, x] of [[0.044, 0.158], [0.06, 0.158]]) k.box(C.steel, [x, y, s * 0.094], [0.03, 0.004, 0.014]);
    k.bar(C.dark, [0.262, 0.2, s * 0.09], [0.272, 0.2, s * 0.103], 0.004);
    k.box(C.dark, [0.272, 0.179, s * 0.104], [0.007, 0.042, 0.011]);
    k.box(C.shine, [0.268, 0.179, s * 0.104], [0.001, 0.036, 0.008]);
    // Side grab rail, front wheel arch.
    k.bar(C.chrome, [0.153, 0.115, z + s * 0.004], [0.153, 0.19, z + s * 0.004], 0.0035);
    mudguard(k, 0.2, s * 0.0845, 0.026, 0.046, deep, 0, Math.PI);
    k.box(C.dark, [0.2, 0.058, s * 0.081], [0.082, 0.034, 0.022]);
    // Fuel tank (one side), air tanks and battery box (other side); rear mudguards.
    mudguard(k, 0.025, s * 0.082, 0.038, 0.044, C.dark, 0.35, Math.PI - 0.55);
    mudguard(k, -0.031, s * 0.082, 0.038, 0.044, C.dark, 0.55, Math.PI - 0.35);
  }
  const tank = (r: number, len: number, x: number, y: number, z: number, color: string) => k.add(new THREE.CylinderGeometry(r, r, len, 12).rotateZ(Math.PI / 2).translate(x, y, z), color);
  tank(0.021, 0.062, 0.104, 0.053, 0.077, C.alu);
  for (const x of [0.085, 0.123]) tank(0.0218, 0.004, x, 0.053, 0.077, C.dark);
  k.box(C.frame, [0.115, 0.053, -0.077], [0.036, 0.034, 0.034]);
  tank(0.011, 0.034, 0.08, 0.045, -0.08, C.steel);
  tank(0.011, 0.034, 0.08, 0.066, -0.072, C.steel);
  // Behind the cab: exhaust with a pierced shield, air intake, catwalk, hose stand.
  k.cyl(C.chrome, [0.128, 0.07, 0.074], 0.0068, 0.0068, 0.19, 10);
  k.cyl(C.steel, [0.128, 0.1, 0.074], 0.0105, 0.0105, 0.085, 10);
  for (const y of [0.112, 0.128, 0.144, 0.16]) k.ring(C.dark, [0.128, y, 0.074], 0.0106, 0.0012, 10);
  k.add(new THREE.CylinderGeometry(0.0068, 0.0068, 0.014, 10).rotateZ(0.8).translate(0.124, 0.264, 0.074), C.chrome);
  k.box(C.dark, [0.13, 0.155, -0.072], [0.016, 0.15, 0.022]);
  k.box(C.dark, [0.13, 0.236, -0.072], [0.02, 0.018, 0.032]);
  k.box(C.steel, [0.095, 0.0705, 0], [0.06, 0.004, 0.068]);
  k.box(C.dark, [0.136, 0.13, 0], [0.006, 0.07, 0.05]);
  for (const [z, color] of [[-0.012, C.red], [0, C.yellow], [0.012, '#3f7fc4']] as const) k.pipe(color, [[0.132, 0.12, z], [0.108, 0.105, z], [0.1, 0.13, z]], 0.0022, 0.01, 5);
  for (const s of TWO_SIDES) {
    wheel(k, 0.2, s * 0.083, 0.027);
    wheel(k, 0.025, s * 0.082, 0.036);
    wheel(k, -0.031, s * 0.082, 0.036);
    k.box(C.red, [-0.066, 0.058, s * 0.04], [0.004, 0.01, 0.014]);
  }
  k.as('glow', () => {
    for (const s of TWO_SIDES) {
      k.add(new THREE.CylinderGeometry(0.0095, 0.0095, 0.003, 12).rotateZ(Math.PI / 2).translate(0.2735, 0.095, s * 0.073), C.lamp);
      k.box(C.lamp, [0.2805, 0.05, s * 0.062], [0.0015, 0.009, 0.02]);
      k.box(C.amber, [0.2795, 0.05, s * 0.088], [0.002, 0.009, 0.013]);
    }
    for (const z of [-0.066, -0.022, 0.022, 0.066]) k.box(C.amber, [0.2435, 0.2245, z], [0.006, 0.005, 0.01]);
  });
  return k;
}

// ---------------------------------------------------------------- trailers

const T0 = -0.62; // trailer rear
const T1 = 0.036; // trailer nose
const TL = T1 - T0;
const TC = (T0 + T1) / 2;

/** What every trailer has under it: rails, bogie, landing legs, guards, tail. */
function chassis(k: Kit): void {
  for (const s of TWO_SIDES) {
    k.box(C.frame, [TC, 0.079, s * 0.04], [TL - 0.02, 0.014, 0.012]);
    // Side underrun guard, landing legs with feet.
    for (const y of [0.046, 0.062]) k.box(C.alu, [-0.27, y, s * 0.097], [0.24, 0.006, 0.004]);
    for (const x of [-0.375, -0.27, -0.165]) k.box(C.frame, [x, 0.06, s * 0.092], [0.006, 0.036, 0.006]);
    k.box(C.steel, [-0.1, 0.05, s * 0.06], [0.01, 0.056, 0.01]);
    k.box(C.dark, [-0.1, 0.023, s * 0.06], [0.022, 0.004, 0.018]);
    for (const x of [-0.455, -0.545]) {
      wheel(k, x, s * 0.083, 0.034);
      mudguard(k, x, s * 0.083, 0.036, 0.043, C.dark, 0.5, Math.PI - 0.5);
      k.box(C.amber, [x + 0.0, 0.0865, s * 0.103], [0.01, 0.005, 0.003]);
    }
    k.box(C.red, [T0 - 0.003, 0.078, s * 0.078], [0.005, 0.014, 0.034]);
    k.box(C.amber, [T0 - 0.004, 0.078, s * 0.066], [0.005, 0.01, 0.01]);
    k.box(C.dark, [T0 + 0.03, 0.033, s * 0.084], [0.004, 0.036, 0.034]); // mud flap
  }
  k.bar(C.steel, [-0.1, 0.062, -0.06], [-0.1, 0.062, 0.06], 0.006);
  for (const x of [-0.455, -0.545]) k.box(C.dark, [x, 0.04, 0], [0.014, 0.014, 0.13]);
  // Spare wheel under the bed, tail beam with warning stripes, number plate.
  k.add(new THREE.CylinderGeometry(0.032, 0.032, 0.022, 14).translate(-0.33, 0.06, 0), C.tire);
  k.box(C.dark, [T0 - 0.001, 0.078, 0], [0.008, 0.018, 0.196]);
  k.box(C.steel, [T0 - 0.001, 0.046, 0], [0.007, 0.014, 0.19]);
  for (let i = 0; i < 9; i++) k.box(i % 2 ? C.white : C.red, [T0 - 0.0055, 0.046, -0.084 + i * 0.021], [0.002, 0.012, 0.021]);
  k.box(C.white, [T0 - 0.006, 0.079, 0], [0.002, 0.01, 0.034]);
}

/** Tarp trailer (goods): pleated curtains with buckles, a band and badge in the line's colour, rear doors. */
function boxKit(tarp: string, stripe: string): Kit {
  const k = new Kit();
  k.slot = 'metal';
  chassis(k);
  const y0 = 0.09, y1 = 0.25, H = y1 - y0, W = 0.206;
  k.box(shade(tarp, 0.92), [TC, y0 + H / 2, 0], [TL - 0.02, H - 0.012, W]);
  // Bed rail, top rails, corner posts, light roof with bows showing through.
  k.box(C.alu, [TC, y0 + 0.004, 0], [TL, 0.014, W + 0.008]);
  k.box(C.white, [TC, y1 - 0.004, 0], [TL, 0.01, W + 0.006]);
  k.box(shade(C.white, 0.94), [TC, y1 + 0.002, 0], [TL - 0.02, 0.004, W - 0.03]);
  for (let i = 0; i <= 8; i++) k.box(shade(C.white, 0.8), [T0 + 0.03 + (i * (TL - 0.06)) / 8, y1 + 0.0045, 0], [0.004, 0.002, W - 0.03]);
  for (const x of [T0 + 0.007, T1 - 0.007]) for (const s of TWO_SIDES) k.box(C.alu, [x, y0 + H / 2, (s * W) / 2], [0.014, H, 0.008]);
  const N = 17, pitch = (TL - 0.05) / N;
  for (const s of TWO_SIDES) {
    const z = (s * W) / 2;
    // Pleats (every second one stands out), straps with buckles.
    for (let i = 0; i < N; i++) {
      const x = T0 + 0.025 + (i + 0.5) * pitch;
      if (i % 2) k.box(tarp, [x, y0 + H / 2 + 0.002, z], [pitch * 0.86, H - 0.022, 0.004]);
      else {
        k.box(C.dark, [x, y0 + 0.018, z + s * 0.0008], [0.005, 0.022, 0.003]);
        k.box(C.chrome, [x, y0 + 0.015, z + s * 0.0022], [0.007, 0.006, 0.002]);
      }
    }
    // The line's band and its badge (a parcel on a cream field).
    k.box(stripe, [TC, 0.197, z + s * 0.0022], [TL - 0.034, 0.022, 0.0016]);
    k.box(C.cream, [TC + 0.02, 0.182, z + s * 0.0028], [0.15, 0.066, 0.0016]);
    k.box(stripe, [TC + 0.02, 0.182, z + s * 0.0034], [0.14, 0.057, 0.0014]);
    k.box(C.cream, [TC + 0.02, 0.18, z + s * 0.004], [0.036, 0.034, 0.0014]);
    k.box(stripe, [TC + 0.02, 0.18, z + s * 0.0046], [0.007, 0.034, 0.0012]);
    k.box(stripe, [TC + 0.02, 0.187, z + s * 0.0046], [0.036, 0.005, 0.0012]);
  }
  // Front wall; rear doors: leaves, locking bars, hinges, reflectors.
  k.box(C.alu, [T1 - 0.001, y0 + H / 2, 0], [0.004, H - 0.01, W - 0.01]);
  k.box(stripe, [T1 + 0.0018, 0.2, 0], [0.002, 0.03, W - 0.03]);
  k.box(shade(C.white, 0.88), [T0 - 0.001, y0 + H / 2 + 0.002, 0], [0.006, H - 0.018, W - 0.008]);
  k.box(C.dark, [T0 - 0.0045, y0 + H / 2, 0], [0.002, H - 0.02, 0.003]);
  for (const z of [-0.07, -0.028, 0.028, 0.07]) {
    k.box(C.steel, [T0 - 0.006, y0 + H / 2, z], [0.004, H - 0.016, 0.004]);
    k.box(C.dark, [T0 - 0.008, y0 + 0.056, z + (z > 0 ? -0.009 : 0.009)], [0.003, 0.004, 0.02]);
  }
  for (const s of TWO_SIDES) {
    for (const y of [0.115, 0.17, 0.225]) k.box(C.steel, [T0 - 0.004, y, s * 0.098], [0.004, 0.008, 0.01]);
    k.box(stripe, [T0 - 0.0045, 0.198, s * 0.049], [0.002, 0.02, 0.034]);
  }
  return k;
}

/** Flatbed (planks): a boarded deck between rails, a headboard, stakes. */
function flatKit(stripe: string): Kit {
  const k = new Kit();
  k.slot = 'metal';
  chassis(k);
  const y = 0.094;
  for (let i = 0; i < 7; i++) k.box(i % 2 ? C.wood : shade(C.wood, 0.86), [TC, y, -0.0855 + i * 0.0285], [TL - 0.01, 0.01, 0.027]);
  for (const s of TWO_SIDES) {
    k.box(stripe, [TC, y - 0.002, s * 0.1035], [TL, 0.016, 0.006]);
    for (let i = 0; i < 8; i++) k.box(C.dark, [T0 + 0.05 + i * 0.075, y - 0.003, s * 0.1068], [0.012, 0.007, 0.002]);
    // Stakes with chrome caps.
    for (let i = 0; i < 5; i++) {
      const x = T0 + 0.05 + i * 0.133;
      k.box(C.yellow, [x, 0.146, s * 0.1], [0.01, 0.094, 0.008]);
      k.box(C.chrome, [x, 0.194, s * 0.1], [0.012, 0.004, 0.01]);
    }
  }
  for (const x of [T0 + 0.004, T1 - 0.004]) k.box(C.frame, [x, y - 0.001, 0], [0.01, 0.018, 0.208]);
  // Headboard: posts, slats, the line's plate.
  for (const z of [-0.096, -0.034, 0.034, 0.096]) k.box(C.frame, [T1 - 0.006, 0.165, z], [0.01, 0.14, 0.01]);
  for (let i = 0; i < 5; i++) k.box(C.steel, [T1 - 0.008, 0.118 + i * 0.026, 0], [0.006, 0.016, 0.2]);
  k.box(stripe, [T1 + 0.0005, 0.17, 0], [0.003, 0.05, 0.12]);
  k.box(C.frame, [T1 - 0.006, 0.237, 0], [0.012, 0.008, 0.204]);
  // Rolled straps and chocks on the tail.
  for (const s of TWO_SIDES) k.box(C.yellow, [T0 + 0.022, 0.104, s * 0.06], [0.016, 0.01, 0.03]);
  return k;
}

/** The flatbed's load: four bundles of planks, strapped. */
function plankLoad(): Kit {
  const k = new Kit();
  const y0 = 0.1;
  for (const [cx, len] of [[-0.44, 0.31], [-0.125, 0.29]]) {
    for (const dx of [-0.1, 0.1]) k.box(C.woodDark, [cx + dx, y0 + 0.005, 0], [0.012, 0.01, 0.18]);
    for (let l = 0; l < 6; l++)
      for (let i = 0; i < 6; i++) {
        const r = rnd(l * 6 + i + len * 100);
        k.box(r > 0.5 ? C.plank : C.plankB, [cx + (r - 0.5) * 0.012, y0 + 0.018 + l * 0.0172, -0.075 + i * 0.03], [len, 0.0145, 0.0275]);
      }
    for (const dx of [-0.09, 0.09]) {
      k.box(C.dark, [cx + dx, y0 + 0.058, 0], [0.007, 0.108, 0.182]);
      k.box(C.yellow, [cx + dx, y0 + 0.05, 0.0918], [0.012, 0.012, 0.002]);
    }
  }
  return k;
}

/** Tipper (coal): a steel tub with raked walls and ribs, a ram at the front. */
const TUB = { x0: -0.61, x1: 0.0, y0: 0.092, y1: 0.215, top: 0.104, foot: 0.082 };
function tipperKit(body: string, stripe: string): Kit {
  const k = new Kit();
  k.slot = 'metal';
  chassis(k);
  const { x0, x1, y0, y1, top, foot } = TUB;
  const len = x1 - x0, cx = (x0 + x1) / 2, dark = shade(body, 0.6);
  // The walls' section, open at the top: outside, over the rim, down inside.
  const t = 0.006;
  k.plate(body, [[-top, y1], [-foot, y0], [foot, y0], [top, y1], [top - t, y1], [foot - t, y0 + t], [-foot + t, y0 + t], [-top + t, y1]], len, [cx, 0, 0], Math.PI / 2);
  k.box(dark, [cx, y0 + 0.012, 0], [len - 0.01, 0.003, foot * 2 - 0.014]);
  // End walls: the front one raked, a tailgate with hinges.
  k.plate(body, [[-foot, y0], [foot, y0], [top, y1], [-top, y1]], 0.007, [x1 - 0.003, 0, 0], Math.PI / 2);
  k.plate(dark, [[-foot, y0], [foot, y0], [top, y1], [-top, y1]], 0.007, [x0 + 0.003, 0, 0], Math.PI / 2);
  for (const s of TWO_SIDES) {
    // Ribs, the rim, the line's band.
    for (let i = 0; i <= 7; i++) {
      const x = x0 + 0.02 + (i * (len - 0.04)) / 7;
      k.bar(dark, [x, y0 + 0.004, s * (foot + 0.0025)], [x, y1 - 0.004, s * (top + 0.0025)], 0.0095, 0.007);
    }
    k.box(stripe, [cx, y1 + 0.002, s * (top - 0.0005)], [len + 0.006, 0.013, 0.012]);
    k.box(C.dark, [x0 - 0.003, y1 - 0.012, s * 0.07], [0.008, 0.02, 0.012]);
    k.box(C.steel, [x0 - 0.003, y0 + 0.012, s * 0.05], [0.008, 0.012, 0.012]);
    k.box(C.frame, [x0 + 0.05, 0.087, s * 0.04], [0.03, 0.012, 0.02]); // tipping hinge
  }
  k.box(stripe, [x1, y1 + 0.002, 0], [0.012, 0.013, top * 2]);
  k.box(stripe, [x0, y1 + 0.002, 0], [0.012, 0.013, top * 2]);
  // The ram in front of the tub, its cradle, a small guard over the cab gap.
  k.cyl(C.dark, [0.018, 0.085, 0], 0.017, 0.017, 0.075, 12);
  k.cyl(C.chrome, [0.018, 0.16, 0], 0.011, 0.011, 0.05, 12);
  k.box(C.frame, [0.018, 0.088, 0], [0.034, 0.012, 0.09]);
  k.box(dark, [0.014, 0.216, 0], [0.036, 0.006, 0.17], [0, 0, 0.12]);
  return k;
}

/** The tipper's load: a heap of coal. */
function coalLoad(): Kit {
  const k = new Kit();
  const { x0, x1, y1, top } = TUB;
  const L = x1 - x0 - 0.018, W = top * 2 - 0.018, cx = (x0 + x1) / 2;
  const NX = 16, NZ = 6;
  const at = (i: number, j: number): [number, number, number] => {
    const u = (i / NX) * 2 - 1, v = (j / NZ) * 2 - 1;
    const edge = i === 0 || j === 0 || i === NX || j === NZ;
    const n = rnd(i * 13 + j * 7);
    // Two humps, falling to just under the rim.
    const hump = Math.max(0.55, Math.cos((u - 0.42) * 2), Math.cos((u + 0.42) * 2));
    const y = y1 - 0.008 + (edge ? 0 : 0.044 * (1 - v * v) * hump * (1 - u ** 8) * (0.8 + n * 0.4));
    return [cx + (u * L) / 2 + (edge ? 0 : (n - 0.5) * 0.014), y, (v * W) / 2 + (edge ? 0 : (rnd(i * 5 + j * 11) - 0.5) * 0.01)];
  };
  const v: number[] = [];
  for (let i = 0; i < NX; i++)
    for (let j = 0; j < NZ; j++) {
      const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
      v.push(...a, ...c, ...b, ...b, ...c, ...d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  let n = 0;
  k.add(g, C.coal, undefined, () => 0.7 + rnd(Math.floor(n++ / 3) * 1.3) * 0.9);
  for (let i = 0; i < 14; i++) {
    const x = cx + (rnd(i) - 0.5) * L * 0.85, z = (rnd(i + 30) - 0.5) * W * 0.55;
    k.add(new THREE.IcosahedronGeometry(0.008 + rnd(i + 60) * 0.006, 0).translate(x, y1 + 0.022, z), i % 3 ? '#3a3b41' : '#232428');
  }
  return k;
}

/**
 * Tanker (oil, petrol): an elliptical tank with domed ends, bands, a walkway
 * with manholes and a folding rail, a rear ladder, hazard plates.
 */
const K0 = T0 + 0.03; // tank rear
const K1 = T1 - 0.026; // tank front
const KL = K1 - K0;
const KC = (K0 + K1) / 2;
const KY = 0.166; // tank axis height
const KH = 0.075, KW = 0.1; // tank radii (height, width)
function tankKit(shell: string, stripe: string): Kit {
  const k = new Kit();
  k.slot = 'metal';
  chassis(k);
  const drum = (color: string, x: number, len: number, grow: number) =>
    k.add(new THREE.CylinderGeometry(1, 1, len, 22, 1, true).rotateZ(Math.PI / 2).scale(1, KH + grow, KW + grow).translate(x, KY, 0), color);
  drum(shell, KC, KL, 0);
  for (const [x, s] of [[K0, -1], [K1, 1]]) k.add(new THREE.SphereGeometry(1, 22, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ((-s * Math.PI) / 2).scale(0.022, KH, KW).translate(x, KY, 0), shade(shell, 0.92));
  for (const x of [K0 + 0.012, K0 + 0.16, KC, K1 - 0.16, K1 - 0.012]) for (const [len, grow, color] of [[0.012, 0.0022, C.chrome]] as const) drum(color, x, len, grow);
  // Cradles, the line's band along both sides with a drop badge.
  for (const x of [K0 + 0.05, -0.4, -0.2, K1 - 0.07]) k.box(C.frame, [x, 0.096, 0], [0.024, 0.026, 0.12]);
  for (const s of TWO_SIDES) {
    k.box(stripe, [KC, KY, s * (KW + 0.0012)], [KL - 0.03, 0.03, 0.003]);
    k.box(C.cream, [KC, KY + 0.018, s * (KW + 0.0006)], [KL - 0.03, 0.004, 0.003]);
    k.box(C.cream, [KC, KY - 0.018, s * (KW + 0.0006)], [KL - 0.03, 0.004, 0.003]);
    const drop: Array<[number, number]> = [[0, 0.02]];
    for (let i = 0; i <= 8; i++) {
      const a = 0.5 - (i / 8) * (Math.PI + 1);
      drop.push([Math.cos(a) * 0.0115, -0.005 + Math.sin(a) * 0.0115]);
    }
    k.add(new THREE.CylinderGeometry(0.025, 0.025, 0.004, 18).rotateX(Math.PI / 2).translate(KC, KY, s * (KW + 0.0022)), C.cream);
    k.plate(C.dark, drop, 0.002, [KC, KY - 0.001, s * (KW + 0.0052)]);
    k.box(C.plate, [K1 - 0.075, KY + 0.043, s * (KW - 0.0165)], [0.036, 0.022, 0.003], [-s * 0.62, 0, 0]);
    k.add(new THREE.CylinderGeometry(0.009, 0.009, 0.16, 10).rotateZ(Math.PI / 2).translate(-0.27, 0.083, s * 0.088), C.alu); // hose tube
  }
  // Walkway, manholes, folding rail.
  const ty = KY + KH;
  k.box(C.frame, [KC, ty + 0.003, 0], [KL - 0.06, 0.005, 0.052]);
  for (const x of [K0 + 0.1, KC - 0.075, KC + 0.075, K1 - 0.1]) {
    k.cyl(C.chrome, [x, ty + 0.004, -0.004], 0.018, 0.019, 0.01, 12);
    k.cyl(C.dark, [x, ty + 0.014, -0.004], 0.006, 0.012, 0.005, 8);
  }
  for (let i = 0; i < 7; i++) k.bar(C.yellow, [K0 + 0.05 + i * ((KL - 0.1) / 6), ty + 0.004, 0.027], [K0 + 0.05 + i * ((KL - 0.1) / 6), ty + 0.034, 0.027], 0.0035);
  k.box(C.yellow, [KC, ty + 0.034, 0.027], [KL - 0.095, 0.004, 0.004]);
  // Rear: ladder, plates, valve cabinet.
  for (const s of TWO_SIDES) k.bar(C.chrome, [K0 - 0.026, 0.088, 0.03 + s * 0.016], [K0 - 0.02, ty + 0.012, 0.03 + s * 0.016], 0.0035);
  for (let i = 0; i < 6; i++) k.box(C.chrome, [K0 - 0.025 + i * 0.0009, 0.102 + i * 0.024, 0.03], [0.0035, 0.0035, 0.032]);
  k.box(C.plate, [K0 - 0.0225, KY + 0.004, -0.03], [0.003, 0.03, 0.044]);
  k.box(C.dark, [K0 - 0.0242, KY + 0.004, -0.03], [0.001, 0.003, 0.044]);
  k.box(C.steel, [-0.36, 0.083, 0.072], [0.05, 0.022, 0.05]);
  return k;
}

// ---------------------------------------------------------------- geometry caches

const cache = new Map<string, Geoms>();
function cached(key: string, make: () => Kit): Geoms {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = make().build()));
  return g;
}
const tractorGeoms = (c: TruckColors) => cached(`cab|${c.cab}`, () => tractorKit(c.cab));
function trailerGeoms(kind: TrailerKind, c: TruckColors): Geoms {
  if (kind === 'flat') return cached(`flat|${c.stripe}`, () => flatKit(c.stripe));
  if (kind === 'tipper') return cached(`tipper|${c.tarp}|${c.stripe}`, () => tipperKit(c.tarp, c.stripe));
  if (kind === 'tank') return cached(`tank|${c.tank}|${c.stripe}`, () => tankKit(c.tank ?? TANK_COLORS[0], c.stripe));
  return cached(`box|${c.tarp}|${c.stripe}`, () => boxKit(c.tarp, c.stripe));
}
const loadGeoms = (kind: 'flat' | 'tipper') => cached(`load|${kind}`, kind === 'flat' ? plankLoad : coalLoad);

/** Soft contact shadow: a dark patch fading out at its edge, just over the ground. */
function contactShadow(x0: number, x1: number, w: number): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const f = 0.045; // the fade's width
  const ring = (g: number, a: number) => {
    for (const [x, z] of [[x0 - g, -w - g], [x1 + g, -w - g], [x1 + g, w + g], [x0 - g, w + g]]) {
      pos.push(x, 0.004, z);
      col.push(0, 0, 0, a);
    }
  };
  ring(-0.012, 0.5);
  ring(f, 0);
  idx.push(0, 2, 1, 0, 3, 2);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    idx.push(i, j, 4 + j, i, 4 + j, 4 + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  return g;
}
const SHADOW_MAT = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
const TRACTOR_SHADOW = contactShadow(0.06, 0.27, 0.095);
const TRAILER_SHADOW = contactShadow(T0, 0.02, 0.1);

// ---------------------------------------------------------------- components

/** The tractor (origin at the fifth wheel, +X forward). */
export const Tractor = forwardRef<THREE.Group, { colors: TruckColors }>(function Tractor({ colors }, ref) {
  return (
    <group ref={ref} rotation-order="YZX">
      <Parts g={tractorGeoms(colors)} cast={false} />
      <mesh geometry={TRACTOR_SHADOW} material={SHADOW_MAT} />
    </group>
  );
});

/** The trailer (origin at its kingpin = the fifth wheel, +X forward); `loaded` shows on the flatbed and the tipper. */
export const Trailer = forwardRef<THREE.Group, { colors: TruckColors; kind?: TrailerKind; loaded?: boolean }>(function Trailer(
  { colors, kind = 'box', loaded = false },
  ref,
) {
  return (
    <group ref={ref} rotation-order="YZX">
      <Parts g={trailerGeoms(kind, colors)} cast={false} />
      {loaded && (kind === 'flat' || kind === 'tipper') && <Parts g={loadGeoms(kind)} cast={false} />}
      <mesh geometry={TRAILER_SHADOW} material={SHADOW_MAT} />
    </group>
  );
});

/** A truck of the previews, bent by `turn` at the hitch. */
function Sample({ at, colors, kind, loaded, turn = 0 }: { at: [number, number, number]; colors: TruckColors; kind?: TrailerKind; loaded?: boolean; turn?: number }) {
  return (
    <group position={at}>
      <group rotation-y={turn}>
        <Tractor colors={colors} />
      </group>
      <Trailer colors={colors} kind={kind} loaded={loaded} />
    </group>
  );
}

/** Model viewer: a tarp truck, a plank truck bending through a turn, a coal truck (scaled up ×3). */
export function TruckPreview() {
  return (
    <group scale={3}>
      <Sample at={[0.2, 0, -0.3]} colors={{ cab: '#d2532a', tarp: TARP_COLORS[0], stripe: '#f1c40f' }} />
      <Sample at={[0.15, 0, 0.04]} colors={{ cab: '#2f72bd', tarp: TARP_COLORS[2], stripe: '#2ecc71' }} kind="flat" loaded turn={0.4} />
      <Sample at={[0.2, 0, 0.38]} colors={{ cab: '#e8b32c', tarp: TARP_COLORS[0], stripe: '#e74c3c' }} kind="tipper" loaded />
    </group>
  );
}

/** Model viewer: three tanker trucks (scaled up ×3), one bending through a turn. */
export function TankerPreview() {
  return (
    <group scale={3}>
      <Sample at={[0.2, 0, -0.3]} colors={{ cab: '#2f72bd', tarp: '', stripe: '#e74c3c', tank: TANK_COLORS[0] }} kind="tank" />
      <Sample at={[0.15, 0, 0.05]} colors={{ cab: '#d2532a', tarp: '', stripe: '#2ecc71', tank: TANK_COLORS[2] }} kind="tank" turn={0.45} />
      <Sample at={[0.2, 0, 0.38]} colors={{ cab: '#e6e1d3', tarp: '', stripe: '#3498db', tank: TANK_COLORS[1] }} kind="tank" />
    </group>
  );
}

/** Model viewer: one plank truck close up (scaled up ×5.5). */
export function TruckClosePreview() {
  return (
    <group scale={5.5}>
      <Sample at={[0.17, 0, 0]} colors={{ cab: '#bd2f2c', tarp: TARP_COLORS[0], stripe: '#3498db' }} turn={0.18} />
    </group>
  );
}
