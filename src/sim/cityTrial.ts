/**
 * cityTrial — trying out only the inside of the city (Dev tab): a city of its
 * own, with no end of money, power and goods, raised a level by one press. It
 * has a save of its own; the player's game waits untouched meanwhile
 * (useSave.ts `enterTrial`, CityDevelopment `trial`). A tiny store.
 */

import { useSyncExternalStore } from 'react';

/** Where the browser keeps the trial city. */
export const TRIAL_KEY = 'transit-builder:trial';
/** Its clock starts here: far from any real game's, so that going over never looks like days passing. */
export const TRIAL_DATE = Date.UTC(1900, 0, 1);

/** Which trial city it is (0: none, the player's own game runs). */
let run = 0, last = 0;
const listeners = new Set<() => void>();

export const cityTrial = {
  get on(): boolean {
    return run > 0;
  },
  start(): void {
    run = ++last;
    for (const l of listeners) l();
  },
  stop(): void {
    run = 0;
    for (const l of listeners) l();
  },
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};
export const useCityTrial = (): number => useSyncExternalStore(cityTrial.subscribe, () => run);
