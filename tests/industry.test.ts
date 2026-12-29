import { describe, expect, it } from 'vitest';
import { CellType, CityDevelopment, GameState, MAX_LOAN, TerrainStore, usualMonth } from '../src/sim';
import { Pace } from '../src/sim/pace';
import { ProductionSim } from '../src/sim/production';
import { flatWorld, stop } from './helpers/world';

const DAY = 864e5;
const run = (prod: ProductionSim, store: TerrainStore, seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) prod.tick(0.1, store.getMap());
};

describe('termelés', () => {
  const world = (type: CellType) => {
    const store = flatWorld(60, [{ at: [20, 20], type }]);
    const prod = new ProductionSim();
    if (type === CellType.LumberMill) prod.mill(store.getMap(), [20, 20]).settle(15, true);
    return { store, prod, s: stop(store, [20, 20], 'S', 'truck') };
  };

  it('a kiépített fatelep termel, de teli megállónál megáll (100)', () => {
    const { store, prod, s } = world(CellType.LumberMill);
    run(prod, store, 20);
    expect(prod.stationStock(s.id).plank).toBeCloseTo(12, -0.5);
    run(prod, store, 400);
    expect(prod.stationTotal(s.id)).toBe(100);
  });

  it('a gyár alapanyag nélkül nem termel, és 2 deszkából 3 árut ad', () => {
    const { store, prod, s } = world(CellType.Factory);
    prod.floor([20, 20]).settle(16);
    run(prod, store, 60);
    expect(prod.stationTotal(s.id)).toBe(0);
    expect(prod.deliver(s.id, 'plank', 30)).toBe(30);
    run(prod, store, 100);
    expect(prod.stationStock(s.id).goods).toBe(45);
    expect(prod.inboundStock(s.id).plank).toBe(0);
  });

  it('megállt idővel nem történik semmi', () => {
    const { store, prod, s } = world(CellType.LumberMill);
    for (let i = 0; i < 1000; i++) prod.tick(0, store.getMap());
    expect(prod.stationTotal(s.id)).toBe(0);
  });

  it('látszik, mennyit visznek el abból, amit az ipar adni tudna', () => {
    const grow = world(CellType.LumberMill), waste = world(CellType.LumberMill);
    for (let m = 0; m < 8; m++) {
      for (let k = 0; k < 6; k++) {
        run(grow.prod, grow.store, 5);
        run(waste.prod, waste.store, 5);
        grow.prod.take(grow.s.id, 'plank', 100);
      }
      grow.prod.closeMonth();
      waste.prod.closeMonth();
    }
    expect(grow.prod.industry([20, 20]).served).toBeGreaterThan(0.9);
    expect(waste.prod.industry([20, 20]).served).toBe(0);
  });

  it('amit a kamion visszatesz, az nem számít elvittnek', () => {
    const { store, prod, s } = world(CellType.LumberMill);
    run(prod, store, 40);
    const n = prod.take(s.id, 'plank', 20);
    prod.giveBack(s.id, 'plank', n);
    prod.closeMonth();
    expect(prod.industry([20, 20]).served).toBe(0);
  });
});

describe('mennyi kell a városnak havonta', () => {
  const DAY1 = Date.UTC(1970, 0, 1);
  /** A village of 2000, `days` of it with `goods` / `plank` a month coming in loads of 20. */
  const city = (days: number, goods: number, plank: number) => {
    const map = new TerrainStore({ seed: 5 }).getMap(), c = new CityDevelopment(map);
    c.importState({ ...c.exportState(), level: 1, people: 2000, powerSat: 1 }, map);
    const due = { goods: 0, plank: 0 };
    for (let d = 1; d <= days; d++) {
      for (const [it, n] of [['goods', goods], ['plank', plank]] as const) if ((due[it] += n / 30) >= 20) c.deliver(it, (due[it] -= 20) * 0 + 20);
      c.setPower(1e5);
      c.advance(1, DAY1 + d * DAY);
    }
    return c;
  };

  it('azt mutatja, mennyi érkezik havonta, nem azt, mennyi jött a hónap eleje óta', () => {
    for (const days of [120, 135, 149]) {
      const { rate } = city(days, 60, 30).getSnapshot();
      expect(Math.abs(rate.goods! - 60)).toBeLessThanOrEqual(10);
      expect(Math.abs(rate.plank! - 30)).toBeLessThanOrEqual(10);
    }
  });

  it('teljes áron annyit vesz, amennyit havonta kér', () => {
    const c = city(1, 0, 0), most = c.demandOf('goods');
    expect(c.deliver('goods', most)).toBe(most);
    expect(c.deliver('goods', 40)).toBe(10);
  });

  it('oda-vissza mentve ugyanannyi jön', () => {
    const map = new TerrainStore({ seed: 5 }).getMap(), c = city(100, 60, 30), again = new CityDevelopment(map);
    again.importState(JSON.parse(JSON.stringify(c.exportState())), map);
    expect(again.getSnapshot().rate).toEqual(c.getSnapshot().rate);
  });
});

describe('szintes mentésből', () => {
  it('amit a szint hozott, az megvett fejlesztésként megmarad', () => {
    const prod = new ProductionSim();
    prod.floor([20, 20]).settle(16);
    const save = JSON.parse(JSON.stringify(prod.exportState()));
    delete save.floors['20,20'].upgrades;
    save.industries = { '20,20': { level: 4, served: 1, trend: 0 } };
    const next = new ProductionSim();
    next.importState(save);
    expect([...next.floor([20, 20]).upgrades]).toEqual(['robots']);
  });
});

describe('pénz', () => {
  const costs = { upkeep: 0, running: 0, lineCost: {} };

  it('nem lehet többet költeni, mint amennyi van', () => {
    const g = new GameState(100);
    expect(g.spend(150)).toBe(false);
    expect(g.getMoney()).toBe(100);
    expect(g.spend(60)).toBe(true);
    expect(g.getMoney()).toBe(40);
  });

  it('a havi költség mínuszba vihet, hat ilyen hónap után csőd', () => {
    const g = new GameState(100);
    g.closeMonth({ ...costs, upkeep: 500 });
    expect(g.getMoney()).toBeLessThan(0);
    expect(g.isBankrupt()).toBe(false);
    for (let i = 0; i < 5; i++) g.closeMonth(costs);
    expect(g.isBankrupt()).toBe(true);
    g.setSpeed(3);
    expect(g.getSpeed()).toBe(0);
  });

  it('a haszon után nincs adó; a régi mentés adós hónapjai megmaradnak', () => {
    const g = new GameState(1e6);
    g.earn(50_000, 1);
    g.closeMonth({ ...costs, upkeep: 1000 });
    expect(g.getMoney()).toBe(1e6 + 49_000);
    const s = g.exportState();
    s.lastMonth!.cat.tax = 700;
    const h = new GameState(0);
    h.importState(s);
    expect(h.getSnapshot().lastMonth!.cat.tax).toBe(700);
  });

  it('a bér a város szintjével nő, és a gyárban, finomítóban is jár', () => {
    const p = new ProductionSim();
    expect(p.wages(5)).toBe(0);
    p.floor([4, 4]).settle(16);
    p.refine(7).settle(1);
    // (Saw, assembler, packer, loader; a furnace and a tower.)
    expect(p.wageList(1)).toEqual({ mine: 0, mill: 0, factory: 100, plant: 0, refinery: 90 });
    expect([0, 1, 2, 3, 4, 5].map((l) => p.wages(l))).toEqual([190, 190, 285, 380, 475, 570]);
    // Machines instead of people.
    p.floor([4, 4]).buyUpgrade('robots');
    p.floor([4, 4]).buyUpgrade('forklift');
    expect(p.wageList(1).factory).toBe(50);
  });

  it('az átlagos hónap a rendszeres bevétel és költség: építés, járművásárlás és jutalom nélkül', () => {
    expect(usualMonth([])).toBeNull();
    const cat = { income: 0, build: 0, vehicles: 0, upkeep: 0, running: 0, wages: 0, interest: 0 };
    const month = (income: number, rewards?: number) =>
      ({ month: 0, money: 0, lines: {}, population: 0, powerSupply: 0, powerDemand: 0, sat: { goods: null, plank: null, power: null }, rewards, cat: { ...cat, income, build: 9000, vehicles: 1500, upkeep: 2000, running: 8000, wages: 1900, interest: 100 } });
    expect(usualMonth([month(90_000), month(15_000), month(9000), month(17_000, 5000)])).toEqual({ months: 3, income: 12_000, costs: 12_000, left: 0 });
    expect(usualMonth([month(15_000)])).toMatchObject({ months: 1, left: 3000 });
  });

  it('mínuszból akkora hitel segít ki, hogy egy hónapra elég legyen, de a hitelkeretig', () => {
    const g = new GameState(0);
    g.settleContract(-3000);
    expect(g.rescueLoan(12_000)).toBe(20_000);
    g.borrowFor(12_000);
    expect(g.getSnapshot()).toMatchObject({ money: 17_000, loan: 20_000 });
    expect(g.rescueLoan(12_000)).toBe(0);
    for (let i = 0; i < 17; i++) g.borrow();
    g.settleContract(-500_000);
    expect(g.rescueLoan(12_000)).toBe(10_000);
    g.borrowFor(12_000);
    expect(g.rescueLoan(12_000)).toBe(0);
    expect(g.getSnapshot().loan).toBe(MAX_LOAN);
  });

  it('szünetben áll az óra, háromszoros sebességnél háromszor annyit megy', () => {
    const days = (speed: 0 | 1 | 3) => {
      const g = new GameState(100);
      const t0 = g.getSnapshot().dateMs;
      g.setSpeed(speed);
      for (let i = 0; i < 400; i++) g.tickClock(0.1);
      return Math.round((g.getSnapshot().dateMs - t0) / DAY);
    };
    expect(days(0)).toBe(0);
    expect(days(1)).toBeGreaterThan(10);
    expect(Math.abs(days(3) - 3 * days(1))).toBeLessThanOrEqual(3);
  });
});

describe('az idő múlása', () => {
  /** A minute of play at `fps`; the vehicles' timer (50 ms) fires at most once a frame. */
  const play = (fps: number, speed: 1 | 3) => {
    const g = new GameState(0);
    g.setSpeed(speed);
    const pace = new Pace(() => g.elapsed);
    const dt = 0.05 * speed;
    let sim = 0;
    let next = 0;
    for (let i = 1; i <= 60 * fps; i++) {
      g.tickClock(1 / fps);
      if (i / fps < next - 1e-9) continue;
      next = Math.max(next + 0.05, i / fps);
      sim += pace.steps(dt) * dt;
    }
    return { sim, calendar: g.elapsed };
  };
  it.each([[60, 1], [60, 3], [15, 1], [8, 3]] as const)('a járművek lassú gépen sem maradnak le a naptártól (%i kép/mp, %i×)', (fps, speed) => {
    const { sim, calendar } = play(fps, speed);
    expect(calendar).toBeCloseTo(60 * speed, 0);
    expect(Math.abs(sim - calendar) / calendar).toBeLessThan(0.02);
  });
});
