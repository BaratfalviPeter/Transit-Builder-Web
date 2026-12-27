/**
 * linePen — first the stops of buses, trams or the underground are put down
 * (StopPen), then a line is drawn over them (LinePen): from stop to stop, held
 * or by clicks; from the end of a line it is made longer. What is done is done
 * at once, stop by stop.
 */

import { DIR, TH, TW, cell, cellX, cellZ, inTown, type TownSim } from '../sim/town';
import { RIDES, type Line, type Plan, type Ride } from '../sim/transit';
import { wayOfPlan, type Draft } from './TransitStage';

const NO_STOP = 'Itt nincs megálló: előbb tegyél le egyet (1. Megálló)';

export class StopPen {
  over = -1;
  /** Tram: turned by the player; null: as it fits best. */
  private turned: number | null = null;
  constructor(private readonly town: TownSim, readonly kind: Ride) {}

  private get axis(): number {
    return this.kind !== 'tram' || this.over < 0 ? -1 : this.turned ?? this.town.transit.bestAxis(this.over);
  }
  move(x: number, z: number): void {
    this.over = inTown(Math.round(x), Math.round(z)) ? cell(Math.round(x), Math.round(z)) : -1;
  }
  turn(): void {
    if (this.kind === 'tram') this.turned = this.axis === 0 ? 2 : 0;
  }
  /** The pointer is on a stop that is there already. */
  get there(): boolean {
    return this.over >= 0 && this.town.transit.stopAt(this.kind, this.over) !== null;
  }
  problem(): string | null {
    return this.over < 0 ? null : this.town.transit.placeProblem(this.kind, this.over, this.axis);
  }
  /** Put it down (`pay`: false if there is no money). What is wrong, if anything. */
  down(x: number, z: number, pay: (price: number) => boolean): string | null {
    this.move(x, z);
    if (this.over < 0) return null;
    const why = this.problem();
    if (why) return why;
    if (!pay(RIDES[this.kind].stop)) return 'Erre most nincs elég pénzed';
    this.town.transit.place(this.kind, this.over, this.axis);
    return null;
  }
  draft(): Draft | null {
    if (this.over < 0 || this.there) return null;
    const x = cellX(this.over), z = cellZ(this.over), a = this.axis, d = a < 0 ? null : DIR[a];
    // (Green: the trams' own first colour is near the red of what can't be.)
    return { kind: this.kind, color: '#3f9b5f', way: d ? [[x - d[0] * 1.4, z - d[1] * 1.4], [x, z], [x + d[0] * 1.4, z + d[1] * 1.4]] : [], stops: [this.over], bad: this.problem() !== null };
  }
}

export class LinePen {
  /** The stop it goes on from; −1: nothing begun. */
  at = -1;
  /** The line it makes longer; null: a new one. */
  line: Line | null = null;
  private front = false;
  /** The next piece, or what is wrong with it. */
  next: Plan | string | null = null;
  /** The stop near the pointer, else its cell. */
  over = -1;
  private pressed = -1;
  private planned = '';

  constructor(private readonly town: TownSim, readonly kind: Ride) {}

  /** The stop nearest to a point, if one is near. */
  private snap(x: number, z: number): number {
    let best = 1.5, at = -1;
    for (const c of this.town.transit.stopsOf(this.kind)) {
      const d = Math.hypot(cellX(c) - x, cellZ(c) - z);
      if (d < best) {
        best = d;
        at = c;
      }
    }
    return at >= 0 ? at : inTown(Math.round(x), Math.round(z)) ? cell(Math.min(TW - 1, Math.round(x)), Math.min(TH - 1, Math.round(z))) : -1;
  }
  private get isStop(): boolean {
    return this.over >= 0 && this.town.transit.stopAt(this.kind, this.over) !== null;
  }
  /** What is planned from here to the pointer. */
  private look(): void {
    if (this.at < 0 || this.over < 0 || this.over === this.at || !this.isStop) {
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
  /** Begin at the end of a line, or a new line. What is wrong, if anything. */
  private begin(c: number): string | null {
    const T = this.town.transit, end = T.endAt(this.kind, c), why = T.lock(this.kind) ?? (this.isStop ? null : NO_STOP);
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
    if (!p) return this.isStop ? null : NO_STOP;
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
    const color = this.line?.color ?? RIDES[this.kind].colors[0];
    if (this.at < 0) return this.isStop ? { kind: this.kind, color, way: [], stops: [this.over], bad: false } : null;
    if (!this.next) return { kind: this.kind, color, way: [], stops: [this.at], bad: false };
    const bad = typeof this.next === 'string';
    return { kind: this.kind, color, way: typeof this.next === 'string' ? [this.at, this.over].map((c) => [cellX(c), cellZ(c)]) : wayOfPlan(this.town, this.next), stops: [this.at, this.over], bad };
  }
}
