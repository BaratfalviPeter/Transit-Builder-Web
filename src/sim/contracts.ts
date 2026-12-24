/**
 * contracts — orders to fill: "200 units of planks to the city by 1 May".
 *
 * At every month's end new OFFERS come in (at most MAX_OFFERS, each open for
 * OFFER_MONTHS). The player may take MAX_ACTIVE of them; from then on what the
 * lines deliver counts. Filled in time it pays its reward on top of the
 * deliveries' own price; late, it costs a PENALTY share of it.
 *
 * Their size follows what the player lately delivered a month (`avg`), times a
 * stretch: the more it asks for, the better it pays. Now and then one asks for
 * something the player doesn't deliver yet — longer and paid much better.
 * REPUTATION: every filled one raises the later rewards, a failed one lowers them.
 *
 * Pure TypeScript; ContractDriver (useContracts.ts) feeds it.
 */

import { ACCEPTS, ITEMS, type Item } from './interior';
import { isOilLot } from './oilDepot';
import { CellType, type TerrainMap } from './terrain';
import type { Station } from './stations';

/** Who orders. */
export type Client = 'city' | 'plant' | 'factory';

export interface Contract {
  id: number;
  item: Item;
  to: Client;
  amount: number;
  done: number;
  /** Months given (from taking it). */
  months: number;
  reward: number;
  penalty: number;
  /** Something the player hasn't delivered lately. */
  fresh?: boolean;
  /** Offer: open until; taken: to be filled by (date, ms). */
  until: number;
}

export interface ContractSnapshot {
  offers: readonly Contract[];
  active: readonly Contract[];
  /** 0 … MAX_REP. */
  rep: number;
  filled: number;
  failed: number;
}

export interface ContractSave {
  offers: Contract[];
  active: Contract[];
  rep: number;
  filled: number;
  failed: number;
  avg: Record<string, number>;
  month: Record<string, number>;
  nextId: number;
}

export const MAX_OFFERS = 3;
export const MAX_ACTIVE = 3;
const OFFER_MONTHS = 2;
export const MAX_REP = 10;
/** Reward: + this share per reputation point. */
export const REP_BONUS = 0.05;
/** A failed one costs this much reputation, and this share of the reward. */
const REP_LOSS = 2;
const PENALTY = 0.25;

/** Possible orders and the least a month they ask for. */
const KINDS: ReadonlyArray<{ item: Item; to: Client; base: number }> = [
  { item: 'plank', to: 'city', base: 30 },
  { item: 'goods', to: 'city', base: 30 },
  { item: 'fuel', to: 'city', base: 30 },
  { item: 'ore', to: 'plant', base: 50 },
  { item: 'plank', to: 'factory', base: 40 },
];
const keyOf = (k: { item: Item; to: Client }) => `${k.item}>${k.to}`;
const CLIENT_OF: Partial<Record<CellType, Client>> = { [CellType.CityCenter]: 'city', [CellType.PowerPlant]: 'plant', [CellType.Factory]: 'factory' };

export const CLIENT_NAME: Record<Client, string> = { city: 'a városba', plant: 'erőműbe', factory: 'gyárba' };
export const CLIENT_ICON: Record<Client, string> = { city: '🏙️', plant: '⚡', factory: '⚙️' };

/** The client behind a stop, for `item` (null: nobody who orders). */
export function clientOf(map: TerrainMap, st: Station, item: Item): Client | null {
  if (isOilLot(st)) return null;
  const type = map.cells[st.anchor[0]][st.anchor[1]];
  return ACCEPTS[type]?.includes(item) ? (CLIENT_OF[type] ?? null) : null;
}

/** `n` calendar months after `ms` (UTC). */
function addMonths(ms: number, n: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, Math.min(28, d.getUTCDate()));
}
const round = (n: number, to: number) => Math.max(to, Math.round(n / to) * to);

export class ContractBoard {
  private offers: Contract[] = [];
  private active: Contract[] = [];
  private rep = 0;
  private filled = 0;
  private failed = 0;
  /** Delivered this month / a month lately, per kind of order. */
  private month: Record<string, number> = {};
  private avg: Record<string, number> = {};
  private nextId = 1;
  private snap: ContractSnapshot = this.build();
  private listeners = new Set<() => void>();
  /** Told of a filled / failed one (its money: + reward / − penalty) and of new offers. */
  onSettle: ((c: Contract, ok: boolean) => void) | null = null;
  onOffer: ((c: Contract) => void) | null = null;

  constructor(private readonly rng: () => number = Math.random) {}

  getSnapshot = (): ContractSnapshot => this.snap;
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  /** `n` units reached `to`: counted in the taken orders (the one due first). */
  delivered(item: Item, n: number, to: Client): void {
    const key = keyOf({ item, to });
    this.month[key] = (this.month[key] ?? 0) + n;
    let left = n;
    let changed = false;
    for (const c of [...this.active].sort((a, b) => a.until - b.until)) {
      if (left <= 0) break;
      if (c.item !== item || c.to !== to) continue;
      const k = Math.min(left, c.amount - c.done);
      left -= k;
      this.active = this.active.map((q) => (q.id === c.id ? { ...q, done: q.done + k } : q));
      changed = true;
      if (c.done + k >= c.amount - 1e-6) this.settle(c.id, true);
    }
    if (changed) this.publish();
  }

  /** Take an offer. */
  accept(id: number, dateMs: number): boolean {
    const c = this.offers.find((o) => o.id === id);
    if (!c || this.active.length >= MAX_ACTIVE) return false;
    this.offers = this.offers.filter((o) => o.id !== id);
    this.active = [...this.active, { ...c, until: addMonths(dateMs, c.months) }];
    this.publish();
    return true;
  }

  decline(id: number): void {
    this.offers = this.offers.filter((o) => o.id !== id);
    this.publish();
  }

  /** It is now `dateMs`: what wasn't filled in time has failed. */
  advance(dateMs: number): void {
    const late = this.active.filter((c) => dateMs >= c.until);
    for (const c of late) this.settle(c.id, false);
    if (late.length) this.publish();
  }

  /** A month is over (it is now `dateMs`): old offers go, a new one may come. */
  closeMonth(dateMs: number, map: TerrainMap): void {
    for (const k of KINDS) {
      const key = keyOf(k);
      const now = this.month[key] ?? 0;
      const was = this.avg[key];
      if (was !== undefined || now > 0) this.avg[key] = was === undefined ? now : (was + now) / 2;
    }
    this.month = {};
    this.offers = this.offers.filter((c) => dateMs < c.until);
    // (Nobody orders from a company that never delivered anything.)
    if (Object.values(this.avg).some((v) => v > 0) && this.offers.length < MAX_OFFERS) {
      const c = this.makeOffer(dateMs, map);
      if (c) {
        this.offers = [...this.offers, c];
        this.onOffer?.(c);
      }
    }
    this.publish();
  }

  private makeOffer(dateMs: number, map: TerrainMap): Contract | null {
    const open = new Set([...this.offers, ...this.active].map(keyOf));
    const refinery = (map.stations ?? []).some((s) => s.kind === 'refinery');
    const kinds = KINDS.filter((k) => !open.has(keyOf(k)) && (k.item !== 'fuel' || refinery || (this.avg[keyOf(k)] ?? 0) > 0));
    const known = kinds.filter((k) => (this.avg[keyOf(k)] ?? 0) >= 5);
    const fresh = kinds.filter((k) => !known.includes(k));
    const from = fresh.length && (!known.length || this.rng() < 0.3) ? fresh : known;
    if (!from.length) return null;
    const k = from[Math.floor(this.rng() * from.length)];
    const isNew = from === fresh;
    const months = isNew ? 6 : 3 + Math.floor(this.rng() * 3);
    // How much more than lately: 0.9 … 1.6 times.
    const stretch = 0.9 + 0.7 * this.rng();
    const amount = round((isNew ? k.base * 0.7 : Math.max(k.base, (this.avg[keyOf(k)] ?? 0) * stretch)) * months, 10);
    const rate = isNew ? 2.2 : 0.6 + 1.1 * (stretch - 0.9);
    const reward = round(amount * ITEMS[k.item].value * rate * (1 + REP_BONUS * this.rep), 100);
    return { id: this.nextId++, item: k.item, to: k.to, amount, done: 0, months, reward, penalty: round(reward * PENALTY, 50), ...(isNew ? { fresh: true } : {}), until: addMonths(dateMs, OFFER_MONTHS) };
  }

  private settle(id: number, ok: boolean): void {
    const c = this.active.find((q) => q.id === id);
    if (!c) return;
    this.active = this.active.filter((q) => q.id !== id);
    if (ok) this.filled++;
    else this.failed++;
    this.rep = Math.max(0, Math.min(MAX_REP, this.rep + (ok ? 1 : -REP_LOSS)));
    this.onSettle?.(c, ok);
  }

  exportState(): ContractSave {
    return { offers: this.offers, active: this.active, rep: this.rep, filled: this.filled, failed: this.failed, avg: { ...this.avg }, month: { ...this.month }, nextId: this.nextId };
  }

  /** Continue a saved game, or (null: a new one, or a save from before the contracts) start empty. */
  importState(s: ContractSave | null | undefined): void {
    this.offers = s?.offers?.slice() ?? [];
    this.active = s?.active?.slice() ?? [];
    this.rep = s?.rep ?? 0;
    this.filled = s?.filled ?? 0;
    this.failed = s?.failed ?? 0;
    this.avg = { ...s?.avg };
    this.month = { ...s?.month };
    this.nextId = s?.nextId ?? 1;
    this.publish();
  }

  private build(): ContractSnapshot {
    return { offers: this.offers, active: this.active, rep: this.rep, filled: this.filled, failed: this.failed };
  }

  private publish(): void {
    this.snap = this.build();
    for (const l of this.listeners) l();
  }
}
