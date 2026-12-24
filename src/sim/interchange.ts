/**
 * Motorway junctions with long slip roads, put down with one click on a
 * straight stretch of motorway:
 *
 *   - a RAMP PAIR (felhajtó): on one side, a slip road off and one on, meeting
 *     at a road end 3 cells out, where the user's road joins (or a T with the
 *     road that ends there);
 *   - a full INTERCHANGE (rombusz): both sides, joined by a road through an
 *     underpass below the motorway.
 *
 * The slip roads are ordinary road cells, tied to the carriageway by a
 * diagonal link (`map.roadDiag`): traffic can only leave / join the way it
 * runs (highway.ts `roadStep`), which makes them one-way.
 */

import { CellType, canBuildRoadAt, type TerrainMap } from './terrain';
import { HW_VEC, hwAt, isRamp, leftOf, rightOf, type HwDir } from './highway';
import { diagKey, diagLinked, DIR8, hasDiagAt, opp8 } from './roadDiag';
import { diagFree, mapNet } from './roadShape';
import { structureAt, structurePrice, structureProblem, trenchAt, type PlannedSpan } from './structures';
import { hasRailAt } from './railNet';

/** Cells from the carriageway to the road end, and along it from there to where the slip roads leave / join. */
const OUT = 3;
const HALF = 5;
/** Price of one slip road ($), besides the road cells and the underpass. */
const SLIP_PRICE = 150;
const ROAD_CELL = 10;

export interface InterchangePlan {
  /** The motorway cell it is on. */
  x: number;
  z: number;
  /** Road cells (new and existing). */
  cells: Array<{ x: number; z: number }>;
  /** The roads as lines of cells (for the preview). */
  ways: Array<Array<{ x: number; z: number }>>;
  /** Diagonal links (`roadDiag` keys). */
  links: number[];
  /** The underpass to build (full; not if there is one already). */
  span: PlannedSpan | null;
  cost: number;
  problem: string | null;
}

/** Plan it at motorway cell (x, z): on its outer side only, or `full`: the other carriageway's too. */
export function interchangePlan(map: TerrainMap, x: number, z: number, full: boolean): InterchangePlan {
  const n = map.size;
  const out: InterchangePlan = { x, z, cells: [], ways: [], links: [], span: null, cost: 0, problem: null };
  const fail = (problem: string) => ({ ...out, cells: [], ways: [], links: [], span: null, problem });
  const h = hwAt(map, x, z) as HwDir;
  if ((h as number) < 0) return fail('Autópályára tedd');
  if (h > 3) return fail('Csak egyenes, nem átlós szakaszra');
  const inside = (a: number, b: number) => a > 0 && b > 0 && a < n - 1 && b < n - 1;
  const seen = new Set<number>();
  const put = (a: number, b: number) => {
    if (seen.has(a * n + b)) return;
    seen.add(a * n + b);
    out.cells.push({ x: a, z: b });
  };
  const level = map.heights[x][z];
  /** One side: carriageway cell (hx, hz), direction d. */
  const side = (hx: number, hz: number, d: HwDir): string | null => {
    const f = HW_VEC[d], r = HW_VEC[rightOf(d)];
    const at = (a: number, o: number): [number, number] => [hx + f[0] * a + r[0] * o, hz + f[1] * a + r[1] * o];
    for (let a = -HALF - 1; a <= HALF + 1; a++) {
      const [cx, cz] = at(a, 0);
      if (hwAt(map, cx, cz) !== d || structureAt(map, cx, cz)?.role === 'abutment') return 'Hosszabb egyenes autópálya kell (13 mező)';
      if (map.heights[cx][cz] !== level) return 'Csak sík terepen';
    }
    // Off: down to the road end's row, then along it; on: back up.
    const way: Array<[number, number]> = [];
    for (let k = 0; k <= OUT; k++) way.push(at(-HALF + k, k));
    for (let a = -HALF + OUT + 1; a < HALF - OUT; a++) way.push(at(a, OUT));
    for (let k = OUT; k >= 0; k--) way.push(at(HALF - k, k));
    out.ways.push(way.map(([a, b]) => ({ x: a, z: b })));
    for (let i = 1; i < way.length - 1; i++) {
      const [cx, cz] = way[i], end = i === (way.length - 1) / 2;
      if (!inside(cx, cz)) return 'A térkép szélén nem fér el';
      const t = map.cells[cx][cz];
      if (map.heights[cx][cz] !== level) return 'Csak sík terepen';
      if (t === CellType.Road ? !end || isRamp(map, cx, cz) || hasDiagAt(map, cx, cz) || hasRailAt(map, cx, cz) || structureAt(map, cx, cz) || trenchAt(map, cx, cz) : !canBuildRoadAt(map, cx, cz, true))
        return 'Nem fér el — szabad hely kell az autópálya mellett (11×3 mező)';
      put(cx, cz);
    }
    for (let i = 1; i < way.length; i++) {
      const [ax, az] = way[i - 1], [bx, bz] = way[i];
      if (ax === bx || az === bz) continue;
      if (diagLinked(map, ax, az, bx, bz) || !diagFree(map, ax, az, bx, bz, (a, b) => hwAt(map, a, b) === d)) return 'Nem fér el — szabad, sík hely kell az autópálya mellett (11×3 mező)';
      out.links.push(diagKey(n, ax, az, bx, bz));
    }
    return null;
  };
  let problem = side(x, z, h);
  out.cost = 2 * SLIP_PRICE;
  if (!problem && full) {
    const l = HW_VEC[leftOf(h)], ox = x + l[0], oz = z + l[1];
    if (hwAt(map, ox, oz) !== opp8(h)) return fail('Mindkét irány pályája kell hozzá egymás mellett');
    problem = side(ox, oz, opp8(h) as HwDir);
    out.cost *= 2;
    if (!problem) {
      // The road below both carriageways: underpass (its ends right beside them), a ramp cell, the road end.
      const a: [number, number] = [x - l[0], z - l[1]], b: [number, number] = [ox + l[0], oz + l[1]];
      out.ways.push([{ x: x - l[0] * OUT, z: z - l[1] * OUT }, { x: ox + l[0] * OUT, z: oz + l[1] * OUT }]);
      const there = structureAt(map, x, z);
      const same = (p: readonly number[], q: readonly number[]) => p[0] === q[0] && p[1] === q[1];
      if (there && there.s.kind === 'tunnel' && there.s.carries !== 'rail' && [[a, b], [b, a]].some(([p, q]) => same(there.s.a, p) && same(there.s.b, q))) {
        // Already an underpass here: the slip roads join its road.
      } else {
        problem = structureProblem(map, 'tunnel', a, b);
        out.span = { kind: 'tunnel', a, b };
        out.cost += structurePrice('tunnel', a, b);
      }
      for (let k = 1; k < OUT; k++) {
        put(x - l[0] * k, z - l[1] * k);
        put(ox + l[0] * k, oz + l[1] * k);
      }
      // (That column: free, or a road running through it only.)
      if (!problem)
        for (let k = 1; k < OUT && !problem; k++)
          for (const [cx, cz] of [[x - l[0] * k, z - l[1] * k], [ox + l[0] * k, oz + l[1] * k]]) {
            if (map.heights[cx][cz] !== level) problem = 'Csak sík terepen';
            else if (map.cells[cx][cz] !== CellType.Road && !canBuildRoadAt(map, cx, cz, true)) problem = 'Nem fér el az aluljáró — szabad hely kell';
            else if (hasRailAt(map, cx, cz) || hasDiagAt(map, cx, cz)) problem = 'Útban van valami az aluljárónál';
          }
    }
  }
  if (problem) return fail(problem);
  out.cost += out.cells.filter((c) => map.cells[c.x][c.z] !== CellType.Road).length * ROAD_CELL;
  return out;
}

/** The best place near (x, z) — on / beside a motorway: the nearest one it fits, else why not there. Null: no motorway near. */
export function interchangeSpot(map: TerrainMap, x: number, z: number, full: boolean): InterchangePlan | null {
  let best: [number, number] | null = null, bd = Infinity;
  for (let a = -4; a <= 4; a++)
    for (let b = -4; b <= 4; b++) {
      const h = hwAt(map, x + a, z + b) as HwDir, d = Math.hypot(a, b);
      if (h < 0 || h > 3 || d >= bd) continue;
      // The carriageway whose outer side the cursor is on.
      const r = HW_VEC[rightOf(h)];
      if (!full && -(a * r[0] + b * r[1]) < 0) continue;
      bd = d;
      best = [x + a, z + b];
    }
  if (!best) return null;
  const f = HW_VEC[hwAt(map, ...best)];
  let first: InterchangePlan | null = null;
  for (const k of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6]) {
    const cx = best[0] + f[0] * k, cz = best[1] + f[1] * k;
    if (hwAt(map, cx, cz) < 0) continue;
    const p = interchangePlan(map, cx, cz, full);
    if (!p.problem) return p;
    first ??= p;
  }
  return first;
}

/** Slip-road cells (one-way): from a link with a carriageway on to where other roads join. Cell index → the DIR8 direction traffic leaves it. */
const slipCache = new WeakMap<TerrainMap, Map<number, number>>();
export function slipCells(map: TerrainMap): Map<number, number> {
  let m = slipCache.get(map);
  if (m) return m;
  slipCache.set(map, (m = new Map()));
  if (!map.highway?.size || !map.roadDiag?.size) return m;
  const n = map.size, net = mapNet(map);
  for (const [k, h] of map.highway) {
    if (h > 3) continue;
    const x = Math.floor(k / n), z = k % n;
    for (let d = 4; d < 8; d++) {
      let cx = x + DIR8[d][0], cz = z + DIR8[d][1];
      if (!diagLinked(map, x, z, cx, cz) || hwAt(map, cx, cz) >= 0) continue;
      // Leaving (half right) or joining (it comes from half behind)?
      const off = DIR8[d][0] * DIR8[h][0] + DIR8[d][1] * DIR8[h][1] > 0;
      let dir = d;
      for (let i = 0; i < HALF; i++) {
        const bits = net.dirs(cx, cz) & ~(1 << opp8(dir));
        if (!bits || bits & (bits - 1)) break; // an end / a junction
        const next = 31 - Math.clz32(bits);
        m.set(cx * n + cz, off ? next : opp8(dir));
        cx += DIR8[next][0];
        cz += DIR8[next][1];
        dir = next;
        if (hwAt(map, cx, cz) >= 0) break;
      }
    }
  }
  return m;
}

/** The slip road (up to where other roads join) cell (x, z) is part of; empty: none. */
export function slipOf(map: TerrainMap, x: number, z: number): Array<[number, number]> {
  const slips = slipCells(map), n = map.size, net = mapNet(map);
  if (!slips.has(x * n + z)) return [];
  const out: Array<[number, number]> = [[x, z]], seen = new Set([x * n + z]);
  for (const [a, b] of out)
    for (let d = 0; d < 8; d++) {
      const p = a + DIR8[d][0], q = b + DIR8[d][1], k = p * n + q;
      if (!(net.dirs(a, b) & (1 << d)) || !slips.has(k) || seen.has(k)) continue;
      seen.add(k);
      out.push([p, q]);
    }
  return out;
}
