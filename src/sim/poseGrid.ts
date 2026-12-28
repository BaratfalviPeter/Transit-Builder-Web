/**
 * Where the trucks are during a tick, by truck id — and, as a grid of
 * squares, who is near a place: so that a truck looks only at the ones round
 * it, not at every truck on the map.
 */

import type { TruckPose } from './transport';

/** Side of a square (cells): about what a truck looks at. */
const SQUARE = 4;
/** (Keeps the keys of squares left of / above the map apart, too.) */
const ROW = 1 << 12;

const keyOf = (x: number, z: number) => (Math.floor(x / SQUARE) + 8) * ROW + Math.floor(z / SQUARE) + 8;

/** No part of a truck is farther than this from its pose's centre (the hitch). */
export const TRUCK_REACH = 0.7;

export class PoseGrid<T extends { readonly id: number }> extends Map<number, TruckPose> {
  private readonly squares = new Map<number, T[]>();
  private readonly at = new Map<number, number>();
  private readonly byId = new Map<number, T>();

  constructor(trucks: readonly T[]) {
    super();
    for (const t of trucks) this.byId.set(t.id, t);
  }

  override set(id: number, p: TruckPose): this {
    const k = keyOf(p.x, p.z), t = this.byId.get(id);
    if (t && this.at.get(id) !== k) {
      this.lift(id);
      this.at.set(id, k);
      const s = this.squares.get(k);
      if (s) s.push(t);
      else this.squares.set(k, [t]);
    }
    return super.set(id, p);
  }

  override delete(id: number): boolean {
    this.lift(id);
    return super.delete(id);
  }

  /** Take it out of its square. */
  private lift(id: number): void {
    const k = this.at.get(id);
    if (k === undefined) return;
    this.at.delete(id);
    const s = this.squares.get(k)!;
    s.splice(s.findIndex((t) => t.id === id), 1);
  }

  /** The trucks whose centre may be within `r` of (x, z) (some a bit farther), by id: the older first. */
  near(x: number, z: number, r: number): T[] {
    const out: T[] = [];
    const x1 = Math.floor((x + r) / SQUARE), z1 = Math.floor((z + r) / SQUARE);
    for (let i = Math.floor((x - r) / SQUARE); i <= x1; i++)
      for (let j = Math.floor((z - r) / SQUARE); j <= z1; j++) {
        const s = this.squares.get((i + 8) * ROW + j + 8);
        if (s) for (const t of s) out.push(t);
      }
    return out.sort((a, b) => a.id - b.id);
  }
}
