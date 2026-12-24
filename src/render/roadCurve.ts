/**
 * roadCurve — the road cells with a diagonal arm, or under the arc of a wide
 * bend (roadShape.ts). Unlike the straight cells of roadMesh (slices across an
 * axis) these are built along their centre line: a RIBBON where two roads
 * meet, a NODE (its corners rounded, any angles) where three or four do.
 * Every ribbon starts and ends square on the middle of its links, so it joins
 * the cells beside it without a seam.
 *
 * Coordinates: cells, relative to the cell's centre.
 */

import { bendRadius, bendReach, bitCount, DIR8, dirCos, opp8, stepLen, twoDirs, type RoadNet } from '../sim';
import {
  curb, DASH_HW, DIRT_HALF, FILLET, flare, guard, lampPost, markerPost, ROAD_HALF, strip, wobble,
  Y_GROUND, Y_MARK, Y_TOP, Y_WALK, type ColorName, type Drape, type RoadSheets,
} from './roadMesh';

type P2 = [number, number];
/** A cross-section of the centre line: where, and which way it runs. */
interface Sec { x: number; z: number; tx: number; tz: number }

/** What is painted at the end of a ribbon towards a junction. */
export interface EndMark { zebra: boolean; bar: 'stop' | 'yield' | null }

export interface CurveCell {
  net: RoadNet;
  x: number;
  z: number;
  dirt: boolean;
  town: boolean;
  /** Paint and posts (not in a yard …). */
  bare: boolean;
  roundabout: boolean;
  /** The block of 4 cells between two straight arms is all road. */
  solid: (d: number, e: number) => boolean;
  /** Marks at the end of the arm in direction `d`. */
  end: (d: number) => EndMark | null;
  /** Water or a drop beside the road (towards the neighbour in this direction). */
  drop: (dx: number, dz: number) => boolean;
}

const unit = (d: number): P2 => [DIR8[d][0] / stepLen(d), DIR8[d][1] / stepLen(d)];

/** Is this cell drawn here? */
export function isCurved(net: RoadNet, x: number, z: number): boolean {
  const b = net.dirs(x, z);
  if (b >> 4) return true;
  if (bitCount(b) !== 2) return false;
  for (let d = 0; d < 4; d++) if (b & (1 << d) && bendReach(net, x + DIR8[d][0], z + DIR8[d][1]) > 0.5 + 1e-6) return true;
  return false;
}

/** The arc from arm `a` round to arm `b`: at angle φ from its start on arm a, travelling towards the centre. */
function arcOf(t: number, a: number, b: number) {
  const u = unit(a), o = unit(b), r = bendRadius(t, a, b);
  const dot = o[0] * u[0] + o[1] * u[1];
  const l = Math.hypot(o[0] - dot * u[0], o[1] - dot * u[1]) || 1;
  const v: P2 = [(o[0] - dot * u[0]) / l, (o[1] - dot * u[1]) / l];
  const at = (f: number): Sec => {
    const along = t - r * Math.sin(f), lat = r * (1 - Math.cos(f));
    return {
      x: u[0] * along + v[0] * lat, z: u[1] * along + v[1] * lat,
      tx: -u[0] * Math.cos(f) + v[0] * Math.sin(f), tz: -u[1] * Math.cos(f) + v[1] * Math.sin(f),
    };
  };
  return { r, at, turn: Math.PI - Math.acos(Math.max(-1, Math.min(1, dirCos(a, b)))) };
}

/** From the middle of the link `d` towards the centre, up to this cell's own bend. */
function armSecs(net: RoadNet, x: number, z: number, d: number): Sec[] {
  const u = unit(d), half = stepLen(d) / 2;
  const nx = x + DIR8[d][0], nz = z + DIR8[d][1];
  const own = bendReach(net, x, z), far = bendReach(net, nx, nz);
  const out: Sec[] = [];
  if (far > half + 1e-6) {
    // The next cell's bend reaches in here: the end of its arc.
    const two = twoDirs(net, nx, nz)!;
    const back = opp8(d);
    const arc = arcOf(far, back, two[0] === back ? two[1] : two[0]);
    const f0 = Math.asin((far - half) / arc.r);
    for (let i = 4; i >= 0; i--) {
      const s = arc.at((f0 * i) / 4);
      out.push({ x: s.x + DIR8[d][0], z: s.z + DIR8[d][1], tx: -s.tx, tz: -s.tz });
    }
  } else out.push({ x: u[0] * half, z: u[1] * half, tx: -u[0], tz: -u[1] });
  const last = out[out.length - 1];
  if (Math.hypot(last.x - u[0] * own, last.z - u[1] * own) > 1e-4) out.push({ x: u[0] * own, z: u[1] * own, tx: -u[0], tz: -u[1] });
  return out;
}

/** The centre line of a cell with two arms, from the first (`a`) to the second. */
function centreLine(net: RoadNet, x: number, z: number, a: number, b: number): Sec[] {
  const own = bendReach(net, x, z);
  // Its arc may start / end past the middle of a link: that part is the next cell's.
  const past = (d: number) => own - stepLen(d) / 2;
  const out = past(a) > 0 ? [] : armSecs(net, x, z, a);
  if (own > 0) {
    const arc = arcOf(own, a, b), n = Math.max(4, Math.ceil(arc.turn / 0.12));
    const f0 = past(a) > 0 ? Math.asin(past(a) / arc.r) : 0, f1 = arc.turn - (past(b) > 0 ? Math.asin(past(b) / arc.r) : 0);
    for (let i = f0 > 0 ? 0 : 1; i <= (f1 < arc.turn ? n : n - 1); i++) out.push(arc.at(f0 + ((f1 - f0) * i) / n));
  }
  const back = past(b) > 0 ? [] : armSecs(net, x, z, b).reverse();
  if (own === 0) back.shift(); // (the centre: already there)
  for (const s of back) out.push({ x: s.x, z: s.z, tx: -s.tx, tz: -s.tz });
  return out;
}

/** A centre line by length. */
class Line {
  readonly cum: number[] = [0];
  constructor(readonly secs: Sec[]) {
    for (let i = 1; i < secs.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(secs[i].x - secs[i - 1].x, secs[i].z - secs[i - 1].z));
  }
  get length(): number {
    return this.cum[this.cum.length - 1];
  }
  at(s: number): Sec {
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i] < s) i++;
    const a = this.secs[i - 1], b = this.secs[i], f = (s - this.cum[i - 1]) / (this.cum[i] - this.cum[i - 1] || 1);
    const tx = a.tx + (b.tx - a.tx) * f, tz = a.tz + (b.tz - a.tz) * f, l = Math.hypot(tx, tz) || 1;
    return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, tx: tx / l, tz: tz / l };
  }
  /** The point `w` to the right of the line at `s`. */
  p(s: number, w: number): P2 {
    const q = this.at(s);
    return [q.x - q.tz * w, q.z + q.tx * w];
  }
  /** A line along it, `w` to the right, from s0 to s1. */
  run(s0: number, s1: number, w: number): P2[] {
    const ss = [s0, ...this.cum.filter((c) => c > s0 + 1e-3 && c < s1 - 1e-3), s1];
    return ss.map((s) => this.p(s, w));
  }
}

/** Does a side road leave the next cell square to link `d`, on the side `n` points to? Its rounded corner reaches in here. */
function branchAt(net: RoadNet, x: number, z: number, d: number, n: P2): boolean {
  if (d >= 4) return false;
  const b = net.dirs(x + DIR8[d][0], z + DIR8[d][1]);
  if (bitCount(b) < 3) return false;
  for (let e = 0; e < 4; e++) if (b & (1 << e) && DIR8[e][0] * n[0] + DIR8[e][1] * n[1] > 0.9) return true;
  return false;
}
const NEAR = [0.02, 0.045, 0.07, 0.1, 0.14];

export function curvedCell(S: RoadSheets, D: Drape, c: CurveCell, color: ColorName, cs: number): void {
  const n = bitCount(c.net.dirs(c.x, c.z));
  if (n > 2) node(S, D, c, color);
  else ribbon(S, D, c, color, cs);
}

function ribbon(S: RoadSheets, D: Drape, c: CurveCell, color: ColorName, cs: number): void {
  const { net, x, z } = c;
  const half = c.dirt ? DIRT_HALF : ROAD_HALF;
  const two = twoDirs(net, x, z);
  const a = two ? two[0] : 31 - Math.clz32(net.dirs(x, z));
  const line = new Line(two ? centreLine(net, x, z, two[0], two[1]) : armSecs(net, x, z, a));
  const L = line.length;
  // The corners of side roads just before / after, by side (0 right, 1 left).
  const right = (d: number, k: number): P2 => {
    const u = unit(d); // right of the way in along arm d is (u.z, −u.x); out along it the other way
    return k > 0 ? [u[1], -u[0]] : [-u[1], u[0]];
  };
  const in0 = [1, -1].map((s) => branchAt(net, x, z, a, right(a, s)));
  const in1 = [1, -1].map((s) => !!two && branchAt(net, x, z, two[1], right(two[1], -s)));
  const ss = new Set<number>(line.cum);
  if (in0.some(Boolean)) NEAR.forEach((v) => ss.add(v));
  if (in1.some(Boolean)) NEAR.forEach((v) => ss.add(L - v));
  if (c.dirt) for (let i = 1; i < 6; i++) ss.add((L * i) / 6);
  const at = [...ss].sort((p, q) => p - q);
  const edge = (s: number, k: number) => {
    const w = half + flare(s, in0[k]) + flare(L - s, in1[k]);
    if (!c.dirt) return w;
    const p = line.p(s, k ? -half : half);
    return w + 0.035 * wobble(x + p[0], z + p[1]);
  };
  const outer = (w: number) => (c.dirt ? w + 0.06 : Math.max(0.5, w));
  const gy = c.town ? Y_WALK : Y_GROUND;
  const gc: ColorName = c.dirt ? 'verge' : c.town ? 'walk' : 'shoulder';
  const d3 = (p: P2, y: number) => D(p[0], p[1], y);
  for (let i = 1; i < at.length; i++) {
    const s = at[i - 1], t = at[i];
    if (t - s < 1e-5) continue;
    S.top.quad(d3(line.p(s, edge(s, 0)), Y_TOP), d3(line.p(t, edge(t, 0)), Y_TOP), d3(line.p(t, -edge(t, 1)), Y_TOP), d3(line.p(s, -edge(s, 1)), Y_TOP), color);
    for (const k of [0, 1]) {
      const g = k ? -1 : 1, e = edge(s, k), f = edge(t, k);
      const p = line.p(s, g * e), q = line.p(t, g * f), po = line.p(s, g * outer(e)), qo = line.p(t, g * outer(f));
      S.ground.quad(d3(p, gy), d3(q, gy), d3(qo, gy), d3(po, gy), gc);
      if (c.town && !c.dirt) curb(S.ground, D, p, q, po, qo);
    }
  }
  if (!two) cap(S, D, line.at(L), half, c, color, gy, gc);
  if (c.bare) return;
  if (c.dirt) {
    for (const o of [-0.255, -0.145, 0.145, 0.255]) strip(S.marks, D, line.run(0, L, o), 0.022, Y_MARK, 'rut');
    for (let i = 0; i < 3; i++) if ((x * 7 + z * 3 + i) % 3) strip(S.marks, D, line.run(L * (0.05 + i * 0.32), L * (0.24 + i * 0.32), 0), 0.026, Y_MARK, 'tuft');
    return;
  }
  if (!c.town) for (const k of [0, 1]) strip(S.marks, D, at.map((s) => line.p(s, (k ? -1 : 1) * (edge(s, k) - 0.035))), 0.009, Y_MARK, 'line');
  // Towards a junction: a crossing for people, the line to stop at.
  const marks: Array<[number, EndMark | null, number]> = [[0, c.end(a), 1], [L, two ? c.end(two[1]) : null, -1]];
  let s0 = 0, s1 = L;
  for (const [from, m, g] of marks) {
    if (!m) continue;
    // `g` 1: the junction is at the start — its traffic comes along the line backwards, so its right is our left.
    const p = (dist: number, w: number) => line.p(from + g * dist, -g * w);
    if (m.zebra) for (let i = 0; i < 6; i++) strip(S.marks, D, [p(0.07, -0.325 + i * 0.13), p(0.23, -0.325 + i * 0.13)], 0.032, Y_MARK, 'stop');
    const bar = m.zebra ? 0.3 : 0.1;
    if (m.bar === 'stop') strip(S.marks, D, [p(bar, 0.03), p(bar, 0.35)], 0.024, Y_MARK, 'stop');
    else if (m.bar === 'yield')
      for (let i = 0; i < 4; i++) {
        const w = 0.07 + i * 0.08;
        S.marks.quad(d3(p(bar + 0.07, w), Y_MARK), d3(p(bar, w - 0.03), Y_MARK), d3(p(bar, w + 0.03), Y_MARK), d3(p(bar, w + 0.03), Y_MARK), 'stop');
      }
    if (m.zebra || m.bar) g > 0 ? (s0 = bar + 0.06) : (s1 = L - bar - 0.06);
  }
  const dashes = Math.max(1, Math.round((s1 - s0) / 0.5)), step = (s1 - s0) / dashes;
  for (let i = 0; i < dashes; i++) strip(S.marks, D, line.run(s0 + step * (i + 0.5) - 0.12, s0 + step * (i + 0.5) + 0.12, 0), DASH_HW, Y_MARK, 'line');
  if (!two) return;
  // Beside it: rails over water / a drop, else posts, or lamps in town.
  const mid = line.at(L / 2);
  for (const g of [1, -1]) {
    const nx = -mid.tz * g, nz = mid.tx * g;
    if (c.drop(Math.round(nx), Math.round(nz))) guard(S.props, D, cs, line.run(0, L, g * 0.455));
    else if (c.town) {
      if ((((x + z) % 4) + 4) % 4 === (g > 0 ? 0 : 2)) lampPost(S.props, D(...line.p(L / 2, g * 0.456), Y_WALK), [-nx, -nz], cs);
    } else if ((x + z) % 2) markerPost(S.props, D(...line.p(L / 2, g * 0.46), 0), cs);
  }
}

/** The round end of a road that stops at the cell's centre. */
function cap(S: RoadSheets, D: Drape, e: Sec, half: number, c: CurveCell, color: ColorName, gy: number, gc: ColorName): void {
  const N = 10, r2 = c.dirt ? half + 0.06 : 0.5;
  const p = (i: number, r: number): P2 => {
    const f = -Math.PI / 2 + (Math.PI * i) / N, along = Math.cos(f) * r, w = Math.sin(f) * r;
    return [e.x + e.tx * along - e.tz * w, e.z + e.tz * along + e.tx * w];
  };
  const d3 = (q: P2, y: number) => D(q[0], q[1], y);
  for (let i = 0; i < N; i++) {
    const o = D(e.x, e.z, Y_TOP);
    S.top.quad(o, d3(p(i, half), Y_TOP), d3(p(i + 1, half), Y_TOP), o, color);
    S.ground.quad(d3(p(i, half), gy), d3(p(i + 1, half), gy), d3(p(i + 1, r2), gy), d3(p(i, r2), gy), gc);
    if (c.town && !c.dirt) curb(S.ground, D, p(i, half), p(i + 1, half), p(i, r2), p(i + 1, r2));
  }
}

/** Points round the corner from arm `a` to the next arm `b` (counted by angle): half width `w`, rounded with radius `r`. */
function corner(a: number, b: number, theta: number, w: number, r: number): P2[] {
  const u = unit(a), v = unit(b), la = stepLen(a) / 2, lb = stepLen(b) / 2;
  const nu: P2 = [-u[1], u[0]], nv: P2 = [v[1], -v[0]];
  const N = 10, out: P2[] = [];
  const pt = (q: P2, m: P2, along: number, o: number): P2 => [q[0] * along + m[0] * o, q[1] * along + m[1] * o];
  if (theta > Math.PI - 0.05) {
    for (let i = 0; i <= N + 2; i++) out.push(i <= N / 2 ? pt(u, nu, la * (1 - i / (N / 2)), w) : pt(v, nv, (lb * (i - N / 2 - 1)) / (N / 2 + 1), w));
    return out;
  }
  const k = 1 / Math.tan(theta / 2), reach = (w + r) * k;
  const cx = u[0] * reach + nu[0] * (w + r), cz = u[1] * reach + nu[1] * (w + r);
  const half = (Math.PI - theta) / 2;
  // Clipped at the arm's mouth: the rest of the rounding is in the next cell.
  const mouth = (l: number) => w + (reach > l ? r - Math.sqrt(Math.max(0, r * r - (reach - l) ** 2)) : 0);
  out.push(pt(u, nu, la, mouth(la)));
  for (let i = 0; i <= N; i++) {
    const f = -half + (2 * half * i) / N; // from arm a's tangent point to arm b's
    // Towards the cell's centre from the arc's centre, turned by f.
    const l = Math.hypot(cx, cz), ix = -cx / l, iz = -cz / l;
    const co = Math.cos(-f), si = Math.sin(-f);
    let p: P2 = [cx + (ix * co - iz * si) * r, cz + (ix * si + iz * co) * r];
    if (i <= N / 2 && p[0] * u[0] + p[1] * u[1] > la) p = pt(u, nu, la, mouth(la));
    if (i >= N / 2 && p[0] * v[0] + p[1] * v[1] > lb) p = pt(v, nv, lb, mouth(lb));
    out.push(p);
  }
  out.push(pt(v, nv, lb, mouth(lb)));
  return out;
}

/** Three or four roads meeting, at any angles from 90° up. */
function node(S: RoadSheets, D: Drape, c: CurveCell, color: ColorName): void {
  const bits = c.net.dirs(c.x, c.z);
  const arms = [0, 1, 2, 3, 4, 5, 6, 7].filter((d) => bits & (1 << d));
  const angle = (d: number) => (Math.atan2(DIR8[d][1], DIR8[d][0]) + Math.PI * 2) % (Math.PI * 2);
  arms.sort((p, q) => angle(p) - angle(q));
  const half = c.dirt ? DIRT_HALF : ROAD_HALF;
  const gy = c.town ? Y_WALK : Y_GROUND;
  const gc: ColorName = c.dirt ? 'verge' : c.town ? 'walk' : 'shoulder';
  const d3 = (p: P2, y: number) => D(p[0], p[1], y);
  const o = D(0, 0, Y_TOP);
  const rim: P2[] = [];
  arms.forEach((a, i) => {
    const b = arms[(i + 1) % arms.length];
    const theta = (angle(b) - angle(a) + Math.PI * 2) % (Math.PI * 2);
    const solid = a < 4 && b < 4 && theta < Math.PI - 0.1 && c.solid(a, b);
    const r = theta > Math.PI * 0.6 ? 0.55 : FILLET;
    const out = corner(a, b, theta, 0.5, 0.001);
    const pts = solid ? out : corner(a, b, theta, half, r);
    rim.push(...pts);
    if (solid) return;
    for (let k = 1; k < pts.length; k++) {
      if (Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]) < 1e-5) continue;
      S.ground.quad(d3(pts[k - 1], gy), d3(pts[k], gy), d3(out[k], gy), d3(out[k - 1], gy), gc);
      if (c.town && !c.dirt) curb(S.ground, D, pts[k - 1], pts[k], out[k - 1], out[k]);
    }
    if (!c.dirt && !c.town && !c.bare && !c.roundabout) strip(S.marks, D, corner(a, b, theta, half - 0.035, r + 0.035), 0.009, Y_MARK, 'line');
  });
  for (let i = 0; i < rim.length; i++) {
    const p = rim[i], q = rim[(i + 1) % rim.length];
    S.top.quad(o, d3(p, Y_TOP), d3(q, Y_TOP), o, color);
  }
  if (c.roundabout) {
    const at = (i: number, r: number): P2 => [Math.cos((i / 28) * Math.PI * 2) * r, Math.sin((i / 28) * Math.PI * 2) * r];
    for (let i = 0; i < 28; i++) S.top.quad(o, d3(at(i, 0.48), Y_TOP), d3(at(i + 1, 0.48), Y_TOP), o, color);
    strip(S.marks, D, Array.from({ length: 29 }, (_, i) => at(i, 0.2)), 0.008, Y_MARK, 'line');
  }
}

/** The centre line of a cell of a planned route (for its hologram). */
export function holoLine(net: RoadNet, x: number, z: number): P2[] {
  const two = twoDirs(net, x, z);
  return (two ? centreLine(net, x, z, two[0], two[1]) : armSecs(net, x, z, 31 - Math.clz32(net.dirs(x, z)))).map((s) => [s.x, s.z]);
}
