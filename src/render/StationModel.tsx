/**
 * StationModel — a small freight rail station that docks onto one side of an
 * industry lot: a brick station house with a clock tower, an arched iron and
 * glass train shed over platform AND track with a travelling overhead crane,
 * a slewing jib crane, a signal, lamps, people and goods.
 *
 * Built in the industry models' design units (the game scales it by
 * INDUSTRY_MODEL_SCALE × cellSize, like a 6×6 lot): 3 units long along X.
 * Local +Z points AWAY from the industry: the platform row is z ∈ [−0.5, 0]
 * (the platform reaches on to z ≈ 0.14, up to the trains), the track row
 * (drawn by Rails.tsx, centre-line z = 0.25) is z ∈ [0, 0.5].
 * Y = 0 is the ground. A train takes z 0.15…0.35, up to y = 0.40: nothing may
 * hang into that.
 *
 * Merged geometry (modelKit), cached per platform extension: ~3 draw calls,
 * so it needs no StaticBatch.
 */

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Kit, Parts, rnd, type Geoms, type V3 } from './modelKit';

export interface StationModelProps {
  position?: V3;
  scale?: number;
  rotationY?: number;
  /** Animation time offset (seconds). */
  phase?: number;
  /** How full its storage is (0…1): stacks of goods grow on the platform. */
  fill?: number;
  /** The platform runs this many cells (0.5 units each) further at both ends. */
  ext?: number;
}

const C = {
  paving: '#d3ccbe', joint: '#b5ad9d', edge: '#ece6da', yellow: '#e8b82e',
  brick: '#9a4a35', brickDark: '#7c3827', stone: '#dccfb6', slate: '#5a5c61', slateRib: '#4a4c52',
  iron: '#3f6e60', ironDark: '#2f5449', cream: '#efe6cf', roof: '#8b9498', roofRib: '#767f84', glass: '#a9cbd2',
  steel: '#7d828b', dark: '#2f333a', window: '#ffd36b', lamp: '#fff0bd', red: '#cf4030', green: '#4fce74',
  blue: '#2f5d9a', white: '#f1ede2', door: '#3f5a78', wood: '#7a4a2e', crate: '#a8794a', crateDark: '#7d5634', pallet: '#b48a5a',
  barrel: '#4f7fae', leaf: '#5f7d3a', skin: '#e3b48c',
};

/** Platform top height (level with the rail heads). */
const P = 0.06;
/** The shed (short, so the goods beside it show from above): x span, spring height of the arch, its centre line and half span (z), rise. */
const SHED = { x0: -0.6, x1: 0.42, y: 0.5, cz: 0.006, half: 0.468, rise: 0.19 };
const ARC_R = (SHED.half ** 2 + SHED.rise ** 2) / (2 * SHED.rise);
const ARC_A = Math.asin(SHED.half / ARC_R);

/** A point of the shed's arch: angle a (0 = the ridge, + towards the track), `off` above the arch line. */
const arch = (a: number, off = 0): [number, number] => [Math.sin(a) * (ARC_R + off), SHED.y + SHED.rise - ARC_R + Math.cos(a) * (ARC_R + off)];

/** A curved band of the roof between two angles, from x0 to x1. */
function archBand(k: Kit, color: string, x0: number, x1: number, a0: number, a1: number, lo: number, hi: number, n = 5): void {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) pts.push(arch(a0 + ((a1 - a0) * i) / n, hi));
  for (let i = n; i >= 0; i--) pts.push(arch(a0 + ((a1 - a0) * i) / n, lo));
  // `plate` turned a quarter: its local x points to −z.
  k.plate(color, pts.map(([z, y]) => [-z, y]), x1 - x0, [(x0 + x1) / 2, 0, SHED.cz], Math.PI / 2);
}

function platform(k: Kit, ext: number): void {
  const h = 1.5 + ext * 0.5; // half length
  k.box(C.brickDark, [0, P * 0.35, -0.17], [2 * h - 0.06, P * 0.7, 0.6]);
  k.box(C.paving, [0, P - 0.012, -0.17], [2 * h - 0.04, 0.024, 0.62]);
  k.box(C.edge, [0, P + 0.001, 0.122], [2 * h - 0.04, 0.006, 0.036]);
  k.box(C.yellow, [0, P + 0.002, 0.086], [2 * h - 0.08, 0.005, 0.014]);
  const joints = Math.round((2 * h) / 0.25);
  for (let i = 1; i < joints; i++) k.box(C.joint, [-h + (i * 2 * h) / joints, P + 0.001, -0.19], [0.006, 0.003, 0.54]);
  k.box(C.joint, [0, P + 0.001, -0.2], [2 * h - 0.06, 0.003, 0.006]);
  // Ramps at both ends.
  for (const s of [-1, 1]) k.box(C.joint, [s * (h + 0.012), P * 0.42, -0.17], [0.1, 0.012, 0.54], [0, 0, -s * 0.62]);
  // Back railing (not behind the station house).
  k.as('metal', () => {
    const rail = (a: number, b: number) => {
      const n = Math.max(1, Math.round((b - a) / 0.16));
      for (const y of [0.045, 0.085]) k.bar(C.iron, [a, P + y, -0.465], [b, P + y, -0.465], 0.008);
      for (let i = 0; i <= n; i++) k.bar(C.ironDark, [a + ((b - a) * i) / n, P, -0.465], [a + ((b - a) * i) / n, P + 0.095, -0.465], 0.012);
    };
    rail(-0.62, h - 0.05);
    if (ext) rail(-h + 0.05, -1.46);
  });
  // The extension: lamps, benches and name boards along it.
  for (let e = 0; e < ext; e++)
    for (const s of [-1, 1]) {
      const x = s * (1.75 + e * 0.5);
      lamp(k, x, -0.17);
      if (e % 2 === 0) bench(k, x + 0.13, -0.41);
      else nameBoard(k, x + 0.1, -0.42);
    }
}

function lamp(k: Kit, x: number, z: number): void {
  k.as('metal', () => {
    k.cyl(C.ironDark, [x, P, z], 0.011, 0.017, 0.035, 8);
    k.bar(C.ironDark, [x, P, z], [x, P + 0.3, z], 0.011);
    k.bar(C.ironDark, [x, P + 0.285, z - 0.055], [x, P + 0.285, z + 0.055], 0.008);
    for (const s of [-1, 1]) k.cyl(C.ironDark, [x, P + 0.272, z + s * 0.055], 0.008, 0.026, 0.014, 8);
  });
  k.as('glow', () => {
    for (const s of [-1, 1]) k.cyl(C.lamp, [x, P + 0.262, z + s * 0.055], 0.016, 0.011, 0.012, 8);
  });
}

function bench(k: Kit, x: number, z: number): void {
  k.box(C.wood, [x, P + 0.034, z], [0.15, 0.008, 0.045]);
  k.box(C.wood, [x, P + 0.06, z - 0.024], [0.15, 0.028, 0.007]);
  for (const s of [-1, 1]) k.box(C.dark, [x + s * 0.055, P + 0.017, z], [0.009, 0.034, 0.04]);
}

function nameBoard(k: Kit, x: number, z: number): void {
  for (const s of [-1, 1]) k.bar(C.white, [x + s * 0.1, P, z], [x + s * 0.1, P + 0.15, z], 0.01);
  k.box(C.blue, [x, P + 0.125, z], [0.22, 0.06, 0.01]);
  k.box(C.white, [x, P + 0.125, z + 0.006], [0.15, 0.016, 0.002]);
}

/** A little person: feet at (x, z) on height y. */
function person(k: Kit, x: number, z: number, coat: string, y = P): void {
  k.cyl(C.dark, [x, y, z], 0.0085, 0.0085, 0.028, 6);
  k.cyl(coat, [x, y + 0.026, z], 0.009, 0.0135, 0.03, 7);
  k.add(new THREE.SphereGeometry(0.0095, 7, 5).translate(x, y + 0.066, z), C.skin);
  k.cyl(coat === C.yellow ? C.yellow : C.dark, [x, y + 0.069, z], 0.006, 0.0105, 0.008, 7);
}

/** An arched, lit window on a front (+z) wall. */
function archWindow(k: Kit, x: number, y: number, z: number, w: number, h: number): void {
  const half = (r: number): Array<[number, number]> => [[-r, 0], [r, 0], ...Array.from({ length: 7 }, (_, i): [number, number] => [Math.cos((i / 6) * Math.PI) * r, h + Math.sin((i / 6) * Math.PI) * r])];
  k.plate(C.stone, half(w / 2 + 0.011), 0.008, [x, y - 0.006, z + 0.002]);
  k.as('glow', () => k.plate(C.window, half(w / 2), 0.008, [x, y, z + 0.005]));
  k.box(C.white, [x, y + (h + w / 2) / 2, z + 0.01], [0.006, h + w / 2, 0.004]);
  k.box(C.white, [x, y + h * 0.95, z + 0.01], [w, 0.006, 0.004]);
}

function stationHouse(k: Kit): void {
  const x0 = -1.42, x1 = -0.7, z0 = -0.47, z1 = -0.17, h = 0.21, rise = 0.13;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, L = x1 - x0, D = z1 - z0;
  k.box(C.stone, [cx, P + 0.016, cz], [L + 0.024, 0.032, D + 0.024]);
  k.wall(C.brick, cx, P, cz, [L, h, D]);
  k.box(C.stone, [cx, P + h - 0.008, cz], [L + 0.02, 0.016, D + 0.02]);
  for (const x of [x0, x1]) for (const z of [z0, z1]) k.wall(C.stone, x, P, z, [0.026, h - 0.01, 0.026], 0.85);
  k.plate(C.brick, [[-D / 2, 0], [D / 2, 0], [0, rise]], L - 0.01, [cx, P + h, cz], Math.PI / 2);
  // Slate roof with ridge, seams and chimneys.
  const slope = Math.hypot(D / 2, rise) + 0.035, tilt = Math.atan2(rise, D / 2);
  const slab = (color: string, x: number, w: number, lift: number, s: number) => {
    const mz = cz + (s * Math.cos(tilt) * slope) / 2, my = P + h + rise + 0.008 - (Math.sin(tilt) * slope) / 2;
    k.box(color, [x, my + Math.cos(tilt) * lift, mz + s * Math.sin(tilt) * lift], [w, 0.014, slope], [s * tilt, 0, 0]);
  };
  for (const s of [-1, 1]) {
    slab(C.slate, cx, L + 0.06, 0, s);
    for (let i = 0; i <= 9; i++) slab(C.slateRib, x0 - 0.02 + (i * (L + 0.04)) / 9, 0.008, 0.005, s);
  }
  k.box(C.brickDark, [cx, P + h + rise + 0.012, cz], [L + 0.07, 0.014, 0.022]);
  for (const x of [-0.8, -1.02]) {
    k.box(C.brickDark, [x, P + h + rise + 0.03, cz - 0.05], [0.045, 0.12, 0.045]);
    k.box(C.stone, [x, P + h + rise + 0.092, cz - 0.05], [0.056, 0.012, 0.056]);
    k.cyl(C.brick, [x, P + h + rise + 0.098, cz - 0.05], 0.01, 0.013, 0.026, 8);
  }
  // Track side: arched windows, a double door, flower boxes.
  for (const x of [-1.12, -0.99, -0.76]) archWindow(k, x, P + 0.07, z1, 0.07, 0.062);
  k.plate(C.stone, [[-0.052, 0], [0.052, 0], [0.052, 0.145], [-0.052, 0.145]], 0.01, [-0.875, P, z1 + 0.002]);
  k.box(C.door, [-0.875, P + 0.066, z1 + 0.007], [0.082, 0.132, 0.008]);
  k.as('glow', () => {
    for (const s of [-1, 1]) k.box(C.window, [-0.875 + s * 0.02, P + 0.09, z1 + 0.012], [0.028, 0.05, 0.002]);
    // Back and end windows.
    for (const x of [-1.05, -0.92, -0.79]) k.box(C.window, [x, P + 0.115, z0 - 0.002], [0.06, 0.075, 0.006]);
    k.box(C.window, [x1 + 0.002, P + 0.115, cz], [0.006, 0.075, 0.07]);
    k.add(new THREE.CylinderGeometry(0.026, 0.026, 0.008, 12).rotateZ(Math.PI / 2).translate(x1 - 0.002, P + h + 0.045, cz), C.window);
  });
  k.box(C.white, [x1 + 0.006, P + 0.115, cz], [0.004, 0.075, 0.006]);
  for (const x of [-1.12, -0.99, -0.76]) {
    k.box(C.wood, [x, P + 0.053, z1 + 0.014], [0.074, 0.014, 0.018]);
    for (let i = 0; i < 4; i++) k.add(new THREE.IcosahedronGeometry(0.009, 0).translate(x - 0.027 + i * 0.018, P + 0.066, z1 + 0.014), i % 2 ? C.red : C.leaf);
  }
  // The awning along the front on brackets, with a striped valance.
  const ax0 = -1.19, ax1 = -0.7;
  k.box(C.ironDark, [(ax0 + ax1) / 2, P + 0.182, z1 + 0.06], [ax1 - ax0, 0.01, 0.13], [0.16, 0, 0]);
  const strips = 14;
  for (let i = 0; i < strips; i++) k.box(i % 2 ? C.cream : C.iron, [ax0 + ((i + 0.5) * (ax1 - ax0)) / strips, P + 0.158, z1 + 0.123], [(ax1 - ax0) / strips, 0.026, 0.007]);
  k.as('metal', () => {
    for (const x of [ax0 + 0.02, -0.93, ax1 - 0.02]) k.bar(C.iron, [x, P + 0.1, z1 + 0.005], [x, P + 0.17, z1 + 0.09], 0.009);
  });
  clockTower(k, -1.315, -0.29);
  bench(k, -1.05, -0.1);
}

function clockTower(k: Kit, x: number, z: number): void {
  const w = 0.18, h = 0.5, y = P;
  k.box(C.stone, [x, y + 0.02, z], [w + 0.03, 0.04, w + 0.03]);
  k.wall(C.brick, x, y, z, [w, h, w]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.wall(C.brickDark, x + (sx * w) / 2, y, z + (sz * w) / 2, [0.024, h, 0.024]);
  for (const t of [0.315, h - 0.005]) k.box(C.stone, [x, y + t, z], [w + 0.034, 0.016, w + 0.034]);
  archWindow(k, x, y + 0.2, z + w / 2, 0.05, 0.045);
  k.box(C.door, [x, y + 0.075, z + w / 2 + 0.004], [0.06, 0.12, 0.008]);
  // Clock on all four sides: face, rim, hands at ten past ten.
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Matrix4().makeRotationY((i * Math.PI) / 2).setPosition(x, y + 0.41, z);
    const put = (g: THREE.BufferGeometry, color: string) => k.add(g, color, m);
    const f = w / 2;
    k.as('glow', () => put(new THREE.CylinderGeometry(0.052, 0.052, 0.008, 20).rotateX(Math.PI / 2).translate(0, 0, f + 0.005), '#fff6dc'));
    put(new THREE.TorusGeometry(0.054, 0.007, 4, 20).translate(0, 0, f + 0.008), C.dark);
    put(new THREE.BoxGeometry(0.006, 0.03, 0.003).translate(0, 0.014, 0).rotateZ(1.0).translate(0, 0, f + 0.011), C.dark);
    put(new THREE.BoxGeometry(0.005, 0.043, 0.003).translate(0, 0.02, 0).rotateZ(-1.0).translate(0, 0, f + 0.012), C.dark);
  }
  // Spire: a flared pyramid with a gold ball.
  k.add(new THREE.CylinderGeometry(0.085, 0.158, 0.05, 4).rotateY(Math.PI / 4).translate(x, y + h + 0.028, z), C.iron);
  k.add(new THREE.CylinderGeometry(0.006, 0.085, 0.15, 4).rotateY(Math.PI / 4).translate(x, y + h + 0.128, z), C.iron);
  k.as('metal', () => {
    k.bar(C.yellow, [x, y + h + 0.19, z], [x, y + h + 0.26, z], 0.006);
    k.add(new THREE.SphereGeometry(0.012, 8, 6).translate(x, y + h + 0.215, z), C.yellow);
  });
}

function shed(k: Kit): void {
  const { x0, x1, y, cz, half } = SHED;
  const G = 0.27; // the glazed strip: ± this angle about the ridge
  for (const s of [-1, 1]) archBand(k, C.roof, x0 - 0.03, x1 + 0.03, s > 0 ? G : -ARC_A - 0.05, s > 0 ? ARC_A + 0.05 : -G, 0.004, 0.016);
  const ribs = 10;
  for (let i = 0; i <= ribs; i++) {
    const x = x0 - 0.025 + (i * (x1 - x0 + 0.05)) / ribs;
    for (const s of [-1, 1]) archBand(k, C.roofRib, x - 0.005, x + 0.005, s > 0 ? G : -ARC_A - 0.05, s > 0 ? ARC_A + 0.05 : -G, 0.012, 0.024, 4);
  }
  k.as('metal', () => {
    archBand(k, C.glass, x0 - 0.01, x1 + 0.01, -G, G, 0.02, 0.03, 4);
    for (let i = 0; i <= 7; i++) {
      const x = x0 - 0.008 + (i * (x1 - x0 + 0.016)) / 7;
      archBand(k, C.cream, x - 0.004, x + 0.004, -G, G, 0.024, 0.037, 4);
    }
    for (const a of [-G, 0, G]) {
      const [z, yy] = arch(a, 0.03);
      k.box(C.cream, [(x0 + x1) / 2, yy, cz + z], [x1 - x0 + 0.04, 0.014, 0.014]);
    }
    // Three frames: columns, arch, tie, web.
    const xs = [0, 1, 2].map((i) => x0 + 0.03 + (i * (x1 - x0 - 0.06)) / 2);
    const zs = [cz - half + 0.008, cz + half - 0.004];
    for (const x of xs) {
      archBand(k, C.iron, x - 0.009, x + 0.009, -ARC_A, ARC_A, -0.02, 0.002, 10);
      k.bar(C.iron, [x, y - 0.012, zs[0]], [x, y - 0.012, zs[1]], 0.018, 0.018);
      const N = 8;
      for (let i = 1; i < N; i++) {
        const a = -ARC_A + (2 * ARC_A * i) / N;
        const [z, yy] = arch(a, -0.02);
        const zb = cz + (z * 0.97);
        k.bar(C.iron, [x, y - 0.01, zb], [x, yy, cz + z], 0.008);
        if (i > 1 && i < N) {
          const [pz] = arch(-ARC_A + (2 * ARC_A * (i - 1)) / N, -0.02);
          if (i <= N / 2) k.bar(C.iron, [x, y - 0.01, cz + pz * 0.97], [x, yy, cz + z], 0.006);
          else {
            const [qz, qy] = arch(-ARC_A + (2 * ARC_A * (i - 1)) / N, -0.02);
            k.bar(C.iron, [x, y - 0.01, zb], [x, qy, cz + qz], 0.006);
          }
        }
      }
      for (const [i, z] of zs.entries()) {
        const foot = i ? 0 : P;
        k.cyl(C.ironDark, [x, foot, z], 0.018, 0.026, 0.05, 8);
        k.cyl(C.iron, [x, foot + 0.05, z], 0.012, 0.014, y - foot - 0.06, 8);
        k.cyl(C.cream, [x, y - 0.045, z], 0.02, 0.013, 0.022, 8);
        // Curved-looking brackets along the eaves.
        for (const s of [-1, 1]) k.bar(C.iron, [x, y - 0.08, z], [x + s * 0.07, y - 0.012, z], 0.008);
      }
    }
    for (const z of zs) k.box(C.iron, [(x0 + x1) / 2, y - 0.004, z], [x1 - x0 + 0.03, 0.024, 0.02]);
    // Runway rails of the travelling crane, just inside the columns.
    for (const z of [zs[0] + 0.03, zs[1] - 0.03]) k.box(C.steel, [(x0 + x1) / 2, y - 0.03, z], [x1 - x0 - 0.02, 0.014, 0.012]);
  });
  // Hanging lamps over the platform.
  for (const x of [-0.34, 0.16]) {
    k.bar(C.dark, [x, y - 0.01, -0.12], [x, y + 0.13, -0.12], 0.004);
    k.cyl(C.ironDark, [x, y - 0.03, -0.12], 0.01, 0.034, 0.022, 10);
    k.as('glow', () => k.cyl(C.lamp, [x, y - 0.034, -0.12], 0.024, 0.024, 0.005, 10));
  }
}

function goods(k: Kit): void {
  // Barrels on a pallet, sacks on a trolley, crates by the jib crane.
  k.box(C.pallet, [0.2, P + 0.01, -0.36], [0.19, 0.02, 0.14]);
  for (const [dx, dz] of [[-0.05, -0.033], [0.05, -0.033], [-0.05, 0.035], [0.05, 0.035]]) {
    k.cyl(C.barrel, [0.2 + dx, P + 0.02, -0.36 + dz], 0.029, 0.029, 0.08, 10);
    for (const y of [0.045, 0.075]) k.ring(C.dark, [0.2 + dx, P + y, -0.36 + dz], 0.029, 0.003, 10);
  }
  const tx = -0.2;
  k.box(C.wood, [tx, P + 0.034, -0.06], [0.16, 0.012, 0.075]);
  for (const x of [tx - 0.055, tx + 0.055]) for (const z of [-0.09, -0.03]) k.add(new THREE.CylinderGeometry(0.016, 0.016, 0.01, 10).rotateX(Math.PI / 2).translate(x, P + 0.016, z), C.dark);
  k.bar(C.steel, [tx - 0.078, P + 0.036, -0.06], [tx - 0.105, P + 0.11, -0.06], 0.007);
  for (let i = 0; i < 4; i++) k.add(new THREE.SphereGeometry(1, 7, 5).scale(0.028, 0.018, 0.03).translate(tx - 0.03 + (i % 3) * 0.035 + (i > 2 ? 0.02 : 0), P + 0.055 + (i > 2 ? 0.024 : 0), -0.06), '#c9b48c');
  for (const [x, y, z, s, c] of [[1.33, 0, -0.36, 0.1, C.crate], [1.33, 0.1, -0.36, 0.075, C.crateDark], [1.215, 0, -0.38, 0.08, C.crateDark]] as const) crate(k, x, P + y, z, s, c);
}

/** A battened crate standing at height y. */
function crate(k: Kit, x: number, y: number, z: number, s: number, c: string): void {
  k.box(c, [x, y + s / 2, z], [s, s, s]);
  const e = s * 0.09, lid = c === C.crate ? '#8f6339' : '#94693f';
  for (const t of [e / 2, s - e / 2]) k.box(lid, [x, y + t, z], [s + 0.005, e, s + 0.005]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(lid, [x + (sx * (s - e)) / 2, y + s / 2, z + (sz * (s - e)) / 2], [e + 0.004, s, e + 0.004]);
}

function signal(k: Kit): void {
  const x = 1.43, z = 0.465;
  k.as('metal', () => {
    k.box(C.joint, [x, 0.015, z], [0.06, 0.03, 0.06]);
    k.bar(C.steel, [x, 0, z], [x, 0.44, z], 0.014);
    k.box(C.dark, [x, 0.39, z - 0.016], [0.046, 0.12, 0.018]);
    for (const s of [-1, 1]) k.bar(C.steel, [x + s * 0.013, 0.02, z + 0.016], [x + s * 0.013, 0.36, z + 0.016], 0.005);
    for (let i = 0; i < 9; i++) k.bar(C.steel, [x - 0.013, 0.05 + i * 0.036, z + 0.016], [x + 0.013, 0.05 + i * 0.036, z + 0.016], 0.005);
    for (const y of [0.42, 0.362]) k.box(C.dark, [x, y + 0.017, z - 0.034], [0.032, 0.004, 0.022]);
  });
  k.as('glow', () => {
    k.add(new THREE.SphereGeometry(0.012, 8, 6).translate(x, 0.42, z - 0.026), '#7a2a22');
    k.add(new THREE.SphereGeometry(0.012, 8, 6).translate(x, 0.362, z - 0.026), C.green);
  });
}

// ---------------------------------------------------------------- caches

const statics = new Map<number, Geoms>();
function staticGeoms(ext: number): Geoms {
  let g = statics.get(ext);
  if (!g) {
    const k = new Kit();
    platform(k, ext);
    stationHouse(k);
    shed(k);
    goods(k);
    signal(k);
    lamp(k, 0.5, -0.17);
    lamp(k, 1.42, -0.17);
    nameBoard(k, 1.13, -0.42);
    person(k, -0.63, -0.02, '#b4552d');
    person(k, -0.655, -0.05, '#3f5a78');
    person(k, -0.33, -0.075, C.yellow);
    person(k, 0.72, -0.12, C.yellow);
    statics.set(ext, (g = k.build()));
  }
  return g;
}

/** The goods waiting on the open platform: 0–18 pieces, in layers of six. */
const STOCK_MAX = 18;
const stocks = new Map<number, Geoms>();
function stockGeoms(n: number): Geoms {
  let g = stocks.get(n);
  if (!g) {
    const k = new Kit();
    for (let i = 0; i < n; i++) {
      const layer = Math.floor(i / 6), c = i % 6;
      const s = 0.095 - rnd(i) * 0.012;
      crate(k, 0.58 + (c % 3) * 0.115 + (layer % 2) * 0.01, P + layer * 0.09, -0.39 + Math.floor(c / 3) * 0.115, s, i % 2 ? C.crate : C.crateDark);
    }
    stocks.set(n, (g = k.build()));
  }
  return g;
}

/** Travelling crane: bridge (origin at the shed's centre line), hook with its load. */
let craneCache: { bridge: Geoms; hook: Geoms; post: Geoms; jib: Geoms } | null = null;
function craneGeoms() {
  if (craneCache) return craneCache;
  const y = SHED.y - 0.02, z0 = SHED.cz - SHED.half + 0.038, z1 = SHED.cz + SHED.half - 0.034;
  const bridge = new Kit();
  bridge.slot = 'metal';
  for (const s of [-0.025, 0.025]) bridge.bar(C.yellow, [s, y + 0.012, z0], [s, y + 0.012, z1], 0.016, 0.03);
  for (const z of [z0, z1]) bridge.box(C.dark, [0, y, z], [0.12, 0.024, 0.024]);
  bridge.box(C.red, [0, y + 0.035, -0.15], [0.075, 0.03, 0.06]);
  const hook = new Kit();
  hook.slot = 'metal';
  hook.bar(C.dark, [0, 0, 0], [0, 0.24, 0], 0.005);
  hook.box(C.dark, [0, 0, 0], [0.02, 0.02, 0.02]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) hook.bar(C.dark, [0, 0, 0], [sx * 0.038, -0.045, sz * 0.03], 0.004);
  hook.as('matte', () => crate(hook, 0, -0.127, 0, 0.082, C.crate));
  // The jib crane at the platform's far end (its own origin: the mast's foot).
  const post = new Kit();
  post.slot = 'metal';
  post.cyl(C.dark, [0, 0, 0], 0.04, 0.048, 0.025, 12);
  post.cyl(C.yellow, [0, 0.025, 0], 0.017, 0.022, 0.29, 10);
  const jib = new Kit();
  jib.slot = 'metal';
  jib.cyl(C.dark, [0, 0.3, 0], 0.026, 0.026, 0.03, 10);
  jib.bar(C.yellow, [-0.07, 0.32, 0], [0.25, 0.32, 0], 0.017, 0.022);
  jib.bar(C.yellow, [0, 0.33, 0], [0, 0.4, 0], 0.012);
  jib.bar(C.dark, [0, 0.4, 0], [0.22, 0.328, 0], 0.005);
  jib.bar(C.dark, [0, 0.4, 0], [-0.065, 0.328, 0], 0.005);
  jib.box(C.steel, [-0.075, 0.305, 0], [0.04, 0.045, 0.045]);
  jib.box(C.red, [0.2, 0.303, 0], [0.035, 0.02, 0.03]);
  jib.bar(C.dark, [0.2, 0.3, 0], [0.2, 0.285, 0], 0.004);
  jib.add(new THREE.TorusGeometry(0.01, 0.003, 4, 8).translate(0.2, 0.277, 0), C.dark);
  craneCache = { bridge: bridge.build(), hook: hook.build(), post: post.build(), jib: jib.build() };
  return craneCache;
}

/** The overhead crane fetches crates along the platform side of the shed; the jib crane swings over the platform. */
function Cranes({ phase }: { phase: number }) {
  const g = craneGeoms();
  const bridge = useRef<THREE.Group>(null);
  const hook = useRef<THREE.Group>(null);
  const jib = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = clock.getElapsedTime() + phase;
    if (bridge.current) bridge.current.position.x = -0.09 + Math.sin(t * 0.22) * 0.34;
    if (hook.current) hook.current.position.y = 0.29 + Math.cos(t * 0.44) * 0.035;
    // Only over the platform: from the goods (left-back) to the crates (right-back).
    if (jib.current) jib.current.rotation.y = 1.6 + Math.sin(t * 0.3) * 1.1;
  });
  return (
    <>
      <group ref={bridge} name="overhead-crane">
        <Parts g={g.bridge} cast={false} />
        <group ref={hook} name="hook" position={[0, 0.29, -0.15]}>
          <Parts g={g.hook} cast={false} />
        </group>
      </group>
      <group position={[1.03, P, -0.16]}>
        <Parts g={g.post} />
        <group ref={jib} name="jib-crane">
          <Parts g={g.jib} cast={false} />
        </group>
      </group>
    </>
  );
}

export function StationModel({ position = [0, 0, 0], scale = 1, rotationY = 0, phase = 0, fill = 0, ext = 0 }: StationModelProps) {
  const n = Math.round(Math.min(1, Math.max(0, fill)) * STOCK_MAX);
  return (
    <group position={position} scale={scale} rotation={[0, rotationY, 0]}>
      <Parts g={staticGeoms(ext)} />
      {n > 0 && <Parts g={stockGeoms(n)} />}
      <Cranes phase={phase} />
    </group>
  );
}
