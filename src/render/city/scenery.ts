/**
 * What is between the city's buildings on the big map: the ground with the
 * streets, the park, the trees (`cityGround`), and the small things only drawn
 * from near: people, lamps, parked cars, flowers (`cityLife`, `cityFeast`).
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rnd, type Geoms, type V3 } from '../modelKit';
import { tree } from '../modelParts';
import { folk } from '../../town/halls';
import { busPaint, busRest, carPaint, carRest, tramPaint, tramRest, van } from '../../town/models';
import { Builder, type Model } from './houses';
import { EDGE, STREET, footprint, streetHalf, type Plan } from './plan';

const CREAM = '#f6efdf', WATER = '#6fc3cb', GOLD = '#e6b64a';
/** The rails round the square run in the lane next to it. */
export const LANE = 0.13;

export function cityGround(p: Plan, tram: boolean): Model {
  const k = new Builder(), { level } = p, dirt = level === 1, h = streetHalf(level);
  const road = dirt ? '#c2a478' : level === 2 ? '#8d877e' : '#6b6a6c';
  k.box(dirt ? '#93ad58' : level === 2 ? '#9cb064' : '#d9cfbb', [0, 0.008, 0], [11, 0.03, 11]);
  for (const v of [-STREET, STREET])
    for (const q of [0, 1])
      k.at([0, 0, 0], (q * Math.PI) / 2, () => {
        k.box(road, [0, 0.03 + q * 0.001, v], [EDGE * 2, 0.012, h * 2]);
        if (dirt) for (const s of [-1, 1]) k.box('#b08f63', [0, 0.037 + q * 0.001, v + s * 0.1], [EDGE * 2, 0.006, 0.05]);
        else for (let x = -EDGE + 0.3; x < EDGE - 0.2; x += 0.42) if (Math.abs(Math.abs(x) - STREET) > 0.45) k.box('#ece4cf', [x, 0.038, v], [0.18, 0.004, 0.02]);
      });
  if (!dirt) for (const X of [-STREET, STREET]) for (const Z of [-STREET, STREET]) for (let q = 0; q < 4; q++) k.at([X, 0.038, Z], (q * Math.PI) / 2, () => { for (let i = 0; i < 5; i++) k.box('#efe8d6', [-0.2 + i * 0.1, 0, h + 0.13], [0.05, 0.004, 0.16]); });
  for (const { r, color } of p.lanes) k.box(color, [(r.x0 + r.x1) / 2, 0.031, (r.z0 + r.z1) / 2], [r.x1 - r.x0, 0.012, r.z1 - r.z0]);
  for (const { r, color, y } of p.grounds) k.box(color, [(r.x0 + r.x1) / 2, y / 2, (r.z0 + r.z1) / 2], [r.x1 - r.x0, y, r.z1 - r.z0]);
  for (const t of p.trees) tree(k, t.x, 0.04, t.z, t.h, t.pine, t.seed);
  if (p.park) park(k, p.park);
  if (p.pond) for (const [r, y, c] of [[0.96, 0.036, '#d9cba6'], [0.88, 0.044, WATER]] as Array<[number, number, string]>) k.cyl(c, [p.pond[0], y - 0.01, p.pond[1]], r, r, 0.02, 16);
  if (tram) {
    // Two rails round the square.
    const R = STREET - LANE;
    for (const t of [-0.04, 0.04]) for (let q = 0; q < 4; q++) k.at([0, 0, 0], (q * Math.PI) / 2, () => {
      k.box('#c9ccd0', [0, 0.041, R + t], [(R - BEND) * 2, 0.006, 0.014]);
      for (let i = 0; i < 4; i++) {
        const a = ((i + 0.5) / 4) * (Math.PI / 2), c = R - BEND, r = BEND + t;
        k.box('#c9ccd0', [c + Math.sin(a) * r, 0.041, c + Math.cos(a) * r], [((Math.PI / 2) * r) / 4 + 0.006, 0.006, 0.014], [0, a, 0]);
      }
    });
  }
  return k.model();
}
/** The radius of the corners the vehicles round the square drive. */
export const BEND = 0.26;

function park(k: Builder, { r, pond, bandstand }: NonNullable<Plan['park']>): void {
  const x = (r.x0 + r.x1) / 2, z = (r.z0 + r.z1) / 2, W = r.x1 - r.x0, D = r.z1 - r.z0;
  for (const s of [-1, 1]) k.box('#e6d9bd', [x, 0.044, z], [Math.hypot(W, D) * 0.84, 0.008, 0.14], [0, s * Math.atan2(D, W), 0]);
  k.cyl('#e6d9bd', [x, 0.04, z], 0.62, 0.62, 0.012, 20);
  if (pond) {
    k.cyl('#cfc4ae', [x, 0.045, z], 0.52, 0.54, 0.03, 18);
    k.cyl(WATER, [x, 0.05, z], 0.47, 0.47, 0.03, 18);
    k.cyl('#eefafa', [x, 0.08, z], 0.01, 0.06, 0.22, 7);
  }
  if (bandstand) k.at([x, 0.05, z], 0, () => {
    k.cyl('#d6cbb6', [0, 0, 0], 0.4, 0.42, 0.08, 8);
    for (let i = 0; i < 8; i++) k.cyl(CREAM, [Math.cos(i * 0.785) * 0.34, 0.08, Math.sin(i * 0.785) * 0.34], 0.018, 0.018, 0.34, 5);
    k.cyl('#4f8a84', [0, 0.42, 0], 0.03, 0.47, 0.22, 8);
    k.cyl(GOLD, [0, 0.64, 0], 0.005, 0.03, 0.1, 6);
  });
}

/** A model of the town's inside as one geometry (its lamps baked in), its white part painted. */
export function merged(list: ReadonlyArray<readonly [Geoms, V3?, number?, number?, string?]>): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [];
  for (const [g, at = [0, 0, 0], turn = 0, s = 1, tint] of list) {
    const m = new THREE.Matrix4().makeRotationY(turn).scale(new THREE.Vector3(s, s, s)).setPosition(at[0], at[1], at[2]), c = tint ? new THREE.Color(tint) : null;
    for (const part of Object.values(g)) {
      const o = part.clone().applyMatrix4(m);
      if (c) {
        const a = o.getAttribute('color');
        for (let i = 0; i < a.count; i++) a.setXYZ(i, a.getX(i) * c.r, a.getY(i) * c.g, a.getZ(i) * c.b);
      }
      out.push(o);
    }
  }
  return mergeGeometries(out, false)!;
}

/** On the square, but not in its fountain nor on the town hall's steps. */
const onSquare = (x: number, z: number): boolean => Math.hypot(x, z - 0.95) > 0.56 && (Math.abs(x) > 0.75 || z > 0.95);

const PEOPLE = 0.32, CAR = 0.78;
export const CARS = ['#d9573f', '#f1ede2', '#4f86b0', '#e3b23c', '#5b9a8b', '#8d6a94'];
const once = <T>(f: () => T) => {
  let v: T | undefined;
  return () => (v ??= f());
};
/** The vehicles that drive round the square, front +x. The car is painted per copy. */
export const carGeo = once(() => merged([[carPaint(), undefined, 0, CAR], [carRest(), undefined, 0, CAR]]));
export const busGeo = once(() => merged([[busPaint(), undefined, 0, 0.8, '#f0a52e'], [busRest(), undefined, 0, 0.8]]));
export const tramGeo = once(() => merged([[tramPaint(0.42), undefined, 0, 0.8, '#e2543d'], [tramRest(0.42, 0), undefined, 0, 0.8]]));

/** People, street lamps, parked cars and flowers. */
export function cityLife(p: Plan): THREE.BufferGeometry {
  const { level } = p, h = streetHalf(level), k = new Builder(), list: Array<readonly [Geoms, V3?, number?, number?, string?]> = [];
  const taken = p.lots.map(footprint), clear = (x: number, z: number, r: number) => !taken.some((f) => x > f.x0 - r && x < f.x1 + r && z > f.z0 - r && z < f.z1 + r) && !p.trees.some((t) => Math.hypot(t.x - x, t.z - z) < r + 0.05);
  const onStreet = (x: number, z: number) => Math.min(Math.abs(Math.abs(x) - STREET), Math.abs(Math.abs(z) - STREET)) < h + 0.03;
  const person = (x: number, z: number, s: number) => {
    if (clear(x, z, -0.08) && !onStreet(x, z)) list.push([folk(Math.floor(rnd(s) * 6)), [x, 0.045, z], rnd(s + 1) * 6, PEOPLE]);
  };
  for (const v of [-STREET, STREET])
    for (let i = 0; i < 12; i++) {
      const u = -4.9 + i * 0.89, side = Math.sign(v), arm = Math.abs(u) > STREET + h + 0.4;
      if (Math.abs(Math.abs(u) - STREET) < h + 0.2) continue;
      for (const [x, z] of [[u, v], [v, u]]) {
        const across = z === v, at = (off: number, along = 0): [number, number] => (across ? [x + along, z + off] : [x + off, z + along]);
        if (level > 1 && i % 2) {
          const [lx, lz] = at(-side * (h + 0.05));
          k.bar('#4a4a55', [lx, 0.03, lz], [lx, 0.45, lz], 0.018);
          k.add(new THREE.IcosahedronGeometry(0.04, 0).translate(lx, 0.48, lz), '#ffe9ad');
        }
        // Parked at the kerb of the streets that lead out (the traffic goes round the square).
        const s = i * 7 + v * 3 + (across ? 0 : 50) + level;
        if (arm && rnd(s) < 0.12 + level * 0.1) {
          const e = rnd(s + 1) < 0.5 ? 1 : -1, [cx, cz] = at(e * (h - 0.1)), turn = (across ? 0 : Math.PI / 2) + (e > 0 ? 0 : Math.PI);
          if (level > 2 && i % 4 === 0) list.push([van(), [cx, 0.036, cz], turn, 0.72]);
          else list.push([carPaint(), [cx, 0.036, cz], turn, CAR, CARS[(i + level) % 6]], [carRest(), [cx, 0.036, cz], turn, CAR]);
        }
        for (let q = 0; q < level; q++) {
          const [px, pz] = at((q % 2 ? 1 : -1) * (h + 0.09), (rnd(s + q * 3) - 0.5) * 0.75);
          person(px, pz, s + q);
        }
      }
    }
  // On the square in front of the town hall, in the park.
  for (let i = 0; i < 6 + level * 6; i++) {
    const x = (rnd(i) - 0.5) * 2.6, z = 0.5 + rnd(i + 40) * 0.85;
    if (onSquare(x, z)) person(x, z, i);
  }
  if (p.park) {
    const { r } = p.park, x = (r.x0 + r.x1) / 2, z = (r.z0 + r.z1) / 2;
    for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) k.add(new THREE.IcosahedronGeometry(0.028, 0).translate(x + Math.cos(i * 1.047) * 0.72 + (rnd(i * 5 + j) - 0.5) * 0.14, 0.07, z + Math.sin(i * 1.047) * 0.72 + (rnd(i * 7 + j) - 0.5) * 0.14), ['#e2543d', '#f2c14b', '#e88fb0'][i % 3]);
    for (let i = 0; i < 16; i++) {
      const u = (rnd(i + 70) - 0.5) * 2.6, v = (rnd(i + 90) - 0.5) * 2.4;
      if (Math.hypot(u, v) > 0.62) person(x + u, z + v, i + 300);
    }
  }
  // (Lamps and flowers are plain geometry, the rest are the town's own models.)
  const own = k.build();
  return merged([[own], ...list]);
}

/** The holiday: garlands over the square and the streets, a crowd, balloons. */
export const cityFeast = (): THREE.BufferGeometry => {
  const k = new Builder(), flags = ['#e2543d', '#f2c14b', '#3b9a94', '#e88fb0'];
  const line = (a: V3, b: V3) => {
    for (let i = 0; i <= 14; i++) {
      const t = i / 14, y = a[1] + (b[1] - a[1]) * t - 0.88 * t * (1 - t);
      k.plate(flags[i % 4], [[-0.05, 0], [0.05, 0], [0, -0.1]], 0.008, [a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t], Math.atan2(-(b[2] - a[2]), b[0] - a[0]));
    }
  };
  const span = (a: V3, b: V3) => {
    for (const p of [a, b]) k.bar('#8a5a38', [p[0], 0.03, p[2]], p, 0.03);
    line(a, b);
  };
  span([-1.42, 0.95, 0.42], [1.42, 0.95, 1.42]);
  span([1.42, 0.95, 0.42], [-1.42, 0.95, 1.42]);
  for (const q of [0, 1, 2, 3]) k.at([0, 0, 0], (q * Math.PI) / 2, () => { for (const x of [-0.8, 0.8]) span([x - 0.2, 0.9, STREET - 0.36], [x + 0.2, 0.9, STREET + 0.36]); });
  ['#e2543d', '#f2c14b', '#4f86b0', '#7fb069', '#e88fb0'].forEach((c, i) => {
    const x = -1.2 + i * 0.6, y = 1.7 + rnd(i) * 1.2, z = 1.25 + rnd(i + 3) * 0.2;
    k.add(new THREE.IcosahedronGeometry(0.13, 1).translate(x, y, z), c);
    k.bar('#ffffff', [x, y - 0.42, z], [x, y - 0.12, z], 0.008);
  });
  const list: Array<readonly [Geoms, V3?, number?, number?]> = [[k.build()]];
  for (let i = 0; i < 130; i++) {
    const x = (rnd(i + 200) - 0.5) * 2.7, z = 0.5 + rnd(i + 340) * 0.88;
    if (onSquare(x, z)) list.push([folk(i % 6), [x, 0.06, z], rnd(i) * 6, PEOPLE]);
  }
  return merged(list);
};
