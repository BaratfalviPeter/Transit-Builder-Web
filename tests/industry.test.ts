import { describe, expect, it } from 'vitest';
import { CellType, CityDevelopment, GameState, GOAL_POPULATION, START_LEVEL, TerrainStore, type Item } from '../src/sim';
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

  it('az ipar szintje nő, ha elviszik, amit termel, és visszaesik, ha nem', () => {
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
    expect(grow.prod.industry([20, 20]).level).toBeGreaterThan(START_LEVEL);
    expect(waste.prod.industry([20, 20]).level).toBeLessThan(START_LEVEL);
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

describe('város', () => {
  /** `months` of a city that gets `share` of what it asks for (and `power` of its electricity). */
  const live = (months: number, share: number, power = 1) => {
    const city = new CityDevelopment(new TerrainStore({ seed: 5 }).getMap());
    let q = 1;
    const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647;
    for (let d = 1; d <= months * 30; d++) {
      for (const it of ['goods', 'plank'] as Item[]) if (share) city.deliver(it, (city.demandOf(it) * share) / 28);
      city.setPower(city.powerDemand() * power);
      city.advance(1, Date.UTC(1970, 0, 1) + d * DAY, rnd);
    }
    return city.getSnapshot();
  };

  it('ellátás nélkül kisvárosként megáll', () => {
    const c = live(18, 0);
    expect(c.growth).toBe('stalled');
    expect(c.population).toBeLessThan(GOAL_POPULATION / 2);
    expect(live(24, 0).population).toBe(c.population);
  });

  it('ellátva tovább nő, áram nélkül nem', () => {
    const fed = live(18, 1);
    expect(fed.growth).toBe('supplied');
    expect(fed.population).toBeGreaterThan(live(18, 0).population * 1.5);
    expect(live(18, 1, 0.3).growth).toBe('nopower');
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
