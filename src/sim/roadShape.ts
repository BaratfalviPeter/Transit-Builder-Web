/**
 * roadShape — where a diagonal road may go, and how roads curve.
 *
 * A 45° bend (diagonal ↔ straight) is a real arc: its tangents reach out from
 * the bend cell towards both neighbours, as far as there is plain road
 * (`bendReach`). The road's surface (roadMesh) and the trucks' lanes
 * (transport `buildLane`) both follow it, so it is worked out here once, on a
 * `RoadNet`: the built network (`mapNet`) or a planned route (`routeNet`).
 */

import { hwAt, isRamp, roadLinked, roadStep } from './highway';
import { hasRailAt } from './railNet';
import { diagCells, diagLinked, diagKey, DIR8, opp8, orthKey, roadCutAt, roundAt, roundArm } from './roadDiag';
import { stationAt } from './stations';
import { roadLinkDir, structureAt, trenchAt } from './structures';
import { cellKey, CellType, getSlopeKind, type TerrainMap } from './terrain';
import { activeControl } from './traffic';

export interface RoadNet {
  /** The cell's links: a bit per DIR8 direction. */
  dirs(x: number, z: number): number;
  /** Ordinary flat road (no stop, rail, ramp, bridge end, control, slanted junction beside): a curve may run through it. */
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
        !structureAt(map, x, z) && !trenchAt(map, x, z) && !activeControl(map, x, z) && !roundAt(map, x, z) &&
        !(map.roadCut?.size && [0, 1, 2, 3].some((d) => roadCutAt(map, x, z, x + DIR8[d][0], z + DIR8[d][1])))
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
 * ordinary right angle — that one turns within its cell — or two roads 45°
 * apart: they meet as at a slanted junction).
 */
export function bendReach(net: RoadNet, x: number, z: number): number {
  const two = twoDirs(net, x, z);
  if (!two) return 0;
  const cos = dirCos(two[0], two[1]);
  if (cos < -0.99 || cos > 0.1 || (two[0] < 4 && two[1] < 4)) return 0;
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
  if (!m[k]) m[k] = clear(map, x, z) && !stationAt(map, x, z) && hwAt(map, x, z) < 0 && !isRamp(map, x, z) && !roundAt(map, x, z) ? 2 : 1;
  return m[k] === 2;
}

/**
 * May the road go diagonally from (x, z) to (nx, nz)? Level ground on all four
 * cells round the corner, the two beside it free, no stop / rail / ramp /
 * bridge end there. (That the two cells themselves can be road: the caller.)
 * One of the two beside may be a straight road the diagonal starts from /
 * runs into: a slanted junction.
 */
export function diagOk(map: TerrainMap, x: number, z: number, nx: number, nz: number): boolean {
  const n = map.size;
  if (nx < 0 || nz < 0 || nx >= n || nz >= n || Math.abs(nx - x) !== 1 || Math.abs(nz - z) !== 1) return false;
  if (diagLinked(map, x, z, nx, nz)) return true;
  const h = map.heights[x][z];
  if (map.heights[nx][nz] !== h || map.heights[x][nz] !== h || map.heights[nx][z] !== h) return false;
  if (!diagEnd(map, x, z) || !diagEnd(map, nx, nz)) return false;
  const a = diagSide(map, x, nz), b = diagSide(map, nx, z);
  if (a && b) return true;
  return a ? slantOk(map, x, z, nx, nz, nx, z) : b ? slantOk(map, x, z, nx, nz, x, nz) : false;
}
/** Level, free ground round a diagonal step (a motorway's, a slip road's); `beside`: road cells that may lie beside it. */
export function diagFree(map: TerrainMap, x: number, z: number, nx: number, nz: number, beside?: (x: number, z: number) => boolean): boolean {
  const h = map.heights[x][z];
  if (map.heights[nx][nz] !== h || !clear(map, x, z) || !clear(map, nx, nz)) return false;
  return [[x, nz], [nx, z]].every(([a, b]) => map.heights[a][b] === h && (diagSide(map, a, b) || (!!beside?.(a, b) && clear(map, a, b))));
}
/** A slanted junction: the road cell (vx, vz) beside the diagonal is joined to exactly one of its ends. */
function slantOk(map: TerrainMap, x: number, z: number, nx: number, nz: number, vx: number, vz: number): boolean {
  if (map.cells[vx][vz] !== CellType.Road || !diagEnd(map, vx, vz) || roundArm(map, x, z) || roundArm(map, nx, nz)) return false;
  return roadLinked(map, vx, vz, x, z) !== roadLinked(map, vx, vz, nx, nz);
}

/**
 * A straight road may go on over the verge of a diagonal, through the end
 * (x, z) → of that diagonal: the way (px, pz) → verge (vx, vz) → next. Returns
 * the diagonal's other end (which stays apart from it), or null.
 */
export function vergeStep(map: TerrainMap, px: number, pz: number, vx: number, vz: number): [number, number] | null {
  if (map.cells[vx]?.[vz] !== CellType.Verge || !map.roadDiag?.size || roundAt(map, vx, vz) || !clear(map, vx, vz)) return null;
  // The one diagonal it lies beside: corner to corner between two of its neighbours.
  let link: [[number, number], [number, number]] | null = null;
  for (let d = 0; d < 4; d++) {
    const e = (d + 1) % 4;
    const a: [number, number] = [vx + DIR8[d][0], vz + DIR8[d][1]], b: [number, number] = [vx + DIR8[e][0], vz + DIR8[e][1]];
    if (!diagLinked(map, ...a, ...b)) continue;
    if (link) return null;
    link = [a, b];
  }
  if (!link || link.some(([a, b]) => hwAt(map, a, b) >= 0)) return null;
  // Straight on through one of its ends, coming or going; the diagonal's far side stays free.
  const ahead: [number, number] = [2 * vx - px, 2 * vz - pz];
  for (const [a, b] of [link, [link[1], link[0]]]) {
    if (!((a[0] === px && a[1] === pz) || (a[0] === ahead[0] && a[1] === ahead[1]))) continue;
    const other = map.cells[a[0] + b[0] - vx]?.[a[1] + b[1] - vz];
    return other === CellType.Verge && getSlopeKind(map, vx, vz) === 'flat' ? b : null;
  }
  return null;
}

/** The links a route's diagonals keep apart once built (see roadDiag.ts), as keys; and the verge cells it takes. */
export function routeCuts(map: TerrainMap, path: ReadonlyArray<{ x: number; z: number }>): { cuts: number[]; verge: Set<number> } {
  const cuts: number[] = [], verge = new Set<number>(), n = map.size;
  const road = (x: number, z: number) => map.cells[x]?.[z] === CellType.Road;
  for (let i = 0; i < path.length; i++) {
    const b = path[i], a = path[i - 1];
    if (a && a.x !== b.x && a.z !== b.z && !diagLinked(map, a.x, a.z, b.x, b.z))
      for (const [vx, vz] of [[a.x, b.z], [b.x, a.z]])
        if (road(vx, vz)) {
          // The end that is road already is on it: the new one stays apart.
          const far = road(a.x, a.z) ? b : a;
          if (!road(far.x, far.z)) cuts.push(orthKey(n, vx, vz, far.x, far.z));
        }
    if (map.cells[b.x]?.[b.z] !== CellType.Verge) continue;
    const from = a ?? (path[i + 1] && { x: 2 * b.x - path[i + 1].x, z: 2 * b.z - path[i + 1].z });
    const far = from && vergeStep(map, from.x, from.z, b.x, b.z);
    if (!far) continue;
    verge.add(b.x * n + b.z);
    cuts.push(orthKey(n, b.x, b.z, far[0], far[1]));
  }
  return { cuts, verge };
}

/**
 * Keep the diagonal links and the Verge cells in step with the map: links
 * whose road is gone (or became something else) go, and so do the verges
 * no link needs any more; and the cuts beside slanted junctions. The lots of
 * large roundabouts are verge too, but for their arms.
 */
export function tidyDiag(map: TerrainMap): TerrainMap {
  if (!map.roadDiag && !map.rounds) return map;
  const n = map.size;
  const keep = new Set<number>(), side = new Set<number>(), cut = new Set<number>();
  for (const r of map.rounds ?? [])
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (Math.abs(a) + Math.abs(b) !== 2 || (a && b)) side.add((r.x + a) * n + r.z + b);
  for (const k of map.roadDiag ?? []) {
    const [[ax, az], [bx, bz]] = diagCells(n, k);
    const ok = [[ax, az], [bx, bz]].every(([x, z]) => map.cells[x][z] === CellType.Road && !stationAt(map, x, z));
    // A motorway's step / a slip road: the way its traffic goes only.
    const mw = hwAt(map, ax, az) >= 0 || hwAt(map, bx, bz) >= 0;
    if (!ok || (mw && !roadStep(map, ax, az, bx, bz) && !roadStep(map, bx, bz, ax, az))) continue;
    // Beside it: free, or (one of them) a road that joins at one end only.
    const cuts: number[] = [], free: number[] = [];
    for (const [vx, vz] of [[ax, bz], [bx, az]]) {
      if (SIDE_OK.has(map.cells[vx][vz])) free.push(vx * n + vz);
      else if (map.cells[vx][vz] === CellType.Road) for (const [ex, ez] of [[ax, az], [bx, bz]]) if (map.roadCut?.has(orthKey(n, vx, vz, ex, ez))) cuts.push(orthKey(n, vx, vz, ex, ez));
    }
    // (A slip road leaves along the motorway: that's the cell beside.)
    const along = mw && [[ax, bz], [bx, az]].some(([x, z]) => hwAt(map, x, z) >= 0) ? 1 : 0;
    if (free.length + cuts.length + along !== 2 || !free.length) continue;
    keep.add(k);
    for (const v of free) side.add(v);
    for (const c of cuts) cut.add(c);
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
  if (keep.size === (map.roadDiag?.size ?? 0) && cut.size === (map.roadCut?.size ?? 0) && cells === map.cells) return map;
  return { ...map, cells, roadDiag: keep, roadCut: cut, ...(cleared ? { cleared } : {}) };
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
