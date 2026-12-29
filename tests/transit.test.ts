/** Buses, trams and the underground inside the city: drawing lines, riders, money, saving, and what they do to the traffic. */
import { describe, expect, it } from 'vitest';
import { CityDevelopment, CITY_LEVELS, TerrainStore } from '../src/sim';
import { HALL, Land, TH, TW, TownSim, cell } from '../src/sim/town';
import { HOLD_MAX, MAX_BUSES, PARTY, RIDES, type Plan, type Ride } from '../src/sim/transit';
import { LinePen } from '../src/town/linePen';
import { Mayor } from './helpers/mayor';

const [HX, HZ] = HALL;
const at = (x: number, z: number) => cell(HX + x, HZ + z);
const town = (people = 9000, seed = 5) => {
  const t = new TownSim();
  t.found(seed, ['W']);
  t.setOutside(people, 0.8);
  return t;
};
const days = (t: TownSim, n: number) => {
  for (let i = 0; i < n * 10; i++) t.tick(0.1);
};
const planned = (t: TownSim, kind: Ride, stops: number[]): Plan => {
  const p = t.transit.plan(kind, stops);
  if (typeof p === 'string') throw new Error(p);
  return p;
};
/** Free cells far enough from each other for stops of a kind (as many as asked for). */
const free = (t: TownSim, kind: Ride, n: number, far = 9): number[] => {
  const out: number[] = [];
  for (let z = 2; z < TH - 2; z++) for (let x = 2; x < TW - 2; x++) {
    if (out.length < n && !t.transit.stopProblem(kind, cell(x, z)) && out.every((c) => Math.hypot((c % TW) - x, Math.floor(c / TW) - z) > far)) out.push(cell(x, z));
  }
  return out;
};
const STREET = [at(-5, 3), at(0, 3), at(5, 3)];

describe('a line', () => {
  it('opens with the size of the city', () => {
    const t = town(3000);
    expect(t.transit.plan('bus', STREET)).toMatch(/3500 lakosnál/);
    t.setOutside(3600, 0.8);
    expect(typeof t.transit.plan('bus', STREET)).toBe('object');
    expect(t.transit.lock('tram')).not.toBeNull();
    expect(t.opened()).toBe('bus');
    t.openedSeen();
    expect(t.opened()).toBeNull();
  });
  it('of buses: stops on streets, a price, vehicles that come', () => {
    const t = town(), T = t.transit, R = RIDES.bus;
    expect(T.stopProblem('bus', at(0, 6))).toMatch(/utcára/);
    expect(T.plan('bus', [STREET[0], at(-4, 3)])).toMatch(/közel/);
    const p = planned(t, 'bus', STREET);
    expect(p.price).toBe(3 * R.stop + R.car);
    const l = T.open(p);
    T.setCars(l, 99);
    expect(l.cars).toBeLessThanOrEqual(MAX_BUSES);
    T.setCars(l, 2);
    days(t, 30);
    expect(T.runners.filter((v) => v.line === l && v.car)).toHaveLength(2);
    expect(T.upkeep()).toBe(2 * R.upkeep + 3 * R.stopUpkeep);
    // Half of the money comes back; its stops stay.
    expect(Math.abs(T.worth(l) - (2 * R.car) / 2)).toBeLessThanOrEqual(50);
    T.remove(l);
    expect(T.upkeep()).toBe(3 * R.stopUpkeep);
    for (const c of [...T.stopsOf('bus')]) T.unplace('bus', c);
    expect([T.runners.length, T.upkeep(), t.traffic.cars.filter((c) => c.bus).length]).toEqual([0, 0, 0]);
  });
  it('of buses stops running when its street is gone, and goes on when it is back', () => {
    const t = town(), l = t.transit.open(planned(t, 'bus', [STREET[0], STREET[2]]));
    days(t, 5);
    const c = at(1, 3), arms = [at(0, 3), at(2, 3)];
    t.erase(c);
    // (There may be another way round.)
    expect(l.broken).toBe(t.traffic.cells(STREET[0], STREET[2]) === null);
    for (const n of arms) expect(t.link(n, c)).toBe(true);
    days(t, 5);
    expect(l.broken).toBe(false);
  });
  it('of trams keeps its cells for itself; the underground needs only its entrances', () => {
    const t = town(), T = t.transit;
    const [a, b] = free(t, 'tram', 2), p = planned(t, 'tram', [a, b]);
    const l = T.open(p), open = p.way.find((c, i) => i > 1 && !t.arms[c] && t.land[c] === 0)!;
    expect(T.taken(open)).toBe(true);
    expect(p.way.every((c) => t.homeAt(c) === null && t.placeAt(c) === null)).toBe(true);
    const metro = free(t, 'metro', 2, 14), m = planned(t, 'metro', metro);
    expect(m.price).toBeGreaterThan(2 * RIDES.metro.stop + RIDES.metro.car);
    T.open(m);
    days(t, 60);
    expect(T.runners.map((v) => v.line.kind).sort()).toEqual(['metro', 'tram']);
    for (const h of t.homes) expect(T.taken(h.at)).toBe(false);
    T.remove(l);
    expect(T.taken(open)).toBe(false);
  });
});

describe('the pen', () => {
  const pt = (c: number): [number, number] => [c % TW, Math.floor(c / TW)];
  it('draws from stop to stop, goes on at the end of a line, and builds nothing without money', () => {
    const t = town(), T = t.transit, pen = new LinePen(t, 'bus');
    let paid = 0;
    const pay = (p: Plan) => ((paid += p.price), true);
    // Nothing without stops.
    expect(pen.down(...pt(STREET[0]), pay)).toMatch(/nincs megálló/);
    for (const c of STREET) expect(T.place('bus', c)).toBe(true);
    // Clicked, clicked, and held to the third.
    expect(pen.down(...pt(STREET[0]), pay)).toBeNull();
    pen.up(...pt(STREET[0]), pay);
    expect(T.lines).toHaveLength(0);
    expect(pen.down(...pt(STREET[1]), () => false)).toMatch(/pénz/);
    expect(T.lines).toHaveLength(0);
    pen.down(...pt(STREET[1]), pay);
    expect(T.lines[0].stops).toEqual(STREET.slice(0, 2));
    pen.stop();
    pen.down(...pt(STREET[1]), pay);
    pen.up(...pt(STREET[2]), pay);
    expect(T.lines).toHaveLength(1);
    expect(T.lines[0].stops).toEqual(STREET);
    expect(paid).toBe(RIDES.bus.car);
    // (Where it was already.)
    expect(pen.down(...pt(STREET[0]), pay)).toMatch(/már megáll/);
  });
});

describe('a stop', () => {
  it('is put down on its own, stays when its line goes, and is saved', () => {
    const t = town(), T = t.transit;
    expect(T.place('bus', STREET[0])).toBe(true);
    expect(T.placeProblem('bus', STREET[0])).toMatch(/már van/);
    // Taken back at once: all of its price.
    expect(T.unplace('bus', STREET[0])).toBe(RIDES.bus.stop);
    for (const c of STREET) T.place('bus', c);
    const l = T.open(planned(t, 'bus', STREET.slice(0, 2)));
    expect(T.unplace('bus', STREET[0])).toMatch(/vonal/);
    T.remove(l);
    expect(T.stopsOf('bus').size).toBe(3);
    expect(T.unplace('bus', STREET[0])).toBe(RIDES.bus.stop / 2);
    const u = town();
    u.importState(t.exportState());
    expect([...u.transit.stopsOf('bus')]).toEqual(STREET.slice(1));
  });
  it('of a tram is free ground nobody else builds on, and the track goes straight through it', () => {
    const t = town(), T = t.transit, stops = free(t, 'tram', 12, 6).filter((c) => T.place('tram', c, T.bestAxis(c)));
    expect(stops.length).toBeGreaterThan(5);
    expect(T.taken(stops[0])).toBe(true);
    let laid = 0;
    for (const a of stops) for (const b of stops) {
      const p = a === b ? '' : T.plan('tram', [a, b]);
      if (typeof p === 'string') continue;
      laid++;
      expect(p.price).toBe(p.way.reduce((s, c) => s + RIDES.tram.cell + (t.land[c] === Land.Water ? 1500 : 0), RIDES.tram.car));
      expect(t.dirOf(p.way[0], p.way[1]) % 4).toBe(T.stopAt('tram', a)!.axis);
      expect(t.dirOf(p.way[p.way.length - 2], b) % 4).toBe(T.stopAt('tram', b)!.axis);
    }
    expect(laid).toBeGreaterThan(20);
  });
  it('of an old save comes from its lines', () => {
    const t = town();
    t.transit.open(planned(t, 'bus', STREET));
    const old = t.exportState()!;
    delete old.transit!.stops;
    const u = town();
    u.importState(old);
    expect([...u.transit.stopsOf('bus')].sort()).toEqual([...STREET].sort());
  });
});

describe('the vehicles of a line', () => {
  it.each(['bus', 'tram'] as const)('of a %s line spread out again after they were held up together', (kind) => {
    const t = town(), T = t.transit;
    const l = T.open(planned(t, kind, kind === 'bus' ? STREET : free(t, 'tram', 3)));
    T.setCars(l, 3);
    days(t, 60);
    const mine = () => T.runners.filter((v) => v.line === l);
    // The smallest gap, against an even one.
    const least = () => Math.min(...mine().map((v) => T.gaps(v)![0])) / ((2 * l.times.reduce((a, x) => a + x, 0)) / 3);
    expect(mine()).toHaveLength(3);
    // One stands (its doors are stuck) until the others have come up behind it.
    const stuck = mine().find((v) => v.dwell > 0) ?? mine()[0];
    let worst = 1;
    for (let i = 0; i < 400; i++) {
      stuck.dwell = Math.max(stuck.dwell, 1);
      t.tick(0.1);
      worst = Math.min(worst, least());
    }
    expect(worst).toBeLessThan(0.4);
    days(t, 120);
    let sum = 0;
    for (let i = 0; i < 40; i++) {
      days(t, 1);
      sum += least() / 40;
      for (const v of mine()) expect(v.hold).toBeLessThan(HOLD_MAX + 0.2);
    }
    expect(sum).toBeGreaterThan(0.65);
  });
});

describe('the people', () => {
  it('go by line where it is quicker: tickets, fewer cars, and nobody is lost', () => {
    const t = town(6000, 3), m = new Mayor(t, true);
    m.purse = 60_000;
    let most = 0, money = 0;
    for (let d = 0; d < 200; d++) {
      if (d % 4 === 0) m.work();
      days(t, 1);
      const T = t.transit;
      most = Math.max(most, T.riders.length);
      money += t.takePay();
      for (const v of T.runners) expect(v.riders.length * PARTY).toBeLessThanOrEqual(RIDES[v.line.kind].seats);
      // Those on their way are what their places count on.
      expect(t.places.reduce((a, p) => a + p.riding, 0)).toBe(T.riders.filter((r) => !r.back).length);
    }
    expect(t.transit.lines.length).toBeGreaterThan(0);
    expect(most).toBeGreaterThan(15);
    expect(money).toBeGreaterThan(0);
  });
  it('are saved with their lines', () => {
    const t = town(), T = t.transit;
    T.setCars(T.open(planned(t, 'bus', STREET)), 3);
    T.open(planned(t, 'tram', free(t, 'tram', 2)));
    const u = new TownSim();
    u.importState(JSON.parse(JSON.stringify(t.exportState())));
    expect(u.exportState()).toEqual(t.exportState());
    expect(u.transit.lines.map((l) => [l.kind, l.stops, l.cars])).toEqual(T.lines.map((l) => [l.kind, l.stops, l.cars]));
    u.setOutside(9000, 0.8);
    days(u, 40);
    expect(u.transit.runners.length).toBeGreaterThan(2);
  });
});

describe('a big city', () => {
  it('asks for less more once it is halfway', () => {
    const map = new TerrainStore({ seed: 5 }).getMap(), needs = (people: number) => {
      const c = new CityDevelopment(map);
      c.importState({ ...c.exportState(), level: 2, people }, map);
      return [c.demandOf('goods'), c.powerDemand()];
    };
    const [half, goal] = [needs(5000), needs(CITY_LEVELS.at(-1)!.people)];
    for (const i of [0, 1]) {
      expect(goal[i]).toBeGreaterThan(half[i]);
      expect(goal[i]).toBeLessThan(half[i] * 1.6);
    }
  });
});

describe('a bus stop', () => {
  it('goes on a straight street only; one that is there already stays', () => {
    const t = town(), T = t.transit, spot = cell(4, 4), c = (x: number, z: number) => spot + (cell(x, z) - cell(0, 0));
    // An L of five cells on free grass.
    const legs = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]].map(([x, z]) => c(x, z));
    for (const at of legs) t.land[at] = Land.Grass;
    for (let i = 1; i < legs.length; i++) expect(t.link(legs[i - 1], legs[i])).toBe(true);
    expect(T.stopProblem('bus', legs[1])).toBeNull();
    expect(T.stopProblem('bus', legs[2])).toMatch(/egyenes/);
    expect(T.stopProblem('bus', legs[0])).toMatch(/egyenes/);
    expect(T.place('bus', legs[1])).toBe(true);
    t.erase(legs[0]);
    expect(T.stopAt('bus', legs[1])).not.toBeNull();
    expect(T.stopProblem('bus', legs[1])).toBeNull();
  });
});
