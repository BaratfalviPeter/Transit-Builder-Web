/** "Közlekedés": the times people decide by, how they really came, and the reasons told to the player. */
import { describe, expect, it } from 'vitest';
import { SHELF, TownSim, type Place } from '../src/sim/town';
import { emptyShelf, noRide, tripTo, tripsOf, worstOf } from '../src/sim/townTrips';
import { Mayor } from './helpers/mayor';

/** A town grown by the mayor, with lines from day 250 on; `each` sees every tick of the last days. */
function grown(seed: number, lines: boolean, each?: (t: TownSim) => void): TownSim {
  const t = new TownSim();
  t.found(seed, ['W', 'N']);
  const m = new Mayor(t, seed % 2 === 1);
  for (let q = 0; q < 460; q++) {
    if (q === 250 && lines) m.purse = 60_000;
    t.setOutside(Math.min(6640, 2000 + q * 13), 0.8);
    if (q % 30 === 0) t.month(q / 30);
    if (q % 5 === 0 && q < 420) m.work();
    for (let k = 0; k < 10; k++) {
      t.tick(0.1);
      if (q > 300) each?.(t);
    }
  }
  return t;
}

describe('how long it takes', () => {
  // What people expect, against what it then takes them.
  const cars: Array<[number, number]> = [], rides: Array<[number, number]> = [];
  const out = new Map<object, { expected: number; from: number }>();
  let came = { car: 0, line: 0 };
  const t = grown(5, true, (now) => {
    for (const c of now.traffic.cars) {
      const was = out.get(c);
      if (c.home && c.to && !was && c.slot < 0) out.set(c, { expected: now.transit.driveTime(c.home, c.to) - 11, from: now.day });
      else if (was && was.from >= 0 && c.slot >= 0) {
        cars.push([was.expected, now.day - was.from]);
        was.from = -1;
      }
    }
    for (const r of now.transit.riders) {
      const was = out.get(r);
      if (!was && !r.back) out.set(r, { expected: now.transit.route(r.home, r.place)?.time ?? 0, from: now.day });
      else if (was && was.from >= 0 && r.back) {
        rides.push([was.expected, now.day - was.from]);
        was.from = -1;
      }
    }
  });
  const mean = (a: Array<[number, number]>, i: 0 | 1) => a.reduce((s, x) => s + x[i], 0) / a.length;

  it('tells times that come true', () => {
    expect(cars.length).toBeGreaterThan(100);
    expect(rides.length).toBeGreaterThan(30);
    expect(mean(cars, 0) / mean(cars, 1)).toBeGreaterThan(0.65);
    expect(mean(cars, 0) / mean(cars, 1)).toBeLessThan(1.5);
    expect(mean(rides, 0) / mean(rides, 1)).toBeGreaterThan(0.65);
    expect(mean(rides, 0) / mean(rides, 1)).toBeLessThan(1.5);
  });

  it('counts how people really came', () => {
    came = { car: 0, line: 0 };
    const before = t.places.map((p) => [p.byCar ?? 0, p.byLine ?? 0]);
    const [visited, arrived] = [t.visited.bind(t), t.arrived.bind(t)];
    t.visited = (p, h) => (came.car++, visited(p, h));
    t.arrived = (p, h) => (came.line++, arrived(p, h));
    for (let i = 0; i < 6000; i++) t.tick(0.1);
    expect(before.some(([a, b]) => a > 1 && b >= 0)).toBe(true);
    const all = tripsOf(t).byCar!;
    // (It forgets the older ones; over a long steady time both are the same.)
    expect(Math.abs(all - came.car / (came.car + came.line))).toBeLessThan(0.15);
    for (const r of tripsOf(t).rows) if (!r.rides && r.byCar !== null) expect(r.byCar).toBeGreaterThan(0.9);
  });

  it('has parts that make up the whole, and puts the slowest first', () => {
    const { rows } = tripsOf(t);
    expect(rows.length).toBe(t.places.length);
    for (const r of rows) {
      if (r.car) expect(r.car.go + r.car.jam + r.car.park).toBeCloseTo(r.car.all, 5);
      if (r.line) expect(r.line.walk + r.line.wait + r.line.ride).toBeCloseTo(r.line.all, 1);
      expect(r.why.length).toBeLessThanOrEqual(3);
      expect(r.line === null).toBe(r.rides === 0);
    }
    const times = rows.map((r) => r.car?.all ?? 999);
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it('says why nobody can ride', () => {
    for (const p of t.places) for (const h of t.homes.filter((q) => q.kind === p.kind)) {
      if (t.transit.route(h, p)) continue;
      const why = noRide(t, h, p), far = Math.hypot((h.at % 48) - (p.at % 48), Math.floor(h.at / 48) - Math.floor(p.at / 48));
      expect(why).not.toBe('none');
      expect(why === 'near').toBe(far <= 5);
    }
  });

  it('keeps what was counted in a save', () => {
    const u = new TownSim();
    u.importState(JSON.parse(JSON.stringify(t.exportState())));
    expect(tripsOf(u).byCar).toBeCloseTo(tripsOf(t).byCar!, 6);
  });
});

describe('the reasons', () => {
  const t = grown(3, false), market = () => t.places.find((p) => p.kind === 'market')!;
  const empty = (p: Place) => {
    p.stock = 0;
    return emptyShelf(t, p);
  };

  it('without lines: everybody came by car', () => {
    const { rows, byCar } = tripsOf(t);
    expect(byCar).toBe(1);
    expect(rows.every((r) => r.line === null && (r.noRide === 'none' || r.homes === 0))).toBe(true);
  });

  it('of an empty shelf are the true ones', () => {
    const p = market(), was = t.goods;
    t.traffic.allHome();
    t.goods = 2;
    expect(empty(p)).toMatch(/kevés az áru/);
    t.goods = 30;
    for (const g of t.gates) g.vans = 0;
    expect(empty(p)).toMatch(/minden furgon máshol/);
    for (const g of t.gates) g.vans = 1;
    expect(empty(p)).toMatch(/mindjárt indul/);
    p.stock = SHELF;
    t.goods = was;
  });

  it('never give advice', () => {
    const told = [...tripsOf(t).rows.flatMap((r) => r.why), worstOf(t, t.report(), tripsOf(t)).text];
    expect(told.length).toBeGreaterThan(1);
    for (const w of told) expect(w).not.toMatch(/tegyél|építs|húzz|vegyél|hozz /i);
  });

  it('name the homes without a road', () => {
    const p = market(), h = t.homes.find((q) => q.kind === 'market' && t.traffic.field(p.at).dist[q.at] < Infinity)!;
    const before = tripTo(t, p).roads;
    t.erase(h.at);
    const r = tripTo(t, p);
    expect(r.roads).toBeLessThan(before);
    expect(r.why.join(' ')).toMatch(/nincs úttal bekötve/);
  });
});
