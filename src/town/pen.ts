/**
 * pen — drawing roads in the city with a held button: the road follows the
 * pointer from cell to cell and is there at once. Over the river it waits
 * until the other bank is reached (or the button let go), then lays the bridge.
 */

import { DIR, Land, cell, cellX, cellZ, inTown, type TownSim } from '../sim/town';

/** The pointer must be this near a cell's middle to draw into it (so slanting roads don't catch the corner cells). */
const NEAR = 0.42;

export class Pen {
  /** The cell the road has got to; −1: not drawing. */
  at = -1;
  /** The bridge about to be built. */
  over: { d: number; way: number[] } | null = null;
  /** Why it didn't go on. */
  why: string | null = null;
  /** Cells drawn since the button went down. */
  drawn = 0;
  private had = 0;
  private x = 0;
  private z = 0;

  constructor(private readonly town: TownSim) {}

  get on(): boolean {
    return this.at >= 0;
  }

  /** What was drawn since the button went down has cost so much. */
  cost(): number {
    return this.town.value - this.had;
  }

  /** The button went down at a point (in cells). */
  begin(x: number, z: number): void {
    this.at = -1;
    this.over = null;
    this.why = null;
    this.drawn = 0;
    this.had = this.town.value;
    const cx = Math.round(x), cz = Math.round(z);
    if (!inTown(cx, cz)) return;
    const c = cell(cx, cz), t = this.town, p = t.placeAt(c);
    if (t.land[c] === Land.Square) this.why = 'Itt a városháza áll';
    else if (t.land[c] === Land.Water) this.why = 'A partról kezdd: onnan húzd át a folyón';
    else if (t.land[c] === Land.Island) this.why = 'A körforgalom közepéről nem indulhat út';
    else {
      // (Anywhere on a place: from its car park.)
      this.at = p ? p.at : c;
      this.x = cellX(this.at);
      this.z = cellZ(this.at);
    }
  }

  /** The pointer is at (x, z) now. */
  to(x: number, z: number): void {
    const n = Math.max(1, Math.ceil(Math.hypot(x - this.x, z - this.z) / 0.2)), x0 = this.x, z0 = this.z;
    for (let i = 1; i <= n && this.on; i++) this.step(x0 + ((x - x0) * i) / n, z0 + ((z - z0) * i) / n);
    this.x = x;
    this.z = z;
  }

  private step(x: number, z: number): void {
    const cx = Math.round(x), cz = Math.round(z);
    if (!inTown(cx, cz)) return;
    const t = this.town, c = cell(cx, cz);
    if (this.over && !this.over.way.includes(c) && t.land[c] !== Land.Water) this.over = null;
    if (t.land[c] === Land.Water && !t.arms[c]) return this.look(x, z);
    if (Math.hypot(x - cx, z - cz) > NEAR || c === this.at) return;
    if (this.over?.way[this.over.way.length - 1] === c) return this.land();
    // Straight towards the pointer (it may have moved fast).
    for (let k = 0; k < 60 && this.on && this.at !== c; k++) {
      const d = this.towards(cx, cz), next = t.to(this.at, d);
      if (next < 0) return;
      this.why = t.linkProblem(this.at, next);
      if (this.why || !t.link(this.at, next)) return;
      this.drawn++;
      this.at = next;
      // Through a home or a car park no road goes on.
      if (t.isEnd(next)) this.at = -1;
    }
  }
  private towards(cx: number, cz: number): number {
    const dx = Math.sign(cx - cellX(this.at)), dz = Math.sign(cz - cellZ(this.at));
    return DIR.findIndex((d) => d[0] === dx && d[1] === dz);
  }

  /** Over the water: the way straight across that points best at the pointer. */
  private look(x: number, z: number): void {
    const t = this.town, dx = x - cellX(this.at), dz = z - cellZ(this.at), l = Math.hypot(dx, dz) || 1;
    let best: { d: number; way: number[] | string; fit: number } | null = null;
    for (let d = 0; d < 8; d++) {
      const first = t.to(this.at, d), fit = (DIR[d][0] * dx + DIR[d][1] * dz) / l / Math.hypot(...DIR[d]);
      if (first < 0 || t.land[first] !== Land.Water || fit < 0.5 || fit <= (best?.fit ?? 0)) continue;
      best = { d, way: t.crossing(this.at, d), fit };
    }
    this.over = best && typeof best.way !== 'string' ? { d: best.d, way: best.way } : null;
    this.why = !best ? 'Húzd az utat a partig, onnan egyenesen át' : typeof best.way === 'string' ? best.way : null;
  }
  private land(): void {
    const end = this.over && this.town.bridge(this.at, this.over.d);
    if (end !== null && end !== undefined) {
      this.drawn += this.over!.way.length;
      this.at = end;
    }
    this.over = null;
  }

  /** The button was let go. */
  end(): void {
    if (this.over) this.land();
    this.at = -1;
  }
}

/** Drawing an avenue: straight from where the button went down to where it is let go; it is built then. */
export class AvenuePen {
  at = -1;
  to = -1;
  constructor(private readonly town: TownSim) {}

  begin(x: number, z: number): void {
    const cx = Math.round(x), cz = Math.round(z);
    this.at = this.to = inTown(cx, cz) ? cell(cx, cz) : -1;
  }
  /** Along the longer way only. */
  move(x: number, z: number): void {
    if (this.at < 0) return;
    const x0 = cellX(this.at), z0 = cellZ(this.at), flat = Math.abs(x - x0) >= Math.abs(z - z0);
    const cx = flat ? Math.round(x) : x0, cz = flat ? z0 : Math.round(z);
    if (inTown(cx, cz)) this.to = cell(cx, cz);
  }
  get cells(): number[] {
    if (this.at < 0) return [];
    const { middle, sides } = this.town.avenueCells(this.at, this.to);
    return [...middle, ...sides[0], ...sides[1]].filter((c) => c >= 0);
  }
  problem(): string | null {
    return this.at < 0 ? null : this.town.avenueProblem(this.at, this.to);
  }
  /** Let go: built, or what is wrong. */
  end(): string | null {
    const { at, to } = this, why = this.problem();
    this.at = -1;
    if (at < 0) return null;
    if (!why) this.town.avenue(at, to);
    return why;
  }
}
