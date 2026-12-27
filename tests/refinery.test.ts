import { describe, expect, it } from 'vitest';
import { CellType, cityAnchor, oilStub } from '../src/sim';
import { flatWorld, lastStop, line, road, row, stop } from './helpers/world';
import { World } from './helpers/watch';

/** Oil depot – refinery – city, on one road. */
function oilWorld() {
  const store = flatWorld(80, [], (c) => {
    for (let x = 60; x < 70; x++) for (let z = 20; z < 30; z++) c[x][z] = CellType.CityCenter;
  });
  expect(store.buildOilDepot(5, 20, 0, 'oil')).toBeTruthy();
  const depot = lastStop(store);
  expect(store.buildOilDepot(30, 20, 0, 'refinery')).toBeTruthy();
  const refinery = lastStop(store);
  const city = stop(store, cityAnchor(store.getMap(), 'W', 24)!, 'W', 'truck');
  const a = oilStub(depot), b = oilStub(refinery);
  const y = Math.min(a[1], b[1]) - 3;
  const g = row(city).slice().sort((p, q) => p[1] - q[1]);
  const [g0, g5] = [g[0], g[g.length - 1]];
  road(store, a, [a[0], y], [b[0], y], b);
  road(store, [b[0], y], [g0[0], y], g0);
  road(store, g5, [g5[0], g5[1] + 3], [g5[0] - 6, g5[1] + 3], [g5[0] - 6, y]);
  const w = new World(store);
  const feed = () => w.prod.store(depot.id, 'oil', 1, [5, 20]);
  return { w, depot, refinery, city, feed };
}

describe('finomító', () => {
  it.each([false, true])('olaj → benzin → város, nem ragad be (csak tele: %s)', (full) => {
    const { w, depot, refinery, city, feed } = oilWorld();
    const oil = line(w.sim, 'truck', [depot, refinery], 4, full);
    const fuel = line(w.sim, 'truck', [refinery, city], 4, full);
    w.run(280, (_, i) => i % 25 === 0 && feed());
    expect(w.report.collisions).toEqual([]);
    expect(w.report.income[oil.id]).toBeGreaterThan(2000);
    expect(w.report.income[fuel.id]).toBeGreaterThan(2000);
    expect(w.report.worstWait).toBeLessThan(90);
  });

  it('olaj nélkül áll', () => {
    const { w, refinery } = oilWorld();
    w.run(20);
    expect(w.prod.refinery(refinery.id)).toMatchObject({ idle: 'nooil' });
    w.prod.deliver(refinery.id, 'oil', 60);
    w.run(25);
    expect(w.prod.refinery(refinery.id).idle).toBeNull();
    expect(w.prod.stationStock(refinery.id).fuel).toBeGreaterThan(10);
  });
});
