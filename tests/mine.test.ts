import { describe, expect, it } from 'vitest';
import {
  CellType,
  DROWN_TIME,
  GEAR,
  MineSim,
  ODDS,
  REACH,
  TERRITORY,
  findProblems,
  groundAt,
  liftPrice,
  territoryCoal,
  territoryPrice,
  type Feature,
  type Holds,
  type MineEvent,
  type OddsKind,
  type TerrainStore,
} from '../src/sim';
import { ITEMS } from '../src/sim/interior';
import { ProductionSim } from '../src/sim/production';
import { flatWorld, stop } from './helpers/world';

/** `days` of a mine whose coal is always taken away; units brought up. */
const run = (m: MineSim, days: number, room = true) => {
  let n = 0;
  for (let i = 0; i < days * 10; i++) n += m.tick(0.1, true, room);
  return n;
};
const first = (m: MineSim) => m.ground(0).features[0];
/** The first four steps, by hand. */
const started = (seed = 1) => {
  const m = new MineSim(seed), f = first(m);
  m.dig(f.side, f.row, f.a);
  const g = m.gallery(f.side, f.row)!;
  for (let i = 0; i < 3; i++) m.add('miner', g);
  m.add('cart', g);
  m.raiseLift();
  return { m, f, g };
};
/** A mine whose gallery is about to open a pocket that holds `what`. */
const beside = (what: Holds): { m: MineSim; f: Feature } => {
  for (let seed = 1; seed < 500; seed++) {
    const m = new MineSim(seed);
    const f = m.ground(0).features.find((x) => x.holds === what && m.along(x.side, x.row)[0] === x);
    if (f) return { m, f };
  }
  throw new Error(`no pocket with ${what}`);
};
import { lengthOf } from '../src/mine/ground';

describe('a bánya földje', () => {
  it('ugyanaz a bánya mindig ugyanazt rejti, más bánya mást', () => {
    expect(groundAt(7, 3)).toEqual(groundAt(7, 3));
    expect(groundAt(7, 3)).not.toEqual(groundAt(8, 3));
  });

  it('akármilyen mélyen minden területen annyi szén van, amennyit ígér, és többet ér az áránál', () => {
    for (let seed = 1; seed <= 60; seed++)
      for (const t of [0, 1, 2, 3, 7, 40]) {
        const { features } = groundAt(seed, t);
        const coal = features.reduce((a, f) => a + f.coal, 0);
        expect(Math.abs(coal - territoryCoal(t))).toBeLessThan(5);
        if (t) expect(coal * ITEMS.ore.value).toBeGreaterThan(territoryPrice(t));
        for (const f of features) {
          expect(f.a).toBeGreaterThanOrEqual(1);
          expect(f.a + f.n).toBeLessThanOrEqual(REACH[f.side]);
          expect(Math.floor(f.row / TERRITORY)).toBe(t);
          for (const g of features) if (g !== f && g.side === f.side && g.row === f.row) expect(f.a + f.n <= g.a || g.a + g.n <= f.a).toBe(true);
        }
      }
  });

  it('a próbafúrás esélyei igazak', () => {
    const seen: Record<string, Record<string, number>> = {};
    for (let seed = 1; seed <= 4000; seed++)
      for (const f of groundAt(seed, 2).features) if (f.odds && f.holds) (seen[f.odds] ??= {})[f.holds] = (seen[f.odds][f.holds] ?? 0) + 1;
    for (const k of Object.keys(ODDS) as OddsKind[]) {
      const all = Object.values(seen[k]).reduce((a, b) => a + b, 0);
      for (const [h, p] of Object.entries(ODDS[k].odds)) expect(Math.abs(((seen[k][h] ?? 0) / all) * 100 - p)).toBeLessThan(4);
    }
  });
});

describe('a bánya', () => {
  it('üresen semmit nem ad, és mind a négy lépés kell hozzá', () => {
    const m = new MineSim(1), f = first(m);
    expect(run(m, 60)).toBe(0);
    expect(m.report()).toMatchObject({ state: 'setup', step: 0 });
    m.dig(f.side, f.row, f.a);
    const g = m.gallery(f.side, f.row)!;
    expect(m.report().step).toBe(1);
    for (let i = 0; i < 3; i++) expect(m.add('miner', g)).toBe(true);
    expect(m.report().step).toBe(2);
    m.add('cart', g);
    expect(m.report().step).toBe(3);
    expect(run(m, 60)).toBe(0);
    m.raiseLift();
    expect(m.report()).toMatchObject({ state: 'work', slow: 'cut' });
    const n = run(m, 60);
    expect(n).toBeGreaterThan(30);
    expect(n).toBeLessThan(40);
    expect(m.wages()).toBeGreaterThan(0);
  });

  it('a leggyengébb láncszem dönt', () => {
    const { m, g } = started();
    run(m, 10);
    m.add('miner', g);
    expect(m.report().slow).toBe('haul');
    m.add('cart', g);
    expect(m.report().slow).toBe('lift');
    const was = m.report().out;
    m.raiseLift();
    expect(m.report().out).toBeGreaterThan(was);
  });

  it('a fejtőgép robot: se csille, se levegő nem kell neki, a szalagja viszi a szenet', () => {
    const m = new MineSim(1), f = first(m);
    m.dig(f.side, f.row, f.a);
    const g = m.gallery(f.side, f.row)!;
    expect(m.add('cutter', g)).toBe(true);
    m.raiseLift();
    expect(m.addProblem('cart', g)).toContain('szalag');
    expect(m.report()).toMatchObject({ state: 'work' });
    expect(run(m, 60)).toBeGreaterThan(20);
    // Far from the shaft too, where people need air.
    m.buyTerritory();
    m.buyTerritory();
    const far = [1, 2].flatMap((t) => m.ground(t).features).find((q) => q.kind === 'seam' && q.a >= 6 && m.along(q.side, q.row)[0] === q)!;
    m.dig(far.side, far.row, far.a, true);
    const h = m.gallery(far.side, far.row)!;
    expect(m.fansNeeded(h)).toBeGreaterThan(0);
    for (let i = 0; i < 3; i++) m.add('miner', h);
    const cut = m.galleryReport(h).cut;
    expect(m.galleryReport({ ...h, fan: 9 }).cut).toBeGreaterThan(cut);
    expect(m.galleryReport({ ...h, miner: 0, cutter: 1 }).cut).toBe(m.galleryReport(g).cut);
  });

  it('a fejtőgép mögül a csillék a raktárba kerülnek, régi mentésben is', () => {
    const { m, g } = started();
    m.add('cart', g);
    const old = JSON.parse(JSON.stringify(m.exportState()));
    m.remove('miner', g);
    m.add('cutter', g);
    expect([g.cart, m.store.cart, m.priceOf('cart')]).toEqual([0, 2, 0]);
    old.galleries[0].cutter = 1;
    const next = MineSim.from(old);
    expect([next.gallery(g.side, g.row)!.cart, next.store.cart]).toEqual([0, 2]);
    next.raiseLift();
    expect(run(next, 30)).toBeGreaterThan(20);
  });

  it('teli megállónál nem fogy a szén', () => {
    const { m, f } = started();
    run(m, 10);
    const left = m.left(f);
    expect(run(m, 60, false)).toBe(0);
    expect(m.left(f)).toBe(left);
    expect(m.report().state).toBe('full');
  });

  it('az első telep kb. két évig tart, aztán minden a raktárba kerül, és ingyen lerakható máshol', () => {
    const { m, f } = started();
    let days = 0, mined = 0;
    while (m.left(f) > 0 && days < 2000) (mined += run(m, 10)), (days += 10);
    expect(days / 30).toBeGreaterThan(18);
    expect(days / 30).toBeLessThan(32);
    expect(mined).toBeCloseTo(f.coal, -0.5);
    expect(m.store).toMatchObject({ miner: 3, cart: 1 });
    expect(m.report().digging).toBe(0);
    expect(m.news.at(-1)?.kind).toBe('empty');
    const next = m.ground(0).features.find((x) => x.kind === 'seam' && x !== f && m.next(x.side, x.row) === x)!;
    m.dig(next.side, next.row, next.a, true);
    expect(m.priceOf('miner')).toBe(0);
    for (let i = 0; i < 3; i++) m.add('miner', m.gallery(next.side, next.row)!);
    expect(m.priceOf('miner')).toBe(GEAR.miner.cost);
  });

  it('nem lehet a telepen túl ásni, sem meg nem vett területre', () => {
    const m = new MineSim(1), f = first(m);
    expect(m.planDig(f.side, f.row, 12).to).toBe(f.a);
    m.dig(f.side, f.row, 12);
    expect(m.planDig(f.side, f.row, 12).why).toBeTruthy();
    const deep = m.ground(1).lanes[0];
    expect(m.planDig('R', deep, 2).why).toBeTruthy();
    m.buyTerritory();
    expect(m.planDig('R', deep, 1).why).toBeNull();
  });

  it('a kristály pénzt ér', () => {
    const { m, f } = beside('crystal');
    const heard: MineEvent[] = [];
    m.onEvent = (e) => heard.push(e);
    m.addPump();
    m.dig(f.side, f.row, f.a + 1);
    run(m, 60);
    expect(heard.map((e) => e.kind)).toEqual(['crystal']);
    expect(heard[0].money).toBeGreaterThan(1000);
  });

  it('vízbetörésnél áll a munka, amíg ki nem szivattyúzzák; több szivattyúval gyorsabb', () => {
    const dry = (pumps: number) => {
      const { m, f } = beside('water');
      const s = first(m);
      m.dig(s.side, s.row, s.a, true);
      m.settle(18, true);
      m.dig(f.side, f.row, f.a + 1);
      while (!m.alarm) run(m, 1);
      expect(m.report().state).toBe('alarm');
      expect(run(m, 5)).toBe(0);
      expect(m.wages()).toBeGreaterThan(0);
      for (let i = m.pumps; i < pumps; i++) m.addPump();
      let days = 0;
      while (m.alarm && days < 400) run(m, 1), days++;
      if (!m.alarm) expect(run(m, 40)).toBeGreaterThan(5);
      return days;
    };
    const two = dry(2), five = dry(5);
    expect(two).toBeLessThan(60);
    expect(five).toBeLessThan(two * 0.6);
    const { m, f } = beside('water');
    m.dig(f.side, f.row, f.a + 1);
    run(m, 200);
    // (Nobody pumps: it stays under water.)
    if (!m.pumps) expect(m.alarm).toBe(true);
  });

  it('mélyen szivattyú kell: nélküle elönti a víz a járatot, és tönkremennek a gépek', () => {
    const { m } = started();
    m.buyTerritory();
    const f = m.ground(1).features.find((x) => x.kind === 'seam' && m.next(x.side, x.row) === x)!;
    m.dig(f.side, f.row, f.a, true);
    const g = m.gallery(f.side, f.row)!;
    m.add('miner', g);
    m.add('fan', g);
    expect(m.pumpsNeeded()).toBeGreaterThan(0);
    run(m, 300);
    expect(m.flooded(g)).toBe(true);
    expect(g.broken.fan).toBe(1);
    expect(m.repairCost(g)).toBe(Math.round(GEAR.fan.cost / 3));
    while (m.pumps < m.pumpsNeeded()) m.addPump();
    run(m, 200);
    expect(m.flooded(g)).toBe(false);
    m.repair(g);
    run(m, DROWN_TIME * 2);
    expect(g.broken.fan).toBe(0);
  });

  it('a kész bánya (másolás, régi mentés) annyit ad, amennyit kértek tőle, és annyiba kerül, amennyit mond', () => {
    for (let seed = 1; seed <= 25; seed++) {
      for (const want of [18, 30, 45]) {
        const m = new MineSim(seed);
        const price = m.settlePrice(want);
        expect(m.settle(want, true)).toBe(price);
        expect(price).toBeGreaterThan(liftPrice(1));
        run(m, 5);
        expect(m.report().state).toBe('work');
        expect(m.report().out).toBeGreaterThan(want * 0.85);
        expect(m.report().out).toBeLessThan(want * 1.5);
      }
    }
  });

  it('kimentve és visszatöltve ugyanúgy megy tovább', () => {
    const { m } = started(9);
    m.settle(40);
    run(m, 100);
    const n = MineSim.from(JSON.parse(JSON.stringify(m.exportState())));
    expect(n.exportState()).toEqual(m.exportState());
    expect(Math.abs(run(m, 100) - run(n, 100))).toBeLessThanOrEqual(1);
  });
});

describe('a bánya a játékban', () => {
  const world = () => {
    const store = flatWorld(60, [{ at: [20, 20], type: CellType.Mine }]);
    return { store, prod: new ProductionSim(), s: stop(store, [20, 20], 'S', 'truck') };
  };
  const go = (prod: ProductionSim, store: TerrainStore, seconds: number) => {
    for (let i = 0; i < seconds * 10; i++) prod.tick(0.1, store.getMap());
  };

  it('a megállóba csak a kiépített bányából jön szén, és szól, amíg nincs kiépítve', () => {
    const { store, prod, s } = world();
    go(prod, store, 60);
    expect(prod.stationTotal(s.id)).toBe(0);
    const problems = () =>
      findProblems({ map: store.getMap(), production: prod, history: [], city: { growth: 'natural' }, transport: { getSnapshot: () => ({ lines: [], noRoute: [], stalled: [] }), hotspots: () => [] } } as unknown as Parameters<typeof findProblems>[0]).map((p) => p.key);
    expect(problems().some((k) => k.startsWith('mine setup'))).toBe(true);
    prod.mine(store.getMap(), [20, 20]).settle(18);
    go(prod, store, 90);
    expect(prod.stationStock(s.id).ore).toBeGreaterThan(20);
    expect(problems()).toEqual([]);
    go(prod, store, 600);
    expect(prod.stationTotal(s.id)).toBe(100);
  });

  it('amíg az első járatot ássák, nem szól, hogy elfogyott a szén', () => {
    const { m, f, g } = started();
    run(m, 1);
    expect(g.len).toBeLessThan(f.a);
    expect(m.report()).toMatchObject({ digging: 0, coming: true, state: 'work' });
    run(m, 20);
    expect(m.report().coming).toBe(false);
    expect(m.report().digging).toBeGreaterThan(0);
  });

  it('a kitartás a tényleg elszállított szénnel számol', () => {
    const { store, prod, s } = world();
    const m = prod.mine(store.getMap(), [20, 20]);
    m.settle(30);
    // Nobody comes for it: it stays in the ground, there is nothing to count down.
    go(prod, store, 400);
    expect(m.report()).toMatchObject({ state: 'full', hauled: null, months: null });
    const left = m.report().digging;
    go(prod, store, 100);
    expect(m.report().digging).toBe(left);
    // Ten a month are taken: that is what counts, not the thirty it could give.
    for (let k = 0; k < 12; k++) {
      go(prod, store, 30);
      prod.take(s.id, 'ore', 10);
    }
    const r = m.report();
    expect(r.out).toBeGreaterThan(25);
    expect(r.hauled!).toBeGreaterThan(8);
    expect(r.hauled!).toBeLessThan(13);
    expect(r.months!).toBeCloseTo(r.digging / r.hauled!, 1);
    // What a truck brings back doesn't count, and a save keeps it.
    prod.giveBack(s.id, 'ore', prod.take(s.id, 'ore', 20));
    expect(m.report().hauled!).toBeCloseTo(r.hauled!, 5);
    expect(MineSim.from(JSON.parse(JSON.stringify(m.exportState()))).report().months).toBeCloseTo(r.months!, 5);
  });

  it('a kiásott, de ember nélküli telep külön látszik, és több széntől tovább tart', () => {
    const { store, prod, s } = world();
    const m = prod.mine(store.getMap(), [20, 20]);
    m.settle(18);
    go(prod, store, 60);
    prod.take(s.id, 'ore', 20);
    go(prod, store, 60);
    const all = m.report(), g = [...m.galleries.values()].find((q) => m.galleryReport(q).months)!;
    expect(all.waiting).toBeLessThan(1);
    const crew = g.miner;
    for (let i = 0; i < crew; i++) m.remove('miner', g);
    const less = m.report();
    // Dug out, but nobody there: it waits, and the others are all there is to count with.
    expect(less.waiting).toBeGreaterThan(20);
    expect(less.digging + less.waiting).toBeCloseTo(all.digging, 5);
    if (less.months !== null) expect(less.months).toBeLessThan(all.months!);
    // Somebody sent there: as much is taken away as before, so it lasts longer.
    for (let i = 0; i < crew; i++) m.add('miner', g);
    expect(m.report().months!).toBeCloseTo(all.months!, 5);
  });

  it('régi mentésben a használt bánya kész berendezést kap, a többi nem', () => {
    const { store, prod, s } = world();
    const old = prod.exportState();
    delete old.mines;
    const next = new ProductionSim();
    next.importState(old);
    go(next, store, 60);
    expect(next.stationStock(s.id).ore).toBeGreaterThan(20);
    const again = new ProductionSim();
    again.importState(JSON.parse(JSON.stringify(next.exportState())));
    expect(again.exportState().mines).toEqual(next.exportState().mines);
    // A game of today with an unbuilt mine stays as it is.
    const fresh = new ProductionSim();
    fresh.importState(prod.exportState());
    go(fresh, store, 60);
    expect(fresh.stationTotal(s.id)).toBe(0);
  });

  it('az akna melletti telepnél is akkora járatot rajzol, amibe a gép befér, és a végén a valódi hosszal ér össze', () => {
    let seen = 0;
    for (let seed = 1; seed < 40; seed++) {
      const mine = new MineSim(seed);
      mine.buyTerritory();
      for (const f of mine.ground(1).features.filter((f) => f.kind === 'seam')) {
        mine.dig(f.side, f.row, f.a, true);
        const g = mine.gallery(f.side, f.row)!;
        mine.add('cutter', g);
        // (The machine is 2 cells long, the bin and the way up its belt another one.)
        expect(lengthOf(mine, g)).toBeGreaterThanOrEqual(3);
        let was = 0;
        for (g.len = f.a; g.len < f.a + f.n; g.len += 0.25) {
          const len = lengthOf(mine, g);
          expect(len).toBeGreaterThanOrEqual(Math.max(was, g.len));
          expect(len).toBeLessThanOrEqual(f.a + f.n);
          was = len;
        }
        g.len = f.a + f.n;
        expect(lengthOf(mine, g)).toBeCloseTo(f.a + f.n);
        if (f.a < 3) seen++;
      }
    }
    expect(seen).toBeGreaterThan(20);
  });
});
