/**
 * ground — the earth of the mine's cutaway: what is dug out of it (`Digs`),
 * the cut rock face with its layers and coal, the hollows behind it, and a
 * small picture of the lamps' light. Made a territory (chunk) at a time, so
 * the mine can go down for ever.
 *
 * World units: a cell is S; x 0 is the middle of the block, y 0 the grass,
 * z 0 the cut face, the hollows reach back to BACK.
 */

import * as THREE from 'three';
import { REACH, TERRITORY, type Feature, type Gallery, type MineSide, type MineSim, type Theme } from '../sim/mine';
import { rnd, type V3 } from '../render/modelKit';

export const S = 1.5;
export const X0 = -16.5;
export const X1 = 16.5;
export const BACK = -2.4;
/** The back of the block. */
export const ZB = -7.5;
/** The shaft's sides. */
export const SHAFT: readonly [number, number] = [-4.5, -1.5];
/** A chunk's height. */
export const CH = TERRITORY * S;

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const ease = (x: number) => {
  const u = clamp(x);
  return u * u * (3 - 2 * u);
};
export const mix = (a: number, b: number, u: number) => a + (b - a) * u;
export const mod = (a: number, n: number) => ((a % n) + n) % n;
const noise = (x: number, y: number) => Math.sin(x * 1.7 + y * 0.6) * 0.5 + Math.sin(x * 0.63 - y * 1.9 + 2) * 0.35 + Math.sin(x * 3.1 + y * 2.7 + 5) * 0.15;

/** World x of a place `d` cells off the shaft; world y of a row's floor. */
export const xAt = (side: MineSide, d: number) => (side === 'R' ? SHAFT[1] + d * S : SHAFT[0] - d * S);
export const floorOf = (row: number) => -(row + 1) * S;
export const dirOf = (side: MineSide) => (side === 'R' ? 1 : -1);

// ---------------------------------------------------------------- what is dug

export interface Room {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  rough?: number;
  round?: number;
}
export type Lamp = [x: number, y: number, r: number, color: string, k: number];

const span = (side: MineSide, a: number, b: number): [number, number] => {
  const p = xAt(side, a), q = xAt(side, b);
  return p < q ? [p, q] : [q, p];
};

/** The rest room (left of the shaft, first level). */
export const REST_ROOM: Room = { x0: -15, x1: -10.6, y0: -3, y1: -0.95, round: 0.7 };

/** Cells a gallery needs for its crew and a cart / for a cutting machine too. */
const SPACE = 2.2;
const SPACE_CUTTER = 3.3;
/**
 * How long a gallery is drawn (cells). A seam right by the shaft leaves no
 * room for people and machines: there they have dug a bit further into it.
 * Only the picture: from there on it grows to the seam's end just the same.
 */
export function lengthOf(mine: MineSim, g: Gallery): number {
  const f = mine.next(g.side, g.row), room = g.cutter ? SPACE_CUTTER : SPACE;
  if (f?.kind !== 'seam' || f.a >= room) return g.len;
  return g.len <= f.a ? (g.len * room) / f.a : mix(room, f.a + f.n, (g.len - f.a) / f.n);
}

/** A mole lives at the end of the first level, until a gallery gets there. */
export const MOLE: Room = { x0: 12.7, x1: 13.9, y0: -2.95, y1: -1.9, round: 0.5 };
export const moleHome = (mine: MineSim) => (mine.gallery('R', mine.ground(0).lanes[0])?.goal ?? 0) < 9;

/** Everything hollow, and the seams / pockets still in the rock, between two rows. */
export class Digs {
  readonly rooms: Room[] = [];
  readonly lamps: Lamp[] = [];
  readonly seams: Feature[] = [];
  private readonly themes = new Map<number, Theme>();
  constructor(private readonly mine: MineSim, from: number, to: number) {
    const depth = mine.shaft;
    this.rooms.push({ x0: SHAFT[0], x1: SHAFT[1], y0: -depth * S - 0.6, y1: 3 });
    for (let y = -1; y > -depth * S; y -= 3.5) if (y > -to * S && y < -from * S + 3) this.lamps.push([-3, y, 3, '#ffcf96', 0.8]);
    if (mine.rest && from < 4) {
      this.rooms.push(REST_ROOM, { x0: -11, x1: SHAFT[0] + 0.1, y0: -3, y1: -1.5 });
      this.lamps.push([-12.7, -1.5, 3.6, '#ffc070', 1.9], [-9, -1.85, 3, '#ffb45e', 1.4], [-6.2, -1.85, 3, '#ffb45e', 1.4]);
    }
    if (from < 4 && moleHome(mine)) {
      this.rooms.push(MOLE);
      this.lamps.push([13.3, -2.4, 1.2, '#ffc070', 1.2]);
    }
    for (const g of mine.galleries.values()) {
      const len = lengthOf(mine, g);
      if (g.row < from || g.row >= to || len <= 0.02) continue;
      const y = floorOf(g.row), [x0, x1] = span(g.side, -0.1, len);
      this.rooms.push({ x0, x1, y0: y, y1: y + S });
      const caves = mine.along(g.side, g.row).filter((f) => f.kind === 'pocket' && mine.isOpen(f));
      for (let d = 1; d < len - 0.3; d += 2) if (!caves.some((f) => d > f.a - 0.3 && d < f.a + f.n)) this.lamps.push([xAt(g.side, d), y + 1.15, 3, '#ffb45e', 1.4]);
      this.lamps.push([xAt(g.side, Math.max(0.3, len - 0.5)), y + 1, 2.6, '#ffd9a0', 1]);
      for (const f of mine.along(g.side, g.row)) {
        if (f.kind === 'seam') {
          const end = Math.min(len, f.a + f.n);
          if (end <= f.a + 0.02 || mine.left(f) >= f.coal) continue;
          const [a, b] = span(f.side, f.a - 0.15, end);
          this.rooms.push({ x0: a, x1: b, y0: y, y1: y + f.high * S, round: 0.6, rough: 0.16 });
          for (let d = f.a + 0.8; d < end; d += 2) this.lamps.push([xAt(f.side, d), y + f.high * S - 0.5, 3.2, '#ffb45e', 1.1]);
        } else if (mine.isOpen(f)) {
          const [a, b] = span(f.side, f.a - 0.1, f.a + f.n), m = (a + b) / 2, r = 1.6 + (b - a) * 0.35;
          this.rooms.push({ x0: a, x1: b, y0: y, y1: y + f.high * S, rough: 0.3, round: 1 });
          if (f.holds === 'crystal') this.lamps.push([m - 0.8, y + 0.9, r, '#7a68ff', 0.8], [m + 0.9, y + 0.7, r, '#35c4b4', 0.6]);
          else if (f.holds === 'water') this.lamps.push([m, y + 1, r, '#5fb8d8', 1.3]);
          else for (const u of [0.22, 0.78]) this.lamps.push([a + (b - a) * u, y + 1.2, r, '#ffc98a', 0.7]);
        }
      }
    }
    for (let t = Math.floor(from / TERRITORY); t * TERRITORY < to; t++) {
      if (t < 0) continue;
      const g = mine.ground(t);
      this.themes.set(t, g.theme);
      // (Nobody knows what is under the ground not bought yet.)
      if (t < mine.owned) this.seams.push(...g.features.filter((f) => f.kind === 'seam'));
    }
  }

  /** > 0 in a hollow (about the distance to its edge). */
  field(x: number, y: number): number {
    let best = -99;
    for (const r of this.rooms) {
      if (x < r.x0 - 2 || x > r.x1 + 2 || y < r.y0 - 2 || y > r.y1 + 2) continue;
      const R = r.round ?? 0.45;
      let d = Math.min(x - r.x0, r.x1 - x, y - r.y0, r.y1 - y);
      const cx = Math.max(r.x0 + R - x, x - r.x1 + R, 0), cy = Math.max(y - r.y1 + R, 0);
      if (cx > 0 && cy > 0) d = Math.min(d, R - Math.hypot(cx, cy));
      d += noise(x * 1.6, y * 1.6) * (r.rough ?? 0.13) * clamp((y - r.y0 - 0.25) / 0.5);
      if (d > best) best = d;
    }
    return best;
  }

  /** > 0 inside a coal seam. */
  seam(x: number, y: number): number {
    let best = -9;
    for (const f of this.seams) {
      const [a, b] = span(f.side, f.a, f.a + f.n + 0.25), u = (x - a) / (b - a);
      if (u < 0 || u > 1) continue;
      const h = (f.high * S) / 2 + 0.12;
      best = Math.max(best, h * Math.min(1, u * 6 + 0.35, (1 - u) * 6 + 0.35) + noise(x * 1.1, y * 0.4) * 0.14 - Math.abs(y - floorOf(f.row) - h + 0.08));
    }
    return best;
  }

  /** How well known the rock is there: 1 by the hollows, less further off, least in ground not bought. */
  known(x: number, y: number): number {
    let d = 99;
    for (const r of this.rooms) d = Math.min(d, Math.hypot(Math.max(r.x0 - x, x - r.x1, 0), Math.max(r.y0 - y, y - r.y1, 0)));
    const near = clamp((3.1 + noise(x * 0.9, y * 0.9) * 0.55 - d) / 0.7);
    return Math.max(near, y > -this.mine.owned * CH + noise(x, 3) * 0.3 ? 0.62 : 0);
  }

  /** The rock's colour; `fog`: darker where it is unknown. */
  rock(x: number, y: number, seed: number, out: THREE.Color, fog = true): THREE.Color {
    out.set(this.layer(x, y));
    const e = fog ? this.known(x, y) : 1;
    if (this.seam(x, y) > 0) out.set(rnd(seed) > 0.6 ? '#3a3a42' : '#2a2a31');
    out.multiplyScalar(0.93 + rnd(seed * 1.7) * 0.15);
    if (e < 1) out.lerp(cU.set('#4a4350').multiplyScalar(0.92 + rnd(seed) * 0.16), (1 - e) * 0.88);
    return out;
  }
  layer(x: number, y: number): string {
    const w = y + noise(x * 0.35, 1) * 0.35, t = Math.max(0, Math.floor(-w / CH));
    if (t === 0) return TOP.find(([b]) => w > b)![1];
    const pal = LAYERS[this.themes.get(t) ?? 'slate'], v = -w / CH - t;
    // Layers of uneven thickness.
    let i = 0, at = 0;
    while (i < 11 && (at += 0.05 + rnd(t * 13 + i) * 0.09) < v) i++;
    return pal[(i + t) % pal.length];
  }
}
const cU = new THREE.Color();

/** The layers of the first territory: [down to y, colour]. */
const TOP: Array<[number, string]> = [
  [-0.55, '#8a5f3d'], [-1.35, '#b98a58'], [-3.6, '#c9a06d'], [-4.3, '#b98f6a'], [-6.9, '#a98468'], [-7.6, '#bfa184'], [-10.4, '#94796b'], [-11.1, '#a78c7c'], [-13.1, '#8d7466'], [-Infinity, '#a3826a'],
];
const LAYERS: Record<Theme, string[]> = {
  clay: ['#c9a06d', '#b98f6a', '#a98468', '#bfa184'],
  sand: ['#c99f68', '#b5834f', '#d6b384', '#ab7748', '#c08d5c'],
  slate: ['#80808e', '#6a6c7b', '#8f8b97', '#5d6071', '#767888'],
  crystal: ['#7b6a92', '#665980', '#8d7daa', '#594f71', '#746590'],
  hot: ['#8c4c3a', '#6d3932', '#a85d3e', '#59302f', '#7e4435'],
};

// ---------------------------------------------------------------- the light under ground

/** Chunks in the window that is drawn (and lit) at once. */
export const WINDOW = 3;
const LW = 220;
const LH = 340;
/** A picture of the lamps' light in the (x, y) plane, and where it lies: [y of its bottom, its height]. */
export class LightMap {
  private readonly data = new Float32Array(LW * LH * 4);
  readonly map = { value: new THREE.DataTexture(this.data, LW, LH, THREE.RGBAFormat, THREE.FloatType) };
  readonly area = { value: new THREE.Vector2(-CH, CH) };
  constructor() {
    this.map.value.minFilter = this.map.value.magFilter = THREE.LinearFilter;
  }
  bake(digs: Digs, top: number, bottom: number): void {
    const { data } = this, h = top - bottom, qx = (X1 - X0) / LW, qy = h / LH;
    this.area.value.set(bottom, h);
    data.fill(0);
    const solid = new Uint8Array(LW * LH);
    for (let j = 0; j < LH; j++) for (let i = 0; i < LW; i++) if (digs.field(X0 + (i + 0.5) * qx, bottom + (j + 0.5) * qy) < -0.12) solid[j * LW + i] = 1;
    const c = new THREE.Color();
    for (const [lx, ly, r, color, k] of digs.lamps) {
      if (ly - r > top || ly + r < bottom) continue;
      c.set(color);
      const li = (lx - X0) / qx, lj = (ly - bottom) / qy;
      for (let j = Math.max(0, Math.floor(lj - r / qy)); j < Math.min(LH, lj + r / qy); j++)
        for (let i = Math.max(0, Math.floor(li - r / qx)); i < Math.min(LW, li + r / qx); i++) {
          const d = Math.hypot((i + 0.5 - li) * qx, (j + 0.5 - lj) * qy) / r;
          if (d >= 1) continue;
          let a = (1 - d) ** 2 * (1 + d) * k;
          for (let s = 1; s <= 7; s++) if (solid[clamp(Math.floor(lj + ((j - lj) * s) / 7.5), 0, LH - 1) * LW + clamp(Math.floor(li + ((i - li) * s) / 7.5), 0, LW - 1)]) a *= 0.7;
          const o = (j * LW + i) * 4;
          data[o] += c.r * a;
          data[o + 1] += c.g * a;
          data[o + 2] += c.b * a;
        }
    }
    this.map.value.needsUpdate = true;
  }
  /** The material gets this light instead of the sun's where it is under ground. */
  light<M extends THREE.MeshStandardMaterial>(m: M): M {
    m.onBeforeCompile = (s) => {
      s.uniforms.lampMap = this.map;
      s.uniforms.lampArea = this.area;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vMine;')
        .replace(
          '#include <fog_vertex>',
          `#include <fog_vertex>
          vec4 minePos = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            minePos = instanceMatrix * minePos;
          #endif
          vMine = (modelMatrix * minePos).xyz;`,
        );
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vMine; uniform sampler2D lampMap; uniform vec2 lampArea;')
        .replace(
          '#include <opaque_fragment>',
          `float under = smoothstep(0.15, -0.7, vMine.y) * smoothstep(0.06, -0.08, vMine.z);
          vec3 lamp = texture2D(lampMap, vec2((vMine.x - (${X0.toFixed(1)})) / ${(X1 - X0).toFixed(1)}, (vMine.y - lampArea.x) / lampArea.y)).rgb;
          outgoingLight = outgoingLight * mix(vec3(1.0), vec3(0.25, 0.26, 0.36), under) + diffuseColor.rgb * lamp * under * (1.05 + 0.35 * normal.z);
          #include <opaque_fragment>`,
        );
    };
    return m;
  }
  dispose(): void {
    this.map.value.dispose();
  }
}

// ---------------------------------------------------------------- the rock

const Q = 0.4;
const NX = Math.round((X1 - X0) / Q);
const NY = Math.round(CH / Q);
const QX = (X1 - X0) / NX;
const QY = CH / NY;
/** The cut face isn't quite flat. */
export const faceZ = (x: number, y: number) => noise(x * 0.8, y * 0.8) * 0.13 + (rnd(Math.round(x * 5) * 31 + Math.round(y * 5) * 17) - 0.5) * 0.1;

function geometry(pos: number[], col: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

export interface Rock {
  front: THREE.BufferGeometry;
  cave: THREE.BufferGeometry;
  /** Lumps of coal standing out of the seams. */
  lumps: THREE.Matrix4[];
}

/** Chunk `t` of the block; `solid`: as if nothing had been dug (the lid that slides off when the mine opens). */
export function rockOf(digs: Digs, t: number, solid = false): Rock {
  const fp: number[] = [], fc: number[] = [], cp: number[] = [], cc: number[] = [];
  const c = new THREE.Color(), warm = new THREE.Color('#ffe2b0');
  const f = (x: number, y: number) => (solid ? -9 : digs.field(x, y));
  const J = t * NY, V: number[][] = [];
  for (let i = 0; i <= NX; i++) V[i] = Array.from({ length: NY + 1 }, (_, j) => f(X0 + i * QX, -(J + j) * QY));
  /** The side of an opening, from the face to its back wall. */
  const wall = (p: [number, number], q: [number, number]) => {
    const N = 4, at = ([x, y]: [number, number], s: number): V3 => [x, y, mix(faceZ(x, y), BACK - 0.1, s / N)];
    for (let s = 0; s < N; s++) {
      digs.rock((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, Math.round(p[0] * 9 + s * 3 + p[1]), c, false);
      if (s === 0) c.lerp(warm, 0.1);
      const A = at(p, s), B = at(q, s), C = at(q, s + 1), D = at(p, s + 1);
      for (const v of [A, B, C, A, C, D]) {
        cp.push(...v);
        cc.push(c.r, c.g, c.b);
      }
    }
  };
  for (let i = 0; i < NX; i++)
    for (let jj = 0; jj < NY; jj++) {
      const j = J + jj;
      const corners = ([[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]] as const).map(([a, b]): [number, number, number] => {
        const v = V[a][b - J], free = v < -0.75 && a > 0 && a < NX && b > 0 ? 0.6 : 0;
        return [X0 + a * QX + (rnd(a * 7 + b * 131) - 0.5) * QX * free, -b * QY + (rnd(a * 17 + b * 57) - 0.5) * QY * free, v];
      });
      const poly: Array<[number, number]> = [];
      let out: [number, number] | null = null, first: [number, number] | null = null;
      for (let k = 0; k < 4; k++) {
        const a = corners[k], b = corners[(k + 1) % 4];
        if (a[2] <= 0) poly.push([a[0], a[1]]);
        if (a[2] <= 0 !== b[2] <= 0) {
          const u = a[2] / (a[2] - b[2]), p: [number, number] = [mix(a[0], b[0], u), mix(a[1], b[1], u)];
          poly.push(p);
          if (a[2] <= 0) out = p;
          else if (out) {
            wall(out, p);
            out = null;
          } else first = p;
        }
      }
      if (out && first) wall(out, first);
      if (poly.length === 4 && (i + j) % 2) poly.push(poly.shift()!);
      for (let k = 1; k + 1 < poly.length; k++) {
        const T = [poly[0], poly[k], poly[k + 1]];
        const mx = (T[0][0] + T[1][0] + T[2][0]) / 3, my = (T[0][1] + T[1][1] + T[2][1]) / 3;
        if (solid) c.set(digs.layer(mx, my)).multiplyScalar(0.93 + rnd(i * 97 + j * 13 + k) * 0.15);
        else digs.rock(mx, my, i * 97 + j * 13 + k, c);
        for (const [x, y] of T) {
          fp.push(x, y, faceZ(x, y));
          fc.push(c.r, c.g, c.b);
        }
      }
    }
  const lumps: THREE.Matrix4[] = [];
  if (!solid) {
    // The back walls.
    const q = 0.5, bz = (x: number, y: number) => BACK + noise(x * 1.3 + 4, y * 1.3) * 0.16 + (rnd(Math.round(x * 8) * 7 + Math.round(y * 8) * 13) - 0.5) * 0.14;
    for (let x = X0; x < X1; x += q)
      for (let y = -(t + 1) * CH; y < -t * CH; y += q) {
        if (f(x + q / 2, y + q / 2) < -0.6) continue;
        for (const T of [[[x, y], [x + q, y], [x + q, y + q]], [[x, y], [x + q, y + q], [x, y + q]]]) {
          digs.rock((T[0][0] + T[1][0] + T[2][0]) / 3, (T[0][1] + T[1][1] + T[2][1]) / 3, x * 13 + y * 7, c, false).multiplyScalar(0.72);
          for (const [a, b] of T) {
            cp.push(a, b, bz(a, b));
            cc.push(c.r, c.g, c.b);
          }
        }
      }
    const put = (x: number, y: number, z: number, s: number, i: number) =>
      lumps.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(i) * 6, rnd(i + 1) * 6, 0)), new THREE.Vector3(s, s * 0.85, s * 0.75)));
    for (const m of digs.seams) {
      if (Math.floor(m.row / TERRITORY) !== t) continue;
      const [a, b] = span(m.side, m.a, m.a + m.n), y0 = floorOf(m.row), h = m.high * S;
      for (let i = 0; i < m.n * 45; i++) {
        const x = mix(a, b, rnd(i * 3.3)), y = y0 + rnd(i * 7.1) * h;
        if (x < X0 + 0.2 || x > X1 - 0.2 || digs.seam(x, y) < 0.12 || f(x, y) > -0.12) continue;
        put(x, y, faceZ(x, y) - 0.01, 0.1 + rnd(i) * 0.15, i);
      }
    }
  }
  return { front: geometry(fp, fc), cave: geometry(cp, cc), lumps };
}

/** Lumps on the face being worked (inside the gallery), `x` its place. */
export function faceLumps(x: number, y0: number, h: number, dir: number): THREE.Matrix4[] {
  return Array.from({ length: 34 }, (_, i) => {
    const s = 0.1 + rnd(i + 3) * 0.16;
    return new THREE.Matrix4().compose(
      new THREE.Vector3(x + dir * 0.02, y0 + 0.08 + rnd(i * 5) * (h - 0.35), mix(-2.2, -0.12, rnd(i * 9))),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(i) * 6, rnd(i + 1) * 6, 0)),
      new THREE.Vector3(s, s, s),
    );
  });
}

/** What is under a point of the cut face: a side's cell and row, or the shaft (null: the grass and above). */
export function placeAt(x: number, y: number): { side: MineSide | null; row: number; cell: number } | null {
  if (y > 0 || x < X0 || x > X1) return null;
  const row = Math.floor(-y / S);
  if (x > SHAFT[0] && x < SHAFT[1]) return { side: null, row, cell: 0 };
  const side: MineSide = x < SHAFT[0] ? 'L' : 'R', cell = Math.floor((side === 'L' ? SHAFT[0] - x : x - SHAFT[1]) / S);
  return cell < REACH[side] ? { side, row, cell } : null;
}
