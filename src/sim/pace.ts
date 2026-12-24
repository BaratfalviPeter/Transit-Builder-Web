/**
 * pace — keeps the simulation in step with the calendar.
 *
 * The calendar follows the frames, the vehicles and the production their own
 * timers. When the browser is slow the timers fire too rarely: the months (and
 * their costs) would go by while the trucks hardly move. `steps()` tells how
 * many fixed steps a timer has to run now to be where the calendar is.
 */

/** At most this many steps at once (a computer too slow even for that falls behind). */
const MAX_STEPS = 5;

export class Pace {
  private done: number;

  /** `elapsed`: the calendar's running time (game seconds, see GameState.elapsed). */
  constructor(private readonly elapsed: () => number) {
    this.done = elapsed();
  }

  /** The timer fired; a step is `dt` game seconds long. 1 = in time, more = catching up. */
  steps(dt: number): number {
    const now = this.elapsed();
    if (dt <= 0) {
      this.done = now;
      return 1; // paused: one empty step (the vehicles stand where they are)
    }
    // One step now, as ever; more only if whole steps are missing.
    const n = Math.max(1, Math.min(MAX_STEPS, Math.floor((now - this.done) / dt + 1e-6)));
    // (Neither far ahead — no frames in a hidden tab — nor owing more than it can make up.)
    this.done = Math.min(now + dt, Math.max(this.done + n * dt, now - MAX_STEPS * dt));
    return n;
  }
}
