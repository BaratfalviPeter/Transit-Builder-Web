import { describe, expect, it } from 'vitest';
import { CellType, findProblems, type TerrainStore } from '../src/sim';
import {
  BRIDGE,
  GIANT_WORTH,
  HAUL,
  LANDING,
  BIGGEST,
  MACHINES,
  MillSim,
  PLOTS,
  POND,
  ROT,
  SPOTS,
  TREES,
  TREE_KINDS,
  bank,
  between,
  gapOf,
  haulerBody,
  isFarBank,
  logsOf,
  stageOf,
  tipOf,
  wayLength,
  wayOf,
  type MillEvent,
  type Plot,
} from '../src/sim/mill';
import { ProductionSim } from '../src/sim/production';
import { flatWorld, stop } from './helpers/world';

const MONTH = 30;
/** `months` of a mill whose planks are always taken away; units made. */
const run = (m: MillSim, months: number, room = true) => {
  let n = 0;
  for (let i = 0; i < months * MONTH * 10; i++) n += m.tick(0.1, true, room);
  return n;
};
/** The first four steps, by hand. */
const started = (seed = 1) => {
  const m = new MillSim(seed);
  m.hire('cutter');
  m.hire('horse');
  for (const id of MACHINES) m.upgrade(id);
  m.hire('planter');
  return m;
};
const plot = (m: MillSim, type: Plot['def']['type']) => m.plots.find((p) => p.def.type === type)!;
const standing = (p: Plot) => p.trees.filter((t) => t.kind).length;
const heard = (m: MillSim) => {
  const all: MillEvent[] = [];
  m.onEvent = (e) => all.push(e);
  return all;
};

describe('a fatelep földje', () => {
  it('a parcellák nem érnek össze, a fák a saját parcellájukon, szárazon állnak', () => {
    for (const p of PLOTS) {
      for (const q of PLOTS) if (q !== p) expect(q.x0 < p.x1 && p.x0 < q.x1 && q.z0 < p.z1 && p.z0 < q.z1).toBe(false);
      for (const [x, z] of SPOTS[p.id]) {
        expect(x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1).toBe(true);
        expect(bank(x, z)).toBeGreaterThan(0.2);
      }
    }
  });

  it('minden parcellától vezet út a vízhez, és bármelyik lerakóhelytől vissza', () => {
    for (const p of PLOTS)
      for (const tip of ['pond', 'left', 'right'] as const) {
        const way = [...between(tip, tipOf(p)), ...[...wayOf(p)].reverse().slice(1)];
        expect(wayLength(way)).toBeGreaterThan(3);
        // Along the lanes only: every stretch goes straight along one axis.
        for (let i = 1; i < way.length; i++) expect(Math.min(Math.abs(way[i][0] - way[i - 1][0]), Math.abs(way[i][1] - way[i - 1][1]))).toBeLessThan(0.01);
      }
  });

  it('csak a sajátod melletti parcella vehető meg, a túlparton csak híddal; végül mind', () => {
    const m = new MillSim(3), far = plot(m, 'giant');
    expect(m.owned.length).toBe(2);
    expect(m.plotProblem(far)).toMatch(/híd/);
    expect(m.plotProblem(m.plots.find((p) => p.def.col === 2)!)).toMatch(/melletti/);
    m.buildBridge();
    expect(m.plotProblem(far)).toMatch(/melletti/);
    let last = 0;
    for (let guard = 0; guard < 40; guard++) {
      const p = m.plots.find((q) => !m.plotProblem(q));
      if (!p) break;
      const price = m.plotPrice(p) / (p.def.type === 'near' ? 1 : 1e9);
      if (p.def.type === 'near') {
        expect(price).toBeGreaterThan(last);
        last = price;
      }
      expect(m.buyPlot(p)).toBe(true);
    }
    expect(m.owned.length).toBe(PLOTS.length);
    expect(m.owned.some((p) => isFarBank(p.def))).toBe(true);
  });
});

describe('a fák', () => {
  it('az idősebb fa többet ad, a tölgy a legtöbbet, a nyár nő a leggyorsabban', () => {
    for (const k of TREE_KINDS) {
      const [a, b, c] = TREES[k].ages;
      expect([0, a, b, c].map((x) => stageOf(k, x))).toEqual([0, 1, 2, 3]);
      expect(logsOf(k, 0)).toBe(0);
      expect(logsOf(k, c)).toBeGreaterThan(logsOf(k, b));
      // Waiting for the last stage does not pay in wood alone.
      expect(TREES[k].logs[1] / b).toBeGreaterThan(TREES[k].logs[2] / c);
    }
    expect(TREES.poplar.ages[1]).toBeLessThan(TREES.pine.ages[1]);
    expect(TREES.oak.logs[2]).toBeGreaterThan(TREES.pine.logs[2]);
  });

  it('nőnek, és csak azt vágják ki, ami elérte a beállított kort', () => {
    const m = started(), young = m.plots[0];
    m.set(young, { when: 'old' });
    run(m, 6);
    expect(standing(young)).toBe(24);
    m.set(young, { when: 'young' });
    run(m, 6);
    expect(young.trees.filter((t) => t.kind && t.age < 3).length).toBeGreaterThan(5);
  });

  it('„Vágd ki most”: mindet kivágják, aztán minden megy tovább; „Pihenjen”: senki nem nyúl hozzá', () => {
    const m = started(), [young, ripe] = m.plots;
    m.set(ripe, { mode: 'rest' });
    m.set(young, { mode: 'now' });
    for (let i = 0; i < 12 && young.mode === 'now'; i++) run(m, 1);
    expect(young.mode).toBe('auto');
    expect(standing(ripe)).toBe(24);
  });

  it('a ritkítás félidőben kiszed minden harmadikat, és a többi nagyobbra nő', () => {
    const m = started(4), p = m.plots[0];
    m.set(m.plots[1], { mode: 'rest' });
    m.set(p, { thin: true });
    for (const t of p.trees) t.age = 3;
    run(m, 3);
    expect(p.trees.filter((t) => t.hold)).toHaveLength(8);
    expect(p.trees.filter((t) => t.big)).toHaveLength(16);
    run(m, 9);
    // Felled, and all the places planted again.
    expect(p.trees.some((t) => t.big && t.age > TREES.pine.ages[1] + 2)).toBe(false);
    expect(p.trees.filter((t) => t.hold).length).toBeLessThan(8);
  });

  it('a kivágott fák helyére csak ültető ültet, enélkül elfogy az erdő', () => {
    const m = started(5);
    m.dismiss('planter');
    run(m, 30);
    expect(m.owned.every((p) => standing(p) === 0)).toBe(true);
    expect(m.report().state).toBe('dry');
    expect(m.hirePrice('planter')).toBe(0);
    m.hire('planter');
    run(m, 6);
    expect(m.owned.reduce((a, p) => a + standing(p), 0)).toBeGreaterThan(30);
  });
});

describe('a munka', () => {
  it('üresen semmit nem ad, és lépésenként mondja, mi hiányzik', () => {
    const m = new MillSim(2);
    expect(m.empty).toBe(true);
    expect(run(m, 3)).toBe(0);
    expect(m.report()).toMatchObject({ step: 0, state: 'setup' });
    m.hire('cutter');
    expect(m.report().step).toBe(1);
    m.hire('horse');
    expect(m.report().step).toBe(2);
    for (const id of ['lift', 'peel', 'saw'] as const) m.upgrade(id);
    expect(m.report().step).toBe(2);
    expect(run(m, 3)).toBe(0);
    m.upgrade('tie');
    expect(m.report().step).toBe(3);
    m.hire('planter');
    expect(m.report().step).toBe(4);
    expect(run(m, 4)).toBeGreaterThan(30);
  });

  it('a kiépítés azt adja, amit ígér, évekig, és a megmondott áron', () => {
    for (const want of [15, 24, 45, 90]) {
      const m = new MillSim(11 + want);
      const price = m.settlePrice(want);
      expect(m.settle(want, true)).toBe(price);
      expect(price).toBeGreaterThan(1500);
      run(m, 2);
      const got = run(m, 24) / 24, r = m.report();
      expect(got).toBeGreaterThan(want * 0.95);
      expect(got).toBeLessThan(Math.min(r.cut, r.haul, r.line) * 1.05);
    }
  });

  it('nem vész el és nem lesz fa a semmiből: amit kivágnak, az mind a tóba, onnan deszkának megy', () => {
    const m = new MillSim(21);
    m.buildBridge();
    m.settle(70);
    let felled = 0;
    for (let i = 0; i < 20 * MONTH * 10; i++) {
      const before = m.plots.map((p) => p.trees.map((t) => ({ ...t })));
      const n = m.felled;
      m.tick(0.1, true, true);
      if (m.felled > n) m.plots.forEach((p, k) => p.trees.forEach((t, j) => (felled += !t.kind && before[k][j].kind && before[k][j].down < ROT - 1 ? logsOf(before[k][j].kind!, before[k][j].age, before[k][j].big) : 0)));
    }
    const there = m.pond + m.rafts.reduce((a, r) => a + r.n, 0) + m.trips.reduce((a, t) => a + t.n, 0) + m.plots.reduce((a, p) => a + p.logs, 0);
    expect(Math.abs(m.sawn + there - felled)).toBeLessThan(2);
    expect(m.sawn).toBeGreaterThan(500);
  });

  it('a távoli parcelláról a ló nem hord, a vízpartról magától leúszik', () => {
    const m = started(6), river = plot(m, 'river'), far = plot(m, 'far');
    river.owned = far.owned = true;
    expect(m.reached(river)).toBe(true);
    expect(m.reached(far)).toBe(false);
    expect(m.report().cutOff).toBe(1);
    m.hire('truck');
    expect(m.report().cutOff).toBe(0);
    m.dismiss('horse');
    m.dismiss('truck');
    for (const p of m.plots) if (p !== river) m.set(p, { mode: 'rest' });
    expect(run(m, 5)).toBeGreaterThan(5);
  });

  it('teli rakodónál megáll, a tó és a rakodóhelyek nem telnek túl', () => {
    const m = new MillSim(8);
    m.settle(90, true);
    run(m, 20, false);
    expect(m.sawn).toBe(0);
    expect(m.pond).toBeLessThan(POND + HAUL.truck.load * 5);
    for (const p of m.plots) expect(p.logs).toBeLessThan(LANDING + 60);
    expect(m.report().state).toBe('full');
    expect(m.pace()).toBeGreaterThan(0);
  });

  it('a gépek a legnagyobbig nőhetnek, a megvett fejlesztés gyorsít', () => {
    const m = new MillSim(1);
    for (let i = 0; i < BIGGEST; i++) for (const k of MACHINES) expect(m.upgrade(k)).toBe(true);
    expect(m.machineProblem('saw')).toBe('Ennél nagyobb nincs');
    const was = m.lineRate();
    m.buyUpgrade('hall');
    expect(m.lineRate()).toBeCloseTo(was * 1.15);
  });

  it('a fa addig tart, amíg tényleg vágják: teli rakodónál lassabban fogy', () => {
    const m = new MillSim(8);
    m.settle(45);
    for (let i = 0; i < 40; i++) m.hire('cutter');
    m.settle(20);
    const all = m.report().short;
    run(m, 6, false);
    const { short } = m.report();
    expect(all).not.toBeNull();
    expect(short === null || short > all! * 2).toBe(true);
  });
});

describe('események', () => {
  it('a vihar fákat dönt ki; ha senki nem szedi össze, elkorhadnak', () => {
    const m = started(9), news = heard(m);
    run(m, 4);
    const before = m.owned.reduce((a, p) => a + p.trees.filter((t) => t.down >= 0).length, 0);
    for (const p of m.owned) for (const t of p.trees) if (t.kind) t.age = Math.max(t.age, 8);
    m.blow();
    const down = () => m.owned.reduce((a, p) => a + p.trees.filter((t) => t.down >= 0).length, 0);
    expect(before).toBe(0);
    expect(down()).toBeGreaterThan(3);
    expect(news.at(-1)?.kind).toBe('storm');
    m.dismiss('cutter');
    run(m, 4);
    expect(down()).toBe(0);
    expect(news.some((e) => e.kind === 'rot')).toBe(true);
  });

  it('az óriásfa egyszer ad pénzt, vagy ingyen ülteti maga körül az erdőt', () => {
    const m = started(10), news = heard(m), g = plot(m, 'giant');
    m.buildBridge();
    g.owned = true;
    for (const t of g.trees) t.kind = null;
    m.dismiss('planter');
    m.set(g, { when: 'old' });
    run(m, 4);
    expect(standing(g)).toBe(g.trees.length);
    expect(m.wages()).toBeLessThan(200 + BRIDGE.wage);
    m.fellGiant(g);
    m.fellGiant(g);
    expect(news.filter((e) => e.kind === 'giant').map((e) => e.money)).toEqual([GIANT_WORTH]);
    expect(m.seeded(g)).toBe(false);
  });

  it('a tölgyért a bútorosok a hónap végén külön fizetnek', () => {
    const m = started(12), news = heard(m), oak = plot(m, 'oak');
    oak.owned = true;
    for (const p of m.plots) if (p !== oak) m.set(p, { mode: 'rest' });
    run(m, 2);
    m.closeMonth();
    m.closeMonth();
    const paid = news.filter((e) => e.kind === 'oak');
    expect(paid).toHaveLength(1);
    expect(paid[0].money).toBeGreaterThan(300);
  });
});

it('kimentve és visszatöltve ugyanúgy megy tovább', () => {
  const m = new MillSim(33);
  m.buyUpgrade('hall');
  m.settle(50);
  m.set(m.plots[0], { thin: true, when: 'old' });
  run(m, 9.3);
  const n = MillSim.from(JSON.parse(JSON.stringify(m.exportState())));
  expect(n.exportState()).toEqual(m.exportState());
  expect(Math.abs(run(m, 12) - run(n, 12))).toBeLessThan(60);
});

describe('a fatelep a játékban', () => {
  const at: [number, number] = [20, 20];
  const world = () => {
    const store = flatWorld(60, [{ at, type: CellType.LumberMill }]);
    return { store, prod: new ProductionSim(), s: stop(store, at, 'S', 'truck') };
  };
  const go = (prod: ProductionSim, store: TerrainStore, seconds: number) => {
    for (let i = 0; i < seconds * 10; i++) prod.tick(0.1, store.getMap());
  };
  const problems = (prod: ProductionSim, store: TerrainStore) =>
    findProblems({ map: store.getMap(), production: prod, history: [], city: { growth: 'natural' }, transport: { getSnapshot: () => ({ lines: [], noRoute: [], stalled: [] }), hotspots: () => [] } } as unknown as Parameters<typeof findProblems>[0]).map((p) => p.key);

  it('a megállóba csak a kiépített fatelepről jön deszka, és szól, amíg nincs kiépítve', () => {
    const { store, prod, s } = world();
    go(prod, store, 90);
    expect(prod.stationTotal(s.id)).toBe(0);
    expect(problems(prod, store).some((k) => k.startsWith('mill setup'))).toBe(true);
    prod.mill(store.getMap(), at).settle(15);
    go(prod, store, 90);
    expect(prod.stationStock(s.id).plank).toBeGreaterThan(20);
    expect(problems(prod, store)).toEqual([]);
    expect(prod.wages(1)).toBeGreaterThan(50);
  });

  it('régi mentésben a használt fatelep kész berendezést kap, a többi nem', () => {
    const { store, prod, s } = world();
    const old = prod.exportState();
    delete old.mills;
    const next = new ProductionSim();
    next.importState(old);
    go(next, store, 90);
    expect(next.stationStock(s.id).plank).toBeGreaterThan(20);
    const again = new ProductionSim();
    again.importState(JSON.parse(JSON.stringify(next.exportState())));
    expect(again.exportState().mills).toEqual(next.exportState().mills);
    const fresh = new ProductionSim();
    fresh.importState(prod.exportState());
    go(fresh, store, 90);
    expect(fresh.stationTotal(s.id)).toBe(0);
  });
});

describe('a ló és az autó az úton', () => {
  /** Logs a month with as much felled as they can carry; seconds in which two of them stand in each other. */
  const haul = (horses: number, trucks: number, seen = true) => {
    const m = new MillSim(7), days = 200;
    m.settle(24, true);
    Object.assign(m.crew, { horse: horses, truck: trucks, cutter: 0 });
    (m as unknown as { staff(): void }).staff();
    if (!seen) m.haulers = [];
    let over = 0, brought = 0, left = 0;
    const gone = new Map<number, string>();
    for (let i = 0; i < days * 20; i++) {
      for (const p of m.plots) if (p.owned) p.logs = LANDING;
      const was = m.pond;
      m.tick(0.05, true, true);
      brought += Math.max(0, m.pond - was);
      m.pond = 5;
      const hs = m.haulers;
      for (const h of hs) {
        if (h.phase === 'tip' && gone.get(h.id) !== 'tip') left++;
        gone.set(h.id, h.phase);
      }
      for (let a = 0; a < hs.length; a++) for (let b = a + 1; b < hs.length; b++) if (gapOf(haulerBody(hs[a]), haulerBody(hs[b])) < -0.03) over++;
    }
    return { month: (brought / days) * MONTH, said: m.report().haul, over: over / 20, left };
  };
  it.each([[1, 0], [0, 1], [2, 0], [0, 2], [1, 1], [2, 2]])('nem mennek egymásba (%i ló, %i autó)', (horses, trucks) => {
    const r = haul(horses, trucks);
    // (At the very start they may stand in one another.)
    expect(r.over).toBeLessThan(3);
    expect(r.left).toBeGreaterThan(10);
  });
  it('ami az úton látszik, az csak látvány: a szállítás tőle független, és minden jármű ugyanannyit hoz', () => {
    const one = haul(1, 0).month, truck = haul(0, 1).month;
    for (const [h, t] of [[6, 0], [0, 4], [3, 3]]) {
      const r = haul(h, t);
      expect(r.month).toBe(haul(h, t, false).month);
      expect(r.month / (h * one + t * truck)).toBeGreaterThan(0.95);
      expect(r.month / r.said).toBeGreaterThan(0.9);
      expect(r.month / r.said).toBeLessThan(1.05);
    }
  });
});
