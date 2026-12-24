/**
 * Diagonal roads: links between two road cells that touch at a corner.
 *
 * Side-by-side road cells are joined by themselves; corner-to-corner ones only
 * if the link is in `map.roadDiag`. Such a stretch cuts the corners of the two
 * cells beside it: those become CellType.Verge (nothing else can be built
 * there). So the arms of a road cell are always at least 90° apart, and two
 * roads never run side by side on the same ground.
 *
 * Only basics here (terrain types); the rules and the curves: roadShape.ts.
 */

import { CellType, type TerrainMap } from './terrain';

/** The 8 directions: +x, +z, −x, −z (as HW_VEC), then the diagonals between them. */
export const DIR8: ReadonlyArray<readonly [number, number]> = [
  [1, 0], [0, 1], [-1, 0], [0, -1],
  [1, 1], [-1, 1], [-1, -1], [1, -1],
];
export const opp8 = (d: number) => (d < 4 ? (d + 2) % 4 : 4 + ((d - 2) % 4));

/** Key of the diagonal link between two cells (either order) in `map.roadDiag`. */
export function diagKey(n: number, x: number, z: number, nx: number, nz: number): number {
  return nx > x ? (x * n + z) * 2 + (nz > z ? 0 : 1) : (nx * n + nz) * 2 + (z > nz ? 0 : 1);
}
/** The two cells of a link. */
export function diagCells(n: number, key: number): [[number, number], [number, number]] {
  const c = key >> 1, x = Math.floor(c / n), z = c % n;
  return [[x, z], [x + 1, z + (key & 1 ? -1 : 1)]];
}

export function diagLinked(map: TerrainMap, x: number, z: number, nx: number, nz: number): boolean {
  return !!map.roadDiag?.size && Math.abs(nx - x) === 1 && Math.abs(nz - z) === 1 && map.roadDiag.has(diagKey(map.size, x, z, nx, nz));
}

/** Does a diagonal stretch begin at (x, z)? */
export function hasDiagAt(map: TerrainMap, x: number, z: number): boolean {
  if (!map.roadDiag?.size) return false;
  for (let d = 4; d < 8; d++) if (diagLinked(map, x, z, x + DIR8[d][0], z + DIR8[d][1])) return true;
  return false;
}

/** The road cell a vehicle at world point (x, z) is on: beside a diagonal (Verge) the nearest end of it. */
export function roadCell(map: TerrainMap, x: number, z: number): [number, number] {
  const cx = Math.round(x), cz = Math.round(z);
  if (map.cells[cx]?.[cz] !== CellType.Verge) return [cx, cz];
  let best: [number, number] = [cx, cz], bd = Infinity;
  for (let d = 0; d < 4; d++) {
    const nx = cx + DIR8[d][0], nz = cz + DIR8[d][1];
    if (map.cells[nx]?.[nz] !== CellType.Road) continue;
    const r = Math.hypot(nx - x, nz - z);
    if (r < bd) {
      bd = r;
      best = [nx, nz];
    }
  }
  return best;
}
