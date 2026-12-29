/** The inside of the city: roads and what they cost, what turns up, the traffic, saving. (The city's levels: levels.test.ts.) */
import { describe, expect, it } from 'vitest';
import { DIR, GOODS, HALL, Land, TW, TownSim, carsOf, cell, cellX, cellZ, placeCells } from '../src/sim/town';
import { drawPose, type Car } from '../src/sim/townTraffic';
import { Pen } from '../src/town/pen';
import { Mayor, overlaps } from './helpers/mayor';

const [HX, HZ] = HALL;
const FIRST = 2000;
const at = (x: number, z: number) => cell(HX + x, HZ + z);
const town = (seed = 5) => {
  const t = new TownSim();
  t.found(seed, ['W']);
  return t;
};
/** Somebody pays for it. */
const till = (t: TownSim, money: number) => {
  const purse = { money };
  t.till = { has: () => purse.money, take: (n) => void (purse.money -= n) };
  return purse;
};
/** Days under a mayor who joins everything; its people grow `perDay` while it does well. */
function run(t: TownSim, days: number, perDay: number, mayor: Mayor | null = new Mayor(t, true)): number {
  let people = FIRST, near = 0;
  for (let d = 0; d < days; d++) {
    people += perDay * { cut: 0, jam: 0.2, busy: 0.8, good: 1.2 }[t.report().state];
    t.setOutside(people, 0.8);
    if (d % 30 === 0) t.month(d / 30);
    if (d % 4 === 0) mayor?.work();
    for (let k = 0; k < 10; k++) t.tick(0.1);
    near += overlaps(t);
  }
  return near;
}

describe('a new town', () => {
  it('has ready streets: everybody gets where they want, and vans reach the market', () => {
    for (const seed of [1, 5, 9, 11]) {
      const t = town(seed), r = t.report();
      expect([seed, r.cut, r.cutPlaces, r.noVans, r.state]).toEqual([seed, 0, 0, false, 'good']);
      run(t, 60, 0, null);
      expect(t.trips).toBeGreaterThan(5);
    }
  });
});

describe('roads', () => {
  it('cost the same a cell and give it all back', () => {
    const t = town(), purse = till(t, 5000);
    expect(t.link(at(3, 6), at(3, 7))).toBe(true);
    expect(t.link(at(3, 7), at(4, 8))).toBe(true);
    expect(purse.money).toBe(4800);
    // A road between two that are there costs nothing.
    expect(t.link(at(4, 8), at(3, 8))).toBe(true);
    expect(t.link(at(3, 8), at(3, 7))).toBe(true);
    expect(purse.money).toBe(4700);
    // Two slanting roads don't cross.
    expect(t.linkProblem(at(3, 8), at(4, 7))).toMatch(/ferde/);
    for (const c of [at(3, 7), at(4, 8), at(3, 8)]) t.erase(c);
    expect(purse.money).toBe(5000);
    expect(t.erase(at(3, 7))).toBe(false);
  });
  it('stop when the money is out', () => {
    const t = town(), purse = till(t, 850);
    let n = 0;
    for (let z = 7; z < 15 && t.link(at(3, z - 1), at(3, z)); z++) n++;
    for (let x = 2; t.link(at(x + 1, 14), at(x, 14)); x--) n++;
    expect([n, purse.money]).toEqual([8, 50]);
    expect(t.linkProblem(at(-7, 14), at(-8, 14))).toMatch(/elég pénz.*200/);
    expect(t.lightProblem(at(3, 3))).toMatch(/elég pénz/);
  });
  it('the streets of the start were free: there is no money for them, but they can be laid again', () => {
    const t = town(), purse = till(t, 0), had = t.upkeep();
    expect(t.erase(at(3, 5))).toBe(true);
    expect([purse.money, t.freeLeft('road')]).toEqual([0, 1]);
    expect(t.upkeep()).toBe(had - GOODS.road.keep);
    expect(t.link(at(3, 4), at(3, 5))).toBe(true);
    expect(t.linkProblem(at(3, 6), at(3, 7))).toMatch(/elég pénz/);
    expect([purse.money, t.value]).toEqual([0, 0]);
  });
  it('an old save gets the price of its stock back, once', () => {
    const t = town();
    for (let z = 7; z < 13; z++) t.link(at(3, z - 1), at(3, z));
    const { given: _g, back: _b, ...s } = JSON.parse(JSON.stringify(t.exportState())), laid = t.there.road;
    const u = new TownSim(), purse = till(u, 0);
    u.importState({ ...s, stock: { road: 7, bridge: 1, light: 2, round: 0, fly: 0 }, bought: { road: 1, bridge: 0, light: 0, round: 0, fly: 0 }, gifts: [], quarter: 3 });
    expect(purse.money).toBe(0);
    expect(u.given.road).toBe(laid - 10);
    const again = new TownSim();
    again.importState(JSON.parse(JSON.stringify(u.exportState())));
    expect([u.takeBack(), u.takeBack()]).toEqual([700 + 4000 + 3000, 0]);
    expect(again.takeBack()).toBe(7700);
    again.importState(JSON.parse(JSON.stringify(u.exportState())));
    expect(again.takeBack()).toBe(0);
  });
  it('go over the river as one bridge, by hand too', () => {
    const t = town(), z = HZ + 1, first = Array.from({ length: TW }, (_, x) => x).find((x) => t.land[cell(x, z)] === Land.Water)!;
    const pen = new Pen(t), purse = till(t, 9000), had = t.there.bridge;
    pen.begin(first - 3, z);
    pen.to(first + 1, z);
    expect(pen.over).not.toBeNull();
    pen.to(first + 6, z);
    pen.end();
    expect(t.there.bridge).toBe(had + 1);
    expect(purse.money).toBe(9000 - pen.cost());
    expect(pen.cost()).toBe(4000 + (pen.drawn + 1) * 100);
    expect(t.arms[cell(first, z)]).not.toBe(0);
    expect(t.isRoad(cell(first + 4, z))).toBe(true);
    // Taken up at one cell it goes as a whole.
    t.erase(cell(first + 1, z));
    expect(t.there.bridge).toBe(had);
    expect(t.arms[cell(first, z)]).toBe(0);
  });
  it('drawn fast still go cell by cell, and end at a home', () => {
    const t = town(), pen = new Pen(t);
    pen.begin(HX - 6, HZ + 3);
    pen.to(HX - 11, HZ + 7);
    pen.end();
    let c = at(-6, 3), n = 0;
    while (c !== at(-11, 7) && n++ < 20) c = [...DIR.keys()].filter((d) => t.arms[c] & (1 << d)).map((d) => t.to(c, d)).sort((a, b) => cellX(a) + cellZ(b) * -1 - (cellX(b) + cellZ(a) * -1))[0];
    expect(t.isRoad(at(-11, 7))).toBe(true);
    pen.begin(HX - 7, HZ + 5);
    pen.to(HX - 6, HZ + 4);
    expect(pen.on).toBe(false);
  });
  it('a roundabout is one-way, everybody still gets there, and it comes up again', () => {
    const t = town(), c = at(3, 3), purse = till(t, 9000);
    expect(t.light(c)).toBe(true);
    expect(purse.money).toBe(7500);
    expect(t.round(c)).toBe(true);
    // (The light in its place is paid back.)
    expect(purse.money).toBe(5000);
    expect(t.report().cut + t.report().cutPlaces).toBe(0);
    expect(run(t, 60, 0, null)).toBeLessThan(4);
    expect(t.trips).toBeGreaterThan(5);
    t.erase(c);
    expect(purse.money).toBe(9000);
    expect(t.land[c]).toBe(Land.Grass);
  });
  it('a fast road is quicker, and keeps clear of buildings', () => {
    const t = town(), purse = till(t, 20_000);
    expect(t.flyProblem(at(-3, 0), at(3, 0))).toMatch(/magas épület/);
    const pen = new Pen(t);
    pen.begin(HX - 6, HZ + 3);
    pen.to(HX - 9, HZ + 6);
    pen.end();
    pen.begin(HX + 3, HZ + 6);
    pen.to(HX + 3, HZ + 9);
    pen.end();
    const a = at(-9, 6), b = at(3, 9), before = t.traffic.field(b).dist[a];
    expect(t.flyProblem(a, b)).toBeNull();
    expect(t.fly(a, b)).toBe(true);
    expect(t.traffic.field(b).dist[a]).toBeLessThan(before * 0.6);
    expect(purse.money).toBe(20_000 - 15_000 - 600);
    t.erase(b);
    expect(purse.money).toBe(19_500);
  });
});

/** A busy crossing, three or four streets long, everybody straight across or all ways: cars a minute that get there. */
function busy(what: 'plain' | 'light' | 'round', ways: number, mixed: boolean): number {
  const t = new TownSim(), T = t as unknown as { clear(s: number): void; changed(): void; join(a: number, b: number): void; founded: boolean; lastSpawn: number };
  const add = t as unknown as { addPlace(k: string, x: number, z: number, rot: number): TownSim['places'][0]; addHome(c: number, k: string, level: number): void };
  T.clear(5);
  t.land.fill(0);
  T.founded = true;
  T.lastSpawn = 1e9;
  const cx = 14, cz = 14, len = 9, kinds = ['market', 'office', 'works', 'school'];
  const arms = [[1, 0, 1, 0, 2], [0, 1, 0, 1, 3], [-1, 0, -3, -1, 0], [0, -1, -1, -3, 1]].slice(0, ways);
  for (const [dx, dz] of arms) for (let k = 0; k < len; k++) T.join(cell(cx + dx * k, cz + dz * k), cell(cx + dx * (k + 1), cz + dz * (k + 1)));
  arms.forEach(([dx, dz, px, pz, rot], i) => {
    const p = add.addPlace(kinds[i], cx + dx * len + px, cz + dz * len + pz, rot);
    T.join(p.at, cell(cx + dx * len, cz + dz * len));
    for (let k = 5; k < 8; k++)
      for (const s of [0, 1]) {
        const c = cell(cx + dx * k + dz * (2 * s - 1), cz + dz * k + dx * (2 * s - 1));
        add.addHome(c, kinds[mixed ? (i + 1 + ((k + s) % (ways - 1))) % ways : (i + (ways === 4 ? 2 : 1)) % ways], 3);
        T.join(c, cell(cx + dx * k, cz + dz * k));
      }
  });
  T.changed();
  if (what === 'light') t.light(cell(cx, cz));
  if (what === 'round') t.round(cell(cx, cz));
  for (let d = 0; d < 1800; d++) {
    for (const p of t.places) Object.assign(p, { pins: 8, heat: 0, shut: null, born: -99, stock: 1e6 });
    t.tick(0.1);
  }
  return t.trips / 3;
}

describe('a busy crossing', () => {
  it('lets more through with a light or a roundabout, and never locks up', () => {
    const sum = { plain: 0, light: 0, round: 0 };
    for (const ways of [3, 4])
      for (const mixed of [false, true])
        for (const what of ['plain', 'light', 'round'] as const) {
          const n = busy(what, ways, mixed);
          expect([what, ways, mixed, n > 30]).toEqual([what, ways, mixed, true]);
          sum[what] += n;
        }
    expect(sum.light).toBeGreaterThan(sum.plain * 1.15);
    expect(sum.round).toBeGreaterThan(sum.plain * 1.1);
  });
});

describe('the way things move', () => {
  it('has no jumps: into a car park, out of it, to a bus stop, turning round there', () => {
    const t = town(5);
    t.setOutside(5000, 0.8);
    const mayor = new Mayor(t);
    mayor.purse = 1e6;
    for (let d = 0; d < 160; d++) {
      if (d % 4 === 0) mayor.work();
      for (let k = 0; k < 10; k++) t.tick(0.1);
    }
    let far = 0, spin = 0, parked = 0, buses = 0;
    for (let i = 0; i < 600; i++) {
      t.tick(0.1);
      for (const c of t.traffic.cars) {
        far = Math.max(far, Math.hypot(c.pos[0] - c.was[0], c.pos[2] - c.was[2]));
        if (c.slot >= 0) parked++;
        if (c.bus) {
          buses++;
          spin = Math.max(spin, Math.abs(Math.atan2(Math.sin(c.pos[3] - c.was[3]), Math.cos(c.pos[3] - c.was[3]))));
        }
      }
    }
    expect(parked).toBeGreaterThan(50);
    expect(buses).toBeGreaterThan(50);
    expect(far).toBeLessThan(0.6);
    expect(spin).toBeLessThan(0.7);
  });
  it('is drawn along the way it went, however fast the time goes', () => {
    const c = { was: [0, 0, 0, 3], mid: [1, 0, 0, -3], pos: [1, 0, 1, -3] } as unknown as Car, at = (u: number) => drawPose(c, u, []);
    expect(at(0)).toEqual([0, 0, 0, 3]);
    expect(at(0.5)[0]).toBeCloseTo(1);
    expect(at(0.5)[2]).toBeCloseTo(0);
    expect(at(1)[2]).toBeCloseTo(1);
    // (The short way round.)
    expect(at(0.25)[3]).toBeCloseTo(Math.PI, 1);
  });
});

describe('a full roundabout', () => {
  it('goes on turning, with a car before every way out', () => {
    const t = town(5);
    (t as unknown as { clear(s: number): void }).clear(5);
    t.land.fill(0);
    const T = t.traffic as unknown as { cars: Car[]; steps(cells: number[]): Car['way']; step(dt: number): void };
    const c = at(3, 8);
    for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) for (let k = 0; k < 3; k++) t.link(c + dx * k + dz * k * TW, c + dx * (k + 1) + dz * (k + 1) * TW);
    expect(t.round(c)).toBe(true);
    // Round and out: everybody has the car before the next one's way out in front.
    const ring = [c + TW, c + 1, c - TW, c - 1], out = [TW, 1, -TW, -1];
    T.cars = ring.map((_, i) => {
      const way = T.steps([ring[i] + out[i], ring[i], ring[(i + 1) % 4], ring[(i + 2) % 4], ring[(i + 2) % 4] + out[(i + 2) % 4]]);
      return { id: i + 1, home: null, gate: { vans: 0 }, to: null, load: 0, slot: -1, way, i: 2, s: 0.1, v: 0, has: -1, asks: -1, since: 0, stood: 0, bus: false, bay: -1, wants: false, pos: [0, 0, 0, 0], was: [0, 0, 0, 0], mid: [], came: [0, 0, 0] } as unknown as Car;
    });
    const cars = [...T.cars];
    for (let k = 0; k < 160; k++) T.step(0.05);
    expect(cars.every((x) => x.i > 2 && x.stood < 6)).toBe(true);
  });
});

describe('a growing town', () => {
  it('fills up without anything on top of each other, cars or houses', () => {
    const t = town(9);
    run(t, 240, 20);
    expect(t.homes.length).toBeGreaterThan(25);
    expect(new Set(t.places.map((p) => p.kind)).size).toBeGreaterThan(3);
    const cells = [...t.homes.map((h) => h.at), ...t.places.flatMap((p) => placeCells(p.x, p.z, p.rot))];
    expect(new Set(cells).size).toBe(cells.length);
    for (const c of cells) expect(t.land[c]).toBe(Land.Grass);
    expect(t.trips).toBeGreaterThan(150);
  });
  it('cars hardly ever touch, however full it gets', () => {
    let near = 0, cars = 0;
    for (const seed of [9, 2, 3]) {
      const t = town(seed), m = new Mayor(t);
      for (let d = 0; d < 240; d++) {
        t.setOutside(FIRST + d * 20, 0.8);
        if (d % 30 === 0) t.month(d / 30);
        if (d % 4 === 0) m.work();
        for (let k = 0; k < 10; k++) t.tick(0.1);
        near += overlaps(t);
        cars += t.traffic.cars.length;
      }
    }
    expect(cars).toBeGreaterThan(20_000);
    expect(near / cars).toBeLessThan(0.003);
  });
  it('left alone it says so: nobody joins the new homes', () => {
    const t = town(5);
    run(t, 200, 20, null);
    expect(t.report().state).toBe('cut');
  });
  it('never stands still for ever, whatever happens to its roads', () => {
    const t = town(11), m = new Mayor(t, false);
    let r = 7;
    const rnd = (n: number) => (r = (r * 48271) % 2147483647) % n;
    for (let round = 0; round < 12; round++) {
      run(t, 15, 40, m);
      for (let i = 0; i < 6; i++) t.erase(rnd(t.arms.length));
      expect(t.value).toBeGreaterThanOrEqual(0);
    }
    const trips = t.trips;
    run(t, 60, 0, m);
    expect(t.trips).toBeGreaterThan(trips + 10);
    // Every car is somewhere: at home, or on its way.
    for (const h of t.homes) expect(h.cars + t.traffic.cars.filter((c) => c.home === h).length).toBe(carsOf(h.level));
  });
  it('is the same after saving and loading', () => {
    const t = town(5);
    run(t, 120, 20);
    const s = JSON.parse(JSON.stringify(t.exportState())), u = new TownSim();
    u.importState(s);
    expect(JSON.parse(JSON.stringify(u.exportState()))).toEqual(s);
    expect(u.report().cut).toBe(t.report().cut);
    expect([u.there, u.value]).toEqual([t.there, t.value]);
    run(u, 30, 0, null);
    expect(u.trips).toBeGreaterThan(s.trips);
    u.importState(undefined);
    expect(u.founded).toBe(false);
  });
});

describe('a big town', () => {
  /** One place of the biggest size, a street of its own, homes `far` cells away. */
  const street = (people: number, far: number) => {
    const t = new TownSim(), T = t as unknown as { clear(s: number): void; changed(): void; join(a: number, b: number): void; founded: boolean; lastSpawn: number };
    const add = t as unknown as { addPlace(k: string, x: number, z: number, rot: number): TownSim['places'][0]; addHome(c: number, k: string, level: number): void };
    T.clear(5);
    t.land.fill(0);
    T.founded = true;
    T.lastSpawn = 1e9;
    const p = add.addPlace('office', 2, 10, 0), x = p.at % TW, z = Math.floor(p.at / TW);
    Object.assign(p, { size: 3, born: -99 });
    for (let k = 0; k < far + 5; k++) T.join(cell(x + k, z), cell(x + k + 1, z));
    // (As many homes as a town has for a place of this size: six levels each.)
    for (let k = far - 1; k < far + 4; k++) for (const s of [k % 2 ? -1 : 1]) {
      add.addHome(cell(x + k, z + s), 'office', 4);
      T.join(cell(x + k, z + s), cell(x + k, z));
    }
    T.changed();
    t.setOutside(people, 1);
    return { t, p };
  };

  it('of 10 000 people: a street of its own brings everybody, from far away too', () => {
    const { t, p } = street(10_000, 30);
    for (let d = 0; d < 3000; d++) {
      t.tick(0.1);
      expect(p.shut).toBeNull();
    }
    expect(t.flow).toBeGreaterThan(0.85);
  });

  it('shows who goes where', () => {
    const { t, p } = street(6000, 10), h = t.homes[0];
    expect(t.waysOver(h.at)).toMatchObject({ kind: 'office', home: true, cut: 0 });
    expect(t.waysOver(h.at)!.ways[0].at(-1)).toBe(p.at);
    expect(t.waysOver(p.at)).toMatchObject({ home: false, cut: 0 });
    expect(t.waysOver(p.at)!.ways).toHaveLength(t.homes.length);
    t.erase(t.waysOver(h.at)!.ways[0][1]);
    expect(t.waysOver(h.at)).toMatchObject({ ways: [], cut: 1 });
    expect(t.waysOver(cell(40, 25))).toBeNull();
  });
});

describe('a place with few homes of its colour', () => {
  it('draws no more people than their cars can bring: on a good road it never shuts', () => {
    for (const long of [10, 16, 22]) {
      const t = town(), z = 14;
      // Bare land: a cinema, a straight road, two purple homes at its end; nothing else turns up.
      t.land.fill(Land.Grass);
      t.arms.fill(0);
      t.homes = [];
      t.places = [];
      t.gates = [];
      const raw = t as unknown as { built: Int32Array; spawn: () => void; changed: () => void; addPlace: (k: string, x: number, z: number, r: number) => TownSim['places'][number]; addHome: (at: number, k: string) => { at: number } };
      raw.built.fill(0);
      raw.spawn = () => undefined;
      const p = raw.addPlace('cinema', 3, z, 0);
      raw.changed();
      const out = [0, 1, 2, 3, 4, 5, 6, 7].map((d) => t.to(p.at, d)).find((c) => c >= 0 && !raw.built[c] && (cellX(c) === cellX(p.at) || cellZ(c) === cellZ(p.at)))!;
      const road = [p.at, ...Array.from({ length: long }, (_, i) => out + i)], end = road[road.length - 1];
      for (const h of [raw.addHome(end + 1, 'cinema'), raw.addHome(end + TW, 'cinema')]) expect(t.link(end, h.at)).toBe(true);
      for (let i = 1; i < road.length; i++) expect(t.link(road[i - 1], road[i])).toBe(true);
      t.setOutside(6640, 1);
      let shut = 0;
      for (let i = 0; i < 9000; i++) {
        t.tick(0.1);
        if (p.shut !== null) shut++;
      }
      expect([long, shut]).toEqual([long, 0]);
      expect(t.trips).toBeGreaterThan(100);
      expect(t.flow).toBeGreaterThan(0.9);
    }
  });
});

describe('az emberek a házakból indulnak', () => {
  /** A town on its own streets; nothing more turns up. */
  const still = () => {
    const t = town(5);
    (t as unknown as { spawn: () => void }).spawn = () => undefined;
    return t;
  };
  const live = (t: TownSim, days: number) => {
    for (let i = 0; i < days * 10; i++) {
      t.setOutside(2000, 1);
      t.tick(0.1);
    }
  };
  it('több vagy nagyobb ház: nagyobb forgalom', () => {
    const t = still(), sum = () => t.places.reduce((a, p) => a + t.asks(p), 0), was = sum();
    for (const h of t.homes) h.level++;
    live(t, 5);
    expect(sum()).toBeGreaterThan(was * 1.5);
  });
  it('akinek a háza nincs bekötve, az nem ér oda; bekötve megint igen', () => {
    const t = still();
    live(t, 200);
    expect(t.flow).toBeGreaterThan(0.95);
    const off = t.homes.filter((_, i) => i % 3 === 0).map((h) => ({ at: h.at, to: DIR.map((_, d) => t.to(h.at, d)).find((c) => c >= 0 && t.arms[h.at] & (1 << t.dirOf(h.at, c)))! }));
    for (const { at: c } of off) t.erase(c);
    expect(t.report().cut).toBe(off.length);
    live(t, 200);
    expect(t.flow).toBeLessThan(0.8);
    expect(t.flow).toBeGreaterThan(0.5);
    for (const { at: a, to } of off) expect(t.link(a, to)).toBe(true);
    live(t, 200);
    expect(t.flow).toBeGreaterThan(0.95);
  });
});
