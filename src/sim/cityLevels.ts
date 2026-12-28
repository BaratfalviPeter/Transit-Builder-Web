/**
 * cityLevels — the city's levels: 0 an empty plot, 1–5 a village … the county
 * town. The city doesn't grow by itself: the player raises it a level at a
 * time, once what the next one asks for has been there for a month (rules:
 * CityDevelopment.ts). None of the five ever needs anything from outside the map.
 */

import type { Item } from './interior';

export interface CityLevel {
  name: string;
  icon: string;
  people: number;
  /** What it costs to get here ($). */
  price: number;
  /** To get here: units that are to come every month (level 1: altogether, to be built of). */
  need: Partial<Record<Item, number>>;
  /** What it brings. */
  opens: readonly string[];
}

export const CITY_LEVELS: readonly CityLevel[] = [
  { name: 'Üres telek', icon: '🪧', people: 0, price: 0, need: {}, opens: [] },
  { name: 'Falu', icon: '🏡', people: 1500, price: 0, need: { plank: 120, goods: 60 }, opens: ['🏛️ Városháza', '🛣️ A város belseje: ott te építed az utcákat'] },
  { name: 'Kisváros', icon: '🏘️', people: 3500, price: 10_000, need: { goods: 50, plank: 30 }, opens: ['🚌 Busz', '🔧 Üzemek', '🏛️ Új városháza'] },
  { name: 'Város', icon: '🏙️', people: 5500, price: 25_000, need: { goods: 70, plank: 40, fuel: 15 }, opens: ['🚋 Villamos', '🎒 Iskolák', '🏛️ Új városháza'] },
  { name: 'Nagyváros', icon: '🌆', people: 8000, price: 50_000, need: { goods: 90, plank: 50, fuel: 25 }, opens: ['🚇 Metró', '🎬 Mozik', '🏛️ Új városháza'] },
  { name: 'Megyeszékhely', icon: '🏆', people: 10_000, price: 80_000, need: { goods: 110, plank: 60, fuel: 35 }, opens: ['🏛️ A legszebb városháza', '🏆 Kész a megye'] },
];
export const TOP_LEVEL = CITY_LEVELS.length - 1;
/** Everything must be right for this many days (slipping back by half a day a day while it isn't). */
export const STEADY_DAYS = 30;
/** Share of the people who are to get where they want to: the same at every level. */
export const ARRIVE_MIN = 0.8;
/** The holiday after a level ends by itself after so many days. */
export const HOLIDAY_DAYS = 60;
/** Then life comes back over so many days. */
export const WAKE_DAYS = 10;

/** The level a city of `people` has got to. */
export const levelOf = (people: number): number => CITY_LEVELS.reduce((a, l, i) => (people >= l.people ? i : a), 0);
