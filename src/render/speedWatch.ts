/**
 * SpeedWatch — is this computer too slow for the graphics? It gets the time of
 * every frame drawn and looks at them in blocks. A block counts by its middle
 * frame, so a hitch (a view opening, a save) doesn't matter; it takes several
 * slow blocks in a row, so a short hard moment doesn't either.
 *
 * Pure TypeScript (quality.tsx listens to it).
 */

/** Slower than this (ms a frame, ~36 a second) is slow. */
export const SLOW_MS = 28;
/** Not looked at: the game is still loading (ms). */
export const WARM_UP_MS = 6000;
/** A block: at least this long and this many frames. */
const BLOCK_MS = 3000, BLOCK_FRAMES = 6;
const SLOW_BLOCKS = 3;
/** Nothing drawn for so long: it was not drawing (another tab), not slow. */
const AWAY_MS = 4000;

export class SpeedWatch {
  private from: number | null = null;
  private last = 0;
  private blockAt = 0;
  private gaps: number[] = [];
  private slow = 0;

  /** From the beginning (the tab is back, other graphics). */
  restart(): void {
    this.from = null;
  }

  /** A frame was drawn at `t` (ms); true: it is too slow, for long enough. */
  frame(t: number): boolean {
    if (this.from === null || t - this.last > AWAY_MS) {
      this.from = this.last = this.blockAt = t;
      this.gaps = [];
      this.slow = 0;
      return false;
    }
    const gap = t - this.last;
    this.last = t;
    if (t - this.from < WARM_UP_MS) {
      this.blockAt = t;
      return false;
    }
    this.gaps.push(gap);
    if (t - this.blockAt < BLOCK_MS || this.gaps.length < BLOCK_FRAMES) return false;
    const middle = this.gaps.sort((a, b) => a - b)[this.gaps.length >> 1];
    this.gaps = [];
    this.blockAt = t;
    this.slow = middle > SLOW_MS ? this.slow + 1 : 0;
    if (this.slow < SLOW_BLOCKS) return false;
    this.restart();
    return true;
  }
}
