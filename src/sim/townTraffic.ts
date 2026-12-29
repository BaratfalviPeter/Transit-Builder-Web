/**
 * townTraffic — the cars and vans inside the city (town.ts).
 *
 * A way is a list of steps: one bend per cell, from the middle of one edge to
 * the middle of the next, on the right-hand side of the road (`piece`). Cars
 * keep their distance to the one ahead; where streets meet each asks for the
 * crossing and gets it if nobody crossing its way is on it and there is room
 * behind it — so a queue never stands in a crossing. At a plain crossing
 * everybody slows down, a light lets one direction through at speed, a
 * roundabout lets those on the ring go first.
 */

import { DIR, SHELF, VAN_LOAD, cellX, cellZ, type Gate, type Home, type Place, type TownSim } from './town';

/** A fast road over the houses, from cell a to b; the directions it leaves them in. */
export interface Fly {
  a: number;
  b: number;
  da: number;
  db: number;
  /** (Filled in here.) */
  len: number;
}

/** Cars keep this far apart (middle to middle; a bus is longer, see `long`); how far right of the middle they drive. */
export const GAP = 0.46, LANE = 0.15;
/** Cells a second; speeding up, braking. */
const SPEED = 2.5, FLY_SPEED = 5.5, ACC = 4, DEC = 8;
/** The hardest anybody brakes, and how much closer than `GAP` it may come to do no worse. */
const HARD = 13, SPARE = 0.11;
/** One follows a car that moves closer than one that stands: counting on so much of its speed. */
const FOLLOW = 0.7;
/** Half of the part of a crossing nobody may stand in; the stop line before it. */
const CORE = 0.27, LINE = 0.16;
/** A bus reaches so much further than a car, before and behind. */
const BUS = 0.08;
const long = (c: Car) => (c.bus ? BUS : 0);
/** The rails of a crossing are wider than a lane: so much later is it clear. */
const RAILS = 0.07;
/** The speed from which one can still brake, evenly, to `to` within `room` (steps of `dt`). */
const brake = (room: number, dt: number, to = 0): number => Math.sqrt(DEC * DEC * dt * dt + to * to + 2 * DEC * Math.max(0, room)) - DEC * dt;
/** So many cars at once on a roundabout. */
export const RING_MAX = 7;
/** A cell of a bus lane counts as so much of one in the street: buses rather go there. */
const LANE_COST = 0.6;
/** Speed over a plain crossing / at a green light / on a ring / round a sharp bend. */
const SLOW = 0.7, GREEN = 2.2, RING = 2.2, SHARP = 1.3;
/** Seconds of green for one direction. */
export const GREEN_TIME = 8;
/** Seconds at the car park / at the market or the gate with goods. */
const VISIT = 2.2, UNLOAD = 2.5;
/** Waiting this long, a car goes although there is little room behind the crossing. */
const PATIENCE = 14;
/** Standing still for this long, a driver gives up and goes home (so no jam lasts for ever). */
const GIVE_UP = 40;
/** Seconds stood on a cell lately that keep others from setting out. */
export const TOO_LONG = 38;

const SAMPLES = 10;
/** A bend through a cell, relative to its middle. */
export interface Piece {
  key: number;
  /** In from the edge towards direction `a`, out to `b` (8: starts / ends in the middle). */
  a: number;
  b: number;
  x: Float32Array;
  z: Float32Array;
  /** Way done at each sample. */
  at: Float32Array;
  len: number;
  /** Speed the bend allows. */
  v: number;
}
export const NONE = 8;
const norm = (d: number): [number, number] => {
  const l = Math.hypot(...DIR[d]);
  return [DIR[d][0] / l, DIR[d][1] / l];
};
const pieces = new Map<number, Piece>();

/** `ra` / `rb`: that edge belongs to a ring (one-way: driven in the middle). */
export function piece(a: number, b: number, ra = false, rb = false): Piece {
  const key = a + b * 9 + (ra ? 81 : 0) + (rb ? 162 : 0);
  const old = pieces.get(key);
  if (old) return old;
  // Start and end: on the right of the way in / out.
  const oa = ra ? 0 : LANE, ob = rb ? 0 : LANE;
  const p0 = [0, 0], p1 = [0, 0];
  let u = [0, 0], v = [0, 0];
  if (a !== NONE) {
    const [dx, dz] = norm(a);
    u = [-dx, -dz];
    p0[0] = DIR[a][0] / 2 - u[1] * oa;
    p0[1] = DIR[a][1] / 2 + u[0] * oa;
  }
  if (b !== NONE) {
    v = norm(b);
    p1[0] = DIR[b][0] / 2 - v[1] * ob;
    p1[1] = DIR[b][1] / 2 + v[0] * ob;
  }
  // (Coming and going keep to their sides of a drive, too.)
  if (a === NONE) p0.splice(0, 2, -v[1] * ob, v[0] * ob);
  if (b === NONE) p1.splice(0, 2, -u[1] * oa, u[0] * oa);
  // The bend's middle: where the two lanes meet; an even curve when they (nearly) don't.
  const det = u[0] * v[1] - u[1] * v[0];
  const x = new Float32Array(SAMPLES + 1), z = new Float32Array(SAMPLES + 1), at = new Float32Array(SAMPLES + 1);
  let c1 = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2], c2 = c1;
  if (a !== NONE && a === b) {
    c1 = [p0[0] + u[0] * 0.75, p0[1] + u[1] * 0.75];
    c2 = [p1[0] - v[0] * 0.75, p1[1] - v[1] * 0.75];
  } else if (Math.abs(det) > 0.1) {
    const t = ((p1[0] - p0[0]) * v[1] - (p1[1] - p0[1]) * v[0]) / det;
    const m = [p0[0] + u[0] * t, p0[1] + u[1] * t];
    c1 = [p0[0] + (m[0] - p0[0]) * 0.67, p0[1] + (m[1] - p0[1]) * 0.67];
    c2 = [p1[0] + (m[0] - p1[0]) * 0.67, p1[1] + (m[1] - p1[1]) * 0.67];
  } else {
    c1 = [p0[0] + (p1[0] - p0[0]) / 3, p0[1] + (p1[1] - p0[1]) / 3];
    c2 = [p0[0] + ((p1[0] - p0[0]) * 2) / 3, p0[1] + ((p1[1] - p0[1]) * 2) / 3];
  }
  let len = 0;
  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES, q = 1 - t, k0 = q * q * q, k1 = 3 * q * q * t, k2 = 3 * q * t * t, k3 = t * t * t;
    x[i] = k0 * p0[0] + k1 * c1[0] + k2 * c2[0] + k3 * p1[0];
    z[i] = k0 * p0[1] + k1 * c1[1] + k2 * c2[1] + k3 * p1[1];
    if (i) len += Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
    at[i] = len;
  }
  const turn = a === NONE || b === NONE ? 0 : Math.abs((((b - (a ^ 4) + 12) % 8) - 4));
  const p: Piece = { key, a, b, x, z, at, len, v: ra || rb ? RING : turn >= 2 ? SHARP : turn === 1 ? 2 : SPEED };
  pieces.set(key, p);
  return p;
}

/** Do two ways through the same crossing touch? (Not when they come in together: then one follows the other.) */
const touching = new Map<number, boolean>();
function cross(p: Piece, q: Piece, bus = false): boolean {
  if (p.a === q.a) return false;
  if (p.b === q.b) return true;
  const key = (Math.min(p.key, q.key) * 400 + Math.max(p.key, q.key)) * 2 + (bus ? 1 : 0);
  let hit = touching.get(key);
  if (hit === undefined) {
    hit = false;
    for (let i = 0; i <= SAMPLES && !hit; i++) for (let j = 0; j <= SAMPLES; j++) if (Math.hypot(p.x[i] - q.x[j], p.z[i] - q.z[j]) < (bus ? 0.25 : 0.19)) hit = true;
    touching.set(key, hit);
  }
  return hit;
}

export interface Step {
  /** The cell, or −1 on a fast road. */
  n: number;
  /** The cell it comes from, or −1. */
  from: number;
  p: Piece;
  fly: Fly | null;
  /** On a fast road: from b to a. */
  back: boolean;
  len: number;
}

export interface Car {
  id: number;
  home: Home | null;
  gate: Gate | null;
  /** Where to; null: homewards. */
  to: Place | null;
  /** Van: goods on board. */
  load: number;
  way: Step[];
  /** Step it is on, and how far along it. */
  i: number;
  s: number;
  v: number;
  /** Standing in the car park: slot, days left. −1: driving. */
  slot: number;
  wait: number;
  /** The crossing (step number) it has / it asks for, since when. */
  has: number;
  asks: number;
  since: number;
  /** A bus of a line (transit.ts). Seconds it has stood in the bay of a stop, or −1; it wants out; where it came in. */
  bus: boolean;
  bay: number;
  wants: boolean;
  came: [number, number, number];
  /** The direction it leaves its next stop in, or −1. */
  leaves: number;
  /** Seconds stood still lately. */
  stood: number;
  /** Where it is, and was at the last tick: x, y, z, angle. */
  pos: [number, number, number, number];
  was: [number, number, number, number];
  /** And at the steps between, when a tick has more than one (the game runs fast): four numbers each. */
  mid: number[];
}
/** Where a car is to be drawn, `u` of the way through the last tick: along the way it really went, not across the corner. */
export function drawPose(c: Pick<Car, 'pos' | 'was' | 'mid'>, u: number, out: number[]): number[] {
  const n = c.mid.length / 4 + 1, at = Math.min(n - 1, Math.floor(u * n)), k = u * n - at;
  for (let j = 0; j < 4; j++) {
    const a = at ? c.mid[(at - 1) * 4 + j] : c.was[j], b = at === n - 1 ? c.pos[j] : c.mid[at * 4 + j];
    out[j] = a + (j === 3 ? wrap(b - a) : b - a) * k;
  }
  return out;
}

/** How far beside the lane a bus stands at its stop; seconds it takes to get there. */
const BAY = 0.18, PULL_IN = 1.3;
/** Over so much of its way it moves over to the stop, and back; it waits this far behind one that stands there. */
const OVER = 0.95, BEHIND = GAP + 2 * BUS;
/** Seconds into a parking place, and out of it (they belong to the visit). */
const PARK = 0.9;
const soft = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** The part of its step on which a car is on the lane out of the cell (a bus starting there: all of it). */
const outward = (s: Step) => (s.p.a === NONE ? 0 : s.len / 2);

export interface Field {
  /** Cost from each cell to the target; the next cell on the way. */
  dist: Float32Array;
  next: Int16Array;
}

export class Traffic {
  cars: Car[] = [];
  private nextId = 1;
  private readonly fields = new Map<number, Field>();
  /** Cars by where they come into / leave a cell (cell × 9 + direction), rebuilt every step. */
  private inn = new Map<number, Car[]>();
  private out = new Map<number, Car[]>();
  private onFly = new Map<string, Car[]>();
  /** Cars that have got a crossing. */
  private holders = new Map<number, Car[]>();
  private time = 0;
  private lastGone = 0;
  /** Drivers who gave up so far. */
  gone = 0;
  /** Seconds stood on a cell lately. */
  private readonly jams = new Map<number, number>();
  /** Doors: when a car last came out of a home or a car park. */
  private readonly door = new Map<number, number>();

  constructor(private readonly town: TownSim) {}

  clear(): void {
    this.cars = [];
    this.fields.clear();
    this.jams.clear();
    this.holders.clear();
    this.door.clear();
  }

  // ------------------------------------------------------------------ ways

  /** The way from everywhere to a cell (a home's, a car park's, a gate's). */
  /** (Only a bus may go along the lane in an avenue's middle.) */
  field(target: number, bus = false): Field {
    const lanes = bus && this.town.greens.size > 0, key = lanes ? -1 - target : target;
    const old = this.fields.get(key);
    if (old) return old;
    const t = this.town, n = t.arms.length;
    const f: Field = { dist: new Float32Array(n).fill(Infinity), next: new Int16Array(n).fill(-1) };
    f.dist[target] = 0;
    // Backwards from the target; a small heap by cost.
    const heap: Array<[number, number]> = [[0, target]];
    const push = (e: [number, number]) => {
      let i = heap.push(e) - 1;
      while (i > 0) {
        const up = (i - 1) >> 1;
        if (heap[up][0] <= heap[i][0]) break;
        [heap[up], heap[i]] = [heap[i], heap[up]];
        i = up;
      }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ; ) {
          const l = i * 2 + 1, r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    const reach = (from: number, c: number, cost: number) => {
      if (cost >= f.dist[from]) return;
      f.dist[from] = cost;
      f.next[from] = c;
      push([cost, from]);
    };
    while (heap.length) {
      const [cost, c] = pop();
      if (cost > f.dist[c] + 1e-4) continue;
      // (No way leads through a home or a car park.)
      if (c !== target && t.isEnd(c)) continue;
      const here = cost + (t.ways(c) > 2 && !t.ringOf(c) ? (t.lights.has(c) ? 0.4 : 0.7) : 0);
      for (let d = 0; d < 8; d++) {
        const from = t.to(c, d);
        if (from < 0 || !(t.arms[from] & (1 << (d ^ 4)))) continue;
        const lane = t.busOnly(from, c);
        if (!lane || lanes) reach(from, c, here + (d % 2 ? 1.414 : lane ? LANE_COST : 1));
      }
      for (const y of t.flies) {
        const other = y.a === c ? y.b : y.b === c ? y.a : -1;
        if (other >= 0) reach(other, c, here + 1 + this.flyLength(y) * (SPEED / FLY_SPEED));
      }
    }
    this.fields.set(key, f);
    return f;
  }
  flyLength(f: Fly): number {
    if (!f.len) f.len = Math.max(0.5, Math.hypot(cellX(f.b) + DIR[f.db][0] / 2 - cellX(f.a) - DIR[f.da][0] / 2, cellZ(f.b) + DIR[f.db][1] / 2 - cellZ(f.a) - DIR[f.da][1] / 2));
    return f.len;
  }
  private flyBetween(a: number, b: number): Fly | null {
    return this.town.flies.find((f) => (f.a === a && f.b === b) || (f.a === b && f.b === a)) ?? null;
  }

  /** The steps along cells; `from`: the cell before the first one (else it starts there). */
  steps(cells: readonly number[], from = -1): Step[] {
    const t = this.town, out: Step[] = [];
    const arm = (c: number, o: number): [number, boolean] => {
      const f = this.flyBetween(c, o);
      if (f && t.dirOf(c, o) < 0) return [f.a === c ? f.da : f.db, false];
      return [t.dirOf(c, o), false];
    };
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k], prev = k ? cells[k - 1] : from, next = k < cells.length - 1 ? cells[k + 1] : -1;
      const a = prev < 0 ? NONE : arm(c, prev)[0], b = next < 0 ? NONE : arm(c, next)[0];
      const p = piece(a, b, prev >= 0 && t.dirOf(prev, c) >= 0 && t.onRing(prev, c), next >= 0 && t.dirOf(c, next) >= 0 && t.onRing(c, next));
      out.push({ n: c, from: prev, p, fly: null, back: false, len: p.len });
      if (next >= 0 && t.dirOf(c, next) < 0) {
        const f = this.flyBetween(c, next)!;
        out.push({ n: -1, from: c, p, fly: f, back: f.b === c, len: this.flyLength(f) });
      }
    }
    return out;
  }
  cells(from: number, target: number, bus = false): number[] | null {
    const f = this.field(target, bus);
    if (f.dist[from] === Infinity) return null;
    const out = [from];
    for (let c = from; c !== target && out.length < 999; ) out.push((c = f.next[c]));
    return out;
  }

  // ------------------------------------------------------------------ sending cars

  /** A new bus, in the bay of its first stop, going on along cells. */
  sendBus(cells: readonly number[]): Car {
    const [x, z] = [cellX(cells[0]), cellZ(cells[0])];
    const c: Car = { id: this.nextId++, home: null, gate: null, to: null, load: 0, way: this.steps(cells), i: 0, s: 0, v: 0, slot: -1, wait: 0, has: -1, asks: -1, since: 0, bus: true, bay: PULL_IN, wants: false, came: [x, z, NaN], leaves: -1, stood: 0, pos: [x, 0, z, 0], was: [x, 0, z, 0], mid: [] };
    this.place(c);
    c.was = [...c.pos];
    this.cars.push(c);
    return c;
  }
  /** Its way from the cell it is on. */
  goOn(c: Car, cells: readonly number[]): void {
    const way = this.steps(cells, c.way[c.i].from);
    c.s = (c.s / c.way[c.i].len) * way[0].len;
    Object.assign(c, { way, i: 0, has: -1, asks: -1 });
  }
  /** Has a bus got to the stop at the end of its way? */
  atEnd(c: Car): boolean {
    const last = c.way.length - 1;
    return c.bay < 0 && c.i === last && c.s >= c.way[last].len - 0.02;
  }
  /** Off the lane, to go on along `cells` later. False: another bus stands there. */
  pullIn(c: Car, cells: readonly number[]): boolean {
    const way = this.steps(cells);
    if (this.inBay(c, cells[0], way[0].p.b)) return false;
    // (Turning round it needs the other lane, too; nobody waits for that for ever.)
    if (way[0].p.b === c.way[c.i].p.a && c.stood < 5 && this.cars.some((o) => o !== c && o.slot < 0 && o.bay < 0 && o.v > 0.3 && Math.hypot(o.pos[0] - cellX(cells[0]), o.pos[2] - cellZ(cells[0])) < 0.75)) return false;
    Object.assign(c, { way, i: 0, s: 0, v: 0, has: -1, asks: -1, bay: 0, wants: false, came: [c.pos[0], c.pos[2], c.pos[3]], leaves: -1 });
    return true;
  }
  /** The bus standing at a stop, on the side of those who leave it in direction `b`. */
  private inBay(c: Car, n: number, b: number, until = Infinity): boolean {
    return this.cars.some((o) => o !== c && o.bay >= 0 && o.bay < until && o.way[0].n === n && o.way[0].p.b === b);
  }
  /** It is going to stop behind another bus, standing at its stop. (One that turns there waits beside it, once that is out of the way.) */
  private bayTaken(c: Car): boolean {
    const s = c.way[c.way.length - 1];
    return c.bus && c.bay < 0 && c.leaves >= 0 && this.inBay(c, s.n, c.leaves, c.leaves === s.p.a ? PULL_IN : Infinity);
  }
  /** Does another bus stand in the street, waiting for this one to leave the stop? */
  bayWanted(c: Car): boolean {
    return this.cars.some((o) => o !== c && o.bus && o.bay < 0 && o.way[o.way.length - 1].n === c.way[0].n && o.i >= o.way.length - 2 && o.v < 0.1);
  }
  /** Back onto the lane, if there is room. */
  pullOut(c: Car): boolean {
    c.wants = true;
    const s = c.way[0], [dx, dz] = norm(s.p.b), x = cellX(s.n) - dz * LANE, z = cellZ(s.n) + dx * LANE;
    // (One waiting at a side street's line is not in its way: they would wait for each other.)
    const aside = (o: Car) => o.v < 0.05 && o.asks === o.i && o.has < o.i && o.way[o.i].n === s.n && o.way[o.i].p.a % 4 !== s.p.b % 4;
    if (this.cars.some((o) => o !== c && o.slot < 0 && o.bay < 0 && !(o.bus && this.atEnd(o)) && !aside(o) && Math.hypot(o.pos[0] - x, o.pos[2] - z) < GAP - 0.05 + BUS + long(o))) return false;
    c.bay = -1;
    c.wants = false;
    return true;
  }
  dropBus(c: Car | null): void {
    if (c) this.cars = this.cars.filter((o) => o !== c);
  }
  /** Is a car on a crossing (or let onto it)? */
  busyAt(c: number): boolean {
    return (this.holders.get(c)?.length ?? 0) > 0;
  }

  private send(car: Omit<Car, 'id' | 'bus' | 'bay' | 'wants' | 'came' | 'leaves' | 'way' | 'i' | 's' | 'v' | 'slot' | 'wait' | 'has' | 'asks' | 'since' | 'stood' | 'pos' | 'was' | 'mid'>, from: number, target: number): boolean {
    const cells = this.cells(from, target);
    if (!cells || cells.length < 2 || !this.clearDoor(from)) return false;
    const x = cellX(from), z = cellZ(from);
    const c: Car = { ...car, id: this.nextId++, way: this.steps(cells), i: 0, s: 0, v: 0, slot: -1, wait: 0, has: -1, asks: -1, since: 0, bus: false, bay: -1, wants: false, came: [0, 0, 0], leaves: -1, stood: 0, pos: [x, 0, z, 0], was: [x, 0, z, 0], mid: [] };
    this.place(c);
    c.was = [...c.pos];
    this.cars.push(c);
    this.door.set(from, this.time);
    return true;
  }
  /** One after the other out of a door, and only if nobody stands before it. */
  private clearDoor(c: number): boolean {
    if (this.time - (this.door.get(c) ?? -9) < 0.6) return false;
    return !this.cars.some((o) => o.slot < 0 && o.way[o.i].n === c && o.way[o.i].p.a === NONE && o.s < GAP);
  }

  /** The holiday begins: the streets are empty (buses stand where they are). */
  allHome(): void {
    for (const c of [...this.cars]) if (!c.bus) this.goHome(c);
  }

  private dispatch(): void {
    const t = this.town;
    for (const p of t.places) {
      if (p.shut !== null) continue;
      const wanted = p.kind === 'market' ? Math.min(p.pins, p.stock) : p.pins;
      let free = wanted - p.coming - p.riding;
      if (free <= 0) continue;
      const f = this.field(p.at);
      if (t.mixed) {
        for (const w of t.waitingFor(p)) {
          if (free <= 0) break;
          if (w.home.cars > 0 && this.setOut(w.home, p)) {
            t.wishes.splice(t.wishes.indexOf(w), 1);
            free--;
          }
        }
        continue;
      }
      const homes = t.homes.filter((h) => h.kind === p.kind && h.cars > 0 && f.dist[h.at] < Infinity).sort((a, b) => f.dist[a.at] - f.dist[b.at]);
      for (const h of homes) {
        if (free <= 0) break;
        if (this.setOut(h, p)) free--;
      }
    }
    // The vans: to the emptiest market they reach.
    if (t.goods < VAN_LOAD) return;
    const market = t.places.filter((p) => p.kind === 'market' && p.stock + p.due <= SHELF + 6 * (p.size - 1) - VAN_LOAD).sort((a, b) => a.stock + a.due - b.stock - b.due);
    for (const p of market) {
      if (t.goods < VAN_LOAD) return;
      const f = this.field(p.at);
      const g = t.gates.filter((q) => q.vans > 0 && f.dist[q.at] < Infinity).sort((a, b) => f.dist[a.at] - f.dist[b.at])[0];
      if (!g || !this.send({ home: null, gate: g, to: p, load: VAN_LOAD }, g.at, p.at)) continue;
      g.vans--;
      p.due += VAN_LOAD;
      t.goods -= VAN_LOAD;
    }
  }

  private setOut(h: Home, p: Place): boolean {
    // (Nobody sets out into a long jam: they wait at home, and the town doesn't seize up.)
    const way = this.cells(h.at, p.at);
    if (!way || way.some((c) => this.jamAt(c) > TOO_LONG) || !this.send({ home: h, gate: null, to: p, load: 0 }, h.at, p.at)) return false;
    h.cars--;
    p.coming++;
    return true;
  }
  /** A home was pulled down: its cars are gone. */
  homeGone(h: Home): void {
    for (const c of [...this.cars]) if (c.home === h) this.goHome(c);
  }

  // ------------------------------------------------------------------ the roads changed

  /** Everybody looks for a way again; who stands where there is no road any more is back at home. */
  roadsChanged(): void {
    this.fields.clear();
    this.lamps.clear();
    const t = this.town;
    t.transit.roadsChanged();
    const there = (a: number, b: number) => {
      const d = t.dirOf(a, b);
      return d >= 0 ? (t.arms[a] & (1 << d)) !== 0 : this.flyBetween(a, b) !== null;
    };
    for (const c of [...this.cars]) {
      if (c.bus) {
        if (!t.transit.rebus(c)) {
          t.transit.busGone(c);
          this.dropBus(c);
        }
        continue;
      }
      if (c.slot >= 0) {
        if (!t.places.includes(c.to!)) this.goHome(c);
        continue;
      }
      const target = c.to ? c.to.at : c.home ? c.home.at : c.gate!.at;
      // The cells of its way from the one it is on (or the one the fast road leads to).
      const onFly = c.way[c.i].fly !== null;
      const cells = c.way.slice(c.i).filter((s) => s.n >= 0).map((s) => s.n);
      const before = c.way[c.i].from;
      const here = cells[0], next = cells[1] ?? -1;
      if ((onFly && !t.flies.includes(c.way[c.i].fly!)) || (!t.arms[here] && !t.isEnd(here)) || (before >= 0 && !there(before, here)) || (next >= 0 && !there(here, next))) {
        this.goHome(c);
        continue;
      }
      if (next < 0) continue; // it is turning in
      const on = this.cells(onFly ? here : next, target) ?? this.turnBack(c, onFly ? here : next);
      if (!on) {
        this.goHome(c);
        continue;
      }
      const way = this.steps(onFly ? on : [here, ...on], before);
      if (onFly) way.unshift({ ...c.way[c.i] });
      // (The bend it is on may have changed its shape: the same share of it is done.)
      c.s = (c.s / c.way[c.i].len) * way[0].len;
      c.way = way;
      c.i = 0;
      c.has = c.asks = -1;
    }
    this.holders.clear();
  }
  /** No way there any more: turn for home, if there is one. */
  private turnBack(c: Car, from: number): number[] | null {
    this.letGo(c);
    return this.cells(from, c.home ? c.home.at : c.gate!.at);
  }
  /** It is not expected any more. */
  private letGo(c: Car): void {
    if (!c.to) return;
    if (c.home) c.to.coming = Math.max(0, c.to.coming - 1);
    else {
      c.to.due = Math.max(0, c.to.due - c.load);
      this.town.goods += c.load;
      c.load = 0;
    }
    c.to = null;
  }
  private goHome(c: Car): void {
    if (c.slot >= 0) c.to!.parked = c.to!.parked.filter((s) => s !== c.slot);
    else this.letGo(c);
    if (c.home) c.home.cars++;
    else c.gate!.vans++;
    this.cars = this.cars.filter((o) => o !== c);
  }

  // ------------------------------------------------------------------ driving

  mark(): void {
    this.fresh = true;
    for (const c of this.cars) {
      for (let k = 0; k < 4; k++) c.was[k] = c.pos[k];
      c.mid.length = 0;
    }
  }
  /** The first step of a tick is still to come. */
  private fresh = true;

  step(dt: number): void {
    if (!this.fresh) for (const c of this.cars) c.mid.push(...c.pos);
    this.fresh = false;
    this.time += dt;
    if (this.time % 0.3 < dt) this.dispatch();
    this.sort();
    this.crossings();
    for (const c of this.cars) if (c.bay >= 0) this.place(c);
      else if (c.slot < 0) this.drive(c, dt);
    for (const c of [...this.cars]) if (!c.bus) this.arrive(c, dt);
    // One after the other: the first ones often free the rest.
    if (this.time - this.lastGone > 1.5) {
      const tired = this.cars.reduce<Car | null>((a, c) => (c.slot < 0 && !c.bus && c.stood > Math.max(GIVE_UP, a?.stood ?? 0) ? c : a), null);
      if (tired) {
        this.lastGone = this.time;
        this.gone++;
        this.goHome(tired);
      }
    }
    const fade = Math.exp(-dt / 20);
    for (const [k, v] of this.jams) {
      if (v * fade < 0.05) this.jams.delete(k);
      else this.jams.set(k, v * fade);
    }
  }

  private sort(): void {
    this.inn.clear();
    this.out.clear();
    this.onFly.clear();
    const put = <K>(m: Map<K, Car[]>, k: K, c: Car) => {
      const l = m.get(k);
      if (l) l.push(c);
      else m.set(k, [c]);
    };
    for (const c of this.cars) {
      if (c.slot >= 0) continue;
      const s = c.way[c.i];
      // (A bus in its bay is in nobody's way; when it wants out they let it in.)
      if (c.bay >= 0) {
        if (c.wants) put(this.out, s.n * 9 + s.p.b, c);
        continue;
      }
      if (s.fly) put(this.onFly, this.flyKey(s), c);
      else {
        put(this.inn, s.n * 9 + s.p.a, c);
        put(this.out, s.n * 9 + s.p.b, c);
      }
    }
  }
  private flyKey(s: Step): string {
    return `${s.fly!.a} ${s.fly!.b} ${s.back}`;
  }

  /** How fast the car ahead goes (as `ahead` found it last). */
  private pace = 0;
  /** Room to the car ahead. */
  private ahead(c: Car): number {
    const s = c.way[c.i];
    let best = Infinity;
    const see = (o: Car, room: number) => {
      if (room >= best) return;
      best = room;
      this.pace = o.v;
    };
    if (s.fly) {
      for (const o of this.onFly.get(this.flyKey(s)) ?? []) if (o !== c && (o.s > c.s || (o.s === c.s && o.id < c.id))) see(o, o.s - c.s - long(o) - long(c));
    } else {
      const half = s.len / 2;
      for (const o of this.inn.get(s.n * 9 + s.p.a) ?? []) {
        if (o === c || o.s < c.s || (o.s === c.s && o.id > c.id)) continue;
        if (o.way[o.i].p.b === s.p.b || o.s < half + 0.2 + long(o)) see(o, o.s - c.s - long(o) - long(c));
      }
      if (s.p.b !== NONE)
        for (const o of this.out.get(s.n * 9 + s.p.b) ?? []) {
          const q = o.way[o.i];
          if (o === c || q.p.a === s.p.a || o.s < outward(q)) continue;
          const gap = s.len - c.s - (q.len - o.s);
          // (Who is too near to stop for a bus that wants out goes first.)
          if (o.bay >= 0 && gap < GAP + BUS + long(c) + (c.v * c.v) / (2 * DEC)) continue;
          if (gap > 0 || (gap === 0 && o.id < c.id)) see(o, gap - long(o) - long(c));
        }
    }
    if (best < Infinity) return best;
    let way = s.len - c.s;
    for (let k = c.i + 1; k < c.way.length && k <= c.i + 3 && way < 2.2; k++) {
      const near = this.firstIn(c.way[k], c);
      if (near < Infinity) return way + near - long(c);
      way += c.way[k].len;
    }
    return Infinity;
  }
  /** How far into a step the first car on it is (a bus: its longer tail). */
  private firstIn(q: Step, me: Car): number {
    let best = Infinity;
    const see = (o: Car, room: number) => {
      if (room >= best) return;
      best = room;
      this.pace = o.v;
    };
    if (q.fly) {
      for (const o of this.onFly.get(this.flyKey(q)) ?? []) if (o !== me) see(o, o.s - long(o));
      return best;
    }
    for (const o of this.inn.get(q.n * 9 + q.p.a) ?? []) if (o !== me && (o.way[o.i].p.b === q.p.b || o.s < o.way[o.i].len / 2 + 0.2 + long(o))) see(o, o.s - long(o));
    if (q.p.b !== NONE)
      for (const o of this.out.get(q.n * 9 + q.p.b) ?? []) {
        const w = o.way[o.i];
        if (o !== me && w.p.a !== q.p.a && o.s >= outward(w)) see(o, q.len - (w.len - o.s) - long(o));
      }
    return best;
  }

  /** Does a cell need asking? 0 no, 1 only a home's drive joins there, 2 streets meet, 3 on a ring. */
  private kind(s: Step): 0 | 1 | 2 | 3 {
    if (s.fly || s.p.a === NONE || s.p.b === NONE) return 0;
    const t = this.town;
    if (t.rounds.length && t.ringOf(s.n)) return 3;
    if (t.ways(s.n) > 2) return 2;
    if (t.transit.crossing(s.n) ) return 1;
    let n = 0;
    for (let m = t.allArms(s.n); m; m >>= 1) n += m & 1;
    return n > 2 ? 1 : 0;
  }
  /** Is it green for those coming from direction a? (Nobody there yet: green for all.) */
  green(c: number, a: number): boolean {
    const l = this.lamps.get(c);
    return !l || (this.time >= l.from && (l.a === a || l.b === a));
  }
  /**
   * A light looks who is there: one arm has green, and the one across too as long as their ways don't cross.
   * It stays while they come, up to GREEN_TIME when others wait; then those who came first are next.
   */
  private lamp(n: number, list: ReadonlyArray<{ c: Car; s: Step; line: number }>): void {
    const l = this.lamps.get(n);
    const front = (a: number) => list.filter((e) => e.s.p.a === a).sort((x, y) => x.line - y.line)[0];
    if (l && this.time < l.from + 1) return;
    const others = list.filter((e) => !l || (e.s.p.a !== l.a && e.s.p.a !== l.b)).sort((x, y) => x.c.since - y.c.since);
    if (!others.length || (l && this.time < l.from + GREEN_TIME && (front(l.a) || front(l.b)))) return;
    const first = front(others[0].s.p.a), a = first.s.p.a, across = front((a + 4) % 8);
    this.lamps.set(n, { a, b: !across || !cross(first.s.p, across.s.p) ? (a + 4) % 8 : -1, from: this.time + (l ? 0.45 : 0) });
  }
  private readonly lamps = new Map<number, { a: number; b: number; from: number }>();

  private readonly kinds = new Map<Step, 0 | 1 | 2 | 3>();

  private crossings(): void {
    this.kinds.clear();
    const asking = new Map<number, Array<{ c: Car; k: number; s: Step; first: number; line: number }>>();
    for (const [n, list] of this.holders) {
      const still = list.filter((c) => c.slot < 0 && c.bay < 0 && !this.stuck(c, n) && ((c.way[c.has]?.n === n && c.i < c.has) || this.past(c, n) < this.core(c, n)) && this.cars.includes(c));
      for (const c of list) if (!still.includes(c) && c.way[c.has]?.n === n) c.has = -1;
      if (still.length) this.holders.set(n, still);
      else this.holders.delete(n);
    }
    for (const c of this.cars) {
      // (On its way out of one it already asks for the next: that may be right behind it.)
      const out = c.has === c.i && c.s >= c.way[c.i].len / 2;
      if (c.slot >= 0 || c.bay >= 0 || (c.has >= c.i && !out)) continue;
      let way = out ? c.way[c.i].len - c.s : -c.s;
      for (let k = out ? c.i + 1 : c.i; k < c.way.length && way < 1.3; k++) {
        const s = c.way[k], kind = this.kind(s), line = s.len / 2 - this.stops(c, kind);
        if (kind && (k > c.i || c.s < s.len / 2 - CORE + 0.02)) {
          if (way + line < 1.1) {
            if (c.asks !== k) {
              c.asks = k;
              c.since = this.time;
            }
            // Who goes first: the ring, a bus, the street past a drive, then as they came.
            const t = this.town, ring = kind === 3 && DIAGONAL[s.p.a];
            const drive = kind === 1 && (t.homeAt(t.to(s.n, s.p.a)) !== null || t.homeAt(t.to(s.n, s.p.b)) !== null);
            const tired = this.time - c.since > PATIENCE;
            const first = ring || c.bus || (kind === 1 && !drive) ? -1e6 + c.since : drive && !tired ? 1e6 + c.since : c.since;
            const list = asking.get(s.n);
            if (list) list.push({ c, k, s, first, line: way + line });
            else asking.set(s.n, [{ c, k, s, first, line: way + line }]);
          }
          break;
        }
        way += s.len;
      }
    }
    // Never a full ring: with a gap left on it, it always turns.
    const onRing = new Map<number, number>(), ringAt = (n: number) => this.town.ringOf(n)?.at ?? -1;
    if (this.town.rounds.length)
      for (const c of this.cars) {
        if (c.slot >= 0) continue;
        const r = Math.max(ringAt(c.way[c.i].n), c.has > c.i ? ringAt(c.way[c.has].n) : -1);
        if (r >= 0) onRing.set(r, (onRing.get(r) ?? 0) + 1);
      }
    for (const [n, list] of asking) {
      list.sort((a, b) => a.first - b.first);
      const held = this.holders.get(n) ?? [];
      const light = this.town.lights.has(n);
      if (!this.town.transit.passable(n)) continue;
      // (No green for those who can't go anyway, as long as somebody else can.)
      if (light) {
        const able = list.filter((e) => this.room(e.c, e.k, held));
        this.lamp(n, able.length ? able : list);
      }
      const waiting: typeof list = [];
      for (const e of list) {
        const tired = this.time - e.c.since > PATIENCE;
        // Only the first in its lane: one behind it would hold the crossing and never get there.
        if (list.some((o) => o.s.p.a === e.s.p.a && o.line < e.line && o.c.has !== o.k)) continue;
        // (Who has to wait for room or a green light lets the others across.)
        if ((light && !this.green(n, e.s.p.a)) || !(this.room(e.c, e.k, held) || (tired && this.time - e.c.since > PATIENCE * 2))) continue;
        const ring = onRing.size && !DIAGONAL[e.s.p.a] ? ringAt(n) : -1;
        if (ring >= 0 && e.k > 0 && ringAt(e.c.way[e.k - 1].n) < 0 && (onRing.get(ring) ?? 0) >= RING_MAX) continue;
        const ok =
          !held.some((h) => h !== e.c && cross(this.across(h, n), e.s.p, h.bus || e.c.bus)) &&
          // (Nobody cuts in before one that has been waiting for long, or that has the right of way.)
          !waiting.some((w) => (w.first < -1e5 || this.time - w.c.since > 4) && cross(w.s.p, e.s.p, w.c.bus || e.c.bus));
        if (ok) {
          e.c.has = e.k;
          if (!held.includes(e.c)) held.push(e.c);
          if (ring >= 0) onRing.set(ring, (onRing.get(ring) ?? 0) + 1);
        } else waiting.push(e);
      }
      if (held.length) this.holders.set(n, held);
    }
  }
  /** It was let onto a crossing but stands in a queue before it: it lets the others go. */
  private stuck(c: Car, n: number): boolean {
    const s = c.way[c.has];
    return c.v < 0.05 && s?.n === n && (c.i < c.has || c.s < s.len / 2 - CORE - long(c)) && this.ahead(c) < GAP + 0.06;
  }
  /** How far it is past the middle of a cell it has come over (−1 at the most before it); ∞: it isn't there any more. */
  private past(c: Car, n: number): number {
    const s = c.way[c.i], q = c.way[c.i - 1];
    if (s.n === n) return Math.max(-1, c.s - s.len / 2);
    return q?.n === n ? c.s + q.len / 2 : Infinity;
  }
  /** So far past its middle a crossing is free again. */
  private core(c: Car, n: number): number {
    return CORE + long(c) + (this.town.transit.crossing(n) ? RAILS : 0);
  }
  /** It stops so far before the middle of a crossing. (Round a ring they stand closer.) */
  private stops(c: Car, kind: number): number {
    return CORE + LINE + (kind === 3 ? 0 : long(c));
  }
  /** Its bend over a crossing it holds. */
  private across(c: Car, n: number): Piece {
    return c.way[c.way[c.has]?.n === n ? c.has : c.way[c.i].n === n || !c.i ? c.i : c.i - 1].p;
  }
  /** Is there room behind the crossing for one more? */
  private room(c: Car, k: number, held: readonly Car[]): boolean {
    const s = c.way[k];
    // (Round a ring they close up: with everybody keeping a crossing free it would stand still.)
    if (DIAGONAL[s.p.a] && DIAGONAL[s.p.b] && this.kind(s) === 3) return true;
    const same = held.reduce((n, h) => n + (h !== c && this.across(h, s.n).b === s.p.b ? GAP + 2 * long(h) : 0), 0), tail = this.core(c, s.n);
    let way = s.len / 2 - tail, near = Infinity, moving = true;
    const seen = (o: Car, mid: number) => {
      const at = mid - long(o) - long(c);
      if (at < near) {
        near = at;
        // (One that is about to stop at the next crossing is no reason to follow it onto this one.)
        moving = o.v > 0.9 && o.asks <= o.has;
      }
    };
    for (const o of this.out.get(s.n * 9 + s.p.b) ?? []) {
      const q = o.way[o.i];
      if (o !== c && !held.includes(o) && o.bay < 0 && (o.s > q.len / 2 || (o.bus && q.p.a === NONE))) seen(o, way - (q.len - o.s));
    }
    for (let j = k + 1; j < c.way.length && j <= k + 2 && near === Infinity; j++) {
      const q = c.way[j];
      if (q.fly) return true;
      for (const o of this.inn.get(q.n * 9 + q.p.a) ?? []) if (o !== c) seen(o, way + o.s);
      way += q.len;
      // (A bus doesn't follow another one onto a crossing just before their stop.)
      if (j === c.way.length - 1 && near === Infinity && way < 1.2 && this.bayTaken(c)) return false;
    }
    return near === Infinity || near > GAP + same + 0.05 || (moving && same === 0 && near > 0.2);
  }

  /** What is left of its way, on the last two steps. */
  private left(c: Car): number {
    const last = c.way.length - 1;
    return (c.i === last ? 0 : c.i === last - 1 ? c.way[c.i].len : Infinity) + c.way[last].len - c.s;
  }
  private drive(c: Car, dt: number): void {
    const s = c.way[c.i];
    let v = s.fly ? FLY_SPEED : s.p.v;
    // Down to the speed of what comes: bends and crossings.
    let way = -c.s;
    for (let k = c.i; k < c.way.length && way < 1.4; k++) {
      const q = c.way[k], start = Math.max(0, way);
      if (!q.fly) v = Math.min(v, start > 0 ? brake(start, dt, q.p.v) : q.p.v);
      const kind = this.kind(q);
      if (kind && (k > c.i || c.s < q.len / 2 + CORE)) {
        const line = way + q.len / 2 - this.stops(c, kind);
        if (kind === 2) {
          const pass = this.town.lights.has(q.n) ? GREEN : SLOW;
          v = Math.min(v, line > 0 ? brake(line, dt, pass) : pass);
        }
        if (c.has !== k && (k > c.i || c.s < q.len / 2 - CORE + 0.02)) {
          v = Math.min(v, brake(line, dt));
          if (line <= 0.01) v = 0;
        }
        // (Only one crossing at a time; the one it is leaving is done with.)
        if (c.has < k) break;
      }
      way += q.len;
    }
    const last = c.way.length - 1;
    if (c.i >= last - 1) {
      const end = this.left(c), taken = this.bayTaken(c);
      v = Math.min(v, taken ? brake(end - BEHIND, dt) : Math.max(0.5, brake(end, dt)));
    }
    const gap = this.ahead(c) - GAP;
    v = Math.min(v, gap <= 0 ? 0 : brake(gap, dt, this.pace * FOLLOW));
    // (Somebody turned in before it: it still doesn't stop dead, if there is room for that.)
    if (v < c.v - HARD * dt && gap + SPARE > (c.v * c.v) / (2 * HARD)) v = c.v - HARD * dt;
    c.v = Math.min(v, c.v + ACC * dt);
    let go = c.v * dt;
    if (gap < Infinity) go = Math.min(go, Math.max(0, gap + SPARE));
    c.s += go;
    if (c.v < 0.15) {
      c.stood += dt;
      if (!s.fly && c.stood > 1) this.jams.set(s.n, (this.jams.get(s.n) ?? 0) + dt);
    } else if (c.v > 0.8) c.stood = 0;
    while (c.s >= c.way[c.i].len && c.i < last) {
      c.s -= c.way[c.i].len;
      c.i++;
    }
    c.s = Math.min(c.s, c.way[c.i].len);
    this.place(c);
  }

  private arrive(c: Car, dt: number): void {
    if (c.slot >= 0) {
      c.wait -= dt;
      const p = c.to!;
      this.parked(c, p);
      if (c.wait > 0 || !this.clearDoor(p.at)) return;
      const cells = this.cells(p.at, c.home ? c.home.at : c.gate!.at);
      // (The road home is gone: it waits in the car park.)
      if (!cells || cells.length < 2) return;
      p.parked = p.parked.filter((s) => s !== c.slot);
      Object.assign(c, { to: null, slot: -1, way: this.steps(cells), i: 0, s: 0, v: 0, has: -1, asks: -1, stood: 0 });
      this.door.set(p.at, this.time);
      this.place(c);
      return;
    }
    const last = c.way.length - 1;
    if (c.i < last || c.s < c.way[last].len - 0.02) return;
    const p = c.to;
    if (!p) {
      if (c.home) c.home.cars++;
      else c.gate!.vans++;
      this.cars = this.cars.filter((o) => o !== c);
      return;
    }
    let slot = 0;
    while (p.parked.includes(slot)) slot++;
    if (slot >= SLOTS) return; // full: it waits at the entrance
    p.parked.push(slot);
    c.slot = slot;
    c.v = 0;
    if (c.home) {
      c.wait = VISIT;
      this.town.visited(p, c.home);
    } else {
      c.wait = UNLOAD;
      p.stock += c.load;
      p.due = Math.max(0, p.due - c.load);
      c.load = 0;
    }
    c.came = [c.pos[0], c.pos[2], c.pos[3]];
  }

  /** In the car park: into its place on a curve, and out of it backwards, to where it will drive off. */
  private parked(c: Car, p: Place): void {
    const [x, z, a] = slotOf(p, c.slot), all = c.home ? VISIT : UNLOAD, since = all - c.wait;
    if (c.wait < PARK) {
      const n = this.field(c.home ? c.home.at : c.gate!.at).next[p.at];
      if (n >= 0) {
        const q = piece(NONE, this.town.dirOf(p.at, n)), ox = cellX(p.at) + q.x[0], oz = cellZ(p.at) + q.z[0], oa = Math.atan2(-(q.z[1] - q.z[0]), q.x[1] - q.x[0]);
        // (The way it would come in, driven backwards.)
        c.pos = curve([ox, oz, oa], [x, z, a], soft(Math.max(0, c.wait) / PARK));
        return;
      }
    }
    c.pos = curve(c.came, [x, z, a], soft(since / PARK));
  }

  /** Where it is, from its step. */
  private place(c: Car): void {
    const s = c.way[c.i];
    if (s.fly) {
      const f = s.fly, [a, da, b, db] = s.back ? [f.b, f.db, f.a, f.da] : [f.a, f.da, f.b, f.db];
      const x0 = cellX(a) + DIR[da][0] / 2, z0 = cellZ(a) + DIR[da][1] / 2, x1 = cellX(b) + DIR[db][0] / 2, z1 = cellZ(b) + DIR[db][1] / 2;
      const u = c.s / s.len, l = Math.hypot(x1 - x0, z1 - z0) || 1, dx = (x1 - x0) / l, dz = (z1 - z0) / l;
      c.pos = [x0 + (x1 - x0) * u - dz * LANE, flyHeight(u, s.len), z0 + (z1 - z0) * u + dx * LANE, Math.atan2(-dz, dx)];
      return;
    }
    const { x, z, at } = s.p;
    let k = 1;
    while (k < SAMPLES && at[k] < c.s) k++;
    const u = (c.s - at[k - 1]) / Math.max(1e-4, at[k] - at[k - 1]), a = Math.atan2(-(z[k] - z[k - 1]), x[k] - x[k - 1]);
    c.pos = [cellX(s.n) + x[k - 1] + (x[k] - x[k - 1]) * u, 0, cellZ(s.n) + z[k - 1] + (z[k] - z[k - 1]) * u, a];
    if (c.bus) this.beside(c);
  }

  /** A bus moves over to its stop and back, its nose the way it goes; where the line ends it turns round there. */
  private beside(c: Car): void {
    // How far over, and how steeply (to the right: +).
    const from = c.bay >= 0 ? 0 : c.way[0].p.a === NONE ? (c.i ? c.way[0].len : 0) + (c.i < 2 ? c.s : OVER) : OVER;
    const to = c.bay < 0 && c.leaves >= 0 && c.leaves !== c.way[c.way.length - 1].p.a && c.i >= c.way.length - 2 ? this.left(c) : OVER;
    const near = Math.min(from, to), off = BAY * soft(1 - near / OVER), v = Math.min(1, near / OVER);
    const steep = ((BAY * 6 * v * (1 - v)) / OVER) * (to < from ? 1 : -1);
    const [x, , z, a] = c.pos;
    c.pos = [x + Math.sin(a) * off, 0, z + Math.cos(a) * off, a - Math.atan(steep)];
    const [x0, z0, a0] = c.came;
    if (c.bay < 0 || c.bay >= PULL_IN || Number.isNaN(a0)) return;
    const [x1, , z1, a1] = c.pos, u = soft(c.bay / PULL_IN);
    let turn = wrap(a1 - a0);
    if (Math.abs(turn) < 2.4) {
      c.pos = [x0 + (x1 - x0) * u, 0, z0 + (z1 - z0) * u, a0 + turn * u];
      return;
    }
    // (Round to the left, as one drives on the right: half a circle.)
    if (turn < 0) turn += 2 * Math.PI;
    const w = (1 - Math.cos(Math.PI * u)) / 2, r = Math.hypot(x1 - x0, z1 - z0) / 2, on = Math.sin(Math.PI * u) * r;
    c.pos = [x0 + (x1 - x0) * w + Math.cos(a0) * on, 0, z0 + (z1 - z0) * w - Math.sin(a0) * on, a0 + turn * u];
  }

  /** The cell where most time was stood lately. */
  worst(): { at: number; secs: number } | null {
    let best: { at: number; secs: number } | null = null;
    for (const [at, secs] of this.jams) if (secs > (best?.secs ?? 18)) best = { at, secs };
    return best;
  }
  /** Cars on their way to a place that stand in a jam. */
  late(p: Place): number {
    return this.cars.reduce((n, c) => n + (c.to === p && c.home && c.slot < 0 && c.stood > LATE ? 1 : 0), 0);
  }
  /** Seconds stood on a cell lately. */
  jamAt(c: number): number {
    return this.jams.get(c) ?? 0;
  }
}

const DIAGONAL = [false, true, false, true, false, true, false, true, false];
/** Days a car stands before those waiting for it lose patience. */
const LATE = 5;
/** From a pose (x, z, angle) to another on a curve, leaving and reaching both along their noses. (Backwards it is the same curve.) */
function curve(p: readonly number[], q: readonly number[], u: number): [number, number, number, number] {
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]) * 0.55, v = 1 - u, k0 = v * v * v, k1 = 3 * u * v * v, k2 = 3 * u * u * v, k3 = u * u * u;
  const x = k0 * p[0] + k1 * (p[0] + Math.cos(p[2]) * l) + k2 * (q[0] - Math.cos(q[2]) * l) + k3 * q[0];
  const z = k0 * p[1] + k1 * (p[1] - Math.sin(p[2]) * l) + k2 * (q[1] + Math.sin(q[2]) * l) + k3 * q[1];
  // Its nose along the curve, evened out over a short stretch; too close for a bend like that, it turns on the spot.
  if (l < 0.33) return [x, 0, z, p[2] + wrap(q[2] - p[2]) * u];
  const ax = Math.cos(p[2]) * l, az = -Math.sin(p[2]) * l, bx = Math.cos(q[2]) * l, bz = -Math.sin(q[2]) * l, h = Math.min(0.2, u, v);
  let dx = 0, dz = 0;
  for (let k = -2; k <= 2; k++) {
    const t = u + (h * k) / 2, c0 = (1 - t) * (1 - t), c1 = 2 * t * (1 - t), c2 = t * t;
    const ex = c0 * ax + c1 * (q[0] - bx - p[0] - ax) + c2 * bx, ez = c0 * az + c1 * (q[1] - bz - p[1] - az) + c2 * bz, n = Math.hypot(ex, ez) || 1;
    dx += ex / n;
    dz += ez / n;
  }
  return [x, 0, z, Math.atan2(-dz, dx)];
}
/** Cars a car park holds. */
export const SLOTS = 6;
/** Where a slot of a place's car park is: x, z, angle. */
export function slotOf(p: Place, slot: number): [number, number, number] {
  // In the place's own frame: 3 × 2 cells, the car park's column on the right.
  const u = 1, v = -0.72 + slot * 0.29, a = (-p.rot * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a);
  const [w, d] = p.rot % 2 ? [2, 3] : [3, 2];
  const mx = p.x + (w - 1) / 2, mz = p.z + (d - 1) / 2;
  return [mx + c * u + s * v, mz - s * u + c * v, a];
}
/** A fast road runs this high: clear of the tallest homes. */
const FLY_TOP = 1.5;
/** Height of a fast road along it (u: 0–1): up over the roofs and down again. */
export function flyHeight(u: number, len: number): number {
  const ramp = Math.min(0.42, 2.2 / Math.max(len, 0.1)), k = Math.min(1, Math.min(u, 1 - u) / ramp);
  return FLY_TOP * k * k * (3 - 2 * k);
}
