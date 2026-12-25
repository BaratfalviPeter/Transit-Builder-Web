/** Building in a hall for money: paying, changing the layout, undoing, turning, pulling down (power plant, refinery). */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useGame, useGameSnapshot, useInteriorStore } from '../sim';
import type { LaidOut } from '../sim/layout';
import { play } from '../audio/engine';
import type { Tile } from './hallView';

export function useLayout<Q extends object, P extends Q & { id: number }>(hall: LaidOut<Q, P> & { turned(p: P): P[] | null }, costOf: (ps: readonly P[]) => number, onTurned: (id: number) => void) {
  const game = useGame();
  const pay = (cost: number): boolean => {
    if (cost > 0 && !game.canAfford(cost)) {
      play('warn', { gap: 0.5 });
      return false;
    }
    if (cost > 0) game.spend(cost);
    else if (cost < 0) game.refund(-cost);
    return true;
  };
  /** Put `next` in place if there is money for it. */
  const apply = (next: readonly P[], sound: 'build' | 'demolish' | 'clack' = 'build'): boolean => {
    if (!pay(costOf(next) - costOf(hall.parts))) return false;
    hall.set(next);
    play(sound, { gap: 0.06 });
    return true;
  };
  const undo = () => {
    const cost = hall.undoCost();
    if (cost === null || !pay(cost)) return;
    hall.undo();
    play('demolish', { gain: 0.5 });
  };
  const remove = (p: P) => apply(hall.parts.filter((x) => x.id !== p.id), 'demolish');
  const turn = (p: P) => {
    const all = hall.turned(p);
    if (!all) play('warn', { gap: 0.5 });
    else if (apply(all, 'clack')) onTurned(all[all.length - 1].id);
  };
  return { pay, apply, undo, remove, turn };
}

/** Leaving a hall: it fades out first; bankrupt, it shuts at once. */
export function useLeaving(): { leaving: boolean; close: () => void } {
  const store = useInteriorStore(), { bankrupt } = useGameSnapshot();
  const [leaving, setLeaving] = useState(false);
  const close = useCallback(() => {
    setLeaving(true);
    setTimeout(() => store.close(), 220);
  }, [store]);
  useEffect(() => {
    if (bankrupt) store.close();
  }, [bankrupt, store]);
  return { leaving, close };
}

/** The tiles of the pipe being drawn. Drawn from `path`; the pointer goes by `now()`, which is never a frame behind. */
export function useStroke(): { path: Tile[] | null; now: () => Tile[] | null; setPath: (p: Tile[] | null) => void } {
  const [path, show] = useState<Tile[] | null>(null), latest = useRef<Tile[] | null>(null);
  const setPath = useCallback((p: Tile[] | null) => {
    latest.current = p;
    show(p);
  }, []);
  const now = useCallback(() => latest.current, []);
  return { path, now, setPath };
}
