/** Planned towns (the trial city, and towns saved while all of them were planned): districts, planning in the holiday, homes along the streets, avenues. */
import { describe, expect, it } from 'vitest';
import { CITY_LEVELS, CityDevelopment, GameState, HOLIDAY_DAYS, TerrainStore, type Item } from '../src/sim';
import { AVENUE_MIN, GOODS, Land, TH, TW, TownSim, cell, cellX, cellZ } from '../src/sim/town';
import { Mayor } from './helpers/mayor';

/** A planned town at a level, its older districts lived in for a while. */
function town(level = 1, seed = 5): { t: TownSim; m: Mayor } {
  const t = new TownSim(), m = new Mayor(t);
  t.setOutside(CITY_LEVELS[1].people, 1);
  t.found(seed, ['W'], CITY_LEVELS[1].people, true);
  t.rest();
  for (let l = 2; l <= level; l++) {
    expect(m.prepare()).toBe(true);
    t.wake();
    days(t, 30);
    t.setOutside(CITY_LEVELS[l].people, 1);
    t.rest();
    t.openDistrict(l);
  }
  return { t, m };
}
const days = (t: TownSim, n: number) => {
  for (let i = 0; i < n * 10; i++) t.tick(0.1);
};
/** Free places for the middle of an avenue in the newest district. */
function avenueSpot(t: TownSim, n = 9): [number, number] {
  for (let z = 1; z < TH - 1; z++) for (let x = 1; x < TW - n; x++) {
    const a = cell(x, z), b = cell(x + n, z);
    if (t.zone[a] === t.districts && t.zone[b] === t.districts && !t.avenueProblem(a, b)) return [a, b];
  }
  throw new Error('no room');
}

describe('tervezés az ünnep alatt', () => {
  it('az óváros kész, csak az irodaházhoz kell utat vezetni; ünnep alatt ház nem épül', () => {
    const { t, m } = town(), homes = t.homes.length;
    expect(t.plan()).toMatchObject({ ok: false, sites: [{ joined: false }] });
    days(t, 40);
    expect(t.homes.length).toBe(homes);
    expect(m.prepare()).toBe(true);
    t.wake();
    expect(t.plan()).toBeNull();
    expect(t.places.some((p) => p.site)).toBe(false);
  });
  it('szintenként egy új, üres rész nyílik, zászlókkal; a többi zárva van', () => {
    const { t } = town(2), open = [...t.zone.keys()].filter((c) => t.zone[c] === 2), shut = [...t.zone.keys()].filter((c) => t.zone[c] > 2);
    expect(t.homes.some((h) => t.zone[h.at] === 2)).toBe(false);
    expect(t.plan()!.sites.map((s) => s.place.kind).sort()).toEqual(['market', 'works']);
    expect(open.some((c) => t.closed(c))).toBe(false);
    expect(shut.every((c) => t.closed(c))).toBe(true);
    const c = shut.find((n) => t.land[n] === Land.Grass && t.to(n, 0) >= 0 && !t.arms[n])!;
    expect(t.linkProblem(c, t.to(c, 0))).toMatch(/még nem nyílt meg/);
    expect(t.transit.stopProblem('tram', c)).toMatch(/még nem nyílt meg/);
  });
  it('a házak az új rész utcái mellé épülnek, magától bekötve, és mind befejeződik', () => {
    const { t, m } = town(2), old = new Set(t.homes.map((h) => h.id));
    expect(m.prepare()).toBe(true);
    const plots = new Set(t.plots(2));
    t.wake();
    days(t, 60);
    const fresh = t.homes.filter((h) => !old.has(h.id));
    expect(fresh.length).toBeGreaterThanOrEqual(12);
    expect(fresh.every((h) => plots.has(h.at))).toBe(true);
    expect(t.report()).toMatchObject({ behind: 0, cut: 0, cutPlaces: 0 });
  });
  it('a ház, amelyiknek elbontják az utcáját, magától a következőhöz csatlakozik', () => {
    const { t } = town(), h = t.homes.find((q) => [0, 2, 4, 6].some((d) => t.isRoad(t.to(q.at, d))))!, road = [0, 2, 4, 6].map((d) => t.to(h.at, d)).find((c) => t.isRoad(c))!;
    t.erase(h.at);
    expect(t.arms[h.at]).toBeGreaterThan(0);
    t.erase(road);
    t.link(t.to(road, 4), road);
    expect(t.homes.filter((q) => !t.arms[q.at]).every((q) => [0, 2, 4, 6].every((d) => !t.isRoad(t.to(q.at, d)) || t.linkProblem(q.at, t.to(q.at, d))))).toBe(true);
  });
  it.each([1, 2, 3])('mind az öt rész megtervezhető (%i. próbaváros)', (seed) => {
    const { t, m } = town(5, seed * 41);
    expect(m.prepare()).toBe(true);
    // Beyond the river, too: somewhere there is a bridge.
    expect(t.there.bridge).toBeGreaterThan(0);
  });
  it('a mentés megőrzi; a régi szabályú város úgy megy tovább, ahogy volt', () => {
    const { t, m } = town(2);
    m.prepare();
    const [a, b] = avenueSpot(t, AVENUE_MIN);
    t.avenue(a, b);
    const again = new TownSim(), save = JSON.parse(JSON.stringify(t.exportState()));
    again.importState(save);
    again.setOutside(CITY_LEVELS[2].people, 1);
    expect(again.exportState()).toEqual(t.exportState());
    expect(again.plan()).toMatchObject({ ok: true, need: t.plan()!.need, plots: t.plan()!.plots });
    const old = new TownSim();
    old.found(5, ['W']);
    old.rest();
    old.openDistrict(3);
    expect([old.plan(), old.districts, old.closed(0)]).toEqual([null, 0, false]);
  });
});

describe('az ünnep vége', () => {
  it('a rendes játékban nincs tervezés: a házak maguktól jönnek, az ünnep magától is véget ér', () => {
    const city = new CityDevelopment(new TerrainStore({ seed: 5 }).getMap());
    city.setSides(['N']);
    for (const [it, n] of Object.entries(CITY_LEVELS[1].need)) city.deliver(it as Item, n);
    expect(city.rise()).toBe(true);
    const day = (i: number) => city.advance(1, Date.UTC(1970, 0, 1) + i * 864e5);
    day(1);
    expect([city.town.districts, city.town.mixed, city.town.plan(), city.town.places.some((p) => p.site)]).toEqual([0, false, null, false]);
    expect(city.town.homes.length).toBe(12);
    expect(city.town.report()).toMatchObject({ cut: 0, cutPlaces: 0 });
    for (let i = 2; i <= HOLIDAY_DAYS; i++) day(i);
    expect(city.getSnapshot().holiday).toBeNull();
    days(city.town, 60);
    expect(city.town.homes.length).toBeGreaterThan(12);
  });
  it('a már tervezve elkezdett város úgy megy tovább: nem jár le magától, és csak kész tervvel lehet elindítani', () => {
    const map = new TerrainStore({ seed: 5 }).getMap(), begun = new CityDevelopment(map), city = new CityDevelopment(map);
    begun.setSides(['N']);
    for (const [it, n] of Object.entries(CITY_LEVELS[1].need)) begun.deliver(it as Item, n);
    expect(begun.rise()).toBe(true);
    const plan = new TownSim();
    plan.found(5, ['N'], CITY_LEVELS[1].people, true);
    plan.rest();
    city.importState(JSON.parse(JSON.stringify({ ...begun.exportState(), town: plan.exportState() })), map);
    city.setSides(['N']);
    for (let i = 1; i <= HOLIDAY_DAYS + 40; i++) city.advance(1, Date.UTC(1970, 0, 1) + i * 864e5);
    expect(city.getSnapshot()).toMatchObject({ holiday: 0, level: 1 });
    // What is brought is still paid for in full.
    expect(city.deliver('goods', 20)).toBe(20);
    expect(city.startLife()).toBe(false);
    expect(new Mayor(city.town).prepare()).toBe(true);
    expect(city.startLife()).toBe(true);
    expect(city.getSnapshot().holiday).toBeNull();
  });
});

describe('próbaváros', () => {
  it('gombnyomásra lép a következő szintre, a tervezés megmarad, és a végére ér', () => {
    const city = new CityDevelopment(new TerrainStore({ seed: 5 }).getMap()), m = new Mayor(city.town);
    city.startTrial(new TerrainStore({ seed: 6 }).getMap());
    for (let level = 1; level <= 5; level++) {
      expect(city.getSnapshot()).toMatchObject({ level, population: CITY_LEVELS[level].people, ready: false });
      expect(city.rise()).toBe(false);
      expect(m.prepare()).toBe(true);
      expect(city.startLife()).toBe(true);
      // Nothing is brought, no plant runs, and still it only asks whether people get about.
      city.advance(1, Date.UTC(1900, 0, level));
      expect(city.getSnapshot()).toMatchObject({ ready: level < 5, lit: true });
      if (level < 5) expect(city.getSnapshot().next!.checks.map((c) => c.id)).toEqual(['trips']);
      expect(city.rise()).toBe(level < 5);
    }
  });
  it('a pénz nem fogy el, és a mentésbe is szám kerül', () => {
    const g = new GameState(100);
    g.setEndless();
    expect(g.spend(5e6)).toBe(true);
    g.closeMonth({ upkeep: 1e5, running: 0, lineCost: {} });
    expect([g.getMoney(), g.canAfford(1e12), g.isBankrupt()]).toEqual([Infinity, true, false]);
    expect(JSON.parse(JSON.stringify(g.exportState())).money).toBe(1e9);
  });
});

describe('sugárút', () => {
  it('két út, köztük szabad sáv; az ára visszajön', () => {
    const { t } = town(2), [a, b] = avenueSpot(t);
    let paid = 0;
    t.till = { has: () => 1e6, take: (n) => (paid += n) };
    const cost = t.avenueCost(a, b), { middle, sides } = t.avenueCells(a, b);
    expect(t.avenue(a, b)).toBe(true);
    expect(paid).toBe(cost);
    expect(cost).toBe(10 * GOODS.avenue.price + (20 + 2) * GOODS.road.price);
    expect(sides.flat().every((c) => t.isRoad(c))).toBe(true);
    // Only its two ends are joined across, and no home goes up in the middle.
    expect(middle.map((c) => t.arms[c] > 0)).toEqual(middle.map((_, i) => i === 0 || i === 9));
    expect(t.plots().some((c) => t.greens.has(c))).toBe(false);
    for (const c of [...sides.flat(), ...middle]) t.erase(c);
    for (const c of middle) t.erase(c);
    expect([paid, t.greens.size]).toEqual([0, 0]);
  });
  it('utca csak keresztben mehet át rajta, a villamos végig egyenesen fut benne', () => {
    const { t } = town(2), [a, b] = avenueSpot(t, 14), { middle } = t.avenueCells(a, b);
    t.avenue(a, b);
    const c = middle[6], [up, down] = [t.to(c, 6), t.to(c, 2)];
    expect(t.linkProblem(c, middle[7])).toMatch(/csak keresztben/);
    expect(t.linkProblem(c, t.to(c, 1))).toMatch(/csak keresztben/);
    expect(t.link(up, c) && t.link(c, down)).toBe(true);
    t.setOutside(6000, 1);
    expect(t.transit.bestAxis(middle[2])).toBe(0);
    const p = t.transit.plan('tram', [middle[1], middle[10]]);
    expect(typeof p === 'string' ? p : new Set(p.way.map(cellZ))).toEqual(new Set([cellZ(a)]));
    expect(typeof p !== 'string' && p.way.map(cellX)).toEqual(middle.slice(1, 11).map(cellX));
  });
  it('a 2. szint előtt nincs, folyón és épületen nem megy át', () => {
    const t = new TownSim();
    t.found(5, ['W'], 1500);
    t.people = 1500;
    expect(t.avenueProblem(cell(2, 25), cell(12, 25))).toMatch(/lakosnál nyílik meg/);
    t.people = 4000;
    expect(t.avenueProblem(cell(24, 25), cell(40, 25))).toMatch(/folyón/);
    expect(t.avenueProblem(cell(13, 13), cell(24, 13))).toMatch(/útban/);
    expect(t.avenueProblem(cell(2, 25), cell(3, 25))).toMatch(/legalább/);
  });
});
