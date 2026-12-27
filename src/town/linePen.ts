/**
 * linePen — drawing a line of buses, trams or the underground: from stop to
 * stop, held or by clicks; from the end of a line it is made longer. What is
 * done is done at once, stop by stop.
 */

import { TH, TW, cell, cellX, cellZ, inTown, type TownSim } from '../sim/town';
import { RIDES, type Line, type Plan, type Ride } from '../sim/transit';
import { wayOfPlan, type Draft } from './TransitStage';

export class LinePen {
  /** The stop it goes on from; −1: nothing begun. */
  at = -1;
  /** The line it makes longer; null: a new one. */
  line: Line | null = null;
  private front = false;
  /** The next piece, or what is wrong with it. */
  next: Plan | string | null = null;
  /** The cell the pointer is on, moved to where a stop can be. */
  over = -1;
  private pressed = -1;
  private planned = '';

  constructor(private readonly town: TownSim, readonly kind: Ride) {}

  /** The cell nearest to a point where a stop can be (rather one that is there). */
  private snap(x: number, z: number): number {
    const T = this.town.transit, have = T.stopsOf(this.kind);
    let best = Infinity, at = -1;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const cx = Math.round(x) + i, cz = Math.round(z) + j;
      if (!inTown(cx, cz)) continue;
      const c = cell(cx, cz), old = have.has(c), d = Math.hypot(cx - x, cz - z) - (old ? 0.7 : 0);
      if (d < best && d < 1.1 && (old || !T.stopProblem(this.kind, c))) {
        best = d;
        at = c;
      }
    }
    return at >= 0 ? at : inTown(Math.round(x), Math.round(z)) ? cell(Math.min(TW - 1, Math.round(x)), Math.min(TH - 1, Math.round(z))) : -1;
  }
  /** What is planned from here to the pointer. */
  private look(): void {
    if (this.at < 0 || this.over < 0 || this.over === this.at) {
      this.next = null;
      this.planned = '';
      return;
    }
    // (The town moves on: planned anew when the pointer does, or something was built.)
    const T = this.town.transit, key = `${this.at} ${this.over} ${T.version} ${this.town.roads} ${this.town.homes.length} ${this.town.places.length}`;
    if (key === this.planned) return;
    this.planned = key;
    this.next = T.plan(this.kind, [this.at, this.over], this.line ? { line: this.line, front: this.front } : null);
  }
  /** Begin at the end of a line, or a new line. False: no stop can be here. */
  private begin(c: number): string | null {
    const T = this.town.transit, end = T.endAt(this.kind, c), why = T.lock(this.kind) ?? (end || T.stopsOf(this.kind).has(c) ? null : T.stopProblem(this.kind, c));
    if (why) return why;
    this.at = c;
    this.line = end?.line ?? null;
    this.front = end?.front ?? false;
    return null;
  }

  move(x: number, z: number): void {
    this.over = this.snap(x, z);
    this.look();
  }
  /** The button went down. What is wrong, if anything. */
  down(x: number, z: number, build: (p: Plan) => boolean): string | null {
    this.move(x, z);
    if (this.over < 0) return null;
    if (this.at < 0) {
      this.pressed = this.over;
      return this.begin(this.over);
    }
    this.pressed = -1;
    return this.lay(build);
  }
  up(x: number, z: number, build: (p: Plan) => boolean): string | null {
    this.move(x, z);
    const from = this.pressed;
    this.pressed = -1;
    // (Let go where it began: it goes on by clicks.)
    if (this.at < 0 || from < 0 || from !== this.at || this.over === from) return null;
    return this.lay(build);
  }
  private lay(build: (p: Plan) => boolean): string | null {
    const T = this.town.transit, p = this.next;
    if (!p) return null;
    if (typeof p === 'string') return p;
    if (!build(p)) return 'Erre most nincs elég pénzed';
    if (this.line) T.longer(this.line, this.front, p);
    else {
      this.line = T.open(p);
      this.front = false;
    }
    this.at = p.stops[p.stops.length - 1];
    this.look();
    return null;
  }
  /** Done with this line. */
  stop(): boolean {
    const was = this.at >= 0;
    this.at = this.pressed = -1;
    this.line = null;
    this.next = null;
    this.planned = '';
    return was;
  }

  /** What to show. */
  draft(): Draft | null {
    if (this.over < 0 && this.at < 0) return null;
    const color = this.line?.color ?? RIDES[this.kind].colors[0], T = this.town.transit;
    if (this.at < 0) {
      const ok = !T.lock(this.kind) && (T.stopsOf(this.kind).has(this.over) || !T.stopProblem(this.kind, this.over));
      return { kind: this.kind, color, way: [], stops: [this.over], bad: !ok };
    }
    if (!this.next) return { kind: this.kind, color, way: [], stops: [this.at], bad: false };
    const bad = typeof this.next === 'string';
    return { kind: this.kind, color, way: typeof this.next === 'string' ? [this.at, this.over].map((c) => [cellX(c), cellZ(c)]) : wayOfPlan(this.town, this.next), stops: [this.at, this.over], bad };
  }
}
