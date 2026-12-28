/**
 * cityWindow — which of the city's windows is open: before it is founded or
 * raised a level ('ask'), after it ('won'), what lies beyond the map
 * ('beyond'). A tiny store, like selection.ts: the button is on the card over
 * the map, on the city's panel, and inside.
 */

import { useSyncExternalStore } from 'react';

export type CityWindow = 'ask' | 'won' | 'beyond' | null;

let open: CityWindow = null;
const listeners = new Set<() => void>();

export const cityWindow = {
  get: (): CityWindow => open,
  set(w: CityWindow): void {
    if (w === open) return;
    open = w;
    for (const l of listeners) l();
  },
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};
export const useCityWindow = (): CityWindow => useSyncExternalStore(cityWindow.subscribe, cityWindow.get);
