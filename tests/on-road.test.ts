/**
 * The drawn truck (with its dragged trailer) on the drawn road: no part of it
 * hangs over the grass in a bend, a junction or a roundabout.
 */

import { describe, expect, it } from 'vitest';
import { CellType, DIR8, isJunction, TransportSim, type Lane, type TerrainMap, type TruckPose } from '../src/sim';
import { roadRise } from '../src/render/crossings';
import { buildRoads } from '../src/render/roadMesh';
import { trailerYaw, type Drag } from '../src/render/trailerDrag';
import { flatWorld, rail, road, type P } from './helpers/world';

/** This much (cells) nobody sees: the truck is 0.22 wide. */
const SLACK = 0.03;
const MID: P = [24, 24];
const ISLAND = 0.13;
const go = ([x, z]: P, d: number, k: number): P => [x + DIR8[d][0] * k, z + DIR8[d][1] * k];
const cells = (path: readonly P[]) => path.map(([x, z]) => ({ x, z }));

/** Is a point on the asphalt (the road mesh's top sheet), or within `SLACK` of it? */
function asphalt(map: TerrainMap) {
  const p = buildRoads(map, 1).top.pos, half = (map.size - 1) / 2;
  const at = new Map<string, number[][]>();
  for (let i = 0; i < p.length; i += 9) {
    const t = [p[i], p[i + 2], p[i + 3], p[i + 5], p[i + 6], p[i + 8]].map((v) => v + half);
    const xs = [t[0], t[2], t[4]].map(Math.floor), zs = [t[1], t[3], t[5]].map(Math.floor);
    for (let x = Math.min(...xs); x <= Math.max(...xs); x++)
      for (let z = Math.min(...zs); z <= Math.max(...zs); z++) {
        const k = `${x},${z}`;
        at.set(k, [...(at.get(k) ?? []), t]);
      }
  }
  const on = (x: number, z: number) =>
    (at.get(`${Math.floor(x)},${Math.floor(z)}`) ?? []).some((t) => {
      const side = (i: number, j: number) => (t[j] - t[i]) * (z - t[i + 1]) - (t[j + 1] - t[i + 1]) * (x - t[i]);
      const s = [side(0, 2), side(2, 4), side(4, 0)];
      return s.every((v) => v > -1e-6) || s.every((v) => v < 1e-6);
    });
  return ([x, z]: P) => on(x, z) || Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8).some((a) => on(x + Math.cos(a) * SLACK, z + Math.sin(a) * SLACK));
}

/** Drive a route; where (if anywhere) a corner or side of the truck is off the road / over the island. */
function drive(map: TerrainMap, path: readonly P[], island = false): string[] {
  const sim = new TransportSim() as unknown as { laneOf(p: readonly P[], m: TerrainMap): Lane; pose(t: { lane: Lane; s: number }): TruckPose };
  const lane = sim.laneOf(path, map), ok = asphalt(map), drag: { current: Drag | null } = { current: null };
  const off: string[] = [];
  for (let s = 0.8; s < lane.length - 0.6; s += 0.04) {
    const p = sim.pose({ lane, s }), ty = trailerYaw(drag, p, false);
    if (s < 1.5) continue;
    for (const [yaw, along] of [[p.yaw, [-0.05, 0.1, 0.28]], [ty, [-0.63, -0.5, -0.3, -0.1]]] as Array<[number, number[]]>)
      for (const l of along)
        for (const w of [-0.11, 0.11]) {
          const q: P = [p.x + Math.cos(yaw) * l + Math.sin(yaw) * w, p.z - Math.sin(yaw) * l + Math.cos(yaw) * w];
          if (!ok(q) || (island && Math.hypot(q[0] - MID[0], q[1] - MID[1]) < ISLAND - SLACK)) off.push(q.map((v) => v.toFixed(2)).join());
        }
  }
  return off;
}

describe('a kamion és a pótkocsi az úton marad', () => {
  it.each([
    ['derékszögű kanyar', [0, 1]],
    ['45°-os kanyar', [0, 5]],
    ['éles kanyar', [0, 4]],
    ['átlós út sarka', [4, 5]],
    ['T', [0, 1, 2]],
    ['kereszteződés', [0, 1, 2, 3]],
    ['ferde becsatlakozás', [0, 2, 5]],
    ['Y', [1, 6, 7]],
  ])('%s, minden irányban, főúton és földúton', (_, arms) => {
    for (const kind of ['main', 'dirt'] as const) {
      const store = flatWorld(48);
      for (const d of arms) store.buildPath(cells(Array.from({ length: 10 }, (_, k) => go(MID, d, k))), kind, []);
      const map = store.getMap();
      for (const a of arms)
        for (const b of arms)
          if (a !== b) expect(drive(map, [...Array.from({ length: 9 }, (_, k) => go(MID, a, 9 - k)), MID, ...Array.from({ length: 9 }, (_, k) => go(MID, b, k + 1))]), `${kind} ${a} > ${b}`).toEqual([]);
    }
  });

  it.each([[[0, 1, 2]], [[0, 1, 2, 3]]])('kis körforgalom (%j): a szigetre sem hajt rá', (arms) => {
    const store = flatWorld(48);
    for (const d of arms) store.buildPath(cells(Array.from({ length: 10 }, (_, k) => go(MID, d, k))), 'main', []);
    expect(isJunction(store.getMap(), ...(MID as [number, number]))).toBe(true);
    store.setControl(MID[0], MID[1], 'roundabout');
    for (const a of arms)
      for (const b of arms)
        if (a !== b) expect(drive(store.getMap(), [...Array.from({ length: 9 }, (_, k) => go(MID, a, 9 - k)), MID, ...Array.from({ length: 9 }, (_, k) => go(MID, b, k + 1))], true), `${a} > ${b}`).toEqual([]);
  });

  it('nagy körforgalom', () => {
    const store = flatWorld(48);
    expect(store.buildRound(MID[0], MID[1])).toBeTruthy();
    for (let d = 0; d < 4; d++) store.buildPath(cells(Array.from({ length: 8 }, (_, k) => go(MID, d, k + 2))), 'main', []);
    expect(store.getMap().cells[MID[0] + 3][MID[1]]).toBe(CellType.Road);
    for (let a = 0; a < 4; a++)
      for (let b = 0; b < 4; b++)
        if (a !== b) expect(drive(store.getMap(), [...Array.from({ length: 8 }, (_, k) => go(MID, a, 9 - k)), ...Array.from({ length: 8 }, (_, k) => go(MID, b, k + 2))]), `${a} > ${b}`).toEqual([]);
  });

  it.each([
    ['szűk Z', [[14, 20], [24, 20], [24, 21], [34, 21]]],
    ['szűk U', [[14, 20], [24, 20], [24, 22], [14, 22]]],
    ['lépcső', [[14, 16], [18, 16], [18, 18], [20, 18], [20, 20], [22, 20], [22, 30]]],
    ['S', [[14, 20], [22, 20], [26, 24], [34, 24]]],
  ] as Array<[string, P[]]>)('%s oda-vissza', (_, pts) => {
    const path: P[] = [pts[0]];
    for (const q of pts.slice(1))
      for (let l = path[path.length - 1]; l[0] !== q[0] || l[1] !== q[1]; l = path[path.length - 1]) path.push([l[0] + Math.sign(q[0] - l[0]), l[1] + Math.sign(q[1] - l[1])]);
    const store = flatWorld(48);
    store.buildPath(cells(path), 'main', []);
    expect(drive(store.getMap(), path)).toEqual([]);
    expect(drive(store.getMap(), [...path].reverse())).toEqual([]);
  });
});

describe('sínátjáró', () => {
  it('az út egyenletesen emelkedik a sínig, és vissza', () => {
    const store = flatWorld(48);
    road(store, [10, 24], [38, 24]);
    rail(store, [24, 10], [24, 38]);
    const map = store.getMap(), at = (x: number) => roadRise(map, x, 24);
    expect(at(24)).toBeGreaterThan(0.05);
    for (const x of [10, 20, 28, 38]) expect(at(x)).toBe(0);
    // Both sides the same, no step anywhere, and never down again on the way up.
    for (let x = 21; x < 24; x += 0.05) {
      const rise = at(x + 0.05) - at(x);
      expect(rise).toBeGreaterThan(-1e-6);
      expect(rise).toBeLessThan(0.012);
      expect(at(48 - x)).toBeCloseTo(at(x), 2);
    }
  });
});
