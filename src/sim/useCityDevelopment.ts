/**
 * React bindings for the pure `CityDevelopment` simulation (the city: growing
 * buildings + its demand at the market).
 *
 *   - `CityProvider`: one city shared by the map (buildings, label), the
 *     transport driver (market deliveries) and the UI.
 *   - `CityDriver`: advances it with the GAME clock (whole days — follows the
 *     game speed and pause) and restarts it when a new map is generated.
 *   - `TownDriver`: runs its inside (town.ts) and hands over what the visits earn.
 *   - `useCity` / `useCitySnapshot`: access + subscribe.
 */

import { createContext, createElement, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { CityDevelopment, type CitySnapshot } from './CityDevelopment';
import { Pace } from './pace';
import { CellType } from './terrain';
import type { Side4 } from './town';
import { useGame } from './useGameState';
import { useInteriorStore } from './useInterior';
import { useTerrainMap, useTerrainStore } from './useTerrain';
import { wageRate } from './wages';

const Ctx = createContext<CityDevelopment | null>(null);

export function CityProvider({ children }: { children: ReactNode }) {
  const terrain = useTerrainStore();
  const city = useMemo(() => new CityDevelopment(terrain.getMap()), [terrain]);
  return createElement(Ctx.Provider, { value: city }, children);
}

export function useCity(): CityDevelopment {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCity must be used within a <CityProvider>');
  return c;
}

export function useCitySnapshot(): CitySnapshot {
  const c = useCity();
  return useSyncExternalStore(
    (l) => c.subscribe(l),
    () => c.getSnapshot(),
  );
}

/** How many times the village's wages people ask for now (wages.ts). */
export const useWageRate = (): number => wageRate(useCitySnapshot().level);

const DAY_MS = 86_400_000;
/** More days than this at once is a jump (load / new game), not the clock running. */
const MAX_STEP_DAYS = 5;

/** Steps the city day by day with the game clock; a new map restarts it. */
export function CityDriver(): null {
  const city = useCity();
  const game = useGame();
  const map = useTerrainMap();
  const production = useInteriorStore().production;
  useEffect(() => city.reset(map), [city, map]);
  // The power plants' output (automatic supply), ~2× a second.
  // And what it wants of them.
  useEffect(
    () =>
      production.subscribe(() => {
        production.setNeed(city.powerDemand(true), city.winterShare(), game.getSnapshot().dateMs);
        city.setPower(production.powerSupply());
      }),
    [city, production, game],
  );
  useEffect(() => {
    let last = game.getSnapshot().dateMs;
    return game.subscribe(() => {
      const now = game.getSnapshot().dateMs;
      // The date jumped (a new game, a save loaded): count from there — going
      // back it would stand still until the clock caught up again, going far
      // ahead it would grow years at once.
      const days = Math.round((now - last) / DAY_MS);
      if (now < last || days > MAX_STEP_DAYS) {
        last = now;
        return;
      }
      if (days <= 0) return;
      last = now;
      city.advance(days, now);
      for (const [line, amount] of city.takeDue()) game.earn(amount, line);
    });
  }, [city, game]);
  return null;
}

/** Real milliseconds between two steps of the inside. */
const TOWN_TICK_MS = 100;

/** Runs the inside of the city with the game clock. */
export function TownDriver(): null {
  const city = useCity();
  const game = useGame();
  const map = useTerrainMap();
  // (The key: other changes of the map are none of its business.)
  const sides = [...new Set((map.stations ?? []).filter((s) => map.cells[s.anchor[0]][s.anchor[1]] === CellType.CityCenter).map((s) => s.side))].join('');
  useEffect(() => city.setSides([...sides] as Side4[]), [city, sides]);
  useEffect(() => {
    city.town.till = { has: () => game.getMoney(), take: (n) => (n > 0 ? void game.spend(n) : game.refund(-n)) };
    return () => void (city.town.till = null);
  }, [city, game]);
  useEffect(() => {
    const pace = new Pace(() => game.elapsed), town = city.town;
    const id = setInterval(() => {
      const dt = (TOWN_TICK_MS / 1000) * game.getSpeed(), n = pace.steps(dt);
      const back = town.takeBack();
      if (back > 0) game.refund(back);
      if (dt <= 0 || !town.founded) return;
      town.tick(dt * n);
      const now = performance.now();
      // (Evened out: a tick that comes late doesn't make the next ones jerk.)
      town.stepGap += (Math.min(400, Math.max(50, now - town.steppedAt)) - town.stepGap) * 0.25;
      town.steppedAt = now;
      const pay = town.takePay();
      if (pay > 0) game.earn(pay);
    }, TOWN_TICK_MS);
    return () => clearInterval(id);
  }, [city, game]);
  return null;
}
