import { describe, expect, it } from 'vitest';
import {
  bendReach,
  buildLane,
  CellType,
  highwayPlan,
  HW_VEC,
  hwReach,
  diagLinked,
  interchangeSpot,
  isJunction,
  laneAt,
  mapNet,
  PathPlan,
  roadRoute,
  roundArm,
  TerrainStore,
  tidyDiag,
  type TerrainMap,
} from '../src/sim';
import { buildRoads } from '../src/render/roadMesh';
import { flatWorld, line, rail, random, road, row, stop, type P } from './helpers/world';
import { World } from './helpers/watch';
import { hubWorld } from './helpers/hub';

/** Drag a road from a to b with the planner; null if it says it can't be built. */
function drag(store: TerrainStore, a: P, b: P) {
  const p = new PathPlan();
  if (!p.drawBegin(store.getMap(), { x: a[0], z: a[1] }, CellType.Road)) return null;
  p.drawTo(store.getMap(), { x: b[0], z: b[1] });
  const s = p.getSnapshot();
  return s.blocked || s.previewPath.length < 2 ? null : s;
}

/** The road mesh has no broken points. */
function checkMesh(map: TerrainMap): void {
  const sheets = buildRoads(map, 1);
  for (const k of ['ground', 'top', 'marks', 'props'] as const) expect(sheets[k].pos.every(Number.isFinite), k).toBe(true);
}

describe('úttervező', () => {
  it('kikerüli az épületet, hidat tesz a víz fölé, és a híd járható', () => {
    const store = flatWorld(80, [], (c) => {
      for (let z = 10; z < 28; z++) c[25][z] = CellType.Factory;
      for (let z = 0; z < 80; z++) for (let x = 40; x < 44; x++) c[x][z] = CellType.Water;
    });
    const round = drag(store, [18, 20], [32, 20])!;
    expect(round.previewPath.every((p) => store.getMap().cells[p.x][p.z] !== CellType.Factory)).toBe(true);
    const over = drag(store, [35, 40], [50, 40])!;
    expect(over.spans).toHaveLength(1);
    store.buildPath(over.previewPath, 'main', over.spans);
    expect(store.getMap().structures![0]).toMatchObject({ kind: 'bridge', carries: 'road' });
    expect(roadRoute(store.getMap(), [[35, 40]], [[50, 40]])).toBeTruthy();
  });

  it.each([3, 5])('véletlen építés és bontás a(z) %i-as térképen: ami megépült, az járható', (seed) => {
    const store = new TerrainStore({ seed });
    const rnd = random(seed);
    const pick = (): P => {
      for (;;) {
        const x = 30 + Math.floor(rnd() * 60), z = 30 + Math.floor(rnd() * 60);
        if ([CellType.Empty, CellType.Road, CellType.Forest].includes(store.getMap().cells[x][z])) return [x, z];
      }
    };
    let built = 0;
    for (let i = 0; i < 45; i++) {
      const a = pick(), b = pick();
      if (i % 4 === 3) {
        const roads: P[] = [];
        store.getMap().cells.forEach((r, x) => r.forEach((c, z) => c === CellType.Road && roads.push([x, z])));
        for (let k = 0; k < 3 && roads.length; k++) {
          const [x, z] = roads[Math.floor(rnd() * roads.length)];
          store.bulldoze(x, z);
        }
      } else if (i % 6 === 4) {
        store.buildRound(a[0], a[1]);
      } else {
        const p = drag(store, a, b);
        if (!p) continue;
        store.buildPath(p.previewPath, i % 5 ? 'main' : 'dirt', p.spans);
        built++;
        const map = store.getMap();
        const e = p.previewPath.at(-1)!;
        const route = roadRoute(map, [[a[0], a[1]]], [[e.x, e.z]]);
        expect(route, `${a} -> ${e.x},${e.z}`).toBeTruthy();
        // The trucks' lane along it has no gaps.
        const net = mapNet(map);
        const lane = buildLane(route!, undefined, (x, z) => bendReach(net, x, z), (x, z) => roundArm(map, x, z));
        for (let d = 0.05; d < lane.length; d += 0.05) {
          const [p0, p1] = [laneAt(lane, d - 0.05), laneAt(lane, d)];
          expect(Math.hypot(p1[0] - p0[0], p1[1] - p0[1])).toBeLessThan(0.08);
        }
      }
      expect(tidyDiag(store.getMap())).toBe(store.getMap());
    }
    expect(built).toBeGreaterThan(10);
    checkMesh(store.getMap());
  });

  it.each([3, 4])('véletlen autópályák és csomópontok a(z) %i-as térképen', (seed) => {
    const store = new TerrainStore({ seed });
    const rnd = random(seed * 7);
    const between = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    const clamp = (v: number) => Math.min(113, Math.max(7, v));
    let built = 0;
    for (let i = 0; i < 14; i++) {
      const a = { x: between(8, 112), z: between(8, 112) };
      const b = { x: clamp(a.x + between(-45, 45)), z: clamp(a.z + between(-45, 45)) };
      const plan = new PathPlan();
      plan.begin(store.getMap(), a, CellType.Road, true);
      plan.preview(store.getMap(), b);
      const h = highwayPlan(store.getMap(), plan.getSnapshot().previewPath);
      if (h.problem || !store.buildHighway(h)) continue;
      built++;
      // Driveable both ways, end to end.
      const ends = h.caps.map((c): [number, number] => [c.x, c.z]);
      const far = ends.slice().sort((p, q) => Math.hypot(q[0] - ends[0][0], q[1] - ends[0][1]) - Math.hypot(p[0] - ends[0][0], p[1] - ends[0][1]))[0];
      expect(roadRoute(store.getMap(), [ends[0]], [far])).toBeTruthy();
      expect(roadRoute(store.getMap(), [far], [ends[0]])).toBeTruthy();
      const c = h.cells[between(0, h.cells.length - 1)];
      const spot = interchangeSpot(store.getMap(), c.x, c.z, true);
      if (spot && !spot.problem) expect(store.buildInterchange(spot)).toBeTruthy();
      if (i % 3 === 1) for (let k = 0; k < 4; k++) store.bulldoze(c.x + between(-3, 3), c.z + between(-3, 3));
      const m = store.getMap(), n = m.size;
      expect(tidyDiag(m)).toBe(m);
      for (const [k, d] of m.highway!) {
        const x = Math.floor(k / n), z = k % n, nx = x + HW_VEC[d][0], nz = z + HW_VEC[d][1];
        expect(m.cells[x][z]).toBe(CellType.Road);
        if (d > 3 && m.cells[nx][nz] === CellType.Road) expect(diagLinked(m, x, z, nx, nz)).toBe(true);
        expect(hwReach(m.highway!, n, k)).toBeLessThan(1.81);
      }
    }
    expect(built).toBeGreaterThan(2);
    checkMesh(store.getMap());
  });
});

/** Two mills and two factories round the middle, all their roads meeting there. */
function crossing(build: (store: TerrainStore, c: P) => P[]) {
  const lots: Array<[P, CellType]> = [
    [[10, 10], CellType.LumberMill],
    [[45, 10], CellType.Factory],
    [[10, 45], CellType.LumberMill],
    [[45, 45], CellType.Factory],
  ];
  const store = flatWorld(
    70,
    lots.map(([at, type]) => ({ at, type })),
  );
  const stops = lots.map(([p]) => stop(store, p, 'S', 'truck'));
  const arms = build(store, [31, 32]); // west, east, north, south
  stops.forEach((s, i) => {
    const r = row(s);
    const west = i % 2 === 0;
    const [near, far] = west ? [r[r.length - 1], r[0]] : [r[0], r[r.length - 1]];
    const out = west ? 1 : -1;
    // Both ends of the stop to the middle's nearest arm.
    const z1 = near[1] + (i < 2 ? 4 : -9);
    road(store, near, [near[0] + 2 * out, near[1]], [near[0] + 2 * out, z1]);
    road(store, far, [far[0] - 2 * out, far[1]], [far[0] - 2 * out, z1], [near[0] + 2 * out, z1]);
    road(store, [near[0] + 2 * out, z1], arms[west ? 0 : 1]);
  });
  const w = new World(store);
  for (const [a, b] of [
    [0, 1],
    [0, 3],
    [2, 1],
    [2, 3],
  ])
    line(w.sim, 'truck', [stops[a], stops[b]], 3);
  return w;
}

/** A motorway between a mill and a factory, with a junction half way where a second mill's trucks join. */
function motorway(through: number, joining: number): World {
  const store = flatWorld(140, [
    { at: [12, 40], type: CellType.LumberMill },
    { at: [120, 40], type: CellType.Factory },
    { at: [66, 12], type: CellType.LumberMill },
  ]);
  const [a, b, c] = ([[12, 40], [120, 40], [66, 12]] as P[]).map((at) => stop(store, at, 'S', 'truck'));
  const plan = highwayPlan(store.getMap(), Array.from({ length: 71 }, (_, i) => ({ x: 32 + i, z: 60 })));
  expect(plan.problem).toBeNull();
  store.buildHighway(plan);
  const spot = interchangeSpot(store.getMap(), 66, 60, true);
  expect(spot).not.toBeNull();
  expect(store.buildInterchange(spot!)).toBe(true);
  const roads = (x: number, z: number) => store.getMap().cells[x]?.[z] === CellType.Road;
  // The motorway's ends, and the junction's end towards the second mill.
  const [west, east] = [31, 103].map((x) => [x, [59, 60, 61].find((z) => roads(x, z))!] as P);
  let north: P = [66, 60];
  store.getMap().cells.forEach((r, x) => x > 45 && x < 90 && r.forEach((_, z) => z > 30 && z < north[1] && roads(x, z) && (north = [x, z])));
  for (const [st, to] of [[a, west], [b, east], [c, north]] as const) for (const at of [row(st)[0], row(st)[5]]) road(store, at, [at[0], at[1] + 4], to);
  const w = new World(store);
  line(w.sim, 'truck', [a, b], through);
  line(w.sim, 'truck', [c, b], joining);
  return w;
}

describe('kamionforgalom', () => {
  const middle = (store: TerrainStore, [x, z]: P): P[] => {
    road(store, [x - 6, z], [x + 6, z]);
    return [
      [x - 6, z],
      [x + 6, z],
    ];
  };
  const checked = (w: World) => {
    w.run(180);
    expect(w.report.collisions).toEqual([]);
    expect(w.report.jumps).toEqual([]);
    expect(w.report.faults).toEqual([]);
    expect(w.sim.getSnapshot().noRoute).toEqual([]);
    expect(Object.keys(w.report.payments)).toHaveLength(4);
    expect(w.report.worstWait).toBeLessThan(90);
  };

  it('kereszteződéseken át', () => checked(crossing(middle)));

  it('lámpákkal', () => {
    const w = crossing(middle);
    const m = w.store.getMap();
    let lights = 0;
    m.cells.forEach((r, x) => r.forEach((_, z) => isJunction(m, x, z) && w.store.setControl(x, z, 'light') && lights++));
    expect(lights).toBeGreaterThan(0);
    checked(w);
  });

  it('elsőbbségadás táblákkal', () => {
    const w = crossing(middle);
    const m = w.store.getMap();
    let signs = 0;
    m.cells.forEach((r, x) => r.forEach((_, z) => isJunction(m, x, z) && [-1, 1].forEach((d) => w.store.setControl(x, z + d, 'yield') && signs++)));
    expect(signs).toBeGreaterThan(0);
    checked(w);
  });

  it('az elsőbbségadás táblánál csak akkor áll meg, ha jön valaki; a STOP-nál mindig', () => {
    // How slow a truck gets at a sign on its way, with `others` crossing before it.
    const slowest = (kind: 'yield' | 'stop' | null, others = 0) => {
      const store = flatWorld(80, [
        { at: [12, 20], type: CellType.LumberMill },
        { at: [60, 20], type: CellType.Factory },
        { at: [36, 8], type: CellType.LumberMill },
        { at: [36, 60], type: CellType.Factory, side: 'N' },
      ]);
      const [a, b, c, d] = [stop(store, [12, 20], 'S', 'truck'), stop(store, [60, 20], 'S', 'truck'), stop(store, [36, 8], 'S', 'truck'), stop(store, [36, 60], 'N', 'truck')];
      const [A, B, C, D] = [a, b, c, d].map(row), z = A[0][1], x = C[5][0] + 3;
      road(store, A.at(-1)!, B[0]);
      road(store, B.at(-1)!, [B.at(-1)![0] + 2, z], [B.at(-1)![0] + 2, z + 8], [A[0][0] - 2, z + 8], [A[0][0] - 2, z], A[0]);
      road(store, C.at(-1)!, [x, C[0][1]], [x, D[0][1]], D.at(-1)!);
      road(store, C[0], [C[0][0] - 2, C[0][1]], [C[0][0] - 2, D[0][1]], D[0]);
      const w = new World(store);
      expect(isJunction(store.getMap(), x, z)).toBe(true);
      if (kind) expect(store.setControl(x - 1, z, kind)).toBe(true);
      const l = line(w.sim, 'truck', [a, b], others ? 4 : 1);
      if (others) line(w.sim, 'truck', [c, d], others);
      let v = Infinity;
      w.run(others ? 400 : 150, () => {
        for (const t of w.sim.allTrucks()) {
          const p = w.sim.pose(t);
          if (t.lineId === l.id && t.state === 'drive' && p && Math.abs(p.front[1] - z) < 0.4 && Math.cos(p.yaw) > 0.9 && p.front[0] > x - 1.8 && p.front[0] < x) v = Math.min(v, t.v);
        }
      });
      expect(w.report.collisions).toEqual([]);
      return v;
    };
    expect(slowest('yield')).toBeCloseTo(slowest(null), 1);
    expect(slowest('yield')).toBeGreaterThan(1);
    expect(slowest('stop')).toBe(0);
    expect(slowest('yield', 12)).toBeLessThan(0.2);
  });

  it('nagy körforgalmon át', () =>
    checked(
      crossing((store, [x, z]) => {
        expect(store.buildRound(x, z)).toBeTruthy();
        road(store, [x - 6, z], [x - 2, z]);
        road(store, [x + 2, z], [x + 6, z]);
        return [
          [x - 6, z],
          [x + 6, z],
        ];
      }),
    ));

  it.each([
    [20, 10],
    [24, 14],
    [30, 30],
  ])('autópályán, túlterhelve is (%i + %i kamion): besorolás, előzés, vissza a pálya vége előtt', (through, joining) => {
    const w = motorway(through, joining);
    let overtaking = 0;
    w.run(200, () => {
      for (const t of w.sim.allTrucks()) if ((t.lat ?? 0) < -0.3) overtaking++;
    });
    expect(overtaking).toBeGreaterThan(0);
    expect(w.report.collisions).toEqual([]);
    expect(w.report.jumps).toEqual([]);
    expect(w.report.faults).toEqual([]);
    expect(w.report.worstWait).toBeLessThan(60);
    expect(Object.keys(w.report.payments)).toHaveLength(2);
  });

  it('menet közben elbontott út: kerülnek vagy megállnak, nem mennek át a füvön', () => {
    const { w, mills, factories, depot, ring } = hubWorld();
    for (const m of mills) line(w.sim, 'truck', [m, depot], 3);
    for (const f of factories) line(w.sim, 'truck', [depot, f], 3);
    const [x, z] = [ring[1][0], ring[1][1] + 6];
    w.run(180, (_, i) => {
      if (i % 1200 === 800) {
        w.store.bulldoze(x, z);
        expect(w.store.getMap().cells[x][z]).toBe(CellType.Empty);
      }
      if (i % 1200 === 1000) road(w.store, [x, z - 1], [x, z + 1]);
    });
    expect(w.report.faults).toEqual([]);
    expect(w.report.collisions).toEqual([]);
  });

  it('ha közvetlenül a kamion előtt bontják el az utat, megáll előtte', () => {
    const store = flatWorld(80, [
      { at: [12, 20], type: CellType.LumberMill },
      { at: [60, 20], type: CellType.Factory },
    ]);
    const a = stop(store, [12, 20], 'S', 'truck');
    const b = stop(store, [60, 20], 'S', 'truck');
    const [A, B] = [row(a), row(b)];
    road(store, A.at(-1)!, B[0]);
    // A way back round the south, so that both ends of both stops are joined.
    road(store, B.at(-1)!, [B.at(-1)![0] + 2, B[0][1]], [B.at(-1)![0] + 2, B[0][1] + 8], [A[0][0] - 2, A[0][1] + 8], [A[0][0] - 2, A[0][1]], A[0]);
    const w = new World(store);
    line(w.sim, 'truck', [a, b], 2);
    const z = A[0][1];
    let cut: number | null = null;
    for (let i = 0; i < 600 && cut === null; i++) {
      w.run(0.1);
      for (const t of w.sim.allTrucks()) {
        const p = w.sim.pose(t);
        if (t.state === 'drive' && p && Math.abs(p.front[1] - z) < 0.5 && p.front[0] > 30 && p.front[0] < 45) cut = Math.round(p.front[0]) + 4;
      }
    }
    expect(cut).not.toBeNull();
    store.bulldoze(cut!, z);
    expect(store.getMap().cells[cut!][z]).toBe(CellType.Empty);
    w.run(60);
    expect(w.report.faults).toEqual([]);
    expect(w.report.collisions).toEqual([]);
  });
});

describe('bontás', () => {
  const world = () => {
    const store = flatWorld(30);
    rail(store, [15, 4], [15, 26]);
    road(store, [5, 15], [25, 15]);
    road(store, [8, 10], [8, 20]);
    expect(store.setControl(8, 15, 'light')).toBe(true);
    return store;
  };
  const cell = (s: TerrainStore, x: number, z: number) => s.getMap().cells[x][z];

  it('a főút egyből eltűnik, nem lesz belőle földút', () => {
    const store = world();
    store.bulldoze(20, 15);
    expect(cell(store, 20, 15)).toBe(CellType.Empty);
    expect(store.getMap().dirt?.size ?? 0).toBe(0);
  });

  it('végighúzva az út a lámpával együtt megy, a keresztező sín marad', () => {
    const store = world(), net = store.getMap().railNet;
    for (let x = 5; x <= 25; x++) store.bulldoze(x, 15, 'road');
    for (let x = 5; x <= 25; x++) expect(cell(store, x, 15)).toBe(x === 15 ? CellType.Rail : CellType.Empty);
    expect(store.getMap().controls?.size ?? 0).toBe(0);
    expect(store.getMap().railNet).toBe(net);
  });

  it('a sínen végighúzva a keresztező út marad', () => {
    const store = world();
    for (let z = 4; z <= 26; z++) store.bulldoze(15, z, 'rail');
    expect(cell(store, 15, 15)).toBe(CellType.Road);
    expect(cell(store, 15, 10)).toBe(CellType.Empty);
  });

  it('egy kattintás csak a lámpát szedi le', () => {
    const store = world();
    store.bulldoze(8, 15);
    expect(cell(store, 8, 15)).toBe(CellType.Road);
    store.bulldoze(8, 15);
    expect(cell(store, 8, 15)).toBe(CellType.Empty);
  });
});
