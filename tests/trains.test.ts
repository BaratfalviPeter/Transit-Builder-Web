import { describe, expect, it } from 'vitest';
import { CellType } from '../src/sim';
import { flatWorld, line, rail, road, row, stop, type P } from './helpers/world';
import { World } from './helpers/watch';
import { locate } from '../src/sim/rail';
import { forEachSample } from '../src/sim/railNet';

/** A one-way ring: mill – factory along the top, another mill at the bottom; signals all round. */
function ring() {
  const store = flatWorld(100, [
    { at: [24, 20], type: CellType.LumberMill },
    { at: [60, 20], type: CellType.Factory },
    { at: [42, 60], type: CellType.LumberMill, side: 'N' },
  ]);
  const a = stop(store, [24, 20], 'S', 'rail', 1);
  const b = stop(store, [60, 20], 'S', 'rail', 1);
  const c = stop(store, [42, 60], 'N', 'rail', 1);
  const [A, B, C] = [a, b, c].map(row);
  const end = (r: P[]) => r[r.length - 1];
  const [xe, xw] = [end(B)[0] + 6, A[0][0] - 6];
  rail(store, end(A), B[0]);
  rail(store, end(B), [xe, 40]);
  rail(store, [xe, 40], end(C));
  rail(store, C[0], [xw, 40]);
  rail(store, [xw, 40], A[0]);
  const z = A[0][1];
  for (const [x, y] of [
    [42, z + 0.3],
    [xe - 0.3, 38],
    [xw + 0.3, 40],
    [54, z + 0.3],
    [34, C[0][1] - 0.3],
  ])
    store.placeSignal(x, y);
  expect(store.getMap().signals!.length).toBeGreaterThan(3);
  const w = new World(store);
  const l1 = line(w.sim, 'rail', [a, b], 2);
  const l2 = line(w.sim, 'rail', [c, b], 2);
  return { w, z, l1, l2 };
}

describe('vonatok', () => {
  it('a hálózat minden pontján megtalálja a sínt, mellette nem', () => {
    const net = ring().w.store.getMap().railNet!;
    let n = 0;
    for (const e of net.edges)
      forEachSample(e.pts, 0.5, (x, z, tx, tz) => {
        for (const side of [-0.07, 0, 0.07]) {
          const p = locate(net, x - tz * side, z + tx * side, tx, tz);
          expect(p, `${x},${z}`).not.toBeNull();
          // (At a switch another track, laid the other way, may lie just as near.)
          if (p!.edge !== e.id) continue;
          expect(p!.fwd).toBe(true);
          n++;
        }
        expect(locate(net, x, z, -tz, tx)).toBeNull(); // across it
      });
    expect(n).toBeGreaterThan(300);
    expect(locate(net, 42, 45, 1, 0)).toBeNull(); // the middle of the ring
  });

  it('jelzős körpályán négy vonat ütközés nélkül jár', () => {
    const { w, l1, l2 } = ring();
    w.run(240);
    expect(w.report.collisions).toEqual([]);
    expect(w.report.jumps).toEqual([]);
    expect(w.report.faults).toEqual([]);
    expect(w.report.payments[l1.id]).toBeGreaterThan(0);
    expect(w.report.payments[l2.id]).toBeGreaterThan(0);
  });

  it('a jelzőnél alvó vonat pontosan akkor indul, amikor az is indulna, amelyik minden lépésben újra próbál', () => {
    const [w, all] = [ring().w, ring().w];
    let slept = 0;
    for (let i = 0; i < 4000; i++) {
      for (const t of all.sim.allTrains()) t.sleep = undefined; // (this one asks every step)
      w.run(0.05);
      all.run(0.05);
      slept += w.sim.allTrains().filter((t) => t.sleep).length;
      const where = (x: World) => x.sim.allTrains().map((t) => [t.s, t.v, t.limit, t.state]);
      expect(where(w)).toEqual(where(all));
    }
    expect(slept).toBeGreaterThan(100);
  });

  it('ha menet közben átépítik a pályát, akkor sem mennek egymásba', () => {
    const { w, z } = ring();
    let edits = 0;
    w.run(200, (_, i) => {
      if (i % 400 !== 399) return;
      const x = 40 + ((edits * 7) % 10);
      const before = w.store.getMap();
      try {
        rail(w.store, [x, z], [x + 5, z + 4]); // a siding out of the line
      } catch {
        w.store.bulldoze(x + 5, z + 4);
      }
      if (w.store.getMap() !== before) edits++;
    });
    expect(edits).toBeGreaterThan(2);
    expect(w.report.collisions).toEqual([]);
    expect(w.report.faults).toEqual([]);
    expect(w.report.jumps).toEqual([]);
  });

  it('szintbeli kereszteződés: vonat és kamion nem ütközik, és nem várnak egymásra örökké', () => {
    const store = flatWorld(100, [
      { at: [24, 20], type: CellType.LumberMill },
      { at: [60, 20], type: CellType.Factory },
      { at: [42, 60], type: CellType.LumberMill, side: 'N' },
      { at: [44, 12], type: CellType.LumberMill },
      { at: [44, 42], type: CellType.Factory, side: 'N' },
    ]);
    const a = stop(store, [24, 20], 'S', 'rail');
    const b = stop(store, [60, 20], 'S', 'rail');
    const [A, B] = [row(a), row(b)];
    const [aw, ae, bw, be] = [A[0], A[A.length - 1], B[0], B[B.length - 1]];
    rail(store, ae, bw);
    rail(store, be, [be[0] + 6, 44]);
    rail(store, [be[0] + 6, 44], [44, 54]);
    rail(store, [44, 54], [aw[0] - 6, 44]);
    rail(store, [aw[0] - 6, 44], aw);
    const t1 = stop(store, [44, 12], 'S', 'truck');
    const t2 = stop(store, [44, 42], 'N', 'truck');
    const [T1, T2] = [row(t1), row(t2)];
    // One road down each side, over the track.
    road(store, T1[0], [T1[0][0] - 1, T1[0][1]], [T1[0][0] - 1, T2[0][1]], T2[0]);
    const [r1, r2] = [T1[T1.length - 1], T2[T2.length - 1]];
    road(store, r1, [r1[0] + 1, r1[1]], [r1[0] + 1, r2[1]], r2);
    const w = new World(store);
    const rails = line(w.sim, 'rail', [a, b], 1);
    const trucks = line(w.sim, 'truck', [t1, t2], 5);
    w.run(240);
    expect(w.report.collisions).toEqual([]);
    expect(w.report.faults).toEqual([]);
    expect(w.report.payments[rails.id]).toBeGreaterThan(1);
    expect(w.report.payments[trucks.id]).toBeGreaterThan(3);
    expect(w.report.worstWait).toBeLessThan(60);
  });

  it('fordítóhurok nélkül nincs út (a vonat nem tolat)', () => {
    const store = flatWorld(100, [
      { at: [24, 20], type: CellType.LumberMill },
      { at: [60, 20], type: CellType.Factory },
    ]);
    const a = stop(store, [24, 20], 'S', 'rail');
    const b = stop(store, [60, 20], 'S', 'rail');
    rail(store, row(a).at(-1)!, row(b)[0]);
    const w = new World(store);
    const l = line(w.sim, 'rail', [a, b], 1);
    w.run(30);
    expect(w.sim.getSnapshot().noRoute).toContain(l.id);
  });
});
