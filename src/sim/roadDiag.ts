/**
 * Diagonal roads: links between two road cells that touch at a corner.
 *
 * Side-by-side road cells are joined by themselves; corner-to-corner ones only
 * if the link is in `map.roadDiag`. Such a stretch cuts the corners of the two
 * cells beside it: those become CellType.Verge (nothing else can be built
 * there). So the arms of a road cell are always at least 90° apart, and two
 * roads never run side by side on the same ground.
 *
 * Except where a diagonal joins (or crosses) a straight road: then one of the
 * two cells beside it is that road. The link between it and the diagonal's
 * far end is cut (`map.roadCut`), so they meet at the junction only.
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

export const stepLength = (d: number) => (d < 4 ? 1 : Math.SQRT2);
export const dirCosine = (a: number, b: number) => (DIR8[a][0] * DIR8[b][0] + DIR8[a][1] * DIR8[b][1]) / (stepLength(a) * stepLength(b));
/** Direction `d` turned by `k` × 45° to the right (+) / left (−). */
export const turn8 = (d: number, k: number): number => {
  const i = (((d < 4 ? d * 2 : (d - 4) * 2 + 1) + k) % 8 + 8) % 8;
  return i % 2 ? 4 + (i - 1) / 2 : i / 2;
};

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

/** Key of the link between two side-by-side cells (either order) in `map.roadCut`. */
export const orthKey = (n: number, x: number, z: number, nx: number, nz: number) => (Math.min(x, nx) * n + Math.min(z, nz)) * 2 + (x === nx ? 1 : 0);
/** Are these two neighbouring road cells kept apart (a diagonal road joins beside)? */
export function roadCutAt(map: TerrainMap, x: number, z: number, nx: number, nz: number): boolean {
  return !!map.roadCut?.size && Math.abs(nx - x) + Math.abs(nz - z) === 1 && map.roadCut.has(orthKey(map.size, x, z, nx, nz));
}

/** A large roundabout, by its centre cell (rounds.ts). */
export interface Round {
  readonly x: number;
  readonly z: number;
}
/** The large roundabout whose 5 × 5 lot (x, z) is on, or null. */
export function roundAt(map: TerrainMap, x: number, z: number): Round | null {
  if (!map.rounds?.length) return null;
  for (const r of map.rounds) if (Math.abs(r.x - x) <= 2 && Math.abs(r.z - z) <= 2) return r;
  return null;
}
/** Is (x, z) an arm of one: which side `d` (+x, +z, −x, −z)? */
export function roundArm(map: TerrainMap, x: number, z: number): { r: Round; d: number } | null {
  const r = roundAt(map, x, z);
  if (!r) return null;
  const d = [0, 1, 2, 3].find((k) => r.x + DIR8[k][0] * 2 === x && r.z + DIR8[k][1] * 2 === z);
  return d === undefined ? null : { r, d };
}

/** How far (cells) a slanted junction reaches along the two roads 45° apart: nearer than this their traffic is in each other's way. */
const SLANT_REACH = 1;
/**
 * As `roadCell`, for the junction rules: on the two arms of a slanted junction
 * the first stretch counts as the junction itself (trucks wait before it).
 */
export function junctionCell(map: TerrainMap, x: number, z: number): [number, number] {
  const c = roadCell(map, x, z);
  if (!map.roadCut?.size) return c;
  for (let d = 0; d < 4; d++) {
    if (!roadCutAt(map, c[0], c[1], c[0] + DIR8[d][0], c[1] + DIR8[d][1])) continue;
    for (const e of [(d + 1) % 4, (d + 3) % 4])
      // The junction: beside this cell (it is the straight road), or beside the other one.
      for (const [rx, rz, px, pz] of [
        [c[0] + DIR8[e][0], c[1] + DIR8[e][1], c[0] + DIR8[d][0], c[1] + DIR8[d][1]],
        [c[0] + DIR8[d][0] + DIR8[e][0], c[1] + DIR8[d][1] + DIR8[e][1], c[0], c[1]],
      ])
        if (diagLinked(map, rx, rz, px, pz) && Math.hypot(x - rx, z - rz) < SLANT_REACH) return [rx, rz];
  }
  return c;
}

/** Does a diagonal stretch begin at (x, z)? */
export function hasDiagAt(map: TerrainMap, x: number, z: number): boolean {
  if (!map.roadDiag?.size) return false;
  for (let d = 4; d < 8; d++) if (diagLinked(map, x, z, x + DIR8[d][0], z + DIR8[d][1])) return true;
  return false;
}

/**
 * The road cell a vehicle at world point (x, z) is on: beside a diagonal
 * (Verge) the nearest end of it; where a diagonal joins a straight road, the
 * one whose line is nearer. (On a large roundabout: the cell itself.)
 */
export function roadCell(map: TerrainMap, x: number, z: number): [number, number] {
  const cx = Math.round(x), cz = Math.round(z);
  if (map.roadCut?.size && map.cells[cx]?.[cz] === CellType.Road)
    for (let d = 0; d < 4; d++) {
      const px = cx + DIR8[d][0], pz = cz + DIR8[d][1];
      if (!roadCutAt(map, cx, cz, px, pz)) continue;
      for (const e of [(d + 1) % 4, (d + 3) % 4]) {
        const rx = cx + DIR8[e][0], rz = cz + DIR8[e][1];
        if (!diagLinked(map, rx, rz, px, pz)) continue;
        // Off the straight road's line / the diagonal's.
        const off = Math.abs((x - cx) * DIR8[d][0] + (z - cz) * DIR8[d][1]);
        const slant = Math.abs((x - rx) * (pz - rz) - (z - rz) * (px - rx)) * Math.SQRT1_2;
        if (slant < off) return Math.hypot(rx - x, rz - z) <= Math.hypot(px - x, pz - z) ? [rx, rz] : [px, pz];
      }
    }
  if (map.cells[cx]?.[cz] !== CellType.Verge || roundAt(map, cx, cz)) return [cx, cz];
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
