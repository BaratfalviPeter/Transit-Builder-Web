/**
 * roadShape — where a diagonal road may go, and how roads curve.
 *
 * A 45° bend (diagonal ↔ straight) is a real arc: its tangents reach out from
 * the bend cell towards both neighbours, as far as there is plain road
 * (`bendReach`). The road's surface (roadMesh) and the trucks' lanes
 * (transport `buildLane`) both follow it, so it is worked out here once, on a
 * `RoadNet`: the built network (`mapNet`) or a planned route (`routeNet`).
 */

import { hwAt, isRamp, roadLinked } from './highway';
import { hasRailAt } from './railNet';
import { diagCells, diagLinked, diagKey, DIR8, opp8 } from './roadDiag';
import { stationAt } from './stations';
import { roadLinkDir, structureAt, trenchAt } from './structures';
import { cellKey, CellType, getSlopeKind, type TerrainMap } from './terrain';
import { activeControl } from './traffic';

export interface RoadNet {
  /** The cell's links: a bit per DIR8 direction. */
  dirs(x: number, z: number): number;
  /** Ordinary flat road (no stop, rail, ramp, bridge end, control): a curve may run through it. */
  plain(x: number, z: number): boolean;
}

export const bitCount = (b: number) => {
  let c = 0;
  for (; b; b &= b - 1) c++;
  return c;
};
export const stepLen = (d: number) => (d < 4 ? 1 : Math.SQRT2);

const nets = new WeakMap<TerrainMap, RoadNet>();
/** The built road network of a map (motorway cells have no links here). */
export function mapNet(map: TerrainMap): RoadNet {
  let net = nets.get(map);
  if (net) return net;
  const n = map.size, memo = new Int16Array(n * n).fill(-1);
  net = {
    dirs(x, z) {
      if (x < 0 || z < 0 || x >= n || z >= n) return 0;
      const k = x * n + z;
      if (memo[k] >= 0) return memo[k];
      let b = 0;
      if (map.cells[x][z] === CellType.Road && hwAt(map, x, z) < 0)
        for (let d = 0; d < 8; d++) {
          const [dx, dz] = DIR8[d];
          if (d < 4 ? roadLinked(map, x, z, x + dx, z + dz) || roadLinkDir(map, x, z, dx, dz) : diagLinked(map, x, z, x + dx, z + dz)) b |= 1 << d;
        }
      memo[k] = b;
      return b;
    },
    plain(x, z) {
      return (
        getSlopeKind(map, x, z) === 'flat' && !hasRailAt(map, x, z) && !stationAt(map, x, z) && !isRamp(map, x, z) &&
        !structureAt(map, x, z) && !trenchAt(map, x, z) && !activeControl(map, x, z)
      );
    },
  };
  nets.set(map, net);
  return net;
}

/** A planned route as a network of its own. */
export function routeNet(map: TerrainMap, cells: ReadonlyArray<{ x: number; z: number }>): RoadNet {
  const bits = new Map<number, number>(), n = map.size;
  const add = (x: number, z: number, d: number) => bits.set(x * n + z, (bits.get(x * n + z) ?? 0) | (1 << d));
  for (let i = 1; i < cells.length; i++) {
    const a = cells[i - 1], b = cells[i];
    const d = DIR8.findIndex(([dx, dz]) => a.x + dx === b.x && a.z + dz === b.z);
    if (d < 0) continue;
    add(a.x, a.z, d);
    add(b.x, b.z, opp8(d));
  }
  return { dirs: (x, z) => bits.get(x * n + z) ?? 0, plain: (x, z) => getSlopeKind(map, x, z) === 'flat' };
}

/** Longest tangent of a bend (cells). */
const MAX_REACH = 1.3;

/** The cell's two directions if exactly two roads meet there, else null. */
export function twoDirs(net: RoadNet, x: number, z: number): [number, number] | null {
  const b = net.dirs(x, z);
  if (bitCount(b) !== 2) return null;
  const a = 31 - Math.clz32(b & -b);
  return [a, 31 - Math.clz32(b)];
}
/** Cosine between two directions. */
export const dirCos = (a: number, b: number) => (DIR8[a][0] * DIR8[b][0] + DIR8[a][1] * DIR8[b][1]) / (stepLen(a) * stepLen(b));

/**
 * How far the arc of the bend at (x, z) reaches along both its arms (its
 * tangent length), 0 if there is no such bend (straight on, a junction, or an
 * ordinary right angle — that one turns within its cell).
 */
export function bendReach(net: RoadNet, x: number, z: number): number {
  const two = twoDirs(net, x, z);
  if (!two) return 0;
  const cos = dirCos(two[0], two[1]);
  if (cos < -0.99 || (two[0] < 4 && two[1] < 4)) return 0;
  let t = MAX_REACH;
  for (const d of two) {
    const len = stepLen(d);
    const nx = x + DIR8[d][0], nz = z + DIR8[d][1];
    const next = cos < -0.1 ? twoDirs(net, nx, nz) : null;
    // Straight road beyond: the arc may take the whole step (what comes after may meet it there).
    const open = next && dirCos(next[0], next[1]) < -0.99 && net.plain(nx, nz) && net.plain(x, z);
    t = Math.min(t, open ? len : len / 2);
  }
  return t;
}
/** Radius of a bend with tangent length `t` between directions a and b. */
export const bendRadius = (t: number, a: number, b: number) => {
  const turn = Math.PI - Math.acos(Math.max(-1, Math.min(1, dirCos(a, b))));
  return t / Math.tan(turn / 2);
};

// ---------------------------------------------------------------- rules

const SIDE_OK = new Set<CellType>([CellType.Empty, CellType.Hill, CellType.Forest, CellType.Verge]);

/** Per cell, remembered per map (the planner asks a lot): level and clear of tracks / structures … */
const memos = new WeakMap<TerrainMap, { side: Uint8Array; end: Uint8Array }>();
function memo(map: TerrainMap) {
  let m = memos.get(map);
  if (!m) memos.set(map, (m = { side: new Uint8Array(map.size * map.size), end: new Uint8Array(map.size * map.size) }));
  return m;
}
const clear = (map: TerrainMap, x: number, z: number) =>
  getSlopeKind(map, x, z) === 'flat' && !(map.structures?.length && (structureAt(map, x, z) || trenchAt(map, x, z))) && !hasRailAt(map, x, z);
/** … and free beside a diagonal stretch, */
function diagSide(map: TerrainMap, x: number, z: number): boolean {
  const m = memo(map).side, k = x * map.size + z;
  if (!m[k]) m[k] = SIDE_OK.has(map.cells[x][z]) && clear(map, x, z) ? 2 : 1;
  return m[k] === 2;
}
/** or fit to be its end. */
function diagEnd(map: TerrainMap, x: number, z: number): boolean {
  const m = memo(map).end, k = x * map.size + z;
  if (!m[k]) m[k] = clear(map, x, z) && !stationAt(map, x, z) && hwAt(map, x, z) < 0 && !isRamp(map, x, z) ? 2 : 1;
  return m[k] === 2;
}

/**
 * May the road go diagonally from (x, z) to (nx, nz)? Level ground on all four
 * cells round the corner, the two beside it free, no stop / rail / ramp /
 * bridge end there. (That the two cells themselves can be road: the caller.)
 */
export function diagOk(map: TerrainMap, x: number, z: number, nx: number, nz: number): boolean {
  const n = map.size;
  if (nx < 0 || nz < 0 || nx >= n || nz >= n || Math.abs(nx - x) !== 1 || Math.abs(nz - z) !== 1) return false;
  if (diagLinked(map, x, z, nx, nz)) return true;
  const h = map.heights[x][z];
  if (map.heights[nx][nz] !== h || map.heights[x][nz] !== h || map.heights[nx][z] !== h) return false;
  return diagSide(map, x, nz) && diagSide(map, nx, z) && diagEnd(map, x, z) && diagEnd(map, nx, nz);
}

/**
 * Keep the diagonal links and the Verge cells in step with the map: links
 * whose road is gone (or became something else) go, and so do the verges
 * no link needs any more.
 */
export function tidyDiag(map: TerrainMap): TerrainMap {
  if (!map.roadDiag) return map;
  const n = map.size;
  const keep = new Set<number>(), side = new Set<number>();
  for (const k of map.roadDiag) {
    const [[ax, az], [bx, bz]] = diagCells(n, k);
    const ok = [[ax, az], [bx, bz]].every(([x, z]) => map.cells[x][z] === CellType.Road && !stationAt(map, x, z) && hwAt(map, x, z) < 0);
    if (!ok || !SIDE_OK.has(map.cells[ax][bz]) || !SIDE_OK.has(map.cells[bx][az])) continue;
    keep.add(k);
    side.add(ax * n + bz).add(bx * n + az);
  }
  let cells = map.cells;
  let cleared: Set<number> | null = null;
  for (let x = 0; x < n; x++)
    for (let z = 0; z < n; z++) {
      const t = map.cells[x][z], want = side.has(x * n + z);
      if ((t === CellType.Verge) === want) continue;
      if (cells === map.cells) cells = cells.slice();
      if (cells[x] === map.cells[x]) cells[x] = cells[x].slice();
      cells[x][z] = want ? CellType.Verge : map.heights[x][z] > 0 ? CellType.Hill : CellType.Empty;
      (cleared ??= new Set(map.cleared ?? [])).add(cellKey(n, x, z));
    }
  if (keep.size === map.roadDiag.size && cells === map.cells) return map;
  return { ...map, cells, roadDiag: keep, ...(cleared ? { cleared } : {}) };
}

/** The diagonal steps of a route that aren't built yet. */
export function newDiags(map: TerrainMap, path: ReadonlyArray<{ x: number; z: number }>): number[] {
  const out: number[] = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    if (Math.abs(a.x - b.x) === 1 && Math.abs(a.z - b.z) === 1 && !diagLinked(map, a.x, a.z, b.x, b.z)) out.push(diagKey(map.size, a.x, a.z, b.x, b.z));
  }
  return out;
}
