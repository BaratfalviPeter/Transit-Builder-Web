/**
 * GoodsFactoryModel — the factory (gyár) on a 3×3-cell lot, 2nd version: it
 * makes goods out of planks, and shows it (the 1st, a steel works:
 * FactoryModel.tsx, kept in the model viewer for comparison).
 *
 *   plank stacks (front left) → roller conveyor into the saw-tooth hall →
 *   packed boxes out on a belt → a robot arm puts them on a pallet →
 *   wrapped pallets, containers, a van (front right).
 *   Beside the hall: a brick tower with turning cog wheels and a water tank,
 *   an office; behind: sawdust cyclones, boiler house, brick chimney.
 *
 * −Z = back, +Z = front (gate), +X = right. Cell units; the slab's top is y = 0.1.
 * Merged geometry (modelKit), built once for all factories.
 */

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Kit, Parts, rnd, type Geoms, type V3 } from './modelKit';
import { Steam } from './PowerPlantModel';

export interface GoodsFactoryModelProps {
  position?: V3;
  scale?: number;
  rotationY?: number;
  /** Animation time offset (seconds). */
  phase?: number;
}

const C = {
  slab: '#d8d2c6', curb: '#ece6da', joint: '#bfb7a8', asphalt: '#6b6761', line: '#e9e3d2',
  brick: '#b98552', brickDark: '#98683d', cream: '#efe6cf', teal: '#3b7d7a', tealDark: '#2b5c5b',
  roof: '#66707a', roofRib: '#565f69', glass: '#a9cbd2', window: '#ffd36b', windowDim: '#e9a94e',
  steel: '#7d828b', pipe: '#9aa0a7', dark: '#2f333a', black: '#1f2125', yellow: '#e8b82e', orange: '#dd6f2c', red: '#c8402f',
  plank: '#dcae72', plankB: '#cc9a5c', wood: '#7a4a2e', pallet: '#b48a5a', card: '#c79a63', tape: '#f1ede2',
  blue: '#4f7fae', white: '#f1ede2', leaf: '#5f7d3a', grass: '#7f8a48', skin: '#e3b48c', rust: '#8f4a2f',
};

const Y = 0.1;
/** The hall: four saw-tooth bays along X. */
const H = { x0: -1.36, bay: 0.5, n: 4, z0: -1.32, z1: -0.02, h: 0.46, rise: 0.26 };
const HX1 = H.x0 + H.bay * H.n;
/** Conveyors: plank line in, goods line out (x, far end z, belt height above the slab). */
const IN = { x: -0.61, z: 1.0, y: 0.09 };
const OUT = { x: 0.372, z: 0.612, y: 0.09 };
/** The packing robot: its foot, its reach; where it grabs and drops (angles). */
const ROBOT = { x: 0.62, z: 0.72, reach: 0.27, grab: 2.73, drop: 4.84 };
const BOX = 0.07;
const TOWER = { x: 0.86, z: -0.21, w: 0.4, d: 0.38, h: 1.1 };

// ---------------------------------------------------------------- parts used all over

/** A lit factory window on a wall facing `dir` ('z+', 'z-', 'x-', 'x+'), centred at p. */
function gridWindow(k: Kit, p: V3, w: number, h: number, dir: 'z+' | 'z-' | 'x-' | 'x+', seed: number, nx = 4, ny = 3): void {
  const alongX = dir[0] === 'z', s = dir[1] === '+' ? 1 : -1;
  const put = (color: string, u: number, v: number, su: number, sv: number, off: number, t: number) =>
    k.box(color, alongX ? [p[0] + u, p[1] + v, p[2] + s * off] : [p[0] + s * off, p[1] + v, p[2] + u], alongX ? [su, sv, t] : [t, sv, su]);
  put(C.cream, 0, 0, w + 0.03, h + 0.03, 0.002, 0.012);
  k.as('glow', () => {
    // Pane columns, lit or dimmer.
    for (let i = 0; i < nx; i++) put(rnd(seed * 7 + i) > 0.35 ? C.window : C.windowDim, -w / 2 + ((i + 0.5) * w) / nx, 0, w / nx, h, 0.007, 0.006);
  });
  for (let i = 1; i < nx; i++) put(C.tealDark, -w / 2 + (i * w) / nx, 0, 0.008, h, 0.011, 0.006);
  for (let i = 1; i < ny; i++) put(C.tealDark, 0, -h / 2 + (i * h) / ny, w, 0.008, 0.011, 0.006);
  put(C.cream, 0, -h / 2 - 0.018, w + 0.05, 0.016, 0.012, 0.03);
}

/** A cardboard box with tape: centre of its foot at (x, y, z). */
function carton(k: Kit, x: number, y: number, z: number, s = BOX, color = C.card): void {
  k.box(color, [x, y + s / 2, z], [s, s, s]);
  k.box(C.tape, [x, y + s / 2, z], [s * 0.2, s + 0.002, s + 0.002]);
}

function pallet(k: Kit, x: number, z: number, w = 0.17, d = 0.17): void {
  k.box(C.pallet, [x, Y + 0.016, z], [w, 0.008, d]);
  for (const s of [-1, 0, 1]) k.box(C.wood, [x + (s * (w - 0.02)) / 2, Y + 0.006, z], [0.018, 0.012, d]);
}

/** A neat stack of planks lying along Z. */
function planks(k: Kit, x: number, z: number, layers: number, len: number, seed: number): void {
  for (const s of [-1, 1]) k.box(C.wood, [x, Y + 0.009, z + s * len * 0.32], [0.2, 0.018, 0.022]);
  for (let l = 0; l < layers; l++)
    for (let i = 0; i < 4; i++) {
      const r = rnd(seed * 31 + l * 4 + i);
      k.box(r > 0.5 ? C.plank : C.plankB, [x - 0.0735 + i * 0.049, Y + 0.03 + l * 0.026, z + (r - 0.5) * 0.02], [0.045, 0.021, len]);
    }
}

function person(k: Kit, x: number, z: number, coat: string, hat = C.yellow): void {
  k.cyl(C.dark, [x, Y, z], 0.0085, 0.0085, 0.028, 6);
  k.cyl(coat, [x, Y + 0.026, z], 0.009, 0.0135, 0.03, 7);
  k.add(new THREE.SphereGeometry(0.0095, 7, 5).translate(x, Y + 0.066, z), C.skin);
  k.cyl(hat, [x, Y + 0.069, z], 0.006, 0.0105, 0.008, 7);
}

function railing(k: Kit, pts: V3[], h = 0.07): void {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 0.16));
    for (const [t, w] of [[1, 0.009], [0.5, 0.006]]) k.bar(C.yellow, [a[0], a[1] + h * t, a[2]], [b[0], b[1] + h * t, b[2]], w);
    for (let j = 0; j <= n; j++) {
      const x = a[0] + ((b[0] - a[0]) * j) / n, z = a[2] + ((b[2] - a[2]) * j) / n;
      k.bar(C.yellow, [x, a[1], z], [x, a[1] + h, z], 0.009);
    }
  }
}

// ---------------------------------------------------------------- ground

function ground(k: Kit): void {
  k.box(C.slab, [0, 0.05, 0], [3, 0.1, 3]);
  for (let i = -2; i <= 2; i++) {
    k.box(C.joint, [i * 0.5, Y, 0], [0.012, 0.004, 2.9]);
    k.box(C.joint, [0, Y, i * 0.5], [2.9, 0.004, 0.012]);
  }
  k.box(C.curb, [0, 0.13, -1.47], [3, 0.07, 0.06]);
  k.box(C.curb, [-1.47, 0.13, 0], [0.06, 0.07, 2.88]);
  k.box(C.curb, [1.47, 0.13, 0], [0.06, 0.07, 2.88]);
  k.box(C.curb, [-0.41, 0.13, 1.47], [2.18, 0.07, 0.06]);
  k.box(C.curb, [1.26, 0.13, 1.47], [0.48, 0.07, 0.06]);
  // The loading yard and the way in.
  k.box(C.asphalt, [0.96, Y + 0.004, 0.87], [0.9, 0.012, 1.26]);
  for (let i = 0; i < 3; i++) k.box(C.line, [0.72 + i * 0.13, Y + 0.012, 0.36], [0.012, 0.004, 0.2]);
  for (const s of [-1, 1]) k.box(C.yellow, [0.85 + s * 0.155, Y + 0.012, 1.33], [0.014, 0.004, 0.2]);
  // Yellow walkway line round the plank yard.
  k.box(C.yellow, [-0.42, Y + 0.002, 0.72], [0.014, 0.004, 1.3]);
}

// ---------------------------------------------------------------- the saw-tooth hall

function hall(k: Kit): void {
  const { x0, bay, n, z0, z1, h, rise } = H;
  const L = bay * n, D = z1 - z0, cx = x0 + L / 2, cz = (z0 + z1) / 2, top = Y + h;
  k.box(C.brickDark, [cx, Y + 0.03, cz], [L + 0.03, 0.06, D + 0.03]);
  k.wall(C.brick, cx, Y, cz, [L, h, D]);
  k.box(C.cream, [cx, top - 0.012, cz], [L + 0.03, 0.026, D + 0.03]);
  const tilt = Math.atan2(rise, bay), hyp = Math.hypot(rise, bay);
  for (let i = 0; i < n; i++) {
    const a = x0 + i * bay, b = a + bay;
    k.plate(C.brick, [[0, 0], [bay - 0.012, 0], [bay - 0.012, rise - 0.006]], D, [a, top, cz]);
    // The slope: sheet, seams, cream edge boards at the gables.
    const mx = (a + b) / 2 - Math.sin(tilt) * 0.012, my = top + rise / 2 + Math.cos(tilt) * 0.012;
    k.box(C.roof, [mx, my, cz], [hyp + 0.02, 0.022, D + 0.06], [0, 0, tilt]);
    for (let j = 0; j <= 10; j++) k.box(C.roofRib, [mx - Math.sin(tilt) * 0.013, my + Math.cos(tilt) * 0.013, z0 - 0.01 + (j * (D + 0.02)) / 10], [hyp, 0.01, 0.012], [0, 0, tilt]);
    for (const z of [z0 - 0.032, z1 + 0.032]) k.box(C.cream, [mx, my - 0.004, z], [hyp + 0.03, 0.034, 0.012], [0, 0, tilt]);
    // The glazed upright side (faces +X).
    k.as('metal', () => k.box(C.glass, [b - 0.002, top + 0.125, cz], [0.012, 0.19, D - 0.05]));
    k.as('glow', () => {
      for (let j = 0; j < 10; j++) if (rnd(i * 10 + j) > 0.55) k.box(C.window, [b + 0.003, top + 0.125, z0 + 0.025 + ((j + 0.5) * (D - 0.05)) / 10], [0.006, 0.18, (D - 0.05) / 10 - 0.012]);
    });
    for (let j = 0; j <= 10; j++) k.box(C.teal, [b + 0.006, top + 0.125, z0 + 0.025 + (j * (D - 0.05)) / 10], [0.014, 0.2, 0.012]);
    for (const y of [0.028, 0.125, 0.222]) k.box(C.teal, [b + 0.006, top + y, cz], [0.016, 0.014, D - 0.03]);
    k.box(C.tealDark, [b, top + rise + 0.012, cz], [0.05, 0.02, D + 0.07]);
    // Round windows in the gables.
    for (const [z, s] of [[z1, 1], [z0, -1]] as const) {
      const gx = a + bay * 0.7;
      k.as('glow', () => k.add(new THREE.CylinderGeometry(0.045, 0.045, 0.01, 14).rotateX(Math.PI / 2).translate(gx, top + 0.085, z + s * 0.004), C.window));
      k.add(new THREE.TorusGeometry(0.047, 0.009, 4, 14).translate(gx, top + 0.085, z + s * 0.008), C.cream);
    }
  }
  // Pilasters front and back.
  for (let i = 0; i <= n; i++)
    for (const [z, s] of [[z1, 1], [z0, -1]] as const) {
      const x = x0 + i * bay + (i === 0 ? 0.03 : i === n ? -0.03 : 0);
      k.wall(C.brickDark, x, Y, z + s * 0.012, [0.06, h - 0.02, 0.028]);
    }
  // Front bays: window, planks in, window, goods out.
  gridWindow(k, [x0 + bay * 0.5, Y + 0.25, z1], 0.32, 0.25, 'z+', 1);
  gridWindow(k, [x0 + bay * 2.5, Y + 0.25, z1], 0.32, 0.25, 'z+', 2);
  for (const [x, color] of [[IN.x, C.plank], [OUT.x + 0.018, C.blue]] as const) {
    k.box(C.cream, [x, Y + 0.165, z1 + 0.003], [0.35, 0.33, 0.016]);
    k.as('glow', () => k.box('#c98336', [x, Y + 0.15, z1 + 0.009], [0.29, 0.3, 0.008]));
    k.box(C.tealDark, [x, Y + 0.275, z1 + 0.016], [0.29, 0.05, 0.014]);
    for (let j = 0; j < 3; j++) k.box(C.teal, [x, Y + 0.262 + j * 0.016, z1 + 0.024], [0.29, 0.005, 0.004]);
    // Awning with a coloured stripe: what goes in, what comes out.
    k.box(C.tealDark, [x, Y + 0.355, z1 + 0.07], [0.39, 0.014, 0.15], [0.16, 0, 0]);
    k.box(color, [x, Y + 0.343, z1 + 0.146], [0.394, 0.028, 0.008]);
  }
  // Left side and back: windows, louvres, a door, downpipes.
  for (let i = 0; i < 4; i++) gridWindow(k, [x0, Y + 0.26, z0 + 0.17 + i * 0.32], 0.22, 0.24, 'x-', 10 + i, 3, 3);
  for (const i of [0, 1, 3]) gridWindow(k, [x0 + bay * (i + 0.5), Y + 0.26, z0], 0.32, 0.24, 'z-', 20 + i);
  k.box(C.tealDark, [x0 + bay * 2.5, Y + 0.13, z0 - 0.006], [0.2, 0.26, 0.012]);
  for (let j = 0; j < 5; j++) k.box(C.teal, [x0 + bay * 2.5, Y + 0.03 + j * 0.05, z0 - 0.014], [0.19, 0.006, 0.006]);
  k.as('metal', () => {
    for (let i = 1; i < n; i++) k.bar(C.pipe, [x0 + i * bay, Y, z0 - 0.034], [x0 + i * bay, top, z0 - 0.034], 0.014);
    // Roof fans on the slopes.
    for (const i of [0, 2]) for (const z of [-0.95, -0.4]) {
      const x = x0 + i * bay + 0.2, y = top + rise * 0.4;
      k.cyl(C.pipe, [x, y, z], 0.032, 0.032, 0.07, 10);
      k.cyl(C.steel, [x, y + 0.07, z], 0.014, 0.05, 0.026, 10);
    }
  });
}

// ---------------------------------------------------------------- tower, office

function towerAndOffice(k: Kit): void {
  const { x, z, w, d, h } = TOWER;
  k.box(C.brickDark, [x, Y + 0.03, z], [w + 0.03, 0.06, d + 0.03]);
  k.wall(C.brick, x, Y, z, [w, h, d], 0.68);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.wall(C.brickDark, x + (sx * w) / 2, Y, z + (sz * d) / 2, [0.045, h, 0.045]);
  for (const y of [0.62, h - 0.01]) k.box(C.cream, [x, Y + y, z], [w + 0.07, 0.026, d + 0.07]);
  // Stairwell windows; the cog wheels' dark round plates.
  k.as('glow', () => {
    for (let i = 0; i < 4; i++) {
      k.box(C.window, [x + w / 2 + 0.003, Y + 0.56 - i * 0.04, z], [0.008, 0.026, 0.07]);
      k.box(C.window, [x, Y + 0.2 + i * 0.1, z + d / 2 + 0.003], [0.08, 0.05, 0.008]);
      k.box(rnd(i) > 0.5 ? C.window : C.windowDim, [x, Y + 0.2 + i * 0.2, z - d / 2 - 0.003], [0.1, 0.07, 0.008]);
    }
  });
  k.add(new THREE.CylinderGeometry(0.165, 0.165, 0.014, 26).rotateX(Math.PI / 2).translate(x, Y + 0.86, z + d / 2 + 0.006), C.tealDark);
  k.add(new THREE.TorusGeometry(0.165, 0.012, 5, 26).translate(x, Y + 0.86, z + d / 2 + 0.012), C.cream);
  k.add(new THREE.CylinderGeometry(0.165, 0.165, 0.014, 26).rotateZ(Math.PI / 2).translate(x + w / 2 + 0.006, Y + 0.86, z), C.tealDark);
  k.add(new THREE.TorusGeometry(0.165, 0.012, 5, 26).rotateY(Math.PI / 2).translate(x + w / 2 + 0.012, Y + 0.86, z), C.cream);
  // Water tank on legs with a conical roof.
  const ty = Y + h + 0.003;
  k.box(C.roof, [x, ty + 0.012, z], [w + 0.03, 0.012, d + 0.03]);
  k.as('metal', () => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.bar(C.dark, [x + sx * 0.12, ty, z + sz * 0.12], [x + sx * 0.09, ty + 0.14, z + sz * 0.09], 0.018);
    for (const s of [-1, 1]) {
      k.bar(C.steel, [x - 0.12, ty + 0.015, z + s * 0.12], [x + 0.09, ty + 0.13, z + s * 0.09], 0.008);
      k.bar(C.steel, [x + s * 0.12, ty + 0.015, z - 0.12], [x + s * 0.09, ty + 0.13, z + 0.09], 0.008);
    }
    k.cyl(C.dark, [x, ty + 0.135, z], 0.165, 0.165, 0.014, 20);
    k.bar(C.pipe, [x, ty, z], [x, ty + 0.14, z], 0.022);
  });
  k.cyl(C.cream, [x, ty + 0.149, z], 0.155, 0.155, 0.22, 20);
  k.cyl(C.teal, [x, ty + 0.22, z], 0.157, 0.157, 0.07, 20);
  k.cyl(C.tealDark, [x, ty + 0.369, z], 0.012, 0.18, 0.1, 20);
  k.as('metal', () => {
    k.add(new THREE.SphereGeometry(0.016, 8, 6).translate(x, ty + 0.475, z), C.yellow);
    for (const s of [-0.014, 0.014]) k.bar(C.dark, [x + 0.166, ty, z + s], [x + 0.166, ty + 0.38, z + s], 0.006);
  });
  // The office against the tower.
  const ox = 1.24, oz = -0.21, ow = 0.36, od = 0.34, oh = 0.4;
  k.wall(C.cream, ox, Y, oz, [ow, oh, od], 0.85);
  k.box(C.brickDark, [ox, Y + 0.03, oz], [ow + 0.015, 0.06, od + 0.015]);
  k.box(C.teal, [ox, Y + oh, oz], [ow + 0.035, 0.03, od + 0.035]);
  k.box(C.roof, [ox, Y + oh + 0.016, oz], [ow - 0.01, 0.006, od - 0.01]);
  k.as('glow', () => {
    for (const y of [0.13, 0.29])
      for (let i = 0; i < 3; i++) {
        const u = -0.11 + i * 0.11;
        if (!(y < 0.2 && i === 0)) k.box(rnd(i + y * 50) > 0.3 ? C.window : '#53626f', [ox + u, Y + y, oz + od / 2 + 0.003], [0.075, 0.08, 0.008]);
        k.box(rnd(i + y * 70) > 0.4 ? C.window : '#53626f', [ox + ow / 2 + 0.003, Y + y, oz + u], [0.008, 0.08, 0.075]);
      }
  });
  for (const y of [0.13, 0.29]) k.box(C.tealDark, [ox, Y + y - 0.048, oz], [ow + 0.012, 0.01, od + 0.012]);
  k.box(C.tealDark, [ox - 0.11, Y + 0.08, oz + od / 2 + 0.004], [0.075, 0.16, 0.01]);
  k.box(C.teal, [ox - 0.11, Y + 0.18, oz + od / 2 + 0.035], [0.11, 0.012, 0.07]);
  k.as('metal', () => {
    k.box(C.pipe, [ox + 0.06, Y + oh + 0.05, oz - 0.05], [0.11, 0.055, 0.09]);
    k.cyl(C.dark, [ox + 0.06, Y + oh + 0.078, oz - 0.05], 0.034, 0.034, 0.006, 10);
  });
  // Green strip with a tree in front of the office.
  k.box(C.grass, [1.33, Y + 0.012, 0.045], [0.2, 0.024, 0.1]);
  k.cyl(C.wood, [1.36, Y + 0.02, 0.045], 0.008, 0.011, 0.07, 6);
  const crown = new THREE.IcosahedronGeometry(0.062, 1).scale(1, 1.25, 1).toNonIndexed();
  crown.computeVertexNormals();
  k.add(crown.translate(1.36, Y + 0.14, 0.045), C.leaf, undefined, (_x, y) => 0.75 + (y - Y) * 2);
  k.wall(C.leaf, 1.27, Y + 0.02, 0.045, [0.07, 0.04, 0.05], 0.7);
}

// ---------------------------------------------------------------- behind: cyclones, boiler house, chimney

const CHIM: [number, number] = [1.2, -1.12];
const CHIM_H = 1.75;

function utilities(k: Kit): void {
  // Sawdust cyclones on a frame, fed by a duct from the hall.
  const cz = -0.62;
  k.as('metal', () => {
    for (const x of [0.85, 1.13]) {
      k.cyl(C.teal, [x, Y + 0.4, cz], 0.105, 0.105, 0.2, 18);
      k.cyl(C.teal, [x, Y + 0.17, cz], 0.105, 0.028, 0.23, 18);
      k.cyl(C.tealDark, [x, Y + 0.6, cz], 0.04, 0.11, 0.045, 18);
      k.cyl(C.pipe, [x, Y + 0.64, cz], 0.034, 0.034, 0.07, 10);
      k.cyl(C.steel, [x, Y + 0.71, cz], 0.012, 0.052, 0.025, 10);
      for (const y of [0.4, 0.5, 0.6]) k.ring(C.cream, [x, Y + y, cz], 0.106, 0.006, 18);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.bar(C.dark, [x + sx * 0.09, Y, cz + sz * 0.09], [x + sx * 0.085, Y + 0.42, cz + sz * 0.085], 0.015);
      for (const s of [-1, 1]) k.bar(C.steel, [x - 0.09, Y + 0.02, cz + s * 0.09], [x + 0.09, Y + 0.36, cz + s * 0.09], 0.008);
    }
    k.pipe(C.pipe, [[HX1 - 0.01, Y + 0.37, -0.74], [0.71, Y + 0.37, -0.74], [0.71, Y + 0.54, -0.74], [1.13, Y + 0.54, -0.74]], 0.032, 0.05, 10);
    // Bins under the cones.
    for (const x of [0.85, 1.13]) {
      k.box(C.orange, [x, Y + 0.055, cz], [0.13, 0.09, 0.13]);
      k.box(C.plank, [x, Y + 0.1, cz], [0.11, 0.01, 0.11]);
    }
  });
  // Boiler house.
  const bx = 0.86, bz = -1.13, bw = 0.34, bd = 0.38, bh = 0.32, r = 0.12;
  k.wall(C.brick, bx, Y, bz, [bw, bh, bd]);
  k.box(C.cream, [bx, Y + bh - 0.008, bz], [bw + 0.02, 0.018, bd + 0.02]);
  k.plate(C.brick, [[-bw / 2, 0], [bw / 2, 0], [0, r]], bd - 0.01, [bx, Y + bh, bz]);
  const t = Math.atan2(r, bw / 2), hyp = Math.hypot(r, bw / 2) + 0.03;
  for (const s of [-1, 1]) {
    k.box(C.roof, [bx + (s * Math.cos(t) * hyp) / 2, Y + bh + r + 0.008 - (Math.sin(t) * hyp) / 2, bz], [hyp, 0.016, bd + 0.06], [0, 0, -s * t]);
  }
  k.as('glow', () => {
    k.box('#ff8a2a', [bx + bw / 2 + 0.003, Y + 0.12, bz + 0.06], [0.008, 0.1, 0.1]);
    k.box(C.window, [bx, Y + 0.2, bz - bd / 2 - 0.003], [0.16, 0.12, 0.008]);
    k.box(C.window, [bx, Y + 0.2, bz + bd / 2 + 0.003], [0.12, 0.1, 0.008]);
  });
  k.box(C.dark, [bx + bw / 2 + 0.008, Y + 0.12, bz + 0.06], [0.008, 0.012, 0.11]);
  k.as('metal', () => {
    k.pipe(C.rust, [[bx + bw / 2 - 0.01, Y + 0.24, CHIM[1] - 0.06], [CHIM[0], Y + 0.24, CHIM[1] - 0.06]], 0.045, 0.06, 10);
    k.pipe(C.pipe, [[bx - 0.08, Y + 0.42, bz + 0.05], [bx - 0.08, Y + 0.52, bz + 0.05], [HX1 - 0.02, Y + 0.52, bz + 0.05]], 0.022, 0.04, 8);
  });
  // Firewood by the boiler house.
  for (let i = 0; i < 12; i++) {
    const row = i < 5 ? 0 : i < 9 ? 1 : 2, c = i - [0, 5, 9][row];
    k.add(new THREE.CylinderGeometry(0.016, 0.016, 0.13, 7).rotateZ(Math.PI / 2).translate(1.17, Y + 0.016 + row * 0.028, -0.91 + c * 0.033 + row * 0.0165), i % 3 ? C.wood : C.plankB);
  }
  // Round brick chimney: plinth, taper, cream bands, corbelled crown.
  const [cx, z] = CHIM;
  const R = (u: number) => 0.112 - 0.045 * u;
  k.wall(C.brickDark, cx, Y, z, [0.3, 0.2, 0.3], 0.8);
  k.box(C.cream, [cx, Y + 0.2, z], [0.32, 0.02, 0.32]);
  const N = 7;
  for (let i = 0; i < N; i++) k.add(new THREE.CylinderGeometry(R((i + 1) / N), R(i / N), CHIM_H / N, 16, 1, true).translate(cx, Y + 0.2 + ((i + 0.5) * CHIM_H) / N, z), i % 2 ? C.brickDark : C.brick);
  for (const u of [0.32, 0.86]) k.cyl(C.cream, [cx, Y + 0.2 + u * CHIM_H, z], R(u) + 0.008, R(u) + 0.008, 0.035, 16);
  k.cyl(C.brickDark, [cx, Y + 0.2 + CHIM_H - 0.05, z], R(1) + 0.03, R(1) + 0.006, 0.05, 16);
  k.cyl(C.cream, [cx, Y + 0.2 + CHIM_H, z], R(1) + 0.032, R(1) + 0.032, 0.02, 16);
  k.cyl(C.black, [cx, Y + 0.22 + CHIM_H, z], R(1), R(1), 0.004, 16);
  k.as('metal', () => {
    for (const s of [-0.013, 0.013]) k.bar(C.dark, [cx + s, Y + 0.2, z + R(0) + 0.008], [cx + s, Y + 0.2 + CHIM_H, z + R(1) + 0.008], 0.006);
  });
}

// ---------------------------------------------------------------- yards

/** A conveyor along Z from the hall's front to z = `to`: legs, side rails, rollers. */
function conveyor(k: Kit, x: number, to: number, y: number, w: number, belt: boolean): void {
  const from = H.z1, len = to - from, cz = (from + to) / 2, top = Y + y;
  k.as('metal', () => {
    k.box(belt ? '#26282c' : C.dark, [x, top - 0.012, cz], [w - 0.02, 0.012, len]);
    for (const s of [-1, 1]) k.box(belt ? C.yellow : C.teal, [x + (s * w) / 2, top - 0.008, cz], [0.012, 0.03, len]);
    if (!belt) for (let i = 0; i < Math.round(len / 0.06); i++) k.add(new THREE.CylinderGeometry(0.009, 0.009, w - 0.02, 7).rotateZ(Math.PI / 2).translate(x, top - 0.008, from + 0.03 + i * 0.06), C.pipe);
    const n = Math.max(2, Math.round(len / 0.3));
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) k.bar(C.dark, [x + (s * w) / 2, Y, from + 0.12 + (i * (len - 0.18)) / (n - 1)], [x + (s * w) / 2, top - 0.02, from + 0.12 + (i * (len - 0.18)) / (n - 1)], 0.014);
  });
}

function yards(k: Kit): void {
  conveyor(k, IN.x, IN.z, IN.y, 0.22, false);
  conveyor(k, OUT.x, OUT.z + 0.05, OUT.y, 0.12, true);
  k.as('metal', () => k.box(C.red, [OUT.x, Y + OUT.y + 0.012, OUT.z + 0.052], [0.12, 0.04, 0.01])); // end stop
  // Plank stacks both sides of the line in.
  planks(k, -1.24, 0.42, 6, 0.52, 1);
  planks(k, -0.98, 0.42, 4, 0.52, 2);
  planks(k, -1.24, 1.06, 4, 0.52, 3);
  planks(k, -0.98, 1.06, 7, 0.52, 4);
  // Control desk at the line's head, workers.
  k.box(C.teal, [-0.44 - 0.0, Y + 0.045, 0.98], [0.05, 0.09, 0.07]);
  k.box(C.dark, [-0.44, Y + 0.095, 0.98], [0.052, 0.012, 0.06], [0, 0, 0.35]);
  person(k, -0.37, 0.98, C.blue);
  person(k, -0.77, 0.75, C.orange);
  // Guard rail round the robot (the picker's side open to the pallets).
  k.cyl(C.yellow, [ROBOT.x, Y, ROBOT.z], 0.075, 0.08, 0.012, 16);
  railing(k, [[0.27, Y, 0.72], [0.27, Y, 1.12]], 0.07);
  // The pallet it fills: a full layer.
  const px = ROBOT.x + Math.cos(ROBOT.drop) * ROBOT.reach, pz = ROBOT.z - Math.sin(ROBOT.drop) * ROBOT.reach;
  pallet(k, px, pz);
  for (const a of [-1, 1]) for (const b of [-1, 1]) carton(k, px + a * 0.038, Y + 0.02, pz + b * 0.038);
  // Finished pallets waiting, wrapped in bright film bands.
  for (const [x, z, n, c] of [[-0.12, 0.45, 3, C.blue], [-0.12, 0.72, 3, C.red], [0.1, 0.45, 2, C.teal], [-0.12, 0.99, 2, C.orange], [0.1, 1.22, 3, C.blue]] as const) {
    pallet(k, x, z);
    for (let l = 0; l < n; l++) for (const a of [-1, 1]) for (const b of [-1, 1]) carton(k, x + a * 0.038, Y + 0.02 + l * BOX, z + b * 0.038, BOX, l % 2 ? '#d6ac78' : C.card);
    k.box(c, [x, Y + 0.02 + (n * BOX) / 2, z], [0.153, 0.026, 0.153]);
  }
  person(k, 0.03, 0.88, C.yellow, C.white);
  // Containers.
  container(k, 1.29, 0.5, 0, C.teal);
  container(k, 1.29, 1.08, 0, C.orange);
  container(k, 1.29, 0.78, 1, C.blue);
  van(k, 0.93, 0.78);
  // Lamps, barrels, gate posts.
  k.as('metal', () => {
    for (const [x, z, s] of [[-1.4, 0.76, 1], [0.44, 1.38, 1], [-0.42, 1.38, -1]] as const) {
      k.bar(C.dark, [x, Y, z], [x, Y + 0.34, z], 0.011);
      k.bar(C.dark, [x, Y + 0.34, z], [x + s * 0.07, Y + 0.35, z], 0.008);
    }
    for (const [x, z, c] of [[-1.39, 0.08, C.blue], [-1.31, 0.1, C.rust], [1.4, -0.62, C.blue], [1.4, -0.7, C.teal]] as const) {
      k.cyl(c, [x, Y, z], 0.033, 0.033, 0.085, 10);
      k.ring(C.dark, [x, Y + 0.05, z], 0.033, 0.003, 10);
    }
  });
  k.as('glow', () => {
    for (const [x, z] of [[-1.33, 0.76], [0.51, 1.38], [-0.49, 1.38]]) k.box('#fff0bd', [x, Y + 0.342, z], [0.035, 0.01, 0.022]);
  });
  for (const x of [0.65, 1.05]) {
    k.wall(C.brick, x, Y, 1.44, [0.07, 0.2, 0.07]);
    k.box(C.cream, [x, Y + 0.205, 1.44], [0.085, 0.018, 0.085]);
  }
  railing(k, [[-1.42, Y, 1.41], [0.36, Y, 1.41]], 0.075);
}

function container(k: Kit, x: number, z: number, level: number, color: string): void {
  const w = 0.2, h = 0.19, d = 0.5, y = Y + 0.012 + level * (h + 0.004);
  k.box(color, [x, y + h / 2, z], [w, h, d]);
  const shade = (f: number) => `#${new THREE.Color(color).multiplyScalar(f).getHexString()}`;
  for (let i = 1; i < 10; i++) for (const s of [-1, 1]) k.box(shade(0.72), [x + (s * w) / 2, y + h / 2, z - d / 2 + (i * d) / 10], [0.008, h - 0.03, 0.016]);
  for (const s of [-1, 1]) for (const v of [0.006, h - 0.006]) k.box(shade(0.6), [x + (s * (w - 0.004)) / 2, y + v, z], [0.014, 0.014, d + 0.006]);
  for (const sx of [-0.05, 0.05]) for (const sz of [-1, 1]) k.box(C.pipe, [x + sx, y + h / 2, z + sz * (d / 2 + 0.004)], [0.008, h - 0.03, 0.008]);
  k.box(C.white, [x - w / 2 - 0.005, y + h * 0.62, z], [0.002, 0.04, 0.16]);
}

/** A delivery van, nose to the gate (+Z), its back doors open towards the pallets. */
function van(k: Kit, x: number, z: number): void {
  const y = Y + 0.03;
  k.box(C.white, [x, y + 0.075, z - 0.04], [0.13, 0.13, 0.22]);
  k.box(C.teal, [x, y + 0.055, z - 0.04], [0.133, 0.03, 0.221]);
  k.box(C.white, [x, y + 0.042, z + 0.12], [0.125, 0.065, 0.1]);
  k.box(C.white, [x, y + 0.1, z + 0.09], [0.118, 0.055, 0.045]);
  k.box('#3d4a55', [x, y + 0.095, z + 0.117], [0.106, 0.045, 0.012], [-0.5, 0, 0]);
  for (const s of [-1, 1]) k.box('#3d4a55', [x + s * 0.06, y + 0.097, z + 0.09], [0.003, 0.034, 0.034]);
  k.box(C.dark, [x, y + 0.014, z + 0.172], [0.128, 0.018, 0.012]);
  k.box(C.dark, [x, y + 0.078, z - 0.151], [0.108, 0.11, 0.004]);
  carton(k, x - 0.02, y + 0.022, z - 0.135, 0.05);
  for (const s of [-1, 1]) {
    k.box(C.white, [x + s * 0.066, y + 0.078, z - 0.178], [0.006, 0.115, 0.056]);
    for (const dz of [-0.09, 0.115]) k.add(new THREE.CylinderGeometry(0.03, 0.03, 0.024, 12).rotateZ(Math.PI / 2).translate(x + s * 0.058, Y + 0.036, z + dz), C.black);
  }
  k.as('glow', () => {
    for (const s of [-1, 1]) k.box('#fff0bd', [x + s * 0.045, y + 0.045, z + 0.171], [0.022, 0.014, 0.004]);
  });
}

// ---------------------------------------------------------------- moving parts

/** A cog wheel facing +Z, centred on the origin. */
function cog(k: Kit, r: number, teeth: number, color: string): void {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < teeth; i++)
    for (const [t, rr] of [[0, r * 0.8], [0.22, r * 0.8], [0.32, r], [0.68, r], [0.78, r * 0.8]] as const) {
      const a = ((i + t) / teeth) * Math.PI * 2;
      pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
    }
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4, h = new THREE.Path();
    h.absarc(Math.cos(a) * r * 0.46, Math.sin(a) * r * 0.46, r * 0.17, 0, Math.PI * 2, true);
    shape.holes.push(h);
  }
  k.add(new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: false, curveSegments: 5 }).translate(0, 0, -0.01), color);
  k.add(new THREE.CylinderGeometry(r * 0.2, r * 0.2, 0.034, 12).rotateX(Math.PI / 2), C.cream);
}

interface Built {
  plant: Geoms;
  cogBig: Geoms;
  cogSmall: Geoms;
  board: Geoms;
  box: Geoms;
  arm: Geoms;
}
let cache: Built | null = null;

function geoms(): Built {
  if (cache) return cache;
  const k = new Kit();
  ground(k);
  hall(k);
  towerAndOffice(k);
  utilities(k);
  yards(k);
  const make = (f: (q: Kit) => void) => {
    const q = new Kit();
    f(q);
    return q.build();
  };
  cache = {
    plant: k.build(),
    cogBig: make((q) => cog(q, 0.098, 11, C.yellow)),
    cogSmall: make((q) => cog(q, 0.056, 7, C.orange)),
    board: make((q) => {
      for (let i = 0; i < 3; i++) q.box(i % 2 ? C.plank : C.plankB, [-0.055 + i * 0.055, 0.013, 0], [0.05, 0.022, 0.3]);
    }),
    box: make((q) => carton(q, 0, 0, 0)),
    // The arm along +X: gripper at `reach`, its plate at box-top height (y = 0 is the slab).
    arm: make((q) => {
      const grip = OUT.y + BOX;
      q.slot = 'metal';
      q.cyl(C.orange, [0, 0.012, 0], 0.045, 0.06, 0.09, 14);
      q.box(C.orange, [0, 0.125, 0], [0.07, 0.06, 0.075]);
      q.bar(C.orange, [0, 0.13, 0], [0.05, 0.34, 0], 0.036, 0.046);
      q.add(new THREE.CylinderGeometry(0.03, 0.03, 0.07, 12).rotateX(Math.PI / 2).translate(0, 0.13, 0), C.dark);
      q.add(new THREE.CylinderGeometry(0.027, 0.027, 0.064, 12).rotateX(Math.PI / 2).translate(0.05, 0.34, 0), C.dark);
      q.bar(C.orange, [0.05, 0.34, 0], [ROBOT.reach, 0.265, 0], 0.028, 0.034);
      q.bar(C.steel, [ROBOT.reach, 0.265, 0], [ROBOT.reach, grip + 0.012, 0], 0.018);
      q.box(C.dark, [ROBOT.reach, grip + 0.006, 0], [0.056, 0.01, 0.056]);
      q.pipe(C.black, [[-0.03, 0.15, 0.03], [-0.03, 0.36, 0.03], [0.09, 0.36, 0.03]], 0.006, 0.05, 6);
    }),
  };
  return cache;
}

/** Seconds per box: the belt's step and the robot's round. */
const CYCLE = 4;
const BOXES = 4;
const BOX_GAP = (OUT.z - H.z1) / BOXES;
const BOARDS = 3;

const ease = (u: number) => {
  const t = Math.min(1, Math.max(0, u));
  return t * t * (3 - 2 * t);
};

function Machines({ phase }: { phase: number }) {
  const g = geoms();
  const cogs = useRef<Array<THREE.Group | null>>([]);
  const boards = useRef<Array<THREE.Group | null>>([]);
  const boxes = useRef<Array<THREE.Group | null>>([]);
  const arm = useRef<THREE.Group>(null);
  const held = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = clock.getElapsedTime() + phase;
    // Meshing pairs: the small one turns the other way, faster by the teeth.
    cogs.current.forEach((c, i) => {
      if (c) c.rotation.z = i % 2 ? -t * 0.5 * (11 / 7) + 0.25 : t * 0.5;
    });
    // Planks roll into the hall (hidden once inside).
    boards.current.forEach((b, i) => {
      if (b) b.position.z = IN.z - 0.17 - ((t * 0.09 + i / BOARDS) % 1) * (IN.z - H.z1);
    });
    // The belt brings a box to the robot every CYCLE seconds; it swings it onto the pallet.
    const u = (t % CYCLE) / CYCLE;
    boxes.current.forEach((b, i) => {
      if (b) b.position.z = H.z1 + (i + u) * BOX_GAP;
    });
    if (arm.current && held.current) {
      const out = ease((u - 0.06) / 0.36), back = ease((u - 0.56) / 0.36);
      arm.current.rotation.y = ROBOT.grab + (ROBOT.drop - ROBOT.grab) * (out - back);
      held.current.visible = u < 0.5;
    }
  });
  const { x, z, w, d } = TOWER;
  const cy = Y + 0.86;
  const pair = (from: number) =>
    [0, 1].map((i) => (
      <group key={i} ref={(o) => (cogs.current[from + i] = o)} position={i ? [0.075, 0.075, 0.004] : [-0.03, -0.03, 0]}>
        <Parts g={i ? g.cogSmall : g.cogBig} cast={false} />
      </group>
    ));
  return (
    <>
      <group position={[x, cy, z + d / 2 + 0.03]}>{pair(0)}</group>
      <group position={[x + w / 2 + 0.03, cy, z]} rotation={[0, Math.PI / 2, 0]}>
        {pair(2)}
      </group>
      {Array.from({ length: BOARDS }, (_, i) => (
        <group key={i} name="planks" ref={(o) => (boards.current[i] = o)} position={[IN.x, Y + IN.y, 0.5]}>
          <Parts g={g.board} cast={false} />
        </group>
      ))}
      {Array.from({ length: BOXES }, (_, i) => (
        <group key={i} name="box" ref={(o) => (boxes.current[i] = o)} position={[OUT.x, Y + OUT.y, 0.3]}>
          <Parts g={g.box} cast={false} />
        </group>
      ))}
      <group ref={arm} name="robot" position={[ROBOT.x, Y, ROBOT.z]}>
        <Parts g={g.arm} cast={false} />
        <group ref={held} position={[ROBOT.reach, OUT.y, 0]}>
          <Parts g={g.box} cast={false} />
        </group>
      </group>
    </>
  );
}

export function GoodsFactoryModel({ position = [0, 0, 0], scale = 1, rotationY = 0, phase = 0 }: GoodsFactoryModelProps) {
  return (
    <group position={position} scale={scale} rotation={[0, rotationY, 0]}>
      <Parts g={geoms().plant} />
      <Machines phase={phase} />
      <Steam origin={[CHIM[0], Y + 0.24 + CHIM_H, CHIM[1]]} count={7} rise={0.9} spread={0.3} size={0.1} color="#c9ccd0" phase={phase} />
      <Steam origin={[0.85, Y + 0.76, -0.62]} count={3} rise={0.3} spread={0.1} size={0.04} color="#e6d2ae" phase={phase + 1.3} />
    </group>
  );
}
