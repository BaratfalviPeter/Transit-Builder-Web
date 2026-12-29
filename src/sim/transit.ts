/**
 * transit — buses, trams and the underground inside the city (town.ts).
 *
 *   - A line goes from stop to stop and back. Buses are cars among the others
 *     (townTraffic.ts): they stand in the same jams. A tram has a track of its
 *     own on free cells and only meets the cars where it crosses a street. The
 *     underground goes straight from station to station, under anything.
 *   - A stop is put down first (`place`), on its own; lines are then laid from
 *     stop to stop. A tram's stop says which way its track goes through it.
 *   - Everybody takes what is quickest for them: the car's way with its jams and
 *     the parking, against walking to a stop, waiting, riding, walking on.
 *     Whoever rides leaves the car at home.
 *   - Vehicles are bought and cost money every month; tickets bring back a part.
 */

import { DIR, Land, TW, cellX, cellZ, inTown, type Home, type Place, type TownSim } from './town';
import { LANE, type Car } from './townTraffic';
import { boards, type Who } from './townPeople';

export type Ride = 'bus' | 'tram' | 'metro';
export const RIDES: Readonly<Record<Ride, { label: string; icon: string; from: number; seats: number; speed: number; stop: number; cell: number; car: number; upkeep: number; stopUpkeep: number; apart: number; colors: readonly string[]; hint: string }>> = {
  bus: { label: 'Busz', icon: '🚌', from: 3500, seats: 24, speed: 2.5, stop: 300, cell: 0, car: 3000, upkeep: 120, stopUpkeep: 5, apart: 3, colors: ['#f0a52e', '#2fa39a', '#d0679d', '#7c9a3e'], hint: 'Az utcáidon jár, a dugóban ő is áll · 24 ember' },
  tram: { label: 'Villamos', icon: '🚋', from: 5500, seats: 60, speed: 2.3, stop: 1200, cell: 450, car: 9000, upkeep: 300, stopUpkeep: 20, apart: 4, colors: ['#e2543d', '#b3417a', '#c97a1f', '#5c7fb8'], hint: 'Saját sínen, szabad mezőkön: elmegy a dugó mellett · 60 ember' },
  metro: { label: 'Metró', icon: '🚇', from: 8000, seats: 150, speed: 4, stop: 12000, cell: 1600, car: 22000, upkeep: 800, stopUpkeep: 120, apart: 6, colors: ['#2f7fd6', '#8e55c7', '#2f9e5b', '#d9822b'], hint: 'A föld alatt, bármi alatt átmegy, dugó nincs · 150 ember' },
};
export const RIDE_KINDS = Object.keys(RIDES) as Ride[];
/** A tram's bridge costs this much more per cell. */
const TRAM_BRIDGE = 1500;
/** What a ride brings ($). */
/** Whoever would go in one car rides as so many people. */
export const PARTY = 3;
export const TICKET = 3;
/** Of the price, what comes back when a vehicle or a line is given up. */
const BACK = 0.5;
export const MAX_LINES = 8, MAX_STOPS = 10, MAX_BUSES = 8;

/** Walking: cells a second; so far people walk to a stop, between two stops. */
export const WALK = 0.9;
export const WALK_FAR = 5, TOO_NEAR = 5;
const CHANGE_FAR = 1.8;
/** Getting out of the garage and finding a place to park takes a driver this long (s). */
export const PARKING = 11;
/** The larger, the less it matters what is quicker (s). */
const DOUBT = 5, ASKED = 5;
/** How likely somebody rides who would be there so many seconds sooner than by car (0–1). */
export const rides = (won: number) => 1 / (1 + Math.exp(-won / DOUBT));
/** A stop's people: this many are a crowd; who has waited this long gives up. */
export const CROWD = 14;
export const FED_UP = 75, DWELL = 1.5;
/** Vehicles of a line keep even gaps: one too near the one ahead stands longer at its stops, so many seconds at most… */
export const HOLD_MAX = 10;
/** …while the gap ahead is less than this part of the one behind. */
const EVEN = 0.85;
/** What is left of a stay when it is held (s): it still shuts its doors, and cars see a tram set off. */
const DOORS = 0.85;
/** Length of a vehicle (cells), of its parts. */
export const TRAM_CAR = 0.4, METRO_CAR = 0.95, PARTS = 3;
export const lengthOf = (k: Ride) => (k === 'bus' ? 0.54 : PARTS * ((k === 'tram' ? TRAM_CAR : METRO_CAR) + 0.03));
/** Half the way between the two tracks. */
export const trackSide = (k: Ride) => (k === 'metro' ? 0.23 : LANE + 0.02);
const ACC = 1.7, SWAP = 0.9;

export type P2 = [number, number];
const smooth = (u: number) => {
  const x = Math.min(1, Math.max(0, u));
  return x * x * (3 - 2 * x);
};

/** A line's middle, with the way done at each point. */
export class Track {
  readonly at: number[] = [0];
  readonly len: number;
  constructor(readonly pts: readonly P2[]) {
    for (let i = 1; i < pts.length; i++) this.at.push(this.at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.len = this.at[this.at.length - 1];
  }
  /** The point there, and the direction: x, z, dx, dz. */
  pos(s: number): [number, number, number, number] {
    const v = Math.min(this.len, Math.max(0, s));
    let lo = 0, hi = this.at.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.at[m] <= v) lo = m;
      else hi = m;
    }
    const l = this.at[hi] - this.at[lo] || 1, u = (v - this.at[lo]) / l, a = this.pts[lo], b = this.pts[hi];
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, (b[0] - a[0]) / l, (b[1] - a[1]) / l];
  }
  near(x: number, z: number): number {
    let best = Infinity, s = 0;
    this.pts.forEach((p, i) => {
      const d = Math.hypot(p[0] - x, p[1] - z);
      if (d < best) {
        best = d;
        s = this.at[i];
      }
    });
    return s;
  }
}
/** Straight pieces with their corners rounded off. */
export function rounded(pts: readonly P2[], r: number): P2[] {
  const out: P2[] = [pts[0]];
  const line = (b: P2) => {
    const a = out[out.length - 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.12));
    for (let i = 1; i <= n; i++) out.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
  };
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], to = (q: P2): P2 => {
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, k = Math.min(r, l * 0.45) / l;
      return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
    };
    const a = to(pts[i - 1]), b = to(pts[i + 1]);
    line(a);
    for (let k = 1; k <= 14; k++) {
      const u = k / 14, q = 1 - u;
      out.push([q * q * a[0] + 2 * q * u * p[0] + u * u * b[0], q * q * a[1] + 2 * q * u * p[1] + u * u * b[1]]);
    }
  }
  line(pts[pts.length - 1]);
  return out;
}
const middleOf = (c: number): P2 => [cellX(c), cellZ(c)];
/** A line along cells, run on a little beyond its two ends. */
function trackOf(kind: Ride, cells: readonly number[]): Track {
  const pts = cells.map(middleOf), on = kind === 'tram' ? 0.45 : 1.1;
  const past = (a: P2, b: P2): P2 => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [b[0] + ((b[0] - a[0]) / l) * on, b[1] + ((b[1] - a[1]) / l) * on];
  };
  return new Track(rounded([past(pts[1], pts[0]), ...pts, past(pts[pts.length - 2], pts[pts.length - 1])], kind === 'tram' ? 0.5 : 1.3));
}

export interface Leg {
  line: number;
  /** Stops of the line (their cells): on, off. */
  a: number;
  b: number;
}
export interface Rider {
  id: number;
  home: Home;
  place: Place;
  /** On the way home. */
  back: boolean;
  legs: Leg[];
  leg: number;
  state: 'walk' | 'wait' | 'ride';
  x: number;
  z: number;
  /** Where to (walking); where it was at the last tick. */
  tx: number;
  tz: number;
  wx: number;
  wz: number;
  /** Seconds in this state; its place at the stop. */
  t: number;
  slot: number;
}
/** A vehicle: a bus is a car in the traffic, the others run on a track. */
export interface Runner {
  id: number;
  line: Line;
  dir: 1 | -1;
  /** The stop it goes to next (or stands at). */
  next: number;
  dwell: number;
  /** Seconds it has been held at this stop to keep its distance. */
  hold: number;
  riders: Rider[];
  car: Car | null;
  /** On a track: its middle, speed, where it was at the last tick; held up by a crossing. */
  s: number;
  v: number;
  was: number;
  held: boolean;
  /** Since it left the last stop (s); at which stop that was. */
  since: number;
  last: number;
}
export interface Line {
  id: number;
  kind: Ride;
  no: number;
  color: string;
  stops: number[];
  /** Tram: its cells. */
  way: number[];
  cars: number;
  /** Seconds from each stop to the next one, stop included. */
  times: number[];
  /** Bus: the streets between two stops are gone. */
  broken: boolean;
  /** How full they run lately (0–1); people carried this month / in the last one. */
  use: number;
  month: number;
  last: number;
}
/** A stop that was put down, whether a line goes there or not. */
export interface Stop {
  kind: Ride;
  at: number;
  /** Tram: the way its track goes through (a direction: 0 along x, 2 along z); −1: any. */
  axis: number;
  /** A line has gone there: it brings back less. */
  used: boolean;
}
export interface TransitSave {
  /** (Missing in older saves: then the lines' own.) */
  stops?: Stop[];
  lines: Array<Pick<Line, 'id' | 'kind' | 'no' | 'color' | 'stops' | 'way' | 'cars' | 'last'>>;
}
/** What laying a line, or making one longer, would be. */
export interface Plan {
  kind: Ride;
  stops: number[];
  way: number[];
  price: number;
}

interface Rail {
  line: Line;
  /** Directions the track leaves the cell in. */
  mask: number;
  stop: boolean;
}
interface Field {
  day: number;
  /** By line and stop: seconds from standing there to the place; where to get off; what then (−1: walk to the place). */
  cost: Map<string, { t: number; off: number; go: string | null }>;
}
const key = (line: number, stop: number) => `${line}:${stop}`;

export class Transit {
  lines: Line[] = [];
  runners: Runner[] = [];
  riders: Rider[] = [];
  /** Tram tracks and underground entrances by cell. */
  readonly rails = new Map<number, Rail>();
  readonly entrances = new Set<number>();
  readonly busStops = new Set<number>();
  private readonly tramStops = new Set<number>();
  stops: Stop[] = [];
  /** Bumped when a line changes. */
  version = 0;
  /** People who gave up waiting lately (fades). */
  lost = 0;
  private nextId = 1;
  private readonly tracks = new Map<number, { track: Track; at: number[]; slow: Array<[number, number]>; cross: Array<[number, number]> }>();
  private readonly fields = new Map<number, Field>();
  private readonly waiting = new Map<string, Rider[]>();
  private readonly out = new Map<number, number>();

  constructor(private readonly town: TownSim) {}

  clear(): void {
    this.lines = [];
    this.stops = [];
    this.tramStops.clear();
    this.runners = [];
    this.riders = [];
    this.rails.clear();
    this.entrances.clear();
    this.busStops.clear();
    this.tracks.clear();
    this.fields.clear();
    this.waiting.clear();
    this.out.clear();
    this.lost = 0;
    this.version++;
  }

  // ------------------------------------------------------------------ the land

  /** Nothing can be built on the cell because of a line. */
  taken(c: number): boolean {
    return this.rails.has(c) || this.entrances.has(c) || this.tramStops.has(c);
  }
  /** A tram crosses a street here. */
  crossing(c: number): boolean {
    return this.rails.has(c) && this.town.arms[c] !== 0;
  }
  /** Why a new road can't go through cell `c` leaving it in direction `d`. */
  roadProblem(c: number, d: number): string | null {
    if (this.entrances.has(c)) return 'Itt egy metrólejárat van';
    if (this.busStops.has(c) && !this.town.homeAt(this.town.to(c, d)) && this.town.ways(c) > 1) return 'Itt buszmegálló van: egy mezővel arrébb csatlakozz';
    const r = this.rails.get(c);
    if (!r) return this.tramStops.has(c) ? 'Itt villamosmegálló van' : null;
    if (r.stop) return 'Itt villamosmegálló van';
    let bits = 0;
    for (let m = r.mask; m; m >>= 1) bits += m & 1;
    const first = Math.log2(r.mask & -r.mask);
    if (bits !== 2 || r.mask !== (1 << first) + (1 << (first + 4))) return 'A sín kanyarján nem mehet át út';
    if (r.mask & (1 << d)) return 'A sínen csak keresztben mehet át az út';
    const have = this.town.allArms(c) & ~(1 << d);
    if (have && have !== 1 << (d ^ 4)) return 'A sínen egyenesen menj át';
    return null;
  }
  /** Does a slanting track run between two cells that touch at a corner? */
  between(p: number, q: number): boolean {
    const d = this.town.dirOf(p, q);
    return ((this.rails.get(p)?.mask ?? 0) & (1 << d)) !== 0;
  }

  // ------------------------------------------------------------------ planning lines

  stopsOf(kind: Ride): Set<number> {
    return new Set(this.stops.filter((s) => s.kind === kind).map((s) => s.at));
  }
  stopAt(kind: Ride, c: number): Stop | null {
    return this.stops.find((s) => s.kind === kind && s.at === c) ?? null;
  }
  /** Does a line of its kind stop there? */
  served(s: Stop): boolean {
    return this.lines.some((l) => l.kind === s.kind && l.stops.includes(s.at));
  }
  /** Can a track go on from a stop in direction `d`? */
  private onwards(c: number, d: number): boolean {
    const n = this.town.to(c, d);
    return n >= 0 && !this.taken(n) && this.passes(n, d);
  }
  /** Which way a tram's track had best go through a cell: where there is more room, along the street if there is one. */
  bestAxis(c: number): number {
    const t = this.town, along = t.greens.get(c), room = (axis: number) => {
      let n = 0;
      for (const d of [axis, axis + 4]) for (let k = 0, at = c; k < 4 && this.onwards(at, d); k++) {
        at = t.to(at, d);
        n++;
      }
      for (const d of [axis ^ 2, (axis ^ 2) + 4]) {
        const by = t.to(c, d);
        if (by >= 0 && t.arms[by] & ((1 << axis) | (1 << (axis + 4)))) n += 1.5;
      }
      return n;
    };
    return along ?? (room(2) > room(0) ? 2 : 0);
  }
  /** Why a stop can't be put down there; null: it can. */
  placeProblem(kind: Ride, c: number, axis = -1): string | null {
    const why = this.lock(kind) ?? (this.stopAt(kind, c) ? 'Itt már van megálló' : this.stopProblem(kind, c));
    if (why) return why;
    if (kind !== 'tram' && this.stops.some((s) => s.kind === kind && Math.hypot(cellX(s.at) - cellX(c), cellZ(s.at) - cellZ(c)) < 2)) return 'Túl közel van egy másik megállóhoz';
    if (kind === 'tram' && axis >= 0 && !this.onwards(c, axis) && !this.onwards(c, axis + 4)) return 'Itt nem férne el a sín: fordítsd el (Q), vagy tedd arrébb';
    return null;
  }
  place(kind: Ride, c: number, axis = -1): boolean {
    if (this.placeProblem(kind, c, axis)) return false;
    this.stops = [...this.stops, { kind, at: c, axis: kind === 'tram' ? axis : -1, used: false }];
    this.changed();
    return true;
  }
  /** Take a stop away: what it brings back, or why it can't be done. */
  unplace(kind: Ride, c: number): number | string {
    const s = this.stopAt(kind, c);
    if (!s) return 'Itt nincs megálló';
    if (this.served(s)) return 'Ezen a megállón jár egy vonal: előbb a vonalat szüntesd meg';
    this.stops = this.stops.filter((o) => o !== s);
    this.changed();
    return Math.round(RIDES[kind].stop * (s.used ? BACK : 1));
  }
  /** Who lives, and what there is, within a walk of a cell. */
  around(c: number): { homes: number; places: number } {
    const near = (o: number) => Math.hypot(cellX(o) - cellX(c), cellZ(o) - cellZ(c)) <= WALK_FAR;
    return { homes: this.town.homes.filter((h) => near(h.at)).length, places: this.town.places.filter((p) => near(p.at)).length };
  }
  /** The line of this kind that ends at a stop, and which end. */
  endAt(kind: Ride, c: number): { line: Line; front: boolean } | null {
    for (const line of this.lines) if (line.kind === kind && line.stops.length < MAX_STOPS) {
      if (line.stops[0] === c) return { line, front: true };
      if (line.stops[line.stops.length - 1] === c) return { line, front: false };
    }
    return null;
  }
  lock(kind: Ride): string | null {
    return this.town.people < RIDES[kind].from ? `${RIDES[kind].label}: ${RIDES[kind].from.toLocaleString('hu-HU')} lakosnál nyílik meg` : null;
  }
  /** Why no stop can be on a cell; null: it can. */
  stopProblem(kind: Ride, c: number): string | null {
    const t = this.town;
    if (t.closed(c)) return 'Ez a városrész még nem nyílt meg';
    if (kind === 'bus') {
      if (!t.isRoad(c) || t.land[c] !== Land.Grass) return 'Buszmegálló csak utcára kerülhet';
      if (this.crossing(c)) return 'Itt villamos megy át';
      if (t.ringOf(c) || t.ways(c) > 2 || t.flies.some((f) => f.a === c || f.b === c)) return 'Ne kereszteződésbe: egy mezővel arrébb jó lesz';
      // (A stop that is there already stays, whatever became of the street.)
      if (!t.straight(c) && !this.stopAt('bus', c)) return 'Buszmegálló csak egyenes útra kerülhet: kanyarba és az út végére nem';
      return null;
    }
    if (kind === 'metro' && this.entrances.has(c)) return null;
    if (kind === 'tram' && this.tramStops.has(c)) return this.rails.has(c) ? 'Itt már egy másik villamos áll meg' : null;
    if (t.land[c] !== Land.Grass || t.arms[c] || t.isEnd(c) || this.taken(c)) return kind === 'tram' ? 'Villamosmegálló csak üres mezőre kerülhet' : 'A metrólejárathoz egy üres mező kell';
    return null;
  }

  /** What a line along `stops` would be: new, or `line` made longer at one end. A text: what is wrong. */
  plan(kind: Ride, stops: readonly number[], longer: { line: Line; front: boolean } | null = null): Plan | string {
    const R = RIDES[kind];
    const lock = this.lock(kind);
    if (lock) return lock;
    if (!longer && this.lines.length >= MAX_LINES) return `Legfeljebb ${MAX_LINES} vonalad lehet`;
    for (const c of stops) {
      const why = longer && c === stops[0] ? null : this.stopProblem(kind, c);
      if (why) return why;
    }
    const have = longer?.line.stops ?? [], fresh = longer ? stops.slice(1) : [...stops];
    if (have.length + fresh.length > MAX_STOPS) return `Egy vonalon legfeljebb ${MAX_STOPS} megálló lehet`;
    const all = [...have, ...fresh];
    if (new Set(all).size < all.length) return 'Itt már megáll ez a vonal';
    for (let i = 1; i < stops.length; i++) if (Math.hypot(cellX(stops[i]) - cellX(stops[i - 1]), cellZ(stops[i]) - cellZ(stops[i - 1])) < R.apart) return `Túl közel van: legalább ${R.apart} mező legyen a megállók közt`;
    let way: number[] = [], price = 0;
    const known = this.stopsOf(kind);
    for (const c of fresh) if (!known.has(c)) price += R.stop;
    if (kind === 'bus') {
      for (let i = 1; i < stops.length; i++) if (!this.town.traffic.cells(stops[i - 1], stops[i], true) || !this.town.traffic.cells(stops[i], stops[i - 1], true)) return 'A két megálló közt nincs út';
    } else if (kind === 'tram') {
      const old = longer ? (longer.front ? [...longer.line.way].reverse() : longer.line.way) : [];
      const laid = this.lay(stops, old);
      if (typeof laid === 'string') return laid;
      way = laid;
      for (const c of way.slice(longer ? 1 : 0)) price += R.cell + (this.town.land[c] === Land.Water ? TRAM_BRIDGE : 0);
    } else for (let i = 1; i < stops.length; i++) price += Math.round(Math.hypot(cellX(stops[i]) - cellX(stops[i - 1]), cellZ(stops[i]) - cellZ(stops[i - 1])) * R.cell);
    if (!longer) price += R.car;
    return { kind, stops: [...stops], way, price };
  }

  /** The cells of a tram's track through the stops; `old`: the track it goes on from. */
  private lay(stops: readonly number[], old: readonly number[]): number[] | string {
    const mine = new Set(old), out = [stops[0]];
    let dir = old.length > 1 ? this.town.dirOf(old[old.length - 2], old[old.length - 1]) : -1;
    for (let i = 1; i < stops.length; i++) {
      const part = this.find(stops[i - 1], stops[i], dir, new Set([...mine, ...out, ...stops.slice(i + 1)]));
      if (!part) return dir >= 0 ? 'Itt nincs hely a sínnek (a megállóban nem fordulhat élesen)' : 'Itt nincs hely a sínnek: szabad mezők kellenek';
      out.push(...part);
      dir = this.town.dirOf(part.length > 1 ? part[part.length - 2] : stops[i - 1], part[part.length - 1]);
    }
    return out;
  }
  /** The cheapest track from a stop to the next: over free cells, straight across streets and the river. */
  private find(from: number, to: number, start: number, shut: ReadonlySet<number>): number[] | null {
    const t = this.town, cost = new Map<number, number>(), back = new Map<number, number>(), first = from * 9 + (start < 0 ? 8 : start);
    const buckets: number[][] = [[first]], leave = this.stopAt('tram', from)?.axis ?? -1, come = this.stopAt('tram', to)?.axis ?? -1;
    cost.set(first, 0);
    // (Costs in tenths: a bucket each.)
    for (let v = 0; v < buckets.length && v < 1200; v++) {
      const list = buckets[v];
      if (list) for (const k of list) {
        if (cost.get(k) !== v) continue;
        const c = Math.floor(k / 9), d = k % 9;
        if (c === to) {
          const out: number[] = [];
          for (let q = k; q !== first; q = back.get(q)!) out.unshift(Math.floor(q / 9));
          return out;
        }
        const straight = t.arms[c] !== 0 || t.land[c] === Land.Water;
        for (let e = 0; e < 8; e++) {
          const off = d === 8 ? 0 : Math.min((e - d + 8) % 8, (d - e + 8) % 8);
          if (off > (c === from ? 1 : 2) || (straight && off) || (c === from && leave >= 0 && e % 4 !== leave)) continue;
          const n = t.to(c, e);
          if (n < 0 || shut.has(n) || (n === to ? this.rails.has(n) || (come >= 0 && e % 4 !== come) : this.taken(n)) || !this.passes(n, e) || (e % 2 && !this.slants(c, e))) continue;
          const x = v + (e % 2 ? 17 + this.squeezed(c, e) : 10) + [0, 6, 22][off] + (t.arms[n] ? 15 : 0) - (t.greens.has(n) ? 5 : 0) + (t.land[n] === Land.Water ? 25 : 0), q = n * 9 + e;
          if (x >= (cost.get(q) ?? Infinity)) continue;
          cost.set(q, x);
          back.set(q, k);
          (buckets[x] ??= []).push(q);
        }
      }
    }
    return null;
  }
  /** Can a track go straight through a cell in direction `d`? */
  private passes(c: number, d: number): boolean {
    const t = this.town, x = cellX(c), z = cellZ(c);
    if (x < 1 || z < 1 || x > TW - 2 || !inTown(x, z + 1) || t.isEnd(c) || t.closed(c)) return false;
    if (t.land[c] === Land.Water) return d % 2 === 0 && !t.arms[c];
    if (t.land[c] !== Land.Grass) return false;
    if (!t.arms[c]) return true;
    const m = t.allArms(c);
    let n = 0;
    for (let a = m; a; a >>= 1) n += a & 1;
    return !(m & ((1 << d) | (1 << (d ^ 4)))) && n === 2 && !t.ringOf(c) && !t.flies.some((f) => f.a === c || f.b === c);
  }
  /** Slanting past a street or a home looks and is awkward: rather a longer way. */
  private squeezed(c: number, e: number): number {
    const t = this.town;
    return [t.to(c, (e + 7) % 8), t.to(c, (e + 1) % 8)].reduce((a, n) => a + (n >= 0 && (t.arms[n] || t.isEnd(n)) ? 9 : 0), 0);
  }
  /** Is there room for a slanting piece from `c` in direction `e` (past two corners)? */
  private slants(c: number, e: number): boolean {
    const t = this.town, p = t.to(c, (e + 7) % 8), q = t.to(c, (e + 1) % 8);
    if (p < 0 || q < 0) return false;
    for (const n of [p, q]) if (t.placeAt(n) || t.land[n] !== Land.Grass) return false;
    return !(t.allArms(p) & (1 << t.dirOf(p, q))) && !this.between(p, q);
  }

  // ------------------------------------------------------------------ building

  private count = (kind: Ride) => this.lines.filter((l) => l.kind === kind).length;
  /** Open a line (with its first vehicle), as planned. */
  open(plan: Plan): Line {
    const nos = new Set(this.lines.map((l) => l.no)), used = new Set(this.lines.map((l) => l.color)), colors = RIDES[plan.kind].colors;
    let no = 1;
    while (nos.has(no)) no++;
    const line: Line = { id: this.nextId++, kind: plan.kind, no, color: colors.find((c) => !used.has(c)) ?? colors[this.count(plan.kind) % colors.length], stops: [...plan.stops], way: [...plan.way], cars: 1, times: [], broken: false, use: 0, month: 0, last: 0 };
    this.lines = [...this.lines, line];
    this.changed();
    return line;
  }
  /** Make it longer at one end (`plan` starts at that end). */
  longer(line: Line, front: boolean, plan: Plan): void {
    const stops = plan.stops.slice(1), way = plan.way.slice(1);
    line.stops = front ? [...stops.reverse(), ...line.stops] : [...line.stops, ...stops];
    line.way = front ? [...way.reverse(), ...line.way] : [...line.way, ...way];
    this.forget(line);
    this.changed();
  }
  /** What a vehicle more costs, what one less brings back. */
  carPrice = (kind: Ride): number => RIDES[kind].car;
  carBack = (kind: Ride): number => Math.round(RIDES[kind].car * BACK);
  /** So many vehicles fit on a line. */
  maxCars(line: Line): number {
    if (line.kind === 'bus') return MAX_BUSES;
    return Math.max(1, Math.min(12, Math.floor((2 * this.trackFor(line).track.len) / (lengthOf(line.kind) * 3 + 3))));
  }
  setCars(line: Line, n: number): void {
    line.cars = Math.max(1, Math.min(this.maxCars(line), n));
    this.changed();
  }
  /** What giving it up brings back (its stops stay). */
  worth(line: Line): number {
    const R = RIDES[line.kind];
    let n = line.cars * R.car + line.way.length * R.cell;
    if (line.kind === 'metro') for (let i = 1; i < line.stops.length; i++) n += Math.hypot(cellX(line.stops[i]) - cellX(line.stops[i - 1]), cellZ(line.stops[i]) - cellZ(line.stops[i - 1])) * R.cell;
    return Math.round((n * BACK) / 100) * 100;
  }
  remove(line: Line): void {
    this.forget(line);
    this.lines = this.lines.filter((l) => l !== line);
    this.changed();
  }
  /** Its vehicles leave, who is on the way with it is lost. */
  private forget(line: Line): void {
    for (const r of this.runners) if (r.line === line) this.town.traffic.dropBus(r.car);
    this.runners = this.runners.filter((r) => r.line !== line);
    for (const r of [...this.riders]) if (r.legs.some((l, i) => i >= r.leg && l.line === line.id)) this.leave(r);
    this.tracks.delete(line.id);
  }
  /** Every month (vehicles, stops); all of them: with the stops no line goes to. */
  upkeep(line?: Line): number {
    let n = 0;
    for (const l of line ? [line] : this.lines) n += l.cars * RIDES[l.kind].upkeep + l.stops.length * RIDES[l.kind].stopUpkeep;
    if (!line) for (const s of this.stops) if (!this.served(s)) n += RIDES[s.kind].stopUpkeep;
    return n;
  }
  month(): void {
    for (const l of this.lines) {
      l.last = l.month;
      l.month = 0;
    }
  }

  private changed(): void {
    this.rails.clear();
    this.entrances.clear();
    this.busStops.clear();
    this.tramStops.clear();
    for (const l of this.lines) for (const c of l.stops) {
      const s = this.stopAt(l.kind, c), i = l.way.indexOf(c), d = i < 0 ? -1 : this.town.dirOf(l.way[Math.max(0, i - 1)], l.way[Math.max(1, i)]);
      if (s) s.used = true;
      else this.stops.push({ kind: l.kind, at: c, axis: d >= 0 && d % 2 === 0 ? d % 4 : -1, used: true });
    }
    for (const s of this.stops) (s.kind === 'metro' ? this.entrances : s.kind === 'bus' ? this.busStops : this.tramStops).add(s.at);
    for (const l of this.lines) {
      l.way.forEach((c, i) => {
        let mask = 0;
        for (const n of [l.way[i - 1], l.way[i + 1]]) if (n !== undefined) mask |= 1 << this.town.dirOf(c, n);
        this.rails.set(c, { line: l, mask, stop: l.stops.includes(c) });
      });
      this.figure(l);
    }
    for (const l of this.lines) {
      const mine = this.runners.filter((r) => r.line === l);
      for (const r of mine.slice(l.cars)) {
        for (const q of [...r.riders]) this.leave(q);
        this.town.traffic.dropBus(r.car);
        this.runners = this.runners.filter((o) => o !== r);
      }
    }
    this.fields.clear();
    this.version++;
    this.town.touched();
  }
  /** The streets changed: the buses' ways, the crossings. */
  roadsChanged(): void {
    if (!this.lines.length) return;
    this.tracks.clear();
    this.fields.clear();
    for (const l of this.lines) this.figure(l);
  }
  /** Seconds a line takes from end to end with nobody in its way. */
  private readonly free = new Map<number, number>();
  /** How many times as long as that it really takes. */
  slowed(l: Line): number {
    return l.times.reduce((a, t) => a + t, 0) / (this.free.get(l.id) || 1);
  }
  /** The first guess of a line's times. */
  private figure(l: Line): void {
    const R = RIDES[l.kind], old = l.times;
    l.broken = false;
    l.times = [];
    let free = 0;
    for (let i = 1; i < l.stops.length; i++) {
      let far: number;
      if (l.kind === 'bus') {
        const way = this.town.isRoad(l.stops[i - 1]) && this.town.isRoad(l.stops[i]) ? this.town.traffic.cells(l.stops[i - 1], l.stops[i], true) : null;
        if (!way) l.broken = true;
        far = way ? way.length * 1.35 : 99;
      } else {
        const { at } = this.trackFor(l);
        far = Math.abs(at[i] - at[i - 1]) + 1.5;
      }
      free += far / R.speed + DWELL;
      l.times.push(old.length === l.stops.length - 1 ? old[i - 1] : far / R.speed + DWELL);
    }
    this.free.set(l.id, free);
  }
  trackFor(l: Line): { track: Track; at: number[]; slow: Array<[number, number]>; cross: Array<[number, number]> } {
    const old = this.tracks.get(l.id);
    if (old) return old;
    const track = trackOf(l.kind, l.kind === 'metro' ? l.stops : l.way), half = lengthOf(l.kind) / 2;
    const at = l.stops.map((c) => Math.min(track.len - half, Math.max(half, track.near(cellX(c), cellZ(c)))));
    const slow: Array<[number, number]> = [], cross: Array<[number, number]> = [];
    l.way.forEach((c, i) => {
      const s = track.near(cellX(c), cellZ(c));
      if (this.crossing(c)) cross.push([c, s]);
      if (i && i < l.way.length - 1) {
        const a = this.town.dirOf(l.way[i - 1], c), b = this.town.dirOf(c, l.way[i + 1]);
        if (Math.min((a - b + 8) % 8, (b - a + 8) % 8) > 1) slow.push([s, 1.2]);
      }
    });
    const out = { track, at, slow, cross };
    this.tracks.set(l.id, out);
    return out;
  }

  // ------------------------------------------------------------------ who takes what

  /** Seconds between two of a line's vehicles. */
  headway(l: Line): number {
    const there = l.times.reduce((a, t) => a + t, 0);
    return (2 * there + 2) / Math.max(1, l.cars);
  }
  /** How long one waits at a stop: half the time between two vehicles, and longer if they fill up. */
  waitAt(l: Line, stop: number): number {
    const gap = this.headway(l);
    return gap / 2 + (Math.floor(this.crowd(l, stop) / RIDES[l.kind].seats) + (l.use > 0.92 ? 1 : 0)) * gap;
  }
  private crowd(l: Line, stop: number): number {
    return (this.waiting.get(key(l.id, stop))?.length ?? 0) * PARTY;
  }
  /** Everybody waiting at a stop, of any line. */
  waitingAt(kind: Ride, c: number): number {
    let n = 0;
    for (const l of this.lines) if (l.kind === kind && l.stops.includes(c)) n += this.crowd(l, c);
    return n;
  }
  private field(p: Place): Field {
    const old = this.fields.get(p.id);
    if (old && this.town.day - old.day < 5) return old;
    const x = cellX(p.at), z = cellZ(p.at), cost: Field['cost'] = new Map();
    const lines = this.lines.filter((l) => !l.broken), far = (a: number, b: number) => Math.hypot(cellX(a) - cellX(b), cellZ(a) - cellZ(b));
    // Once per change of lines on the way: three are the most anybody rides.
    for (let round = 0, more = true; round < 3 && more; round++) {
      more = false;
      const after = (l: Line, c: number): { t: number; go: string | null } => {
        const walk = Math.hypot(cellX(c) - x, cellZ(c) - z);
        let best = { t: walk <= WALK_FAR ? walk / WALK : Infinity, go: null as string | null };
        if (round) for (const o of lines) if (o !== l) for (const s of o.stops) {
          const d = far(s, c), on = d <= CHANGE_FAR ? cost.get(key(o.id, s)) : undefined;
          if (on && on.t + d / WALK + 1 < best.t) best = { t: on.t + d / WALK + 1, go: key(o.id, s) };
        }
        return best;
      };
      const next: Array<[string, { t: number; off: number; go: string | null }]> = [];
      for (const l of lines) {
        const done = l.stops.map((c) => after(l, c));
        l.stops.forEach((c, i) => {
          let best = Infinity, off = -1;
          const full = this.waitAt(l, c);
          for (const e of [-1, 1]) for (let j = i + e, t = full; j >= 0 && j < l.stops.length; j += e) {
            t += l.times[e > 0 ? j - 1 : j];
            if (t + done[j].t < best) {
              best = t + done[j].t;
              off = j;
            }
          }
          if (off >= 0 && best < (cost.get(key(l.id, c))?.t ?? Infinity) - 0.01) next.push([key(l.id, c), { t: best, off: l.stops[off], go: done[off].go }]);
        });
      }
      for (const [k, v] of next) cost.set(k, v);
      more = next.length > 0;
    }
    const f = { day: this.town.day, cost };
    this.fields.set(p.id, f);
    return f;
  }
  /** The quickest way with the lines from a home to a place. */
  route(h: Home, p: Place): { time: number; legs: Leg[] } | null {
    if (!this.lines.length) return null;
    const f = this.field(p), x = cellX(h.at), z = cellZ(h.at);
    let best = Infinity, from = '';
    for (const l of this.lines) for (const c of l.stops) {
      const d = Math.hypot(cellX(c) - x, cellZ(c) - z), on = d <= WALK_FAR ? f.cost.get(key(l.id, c)) : undefined;
      if (on && on.t + d / WALK < best) {
        best = on.t + d / WALK;
        from = key(l.id, c);
      }
    }
    if (!from) return null;
    const legs: Leg[] = [];
    for (let k: string | null = from; k && legs.length < 4; ) {
      const on: { off: number; go: string | null } = f.cost.get(k)!, [line, a] = k.split(':').map(Number);
      legs.push({ line, a, b: on.off });
      k = on.go;
    }
    // (Nobody rides just round the corner.)
    return Math.hypot(cellX(p.at) - x, cellZ(p.at) - z) > TOO_NEAR ? { time: best, legs } : null;
  }
  /** Seconds by car, with the jams there are; Infinity: no road. */
  driveTime(h: Home, p: Place): number {
    const d = this.drive(h, p);
    return d ? PARKING + d.go + d.jam : Infinity;
  }
  /** The same without the parking: driving, standing in jams. Null: no road. */
  drive(h: Home, p: Place): { go: number; jam: number } | null {
    const way = this.town.traffic.cells(h.at, p.at);
    return way && { go: way.length * 0.45, jam: way.reduce((a, c) => a + Math.min(12, this.town.traffic.jamAt(c)) * 0.4, 0) };
  }
  /** Somebody wants to go to a place: do they ride? Then they are on their way. */
  offer(p: Place, random: () => number): boolean {
    if (!this.lines.length) return false;
    // (Of a few homes the one that is best off with the lines: like the cars, whoever is nearest goes.)
    const homes = this.town.homes.filter((h) => h.kind === p.kind && (this.out.get(h.id) ?? 0) < 4 + 3 * h.level);
    let h: Home | null = null, way: { time: number; legs: Leg[] } | null = null, won = -Infinity;
    for (let i = 0; i < ASKED && homes.length; i++) {
      const o = homes[Math.floor(random() * homes.length)], w = this.route(o, p), win = w ? this.driveTime(o, p) - w.time : -Infinity;
      if (win > won) [h, way, won] = [o, w, win];
    }
    if (!h || !way || random() > rides(won)) return false;
    this.setOut(h, p, way.legs);
    return true;
  }
  /** (Mixed towns) Somebody from a home wants to go to a place: do they ride? Then they are on their way. */
  takes(h: Home, p: Place, who: Who, random: () => number): boolean {
    if ((this.out.get(h.id) ?? 0) >= 4 + 3 * h.level) return false;
    const way = this.route(h, p);
    if (!way || random() > boards(who, this.driveTime(h, p) - way.time)) return false;
    this.setOut(h, p, way.legs);
    return true;
  }
  private setOut(h: Home, p: Place, legs: Leg[]): void {
    this.out.set(h.id, (this.out.get(h.id) ?? 0) + 1);
    const x = cellX(h.at), z = cellZ(h.at);
    const r: Rider = { id: this.nextId++, home: h, place: p, back: false, legs, leg: 0, state: 'walk', x, z, tx: x, tz: z, wx: x, wz: z, t: 0, slot: 0 };
    this.riders.push(r);
    this.toStop(r);
  }
  /** A home was pulled down: nobody is on the way from or to it any more. */
  homeGone(h: Home): void {
    for (const r of [...this.riders]) if (r.home === h) this.leave(r);
    this.out.delete(h.id);
  }

  // ------------------------------------------------------------------ people

  /** Which way along the line somebody rides: 1 or −1. */
  private towards(l: Line, leg: Leg): 1 | -1 {
    return l.stops.indexOf(leg.b) > l.stops.indexOf(leg.a) ? 1 : -1;
  }
  /** Where one stands at a stop to go on in direction `dir`: the kerb on the right, along (ax, az). */
  kerb(l: Line, i: number, dir: 1 | -1): { x: number; z: number; ax: number; az: number } {
    const c = l.stops[i];
    let dx = 1, dz = 0;
    if (l.kind === 'bus') {
      const j = i + dir, way = j >= 0 && j < l.stops.length ? this.town.traffic.cells(c, l.stops[j], true) : null;
      if (way && way.length > 1) [dx, dz] = DIR[this.town.dirOf(c, way[1])] ?? [1, 0];
      else {
        const back = i - dir >= 0 && i - dir < l.stops.length ? this.town.traffic.cells(l.stops[i - dir], c, true) : null;
        if (back && back.length > 1) [dx, dz] = DIR[this.town.dirOf(back[back.length - 2], c)] ?? [1, 0];
      }
    } else {
      const [, , x, z] = this.trackFor(l).track.pos(this.trackFor(l).at[i]);
      dx = x * dir;
      dz = z * dir;
    }
    const n = Math.hypot(dx, dz) || 1, side = l.kind === 'bus' ? 0.49 : l.kind === 'tram' ? 0.37 : 0.75;
    return { x: cellX(c) - (dz / n) * side, z: cellZ(c) + (dx / n) * side, ax: dx / n, az: dz / n };
  }
  private toStop(r: Rider): void {
    const leg = r.legs[r.leg], l = this.lines.find((o) => o.id === leg.line);
    if (!l) return this.leave(r);
    const list = this.waiting.get(key(l.id, leg.a)) ?? [], used = new Set(this.riders.filter((o) => o !== r && o.state === 'walk' && o.legs[o.leg]?.line === l.id && o.legs[o.leg]?.a === leg.a).map((o) => o.slot));
    for (const o of list) used.add(o.slot);
    r.slot = 0;
    while (used.has(r.slot)) r.slot++;
    const k = this.kerb(l, l.stops.indexOf(leg.a), this.towards(l, leg)), row = Math.floor(r.slot / 8), at = ((r.slot % 8) - 3.5) * (l.kind === 'metro' ? 0.2 : 0.11);
    r.state = 'walk';
    r.t = 0;
    r.tx = k.x + k.ax * at - k.az * row * 0.1;
    r.tz = k.z + k.az * at + k.ax * row * 0.1;
    // (To the underground they go by its entrance: there they are gone from the street.)
    if (l.kind === 'metro') [r.tx, r.tz] = middleOf(leg.a);
  }
  /** Down below: where somebody waiting stands. */
  below(r: Rider, l: Line): P2 {
    const leg = r.legs[r.leg], k = this.kerb(l, l.stops.indexOf(leg.a), this.towards(l, leg)), row = Math.floor(r.slot / 8), at = ((r.slot % 8) - 3.5) * 0.2;
    return [k.x + k.ax * at - k.az * row * 0.18, k.z + k.az * at + k.ax * row * 0.18];
  }
  /** Gone for good: they gave up, or their line did. */
  private leave(r: Rider): void {
    if (!this.riders.includes(r)) return;
    this.riders = this.riders.filter((o) => o !== r);
    for (const [k, list] of this.waiting) if (list.includes(r)) this.waiting.set(k, list.filter((o) => o !== r));
    for (const v of this.runners) if (v.riders.includes(r)) v.riders = v.riders.filter((o) => o !== r);
    this.out.set(r.home.id, Math.max(0, (this.out.get(r.home.id) ?? 1) - 1));
    if (!r.back) {
      r.place.riding = Math.max(0, r.place.riding - 1);
      this.lost++;
    }
  }
  private arrived(r: Rider): void {
    if (r.back) {
      this.riders = this.riders.filter((o) => o !== r);
      this.out.set(r.home.id, Math.max(0, (this.out.get(r.home.id) ?? 1) - 1));
      return;
    }
    this.town.arrived(r.place, r.home);
    // And home again the way they came.
    r.back = true;
    r.legs = r.legs.map((l) => ({ ...l, a: l.b, b: l.a })).reverse();
    r.leg = 0;
    this.toStop(r);
  }
  private people(dt: number): void {
    for (const r of [...this.riders]) {
      r.t += dt;
      if (r.state === 'wait') {
        if (r.t > FED_UP) this.leave(r);
        continue;
      }
      if (r.state === 'ride') continue;
      const l = Math.hypot(r.tx - r.x, r.tz - r.z), v = WALK * dt;
      if (l > v) {
        r.x += ((r.tx - r.x) / l) * v;
        r.z += ((r.tz - r.z) / l) * v;
        continue;
      }
      r.x = r.tx;
      r.z = r.tz;
      if (r.leg >= r.legs.length) {
        this.arrived(r);
        continue;
      }
      r.state = 'wait';
      r.t = 0;
      const leg = r.legs[r.leg], k = key(leg.line, leg.a), list = this.waiting.get(k);
      if (list) list.push(r);
      else this.waiting.set(k, [r]);
    }
  }
  /** At a stop: off and on. */
  private serve(v: Runner, i: number, x: number, z: number): void {
    const l = v.line, c = l.stops[i];
    for (const r of v.riders.filter((q) => q.legs[q.leg].b === c)) {
      r.leg++;
      [r.x, r.z] = l.kind === 'metro' ? middleOf(c) : [x, z];
      r.wx = r.x;
      r.wz = r.z;
      v.riders = v.riders.filter((o) => o !== r);
      if (r.leg < r.legs.length) this.toStop(r);
      else {
        r.state = 'walk';
        [r.tx, r.tz] = middleOf(r.back ? r.home.at : r.place.at);
      }
    }
    // Turning at the ends.
    if (i === 0) v.dir = 1;
    else if (i === l.stops.length - 1) v.dir = -1;
    this.board(v, c);
    l.use += ((v.riders.length * PARTY) / RIDES[l.kind].seats - l.use) * 0.08;
    // How long it really takes from stop to stop.
    if (v.last >= 0 && Math.abs(v.last - i) === 1) {
      const k = Math.min(v.last, i);
      l.times[k] += (Math.min(90, v.since + DWELL) - l.times[k]) * 0.2;
    }
    v.last = i;
    v.since = 0;
    v.dwell = DWELL;
    v.hold = 0;
    v.next = i + v.dir;
  }
  /** Who waits there for its way gets on, as many as there is room for. */
  private board(v: Runner, c: number): void {
    const l = v.line, list = this.waiting.get(key(l.id, c)) ?? [], on = list.filter((r) => this.towards(l, r.legs[r.leg]) === v.dir).slice(0, Math.floor(RIDES[l.kind].seats / PARTY) - v.riders.length);
    if (on.length) this.waiting.set(key(l.id, c), list.filter((r) => !on.includes(r)));
    for (const r of on) {
      r.state = 'ride';
      v.riders.push(r);
      l.month += PARTY;
      this.town.ticket(TICKET * PARTY);
    }
  }

  // ------------------------------------------------------------------ driving

  /** Where it is on its line's round (there and back), in seconds of driving. */
  private round(v: Runner): number {
    const { times } = v.line, all = times.reduce((a, t) => a + t, 0), at = v.last < 0 ? v.next : v.last;
    const to = times.slice(0, at).reduce((a, t) => a + t, 0), leg = times[v.dir > 0 ? at : at - 1] ?? 0;
    return (v.dir > 0 ? to : 2 * all - to) + (v.last < 0 ? 0 : Math.min(leg * 0.95, v.since - v.hold));
  }
  /** Seconds to the next one of its line ahead, and to the one behind; null: it is alone. */
  gaps(v: Runner): [number, number] | null {
    const round = 2 * v.line.times.reduce((a, t) => a + t, 0), at = this.round(v);
    let ahead = Infinity, behind = Infinity;
    for (const o of this.runners) {
      if (o === v || o.line !== v.line) continue;
      const d = (((this.round(o) - at) % round) + round) % round;
      ahead = Math.min(ahead, d);
      behind = Math.min(behind, round - d);
    }
    return ahead < Infinity ? [ahead, behind] : null;
  }
  /** Standing at a stop, about to go: is it to stay a little, because the one ahead is too near? */
  private held(v: Runner, dt: number): boolean {
    if (v.dwell > DOORS || v.dwell <= 0 || v.hold >= HOLD_MAX) return false;
    // (Not while another bus wants the bay: it would stand in the street.)
    if (v.car && this.town.traffic.bayWanted(v.car)) return false;
    const g = this.gaps(v);
    if (!g || g[0] >= g[1] * EVEN) return false;
    v.hold += dt;
    this.board(v, v.line.stops[v.last]);
    return true;
  }

  mark(): void {
    for (const v of this.runners) v.was = v.s;
    for (const r of this.riders) {
      r.wx = r.x;
      r.wz = r.z;
    }
  }
  tick(dt: number): void {
    if (!this.lines.length) return;
    this.lost *= Math.exp(-dt / 30);
    this.send();
    for (const l of this.lines) if (l.kind !== 'bus') this.run(l, dt);
    for (const v of this.runners) if (v.car) this.bus(v, dt);
    this.people(dt);
  }
  /** Bought vehicles set out, one after the other, well apart. */
  private send(): void {
    for (const l of this.lines) {
      const mine = this.runners.filter((r) => r.line === l);
      if (mine.length >= l.cars || l.broken) continue;
      const v: Runner = { id: this.nextId, line: l, dir: 1, next: 0, dwell: 0, hold: 0, riders: [], car: null, s: 0, v: 0, was: 0, held: false, since: 0, last: -1 };
      if (l.kind === 'bus') {
        const on = this.town.traffic.cells(l.stops[0], l.stops[1], true);
        if (!on || mine.some((r) => r.since < Math.min(6, this.headway(l) * 0.6) && r.last <= 0)) continue;
        v.next = 1;
        v.last = 0;
        v.car = this.town.traffic.sendBus(on);
      } else {
        // On a track: where there is most room.
        const { track, at } = this.trackFor(l), Z = this.zone(l);
        let best = -1, room = 0;
        at.forEach((s, i) => {
          const free = mine.reduce((a, r) => Math.min(a, Math.abs(r.s - s)), 99);
          if (free > room) {
            room = free;
            best = i;
          }
        });
        if (best < 0 || (mine.length && room < Z)) continue;
        v.s = v.was = Math.min(track.len, at[best]);
        v.dir = best === at.length - 1 ? -1 : 1;
        v.next = best;
      }
      this.nextId++;
      this.runners.push(v);
    }
  }

  /** The cells from the stop a bus is at to its next one. */
  private leg(v: Runner): number[] | null {
    return this.town.traffic.cells(v.line.stops[v.next - v.dir], v.line.stops[v.next], true);
  }
  private bus(v: Runner, dt: number): void {
    const c = v.car!, T = this.town.traffic;
    v.since += dt;
    c.stood = 0;
    if (c.bay >= 0) {
      c.bay += dt;
      if (this.held(v, dt)) return;
      v.dwell -= dt;
      if (v.dwell <= 0) T.pullOut(c);
      return;
    }
    // Turning at the ends.
    const i = v.next, dir = i === 0 ? 1 : i === v.line.stops.length - 1 ? -1 : v.dir;
    const then = T.field(v.line.stops[i + dir], true).next[v.line.stops[i]];
    c.leaves = then < 0 ? -1 : this.town.dirOf(v.line.stops[i], then);
    if (!T.atEnd(c)) return;
    const on = T.cells(v.line.stops[i], v.line.stops[i + dir], true);
    if (!on || !T.pullIn(c, on)) return;
    this.serve(v, i, c.pos[0], c.pos[2]);
  }
  /** The streets changed: a bus looks for its way again. False: there is none. */
  rebus(c: Car): boolean {
    const v = this.runners.find((r) => r.car === c);
    if (!v || v.line.broken) return false;
    const T = this.town.traffic, s = c.way[c.i], to = v.line.stops[v.next];
    if (c.bay >= 0) {
      const on = this.leg(v);
      if (on) c.way = T.steps(on);
      return on !== null;
    }
    // It goes on out of the cell it is on the way it would have, if it can.
    const here = s.fly ? -1 : s.n, next = c.way[c.i + 1]?.n ?? -1;
    if (here < 0 || !this.town.isRoad(here)) return false;
    if (next < 0) return here === to;
    if (!(this.town.arms[here] & (1 << this.town.dirOf(here, next))) || this.town.dirOf(here, next) < 0) return false;
    const on = T.cells(next, to, true);
    if (on) T.goOn(c, [here, ...on]);
    return on !== null;
  }
  /** Its bus is gone (no way on): a new one comes when there is one. */
  busGone(c: Car): void {
    const v = this.runners.find((r) => r.car === c);
    if (!v) return;
    for (const r of [...v.riders]) this.leave(r);
    this.runners = this.runners.filter((o) => o !== v);
  }

  /** From an end of the track so far only one vehicle at a time. */
  private zone(l: Line): number {
    return lengthOf(l.kind) + SWAP + 0.1;
  }
  /** How far beside the middle a part of a vehicle runs: it changes tracks a little past the end. */
  sideAt(l: Line, len: number, s: number, dir: number): number {
    const u = dir > 0 ? s : len - s;
    return trackSide(l.kind) * dir * (2 * smooth((u - lengthOf(l.kind) - 0.05) / SWAP) - 1);
  }
  private run(l: Line, dt: number): void {
    const { track, at, slow, cross } = this.trackFor(l), R = RIDES[l.kind], half = lengthOf(l.kind) / 2, list = this.runners.filter((r) => r.line === l), Z = this.zone(l), A = l.kind === 'tram' ? ACC : 3;
    for (const v of list) {
      v.since += dt;
      if (v.dwell > 0) {
        if (!this.held(v, dt)) v.dwell -= dt;
        v.v = 0;
        continue;
      }
      const ahead = (s: number) => (s - v.s) * v.dir;
      let room = Math.max(0, ahead(at[v.next]));
      const stop = room;
      v.held = false;
      for (const o of list) {
        if (o === v) continue;
        if (o.dir === v.dir && ahead(o.s) > 0) room = Math.min(room, Math.max(0, ahead(o.s) - 2 * half - 0.4));
        // Not to the end while another one stands there or changes tracks.
        const end = v.dir > 0 ? track.len : 0, mine = Math.abs(end - v.s), its = Math.abs(end - o.s);
        if (its < Z + half + 0.1 && (its < mine || (its === mine && o.id < v.id)) && mine > Z + half) room = Math.min(room, Math.max(0, mine - Z - half - 0.2));
      }
      for (const [c, s] of cross) {
        const d = ahead(s) - half - 0.5;
        if (d > -0.05 && d < 2 && this.town.traffic.busyAt(c) && d < room) {
          room = Math.max(0, d);
          v.held = true;
        }
      }
      let want = Math.min(R.speed, Math.sqrt(2 * A * room));
      for (const [s, most] of slow) {
        const d = Math.abs(s - v.s) - half - 0.3;
        want = Math.min(want, ahead(s) > 0 || d < 0 ? Math.sqrt(most * most + 2 * A * Math.max(0, d)) : R.speed);
      }
      v.v = want < v.v ? Math.max(want, v.v - 3 * A * dt) : Math.min(want, v.v + A * dt);
      const go = Math.min(room, v.v * dt);
      v.s += go * v.dir;
      if (stop - go < 0.03) {
        v.s = at[v.next];
        v.v = 0;
        const [x, z, dx, dz] = track.pos(v.s), side = trackSide(l.kind) + 0.12;
        this.serve(v, v.next, x - dz * v.dir * side, z + dx * v.dir * side);
      }
    }
  }
  /** May cars cross here? Not while a tram is near. */
  passable(c: number): boolean {
    const l = this.rails.get(c)?.line;
    if (!l) return true;
    const s = this.trackFor(l).cross.find((x) => x[0] === c)?.[1];
    if (s === undefined) return true;
    const half = lengthOf(l.kind) / 2;
    return !this.runners.some((v) => {
      if (v.line !== l) return false;
      const d = (s - v.s) * v.dir;
      return d > -half - 0.55 && d < half + (v.dwell > 0.8 ? 0.4 : 2);
    });
  }

  // ------------------------------------------------------------------ saving

  exportState(): TransitSave | undefined {
    return this.stops.length ? { stops: this.stops.map((s) => ({ ...s })), lines: this.lines.map(({ id, kind, no, color, stops, way, cars, last }) => ({ id, kind, no, color, stops: [...stops], way: [...way], cars, last })) } : undefined;
  }
  importState(s: TransitSave | undefined): void {
    this.clear();
    if (!s) return;
    this.lines = s.lines.map((l) => ({ ...l, stops: [...l.stops], way: [...l.way], times: [], broken: false, use: 0, month: 0 }));
    this.stops = (s.stops ?? []).map((o) => ({ ...o }));
    this.nextId = Math.max(0, ...this.lines.map((l) => l.id)) + 1;
    this.changed();
  }
}
