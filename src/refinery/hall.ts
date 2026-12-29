/**
 * hall — the hall of the refinery and what is around it: brick walls, cream and
 * sea-green tiles; outside the big oil tank with the tank car on its rails (left),
 * the lorry under its rack (right), the flare behind. Built once (modelKit);
 * RefineryStage puts it together.
 *
 * World units = tiles; the hall's middle is the origin.
 */

import * as THREE from 'three';
import { HALL_D, HALL_W, INLET, OUTLET } from '../sim/refinery';
import { Kit, rnd, type Geoms, type V3 } from '../render/modelKit';
import { C, mast, tree } from '../render/modelParts';
import { H, T, brickWall, kit, pot, type Hole } from '../factory/hall';
import { BRASS, CREAM, IRON, IRON_D, RED, TEAL, TEAL_D, cylX, cylZ, flat, tor } from '../plant/models';
import { GAS, PAINT, R_PIPE, Y } from './models';

export { H, T };
export const X0 = -HALL_W / 2, X1 = HALL_W / 2, Z0 = -HALL_D / 2, Z1 = HALL_D / 2;

const BACK: Hole[] = [[2.6, 0.95, 2.4, 1.85], [9, 0.95, 2.4, 1.85], [15.4, 0.95, 2.4, 1.85]];
const LEFT: Hole[] = [[2.4, 0.95, 2.4, 1.85], [HALL_D - 1.6, 0.95, 1.7, 1.85]];
const FRONT: Hole[] = [[2.6, 0.95, 2.6, 1.85], [6.6, 0.95, 2.6, 1.85], [10.6, 0, 1.8, 2.2], [14.7, 0.95, 2.6, 1.85]];
const RIGHT: Hole[] = [[9, 0.95, 2.6, 1.85]];

const IN_Z = Z0 + INLET.at[1] + 0.5, OUT_Z = Z0 + OUTLET.at[1] + 0.5;
/** The oil tank outside, its window, and how it is filled. */
export const DEPOT = { x: X0 - 3.6, z: -4.2, r: 1.9, h: 2.6 };
export const FLARE: V3 = [4.9, 5.2, Z0 - 2.1];
/** The gas pipe comes over the wall here on its way to the flare. */
export const OVER: V3 = [4.9, 4.0, Z0 + 0.3];
/** The lorry's middle, and its tank. */
export const LORRY: V3 = [X1 + 4.4, 0, OUT_Z];

function yard(k: Kit): void {
  const xa = X0 - 7.4, xb = X1 + 8.4, za = Z0 - 3.6, zb = Z1 + 3.8, W = xb - xa, D = zb - za, cx = (xa + xb) / 2, cz = (za + zb) / 2;
  k.box('#6d3b22', [cx, -0.85, cz], [W - 0.06, 0.9, D - 0.06]);
  k.box('#8a5433', [cx, -0.32, cz], [W - 0.03, 0.3, D - 0.03]);
  k.box('#9aa554', [cx, -0.12, cz], [W, 0.16, D]);
  k.box('#b7ad9a', [X0 - 3.7, -0.03, 0], [7, 0.05, D - 0.3]);
  k.box('#c9bfac', [X1 + 4.3, -0.03, OUT_Z], [8, 0.05, 5]);
  for (let i = 0; i < 7; i++) k.box('#b0a693', [X1 + 1 + i * 1.1, 0.002, OUT_Z], [0.03, 0.006, 5]);
  k.box('#b9ae9b', [FLARE[0], -0.03, FLARE[2]], [3.6, 0.05, 2.8]);
  k.box('#cfc6b6', [X0 + 10.6, -0.03, Z1 + 1.1], [2, 0.05, 1.5]);
  for (let i = 0; i < 4; i++) k.box('#d8cfba', [X0 + 10.6 + (rnd(i) - 0.5) * 0.3, -0.02, Z1 + 2.2 + i * 0.5], [1.3 + rnd(i + 4) * 0.3, 0.05, 0.4], [0, (rnd(i + 8) - 0.5) * 0.2, 0]);
  for (let i = 0; i < 190; i++) {
    const x = cx + (rnd(i) - 0.5) * (W - 0.6), z = cz + (rnd(i + 200) - 0.5) * (D - 0.6);
    if ((x > xa && x < X1 + 0.5 && Math.abs(z) < Z1 + 0.5) || x < X0 - 0.1 || (x > X1 && Math.abs(z - OUT_Z) < 2.8) || Math.hypot(x - FLARE[0], z - FLARE[2]) < 3) continue;
    k.add(new THREE.ConeGeometry(0.05, 0.16, 4).translate(x, 0.03, z), i % 3 ? '#7f9440' : '#b0b660');
    if (i % 4 === 0) k.add(new THREE.IcosahedronGeometry(0.055, 0).translate(x + 0.12, 0.08, z), ['#f1ede2', '#e8b440', '#d9674a'][i % 3]);
  }
  const trees: Array<[number, number, number, boolean]> = [
    [X0 + 0.6, Z0 - 2.2, 2.5, false], [X0 + 4.6, Z0 - 2.4, 2.9, false], [1.6, Z0 - 2.2, 2.5, true], [8.2, Z0 - 2.3, 2.8, false], [X1 + 4.6, -4.8, 2.9, false],
    [X1 + 7.4, -1.2, 2.5, false], [X1 + 1.5, -1.9, 1.9, true], [X1 + 1.6, Z1 + 2.5, 2.1, false], [X0 + 5.2, Z1 + 2.5, 1.8, false], [X1 + 7.2, Z1 + 2.2, 2.3, false],
  ];
  trees.forEach(([x, z, h, pine], i) => tree(k, x, -0.04, z, h, pine, i + 2));
}

function oil(k: Kit): void {
  const { x, z, r, h } = DEPOT, w = 0.42, az = 0.42;
  k.cyl('#bdb4a4', [x, -0.02, z], r + 0.12, r + 0.18, 0.14, 28);
  const wall = (R: number, inner: boolean) => {
    const g = new THREE.CylinderGeometry(R, R, h, 28, 1, true, az + w, Math.PI * 2 - w * 2);
    if (inner) {
      const ix = (g.index as THREE.BufferAttribute).array;
      for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]];
    }
    return flat(g).translate(x, 0.1 + h / 2, z);
  };
  k.add(wall(r, false), CREAM);
  k.add(wall(r - 0.07, true), '#6b6157');
  k.as('metal', () => {
    k.add(flat(new THREE.ConeGeometry(r + 0.08, 0.6, 28).translate(x, h + 0.4, z)), TEAL);
    for (const s of [-1, 1]) {
      const a = az + s * w;
      k.box(BRASS, [x + Math.sin(a) * r, 0.1 + h / 2, z + Math.cos(a) * r], [0.09, h, 0.09], [0, a, 0]);
    }
    // To the wall, and a stub on its inner side.
    k.pipe(PAINT.crude, [[x + 1.6, 0.5, IN_Z - 0.9], [X0 - 0.9, 0.5, IN_Z - 0.9], [X0 - 0.9, Y.crude, IN_Z], [X0 + 0.02, Y.crude, IN_Z]], R_PIPE + 0.03, 0.25, 11);
    tor(k, BRASS, [X0 + 0.02, Y.crude, IN_Z], R_PIPE + 0.09, 0.05, 'x', 16);
    k.cyl(BRASS, [X0 - 0.55, Y.crude + 0.08, IN_Z], 0.05, 0.07, 0.26, 8);
    tor(k, RED, [X0 - 0.55, Y.crude + 0.36, IN_Z], 0.18, 0.035, 'y', 16);
  });
  // Rails and the tank car.
  // (They come in from the edge of the yard, on their own bed, and end at the buffer.)
  const rx = X0 - 3.8, zc = 2.4, edge = Z1 + 3.8;
  k.box('#8d8172', [rx, -0.02, (edge - 1.7) / 2], [2, 0.09, edge + 1.7]);
  for (let z = -1.3; z < edge - 0.1; z += 0.54) k.box('#6d4a33', [rx, 0.05, z], [1.6, 0.08, 0.2]);
  for (const s of [-1, 1]) k.box('#8f979e', [rx + s * 0.5, 0.13, (edge - 1.5) / 2], [0.09, 0.1, edge + 1.5]);
  k.box(RED, [rx, 0.62, -1.5], [1.6, 0.2, 0.2]);
  for (const s of [-0.6, 0.6]) k.box(IRON_D, [rx + s, 0.35, -1.5], [0.14, 0.6, 0.2]);
  k.box(IRON_D, [rx, 0.55, zc], [1.0, 0.16, 5]);
  for (const a of [-1.6, 1.6]) for (const e of [-0.4, 0.4]) for (const s of [-1, 1]) cylX(k, IRON, rx + s * 0.5, 0.36, zc + a + e, 0.24, 0.24, 0.1, 12);
  k.as('metal', () => {
    cylZ(k, IRON, rx, 1.36, zc, 0.74, 4.5, 22);
    for (const e of [-2.25, 2.25]) k.add(new THREE.SphereGeometry(0.74, 16, 9).scale(1, 1, 0.35).translate(rx, 1.36, zc + e), '#5a5e67');
    for (const e of [-1.5, 0, 1.5]) tor(k, BRASS, [rx, 1.36, zc + e], 0.755, 0.04, 'z', 22);
    k.cyl(RED, [rx, 2.05, zc], 0.3, 0.3, 0.25, 14);
    k.pipe(PAINT.crude, [[rx + 0.7, 0.9, zc - 1.9], [rx + 1.3, 0.3, zc - 1.9], [rx + 1.3, 0.3, -1.6], [DEPOT.x + 0.8, 0.45, DEPOT.z + 1.65]], 0.11, 0.3, 10);
  });
}

function flare(k: Kit): void {
  const [x, h, z] = FLARE;
  k.box('#cfc6b6', [x, 0.06, z], [2.2, 0.14, 2.2]);
  mast(k, '#c9ced4', [x, 0, z], 0.75, 0.22, h - 0.5, 7, 0.075, 0.038);
  k.as('metal', () => {
    k.cyl(GAS, [x, 0, z], 0.1, 0.1, h, 10);
    k.cyl(RED, [x, h - 0.2, z], 0.25, 0.16, 0.34, 12);
    // From over the hall's wall: the gas pipe comes here (the rest of it: RefineryStage).
    k.bar(TEAL_D, [OVER[0], H, Z0 - 0.13], [OVER[0], OVER[1], Z0 - 0.13], 0.09);
    k.pipe(GAS, [OVER, [x, OVER[1], z + 0.1]], 0.1, 0.2, 9);
  });
  for (const u of [0.35, 0.68]) k.ring(RED, [x, h * u, z], 0.62 - u * 0.34, 0.045, 4);
}

function lorry(k: Kit): void {
  k.at(LORRY, Math.PI, () => {
    k.box(IRON_D, [0, 0.52, 0], [5.2, 0.16, 0.8]);
    for (const x of [-1.95, -1.2, 1.75]) for (const s of [-1, 1]) {
      cylZ(k, IRON_D, x, 0.38, s * 0.55, 0.38, 0.26, 16);
      cylZ(k, '#c9ced4', x, 0.38, s * 0.69, 0.17, 0.03, 10);
    }
    k.as('metal', () => {
      cylX(k, PAINT.petrol, -0.72, 1.32, 0, 0.72, 0.72, 3.5, 24);
      for (const x of [-2.47, 1.03]) k.add(new THREE.SphereGeometry(0.72, 16, 9).scale(0.3, 1, 1).translate(x, 1.32, 0), CREAM);
      for (const x of [-1.9, -0.72, 0.46]) tor(k, CREAM, [x, 1.32, 0], 0.735, 0.045, 'x', 22);
      for (const x of [0, -1.4]) k.cyl(IRON, [x, 2.0, 0], 0.2, 0.2, 0.14, 12);
    });
    k.box(TEAL, [1.85, 1.2, 0], [1.15, 1.1, 1.3]);
    k.box(CREAM, [1.8, 1.8, 0], [1.1, 0.16, 1.24]);
    k.box('#2b4552', [2.43, 1.42, 0], [0.03, 0.5, 1.1]);
    for (const s of [-1, 1]) k.box('#2b4552', [2.0, 1.42, s * 0.655], [0.6, 0.46, 0.03]);
    k.as('glow', () => {
      for (const s of [-1, 1]) k.box('#fff0bd', [2.44, 0.88, s * 0.45], [0.03, 0.16, 0.2]);
    });
  });
}
function rack(k: Kit): void {
  const [x, , z] = LORRY;
  for (const a of [-2.1, 2.1]) for (const b of [-1.15, 1.15]) k.bar(TEAL_D, [x + a, 0, z + b], [x + a, 3.1, z + b], 0.12);
  k.box(CREAM, [x, 3.2, z - 0.55], [4.8, 0.13, 1.5]);
  k.box(RED, [x, 3.2, z + 0.22], [4.82, 0.2, 0.06]);
  for (let i = 0; i < 9; i++) k.box(i % 2 ? CREAM : '#e4b64a', [x - 2.13 + i * 0.533, 3.28, z - 0.55], [0.52, 0.03, 1.46]);
  k.as('metal', () => {
    // The hall's outlet: a standpipe at the wall takes either pipe, and brings it here.
    k.pipe(PAINT.fuel, [[X1 - 0.12, Y.fuel, OUT_Z], [X1 - 0.12, Y.petrol, OUT_Z]], R_PIPE + 0.05, 0.2, 11);
    for (const y of [Y.fuel, Y.petrol]) k.add(new THREE.SphereGeometry(R_PIPE + 0.08, 12, 8).translate(X1 - 0.12, y, OUT_Z), BRASS);
    k.pipe(PAINT.fuel, [[X1 - 0.12, 1.5, OUT_Z], [X1 + 1.2, 1.5, OUT_Z], [X1 + 1.2, 2.95, OUT_Z], [x + 0.72, 2.95, OUT_Z], [x + 0.72, 2.1, OUT_Z]], R_PIPE + 0.02, 0.26, 11);
    for (const u of [2.4, 3.6]) tor(k, BRASS, [X1 + u, 2.95, OUT_Z], R_PIPE + 0.06, 0.04, 'x', 14);
  });
}

function floor(k: Kit): void {
  k.box('#7b5a45', [0, 0, 0], [HALL_W + 0.5, 0.1, HALL_D + 0.5]);
  for (let i = 0; i < HALL_W; i++) for (let j = 0; j < HALL_D; j++) {
    const c = (i + j) % 2 ? ['#efe4cb', '#e9ddc2', '#f3e9d3'][(i * 7 + j * 3) % 3] : ['#8fb8a8', '#86b0a1', '#99c0b0'][(i * 5 + j) % 3];
    k.box(c, [X0 + i + 0.5, 0.06, Z0 + j + 0.5], [0.97, 0.05, 0.97]);
  }
}

function walls(k: Kit): void {
  k.at([X0, 0.03, Z0], 0, () => brickWall(k, HALL_W, BACK));
  k.at([X0, 0.03, Z1], Math.PI / 2, () => brickWall(k, HALL_D, LEFT));
  for (let i = 0; i <= 3; i++) {
    const x = X0 + i * 6 + (i === 0 ? 0.1 : i === 3 ? -0.1 : 0);
    k.box(TEAL_D, [x, H / 2 + 0.05, Z0 + 0.1], [0.17, H, 0.16]);
    k.box(TEAL, [x, H - 0.1, Z0 + 0.14], [0.32, 0.18, 0.26]);
  }
  // What is left of the near walls when they are down.
  k.box('#a86f50', [X1 + 0.13, 0.12, 0], [0.26, 0.18, HALL_D + 0.5]);
  k.box(C.cream, [X1 + 0.13, 0.24, 0], [0.34, 0.07, HALL_D + 0.56]);
  for (const [a, b] of [[X0 - 0.25, X0 + 9.7], [X0 + 11.5, X1 + 0.25]]) {
    k.box('#a86f50', [(a + b) / 2, 0.12, Z1 + 0.13], [b - a, 0.18, 0.26]);
    k.box(C.cream, [(a + b) / 2, 0.24, Z1 + 0.13], [b - a + 0.06, 0.07, 0.34]);
  }
  // (On the windows' sills.)
  for (const [x, i] of [[X0 + BACK[0][0] + 0.5, 4], [X0 + BACK[2][0] - 0.4, 5]] as const) pot(k, x, 1, Z0 + 0.02, 0.5, i);
}

export const LAMPS: V3[] = [[-6, 2.8, -5.3], [0, 2.8, -5.3], [6, 2.8, -5.3]];

export interface RefineryHall {
  still: Geoms;
  /** (Only when the petrol is on its way.) */
  lorry: Geoms;
  lamps: Geoms;
  front: Geoms;
  right: Geoms;
}
export const ROOFS = 5;
const RISE = 1.35;
let cache: RefineryHall | null = null;
export function refineryHall(): RefineryHall {
  if (cache) return cache;
  return (cache = {
    still: kit((k) => {
      yard(k);
      floor(k);
      walls(k);
      oil(k);
      flare(k);
      rack(k);
    }),
    lorry: kit(lorry),
    lamps: kit((k) => {
      for (const [x, y, z] of LAMPS) {
        k.bar(IRON_D, [x, y + 0.3, z], [x, y + 0.3, Z0], 0.05);
        k.bar(IRON_D, [x, y + 0.2, z], [x, y + 0.32, z], 0.03);
        k.cyl(TEAL_D, [x, y, z], 0.08, 0.36, 0.23, 16);
        k.as('glow', () => k.add(new THREE.SphereGeometry(0.12, 12, 8).translate(x, y - 0.01, z), '#ffe3a0'));
      }
      // Fairy lights along the left wall and the back.
      const line = (a: V3, b: V3, sag: number, n: number) => {
        const at = (t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
        for (let i = 0; i < n; i++) {
          k.bar('#3a332e', at(i / n), at((i + 1) / n), 0.018);
          const p = at((i + 0.5) / n);
          k.as('glow', () => k.add(new THREE.IcosahedronGeometry(0.06, 1).translate(p[0], p[1] - 0.06, p[2]), i % 2 ? '#ffd98a' : '#ffc27a'));
        }
      };
      line([X0 + 0.12, H + 0.1, Z1], [X0 + 0.12, H + 0.1, 0], 0.35, 11);
      line([X0 + 0.12, H + 0.1, 0], [X0 + 0.12, H + 0.1, Z0 + 0.1], 0.35, 11);
    }),
    front: kit((k) => k.at([X0, 0.03, Z1 + 0.26], 0, () => brickWall(k, HALL_W, FRONT, true))),
    right: kit((k) => k.at([X1 + 0.26, 0.03, Z1], Math.PI / 2, () => brickWall(k, HALL_D, RIGHT, true))),
  });
}

/** A place where something tall goes through the roof (the hall's coordinates). */
export interface Gap { x0: number; x1: number; z0: number; z1: number }
/** One bay of the saw-tooth roof, with openings; round each a brick curb with a flashing on top. */
export const roofBay = (bayAt: number, gaps: readonly Gap[]): Geoms =>
  kit((k) => {
    const bay = HALL_W / ROOFS, D = HALL_D + 0.7, tilt = Math.atan2(RISE, bay), from = X0 + bayAt * bay;
    // In the bay's own frame, only what reaches into it.
    const mine = gaps.map((g) => ({ ...g, x0: g.x0 - from, x1: g.x1 - from })).filter((g) => g.x1 > 0.02 && g.x0 < bay - 0.02);
    /** The stretches of [a, b] along Z that are left at x0…x1. */
    const left = (x0: number, x1: number, a = -D / 2, b = D / 2) => {
      let out: Array<[number, number]> = [[a, b]];
      for (const g of mine) if (g.x0 < x1 - 0.001 && g.x1 > x0 + 0.001) out = out.flatMap(([p, q]): Array<[number, number]> => [[p, Math.min(q, g.z0)], [Math.max(p, g.z1), q]]).filter(([p, q]) => q - p > 0.02);
      return out;
    };
    const cuts = [0, bay, ...mine.flatMap((g) => [g.x0, g.x1])].filter((x) => x >= 0 && x <= bay).sort((a, b) => a - b), long = 1 / Math.cos(tilt);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const [a, b] = [cuts[i], cuts[i + 1]], m = (a + b) / 2, w = b - a;
      if (w < 0.01) continue;
      for (const [p, q] of left(a, b)) k.box('#5d6b72', [m, (m / bay) * RISE, (p + q) / 2], [w * long + (mine.length ? 0 : 0.05), 0.1, q - p], [0, 0, tilt]);
      for (let j = 0; j <= 18; j++) {
        const z = -D / 2 + 0.08 + (j * (D - 0.16)) / 18;
        if (left(a, b).some(([p, q]) => z > p && z < q)) k.box('#4f5c63', [m - 0.03, (m / bay) * RISE + 0.07, z], [w * long, 0.05, 0.07], [0, 0, tilt]);
      }
    }
    for (const s of [-1, 1]) k.plate(C.brick, [[0.1, 0], [bay - 0.05, 0], [bay - 0.05, RISE - 0.05]], 0.16, [0, 0, s * (D / 2 - 0.35)]);
    k.as('glow', () => {
      for (let i = 0; i < 16; i++) {
        const w = (D - 1) / 15, z = -D / 2 + 0.5 + i * w;
        if (left(bay - 0.05, bay).some(([p, q]) => z > p && z < q)) k.box(rnd(i) > 0.4 ? '#ffd68a' : '#eeb260', [bay, 0.62, z], [0.04, 0.95, w - 0.06]);
      }
    });
    for (const [p, q] of left(bay - 0.1, bay)) k.box(TEAL_D, [bay, RISE + 0.04, (p + q) / 2], [0.2, 0.1, q - p + 0.05]);
    // The curbs: from the ceiling to just over the ridge.
    const high = RISE + 0.22;
    for (const g of mine) {
      const a = Math.max(0, g.x0), b = Math.min(bay, g.x1), side = (p: V3, size: V3) => {
        k.box('#a86f50', [p[0], high / 2 - 0.1, p[2]], [size[0], high + 0.2, size[2]]);
        k.box(TEAL, [p[0], high + 0.04, p[2]], [size[0] + 0.12, 0.09, size[2] + 0.12]);
      };
      for (const z of [g.z0, g.z1]) side([(a + b) / 2, 0, z], [b - a, 1, 0.14]);
      if (g.x0 >= 0) side([g.x0, 0, (g.z0 + g.z1) / 2], [0.14, 1, g.z1 - g.z0 + 0.14]);
      if (g.x1 <= bay) side([g.x1, 0, (g.z0 + g.z1) / 2], [0.14, 1, g.z1 - g.z0 + 0.14]);
    }
  });
