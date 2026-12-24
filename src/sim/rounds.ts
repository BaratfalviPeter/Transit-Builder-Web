/**
 * Large roundabouts: a one-way ring round a green island, on 5 × 5 cells.
 *
 * `map.rounds` holds their centres. Four road cells of the lot are its ARMS
 * (the middle of each side, `roundArm`): a road joins there, square to the
 * side. The rest of the lot is CellType.Verge. The ring itself isn't cells:
 * a truck's route goes arm → next arm (counter-clockwise, right-hand
 * traffic), its lane runs round the circle (transport `buildLane`), and
 * whoever is on the ring goes first.
 *
 * It can be put on free ground, or over a crossing: roads inside the lot give
 * way to it, as long as they leave it at the arms.
 */

import { hwAt, isRamp, roadLinked } from './highway';
import { hasRailAt } from './railNet';
import { diagLinked, DIR8, roundAt, roundArm, type Round } from './roadDiag';
import { stationAt } from './stations';
import { structureAt, trenchAt } from './structures';
import { CellType, getSlopeKind, type TerrainMap } from './terrain';

/** Half the lot (cells from the centre): 5 × 5. */
export const ROUND_HALF = 2;
/** The ring: the trucks' circle, and the asphalt's inner / outer edge (cells). */
export const ROUND_R = 1.87;
export const ROUND_IN = 1.42;
export const ROUND_OUT = 2.3;
/** Radius of the way in / out: it leaves the road's lane exactly at the lot's edge. */
export const ROUND_TURN = 0.836;
/** Price ($). */
export const ROUND_PRICE = 3000;

const FREE = new Set<CellType>([CellType.Empty, CellType.Hill, CellType.Forest, CellType.Verge, CellType.Road]);

/** The lot's cells. */
export function roundCells(r: Round): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let a = -ROUND_HALF; a <= ROUND_HALF; a++) for (let b = -ROUND_HALF; b <= ROUND_HALF; b++) out.push([r.x + a, r.z + b]);
  return out;
}
/** The arm cell on side `d` (HW_VEC order: +x, +z, −x, −z). */
export const armCell = (r: Round, d: number): [number, number] => [r.x + DIR8[d][0] * ROUND_HALF, r.z + DIR8[d][1] * ROUND_HALF];

/** Why no roundabout fits with its centre at (x, z), or null. */
export function roundProblem(map: TerrainMap, x: number, z: number): string | null {
  const n = map.size, H = ROUND_HALF;
  if (x - H < 1 || z - H < 1 || x + H >= n - 1 || z + H >= n - 1) return 'A térkép szélén nem fér el (5×5 mező)';
  const r = { x, z }, h = map.heights[x][z];
  const inside = (a: number, b: number) => Math.abs(a - x) <= H && Math.abs(b - z) <= H;
  for (const [a, b] of roundCells(r)) {
    if (roundAt(map, a, b)) return 'Itt már van egy nagy körforgalom';
    if (!FREE.has(map.cells[a][b])) return map.cells[a][b] === CellType.Water ? 'Víz — 5×5 szabad mező kell' : 'Nem fér el — 5×5 szabad mező kell';
    if (hasRailAt(map, a, b)) return 'Sín van az útjában';
    if (stationAt(map, a, b)) return 'Megálló van az útjában';
    if (hwAt(map, a, b) >= 0 || isRamp(map, a, b)) return 'Autópályára nem tehető';
    if (structureAt(map, a, b) || trenchAt(map, a, b)) return 'Híd / alagút van az útjában';
    if (map.heights[a][b] !== h || getSlopeKind(map, a, b) !== 'flat') return 'Sík hely kell (5×5 mező) — szintezd el (R / F)';
  }
  for (const [a, b] of roundCells(r))
    for (let d = 0; d < 8; d++) {
      const [dx, dz] = DIR8[d], p = a + dx, q = b + dz;
      if (inside(p, q)) continue;
      const arm = d < 4 && a === x + dx * H && b === z + dz * H;
      if (arm && roundArm(map, p, q)) return 'Túl közel van a másik körforgalomhoz';
      if (map.cells[a][b] !== CellType.Road || arm) continue;
      if (d < 4 ? roadLinked(map, a, b, p, q) : diagLinked(map, a, b, p, q)) return 'Az utaknak a négy oldal közepén, merőlegesen kell befutniuk';
    }
  return null;
}

/**
 * Where a click near (x, z) puts it: there, or on the crossing right beside
 * the cursor, else at a neighbouring cell where it fits.
 */
export function roundSpot(map: TerrainMap, x: number, z: number): { x: number; z: number; problem: string | null } {
  const problem = roundProblem(map, x, z);
  if (!problem || roundAt(map, x, z)) return { x, z, problem };
  for (let d = 0; d < 8; d++) {
    const a = x + DIR8[d][0], b = z + DIR8[d][1];
    if (map.cells[a]?.[b] === CellType.Road && !roundProblem(map, a, b)) return { x: a, z: b, problem: null };
  }
  return { x, z, problem };
}
