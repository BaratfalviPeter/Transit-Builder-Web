/** Mixed towns (the trial city): no colours, three kinds of people, districts with a nature, bus lanes, homes pulled down. */
import { describe, expect, it } from 'vitest';
import { CITY_LEVELS, CityDevelopment, TerrainStore } from '../src/sim';
import { HALL, RAZE_FINE, TH, TW, TownSim, cell } from '../src/sim/town';
import { NATURES, WHO_KINDS, boards, naturesOf, wants } from '../src/sim/townPeople';
import { tripsOf } from '../src/sim/townTrips';
import { Mayor } from './helpers/mayor';

const days = (t: TownSim, n: number) => {
  for (let i = 0; i < n * 10; i++) t.tick(0.1);
};
function town(level = 1, seed = 41, avenues = false): { t: TownSim; m: Mayor } {
  const t = new TownSim(), m = new Mayor(t);
  t.setOutside(CITY_LEVELS[1].people, 1);
  t.found(seed, ['N'], CITY_LEVELS[1].people, true, true);
  t.rest();
  for (let l = 1; ; l++) {
    expect(m.prepare(avenues)).toBe(true);
    if (l === level) return { t, m };
    t.wake();
    days(t, 30);
    t.setOutside(CITY_LEVELS[l + 1].people, 1);
    t.openDistrict(l + 1);
    t.rest();
  }
}

describe('nulláról', () => {
  it('csak a városháza és az épületek állnak; a kapu és minden épület utat kér', () => {
    const t = new TownSim();
    t.setOutside(1500, 1);
    t.found(5, ['N'], 1500, true, true);
    t.rest();
    expect([t.homes.length, t.arms.filter(Boolean).length, t.places.length, t.gates.length]).toEqual([0, 0, 2, 1]);
    expect(t.plan()).toMatchObject({ plots: 0, gate: false, ok: false });
    expect(t.plan()!.sites.map((s) => s.joined)).toEqual([false, false]);
    expect(new Mayor(t).prepare()).toBe(true);
    expect(t.plan()).toMatchObject({ gate: true, ok: true });
    t.wake();
    days(t, 60);
    expect(t.homes.length).toBeGreaterThan(8);
    expect(t.homes.every((h) => h.kind === null && t.arms[h.at])).toBe(true);
    expect(t.flow).toBeGreaterThan(0.8);
  });
  it('csak a próbaváros ilyen', () => {
    const map = new TerrainStore({ seed: 6 }).getMap(), c = new CityDevelopment(map);
    c.startTrial(map);
    expect([c.town.mixed, c.town.homes.length]).toEqual([true, 0]);
    const t = new TownSim();
    t.found(6, ['N'], 1500, true);
    expect([t.mixed, t.homes.length > 0, t.homes.every((h) => h.kind !== null)]).toEqual([false, true, true]);
  });
});

describe('emberek', () => {
  it('közelebbre többen, de mindenfajta helyre mennek', () => {
    const w = wants(0, 0, [{ kind: 'market', size: 1, at: [3, 0] }, { kind: 'market', size: 1, at: [20, 0] }, { kind: 'works', size: 1, at: [30, 0] }]);
    expect(w.reduce((a, n) => a + n, 0)).toBeCloseTo(1);
    expect(w[0]).toBeGreaterThan(w[1] * 5);
    expect(w[2]).toBeGreaterThan(0.3);
  });
  it('a három fajta másképp dönt', () => {
    expect(boards('none', -60)).toBe(1);
    for (const won of [-10, 0, 10]) expect(boards('thrifty', won)).toBeGreaterThan(boards('easy', won));
    expect(boards('easy', -10)).toBeLessThan(0.05);
    expect(boards('thrifty', 0)).toBeGreaterThan(0.8);
    for (const n of Object.values(NATURES)) expect(WHO_KINDS.reduce((a, k) => a + n.who[k], 0)).toBe(100);
  });
  it('a jellegeket a játék adja: mindegyik egyszer, a gyárnegyed az elsők közt', () => {
    const seen = new Set<string>();
    for (let s = 1; s < 60; s++) {
      const n = naturesOf(s);
      expect(new Set(n.slice(1)).size).toBe(5);
      expect([2, 3]).toContain(n.indexOf('works'));
      expect(naturesOf(s)).toEqual(n);
      seen.add(n.join());
    }
    expect(seen.size).toBeGreaterThan(6);
  });
});

describe('városrészek', () => {
  it('oda nyílnak a jelleg szerinti helyek; látszik, ki hova menne', () => {
    const { t } = town(3), site = t.natureOf(3)!.sites;
    expect(t.places.filter((p) => t.zone[p.at] === 3).map((p) => p.kind)).toEqual([...site]);
    const d = t.demand();
    expect(d.length).toBeGreaterThan(3);
    expect(d.some((f) => f.a !== f.b && f.n > 3)).toBe(true);
    for (let i = 1; i < d.length; i++) expect(d[i].n).toBeLessThanOrEqual(d[i - 1].n);
    t.wake();
    days(t, 90);
    expect(t.demand().some((f) => f.byCar !== null)).toBe(true);
    const h = t.homes[0], over = t.waysOver(h.at)!;
    expect(over).toMatchObject({ kind: null, home: true });
    expect(over.to!.reduce((a, k) => a + k.share, 0)).toBeCloseTo(1);
    expect(over.ways.every((w) => w[w.length - 1] === h.at)).toBe(true);
    expect(tripsOf(t).rows.every((r) => r.homes > 0 && !r.why.some((w) => /(piros|kék|sárga|zöld|lila) ház/i.test(w)))).toBe(true);
  });
  it('mentés után ugyanaz a város megy tovább', () => {
    const { t } = town(2), u = new TownSim();
    t.wake();
    days(t, 20);
    t.raze(t.homes[0].at);
    u.importState(JSON.parse(JSON.stringify(t.exportState())));
    expect([u.mixed, u.homes.length, u.titleOf(2)]).toEqual([true, t.homes.length, t.titleOf(2)]);
    expect(u.away).toBeCloseTo(t.away);
    u.setOutside(CITY_LEVELS[2].people, 1);
    days(u, 30);
    expect(u.flow).toBeGreaterThan(0.5);
  });
});

describe('házbontás', () => {
  it('büntetés, a lakók elmennek, a szint megvár, aztán új ház épül nekik', () => {
    const map = new TerrainStore({ seed: 6 }).getMap(), c = new CityDevelopment(map), t = c.town, m = new Mayor(t);
    c.startTrial(map);
    m.prepare();
    expect(c.startLife()).toBe(true);
    days(t, 60);
    let paid = 0;
    t.till = { has: () => 1e6, take: (n) => void (paid += n) };
    const h = t.homes.reduce((a, b) => (b.level > a.level ? b : a)), n = t.homes.length, date = (d: number) => c.advance(1, Date.UTC(1900, 0, d));
    expect(t.raze(HALL[0] + HALL[1] * TW)).toBe(false);
    expect(t.raze(h.at)).toBe(true);
    expect([paid, t.homes.length]).toEqual([RAZE_FINE * h.level, n - 1]);
    expect(t.traffic.cars.some((q) => q.home === h)).toBe(false);
    date(1);
    expect(c.getSnapshot().population).toBe(1500 - 125 * h.level);
    expect(c.rise()).toBe(false);
    days(t, 10 * h.level + 25);
    date(2);
    expect([t.away, c.getSnapshot().population]).toEqual([0, 1500]);
    expect(t.homes.reduce((a, q) => a + q.level, 0)).toBeGreaterThanOrEqual(16);
    expect(c.rise()).toBe(true);
  });
  it('pénz nélkül, és a rendes játékban nem lehet', () => {
    const { t } = town();
    t.wake();
    days(t, 10);
    t.till = { has: () => 10, take: () => {} };
    expect(t.raze(t.homes[0].at)).toBe(false);
    const old = new TownSim();
    old.found(6, ['N'], 1500, true);
    expect(old.razeProblem(old.homes[0].at)).toBe('Itt nincs ház');
  });
});

describe('buszsáv', () => {
  /** An avenue in the newest district, joined to the town; its middle. */
  const lane = () => {
    const { t, m } = town(3, 41, true), c = [...t.greens.keys()].find((g) => !t.arms[g])!;
    return { t, m, c };
  };
  it('csak sugárúton lehet, csak busz megy rajta, és visszakerülnek a fák', () => {
    const { t, c } = lane(), s = t.strip(c), first = s[0], last = s[s.length - 1];
    expect(t.lane(cell(TW - 1, TH - 1))).toBe(false);
    const by = t.traffic.cells(first, last)!, cost = t.value;
    expect(t.lane(c)).toBe(true);
    expect(t.value).toBeGreaterThan(cost);
    expect(t.traffic.cells(first, last)).toEqual(by);
    expect(t.traffic.cells(first, last, true)).toEqual(s);
    // The street across it stays when it goes.
    const arms = [...t.arms];
    t.erase(c);
    expect([t.hasLane(c), t.value]).toEqual([false, cost]);
    expect(t.traffic.cells(first, last)).toEqual(by);
    t.lane(c);
    expect([...t.arms]).toEqual(arms);
  });
  it('a busz végigmegy rajta, autó soha', () => {
    const { t, c } = lane(), T = t.transit, s = t.strip(c);
    t.lane(c);
    const spots = s.filter((q) => !T.stopProblem('bus', q)), plan = T.plan('bus', [spots[0], spots[spots.length - 1]]);
    expect(typeof plan).not.toBe('string');
    if (typeof plan === 'string') return;
    T.open(plan);
    t.wake();
    let bus = 0, car = 0;
    const on = (n: number, from: number) => n >= 0 && from >= 0 && t.busOnly(from, n);
    for (let i = 0; i < 900; i++) {
      t.tick(0.1);
      for (const q of t.traffic.cars) {
        const w = q.way[q.i];
        if (q.slot < 0 && on(w.n, w.from)) q.bus ? bus++ : car++;
      }
    }
    expect(bus).toBeGreaterThan(100);
    expect(car).toBe(0);
  });
});
