/**
 * TruckStopModel — a truck loading dock (kamionrakodó) that docks onto one
 * side of an industry lot: a raised ramp, a warehouse with three numbered dock
 * doors (rubber shelters, stop / go lights, levellers), small canopies, a
 * glazed two-storey office, a roof sign with a truck, and a forklift shuttling
 * along the ramp. Goods stack up beside the doors as its storage fills.
 *
 * Same frame as StationModel: design units (scaled ×2 in the game), 3 long
 * along X, local +Z away from the industry; the dock row is z ∈ [−0.5, 0]
 * next to it (`yard`) the loading lane z ∈ [0, 0.5], where the trucks stop
 * alongside the ramp (sim/truckYard.ts), then the road row (drawn by
 * Roads.tsx); an old stop without a yard has the road right at the ramp.
 * Y = 0 is the ground.
 * The canopies stay short, so the ramp and the goods show from above.
 *
 * Merged geometry (modelKit), shared by every stop: no StaticBatch needed.
 */

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { YARD_DOOR_LX, YARD_LANE_LZ, yardLoop } from '../sim';
import { Kit, Parts, rnd, type Geoms, type V3 } from './modelKit';

export interface TruckStopModelProps {
  position?: V3;
  scale?: number;
  rotationY?: number;
  /** Animation time offset (seconds). */
  phase?: number;
  /** How full its storage is (0…1). */
  fill?: number;
  /** With the bays in front. */
  yard?: boolean;
  /** Which doors have a truck (open, red light); unset: two of them, for show. */
  busy?: readonly boolean[];
}

const C = {
  concrete: '#cdc6b8', joint: '#b0a898', side: '#a39b8d', yellow: '#e8b82e', black: '#24262a',
  brick: '#9a4a35', cream: '#e6dcc4', creamRib: '#d3c8ae', band: '#d9772f', roof: '#6b7177', roofRib: '#5a6066', parapet: '#4a4f56',
  steel: '#7d828b', pipe: '#9aa0a7', dark: '#2f333a', shutter: '#c3c8cc', shutterRib: '#a5abb0', glass: '#8fb6c4', sky: '#a9cbd2',
  window: '#ffd36b', lamp: '#fff0bd', inside: '#c98d3c', red: '#ff5a45', green: '#55dc7c', white: '#f4f0e6',
  crate: '#a8794a', crateDark: '#7d5634', pallet: '#b48a5a', wrap: '#b9c6cc', blue: '#4f7fae', skin: '#e3b48c', leaf: '#5f7d3a',
};

/** Ramp top height (truck bed height). */
const D = 0.09;
const HALL = { x0: -1.42, x1: 0.86, z0: -0.48, z1: -0.245, h: 0.31 };
/** Door centres (sim/truckYard.ts YARD_DOOR_LX are the same, in cells). */
const DOORS = YARD_DOOR_LX.map((lx) => (lx - 2.5) / 2);
const SHOW_BUSY = [false, true, true];

function dock(k: Kit): void {
  k.wall(C.side, 0, 0, -0.25, [2.94, D - 0.014, 0.45], 0.7);
  k.box(C.concrete, [0, D - 0.008, -0.25], [2.97, 0.016, 0.475]);
  for (let i = 1; i < 12; i++) k.box(C.joint, [-1.48 + i * 0.247, D + 0.001, -0.125], [0.006, 0.003, 0.22]);
  // Hazard stripes along the edge.
  const N = 74;
  for (let i = 0; i < N; i++) k.box(i % 2 ? C.black : C.yellow, [-1.48 + ((i + 0.5) * 2.96) / N, D - 0.003, -0.014], [2.96 / N, 0.014, 0.022]);
  // At each door: leveller plate, rubber bumpers.
  k.as('metal', () => {
    for (const x of DOORS) {
      k.box(C.steel, [x, D + 0.002, -0.085], [0.24, 0.006, 0.12]);
      for (const s of [-1, 1]) k.box(C.yellow, [x + s * 0.113, D + 0.006, -0.085], [0.012, 0.003, 0.12]);
      k.box(C.dark, [x, D + 0.006, -0.142], [0.24, 0.003, 0.005]);
    }
  });
  for (const x of DOORS) for (const s of [-1, 1]) k.box(C.black, [x + s * 0.1, D * 0.55, -0.012], [0.045, D * 0.62, 0.03]);
  // Steps with a handrail down the office end; bollards at the corners.
  for (let i = 0; i < 3; i++) k.box(C.joint, [1.492 + i * 0.018, (D * (2.5 - i)) / 3, -0.13], [0.024, D / 3, 0.13]);
  k.as('metal', () => {
    for (const z of [-0.2, -0.06]) {
      k.bar(C.yellow, [1.465, D, z], [1.465, D + 0.1, z], 0.009);
      k.bar(C.yellow, [1.535, 0, z], [1.535, 0.1, z], 0.009);
      k.bar(C.yellow, [1.465, D + 0.1, z], [1.535, 0.1, z], 0.009);
    }
  });
  for (const x of [-1.455, 0.9, 1.4]) {
    k.cyl(C.yellow, [x, D, -0.045], 0.016, 0.016, 0.085, 10);
    k.cyl(C.black, [x, D + 0.045, -0.045], 0.0165, 0.0165, 0.016, 10);
  }
}

/** Digits as strokes of a seven-segment display. */
const DIGIT: Record<number, string> = { 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc' };
function digit(k: Kit, n: number, x: number, y: number, z: number, h: number): void {
  const w = h * 0.52, t = h * 0.17;
  const seg: Record<string, [number, number, number, number]> = {
    a: [0, h / 2, w, t], g: [0, 0, w, t], d: [0, -h / 2, w, t],
    b: [w / 2, h / 4, t, h / 2 + t], c: [w / 2, -h / 4, t, h / 2 + t], f: [-w / 2, h / 4, t, h / 2 + t], e: [-w / 2, -h / 4, t, h / 2 + t],
  };
  for (const s of DIGIT[n]) k.box(C.white, [x + seg[s][0] - (n === 1 ? w / 2 : 0), y + seg[s][1], z], [seg[s][2], seg[s][3], 0.004]);
}

function warehouse(k: Kit): void {
  const { x0, x1, z0, z1, h } = HALL;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, L = x1 - x0, W = z1 - z0;
  k.wall(C.brick, cx, D, cz, [L + 0.01, 0.07, W + 0.01], 0.8);
  k.wall(C.cream, cx, D + 0.07, cz, [L, h - 0.07, W], 0.88);
  // Cladding ribs front, back and left end; the orange band under the parapet.
  for (let i = 0; i <= 38; i++) {
    const x = x0 + (i * L) / 38;
    if (!DOORS.some((d) => Math.abs(d - x) < 0.18)) k.box(C.creamRib, [x, D + 0.07 + (h - 0.1) / 2, z1], [0.009, h - 0.1, 0.01]);
    k.box(C.creamRib, [x, D + 0.07 + (h - 0.1) / 2, z0], [0.009, h - 0.1, 0.01]);
  }
  k.box(C.band, [cx, D + h - 0.018, cz], [L + 0.014, 0.03, W + 0.014]);
  k.box(C.parapet, [cx, D + h + 0.006, cz], [L + 0.03, 0.02, W + 0.03]);
  // Low gabled roof behind the parapet: seams, skylights, vents.
  const rise = 0.05, tilt = Math.atan2(rise, W / 2), slope = Math.hypot(W / 2, rise);
  const y = D + h + 0.012;
  k.plate(C.cream, [[-W / 2, 0], [W / 2, 0], [0, rise]], L, [cx, y, cz], Math.PI / 2);
  for (const s of [-1, 1]) {
    const mz = cz + (s * W) / 4, my = y + rise / 2 + 0.005;
    k.box(C.roof, [cx, my, mz], [L + 0.02, 0.01, slope + 0.01], [s * tilt, 0, 0]);
    for (let i = 0; i <= 19; i++) k.box(C.roofRib, [x0 + (i * L) / 19, my + 0.007, mz], [0.008, 0.008, slope], [s * tilt, 0, 0]);
    k.as('metal', () => {
      for (const d of DOORS) {
        k.box(C.sky, [d + 0.14, my + 0.009, mz], [0.17, 0.01, slope * 0.62], [s * tilt, 0, 0]);
      }
    });
  }
  k.box(C.roofRib, [cx, y + rise + 0.011, cz], [L + 0.02, 0.012, 0.024]);
  k.as('metal', () => {
    for (const x of [-1.2, -0.64, 0.48]) {
      k.cyl(C.pipe, [x, y + rise + 0.012, cz], 0.02, 0.02, 0.03, 10);
      k.cyl(C.steel, [x, y + rise + 0.042, cz], 0.01, 0.034, 0.018, 10);
    }
    // Downpipes and an extractor on the industry side.
    for (const x of [x0 + 0.03, -0.3, x1 - 0.03]) k.bar(C.pipe, [x, D, z0 - 0.01], [x, D + h, z0 - 0.01], 0.014);
  });
  for (const x of [-0.9, 0.3]) {
    k.box(C.dark, [x, D + 0.2, z0 - 0.004], [0.14, 0.1, 0.012]);
    for (let i = 0; i < 4; i++) k.box(C.steel, [x, D + 0.165 + i * 0.023, z0 - 0.012], [0.13, 0.007, 0.008]);
  }
}

function door(k: Kit, x: number, i: number, open: boolean): void {
  const z = HALL.z1, w = 0.24, h = 0.185;
  // Rubber shelter round the opening.
  for (const s of [-1, 1]) k.box(C.black, [x + s * (w / 2 + 0.016), D + h / 2 + 0.01, z + 0.014], [0.034, h + 0.02, 0.036]);
  k.box(C.black, [x, D + h + 0.018, z + 0.014], [w + 0.066, 0.034, 0.036]);
  for (const s of [-1, 1]) k.box(C.yellow, [x + s * (w / 2 + 0.016), D + 0.04, z + 0.033], [0.012, 0.06, 0.002]);
  if (open) {
    // Rolled up: a lit interior with goods on racks.
    k.as('glow', () => k.box(C.inside, [x, D + h / 2, z + 0.001], [w, h, 0.006]));
    for (let j = 0; j < 5; j++) crate(k, x - 0.085 + (j % 3) * 0.075, D + Math.floor(j / 3) * 0.06, z + 0.012, 0.055, j % 2 ? C.crate : C.crateDark, 0.016);
    k.box(C.shutter, [x, D + h - 0.016, z + 0.009], [w, 0.034, 0.012]);
  } else {
    k.box(C.shutter, [x, D + h / 2, z + 0.004], [w, h, 0.01]);
    for (let j = 0; j < 7; j++) k.box(C.shutterRib, [x, D + 0.02 + j * 0.025, z + 0.01], [w, 0.006, 0.004]);
    k.box(C.dark, [x, D + 0.05, z + 0.011], [0.04, 0.01, 0.004]);
  }
  // Canopy on tie rods, a lamp under it, the number, the stop / go light.
  k.box(C.parapet, [x, D + 0.255, z + 0.075], [0.35, 0.014, 0.15], [0.1, 0, 0]);
  k.box(C.band, [x, D + 0.247, z + 0.151], [0.354, 0.026, 0.008]);
  k.as('metal', () => {
    for (const s of [-1, 1]) k.bar(C.steel, [x + s * 0.15, D + 0.31, z + 0.005], [x + s * 0.15, D + 0.255, z + 0.13], 0.007);
  });
  k.as('glow', () => k.box(C.lamp, [x, D + 0.236, z + 0.1], [0.16, 0.006, 0.02]));
  // The number and the light hang on the canopy's front (goods stand against the wall).
  const zf = z + 0.158, y = D + 0.247;
  k.box(C.blue, [x - 0.03, y, zf], [0.07, 0.062, 0.01]);
  digit(k, i + 1, x - 0.03, y, zf + 0.007, 0.038);
  k.box(C.dark, [x + 0.045, y, zf], [0.026, 0.058, 0.014]);
  k.as('glow', () => {
    k.box(open ? C.red : '#6b2a24', [x + 0.045, y + 0.014, zf + 0.008], [0.017, 0.017, 0.004]);
    k.box(open ? '#245c36' : C.green, [x + 0.045, y - 0.014, zf + 0.008], [0.017, 0.017, 0.004]);
  });
}

function office(k: Kit): void {
  const x0 = 0.88, x1 = 1.44, z0 = -0.48, z1 = -0.2, h = 0.44;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, W = x1 - x0, Z = z1 - z0;
  k.wall(C.brick, cx, D, cz, [W, h, Z], 0.75);
  k.box(C.cream, [cx, D + h * 0.52, cz], [W + 0.012, 0.022, Z + 0.012]);
  k.box(C.band, [cx, D + h - 0.006, cz], [W + 0.03, 0.036, Z + 0.03]);
  k.box(C.parapet, [cx, D + h + 0.012, cz], [W, 0.006, Z]);
  // Glazed corner (stairwell), lit windows.
  k.as('metal', () => k.box(C.glass, [x1 - 0.06, D + 0.2, z1 - 0.05], [0.13, 0.38, 0.12]));
  for (const y of [0.1, 0.2, 0.3]) k.box(C.cream, [x1 - 0.06, D + y, z1 - 0.05], [0.134, 0.008, 0.124]);
  k.box(C.cream, [x1 - 0.06, D + 0.2, z1 - 0.05], [0.008, 0.38, 0.124]);
  k.as('glow', () => {
    for (const x of [x0 + 0.08, x0 + 0.19, x0 + 0.3]) {
      k.box(C.window, [x, D + 0.33, z1 + 0.003], [0.078, 0.085, 0.008]);
      if (x > x0 + 0.1) k.box(C.window, [x, D + 0.13, z1 + 0.003], [0.078, 0.085, 0.008]);
    }
    for (const y of [0.13, 0.33]) for (const z of [cz - 0.06]) k.box(C.window, [x1 + 0.003, D + y, z], [0.008, 0.085, 0.085]);
    for (const x of [x0 + 0.12, cx, x1 - 0.12]) k.box(C.window, [x, D + 0.33, z0 - 0.003], [0.09, 0.08, 0.008]);
  });
  for (const x of [x0 + 0.08, x0 + 0.19, x0 + 0.3])
    for (const y of [0.13, 0.33]) {
      if (y < 0.2 && x < x0 + 0.1) continue;
      k.box(C.cream, [x, D + y, z1 + 0.008], [0.006, 0.085, 0.004]);
      k.box(C.cream, [x, D + y - 0.048, z1 + 0.008], [0.09, 0.01, 0.014]);
    }
  k.box(C.dark, [x0 + 0.08, D + 0.075, z1 + 0.003], [0.075, 0.15, 0.008]);
  k.box(C.band, [x0 + 0.08, D + 0.165, z1 + 0.03], [0.11, 0.012, 0.06]);
  // Roof: air conditioning, aerial.
  k.as('metal', () => {
    k.box(C.pipe, [x0 + 0.14, D + h + 0.045, cz], [0.12, 0.06, 0.11]);
    k.cyl(C.dark, [x0 + 0.14, D + h + 0.075, cz], 0.04, 0.04, 0.006, 12);
    k.bar(C.dark, [x1 - 0.09, D + h, cz - 0.06], [x1 - 0.09, D + h + 0.2, cz - 0.06], 0.008);
    for (const [y, w] of [[0.13, 0.05], [0.17, 0.035]]) k.bar(C.dark, [x1 - 0.09 - w, D + h + y, cz - 0.06], [x1 - 0.09 + w, D + h + y, cz - 0.06], 0.006);
  });
}

/** The roof sign: an orange board with a white truck, readable from both sides. */
function sign(k: Kit): void {
  const x = -0.3, z = -0.36, y = D + HALL.h + 0.17;
  k.as('metal', () => {
    for (const s of [-0.2, 0.2]) {
      k.bar(C.dark, [x + s, y - 0.15, z], [x + s, y + 0.02, z], 0.014);
      k.bar(C.dark, [x + s, y - 0.12, z - 0.08], [x + s, y, z - 0.01], 0.009);
    }
  });
  k.box(C.white, [x, y + 0.02, z], [0.56, 0.19, 0.018]);
  k.box(C.band, [x, y + 0.02, z], [0.535, 0.165, 0.024]);
  for (const s of [1, -1]) {
    const zz = z + s * 0.014, d = (dx: number) => x + s * dx;
    k.box(C.white, [d(-0.065), y + 0.035, zz], [0.24, 0.085, 0.004]);
    k.box(C.white, [d(0.1), y + 0.024, zz], [0.066, 0.062, 0.004]);
    k.box(C.band, [d(0.107), y + 0.037, zz + s * 0.002], [0.03, 0.022, 0.003]);
    k.box(C.white, [d(-0.02), y - 0.013, zz], [0.31, 0.012, 0.004]);
    for (const dx of [-0.14, -0.09, 0.095]) k.add(new THREE.CylinderGeometry(0.021, 0.021, 0.005, 12).rotateX(Math.PI / 2).translate(d(dx), y - 0.024, zz + s * 0.002), C.white);
    for (const dx of [-0.14, -0.09, 0.095]) k.add(new THREE.CylinderGeometry(0.009, 0.009, 0.008, 8).rotateX(Math.PI / 2).translate(d(dx), y - 0.024, zz + s * 0.002), C.band);
  }
}

/** A battened crate standing at height y (`d`: its depth, default a cube). */
function crate(k: Kit, x: number, y: number, z: number, s: number, c: string, d = s): void {
  k.box(c, [x, y + s / 2, z], [s, s, d]);
  const e = s * 0.1, lid = c === C.crate ? '#8f6339' : '#94693f';
  for (const t of [e / 2, s - e / 2]) k.box(lid, [x, y + t, z], [s + 0.004, e, d + 0.004]);
}

function props(k: Kit): void {
  // Empty pallets, a drum pair, a person with a clipboard, a planter by the door.
  for (let i = 0; i < 5; i++) k.box(i % 2 ? C.pallet : '#9f7748', [-1.42, D + 0.009 + i * 0.017, -0.19], [0.085, 0.012, 0.085], [0, i * 0.05, 0]);
  for (const [x, c] of [[1.36, C.blue], [1.298, C.brick]] as const) {
    k.cyl(c, [x, D, -0.205], 0.027, 0.027, 0.075, 10);
    k.ring(C.dark, [x, D + 0.045, -0.205], 0.027, 0.003, 10);
  }
  const [px, pz] = [0.86, -0.1];
  k.cyl(C.dark, [px, D, pz], 0.0085, 0.0085, 0.028, 6);
  k.cyl(C.yellow, [px, D + 0.026, pz], 0.009, 0.0135, 0.03, 7);
  k.add(new THREE.SphereGeometry(0.0095, 7, 5).translate(px, D + 0.066, pz), C.skin);
  k.cyl(C.white, [px, D + 0.069, pz], 0.006, 0.0105, 0.008, 7);
  k.box(C.cream, [1.13, D + 0.018, -0.165], [0.14, 0.036, 0.045]);
  for (let i = 0; i < 4; i++) k.add(new THREE.IcosahedronGeometry(0.021 + rnd(i) * 0.006, 0).translate(1.08 + i * 0.033, D + 0.045, -0.165), C.leaf);
}

// ---------------------------------------------------------------- caches

let staticCache: Geoms | null = null;
function staticGeoms(): Geoms {
  if (staticCache) return staticCache;
  const k = new Kit();
  dock(k);
  warehouse(k);
  office(k);
  sign(k);
  props(k);
  return (staticCache = k.build());
}

/** Every door, open or shut. */
const doorCache = new Map<string, Geoms>();
function doorGeoms(busy: readonly boolean[]): Geoms {
  const key = DOORS.map((_, i) => (busy[i] ? 1 : 0)).join('');
  let g = doorCache.get(key);
  if (!g) {
    const k = new Kit();
    DOORS.forEach((x, i) => door(k, x, i, !!busy[i]));
    doorCache.set(key, (g = k.build()));
  }
  return g;
}

/** The yard: an asphalt apron as high as the road, the loading lane's marks, the turning loops. */
let yardCache: Geoms | null = null;
function yardGeoms(): Geoms {
  if (yardCache) return yardCache;
  const k = new Kit();
  const top = 0.0125;
  k.box('#45484d', [0, top / 2, 0.25], [2.98, top, 0.502]);
  for (let i = 1; i < 6; i++) k.box('#3d4044', [-1.49 + i * 0.4967, top + 0.0003, 0.25], [0.005, 0.001, 0.5]);
  // The loading lane along the ramp: a line beside it, tyre marks, a box at each door.
  const zl = (YARD_LANE_LZ - 3.5) / 2;
  k.box(C.white, [0, top + 0.0006, zl + 0.13], [1.7, 0.0012, 0.012]);
  for (const s of [-1, 1]) k.box('#3a3c40', [0, top + 0.0005, zl + s * 0.042], [2.2, 0.001, 0.022]);
  for (const x of DOORS) for (const s of [-1, 1]) k.box(C.yellow, [x + s * 0.24, top + 0.0007, zl], [0.012, 0.0012, 0.2]);
  // The turning loops at both ends: asphalt under the road's end cells, the way round painted on.
  for (const e of [-1, 1] as const) {
    k.box('#45484d', [e * 1.25, 0.0055, 0.75], [0.49, 0.011, 0.5]);
    const pts = yardLoop(e).map(([lx, lz]) => [(lx - 2.5) / 2, (lz - 3.5) / 2]);
    for (let n = 1; n < pts.length; n++) {
      if (n % 2 && n !== pts.length - 1) continue; // dashes
      const [ax, az] = pts[n - 1], [bx, bz] = pts[n];
      if (Math.max(az, bz) > 0.56) continue; // (the road's own marks there)
      k.box(C.yellow, [(ax + bx) / 2, top + 0.0008, (az + bz) / 2], [Math.hypot(bx - ax, bz - az), 0.0012, 0.013], [0, -Math.atan2(bz - az, bx - ax), 0]);
    }
  }
  return (yardCache = k.build());
}

/** The goods waiting: 0–18 pieces beside the doors, in layers of six. */
const STOCK_MAX = 18;
const stocks = new Map<number, Geoms>();
function stockGeoms(n: number): Geoms {
  let g = stocks.get(n);
  if (!g) {
    const k = new Kit();
    for (let i = 0; i < n; i++) {
      const layer = Math.floor(i / 6), c = i % 6;
      // Along the wall left of the doors.
      const x = -1.32 + c * 0.088;
      if (layer === 0) k.box(C.pallet, [x, D + 0.007, -0.182], [0.084, 0.013, 0.09]);
      crate(k, x, D + 0.013 + layer * 0.076, -0.182, 0.076 - rnd(i) * 0.006, i % 2 ? C.crate : C.crateDark);
    }
    stocks.set(n, (g = k.build()));
  }
  return g;
}

/** The forklift (heads +X, wheels on y = 0) with a wrapped pallet on its forks. */
let liftCache: Geoms | null = null;
function forkliftGeoms(): Geoms {
  if (liftCache) return liftCache;
  const k = new Kit();
  k.slot = 'metal';
  k.box(C.yellow, [-0.01, 0.036, 0], [0.095, 0.036, 0.062]);
  k.box(C.dark, [-0.056, 0.045, 0], [0.024, 0.05, 0.058]);
  k.box(C.yellow, [0.02, 0.06, 0], [0.03, 0.02, 0.056]);
  k.box(C.black, [-0.02, 0.061, 0], [0.03, 0.014, 0.036]);
  for (const s of [-1, 1]) {
    k.bar(C.dark, [-0.046, 0.055, s * 0.025], [-0.034, 0.118, s * 0.025], 0.006);
    k.bar(C.dark, [0.03, 0.06, s * 0.025], [0.014, 0.118, s * 0.025], 0.006);
    k.bar(C.steel, [0.049, 0.008, s * 0.018], [0.049, 0.135, s * 0.018], 0.008);
    k.box(C.dark, [0.09, 0.022, s * 0.017], [0.08, 0.005, 0.01]);
    for (const [x, r] of [[0.024, 0.018], [-0.042, 0.015]]) k.add(new THREE.CylinderGeometry(r, r, 0.013, 10).rotateX(Math.PI / 2).translate(x, r, s * 0.029), C.black);
  }
  k.box(C.yellow, [-0.01, 0.12, 0], [0.06, 0.006, 0.06]);
  k.box(C.steel, [0.049, 0.132, 0], [0.01, 0.008, 0.044]);
  k.as('matte', () => {
    k.box(C.pallet, [0.097, 0.03, 0], [0.074, 0.011, 0.07]);
    k.box(C.wrap, [0.097, 0.066, 0], [0.066, 0.06, 0.062]);
    k.box(C.blue, [0.097, 0.07, 0], [0.068, 0.014, 0.064]);
    k.cyl('#d9772f', [-0.02, 0.066, 0], 0.01, 0.014, 0.026, 7);
    k.add(new THREE.SphereGeometry(0.01, 7, 5).translate(-0.02, 0.102, 0), C.skin);
  });
  return (liftCache = k.build());
}

/** Shuttles along the ramp's edge, turning round at both ends. */
function Forklift({ phase }: { phase: number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g) return;
    const T = 22; // one round (seconds): drive 9, turn 2, back 9, turn 2
    const t = (clock.getElapsedTime() + phase * 3) % T;
    const ease = (u: number) => u * u * (3 - 2 * u);
    const A = -1.28, B = 0.7;
    const leg = t % (T / 2), back = t >= T / 2;
    const run = ease(Math.min(1, leg / 9)), turn = ease(Math.max(0, (leg - 9) / 2));
    g.position.x = back ? B + (A - B) * run : A + (B - A) * run;
    g.rotation.y = (back ? Math.PI : 0) + turn * Math.PI;
  });
  return (
    <group ref={ref} name="forklift" position={[-1.28, D + 0.007, -0.088]}>
      <Parts g={forkliftGeoms()} cast={false} />
    </group>
  );
}

export function TruckStopModel({ position = [0, 0, 0], scale = 1, rotationY = 0, phase = 0, fill = 0, yard = false, busy = SHOW_BUSY }: TruckStopModelProps) {
  const n = Math.round(Math.min(1, Math.max(0, fill)) * STOCK_MAX);
  return (
    <group position={position} scale={scale} rotation={[0, rotationY, 0]}>
      <Parts g={staticGeoms()} />
      <Parts g={doorGeoms(busy)} cast={false} />
      {yard && <Parts g={yardGeoms()} cast={false} />}
      {n > 0 && <Parts g={stockGeoms(n)} />}
      <Forklift phase={phase} />
    </group>
  );
}
