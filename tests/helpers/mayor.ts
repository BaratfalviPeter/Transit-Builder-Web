/** An automatic mayor for the city's inside: joins whatever has no road yet by the shortest way, as a hurried player would. */
import { DIR, Land, TH, TW, TownSim, cell, cellX, cellZ } from '../../src/sim/town';
import { MAX_LINES, RIDES, type Line, type Plan, type Ride } from '../../src/sim/transit';

/** The cheapest way from `from` to the streets; bridges only if there are some. */
export function plan(t: TownSim, from: number, goal: (c: number) => boolean): number[] | null {
  const cost = new Map<number, number>([[from, 0]]), back = new Map<number, number>(), open = new Set([from]);
  while (open.size) {
    let c = -1;
    for (const o of open) if (c < 0 || cost.get(o)! < cost.get(c)!) c = o;
    open.delete(c);
    if (c !== from && goal(c)) {
      const out = [c];
      while (back.has(out[0])) out.unshift(back.get(out[0])!);
      return out;
    }
    if (c !== from && t.isEnd(c)) continue;
    for (let d = 0; d < 8; d++) {
      let n = t.to(c, d), extra = 0;
      if (n < 0) continue;
      if (t.land[n] === Land.Water) {
        const way = t.crossing(c, d);
        if (typeof way === 'string') continue;
        n = way[way.length - 1];
        extra = 6 + way.length;
      } else if (t.linkProblem(c, n)) continue;
      const v = cost.get(c)! + (t.isRoad(n) ? 0.6 : 1) * (d % 2 ? 1.41 : 1) + extra;
      if (v >= (cost.get(n) ?? Infinity)) continue;
      cost.set(n, v);
      back.set(n, c);
      open.add(n);
    }
  }
  return null;
}
export function build(t: TownSim, way: number[]): boolean {
  for (let i = 1; i < way.length; i++) {
    const [a, b] = [way[i - 1], way[i]];
    if (t.dirOf(a, b) >= 0) {
      if (!t.link(a, b)) return false;
    } else {
      const dx = Math.sign(cellX(b) - cellX(a)), dz = Math.sign(cellZ(b) - cellZ(a));
      if (t.bridge(a, DIR.findIndex((d) => d[0] === dx && d[1] === dz)) === null) return false;
    }
  }
  return true;
}

export class Mayor {
  /** Paid for lines (roads go through the town's till). */
  spent = 0;
  /** Money for lines (kept up by whoever runs the mayor); 0: it builds none. */
  purse = 0;
  constructor(readonly t: TownSim, readonly clever = true) {}
  /** Once a few days. */
  work(): void {
    const t = this.t;
    // The town's streets: those round the place most cells have a way to.
    const size = (c: number) => t.traffic.field(c).dist.reduce((a, d) => a + (d < Infinity ? 1 : 0), 0);
    const middle = t.places.map((p) => p.at).sort((a, b) => size(b) - size(a))[0];
    for (const at of [...t.places.map((p) => p.at), ...t.homes.map((h) => h.at), ...t.gates.map((g) => g.at)]) {
      // (To a street of the town, not another loose end.)
      const hub = t.traffic.field(middle).dist;
      if (hub[at] < Infinity) continue;
      const way = plan(t, at, (c) => t.isRoad(c) && hub[c] < Infinity);
      if (way) build(t, way);
    }
    this.lines();
    if (!this.clever) return;
    const jam = t.traffic.worst();
    if (!jam || jam.secs < 25) return;
    if (this.loop(jam.at)) return;
    // The worst corner near the jam: a roundabout, else a light; else a second way across.
    const near = [jam.at, ...DIR.map((_, d) => t.to(jam.at, d))].filter((c) => c >= 0 && t.isRoad(c) && t.ways(c) > 2);
    for (const c of near) {
      if (t.round(c)) return;
      if (!t.lights.has(c) && t.light(c)) return;
    }
  }
  /**
   * The holiday of a planned town: a street to every flag, then more of them (straight ones, off the streets there are)
   * until there are plots enough. `avenues`: one through the new district first. False: life can't begin yet.
   */
  prepare(avenues = false): boolean {
    const t = this.t, zone = t.districts, hub = t.places.find((p) => !p.site)!.at;
    const joined = () => t.traffic.field(hub).dist;
    // (A mixed town begins without a street: the first one goes from its market to the next place.)
    if (t.mixed && !t.arms[hub]) {
      const next = t.places.find((p) => p.at !== hub)!.at, way = plan(t, next, (c) => c === hub);
      if (way) build(t, way);
      for (const g of t.gates) {
        const d = joined(), on = plan(t, g.at, (c) => t.isRoad(c) && d[c] < Infinity);
        if (on) build(t, on);
      }
    }
    if (avenues) this.avenue(zone);
    for (const { place } of t.plan()?.sites ?? []) {
      const d = joined(), way = d[place.at] < Infinity ? null : plan(t, place.at, (c) => t.isRoad(c) && d[c] < Infinity);
      if (way) build(t, way);
    }
    for (let i = 0; i < 40; i++) {
      const p = t.plan();
      if (!p || p.plots >= p.need * 1.5) break;
      const way = this.street(zone, joined());
      if (!way || !build(t, way)) break;
    }
    // (Its people go all over the town: short cuts pay.)
    if (t.mixed) for (let i = 0; i < 6 && this.loop(-1); i++);
    return t.plan()?.ok ?? true;
  }
  /** The straight street off those there are that brings most plots for its length. */
  private street(zone: number, d: ArrayLike<number>): number[] | null {
    const t = this.t;
    let best: { way: number[]; win: number } | null = null;
    for (let c = 0; c < TW * TH; c++) {
      if (!t.isRoad(c) || d[c] === Infinity || t.land[c] !== Land.Grass) continue;
      for (const dir of [0, 2, 4, 6]) {
        const way = [c];
        while (way.length < 8) {
          const at = way[way.length - 1], n = t.to(at, dir);
          if (n < 0 || t.arms[n] || t.isEnd(n) || t.zone[n] !== zone || t.linkProblem(at, n)) break;
          way.push(n);
        }
        // (Room for a home on both sides, and none taken from the next street.)
        const free = (o: number) => o >= 0 && !t.arms[o] && !t.isEnd(o) && t.land[o] === Land.Grass;
        const sides = way.slice(1).reduce((n, q) => n + [(dir + 2) % 8, (dir + 6) % 8].filter((e) => {
          const o = t.to(q, e), far = o < 0 ? -1 : t.to(o, e);
          return free(o) && !(far >= 0 && t.arms[far]);
        }).length, 0);
        const win = sides / (way.length + 3);
        if (way.length > 3 && win > (best?.win ?? 0)) best = { way, win };
      }
    }
    return best?.way ?? null;
  }
  /** The longest avenue that fits a district, joined to the town. */
  avenue(zone: number): boolean {
    const t = this.t;
    let best: { a: number; b: number; n: number } | null = null;
    for (let a = 0; a < TW * TH; a++) {
      if (t.zone[a] !== zone) continue;
      for (const dir of [0, 2]) {
        let b = a;
        for (let n = 1; n < 22; n++) {
          const next = t.to(b, dir);
          if (next < 0 || t.zone[next] !== zone) break;
          b = next;
          if (n > (best?.n ?? 6) && !t.avenueProblem(a, b)) best = { a, b, n };
        }
      }
    }
    if (!best || !t.avenue(best.a, best.b)) return false;
    const hub = t.traffic.field(t.places.find((p) => !p.site)!.at).dist, { sides } = t.avenueCells(best.a, best.b), from = sides[0][Math.floor(sides[0].length / 2)];
    const way = hub[from] < Infinity ? null : plan(t, from, (c) => t.isRoad(c) && hub[c] < Infinity);
    if (way) build(t, way);
    return true;
  }
  /** Bus lanes along every avenue without a tram. */
  lanes(): void {
    const t = this.t;
    for (const c of t.greens.keys()) if (!t.hasLane(c) && !t.laneProblem(c)) t.lane(c);
  }
  private pay(n: number): void {
    this.spent += n;
    this.purse -= n;
  }
  /** Buses, trams, the underground: a new line where most people would ride, more vehicles where they are full. */
  private lines(): void {
    const t = this.t, T = t.transit;
    for (const l of T.lines) if (l.cars < T.maxCars(l) && this.purse > T.carPrice(l.kind) * 1.5 && (l.use > 0.6 || (T.headway(l) > (l.kind === 'metro' ? 30 : 24) && (l.kind !== 'bus' || l.cars < 3)))) {
      this.pay(T.carPrice(l.kind));
      T.setCars(l, l.cars + 1);
      return;
    }
    if (T.lines.length >= MAX_LINES) return;
    for (const kind of ['metro', 'tram', 'bus'] as const) {
      if (T.lock(kind) || T.lines.filter((l) => l.kind === kind).length >= { bus: 3, tram: 3, metro: 2 }[kind]) continue;
      const p = this.bestLine(kind);
      if (!p || p.price * 1.3 > this.purse) continue;
      this.pay(p.price);
      T.open(p);
      return;
    }
  }
  private n = 1;
  private random(): number {
    this.n = (this.n * 48271) % 2147483647;
    return this.n / 2147483647;
  }
  /** Of some hundred tries the line that would carry most people for its length. */
  bestLine(kind: Ride, tries = 260): Plan | null {
    const t = this.t, T = t.transit, spots: number[] = [], far = (a: number, b: number) => Math.hypot(cellX(a) - cellX(b), cellZ(a) - cellZ(b));
    for (let x = 1; x < TW - 1; x++) for (let z = 1; z < TH - 1; z++) if (!T.stopProblem(kind, cell(x, z))) spots.push(cell(x, z));
    if (spots.length < 2) return null;
    const walk = 3.6, homes = t.homes, had = (l: Line, c: number) => l.stops.some((s) => far(s, c) < walk);
    const worth = (stops: readonly number[]) => {
      const kinds = t.places.filter((p) => stops.some((s) => far(s, p.at) < walk));
      let n = 0;
      for (const h of homes) if (stops.some((s) => far(s, h.at) < walk) && kinds.some((p) => t.goes(h, p) && far(p.at, h.at) > 6) && !T.lines.some((l) => had(l, h.at) && t.places.some((p) => t.goes(h, p) && had(l, p.at)))) n += h.level;
      return n;
    };
    const long = { bus: 5, tram: 6.5, metro: 9 }[kind], list: Array<{ stops: number[]; score: number }> = [];
    for (let i = 0; i < tries; i++) {
      const p = t.places[Math.floor(this.random() * t.places.length)], first = spots.filter((c) => far(c, p.at) < 2.6);
      if (!first.length) continue;
      const stops = [first[Math.floor(this.random() * first.length)]], turn = this.random() * 6.28;
      for (let k = 0; k < 4; k++) {
        const a = turn + (this.random() - 0.5) * 1.5, end = stops[stops.length - 1], x = cellX(end) + Math.cos(a) * long, z = cellZ(end) + Math.sin(a) * long;
        const c = spots.reduce((b, s) => (Math.hypot(cellX(s) - x, cellZ(s) - z) < Math.hypot(cellX(b) - x, cellZ(b) - z) ? s : b), spots[0]);
        if (Math.hypot(cellX(c) - x, cellZ(c) - z) > 1.6 || far(c, end) < RIDES[kind].apart) break;
        stops.push(c);
      }
      if (stops.length > 1) list.push({ stops, score: worth(stops) / (3 + stops.length) });
    }
    for (const { stops, score } of list.sort((a, b) => b.score - a.score).slice(0, 25)) {
      if (score * (3 + stops.length) < 8) return null;
      const p = T.plan(kind, stops);
      if (typeof p !== 'string') return p;
    }
    return null;
  }
  /** A second way: joins two streets near each other whose way round is long, past the jam (−1: anywhere). */
  private loop(jam: number): boolean {
    const t = this.t, far = (a: number, b: number) => Math.max(Math.abs(cellX(a) - cellX(b)), Math.abs(cellZ(a) - cellZ(b)));
    const roads: number[] = [];
    for (let c = 0; c < TW * TH; c++) if (t.isRoad(c) && t.land[c] === Land.Grass && !t.ringOf(c) && (jam < 0 || (far(c, jam) > 1 && far(c, jam) < 9))) roads.push(c);
    let best: { way: number[]; win: number } | null = null;
    for (let i = 0; i < 40 && roads.length; i++) {
      const a = roads[(i * 7919 + Math.floor(t.day) * 31) % roads.length], f = t.traffic.field(a).dist;
      const way = plan(t, a, (c) => c !== a && t.isRoad(c) && (jam < 0 || far(c, jam) > 1) && f[c] > 9 + 2.2 * far(a, c));
      if (!way) continue;
      const fresh = way.filter((c) => !t.arms[c]).length, win = f[way[way.length - 1]] - way.length - fresh;
      if (fresh > 0 && fresh < 11 && win > (best?.win ?? 0)) best = { way, win };
    }
    if (!best) return false;
    return build(t, best.way);
  }
}

/** Cars overlapping right now (centres nearer than a car is long, on the same level). */
export function overlaps(t: TownSim): number {
  const on = t.traffic.cars.filter((c) => c.slot < 0 && c.i > 0 && c.i < c.way.length - 1);
  let n = 0;
  for (let i = 0; i < on.length; i++)
    for (let j = i + 1; j < on.length; j++) {
      const [ax, ay, az] = on[i].pos, [bx, by, bz] = on[j].pos;
      if (Math.abs(ay - by) < 0.3 && Math.hypot(ax - bx, az - bz) < 0.17) n++;
    }
  return n;
}
/** A picture in letters. */
export function picture(t: TownSim): string {
  const out: string[] = [];
  for (let z = 0; z < TH; z++) {
    let l = '';
    for (let x = 0; x < TW; x++) {
      const c = x + z * TW, h = t.homeAt(c), p = t.placeAt(c);
      l += h ? (h.kind?.[0] ?? String(h.level)) : p ? (p.at === c ? '@' : p.kind[0].toUpperCase()) : t.ringOf(c) ? 'o' : t.lights.has(c) ? '%' : t.arms[c] ? (t.land[c] === 1 ? '=' : '#') : t.land[c] === 1 ? '~' : t.land[c] === 2 ? 'H' : '.';
    }
    out.push(l);
  }
  return out.join('\n');
}
