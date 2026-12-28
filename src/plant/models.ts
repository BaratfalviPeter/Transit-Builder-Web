/**
 * models — the machines and pipes of the power plant (modelKit): the boiler with
 * its face-like front, the steam engine with its red flywheel, the cut-open
 * turbine, the generator with its copper windings, the steam tank.
 *
 * A machine's frame: its middle is the origin, it faces +X (see PARTS in
 * sim/plant.ts: steam comes in at −X / goes out at +X). What moves is apart.
 */

import * as THREE from 'three';
import { Kit, rnd, type Geoms, type V3 } from '../render/modelKit';
import { T, kit, pot } from '../factory/hall';
import { pieceGeoms } from '../factory/pieces';
import type { PartKind } from '../sim/plant';

export const COP = '#d08a4e', TEAL = '#3f8a84', TEAL_D = '#2b5c5b', CREAM = '#efe6cf', RED = '#c9533c', IRON = '#4a4d55', IRON_D = '#33363d', BRASS = '#e6b64a', WAT = '#4d9fc0';
const COP_D = '#a9683a', WAT_D = '#3f7f9f';

export const flat = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
  const n = g.index ? g.toNonIndexed() : g;
  n.computeVertexNormals();
  return n;
};
export const cylX = (k: Kit, c: string, x: number, y: number, z: number, r1: number, r2: number, len: number, seg = 20, open = false, arc = Math.PI * 2): void =>
  k.add(flat(new THREE.CylinderGeometry(r2, r1, len, seg, 1, open, 0, arc).rotateZ(-Math.PI / 2).translate(x, y, z)), c);
export const cylZ = (k: Kit, c: string, x: number, y: number, z: number, r: number, len: number, seg = 20): void =>
  k.add(flat(new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2).translate(x, y, z)), c);
export const tor = (k: Kit, c: string, p: V3, R: number, r: number, axis: 'x' | 'y' | 'z', seg = 22): void => {
  const g = new THREE.TorusGeometry(R, r, 6, seg);
  if (axis === 'x') g.rotateY(Math.PI / 2);
  if (axis === 'y') g.rotateX(Math.PI / 2);
  k.add(g.translate(...p), c);
};
const lazy = <A>(f: () => A): (() => A) => {
  let v: A | null = null;
  return () => (v ??= f());
};

/** Height of the steam pipes, the water pipes, the coal belt, the shafts. */
export const Y_STEAM = 2.2, Y_WATER = T + 0.13, Y_BELT = 0.72, Y_SHAFT = 0.92;
export const R_STEAM = { steam: 0.105, thick: 0.175 };
const R_WATER = 0.085;

// ---------------------------------------------------------------- boiler

/** Scale of the boiler's own drawing, and where its middle goes. */
const BS = 0.63, BZ = -0.42;
/** Its fire door (machine frame), and where a stoker stands before it. */
export const DOOR: V3 = [0, T + 0.82 * BS, BZ + 1.62 * BS];
export const DOOR_STAND: [number, number] = [-0.12, 1.42];
export const VALVE: V3 = [0.2, T + 3.7 * BS, BZ + 1.05 * BS];
const boiler = (main: string, dark: string) => (k: Kit): void => {
  k.at([0, T, BZ], 0, () => {
    k.wall('#8d5138', 0, 0, 0, [2.6, 1.5, 3.0], 0.8);
    for (let r = 0; r < 8; r++) for (let i = 0; i < 6; i++) for (const s of [-1, 1]) if (rnd(r * 9 + i * 5 + s * 77) > 0.55) k.box(['#a4664a', '#b5745a'][i % 2], [s * 1.31, 0.1 + r * 0.18, -1.3 + i * 0.5 + (r % 2) * 0.2], [0.025, 0.14, 0.44]);
    k.box(IRON_D, [0, 0.76, 1.52], [2.45, 1.46, 0.1]);
    k.as('metal', () => {
      cylZ(k, main, 0, 2.05, 0, 1.26, 3.0, 28);
      for (const u of [-1.2, -0.4, 0.4, 1.2]) tor(k, dark, [0, 2.05, u], 1.27, 0.05, 'z', 28);
      cylZ(k, dark, 0, 2.05, 1.54, 1.16, 0.12, 28);
      tor(k, BRASS, [0, 2.05, 1.6], 1.11, 0.05, 'z', 28);
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        k.add(new THREE.SphereGeometry(0.05, 5, 4).translate(Math.cos(a) * 0.97, 2.05 + Math.sin(a) * 0.97, 1.61), BRASS);
      }
      // Fire door: a round iron ring, its door swung open.
      tor(k, IRON, [0, 0.82, 1.6], 0.5, 0.09, 'z', 20);
      k.at([0.5, 0.82, 1.66], -1.0, () => {
        cylZ(k, IRON, 0.5, 0, 0, 0.47, 0.09, 18);
        tor(k, BRASS, [0.5, 0, 0.05], 0.3, 0.03, 'z', 14);
      });
      // Steam dome, the pipe out of it, safety valve.
      const dome = (Y_STEAM - T) / BS;
      k.cyl(COP, [0, 3.1, 0.67], 0.4, 0.48, 0.5, 16);
      k.add(new THREE.SphereGeometry(0.4, 14, 8, 0, 6.3, 0, 1.58).scale(1, 0.8, 1).translate(0, 3.6, 0.67), COP);
      k.ring(BRASS, [0, 3.24, 0.67], 0.47, 0.035);
      k.pipe(COP, [[0.2, dome, 0.67], [1 / BS, dome, 0.67]], 0.17, 0.2, 12);
      tor(k, BRASS, [1 / BS - 0.12, dome, 0.67], 0.2, 0.045, 'x', 14);
      k.cyl(BRASS, [0.3, 3.2, 1.2], 0.09, 0.12, 0.35, 10);
      k.bar(RED, [0.28, 3.6, 1.2], [0.72, 3.72, 1.2], 0.05);
      // Gauge and water glass: its eyes and its nose.
      cylZ(k, BRASS, -0.44, 2.47, 1.64, 0.27, 0.08, 20);
      cylZ(k, '#f7f1df', -0.44, 2.47, 1.69, 0.22, 0.02, 20);
      cylZ(k, BRASS, 0.46, 2.5, 1.64, 0.21, 0.08, 18);
      cylZ(k, '#f7f1df', 0.46, 2.5, 1.69, 0.17, 0.02, 18);
      k.cyl(BRASS, [0, 1.55, 1.68], 0.06, 0.06, 0.85, 8);
      // Water comes in at the back.
      k.pipe(WAT, [[-1 / BS, (Y_WATER - T) / BS, 0.67], [-1.42, (Y_WATER - T) / BS, 0.67], [-1.42, 1.7, 0.67], [-1.1, 1.7, 0.67]], R_WATER / BS, 0.1, 9);
    });
    k.box(RED, [-0.38, 2.53, 1.71], [0.18, 0.035, 0.015], [0, 0, 0.75]);
    k.box(IRON_D, [0.44, 2.55, 1.71], [0.03, 0.14, 0.015], [0, 0, 0.3]);
    for (let i = 0; i < 7; i++) {
      const a = 3.7 - i * 0.72;
      k.box(i > 4 ? RED : IRON_D, [-0.44 + Math.cos(a) * 0.18, 2.47 + Math.sin(a) * 0.18, 1.705], [0.03, 0.03, 0.01]);
    }
    cylZ(k, '#2a1c16', 0, 0.82, 1.58, 0.43, 0.02, 20);
    k.box('#6b6f78', [0, 0.02, 2.15], [1.5, 0.05, 0.95]);
  }, BS);
};
/** The fire behind the door (scaled by how hard it burns). */
export const fire = lazy(() =>
  kit((k) =>
    k.as('glow', () => {
      cylZ(k, '#ff8a2e', 0, 0, 0, 0.42 * BS, 0.02, 20);
      cylZ(k, '#ffc85a', 0, -0.05, 0.012, 0.28 * BS, 0.02, 14);
      cylZ(k, '#fff1b8', 0, -0.085, 0.024, 0.15 * BS, 0.02, 10);
      for (let i = 0; i < 5; i++) k.box('#ff9d3e', [(-0.36 + i * 0.18) * BS, -0.62 * BS, 0], [0.065, 0.065, 0.02]);
    }),
  ),
);
/** The coal belt's chute into a boiler. */
export const hopper = lazy(() =>
  kit((k) => {
    k.add(flat(new THREE.CylinderGeometry(0.34, 0.2, 0.32, 4).rotateY(Math.PI / 4)), '#e0a63a');
    k.box('#c98d2c', [0, -0.22, 0], [0.26, 0.2, 0.26]);
  }),
);

// ---------------------------------------------------------------- engine, turbine, generator

/** The flywheel's place on the engine. */
export const WHEEL: V3 = [0.62, Y_SHAFT, 0];
export const PISTONS = [-0.62, -0.05] as const;
const engine = (k: Kit): void => {
  k.box('#a8a196', [0, T + 0.13, 0], [1.9, 0.26, 2.3]);
  k.box('#c6c0b4', [0, T + 0.275, 0], [1.96, 0.04, 2.36]);
  k.as('metal', () => {
    // Two cylinders on an iron frame, the crank below, its shaft on through the wheel.
    for (const x of PISTONS) {
      k.cyl(TEAL, [x, 1.42, 0], 0.25, 0.25, 0.42, 18);
      k.ring(BRASS, [x, 1.45, 0], 0.255, 0.03, 18);
      k.ring(BRASS, [x, 1.82, 0], 0.255, 0.03, 18);
      k.cyl(TEAL_D, [x, 1.84, 0], 0.2, 0.25, 0.07, 18);
      k.pipe(COP, [[x, 1.88, 0], [x, Y_STEAM, 0]], 0.075, 0.1, 10);
      for (const s of [-1, 1]) {
        k.bar(TEAL_D, [x - 0.12, T + 0.3, s * 0.52], [x, 1.42, s * 0.24], 0.09);
        k.bar(TEAL, [x + 0.12, T + 0.3, s * 0.52], [x, 1.42, s * 0.24], 0.07);
      }
    }
    k.pipe(COP, [[-1, Y_STEAM, 0], [-0.05, Y_STEAM, 0]], R_STEAM.steam, 0.1, 10);
    tor(k, BRASS, [-0.94, Y_STEAM, 0], 0.13, 0.03, 'x', 14);
    cylX(k, '#c9ced4', 0.05, Y_SHAFT, 0, 0.065, 0.065, 1.95, 10);
    for (const x of [-0.92, -0.33, 0.3, 0.93]) k.box(IRON, [x, 0.62, 0], [0.12, 0.62, 0.3]);
    k.box(RED, [-0.35, 1.36, 0], [1.05, 0.05, 0.52]);
    // Water out at its side.
    k.cyl(WAT_D, [-0.5, T + 0.3, 0.82], 0.24, 0.24, 0.46, 16);
    k.ring(BRASS, [-0.5, T + 0.72, 0.82], 0.24, 0.025, 16);
    k.pipe(COP_D, [[-0.62, 1.5, 0.2], [-0.62, 1.5, 0.82], [-0.5, T + 0.7, 0.82]], 0.06, 0.14, 8);
    k.pipe(WAT, [[-0.5, Y_WATER, 0.9], [-0.5, Y_WATER, 1.5]], R_WATER, 0.1, 9);
  });
};
/** Goes round with the shaft (about X). */
export const flywheel = lazy(() =>
  kit((k) =>
    k.as('metal', () => {
      const R = 0.78;
      tor(k, RED, [0, 0, 0], R, 0.075, 'x', 34);
      tor(k, '#a63f2e', [0, 0, 0], R - 0.08, 0.035, 'x', 30);
      cylX(k, BRASS, 0, 0, 0, 0.13, 0.13, 0.24, 14);
      for (let i = 0; i < 6; i++) k.bar(RED, [0, 0, 0], [0, Math.cos(i * 1.0472) * R, Math.sin(i * 1.0472) * R], 0.07);
    }),
  ),
);
/** A piston's rod: its foot goes round on the crank, its head up and down. */
export const rod = lazy(() => kit((k) => k.as('metal', () => k.box('#d5dade', [0, 0.27, 0], [0.09, 0.54, 0.11]))));
export const crank = lazy(() =>
  kit((k) =>
    k.as('metal', () => {
      k.box('#8d939b', [0, 0.07, 0], [0.11, 0.26, 0.14]);
      cylX(k, BRASS, 0, 0.15, 0, 0.05, 0.05, 0.16, 10);
    }),
  ),
);

const TR = (u: number) => 0.4 + 0.33 * u;
const TX0 = -0.95, TL = 2.1;
const turbine = (k: Kit): void => {
  k.box('#a8a196', [0, T + 0.17, -0.1], [2.9, 0.34, 1.9]);
  k.box('#c6c0b4', [0, T + 0.36, -0.1], [2.96, 0.05, 1.96]);
  for (let i = 0; i < 10; i++) k.box(i % 2 ? IRON_D : '#f0c23e', [-1.33 + i * 0.295, T + 0.36, 0.885], [0.295, 0.055, 0.012]);
  k.as('metal', () => {
    const seg = 8, arc = Math.PI * 1.42;
    for (let i = 0; i < seg; i++) {
      const a = i / seg, b = (i + 1) / seg, x = TX0 + ((a + b) / 2) * TL;
      cylX(k, i % 2 ? TEAL : '#4a9a93', x, Y_SHAFT, 0, TR(a), TR(b), TL / seg, 24, true, arc);
      // Its inside, in warm light.
      const g = flat(new THREE.CylinderGeometry(TR(b) - 0.03, TR(a) - 0.03, TL / seg, 24, 1, true, 0, arc).rotateZ(-Math.PI / 2).translate(x, Y_SHAFT, 0));
      const p = g.getAttribute('position');
      for (let j = 0; j < p.count; j += 3) {
        const q: V3 = [p.getX(j), p.getY(j), p.getZ(j)];
        p.setXYZ(j, p.getX(j + 1), p.getY(j + 1), p.getZ(j + 1));
        p.setXYZ(j + 1, ...q);
      }
      g.computeVertexNormals();
      k.add(g, '#efc98f');
    }
    const edge = (r: number): [number, number] => [Y_SHAFT - Math.sin(arc) * r, Math.cos(arc) * r];
    k.bar(BRASS, [TX0, Y_SHAFT, TR(0)], [TX0 + TL, Y_SHAFT, TR(1)], 0.06, 0.07);
    k.bar(BRASS, [TX0, ...edge(TR(0))], [TX0 + TL, ...edge(TR(1))], 0.06);
    for (const u of [0, 0.5, 1]) tor(k, u === 0.5 ? TEAL_D : BRASS, [TX0 + u * TL, Y_SHAFT, 0], TR(u), 0.042, 'x', 28);
    cylX(k, TEAL_D, TX0 - 0.08, Y_SHAFT, 0, 0.28, 0.42, 0.16, 20);
    cylX(k, TEAL_D, TX0 + TL + 0.08, Y_SHAFT, 0, 0.72, 0.42, 0.16, 20);
    cylX(k, '#8d939b', 0.1, Y_SHAFT, 0, 0.09, 0.09, 2.78, 12);
    k.box(IRON, [-1.25, 0.72, 0], [0.24, 0.5, 0.36]);
    k.box(IRON, [1.36, 0.72, 0], [0.22, 0.5, 0.42]);
    // Steam down from above, with its red wheel.
    k.pipe(COP, [[-1.5, Y_STEAM, 0], [-0.72, Y_STEAM, 0], [-0.72, 1.3, 0]], R_STEAM.thick, 0.24, 12);
    tor(k, BRASS, [-1.43, Y_STEAM, 0], 0.2, 0.035, 'x', 14);
    tor(k, BRASS, [-0.72, 1.62, 0], 0.2, 0.035, 'y', 14);
    tor(k, RED, [-0.72, 1.85, 0.32], 0.17, 0.028, 'z', 16);
    k.bar(RED, [-0.88, 1.85, 0.32], [-0.56, 1.85, 0.32], 0.028);
    k.bar(BRASS, [-0.72, 1.85, 0], [-0.72, 1.85, 0.32], 0.05);
    // Condenser in front: steam goes in, water comes out.
    cylX(k, '#5b9ec0', 0.1, T + 0.27, 1.12, 0.25, 0.25, 1.9, 20);
    for (const x of [-0.8, -0.2, 0.4, 1.0]) tor(k, WAT_D, [x, T + 0.27, 1.12], 0.255, 0.028, 'x', 20);
    k.pipe('#8fb9c9', [[0.6, 0.62, 0.62], [0.6, 0.62, 1.05], [0.6, 0.45, 1.12]], 0.13, 0.1, 10);
    k.pipe(WAT, [[0, Y_WATER, 1.2], [0, Y_WATER, 1.5]], R_WATER, 0.05, 9);
  });
};
/** The turbine's blades, round the shaft (about X). */
export const rotor = lazy(() =>
  kit((k) =>
    k.as('metal', () => {
      for (let i = 0; i < 7; i++) {
        const u = (i + 0.5) / 7, x = TX0 + u * TL, r = TR(u) - 0.07, n = 18;
        cylX(k, '#c9ced4', x, 0, 0, r * 0.5, r * 0.5, 0.1, 18);
        for (let j = 0; j < n; j++) {
          const m = new THREE.Matrix4().makeRotationX((j / n) * Math.PI * 2 + i * 0.14).multiply(new THREE.Matrix4().makeTranslation(x, r * 0.74, 0)).multiply(new THREE.Matrix4().makeRotationY(0.55));
          k.add(new THREE.BoxGeometry(0.1, r * 0.5, 0.024), j % 3 ? '#e8ecef' : j ? '#cdd4da' : '#e0a045', m);
        }
      }
    }),
  ),
);

const generator = (k: Kit): void => {
  k.box('#a8a196', [0, T + 0.17, 0], [1.86, 0.34, 1.9]);
  k.box('#c6c0b4', [0, T + 0.36, 0], [1.92, 0.05, 1.96]);
  k.as('metal', () => {
    const y = Y_SHAFT;
    k.box('#d9a233', [0, 0.52, 0], [1.4, 0.2, 1.05]);
    cylX(k, '#e8b440', 0.24, y, 0, 0.62, 0.62, 0.8, 26);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      k.box('#c98f28', [0.24, y + Math.cos(a) * 0.625, Math.sin(a) * 0.625], [0.76, 0.06, 0.06], [a, 0, 0]);
    }
    cylX(k, IRON, 0.69, y, 0, 0.6, 0.42, 0.12, 22);
    cylX(k, '#aab1b9', 0.86, y, 0, 0.09, 0.09, 0.28, 12);
    // Copper windings, in the open.
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      k.bar(i % 2 ? '#e08a45' : '#c06f33', [-0.55, y + c * 0.38, s * 0.38], [-0.14, y + c * 0.52, s * 0.52], 0.105);
    }
    tor(k, '#e39a55', [-0.55, y, 0], 0.38, 0.062, 'x', 24);
    tor(k, '#c06f33', [-0.34, y, 0], 0.46, 0.045, 'x', 24);
    k.box(TEAL_D, [0.28, y + 0.69, 0], [0.44, 0.18, 0.46]);
    for (const s of [-1, 0, 1]) k.cyl(CREAM, [0.28, y + 0.78, s * 0.14], 0.04, 0.06, 0.17, 8);
  });
};
/** Goes round at the generator's end (about X). */
export const coupling = lazy(() =>
  kit((k) =>
    k.as('metal', () => {
      cylX(k, '#aab1b9', -0.82, 0, 0, 0.09, 0.09, 0.36, 12);
      cylX(k, RED, -0.78, 0, 0, 0.2, 0.2, 0.1, 14);
      for (let i = 0; i < 4; i++) k.box(BRASS, [-0.84, Math.cos(i * 1.571) * 0.14, Math.sin(i * 1.571) * 0.14], [0.04, 0.05, 0.05]);
      cylX(k, IRON_D, -0.62, 0, 0, 0.27, 0.27, 0.14, 16);
    }),
  ),
);

// ---------------------------------------------------------------- tank

export const TANK_GLASS = { x: 0.3, y: 0.62, h: 1.3, z: 0.86 };
const tank = (k: Kit): void => {
  k.as('metal', () => {
    k.cyl(COP, [0, 0.5, 0], 0.82, 0.82, 1.6, 24);
    k.add(new THREE.SphereGeometry(0.82, 24, 8, 0, 6.3, 0, 1.58).scale(1, 0.55, 1).translate(0, 2.1, 0), COP);
    k.add(new THREE.SphereGeometry(0.82, 24, 8, 0, 6.3, 1.57, 1.58).scale(1, 0.35, 1).translate(0, 0.5, 0), COP_D);
    for (const y of [0.56, 1.08, 1.6, 2.06]) k.ring(BRASS, [0, y, 0], 0.83, 0.035, 28);
    for (let i = 0; i < 4; i++) {
      const a = 0.8 + i * 1.571;
      k.bar(IRON, [Math.cos(a) * 0.66, T, Math.sin(a) * 0.66], [Math.cos(a) * 0.66, 0.6, Math.sin(a) * 0.66], 0.11);
    }
    k.cyl(BRASS, [0, 2.5, 0], 0.07, 0.1, 0.2, 10);
  });
};
/** Its glass (seen from the front however the tank is turned): the frame, and the steam in it, 1 high. */
export const tankGlass = lazy(() => ({
  frame: kit((k) => {
    k.as('metal', () => k.box(BRASS, [0, TANK_GLASS.y + TANK_GLASS.h / 2, -0.03], [0.26, TANK_GLASS.h + 0.12, 0.06]));
    k.box('#4b3a30', [0, TANK_GLASS.y + TANK_GLASS.h / 2, 0.005], [0.16, TANK_GLASS.h, 0.01]);
  }),
  level: kit((k) => k.as('glow', () => k.box('#ff9d3e', [0, 0.5, 0.015], [0.16, 1, 0.012]))),
}));

// ---------------------------------------------------------------- all of them

const MACHINE: Partial<Record<PartKind, (k: Kit) => void>> = { boiler: boiler('#b9483a', '#94352b'), engine, turbine, generator, tank };
const parts = new Map<string, Geoms>();
export function partGeoms(kind: PartKind, seed = 0): Geoms {
  const key = kind === 'plant' ? `plant${seed % 6}` : kind === 'boiler' ? `boiler${seed % 2}` : kind;
  let g = parts.get(key);
  if (!g) {
    const f = key === 'boiler1' ? boiler(TEAL, '#2f6a66') : MACHINE[kind];
    g = kind === 'sofa' ? pieceGeoms('sofa') : kind === 'plant' ? kit((k) => pot(k, 0, T, 0, 1.35, (seed % 6) + 1)) : kit(f ?? (() => {}));
    parts.set(key, g);
  }
  return g;
}

/** A pipe in its tile: the middle, and an arm to the tile's edge (towards +X). */
const joint = (color: string, y: number, r: number) => ({
  hub: kit((k) => k.as('metal', () => k.add(new THREE.SphereGeometry(r * 1.02, 10, 8).translate(0, y, 0), color))),
  arm: kit((k) =>
    k.as('metal', () => {
      cylX(k, color, 0.25, y, 0, r, r, 0.5, 10);
      tor(k, color === WAT ? CREAM : BRASS, [0.47, y, 0], r + 0.012, r * 0.24, 'x', 12);
    }),
  ),
});
export const PIPE = lazy(() => ({ steam: joint(COP, Y_STEAM, R_STEAM.steam), thick: joint('#b9693a', Y_STEAM, R_STEAM.thick), water: joint(WAT, Y_WATER, R_WATER) }));
/** The end of a pipe that leads nowhere (towards +X): shut with a red cap, so it is seen that it isn't joined. */
const shut = (color: string, y: number, r: number) =>
  kit((k) =>
    k.as('metal', () => {
      cylX(k, color, 0.09, y, 0, r, r, 0.18, 10);
      cylX(k, RED, 0.2, y, 0, r + 0.045, r + 0.045, 0.06, 14);
    }),
  );
export const CAP = lazy(() => ({ steam: shut(COP, Y_STEAM, R_STEAM.steam), thick: shut('#b9693a', Y_STEAM, R_STEAM.thick), water: shut(WAT, Y_WATER, R_WATER) }));
/** A slender post under a steam pipe. */
export const post = lazy(() =>
  kit((k) => {
    k.cyl(IRON, [0, T, 0], 0.035, 0.035, Y_STEAM - T - 0.1, 6);
    k.cyl(IRON, [0, T, 0], 0.1, 0.12, 0.05, 8);
  }),
);
/** A tile of the coal belt towards +X. */
export const conveyor = lazy(() =>
  kit((k) => {
    k.box('#2f3238', [0, Y_BELT - 0.03, 0], [1, 0.06, 0.52]);
    for (const s of [-1, 1]) {
      k.box(TEAL, [0, Y_BELT - 0.02, s * 0.3], [1, 0.16, 0.06]);
      k.bar(TEAL_D, [0, T, s * 0.3], [0, Y_BELT - 0.08, s * 0.3], 0.06);
    }
  }),
);
/**
 * A bend, a junction or an end of the coal belt: its middle, and for each side
 * (towards +X) either the way on, its rails joining the next tile's, or a rail
 * across it.
 */
export const conveyorHub = lazy(() =>
  kit((k) => {
    k.box('#2f3238', [0, Y_BELT - 0.03, 0], [0.56, 0.06, 0.56]);
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      k.box(TEAL, [x * 0.3, Y_BELT - 0.02, z * 0.3], [0.06, 0.16, 0.06]);
      k.bar(TEAL_D, [x * 0.3, T, z * 0.3], [x * 0.3, Y_BELT - 0.08, z * 0.3], 0.06);
    }
  }),
);
export const conveyorArm = lazy(() =>
  kit((k) => {
    k.box('#2f3238', [0.39, Y_BELT - 0.03, 0], [0.24, 0.06, 0.54]);
    for (const s of [-1, 1]) k.box(TEAL, [0.415, Y_BELT - 0.02, s * 0.3], [0.17, 0.16, 0.06]);
  }),
);
export const conveyorSide = lazy(() => kit((k) => k.box(TEAL, [0.3, Y_BELT - 0.02, 0], [0.06, 0.16, 0.54])));
export const lump = lazy(() => kit((k) => k.add(new THREE.IcosahedronGeometry(0.11, 0).scale(1.2, 0.8, 1), '#2f3036')));
export const spade = lazy(() =>
  kit((k) => {
    k.bar('#a5764a', [-0.35, -0.12, 0.1], [0.7, -0.4, 0.1], 0.04);
    k.as('metal', () => k.box('#aab3bb', [0.84, -0.44, 0.1], [0.3, 0.04, 0.22]));
  }),
);
