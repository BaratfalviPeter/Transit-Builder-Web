/**
 * modelParts — the industry models' common palette and small parts (windows,
 * roofs, lattice masts, planks, people, lamps…), built into a modelKit Kit.
 * `Y` is the top of the usual concrete slab.
 */

import * as THREE from 'three';
import { rnd, type Kit, type V3 } from './modelKit';

export type Dir = 'z+' | 'z-' | 'x-' | 'x+';

export const C = {
  slab: '#d8d2c6', curb: '#ece6da', joint: '#bfb7a8', asphalt: '#6b6761', line: '#e9e3d2',
  brick: '#b98552', brickDark: '#98683d', cream: '#efe6cf', teal: '#3b7d7a', tealDark: '#2b5c5b',
  roof: '#66707a', roofRib: '#565f69', glass: '#a9cbd2', window: '#ffd36b', windowDim: '#e9a94e',
  steel: '#7d828b', pipe: '#9aa0a7', dark: '#2f333a', black: '#1f2125', yellow: '#e8b82e', orange: '#dd6f2c', red: '#c8402f',
  plank: '#dcae72', plankB: '#cc9a5c', wood: '#7a4a2e', pallet: '#b48a5a', card: '#c79a63', tape: '#f1ede2',
  blue: '#4f7fae', white: '#f1ede2', leaf: '#5f7d3a', grass: '#7f8a48', skin: '#e3b48c', rust: '#8f4a2f',
};

const Y = 0.1;
/** A carton's size. */
export const BOX = 0.07;

/** A lit factory window on a wall facing `dir` ('z+', 'z-', 'x-', 'x+'), centred at p. */
export function gridWindow(k: Kit, p: V3, w: number, h: number, dir: Dir, seed: number, nx = 4, ny = 3, bars = C.tealDark): void {
  const alongX = dir[0] === 'z', s = dir[1] === '+' ? 1 : -1;
  const put = (color: string, u: number, v: number, su: number, sv: number, off: number, t: number) =>
    k.box(color, alongX ? [p[0] + u, p[1] + v, p[2] + s * off] : [p[0] + s * off, p[1] + v, p[2] + u], alongX ? [su, sv, t] : [t, sv, su]);
  put(C.cream, 0, 0, w + 0.03, h + 0.03, 0.002, 0.012);
  k.as('glow', () => {
    // Pane columns, lit or dimmer.
    for (let i = 0; i < nx; i++) put(rnd(seed * 7 + i) > 0.35 ? C.window : C.windowDim, -w / 2 + ((i + 0.5) * w) / nx, 0, w / nx, h, 0.007, 0.006);
  });
  for (let i = 1; i < nx; i++) put(bars, -w / 2 + (i * w) / nx, 0, 0.008, h, 0.011, 0.006);
  for (let i = 1; i < ny; i++) put(bars, 0, -h / 2 + (i * h) / ny, w, 0.008, 0.011, 0.006);
  put(C.cream, 0, -h / 2 - 0.018, w + 0.05, 0.016, 0.012, 0.03);
}

/** A cardboard box with tape: centre of its foot at (x, y, z). */
export function carton(k: Kit, x: number, y: number, z: number, s = BOX, color = C.card): void {
  k.box(color, [x, y + s / 2, z], [s, s, s]);
  k.box(C.tape, [x, y + s / 2, z], [s * 0.2, s + 0.002, s + 0.002]);
}

export function pallet(k: Kit, x: number, z: number, w = 0.17, d = 0.17): void {
  k.box(C.pallet, [x, Y + 0.016, z], [w, 0.008, d]);
  for (const s of [-1, 0, 1]) k.box(C.wood, [x + (s * (w - 0.02)) / 2, Y + 0.006, z], [0.018, 0.012, d]);
}

/** A neat stack of planks lying along Z. */
export function planks(k: Kit, x: number, z: number, layers: number, len: number, seed: number, y = Y): void {
  for (const s of [-1, 1]) k.box(C.wood, [x, y + 0.009, z + s * len * 0.32], [0.2, 0.018, 0.022]);
  for (let l = 0; l < layers; l++)
    for (let i = 0; i < 4; i++) {
      const r = rnd(seed * 31 + l * 4 + i);
      k.box(r > 0.5 ? C.plank : C.plankB, [x - 0.0735 + i * 0.049, y + 0.03 + l * 0.026, z + (r - 0.5) * 0.02], [0.045, 0.021, len]);
    }
}

export function person(k: Kit, x: number, z: number, coat: string, hat = C.yellow, y = Y): void {
  k.cyl(C.dark, [x, y, z], 0.0085, 0.0085, 0.028, 6);
  k.cyl(coat, [x, y + 0.026, z], 0.009, 0.0135, 0.03, 7);
  k.add(new THREE.SphereGeometry(0.0095, 7, 5).translate(x, y + 0.066, z), C.skin);
  k.cyl(hat, [x, y + 0.069, z], 0.006, 0.0105, 0.008, 7);
}

export function railing(k: Kit, pts: V3[], h = 0.07): void {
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

/** Gabled building, its ridge along X (centre x, z; standing on y): walls, roof with seams, trim boards. */
export function gable(
  k: Kit,
  x: number, y: number, z: number,
  [w, h, d]: V3,
  rise: number,
  c: { wall: string; foot?: string; roof: string; rib: string; trim?: string },
  over = 0.05,
): void {
  const trim = c.trim ?? C.cream, top = y + h;
  k.wall(c.wall, x, y, z, [w, h, d]);
  if (c.foot) k.box(c.foot, [x, y + 0.025, z], [w + 0.02, 0.05, d + 0.02]);
  k.plate(c.wall, [[-d / 2, 0], [d / 2, 0], [0, rise]], w, [x, top, z], Math.PI / 2);
  const tilt = Math.atan2(rise, d / 2), run = Math.hypot(rise, d / 2) + over;
  for (const s of [-1, 1]) {
    // Down the slope: v = 0 at the ridge.
    const at = (v: number, up: number): [number, number] => [top + rise - Math.sin(tilt) * v + Math.cos(tilt) * up, z + s * (Math.cos(tilt) * v + Math.sin(tilt) * up)];
    const [ry, rz] = at(run / 2, 0.012);
    k.box(c.roof, [x, ry, rz], [w + over * 2, 0.024, run], [s * tilt, 0, 0]);
    const n = Math.max(3, Math.round(w / 0.085));
    const [sy, sz] = at(run / 2, 0.026);
    for (let i = 0; i <= n; i++) k.box(c.rib, [x - w / 2 - over + 0.006 + (i * (w + over * 2 - 0.012)) / n, sy, sz], [0.011, 0.01, run], [s * tilt, 0, 0]);
    const [ty, tz] = at(run / 2, 0.006);
    for (const e of [-1, 1]) k.box(trim, [x + e * (w / 2 + over + 0.005), ty, tz], [0.012, 0.04, run + 0.01], [s * tilt, 0, 0]);
    const [gy, gz] = at(run, 0.004);
    k.box(trim, [x, gy, gz], [w + over * 2 + 0.02, 0.02, 0.016]);
  }
  k.box(c.rib, [x, top + rise + 0.022, z], [w + over * 2 + 0.02, 0.022, 0.05]);
}

/** A four-legged lattice mast standing on p: half-widths at foot and top, height, bays of X bracing. */
export function mast(k: Kit, color: string, p: V3, foot: number, head: number, h: number, bays: number, leg = 0.02, brace = 0.009): void {
  const at = (sx: number, sz: number, u: number): V3 => {
    const r = foot + (head - foot) * u;
    return [p[0] + sx * r, p[1] + h * u, p[2] + sz * r];
  };
  const q: Array<[number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    k.bar(color, at(...a, 0), at(...a, 1), leg);
    for (let j = 0; j < bays; j++) {
      const u = j / bays, v = (j + 1) / bays;
      k.bar(color, at(...a, u), at(...b, v), brace);
      k.bar(color, at(...b, u), at(...a, v), brace);
      k.bar(color, at(...a, v), at(...b, v), brace);
    }
  }
}

/** A lattice girder from a to b (square section, half-width r). */
export function girder(k: Kit, color: string, a: V3, b: V3, r: number, bays: number, leg = 0.012, brace = 0.007): void {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const dir = B.clone().sub(A).normalize();
  const side = new THREE.Vector3(0, 1, 0).cross(dir).normalize().multiplyScalar(r), up = dir.clone().cross(side).normalize().multiplyScalar(r);
  const at = (i: number, u: number): V3 => {
    const v = A.clone().lerp(B, u).addScaledVector(side, i === 0 || i === 3 ? -1 : 1).addScaledVector(up, i < 2 ? -1 : 1);
    return [v.x, v.y, v.z];
  };
  for (let i = 0; i < 4; i++) {
    k.bar(color, at(i, 0), at(i, 1), leg);
    for (let j = 0; j < bays; j++) k.bar(color, at(j % 2 ? i : (i + 1) % 4, j / bays), at(j % 2 ? (i + 1) % 4 : i, (j + 1) / bays), brace);
  }
}

/** Yard lamp: a pole, its arm towards `dir` along X. */
export function lamp(k: Kit, x: number, y: number, z: number, dir = 1, h = 0.34): void {
  k.as('metal', () => {
    k.bar(C.dark, [x, y, z], [x, y + h, z], 0.011);
    k.bar(C.dark, [x, y + h, z], [x + dir * 0.07, y + h + 0.01, z], 0.008);
  });
  k.as('glow', () => k.box('#fff0bd', [x + dir * 0.07, y + h + 0.002, z], [0.035, 0.01, 0.022]));
}

export function barrel(k: Kit, x: number, y: number, z: number, color: string): void {
  k.as('metal', () => {
    k.cyl(color, [x, y, z], 0.033, 0.033, 0.085, 10);
    k.ring(C.dark, [x, y + 0.05, z], 0.033, 0.003, 10);
  });
}

export function crate(k: Kit, x: number, y: number, z: number, s: number, turn = 0): void {
  k.box('#a8794a', [x, y + s / 2, z], [s, s, s], [0, turn, 0]);
  for (const v of [0.08, 0.92]) k.box('#7d5634', [x, y + s * v, z], [s + 0.006, s * 0.14, s + 0.006], [0, turn, 0]);
}

/** A leafy tree (round) or a pine. */
export function tree(k: Kit, x: number, y: number, z: number, h: number, pine = false, seed = 0): void {
  k.cyl('#6a4428', [x, y, z], h * 0.045, h * 0.06, h * 0.35, 6);
  if (pine) for (let i = 0; i < 3; i++) k.cyl(['#3f6338', '#4a7040', '#577f49'][i], [x, y + h * (0.2 + i * 0.24), z], 0.002, h * (0.27 - i * 0.06), h * 0.34, 7, seed + i);
  else for (let i = 0; i < 3; i++) k.add(new THREE.IcosahedronGeometry(h * (0.25 - i * 0.04), 0).rotateY(seed + i).translate(x + (rnd(seed + i) - 0.5) * h * 0.2, y + h * (0.48 + i * 0.17), z + (rnd(seed + i + 9) - 0.5) * h * 0.2), ['#557336', '#5f7d3a', '#6f8d45'][i]);
}

/** Digits as strokes of a seven-segment display. */
const DIGIT: Record<number, string> = { 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd' };
export function digit(k: Kit, n: number, x: number, y: number, z: number, h: number, color = C.white): void {
  const w = h * 0.52, t = h * 0.17;
  const seg: Record<string, [number, number, number, number]> = {
    a: [0, h / 2, w, t], g: [0, 0, w, t], d: [0, -h / 2, w, t],
    b: [w / 2, h / 4, t, h / 2 + t], c: [w / 2, -h / 4, t, h / 2 + t], f: [-w / 2, h / 4, t, h / 2 + t], e: [-w / 2, -h / 4, t, h / 2 + t],
  };
  for (const s of DIGIT[n]) k.box(color, [x + seg[s][0] - (n === 1 ? w / 2 : 0), y + seg[s][1], z], [seg[s][2], seg[s][3], 0.004]);
}
