/**
 * layout — machines standing on the tiles of a hall (the power plant's, the
 * refinery's): which tiles they take when turned, and a hall's layout that can be
 * changed, undone and watched. Pure TypeScript.
 */

import { ROT_DIR, type Rot } from './interior';

type Tile = [number, number];
interface Stands<K extends string> {
  readonly kind: K;
  readonly x: number;
  readonly z: number;
  readonly rot: Rot;
}

/** The tiles machines take; `sizeOf`: length along its direction, width across, unturned. */
export function footprint<K extends string>(sizeOf: (k: K) => readonly [number, number]) {
  /** Tiles along x and z as it stands. */
  const partSize = (kind: K, rot: Rot): Tile => {
    const [l, w] = sizeOf(kind);
    return rot % 2 ? [w, l] : [l, w];
  };
  const partTiles = (p: Stands<K>): Tile[] => {
    const [w, d] = partSize(p.kind, p.rot), out: Tile[] = [];
    for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) out.push([p.x + i, p.z + j]);
    return out;
  };
  /** Where a part goes when the cursor is on tile (x, z): centred on it. */
  const partCorner = (kind: K, x: number, z: number, rot: Rot): Tile => {
    const [w, d] = partSize(kind, rot);
    return [x - Math.floor(w / 2), z - Math.floor(d / 2)];
  };
  /** A machine's own tile frame → tile of the hall: `along` its direction from its back, `across` from its left. */
  const local = (p: Stands<K>, along: number, across: number): Tile => {
    const [l, w] = sizeOf(p.kind), [tw, td] = partSize(p.kind, p.rot);
    const [dx, dz] = ROT_DIR[p.rot], [sx, sz] = ROT_DIR[(p.rot + 1) % 4];
    const a = along + 0.5 - l / 2, b = across + 0.5 - w / 2;
    return [Math.floor(p.x + tw / 2 + dx * a + sx * b), Math.floor(p.z + td / 2 + dz * a + sz * b)];
  };
  return { partSize, partTiles, partCorner, local };
}

/** How many changes can be undone. */
const PAST = 40;

/** A hall's parts: changed as a whole, so that a change has one price and can be undone. */
export abstract class LaidOut<Placed extends object, Part extends Placed & { id: number }> {
  protected list: readonly Part[] = [];
  protected nextId = 1;
  protected past: Array<readonly Part[]> = [];
  private readonly listeners = new Set<() => void>();

  protected abstract cost(ps: readonly Part[]): number;
  /** Only what belongs to a part (no id). */
  protected abstract bare(p: Placed): Placed;
  /** `a` is put down: does `b` go because of it? */
  protected abstract evicts(a: Placed, b: Part): boolean;
  /** The parts are others now. */
  protected abstract changed(): void;

  get parts(): readonly Part[] {
    return this.list;
  }
  getParts = (): readonly Part[] => this.list;
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  protected tell(): void {
    for (const l of this.listeners) l();
  }

  /** The layout with `add` put into it (the pipes in its place go); nothing is changed. */
  with(add: readonly Placed[]): Part[] {
    let next = this.list.slice();
    for (const a of add) {
      next = next.filter((q) => !this.evicts(a, q));
      next.push({ ...this.bare(a), id: this.nextId++ } as Part);
    }
    return next;
  }
  /** Change the layout; returns what it costs (negative: money back). */
  set(next: readonly Part[], remember = true): number {
    const cost = this.cost(next) - this.cost(this.list);
    if (remember) {
      this.past.push(this.list);
      if (this.past.length > PAST) this.past.shift();
    }
    this.list = next;
    this.changed();
    this.tell();
    return cost;
  }
  undoCost(): number | null {
    const was = this.past[this.past.length - 1];
    return was ? this.cost(was) - this.cost(this.list) : null;
  }
  undo(): void {
    const was = this.past.pop();
    if (was) this.set(was, false);
  }
}
