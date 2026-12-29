/**
 * town — the inside of the city (from the day it is founded, CityDevelopment.ts): homes and
 * the places people go to turn up by themselves, scattered; every road between
 * them is the player's. Pure TypeScript.
 *
 *   - A home's colour tells where its people go: red to the market, blue to the
 *     offices … (KINDS). Every place collects waiting people (`pins`); a free
 *     car of a home of its colour drives there, and home again.
 *   - Too many waiting: the place heats up (`heat`) and in the end shuts for a
 *     while. No sudden game over — but a town whose people don't get around
 *     doesn't get to the next level (`flow`, see CityDevelopment.ts).
 *   - PLANNED towns (every new game; older saves go on as before): each level opens an empty DISTRICT.
 *     During the holiday only streets and tracks can be laid there; flags (`Place.site`) show where the big
 *     places will stand. Once it is ready (`plan`), life begins, and the homes go up along those streets
 *     (`plots`), joined to them by themselves. Only then it shows who wants to go where.
 *   - MIXED towns (`mixed`; so far only the trial city): homes have no colour, everybody goes everywhere, each
 *     district has a nature of its own (townPeople.ts), it begins with nothing but its big buildings, buses may have
 *     a lane in an avenue's middle, and homes can be pulled down for a fine.
 *   - After each level there is a HOLIDAY (`rest` … `wake`): nobody goes
 *     anywhere, the new homes turn up, and the roads can be laid in peace.
 *   - Roads run from cell to cell in 8 directions, only where they were drawn.
 *     What stands there has its price (GOODS): building costs it, taking it up
 *     gives all of it back (`till`), and it wants its upkeep every month. The
 *     streets the town was founded with were free (`given`): no money for them.
 *   - What the lorries bring to the city's stops waits at the gates; vans take
 *     it to the markets. An empty market has no customers.
 *
 * How the cars move: townTraffic.ts; buses, trams, the underground: transit.ts.
 */

import { Traffic, flyHeight, type Fly } from './townTraffic';
import { RIDE_KINDS, Transit, type Ride, type TransitSave } from './transit';
import { NATURES, WHO_KINDS, naturesOf, pull, wants, type Demand, type Nature, type NatureInfo, type Who } from './townPeople';

/** A town of this many people is the measure of the numbers below. */
const USUAL = 2000;
/** Cells of the land. */
export const TW = 48, TH = 30;
/** The 8 directions, clockwise from east (z grows southwards); `d ^ 4` is the opposite. */
export const DIR: ReadonlyArray<readonly [number, number]> = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
export const cell = (x: number, z: number) => x + z * TW;
export const cellX = (i: number) => i % TW;
export const cellZ = (i: number) => Math.floor(i / TW);
export const inTown = (x: number, z: number) => x >= 0 && z >= 0 && x < TW && z < TH;

export type PlaceKind = 'market' | 'office' | 'works' | 'school' | 'cinema';
export const KINDS: Readonly<Record<PlaceKind, { label: string; icon: string; color: string; roof: string; from: number }>> = {
  market: { label: 'Piac', icon: '🧺', color: '#d9503f', roof: 'piros', from: 0 },
  office: { label: 'Irodaház', icon: '💼', color: '#3f7fc4', roof: 'kék', from: 0 },
  works: { label: 'Üzem', icon: '🔧', color: '#e6a528', roof: 'sárga', from: 2800 },
  school: { label: 'Iskola', icon: '🎒', color: '#4b9b5c', roof: 'zöld', from: 4200 },
  cinema: { label: 'Mozi', icon: '🎬', color: '#8b62b5', roof: 'lila', from: 6500 },
};
export const PLACE_KINDS = Object.keys(KINDS) as PlaceKind[];

/** What roads are made of: the price of one (a road: of a cell), and its upkeep a month. */
export type Good = 'road' | 'bridge' | 'avenue' | 'light' | 'round' | 'fly';
export const GOODS: Readonly<Record<Good, { label: string; icon: string; price: number; keep: number; hint: string }>> = {
  road: { label: 'Út', icon: '🛣️', price: 100, keep: 2, hint: 'Húzd egyik mezőről a másikra' },
  bridge: { label: 'Híd', icon: '🌉', price: 4000, keep: 40, hint: 'Húzd át az utat a folyón' },
  avenue: { label: 'Sugárút', icon: '🌳', price: 60, keep: 2, hint: 'Két út, köztük szabad sáv: fák, vagy a villamos helye. Húzd egyenesen, 3 mező széles' },
  light: { label: 'Lámpa', icon: '🚦', price: 1500, keep: 30, hint: 'Kereszteződésbe: felváltva engedi az irányokat, zöldnél nem kell lassítani' },
  round: { label: 'Körforgalom', icon: '🔄', price: 4000, keep: 40, hint: 'Kereszteződésbe: folyamatosan halad rajta a sor (3×3 mező kell)' },
  fly: { label: 'Gyorsút', icon: '🏎️', price: 15000, keep: 150, hint: 'Két útmező közt a házak fölött, több mint kétszer olyan gyors' },
};
export const GOOD_KINDS = Object.keys(GOODS) as Good[];
const none = (): Record<Good, number> => ({ road: 0, bridge: 0, avenue: 0, light: 0, round: 0, fly: 0 });
/** (Old saves: so many came with a purchase.) */
const OLD_PACK: Record<Good, number> = { road: 10, bridge: 1, avenue: 0, light: 2, round: 1, fly: 1 };
/** Who pays for the building: the money there is, and what to take of it (below zero: to give back). */
export interface Till {
  has: () => number;
  take: (n: number) => void;
}

/** People per home (level), homes (levels) per place (size). */
export const PEOPLE_PER_HOME = 125, FIRST_HOMES = 4, HOMES_PER_PLACE = 6;
export const HOME_LEVELS = 4, PLACE_SIZES = 3;
/** Days between two things turning up, at least. */
const SPAWN_GAP = 5, PARTY_GAP = 1.2;
/** Visits wanted lately before their share means anything; days until life is as it was after a holiday. */
const ENOUGH = 4, WAKING = 10;
/** Visits a day per level of a home; this many people more make it twice as many. */
const VISITS = 0.055, BUSIER = 16_000;
/** In a planned town, where everything stands along the streets, people go out this much more (measured: without lines levels 4–5 get 61–77% of them there; with lines and avenues mostly over 80%). */
const PLANNED_VISITS = 1.25;
/** Planned towns: days between two new homes; share of a level's people who get a new home (the others: more floors on an old one). */
const BUILD_GAP = 1.4, NEW_HOMES = [1, 1, 0.75, 0.65, 0.55, 0.5];
/** From so many people on there are avenues; the shortest (cells). */
export const AVENUE_FROM = 3500, AVENUE_MIN = 4;
/** The districts, by the level that opens them. */
export const DISTRICTS = ['', 'Óváros', 'Déli rész', 'Nyugati rész', 'Túlpart, észak', 'Túlpart, dél'] as const;
/** The big places each level brings. */
const SITES: ReadonlyArray<readonly PlaceKind[]> = [[], [], ['works', 'market'], ['school', 'office'], ['cinema', 'works'], ['market', 'cinema']];
/** Days a new place waits before its first visitor. */
const QUIET = 20;
/** Mixed towns: visits a day per floor of a home. */
const MIXED_VISITS = 0.035;
/** The fine for pulling a home down, per floor ($); its people move back in after so many days per floor. */
export const RAZE_FINE = 5000, BACK_DAYS = 10;
/** Of all trips to a place (or from a home) the ways shown are those of so many. */
const SHOWN = 0.8;
/** Waiting people a place bears; days it takes to shut then / to calm; days shut. */
export const patience = (size: number) => 5 + 2 * size;
export const HEAT_UP = 45, SHUT = 45;
const COOL_DOWN = 25;
/** What the town pays for a visit ($). */
export const TRIP_PAY = 25;
/** Cars of a home. */
export const carsOf = (level: number) => level + 2;
/**
 * A home asks for no more visits than its cars can make on good roads. A visit: days for getting out, parking and
 * turning, days per cell there and back; of a car's day only this share. A way round longer than this many times the
 * bee line is the player's doing: it doesn't count as an excuse.
 */
const TRIP_FIXED = 4.4, TRIP_CELL = 0.8, CAR_SHARE = 0.75, ROUNDABOUT_WAY = 1.6;
/** Goods: a market's shelves, a van's load; vans of a gate at first. */
export const SHELF = 20, VAN_LOAD = 8, VANS = 2;
/** Fewer of the people than this get where they want: jammed. */
const FLOW_MIN = 0.5;
/** Days over which the flow is averaged. */
const FLOW_DAYS = 45;
/** Days over which it is remembered how people came to a place. */
const TRIP_DAYS = 60;

/** 0 grass, 1 water, 2 the town hall's square, 3 round a roundabout. */
export const enum Land { Grass, Water, Square, Island }

export interface Home {
  id: number;
  at: number;
  /** Its colour; null: none (a mixed town). */
  kind: PlaceKind | null;
  level: number;
  /** Cars standing at home. */
  cars: number;
  look: number;
  /** Day it turned up. */
  born: number;
}
export interface Place {
  id: number;
  kind: PlaceKind;
  size: number;
  /** Corner (least x, z) of its cells, turned by rot × 90°. */
  x: number;
  z: number;
  rot: 0 | 1 | 2 | 3;
  /** Its car park's cell a road can join. */
  at: number;
  pins: number;
  /** Cars on their way here; people on their way by bus, tram or underground. */
  coming: number;
  riding: number;
  heat: number;
  /** Day it opens again, if it is shut. */
  shut: number | null;
  /** Market: goods on the shelves / on their way. */
  stock: number;
  due: number;
  born: number;
  /** Only a flag as yet: it is built when life begins. */
  site?: boolean;
  /** Next visitor, 0–1. */
  next: number;
  /** Cars standing in the car park (slot numbers). */
  parked: number[];
  /** Who got here lately (fading, TRIP_DAYS): by car, with a line. (Missing in older saves.) */
  byCar?: number;
  byLine?: number;
}
export type Side4 = 'N' | 'S' | 'W' | 'E';
export interface Gate {
  side: Side4;
  at: number;
  vans: number;
}
export interface Round {
  /** The middle; the ring is its 4 neighbours. */
  at: number;
}

/** Somebody who will go by car as soon as there is one free. (Mixed towns; not saved: others turn up in their stead.) */
export interface Wish {
  home: Home;
  place: Place;
  who: Who;
}
/** Who goes where over a home or a place. */
export interface WaysOver {
  kind: PlaceKind | null;
  home: boolean;
  /** Towards the place; from a home of a mixed town: from its places to it. */
  ways: number[][];
  cut: number;
  /** A home of a mixed town: of its trips the share to each kind of place. */
  to?: Array<{ kind: PlaceKind; share: number }>;
}

export interface TownSave {
  seed: number;
  rng: number;
  arms: Array<[number, number]>;
  homes: Array<Omit<Home, 'cars'>>;
  places: Array<Omit<Place, 'coming' | 'riding' | 'due' | 'parked'>>;
  gates: Side4[];
  rounds: number[];
  lights: number[];
  flies: Array<Omit<Fly, 'len'>>;
  /** What it got for nothing. (Not in old saves: they have a stock of pieces, and what was bought.) */
  given?: Record<Good, number>;
  stock?: Record<Good, number>;
  bought?: Record<Good, number>;
  /** Money still to be paid back. */
  back?: number;
  day: number;
  spawned: number;
  goods: number;
  flow: { made: number; served: number };
  trips: number;
  welcomed: boolean;
  /** A planned town: so many districts are open. (Missing: it grows by the old rules.) */
  districts?: number;
  /** The strips in the middle of avenues: cell, and the direction they run in (0 or 2). */
  greens?: Array<[number, number]>;
  /** The mixed rules hold; people without a home since theirs was pulled down. */
  mixed?: boolean;
  away?: number;
  /** Which kinds of lines the player knows have opened. */
  shown?: number;
  /** There is a holiday; the day life began again. */
  resting?: boolean;
  woke?: number;
  transit?: TransitSave;
}

/** How far the planning of a new district is. */
export interface TownPlan {
  /** Plots along streets in the newest district; as many as are needed. */
  plots: number;
  need: number;
  /** The flags, and whether a street leads there. */
  sites: Array<{ place: Place; joined: boolean }>;
  /** (A mixed town's first streets) Does one lead to the gate, too? */
  gate: boolean | null;
  ok: boolean;
}
export interface TownReport {
  homes: number;
  /** Homes no road joins to a place of their colour. */
  cut: number;
  places: number;
  /** Places no home of their colour gets to. */
  cutPlaces: number;
  shut: number;
  hot: Place | null;
  /** Markets with empty shelves; can vans reach them at all? */
  bare: number;
  noVans: boolean;
  /** 0–1: how many of those who want to go somewhere get there (the people of a home without a way never do). */
  flow: number;
  state: 'cut' | 'jam' | 'busy' | 'good';
  /** The worst jam: where, seconds stood there lately. */
  jam: { at: number; secs: number } | null;
  /** Homes and places without a way (their cells). */
  loose: number[];
  /** Buildings still to turn up. */
  behind: number;
}

/** Cells of a place (3 × 2 turned): the building's four, then the car park's two. */
export function placeCells(x: number, z: number, rot: number): number[] {
  const out: number[] = [];
  const put = (u: number, v: number) => out.push(rot % 2 ? cell(x + (rot === 1 ? 1 - v : v), z + (rot === 1 ? u : 2 - u)) : cell(x + (rot === 0 ? u : 2 - u), z + (rot === 0 ? v : 1 - v)));
  for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1], [2, 0], [2, 1]]) put(u, v);
  return out;
}

const GATE_AT: Record<Side4, readonly [number, number]> = { W: [0, 16], E: [TW - 1, 16], N: [21, 0], S: [21, TH - 1] };
/** The middle of the old town (the town hall). */
export const HALL: readonly [number, number] = [18, 13];

type Listener = () => void;
interface Going {
  home: Home;
  n: number;
}
const tidy = (seed: number) => Math.abs(Math.round(seed)) || 1;

export class TownSim {
  founded = false;
  /** There is a holiday: nobody goes anywhere. */
  resting = false;
  private woke = -99;
  /** The player has seen that it opened. */
  welcomed = false;
  land = new Uint8Array(TW * TH);
  /** Arms going out of a cell, a bit for each direction. */
  arms = new Uint8Array(TW * TH);
  /** What stands on a cell: a home's or place's id + 1 (homes positive, places negative). */
  private built = new Int32Array(TW * TH);
  homes: Home[] = [];
  places: Place[] = [];
  gates: Gate[] = [];
  rounds: Round[] = [];
  lights = new Set<number>();
  flies: Fly[] = [];
  /** Open districts of a planned town; 0: it grows by the old rules. */
  districts = 0;
  /** Mixed rules (see above); the natures of the districts then. */
  mixed = false;
  private natures: Nature[] = [];
  /** People whose home was pulled down, until there is a new one for them. */
  away = 0;
  /** Those waiting for a free car. */
  wishes: Wish[] = [];
  /** The district a cell belongs to (0: the river). */
  readonly zone = new Uint8Array(TW * TH);
  /** The free strips of avenues, and the direction they run in (0: east–west, 2: north–south). */
  greens = new Map<number, number>();
  /** What stands there now, how much of it was free, and what the rest is worth. */
  there = none();
  given = none();
  value = 0;
  /** Pays for whatever is built, and gets it back; null: everything is free. */
  till: Till | null = null;
  /** The town is being set up: nothing is paid for. */
  private setup = true;
  /** Paid back at the next chance (an old save's stock). */
  private back = 0;
  day = 0;
  /** Goods waiting at the gates. */
  goods = VAN_LOAD * 2;
  /** Visits so far. */
  trips = 0;
  readonly traffic: Traffic;
  readonly transit: Transit;
  /** So many kinds of lines (RIDE_KINDS) have been announced. */
  shown = 0;
  /** When (ms) the last step in time was made, and how long after the one before: the picture runs between the two. */
  steppedAt = 0;
  stepGap = 100;
  /** Bumps when a road changes. */
  roads = 0;
  private seed = 1;
  private rng = 1;
  people = 0;
  private monthNow: number | null = null;
  private lastSpawn = 0;
  private made = 0;
  private served = 0;
  private owed = 0;
  private supply = 0.6;
  private byId = new Map<number, Home | Place>();
  private nextId = 1;
  private version = 0;
  private told = 0;
  private rep: TownReport | null = null;
  private repAt = -1;
  private readonly listeners = new Set<Listener>();
  /** The last thing that happened, for the screen: what turned up, shut, opened. */
  news: { id: number; icon: string; text: string; at?: number }[] = [];
  private newsId = 1;

  constructor() {
    this.transit = new Transit(this);
    this.traffic = new Traffic(this);
  }

  // ------------------------------------------------------------------ store

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getVersion = (): number => this.version;
  /** (transit) Something about the lines changed. */
  touched(): void {
    this.publish();
  }
  private publish(): void {
    this.version++;
    this.repAt = -1;
    for (const l of this.listeners) l();
  }
  private random(): number {
    this.rng = (this.rng * 48271) % 2147483647;
    return this.rng / 2147483647;
  }
  private tell(icon: string, text: string, at?: number): void {
    this.news = [...this.news, { id: this.newsId++, icon, text, at }].slice(-4);
  }

  // ------------------------------------------------------------------ a new town

  /** Nothing yet (a new map). */
  reset(seed = 1): void {
    this.founded = this.welcomed = false;
    this.clear(tidy(seed));
    this.publish();
  }

  /** The kind of ride that opened and hasn't been told of yet. */
  opened(): Ride | null {
    const k = RIDE_KINDS[this.shown];
    return k && this.founded && !this.transit.lock(k) ? k : null;
  }
  openedSeen(): void {
    this.shown++;
    this.touched();
  }
  /** The player has been told that it opened. */
  welcome(): void {
    if (this.welcomed) return;
    this.welcomed = true;
    this.publish();
  }

  private clear(seed: number): void {
    this.seed = seed;
    this.rng = ((seed * 7919) % 2147483646) + 1;
    this.land.fill(0);
    this.arms.fill(0);
    this.built.fill(0);
    this.homes = [];
    this.places = [];
    this.gates = [];
    this.fleet = VANS;
    this.rounds = [];
    this.lights.clear();
    this.flies = [];
    this.greens.clear();
    this.districts = this.away = 0;
    this.mixed = false;
    this.natures = [];
    this.wishes = [];
    this.pairs.clear();
    this.askedAt = -Infinity;
    this.there = none();
    this.given = none();
    this.value = this.back = 0;
    this.setup = true;
    this.day = this.lastSpawn = 0;
    this.goods = VAN_LOAD * 2;
    this.trips = this.made = this.served = this.owed = 0;
    this.resting = false;
    this.woke = -99;
    this.byId.clear();
    this.nextId = 1;
    this.news = [];
    this.traffic.clear();
    this.transit.clear();
    this.shown = 0;
    this.monthNow = null;
    this.roads++;
    this.layLand();
  }

  /** The river and the square: always the same for a seed. */
  private layLand(): void {
    const a = (this.seed % 97) / 97, b = (this.seed % 61) / 61;
    for (let z = 0; z < TH; z++) {
      const mid = 30 + a * 3 + Math.sin(z * 0.21 + b * 6) * (1.6 + a) + Math.sin(z * 0.5 + a * 9) * 0.6;
      for (let x = Math.round(mid - 1); x <= Math.round(mid + 1); x++) this.land[cell(x, z)] = Land.Water;
      const bank = Math.round(mid);
      for (let x = 0; x < TW; x++) this.zone[cell(x, z)] = this.land[cell(x, z)] === Land.Water ? 0 : x > bank ? (z < TH / 2 ? 4 : 5) : x < 9 ? 3 : z > 20 ? 2 : 1;
    }
    for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) this.land[cell(HALL[0] + x, HALL[1] + z)] = Land.Square;
  }

  /** The old town, its streets ready, and a road from the first gate. (Planned: the way to its offices is the player's.) */
  found(seed: number, sides: readonly Side4[], people = USUAL, planned = false, mixed = false): void {
    this.clear(tidy(seed));
    if (planned || mixed) this.districts = 1;
    this.founded = true;
    const [hx, hz] = HALL;
    if (mixed) {
      // Nothing but the town hall and the buildings: every street is the player's.
      this.mixed = true;
      this.natures = naturesOf(this.seed);
      this.addPlace('market', hx + 3, hz - 7, 1);
      this.addPlace('office', hx + 5, hz + 5, 3);
      for (const p of this.places) p.born = -QUIET;
      this.people = people;
      this.tell('🏙️', 'Megalakult a város!');
      this.setGates(sides.length ? sides : ['N']);
      this.changed();
      this.setup = false;
      return;
    }
    const street = (x0: number, z0: number, x1: number, z1: number) => {
      const dx = Math.sign(x1 - x0), dz = Math.sign(z1 - z0);
      for (let x = x0, z = z0; x !== x1 || z !== z1; x += dx, z += dz) this.join(cell(x, z), cell(x + dx, z + dz));
    };
    street(hx - 6, hz + 3, hx + 6, hz + 3);
    street(hx + 3, hz - 4, hx + 3, hz + 6);
    street(hx - 3, hz - 3, hx - 3, hz + 3);
    street(hx - 3, hz - 3, hx + 3, hz - 3);
    const home = (x: number, z: number, kind: PlaceKind, tx: number, tz: number) => {
      this.addHome(cell(hx + x, hz + z), kind);
      this.join(cell(hx + x, hz + z), cell(hx + tx, hz + tz));
    };
    // (Six streets of a small town: the red ones by the market, the blue ones by the offices.)
    home(-6, 4, 'market', -6, 3);
    home(-5, 2, 'market', -5, 3);
    home(-3, 4, 'office', -3, 3);
    home(-1, 4, 'office', -1, 3);
    home(1, 4, 'market', 1, 3);
    home(5, 2, 'office', 5, 3);
    home(-4, -2, 'office', -3, -2);
    home(-4, 0, 'market', -3, 0);
    home(0, -4, 'market', 0, -3);
    home(4, -1, 'office', 3, -1);
    home(4, 1, 'market', 3, 1);
    home(2, 6, 'office', 3, 6);
    const market = this.addPlace('market', hx + 3, hz - 7, 1);
    this.join(market.at, cell(hx + 3, hz - 4));
    const office = this.addPlace('office', hx + 5, hz + 5, 3);
    if (planned) office.site = true;
    else {
      this.join(office.at, cell(hx + 6, hz + 4));
      street(hx + 6, hz + 4, hx + 6, hz + 3);
    }
    for (const p of this.places) p.born = -QUIET;
    this.setGates(sides.length ? sides : ['W']);
    if (this.gates[0]) this.approach(this.gates[0].at);
    this.people = people;
    this.given = this.count();
    this.tell('🏙️', 'Megalakult a város!');
    this.changed();
    this.setup = false;
  }

  /** A new level (planned towns): its district opens, flags show where the big places will be. */
  openDistrict(level: number): void {
    if (!this.districts || level <= this.districts) return;
    this.districts = Math.min(level, DISTRICTS.length - 1);
    for (const kind of this.natureOf(this.districts)?.sites ?? SITES[this.districts]) this.addSite(kind);
    this.tell('🗺️', `Megnyílt: ${this.titleOf(this.districts)}`, this.places[this.places.length - 1]?.at);
    this.publish();
  }
  /** What a district of a mixed town is like. */
  natureOf(zone: number): NatureInfo | null {
    return this.mixed && zone > 0 ? NATURES[this.natures[zone] ?? 'old'] : null;
  }
  /** "Déli rész" / "🏭 Déli rész · Gyárnegyed". */
  titleOf(zone: number): string {
    const n = this.natureOf(zone);
    return !n ? DISTRICTS[zone] : zone === 1 ? `${n.icon} ${n.label}` : `${n.icon} ${DISTRICTS[zone]} · ${n.label}`;
  }
  /** Nothing can be built here yet. */
  closed(c: number): boolean {
    return this.districts > 0 && this.zone[c] > this.districts;
  }
  private addSite(kind: PlaceKind): void {
    let best: { x: number; z: number; rot: Place['rot']; score: number } | null = null;
    for (let x = 1; x < TW - 3; x++) for (let z = 1; z < TH - 3; z++) {
      if (this.zone[cell(x, z)] !== this.districts) continue;
      const rot = Math.floor(this.random() * 4) as Place['rot'], [w, d] = rot % 2 ? [2, 3] : [3, 2], cells = placeCells(x, z, rot);
      if (!this.roomFor(x, z, w, d) || !cells.every((c) => this.free(c) && this.zone[c] === this.districts)) continue;
      const other = this.places.reduce((a, p) => Math.min(a, Math.hypot(cellX(p.at) - x, cellZ(p.at) - z)), 99);
      const score = Math.min(other, 10) + this.random() * 4;
      if ((!best || score > best.score) && this.breathes(cells)) best = { x, z, rot, score };
    }
    if (best) this.addPlace(kind, best.x, best.z, best.rot).site = true;
  }

  /** The road that led to the old town's first gate all along. */
  private approach(from: number): void {
    const cost = new Map<number, number>([[from, 0]]), back = new Map<number, number>(), open = [from];
    let end = -1;
    while (open.length) {
      open.sort((a, b) => cost.get(b)! - cost.get(a)!);
      const c = open.pop()!;
      if (c !== from && this.arms[c]) {
        end = c;
        break;
      }
      for (const d of [0, 2, 4, 6]) {
        const n = this.to(c, d);
        if (n < 0 || this.built[n] || this.land[n] === Land.Square || this.gates.some((g) => g.at === n)) continue;
        if ((this.land[n] === Land.Water || this.land[c] === Land.Water) && d % 4) continue;
        const was = back.get(c), turn = was !== undefined && this.dirOf(was, c) !== d ? 2 : 0;
        const v = cost.get(c)! + 1 + turn;
        if (v >= (cost.get(n) ?? Infinity)) continue;
        cost.set(n, v);
        back.set(n, c);
        open.push(n);
      }
    }
    for (let c = end; c >= 0 && back.has(c); c = back.get(c)!) this.join(c, back.get(c)!);
  }

  // ------------------------------------------------------------------ cells

  to(c: number, d: number): number {
    const x = cellX(c) + DIR[d][0], z = cellZ(c) + DIR[d][1];
    return inTown(x, z) ? cell(x, z) : -1;
  }
  /** Direction of a neighbour, or −1. */
  dirOf(a: number, b: number): number {
    const dx = cellX(b) - cellX(a), dz = cellZ(b) - cellZ(a);
    return DIR.findIndex((d) => d[0] === dx && d[1] === dz);
  }
  homeAt(c: number): Home | null {
    return this.built[c] > 0 ? (this.byId.get(this.built[c]) as Home) : null;
  }
  placeAt(c: number): Place | null {
    return this.built[c] < 0 ? (this.byId.get(-this.built[c]) as Place) : null;
  }
  gateAt(c: number): Gate | null {
    return this.gates.find((g) => g.at === c) ?? null;
  }
  /** A road cell (not a home, a car park or a gate). */
  isRoad(c: number): boolean {
    return this.arms[c] !== 0 && !this.built[c] && !this.gateAt(c);
  }
  /** Cars only start or end here. */
  isEnd(c: number): boolean {
    return this.built[c] !== 0 || this.gateAt(c) !== null;
  }
  ringOf(c: number): Round | null {
    return this.rounds.find((r) => [0, 2, 4, 6].some((d) => this.to(r.at, d) === c)) ?? null;
  }
  /** Is the step a → b (neighbours) part of a roundabout? */
  onRing(a: number, b: number): boolean {
    return this.rounds.length > 0 && this.dirOf(a, b) % 2 === 1 && (this.arms[b] & (1 << (this.dirOf(a, b) ^ 4))) === 0;
  }
  /** Arms in or out of a cell. */
  allArms(c: number): number {
    let m = this.arms[c];
    for (let d = 0; d < 8; d++) {
      const n = this.to(c, d);
      if (n >= 0 && this.arms[n] & (1 << (d ^ 4))) m |= 1 << d;
    }
    return m;
  }
  /** Road pieces lying on the land now (a roundabout is one of its own). */
  private get laid(): number {
    let n = 0;
    for (let c = 0; c < this.arms.length; c++) if (this.isRoad(c) && !this.ringOf(c)) n++;
    return n;
  }

  private join(a: number, b: number): void {
    const d = this.dirOf(a, b);
    this.arms[a] |= 1 << d;
    this.arms[b] |= 1 << (d ^ 4);
  }
  private part(a: number, b: number): void {
    const d = this.dirOf(a, b);
    this.arms[a] &= ~(1 << d);
    this.arms[b] &= ~(1 << (d ^ 4));
  }
  /** After any change of the roads: what lost its road goes too, and the difference is paid. */
  private changed(): void {
    for (let c = 0; c < this.arms.length; c++) if (this.arms[c] && this.land[c] === Land.Water && this.armCount(c) < 2) this.dropBridge(c);
    for (const l of [...this.lights]) if (this.ways(l) < 3) this.lights.delete(l);
    const flies = this.flies.filter((f) => this.isRoad(f.a) && this.isRoad(f.b));
    if (flies.length < this.flies.length) this.flies = flies;
    this.shaded = new Set(this.flies.flatMap((f) => [...this.under(f).keys()]));
    if (this.districts) this.rejoin();
    this.there = this.count();
    const was = this.value;
    this.value = this.worth(this.there);
    if (!this.setup && this.value !== was) this.till?.take(this.value - was);
    this.roads++;
    this.traffic.roadsChanged();
    this.publish();
  }

  /** (Planned towns) A home that lost its street joins another next to it by itself. */
  private rejoin(): void {
    for (const h of this.homes) {
      if (this.arms[h.at]) continue;
      const road = this.streetBy(h.at);
      if (road >= 0) this.join(h.at, road);
    }
  }

  private armCount(c: number): number {
    let n = 0;
    for (let m = this.allArms(c); m; m >>= 1) n += m & 1;
    return n;
  }
  private dropBridge(c: number): void {
    const all = new Set([c]);
    for (const at of all)
      for (let d = 0; d < 8; d++) {
        const n = this.arms[at] & (1 << d) ? this.to(at, d) : -1;
        if (n >= 0 && this.land[n] === Land.Water) all.add(n);
      }
    for (const at of all) this.wipe(at);
  }
  /** Part a cell from everything. */
  private wipe(c: number): void {
    for (let d = 0; d < 8; d++) {
      const n = this.to(c, d);
      if (n >= 0) this.part(c, n);
    }
  }

  // ------------------------------------------------------------------ building roads

  /** Why no road can go from `a` to its neighbour `b`; null: it can (or is there). */
  linkProblem(a: number, b: number): string | null {
    const d = this.dirOf(a, b);
    if (d < 0) return 'Ide nem ér el';
    if (this.arms[a] & (1 << d)) return null;
    for (const c of [a, b]) {
      if (this.land[c] === Land.Square) return 'Itt a városháza áll';
      if (this.land[c] === Land.Water) return 'A folyón egyenesen kell áthúzni az utat';
      if (this.land[c] === Land.Island) return 'Ez a körforgalom helye';
      if (this.closed(c)) return 'Ez a városrész még nem nyílt meg';
      const green = this.greens.get(c);
      if (green !== undefined && d % 4 !== 2 - green) return 'A sugárút közepén csak keresztben mehet át út';
      const p = this.placeAt(c);
      if (p && p.at !== c) return `${KINDS[p.kind].label}: a parkolójánál csatlakozz`;
      const ring = this.ringOf(c);
      if (ring && this.dirOf(ring.at, c) !== (c === a ? d : d ^ 4)) return 'A körforgalomhoz egyenesen csatlakozz';
    }
    if (this.isEnd(a) && this.isEnd(b)) return 'Kell köztük egy út';
    const track = this.transit.roadProblem(a, d) ?? this.transit.roadProblem(b, d ^ 4);
    if (track) return track;
    if (d % 2) {
      const [g, h] = [this.to(a, (d + 1) % 8), this.to(a, (d + 7) % 8)];
      if (this.greens.has(g) || this.greens.has(h)) return 'A sugárút közepén csak keresztben mehet át út';
      // Two slanting roads may not cross between the cells.
      const p = cell(cellX(a) + DIR[d][0], cellZ(a)), q = cell(cellX(a), cellZ(a) + DIR[d][1]);
      const e = this.dirOf(p, q);
      if (this.arms[p] & (1 << e) || this.arms[q] & (1 << (e ^ 4))) return 'Itt már átmegy egy ferde út';
      if (this.transit.between(p, q)) return 'Itt ferdén megy át a sín';
    }
    return this.short({ road: this.fresh(a) + this.fresh(b) });
  }
  /** Is the step between two neighbours part of a bus lane (along an avenue's middle)? */
  busOnly(a: number, b: number): boolean {
    const axis = this.greens.size ? this.greens.get(a) : undefined;
    return axis !== undefined && this.greens.get(b) === axis && this.dirOf(a, b) % 4 === axis;
  }
  /** The whole middle of the avenue through a cell, end to end. */
  strip(c: number): number[] {
    const axis = this.greens.get(c), out = [c];
    if (axis === undefined) return [];
    for (const d of [axis, axis + 4]) for (let n = this.to(c, d); n >= 0 && this.greens.get(n) === axis; n = this.to(n, d)) if (d === axis) out.push(n);
      else out.unshift(n);
    return out;
  }
  hasLane(c: number): boolean {
    const s = this.strip(c);
    return s.some((n, i) => i > 0 && (this.arms[n] & (1 << this.dirOf(n, s[i - 1]))) !== 0);
  }
  /** Why there can't be a bus lane along the avenue there; null: it can, or there is one. */
  laneProblem(c: number): string | null {
    const s = this.strip(c);
    if (!this.mixed || s.length < 2) return 'Buszsáv csak egy sugárút közepére kerülhet';
    if (this.hasLane(c)) return null;
    if (s.some((n) => this.transit.taken(n))) return 'Itt már villamos jár';
    return this.short({ road: s.reduce((n, q) => n + this.fresh(q), 0) });
  }
  /** Lay a bus lane along the whole avenue, or give the trees their place back. */
  lane(c: number): boolean {
    if (this.laneProblem(c)) return false;
    const s = this.strip(c), had = this.hasLane(c);
    for (let i = 1; i < s.length; i++) if (had) this.part(s[i - 1], s[i]);
      else this.join(s[i - 1], s[i]);
    this.changed();
    return true;
  }

  /** The fine for pulling a home down. */
  razeFine(h: Home): number {
    return RAZE_FINE * h.level;
  }
  razeProblem(c: number): string | null {
    const h = this.homeAt(c);
    if (!this.mixed || !h) return 'Itt nincs ház';
    return this.till && this.till.has() < this.razeFine(h) ? `Nincs rá elég pénzed: $${this.razeFine(h).toLocaleString('hu-HU')} a büntetés` : null;
  }
  /** Pull a home down: a fine, and its people leave until another one is built for them. */
  raze(c: number): boolean {
    const h = this.homeAt(c);
    if (!h || this.razeProblem(c)) return false;
    this.till?.take(this.razeFine(h));
    this.away += h.level * PEOPLE_PER_HOME;
    this.traffic.homeGone(h);
    this.transit.homeGone(h);
    this.wishes = this.wishes.filter((w) => w.home !== h);
    this.homes = this.homes.filter((o) => o !== h);
    this.byId.delete(h.id);
    this.wipe(c);
    this.built[c] = 0;
    this.tell('🏚️', `Lebontottál egy házat: ${(h.level * PEOPLE_PER_HOME).toLocaleString('hu-HU')} ember elköltözött`, c);
    this.changed();
    return true;
  }

  /** Would a road here take a new piece? */
  private fresh(c: number): number {
    return this.arms[c] || this.isEnd(c) ? 0 : 1;
  }

  /** A road from `a` to its neighbour `b`. */
  link(a: number, b: number): boolean {
    if (this.linkProblem(a, b)) return false;
    if (this.arms[a] & (1 << this.dirOf(a, b))) return true;
    // A home has one way out: the last one drawn.
    for (const [h, o] of [[a, b], [b, a]])
      if (this.homeAt(h)) for (let d = 0; d < 8; d++) if (this.arms[h] & (1 << d) && this.to(h, d) !== o) this.part(h, this.to(h, d));
    this.join(a, b);
    this.changed();
    return true;
  }
  /** From the bank `a` over the water in direction `d`: the cells up to the other bank, or what is wrong. */
  crossing(a: number, d: number): number[] | string {
    const out: number[] = [];
    let c = a;
    for (;;) {
      c = this.to(c, d);
      if (c < 0) return 'Itt nincs túlpart';
      out.push(c);
      if (this.land[c] !== Land.Water) break;
      if (this.arms[c] || this.transit.taken(c)) return 'Itt már van egy híd';
      if (d % 2) {
        const p = this.to(this.to(c, d ^ 4), (d + 1) % 8), q = this.to(this.to(c, d ^ 4), (d + 7) % 8);
        if (p >= 0 && q >= 0 && this.arms[p] & (1 << this.dirOf(p, q))) return 'Itt már van egy híd';
      }
      if (out.length > 7) return 'Itt túl széles a folyó: keresztben húzd át';
    }
    if (this.closed(c) || this.closed(a)) return 'Ez a városrész még nem nyílt meg';
    if (this.greens.has(c) || this.greens.has(a)) return 'A híd ne a sugárút közepéről induljon';
    if (this.land[a] !== Land.Grass || this.isEnd(a)) return 'A híd útról induljon';
    if (this.land[c] !== Land.Grass || this.isEnd(c) || this.ringOf(c) || this.ringOf(a) || this.transit.taken(c) || this.transit.taken(a)) return 'A túloldalon nincs hely a hídfőnek';
    return this.short(this.bridgeOf(a, out)) ?? out;
  }
  /** What a bridge from the bank `a` over `way` takes. */
  bridgeOf(a: number, way: readonly number[]): Partial<Record<Good, number>> {
    return { bridge: 1, road: this.fresh(a) + this.fresh(way[way.length - 1]) + way.length - 1 };
  }
  /** Build the bridge; the cell it lands on, or null. */
  bridge(a: number, d: number): number | null {
    const way = this.crossing(a, d);
    if (typeof way === 'string') return null;
    const end = way[way.length - 1];
    let c = a;
    for (const n of way) {
      this.join(c, n);
      c = n;
    }
    this.changed();
    return end;
  }

  /** Take up what is on a cell (road, bridge, roundabout, a home's drive). */
  erase(c: number): boolean {
    if (this.closed(c)) return false;
    // (A bus lane goes as a whole, the street across it stays.)
    const round = this.rounds.find((r) => r.at === c) ?? this.ringOf(c);
    if (round) {
      for (const d of [0, 2, 4, 6]) this.wipe(this.to(round.at, d));
      for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) if (this.land[round.at + x + z * TW] === Land.Island) this.land[round.at + x + z * TW] = Land.Grass;
      this.rounds = this.rounds.filter((r) => r !== round);
    } else if (this.hasLane(c)) return this.lane(c);
    else if (!this.arms[c] && !this.transit.taken(c) && this.greens.delete(c)) {
      // (Only the strip.)
    } else if (!this.arms[c] || this.gateAt(c)) return false;
    else if (this.land[c] === Land.Water) this.dropBridge(c);
    else this.wipe(c);
    this.changed();
    return true;
  }

  lightProblem(c: number): string | null {
    if (this.lights.has(c)) return null;
    if (!this.isRoad(c) || this.land[c] === Land.Water || this.ringOf(c)) return 'Lámpa csak kereszteződésbe kerülhet';
    if (this.ways(c) < 3) return 'Itt nem találkozik három út';
    return this.short({ light: 1 });
  }
  /** Streets meeting at a cell (a home's drive isn't one). */
  ways(c: number): number {
    let n = this.flies.some((f) => f.a === c || f.b === c) ? 1 : 0;
    const m = this.allArms(c);
    for (let d = 0; d < 8; d++) if (m & (1 << d) && !this.homeAt(this.to(c, d))) n++;
    return n;
  }
  /** A street that runs straight through a cell (homes' drives don't count). */
  straight(c: number): boolean {
    const m = this.allArms(c), dirs = [0, 1, 2, 3, 4, 5, 6, 7].filter((d) => m & (1 << d) && !this.homeAt(this.to(c, d)));
    return dirs.length === 2 && (dirs[0] ^ 4) === dirs[1];
  }
  /** Put a light up, or take it down. */
  light(c: number): boolean {
    if (!this.lights.delete(c)) {
      if (this.lightProblem(c)) return false;
      this.lights.add(c);
    }
    this.changed();
    return true;
  }

  roundProblem(c: number): string | null {
    const x = cellX(c), z = cellZ(c);
    if (x < 1 || z < 1 || x > TW - 2 || z > TH - 2) return 'Túl közel van a térkép széle';
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const n = cell(x + i, z + j);
      if (this.land[n] !== Land.Grass || this.built[n] || this.gateAt(n) || this.ringOf(n) || this.greens.has(n) || this.transit.taken(n) || this.transit.busStops.has(n)) return 'Nem fér el: 3×3 szabad mező kell';
      if (i && j && this.arms[n]) return 'A sarkokban nem lehet út';
      if (this.flies.some((f) => f.a === n || f.b === n)) return 'Gyorsút vége van itt';
    }
    return this.short({ round: 1 });
  }
  round(c: number): boolean {
    if (this.roundProblem(c)) return false;
    this.wipe(c);
    this.lights.delete(c);
    const ring = [0, 6, 4, 2].map((d) => this.to(c, d)); // east, north, west, south: the way they drive
    for (const n of ring) {
      // Only the way straight out stays.
      const out = this.dirOf(c, n);
      for (let d = 0; d < 8; d++) if (d !== out && this.arms[n] & (1 << d)) this.part(n, this.to(n, d));
      this.lights.delete(n);
    }
    ring.forEach((n, i) => (this.arms[n] |= 1 << this.dirOf(n, ring[(i + 1) % 4])));
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if ((i && j) || (!i && !j)) this.land[c + i + j * TW] = Land.Island;
    this.rounds.push({ at: c });
    this.changed();
    return true;
  }

  /** The cells of an avenue whose middle runs from `a` to `b` (straight), side by side. */
  avenueCells(a: number, b: number): { axis: number; middle: number[]; sides: [number[], number[]] } {
    const dx = cellX(b) - cellX(a), dz = cellZ(b) - cellZ(a), axis = Math.abs(dx) >= Math.abs(dz) ? 0 : 2, n = axis ? dz : dx;
    const line = (off: number) => Array.from({ length: Math.abs(n) + 1 }, (_, i) => {
      const [x, z] = axis ? [cellX(a) + off, cellZ(a) + i * Math.sign(n)] : [cellX(a) + i * Math.sign(n), cellZ(a) + off];
      return inTown(x, z) ? cell(x, z) : -1;
    });
    return { axis, middle: line(0), sides: [line(-1), line(1)] };
  }
  /** Why there can't be one; null: it can. */
  avenueProblem(a: number, b: number): string | null {
    if (this.people < AVENUE_FROM) return `Sugárút: ${AVENUE_FROM.toLocaleString('hu-HU')} lakosnál nyílik meg`;
    const { axis, middle, sides } = this.avenueCells(a, b), across = (1 << (2 - axis)) | (1 << (6 - axis));
    if (middle.length < AVENUE_MIN) return `Húzd tovább: legalább ${AVENUE_MIN} mező hosszú`;
    for (const c of [...middle, ...sides[0], ...sides[1]]) {
      if (c < 0) return 'Nem fér el: 3 mező széles';
      if (this.closed(c)) return 'Ez a városrész még nem nyílt meg';
      if (this.land[c] === Land.Water) return 'A sugárút nem mehet át a folyón';
      if (this.land[c] !== Land.Grass || this.isEnd(c) || this.ringOf(c)) return 'Egy épület vagy körforgalom van útban';
    }
    for (const c of middle) {
      if ((this.greens.get(c) ?? axis) !== axis) return 'Két sugárút közepe nem keresztezheti egymást';
      if (this.allArms(c) & ~across) return 'A közepén egy út fut: csak keresztben mehet át rajta út';
      if (this.transit.entrances.has(c)) return 'Itt egy metrólejárat van';
    }
    for (const s of sides) for (let i = 1; i < s.length; i++) if (this.greens.has(s[i])) return 'Itt már egy másik sugárút van';
    const links = this.avenueLinks(middle, sides);
    for (const [p, q] of links) {
      const track = this.transit.roadProblem(p, this.dirOf(p, q)) ?? this.transit.roadProblem(q, this.dirOf(q, p));
      if (track && !(this.arms[p] & (1 << this.dirOf(p, q)))) return track;
    }
    const roads = new Set(links.flat());
    return this.short({ road: [...roads].reduce((n, c) => n + this.fresh(c), 0), avenue: middle.filter((c) => !this.greens.has(c)).length });
  }
  /** Its roads: one on each side, joined at both ends. */
  private avenueLinks(middle: readonly number[], sides: readonly [number[], number[]]): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    for (const s of sides) for (let i = 1; i < s.length; i++) out.push([s[i - 1], s[i]]);
    for (const i of [0, middle.length - 1]) out.push([sides[0][i], middle[i]], [middle[i], sides[1][i]]);
    return out;
  }
  /** What it costs ($). */
  avenueCost(a: number, b: number): number {
    const { middle, sides } = this.avenueCells(a, b), roads = new Set(this.avenueLinks(middle, sides).flat());
    return this.costOf({ road: [...roads].reduce((n, c) => n + (c < 0 ? 1 : this.fresh(c)), 0), avenue: middle.filter((c) => !this.greens.has(c)).length });
  }
  avenue(a: number, b: number): boolean {
    if (this.avenueProblem(a, b)) return false;
    const { axis, middle, sides } = this.avenueCells(a, b);
    for (const c of middle) this.greens.set(c, axis);
    for (const [p, q] of this.avenueLinks(middle, sides)) this.join(p, q);
    this.changed();
    return true;
  }

  flyProblem(a: number, b?: number): string | null {
    for (const c of b === undefined ? [a] : [a, b]) {
      if (!this.isRoad(c) || this.land[c] === Land.Water || this.ringOf(c) || this.transit.crossing(c) || this.transit.busStops.has(c)) return 'A gyorsút útmezőről útmezőre vezet';
      if (this.flies.some((f) => f.a === c || f.b === c)) return 'Itt már van egy gyorsút vége';
    }
    const poor = this.short({ fly: 1 });
    if (poor || b === undefined) return poor;
    const far = Math.hypot(cellX(a) - cellX(b), cellZ(a) - cellZ(b));
    if (far < 4) return 'Túl rövid: legalább 4 mező legyen';
    if (far > 20) return 'Túl hosszú: legfeljebb 20 mező lehet';
    if (this.ramp(a, b) < 0 || this.ramp(b, a) < 0) return 'Nincs hely a felhajtónak: túl sok út találkozik itt';
    for (const [c, h] of this.under({ a, b, da: this.ramp(a, b), db: this.ramp(b, a) })) {
      if (this.land[c] === Land.Square || this.placeAt(c)) return 'Egy magas épület van útban: kerüld ki';
      if (this.transit.taken(c) && h < 0.6) return 'A felhajtó a sínbe ütközne';
      if (this.homeAt(c) && h < 1.4) return 'Egy ház van útban a felhajtónál';
      if (this.arms[c] && h < 0.35 && c !== a && c !== b) return 'A felhajtó egy útba ütközne';
    }
    return null;
  }
  /** Cells below a fast road, with how high it runs there at least. */
  private under(f: Omit<Fly, 'len'>): Map<number, number> {
    const out = new Map<number, number>(), end = (c: number, d: number) => [cellX(c) + DIR[d][0] / 2, cellZ(c) + DIR[d][1] / 2];
    const [x0, z0] = end(f.a, f.da), [x1, z1] = end(f.b, f.db), len = Math.hypot(x1 - x0, z1 - z0) || 1, n = Math.ceil(len * 5);
    for (let i = 0; i <= n; i++)
      for (const e of [-0.4, 0, 0.4]) {
        const x = Math.round(x0 + ((x1 - x0) * i) / n - ((z1 - z0) / len) * e), z = Math.round(z0 + ((z1 - z0) * i) / n + ((x1 - x0) / len) * e);
        if (!inTown(x, z)) continue;
        const c = cell(x, z);
        out.set(c, Math.min(out.get(c) ?? 9, flyHeight(i / n, len)));
      }
    return out;
  }
  /** The free direction at `a` nearest to that of `b`, or −1. */
  private ramp(a: number, b: number): number {
    const t = Math.atan2(cellZ(b) - cellZ(a), cellX(b) - cellX(a)), m = this.allArms(a);
    const near = Math.round(t / (Math.PI / 4)), side = t / (Math.PI / 4) >= near ? 1 : -1;
    for (const k of [0, side, -side]) {
      const d = (near + k + 16) % 8;
      if (!(m & (1 << d))) return d;
    }
    return -1;
  }
  fly(a: number, b: number): boolean {
    if (this.flyProblem(a, b)) return false;
    this.flies = [...this.flies, { a, b, da: this.ramp(a, b), db: this.ramp(b, a), len: 0 }];
    this.changed();
    return true;
  }

  // ------------------------------------------------------------------ what it costs

  private count(): Record<Good, number> {
    const seen = new Set<number>();
    let bridge = 0;
    for (let c = 0; c < this.arms.length; c++) {
      if (!this.arms[c] || this.land[c] !== Land.Water || seen.has(c)) continue;
      bridge++;
      const open = [c];
      while (open.length) {
        const at = open.pop()!;
        seen.add(at);
        for (let d = 0; d < 8; d++) {
          const n = this.arms[at] & (1 << d) ? this.to(at, d) : -1;
          if (n >= 0 && this.land[n] === Land.Water && !seen.has(n)) open.push(n);
        }
      }
    }
    return { road: this.laid, bridge, avenue: this.greens.size, light: this.lights.size, round: this.rounds.length, fly: this.flies.length };
  }
  private worth(n: Readonly<Record<Good, number>>): number {
    return GOOD_KINDS.reduce((a, g) => a + Math.max(0, n[g] - this.given[g]) * GOODS[g].price, 0);
  }
  /** What building so many more costs. */
  costOf(more: Partial<Record<Good, number>>): number {
    const then = { ...this.there };
    for (const g of GOOD_KINDS) then[g] += more[g] ?? 0;
    return this.worth(then) - this.value;
  }
  /** Why they can't be paid for; null: they can. */
  private short(more: Partial<Record<Good, number>>): string | null {
    const cost = this.till ? this.costOf(more) : 0;
    return cost > 0 && this.till!.has() < cost ? `Nincs rá elég pénzed: $${cost.toLocaleString('hu-HU')} kell` : null;
  }
  /** The next so many cost nothing (free streets were taken up). */
  freeLeft(g: Good): number {
    return Math.max(0, this.given[g] - this.there[g]);
  }
  /** Upkeep a month. */
  upkeep(): number {
    return this.founded ? GOOD_KINDS.reduce((a, g) => a + this.there[g] * GOODS[g].keep, 0) : 0;
  }
  /** Money to be paid back since the last call. */
  takeBack(): number {
    const n = this.back;
    this.back = 0;
    return n;
  }

  // ------------------------------------------------------------------ what turns up

  private addHome(at: number, kind: PlaceKind | null, level = 1): Home {
    const h: Home = { id: this.nextId++, at, kind, level, cars: carsOf(level), look: Math.floor(this.random() * 1000), born: this.day };
    this.homes.push(h);
    this.byId.set(h.id, h);
    this.built[at] = h.id;
    return h;
  }
  private addPlace(kind: PlaceKind, x: number, z: number, rot: Place['rot']): Place {
    const cells = placeCells(x, z, rot);
    const p: Place = { id: this.nextId++, kind, size: 1, x, z, rot, at: cells[5], pins: 0, coming: 0, riding: 0, heat: 0, shut: null, stock: SHELF, due: 0, born: this.day, next: this.random(), parked: [] };
    this.places.push(p);
    this.byId.set(p.id, p);
    for (const c of cells) this.built[c] = -p.id;
    return p;
  }

  /** The street next to a cell that a home there would join; −1: none. Rather not at a crossing. */
  private streetBy(c: number): number {
    let best = -1, least = 9;
    for (const d of [0, 2, 4, 6]) {
      const n = this.to(c, d);
      if (n < 0 || !this.isRoad(n) || this.land[n] !== Land.Grass || this.greens.has(n) || this.linkProblem(c, n)) continue;
      const ways = this.ways(n);
      // (The end of a street can still go on.)
      if (ways === 1 && this.allArms(n) & (1 << d) && !this.homeAt(c)) continue;
      if (ways < least) [best, least] = [n, ways];
    }
    return best;
  }
  /** Cells along the streets where homes can go up: joined to the town (or `anyway`), in the open districts (or in one of them). */
  plots(zone = 0, anyway = false): number[] {
    const hub = this.places.find((p) => !p.site);
    if (!this.districts || !hub) return [];
    const { dist } = this.traffic.field(hub.at), out: number[] = [];
    for (let c = 0; c < TW * TH; c++) {
      if (!this.zone[c] || this.zone[c] > this.districts || (zone && this.zone[c] !== zone) || !this.free(c)) continue;
      const x = cellX(c), z = cellZ(c), road = x > 0 && z > 0 && x < TW - 1 && z < TH - 1 ? this.streetBy(c) : -1;
      if (road < 0 || (!anyway && dist[road] === Infinity)) continue;
      // (Straight on from the end of a street: left free, so that it can be made longer.)
      const on = this.to(road, this.dirOf(c, road));
      if (this.ways(road) === 1 && on >= 0 && this.arms[road] & (1 << this.dirOf(road, on))) continue;
      out.push(c);
    }
    return out;
  }
  private planned: { at: number; plan: TownPlan } | null = null;
  /** During the holiday of a planned town: what must be there before life can begin. Null: nothing to plan. */
  plan(): TownPlan | null {
    if (!this.districts || !this.resting) return null;
    if (this.planned?.at === this.version) return this.planned.plan;
    const hub = this.places.find((p) => !p.site);
    const dist = hub && this.traffic.field(hub.at).dist;
    // (A mixed town's first buildings stand there already: they want their streets, too.)
    const first = this.mixed && this.districts === 1;
    const sites = this.places.filter((p) => p.site || first).map((place) => ({ place, joined: !!dist && dist[place.at] < Infinity && this.arms[place.at] !== 0 }));
    const gate = first ? this.gates.some((g) => !!dist && dist[g.at] < Infinity) : null;
    const plots = this.plots(this.districts).length, need = this.newHomes;
    const plan = { plots, need, sites, gate, ok: plots >= need && gate !== false && sites.every((s) => s.joined) };
    this.planned = { at: this.version, plan };
    return plan;
  }
  /** Homes still to be built for this level's people. */
  private get newHomes(): number {
    return Math.ceil(this.missing * this.outward);
  }

  /** The share of them that goes to the newest district. */
  private get outward(): number {
    return NEW_HOMES[this.districts] * (this.natureOf(this.districts)?.homes ?? 1);
  }

  /** Nothing turns up below a fast road. */
  private shaded = new Set<number>();
  /** Cells from which a road can still be led into the town. */
  private open(): Uint8Array {
    const seen = new Uint8Array(TW * TH), todo = [cell(HALL[0], HALL[1] + 3)];
    seen[todo[0]] = 1;
    while (todo.length) {
      const c = todo.pop()!;
      for (const d of [0, 2, 4, 6]) {
        const n = this.to(c, d);
        if (n < 0 || seen[n] || this.built[n] || this.land[n] === Land.Square) continue;
        seen[n] = 1;
        todo.push(n);
      }
    }
    return seen;
  }
  private free(c: number): boolean {
    return c >= 0 && !this.built[c] && !this.arms[c] && this.land[c] === Land.Grass && !this.shaded.has(c) && !this.gateAt(c) && !this.greens.has(c) && !this.transit.taken(c);
  }
  /** Room left round a building: some way out, and nobody walled in. */
  private breathes(cells: readonly number[]): boolean {
    const old = cells.map((c) => this.built[c]);
    cells.forEach((c) => (this.built[c] = 999999));
    const open = this.open();
    cells.forEach((c, i) => (this.built[c] = old[i]));
    const out = (c: number) => [0, 2, 4, 6].filter((d) => {
      const n = this.to(c, d);
      return n >= 0 && open[n] && this.land[n] === Land.Grass && !cells.includes(n);
    }).length;
    return this.homes.every((h) => this.arms[h.at] || out(h.at) > 0) && this.places.every((p) => this.arms[p.at] || out(p.at) > 0) && out(cells[cells.length - 1]) > (cells.length === 1 ? 1 : 0);
  }
  /** How far from the town hall things turn up now. */
  private get reach(): number {
    return 9 + this.people / 700;
  }
  private pickCell(): [number, number] {
    const r = this.reach * Math.sqrt(this.random()), a = this.random() * Math.PI * 2;
    return [Math.round(HALL[0] + 1 + Math.cos(a) * r * 1.35), Math.round(HALL[1] + 1 + Math.sin(a) * r)];
  }
  private tryHome(kind: PlaceKind): boolean {
    let best: { at: number; score: number } | null = null;
    for (let i = 0; i < 40; i++) {
      const [x, z] = this.pickCell();
      if (x < 1 || z < 1 || x > TW - 2 || z > TH - 2 || !this.free(cell(x, z))) continue;
      const near = (of: PlaceKind | null) => this.homes.reduce((a, h) => (of && h.kind !== of ? a : Math.min(a, Math.max(Math.abs(cellX(h.at) - x), Math.abs(cellZ(h.at) - z)))), 99);
      const place = this.places.reduce((a, p) => Math.min(a, Math.hypot(cellX(p.at) - x, cellZ(p.at) - z) + (p.kind === kind ? 0 : 2)), 99);
      // Rather by its own kind, not on the doorstep of the place.
      const own = near(kind), any = near(null);
      const score = -Math.abs(own - 2) * 0.35 - (any < 2 && own >= 2 ? 1.2 : 0) - (place < 4 ? 3 : 0) + this.random() * 2.2;
      if (!best || score > best.score) if (this.breathes([cell(x, z)])) best = { at: cell(x, z), score };
    }
    if (!best) return false;
    this.addHome(best.at, kind);
    return true;
  }
  /** A strip of free land all round a big building (roads may run there). */
  private roomFor(x: number, z: number, w: number, d: number): boolean {
    for (let a = x - 1; a <= x + w; a++) for (let b = z - 1; b <= z + d; b++) if (!inTown(a, b) || this.built[cell(a, b)] || this.land[cell(a, b)] === Land.Square) return false;
    return true;
  }
  private tryPlace(kind: PlaceKind): boolean {
    let best: { x: number; z: number; rot: Place['rot']; score: number } | null = null;
    for (let i = 0; i < 60; i++) {
      const [x, z] = this.pickCell(), rot = Math.floor(this.random() * 4) as Place['rot'];
      const [w, d] = rot % 2 ? [2, 3] : [3, 2];
      if (x < 2 || z < 2 || x + w > TW - 2 || z + d > TH - 2) continue;
      const cells = placeCells(x, z, rot);
      if (!cells.every((c) => this.free(c))) continue;
      if (!this.roomFor(x, z, w, d)) continue;
      const far = (list: readonly number[]) => list.reduce((a, c) => Math.min(a, Math.hypot(cellX(c) - x, cellZ(c) - z)), 99);
      const other = far(this.places.map((p) => p.at)), own = far(this.homes.filter((h) => h.kind === kind).map((h) => h.at));
      const score = Math.min(other, 9) * 0.4 + (own < 5 ? -2 : own > 14 && own < 99 ? -1.5 : 0) + this.random() * 1.5;
      if (other > 5 && (!best || score > best.score) && this.breathes(cells)) best = { x, z, rot, score };
    }
    if (!best) return false;
    const p = this.addPlace(kind, best.x, best.z, best.rot);
    this.tell(KINDS[kind].icon, `Új épület: ${KINDS[kind].label.toLowerCase()} · a ${KINDS[kind].roof} tetejű házakból járnak ide`, p.at);
    return true;
  }

  private levels = (kind?: PlaceKind) => this.homes.reduce((a, h) => a + (!kind || h.kind === kind ? h.level : 0), 0);
  private sizes = (kind?: PlaceKind) => this.places.reduce((a, p) => a + (!kind || p.kind === kind ? p.size : 0), 0);
  /** Homes still to come for the people there are. */
  private get missing(): number {
    return Math.max(0, Math.floor((this.people - this.away) / PEOPLE_PER_HOME) + FIRST_HOMES - this.levels());
  }

  /** (Planned towns) The next people move in: along the streets, or into an old home that gets another floor. */
  private build(): void {
    if (this.missing <= 0) return;
    const kinds = PLACE_KINDS.filter((k) => this.places.some((p) => p.kind === k));
    const load = (k: PlaceKind) => this.levels(k) / Math.max(1, this.sizes(k) * HOMES_PER_PLACE);
    if (this.levels() > this.sizes() * HOMES_PER_PLACE) {
      const p = this.places.filter((q) => q.size < PLACE_SIZES).sort((a, b) => (this.mixed ? this.asks(b) / b.size - this.asks(a) / a.size : load(b.kind) - load(a.kind) || a.size - b.size))[0];
      if (p) {
        p.size++;
        this.tell(KINDS[p.kind].icon, `Nagyobb lett: ${KINDS[p.kind].label.toLowerCase()} · többen járnak ide`, p.at);
      }
    }
    const kind = this.mixed ? null : [...kinds].sort((a, b) => load(a) - load(b) + (this.random() - 0.5) * 0.3)[0];
    let old = this.homes.filter((h) => h.level < HOME_LEVELS && this.arms[h.at] && this.day - h.born > 60);
    const low = this.mixed ? old.filter((h) => h.level < this.natureOf(this.zone[h.at])!.floors) : old, fresh = this.plots(this.districts), plots = fresh.length ? fresh : this.plots();
    // (Taller than its district is used to only when there is no other way.)
    if (low.length || plots.length) old = low;
    if (plots.length && (!old.length || this.random() < this.outward)) {
      // (Not all in a row, and not on a big place's doorstep: the best of a few.)
      let best = -1, most = -Infinity;
      for (let i = 0; i < 5; i++) {
        const c = plots[Math.floor(this.random() * plots.length)], far = this.places.reduce((a, p) => Math.min(a, Math.hypot(cellX(p.at) - cellX(c), cellZ(p.at) - cellZ(c))), 99);
        const score = this.random() - (far < 3 ? 1 : 0) - (this.ways(this.streetBy(c)) > 2 ? 0.8 : 0);
        if (score > most) [best, most] = [c, score];
      }
      const road = this.streetBy(best);
      this.addHome(best, kind);
      this.join(best, road);
      this.changed();
    } else if (old.length) this.raise(old[Math.floor(this.random() * old.length)]);
  }

  /** One thing turns up, or grows. */
  private spawn(): void {
    const kinds = PLACE_KINDS.filter((k) => KINDS[k].from <= this.people);
    // A new kind of place first, together with its first homes.
    const fresh = kinds.find((k) => !this.places.some((p) => p.kind === k));
    if (fresh) {
      if (this.tryPlace(fresh)) for (let i = 0; i < 2; i++) this.tryHome(fresh);
      return;
    }
    if (this.missing <= 0) return;
    // The kind with the most work for its homes; a new place when the homes have outgrown them.
    const load = (k: PlaceKind) => this.levels(k) / Math.max(1, this.sizes(k) * HOMES_PER_PLACE);
    if (this.levels() > this.sizes() * HOMES_PER_PLACE) {
      const k = [...kinds].sort((a, b) => load(b) - load(a))[0];
      const small = this.places.filter((p) => p.kind === k && p.size < PLACE_SIZES && this.day - p.born > 90);
      if (small.length && this.random() < 0.45) {
        const p = small[Math.floor(this.random() * small.length)];
        p.size++;
        this.tell(KINDS[k].icon, `Nagyobb lett: ${KINDS[k].label.toLowerCase()} · többen járnak ide`, p.at);
      } else if (!this.tryPlace(k) && small.length) small[0].size++;
    }
    const k = [...kinds].sort((a, b) => load(a) - load(b) + (this.random() - 0.5) * 0.3)[0];
    const old = this.homes.filter((h) => h.kind === k && h.level < HOME_LEVELS && this.arms[h.at] && this.day - h.born > 60);
    // The more homes, the more of them are built up rather than out.
    if (old.length && this.random() < Math.min(0.7, 0.12 + this.homes.length / 130)) this.raise(old[Math.floor(this.random() * old.length)]);
    else if (!this.tryHome(k) && old.length) this.raise(old[0]);
  }
  private raise(h: Home): void {
    h.level++;
    h.cars++;
    h.born = this.day;
  }

  // ------------------------------------------------------------------ time

  /** From outside: how many people, how well the city is supplied with goods, on which sides it has stops. */
  setOutside(people: number, supply: number): void {
    this.people = people;
    this.supply = supply;
  }
  setGates(sides: readonly Side4[]): void {
    const have = this.gates.map((g) => g.side);
    // (A gate stays, once it is there: its road would lead nowhere.)
    const more = sides.filter((s) => !have.includes(s) && !this.arms[cell(...GATE_AT[s])] && !this.built[cell(...GATE_AT[s])]);
    if (!more.length) return;
    for (const side of more) this.gates.push({ side, at: cell(...GATE_AT[side]), vans: this.fleet });
    this.changed();
  }
  /** A calendar month began (its index). */
  month(m: number): void {
    if (!this.founded) return;
    if (this.monthNow !== null && m !== this.monthNow) this.transit.month();
    this.monthNow = m;
  }

  /**
   * Who goes where over this cell: from a home the way to the nearest place of its colour; to a place the ways of
   * all homes that go there. Null: neither stands here.
   */
  waysOver(c: number): WaysOver | null {
    const home = this.homeAt(c), place = home ? null : this.placeAt(c);
    if (this.mixed && (home || place)) return this.mixedWays(home, place);
    if (home) {
      const near = this.places.filter((p) => p.kind === home.kind).map((p) => ({ p, d: this.traffic.field(p.at).dist[home.at] })).sort((a, b) => a.d - b.d)[0];
      const way = near && this.traffic.cells(home.at, near.p.at);
      return { kind: home.kind, home: true, ways: way ? [way] : [], cut: way ? 0 : 1 };
    }
    if (!place) return null;
    const ways = this.homes.filter((h) => h.kind === place.kind).map((h) => this.traffic.cells(h.at, place.at));
    const there = ways.filter((w): w is number[] => w !== null);
    return { kind: place.kind, home: false, ways: there, cut: ways.length - there.length };
  }

  private mixedWays(home: Home | null, place: Place | null): WaysOver {
    this.ask();
    const some = (list: readonly Going[]): Going[] => {
      let left = list.reduce((a, g) => a + g.n, 0) * SHOWN;
      return [...list].sort((a, b) => b.n - a.n).filter((g) => (left > 0 ? ((left -= g.n), true) : false));
    };
    if (place) {
      const from = some(this.going.get(place.id) ?? []).map((g) => this.traffic.cells(g.home.at, place.at)).filter((w): w is number[] => w !== null);
      return { kind: place.kind, home: false, ways: from, cut: place.site ? 0 : this.homes.length - (this.going.get(place.id)?.length ?? 0) };
    }
    const all = this.wantsOf(cellX(home!.at), cellZ(home!.at), this.places.filter((p) => !p.site)), share = new Map<PlaceKind, number>();
    for (const [p, n] of all) share.set(p.kind, (share.get(p.kind) ?? 0) + n);
    const mine = all.filter(([, n]) => n > 0.06).map(([p]) => this.traffic.cells(p.at, home!.at));
    const ways = mine.filter((w): w is number[] => w !== null);
    return { kind: null, home: true, ways, cut: mine.length - ways.length, to: [...share].map(([kind, n]) => ({ kind, share: n })).sort((a, b) => b.share - a.share) };
  }
  private wantsOf(x: number, z: number, places: readonly Place[]): Array<[Place, number]> {
    const w = wants(x, z, places.map((p) => ({ kind: p.kind, size: p.size, at: [cellX(p.at), cellZ(p.at)] })));
    return places.map((p, i) => [p, w[i]]);
  }
  /** Do the people of a home go to this place? */
  goes(h: Home, p: Place): boolean {
    return this.mixed || h.kind === p.kind;
  }
  /** The homes most of a place's visitors come from (all of its colour). */
  visitors(p: Place): Home[] {
    if (!this.mixed) return this.homes.filter((h) => h.kind === p.kind);
    this.ask();
    const all = this.going.get(p.id) ?? [], most = all.reduce((a, g) => Math.max(a, g.n), 0);
    return all.length ? all.filter((g) => g.n > most * 0.25).map((g) => g.home) : this.homes;
  }

  /** Who got from district to district lately (a × 8 + b, a ≤ b): by car, with a line; fading. */
  private readonly pairs = new Map<number, { car: number; line: number }>();
  private came(h: Home, p: Place, how: 'car' | 'line'): void {
    if (!this.mixed) return;
    const a = this.zone[h.at], b = this.zone[p.at], key = Math.min(a, b) * 8 + Math.max(a, b), had = this.pairs.get(key) ?? { car: 0, line: 0 };
    had[how]++;
    this.pairs.set(key, had);
  }
  /** A mixed town: how many want to get between its districts, most first. While a new one is planned, as it will be with its people in it. */
  demand(): Demand[] {
    if (!this.mixed) return [];
    const from = this.homes.map((h) => ({ x: cellX(h.at), z: cellZ(h.at), zone: this.zone[h.at], n: h.level })), out = new Map<number, number>();
    if (this.resting && this.missing > 0) {
      const [x, z] = this.middleOf(this.districts);
      from.push({ x, z, zone: this.districts, n: this.missing * Math.min(1, this.outward) });
    }
    const places = this.places.filter((p) => !p.site || this.resting);
    for (const f of from) for (const [p, w] of this.wantsOf(f.x, f.z, places)) {
      const b = this.zone[p.at], key = Math.min(f.zone, b) * 8 + Math.max(f.zone, b);
      out.set(key, (out.get(key) ?? 0) + f.n * w * this.each * 30);
    }
    return [...out].map(([key, n]) => {
      const had = this.pairs.get(key), all = (had?.car ?? 0) + (had?.line ?? 0);
      return { a: Math.floor(key / 8), b: key % 8, n, byCar: all < 3 ? null : had!.car / all };
    }).sort((p, q) => q.n - p.n);
  }
  /** Where most of what a district has stands (cells). */
  middleOf(zone: number): [number, number] {
    let x = 0, z = 0, n = 0;
    const add = (c: number, k: number) => {
      x += cellX(c) * k;
      z += cellZ(c) * k;
      n += k;
    };
    for (const p of this.places) if (this.zone[p.at] === zone) add(p.at, 2 * p.size);
    for (const h of this.homes) if (this.zone[h.at] === zone) add(h.at, h.level);
    if (!n) this.zone.forEach((k, c) => k === zone && add(c, 1));
    return n ? [x / n, z / n] : [HALL[0], HALL[1]];
  }

  /** What the visits earned since the last time. */
  takePay(): number {
    const n = this.owed;
    this.owed = 0;
    return n;
  }

  /** Everybody goes home for the holiday; who waited somewhere gives up. */
  rest(): void {
    if (!this.founded || this.resting) return;
    this.resting = true;
    this.traffic.allHome();
    this.wishes = [];
    for (const p of this.places) {
      p.pins = p.heat = 0;
      p.shut = null;
    }
    this.publish();
  }
  /** Life begins again, a little more every day. */
  wake(): void {
    if (!this.resting) return;
    this.resting = false;
    for (const p of this.places)
      if (p.site) {
        p.site = false;
        p.born = this.day;
      }
    this.woke = this.day;
    this.publish();
  }

  /** `dt` game seconds (= days). */
  tick(dt: number): void {
    if (!this.founded || dt <= 0) return;
    this.traffic.mark();
    this.transit.mark();
    for (let left = dt; left > 1e-6; left -= 0.1) {
      const s = Math.min(0.1, left);
      this.day += s;
      if (this.day - this.lastSpawn >= (this.districts ? BUILD_GAP : this.resting ? PARTY_GAP : SPAWN_GAP)) {
        this.lastSpawn = this.day;
        if (!this.districts) this.spawn();
        else if (!this.resting) this.build();
      }
      // (Who lost their home: slowly there is another one for them.)
      if (this.away > 0 && !this.resting) this.away = Math.max(0, this.away - (PEOPLE_PER_HOME / BACK_DAYS) * s);
      if (this.resting) continue;
      this.live(s);
      this.traffic.step(s);
      this.transit.tick(s);
    }
    if (this.day - this.told > 0.25) {
      this.told = this.day;
      this.publish();
    }
  }

  /** Visits a day each place (by id) is asked for by the homes that have a way to it, and those of homes without one. */
  private readonly asked = new Map<number, number>();
  private lost = 0;
  private askedAt = -Infinity;
  private askedRoads = -1;
  /** (Mixed) Who goes to each place, and how often (visits a day). */
  private readonly going = new Map<number, Going[]>();
  /** Visits a day somebody wants to make per floor of a home. */
  private get each(): number {
    // (Mixed: they go twice as far on average, so they go less often.)
    if (this.mixed) return MIXED_VISITS;
    return VISITS * (this.districts ? PLANNED_VISITS : 1) * (1 + Math.max(0, this.people - USUAL) / BUSIER);
  }
  /**
   * Every home sends its people to the places of its colour, more to a bigger one; no more than its cars can bring.
   * A home without a way there still wants to go: those people never arrive (`lost`).
   */
  private ask(): void {
    if (this.day - this.askedAt < 4 && this.askedRoads === this.roads) return;
    this.askedAt = this.day;
    this.askedRoads = this.roads;
    this.asked.clear();
    this.lost = 0;
    if (this.mixed) return this.askMixed();
    const { each } = this;
    for (const p of this.places) {
      const share = pull(p.size) / this.places.reduce((n, o) => n + (o.kind === p.kind ? pull(o.size) : 0), 0), { dist } = this.traffic.field(p.at);
      let n = 0;
      for (const h of this.homes) {
        if (h.kind !== p.kind) continue;
        const far = Math.hypot(cellX(h.at) - cellX(p.at), cellZ(h.at) - cellZ(p.at));
        const cars = (carsOf(h.level) * CAR_SHARE) / (TRIP_FIXED + TRIP_CELL * Math.min(dist[h.at], far * ROUNDABOUT_WAY));
        const go = share * Math.min(h.level * each, cars);
        if (dist[h.at] < Infinity || this.transit.route(h, p)) n += go;
        // (There is time to join what is new.)
        else if (this.day - Math.max(h.born, p.born) >= QUIET) this.lost += go;
      }
      this.asked.set(p.id, n);
    }
  }
  /** The same without colours: from every home to every kind of place, rather to a near one. */
  private askMixed(): void {
    this.going.clear();
    const places = this.places.filter((p) => !p.site), { each } = this;
    for (const p of places) this.going.set(p.id, []);
    for (const h of this.homes) {
      const to = this.wantsOf(cellX(h.at), cellZ(h.at), places).map(([p, w]) => ({ p, w, dist: this.traffic.field(p.at).dist[h.at] }));
      // (What its cars could do, if everybody drove on good roads.)
      const days = to.reduce((a, { p, w, dist }) => a + w * (TRIP_FIXED + TRIP_CELL * Math.min(dist, Math.hypot(cellX(h.at) - cellX(p.at), cellZ(h.at) - cellZ(p.at)) * ROUNDABOUT_WAY)), 0);
      const all = Math.min(h.level * each, (carsOf(h.level) * CAR_SHARE) / days);
      for (const { p, w, dist } of to) {
        if (dist < Infinity || this.transit.route(h, p)) this.going.get(p.id)!.push({ home: h, n: all * w });
        else if (this.day - Math.max(h.born, p.born) >= QUIET) this.lost += all * w;
      }
    }
    for (const [id, list] of this.going) this.asked.set(id, list.reduce((a, g) => a + g.n, 0));
  }
  /** Somebody who wants to go to a place now: from which home, what kind of a person. */
  private somebody(p: Place): Wish | null {
    this.ask();
    const list = this.going.get(p.id) ?? [];
    let k = this.random() * (this.asked.get(p.id) ?? 0);
    const g = list.find((o) => (k -= o.n) <= 0) ?? list[list.length - 1];
    if (!g) return null;
    const { who } = this.natureOf(this.zone[g.home.at])!;
    let n = this.random() * 100;
    return { home: g.home, place: p, who: WHO_KINDS.find((w) => (n -= who[w]) <= 0) ?? 'easy' };
  }
  /** (traffic) Those waiting for a car to a place: just as many as nobody is on the way for. */
  waitingFor(p: Place): Wish[] {
    const need = Math.max(0, p.pins - p.coming - p.riding), mine = this.wishes.filter((w) => w.place === p);
    for (const w of mine.splice(need)) this.wishes.splice(this.wishes.indexOf(w), 1);
    while (mine.length < need) {
      const w = this.somebody(p);
      if (!w) break;
      mine.push(w);
      this.wishes.push(w);
    }
    return mine;
  }

  /** Visits a day a place is asked for. */
  asks(p: Place): number {
    this.ask();
    return this.asked.get(p.id) ?? 0;
  }

  /** Vans of a gate: more as the town grows. */
  fleet = VANS;
  private live(dt: number): void {
    const fleet = VANS + Math.max(0, Math.floor((this.people - USUAL) / 1500));
    if (fleet > this.fleet) {
      for (const g of this.gates) g.vans += fleet - this.fleet;
      this.fleet = fleet;
    }
    const awake = Math.min(1, (this.day - this.woke) / WAKING);
    let need = 0;
    this.ask();
    this.made += this.lost * awake * dt;
    for (const p of this.places) {
      const rate = this.asks(p) * awake;
      if (p.kind === 'market') need += rate;
      if (p.shut !== null) {
        this.made += rate * dt;
        if (this.day >= p.shut) {
          p.shut = null;
          p.heat = 0;
          this.tell('🔓', `Újra nyitva: ${KINDS[p.kind].label.toLowerCase()}`, p.at);
        }
        continue;
      }
      if (this.day - p.born < QUIET) continue;
      // (Nobody goes to an empty market.)
      if (p.kind !== 'market' || p.stock > 0) {
        p.next += rate * dt;
        if (p.next >= 1) {
          p.next -= 1;
          p.pins++;
          this.made++;
          this.ride(p);
        }
      }
      // (Waiting for goods is not the roads' fault: nobody closes for that.)
      // (Who can't get there by car thinks again.)
      else if (Math.floor(this.day / 3) !== Math.floor((this.day - dt) / 3) && p.pins > p.coming + p.riding) this.rideAgain(p);
      // (Who is on the way isn't waiting in vain, unless the car stands in a jam.)
      if (p.pins - p.riding - (p.coming - this.traffic.late(p)) > patience(p.size) && (p.kind !== 'market' || p.stock > 0)) p.heat += dt / HEAT_UP;
      else p.heat = Math.max(0, p.heat - dt / COOL_DOWN);
      if (p.heat >= 1) {
        p.shut = this.day + SHUT;
        p.pins = 0;
        this.tell('🔒', `Bezárt: ${KINDS[p.kind].label.toLowerCase()} · túl sokan vártak hiába`, p.at);
      }
    }
    const fade = Math.exp(-dt / FLOW_DAYS);
    this.made *= fade;
    this.served *= fade;
    const forget = Math.exp(-dt / TRIP_DAYS);
    for (const n of this.pairs.values()) {
      n.car *= forget;
      n.line *= forget;
    }
    for (const p of this.places) {
      p.byCar = (p.byCar ?? 0) * forget;
      p.byLine = (p.byLine ?? 0) * forget;
    }
    this.goods = Math.min(VAN_LOAD * 6, this.goods + need * 1.4 * this.supply * dt);
  }

  /** Somebody who wants to a place may go there by bus, tram or underground. */
  private ride(p: Place): void {
    const w = this.mixed ? this.somebody(p) : null;
    if (w) {
      if (this.transit.takes(w.home, p, w.who, () => this.random())) p.riding++;
      else this.wishes.push(w);
    } else if (this.transit.offer(p, () => this.random())) p.riding++;
  }
  private rideAgain(p: Place): void {
    if (!this.mixed) for (let n = p.pins - p.coming - p.riding; n > 0; n--) this.ride(p);
    else for (const w of this.waitingFor(p)) if (this.transit.takes(w.home, p, w.who, () => this.random())) {
      p.riding++;
      this.wishes.splice(this.wishes.indexOf(w), 1);
    }
  }
  /** (transit) Somebody got there with a line; a ticket. */
  arrived(p: Place, from: Home): void {
    this.came(from, p, 'line');
    p.riding = Math.max(0, p.riding - 1);
    p.byLine = (p.byLine ?? 0) + 1;
    this.serve(p);
  }
  ticket(n: number): void {
    this.owed += n;
  }
  /** (traffic) Somebody got there. */
  visited(p: Place, from: Home): void {
    this.came(from, p, 'car');
    p.coming = Math.max(0, p.coming - 1);
    p.byCar = (p.byCar ?? 0) + 1;
    this.serve(p);
  }
  private serve(p: Place): void {
    if (p.shut !== null || p.pins <= 0) return;
    p.pins--;
    if (p.kind === 'market') p.stock = Math.max(0, p.stock - 1);
    this.served++;
    this.trips++;
    this.owed += TRIP_PAY;
  }

  /** 0–1: the share of the people who get where they want to. */
  get flow(): number {
    return this.made < 1 ? 1 : Math.min(1, (this.served + 1.5) / this.made);
  }
  /** The same, once enough of them have wanted to go somewhere to tell; null: too early. */
  arriving(): number | null {
    return this.made < ENOUGH ? null : this.flow;
  }

  report(): TownReport {
    if (this.rep && this.repAt === this.version) return this.rep;
    let cut = 0, cutPlaces = 0, bare = 0;
    const reached = new Set<number>(), loose: number[] = [];
    for (const p of this.places) {
      const f = this.traffic.field(p.at);
      const mine = this.homes.filter((h) => this.goes(h, p) && f.dist[h.at] < Infinity);
      if (!mine.length && !(this.mixed && !this.homes.length && this.arms[p.at])) {
        cutPlaces++;
        loose.push(p.at);
      }
      for (const h of mine) reached.add(h.id);
      if (p.kind === 'market' && p.stock <= 0) bare++;
    }
    for (const h of this.homes) if (!reached.has(h.id)) {
      cut++;
      loose.push(h.at);
    }
    const markets = this.places.filter((p) => p.kind === 'market');
    const noVans = markets.length > 0 && !markets.some((p) => this.gates.some((g) => this.traffic.field(p.at).dist[g.at] < Infinity));
    const shut = this.places.filter((p) => p.shut !== null).length;
    const hot = this.places.reduce<Place | null>((a, p) => (p.shut === null && p.heat > 0.15 && p.heat > (a?.heat ?? 0) ? p : a), null);
    const flow = this.flow;
    const state = cut > Math.max(4, this.homes.length * 0.3) ? 'cut' : flow < FLOW_MIN ? 'jam' : flow < 0.8 || hot ? 'busy' : 'good';
    this.rep = { homes: this.homes.length, cut, places: this.places.length, cutPlaces, shut, hot, bare, noVans, flow, state, jam: this.traffic.worst(), loose, behind: this.missing };
    this.repAt = this.version;
    return this.rep;
  }

  // ------------------------------------------------------------------ saving

  exportState(): TownSave | undefined {
    if (!this.founded) return undefined;
    const arms: Array<[number, number]> = [];
    this.arms.forEach((m, i) => m && arms.push([i, m]));
    return {
      seed: this.seed,
      rng: this.rng,
      arms,
      homes: this.homes.map(({ cars: _, ...h }) => h),
      places: this.places.map(({ coming: _c, riding: _r, due: _d, parked: _p, ...p }) => p),
      gates: this.gates.map((g) => g.side),
      rounds: this.rounds.map((r) => r.at),
      lights: [...this.lights],
      flies: this.flies.map(({ len: _, ...f }) => f),
      given: { ...this.given },
      back: this.back,
      day: this.day,
      spawned: this.lastSpawn,
      goods: this.goods,
      flow: { made: this.made, served: this.served },
      trips: this.trips,
      welcomed: this.welcomed,
      shown: this.shown,
      districts: this.districts || undefined,
      mixed: this.mixed || undefined,
      away: this.away || undefined,
      greens: this.greens.size ? [...this.greens] : undefined,
      resting: this.resting,
      woke: this.woke,
      transit: this.transit.exportState(),
    };
  }

  importState(s: TownSave | undefined): void {
    this.reset(this.seed);
    if (!s) return;
    this.clear(s.seed);
    this.founded = true;
    this.welcomed = s.welcomed;
    this.districts = s.districts ?? 0;
    this.greens = new Map(s.greens);
    this.mixed = s.mixed ?? false;
    if (this.mixed) this.natures = naturesOf(this.seed);
    this.away = s.away ?? 0;
    this.rng = s.rng;
    for (const h of s.homes) {
      const home: Home = { ...h, cars: carsOf(h.level) };
      this.homes.push(home);
      this.byId.set(h.id, home);
      this.built[h.at] = h.id;
    }
    for (const p of s.places) {
      const place: Place = { ...p, coming: 0, riding: 0, due: 0, parked: [] };
      this.places.push(place);
      this.byId.set(p.id, place);
      for (const c of placeCells(p.x, p.z, p.rot)) this.built[c] = -p.id;
    }
    this.nextId = Math.max(0, ...this.byId.keys()) + 1;
    for (const at of s.rounds) {
      this.rounds.push({ at });
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if ((i && j) || (!i && !j)) this.land[at + i + j * TW] = Land.Island;
    }
    for (const [i, m] of s.arms) this.arms[i] = m;
    this.fleet = VANS;
    this.gates = s.gates.map((side) => ({ side, at: cell(...GATE_AT[side]), vans: this.fleet }));
    this.lights = new Set(s.lights);
    this.flies = s.flies.map((f) => ({ ...f, len: 0 }));
    this.day = this.told = s.day;
    this.lastSpawn = s.spawned;
    this.goods = s.goods;
    this.made = s.flow.made;
    this.served = s.flow.served;
    this.trips = s.trips;
    this.shown = s.shown ?? 0;
    this.resting = s.resting ?? false;
    this.woke = s.woke ?? -99;
    this.back = s.back ?? 0;
    // (There was a stock once: what is left of it is paid back; what wasn't bought had been free.)
    const { stock, bought } = s, laid = this.count();
    this.given = { ...none(), ...s.given };
    if (!s.given && stock)
      for (const g of GOOD_KINDS) {
        this.back += (stock[g] ?? 0) * GOODS[g].price;
        this.given[g] = Math.max(0, laid[g] - (bought?.[g] ?? 0) * OLD_PACK[g]);
      }
    this.changed();
    this.setup = false;
    this.transit.importState(s.transit);
  }
}
