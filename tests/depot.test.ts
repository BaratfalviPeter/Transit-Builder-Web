import { describe, expect, it } from 'vitest';
import { DEPOT_CAPACITY, lineItems } from '../src/sim';
import { hubWorld } from './helpers/hub';
import { line } from './helpers/world';

/** The hub with a line to each mill and factory (goods come back on the factories' lines). */
function hub(trucks: number, fullLoad = false) {
  const h = hubWorld();
  const { sim } = h.w;
  const bring = h.mills.map((m, i) => line(sim, 'truck', [m, h.depot], trucks, fullLoad && i === 0));
  const take = h.factories.map((f) => line(sim, 'truck', [h.depot, f], trucks, fullLoad));
  return { ...h, bring, take };
}

describe('raktár', () => {
  it('átrakás: a deszka a raktáron át a gyárakba jut, ütközés nélkül', () => {
    const { w, take } = hub(4);
    w.run(200);
    expect(w.report.collisions).toEqual([]);
    expect(w.report.jumps).toEqual([]);
    expect(w.report.faults).toEqual([]);
    for (const l of take) expect(w.report.payments[l.id]).toBeGreaterThan(0);
    expect(w.sim.getSnapshot().noRoute).toEqual([]);
  });

  it('a korlát fölé nem kerül áru, és a deszkának marad hely', () => {
    const { w, depot, take } = hub(4);
    w.store.setDepotLimit(depot.id, 'goods', 100);
    w.prod.store(depot.id, 'goods', 95, [15, 70], 0);
    w.run(280, () => {
      const s = w.prod.stationStock(depot.id);
      expect(s.goods ?? 0).toBeLessThanOrEqual(100);
      expect(w.prod.stationTotal(depot.id)).toBeLessThanOrEqual(DEPOT_CAPACITY);
    });
    for (const l of take) expect(w.report.payments[l.id]).toBeGreaterThan(1);
  });

  it('teli raktár: senki nem áll meg miatta, a jármű jelez, és az áru nem tűnik el', () => {
    const { w, depot } = hub(4, true);
    w.prod.store(depot.id, 'goods', DEPOT_CAPACITY, [15, 70], 0);
    w.run(150);
    expect(w.prod.stationTotal(depot.id)).toBe(DEPOT_CAPACITY);
    expect(w.sim.allTrucks().every((t) => t.full)).toBe(true);
    expect(w.report.worstWait).toBeLessThan(60);
    expect(w.report.collisions).toEqual([]);
    // Room again: the marks go, the planks come.
    w.prod.discard(depot.id, 'goods', 100);
    w.run(180);
    expect(w.prod.stationStock(depot.id).goods).toBeGreaterThanOrEqual(100);
    expect(w.report.payments).not.toEqual({});
  });

  it('ami közben nem fér be, azt a kamion visszaviszi, ahol felrakta', () => {
    const { w, mills, depot } = hub(0);
    const l = line(w.sim, 'truck', [mills[0], depot], 1);
    w.prod.giveBack(mills[0].id, 'plank', 20);
    const truck = () => w.sim.allTrucks().find((t) => t.lineId === l.id)!;
    w.run(20);
    const load = truck().cargo.plank ?? 0;
    expect(load).toBeGreaterThan(0);
    w.prod.store(depot.id, 'goods', DEPOT_CAPACITY, [0, 0], 0);
    let marked = false;
    for (let i = 0; i < 200 && (truck().cargo.plank ?? 0) > 0; i++) {
      w.run(1);
      marked ||= !!truck().full;
    }
    expect(marked).toBe(true);
    expect(truck().cargo.plank ?? 0).toBe(0);
    expect(w.prod.stationStock(mills[0].id).plank).toBeGreaterThanOrEqual(load);
  });

  it('a járat nem viszi, amit kikapcsoltak', () => {
    const { w, depot, take } = hub(2);
    expect(lineItems(w.store.getMap(), take[0])).toEqual(['plank', 'goods']);
    for (const l of take) w.sim.setCarries(l.id, 'goods', false);
    w.run(200, () => expect(w.sim.allTrucks().some((t) => t.cargo.goods)).toBe(false));
    expect(w.prod.stationStock(depot.id).goods ?? 0).toBe(0);
  });
});
