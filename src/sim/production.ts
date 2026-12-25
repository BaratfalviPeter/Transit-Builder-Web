/**
 * ProductionSim — what the industries make, use up and keep:
 *
 *   - every industry with a stop runs on FIXED production (see
 *     FIXED_PRODUCTION below), scaled by its level;
 *   - a mine, a lumber mill, a factory, a power plant and a refinery give what the
 *     player has built inside them (mine.ts, mill.ts, factory.ts, plant.ts, refinery.ts),
 *     nothing else;
 *   - the stock of the stops, depots, refineries and power plants.
 *
 * The state is mutable and changes many times a second; React subscribers get
 * a throttled notification (`subscribe`). Pure TypeScript.
 */

import { stopGivesOut, stopShare, type Station } from './stations';
import { FactoryFloor, PLANKS_PER_LOAD, type FloorHost, type FloorSave } from './factory';
import { MineSim, type MineEvent, type MineSave } from './mine';
import { MillSim, type MillEvent, type MillSave } from './mill';
import { PlantSim, type PlantSave } from './plant';
import { DEPOT_CAPACITY } from './depot';
import { pipedDepots, rigAnchor, rigShore } from './pipes';
import { isRefinery, oilCenter } from './oilDepot';
import { RefinerySim, type RefinerySave } from './refinery';
import { CellType, type TerrainMap } from './terrain';
import type { Item } from './interior';

/** Items a station on an industry side can hold (all kinds together). */
export const STATION_CAPACITY = 100;
/** Delivered items a stop can hold for its industry (a power plant's coal stock). */
export const INBOUND_CAPACITY = 300;
/** The price of petrol follows the grade of what was loaded over about this many units. */
const GRADE_UNITS = 60;
/**
 * Production, per game second:
 *   - `makes`: an extractor puts `rate` units of its product into its stops;
 *   - `turns`: a processor turns delivered units into its product (as fast as its line inside does);
 *   - `burns`: a consumer: uses up delivered units (from inside: plant.ts).
 * Only industries with at least one stop produce (nobody would pick it up).
 */
export const FIXED_PRODUCTION: Partial<
  Record<CellType, { makes?: Item; turns?: { from: Item; to: Item }; burns?: boolean; rate: number }>
> = {
  // (Its rate comes from inside: mine.ts. This is only what mines of old saves gave.)
  [CellType.Mine]: { makes: 'ore', rate: 0.5 },
  // (From inside, too: mill.ts.)
  [CellType.LumberMill]: { makes: 'plank', rate: 0.5 },
  [CellType.OilRig]: { makes: 'oil', rate: 0.8 },
  // (What it makes, and how fast, comes from its line: factory.ts.)
  [CellType.Factory]: { turns: { from: 'plank', to: 'goods' }, rate: 1 },
  [CellType.PowerPlant]: { burns: true, rate: 0 },
};

/**
 * POWER: a power plant burns as much coal as the city asks power for, as far as
 * what is built inside it can (plant.ts); the city gets all the plants' power
 * automatically (no lines). See CityDevelopment (POWER_PER_POP) for what it needs.
 *
 * A plant's LEVEL grows with what it gives the city (not with how well that
 * covers the need: a small plant couldn't outgrow itself): on average
 * PLANT_LEVEL_MW[level] MW. It never shrinks.
 */
export const PLANT_LEVEL_MW = [0, 0, 220, 650, 1300];
/** What the city pays for a MW all month long ($). */
export const POWER_PRICE = 1.2;

/**
 * Industry LEVELS (fixed production): an industry's output is its base rate ×
 * LEVEL_RATE[level − 1]. Every month it is judged by how much of what it
 * offered was taken away — running means over ~LEVEL_WINDOW months (`served`
 * — a long round trip that leaves the stock waiting over a month's end still
 * counts): well served (≥ LEVEL_UP) it grows a level, neglected (< LEVEL_DOWN)
 * it shrinks; after a change it is judged again only after LEVEL_MIN_MONTHS.
 */
export const LEVEL_RATE = [0.5, 1, 1.5, 2, 3];
export const MAX_INDUSTRY_LEVEL = LEVEL_RATE.length;
export const START_LEVEL = 2;
const LEVEL_UP = 0.7;
const LEVEL_DOWN = 0.3;
/** Months the running means of offered / taken remember (≈). */
const LEVEL_WINDOW = 4;
/** Months judged before a level can change (again). */
const LEVEL_MIN_MONTHS = 3;

/** An industry's level and how well it is served (for the UI). */
export interface IndustryState {
  level: number;
  /** Share of its output taken away, smoothed (null before its first judged month). */
  served: number | null;
  /** Last change: +1 grew / −1 shrank / 0 (at the last month's end). */
  trend: number;
  /** Running means of offered / taken a month (over ~LEVEL_WINDOW months). */
  offAvg?: number;
  takenAvg?: number;
  /** Judged months since the last change. */
  months?: number;
}

/** The saved stop stocks (station id → items) and the industries' levels. */
export interface ProductionSave {
  stock: Record<string, Partial<Record<Item, number>>>;
  inbound: Record<string, Partial<Record<Item, number>>>;
  origins: Record<string, Partial<Record<Item, [number, number]>>>;
  carry: Record<string, number>;
  /** When each kind of a depot's stock was first loaded (TransportSim clock; weighted mean). */
  since?: Record<string, Partial<Record<Item, number>>>;
  industries?: Record<string, IndustryState>;
  power?: Record<string, number>;
  /** The insides of the factories (factory.ts), by anchor. */
  floors?: Record<string, FloorSave>;
  /** The factories only give what their line makes. (Not in saves from before that: see `importState`.) */
  handmade?: true;
  /** The insides of the mines (mine.ts), by anchor. (Not in saves from before them: see `importState`.) */
  mines?: Record<string, MineSave>;
  /** The insides of the lumber mills (mill.ts), by anchor. (Not in saves from before them.) */
  mills?: Record<string, MillSave>;
  /** The insides of the power plants (plant.ts), by anchor. (Not in saves from before them.) */
  plants?: Record<string, PlantSave>;
  /** The insides of the refineries (refinery.ts), by the refinery's id. (Not in saves from before them.) */
  refineries?: Record<string, RefinerySave>;
  /** How much better than plain the petrol on the road is paid. */
  fuelPay?: number;
}

type Listener = () => void;
/** A month in game seconds. */
const MONTH_S = 30;

/** Every inside has a seed of its own. */
const seedAt = (map: TerrainMap, anchor: readonly [number, number]) => (map.seed ^ Math.imul(anchor[0] * 131 + anchor[1], 2654435761)) >>> 0;

export class ProductionSim {
  private stock = new Map<number, Partial<Record<Item, number>>>();
  /** Delivered goods waiting at a stop to go IN through its gate. */
  private inbound = new Map<number, Partial<Record<Item, number>>>();
  /** Power the city got this month (MW × s). */
  private sold = 0;
  private readonly listeners = new Set<Listener>();
  private sincePublish = 0;
  private version = 0;
  /** Depot stock origins (see `store`). */
  private origins = new Map<number, Partial<Record<Item, [number, number]>>>();
  /** Fractional fixed production carried between ticks, per industry. */
  private carry = new Map<string, number>();
  /** Depot stock load times (see `store`). */
  private since = new Map<number, Partial<Record<Item, number>>>();
  /** Industry (anchor key) → level / service. */
  private industries = new Map<string, IndustryState>();
  /** This month, per industry: units offered (it would have made) / taken away from its stops. */
  private offered = new Map<string, number>();
  private taken = new Map<string, number>();
  /** Factory (anchor key) → its hall. */
  private floors = new Map<string, FactoryFloor>();
  /** Mine (anchor key) → its inside. */
  private mines = new Map<string, MineSim>();
  /** Lumber mill (anchor key) → its inside. */
  private mills = new Map<string, MillSim>();
  /** An old save, whose mines worked by themselves: the ones in use get a ready inside. */
  private oldMines = false;
  /** The same with the factories, which made goods without a line. */
  private oldFloors = false;
  /** The same with the lumber mills. */
  private oldMills = false;
  /** Power plant (anchor key) → its inside. */
  private plants = new Map<string, PlantSim>();
  /** The same with the power plants. */
  private oldPlants = false;
  /** Power the city wants now (MW; null: nobody has said), and the winter's share of it (1–WINTER). */
  private need: { mw: number; winter: number } | null = null;
  /** The game's date (ms), as last told by `setNeed`. */
  private today = 0;
  /** Told what happens in the mines and the mills (finds are money: useContracts.ts books it). */
  onInside: ((e: MineEvent | MillEvent, anchor: [number, number]) => void) | null = null;
  /** Power plant (anchor key) → its output now (MW, smoothed). */
  private power = new Map<string, number>();
  /** Output handed to each stop so far (for the shares between them). */
  private outCount = new Map<number, number>();
  /** Refinery id → its inside. */
  private refineries = new Map<number, RefinerySim>();
  /** Refineries that stood on the map at the last tick (another one may get the id of one pulled down). */
  private standing = new Set<number>();
  /** The same with the refineries (see `oldMines`). */
  private oldRefineries = false;
  /** See `ProductionSave.fuelPay`. */
  private fuelGrade = 1;
  /** Stop id → its industry's key (for counting what is taken). */
  private stopIndustry = new Map<number, string>();

  /** Stop stocks and the factories' halls (what a save keeps; see save.ts). */
  exportState(): ProductionSave {
    const obj = <T>(m: Map<number | string, T>) => Object.fromEntries(m) as Record<string, T>;
    return {
      stock: obj(this.stock),
      inbound: obj(this.inbound),
      origins: obj(this.origins),
      carry: obj(this.carry),
      since: obj(this.since),
      power: Object.fromEntries(this.power),
      industries: Object.fromEntries([...this.industries].map(([k, v]) => [k, { ...v }])),
      floors: Object.fromEntries([...this.floors].filter(([, f]) => f.pieces.length).map(([k, f]) => [k, f.exportState()])),
      // (An old save not run yet stays an old save.)
      ...(this.oldFloors ? {} : { handmade: true as const }),
      ...(this.oldMines ? {} : { mines: Object.fromEntries([...this.mines].filter(([, m]) => !m.empty).map(([k, m]) => [k, m.exportState()])) }),
      ...(this.oldMills ? {} : { mills: Object.fromEntries([...this.mills].filter(([, m]) => !m.empty).map(([k, m]) => [k, m.exportState()])) }),
      ...(this.oldPlants ? {} : { plants: Object.fromEntries([...this.plants].filter(([, p]) => !p.empty).map(([k, p]) => [k, p.exportState()])) }),
      ...(this.oldRefineries ? {} : { refineries: Object.fromEntries([...this.refineries].filter(([, x]) => !x.empty).map(([k, x]) => [k, x.exportState()])) }),
      fuelPay: this.fuelGrade,
    };
  }

  /** Continue saved stocks, or (null) start empty. */
  importState(s: ProductionSave | null): void {
    this.standing.clear();
    const num = <T>(o: Record<string, T> | undefined) => new Map(Object.entries(o ?? {}).map(([k, v]) => [Number(k), v]));
    this.stock = num(s?.stock);
    this.inbound = num(s?.inbound);
    this.origins = num(s?.origins);
    this.carry = new Map(Object.entries(s?.carry ?? {}));
    this.since = num(s?.since);
    this.power = new Map(Object.entries(s?.power ?? {}));
    this.industries = new Map(Object.entries(s?.industries ?? {}).map(([k, v]) => [k, { ...v }]));
    this.offered.clear();
    this.taken.clear();
    this.floors = new Map(Object.entries(s?.floors ?? {}).map(([k, v]) => [k, FactoryFloor.from(v)]));
    this.mines = new Map(Object.entries(s?.mines ?? {}).map(([k, v]) => [k, this.heard(k, MineSim.from(v))]));
    this.mills = new Map(Object.entries(s?.mills ?? {}).map(([k, v]) => [k, this.heard(k, MillSim.from(v))]));
    this.plants = new Map(Object.entries(s?.plants ?? {}).map(([k, v]) => [k, PlantSim.from(v)]));
    this.oldPlants = !!s && !s.plants;
    this.refineries = new Map(Object.entries(s?.refineries ?? {}).map(([k, v]) => [Number(k), RefinerySim.from(v)]));
    this.oldRefineries = !!s && !s.refineries;
    this.fuelGrade = s?.fuelPay ?? 1;
    this.need = null;
    this.sold = 0;
    this.oldMines = !!s && !s.mines;
    this.oldMills = !!s && !s.mills;
    this.oldFloors = !!s && !s.handmade;
    this.version++;
    for (const l of this.listeners) l();
  }

  /** The hall of the factory at `anchor` (an empty one the first time). */
  floor(anchor: readonly [number, number]): FactoryFloor {
    const key = `${anchor[0]},${anchor[1]}`;
    let f = this.floors.get(key);
    if (!f) this.floors.set(key, (f = new FactoryFloor()));
    return f;
  }

  /** The inside of the mine at `anchor` (an empty one the first time); its ground is the map's. */
  mine(map: TerrainMap, anchor: readonly [number, number]): MineSim {
    const key = `${anchor[0]},${anchor[1]}`;
    let m = this.mines.get(key);
    if (!m) this.mines.set(key, (m = this.heard(key, new MineSim(seedAt(map, anchor)))));
    m.setLevel(this.industry(anchor).level);
    return m;
  }
  /** The inside of the lumber mill at `anchor` (an empty one the first time). */
  mill(map: TerrainMap, anchor: readonly [number, number]): MillSim {
    const key = `${anchor[0]},${anchor[1]}`;
    let m = this.mills.get(key);
    if (!m) this.mills.set(key, (m = this.heard(key, new MillSim(seedAt(map, anchor)))));
    m.setLevel(this.industry(anchor).level);
    return m;
  }
  /** The inside of the power plant at `anchor` (an empty one the first time). */
  plant(anchor: readonly [number, number]): PlantSim {
    const key = `${anchor[0]},${anchor[1]}`;
    let p = this.plants.get(key);
    if (!p) this.plants.set(key, (p = new PlantSim()));
    p.setLevel(this.industry(anchor).level);
    return p;
  }
  /** The inside of refinery `id` (an empty one the first time). */
  refine(id: number): RefinerySim {
    let x = this.refineries.get(id);
    if (!x) this.refineries.set(id, (x = new RefinerySim()));
    return x;
  }
  /** How much better than plain petrol the city pays for the petrol it gets now (its grade: refinery.ts). */
  fuelPay(): number {
    return this.fuelGrade;
  }
  /** What the city wants now (MW), the winter's share of it (see plant.ts `winterOf`), and the date. */
  setNeed(mw: number, winter = 1, today = this.today): void {
    this.need = { mw, winter };
    this.today = today;
  }
  date(): number {
    return this.today;
  }
  private heard<T extends MineSim | MillSim>(key: string, m: T): T {
    m.onEvent = (e: MineEvent | MillEvent) => this.onInside?.(e, key.split(',').map(Number) as [number, number]);
    return m;
  }
  /** All the mines with something in them. */
  mineList(): Array<{ anchor: [number, number]; mine: MineSim }> {
    return [...this.mines].filter(([, m]) => !m.empty).map(([k, mine]) => ({ anchor: k.split(',').map(Number) as [number, number], mine }));
  }
  /** All the lumber mills with something in them. */
  millList(): Array<{ anchor: [number, number]; mill: MillSim }> {
    return [...this.mills].filter(([, m]) => !m.empty).map(([k, mill]) => ({ anchor: k.split(',').map(Number) as [number, number], mill }));
  }
  /** The wages of all the mines, lumber mills and power plants, a month. */
  wages(): number {
    let n = 0;
    for (const m of [...this.mines.values(), ...this.mills.values(), ...this.plants.values()]) n += m.wages();
    return n;
  }

  /** What the city owes for this month's power so far (only for what it asked for). */
  powerBill(): number {
    return (this.sold / MONTH_S) * POWER_PRICE;
  }

  /** Advance everything by `dt` game seconds. */
  tick(dt: number, map: TerrainMap): void {
    if (dt <= 0) return;
    this.tickFixed(map, dt);
    this.sincePublish += dt;
    if (this.sincePublish >= 0.5) {
      this.sincePublish = 0;
      this.version++;
      for (const l of this.listeners) l();
    }
  }

  /** What a station holds. */
  stationStock(id: number): Partial<Record<Item, number>> {
    return this.stock.get(id) ?? {};
  }

  stationTotal(id: number): number {
    let n = 0;
    for (const v of Object.values(this.stationStock(id))) n += v ?? 0;
    return n;
  }

  /** Take up to `n` of `item` from a stop's outgoing stock; returns how many. */
  take(id: number, item: Item, n: number): number {
    const s = this.stock.get(id);
    const k = Math.min(n, s?.[item] ?? 0);
    if (s && k > 0) {
      s[item] = (s[item] ?? 0) - k;
      const key = this.stopIndustry.get(id), refinery = item === 'fuel' ? this.refineries.get(id) : undefined;
      if (key) this.taken.set(key, (this.taken.get(key) ?? 0) + k);
      if (refinery) {
        refinery.took(k);
        this.fuelGrade += (refinery.pay - this.fuelGrade) * Math.min(1, k / GRADE_UNITS);
      }
    }
    return k;
  }

  /** Delivered goods waiting at a stop to go in through its gate. */
  inboundStock(id: number): Partial<Record<Item, number>> {
    return this.inbound.get(id) ?? {};
  }

  /** Leave `n` of `item` at a stop for its industry; returns how many fit. */
  deliver(id: number, item: Item, n: number): number {
    const s = this.inbound.get(id) ?? {};
    const k = Math.min(n, this.inboundRoom(id));
    if (k > 0) {
      s[item] = (s[item] ?? 0) + k;
      this.inbound.set(id, s);
    }
    return k;
  }

  /**
   * Store cargo in a depot (all kinds share DEPOT_CAPACITY); `origin` is
   * where it came from — the stock keeps the weighted mean per kind, so it
   * is paid for the whole way when delivered. At most `limit` of the kind.
   * Returns how many fit.
   */
  store(id: number, item: Item, n: number, origin: [number, number], since = 0, limit = DEPOT_CAPACITY): number {
    const k = Math.min(n, this.depotRoom(id, item, limit));
    if (k <= 0) return 0;
    const s = this.stock.get(id) ?? {};
    const had = s[item] ?? 0;
    const o = this.origins.get(id) ?? {};
    const prev = o[item];
    o[item] = prev && had > 0 ? [(prev[0] * had + origin[0] * k) / (had + k), (prev[1] * had + origin[1] * k) / (had + k)] : origin;
    this.origins.set(id, o);
    const t = this.since.get(id) ?? {};
    const pt = t[item];
    t[item] = pt !== undefined && had > 0 ? (pt * had + since * k) / (had + k) : since;
    this.since.set(id, t);
    s[item] = had + k;
    this.stock.set(id, s);
    return k;
  }

  /** How much more of `item` a depot takes (`limit`: the most of this kind). */
  depotRoom(id: number, item: Item, limit = DEPOT_CAPACITY): number {
    return Math.max(0, Math.min(DEPOT_CAPACITY - this.stationTotal(id), limit - (this.stock.get(id)?.[item] ?? 0)));
  }

  /** How much more a stop's industry takes in. */
  inboundRoom(id: number): number {
    let total = 0;
    for (const v of Object.values(this.inbound.get(id) ?? {})) total += v ?? 0;
    return Math.max(0, INBOUND_CAPACITY - total);
  }

  /** Put back what a vehicle took here and nobody had room for (it counts as not taken away). */
  giveBack(id: number, item: Item, n: number): void {
    const s = this.stock.get(id) ?? {};
    s[item] = (s[item] ?? 0) + n;
    this.stock.set(id, s);
    if (item === 'fuel') this.refineries.get(id)?.took(-n);
    const key = this.stopIndustry.get(id);
    if (key) this.taken.set(key, Math.max(0, (this.taken.get(key) ?? 0) - n));
  }

  /** Throw away a depot's stock of `item` above `keep`. */
  discard(id: number, item: Item, keep: number): void {
    const s = this.stock.get(id);
    if (!s || (s[item] ?? 0) <= keep) return;
    s[item] = keep;
    this.version++;
    for (const l of this.listeners) l();
  }

  /** Where a depot's stock of `item` came from (weighted mean), or null. */
  originOf(id: number, item: Item): [number, number] | null {
    return this.origins.get(id)?.[item] ?? null;
  }

  /** When a depot's stock of `item` was loaded (weighted mean), or null. */
  sinceOf(id: number, item: Item): number | null {
    return this.since.get(id)?.[item] ?? null;
  }

  /** All the power plants' output now (MW): what the city gets. */
  powerSupply(): number {
    let mw = 0;
    for (const v of this.power.values()) mw += v;
    return mw;
  }

  /** One power plant's output now (MW). */
  plantPower(anchor: readonly [number, number]): number {
    return this.power.get(`${anchor[0]},${anchor[1]}`) ?? 0;
  }

  /** An industry's level / service (by its anchor). */
  industry(anchor: readonly [number, number]): IndustryState {
    return this.industries.get(`${anchor[0]},${anchor[1]}`) ?? { level: START_LEVEL, served: null, trend: 0 };
  }

  /**
   * A month is over: judge every industry that offered something by the share
   * of it taken away, and move its level up / down.
   */
  closeMonth(): void {
    for (const [key, off] of this.offered) {
      if (off < 1) continue;
      const st = this.industries.get(key) ?? { level: START_LEVEL, served: null, trend: 0 };
      // Offered and taken, each a running mean over ~LEVEL_WINDOW months: a
      // long round trip that leaves the stock waiting over a month's end (and
      // takes it all later) still counts in full.
      const a = 1 / LEVEL_WINDOW;
      const tk = this.taken.get(key) ?? 0;
      st.offAvg = st.offAvg === undefined ? off : st.offAvg + (off - st.offAvg) * a;
      st.takenAvg = st.takenAvg === undefined ? tk : st.takenAvg + (tk - st.takenAvg) * a;
      st.served = Math.min(1, st.takenAvg / st.offAvg);
      st.months = (st.months ?? 0) + 1;
      st.trend = 0;
      // Judged only LEVEL_MIN_MONTHS after the last change (a new stop / line,
      // a new level: the trucks need time to catch up).
      if (st.months >= LEVEL_MIN_MONTHS) {
        const plant = this.plants.has(key);
        if ((plant ? st.takenAvg / 30 >= PLANT_LEVEL_MW[st.level] : st.served >= LEVEL_UP) && st.level < MAX_INDUSTRY_LEVEL) {
          st.level++;
          st.trend = 1;
        } else if (st.served < LEVEL_DOWN && st.level > 1 && !plant) {
          st.level--;
          st.trend = -1;
        }
        if (st.trend) st.months = 0;
      }
      this.industries.set(key, st);
    }
    for (const m of [...this.mills.values(), ...this.plants.values(), ...this.refineries.values()]) m.closeMonth();
    this.offered.clear();
    this.taken.clear();
    this.sold = 0;
    this.outCount.clear();
    this.version++;
    for (const l of this.listeners) l();
  }

  /** Bumped on every throttled publish (for useSyncExternalStore). */
  getVersion(): number {
    return this.version;
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  // ------------------------------------------------------------- internals

  /** Fixed production: every industry with stops makes / turns / burns. */
  /** The pipeline view of the map (re-derived when the map changes). */
  private pipeCache: { version: number; depots: number[]; rig: [number, number] | null; shore: [number, number] | null } | null = null;

  /**
   * The oil rig pumps into the oil depots its pipeline reaches (see pipes.ts):
   * like an industry's output stops, levelled the same way; the oil's pay
   * distance starts at the shore point nearest the rig.
   */
  private tickPipes(map: TerrainMap, dt: number): void {
    if (!this.pipeCache || this.pipeCache.version !== map.version)
      this.pipeCache = { version: map.version, depots: pipedDepots(map), rig: rigAnchor(map), shore: rigShore(map) };
    const { depots, rig, shore } = this.pipeCache;
    if (!rig || !shore || !depots.length) return;
    const key = `${rig[0]},${rig[1]}`;
    const p = FIXED_PRODUCTION[CellType.OilRig];
    if (!p?.makes) return;
    for (const id of depots) this.stopIndustry.set(id, key);
    const level = this.industries.get(key)?.level ?? START_LEVEL;
    const budget = (this.carry.get(key) ?? 0) + p.rate * LEVEL_RATE[level - 1] * dt;
    const units = Math.floor(budget);
    this.carry.set(key, budget - units);
    if (units <= 0) return;
    this.offered.set(key, (this.offered.get(key) ?? 0) + units);
    // One unit at a time to the emptiest depot with room.
    for (let i = 0; i < units; i++) {
      let best = -1;
      let low = Infinity;
      for (const id of depots) {
        const n = this.stationTotal(id);
        if (n < low && n < DEPOT_CAPACITY) {
          low = n;
          best = id;
        }
      }
      if (best < 0) break;
      this.store(best, p.makes, 1, shore, 0);
    }
  }

  /**
   * Refineries (see oilDepot.ts, refinery.ts): the oil delivered to them becomes
   * petrol in their tanks, as much as what is built inside can make of it, while
   * there is room; the petrol's pay distance starts at the refinery.
   */
  private tickRefineries(map: TerrainMap, dt: number): void {
    const here = new Set<number>();
    for (const st of map.stations ?? []) {
      if (!isRefinery(st)) continue;
      here.add(st.id);
      const inside = this.refine(st.id), key = `r${st.id}`;
      // (An old save's worked by itself, with one to three units.)
      if (this.oldRefineries) inside.settle((st.units ?? 1) >= 2 ? 3 : 2);
      const inb = this.inbound.get(st.id);
      inside.tick(dt, {
        oil: inb?.oil ?? 0,
        burn: (n) => {
          if (inb) inb.oil = Math.max(0, (inb.oil ?? 0) - n);
        },
        room: Math.max(0, DEPOT_CAPACITY - this.stationTotal(st.id)),
        put: (n, pay) => {
          const had = this.stock.get(st.id)?.fuel ?? 0;
          inside.pay = (inside.pay * had + pay * n) / (had + n);
          const all = (this.carry.get(key) ?? 0) + n, units = Math.floor(all);
          this.carry.set(key, all - units);
          if (units > 0) this.store(st.id, 'fuel', units, oilCenter(st), 0);
        },
      });
    }
    this.oldRefineries = false;
    for (const id of this.standing) if (!here.has(id)) this.refineries.delete(id);
    this.standing = here;
  }

  /** A refinery at work: `run` 0–1 of its capacity just now, and why it stands (null: it works). */
  refinery(id: number): { run: number; idle: 'setup' | 'nooil' | 'full' | null } {
    const inside = this.refine(id), { state } = inside.report();
    return { run: inside.run(), idle: state === 'ok' ? null : state };
  }

  /**
   * A mine: what its inside brings up goes to its stops. `offered` counts what
   * it could give, also while the stops are full (nobody takes it: the level).
   */
  private tickMine(key: string, mine: MineSim, stops: Station[], dt: number): void {
    for (const st of stops) this.stopIndustry.set(st.id, key);
    const outs = stops.filter(stopGivesOut);
    const units = mine.tick(dt, this.industries.get(key)?.level ?? START_LEVEL, outs.length > 0, this.roomIn(outs) >= 1);
    if (outs.length) this.offered.set(key, (this.offered.get(key) ?? 0) + mine.pace() * dt);
    for (let i = 0; i < units; i++) if (!this.putOut(outs, 'ore')) break;
  }

  /**
   * A lumber mill: the planks of its saw line. While there is no room for them,
   * what it could make counts as offered (nobody takes it: the level).
   */
  private tickMill(key: string, mill: MillSim, stops: Station[], dt: number): void {
    if (mill.empty) return;
    for (const st of stops) this.stopIndustry.set(st.id, key);
    const outs = stops.filter(stopGivesOut), room = this.roomIn(outs) >= 1;
    const units = mill.tick(dt, this.industries.get(key)?.level ?? START_LEVEL, outs.length > 0, room);
    const more = outs.length && !room ? mill.pace() * dt : units;
    if (more > 0) this.offered.set(key, (this.offered.get(key) ?? 0) + more);
    for (let i = 0; i < units; i++) if (!this.putOut(outs, 'plank')) break;
  }

  /**
   * A power plant: burns the coal at its stops for its share of the city's need
   * (the plants share it by what they can give). What it was asked for counts as
   * offered, what it gave as taken (the level).
   */
  private tickPlant(key: string, plant: PlantSim, stops: Station[], all: number, dt: number): void {
    if (!stops.length) {
      this.power.delete(key);
      return;
    }
    for (const st of stops) this.stopIndustry.set(st.id, key);
    let total = 0;
    for (const st of stops) for (const v of Object.values(this.inbound.get(st.id) ?? {})) total += v ?? 0;
    const need = this.need && this.need.mw * (all > 0 ? plant.capacity() / all : 1);
    plant.tick(
      dt,
      {
        coal: total,
        need,
        winter: this.need?.winter ?? 1,
        burn: (n) => {
          for (const st of stops) {
            const inb = this.inbound.get(st.id);
            if (inb) for (const item of Object.keys(inb) as Item[]) inb[item] = Math.max(0, (inb[item] ?? 0) * (1 - n / total));
          }
        },
      },
      this.industries.get(key)?.level ?? START_LEVEL,
    );
    const mw = plant.power();
    this.power.set(key, mw);
    this.sold += Math.min(mw, need ?? 0) * dt;
    if (need !== null && plant.capacity() > 0) {
      this.offered.set(key, (this.offered.get(key) ?? 0) + need * dt);
      this.taken.set(key, (this.taken.get(key) ?? 0) + mw * dt);
    }
  }

  /** Mines, mills, factories and power plants of an old save, in use: a ready inside that gives about what they gave (a factory the player built in keeps their line). */
  private furnish(map: TerrainMap, used: ReadonlyMap<string, Station[]>): void {
    for (const [key, [st]] of used) {
      const type = map.cells[st.anchor[0]][st.anchor[1]], level = this.industry(st.anchor).level;
      if (type === CellType.Mine && this.oldMines) this.mine(map, st.anchor).settle(0.5 * LEVEL_RATE[level - 1] * 30, true);
      else if (type === CellType.LumberMill && this.oldMills) this.mill(map, st.anchor).settle(0.5 * LEVEL_RATE[level - 1] * 30, true);
      else if (type === CellType.Factory && this.oldFloors && !this.floor(st.anchor).pieces.length) this.floor(st.anchor).settle(LEVEL_RATE[level - 1] * 30);
      else if (type === CellType.PowerPlant && this.oldPlants) {
        // (They had no levels, and burned whatever was brought.)
        const mw = Math.max(400, 1.4 * this.plantPower(st.anchor)), l = mw <= 400 ? 2 : mw <= 1500 ? 3 : 4;
        this.industries.set(key, { ...this.industry(st.anchor), level: Math.max(level, l) });
        this.plant(st.anchor).settle(mw);
      }
    }
    this.oldPlants = this.oldMines = this.oldMills = this.oldFloors = false;
  }

  private roomIn(outs: readonly Station[]): number {
    const anyShare = outs.some((st) => stopShare(st) > 0);
    return outs.reduce((a, st) => a + (anyShare && stopShare(st) <= 0 ? 0 : Math.max(0, STATION_CAPACITY - this.stationTotal(st.id))), 0);
  }

  private tickFixed(map: TerrainMap, dt: number): void {
    this.tickPipes(map, dt);
    this.tickRefineries(map, dt);
    const byIndustry = new Map<string, Station[]>();
    for (const st of map.stations ?? []) {
      const key = `${st.anchor[0]},${st.anchor[1]}`;
      const list = byIndustry.get(key);
      if (list) list.push(st);
      else byIndustry.set(key, [st]);
    }
    if (this.oldMines || this.oldMills || this.oldFloors || this.oldPlants) this.furnish(map, byIndustry);
    for (const [key, mine] of this.mines) this.tickMine(key, mine, byIndustry.get(key) ?? [], dt);
    for (const [key, mill] of this.mills) this.tickMill(key, mill, byIndustry.get(key) ?? [], dt);
    // (A plant without a stop makes nothing.)
    const all = [...this.plants].reduce((a, [key, p]) => a + (byIndustry.has(key) ? p.capacity() : 0), 0);
    for (const [key, plant] of this.plants) this.tickPlant(key, plant, byIndustry.get(key) ?? [], all, dt);
    for (const [key, stops] of byIndustry) {
      const [ax, az] = stops[0].anchor;
      const p = FIXED_PRODUCTION[map.cells[ax][az]];
      if (!p || p.burns || map.cells[ax][az] === CellType.Mine || map.cells[ax][az] === CellType.LumberMill) continue;
      for (const st of stops) this.stopIndustry.set(st.id, key);
      const level = this.industries.get(key)?.level ?? START_LEVEL;
      const budget = (this.carry.get(key) ?? 0) + p.rate * LEVEL_RATE[level - 1] * dt;
      const units = Math.floor(budget);
      this.carry.set(key, budget - units);
      const outs = stops.filter(stopGivesOut);
      // A factory gives what comes off its line (factory.ts); a full bay counts as goods nobody took.
      if (p.turns) {
        const floor = this.floors.get(key);
        if (!floor) continue;
        floor.tick(dt, this.hostOf(key, stops, outs), level);
        this.offered.set(key, (this.offered.get(key) ?? 0) + (outs.length ? floor.heldBack() * dt : 0));
        continue;
      }
      // Output goes to the emptiest stop that has room.
      const item = p.makes;
      if (item && units > 0) this.offered.set(key, (this.offered.get(key) ?? 0) + units);
      // Split between the stops that take output, by their shares (a stop
      // with room, furthest behind its share, gets the next unit).
      if (item) for (let i = 0; i < units; i++) if (!this.putOut(outs, item)) break;
    }
  }

  /** One unit of a product into the stop furthest behind its share; false: they are all full. */
  private putOut(outs: Station[], item: Item): boolean {
    const anyShare = outs.some((st) => stopShare(st) > 0);
    let best: Station | null = null;
    let bestScore = Infinity;
    for (const st of outs) {
      const w = anyShare ? stopShare(st) : 1;
      if (w <= 0 || this.stationTotal(st.id) >= STATION_CAPACITY) continue;
      const score = ((this.outCount.get(st.id) ?? 0) + 1) / w;
      if (score < bestScore) {
        bestScore = score;
        best = st;
      }
    }
    if (!best) return false;
    this.outCount.set(best.id, (this.outCount.get(best.id) ?? 0) + 1);
    const s = this.stock.get(best.id) ?? {};
    s[item] = (s[item] ?? 0) + 1;
    this.stock.set(best.id, s);
    return true;
  }

  /** The factory as its hall sees it: planks from its stops, goods into them. */
  private hostOf(key: string, stops: Station[], outs: Station[]): FloorHost {
    return {
      load: () => {
        let need = PLANKS_PER_LOAD;
        if (stops.reduce((a, st) => a + (this.inbound.get(st.id)?.plank ?? 0), 0) < need) return false;
        for (const st of stops) {
          const inb = this.inbound.get(st.id);
          const k = Math.min(need, inb?.plank ?? 0);
          if (!inb || k <= 0) continue;
          inb.plank = (inb.plank ?? 0) - k;
          need -= k;
        }
        return true;
      },
      room: () => this.roomIn(outs),
      goods: (n) => {
        for (let i = 0; i < n; i++) if (!this.putOut(outs, 'goods')) break;
        this.offered.set(key, (this.offered.get(key) ?? 0) + n);
      },
    };
  }

  /** Planks waiting at a factory (all its stops). */
  planksAt(map: TerrainMap, anchor: readonly [number, number]): number {
    let n = 0;
    for (const st of map.stations ?? []) if (st.anchor[0] === anchor[0] && st.anchor[1] === anchor[1]) n += this.inbound.get(st.id)?.plank ?? 0;
    return n;
  }
}
