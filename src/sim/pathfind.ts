/**
 * pathfind — A* route finder for the two-click road/rail planner.
 *
 * Pure TypeScript (no React/Three). Finds a 4-neighbour path (roads with
 * `diag`: 8-neighbour, bends of 45° or 90°, see roadShape.ts) over the grid
 * from `start` to `goal` for a track type (Road or Rail), obeying the same
 * placement rules the builder uses:
 *   - a cell is passable if it already holds this track type (re-used, free),
 *     or a new track of this type may be built there (`canBuildRoadAt` /
 *     `canBuildRailAt`: Empty/Hill, flat or a single straight ramp);
 *   - consecutive cells may differ by at most one height level (HILL_STEP);
 *   - a ramp cell (slopeX / slopeZ) may only be entered and left along its
 *     slope axis, so tracks climb hills head-on, never sideways.
 *
 * The search state is (cell, heading) so a TURN PENALTY can be charged; that
 * keeps routes straight with few, deliberate bends instead of staircases.
 *
 * If the goal is unreachable (or itself unbuildable), the result is the best
 * partial route — to the reachable cell closest to the goal — with
 * `blocked: true`, so the UI can show it red.
 */

import { HW_RUN } from './hwShape';
import { alongYard } from './stations';
import { interiorAt, groundStepOk, MAX_SPAN, structureProblem, structureStep, UNDERPASS_MAX, type PlannedSpan } from './structures';
import {
  canBuildRailAt,
  canBuildRoadAt,
  CellType,
  getSlopeKind,
  HILL_STEP,
  type SlopeKind,
  type TerrainMap,
} from './terrain';
import { hasRailAt, roadCrossingAxis } from './railNet';
import { DIR8, opp8 } from './roadDiag';
import { bitCount, diagOk, vergeStep, mapNet } from './roadShape';

export interface GridCell {
  x: number;
  z: number;
}

export type TrackType = CellType.Road | CellType.Rail;

export interface PathResult {
  /** Cells from start to the goal (or to the closest reachable cell). */
  path: GridCell[];
  /** True if the goal itself could not be reached. */
  blocked: boolean;
  /** Bridges / underpasses the route needs (only with `spans`). */
  spans: PlannedSpan[];
}

export interface PathOptions {
  /** Build bridges over water and underpasses under a motorway where that is the way. */
  spans?: boolean;
  /** Extra cost of a cell (≥ 0), e.g. off the line the player drew. */
  extra?: (x: number, z: number) => number;
  /** Only along this line (straight on): an axis, or a diagonal ('p': x and z grow together, 'n': one falls). */
  axis?: 'x' | 'z' | 'p' | 'n';
  /** Diagonal steps too (roads). */
  diag?: boolean;
  /** Every cell will do (dearer where nothing can be built): the caller checks the route itself (motorway). */
  free?: boolean;
  /** `free` + `diag` (a motorway's curves): the direction (DIR8) it has to start in. */
  head?: number;
}

/** Cost of stepping onto a fresh (to-be-built) cell. */
const STEP_COST = 1;
/** Cost of stepping onto an existing track of the same type (prefer joining). */
const REUSE_COST = 0.8;
/** A step along a truck stop's / depot's own drive: a new road goes round it if it can. */
const YARD_COST = 12;
/** Extra cost for a 90° turn. */
const TURN_COST = 0.9;
/** With diagonals: a 45° bend is a wide curve, a right angle a sharp corner to avoid. */
const BEND_COST = 0.45;
const CORNER_COST = 1.7;
/** Extra cost for a height change between cells (prefer flat routes). */
const CLIMB_COST = 0.35;
/** Extra cost of felling trees for a road. */
const FOREST_COST = 0.6;
/** Cost of a bridge / underpass (+ per cell): a small detour is better, a big one isn't. */
const SPAN_COST = 8;
const SPAN_CELL_COST = 2;
/** `free`: extra cost of a cell nothing can be built on, and of a bend. */
const FREE_BAD = 1.5;
const FREE_TURN = 4;
/** Hard cap on expanded states (performance guard, ~70% of 4 × 121²); with diagonals. */
const MAX_EXPANSIONS = 40_000;
const MAX_EXPANSIONS_DIAG = 80_000;

// Headings: 0 = +x, 1 = -x, 2 = +z, 3 = -z; 4–7 the diagonals (d ^ 1 is always the way back).
const DX = [1, -1, 0, 0, 1, -1, 1, -1];
const DZ = [0, 0, 1, -1, 1, -1, -1, 1];
const AXIS = ['x', 'x', 'z', 'z', 'p', 'p', 'n', 'n'] as const;
/** Cosine between two headings: 1, ±0.7 or 0. */
const COS = DX.map((_, a) => DX.map((_, b) => (DX[a] * DX[b] + DZ[a] * DZ[b]) / (Math.hypot(DX[a], DZ[a]) * Math.hypot(DX[b], DZ[b]))));
const isXDir = (d: number) => d < 2;

/** Binary min-heap of state ids keyed by an external f-score array. */
class Heap {
  private items: number[] = [];
  constructor(private readonly f: Float64Array) {}
  get size(): number {
    return this.items.length;
  }
  push(id: number): void {
    const a = this.items;
    a.push(id);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.f[a[p]] <= this.f[a[i]]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): number {
    const a = this.items;
    const top = a[0];
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.f[a[l]] < this.f[a[m]]) m = l;
        if (r < a.length && this.f[a[r]] < this.f[a[m]]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

/** Search buffers, reused between calls (the planner runs on every hover). */
let buf: { g: Float64Array; f: Float64Array; from: Int32Array; closed: Uint8Array } | null = null;
function buffers(states: number) {
  if (!buf || buf.g.length !== states) {
    buf = {
      g: new Float64Array(states),
      f: new Float64Array(states),
      from: new Int32Array(states),
      closed: new Uint8Array(states),
    };
  }
  buf.g.fill(Infinity);
  buf.f.fill(Infinity);
  buf.from.fill(-1);
  buf.closed.fill(0);
  return buf;
}

/** Is `(x,z)` usable by a track of `type` (existing same-type, or buildable)? */
export function isTrackPassable(map: TerrainMap, x: number, z: number, type: TrackType): boolean {
  if (x < 0 || z < 0 || x >= map.size || z >= map.size) return false;
  if (map.cells[x][z] === type) return true;
  if (type === CellType.Road) {
    // A road may cross a single, roughly axis-aligned track (level crossing).
    if (map.cells[x][z] === CellType.Rail) return roadCrossingAxis(map, x, z) !== null;
    return canBuildRoadAt(map, x, z, true);
  }
  return canBuildRailAt(map, x, z);
}

/**
 * For a road: the axis it must travel straight through a (planned or existing)
 * level crossing at (x, z), or null if the cell has no rail.
 */
function roadThroughAxis(map: TerrainMap, x: number, z: number): 'x' | 'z' | null {
  if (!hasRailAt(map, x, z)) return null;
  return roadCrossingAxis(map, x, z) ?? 'x';
}

/** May a track pass through a cell of this slope kind along heading `d`? */
function axisOk(kind: SlopeKind, d: number): boolean {
  if (d >= 4) return kind === 'flat';
  if (kind === 'slopeX') return isXDir(d);
  if (kind === 'slopeZ') return !isXDir(d);
  return true; // flat (or an already-built odd cell)
}

/**
 * A* from `start` to `goal`. Both are grid cells. Returns an empty path if the
 * start itself is not passable.
 */
export function findTrackPath(
  map: TerrainMap,
  start: GridCell,
  goal: GridCell,
  type: TrackType,
  opts: PathOptions = {},
): PathResult {
  const n = map.size;
  if (!opts.free && !isTrackPassable(map, start.x, start.z, type)) return { path: [], blocked: true, spans: [] };
  if (start.x === goal.x && start.z === goal.z) return { path: [{ ...start }], blocked: false, spans: [] };

  const cellCount = n * n;
  // Per-cell passability / slope cache (lazy: 0 = unknown, 1 = no, 2 = yes).
  const pass = new Uint8Array(cellCount);
  const kinds: (SlopeKind | undefined)[] = new Array(cellCount);
  const passable = (x: number, z: number): boolean => {
    const c = x * n + z;
    if (pass[c] === 0) pass[c] = isTrackPassable(map, x, z, type) && !(opts.spans && map.highway?.has(c)) ? 2 : 1;
    return pass[c] === 2;
  };
  const kindOf = (x: number, z: number): SlopeKind => {
    const c = x * n + z;
    let k = kinds[c];
    if (k === undefined) {
      k = getSlopeKind(map, x, z);
      // An already-built track on an odd cell is usable in any direction.
      if (k === 'invalid' && map.cells[x][z] === type) k = 'flat';
      kinds[c] = k;
    }
    return k;
  };

  // State id = cell * 8 + heading. The start cell has no heading: we seed all
  // headings that the start cell's slope allows, at cost 0.
  const { g, f, from, closed } = buffers(cellCount * 8);
  const heap = new Heap(f);

  const minStep = Math.min(STEP_COST, REUSE_COST);
  const diag = !!opts.diag && !opts.free && type === CellType.Road;
  // A motorway: bends of 45°, HW_RUN steps straight between two; both ends along an axis.
  const wide = !!opts.diag && !!opts.free;
  const HEADS = diag || wide ? 8 : 4;
  const away = diag || wide
    ? (x: number, z: number) => Math.max(Math.abs(x - goal.x), Math.abs(z - goal.z)) + (Math.SQRT2 - 1) * Math.min(Math.abs(x - goal.x), Math.abs(z - goal.z))
    : (x: number, z: number) => Math.abs(x - goal.x) + Math.abs(z - goal.z);
  const h = (x: number, z: number) => away(x, z) * minStep;
  const turnCost = (a: number, b: number) => (a === b ? 0 : diag ? (COS[a][b] > 0.1 ? BEND_COST : CORNER_COST) : TURN_COST);

  const startCell = start.x * n + start.z;
  const startKind = kindOf(start.x, start.z);
  // Carrying on from the end of a road: best without a sharp corner there.
  let onward = -1;
  if (diag && map.cells[start.x][start.z] === type) {
    const b = mapNet(map).dirs(start.x, start.z);
    if (bitCount(b) === 1) {
      const [ox, oz] = DIR8[opp8(31 - Math.clz32(b))];
      onward = DX.findIndex((dx, i) => dx === ox && DZ[i] === oz);
    }
  }
  for (let d = 0; d < HEADS; d++) {
    if (!opts.free && !axisOk(startKind, d)) continue;
    if (opts.axis && AXIS[d] !== opts.axis) continue;
    if (wide && (d > 3 || (opts.head !== undefined && (DX[d] !== DIR8[opts.head][0] || DZ[d] !== DIR8[opts.head][1])))) continue;
    const s = startCell * 8 + d;
    g[s] = onward >= 0 && COS[onward][d] > -0.1 ? turnCost(onward, d) : 0;
    f[s] = g[s] + h(start.x, start.z);
    heap.push(s);
  }

  // Best fallback: the closed state closest to the goal (then cheapest).
  let best = startCell * 8;
  let bestDist = away(start.x, start.z);
  let bestG = 0;
  let found = -1;
  let expansions = 0;
  // Bridges / underpasses taken: arriving state → the span.
  const spanInto = new Map<number, PlannedSpan>();
  const relax = (s: number, ns: number, ng: number, x: number, z: number): boolean => {
    if (ng >= g[ns]) return false;
    g[ns] = ng;
    f[ns] = ng + h(x, z);
    from[ns] = s;
    heap.push(ns);
    return true;
  };

  while (heap.size > 0) {
    const s = heap.pop();
    if (closed[s]) continue;
    closed[s] = 1;
    const cell = s >> 3;
    const d = s & 7;
    const x = (cell / n) | 0;
    const z = cell - x * n;

    if (x === goal.x && z === goal.z && (!wide || d < 4)) {
      found = s;
      break;
    }
    const dist = away(x, z);
    if ((!wide || d < 4) && (dist < bestDist || (dist === bestDist && g[s] < bestG))) {
      best = s;
      bestDist = dist;
      bestG = g[s];
    }
    if (++expansions > (diag || wide ? MAX_EXPANSIONS_DIAG : MAX_EXPANSIONS)) break;

    const hHere = map.heights[x][z];
    // Start states carry a dummy heading: no turn cost / U-turn rule there.
    const isStart = !diag && cell === startCell && g[s] === 0;
    const span = opts.free || from[s] < 0 ? null : interiorAt(map, x, z);
    // Heading along a bridge / tunnel here: up on (down in) it, no way off but its end.
    const along = !!span && isXDir(d) === (span.a[1] === span.b[1]) && d < 4;
    const seed = diag && from[s] < 0; // (its own heading only: that is what it paid for)
    if (wide) {
      for (let nd = 0; nd < HEADS; nd++) {
        const first = from[s] < 0;
        if (first ? nd !== d : COS[d][nd] < 0.5) continue;
        if (opts.axis && AXIS[nd] !== opts.axis) continue;
        const k = first || nd !== d ? HW_RUN : 1;
        const nx = x + DX[nd] * k, nz = z + DZ[nd] * k;
        if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
        let cost = nd === d ? 0 : FREE_TURN / 2;
        for (let i = 1; i <= k; i++) {
          const a = x + DX[nd] * i, b = z + DZ[nd] * i;
          let bad = !passable(a, b);
          // (A diagonal takes the ground beside it too.)
          if (nd > 3) bad ||= map.heights[a][b] !== map.heights[x][z] || !passable(a, b - DZ[nd]) || !passable(a - DX[nd], b);
          cost += (STEP_COST + (bad ? (nd > 3 ? 3 * FREE_BAD : FREE_BAD) : 0) + (opts.extra?.(a, b) ?? 0)) * (nd > 3 ? Math.SQRT2 : 1);
        }
        relax(s, (nx * n + nz) * 8 + nd, g[s] + cost, nx, nz);
      }
      continue;
    }
    for (let nd = 0; nd < HEADS; nd++) {
      if ((seed || along) && nd !== d) continue;
      if (diag && COS[d][nd] < -0.1) continue; // never sharper than a right angle
      // No U-turns (they'd only ever revisit the cell we came from).
      if (!isStart && (d ^ 1) === nd) continue;
      const nx = x + DX[nd];
      const nz = z + DZ[nd];
      if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
      if (opts.axis && AXIS[nd] !== opts.axis) continue;
      if (opts.free) {
        const cost = STEP_COST + (passable(nx, nz) ? 0 : FREE_BAD) + (!isStart && nd !== d ? FREE_TURN : 0) + (opts.extra?.(nx, nz) ?? 0);
        relax(s, (nx * n + nz) * 8 + nd, g[s] + cost, nx, nz);
        continue;
      }
      const turn = isStart ? 0 : turnCost(d, nd);
      if (nd >= 4) {
        // Corner to corner (a span's end is left straight on).
        if (spanInto.has(s) || !passable(nx, nz) || map.cells[x][z] === CellType.Verge || !diagOk(map, x, z, nx, nz)) continue;
        let cost = map.cells[nx][nz] === type ? REUSE_COST : STEP_COST;
        if (map.cells[nx][nz] === CellType.Forest) cost += FOREST_COST;
        if (opts.extra) cost += opts.extra(nx, nz);
        const ns = (nx * n + nz) * 8 + nd;
        if (relax(s, ns, g[s] + turn + cost * Math.SQRT2, nx, nz)) spanInto.delete(ns);
        continue;
      }
      // (Two spans never share an end.)
      if (opts.spans && !spanInto.has(s) && (d < 4 || seed) && axisOk(kindOf(x, z), nd)) {
        const span = spanFrom(map, x, z, nd, passable);
        if (span) {
          const ns = (span.x * n + span.z) * 8 + nd;
          const ng = g[s] + turn + SPAN_COST + SPAN_CELL_COST * span.cells;
          if (!closed[ns] && relax(s, ns, ng, span.x, span.z)) spanInto.set(ns, span.span);
        }
      }
      // Along a bridge / through a tunnel: on the structure, whatever is below.
      const onSpan = structureStep(map, { x, z }, { x: nx, z: nz }, type === CellType.Rail ? 'rail' : 'road') !== null;
      // The verge of a diagonal road: straight over it, through that road's end.
      const verge = diag && !onSpan && map.cells[nx][nz] === CellType.Verge && vergeStep(map, x, z, nx, nz) !== null;
      if (!onSpan && !verge && !passable(nx, nz)) continue;
      if (map.cells[x][z] === CellType.Verge && nd !== d) continue;
      if (!onSpan && !groundStepOk(map, { x, z }, { x: nx, z: nz })) continue; // not along under a bridge
      // Level crossings: the road runs straight across the rail.
      if (!onSpan && type === CellType.Road) {
        const axis = isXDir(nd) ? 'x' : 'z';
        const here = roadThroughAxis(map, x, z);
        const there = roadThroughAxis(map, nx, nz);
        if ((here && here !== axis) || (there && there !== axis)) continue;
      }
      // Must leave this cell and enter the next along their ramp axes.
      if (!onSpan && (!axisOk(kindOf(x, z), nd) || !axisOk(kindOf(nx, nz), nd))) continue;
      const dh = onSpan ? 0 : Math.abs(map.heights[nx][nz] - hHere);
      if (dh > HILL_STEP + 1e-6) continue; // max one level per step

      let cost = map.cells[nx][nz] === type ? REUSE_COST : STEP_COST;
      cost += turn;
      if (dh > 1e-6) cost += CLIMB_COST;
      if (map.cells[nx][nz] === CellType.Forest) cost += FOREST_COST;
      if (type === CellType.Road && alongYard(map, x, z, nx, nz)) cost += YARD_COST;
      if (opts.extra) cost += opts.extra(nx, nz);

      const ns = (nx * n + nz) * 8 + nd;
      if (relax(s, ns, g[s] + cost, nx, nz)) spanInto.delete(ns);
    }
  }

  const end = found >= 0 ? found : best;
  const path: GridCell[] = [];
  const spans: PlannedSpan[] = [];
  for (let s = end; s >= 0; s = from[s]) {
    const cell = s >> 3;
    const x = (cell / n) | 0, z = cell - x * n;
    const last = path[path.length - 1];
    // Over a span: the cells between too.
    if (last) for (let a = last.x + Math.sign(x - last.x), b = last.z + Math.sign(z - last.z); a !== x || b !== z; a += Math.sign(x - a), b += Math.sign(z - b)) path.push({ x: a, z: b });
    path.push({ x, z });
    const span = spanInto.get(s);
    if (span) spans.push(span);
  }
  path.reverse();
  // A diagonal of the route cutting the corner of a cell the route itself uses (a tight loop): without diagonals, then.
  if (diag && path.length > 2) {
    const own = new Set(path.map((c) => c.x * n + c.z));
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      if (a.x !== b.x && a.z !== b.z && (own.has(a.x * n + b.z) || own.has(b.x * n + a.z))) return findTrackPath(map, start, goal, type, { ...opts, diag: false });
    }
  }
  return { path, blocked: found < 0, spans: spans.reverse() };
}

/**
 * From cell (x, z) heading `nd` onto a new bridge over the water just ahead,
 * or down a new underpass under the motorway two cells ahead (its ramp starts
 * here): the span and the cell it leads to, or null.
 */
function spanFrom(
  map: TerrainMap,
  x: number,
  z: number,
  nd: number,
  passable: (x: number, z: number) => boolean,
): { x: number; z: number; cells: number; span: PlannedSpan } | null {
  const n = map.size, dx = DX[nd], dz = DZ[nd];
  const inside = (k: number) => x + dx * k >= 0 && z + dz * k >= 0 && x + dx * k < n && z + dz * k < n;
  const type = (k: number) => map.cells[x + dx * k][z + dz * k];
  const at = (k: number): [number, number] => [x + dx * k, z + dz * k];
  if (!inside(1)) return null;
  if (type(1) === CellType.Water) {
    let isle: ReturnType<typeof spanFrom> = null;
    for (let k = 2; k <= MAX_SPAN + 1 && inside(k); k++) {
      if (type(k) === CellType.Water || !passable(...at(k))) continue;
      if (structureProblem(map, 'bridge', at(0), at(k))) continue;
      const r = { x: x + dx * k, z: z + dz * k, cells: k - 1, span: { kind: 'bridge' as const, a: at(0), b: at(k) } };
      // A one-cell islet: rather over it, to the shore (no room there for the next bridge's end).
      if (inside(k + 1) && type(k + 1) === CellType.Water) isle ??= r;
      else return r;
    }
    return isle;
  }
  const motorway = (k: number) => !!map.highway?.has((x + dx * k) * n + z + dz * k);
  if (!map.highway?.size || !inside(2) || !motorway(2) || motorway(1) || !passable(...at(1))) return null;
  for (let len = 1; len <= UNDERPASS_MAX && inside(3 + len); len++) {
    if (motorway(2 + len) || !passable(...at(2 + len)) || !passable(...at(3 + len))) continue;
    if (structureProblem(map, 'tunnel', at(1), at(2 + len))) continue;
    return { x: x + dx * (3 + len), z: z + dz * (3 + len), cells: len + 3, span: { kind: 'tunnel', a: at(1), b: at(2 + len) } };
  }
  return null;
}

/**
 * May a track of `type` step from cell `a` to the 4-neighbour `b` (the same
 * rules as the A* search: buildable, level crossings straight, ramps along
 * their axis, one height level at most)?
 */
export function trackStepOk(map: TerrainMap, a: GridCell, b: GridCell, type: TrackType): boolean {
  const ddx = b.x - a.x, ddz = b.z - a.z;
  if (Math.abs(ddx) + Math.abs(ddz) !== 1) return false;
  // Along a bridge / through a tunnel: on the structure, whatever is below.
  if (structureStep(map, a, b, type === CellType.Rail ? 'rail' : 'road')) return true;
  if (!isTrackPassable(map, b.x, b.z, type)) return false;
  if (!groundStepOk(map, a, b)) return false; // not along under a bridge / over a tunnel
  const nd = ddx === 1 ? 0 : ddx === -1 ? 1 : ddz === 1 ? 2 : 3;
  if (type === CellType.Road) {
    const axis = isXDir(nd) ? 'x' : 'z';
    const here = roadThroughAxis(map, a.x, a.z), there = roadThroughAxis(map, b.x, b.z);
    if ((here && here !== axis) || (there && there !== axis)) return false;
  }
  const kind = (x: number, z: number): SlopeKind => {
    const k = getSlopeKind(map, x, z);
    return k === 'invalid' && map.cells[x][z] === type ? 'flat' : k;
  };
  if (!axisOk(kind(a.x, a.z), nd) || !axisOk(kind(b.x, b.z), nd)) return false;
  return Math.abs(map.heights[b.x][b.z] - map.heights[a.x][a.z]) <= HILL_STEP + 1e-6;
}

/** Cells of `path` that would need building (not already `type`). */
export function cellsToBuild(map: TerrainMap, path: GridCell[], type: TrackType): GridCell[] {
  return path.filter(({ x, z }) => map.cells[x][z] !== type);
}
