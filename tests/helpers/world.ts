/**
 * Small, flat test worlds: a blank map with a few industries on it, built up
 * with the game's own tools (stops, planned roads and tracks, lines).
 */

import {
  CellType,
  findTrackPath,
  geomOf,
  planRail,
  stationGeom,
  TerrainStore,
  type Side,
  type Station,
  type TerrainMap,
  type TransportSim,
  type Line,
  type LineKind,
} from '../../src/sim';

export type P = readonly [number, number];

/** An industry to put on the blank map: its anchor, its kind, the side its lot is laid out for. */
export interface Lot {
  at: P;
  type: CellType;
  side?: Side;
}

/** A blank, flat, square map with only the given industries (and `edit`s to its cells) on it. */
export function flatWorld(size: number, lots: readonly Lot[] = [], edit?: (cells: CellType[][]) => void): TerrainStore {
  const store = new TerrainStore({ seed: 1, size });
  const m = store.getMap();
  const cells = Array.from({ length: m.size }, () => Array<CellType>(m.size).fill(CellType.Empty));
  for (const { at, type, side = 'S' } of lots) {
    const { platform } = stationGeom(at, side);
    const x0 = Math.min(...platform.map((p) => p[0]));
    const zs = platform.map((p) => p[1]);
    const z0 = side === 'S' ? Math.min(...zs) - 6 : Math.max(...zs) + 1;
    for (let x = x0; x < x0 + 6; x++) for (let z = z0; z < z0 + 6; z++) cells[x][z] = CellType.IndustryLot;
    cells[at[0]][at[1]] = type;
  }
  edit?.(cells);
  store.load({
    ...m,
    cells,
    heights: m.heights.map((r) => r.map(() => 0)),
    stations: [],
    structures: [],
    railNet: { edges: [], nextId: 1 },
    cleared: new Set(),
    dirt: new Set(),
    highway: new Map(),
    ramps: new Set(),
    controls: new Map(),
    pipes: [],
    signals: [],
  });
  return store;
}

const must = (ok: unknown, what: string) => {
  if (!ok) throw new Error(`test world: ${what}`);
};

/** Build a road through the given points; throws if it can't be built. */
export function road(store: TerrainStore, ...pts: P[]): void {
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    if (a[0] === b[0] && a[1] === b[1]) continue;
    const r = findTrackPath(store.getMap(), { x: a[0], z: a[1] }, { x: b[0], z: b[1] }, CellType.Road, { spans: false });
    must(!r.blocked, `no road ${a} -> ${b}`);
    store.buildPath(r.path, 'main', []);
  }
}

/** Build a track between two points; throws if it can't be built. */
export function rail(store: TerrainStore, a: P, b: P): void {
  const p = planRail(store.getMap(), { x: a[0], z: a[1] }, { x: b[0], z: b[1] });
  must(!p.blocked, `no track ${a} -> ${b}: ${p.reason}`);
  store.buildRail(p);
}

/** Build a stop and return it. */
export function stop(store: TerrainStore, at: P, side: Side, kind: 'truck' | 'rail', ext = 0): Station {
  must(store.buildStation(at, side, kind, ext), `no ${kind} stop at ${at}`);
  return lastStop(store);
}

export const lastStop = (store: TerrainStore): Station => store.getMap().stations!.at(-1)!;

/** A stop's road / track cells, west to east. */
export const row = (s: Station): P[] => geomOf(s).track.slice().sort((a, b) => a[0] - b[0]);

/** Start a line. */
export function line(sim: TransportSim, kind: LineKind, stops: readonly Station[], vehicles: number, fullLoad = false): Line {
  sim.startDraft(kind);
  for (const s of stops) sim.addDraftStop(s.id);
  const l = sim.finishDraft();
  if (!l) throw new Error('test world: no line');
  sim.setVehicles(l.id, vehicles);
  if (fullLoad) sim.setFullLoad(l.id, true);
  return l;
}

/** Same pseudo-random numbers on every run. */
export function random(seed: number): () => number {
  let q = seed * 97 + 5;
  return () => (q = (q * 16807) % 2147483647) / 2147483647;
}

export const count = (map: TerrainMap, t: CellType): number => map.cells.flat().filter((c) => c === t).length;
