/**
 * playTime — how long this game has really been played (real seconds, at any
 * game speed, paused or not). Only while the window is in use: it is in front
 * (visible, with the focus), and the mouse or a key moved within IDLE_AFTER.
 * Kept in the save (`played`); the Dev tab shows it.
 */

import { useEffect, useSyncExternalStore } from 'react';

/** After so long without mouse or key nobody is there (ms). */
export const IDLE_AFTER = 120_000;
const TICK_MS = 1000;
/** The longest one step counts: after the computer slept, or a slowed timer. */
const MAX_STEP = 2 * TICK_MS;

export class PlayTime {
  private ms = 0;
  private last: number | null = null;
  private touched = -Infinity;
  private running = false;
  private readonly listeners = new Set<() => void>();

  /** The mouse or a key was used. */
  touch(now: number): void {
    this.touched = now;
  }
  /** Time went by; `front`: the window is in front. */
  tick(now: number, front: boolean): void {
    const step = this.last === null ? 0 : Math.min(MAX_STEP, Math.max(0, now - this.last));
    this.last = now;
    this.running = front && now - this.touched < IDLE_AFTER;
    if (this.running) this.ms += step;
    this.emit();
  }
  /** Whole seconds played. */
  readonly seconds = (): number => Math.floor(this.ms / 1000);
  readonly counting = (): boolean => this.running;
  /** Another game: so many seconds of it have been played. */
  set(seconds = 0): void {
    this.ms = Number.isFinite(seconds) ? Math.max(0, seconds) * 1000 : 0;
    this.emit();
  }
  readonly subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  private emit(): void {
    for (const l of this.listeners) l();
  }
}

export const playTime = new PlayTime();

const USED = ['pointermove', 'pointerdown', 'wheel', 'keydown'] as const;

/** Runs the counter. */
export function PlayTimeDriver(): null {
  useEffect(() => {
    const touch = () => playTime.touch(performance.now());
    for (const e of USED) window.addEventListener(e, touch, { capture: true, passive: true });
    const id = setInterval(() => playTime.tick(performance.now(), document.visibilityState === 'visible' && document.hasFocus()), TICK_MS);
    return () => {
      for (const e of USED) window.removeEventListener(e, touch, { capture: true });
      clearInterval(id);
    };
  }, []);
  return null;
}

export function usePlayTime(): { seconds: number; counting: boolean } {
  return {
    seconds: useSyncExternalStore(playTime.subscribe, playTime.seconds),
    counting: useSyncExternalStore(playTime.subscribe, playTime.counting),
  };
}

/** "3 ó 05 p 12 mp" */
export function formatPlayTime(seconds: number): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds / 60) % 60, s = seconds % 60;
  return h ? `${h} ó ${two(m)} p ${two(s)} mp` : `${m} p ${two(s)} mp`;
}
