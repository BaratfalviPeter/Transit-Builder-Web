/** The city's levels: founding it, what the next one asks for, the holiday, and older saves. */
import { describe, expect, it } from 'vitest';
import { ARRIVE_MIN, CITY_LEVELS, CityDevelopment, HOLIDAY_DAYS, migrate, POWER_MIN, STEADY_DAYS, TerrainStore, TOP_LEVEL, WAKE_DAYS, type CitySave, type Item, type SaveData } from '../src/sim';

const map = new TerrainStore({ seed: 5 }).getMap();
/** A city of `level` by itself (nobody runs its inside), and its days. */
class Life {
  readonly city = new CityDevelopment(map);
  private d = 0;
  constructor(level = 0, patch: Partial<CitySave> = {}) {
    this.city.importState({ ...this.city.exportState(), level, people: CITY_LEVELS[level].people, ...patch }, map);
  }
  get now() {
    return this.city.getSnapshot();
  }
  /** Days with `share` of what the next level needs, and `power` of what the city asks for. */
  days(n: number, share = 1.15, power = 1): this {
    const need = CITY_LEVELS[Math.min(TOP_LEVEL, this.now.level + 1)].need;
    for (let i = 0; i < n; i++) {
      if (this.now.level) for (const [it, k] of Object.entries(need)) this.city.deliver(it as Item, (k * share) / 30);
      this.city.setPower(this.city.powerDemand(true) * power);
      this.city.advance(1, Date.UTC(1970, 0, 1) + ++this.d * 864e5);
    }
    return this;
  }
}

describe('városalapítás', () => {
  it('üres telekről indul: nem lakik ott senki, nem kér áramot, és magától nem történik semmi', () => {
    const l = new Life().days(200);
    expect(l.now).toMatchObject({ level: 0, population: 0, built: 0, ready: false, next: null, holiday: null, lit: false });
    expect(l.city.powerDemand()).toBe(0);
  });
  it('deszkából és áruból épül fel, a szállítmányt kifizeti, és csak gombnyomásra lesz város', () => {
    const l = new Life(), { plank, goods } = CITY_LEVELS[1].need;
    expect(l.city.deliver('plank', plank! / 2)).toBeGreaterThan(0);
    expect(l.now.site!.done).toBeCloseTo(0.25);
    l.city.deliver('plank', plank!);
    // Plenty of one doesn't make up for the other.
    expect(l.now.site!.done).toBeCloseTo(0.5);
    expect(l.now.ready).toBe(false);
    expect(l.city.rise()).toBe(false);
    l.city.deliver('goods', goods!);
    expect(l.now).toMatchObject({ level: 0, ready: true });
    expect(l.city.rise()).toBe(true);
    expect(l.now).toMatchObject({ level: 1, population: 1500, site: null, holiday: HOLIDAY_DAYS, ready: false });
    // Its inside opens at once, if somebody runs it.
    expect(l.city.town.founded).toBe(false);
    l.city.setSides(['N']);
    l.days(1);
    expect(l.city.town.founded).toBe(true);
    expect(l.city.town.resting || l.now.holiday !== null).toBe(true);
  });
});

describe('szintlépés', () => {
  it('mindennek egyszerre kell meglennie egy hónapig; ami elmarad, attól a napok lassan visszacsúsznak', () => {
    const l = new Life(1).days(80);
    expect(l.now.next!.checks.every((c) => c.ok)).toBe(true);
    expect(l.now).toMatchObject({ ready: true, level: 1, population: 1500 });
    // (Once it is ready, it stays so: the player may wait.)
    expect(l.days(60, 0, 0).now.ready).toBe(true);

    const m = new Life(1, { steady: 20 }).days(10, 1.15, 0.5);
    expect(m.now.next!.days).toBeCloseTo(15);
    expect(m.now.next!.checks.find((c) => c.id === 'power')).toMatchObject({ need: POWER_MIN, ok: false });
    expect(new Life(1).days(150, 0.7).now.ready).toBe(false);
  });
  it('a 2. szinttől végig számít, hogy a bent élők 80%-a odaérjen', () => {
    for (let level = 1; level < TOP_LEVEL; level++) {
      const l = new Life(level);
      l.city.setSides(['N']);
      l.days(1);
      let flow: number | null = null;
      l.city.town.arriving = () => flow;
      l.days(80);
      expect(l.now.next!.checks.at(-1)).toMatchObject({ id: 'trips', need: 0.8, ok: false });
      flow = 0.79;
      expect(l.days(40).now.ready).toBe(false);
      flow = ARRIVE_MIN;
      expect(l.days(STEADY_DAYS).now.ready).toBe(true);
      // Homes without a road: whoever does go out arrives, and still it isn't enough.
      const t = l.city.town, report = t.report.bind(t);
      t.report = () => ({ ...report(), state: 'cut' });
      l.days(1);
      expect(l.now.next!.checks.at(-1)!.ok).toBe(false);
    }
  });
  it('a szintek ára, lakói és igényei nőnek; másik megye áruja egyikhez sem kell', () => {
    for (let i = 2; i <= TOP_LEVEL; i++) {
      const [a, b] = [CITY_LEVELS[i - 1], CITY_LEVELS[i]];
      expect(b.people).toBeGreaterThan(a.people);
      expect(b.price).toBeGreaterThan(a.price);
      if (i > 2) for (const [it, n] of Object.entries(a.need)) expect(b.need[it as Item]).toBeGreaterThan(n);
      expect(Object.keys(b.need).every((it) => ['goods', 'plank', 'fuel'].includes(it))).toBe(true);
    }
    const l = new Life(TOP_LEVEL).days(80);
    expect(l.now).toMatchObject({ next: null, ready: false, population: 10_000 });
    expect(l.city.rise()).toBe(false);
  });
});

describe('ünnep', () => {
  const feast = () => {
    const l = new Life(1).days(80);
    expect(l.city.rise()).toBe(true);
    return l;
  };
  it('a város nem kér semmit, a szállítmányt rögtön kifizeti, a mérés utána folytatódik', () => {
    const l = feast();
    expect(l.now).toMatchObject({ level: 2, population: 3500, holiday: HOLIDAY_DAYS });
    const { rate } = l.now;
    l.days(20, 0);
    expect(l.city.powerDemand(true)).toBe(0);
    expect(l.now.rate).toEqual(rate);
    expect(l.now.next!.days).toBe(0);
    // In full, up to what it takes in the whole holiday.
    expect(l.city.deliver('goods', 20)).toBe(20);
    expect(l.city.deliver('goods', 10_000)).toBeLessThan(5000);
    l.city.startLife();
    // Life comes back little by little.
    const all = l.city.powerDemand();
    expect(l.city.powerDemand(true)).toBeCloseTo(all / WAKE_DAYS);
    l.days(WAKE_DAYS);
    expect(l.city.powerDemand(true)).toBeCloseTo(l.city.powerDemand());
  });
  it('magától is véget ér, és mentve is megmarad', () => {
    const l = feast().days(10, 0);
    const again = new CityDevelopment(map);
    again.importState({ ...JSON.parse(JSON.stringify(l.city.exportState())), due: [[3, 500]] }, map);
    expect(again.getSnapshot()).toMatchObject({ level: 2, holiday: HOLIDAY_DAYS - 10 });
    // (An older save put the money aside: it comes at once now.)
    expect(again.takeDue()).toEqual([[3, 500]]);
    expect(again.takeDue()).toEqual([]);
    expect(l.days(HOLIDAY_DAYS - 11, 0).now.holiday).toBe(1);
    expect(l.days(1, 0).now.holiday).toBeNull();
  });
});

describe('szintek előtti mentés', () => {
  const old = (people: number, guide?: object, game: object = { goalAt: null, halfAt: 5 }) =>
    migrate({ version: 1, savedAt: 0, map: { cells: [[0]] }, game, guide, city: { seed: 5, buildings: Array.from({ length: people / 200 }, (_, i) => ({ x: i, z: 0, level: 5 })), month: 3, powerSat: 0.9 } } as unknown as SaveData)!;
  it('megtartja a lakóit, és azt a szintet kapja, amire elég', () => {
    for (const [people, level] of [[6600, 3], [3600, 2], [2000, 1], [10_400, 5]]) expect(old(people).city).toMatchObject({ people, level, holiday: null, lit: true });
    const c = new CityDevelopment(map);
    c.importState(old(6600).city, map);
    expect(c.getSnapshot().next!.level).toBe(4);
  });
  it('aki még az első fejezetekben járt, az alapítja majd meg; a hozott anyag megvan', () => {
    const s = old(1600, { chapter: 1, got: { plank: 40 } });
    expect(s.city).toMatchObject({ level: 0, people: 0, homes: 0, site: { plank: 40 } });
    expect(old(1600, { chapter: 2, got: {} }).guide!.chapter).toBe(3);
  });
});
