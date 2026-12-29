/** The town's land (a slab of grass with the river cut into it) and its roads, as plain geometry. World: the middle of the land is 0, 0. */

import * as THREE from 'three';
import { DIR, Land, TH, TW, cell, cellX, cellZ, type TownSim } from '../sim/town';
import { NONE, flyHeight, type Fly } from '../sim/townTraffic';

export const OX = -(TW - 1) / 2, OZ = -(TH - 1) / 2;
export const wx = (c: number) => cellX(c) + OX;
export const wz = (c: number) => cellZ(c) + OZ;
const MARGIN = 1.4, X0 = OX - 0.5 - MARGIN, X1 = -X0, Z0 = OZ - 0.5 - MARGIN, Z1 = -Z0;
export const WATER_Y = -0.3;

/** Triangles with colours, collected. */
export class Sheet {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly c = new THREE.Color();
  quad(a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[], color: string): void {
    this.c.set(color);
    for (const p of [a, b, c, a, c, d]) {
      this.pos.push(p[0], p[1], p[2]);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
  }
  tri(a: readonly number[], b: readonly number[], c: readonly number[], color: string): void {
    this.c.set(color);
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
  }
  disc(x: number, y: number, z: number, r: number, color: string): void {
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2, b = ((i + 1) / 18) * Math.PI * 2;
      this.tri([x, y, z], [x + Math.cos(b) * r, y, z + Math.sin(b) * r], [x + Math.cos(a) * r, y, z + Math.sin(a) * r], color);
    }
  }
  /** A band `half` wide to each side along points (x, y, z). */
  band(pts: ReadonlyArray<readonly [number, number, number]>, half: number, color: string, lift = 0): void {
    const side = pts.map((_, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
      return [-(b[2] - a[2]) / l, (b[0] - a[0]) / l];
    });
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i], [sx, sz] = side[i - 1], [tx, tz] = side[i];
      this.quad(
        [p[0] - sx * half, p[1] + lift, p[2] - sz * half],
        [p[0] + sx * half, p[1] + lift, p[2] + sz * half],
        [q[0] + tx * half, q[1] + lift, q[2] + tz * half],
        [q[0] - tx * half, q[1] + lift, q[2] - tz * half],
        color,
      );
    }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

/** The river's two banks (world x) along z, softened. */
function banks(t: TownSim): Array<{ z: number; l: number; r: number }> {
  const row = (z: number) => {
    const k = Math.max(0, Math.min(TH - 1, z));
    let l = TW, r = 0;
    for (let x = 0; x < TW; x++) if (t.land[cell(x, k)] === Land.Water) {
      l = Math.min(l, x);
      r = Math.max(r, x);
    }
    return [l - 0.5 + OX, r + 0.5 + OX];
  };
  const out = [];
  for (let z = Z0; z <= Z1 + 1e-6; z += 0.2) {
    let l = 0, r = 0, w = 0;
    const at = z - OZ;
    for (let k = Math.floor(at) - 2; k <= Math.ceil(at) + 2; k++) {
      const u = Math.exp(-((k - at) ** 2) / 1.1), [a, b] = row(k);
      l += a * u;
      r += b * u;
      w += u;
    }
    out.push({ z, l: l / w + 0.12, r: r / w - 0.12 });
  }
  return out;
}

export const GRASS = '#cbd99b';
/** The land with its cut sides, and the water. */
export function landSheet(t: TownSim): { land: THREE.BufferGeometry; water: THREE.BufferGeometry } {
  const s = new Sheet(), w = new Sheet(), b = banks(t), deep = -0.9;
  for (let i = 1; i < b.length; i++) {
    const p = b[i - 1], q = b[i];
    s.quad([X0, 0, p.z], [X0, 0, q.z], [q.l, 0, q.z], [p.l, 0, p.z], GRASS);
    s.quad([p.r, 0, p.z], [q.r, 0, q.z], [X1, 0, q.z], [X1, 0, p.z], GRASS);
    // A sandy edge, then the bank down to the water.
    s.quad([p.l - 0.16, 0.006, p.z], [q.l - 0.16, 0.006, q.z], [q.l, 0.006, q.z], [p.l, 0.006, p.z], '#ece2c0');
    s.quad([p.r, 0.006, p.z], [q.r, 0.006, q.z], [q.r + 0.16, 0.006, q.z], [p.r + 0.16, 0.006, p.z], '#ece2c0');
    s.quad([p.l, 0.006, p.z], [q.l, 0.006, q.z], [q.l, WATER_Y, q.z], [p.l, WATER_Y, p.z], '#cdbb90');
    s.quad([q.r, 0.006, q.z], [p.r, 0.006, p.z], [p.r, WATER_Y, p.z], [q.r, WATER_Y, q.z], '#cdbb90');
    w.quad([p.l, WATER_Y, p.z], [q.l, WATER_Y, q.z], [q.r, WATER_Y, q.z], [p.r, WATER_Y, p.z], '#8fcfd6');
    w.quad([p.l, WATER_Y + 0.004, p.z], [q.l, WATER_Y + 0.004, q.z], [q.l + 0.22, WATER_Y + 0.004, q.z], [p.l + 0.22, WATER_Y + 0.004, p.z], '#b9e3e4');
    w.quad([p.r - 0.22, WATER_Y + 0.004, p.z], [q.r - 0.22, WATER_Y + 0.004, q.z], [q.r, WATER_Y + 0.004, q.z], [p.r, WATER_Y + 0.004, p.z], '#b9e3e4');
  }
  // The cut sides: turf, earth.
  const wall = (ax: number, az: number, bx: number, bz: number, top: number) => {
    s.quad([ax, top, az], [ax, -0.22, az], [bx, -0.22, bz], [bx, top, bz], top < 0 ? '#a57a55' : '#b7c07f');
    s.quad([ax, -0.22, az], [ax, deep, az], [bx, deep, bz], [bx, -0.22, bz], '#a57a55');
  };
  const e = b[b.length - 1], f = b[0];
  wall(X0, Z1, e.l, Z1, 0);
  wall(e.r, Z1, X1, Z1, 0);
  wall(X1, Z1, X1, Z0, 0);
  wall(X0, Z0, X0, Z1, 0);
  wall(X1, Z0, f.r, Z0, 0);
  wall(f.l, Z0, X0, Z0, 0);
  s.quad([e.l, WATER_Y, Z1], [e.l, deep, Z1], [e.r, deep, Z1], [e.r, WATER_Y, Z1], '#7fbcc2');
  return { land: s.build(), water: w.build() };
}

type P3 = [number, number, number];
/** The middle of the road through a cell, from the edge towards `a` to that towards `b`. */
function bend(x: number, z: number, a: number, b: number, y: number, n = 8): P3[] {
  const A = a === NONE ? [0, 0] : [DIR[a][0] / 2, DIR[a][1] / 2], B = b === NONE ? [0, 0] : [DIR[b][0] / 2, DIR[b][1] / 2];
  const k = 0.33, out: P3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, q = 1 - t, k0 = q * q * q, k1 = 3 * q * q * t, k2 = 3 * q * t * t, k3 = t * t * t;
    out.push([x + k0 * A[0] + k1 * A[0] * k + k2 * B[0] * k + k3 * B[0], y, z + k0 * A[1] + k1 * A[1] * k + k2 * B[1] * k + k3 * B[1]]);
  }
  return out;
}

const ROAD = '#fffaf0', EDGE = '#c9b993', LINE = '#ddd0b2', DRIVE = '#f3e9d3';
const HALF = 0.36, RIM = 0.43, NARROW = 0.15;
const Y_RIM = 0.012, Y_DRIVE = 0.018, Y_ROAD = 0.024, Y_LINE = 0.028;
export const ROAD_Y = Y_ROAD;

/** Every road of the town. */
export function roadSheet(t: TownSim): THREE.BufferGeometry {
  const s = new Sheet();
  for (let c = 0; c < t.arms.length; c++) {
    const m = t.allArms(c);
    if (!m) continue;
    const x = wx(c), z = wz(c), home = t.homeAt(c) !== null, streets: number[] = [];
    for (let d = 0; d < 8; d++) {
      // (Bus lanes: districts.ts.)
      if (!(m & (1 << d)) || t.busOnly(c, t.to(c, d))) continue;
      if (home || t.homeAt(t.to(c, d))) {
        // A home's drive: narrow, straight.
        const way = bend(x, z, NONE, d, 0, 1);
        s.band(way, NARROW + 0.05, EDGE, Y_RIM - 0.002);
        s.band(way, NARROW, DRIVE, Y_DRIVE);
      } else streets.push(d);
    }
    if (home || (!streets.length && t.greens.has(c))) continue;
    for (const f of t.flies) if (f.a === c || f.b === c) streets.push(f.a === c ? f.da : f.db);
    const ends = t.isEnd(c);
    if (streets.length < 2 || ends) {
      if (!ends) {
        s.disc(x, Y_RIM, z, RIM, EDGE);
        s.disc(x, Y_ROAD, z, HALF, ROAD);
      }
      for (const d of streets) {
        const way = bend(x, z, NONE, d, 0, 2);
        s.band(way, RIM, EDGE, Y_RIM);
        s.band(way, HALF, ROAD, Y_ROAD);
      }
      continue;
    }
    const ring = t.ringOf(c) !== null;
    for (let i = 0; i < streets.length; i++)
      for (let j = i + 1; j < streets.length; j++) {
        const [a, b] = [streets[i], streets[j]], apart = Math.min((a - b + 8) % 8, (b - a + 8) % 8);
        // (A very sharp corner only if there is no other way through.)
        if (apart === 1 && streets.length > 2) continue;
        const way = bend(x, z, a, b, 0);
        s.band(way, RIM, EDGE, Y_RIM);
        s.band(way, HALF, ROAD, Y_ROAD);
        if (streets.length === 2 && !ring) for (const [u, v] of [[1, 3], [5, 7]]) s.band(way.slice(u, v + 1), 0.014, LINE, Y_LINE);
      }
  }
  return s.build();
}

/** The points of a fast road's middle, from a to b. */
export function flyLine(f: Fly): P3[] {
  const x0 = wx(f.a) + DIR[f.da][0] / 2, z0 = wz(f.a) + DIR[f.da][1] / 2, x1 = wx(f.b) + DIR[f.db][0] / 2, z1 = wz(f.b) + DIR[f.db][1] / 2;
  const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(12, Math.round(len * 3));
  return Array.from({ length: n + 1 }, (_, i): P3 => [x0 + ((x1 - x0) * i) / n, flyHeight(i / n, len), z0 + ((z1 - z0) * i) / n]);
}
export function flySheet(flies: readonly Fly[]): THREE.BufferGeometry {
  const s = new Sheet();
  for (const f of flies) {
    const way = flyLine(f);
    s.band(way, 0.4, '#d99a45', 0.026);
    s.band(way, 0.33, '#ffd58d', 0.034);
    s.band(way, 0.014, '#fff6df', 0.04);
    // Its sides, a hand high.
    for (const e of [-1, 1])
      for (let i = 1; i < way.length; i++) {
        const [p, q] = [way[i - 1], way[i]], l = Math.hypot(q[0] - p[0], q[2] - p[2]) || 1, nx = (-(q[2] - p[2]) / l) * 0.4 * e, nz = ((q[0] - p[0]) / l) * 0.4 * e;
        const a = [p[0] + nx, p[1] + 0.1, p[2] + nz], b = [q[0] + nx, q[1] + 0.1, q[2] + nz], c = [q[0] + nx, Math.max(0, q[1] - 0.07), q[2] + nz], d = [p[0] + nx, Math.max(0, p[1] - 0.07), p[2] + nz];
        s.quad(a, b, c, d, '#e8ab55');
        s.quad(d, c, b, a, '#e8ab55');
      }
  }
  return s.build();
}
