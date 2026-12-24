import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gunzipSync } from 'node:zlib';
import { CellType, CityDevelopment, geomOf, lineUse, mapOf, migrate, stationProblem, TransportSim } from '../src/sim';
import { ProductionSim } from '../src/sim/production';
import { World } from './helpers/watch';
import { flatWorld, line, road, row, stop } from './helpers/world';

describe('kamionrakodó', () => {
  it('sok kamionnal is folyik a forgalom: legalább havi 5 beállás udvaronként, ütközés és beragadás nélkül', () => {
    const store = flatWorld(60, [
      { at: [10, 20], type: CellType.LumberMill },
      { at: [40, 20], type: CellType.Factory },
    ]);
    const a = stop(store, [10, 20], 'S', 'truck'), b = stop(store, [40, 20], 'S', 'truck');
    const [A, B] = [row(a), row(b)];
    const z = A[0][1];
    road(store, A[5], B[0]);
    road(store, B[5], [50, z], [50, z + 5], [4, z + 5], [4, z], A[0]);
    const w = new World(store);
    const l = line(w.sim, 'truck', [a, b], 16);
    let docked = 0;
    const phase = new Map<number, string>();
    w.run(350, (t) => {
      for (const k of w.sim.allTrucks()) {
        const p = k.depot?.phase ?? '';
        if (t > 150 && p === 'load' && phase.get(k.id) !== 'load') docked++;
        phase.set(k.id, p);
      }
    });
    expect(w.report.collisions).toEqual([]);
    expect(w.report.jumps).toEqual([]);
    expect(w.report.worstWait).toBeLessThan(60);
    // (Two yards, 200 days.) Before two trucks could work in a yard at once: 4.
    expect((docked / 2 / 200) * 30).toBeGreaterThan(5);
    const use = lineUse(w.sim.lineStats(l.id).month)!;
    expect(use.held).toBeGreaterThan(0.05);
    expect(use.loaded).toBeGreaterThan(0.2);
    expect(use.loaded).toBeLessThan(0.8);
    expect(w.sim.trafficCells().some((c) => c.held > 0.3)).toBe(true);
  }, 30_000);

  // A real, crowded network (map 3, 33 trucks, three lines through one yard): it
  // used to lock up for good, the same truck getting every deadlock pass.
  it('zsúfolt, valódi hálózaton sem ragad be senki végleg, és a sor nem áll bele a kereszteződésbe', () => {
    const d = migrate(JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/busy-network.json.gz', import.meta.url))).toString()))!;
    const map = mapOf(d);
    const sim = new TransportSim(), prod = new ProductionSim(), city = new CityDevelopment(map);
    city.importState(d.city, map);
    prod.importState(d.production);
    sim.reset(d.lines);
    let worst = 0, paid = 0, blocking = 0;
    for (let i = 0; i < 230 * 20; i++) {
      prod.tick(0.05, map);
      sim.tick(0.05, map, prod, () => paid++, city);
      for (const t of sim.allTrucks()) {
        worst = Math.max(worst, t.blocked);
        // Standing (for a while) in a junction it reserved: nobody can cross it.
        if (t.state === 'drive' && t.v < 0.05 && t.blocked > 2 && t.holds.length && t.s < t.holdUntil) blocking += 0.05;
      }
    }
    expect(worst).toBeLessThan(90);
    expect(paid).toBeGreaterThan(70);
    // (Before the ones waiting for a full yard kept clear of the junction by it: hundreds of seconds.)
    expect(blocking).toBeLessThan(15);
  }, 30_000);

  it('nem rakható le, ha az egyik végéhez nem férne oda út', () => {
    const at = [20, 20] as const;
    const free = flatWorld(50, [{ at, type: CellType.LumberMill }]);
    expect(stationProblem(free.getMap(), at, 'S', 0, true)).toBeNull();
    const track = row(stop(free, at, 'S', 'truck'));
    const lake = flatWorld(50, [{ at, type: CellType.LumberMill }], (cells) => {
      cells[track[0][0] - 1][track[0][1]] = CellType.Water;
    });
    expect(stationProblem(lake.getMap(), at, 'S', 0, true)).toMatch(/nem férne oda út/);
    // A railway station needs no such thing.
    expect(stationProblem(lake.getMap(), at, 'S')).toBeNull();
    expect(geomOf({ id: 0, anchor: [20, 20], side: 'S', kind: 'truck', yard: true }).track).toHaveLength(6);
  });
});
