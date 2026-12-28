/**
 * CityDevelopment — the city: its growing buildings and its economy.
 *
 * Pure TypeScript: no React, no Three.js. Driven by the in-game clock: the
 * React layer calls `advance(days, dateMs)` as whole game days pass (see
 * useCityDevelopment.ts), so growth follows the game speed and pause.
 *
 * Buildings: each growth step picks a random cell of the central CityCenter
 * zone — empty: a level-1 building; below MAX_LEVEL: one level up.
 *
 * Economy (the city as a consumer, through the stops on its square's sides —
 * stations.ts):
 *   - size = the sum of building levels; population = size × POP_PER_LEVEL;
 *   - monthly DEMAND per item (DEMAND: base + per level): the most it takes at
 *     the full price, more only at OVERSUPPLY_PRICE;
 *   - RATE = what comes in a month: the deliveries of the last WINDOW days (they
 *     come in loads, not evenly); SATISFACTION = rate / demand (per item, max 1);
 *   - NEED = what it wants a month to grow at all: SUPPLY_MIN of the demand (more
 *     of one makes up for less of the other: their mean counts);
 *   - growth: up to UNSUPPLIED_LEVELS the town grows on its own (GROWTH_BASE a
 *     day); beyond that only as fast as it is supplied (GROWTH_SUPPLIED × the
 *     mean satisfaction) — an unsupplied city stops growing, and so does one
 *     short of power (below POWER_MIN of POWER_PER_POP per inhabitant);
 *   - from TOWN_OPENS inhabitants its inside opens (town.ts): then it grows only
 *     while its people get around there.
 */

import type { Item } from './interior';
import { winterOf } from './plant';
import { CellType, type TerrainMap } from './terrain';
import { TOWN_OPENS, TownSim, type Side4, type TownSave } from './town';

/** Maximum development level a building can reach. */
export const MAX_LEVEL = 5;
/** The beta test's goal: this many inhabitants; and halfway there. */
export const GOAL_POPULATION = 10000, HALF_POPULATION = 5000;
/** Inhabitants per building level (display only). */
export const POP_PER_LEVEL = 40;
/**
 * Beyond HALF_POPULATION every further level asks for this much of what the
 * first ones did: a city twice as big isn't fed by twice as many trucks (its
 * own streets are the challenge by then, not the ones outside).
 */
const BIG = { items: 0.2, power: 0.45 };
/** Monthly demand per item: `base + perLevel × size` (see BIG). */
export const DEMAND: Readonly<Partial<Record<Item, { base: number; perLevel: number }>>> = {
  // Sized to a few trucks a month (one makes ~20–60 units a month).
  goods: { base: 40, perLevel: 2 },
  plank: { base: 20, perLevel: 1 },
  fuel: { base: 30, perLevel: 1.5 },
};
/** The items the city takes (its stops' ACCEPTS). */
export const CITY_ITEMS = Object.keys(DEMAND) as Item[];
/** The items its growth depends on (the mean supply); fuel only speeds it up (FUEL_BONUS). */
export const GROWTH_ITEMS: readonly Item[] = ['goods', 'plank'];
/** Growth bonus when fully supplied with fuel (×(1 + FUEL_BONUS × supply)). */
export const FUEL_BONUS = 0.5;
/** Price factor for deliveries beyond this month's demand. */
export const OVERSUPPLY_PRICE = 0.25;
/**
 * POWER: the city needs POWER_PER_POP MW per inhabitant (fewer for those beyond HALF_POPULATION), from the power
 * plants (automatic, see production.ts), more in winter (plant.ts `winterOf`). Beyond the small town, below
 * POWER_MIN of it it stops growing. Counted day by day: it takes a while without
 * power to feel it (POWER_FADE days), and it is soon over once there is enough.
 */
export const POWER_PER_POP = 0.5;
export const POWER_MIN = 0.8;
const POWER_FADE = 45, POWER_BACK = 15;
/** Mean supply of goods + planks below which a city past the small town doesn't grow. */
export const SUPPLY_MIN = 0.25;
/** Days the deliveries are counted over (its rate a month is their mean). */
const WINDOW = 60;
const MONTH = 30;
/** Size (sum of levels) the town reaches without any supply. */
export const UNSUPPLIED_LEVELS = 40;
/** Expected growth steps per game day: on its own / when fully supplied. */
const GROWTH_BASE = 0.4;
const GROWTH_SUPPLIED = 0.6;

/** A single growing building, addressed by its grid cell. */
export interface Building {
  readonly x: number;
  readonly z: number;
  level: number;
}

export interface CitySnapshot {
  buildings: Building[];
  /** Sum of building levels. */
  size: number;
  population: number;
  /** Units a month, per item: the most it takes at the full price; what it needs to grow (0: grows without it); what comes now. */
  demand: Partial<Record<Item, number>>;
  need: Partial<Record<Item, number>>;
  rate: Partial<Record<Item, number>>;
  /** With these more a month it would grow (null: it has enough). */
  missing: Partial<Record<Item, number>> | null;
  /** Growth from its supply: share of the fastest (0…1). */
  pace: number;
  /** Supply (0…1) per item: rate / demand; null before the first delivery. */
  satisfaction: Partial<Record<Item, number>> | null;
  /** Growing right now: 'free' (small town), 'supplied', 'stalled' (needs supply), 'nopower', 'traffic' (its streets are jammed or missing) or 'waiting' (for the next chapter: guide.ts). */
  growth: 'free' | 'supplied' | 'stalled' | 'nopower' | 'traffic' | 'waiting';
  /** Power: the plants' output now / what the city needs now (MW). */
  power: { supply: number; demand: number };
  /** Power supply (0…1) of the last months, smoothed; null before the first month ends. */
  powerSat: number | null;
  /** There is enough power again: so many days until it counts; null: there isn't, or nothing was wrong. */
  powerBack: number | null;
}

/** The saved part of the city. */
export interface CitySave {
  seed: number;
  buildings: Building[];
  /** Deliveries of the last days (today first), and days since the first of them, per item. */
  recent?: Partial<Record<Item, { days: number[]; age: number }>>;
  /** (From before `recent`: smoothed shares of the demand.) */
  satisfaction?: Partial<Record<Item, number>> | null;
  month: number | null;
  growthCarry: number;
  powerSat?: number | null;
  /** Its inside, once it has opened. */
  town?: TownSave;
}

type Listener = () => void;

function key(x: number, z: number): string {
  return `${x},${z}`;
}

/** Calendar month index of an epoch-ms date (UTC). */
const monthOf = (ms: number) => {
  const d = new Date(ms);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
};

export class CityDevelopment {
  /** Its inside. */
  readonly town = new TownSim();
  /** Sides with stops; null: nobody runs the inside (it never opens). */
  private sides: readonly Side4[] | null = null;
  /** All CityCenter cell coordinates eligible for growth. */
  private cityCells: ReadonlyArray<readonly [number, number]> = [];
  private readonly byCell = new Map<string, Building>();
  private readonly listeners = new Set<Listener>();
  private size = 0;
  /** Per item: deliveries of the last WINDOW days (today first), and days since the first of them. */
  private recent: Partial<Record<Item, { days: number[]; age: number }>> = {};
  private month: number | null = null;
  /** Fractional growth steps carried between days. */
  private growthCarry = 0;
  /** The map (seed) the city belongs to. */
  private seed: number | null = null;
  /** Power now (MW) / Σ supply × days this month / days counted / smoothed supply share. */
  private powerNow = 0;
  private winter = 1;
  private powerSat: number | null = null;
  /** It grows no bigger than this (levels), and does without power; null: free. */
  private limit: number | null = null;

  // Cached immutable snapshot so React's useSyncExternalStore gets a stable
  // reference between mutations (no re-render loops).
  private snapshot: CitySnapshot;

  constructor(map: TerrainMap) {
    this.snapshot = this.build();
    this.reset(map);
  }

  /** A new map (other seed): start the city over. Same map: keep it. */
  reset(map: TerrainMap): void {
    if (this.seed === map.seed) return;
    this.seed = map.seed;
    const cells: Array<readonly [number, number]> = [];
    for (let x = 0; x < map.size; x++) {
      for (let z = 0; z < map.size; z++) {
        if (map.cells[x][z] === CellType.CityCenter) cells.push([x, z] as const);
      }
    }
    this.cityCells = cells;
    this.byCell.clear();
    this.size = 0;
    this.recent = {};
    this.month = null;
    this.growthCarry = 0;
    this.powerSat = null;
    this.town.reset();
    this.emit();
  }

  /** What a save keeps (see save.ts). */
  exportState(): CitySave {
    return {
      seed: this.seed ?? 0,
      buildings: Array.from(this.byCell.values()).map((b) => ({ ...b })),
      recent: Object.fromEntries(Object.entries(this.recent).map(([k, r]) => [k, { days: r.days.map((n) => Math.round(n * 100) / 100), age: r.age }])),
      month: this.month,
      growthCarry: this.growthCarry,
      powerSat: this.powerSat,
      town: this.town.exportState(),
    };
  }

  /** Continue a saved city on `map` (its map; the city cells come from it). */
  importState(s: CitySave, map: TerrainMap): void {
    this.seed = null;
    this.reset(map); // city cells + a clean slate, seed = map.seed
    for (const b of s.buildings) this.byCell.set(key(b.x, b.z), { x: b.x, z: b.z, level: b.level });
    this.size = s.buildings.reduce((a, b) => a + b.level, 0);
    for (const it of CITY_ITEMS) {
      const r = s.recent?.[it], share = s.satisfaction?.[it] ?? 0;
      if (r) this.recent[it] = { days: Array.from({ length: WINDOW }, (_, i) => r.days[i] ?? 0), age: r.age };
      // (An old save: as if its share of the demand had come evenly.)
      else if (!s.recent && share > 0) this.recent[it] = { days: Array.from({ length: WINDOW }, () => (this.demandOf(it) * share) / MONTH), age: WINDOW };
    }
    this.month = s.month;
    this.growthCarry = s.growthCarry;
    this.powerSat = s.powerSat ?? null;
    this.town.importState(s.town);
    this.emit();
  }

  /** The size as its needs see it. */
  private asking(share: number): number {
    const full = HALF_POPULATION / POP_PER_LEVEL;
    return Math.min(full, this.size) + Math.max(0, this.size - full) * share;
  }
  /** Units of `item` a month it takes at the full price (0 if the city doesn't take it). */
  demandOf(item: Item): number {
    const d = DEMAND[item];
    // (While it is held back it buys like the whole small town: else what a beginner builds wouldn't pay.)
    const levels = this.limit === null ? this.asking(BIG.items) : Math.max(this.size, UNSUPPLIED_LEVELS);
    return d ? Math.round(d.base + d.perLevel * levels) : 0;
  }

  /** Units of `item` a month it needs to grow (as much of each; 0: it grows without it). */
  needOf(item: Item): number {
    return GROWTH_ITEMS.includes(item) ? Math.ceil(this.demandOf(item) * SUPPLY_MIN) : 0;
  }
  /** Units of `item` that come a month now. */
  rateOf(item: Item): number {
    const r = this.recent[item];
    return r ? (r.days.reduce((a, n) => a + n, 0) / this.counted(item)) * MONTH : 0;
  }
  /** Days the rate is the mean of (fewer at first, a month at least). */
  private counted(item: Item): number {
    return Math.max(MONTH, Math.min(WINDOW, this.recent[item]?.age ?? 0));
  }
  private share(item: Item): number {
    return Math.min(1, this.rateOf(item) / Math.max(1, this.demandOf(item)));
  }

  /**
   * `n` units of `item` delivered to a city stop. Returns the units to pay
   * for: in full while no more comes than it takes a month, OVERSUPPLY_PRICE beyond.
   */
  deliver(item: Item, n: number): number {
    if (n <= 0 || !DEMAND[item]) return 0;
    const r = (this.recent[item] ??= { days: Array.from({ length: WINDOW }, () => 0), age: 0 });
    const full = Math.min(n, Math.max(0, ((this.demandOf(item) - this.rateOf(item)) * this.counted(item)) / MONTH));
    r.days[0] += n;
    this.emit();
    return full + (n - full) * OVERSUPPLY_PRICE;
  }

  /** The power plants' output now (MW); counted day by day in `advance`. */
  setPower(mw: number): void {
    if (Math.abs(mw - this.powerNow) < 1) return;
    this.powerNow = mw;
    this.emit();
  }

  /** The sides with stops: their goods come in by a gate inside. (Whoever calls this runs `town.tick` too.) */
  setSides(sides: readonly Side4[]): void {
    this.sides = sides;
    if (this.town.founded) this.town.setGates(sides);
  }

  /** It is to wait at this size (levels; guide.ts), or (null) not any more: its power counts from then on. */
  setLimit(levels: number | null): void {
    if (levels === this.limit) return;
    this.limit = levels;
    this.emit();
  }

  /** What the city needs now (MW). */
  powerDemand(): number {
    return this.asking(BIG.power) * POP_PER_LEVEL * POWER_PER_POP * this.winter;
  }
  /** How much of the power it needs it gets now (0–1). */
  private powerShare(): number {
    const need = this.powerDemand();
    return need > 0 ? Math.min(1, this.powerNow / need) : 1;
  }
  /** Short of power until now, but there is enough again: days until it grows on; null: not so. */
  private powerBack(): number | null {
    const now = this.powerShare();
    if (this.powerSat === null || this.powerSat >= POWER_MIN || now <= POWER_MIN + 0.01) return null;
    return Math.max(1, Math.ceil(POWER_BACK * Math.log((now - this.powerSat) / (now - POWER_MIN))));
  }
  /** The winter's share of it now: 1 in summer … WINTER in January (plant.ts). */
  winterShare(): number {
    return this.winter;
  }

  /** `days` whole game days passed; it is now `dateMs`. */
  advance(days: number, dateMs: number, rng: () => number = Math.random): void {
    if (days <= 0) return;
    this.winter = winterOf(dateMs);
    for (const it of CITY_ITEMS) {
      const r = this.recent[it];
      if (!r) continue;
      r.days = [...Array.from({ length: Math.min(days, WINDOW) }, () => 0), ...r.days].slice(0, WINDOW);
      r.age += days;
      if (!r.days.some((n) => n > 0)) delete this.recent[it];
    }
    const m = monthOf(dateMs), sat = this.powerSat;
    if (this.limit === null) {
      const was = sat ?? 1, now = this.powerShare();
      this.powerSat = now + (was - now) * Math.exp(-days / (now > was ? POWER_BACK : POWER_FADE));
    }
    let changed = this.tendTown(m) || m !== this.month || Math.round((sat ?? -1) * 100) !== Math.round((this.powerSat ?? -1) * 100);
    this.month = m;
    this.growthCarry += days * this.growthPerDay();
    while (this.growthCarry >= 1) {
      this.growthCarry -= 1;
      if (this.grow(rng)) changed = true;
    }
    if (changed) this.emit();
  }

  getSnapshot(): CitySnapshot {
    return this.snapshot;
  }

  /** Stable list of all buildings; safe for useSyncExternalStore. */
  getBuildings(): Building[] {
    return this.snapshot.buildings;
  }

  get count(): number {
    return this.byCell.size;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // ------------------------------------------------------------------ inner

  private meanSatisfaction(): number {
    return GROWTH_ITEMS.reduce((a, it) => a + this.share(it), 0) / GROWTH_ITEMS.length;
  }

  /** Open the inside when its time has come; tell it about the city outside. True: something changed. */
  private tendTown(month: number): boolean {
    const people = this.size * POP_PER_LEVEL, was = this.snapshot.growth;
    if (!this.town.founded && this.sides && people >= TOWN_OPENS) this.town.found(this.seed ?? 1, this.sides);
    this.town.setOutside(people, Math.max(0.25, Object.keys(this.recent).length ? this.share('goods') : 0.6));
    this.town.month(month);
    return this.growthMode() !== was;
  }

  private growthMode(): CitySnapshot['growth'] {
    if (this.limit !== null && this.size >= this.limit) return 'waiting';
    if (this.size < UNSUPPLIED_LEVELS) return 'free';
    if (this.powerSat !== null && this.powerSat < POWER_MIN) return 'nopower';
    if (this.meanSatisfaction() < SUPPLY_MIN) return 'stalled';
    return this.town.growth() > 0.25 ? 'supplied' : 'traffic';
  }

  private growthPerDay(): number {
    const mode = this.growthMode();
    if (mode === 'free') return GROWTH_BASE;
    if (mode !== 'supplied') return 0;
    // Fuel isn't needed to grow, but a city that gets it grows faster.
    return GROWTH_SUPPLIED * this.supplyPace() * this.town.growth();
  }
  private missing(): Partial<Record<Item, number>> | null {
    const lack = SUPPLY_MIN - this.meanSatisfaction();
    if (lack <= 0) return null;
    // (What it has more than enough of makes up for some of the other.)
    const short = GROWTH_ITEMS.map((it) => [it, Math.ceil(Math.min(this.needOf(it) - this.rateOf(it), lack * GROWTH_ITEMS.length * this.demandOf(it)))] as const);
    return Object.fromEntries(short.filter(([, n]) => n > 0));
  }
  private supplyPace(): number {
    return this.meanSatisfaction() * (1 + FUEL_BONUS * this.share('fuel'));
  }

  /** One growth step: a new building or a level up. False if it hit a maxed one. */
  private grow(rng: () => number): boolean {
    if (this.cityCells.length === 0) return false;
    // (A big city has many finished buildings: a few more tries for one that isn't.)
    let k = '', x = 0, z = 0;
    for (let i = 0; i < 5; i++) {
      [x, z] = this.cityCells[Math.floor(rng() * this.cityCells.length)];
      k = key(x, z);
      if ((this.byCell.get(k)?.level ?? 0) < MAX_LEVEL) break;
    }
    const existing = this.byCell.get(k);
    if (!existing) this.byCell.set(k, { x, z, level: 1 });
    else if (existing.level < MAX_LEVEL) existing.level += 1;
    else return false;
    this.size++;
    return true;
  }

  private build(): CitySnapshot {
    const per = (f: (it: Item) => number): Partial<Record<Item, number>> => Object.fromEntries(CITY_ITEMS.map((it) => [it, f(it)]));
    return {
      // Shallow copies so consumers can't mutate state and identities change
      // when levels change (helps React diffing).
      buildings: Array.from(this.byCell.values()).map((b) => ({ ...b })),
      size: this.size,
      population: this.size * POP_PER_LEVEL,
      demand: per((it) => this.demandOf(it)),
      need: per((it) => this.needOf(it)),
      rate: per((it) => this.rateOf(it)),
      missing: this.missing(),
      pace: this.supplyPace() / (1 + FUEL_BONUS),
      satisfaction: Object.keys(this.recent).length ? per((it) => this.share(it)) : null,
      growth: this.growthMode(),
      power: { supply: this.powerNow, demand: this.powerDemand() },
      powerSat: this.powerSat,
      powerBack: this.powerBack(),
    };
  }

  private emit(): void {
    this.snapshot = this.build();
    for (const l of this.listeners) l();
  }
}
