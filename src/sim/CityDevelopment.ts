/**
 * CityDevelopment — the city: what it needs, and how it gets on.
 *
 * Pure TypeScript: no React, no Three.js. Driven by the in-game clock: the
 * React layer calls `advance(days, dateMs)` as whole game days pass (see
 * useCityDevelopment.ts).
 *
 * LEVELS (cityLevels.ts): it never grows by itself; the player raises it.
 *   - Level 0 is an empty plot: the planks and goods brought there pile up
 *     (`site`) and are paid for as usual; when there is enough of both, the
 *     player founds the city.
 *   - Then `next()`: so much of each item a month, power, and people who get
 *     where they want to inside (town.ts). All of it at once for STEADY_DAYS,
 *     and the player may raise it a level (`rise`).
 *   - After that there is a HOLIDAY: life inside stands still, nothing is used
 *     or asked for (what is brought goes into the storehouses, and is paid for
 *     at once), until the player starts it again (`startLife`).
 *
 * Economy (the city as a consumer, through the stops on its square's sides —
 * stations.ts):
 *   - monthly DEMAND per item (DEMAND: base + per 40 people): the most it takes
 *     at the full price, more only at OVERSUPPLY_PRICE;
 *   - RATE = what comes in a month: the deliveries of the last WINDOW days (they
 *     come in loads, not evenly); SATISFACTION = rate / demand (per item, max 1).
 *
 * Buildings (on the map): as many as its people need, a few more every day.
 */

import type { Item } from './interior';
import { winterOf } from './plant';
import type { TerrainMap } from './terrain';
import { TownSim, type Side4, type TownSave } from './town';
import { ARRIVE_MIN, CITY_LEVELS, HOLIDAY_DAYS, STEADY_DAYS, TOP_LEVEL, WAKE_DAYS, levelOf } from './cityLevels';

/** Inhabitants per building level. */
export const POP_PER_LEVEL = 40;
/** From here on its needs grow slower. */
const BIG_FROM = 5000;
/**
 * Beyond BIG_FROM every further level asks for this much of what the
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
/** Price factor for deliveries beyond this month's demand. */
export const OVERSUPPLY_PRICE = 0.25;
/**
 * POWER: the city needs POWER_PER_POP MW per inhabitant (fewer for those beyond BIG_FROM), from the power
 * plants (automatic, see production.ts), more in winter (plant.ts `winterOf`): POWER_MIN of it for the next level.
 */
export const POWER_PER_POP = 0.5;
export const POWER_MIN = 0.8;
/** Days over which its power is averaged, for the statistics. */
const POWER_FADE = 30;
/** Days the deliveries are counted over (its rate a month is their mean). */
const WINDOW = 60;
const MONTH = 30;
/** Until it is founded, the builders buy as much a month as a town of this size (levels). */
const BUILDERS = 40;

/** One of the things the next level asks for. */
export interface CityCheck {
  id: Item | 'power' | 'trips';
  now: number;
  need: number;
  ok: boolean;
}

export interface CitySnapshot {
  /** How much of its level's houses stand already (0–1): after a level they go up one by one. */
  built: number;
  /** 0 an empty plot … (cityLevels.ts). */
  level: number;
  population: number;
  /** Before it is founded: what it is to be built of, and how far that is (0–1). */
  site: { parts: CityCheck[]; done: number } | null;
  /** The next level, and how far it is: days (of STEADY_DAYS) everything has been right. Null: there is none, or it isn't founded. */
  next: { level: number; checks: CityCheck[]; days: number } | null;
  /** The player may press the button (if there is the money). */
  ready: boolean;
  /** Days left of the holiday; null: there is none. */
  holiday: number | null;
  /** Units a month, per item: the most it takes at the full price; what comes now. */
  demand: Partial<Record<Item, number>>;
  rate: Partial<Record<Item, number>>;
  /** Supply (0…1) per item: rate / demand; null before the first delivery. */
  satisfaction: Partial<Record<Item, number>> | null;
  /** Power: the plants' output now / what the city needs now (MW). */
  power: { supply: number; demand: number };
  /** Power supply (0…1) of the last weeks; null before it needs any. */
  powerSat: number | null;
  /** The lamps are on (it has had power). */
  lit: boolean;
}

/** What saves had for a house on the map: only its size counts now. */
type SavedBuilding = { level: number };
const homesIn = (list: readonly SavedBuilding[] = []) => list.reduce((a, b) => a + b.level, 0);

/** The saved part of the city. */
export interface CitySave {
  seed: number;
  level: number;
  people: number;
  /** Houses for so many people stand (in 40s). Older saves have `buildings` instead. */
  homes?: number;
  buildings?: SavedBuilding[];
  /** What has been brought to build it of. */
  site: Partial<Record<Item, number>>;
  /** Days everything the next level asks for has been right. */
  steady: number;
  holiday: number | null;
  /** During the holiday: units brought per item. `due`: money per line that saves of an older version still owe (it waited for the holiday's end then). */
  aside: Partial<Record<Item, number>>;
  due: Array<[number, number]>;
  /** Days since life began again. */
  awake: number;
  /** Deliveries of the last days (today first), and days since the first of them, per item. */
  recent?: Partial<Record<Item, { days: number[]; age: number }>>;
  month: number | null;
  powerSat: number | null;
  lit: boolean;
  /** Its inside, once it is founded. */
  town?: TownSave;
}

/** What a save of version 1 had instead (it grew by itself then). */
export interface CitySaveV1 {
  seed: number;
  buildings: SavedBuilding[];
  recent?: CitySave['recent'];
  month: number | null;
  powerSat?: number | null;
  town?: TownSave;
}

/**
 * Such a city as one with levels: it keeps its people and gets the level they
 * are enough for. `building`: its player was still in the first chapters,
 * before the power: then it is to be founded yet, with what it `got`.
 */
export function cityFromV1(old: CitySaveV1, building: boolean, got: Partial<Record<Item, number>>): CitySave {
  const had = homesIn(old.buildings) * POP_PER_LEVEL, people = building ? 0 : Math.max(CITY_LEVELS[1].people, had);
  return {
    seed: old.seed,
    level: levelOf(people),
    people,
    homes: building ? 0 : homesIn(old.buildings),
    site: building ? { plank: got.plank ?? 0, goods: got.goods ?? 0 } : {},
    steady: 0,
    holiday: null,
    aside: {},
    due: [],
    awake: WAKE_DAYS,
    recent: old.recent,
    month: old.month,
    powerSat: old.powerSat ?? null,
    lit: (old.powerSat ?? 0) > 0.1,
    town: building ? undefined : old.town,
  };
}

type Listener = () => void;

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
  /** Only being tried out (cityTrial.ts): it has all the power and goods, and may be raised at any time. */
  trial = false;
  private readonly listeners = new Set<Listener>();
  /** Houses on the map, in 40s of people. */
  private homes = 0;
  private level = 0;
  private people = 0;
  private site: Partial<Record<Item, number>> = {};
  private steady = 0;
  private holiday: number | null = null;
  private aside: Partial<Record<Item, number>> = {};
  private due = new Map<number, number>();
  private awake = WAKE_DAYS;
  /** Per item: deliveries of the last WINDOW days (today first), and days since the first of them. */
  private recent: Partial<Record<Item, { days: number[]; age: number }>> = {};
  private month: number | null = null;
  /** The map (seed) the city belongs to. */
  private seed: number | null = null;
  /** Power now (MW), the winter's share of the need, the supply of the last weeks. */
  private powerNow = 0;
  private winter = 1;
  private powerSat: number | null = null;
  private lit = false;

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
    this.homes = this.level = this.people = this.steady = 0;
    this.site = {};
    this.holiday = null;
    this.aside = {};
    this.due.clear();
    this.awake = WAKE_DAYS;
    this.recent = {};
    this.month = null;
    this.powerSat = null;
    this.lit = false;
    this.town.reset(map.seed);
    this.emit();
  }

  /** What a save keeps (see save.ts). */
  exportState(): CitySave {
    return {
      seed: this.seed ?? 0,
      level: this.level,
      people: this.people,
      homes: this.homes,
      site: { ...this.site },
      steady: this.steady,
      holiday: this.holiday,
      aside: { ...this.aside },
      due: [...this.due],
      awake: this.awake,
      recent: Object.fromEntries(Object.entries(this.recent).map(([k, r]) => [k, { days: r.days.map((n) => Math.round(n * 100) / 100), age: r.age }])),
      month: this.month,
      powerSat: this.powerSat,
      lit: this.lit,
      town: this.town.exportState(),
    };
  }

  /** Continue a saved city on `map` (its map). */
  importState(s: CitySave, map: TerrainMap): void {
    this.seed = null;
    this.reset(map); // a clean slate, seed = map.seed
    this.homes = s.homes ?? homesIn(s.buildings);
    this.level = Math.min(TOP_LEVEL, s.level);
    this.people = s.people;
    this.site = { ...s.site };
    this.steady = s.steady;
    this.holiday = s.holiday;
    this.aside = { ...s.aside };
    this.due = new Map(s.due);
    this.awake = s.awake;
    for (const it of CITY_ITEMS) {
      const r = s.recent?.[it];
      if (r) this.recent[it] = { days: Array.from({ length: WINDOW }, (_, i) => r.days[i] ?? 0), age: r.age };
    }
    this.month = s.month;
    this.powerSat = s.powerSat;
    this.lit = s.lit;
    this.town.importState(s.town);
    this.emit();
  }

  /** Its size (in 40s of people) as its needs see it. */
  private asking(share: number, people = this.people): number {
    const full = BIG_FROM / POP_PER_LEVEL, size = people ? people / POP_PER_LEVEL : BUILDERS;
    return Math.min(full, size) + Math.max(0, size - full) * share;
  }
  /** Units of `item` a month it takes at the full price (0 if the city doesn't take it). */
  demandOf(item: Item, people = this.people): number {
    const d = DEMAND[item];
    return d ? Math.round(d.base + d.perLevel * this.asking(BIG.items, people)) : 0;
  }
  /** What it would need with `people` in it: units a month, and power (MW, now). */
  needsWith(people: number): { items: Partial<Record<Item, number>>; power: number } {
    return { items: Object.fromEntries(CITY_ITEMS.map((it) => [it, people ? this.demandOf(it, people) : 0])), power: people ? this.asking(BIG.power, people) * POP_PER_LEVEL * POWER_PER_POP * this.winter : 0 };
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
    let full: number;
    if (this.holiday !== null) {
      // (Put aside: what it takes in the days it lasts; a planned town's lasts as long as the player likes.)
      const had = this.aside[item] ?? 0, days = this.town.districts ? Math.max(HOLIDAY_DAYS, HOLIDAY_DAYS - this.holiday + MONTH) : HOLIDAY_DAYS;
      full = Math.min(n, Math.max(0, (this.demandOf(item) * days) / MONTH - had));
      this.aside[item] = had + n;
    } else {
      const r = (this.recent[item] ??= { days: Array.from({ length: WINDOW }, () => 0), age: 0 });
      full = Math.min(n, Math.max(0, ((this.demandOf(item) - this.rateOf(item)) * this.counted(item)) / MONTH));
      r.days[0] += n;
      if (!this.level && item in CITY_LEVELS[1].need) this.site[item] = (this.site[item] ?? 0) + n;
    }
    this.emit();
    return full + (n - full) * OVERSUPPLY_PRICE;
  }
  /** What an older save still owes for the holiday's deliveries, per line (once). */
  takeDue(): Array<[line: number, amount: number]> {
    if (!this.due.size) return [];
    const out = [...this.due];
    this.due.clear();
    return out;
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

  /** What the city needs (MW); `now`: at this moment (nothing during the holiday, then a little more every day). */
  powerDemand(now = false): number {
    if (!this.level) return 0;
    const all = this.asking(BIG.power) * POP_PER_LEVEL * POWER_PER_POP * this.winter;
    return !now ? all : this.holiday !== null ? 0 : (all * Math.min(WAKE_DAYS, this.awake)) / WAKE_DAYS;
  }
  /** How much of the power it needs it gets now (0–1). */
  private powerShare(): number {
    if (this.trial) return 1;
    const need = this.powerDemand(true);
    return need > 0 ? Math.min(1, this.powerNow / need) : 1;
  }
  /** The winter's share of it now: 1 in summer … WINTER in January (plant.ts). */
  winterShare(): number {
    return this.winter;
  }

  // ------------------------------------------------------------------ levels

  /** What the next level asks for. (The people inside only if somebody runs that.) */
  private checks(): CityCheck[] {
    const { need } = CITY_LEVELS[this.level + 1];
    const items = (Object.entries(need) as Array<[Item, number]>).map(([id, n]) => {
      const now = this.level ? this.rateOf(id) : (this.site[id] ?? 0);
      return { id, now, need: n, ok: now >= n - 0.5 };
    });
    if (!this.level) return items;
    const power = this.powerShare(), out: CityCheck[] = this.trial ? [] : [...items, { id: 'power', now: power, need: POWER_MIN, ok: power >= POWER_MIN }];
    if (this.town.founded) {
      const now = this.town.arriving();
      out.push({ id: 'trips', now: now ?? 0, need: ARRIVE_MIN, ok: now !== null && now >= ARRIVE_MIN && this.town.report().state !== 'cut' });
    }
    return out;
  }
  private get ready(): boolean {
    if (this.level >= TOP_LEVEL || this.holiday !== null) return false;
    // (Who lost their home there must have one again first.)
    if (this.trial) return this.town.away <= 0;
    return this.level ? this.steady >= STEADY_DAYS : this.checks().every((c) => c.ok);
  }
  /** The player pressed the button (and paid the price): one level up, and a holiday. False: it isn't ready. */
  rise(): boolean {
    if (!this.ready) return false;
    this.level++;
    this.people = Math.max(this.people, CITY_LEVELS[this.level].people);
    this.steady = 0;
    this.holiday = HOLIDAY_DAYS;
    this.site = {};
    this.aside = {};
    if (!this.town.founded) this.found();
    this.town.setOutside(this.people, this.shelves());
    this.town.openDistrict(this.level);
    this.town.rest();
    this.emit();
    return true;
  }
  /** Try out a new city on `map`: founded at once, its first streets to be planned. */
  startTrial(map: TerrainMap): void {
    this.seed = null;
    this.reset(map);
    this.trial = this.lit = true;
    this.sides = ['N'];
    this.rise();
  }
  /** The holiday is over. False: the new district isn't ready yet (town.ts `plan`). */
  startLife(): boolean {
    if (this.holiday === null || this.town.plan()?.ok === false) return false;
    this.holiday = null;
    this.awake = 1;
    this.town.wake();
    this.emit();
    return true;
  }
  private found(): void {
    if (this.level && !this.town.founded && this.sides) {
      // (Homes turn up by themselves. Only the trial city is planned, and a town saved while all of them were.)
      this.town.found(this.seed ?? 1, this.sides, this.people, false, this.trial);
      if (this.holiday !== null) this.town.rest();
    }
  }

  /** `days` whole game days passed; it is now `dateMs`. */
  advance(days: number, dateMs: number): void {
    if (days <= 0) return;
    this.winter = winterOf(dateMs);
    this.month = monthOf(dateMs);
    if (this.holiday !== null) {
      this.holiday -= days;
      // (A planned town waits for the player.)
      if (this.holiday <= 0 && !this.town.districts) this.startLife();
    } else this.live(days);
    this.found();
    this.town.setOutside(this.people, this.shelves());
    this.town.month(this.month);
    // The houses on the map: soon as many as there are people for.
    const all = Math.round(this.people / POP_PER_LEVEL);
    const wait = this.holiday !== null && this.town.districts > 0;
    for (let d = 0; !wait && d < days && this.homes < all; d++) this.homes += Math.ceil((all - this.homes) / 15);
    this.emit();
  }
  /** Days with life in it: what is used and counted. */
  private live(days: number): void {
    this.awake += days;
    for (const it of CITY_ITEMS) {
      const r = this.recent[it];
      if (!r) continue;
      r.days = [...Array.from({ length: Math.min(days, WINDOW) }, () => 0), ...r.days].slice(0, WINDOW);
      r.age += days;
      if (!r.days.some((n) => n > 0)) delete this.recent[it];
    }
    if (!this.level) return;
    const share = this.powerShare();
    this.powerSat = share + ((this.powerSat ?? share) - share) * Math.exp(-days / POWER_FADE);
    this.lit = share > 0.1;
    if (this.level >= TOP_LEVEL || this.steady >= STEADY_DAYS) return;
    this.steady = this.checks().every((c) => c.ok) ? Math.min(STEADY_DAYS, this.steady + days) : Math.max(0, this.steady - days / 2);
  }
  /** How well the shops inside are supplied (0–1). */
  private shelves(): number {
    if (this.trial) return 1;
    return Math.max(0.25, Object.keys(this.recent).length ? this.share('goods') : 0.6);
  }

  getSnapshot(): CitySnapshot {
    return this.snapshot;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // ------------------------------------------------------------------ inner

  private build(): CitySnapshot {
    const per = (f: (it: Item) => number): Partial<Record<Item, number>> => Object.fromEntries(CITY_ITEMS.map((it) => [it, f(it)]));
    return {
      built: this.people ? Math.min(1, (this.homes * POP_PER_LEVEL) / this.people) : 0,
      level: this.level,
      population: this.people - Math.round(this.town.away),
      site: this.level ? null : this.building(),
      next: this.level && this.level < TOP_LEVEL ? { level: this.level + 1, checks: this.checks(), days: this.steady } : null,
      ready: this.ready,
      holiday: this.holiday === null ? null : Math.max(0, Math.ceil(this.holiday)),
      demand: per((it) => this.demandOf(it)),
      rate: per((it) => this.rateOf(it)),
      satisfaction: Object.keys(this.recent).length ? per((it) => this.share(it)) : null,
      power: { supply: this.powerNow, demand: this.powerDemand(true) },
      powerSat: this.powerSat,
      lit: this.lit,
    };
  }
  private building(): CitySnapshot['site'] {
    const parts = this.checks();
    return { parts, done: parts.reduce((a, c) => a + Math.min(1, c.now / c.need), 0) / parts.length };
  }

  private emit(): void {
    this.snapshot = this.build();
    for (const l of this.listeners) l();
  }
}
