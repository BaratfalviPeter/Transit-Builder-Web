/**
 * The city as it stands on the big map, level by level: its streets, and which
 * building stands where. Plain numbers, in cells round the middle of its
 * 11 × 11 plot; what a building looks like: houses.ts.
 *
 * The streets and the square stay where they are at every level; the blocks
 * between them get denser. EVERY BUILDING STANDS ON A PLOT OF ITS OWN, with an
 * alley (`ALLEY`) between neighbours: none may run into another
 * (tests/city-plan.test.ts measures the finished models).
 */

import { rnd } from '../modelKit';

export interface Rect { x0: number; z0: number; x1: number; z1: number }
export type Top = 'gable' | 'mansard' | 'flat' | 'dome';
export type LotKind = 'cottage' | 'house' | 'tower' | 'church' | 'school';
/** A building: its walls are w wide and d deep round (x, z); its front looks to +z, turned by `turn` quarters. */
export interface Lot { kind: LotKind; x: number; z: number; w: number; d: number; turn: number; floors: number; top: Top; shop: boolean; seed: number }
export interface Tree { x: number; z: number; h: number; pine: boolean; seed: number }
export interface Plan {
  level: number;
  /** The paving and the grass, on the ground plate: rectangle, colour, height. */
  grounds: Array<{ r: Rect; color: string; y: number }>;
  /** Lanes inside the blocks. */
  lanes: Array<{ r: Rect; color: string }>;
  /** In the order they are built. */
  lots: Lot[];
  trees: Tree[];
  park: { r: Rect; pond: boolean; bandstand: boolean } | null;
  /** The village's pond (its middle). */
  pond: [number, number] | null;
}

/** Half the plot; where the four streets run; half their width. */
export const EDGE = 5.42, STREET = 1.86;
export const streetHalf = (level: number): number => (level >= 4 ? 0.3 : 0.27);
/** Between the walls of two neighbours. */
export const ALLEY = 0.27;
/** From a block's edge to the walls: the pavement, with room for the awnings. */
const RIM = 0.19;
/** How far eaves, awnings and balconies may reach out: at the sides, the front, the back. */
export const REACH = { side: 0.055, front: 0.17, back: 0.07 };

const GRASS = '#93ad58', PAVE = '#d9cfbb', COURT = '#8aa552', YARD = '#cdbf9f';
const mid = (r: Rect): [number, number] => [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];

/** The ground a building takes up, everything that sticks out of it included. */
export function footprint(l: Lot): Rect {
  const s = l.w / 2 + REACH.side, f = l.d / 2 + REACH.front, b = l.d / 2 + REACH.back;
  const [x0, z0, x1, z1] = [[-s, -b, s, f], [-b, -s, f, s], [-s, -f, s, b], [-f, -s, b, s]][l.turn];
  return { x0: l.x + x0, z0: l.z + z0, x1: l.x + x1, z1: l.z + z1 };
}

interface Style { lo: number; hi: number; tops: readonly Top[]; shops: number; corner?: boolean }

class Planner {
  readonly plan: Plan;
  private n: number;
  constructor(level: number, seed: number) {
    this.plan = { level, grounds: [], lanes: [], lots: [], trees: [], park: null, pond: null };
    this.n = (seed % 977) * 31;
  }
  private rnd(): number {
    return rnd(this.n++);
  }
  ground(r: Rect, color: string, y = 0.05): void {
    this.plan.grounds.push({ r, color, y });
  }
  lot(kind: LotKind, x: number, z: number, w: number, d: number, turn = 0, o: Partial<Lot> = {}): void {
    this.plan.lots.push({ kind, x, z, w, d, turn, floors: 1, top: 'gable', shop: false, seed: this.n++, ...o });
  }
  /** A tree, if it stands clear of every building and tree so far. */
  tree(x: number, z: number, h: number, pine = false): void {
    const r = h * 0.36, { lots, trees } = this.plan;
    for (const l of lots) {
      const f = footprint(l);
      if (x > f.x0 - r && x < f.x1 + r && z > f.z0 - r && z < f.z1 + r) return;
    }
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < r + t.h * 0.3)) return;
    trees.push({ x, z, h, pine, seed: this.n++ });
  }

  /** Houses side by side along a line `len` long (middle x, z), an alley between each two. */
  private row(x: number, z: number, turn: number, len: number, d: number, s: Style): void {
    const m = Math.max(1, Math.round((len + ALLEY) / 0.84));
    const share = Array.from({ length: m }, () => 0.8 + this.rnd() * 0.45), sum = share.reduce((a, b) => a + b, 0);
    let u = -len / 2;
    share.forEach((k, i) => {
      const w = (k / sum) * (len - ALLEY * (m - 1)), at = u + w / 2, end = i === 0 || i === m - 1;
      const [dx, dz] = [[at, 0], [0, -at], [-at, 0], [0, at]][turn];
      const dome = !!s.corner && end && turn === 0;
      this.lot('house', x + dx, z + dz, w, d, turn, {
        floors: dome ? s.hi : s.lo + Math.floor(this.rnd() * (s.hi - s.lo + 1)),
        top: dome ? 'dome' : s.tops[Math.floor(this.rnd() * s.tops.length)],
        shop: this.rnd() < s.shops,
      });
      u += w + ALLEY;
    });
  }
  /** Houses all round a block, a green courtyard in the middle. */
  block(r: Rect, s: Style): void {
    this.ground(r, PAVE);
    const a: Rect = { x0: r.x0 + RIM, z0: r.z0 + RIM, x1: r.x1 - RIM, z1: r.z1 - RIM }, W = a.x1 - a.x0, D = a.z1 - a.z0, [cx, cz] = mid(a);
    const wide = W >= D, long = wide ? W : D, short = wide ? D : W, d = Math.min(0.66, (short - ALLEY) / 2);
    // Along the long sides, then what is left between them.
    if (wide) {
      this.row(cx, a.z1 - d / 2, 0, long, d, s);
      this.row(cx, a.z0 + d / 2, 2, long, d, s);
    } else {
      this.row(a.x1 - d / 2, cz, 1, long, d, s);
      this.row(a.x0 + d / 2, cz, 3, long, d, s);
    }
    const left = short - 2 * d - 2 * ALLEY;
    if (left > 0.45) {
      if (wide) {
        this.row(a.x1 - d / 2, cz, 1, left, d, s);
        this.row(a.x0 + d / 2, cz, 3, left, d, s);
      } else {
        this.row(cx, a.z1 - d / 2, 0, left, d, s);
        this.row(cx, a.z0 + d / 2, 2, left, d, s);
      }
    }
    const court: Rect = { x0: a.x0 + d + 0.09, z0: a.z0 + d + 0.09, x1: a.x1 - d - 0.09, z1: a.z1 - d - 0.09 };
    if (court.x1 - court.x0 < 0.4 || court.z1 - court.z0 < 0.4) return;
    this.ground(court, COURT, 0.056);
    for (let i = 0; i < 6; i++) this.tree(cx + (this.rnd() - 0.5) * (court.x1 - court.x0 - 0.3), cz + (this.rnd() - 0.5) * (court.z1 - court.z0 - 0.3), 0.36 + this.rnd() * 0.16);
  }
  /** Cottages with gardens, nx × nz of them; `big`: how many are two floors high; `fill`: how many plots are built on. */
  gardens(r: Rect, nx: number, nz: number, big: number, fill = 1): void {
    this.ground(r, GRASS, 0.035);
    const W = (r.x1 - r.x0) / nx, D = (r.z1 - r.z0) / nz, [, cz] = mid(r);
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const x = r.x0 + (i + 0.5) * W, z = r.z0 + (j + 0.5) * D;
        if (this.rnd() > fill) {
          this.tree(x, z, 0.6, this.rnd() < 0.3);
          this.tree(x + 0.3, z - 0.25, 0.45);
          continue;
        }
        this.lot('cottage', x, z, Math.min(0.56, W - 0.3), Math.min(0.46, D - 0.4), z < cz ? 2 : 0, { floors: this.rnd() < big ? 2 : 1 });
      }
    // Between the houses, behind them.
    for (let i = 0; i <= nx; i++) for (let j = 0; j < nz; j++) this.tree(r.x0 + Math.min(Math.max(i * W, 0.2), r.x1 - r.x0 - 0.2), r.z0 + (j + (this.rnd() < 0.5 ? 0.25 : 0.72)) * D, 0.34 + this.rnd() * 0.12);
  }
  park(r: Rect, pond: boolean, bandstand: boolean): void {
    this.ground(r, '#8fae56', 0.04);
    this.plan.park = { r, pond, bandstand };
    const [x, z] = mid(r), W = r.x1 - r.x0, D = r.z1 - r.z0;
    for (let i = 0; i < 40; i++) {
      const X = r.x0 + 0.2 + this.rnd() * (W - 0.4), Z = r.z0 + 0.2 + this.rnd() * (D - 0.4);
      // (Off the paths and the middle.)
      if (Math.hypot(X - x, Z - z) < 0.85 || Math.abs(Math.abs((X - x) * D) - Math.abs((Z - z) * W)) / Math.hypot(W, D) < 0.26) continue;
      this.tree(X, Z, 0.5 + this.rnd() * 0.3, i % 6 === 0);
    }
  }
  /** Cut a block with a lane, at `at` of its length. */
  lane(r: Rect, along: boolean, at: number, color: string): [Rect, Rect] {
    const L = along ? r.x1 - r.x0 : r.z1 - r.z0, m = (along ? r.x0 : r.z0) + L * at, w = 0.15, g = 0.17 / L;
    this.plan.lanes.push({ r: along ? { x0: m - w, x1: m + w, z0: r.z0, z1: r.z1 } : { x0: r.x0, x1: r.x1, z0: m - w, z1: m + w }, color });
    return [part(r, along, 0, at - g), part(r, along, at + g, 1)];
  }
}
const part = (r: Rect, along: boolean, a: number, b: number): Rect =>
  along ? { ...r, x0: r.x0 + (r.x1 - r.x0) * a, x1: r.x0 + (r.x1 - r.x0) * b } : { ...r, z0: r.z0 + (r.z1 - r.z0) * a, z1: r.z0 + (r.z1 - r.z0) * b };

const TOWN: readonly Top[] = ['gable', 'gable', 'mansard'], CITY: readonly Top[] = ['mansard', 'gable', 'mansard', 'flat'], LOW: readonly Top[] = ['gable'];

/** The city of a level (1–5) on the map of `seed`. */
export function cityPlan(level: number, seed: number): Plan {
  const p = new Planner(level, seed), h = streetHalf(level), a = STREET + h + 0.02, b = STREET - h;
  const N: Rect = { x0: -b, x1: b, z0: -EDGE, z1: -a }, S: Rect = { ...N, z0: a, z1: EDGE }, W: Rect = { x0: -EDGE, x1: -a, z0: -b, z1: b }, O: Rect = { ...W, x0: a, x1: EDGE };
  const NW: Rect = { x0: -EDGE, x1: -a, z0: -EDGE, z1: -a }, NE: Rect = { ...NW, x0: a, x1: EDGE }, SW: Rect = { ...NW, z0: a, z1: EDGE }, SE: Rect = { ...NE, z0: a, z1: EDGE };
  const lane = (r: Rect, along: boolean, at = 0.5) => p.lane(r, along, at, level > 2 ? '#a79f92' : '#b3a896');
  /** The church, its front to the square; `s`: its size. */
  const church = (s: number) => p.lot('church', a + 0.24 + 0.62 * s, 0, 0.68 * s, 1.24 * s, 3);
  if (level === 1) {
    church(1);
    p.gardens(N, 3, 2, 0.1, 0.85);
    p.gardens(W, 3, 2, 0, 0.85);
    p.gardens(NE, 3, 3, 0, 0.35);
    p.gardens(SW, 3, 3, 0, 0.55);
    p.ground(O, GRASS, 0.035);
    for (let i = 0; i < 9; i++) p.tree(O.x0 + 1.75 + rnd(i + seed) * 1.2, -1.3 + i * 0.32, 0.55, i % 3 === 0);
    // An orchard, the pond, a wood.
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) p.tree(SE.x0 + 0.45 + i * 0.56, SE.z0 + 0.4 + j * 0.56, 0.42);
    p.ground(S, '#9db862', 0.03);
    p.plan.pond = mid(S);
    for (let i = 0; i < 10; i++) p.tree(Math.cos(i * 0.63) * 1.36, p.plan.pond[1] + Math.sin(i * 0.63) * 1.2, 0.5 + rnd(i + seed) * 0.2);
    for (let i = 0; i < 16; i++) p.tree(NW.x0 + 0.4 + rnd(i + seed + 3) * 2.4, NW.z0 + 0.4 + rnd(i + seed + 13) * 2.4, 0.7, i % 2 === 0);
  } else if (level === 2) {
    church(1.2);
    const s: Style = { lo: 2, hi: 2, tops: LOW, shops: 0.7 };
    p.block(part(N, false, 0.44, 1), s);
    p.block(part(W, true, 0.44, 1), s);
    p.gardens(part(N, false, 0, 0.43), 4, 1, 0.5);
    p.gardens(part(W, true, 0, 0.43), 2, 3, 0.4);
    p.park(S, true, false);
    p.ground(part(O, true, 0, 0.62), GRASS, 0.035);
    p.gardens(part(O, true, 0.62, 1), 1, 3, 0.5);
    for (const r of [NW, SW]) for (const half of lane(r, false)) p.gardens(half, 4, 1, 0.5);
    for (const half of lane(NE, true)) p.gardens(half, 2, 3, 0.5);
    p.gardens(SE, 4, 3, 0.3, 0.9);
  } else if (level === 3) {
    church(1.25);
    const s = (lo: number, hi: number, shops: number, tops = TOWN): Style => ({ lo, hi, tops, shops });
    p.block(N, s(3, 4, 0.9));
    p.block(W, s(3, 4, 0.7));
    for (const half of lane(NW, true)) p.block(half, s(3, 4, 0.4));
    const [ne, se] = lane(NE, false);
    p.block(ne, s(2, 3, 0.4, LOW));
    p.block(se, s(3, 3, 0.7));
    p.ground(part(O, true, 0, 0.64), PAVE);
    p.block(part(O, true, 0.64, 1), s(2, 3, 0.3, LOW));
    p.park(S, true, false);
    for (const half of lane(SW, false)) p.gardens(half, 4, 1, 0.9);
    const [yard, last] = lane(SE, false);
    p.ground(yard, YARD);
    p.lot('school', mid(yard)[0], mid(yard)[1] - 0.2, 1.8, 0.64);
    for (let i = 0; i < 5; i++) p.tree(yard.x0 + 0.3 + i * 0.6, yard.z1 - 0.2, 0.4);
    p.gardens(last, 4, 1, 0.9);
  } else {
    const top = level === 5, s = (lo: number, hi: number, shops: number, tops = CITY): Style => ({ lo, hi, tops, shops });
    church(1.3);
    p.block(N, { lo: 4, hi: top ? 6 : 5, tops: CITY, shops: 1, corner: true });
    p.block(W, { lo: 4, hi: top ? 6 : 5, tops: CITY, shops: 0.9, corner: true });
    /** A tower with a square round it; `f` floors, crown: which top. */
    const tower = (x: number, z: number, w: number, f: number, roof: Top) => p.lot('tower', x, z, w, w, 0, { floors: f, top: roof });
    if (top) {
      p.ground(NW, '#d6ccb8');
      tower(NW.x0 + 0.8, NW.z0 + 0.8, 0.95, 20, 'mansard');
      tower(NW.x1 - 0.8, NW.z0 + 0.8, 0.85, 14, 'flat');
      tower(NW.x0 + 0.8, NW.z1 - 0.8, 0.85, 16, 'dome');
      tower(NW.x1 - 0.8, NW.z1 - 0.8, 0.8, 10, 'flat');
      const [q, r] = lane(NE, true, 0.42);
      p.ground(q, '#d6ccb8');
      tower(mid(q)[0], q.z0 + 0.75, 0.82, 13, 'dome');
      tower(mid(q)[0], q.z1 - 0.8, 0.82, 10, 'mansard');
      p.block(r, s(4, 5, 0.6));
    } else {
      for (const half of lane(NW, true)) p.block(half, s(4, 5, 0.5));
      const [q, r] = lane(NE, true, 0.4);
      p.ground(q, '#d6ccb8');
      tower(mid(q)[0], q.z0 + 0.75, 0.78, 10, 'flat');
      tower(mid(q)[0], q.z1 - 0.8, 0.78, 8, 'dome');
      p.block(r, s(3, 4, 0.7, TOWN));
    }
    p.ground(part(O, true, 0, 0.64), PAVE);
    p.block(part(O, true, 0.64, 1), s(3, 4, 0.5));
    p.park(S, !top, top);
    const [sw, sw2] = lane(SW, false), [yard, last] = lane(SE, false);
    p.block(sw, s(3, top ? 5 : 4, 0.6));
    p.block(sw2, s(3, 4, 0.4, TOWN));
    if (top) p.block(yard, s(4, 5, 0.7));
    else {
      p.ground(yard, YARD);
      p.lot('school', mid(yard)[0], mid(yard)[1] - 0.2, 1.8, 0.64);
      for (let i = 0; i < 5; i++) p.tree(yard.x0 + 0.3 + i * 0.6, yard.z1 - 0.2, 0.4);
    }
    p.block(last, s(3, 4, 0.4, TOWN));
  }
  if (level > 2) for (const z of [-1.25, 1.25]) for (let i = 0; i < 4; i++) p.tree(O.x0 + 0.3 + i * 0.5, z, 0.55);
  // Street trees, where there is room for them, and green along the edge, so the town doesn't end like a cut slab.
  if (level > 2) for (const v of [-STREET, STREET]) for (let i = 0; i < 12; i++) {
    const u = -4.9 + i * 0.89;
    if (Math.abs(Math.abs(u) - STREET) > h + 0.15) p.tree(u, v + Math.sign(v) * (h + 0.13), 0.3);
  }
  if (level < 4)
    for (let i = 0; i < 40; i++) {
      const q = Math.floor(i / 10), t = (rnd(i + seed) - 0.5) * 10.6;
      if (Math.abs(Math.abs(t) - STREET) > 0.55) p.tree([t, 5.4, t, -5.4][q], [5.4, t, -5.4, t][q], 0.34 + rnd(i + 7) * 0.14, i % 5 === 0);
    }
  // The order they are built in: the church, the school first, then outwards.
  const out = (l: Lot) => (l.kind === 'church' || l.kind === 'school' ? 0 : Math.hypot(l.x, l.z) + rnd(l.seed) * 2.5);
  p.plan.lots.sort((l, m) => out(l) - out(m));
  return p.plan;
}
