/**
 * The shape of motorways: which cell follows which, and the wide curves they
 * bend in (the drawing and the trucks' lanes both take them from here).
 */

import { DIR8, dirCosine, stepLength } from './roadDiag';

/** cell index (x·size + z) → the direction (DIR8) traffic leaves it. */
export type HwCells = ReadonlyMap<number, number>;

/** Tangent of a 45° bend (cells, at most), of an old right-angled corner; the shortest straight run between two bends (steps). */
const BEND = 1.8;
const CORNER = 0.7;
export const HW_RUN = 3;

/** The cell traffic at `k` goes on to, or -1 (the end; or a bridge / tunnel). */
export function hwNext(hw: HwCells, n: number, k: number): number {
  const d = hw.get(k);
  if (d === undefined) return -1;
  const x = Math.floor(k / n) + DIR8[d][0], z = (k % n) + DIR8[d][1];
  if (x < 0 || z < 0 || x >= n || z >= n) return -1;
  const q = x * n + z, e = hw.get(q);
  return e !== undefined && dirCosine(d, e) > -0.1 ? q : -1;
}
/** The cell it comes from, or -1. */
export function hwPrev(hw: HwCells, n: number, k: number): number {
  const own = hw.get(k);
  if (own === undefined) return -1;
  const x = Math.floor(k / n), z = k % n;
  let best = -1, bc = -0.1;
  for (let d = 0; d < 8; d++) {
    const px = x - DIR8[d][0], pz = z - DIR8[d][1];
    if (px < 0 || pz < 0 || px >= n || pz >= n || hw.get(px * n + pz) !== d) continue;
    const c = dirCosine(d, own);
    if (c > bc) {
      bc = c;
      best = px * n + pz;
    }
  }
  return best;
}

/** Tangent length of the motorway's bend at cell `k`, 0 if it goes straight on there. */
export function hwReach(hw: HwCells, n: number, k: number): number {
  const p = hwPrev(hw, n, k);
  if (p < 0) return 0;
  const din = hw.get(p)!, d = hw.get(k)!;
  if (din === d) return 0;
  const max = din < 4 && d < 4 ? CORNER : BEND;
  // Straight that way as far as the next bend: half of it is that one's.
  let back = 0;
  for (let q = p, i = 0; i < 4; i++) {
    back += stepLength(din);
    const o = hwPrev(hw, n, q);
    if (o < 0) {
      back *= 2;
      break;
    }
    if (hw.get(o) !== din) break;
    q = o;
  }
  let on = 0;
  for (let q = k, i = 0; i < 4; i++) {
    const o = hwNext(hw, n, q);
    if (o < 0) {
      on = (on + 0.5) * 2;
      break;
    }
    on += stepLength(d);
    if (hw.get(o) !== d) break;
    q = o;
  }
  return Math.min(max, back / 2, on / 2);
}
