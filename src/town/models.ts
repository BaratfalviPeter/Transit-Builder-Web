/**
 * The inside of the city: its models, in cell units (y = 0: the grass).
 * What shows a home's or a car's colour is a white part of its own (`tint`),
 * painted per copy; the rest is baked in.
 */

import * as THREE from 'three';
import { Kit, rnd, type Geoms, type V3 } from '../render/modelKit';
import { gable, lamp, person, tree } from '../render/modelParts';
import { cylZ } from '../plant/models';
import { KINDS, type PlaceKind } from '../sim/town';

export const kit = (f: (k: Kit) => void): Geoms => {
  const k = new Kit();
  f(k);
  return k.build();
};
export const cached = <A extends unknown[]>(f: (...a: A) => Geoms) => {
  const done = new Map<string, Geoms>();
  return (...a: A): Geoms => {
    const key = a.join();
    let g = done.get(key);
    if (!g) done.set(key, (g = f(...a)));
    return g;
  };
};

const CREAM = '#f6efdf', DARK = '#3a3f47', GLASS = '#6f98a6', LIT = '#ffdf96', STONE = '#ddd3bf', PAVE = '#e9e0cc', DOOR = '#6b4a38';
const WALLS = ['#f7ecd2', '#eadcc4', '#dfe3dc'];
export const LOOKS = WALLS.length;

/** Windows on all four walls of a block w × d, `n` across, floors from y0. */
function windows(k: Kit, w: number, d: number, y0: number, floors: number, fh: number, n: number, size: [number, number], seed: number, from = 0): void {
  for (let q = 0; q < 4; q++)
    k.at([0, 0, 0], (q * Math.PI) / 2, () => {
      const [len, half] = q % 2 ? [d, w / 2] : [w, d / 2];
      for (let f = from; f < floors; f++)
        for (let i = 0; i < n; i++) {
          const x = ((i + 0.5) / n - 0.5) * (len - 0.04), y = y0 + fh * (f + 0.55);
          k.box(CREAM, [x, y, half + 0.003], [size[0] + 0.03, size[1] + 0.03, 0.008]);
          k.as('glow', () => k.box(rnd(seed + q * 7 + f * 13 + i) < 0.3 ? LIT : GLASS, [x, y, half + 0.008], [size[0], size[1], 0.006]));
        }
    });
}
const door = (k: Kit, z: number, h = 0.17): void => {
  k.box(CREAM, [0, h / 2, z], [0.13, h + 0.02, 0.012]);
  k.box(DOOR, [0, h / 2 - 0.005, z + 0.005], [0.1, h, 0.012]);
};

/** Heights of the walls of a home, by level. */
const HOME_H = [0, 0.25, 0.44, 0.74, 1.12];
/** A home without its roof; front +Z. Levels: cottage, house, tenement, block. */
export const homeBody = cached((level: number, look: number) =>
  kit((k) => {
    const h = HOME_H[level], wall = WALLS[look], s = level * 10 + look;
    if (level < 3) {
      const w = level === 1 ? 0.54 : 0.58, d = level === 1 ? 0.46 : 0.5;
      k.box('#a9ba6e', [0, 0.01, 0], [0.9, 0.02, 0.9]);
      k.wall(wall, 0, 0.02, 0, [w, h, d], 0.86);
      k.plate(wall, [[-d / 2, 0], [d / 2, 0], [0, 0.22]], w - 0.01, [0, h + 0.02, 0], Math.PI / 2);
      windows(k, w, d, 0.02, level, 0.21, 2, [0.09, 0.1], s);
      door(k, d / 2 + 0.008, 0.19);
      k.box('#a8664c', [w * 0.27, h + 0.24, -0.1], [0.07, 0.2, 0.07]);
      k.box(PAVE, [0, 0.022, 0.36], [0.16, 0.012, 0.2]);
      tree(k, look % 2 ? 0.35 : -0.35, 0.02, look === 1 ? 0.3 : -0.32, 0.36, look === 2, s);
      k.add(new THREE.IcosahedronGeometry(0.07, 0).translate(look % 2 ? -0.34 : 0.34, 0.06, 0.32), '#7f9a4c');
    } else {
      const w = level === 3 ? 0.72 : 0.7, floors = level === 3 ? 3 : 5, fh = h / floors;
      k.box(PAVE, [0, 0.01, 0], [0.92, 0.02, 0.92]);
      k.wall(wall, 0, 0.02, 0, [w, h, w], 0.88);
      k.box(CREAM, [0, 0.02 + fh, 0], [w + 0.03, 0.022, w + 0.03]);
      windows(k, w, w, 0.02, floors, fh, 3, [0.11, 0.12], s, 1);
      k.as('glow', () => { for (const x of [-0.21, 0.21]) k.box(LIT, [x, 0.13, w / 2 + 0.004], [0.2, 0.14, 0.008]); });
      door(k, w / 2 + 0.008, 0.19);
      tree(k, look % 2 ? 0.38 : -0.38, 0.02, 0.38, 0.3, false, s);
    }
  }),
);
/** Its roof (white: painted in the colour of where its people go). */
export const homeRoof = cached((level: number) =>
  kit((k) => {
    const h = HOME_H[level] + 0.02;
    if (level < 3) {
      const w = level === 1 ? 0.54 : 0.58, d = level === 1 ? 0.46 : 0.5, rise = 0.22, run = Math.hypot(rise, d / 2) + 0.06, tilt = Math.atan2(rise, d / 2);
      for (const s of [-1, 1]) {
        k.box('#ffffff', [0, h + rise / 2 - 0.012, s * (d / 4 + 0.022)], [w + 0.12, 0.035, run], [s * tilt, 0, 0]);
        for (let i = 0; i < 4; i++) k.box('#e4e4e4', [0, h + rise - 0.03 - i * 0.062 + 0.012, s * (0.045 + i * 0.071)], [w + 0.125, 0.012, 0.012], [s * tilt, 0, 0]);
      }
      k.box('#f0f0f0', [0, h + rise + 0.012, 0], [w + 0.13, 0.03, 0.05]);
    } else {
      const w = level === 3 ? 0.72 : 0.7;
      // A mansard with dormers, an awning over the shop, balconies.
      k.add(new THREE.CylinderGeometry(w * 0.55, w * 0.76, 0.17, 4).rotateY(Math.PI / 4).translate(0, h + 0.085, 0).toNonIndexed(), '#ffffff');
      k.box('#e2e2e2', [0, h + 0.18, 0], [w * 0.72, 0.03, w * 0.72]);
      for (let q = 0; q < 4; q++) k.at([0, 0, 0], (q * Math.PI) / 2, () => { for (const x of [-0.16, 0.16]) k.box('#efefef', [x, h + 0.1, w / 2 - 0.03], [0.12, 0.12, 0.1]); });
      for (let i = 0; i < 7; i++) k.box(i % 2 ? '#ffffff' : '#d8d8d8', [(i - 3) * 0.1, 0.24, w / 2 + 0.06], [0.1, 0.014, 0.13], [0.4, 0, 0]);
      if (level === 4) for (let f = 1; f < 5; f++) for (const s of [-1, 1]) k.box('#ffffff', [s * 0.21, 0.045 + (HOME_H[4] / 5) * f, w / 2 + 0.04], [0.2, 0.07, 0.07]);
    }
  }),
);

// ---------------------------------------------------------------- places (3 × 2, the building left, the car park right)

/** The car park and the pavement round a building. */
function yard(k: Kit, color: string): void {
  k.box(PAVE, [-0.5, 0.012, 0], [1.94, 0.024, 1.94]);
  k.box('#cfc4ad', [1, 0.012, 0], [0.96, 0.024, 1.94]);
  for (let i = 0; i <= 6; i++) k.box(CREAM, [1.0, 0.026, -0.86 + i * 0.29], [0.42, 0.006, 0.022]);
  k.bar(DARK, [1.42, 0.02, -0.86], [1.42, 0.62, -0.86], 0.03);
  k.box(color, [1.42, 0.72, -0.86], [0.06, 0.26, 0.26]);
  k.box(CREAM, [1.42, 0.72, -0.86], [0.07, 0.17, 0.1]);
}
const people = (k: Kit, at: Array<[number, number]>, seed: number): void =>
  at.forEach(([x, z], i) => k.at([x, 0.024, z], i * 2.1, () => person(k, 0, 0, ['#c9694f', '#5b86a8', '#7c9a5b', '#e0a83a', '#8d6a94'][(i + seed) % 5], ['#5a3b28', '#d9a441', '#33363d'][i % 3], 0), 2.4));

function market(k: Kit, size: number, c: string): void {
  // An open hall on posts, stalls before it.
  k.at([-0.5, 0.024, -0.38], 0, () => {
    for (const x of [-0.8, -0.27, 0.27, 0.8]) for (const z of [-0.36, 0.36]) k.box(CREAM, [x, 0.3, z], [0.05, 0.6, 0.05]);
    k.wall('#e9cfa2', 0, 0, -0.3, [1.6, 0.56, 0.12]);
    k.add(new THREE.CylinderGeometry(0.46, 0.46, 1.78, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 0.72, 1).translate(0, 0.6, 0), c);
    for (let i = 0; i < 6; i++) k.add(new THREE.TorusGeometry(0.465, 0.014, 4, 14, Math.PI).rotateY(Math.PI / 2).scale(1, 0.72, 1).translate(-0.75 + i * 0.3, 0.6, 0), CREAM);
    k.as('glow', () => { for (const e of [-1, 1]) k.add(new THREE.CircleGeometry(0.36, 14, 0, Math.PI).rotateY((e * Math.PI) / 2).scale(1, 0.72, 1).translate(e * 0.895, 0.62, 0), LIT); });
  });
  const stall = (x: number, z: number, i: number) => k.at([x, 0.024, z], 0, () => {
    k.box('#a5754c', [0, 0.09, 0], [0.4, 0.14, 0.2]);
    for (const s of [-0.19, 0.19]) k.box('#7d5636', [s, 0.17, -0.08], [0.02, 0.34, 0.02]);
    for (let j = 0; j < 6; j++) k.box(j % 2 ? CREAM : ['#d9503f', '#3f7d7a', '#e6a528'][i % 3], [(j - 2.5) * 0.075, 0.36, 0.02], [0.075, 0.016, 0.28], [0.3, 0, 0]);
    for (let j = 0; j < 8; j++) k.add(new THREE.IcosahedronGeometry(0.028, 0).translate(-0.15 + (j % 4) * 0.1, 0.18, -0.03 + Math.floor(j / 4) * 0.07), ['#d9503f', '#e6a528', '#7f9a4c'][(i + j) % 3]);
  });
  for (let i = 0; i < 2 + size; i++) stall(-1.15 + (i % 3) * 0.62, i < 3 ? 0.36 : 0.76, i);
  people(k, [[-0.85, 0.6], [-0.2, 0.58], [0.25, 0.75]], 0);
}
function office(k: Kit, size: number, c: string): void {
  const block = (x: number, z: number, w: number, floors: number, s: number) => k.at([x, 0.024, z], 0, () => {
    const h = 0.26 * floors + 0.1;
    k.wall('#dfe6e6', 0, 0, 0, [w, h, w], 0.9);
    for (let f = 0; f < floors; f++) for (let q = 0; q < 4; q++) k.at([0, 0, 0], (q * Math.PI) / 2, () => k.as('glow', () => {
      for (let i = 0; i < 4; i++) k.box(rnd(s + f * 11 + q * 5 + i) < 0.3 ? LIT : '#6fa0bd', [((i + 0.5) / 4 - 0.5) * (w - 0.06), 0.17 + f * 0.26, w / 2 + 0.004], [(w - 0.06) / 4 - 0.025, 0.17, 0.008]);
    }));
    k.box(c, [0, h + 0.02, 0], [w + 0.05, 0.05, w + 0.05]);
    k.box('#aab2b6', [0.08, h + 0.09, -0.05], [w * 0.35, 0.09, w * 0.3]);
  });
  block(-0.95, -0.3, 0.78, 3 + size * 2, 1);
  block(-0.05, -0.35, 0.72, 2 + size, 7);
  k.box(c, [-0.5, 0.26, 0.24], [0.6, 0.03, 0.3]);
  tree(k, -1.2, 0.02, 0.65, 0.5, false, 2);
  tree(k, 0.2, 0.02, 0.65, 0.45, false, 4);
  k.box('#8fae5e', [-0.5, 0.03, 0.72], [0.9, 0.03, 0.22]);
  people(k, [[-0.6, 0.45], [-0.25, 0.5]], 1);
}
function works(k: Kit, size: number, c: string): void {
  k.at([-0.55, 0.024, -0.15], 0, () => {
    const n = 2 + size, w = 1.7 / n;
    k.wall('#c98b62', 0, 0, 0, [1.7, 0.46, 1.2]);
    for (let i = 0; i < n; i++) {
      k.plate(c, [[0, 0], [w, 0], [0, 0.26]], 1.24, [-0.85 + i * w, 0.46, 0]);
      k.as('glow', () => k.box('#bfe0e6', [-0.856 + i * w, 0.58, 0], [0.01, 0.17, 1.1]));
    }
    for (let i = 0; i < 5; i++) {
      k.box(CREAM, [-0.66 + i * 0.33, 0.25, 0.605], [0.25, 0.25, 0.012]);
      k.as('glow', () => k.box(i % 2 ? LIT : GLASS, [-0.66 + i * 0.33, 0.25, 0.613], [0.2, 0.2, 0.008]));
    }
    for (let i = 0; i < Math.min(2, size); i++) {
      k.cyl('#b5684a', [0.62 - i * 0.3, 0.4, -0.45], 0.06, 0.09, 1.0, 10);
      k.cyl(CREAM, [0.62 - i * 0.3, 1.36, -0.45], 0.072, 0.072, 0.07, 10);
    }
  });
  for (let i = 0; i < 5; i++) k.box(['#c79a63', '#dcae72'][i % 2], [-1.15 + (i % 3) * 0.2, 0.1 + Math.floor(i / 3) * 0.16, 0.74], [0.17, 0.15, 0.17]);
  people(k, [[-0.3, 0.7], [0.1, 0.78]], 2);
}
function school(k: Kit, size: number, c: string): void {
  k.at([-0.55, 0.024, -0.42], 0, () => {
    gable(k, 0, 0, 0, [1.6, 0.36 + size * 0.14, 0.72], 0.26, { wall: '#f0dcae', foot: '#c3b395', roof: c, rib: c, trim: CREAM }, 0.05);
    windows(k, 1.6, 0.72, 0, 1 + (size > 1 ? 1 : 0), 0.28, 5, [0.13, 0.15], 5);
    k.wall('#f0dcae', 0, 0, 0.2, [0.34, 0.86 + size * 0.1, 0.4]);
    k.cyl(c, [0, 0.86 + size * 0.1, 0.2], 0.01, 0.3, 0.3, 4, Math.PI / 4);
    cylZ(k, CREAM, 0, 0.7 + size * 0.1, 0.405, 0.08, 0.02, 16);
    k.box(DARK, [0, 0.72 + size * 0.1, 0.42], [0.012, 0.05, 0.008]);
    k.box(DOOR, [0, 0.13, 0.405], [0.16, 0.26, 0.02]);
  });
  // The yard: a pitch, a tree, a swing.
  k.box('#c96f4a', [-0.85, 0.03, 0.55], [0.9, 0.014, 0.6]);
  k.box(CREAM, [-0.85, 0.04, 0.55], [0.02, 0.006, 0.58]);
  k.add(new THREE.RingGeometry(0.1, 0.12, 20).rotateX(-Math.PI / 2).translate(-0.85, 0.041, 0.55), CREAM);
  tree(k, 0.2, 0.02, 0.6, 0.55, false, 3);
  people(k, [[-1.1, 0.5], [-0.75, 0.68], [-0.65, 0.42], [-0.15, 0.5]], 3);
}
function cinema(k: Kit, size: number, c: string): void {
  k.at([-0.5, 0.024, -0.3], 0, () => {
    const h = 0.62 + size * 0.14;
    k.wall('#e6d3dd', 0, 0, 0, [1.6, h, 1.1], 0.88);
    k.add(new THREE.CylinderGeometry(0.55, 0.55, 1.64, 16, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 0.42, 1).translate(0, h, 0), c);
    k.box(c, [0, 0.36, 0.64], [1.2, 0.1, 0.3]);
    k.as('glow', () => {
      for (let i = 0; i < 12; i++) k.box(i % 2 ? '#fff3c4' : '#ffce5e', [-0.55 + i * 0.1, 0.36, 0.797], [0.045, 0.045, 0.008]);
      for (let i = 0; i < 4; i++) k.box(LIT, [-0.42 + i * 0.28, 0.16, 0.556], [0.2, 0.24, 0.008]);
      k.box('#fff3c4', [0.66, h + 0.1, 0.585], [0.1, 0.66, 0.02]);
    });
    k.box(c, [0.66, h + 0.1, 0.57], [0.18, 0.76, 0.04]);
    for (const x of [-0.5, 0.05]) {
      k.box(CREAM, [x, 0.6, 0.556], [0.3, 0.2, 0.01]);
      k.box(x < 0 ? '#3f7fc4' : '#e6a528', [x, 0.6, 0.563], [0.25, 0.16, 0.01]);
    }
  });
  people(k, [[-0.9, 0.7], [-0.7, 0.74], [-0.45, 0.7], [-0.2, 0.75], [0.1, 0.68]], 4);
}
const BUILD: Record<PlaceKind, (k: Kit, size: number, c: string) => void> = { market, office, works, school, cinema };
export const placeModel = cached((kind: PlaceKind, size: number) =>
  kit((k) => {
    yard(k, KINDS[kind].color);
    BUILD[kind](k, size, KINDS[kind].color);
  }),
);
/** Where a big place will stand: its ground marked out, a flag in its colour, and where a road can join. */
export const siteModel = cached((kind: PlaceKind) =>
  kit((k) => {
    const c = KINDS[kind].color;
    for (const [x, z, w, d] of [[0, -0.95, 3, 0.07], [0, 0.95, 3, 0.07], [-1.46, 0, 0.07, 1.9], [1.46, 0, 0.07, 1.9], [0.5, 0, 0.05, 1.9]]) k.box(c, [x, 0.02, z], [w, 0.03, d]);
    k.box('#efe6c8', [-0.5, 0.008, 0], [1.9, 0.014, 1.86]);
    k.box(PAVE, [1, 0.008, 0], [0.9, 0.014, 1.86]);
    k.cyl('#fffaf0', [-0.5, 0, 0], 0.035, 0.04, 1.5, 8);
    k.box(c, [-0.18, 1.29, 0], [0.62, 0.38, 0.03]);
    k.box(CREAM, [-0.18, 1.29, 0], [0.34, 0.06, 0.036]);
    k.cyl('#c98a4b', [-0.5, 0, 0], 0.12, 0.14, 0.08, 10);
    k.box(CREAM, [1, 0.03, 0.5], [0.5, 0.02, 0.5]);
  }),
);
/** A plot where a home can go up. */
export const pegs = cached(() =>
  kit((k) => {
    const at: Array<[number, number]> = [[-0.35, -0.35], [0.35, -0.35], [0.35, 0.35], [-0.35, 0.35]];
    k.box('#e6ecc4', [0, 0.008, 0], [0.7, 0.012, 0.7]);
    at.forEach(([x, z], i) => {
      const [u, v] = at[(i + 1) % 4];
      k.box('#c98a4b', [x, 0.08, z], [0.05, 0.16, 0.05]);
      k.bar('#fffaf0', [x, 0.13, z], [u, 0.13, v], 0.012);
    });
  }),
);
/** Heights to put a label over them. */
export const placeTop = (kind: PlaceKind, size: number): number => (kind === 'office' ? 1.3 + size * 0.5 : 1.35);

// ---------------------------------------------------------------- the town hall and its square

export const hall = cached(() =>
  kit((k) => {
    k.box(PAVE, [0, 0.015, 0], [2.94, 0.03, 2.94]);
    for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) if ((i + j) % 2) k.box('#dcbf9f', [-1.2 + i * 0.4, 0.031, -1.2 + j * 0.4], [0.39, 0.004, 0.39]);
    k.at([0, 0.03, -0.55], 0, () => {
      gable(k, 0, 0, 0, [2.1, 0.8, 0.8], 0.38, { wall: '#efd3a4', foot: '#b7a88e', roof: '#c9604a', rib: '#b04f3b', trim: CREAM }, 0.06);
      windows(k, 2.1, 0.8, 0.02, 2, 0.36, 6, [0.17, 0.22], 3);
      k.wall('#efd3a4', 0, 0, 0.16, [0.56, 1.7, 0.6], 0.88);
      k.box(CREAM, [0, 1.7, 0.16], [0.66, 0.06, 0.7]);
      k.cyl('#3f7d7a', [0, 1.73, 0.16], 0.02, 0.48, 0.66, 4, Math.PI / 4);
      k.add(new THREE.SphereGeometry(0.045, 8, 6).translate(0, 2.42, 0.16), '#e6b84a');
      for (const q of [0, 1, 2, 3]) k.at([0, 1.4, 0.16], (q * Math.PI) / 2, () => {
        cylZ(k, '#c9973a', 0, 0, 0.3, 0.17, 0.03, 20);
        cylZ(k, '#fffaf0', 0, 0, 0.318, 0.14, 0.02, 20);
        k.box(DARK, [0, 0.045, 0.332], [0.02, 0.1, 0.008]);
        k.box(DARK, [0.035, 0, 0.332], [0.08, 0.02, 0.008]);
      });
      k.box(DOOR, [0, 0.17, 0.47], [0.2, 0.34, 0.02]);
    });
    // The fountain.
    k.cyl(STONE, [0, 0.03, 0.8], 0.4, 0.43, 0.11, 22);
    k.cyl('#7ecbd0', [0, 0.13, 0.8], 0.35, 0.35, 0.02, 22);
    k.cyl(STONE, [0, 0.06, 0.8], 0.05, 0.08, 0.3, 10);
    k.cyl('#c8ecec', [0, 0.36, 0.8], 0.14, 0.05, 0.05, 12);
    k.cyl('#eefafa', [0, 0.4, 0.8], 0.01, 0.05, 0.17, 7);
    for (const x of [-1.15, 1.15]) for (const z of [0.3, 1.15]) tree(k, x, 0.03, z, 0.62, false, x + z);
    for (const x of [-0.7, 0.7]) lamp(k, x, 0.03, 1.25, x > 0 ? -1 : 1, 0.5);
    people(k, [[-0.6, 0.5], [0.55, 0.65], [0.7, 0.95], [-0.45, 1.2], [0.1, 0.2]], 0);
  }),
);
export const gate = cached(() =>
  kit((k) => {
    // Across a road along X.
    for (const s of [-1, 1]) {
      k.wall('#c98b62', 0, 0, s * 0.62, [0.42, 1.0, 0.32]);
      k.box(CREAM, [0, 1.02, s * 0.62], [0.5, 0.07, 0.4]);
      k.cyl('#3f7d7a', [0, 1.05, s * 0.62], 0.02, 0.32, 0.32, 4, Math.PI / 4);
    }
    k.box('#c98b62', [0, 0.95, 0], [0.32, 0.22, 1.0]);
    for (const s of [-1, 1]) k.box('#3f7d7a', [s * 0.17, 0.95, 0], [0.02, 0.15, 0.8]);
  }),
);

// ---------------------------------------------------------------- cars, road furniture, green

const wheels = (k: Kit, l: number, w: number, r: number): void => {
  for (const x of [-l, l]) for (const s of [-1, 1]) cylZ(k, DARK, x, r, s * w, r, 0.03, 8);
};
/** A car's paint (white) and the rest of it; front +X. */
export const carPaint = cached(() =>
  kit((k) => {
    k.box('#ffffff', [0, 0.075, 0], [0.3, 0.07, 0.15]);
    k.box('#ffffff', [-0.02, 0.163, 0], [0.14, 0.014, 0.125]);
  }),
);
export const carRest = cached(() =>
  kit((k) => {
    wheels(k, 0.09, 0.068, 0.034);
    k.box('#33505e', [-0.02, 0.132, 0], [0.165, 0.052, 0.13]);
    k.as('glow', () => {
      for (const s of [-1, 1]) {
        k.box('#fff4cf', [0.151, 0.082, s * 0.05], [0.004, 0.024, 0.034]);
        k.box('#e8503c', [-0.151, 0.082, s * 0.05], [0.004, 0.024, 0.034]);
      }
    });
  }),
);
export const van = cached(() =>
  kit((k) => {
    wheels(k, 0.12, 0.08, 0.04);
    k.box('#3f8f8a', [-0.045, 0.17, 0], [0.27, 0.23, 0.185]);
    k.box(CREAM, [-0.045, 0.18, 0], [0.273, 0.07, 0.189]);
    k.box(CREAM, [0.14, 0.12, 0], [0.11, 0.13, 0.175]);
    k.box('#33505e', [0.165, 0.18, 0], [0.06, 0.07, 0.165]);
    k.as('glow', () => { for (const s of [-1, 1]) k.box('#fff4cf', [0.197, 0.09, s * 0.06], [0.004, 0.026, 0.036]); });
  }),
);
export const treeModel = cached((look: number) => kit((k) => tree(k, 0, 0, 0, 0.8, look === 2, look * 3)));
export const bush = cached(() =>
  kit((k) => { for (let i = 0; i < 3; i++) k.add(new THREE.IcosahedronGeometry(0.11 - i * 0.02, 0).translate(i * 0.12 - 0.1, 0.07, (i % 2) * 0.08), ['#8fa657', '#a3b765', '#7f9a4c'][i]); }),
);
export const island = cached(() =>
  kit((k) => {
    k.cyl(CREAM, [0, 0.02, 0], 0.5, 0.52, 0.05, 28);
    k.cyl('#a9ba6e', [0, 0.05, 0], 0.45, 0.45, 0.035, 28);
    tree(k, 0, 0.08, 0, 0.75, false, 5);
    for (let i = 0; i < 10; i++) k.add(new THREE.IcosahedronGeometry(0.045, 0).translate(Math.cos(i * 0.628) * 0.32, 0.11, Math.sin(i * 0.628) * 0.32), ['#d9503f', '#e6a528', '#fffaf0'][i % 3]);
  }),
);
/** A traffic light's post; the lamps are put on by the stage. */
export const post = cached(() =>
  kit((k) => {
    k.bar(DARK, [0, 0, 0], [0, 0.42, 0], 0.025);
    k.box(DARK, [0, 0.47, 0], [0.075, 0.17, 0.075]);
  }),
);
export const bridgeRail = cached(() =>
  kit((k) => {
    // Along X, one cell of a bridge.
    for (const s of [-1, 1]) {
      k.box(CREAM, [0, 0.1, s * 0.42], [1.02, 0.14, 0.06]);
      k.box(STONE, [0, 0.13, s * 0.42], [0.12, 0.24, 0.1]);
      k.plate(STONE, [[-0.51, 0], [0.51, 0], [0.51, -0.5], [0.4, -0.5], [0.25, -0.2], [0, -0.1], [-0.25, -0.2], [-0.4, -0.5], [-0.51, -0.5]], 0.08, [0, 0.03, s * 0.4]);
    }
    k.box(STONE, [0, -0.02, 0], [1.02, 0.07, 0.86]);
  }),
);
export const pillar = cached(() => kit((k) => { k.cyl('#e9dcc2', [0, 0, 0], 0.07, 0.085, 1, 10); }));

// ---------------------------------------------------------------- buses, trams, the underground
// Front +X. `…Paint`: the white part that takes the line's colour.

const DEEP_GLASS = '#33505e';
const headlights = (k: Kit, x: number, w: number, front: boolean, y = 0.085): void =>
  k.as('glow', () => {
    for (const s of [-1, 1]) k.box(front ? '#fff4cf' : '#e8503c', [x, y, s * w], [0.006, 0.028, 0.038]);
  });
export const busPaint = cached(() =>
  kit((k) => {
    k.box('#ffffff', [0, 0.1, 0], [0.54, 0.1, 0.19]);
    k.box('#ffffff', [0, 0.243, 0], [0.52, 0.03, 0.18]);
  }));
export const busRest = cached(() =>
  kit((k) => {
    for (const x of [-0.16, 0.17]) for (const s of [-1, 1]) cylZ(k, DARK, x, 0.045, s * 0.087, 0.045, 0.03, 10);
    k.box(DEEP_GLASS, [0, 0.188, 0], [0.53, 0.09, 0.184]);
    for (const x of [-0.17, -0.06, 0.05, 0.16]) for (const s of [-1, 1]) k.box(CREAM, [x, 0.188, s * 0.0925], [0.016, 0.09, 0.004]);
    k.box(CREAM, [-0.08, 0.27, 0], [0.2, 0.035, 0.11]);
    k.box(CREAM, [0, 0.142, 0], [0.545, 0.014, 0.194]);
    headlights(k, 0.272, 0.06, true);
    headlights(k, -0.272, 0.06, false);
    k.as('glow', () => k.box('#ffb84a', [0.268, 0.236, 0], [0.006, 0.026, 0.11]));
  }));
/** One of a tram's cars; `end`: 1 front, 0 middle, −1 back. */
export const tramPaint = cached((l: number) => kit((k) => k.box('#ffffff', [0, 0.095, 0], [l, 0.095, 0.185])));
export const tramRest = cached((l: number, end: number) =>
  kit((k) => {
    k.box(DARK, [0, 0.032, 0], [l * 0.7, 0.04, 0.12]);
    k.box(DEEP_GLASS, [0, 0.18, 0], [l - 0.012, 0.085, 0.178]);
    k.box(CREAM, [0, 0.236, 0], [l, 0.03, 0.18]);
    k.box(CREAM, [0, 0.146, 0], [l + 0.002, 0.014, 0.188]);
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) k.box(CREAM, [(i - 1) * l * 0.3, 0.18, s * 0.09], [0.014, 0.09, 0.004]);
    if (end) {
      k.box(DEEP_GLASS, [end * (l / 2 + 0.015), 0.17, 0], [0.04, 0.09, 0.15]);
      k.box(CREAM, [end * (l / 2 + 0.012), 0.1, 0], [0.04, 0.07, 0.16]);
      headlights(k, end * (l / 2 + 0.034), 0.05, end > 0, 0.09);
      return;
    }
    k.bar(DARK, [-0.06, 0.25, 0], [0.02, 0.32, 0], 0.012);
    k.bar(DARK, [0.02, 0.32, 0], [-0.05, 0.385, 0], 0.012);
    k.box(DARK, [-0.05, 0.388, 0], [0.02, 0.008, 0.13]);
  }));
export const metroPaint = cached((l: number) => kit((k) => k.box('#ffffff', [0, 0.2, 0], [l, 0.31, 0.4])));
export const metroRest = cached((l: number, end: number) =>
  kit((k) => {
    k.box(DARK, [0, 0.03, 0], [l * 0.8, 0.06, 0.31]);
    k.box(CREAM, [0, 0.38, 0], [l * 0.98, 0.045, 0.37]);
    k.as('glow', () => {
      for (let i = 0; i < 4; i++) for (const s of [-1, 1]) k.box('#ffe9ac', [(i - 1.5) * l * 0.23, 0.255, s * 0.203], [l * 0.16, 0.115, 0.006]);
    });
    if (end) headlights(k, end * (l / 2 + 0.004), 0.12, end > 0, 0.14);
    if (end > 0) k.box(DEEP_GLASS, [l / 2, 0.27, 0], [0.012, 0.12, 0.31]);
  }));
/** Somebody on foot (white: takes the colour of their home). */
export const pawn = cached(() =>
  kit((k) => {
    k.cyl('#ffffff', [0, 0, 0], 0.014, 0.036, 0.085, 8);
    k.add(new THREE.SphereGeometry(0.028, 10, 7).translate(0, 0.103, 0), '#ffffff');
  }));
/** A bus stop, along X; the street is on −Z. */
export const busStopPaint = cached(() =>
  kit((k) => {
    k.box('#ffffff', [0, 0.215, 0.09], [0.5, 0.018, 0.16]);
    cylZ(k, '#ffffff', 0.37, 0.32, 0, 0.06, 0.016, 18);
  }));
export const busStopRest = cached(() =>
  kit((k) => {
    k.box(PAVE, [0, 0.02, 0.02], [0.86, 0.035, 0.24]);
    for (const x of [-0.23, 0.23]) k.bar(DARK, [x, 0.03, 0.15], [x, 0.21, 0.15], 0.014);
    k.box('#a9cdd0', [0, 0.125, 0.155], [0.46, 0.14, 0.006]);
    k.box('#b98a5b', [0, 0.075, 0.12], [0.3, 0.014, 0.05]);
    k.bar(DARK, [0.37, 0.03, 0], [0.37, 0.3, 0], 0.014);
    cylZ(k, '#fffaf0', 0.37, 0.32, 0, 0.04, 0.02, 18);
  }));
/** A tram's platform, along X; the track is on −Z. */
export const platformPaint = cached(() =>
  kit((k) => {
    for (const x of [-0.6, 0.6]) k.box('#ffffff', [x, 0.3, 0.03], [0.15, 0.08, 0.016]);
    k.box('#ffffff', [0, 0.27, 0.04], [0.7, 0.018, 0.13]);
  }));
export const platformRest = cached(() =>
  kit((k) => {
    k.box(STONE, [0, 0.03, 0], [1.3, 0.05, 0.15]);
    k.box('#fff3cf', [0, 0.057, -0.06], [1.3, 0.005, 0.016]);
    for (const x of [-0.6, 0.6]) {
      k.bar(DARK, [x, 0.05, 0.03], [x, 0.3, 0.03], 0.014);
      k.box('#fffaf0', [x, 0.3, 0.03], [0.09, 0.03, 0.02]);
    }
    for (const x of [-0.3, 0.3]) k.bar(DARK, [x, 0.05, 0.06], [x, 0.265, 0.06], 0.014);
  }));
/** Holds a tram's wire, over both tracks. */
export const mast = cached(() =>
  kit((k) => {
    k.bar('#5f7a72', [0, 0, 0], [0, 0.44, 0], 0.018);
    k.bar('#5f7a72', [0, 0.41, -0.2], [0, 0.41, 0.2], 0.01);
  }));
/** The way down to the underground. */
export const entrancePaint = cached(() =>
  kit((k) => {
    k.box('#ffffff', [0.03, 0.375, 0], [0.68, 0.03, 0.42], [0, 0, -0.18]);
    k.box('#ffffff', [-0.36, 0.57, 0.3], [0.2, 0.2, 0.035]);
  }));
export const entranceRest = cached(() =>
  kit((k) => {
    k.box(PAVE, [0, 0.012, 0], [0.92, 0.024, 0.8]);
    k.box('#26303a', [0.02, 0.026, 0], [0.56, 0.006, 0.26]);
    for (let i = 0; i < 6; i++) k.box(i % 2 ? '#cfc4ad' : '#b7ab93', [-0.22 + i * 0.075, 0.028, 0], [0.036, 0.006, 0.24]);
    for (const s of [-1, 1]) {
      k.box(CREAM, [0.02, 0.08, s * 0.155], [0.62, 0.13, 0.04]);
      for (const x of [-0.24, 0.3]) k.bar(DARK, [x, 0.1, s * 0.15], [x, 0.36 + (x > 0 ? -0.06 : 0.04), s * 0.15], 0.018);
      // The M on its sign.
      const z = 0.3 + s * 0.02, m = (a: number, b: number, c: number, d: number) => k.bar('#fffaf0', [-0.36 + a, 0.57 + b, z], [-0.36 + c, 0.57 + d, z], 0.022);
      m(-0.05, -0.055, -0.05, 0.055);
      m(0.05, -0.055, 0.05, 0.055);
      m(-0.05, 0.05, 0, -0.01);
      m(0, -0.01, 0.05, 0.05);
    }
    k.box(CREAM, [0.33, 0.08, 0], [0.04, 0.13, 0.35]);
    k.bar(DARK, [-0.36, 0, 0.3], [-0.36, 0.5, 0.3], 0.02);
  }));

/** Flat rectangle on the ground (marks). */
export const TILE_GEO = new THREE.PlaneGeometry(0.92, 0.92).rotateX(-Math.PI / 2);
export const DISC_GEO = new THREE.CircleGeometry(0.42, 20).rotateX(-Math.PI / 2);
export type { V3 };
