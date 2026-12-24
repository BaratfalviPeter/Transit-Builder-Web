/**
 * Motorway (autópálya): two cell rows side by side, one per direction (2
 * lanes each), with a barrier between them.
 *
 *   - `map.highway`: cell index (x·size + z) → the direction traffic LEAVES
 *     the cell (0 +x, 1 +z, 2 −x, 3 −z, 4–7 the diagonals: DIR8). The cells
 *     are CellType.Road; diagonal steps are links in `map.roadDiag` too.
 *     It bends by 45° at a time, in wide curves (hwShape.ts).
 *   - `map.ramps`: road cells beside a carriageway's OUTER (right-hand) side:
 *     the only side ways on and off (right in, right out). Other roads next
 *     to a motorway don't connect; they cross it under it (underpass).
 *   - Slip roads (long ramps, interchange.ts): a diagonal link between a
 *     carriageway and an ordinary road on its outer side: off it half right,
 *     onto it half left.
 *   - A carriageway's ends join an ordinary road straight ahead / behind.
 *
 * `roadStep` is THE rule which road cell a vehicle may drive to from which;
 * `roadLinked` its undirected form (junctions, the drawing).
 */

import { CellType, canBuildRoadAt, getSlopeKind, type TerrainMap } from './terrain';
import { hasRailAt } from './railNet';
import { DIR8, diagKey, diagLinked, hasDiagAt, roadCutAt, turn8 } from './roadDiag';
import { diagFree } from './roadShape';
import { trackStepOk } from './pathfind';
import { yardFront } from './stations';
import { interiorAt, interiorOf, levelAt, MAX_TUNNEL, type PlannedSpan, structurePrice, structureProblem, type StructureKind } from './structures';

const hasCrossing = (map: TerrainMap, x: number, z: number) => hasRailAt(map, x, z);

/** As DIR8: 0–3 along the axes, 4–7 the diagonals. */
export type HwDir = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
/** Step of a direction. */
export const HW_VEC = DIR8;
/** Build price per cell ($): a length of motorway is two cells. */
export const HIGHWAY_PRICE = 40;
/** A ramp (felhajtó) cell ($). */
export const RAMP_PRICE = 150;
/** Truck top speed on a motorway, × the normal one. */
export const HIGHWAY_SPEED = 1.5;

export function dirOf(dx: number, dz: number): HwDir | -1 {
  return DIR8.findIndex(([a, b]) => a === dx && b === dz) as HwDir | -1;
}
/** Right of a heading (as the truck lanes: right of (dx, dz) is (−dz, dx)). */
export const rightOf = (d: HwDir): HwDir => turn8(d, 2) as HwDir;
export const leftOf = (d: HwDir): HwDir => turn8(d, -2) as HwDir;
const opposite = (d: HwDir): HwDir => turn8(d, 4) as HwDir;

/** The motorway direction of a cell, or -1. */
export function hwAt(map: TerrainMap, x: number, z: number): HwDir | -1 {
  if (!map.highway?.size || x < 0 || z < 0 || x >= map.size || z >= map.size) return -1;
  if (map.cells[x][z] !== CellType.Road) return -1;
  const d = map.highway.get(x * map.size + z);
  return d === undefined ? -1 : d;
}

export function isRamp(map: TerrainMap, x: number, z: number): boolean {
  return !!map.ramps?.size && map.cells[x]?.[z] === CellType.Road && map.ramps.has(x * map.size + z) && hwAt(map, x, z) < 0;
}

const isRoad = (map: TerrainMap, x: number, z: number) => x >= 0 && z >= 0 && x < map.size && z < map.size && map.cells[x][z] === CellType.Road;

/**
 * May a vehicle drive from road cell (x, z) to the neighbouring road cell
 * (nx, nz) (corner to corner: linked in `roadDiag`)? Ordinary roads: always (but a truck stop's yard only at its ends). Motorway: only with the traffic; on /
 * off only from / to a ramp on the outer side, or straight on at its ends.
 */
export function roadStep(map: TerrainMap, x: number, z: number, nx: number, nz: number): boolean {
  if (yardFront(map, x, z, nx, nz)) return false;
  if (!map.highway?.size) return true;
  const a = hwAt(map, x, z), b = hwAt(map, nx, nz);
  if (a < 0 && b < 0) return true;
  const d = dirOf(nx - x, nz - z);
  if (d < 0) return false;
  if (d >= 4 && (a < 0 || b < 0)) return a >= 0 ? d === a || (a < 4 && d === turn8(a, 1)) : d === b || (b < 4 && d === turn8(b, -1));
  if (a >= 0 && b >= 0) return d === a && b !== opposite(d as HwDir);
  if (a >= 0) {
    // Off the motorway: right onto a ramp, or straight on at its end.
    if (isRamp(map, nx, nz)) return d === rightOf(a as HwDir);
    return d === a;
  }
  // On: from a ramp on the outer side (a right turn), or straight in at its start.
  if (isRamp(map, x, z)) return d === leftOf(b as HwDir);
  return d === b;
}

/** May a vehicle cross the bridge / tunnel from abutment (x, z) to (tx, tz)? (A motorway: its way only.) */
export function roadJumpOk(map: TerrainMap, x: number, z: number, tx: number, tz: number): boolean {
  const a = hwAt(map, x, z);
  if (a < 0) return hwAt(map, tx, tz) < 0;
  const [vx, vz] = HW_VEC[a];
  return Math.sign(tx - x) === vx && Math.sign(tz - z) === vz;
}

/** Are the two neighbouring road cells connected (either way)? */
export function roadLinked(map: TerrainMap, x: number, z: number, nx: number, nz: number): boolean {
  if (!isRoad(map, x, z) || !isRoad(map, nx, nz) || roadCutAt(map, x, z, nx, nz)) return false;
  return roadStep(map, x, z, nx, nz) || roadStep(map, nx, nz, x, z);
}

/** Why an ordinary road route can't be built (it runs onto a motorway), or null. */
export function roadOverHighway(map: TerrainMap, path: ReadonlyArray<{ x: number; z: number }>, spans: ReadonlyArray<PlannedSpan> = []): string | null {
  if (!map.highway?.size) return null;
  const under = new Set(spans.flatMap((s) => interiorOf(s).map(([x, z]) => x * map.size + z)));
  // Under it (an underpass) is fine.
  for (const c of path) if (hwAt(map, c.x, c.z) >= 0 && !interiorAt(map, c.x, c.z) && !under.has(c.x * map.size + c.z)) return 'Autópályán át csak aluljáróval (vagy felhajtóval rá)';
  return null;
}

// ---------------------------------------------------------------- planning

export interface HighwayPlan {
  /** Cells with their direction (both carriageways; not the cells a span crosses). */
  cells: Array<{ x: number; z: number; d: HwDir }>;
  /** Bridges / tunnels it needs (one per carriageway): over water, a valley, through a hill. */
  spans: Array<{ kind: StructureKind; a: [number, number]; b: [number, number] }>;
  /** Its diagonal steps (`roadDiag` keys). */
  links: number[];
  /** Cells to build (not motorway yet). */
  newCells: number;
  /**
   * End caps: ordinary road cells just past each end of both carriageways
   * (2 side by side at each end) — the road joins there, and a truck can
   * turn round. Only where buildable and empty.
   */
  caps: Array<{ x: number; z: number }>;
  problem: string | null;
}

/** The cell route `p` with its direction per cell (the last one goes on as the one before). */
function withDirs(p: ReadonlyArray<{ x: number; z: number }>): Array<{ x: number; z: number; d: HwDir }> | null {
  const out: Array<{ x: number; z: number; d: HwDir }> = [];
  for (let i = 0; i < p.length; i++) {
    const q = i + 1 < p.length ? p[i + 1] : null;
    const prev = out[i - 1];
    const d = q ? dirOf(q.x - p[i].x, q.z - p[i].z) : prev ? prev.d : -1;
    if (d < 0) return null;
    out.push({ x: p[i].x, z: p[i].z, d: d as HwDir });
  }
  return out;
}

/**
 * The other carriageway beside route `p` (one cell to its `side`): offset per
 * straight run, corners mitred, gaps filled, repeats dropped. Null if it
 * doesn't come out as a plain cell route (bends too close together).
 */
function besideRoute(p: ReadonlyArray<{ x: number; z: number; d: HwDir }>, side: 'left' | 'right'): Array<{ x: number; z: number }> | null {
  const off = (d: HwDir) => HW_VEC[side === 'left' ? leftOf(d) : rightOf(d)];
  // The corners of its line: where the offset lines of two runs meet.
  const at: Array<{ x: number; z: number; d: HwDir }> = [];
  for (let i = 0; i < p.length; i++) {
    const din = i > 0 ? p[i - 1].d : p[i].d, dout = p[i].d;
    if (i > 0 && i < p.length - 1 && din === dout) continue;
    const a = off(din), b = off(dout), u = HW_VEC[din], v = HW_VEC[dout];
    // a + s·u = b + t·v
    const det = u[1] * v[0] - u[0] * v[1];
    const s = det ? ((b[1] - a[1]) * v[0] - (b[0] - a[0]) * v[1]) / det : 0;
    at.push({ x: p[i].x + a[0] + s * u[0], z: p[i].z + a[1] + s * u[1], d: dout });
  }
  const out: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < at.length; i++) {
    const c = at[i], q = at[i + 1];
    if (!Number.isInteger(c.x) || !Number.isInteger(c.z)) return null;
    out.push({ x: c.x, z: c.z });
    if (!q) break;
    // Its run on to the next corner (on the inside of a bend shorter than the route's).
    const [vx, vz] = HW_VEC[c.d];
    const m = Math.max(Math.abs(q.x - c.x), Math.abs(q.z - c.z));
    if (m < 1 || c.x + vx * m !== q.x || c.z + vz * m !== q.z) return null;
    for (let k = 1; k < m; k++) out.push({ x: c.x + vx * k, z: c.z + vz * k });
  }
  const seen = new Set<string>();
  for (const c of out) {
    const k = `${c.x},${c.z}`;
    if (seen.has(k)) return null;
    seen.add(k);
  }
  return out;
}

/**
 * A bridge (over water / a valley / a lower road or rail) or a tunnel (through
 * a hill, or an underpass under a road) from abutment `a` to `b` over `inner`,
 * or why not (Hungarian).
 */
const SPAN_BACK = 6; // cells a motorway's tunnel may start before the first cell it can't go on
function spanOver(
  map: TerrainMap,
  inner: ReadonlyArray<{ x: number; z: number }>,
  a: [number, number],
  b: [number, number],
): { kind: StructureKind; a: [number, number]; b: [number, number] } | string {
  const bridge = structureProblem(map, 'bridge', a, b);
  if (!bridge) return { kind: 'bridge', a, b };
  const tunnel = structureProblem(map, 'tunnel', a, b);
  if (!tunnel) return { kind: 'tunnel', a, b };
  const wet = inner.some((c) => map.cells[c.x][c.z] === CellType.Water);
  return `${wet ? 'Híd' : 'Alagút / híd'}: ${wet ? bridge : tunnel}`;
}

/** The price of a plan's bridges / tunnels. */
export function spansPrice(plan: HighwayPlan): number {
  return plan.spans.reduce((s, sp) => s + structurePrice(sp.kind, sp.a, sp.b), 0);
}

/** May motorway cell (x, z) with direction d go here (new, or the same / an end of an existing one)? */
function cellProblem(map: TerrainMap, x: number, z: number, d: HwDir, plan: ReadonlySet<number>): string | null {
  if (x < 0 || z < 0 || x >= map.size || z >= map.size) return 'A térkép szélén nem fér el';
  const cur = hwAt(map, x, z);
  if (cur >= 0) {
    if (cur === d) return null;
    // Turning an end of an existing carriageway: nothing may follow it yet.
    const [vx, vz] = HW_VEC[cur];
    if (hwAt(map, x + vx, z + vz) < 0) return null;
    return 'Ütközik egy meglévő autópályával';
  }
  if (map.cells[x][z] === CellType.Road) {
    // An ordinary road cell only if it just joins (an end cap): nothing else hangs on it.
    if (isRamp(map, x, z) || hasCrossing(map, x, z) || hasDiagAt(map, x, z)) return 'Útba ütközik — keresztezni aluljáróval lehet';
    for (const [vx, vz] of HW_VEC.slice(0, 4)) {
      const nx = x + vx, nz = z + vz;
      if (!roadLinked(map, x, z, nx, nz) || plan.has(nx * map.size + nz) || hwAt(map, nx, nz) >= 0) continue;
      return 'Útba ütközik — keresztezni aluljáróval lehet';
    }
    return null;
  }
  if (map.cells[x][z] === CellType.Rail) return 'Sínbe ütközik — keresztezni hídon / aluljáróval lehet';
  if (!canBuildRoadAt(map, x, z, true)) return 'Akadály — ide nem építhető';
  return null;
}

/**
 * Plan a motorway along the drawn cell route `path`: the route is one
 * carriageway, the other goes beside it (left: the route is the forward
 * one; else right, the route the return one — e.g. carrying on from the
 * other carriageway's end).
 */
export function highwayPlan(map: TerrainMap, path: ReadonlyArray<{ x: number; z: number }>): HighwayPlan {
  const fail = (problem: string): HighwayPlan => ({ cells: [], links: [], newCells: 0, caps: [], spans: [], problem });
  if (path.length < 2) return fail('Húzd tovább');
  const p = withDirs(path);
  if (!p) return fail('Ide nem vezethető');
  for (let i = 1; i < p.length; i++) if (p[i].d === opposite(p[i - 1].d)) return fail('Itt nem fordulhat vissza');
  if (p[0].d > 3 || p[p.length - 1].d > 3) return fail('A vége legyen egyenes — húzd tovább');
  let first: string | null = null;
  for (const side of ['left', 'right'] as const) {
    const q = besideRoute(p, side);
    if (!q || q.length < 2) {
      first ??= 'Túl közeli kanyarok';
      continue;
    }
    // The route's own traffic goes forward on the left plan, back on the right one.
    const fwd = side === 'left' ? p : withDirs([...p].reverse())!;
    const back = side === 'left' ? withDirs([...q].reverse()) : withDirs(q);
    if (!back || !fwd) continue;
    const cells = [...fwd, ...back];
    const keys = new Set(cells.map((c) => c.x * map.size + c.z));
    if (keys.size !== cells.length) {
      first ??= 'Túl közeli kanyarok';
      continue;
    }
    // Cell by cell; a run of cells it can't go on is spanned (bridge / tunnel) on a straight stretch.
    // Through a hill both carriageways need the tunnel: the ground over one is raised, a road beside it would hang on a slope (`force`).
    const force = new Set<number>();
    const bad = (c: { x: number; z: number; d: HwDir }) => cellProblem(map, c.x, c.z, c.d, keys) ?? (force.has(c.x * map.size + c.z) ? 'A hegyen a két pálya csak együtt mehet át' : null);
    let problem: string | null = null;
    let kept: Array<{ x: number; z: number; d: HwDir }> = [];
    let spans: HighwayPlan['spans'] = [];
    for (let pass = 0; pass < 3; pass++) {
      problem = null;
      kept = [];
      spans = [];
      for (const row of [fwd, back]) {
        for (let i = 0; i < row.length && !problem; ) {
          const pr = bad(row[i]);
          if (!pr) {
            kept.push(row[i++]);
            continue;
          }
          if (hwAt(map, row[i].x, row[i].z) >= 0 || pr.startsWith('A térkép')) {
            problem = pr;
            break;
          }
          let j = i;
          while (j < row.length && bad(row[j])) j++;
          const a = row[i - 1], b = row[j];
          if (!a || !b || a.d > 3 || !row.slice(i - 1, j + 1).every((q) => q.d === a.d)) {
            problem = pr;
            break;
          }
          let span = spanOver(map, row.slice(i, j), [a.x, a.z], [b.x, b.z]);
          // That run alone can't be (e.g. only the hill's steep side): from the foot of the hill to the other side.
          for (let back = 0; typeof span === 'string' && back <= SPAN_BACK; back++) {
            const from = row[i - 1 - back];
            if (!from || from.d !== a.d || kept.length <= back || kept[kept.length - 1 - back] !== from) break;
            for (let k = j; k < row.length && k <= i + MAX_TUNNEL && row[k].d === a.d; k++) {
              if (bad(row[k]) || structureProblem(map, 'tunnel', [from.x, from.z], [row[k].x, row[k].z])) continue;
              span = { kind: 'tunnel', a: [from.x, from.z], b: [row[k].x, row[k].z] };
              kept.length -= back;
              j = k;
              break;
            }
          }
          if (typeof span === 'string') {
            problem = span;
            break;
          }
          spans.push(span);
          i = j;
        }
        if (problem) break;
      }
      if (problem) break;
      const open = new Set(kept.map((c) => c.x * map.size + c.z));
      let more = false;
      for (const sp of spans) {
        const inner = sp.kind === 'tunnel' ? interiorOf(sp) : [];
        if (!inner.some(([x, z]) => getSlopeKind(map, x, z) !== 'flat' || map.heights[x][z] > levelAt(map, sp.a) + 1e-6)) continue; // (an underpass)
        const [sx, sz] = [Math.sign(sp.b[1] - sp.a[1]), Math.sign(sp.b[0] - sp.a[0])];
        for (const [x, z] of inner)
          for (const g of [1, -1]) {
            const k = (x + g * sx) * map.size + z + g * sz;
            if (!open.has(k) || force.has(k)) continue;
            force.add(k);
            more = true;
          }
      }
      if (!more) break;
      if (pass === 2) problem = 'A hegyen a két pálya csak együtt mehet át';
    }
    if (problem) {
      first ??= problem;
      continue;
    }
    // Its diagonal steps: level, free ground beside them.
    const links: number[] = [];
    for (const row of [fwd, back])
      for (const c of row) {
        if (c.d < 4) continue;
        const nx = c.x + HW_VEC[c.d][0], nz = c.z + HW_VEC[c.d][1];
        if (!keys.has(nx * map.size + nz)) continue;
        if (diagLinked(map, c.x, c.z, nx, nz)) continue;
        if (!diagFree(map, c.x, c.z, nx, nz)) problem ??= 'Ívben / átlósan csak sík, szabad helyen fér el (Q: derékszögű)';
        links.push(diagKey(map.size, c.x, c.z, nx, nz));
      }
    if (problem) {
      first ??= problem;
      continue;
    }
    // End caps: past each end of each carriageway.
    const caps: Array<{ x: number; z: number }> = [];
    for (const row of [fwd, back]) {
      const a = row[0], b = row[row.length - 1];
      for (const [x, z] of [
        [a.x - HW_VEC[a.d][0], a.z - HW_VEC[a.d][1]],
        [b.x + HW_VEC[b.d][0], b.z + HW_VEC[b.d][1]],
      ]) {
        if (keys.has(x * map.size + z) || hwAt(map, x, z) >= 0) continue;
        if (map.cells[x]?.[z] === CellType.Road) continue;
        if (!canBuildRoadAt(map, x, z, true)) {
          problem = 'A vége nem köthető be (útvég: 2 szabad cella kell a pálya végén)';
          break;
        }
        caps.push({ x, z });
      }
    }
    // The two caps at each end must join (a truck turns round there): no step between levels.
    const capAt = (c: { x: number; z: number; d: HwDir }, ahead: boolean) => ({ x: c.x + (ahead ? 1 : -1) * HW_VEC[c.d][0], z: c.z + (ahead ? 1 : -1) * HW_VEC[c.d][1] });
    for (const [p1, p2] of [
      [capAt(fwd[0], false), capAt(back[back.length - 1], true)],
      [capAt(fwd[fwd.length - 1], true), capAt(back[0], false)],
    ]) {
      if (problem) break;
      if (hwAt(map, p1.x, p1.z) >= 0 || hwAt(map, p2.x, p2.z) >= 0) continue; // joins an existing motorway
      if (!trackStepOk(map, p1, p2, CellType.Road) && !trackStepOk(map, p2, p1, CellType.Road)) problem = 'A vége lejtőn van: a két útvég nem köthető össze (tereprendezés)';
    }
    if (problem) {
      first ??= problem;
      continue;
    }
    const newCells = kept.filter((c) => hwAt(map, c.x, c.z) < 0).length;
    return { cells: kept, links, newCells, caps, spans, problem: null };
  }
  return fail(first ?? 'Ide nem építhető');
}

/** A ramp at (x, z): the carriageway cell it serves (on its outer side, on a straight stretch), else why not. */
export function rampProblem(map: TerrainMap, x: number, z: number): string | null {
  if (x < 0 || z < 0 || x >= map.size || z >= map.size) return 'Ide nem tehető';
  if (hwAt(map, x, z) >= 0) return 'Az autópálya mellé, a külső oldalára tedd';
  if (isRamp(map, x, z)) return 'Itt már van felhajtó';
  if (hasDiagAt(map, x, z)) return 'Átlós útra nem tehető';
  const cur = map.cells[x][z];
  if (cur !== CellType.Road && !canBuildRoadAt(map, x, z, true)) return 'Akadály — ide nem építhető';
  let found = 0;
  for (let d = 0 as HwDir; d < 4; d = (d + 1) as HwDir) {
    const [vx, vz] = HW_VEC[d];
    const h = hwAt(map, x + vx, z + vz);
    if (h < 0) continue;
    // We must be on its right: the cell is at H + right(h), i.e. d = left(h).
    if (d !== leftOf(h as HwDir)) return 'Csak a külső (jobb) oldalra — a két pálya közé nem';
    // A straight stretch: the cell before flows straight in.
    const [bx, bz] = HW_VEC[h];
    if (hwAt(map, x + vx - bx, z + vz - bz) !== h) return 'Csak egyenes szakasz mellé';
    found++;
  }
  if (!found) return 'Az autópálya mellé tedd (a külső oldalára)';
  if (found > 1) return 'Két pálya mellé nem tehető';
  return null;
}
