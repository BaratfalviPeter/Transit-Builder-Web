/**
 * models — what stands on and in the mine (modelKit, matte / metal / glow):
 * the yard above with the headframe, the coal store and the cottages; the
 * lift, carts, machines and people; the rest room, the crystal cave, an old
 * skeleton. All built once and shared.
 *
 * World units: see ground.ts. Movable things stand at their own origin.
 */

import * as THREE from 'three';
import { COATS, arm, body } from '../factory/pieces';
import { kit, pot } from '../factory/hall';
import { rnd, type Geoms, type Kit, type V3 } from '../render/modelKit';
import { C, gable, girder, gridWindow, mast, railing, tree } from '../render/modelParts';
import { BACK, X0, X1, ZB, mix, mod } from './ground';

const lazy = <T>(f: () => T): (() => T) => {
  let v: T | undefined;
  return () => (v ??= f());
};

/** Middle of the rails, along the galleries. */
export const RZ = -1.35;
/** The skip's and the cage's place in the shaft; the wheels' height. */
export const SK = -2.25;
export const CG = -3.75;
export const HEAD = 6.6;
const RED = '#b5402f';
const ROAD_Z = -2.6;
/** The coal store, and the belt from the headframe to it (small store / big one). */
export const SILO = -10.6;
export const BELT_A: V3 = [-4.5, 3.05, -3.5];
export const beltEnd = (big: boolean): V3 => (big ? [SILO + 0.4, 5.35, -4.4] : [SILO + 0.4, 2.95, -4.6]);
/**
 * The coal's way at the top: the skip is emptied into a tray (TIP) that takes it
 * out through the back of the tower into the hopper (HOPPER), and from there a
 * chute runs down behind the tower's legs into the belt's funnel (TIP_END).
 */
export const TIP: V3 = [SK, 5.08, -1.95];
export const HOPPER: V3 = [SK, 4.4, -3.5];
export const TIP_END: V3 = [-4.2, 3.68, -3.5];
export const LORRY_AT: V3 = [SILO + 1.35, 0.1, ROAD_Z];

// ---------------------------------------------------------------- the yard

/** Grass, road and trees, with a hole for the shaft. */
export const yard = lazy(() =>
  kit((k) => {
    const holes: Array<[number, number]> = [[-4.5, -1.5]];
    const onHole = (x: number, z: number, m = 0.3) => z > BACK - m && holes.some(([a, b]) => x > a - m && x < b + m);
    const xs = [X0, ...holes.flat(), X1];
    k.box('#8b9c50', [0, -0.03, (ZB + BACK) / 2 - 0.05], [X1 * 2 + 0.1, 0.22, BACK - ZB + 0.1]);
    for (let i = 0; i < xs.length; i += 2) {
      k.box('#8b9c50', [(xs[i] + xs[i + 1]) / 2, -0.03, BACK / 2 + 0.06], [xs[i + 1] - xs[i], 0.22, -BACK + 0.2]);
      // Turf hanging over the edge.
      for (let x = xs[i] + 0.15; x < xs[i + 1] - 0.1; x += 0.3) {
        const h = 0.12 + rnd(x * 7) * 0.22;
        k.box(rnd(x) > 0.5 ? '#7d9046' : '#8b9c50', [x, -0.1 - h / 2, 0.17], [0.31, h, 0.1]);
      }
    }
    // Stone kerb round the shafts.
    for (const [a, b] of holes) {
      for (const x of [a - 0.1, b + 0.1]) k.box('#cfc6b6', [x, 0.12, BACK / 2], [0.24, 0.26, -BACK + 0.36]);
      k.box('#cfc6b6', [(a + b) / 2, 0.12, BACK - 0.1], [b - a + 0.4, 0.26, 0.24]);
    }
    // Road, paths.
    k.box('#a99e8c', [-11.2, 0.085, ROAD_Z], [10.6, 0.03, 2.3]);
    for (let i = 0; i < 6; i++) k.box('#ece6da', [-15.9 + i * 1.8, 0.103, ROAD_Z + 0.95], [0.9, 0.008, 0.07]);
    k.box('#cbb78e', [4.4, 0.085, -3.4], [22, 0.03, 0.9]);
    for (let i = 0; i < 190; i++) {
      const x = X0 + 0.3 + rnd(i) * 32.4,
        z = ZB + 0.3 + rnd(i + 300) * 7.4;
      if (onHole(x, z) || (x < -5.7 && Math.abs(z - ROAD_Z) < 1.3) || Math.abs(z + 3.4) < 0.6) continue;
      k.add(new THREE.ConeGeometry(0.05, 0.18, 4).translate(x, 0.15, z), i % 3 ? '#6f8440' : '#a3b05c');
      if (i % 4 === 0) k.add(new THREE.IcosahedronGeometry(0.06, 0).translate(x + 0.12, 0.2, z), ['#f3c9d2', '#ffe08a', '#ffffff'][i % 3]);
    }
    (
      [
        [-15.4, -6.4, 3, 1],
        [-13.6, -6.9, 2.3, 0],
        [15.4, -6.3, 3.1, 1],
        [13.9, -6.9, 2.4, 1],
        [5.7, -6.7, 2.6, 0],
        [15.6, -1.1, 1.7, 0],
        [6.3, -1, 1.2, 0],
        [-0.2, -6.8, 2.2, 1],
      ] as const
    ).forEach(([x, z, h, p], i) => tree(k, x, 0.05, z, h, !!p, i + 3));
  }),
);

/** The engine house, the miners' cottages, the washing line. */
export const houses = lazy(() =>
  kit((k) => {
    // Engine house: brick, lit windows; the ropes run into it.
    gable(k, 2.9, 0.08, -5.7, [3.4, 1.9, 2.4], 1, { wall: '#a9583f', foot: '#84412f', roof: '#4d535c', rib: '#41464e' }, 0.18);
    for (const x of [1.85, 3.95]) gridWindow(k, [x, 1.1, -4.49], 0.8, 1, 'z+', x * 3, 3, 4);
    k.box(C.cream, [2.9, 0.75, -4.48], [0.72, 1.35, 0.05]);
    k.box('#2b5c5b', [2.9, 0.72, -4.45], [0.56, 1.24, 0.05]);
    k.cyl('#a9583f', [4.1, 2, -6.4], 0.24, 0.32, 2.7, 10);
    k.cyl('#efe6cf', [4.1, 4.6, -6.4], 0.29, 0.29, 0.16, 10);
    // Miners' cottages.
    const house = (x: number, z: number, wall: string, roof: string, s: number) =>
      k.at([x, 0.08, z], 0, () => {
        gable(k, 0, 0, 0, [2.1, 1.25, 1.7], 0.85, { wall, foot: '#cfc6b6', roof, rib: '#5a2a22' }, 0.18);
        k.box('#7a4a2e', [-0.55, 0.48, 0.87], [0.46, 0.92, 0.06]);
        k.box(C.cream, [-0.55, 0.97, 0.87], [0.6, 0.08, 0.1]);
        gridWindow(k, [0.42, 0.7, 0.86], 0.62, 0.55, 'z+', s, 3, 2, '#efe6cf');
        k.box('#7a4a2e', [0.42, 0.34, 0.95], [0.72, 0.12, 0.18]);
        for (let i = 0; i < 6; i++) k.add(new THREE.IcosahedronGeometry(0.07, 0).translate(0.14 + i * 0.115, 0.45, 0.97), ['#e8604c', '#ffd23c', '#f3c9d2'][i % 3]);
        k.box('#a9583f', [0.6, 1.95, -0.2], [0.3, 0.8, 0.3]);
        k.box(C.cream, [0.6, 2.36, -0.2], [0.38, 0.07, 0.38]);
      });
    house(8.6, -5.5, '#efe0bd', '#a9483a', 3);
    house(12, -5.6, '#cfe0d2', '#8c3f33', 8);
    // Washing line, fence, bench.
    for (const x of [9.3, 12.4]) k.bar('#8a5f3d', [x, 0, -1.7], [x, 1.35, -1.7], 0.08);
    k.bar('#efe6cf', [9.3, 1.28, -1.7], [12.4, 1.28, -1.7], 0.02);
    for (let i = 0; i < 6; i++)
      k.box(['#d9674a', '#fff8ea', '#4b8b86', '#efb83a', '#fff8ea', '#5b86a8'][i], [9.65 + i * 0.48, 1.0, -1.7], [0.34, 0.52, 0.03], [0, 0, (rnd(i) - 0.5) * 0.12]);
    for (let i = 0; i < 9; i++) {
      k.box('#efe6cf', [7 + i * 1.05, 0.35, -0.25], [0.09, 0.55, 0.06]);
      if (i < 8) for (const y of [0.26, 0.48]) k.box('#efe6cf', [7.52 + i * 1.05, y, -0.25], [1.05, 0.06, 0.04]);
    }
    {
      k.box(C.plankB, [14.3, 0.42, -2.3], [1.1, 0.06, 0.34]);
      for (const s of [-0.4, 0.4]) k.box(C.dark, [14.3 + s, 0.22, -2.3], [0.07, 0.36, 0.3]);
    }
  }),
);

/** The red tower over the shaft. */
export const headframe = lazy(() =>
  kit((k) => {
    // Headframe: a red lattice tower with two raking legs.
    mast(k, RED, [-3, 0.2, -1.4], 1.75, 1.15, HEAD - 0.6, 4, 0.17, 0.075);
    for (const z of [-0.5, -2.3]) k.bar(RED, [4.4 - 2.2, 0.1, z - 3.0], [-2, HEAD - 0.4, z], 0.18);
    for (let i = 1; i < 5; i++) {
      const u = i / 5;
      k.bar(RED, [mix(2.2, -2, u), mix(0.1, HEAD - 0.4, u), mix(-3.5, -0.5, u)], [mix(2.2, -2, u), mix(0.1, HEAD - 0.4, u), mix(-5.3, -2.3, u)], 0.09);
    }
    k.box('#efe6cf', [-3, HEAD - 0.42, -1.4], [3.1, 0.12, 2.9]);
    railing(
      k,
      [
        [-4.5, HEAD - 0.36, -2.8],
        [-4.5, HEAD - 0.36, 0],
        [-1.5, HEAD - 0.36, 0],
        [-1.5, HEAD - 0.36, -2.8],
      ],
      0.4,
    );
    for (const z of [-0.75, -2.05]) k.box(RED, [-3, HEAD + 0.2, z], [2.6, 0.16, 0.14]);
    gable(k, -3, HEAD + 1.45, -1.4, [3, 0.12, 2.1], 0.55, { wall: '#efe6cf', roof: '#4d535c', rib: '#41464e', trim: RED }, 0.15);
    // The skip is emptied into the tray; behind the tower the hopper, and its chute to the belt's funnel.
    const [hx, hy, hz] = HOPPER, [tx, ty, tz] = TIP;
    k.bar('#6b727c', TIP, [tx, hy + 0.3, hz + 0.3], 0.62, 0.05);
    for (const s of [-1, 1]) k.bar('#d9a23a', [tx + s * 0.32, ty + 0.1, tz], [tx + s * 0.32, hy + 0.4, hz + 0.3], 0.05, 0.24);
    // (The way through the lattice, framed.)
    for (const s of [-1, 1]) k.box(RED, [tx + s * 0.42, 4.95, -2.68], [0.09, 0.8, 0.12]);
    for (const y of [4.56, 5.34]) k.box(RED, [tx, y, -2.68], [0.93, 0.09, 0.12]);
    k.as('metal', () => {
      k.add(new THREE.CylinderGeometry(0.72, 0.4, 0.5, 4).rotateY(Math.PI / 4).translate(hx, hy, hz), '#d9a23a');
      k.box('#26282d', [hx, hy + 0.251, hz], [0.9, 0.01, 0.9]);
    });
    k.bar('#6b727c', [hx + 0.2, hy - 0.22, hz], TIP_END, 0.5, 0.05);
    for (const s of [-1, 1]) k.bar('#d9a23a', [hx + 0.2, hy - 0.14, hz + s * 0.26], [TIP_END[0], TIP_END[1] + 0.08, TIP_END[2] + s * 0.26], 0.05, 0.22);
    // Its stand, and the funnel's, clear of the tower.
    for (const [x, y] of [[hx + 0.42, hy], [hx - 0.42, hy], [-4.72, 3.3], [-4.0, 3.3]] as const) for (const s of [-1, 1]) k.bar(RED, [x, 0.1, hz + s * 0.52], [x, y, hz + s * 0.42], 0.09);
    for (const x of [hx, -4.36]) for (const s of [-1, 1]) for (const y of [1.2, 2.5]) k.bar(RED, [x - 0.42, y, hz + s * (0.52 - y * 0.024)], [x + 0.42, y + 0.7, hz + s * (0.52 - y * 0.024)], 0.05);
    for (const x of [-4.3, -1.7]) for (const z of [-0.5, -2.3]) k.box(RED, [x, HEAD + 0.6, z], [0.12, 1.9, 0.12]);
  }),
);

/** A closed spout from a wall (its face at `a`, towards +Z) to its mouth at `b`. */
const spout = (k: Kit, a: V3, b: V3, w: number): void => {
  k.box('#8c3126', [a[0], a[1], a[2] + 0.03], [w + 0.34, w + 0.3, 0.1]);
  k.as('metal', () => {
    k.bar('#7d828b', [a[0], a[1], a[2] - 0.12], b, w, w * 0.72);
    k.bar('#d9a23a', [mix(a[0], b[0], 0.88), mix(a[1], b[1], 0.88), mix(a[2], b[2], 0.88)], b, w + 0.08, w * 0.72 + 0.08);
  });
  const e = 0.012, d = Math.hypot(b[1] - a[1], b[2] - a[2]);
  k.bar('#26282d', b, [b[0], b[1] + ((b[1] - a[1]) / d) * e, b[2] + ((b[2] - a[2]) / d) * e], w - 0.06, w * 0.72 - 0.06);
};

export const bigStore = lazy(() =>
  kit((k) => {
    // Coal store on legs; the lorry stands under its chute.
    for (const a of [-1.45, 0, 1.45]) for (const b of [-6, -3.9]) k.box('#c9c2b4', [SILO + a, 1.2, b], [0.24, 2.3, 0.24]);
    k.box('#8c3126', [SILO, 2.42, -4.95], [3.4, 0.16, 2.6]);
    k.wall('#d9cfb8', SILO, 2.5, -4.95, [3.2, 2.3, 2.4]);
    for (let i = 0; i <= 14; i++) k.box('#c4b99f', [SILO - 1.6 + (i * 3.2) / 14, 3.65, -3.74], [0.05, 2.3, 0.03]);
    gable(k, SILO, 4.8, -4.95, [3.2, 0.7, 2.4], 0.75, { wall: '#d9cfb8', roof: '#4d535c', rib: '#41464e', trim: RED }, 0.16);
    k.box('#a9583f', [SILO, 3.4, -3.7], [1.5, 1.1, 0.06]);
    gridWindow(k, [SILO, 4.55, -3.72], 1.1, 0.5, 'z+', 3, 4, 2);
    // The spout: out of a frame in the wall, down over the lorry.
    spout(k, [SILO, 3, -3.7], [SILO, 2.12, -2.86], 0.62);
    // Belt bridge.
    const a = new THREE.Vector3(...BELT_A),
      b = new THREE.Vector3(...beltEnd(true));
    girder(k, '#7d828b', [a.x, a.y - 0.25, a.z], [b.x, b.y - 0.25, b.z], 0.26, 9, 0.07, 0.04);
    k.bar('#4a4a50', BELT_A, beltEnd(true), 0.5, 0.06);
    for (const s of [-1, 1]) k.bar('#efe6cf', [a.x, a.y + 0.05, a.z + s * 0.29], [b.x, b.y + 0.05, b.z + s * 0.29], 0.07, 0.14);
    k.bar(RED, [-7, 0, -3.9], [-7, 3.8, -3.9], 0.13);
    k.bar(RED, [-7.7, 0, -4.1], [-7, 3.8, -3.9], 0.1);
    k.as('metal', () => k.add(new THREE.CylinderGeometry(0.6, 0.3, 0.55, 4).rotateY(Math.PI / 4).translate(-4.36, 3.36, -3.5), '#d9a23a'));
  }),
);

/** To begin with. */
export const smallStore = lazy(() =>
  kit((k) => {
    // Early: just a wooden chute and a heap.
    gable(k, SILO, 1.7, -4.95, [2.4, 1.1, 1.7], 0.6, { wall: '#a5764a', roof: '#66707a', rib: '#565f69' }, 0.14);
    for (const a of [-1, 1]) for (const b of [-5.6, -4.3]) k.box('#6d4a33', [SILO + a, 0.85, b], [0.18, 1.7, 0.18]);
    spout(k, [SILO, 2.3, -4.1], [SILO, 1.72, -2.98], 0.5);
    const a: V3 = BELT_A,
      b = beltEnd(false);
    k.bar('#6d4a33', a, b, 0.5, 0.08);
    for (const s of [-1, 1]) k.bar('#a5764a', [a[0], a[1] + 0.05, a[2] + s * 0.29], [b[0], b[1] + 0.05, b[2] + s * 0.29], 0.07, 0.14);
    k.bar('#6d4a33', [-7, 0, -3.95], [-7, 2.9, -3.95], 0.13);
    k.as('metal', () => k.add(new THREE.CylinderGeometry(0.6, 0.3, 0.55, 4).rotateY(Math.PI / 4).translate(-4.36, 3.36, -3.5), '#d9a23a'));
  }),
);

export const wheel = lazy(() =>
  kit((k) => {
    k.as('metal', () => {
      k.add(new THREE.TorusGeometry(0.62, 0.075, 6, 24), '#2f333a');
      for (let i = 0; i < 6; i++) k.box('#efe6cf', [0, 0, 0], [1.2, 0.06, 0.05], [0, 0, (i * Math.PI) / 6]);
      k.add(new THREE.CylinderGeometry(0.12, 0.12, 0.3, 10).rotateX(Math.PI / 2), '#efb83a');
    });
  }),
);

/** Its nose towards −X. */
export const lorry = lazy(() =>
  kit((k) =>
    k.at([0, 0, 0], -Math.PI / 2, () => {
      k.box('#4a4a50', [0, 0.36, 1.9], [1.2, 0.14, 3.9]);
      k.plate(
        '#d9674a',
        [
          [-0.72, 0],
          [0.72, 0],
          [0.86, 0.75],
          [-0.86, 0.75],
        ],
        2.6,
        [0, 0.46, 1.32],
      );
      k.box('#2b2c31', [0, 1.215, 1.32], [1.56, 0.02, 2.45]);
      for (const s of [-1, 1]) {
        for (let i = 0; i < 5; i++) k.bar('#b34a34', [s * 0.74, 0.48, 0.1 + i * 0.6], [s * 0.88, 1.2, 0.1 + i * 0.6], 0.07);
        k.box('#efe6cf', [s * 0.87, 1.22, 1.32], [0.08, 0.07, 2.66]);
      }
      k.wall('#efe6cf', 0, 0.42, 3.4, [1.5, 1.05, 1.05], 0.85);
      k.box('#d9674a', [0, 1.5, 3.36], [1.4, 0.1, 0.95]);
      k.box('#d9674a', [0, 0.62, 3.4], [1.54, 0.16, 1.08]);
      k.box('#2f4a55', [0, 1.13, 3.93], [1.3, 0.42, 0.03]);
      for (const s of [-1, 1]) {
        k.box('#2f4a55', [s * 0.755, 1.13, 3.5], [0.02, 0.38, 0.6]);
        k.as('glow', () => k.box('#fff0bd', [s * 0.5, 0.62, 3.95], [0.2, 0.12, 0.02]));
        for (const z of [0.6, 1.15, 3.35]) {
          k.add(new THREE.CylinderGeometry(0.31, 0.31, 0.24, 16).rotateZ(Math.PI / 2).translate(s * 0.62, 0.31, z), '#2f333a');
          k.add(new THREE.CylinderGeometry(0.15, 0.15, 0.26, 10).rotateZ(Math.PI / 2).translate(s * 0.63, 0.31, z), '#efe6cf');
        }
      }
    }),
  ),
);

export const lorryCoal = lazy(() =>
  kit((k) => {
    for (let i = 0; i < 70; i++) {
      const u = rnd(i) - 0.5,
        v = rnd(i * 3) - 0.5;
      k.add(
        new THREE.IcosahedronGeometry(0.15 + rnd(i * 7) * 0.06, 0).rotateY(i).translate(-1.32 + u * 2.3, 0.05 + 0.42 * (1 - (u * 2) ** 2) * (1 - (v * 2) ** 2), v * 1.35),
        i % 3 ? '#2b2c31' : '#3d3e46',
      );
    }
  }),
);

// ---------------------------------------------------------------- the lift

export const skip = lazy(() =>
  kit((k) => {
    k.as('metal', () => {
      k.wall('#d9a23a', 0, 0, 0, [0.95, 0.85, 1], 0.8);
      k.box('#2f333a', [0, 0.86, 0], [0.8, 0.02, 0.86]);
      for (const y of [0.18, 0.62]) k.box('#b9832a', [0, y, 0], [1, 0.07, 1.05]);
    });
    for (const s of [-1, 1]) k.box('#7d828b', [s * 0.5, 0.85, 0], [0.06, 1.7, 0.12]);
    k.box('#7d828b', [0, 1.7, 0], [1.08, 0.1, 0.14]);
  }),
);

export const skipCoal = lazy(() =>
  kit((k) => {
    for (let i = 0; i < 22; i++)
      k.add(new THREE.IcosahedronGeometry(0.16, 0).rotateX(i).translate((rnd(i) - 0.5) * 0.66, 0.86 + rnd(i * 5) * 0.12, (rnd(i * 3) - 0.5) * 0.7), i % 3 ? '#2b2c31' : '#3d3e46');
  }),
);

export const cage = lazy(() =>
  kit((k) => {
    k.box('#4b8b86', [0, 0.04, 0], [1.05, 0.08, 1.2]);
    k.box('#2b5c5b', [0, 1.45, 0], [1.1, 0.1, 1.25]);
    for (const s of [-1, 1]) for (const z of [-0.55, 0.55]) k.box('#4b8b86', [s * 0.48, 0.74, z], [0.07, 1.4, 0.07]);
    for (const y of [0.35, 0.62]) k.box('#efc04a', [0, y, -0.55], [0.95, 0.04, 0.04]);
    k.as('glow', () => k.add(new THREE.SphereGeometry(0.06, 8, 6).translate(0, 1.35, 0), '#ffe7ad'));
  }),
);

// ---------------------------------------------------------------- carts, machines

export const CARTS = ['#4b8b86', '#c9694f', '#5b86a8', '#7c9a5b'];
export const cart = (c: string) =>
  kit((k) => {
    k.plate(
      c,
      [
        [-0.36, 0.2],
        [0.36, 0.2],
        [0.46, 0.68],
        [-0.46, 0.68],
      ],
      0.62,
      [0, 0, 0],
    );
    k.box('#2b2c31', [0, 0.675, 0], [0.8, 0.02, 0.54]);
    for (const s of [-1, 1]) {
      k.box('#efe6cf', [0, 0.68, s * 0.31], [0.96, 0.05, 0.05]);
      for (const x of [-0.22, 0.22]) k.add(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 12).rotateX(Math.PI / 2).translate(x, 0.11, s * 0.24), '#2f333a');
    }
    k.box('#4a4a50', [0, 0.18, 0], [0.8, 0.06, 0.4]);
  });

export const cartCoal = lazy(() =>
  kit((k) => {
    for (let i = 0; i < 20; i++) {
      const u = rnd(i * 2) - 0.5;
      k.add(
        new THREE.IcosahedronGeometry(0.11 + rnd(i) * 0.04, 0).rotateY(i).translate(u * 0.66, 0.7 + (0.5 - Math.abs(u)) * 0.2, (rnd(i * 5) - 0.5) * 0.42),
        i % 3 ? '#2b2c31' : '#40414a',
      );
    }
  }),
);

/** The bin by the shaft the carts are tipped into: [from the shaft's edge, its length]. */
export const BIN: readonly [number, number] = [0.1, 0.75];
export const bin = lazy(() =>
  kit((k) => {
    const [a, n] = BIN, m = a + n / 2;
    // (Wider towards the front: the belt of the carts behind ends there.)
    k.box('#2b2c31', [m, 0.05, 0.25], [n, 0.06, 1.3]);
    for (const z of [-0.4, 0.9]) {
      k.box('#6b727c', [m, 0.17, z], [n, 0.28, 0.05]);
      k.box('#efc04a', [m, 0.32, z], [n + 0.06, 0.04, 0.08]);
    }
    for (const x of [a, a + n]) {
      k.box('#6b727c', [x, 0.17, 0.25], [0.05, 0.28, 1.3]);
      k.box('#efc04a', [x, 0.32, 0.25], [0.08, 0.04, 1.36]);
    }
  }),
);
export const binCoal = lazy(() =>
  kit((k) => {
    for (let i = 0; i < 40; i++)
      k.add(new THREE.IcosahedronGeometry(0.12, 0).rotateX(i).translate(BIN[0] + 0.12 + rnd(i) * (BIN[1] - 0.24), 0.2 + rnd(i * 5) * 0.12, 0.25 + (rnd(i * 3) - 0.5) * 1.05), i % 3 ? '#2b2c31' : '#3d3e46');
  }),
);
/** The belt beside the carts that can't get to the bin (1 long: it is stretched). `BELT_Z`: before the rails. */
export const BELT_Z = 0.7;
export const cartBelt = lazy(() =>
  kit((k) => {
    k.box('#2b2c31', [0.5, 0.36, BELT_Z], [1, 0.04, 0.32]);
    for (const s of [-1, 1]) k.box('#efc04a', [0.5, 0.39, BELT_Z + s * 0.18], [1, 0.1, 0.04]);
    for (const x of [0.12, 0.5, 0.88]) k.box('#6b727c', [x, 0.17, BELT_Z], [0.03, 0.34, 0.26]);
  }),
);
/** Slides out of a bin to the skip: 1 long towards -X, sloping (it is stretched to its length). */
export const chute = lazy(() =>
  kit((k) => {
    k.bar('#6b727c', [0, 0.2, 0], [-1, -0.02, 0], 0.4, 0.03);
    for (const s of [-1, 1]) k.bar('#efc04a', [0, 0.25, s * 0.2], [-1, 0.03, s * 0.2], 0.04, 0.12);
  }),
);

export const engine = lazy(() =>
  kit((k) => {
    k.wall('#efb83a', 0, 0.16, 0, [1, 0.5, 0.6], 0.85);
    k.wall('#efb83a', 0.28, 0.66, 0, [0.4, 0.12, 0.6]);
    for (const s of [-1, 1]) k.box('#efe6cf', [0, 0.67, s * 0.28], [1, 0.05, 0.05]);
    for (let i = 0; i < 4; i++) k.box(i % 2 ? '#2f333a' : '#efb83a', [-0.51, 0.28, -0.22 + i * 0.15], [0.02, 0.14, 0.15]);
    k.box('#2f333a', [0, 0.16, 0], [1.1, 0.07, 0.5]);
    for (const s of [-1, 1]) for (const x of [-0.28, 0.28]) k.add(new THREE.CylinderGeometry(0.13, 0.13, 0.06, 12).rotateX(Math.PI / 2).translate(x, 0.13, s * 0.24), '#2f333a');
    k.as('glow', () => k.add(new THREE.SphereGeometry(0.08, 9, 7).translate(-0.5, 0.52, 0), '#fff0bd'));
  }),
);

/** The cutting machine, its head towards +X; its boom turns at BOOM_AT, the drum at the boom's end. */
export const cutter = lazy(() =>
  kit((k) => {
    for (const s of [-1, 1]) {
      k.box('#33363c', [0, 0.24, s * 0.5], [2, 0.4, 0.3]);
      for (let i = 0; i < 5; i++) k.add(new THREE.CylinderGeometry(0.15, 0.15, 0.32, 10).rotateX(Math.PI / 2).translate(-0.76 + i * 0.38, 0.24, s * 0.5), '#6b727c');
    }
    k.wall('#e07a35', -0.1, 0.4, 0, [1.7, 0.5, 0.95], 0.8);
    k.box('#efe6cf', [-0.1, 0.92, 0], [1.76, 0.06, 1]);
    k.wall('#e07a35', -0.5, 0.95, 0.12, [0.7, 0.42, 0.6], 0.9);
    k.box('#2f4a55', [-0.13, 1.18, 0.12], [0.03, 0.28, 0.46]);
    for (let i = 0; i < 5; i++) k.box(i % 2 ? '#2f333a' : '#efb83a', [-0.72 + i * 0.3, 0.62, 0.485], [0.3, 0.16, 0.02], [0, 0, 0]);
    k.box('#7d828b', [1.05, 0.12, 0], [0.5, 0.1, 1.2], [0, 0, -0.2]);
  }),
);

/** Its belt on the floor to the bin: where it slopes up over the bin's rim, and the flat part (1 long: it is stretched). */
export const FLOOR_BELT = { x: 1.55, y: 0.17, top: 0.47 };
export const floorBeltEnd = lazy(() =>
  kit((k) => {
    const { x, y, top } = FLOOR_BELT, from = BIN[0] + BIN[1] - 0.14;
    k.bar('#2f333a', [from, top, 0], [x, y, 0], 0.5, 0.05);
    for (const s of [-1, 1]) k.bar('#4b8b86', [from, top + 0.02, s * 0.29], [x, y + 0.02, s * 0.29], 0.07, 0.15);
    for (const s of [-1, 1]) k.box('#2b5c5b', [from + 0.2, 0.17, s * 0.27], [0.07, 0.34, 0.07]);
    k.as('metal', () => k.add(new THREE.CylinderGeometry(0.07, 0.07, 0.62, 10).rotateX(Math.PI / 2).translate(from, top - 0.03, 0), '#8d939b'));
  }),
);
export const floorBelt = lazy(() =>
  kit((k) => {
    const { y } = FLOOR_BELT;
    k.box('#2f333a', [0.5, y, 0], [1, 0.05, 0.5]);
    for (const s of [-1, 1]) {
      k.box('#4b8b86', [0.5, y, s * 0.29], [1, 0.17, 0.07]);
      k.box('#efe6cf', [0.5, y + 0.09, s * 0.29], [1, 0.02, 0.08]);
    }
  }),
);

export const boom = lazy(() =>
  kit((k) => {
    k.bar('#7d828b', [0, 0, 0], [1.05, 0, 0], 0.26, 0.26);
    k.bar('#b9bfc6', [0, -0.22, 0], [0.8, -0.1, 0], 0.09);
  }),
);

export const drum = lazy(() =>
  kit((k) => {
    k.as('metal', () => {
      k.add(new THREE.CylinderGeometry(0.3, 0.3, 0.95, 12).rotateX(Math.PI / 2), '#55595f');
      for (let i = 0; i < 40; i++) {
        const a = i * 0.8,
          z = -0.44 + (i / 39) * 0.88;
        k.add(new THREE.ConeGeometry(0.05, 0.16, 5).translate(0, 0.36, 0).rotateZ(a).translate(0, 0, z), i % 2 ? '#e6eaee' : '#efb83a');
      }
    });
  }),
);

export const BOOM_AT: V3 = [0.6, 0.72, 0];
export const DRUM_AT: V3 = [1.15, 0, 0];

/** A fan standing at the mouth of a gallery (its wheel apart). */
export const fanBox = lazy(() =>
  kit((k) => {
    k.add(new THREE.CylinderGeometry(0.34, 0.34, 0.5, 18, 1, true).rotateZ(Math.PI / 2), '#d9a23a');
    k.add(new THREE.CylinderGeometry(0.3, 0.3, 0.46, 18).rotateZ(Math.PI / 2), '#33363c');
    for (const s of [-0.25, 0.25]) k.add(new THREE.TorusGeometry(0.34, 0.035, 6, 18).rotateY(Math.PI / 2).translate(s, 0, 0), '#b9832a');
    for (const s of [-0.18, 0.18]) k.box('#4a4a50', [s, 0.36, 0], [0.06, 0.2, 0.06]);
  }),
);
export const fanWheel = lazy(() =>
  kit((k) => {
    for (let i = 0; i < 5; i++)
      k.add(
        new THREE.BoxGeometry(0.02, 0.24, 0.11)
          .rotateY(0.5)
          .translate(0, 0.15, 0)
          .rotateX(i * 1.257),
        '#efe6cf',
      );
    k.add(new THREE.SphereGeometry(0.06, 8, 6), '#efb83a');
  }),
);
/** A pump on the shaft's back wall. */
export const pump = lazy(() =>
  kit((k) => {
    k.wall('#4b8b86', 0, 0, 0, [0.62, 0.42, 0.42], 0.8);
    k.add(new THREE.CylinderGeometry(0.17, 0.17, 0.34, 12).rotateZ(Math.PI / 2).translate(0.12, 0.52, 0), '#2b5c5b');
    k.as('metal', () => {
      k.add(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 8).rotateZ(Math.PI / 2).translate(-0.2, 0.52, 0), '#cfd4da');
      k.ring('#cfd4da', [-0.24, 0.3, 0.22], 0.08, 0.018, 10);
    });
    k.box('#efc04a', [0, 0.05, 0.22], [0.6, 0.08, 0.02]);
  }),
);
/** Its pipe up to the grass, `h` high. */
export const riser = (h: number) =>
  kit((k) => {
    k.add(new THREE.CylinderGeometry(0.075, 0.075, h, 10).translate(0, h / 2, 0), '#4b8b86');
    for (let y = 0.8; y < h; y += 2.2) k.add(new THREE.CylinderGeometry(0.105, 0.105, 0.09, 10).translate(0, y, 0), '#2b5c5b');
  });

// ---------------------------------------------------------------- the galleries' fittings

const sleepers = (k: Kit, x0: number, x1: number, y: number) => {
  for (let x = x0 + 0.15; x < x1; x += 0.36) k.box('#6d4a33', [x, y + 0.03, RZ], [0.13, 0.05, 0.72]);
  for (const s of [-0.24, 0.24]) k.box('#b9bfc6', [(x0 + x1) / 2, y + 0.075, RZ + s], [x1 - x0, 0.05, 0.05]);
};
/** A timber frame at x, holding up the roof `h` above the floor. */
export const prop = (k: Kit, x: number, y: number, h = 1.5) => {
  for (const z of [-0.12, BACK + 0.22]) k.box(z < -1 ? '#8a5f3d' : '#a87446', [x, y + (h - 0.16) / 2, z], [0.16, h - 0.16, 0.16]);
  k.box('#a87446', [x, y + h - 0.1, BACK / 2 + 0.03], [0.2, 0.16, -BACK + 0.16]);
  for (const z of [0.0, BACK + 0.24]) k.bar('#8a5f3d', [x, y + h - 0.48, z < -1 ? z + 0.08 : z - 0.2], [x, y + h - 0.16, z < -1 ? z + 0.42 : z - 0.52], 0.09);
};
export const rails = sleepers;
export const hangLamp = (k: Kit, x: number, y: number, z = -1.9) => {
  k.bar('#2f333a', [x, y, z], [x, y + 0.3, z], 0.025);
  k.cyl('#2b5c5b', [x, y, z], 0.05, 0.17, 0.1, 12);
  k.as('glow', () => k.add(new THREE.SphereGeometry(0.085, 10, 8).translate(x, y - 0.01, z), '#ffe7ad'));
};
/** The yellow air pipe along a gallery's roof. */
export const airPipe = (k: Kit, a: number, b: number, y: number) => {
  const z = BACK + 0.4;
  k.add(new THREE.CylinderGeometry(0.12, 0.12, b - a, 10).rotateZ(Math.PI / 2).translate((a + b) / 2, y, z), '#d9a23a');
  for (let x = a + 0.4; x < b; x += 1.1) k.add(new THREE.CylinderGeometry(0.145, 0.145, 0.07, 10).rotateZ(Math.PI / 2).translate(x, y, z), '#b9832a');
};
export const crateAt = (k: Kit, x: number, y: number) => {
  k.box('#a8794a', [x, y + 0.2, BACK + 0.55], [0.42, 0.4, 0.42], [0, 0.2, 0]);
  for (const v of [0.05, 0.35]) k.box('#7d5634', [x, y + v, BACK + 0.55], [0.45, 0.06, 0.45], [0, 0.2, 0]);
};
/** Stones and roots in the cut face; `clear`: is the rock whole there. */
export const stone = (k: Kit, x: number, y: number, z: number, i: number, c: string) =>
  k.add(
    new THREE.IcosahedronGeometry(0.1 + rnd(i) * 0.14, 0)
      .scale(1.3, 0.8, 0.6)
      .rotateZ(rnd(i) * 3)
      .translate(x, y, z),
    c,
  );
export const root = (k: Kit, x: number, i: number) => {
  let a: V3 = [x, -0.2, 0.12];
  for (let j = 0; j < 2 + (i % 2); j++) {
    const b: V3 = [a[0] + (rnd(i * 5 + j) - 0.5) * 0.5, a[1] - 0.22 - rnd(i + j) * 0.18, 0.14];
    k.bar('#5d3f2c', a, b, 0.05 - j * 0.012);
    a = b;
  }
};
export const ammonite = (k: Kit, x: number, y: number, r: number) => {
  for (let i = 0; i < 16; i++) {
    const a = i * 0.62,
      q = r * (1 - i / 18);
    k.add(new THREE.IcosahedronGeometry(q * 0.3, 0).translate(x + Math.cos(a) * q, y + Math.sin(a) * q, 0.12), i % 2 ? '#e8cfa6' : '#d6b684');
  }
};

/** Somebody very old, about 4.5 long. */
export const skeleton = (k: Kit) => {
  const bone = '#f3e7cc';
  for (let i = 0; i < 13; i++) {
    const u = i / 12,
      x = -2 + u * 3.6,
      y = Math.sin(u * 2.6 + 0.2) * 0.34;
    k.add(new THREE.IcosahedronGeometry(0.1 * (0.45 + Math.sin(u * 2.6) * 0.75), 0).translate(x, y, 0), bone);
    if (i > 4 && i < 11)
      k.pipe(
        bone,
        [
          [x, y, 0],
          [x + 0.1, y - 0.28, 0.1],
          [x - 0.04, y - 0.52, 0.04],
        ],
        0.03,
        0.1,
        5,
      );
  }
  k.bar(bone, [1.55, 0.2, 0], [1.95, 0.55, 0], 0.09);
  k.add(new THREE.IcosahedronGeometry(0.27, 1).scale(1.35, 0.8, 0.5).translate(2.25, 0.62, 0.02), bone);
  k.box(bone, [2.45, 0.4, 0.02], [0.42, 0.07, 0.1], [0, 0, -0.15]);
  k.add(new THREE.SphereGeometry(0.07, 8, 6).translate(2.28, 0.68, 0.14), '#5d4438');
  for (const [x, d] of [
    [-0.45, -0.1],
    [-0.2, 0.15],
    [0.85, -0.05],
    [1.05, 0.2],
  ]) {
    k.bar(bone, [x, 0.12, 0.02], [x + d, -0.38, 0.05], 0.075);
    k.bar(bone, [x + d, -0.38, 0.05], [x + d * 0.3, -0.78, 0.03], 0.06);
    k.box(bone, [x + d * 0.3 + 0.08, -0.8, 0.03], [0.24, 0.06, 0.08]);
  }
};

/** The hook of the canary's cage. */
export const BIRD: V3 = [-10.95, -1.35, -0.8];
export const restRoom = lazy(() =>
  kit((k) => {
    const y = -3,
      z = BACK;
    for (let i = 0; i < 9; i++) k.box(i % 2 ? '#c99a68' : '#bd8b5a', [-14.65 + i * 0.47, y + 0.03, z / 2 - 0.05], [0.45, 0.06, 2.1]);
    // Bunk.
    for (const [h, c] of [
      [0.35, '#d9674a'],
      [1.1, '#4b8b86'],
    ] as const) {
      k.box('#8a5a38', [-14, y + h, z + 0.62], [1.5, 0.08, 0.72]);
      k.box('#efe6cf', [-14, y + h + 0.09, z + 0.62], [1.42, 0.1, 0.64]);
      k.box(c, [-13.78, y + h + 0.13, z + 0.63], [0.98, 0.1, 0.68]);
      k.box('#fff8ea', [-14.52, y + h + 0.17, z + 0.62], [0.3, 0.1, 0.42]);
    }
    for (const a of [-14.75, -13.25]) for (const b of [0.28, 0.98]) k.box('#8a5a38', [a, y + 0.75, z + b], [0.08, 1.5, 0.08]);
    // Table, mugs, stools; stove with its pipe; rug.
    k.box('#c2524a', [-12.4, y + 0.068, -0.85], [1.5, 0.015, 1.1]);
    k.box('#efe6cf', [-12.4, y + 0.072, -0.85], [1.3, 0.015, 0.9]);
    k.box('#c2524a', [-12.4, y + 0.076, -0.85], [1.1, 0.015, 0.7]);
    k.cyl('#a5764a', [-12.4, y + 0.44, -0.95], 0.42, 0.42, 0.06, 14);
    k.cyl('#7a4a2e', [-12.4, y + 0.06, -0.95], 0.07, 0.12, 0.4, 8);
    for (const [a, b, c] of [
      [-12.55, -0.85, '#d9674a'],
      [-12.25, -1.05, '#4b8b86'],
    ] as const)
      k.cyl(c, [a, y + 0.5, b], 0.055, 0.05, 0.1, 9);
    k.as('metal', () => {
      k.wall('#3d4047', -11.35, y + 0.12, z + 0.6, [0.5, 0.55, 0.45]);
      k.cyl('#3d4047', [-11.35, y + 0.65, z + 0.55], 0.08, 0.08, 1.1, 10);
      k.box('#55595f', [-11.35, y + 0.69, z + 0.6], [0.58, 0.05, 0.52]);
    });
    k.as('glow', () => k.box('#ff9d3c', [-11.35, y + 0.36, z + 0.83], [0.28, 0.2, 0.02]));
    // Shelf, picture, plant.
    k.box('#8a5a38', [-12.5, y + 1.15, z + 0.3], [1, 0.05, 0.24]);
    pot(k, -12.8, y + 1.18, z + 0.32, 0.6, 4);
    for (let i = 0; i < 4; i++) k.box(['#d9674a', '#efb83a', '#4b8b86', '#5b86a8'][i], [-12.45 + i * 0.08, y + 1.29, z + 0.3], [0.06, 0.22, 0.15]);
    // The stand the canary's cage hangs on.
    const [bx, by, bz] = BIRD;
    k.box('#7a4a2e', [bx, y + 0.05, bz - 0.42], [0.46, 0.08, 0.34]);
    k.bar('#8a5a38', [bx, y, bz - 0.42], [bx, by + 0.2, bz - 0.42], 0.09);
    k.bar('#8a5a38', [bx, by + 0.1, bz - 0.46], [bx, by + 0.1, bz + 0.12], 0.08);
    k.bar('#7a4a2e', [bx, by - 0.24, bz - 0.4], [bx, by + 0.08, bz - 0.1], 0.06);
    k.ring('#3a332e', [bx, by + 0.03, bz], 0.045, 0.014, 10);
    // String of lights.
    let a: V3 = [-14.8, y + 1.75, -0.35];
    for (let i = 1; i <= 14; i++) {
      const u = i / 14,
        b: V3 = [-14.8 + u * 3.9, y + 1.75 - Math.sin(mod(u * 2, 1.0001) * Math.PI) * 0.16, -0.35];
      k.bar('#3a332e', a, b, 0.016);
      k.as('glow', () => k.add(new THREE.IcosahedronGeometry(0.045, 1).translate(b[0], b[1] - 0.05, b[2]), i % 2 ? '#ffd98a' : '#ffb877'));
      a = b;
    }
  }),
);

/** The canary's cage, hanging from the origin (the hook of its stand). */
export const birdCage = lazy(() =>
  kit((k) => k.at([0, -0.7, 0], 0, () => {
    k.ring('#d9a23a', [0, 0, 0], 0.17, 0.014, 14);
    k.ring('#d9a23a', [0, 0.28, 0], 0.15, 0.012, 14);
    for (let i = 0; i < 9; i++) {
      const a = i * 0.7;
      k.bar('#d9a23a', [Math.cos(a) * 0.17, 0, Math.sin(a) * 0.17], [Math.cos(a) * 0.13, 0.32, Math.sin(a) * 0.13], 0.012);
    }
    k.cyl('#d9a23a', [0, 0.32, 0], 0.02, 0.14, 0.08, 9);
    k.bar('#3a332e', [0, 0.4, 0], [0, 0.7, 0], 0.014);
    k.cyl('#b9832a', [0, -0.02, 0], 0.175, 0.175, 0.025, 14);
    // The canary sits on its perch.
    k.bar('#8a5a38', [0, 0.085, -0.15], [0, 0.085, 0.15], 0.018);
    for (const z of [-1, 1]) k.bar('#e8762c', [0.005, 0.085, z * 0.022], [0.005, 0.125, z * 0.022], 0.01);
    k.add(new THREE.SphereGeometry(0.052, 12, 9).scale(1.25, 1, 0.95).rotateZ(0.45).translate(0, 0.155, 0), '#ffd23c');
    k.bar('#e0a82a', [-0.05, 0.135, 0], [-0.125, 0.085, 0], 0.035, 0.014);
    for (const z of [-1, 1]) k.add(new THREE.SphereGeometry(0.036, 9, 7).scale(1.4, 0.85, 0.35).rotateZ(0.55).translate(-0.012, 0.155, z * 0.047), '#e9b52c');
    k.add(new THREE.SphereGeometry(0.037, 11, 8).translate(0.045, 0.216, 0), '#ffdb57');
    for (const z of [-1, 1]) k.add(new THREE.SphereGeometry(0.008, 7, 5).translate(0.063, 0.226, z * 0.03), '#23252b');
    k.add(new THREE.ConeGeometry(0.013, 0.035, 6).rotateZ(-Math.PI / 2).translate(0.092, 0.213, 0), '#e8762c');
  })),
);

/** Crystals, mushrooms and dripstones for a cave from x0 to x1 (its floor at y, `h` high). */
export function crystals(k: Kit, x0: number, x1: number, y: number, h: number, seed: number): void {
  const crystal = (x: number, y: number, z: number, h: number, c: string, lean: number, lean2 = 0) =>
      k.add(
        new THREE.CylinderGeometry(h * 0.17, h * 0.2, h, 6)
          .translate(0, h / 2, 0)
          .rotateZ(lean)
          .rotateX(lean2)
          .translate(x, y, z),
        c,
      ),
    tip = (x: number, y: number, z: number, h: number, c: string, lean: number, lean2 = 0) =>
      k.add(
        new THREE.ConeGeometry(h * 0.17, h * 0.3, 6)
          .translate(0, h * 1.15, 0)
          .rotateZ(lean)
          .rotateX(lean2)
          .translate(x, y, z),
        c,
      );
  const bunch = (x: number, y: number, z: number, s: number, cs: string[], seed: number) => {
    for (let i = 0; i < 6; i++) {
      const h = s * (0.45 + rnd(seed + i) * 0.75),
        l = (i - 2.5) * -0.24,
        m = (rnd(seed + i * 3) - 0.3) * 0.5,
        c = cs[i % cs.length];
      k.as(i % 3 === 0 ? 'glow' : 'metal', () => {
        crystal(x + (i - 2.5) * 0.11 * s, y, z, h, c, l, m);
        tip(x + (i - 2.5) * 0.11 * s, y, z, h, c, l, m);
      });
    }
  };
  const VIOLET = ['#b9a4ff', '#8f7bf0', '#7464d8'],
    TEAL = ['#8ff5e6', '#4fc9c0', '#38a3a8'],
    w = x1 - x0;
  for (let i = 0; i < Math.round(w * 1.1); i++)
    bunch(x0 + 0.5 + rnd(seed + i * 3) * (w - 1), y, i % 3 ? -1.7 - rnd(i + seed) * 0.45 : -0.6, 0.6 + rnd(seed + i) * 0.7, i % 2 ? TEAL : VIOLET, seed + i * 7);
  dripstones(k, x0, x1, y + h, seed, '#8f7bf0');
  for (let i = 0; i < w * 1.6; i++) {
    const x = x0 + 0.3 + rnd(seed + i * 11) * (w - 0.6),
      z = -0.3 - rnd(i) * 0.7,
      s = 0.16 + rnd(i * 2) * 0.24;
    k.cyl('#efe6cf', [x, y, z], 0.025, 0.04, s, 6);
    k.as('glow', () => k.add(new THREE.SphereGeometry(0.1 + rnd(i) * 0.05, 9, 5, 0, 6.3, 0, 1.6).translate(x, y + s - 0.02, z), i % 2 ? '#7ef0d8' : '#ffb0d8'));
  }
}
export function dripstones(k: Kit, x0: number, x1: number, top: number, seed: number, tint: string): void {
  for (let x = x0 + 0.7, i = 0; x < x1 - 0.6; x += 0.37, i++) {
    const h = 0.25 + rnd(seed + i * 3) * 0.55;
    k.add(new THREE.ConeGeometry(0.1 + rnd(i) * 0.06, h, 6).rotateX(Math.PI).translate(x, top - h / 2 - 0.02, -0.5 - rnd(seed + i) * 1.7), i % 4 === 1 ? tint : '#a68c80');
  }
}

// ---------------------------------------------------------------- people

export const PICK = lazy(() =>
  kit((k) => {
    k.bar('#8a5a38', [0, -0.27, 0], [0.42, -0.27, 0], 0.04);
    k.as('metal', () =>
      k.plate(
        '#aab1b9',
        [
          [-0.03, -0.24],
          [0.03, -0.24],
          [0.05, 0],
          [0.03, 0.24],
          [-0.0, 0.0],
        ],
        0.05,
        [0.42, -0.27, 0],
      ),
    );
  }),
);
export const miner = (coat: number, hat = '#efb83a'): { body: Geoms; arm: Geoms } => ({ body: body(COATS[coat % COATS.length], hat), arm: arm(COATS[coat % COATS.length]) });
export const headLamp = lazy(() => kit((k) => k.as('glow', () => k.add(new THREE.SphereGeometry(0.035, 8, 6).translate(0.135, 0.89, 0), '#fffbe0'))));
export const mole = lazy(() =>
  kit((k) => {
    k.add(new THREE.SphereGeometry(0.3, 12, 9).scale(1, 1.15, 0.9).translate(0, 0.3, 0), '#5b4a4a');
    k.add(new THREE.SphereGeometry(0.21, 12, 8).translate(0, 0.62, 0.08), '#66524f');
    k.add(new THREE.SphereGeometry(0.06, 8, 6).translate(0, 0.6, 0.31), '#f0a0a0');
    for (const s of [-1, 1]) {
      k.add(new THREE.SphereGeometry(0.028, 6, 5).translate(s * 0.09, 0.69, 0.26), '#1f2125');
      k.add(new THREE.SphereGeometry(0.09, 8, 6).scale(1, 0.6, 1.2).translate(s * 0.24, 0.3, 0.24), '#f0b8a8');
    }
    k.add(new THREE.SphereGeometry(0.215, 12, 6, 0, 6.3, 0, 1.4).translate(0, 0.69, 0.04), '#efb83a');
    k.as('glow', () => k.add(new THREE.SphereGeometry(0.04, 8, 6).translate(0, 0.84, 0.22), '#fffbe0'));
  }),
);
