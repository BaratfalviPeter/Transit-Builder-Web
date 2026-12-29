/**
 * townPeople — the MIXED rules of the city's inside (`TownSim.mixed`; for now only
 * in the trial city): homes have no colour, everybody goes to every kind of place,
 * rather to a near one. What makes one district differ from the next is its NATURE,
 * given by the game: which big places stand there, how many live there, and WHO they
 * are (how readily they take a bus). So people go in crowds from some districts to
 * others: that is what lines are for. Pure numbers; what happens with them: town.ts.
 */

import type { PlaceKind } from './town';

/** How people choose between car and line. */
export type Who = 'none' | 'thrifty' | 'easy';
export const WHO: Readonly<Record<Who, { label: string; icon: string; about: string; lead: number; doubt: number }>> = {
  none: { label: 'Nincs autója', icon: '🚶', about: 'mindig felszáll, ha van mire', lead: Infinity, doubt: 1 },
  thrifty: { label: 'Takarékos', icon: '🪙', about: 'akkor is felszáll, ha úgy kicsit lassabb', lead: 10, doubt: 5 },
  easy: { label: 'Kényelmes', icon: '🛋️', about: 'csak akkor száll fel, ha úgy gyorsabb', lead: -4, doubt: 4 },
};
export const WHO_KINDS = Object.keys(WHO) as Who[];
/** How likely they ride who would be there so many seconds sooner than by car (0–1). */
export const boards = (who: Who, won: number): number => 1 / (1 + Math.exp(-(won + WHO[who].lead) / WHO[who].doubt));

export type Nature = 'old' | 'works' | 'blocks' | 'garden' | 'centre';
export interface NatureInfo {
  label: string;
  icon: string;
  about: string;
  /** The big places it opens with. */
  sites: readonly PlaceKind[];
  /** So much of the usual number of new homes go up here; so tall they get. */
  homes: number;
  floors: number;
  /** Of 100 people how many are of each kind. */
  who: Readonly<Record<Who, number>>;
  roofs: readonly string[];
}
export const NATURES: Readonly<Record<Nature, NatureInfo>> = {
  old: { label: 'Óváros', icon: '🏛️', about: 'Itt kezdődik minden: piac és irodaház a házak közt.', sites: ['market', 'office'], homes: 1, floors: 3, who: { none: 20, thrifty: 50, easy: 30 }, roofs: ['#c96f4a', '#d08a5a', '#b9604a'] },
  works: { label: 'Gyárnegyed', icon: '🏭', about: 'Kevesen laknak itt, de sokan járnak ide dolgozni.', sites: ['works', 'works'], homes: 0.4, floors: 2, who: { none: 30, thrifty: 50, easy: 20 }, roofs: ['#8f8579', '#a0907c', '#7f8a8c'] },
  blocks: { label: 'Lakótelep', icon: '🏢', about: 'Sokan laknak itt, magas házakban. Sokuknak nincs autója.', sites: ['school', 'market'], homes: 1.15, floors: 4, who: { none: 35, thrifty: 45, easy: 20 }, roofs: ['#7f93a6', '#93a3ad', '#6f86a0'] },
  garden: { label: 'Kertváros', icon: '🏡', about: 'Alacsony házak, kényelmes emberek: a legtöbben autóval járnak.', sites: ['school', 'cinema'], homes: 1.15, floors: 2, who: { none: 10, thrifty: 35, easy: 55 }, roofs: ['#b5533c', '#6f8f5a', '#c78a4a'] },
  centre: { label: 'Új központ', icon: '🏙️', about: 'Irodák és piac: ide az egész városból jönnek.', sites: ['office', 'market'], homes: 0.7, floors: 4, who: { none: 25, thrifty: 50, easy: 25 }, roofs: ['#5f7f86', '#a8744f', '#77808f'] },
};
/** The natures of a town's districts by their number (0: none): the old town first, the factories second or third, else as it falls. */
export function naturesOf(seed: number): Nature[] {
  const rest: Nature[] = ['blocks', 'garden', 'centre'], out: Nature[] = [];
  let n = (Math.abs(Math.round(seed)) * 7919 + 17) % 2147483647;
  const next = (k: number) => Math.floor(((n = (n * 48271) % 2147483647) / 2147483647) * k);
  next(1);
  while (rest.length) out.push(...rest.splice(next(rest.length), 1));
  out.splice(next(2), 0, 'works');
  return ['old', 'old', ...out];
}

/** Of 100 trips how many go to each kind of place (among those there are). */
const TRIPS: Readonly<Record<PlaceKind, number>> = { market: 28, office: 25, works: 24, school: 13, cinema: 10 };
/** So many cells further a place draws only a third as many. */
const FAR = 7;
/** A bigger place draws more. */
export const pull = (size: number) => 0.35 + 0.65 * size;
/** Where the people of a home (or a whole district) at (x, z) want to go: the share of each place, together 1. */
export function wants(x: number, z: number, places: ReadonlyArray<{ kind: PlaceKind; size: number; at: readonly [number, number] }>): number[] {
  const each = places.map((p) => pull(p.size) * Math.exp(-Math.hypot(p.at[0] - x, p.at[1] - z) / FAR)), of = new Map<PlaceKind, number>();
  places.forEach((p, i) => of.set(p.kind, (of.get(p.kind) ?? 0) + each[i]));
  const all = [...of.keys()].reduce((a, k) => a + TRIPS[k], 0) || 1;
  return places.map((p, i) => ((TRIPS[p.kind] / all) * each[i]) / of.get(p.kind)!);
}

/** People who want to get from one district to another (either way), or about within one. */
export interface Demand {
  a: number;
  b: number;
  /** Trips a month. */
  n: number;
  /** Of those who got there lately the share by car; null: too few to tell. */
  byCar: number | null;
}
