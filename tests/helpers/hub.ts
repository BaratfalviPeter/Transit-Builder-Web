import { CellType, depotCenter, depotEntrance, depotExit, type Station } from '../../src/sim';
import { flatWorld, lastStop, road, row, stop, type P } from './world';
import { World } from './watch';

/** A depot in the middle: three lumber mills bring planks, two factories get them (and make goods). */
export function hubWorld(rot: 0 | 1 | 2 | 3 = 0): { w: World; mills: Station[]; factories: Station[]; depot: Station; ring: P[] } {
  const M = CellType.LumberMill, F = CellType.Factory;
  const at: Array<[P, CellType]> = [
    [[15, 20], M],
    [[35, 20], M],
    [[55, 20], M],
    [[75, 20], F],
    [[15, 70], F],
  ];
  const store = flatWorld(
    100,
    at.map(([p, type]) => ({ at: p, type })),
  );
  const stops = at.map(([p]) => stop(store, p, 'S', 'truck'));
  if (!store.buildDepot(44, 44, rot)) throw new Error('no depot');
  const depot = lastStop(store);
  // A ring road round the depot, its two ends led out to it.
  const R = 8;
  const [cx, cz] = depotCenter(depot).map(Math.round);
  const ring: P[] = [
    [cx - R, cz - R],
    [cx + R, cz - R],
    [cx + R, cz + R],
    [cx - R, cz + R],
  ];
  ring.forEach((p, i) => road(store, p, ring[(i + 1) % 4]));
  const lead = (p: P, other: P) => {
    const dx = Math.sign(p[0] - other[0]), dz = Math.sign(p[1] - other[1]);
    let [x, z] = p;
    while (Math.abs(x - cx) < R && Math.abs(z - cz) < R) {
      x += dx;
      z += dz;
    }
    road(store, p, [x, z]);
  };
  const [e, x] = [depotEntrance(depot), depotExit(depot)];
  lead(e, x);
  lead(x, e);
  // The four stops in the north: both ends of each to one road along them.
  const rows = stops.map(row);
  const zt = rows[0][0][1] + 4;
  for (const r of rows.slice(0, 4)) {
    const [l, q] = [r[0], r[r.length - 1]];
    road(store, l, [l[0] - 1, l[1]], [l[0] - 1, zt]);
    road(store, q, [q[0] + 1, q[1]], [q[0] + 1, zt]);
  }
  road(store, [rows[0][0][0] - 1, zt], [rows[3][rows[3].length - 1][0] + 1, zt]);
  road(store, ring[0], [ring[0][0], zt]);
  road(store, ring[1], [ring[1][0], zt]);
  // The one in the south.
  const [l, q] = [rows[4][0], rows[4][rows[4].length - 1]];
  road(store, l, [l[0] - 1, l[1]], [l[0] - 1, l[1] + 4], [ring[3][0], l[1] + 4]);
  road(store, q, [ring[3][0], q[1]]);
  road(store, ring[3], [ring[3][0], l[1] + 4]);
  return { w: new World(store), mills: stops.slice(0, 3), factories: stops.slice(3), depot, ring };
}
