import { describe, expect, it } from 'vitest';
import { AlertCenter, CellType, CityDevelopment, CLEAR_DAYS, ContractBoard, findProblems, GameState, MAX_ACTIVE, MAX_OFFERS, REP_BONUS, type Problem } from '../src/sim';
import { World } from './helpers/watch';
import { flatWorld, line, random, road, row, stop } from './helpers/world';

const month = (n: number) => Date.UTC(1970, n, 1);
const map = flatWorld(20).getMap();

/** A board that delivers 60 planks a month to the city, `n` months on. */
function board(n: number, seed = 3) {
  const b = new ContractBoard(random(seed));
  for (let i = 1; i <= n; i++) {
    b.delivered('plank', 60, 'city');
    b.closeMonth(month(i), map);
  }
  return b;
}

describe('szerződések', () => {
  it('ajánlat csak annak jön, aki már szállított, és nem gyűlik fel', () => {
    const none = new ContractBoard(random(1));
    for (let i = 1; i < 8; i++) none.closeMonth(month(i), map);
    expect(none.getSnapshot().offers).toHaveLength(0);
    for (let n = 1; n < 12; n++) {
      const { offers } = board(n).getSnapshot();
      expect(offers.length).toBeGreaterThan(0);
      expect(offers.length).toBeLessThanOrEqual(MAX_OFFERS);
      // Two open orders never ask for the same thing.
      expect(new Set(offers.map((o) => o.item + o.to)).size).toBe(offers.length);
    }
  });

  it('időre teljesítve jutalmat, késve kötbért ad, és változik a hírnév', () => {
    const b = board(1);
    const settled: Array<[number, boolean]> = [];
    b.onSettle = (c, ok) => settled.push([c.id, ok]);
    const o = b.getSnapshot().offers[0];
    expect(b.accept(o.id, month(1))).toBe(true);
    b.delivered(o.item, o.amount - 1, o.to);
    expect(b.getSnapshot().active[0].done).toBe(o.amount - 1);
    b.delivered(o.item, 5, o.to === 'city' ? 'plant' : 'city'); // elsewhere: doesn't count
    expect(settled).toEqual([]);
    b.delivered(o.item, 1, o.to);
    expect(settled).toEqual([[o.id, true]]);
    expect(b.getSnapshot()).toMatchObject({ active: [], rep: 1, filled: 1 });

    b.delivered('plank', 60, 'city');
    b.closeMonth(month(2), map);
    const late = b.getSnapshot().offers[0];
    b.accept(late.id, month(2));
    b.advance(b.getSnapshot().active[0].until - 1);
    expect(settled).toHaveLength(1);
    b.advance(month(2 + late.months));
    expect(settled[1]).toEqual([late.id, false]);
    expect(b.getSnapshot()).toMatchObject({ rep: 0, failed: 1 });
  });

  it('egyszerre legfeljebb három vállalható, a lejárt ajánlat eltűnik', () => {
    const b = board(1);
    for (let i = 2; i < 20; i++) {
      for (const o of b.getSnapshot().offers) b.accept(o.id, month(i));
      expect(b.getSnapshot().active.length).toBeLessThanOrEqual(MAX_ACTIVE);
      b.closeMonth(month(i), map);
    }
    expect(b.getSnapshot().active).toHaveLength(MAX_ACTIVE);
    const old = board(1).getSnapshot().offers[0];
    const c = board(4);
    expect(c.getSnapshot().offers.some((o) => o.id === old.id)).toBe(false);
  });

  it('mentve és visszatöltve ugyanott folytatódik; szerződés előtti mentés is betölthető', () => {
    const b = board(3);
    b.accept(b.getSnapshot().offers[0].id, month(3));
    const s = JSON.parse(JSON.stringify(b.exportState()));
    const c = new ContractBoard(random(1));
    c.importState(s);
    expect(c.exportState()).toEqual(b.exportState());
    c.importState(undefined);
    expect(c.getSnapshot()).toMatchObject({ offers: [], active: [], rep: 0 });
  });

  it('a jutalom és a kötbér a könyvelésbe kerül (mínuszba is vihet)', () => {
    const g = new GameState(1000);
    g.settleContract(500);
    g.settleContract(-2000);
    expect(g.getMoney()).toBe(-500);
    expect(g.getSnapshot().month.contracts).toBe(-1500);
    expect(REP_BONUS).toBeGreaterThan(0);
  });
});

describe('jelzések', () => {
  const p = (over: Partial<Problem> = {}): Problem => ({ key: 'a', icon: '⚙️', text: 'A gyár áll', hint: '', tone: 'bad', after: 10, ...over });

  it('csak azt jelzi, ami tartósan fennáll, egyszer szól, és ha megoldódott, eltűnik', () => {
    const c = new AlertCenter();
    for (let d = 0; d < 10; d++) c.update(d, [p()]);
    expect(c.getSnapshot()).toEqual({ alerts: [], toasts: [] });
    for (let d = 10; d < 40; d++) c.update(d, [p()]);
    expect(c.getSnapshot().alerts).toHaveLength(1);
    expect(c.getSnapshot().toasts).toHaveLength(1);
    for (let d = 40; d < 42 + CLEAR_DAYS; d++) c.update(d, []);
    expect(c.getSnapshot().alerts).toHaveLength(0);
  });

  it('az elrejtett jelzés nem jön vissza, amíg meg nem oldódik', () => {
    const c = new AlertCenter();
    for (let d = 0; d < 20; d++) c.update(d, [p()]);
    c.mute('a');
    for (let d = 20; d < 30; d++) c.update(d, [p()]);
    expect(c.getSnapshot().alerts).toHaveLength(0);
    for (let d = 30; d < 40; d++) c.update(d, []);
    for (let d = 40; d < 60; d++) c.update(d, [p()]);
    expect(c.getSnapshot().alerts).toHaveLength(1);
  });

  it('a deszka nélkül maradt gyárat és az út nélküli járatot megtalálja', () => {
    const store = flatWorld(60, [
      { at: [10, 20], type: CellType.LumberMill },
      { at: [40, 20], type: CellType.Factory },
    ]);
    const a = stop(store, [10, 20], 'S', 'truck'), b = stop(store, [40, 20], 'S', 'truck');
    const w = new World(store);
    const l = line(w.sim, 'truck', [a, b], 2);
    const city = new CityDevelopment(store.getMap()).getSnapshot();
    const keys = () => findProblems({ map: store.getMap(), transport: w.sim, production: w.prod, city, history: [] }).map((q) => q.key);
    w.run(10);
    expect(keys()).toContain(`route ${l.id}`);
    expect(keys()).toContain('input 40,20');
    const [A, B] = [row(a), row(b)];
    const z = A[0][1];
    road(store, A[5], B[0]);
    road(store, B[5], [50, z], [50, z + 5], [4, z + 5], [4, z], A[0]);
    // (The factory uses the planks up faster than two trucks bring them: only look while it has some.)
    let fed = false;
    w.run(150, (_, i) => {
      if (i % 20 === 0 && !keys().includes('input 40,20')) fed = true;
    });
    expect(keys()).not.toContain(`route ${l.id}`);
    expect(fed).toBe(true);
  });
});

