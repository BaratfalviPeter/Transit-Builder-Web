/**
 * The surface of motorways (sim/highway.ts, hwShape.ts), drawn carriageway by
 * carriageway: each is one RIBBON along its smooth centre line, with the
 * divider between its lanes, its edge line and the mouths of slip roads. The
 * two directions make ONE wide road: asphalt up to the low wall in the middle.
 *
 * Coordinates: cells (absolute). Travel right of heading (tx, tz): (−tz, tx).
 */

import {
  CellType, cutAt, diagLinked, DIR8, HW_VEC, hwAt, hwNext, hwPrev, hwReach, isRamp, rightOf, roadLinked, stepLength,
  type HwCells, type HwDir, type TerrainMap,
} from '../sim';
import { DASH_HW, HW_EDGE, ROAD_HALF, strip, Y_GROUND, Y_MARK, Y_TOP, type Drape, type RoadSheets, type Sheet } from './roadMesh';

type P2 = [number, number];
/** A point of a centre line and the way it runs there (unit). */
export interface Pt { x: number; z: number; tx: number; tz: number }

/** The arc of a bend at (x, z) from heading u to v (unit), tangent length `t`; both its ends included. */
function bend(x: number, z: number, u: P2, v: P2, t: number): Pt[] {
  const turn = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])));
  const r = t / Math.tan(turn / 2), side = Math.sign(u[0] * v[1] - u[1] * v[0]) || 1; // + right
  const n = Math.max(4, Math.ceil(turn / 0.08));
  return Array.from({ length: n + 1 }, (_, i) => {
    const f = (turn * i) / n, a = -t + r * Math.sin(f), b = side * r * (1 - Math.cos(f));
    const c = Math.cos(f), s = side * Math.sin(f);
    return { x: x + u[0] * a - u[1] * b, z: z + u[1] * a + u[0] * b, tx: u[0] * c - u[1] * s, tz: u[1] * c + u[0] * s };
  });
}
/** Fill in the straight runs: a point at every half cell (so it follows the ground, and the paint can stop there). */
function fill(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = out[out.length - 1], b = pts[i];
    const l = a ? Math.hypot(b.x - a.x, b.z - a.z) : 0;
    if (a && l < 1e-4) continue;
    if (a && l > 0.3) {
      const alongX = Math.abs(b.x - a.x) >= Math.abs(b.z - a.z);
      const p = alongX ? a.x : a.z, q = alongX ? b.x : b.z, g = Math.sign(q - p);
      for (let k = g > 0 ? Math.floor(p * 2 + 1e-6) + 1 : Math.ceil(p * 2 - 1e-6) - 1; g * (q * 2 - k) > 1e-6; k += g) {
        const f = (k / 2 - p) / (q - p);
        out.push({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, tx: b.tx, tz: b.tz });
      }
    }
    out.push(b);
  }
  return out;
}

/** A line through cells, its corners rounded (a preview of slip roads …). */
export function roundedLine(cells: ReadonlyArray<{ x: number; z: number }>, reach: number): Pt[] {
  const out: Pt[] = [];
  const dir = (i: number): P2 => {
    const dx = cells[i + 1].x - cells[i].x, dz = cells[i + 1].z - cells[i].z, l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  };
  for (let i = 0; i < cells.length; i++) {
    const u = i ? dir(i - 1) : dir(0), v = i < cells.length - 1 ? dir(i) : u;
    if (u[0] * v[0] + u[1] * v[1] > 0.999) out.push({ x: cells[i].x, z: cells[i].z, tx: v[0], tz: v[1] });
    else out.push(...bend(cells[i].x, cells[i].z, u, v, Math.min(reach, 0.5)));
  }
  return fill(out);
}

/** The centre lines of all carriageways, each from its start to its end. */
export function hwLines(hw: HwCells, n: number): Pt[][] {
  const out: Pt[][] = [], done = new Set<number>();
  const unit = (d: number): P2 => [DIR8[d][0] / stepLength(d), DIR8[d][1] / stepLength(d)];
  const trace = (k0: number, loop: boolean) => {
    const pts: Pt[] = [];
    for (let k = k0; k >= 0 && !done.has(k); k = hwNext(hw, n, k)) {
      done.add(k);
      const x = Math.floor(k / n), z = k % n, d = hw.get(k)!, u = unit(d), h = stepLength(d) / 2;
      const p = hwPrev(hw, n, k);
      if (p < 0) pts.push({ x: x - u[0] * h, z: z - u[1] * h, tx: u[0], tz: u[1] });
      const t = hwReach(hw, n, k);
      if (t > 0) pts.push(...bend(x, z, unit(hw.get(p)!), u, t));
      else if (loop && k === k0) pts.push({ x, z, tx: u[0], tz: u[1] });
      if (hwNext(hw, n, k) < 0) pts.push({ x: x + u[0] * h, z: z + u[1] * h, tx: u[0], tz: u[1] });
    }
    if (loop) pts.push(pts[0]);
    out.push(fill(pts));
  };
  for (const k of hw.keys()) if (hwPrev(hw, n, k) < 0) trace(k, false);
  for (const k of hw.keys()) if (!done.has(k)) trace(k, true);
  return out;
}

const right = (p: Pt, w: number): P2 => [p.x - p.tz * w, p.z + p.tx * w];

/** A band along `pts`, from `w0` to `w1` to the right. */
export function band(S: Sheet, D: Drape, pts: readonly Pt[], w0: number, w1: number, y: number, color: Parameters<typeof strip>[5], keep?: (x: number, z: number) => boolean): void {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (keep && !keep((a.x + b.x) / 2, (a.z + b.z) / 2)) continue;
    S.quad(D(...right(a, w0), y), D(...right(b, w0), y), D(...right(b, w1), y), D(...right(a, w1), y), color);
  }
}

/** How far to the left of each point the middle between the two carriageways is (0: no other one there). */
export function middles(lines: Pt[][]): number[][] {
  const at = new Map<string, Array<[Pt, Pt]>>();
  for (const l of lines)
    for (let i = 1; i < l.length; i++) {
      const k = `${Math.round((l[i - 1].x + l[i].x) / 2)},${Math.round((l[i - 1].z + l[i].z) / 2)}`;
      const m = at.get(k);
      if (m) m.push([l[i - 1], l[i]]);
      else at.set(k, [[l[i - 1], l[i]]]);
    }
  return lines.map((l) =>
    l.map((p) => {
      const nx = p.tz, nz = -p.tx; // left
      const cx = Math.round(p.x + nx * 1.2), cz = Math.round(p.z + nz * 1.2);
      let best = 0;
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          for (const [q, r] of at.get(`${cx + a},${cz + b}`) ?? []) {
            const dx = r.x - q.x, dz = r.z - q.z;
            if (dx * p.tx + dz * p.tz >= 0) continue; // (the same way)
            const det = nx * -dz + dx * nz;
            if (Math.abs(det) < 1e-9) continue;
            const ex = q.x - p.x, ez = q.z - p.z;
            const t = (ex * -dz + dx * ez) / det, f = (nx * ez - nz * ex) / det;
            if (f > -1e-3 && f < 1 + 1e-3 && t > 0.8 && t < 1.9 && (!best || t / 2 < best)) best = t / 2;
          }
      return best;
    }),
  );
}

/** Where a slip road's edges run into the carriageway: it leaves (or joins) the edge at `c`. */
interface Mouth { x: number; z: number; ux: number; uz: number; rx: number; rz: number }
/** Its surface: a little above the road that runs into it. */
const LIFT = 0.002;
/** Length of the widening before it, and of the nose after it, along the edge. */
const TAPER = 2, NOSE = 1;

function mouth(S: RoadSheets, D: Drape, m: Mouth): void {
  // `a` along the edge the way the slip road runs off, `o` out from it.
  const P = (a: number, o: number): P2 => [m.x + m.ux * a + m.rx * o, m.z + m.uz * a + m.rz * o];
  const k = ROAD_HALF * Math.SQRT1_2, e = ROAD_HALF * Math.SQRT2;
  const curve = (p: P2, c: P2, q: P2, w: (f: number) => number = () => 0): P2[] =>
    Array.from({ length: 11 }, (_, i) => {
      const f = i / 10, g = 1 - f;
      const a = g * g * p[0] + 2 * g * f * c[0] + f * f * q[0], o = g * g * p[1] + 2 * g * f * c[1] + f * f * q[1];
      const ta = g * (c[0] - p[0]) + f * (q[0] - c[0]), to = g * (c[1] - p[1]) + f * (q[1] - c[1]), l = Math.hypot(ta, to) || 1;
      return P(a - (to / l) * w(f), o + (ta / l) * w(f));
    });
  const d3 = (p: P2, y: number) => D(p[0], p[1], y);
  const side = (p: P2, c: P2, q: P2, hub: P2, g: number) => {
    const edge = curve(p, c, q), out = curve(p, c, q, () => 0.1 * g), h = P(...hub);
    for (let i = 1; i < edge.length; i++) {
      S.top.quad(d3(h, Y_TOP + LIFT), d3(edge[i - 1], Y_TOP + LIFT), d3(edge[i], Y_TOP + LIFT), d3(edge[i], Y_TOP + LIFT), 'highway');
      S.ground.quad(d3(edge[i - 1], Y_GROUND), d3(edge[i], Y_GROUND), d3(out[i], Y_GROUND), d3(out[i - 1], Y_GROUND), 'shoulder');
    }
    strip(S.marks, D, curve(p, c, q, (f) => -((0.5 - HW_EDGE) * (1 - f) + 0.035 * f) * g), 0.011, Y_MARK, 'line');
  };
  side([-TAPER, 0], [-e, 0], [-k, k], [0, 0], 1);
  side([NOSE, 0], [e, 0], [e + 0.32, 0.32], [e, 0], -1);
}

/** All motorways of the map. `D`: over the whole map (absolute cells). */
export function highways(S: RoadSheets, D: Drape, map: TerrainMap): void {
  const hw = map.highway, n = map.size;
  if (!hw?.size) return;
  const lines = hwLines(hw, n);
  // Where the right edge is open: ramps and slip roads.
  const gaps: Array<Mouth & { a0: number; a1: number }> = [];
  for (const [k, h] of hw) {
    if (h > 3) continue;
    const x = Math.floor(k / n), z = k % n, [fx, fz] = HW_VEC[h], [rx, rz] = HW_VEC[rightOf(h as HwDir)];
    if (isRamp(map, x + rx, z + rz) && roadLinked(map, x, z, x + rx, z + rz)) gaps.push({ x: x + rx / 2, z: z + rz / 2, ux: fx, uz: fz, rx, rz, a0: -0.5, a1: 0.5 });
    for (const g of [1, -1]) {
      const sx = x + fx * g + rx, sz = z + fz * g + rz;
      if (map.cells[sx]?.[sz] !== CellType.Road || hwAt(map, sx, sz) >= 0 || !diagLinked(map, x, z, sx, sz)) continue;
      const m = { x: x + (fx * g + rx) / 2, z: z + (fz * g + rz) / 2, ux: fx * g, uz: fz * g, rx, rz };
      gaps.push({ ...m, a0: -TAPER, a1: NOSE });
      mouth(S, D, m);
    }
  }
  const shut = (x: number, z: number) =>
    !gaps.some((g) => {
      const dx = x - g.x, dz = z - g.z, a = dx * g.ux + dz * g.uz, o = dx * g.rx + dz * g.rz;
      return a > g.a0 && a < g.a1 && Math.abs(o) < 0.3;
    });
  const mids = middles(lines);
  const cs = D(1, 1, 0)[0] - D(0, 1, 0)[0];
  lines.forEach((l, li) => {
    const keep = (x: number, z: number) => !cutAt(map, Math.round(x), Math.round(z));
    band(S.top, D, l, -0.5, 0.5, Y_TOP + LIFT, 'highway', keep);
    for (let i = 1; i < l.length; i++) {
      const a = l[i - 1], b = l[i];
      if (!keep((a.x + b.x) / 2, (a.z + b.z) / 2)) continue;
      const er = right(a, HW_EDGE), fr = right(b, HW_EDGE);
      if (shut((er[0] + fr[0]) / 2, (er[1] + fr[1]) / 2)) strip(S.marks, D, [er, fr], 0.013, Y_MARK, 'line');
      const ma = mids[li][i - 1], mb = mids[li][i];
      if (!ma || !mb) {
        strip(S.marks, D, [right(a, -HW_EDGE), right(b, -HW_EDGE)], 0.013, Y_MARK, 'line');
        continue;
      }
      // The two directions are ONE wide road: asphalt all the way to the middle.
      if (ma > 0.5 || mb > 0.5) S.top.quad(D(...right(a, -ma), Y_TOP + LIFT), D(...right(b, -mb), Y_TOP + LIFT), D(...right(b, -0.49), Y_TOP + LIFT), D(...right(a, -0.49), Y_TOP + LIFT), 'highway');
      // The low wall in the middle (once: by the line that runs towards +x / +z).
      if (a.tx + a.tz * 0.99 < 0) continue;
      const p = right(a, -ma), q = right(b, -mb), len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 1e-3) continue;
      const ax: P2 = [(q[0] - p[0]) / len, (q[1] - p[1]) / len], c = D((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, Y_TOP);
      S.props.box(c, ax, (len / 2 + 0.008) * cs, 0.026 * cs, 0.045 * cs, 'curb');
      strip(S.marks, D, [p, q], 0.024, Y_MARK, 'curb'); // (from afar the road's surface would cover the wall)
    }
    // The divider: two dashes a cell.
    let s = 0, next = 0.12;
    let dash: P2[] | null = null;
    for (let i = 1; i < l.length; i++) {
      const a = l[i - 1], b = l[i], len = Math.hypot(b.x - a.x, b.z - a.z);
      const at = (t: number): P2 => [a.x + ((b.x - a.x) * (t - s)) / len, a.z + ((b.z - a.z) * (t - s)) / len];
      while (next <= s + len) {
        if (dash) {
          dash.push(at(next));
          if (keep(...dash[0])) strip(S.marks, D, dash, DASH_HW, Y_MARK, 'line');
          dash = null;
          next += 0.24;
        } else {
          dash = [at(next)];
          next += 0.26;
        }
      }
      dash?.push([b.x, b.z]);
      s += len;
    }
  });
}
