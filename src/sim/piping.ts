/**
 * piping — pipes laid tile by tile on the grid of a hall (the power plant's, the
 * refinery's): which of them are joined, and what a stroke of the mouse joins.
 *
 * A pipe goes on only where it was drawn (`ends`), so two can run side by side.
 * Each kind of pipe lies in a layer of its own and may cross the others.
 * Pure TypeScript.
 */

import { ROT_DIR, type Rot } from './interior';

/** One tile of pipe. */
export interface Tube<K extends string> {
  readonly kind: K;
  readonly x: number;
  readonly z: number;
  readonly rot: Rot;
  /** The sides it goes on to other pipes (bit = direction); left out: to every pipe beside it. */
  readonly ends?: number;
}

const ALL = 15;
export const opposite = (r: number): Rot => ((r + 2) % 4) as Rot;
export const bits = (n: number): number => ROT_DIR.filter((_, r) => n & (1 << r)).length;
/** The direction from one tile to the next. */
export const headed = (a: readonly [number, number], b: readonly [number, number]): Rot => (b[0] > a[0] ? 0 : b[1] > a[1] ? 1 : b[0] < a[0] ? 2 : 3);
/** Two pipes beside each other, `b` in direction `r` from `a`: are they one? */
export const joined = (a: { ends?: number }, b: { ends?: number }, r: number): boolean => !!((a.ends ?? ALL) & (1 << r) && (b.ends ?? ALL) & (1 << opposite(r)));

/** The pipework of a hall. `layerOf`: which pipes can be one; `portEnds`: the sides on which a pipe goes into a machine (bits). */
export function piping<K extends string, P extends Tube<K>>(layerOf: (k: K) => string, portEnds: (parts: readonly P[], p: P) => number) {
  /** The sides on which a pipe really is joined to another one (bits). */
  const pipeEnds = (parts: readonly P[], p: P): number => {
    let n = 0;
    ROT_DIR.forEach(([dx, dz], r) => {
      if (parts.some((q) => layerOf(q.kind) === layerOf(p.kind) && q.x === p.x + dx && q.z === p.z + dz && joined(p, q, r))) n |= 1 << r;
    });
    return n;
  };

  /**
   * A pipe drawn along `path` (tiles one beside the other): its tiles, each joined to
   * the one before and after it, not to those it only runs along. An end left open is
   * joined to the pipe it runs into, or to another open end that points at it (whose tile is
   * then given back too, with its new `ends`).
   */
  const draw = (parts: readonly P[], kind: K, path: ReadonlyArray<readonly [number, number]>): Array<Tube<K>> => {
    const at = (x: number, z: number) => parts.find((q) => layerOf(q.kind) === layerOf(kind) && q.x === x && q.z === z);
    const bare = (x: number, z: number) => ({ kind, x, z, rot: 0, ends: 0 }) as unknown as P;
    const ends = path.map(([x, z]) => {
      const was = at(x, z);
      return was ? pipeEnds(parts, was) : 0;
    });
    for (let i = 1; i < path.length; i++) {
      const r = headed(path[i - 1], path[i]);
      ends[i - 1] |= 1 << r;
      ends[i] |= 1 << opposite(r);
    }
    const others = new Map<P, number>();
    const beside = (i: number, r: number): P | undefined => {
      const x = path[i][0] + ROT_DIR[r][0], z = path[i][1] + ROT_DIR[r][1];
      return path.some((t) => t[0] === x && t[1] === z) ? undefined : at(x, z);
    };
    /** Is there an open end in direction `r` that points here (a pipe beside it running the same way doesn't)? */
    const meets = (i: number, r: number): boolean => {
      const q = beside(i, r);
      if (!q) return false;
      const e = pipeEnds(parts, q) | portEnds(parts, q);
      return !e || e === 1 << r;
    };
    const join = (i: number, r: number) => {
      const q = beside(i, r);
      if (!q) return;
      ends[i] |= 1 << r;
      others.set(q, (others.get(q) ?? pipeEnds(parts, q)) | (1 << opposite(r)));
    };
    const all = [0, 1, 2, 3], last = path.length - 1;
    if (last === 0) {
      // One tile: it closes the gap between open ends, or goes on from the pipe beside it.
      if (at(...(path[0] as [number, number]))) return [{ kind, x: path[0][0], z: path[0][1], rot: 0, ends: ends[0] }];
      const near = all.filter((r) => beside(0, r)), loose = near.filter((r) => meets(0, r));
      for (const r of loose.length ? near.filter((q) => loose.includes(q) || loose.includes(opposite(q))) : near.slice(0, 1)) join(0, r);
    } else
      for (const [i, from] of [[0, 1], [last, last - 1]]) {
        const [x, z] = path[i], was = at(x, z);
        if (bits(ends[i] | portEnds(parts, bare(x, z))) > 1) continue;
        const ahead = headed(path[from], path[i]);
        if (beside(i, ahead)) join(i, ahead);
        else if (!was) {
          const r = all.find((q) => q !== opposite(ahead) && meets(i, q));
          if (r !== undefined) join(i, r);
        }
      }
    return [...path.map(([x, z], i): Tube<K> => ({ kind, x, z, rot: 0, ends: ends[i] })), ...[...others].map(([q, e]): Tube<K> => ({ kind: q.kind, x: q.x, z: q.z, rot: 0, ends: e }))];
  };
  return { pipeEnds, draw };
}
