/**
 * The city's buildings on the big map, one model per plot (plan.ts), in cells,
 * y = 0 the ground plate. Each stands free: walls and windows on all four
 * sides, and nothing sticks out farther than plan.ts `REACH`.
 *
 * The windows are single panes in a geometry of their own (`panes`); its
 * `lamp` (0–1, one per window) says how early it goes dark when power is short.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Kit, rnd, type Geoms, type V3 } from '../modelKit';
import { tree } from '../modelParts';
import type { Lot, Top } from './plan';

/** What a part of the city is drawn of: walls and all, and its window panes. */
export interface Model { body: THREE.BufferGeometry; panes: THREE.BufferGeometry | null }

const CREAM = '#f6efdf', LIT = '#ffd57d', GLASS = '#5d8391', DARK = '#3a3f47', STONE = '#c7bba4', DOOR = '#7a4a34', GOLD = '#e6b64a', COPPER = '#4f8a84';
const WALLS = ['#f0dcae', '#e8b48f', '#d9e0d4', '#f3e8cf', '#c98468', '#e9c987', '#c7d5d8', '#dba79a'];
const TILES = ['#a8573f', '#8d4e3c', '#b87350', '#7a4a3c'], SLATE = ['#5d6b73', '#4f7a78'];
const AWNINGS = ['#c4452f', '#3b7d7a', '#d9902f', '#4f7fae', '#7c9a4a'];
const TOWERS: ReadonlyArray<readonly [string, string]> = [['#dcd8cc', '#3b7d7a'], ['#c08a63', '#e3a72c'], ['#8fa9b3', '#c4452f'], ['#b9c4bd', '#4f7fae'], ['#dba79a', '#8d4a34']];
const pick = <T>(list: readonly T[], seed: number): T => list[Math.floor(rnd(seed) * list.length)];

/** A Kit that also builds window panes. */
export class Builder extends Kit {
  private lamps: number[] = [];
  /** A flat rectangle looking to +z. */
  face(color: string, x: number, y: number, z: number, w: number, h: number): void {
    this.add(new THREE.PlaneGeometry(w, h).translate(x, y, z), color);
  }
  /** A pane of glass; `lit`: somebody has the lamp on. */
  pane(x: number, y: number, z: number, w: number, h: number, seed: number, lit = 0.3): void {
    this.lamps.push(rnd(seed + 0.37));
    this.as('glow', () => this.face(rnd(seed) < lit ? LIT : GLASS, x, y, z, w, h));
  }
  /** A window with its frame on a wall at `z`. */
  win(x: number, y: number, z: number, w: number, h: number, seed: number, lit?: number): void {
    this.face(CREAM, x, y, z + 0.005, w + 0.03, h + 0.03);
    this.pane(x, y, z + 0.01, w, h, seed, lit);
  }
  /** `f` for each of the four sides of a block: `z` = where the wall is, `len` = how long. Side 0 is the front. */
  sides(w: number, d: number, f: (side: number, z: number, len: number) => void): void {
    for (let q = 0; q < 4; q++) this.at([0, 0, 0], (q * Math.PI) / 2, () => f(q, (q % 2 ? w : d) / 2, q % 2 ? d : w));
  }
  /** A pyramid cut off at the top, w × d at its foot. */
  hip(color: string, y: number, w: number, d: number, h: number, narrow: number): void {
    const g = new THREE.CylinderGeometry(narrow, 1, h, 4).toNonIndexed().rotateY(Math.PI / 4).scale(w * Math.SQRT1_2, 1, d * Math.SQRT1_2).translate(0, y + h / 2, 0);
    g.computeVertexNormals(); // (flat sides)
    this.add(g, color);
  }
  model(): Model {
    const g = this.build(), body = [g.matte, g.metal].filter((x) => !!x);
    const panes = g.glow ?? null;
    if (panes) {
      const n = panes.getAttribute('position').count, lamp = new Float32Array(n);
      for (let i = 0; i < n; i++) lamp[i] = this.lamps[Math.floor(i / 6)] ?? 0.4;
      panes.setAttribute('lamp', new THREE.BufferAttribute(lamp, 1));
    }
    return { body: body.length > 1 ? mergeGeometries(body, false)! : body[0]!, panes };
  }
}
const build = (f: (k: Builder) => void): Model => {
  const k = new Builder();
  f(k);
  return k.model();
};
/** A model of the Kit (the town hall…) as a part of the city. */
export function fromKit(g: Geoms): Model {
  const body = [g.matte, g.metal].filter((x) => !!x), panes = g.glow?.clone() ?? null;
  if (panes) panes.setAttribute('lamp', new THREE.BufferAttribute(new Float32Array(panes.getAttribute('position').count).fill(0.4), 1));
  return { body: body.length > 1 ? mergeGeometries(body, false)! : body[0]!, panes };
}

const FLOOR = 0.25;

/** A roof with two slopes falling to the front and the back, its foot at `h`. */
function gable(k: Builder, w: number, d: number, h: number, rise: number, wall: string, roof: string): void {
  const out = 0.045, t = Math.atan2(rise, d / 2), run = Math.hypot(rise, d / 2) + out;
  k.plate(wall, [[-d / 2, 0], [d / 2, 0], [0, rise]], w, [0, h, 0], Math.PI / 2);
  for (const s of [-1, 1]) k.box(roof, [0, h + rise - Math.sin(t) * (run / 2) + 0.014, s * Math.cos(t) * (run / 2)], [w + 0.07, 0.03, run], [s * t, 0, 0]);
  k.box('#6d3c30', [0, h + rise + 0.012, 0], [w + 0.07, 0.03, 0.05]);
}
function chimney(k: Builder, x: number, y: number, z: number, h: number): void {
  k.box('#9c5a40', [x, y + h / 2, z], [0.07, h, 0.07]);
  k.box(CREAM, [x, y + h, z], [0.09, 0.02, 0.09]);
}
function dome(k: Builder, color: string, y: number, r: number): void {
  k.cyl(CREAM, [0, y, 0], r * 0.96, r, 0.12, 14);
  k.add(new THREE.SphereGeometry(r, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, y + 0.12, 0), color);
  k.cyl(GOLD, [0, y + 0.1 + r, 0], 0.005, 0.035, 0.2, 6);
}

function roofOn(k: Builder, l: Lot, h: number, wall: string): void {
  const { w, d, seed: s } = l, tiles = pick(TILES, s + 5);
  const tops: Record<Top, () => void> = {
    gable: () => {
      const rise = d * 0.4, z = d * 0.3, y = h + rise * 0.42;
      gable(k, w, d, h, rise, wall, tiles);
      if (w > 0.46) for (const x of w > 0.72 ? [-0.18, 0.18] : [0]) {
        k.box(wall, [x, y, z], [0.13, 0.15, 0.16]);
        k.win(x, y, z + 0.08, 0.07, 0.08, s + x * 9);
        k.box(tiles, [x, y + 0.085, z + 0.01], [0.17, 0.022, 0.2]);
      }
      chimney(k, (rnd(s + 2) - 0.5) * w * 0.55, h + rise * 0.7, -d * 0.14, rise * 0.3 + 0.16);
    },
    mansard: () => {
      const n = Math.max(1, Math.round(w / 0.24));
      k.hip(pick(SLATE, s + 8), h, w + 0.02, d + 0.02, 0.24, 0.76);
      k.box(CREAM, [0, h + 0.25, 0], [w * 0.78, 0.02, d * 0.78]);
      for (let i = 0; i < n; i++) {
        const x = ((i + 0.5) / n - 0.5) * (w - 0.12);
        k.box(CREAM, [x, h + 0.11, d / 2 - 0.05], [0.1, 0.15, 0.09]);
        k.win(x, h + 0.11, d / 2 - 0.005, 0.06, 0.09, s + i * 3, 0.4);
      }
      chimney(k, (rnd(s + 2) - 0.5) * w * 0.5, h + 0.25, -d * 0.12, 0.14);
    },
    flat: () => {
      k.box(CREAM, [0, h + 0.03, 0], [w + 0.02, 0.06, d + 0.02]);
      k.box('#7b828a', [0, h + 0.063, 0], [w - 0.06, 0.006, d - 0.06]);
      if (rnd(s + 9) < 0.5) {
        k.box('#7f9a4c', [0, h + 0.075, 0], [w * 0.6, 0.025, d * 0.5]);
        k.add(new THREE.IcosahedronGeometry(0.07, 0).translate(w * 0.12, h + 0.14, 0), '#6f8d45');
      } else {
        k.cyl('#9c6b43', [w * 0.12, h + 0.12, -0.05], 0.075, 0.08, 0.15, 8);
        k.cyl('#5d6670', [w * 0.12, h + 0.27, -0.05], 0.005, 0.09, 0.06, 8);
      }
    },
    dome: () => {
      k.hip(pick(SLATE, s + 8), h, w + 0.02, d + 0.02, 0.16, 0.84);
      dome(k, COPPER, h + 0.15, Math.min(w, d) * 0.36);
    },
  };
  tops[l.top]();
}

/** A town house, two floors and up. */
const house = (l: Lot): Model =>
  build((k) => {
    const { w, d, floors, seed: s } = l, wall = pick(WALLS, s), h = floors * FLOOR + 0.06;
    k.wall(wall, 0, 0, 0, [w, h, d], 0.84);
    k.box(CREAM, [0, h, 0], [w + 0.04, 0.035, d + 0.04]);
    k.box(CREAM, [0, FLOOR + 0.055, 0], [w + 0.018, 0.02, d + 0.018]);
    k.sides(w, d, (side, z, len) => {
      const n = Math.max(1, Math.round(len / 0.2));
      for (let f = side === 0 ? 1 : 0; f < floors; f++)
        for (let i = 0; i < n; i++) k.win(((i + 0.5) / n - 0.5) * (len - 0.04), 0.06 + FLOOR * (f + 0.5), z, 0.085, 0.13, s * 7 + f * 13 + i + side * 31);
    });
    const z = d / 2;
    if (floors > 3) for (let f = 2; f < floors; f += 2) {
      k.box(CREAM, [0, 0.03 + FLOOR * f, z + 0.04], [0.2, 0.014, 0.08]);
      k.box(DARK, [0, 0.065 + FLOOR * f, z + 0.078], [0.2, 0.05, 0.006]);
    }
    if (l.shop) {
      const c = pick(AWNINGS, s + 3), m = Math.max(3, Math.round((w - 0.06) / 0.09)), wide = w - 0.06;
      k.face(CREAM, -0.06, 0.13, z + 0.005, w - 0.2, 0.18);
      k.pane(-0.06, 0.13, z + 0.01, w - 0.24, 0.15, s + 1, 1);
      k.face(DARK, w / 2 - 0.09, 0.12, z + 0.01, 0.08, 0.2);
      for (let i = 0; i < m; i++) k.box(i % 2 ? CREAM : c, [((i + 0.5) / m - 0.5) * wide, 0.25, z + 0.07], [wide / m, 0.014, 0.14], [0.42, 0, 0]);
    } else {
      k.face(DOOR, 0, 0.12, z + 0.01, 0.1, 0.2);
      if (w > 0.42) for (const e of [-1, 1]) k.win(e * (w / 2 - 0.1), 0.15, z, 0.08, 0.12, s + e);
    }
    roofOn(k, l, h, wall);
  });

/** A house with a garden. */
const cottage = (l: Lot): Model =>
  build((k) => {
    const { w, d, floors, seed: s } = l, wall = pick(WALLS, s + 1), h = floors > 1 ? 0.46 : 0.27, rise = 0.23;
    k.wall(wall, 0, 0, 0, [w, h, d], 0.88);
    k.box('#a59a86', [0, 0.02, 0], [w + 0.02, 0.04, d + 0.02]);
    gable(k, w, d, h, rise, wall, pick(TILES, s + 2));
    k.sides(w, d, (side, z, len) => {
      for (let f = 0; f < floors; f++) for (const u of side % 2 ? [0] : [-0.32, 0.32]) k.win(u * len, 0.15 + f * 0.22, z, 0.09, 0.1, s + f * 5 + u * 9 + side);
    });
    k.face(DOOR, 0, 0.11, d / 2 + 0.01, 0.09, 0.19);
    chimney(k, w * 0.25, h + rise * 0.55, -0.08, 0.2);
    // The path from its door, and a hedge or a fence at the front of the garden.
    k.box('#e2d6bd', [0, 0.004, d / 2 + 0.08], [0.11, 0.01, 0.16]);
    for (const e of [-1, 1]) k.box(rnd(s + 6) < 0.5 ? '#5f7d3a' : CREAM, [e * (w / 4 + 0.05), 0.035, d / 2 + 0.14], [w / 2 - 0.04, 0.07, 0.035]);
  });

const TOWER_FLOOR = 0.2;
const tower = (l: Lot): Model =>
  build((k) => {
    const { w, floors, seed: s } = l, [wall, trim] = pick(TOWERS, s), h = 0.4 + floors * TOWER_FLOOR, foot = w + 0.08;
    k.wall('#4d5761', 0, 0, 0, [foot, 0.3, foot], 0.9);
    k.box(trim, [0, 0.32, 0], [foot + 0.02, 0.035, foot + 0.02]);
    k.wall(wall, 0, 0.3, 0, [w, h - 0.3, w], 0.88);
    k.box(CREAM, [0, h + 0.015, 0], [w + 0.05, 0.05, w + 0.05]);
    k.sides(w, w, (side, z, len) => {
      const n = Math.round(len / 0.17);
      k.pane(0, 0.15, foot / 2 + 0.005, len - 0.02, 0.2, s + side, 1);
      for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) k.pane(((i + 0.5) / n - 0.5) * (len - 0.06), 0.45 + f * TOWER_FLOOR, z + 0.005, (len - 0.06) / n - 0.035, 0.14, s + f * 9 + i * 5 + side * 77);
      k.box(trim, [len / 2 - 0.01, h / 2 + 0.15, z - 0.01], [0.04, h - 0.3, 0.04]);
    });
    if (l.top === 'mansard') {
      k.wall(wall, 0, h, 0, [w * 0.66, 0.4, w * 0.66]);
      k.cyl(trim, [0, h + 0.4, 0], 0.01, w * 0.5, 0.4, 4, Math.PI / 4);
      k.bar(GOLD, [0, h + 0.75, 0], [0, h + 1.15, 0], 0.02);
    } else if (l.top === 'dome') {
      dome(k, trim, h + 0.04, w * 0.38);
    } else {
      k.box('#7f9a4c', [0, h + 0.05, 0], [w * 0.8, 0.04, w * 0.8]);
      for (const e of [-1, 1]) tree(k, e * w * 0.2, h + 0.06, 0, 0.28, false, s + e);
    }
  });

const church = (l: Lot): Model =>
  build((k) => {
    // Its nave behind, the steeple at the front.
    const { w, d } = l, s = w / 0.68, fine = l.w > 0.86, wall = '#f6efdf', roof = fine ? COPPER : '#8d4e3c', nave = d - 0.36 * s;
    const front = d / 2 - 0.18 * s, back = -d / 2 + nave / 2;
    k.at([0, 0, back], Math.PI / 2, () => {
      k.wall(wall, 0, 0, 0, [nave, 0.5 * s, w], 0.88);
      k.box(STONE, [0, 0.025, 0], [nave + 0.02, 0.05, w + 0.02]);
      gable(k, nave, w, 0.5 * s, 0.32 * s, wall, roof);
      for (const e of [0, Math.PI]) k.at([0, 0, 0], e, () => { for (let i = -1; i < 2; i++) k.win(i * nave * 0.3, 0.28 * s, w / 2, 0.08 * s, 0.24 * s, i + e, 0.5); });
    });
    k.at([0, 0, front], 0, () => {
      const t = 0.36 * s;
      k.wall(wall, 0, 0, 0, [t, 1.05 * s, t], 0.88);
      k.box('#d9c9a4', [0, 1.06 * s, 0], [t * 1.14, 0.04, t * 1.14]);
      k.cyl(roof, [0, 1.08 * s, 0], 0.005, 0.27 * s, 0.75 * s, 4, Math.PI / 4);
      k.bar(GOLD, [0, 1.78 * s, 0], [0, 2 * s, 0], 0.018);
      k.box(GOLD, [0, 1.93 * s, 0], [0.018, 0.018, 0.1]);
      k.box(GOLD, [0, 1.93 * s, 0], [0.1, 0.018, 0.018]);
      k.face(DOOR, 0, 0.14 * s, t / 2 + 0.01, 0.13 * s, 0.26 * s);
      k.sides(t, t, (side, z) => k.win(0, 0.85 * s, z, 0.1 * s, 0.18 * s, side, 0));
    });
  });

const school = (l: Lot): Model =>
  build((k) => {
    const { w, d } = l, brick = '#c98468', h = 0.62;
    k.wall(brick, 0, 0, 0, [w, h, d - 0.1], 0.86);
    k.box(CREAM, [0, h, 0], [w + 0.04, 0.035, d - 0.06]);
    k.hip('#5d6b73', h, w + 0.03, d - 0.07, 0.2, 0.72);
    k.sides(w, d - 0.1, (side, z, len) => {
      const n = Math.round(len / 0.21);
      for (let f = 0; f < 2; f++) for (let i = 0; i < n; i++) {
        const x = ((i + 0.5) / n - 0.5) * (len - 0.06);
        if (side || Math.abs(x) > 0.3) k.win(x, 0.17 + f * 0.27, z, 0.1, 0.15, i + f * 8 + side * 17, 0.4);
      }
    });
    // The entrance under a gable of its own, a little turret on the roof.
    k.at([0, 0, d / 2 - 0.07], 0, () => {
      k.wall('#d89a7c', 0, 0, 0, [0.5, 0.74, 0.14], 0.88);
      k.plate('#5d6b73', [[-0.29, 0], [0.29, 0], [0, 0.2]], 0.16, [0, 0.74, 0]);
      k.face(DOOR, 0, 0.15, 0.08, 0.14, 0.28);
      for (const x of [-0.15, 0, 0.15]) k.win(x, 0.5, 0.07, 0.09, 0.16, x * 7, 0.5);
    });
    k.cyl(CREAM, [0, h + 0.2, 0], 0.1, 0.1, 0.2, 8);
    k.cyl(COPPER, [0, h + 0.4, 0], 0.01, 0.14, 0.18, 8);
  });

const MODELS: Record<Lot['kind'], (l: Lot) => Model> = { house, cottage, tower, church, school };
/** The building of a plot, as if it stood at the origin with its front to +z. */
export const lotModel = (l: Lot): Model => MODELS[l.kind](l);

/** Its plot before that: the slab, the posts and beams of the first floor, some planks. */
export const siteModel = (l: Lot): Model =>
  build((k) => {
    const { w, d } = l, x = w / 2 - 0.03, z = d / 2 - 0.03, BEAM = '#dba766';
    k.box('#cfc8b8', [0, 0.02, 0], [w, 0.04, d]);
    for (const X of [-x, x]) for (const Z of [-z, z]) k.bar(BEAM, [X, 0.03, Z], [X, 0.36, Z], 0.026);
    for (const s of [-1, 1]) {
      k.bar(BEAM, [-x, 0.35, s * z], [x, 0.35, s * z], 0.024);
      k.bar(BEAM, [s * x, 0.35, -z], [s * x, 0.35, z], 0.024);
    }
    if (rnd(l.seed) < 0.5) k.wall('#d9b48a', 0, 0.03, -z, [w - 0.08, 0.2, 0.04]);
    for (let i = 0; i < 4; i++) k.box(i % 2 ? BEAM : '#c98f52', [-0.06 + (i % 2) * 0.07, 0.055 + Math.floor(i / 2) * 0.03, 0.02], [0.06, 0.026, d * 0.5]);
  });

/** Move a model to where it stands, `y` up. */
export function placed(m: Model, [x, y, z]: V3, turn = 0, s = 1): Model {
  const at = new THREE.Matrix4().makeRotationY(turn).scale(new THREE.Vector3(s, s, s)).setPosition(x, y, z);
  return { body: m.body.clone().applyMatrix4(at), panes: m.panes?.clone().applyMatrix4(at) ?? null };
}
export function together(list: readonly Model[]): Model {
  const panes = list.map((m) => m.panes).filter((x) => !!x);
  return { body: mergeGeometries(list.map((m) => m.body), false)!, panes: panes.length ? mergeGeometries(panes, false)! : null };
}
