/**
 * mine — the INSIDE of a coal mine: a shaft, and galleries dug from it to the
 * seams on its two sides. A mine starts empty and gives nothing: coal comes
 * from what the player has built.
 *
 *   ⛏️ miners cut a seam → 🛒 carts take it to the shaft → 🛗 the lift brings it up → the stops
 *
 * The weakest of the three decides (`report`). Seams run out, so the mine goes
 * deeper and deeper: the ground is endless downwards, made TERRITORY rows at a
 * time from the mine's own seed (the same mine always has the same ground, so
 * loading a save doesn't re-roll it). Each territory has to be bought; it
 * always holds more coal than it costs. What was bought stays: from an
 * exhausted gallery everything goes back to `store` and is free to use again.
 *
 * Besides coal there are POCKETS: crystals or bones (money), nothing — or
 * water: an alarm, and nobody works until it is pumped out. A test drill tells
 * the odds beforehand.
 *
 * Grid: a gallery is one row high; rows count downwards from 0. The shaft is
 * SHAFT_W columns wide; `a`, `len` … are distances from it, in cells. In every
 * territory there are LANES rows where galleries can run, on both sides.
 *
 * Pure TypeScript; mutable and observable (`subscribe`, `getVersion`). The
 * money is the caller's business: every order has its price asked first.
 */

import { MINE_UPGRADES, savedUpgrades } from './upgrades';

export type MineSide = 'L' | 'R';
/** Cells from the shaft to the edge of the ground. */
export const REACH: Record<MineSide, number> = { L: 8, R: 12 };
export const SHAFT_W = 2;
/** Rows in a territory. */
export const TERRITORY = 10;
/** Metres of depth a row stands for. */
export const ROW_M = 12;
/** Seconds in a month (rates and seconds: production.ts). */
const MONTH = 30;

export type GearKind = 'miner' | 'cart' | 'fan' | 'cutter' | 'engine' | 'pump';
/** What goes into a gallery. */
export type PlacedKind = Exclude<GearKind, 'pump'>;
export interface GearDef {
  label: string;
  icon: string;
  cost: number;
  /** A month, while it works for the mine. */
  wage: number;
  hint: string;
}
export const GEAR: Record<GearKind, GearDef> = {
  miner: { label: 'Bányász', icon: '⛏️', cost: 150, wage: 20, hint: 'Kivágja a szenet. Tedd egy járatba, ami eléri a telepet.' },
  cart: { label: 'Csille', icon: '🛒', cost: 250, wage: 4, hint: 'Az aknához viszi a szenet. Hosszú járatba több kell. (A fejtőgéphez nem kell: az szalagra rak.)' },
  fan: { label: 'Szellőző', icon: '🌬️', cost: 500, wage: 12, hint: 'Levegőt visz a távoli járatba: enélkül ott a bányászok alig bírnak dolgozni.' },
  pump: { label: 'Szivattyú', icon: '💧', cost: 600, wage: 15, hint: 'Kiszivattyúzza a vizet. Mélyebben több kell.' },
  engine: { label: 'Mozdony', icon: '🚂', cost: 1200, wage: 18, hint: 'Húzza a csilléket: ott kétszer annyit visznek.' },
  cutter: { label: 'Fejtőgép', icon: '🚜', cost: 2500, wage: 45, hint: 'Több mint három bányász munkáját végzi el, és a saját szalagja viszi a szenet az aknához: nem kell hozzá csille, sem levegő.' },
};
export const REST = { label: 'Pihenő', icon: '🛏️', cost: 700, wage: 10, hint: 'Egy meleg szoba: mindenki 10%-kal gyorsabban dolgozik.' } as const;
export const DRILL_PRICE = 250;
/** Of its price: mending a machine the water ruined. */
export const REPAIR = 1 / 3;

/** Units a month: a miner, a cutting machine. */
export const MINER_RATE = 6;
export const CUTTER_RATE = 20;
/** What the belt behind a cutting machine can take (more than anybody can cut there). */
export const BELT_RATE = 60;
export const REST_SPEED = 1.1;
export const CREW_SPEED = 1.15;
/** Miners' places in a gallery (a cutting machine takes two). */
export const FACE_ROOM = 4;
/** Work without enough air. */
const STUFFY = 0.35;
/** Digging: cells / rows a second. */
const DIG_SPEED = 0.5;
const SINK_SPEED = 0.4;
/** The water comes / goes (rows a second): for each missing pump / each pump. */
const WATER_IN = 0.006;
const WATER_OUT = 0.06;
/** Machines are ruined after this long under water (s = days). */
export const DROWN_TIME = 10;
/** What is taken away a month is a mean over about this long (s): three months. */
const SENT_OVER = 90;
/** Less than this a month taken away: as good as nobody comes. */
const HARDLY = 0.5;

/** Months left when the player is told (alerts.ts). */
export const SOON = 6;
export const VERY_SOON = 2;

export const digPrice = (row: number) => 60 + 4 * row;
export const sinkPrice = (row: number) => 120 + 12 * row;
/** Price of the lift's next level, and what a lift of level `k` brings up a month from a mean depth of `row`. */
export const liftPrice = (k: number) => 400 + 800 * k;
export const liftWage = (k: number) => 20 * k;
export const liftRate = (k: number, row: number) => (24 * k ** 1.2) / (1 + row / 30);
export const territoryPrice = (t: number) => 3500 + 1500 * t;
/** Coal in a territory (the first one holds the starting seam). */
export const territoryCoal = (t: number) => (t === 0 ? 1100 : 1100 + 400 * t);
/** One cart's units a month in a gallery `reach` cells long. */
export const cartRate = (reach: number) => 260 / (5 + reach);

// ---------------------------------------------------------------- the ground

export type Theme = 'clay' | 'sand' | 'slate' | 'crystal' | 'hot';
const THEMES: readonly Theme[] = ['clay', 'sand', 'slate', 'crystal', 'hot'];
export const THEME_NAME: Record<Theme, string> = { clay: 'Agyag', sand: 'Homokkő', slate: 'Pala', crystal: 'Kristályos réteg', hot: 'Forró kőzet' };

export type Holds = 'crystal' | 'bones' | 'water' | 'nothing';
export type OddsKind = 'hollow' | 'damp' | 'chalk' | 'glint';
/** What a drill can tell; what is really there was drawn with these very odds. */
export const ODDS: Record<OddsKind, { label: string; odds: Record<Holds, number> }> = {
  hollow: { label: 'Üregesen kong', odds: { crystal: 25, bones: 0, water: 20, nothing: 55 } },
  damp: { label: 'Nedves a kőzet', odds: { crystal: 40, bones: 0, water: 50, nothing: 10 } },
  chalk: { label: 'Mészkő, kagylókkal', odds: { crystal: 0, bones: 40, water: 10, nothing: 50 } },
  glint: { label: 'Csillog a fúrómag', odds: { crystal: 55, bones: 0, water: 25, nothing: 20 } },
};

export interface Feature {
  readonly id: string;
  readonly kind: 'seam' | 'pocket';
  readonly side: MineSide;
  readonly row: number;
  /** From `a` cells off the shaft, `n` cells long. */
  readonly a: number;
  readonly n: number;
  /** A seam's coal, and its height in cells (from the gallery's floor). */
  readonly coal: number;
  readonly high: number;
  /** A pocket's odds and what it really holds (the player must not be told before it is opened). */
  readonly odds?: OddsKind;
  readonly holds?: Holds;
  /** Money for it. */
  readonly worth?: number;
}
export interface Ground {
  readonly theme: Theme;
  /** Rows (of the whole mine) where galleries can run. */
  readonly lanes: readonly number[];
  readonly features: readonly Feature[];
}

function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Territory `t` of the mine with this seed (always the same). */
export function groundAt(seed: number, t: number): Ground {
  const rnd = random(Math.imul(seed ^ 0x9e3779b9, 31) + t * 7919);
  const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const local = t === 0 ? [1, 3, 6, 8] : [[1, 3, 6, 8], [1, 4, 6, 8], [1, 3, 5, 8]][int(0, 2)];
  const lanes = local.map((r) => t * TERRITORY + r);
  const theme = t < THEMES.length ? THEMES[t] : THEMES[int(1, THEMES.length - 1)];
  const features: Feature[] = [];
  // The very first seam is close, and easy to find.
  if (t === 0) features.push({ id: '0:0', kind: 'seam', side: 'R', row: lanes[0], a: 3, n: 5, coal: 420, high: 0.95 });
  /** Free lanes: [side, row, first free cell]. (The rest room's stays free.) */
  const free: Array<[MineSide, number, number]> = [];
  for (const row of lanes) for (const side of ['L', 'R'] as const) if (t > 0 || row !== lanes[0]) free.push([side, row, 2]);
  for (let i = free.length - 1; i > 0; i--) {
    const j = int(0, i);
    [free[i], free[j]] = [free[j], free[i]];
  }
  const seams = t === 0 ? 2 : 4;
  // The deeper rows hold more; together exactly what the territory promises.
  const picked = free.slice(0, seams), weight = picked.map(([, row]) => 0.7 + rnd() * 0.6 + ((row % TERRITORY) / TERRITORY) * 0.6);
  const all = weight.reduce((a, b) => a + b, 0), coal = territoryCoal(t) - (t === 0 ? 420 : 0);
  picked.forEach(([side, row], i) => {
    const amount = Math.round((coal * weight[i]) / all);
    const n = Math.min(side === 'L' ? 5 : 6, int(3, 5) + (amount > 500 ? 1 : 0)), a = int(1, REACH[side] - n - (side === 'R' ? 2 : 0));
    features.push({ id: `${t}:${features.length}`, kind: 'seam', side, row, a, n, coal: amount, high: Math.min(row % TERRITORY === 1 ? 1.05 : 1.6, 0.85 + amount / 700) });
    free[i][2] = a + n + 1;
  });
  const kinds: OddsKind[] = t === 0 ? ['hollow', 'chalk'] : t < 2 ? ['hollow', 'damp', 'chalk'] : ['hollow', 'damp', 'chalk', 'glint'];
  let pockets = t === 0 ? 2 : int(2, 3);
  // Empty lanes first, then behind the seams.
  for (const [side, row, from] of [...free.slice(seams), ...free.slice(0, seams)]) {
    if (!pockets) break;
    const n = int(2, 4);
    if (REACH[side] - from < n) continue;
    pockets--;
    const a = int(from, REACH[side] - n), odds = kinds[int(0, kinds.length - 1)];
    let roll = rnd() * 100, holds: Holds = 'nothing';
    for (const [h, p] of Object.entries(ODDS[odds].odds) as Array<[Holds, number]>) {
      if (roll < p) {
        holds = h;
        break;
      }
      roll -= p;
    }
    const worth = holds === 'crystal' ? 3000 + 1000 * t : holds === 'bones' ? 1500 + 500 * t : 0;
    features.push({ id: `${t}:${features.length}`, kind: 'pocket', side, row, a, n, coal: 0, high: 1.5, odds, holds, worth: Math.round((worth * (0.8 + rnd() * 0.6)) / 100) * 100 });
  }
  return { theme, lanes, features };
}

// ---------------------------------------------------------------- the mine

export interface Gallery {
  side: MineSide;
  row: number;
  /** Dug so far, and as far as it is ordered (cells). */
  len: number;
  goal: number;
  miner: number;
  cart: number;
  fan: number;
  cutter: number;
  engine: number;
  /** Of its machines: ruined by water. */
  broken: { fan: number; cutter: number; engine: number };
}
export const PLACED: readonly PlacedKind[] = ['miner', 'cart', 'fan', 'engine', 'cutter'];
const MACHINES = ['fan', 'cutter', 'engine'] as const;

export interface MineSave {
  seed: number;
  owned: number;
  shaft: number;
  shaftGoal: number;
  galleries: Gallery[];
  /** Coal taken from the seams, by id. */
  taken: Record<string, number>;
  drilled: string[];
  opened: string[];
  store: Partial<Record<GearKind, number>>;
  lift: number;
  pumps: number;
  rest: boolean;
  water: number;
  alarm: boolean;
  wet: number;
  mined: number;
  /** Bought upgrades (not in saves from when the level brought them). */
  upgrades?: string[];
  /** Taken away lately: the sum, over how many seconds. */
  sent?: [number, number];
}

/** News from below. */
export interface MineEvent {
  kind: 'crystal' | 'bones' | 'water' | 'nothing' | 'pumped' | 'empty' | 'ruined';
  icon: string;
  text: string;
  /** Money for a find (whoever listens has to book it). */
  money: number;
  tone: 'good' | 'warn' | 'bad';
  row: number;
}

/** What a gallery does just now. */
export interface GalleryReport {
  /** Units a month its crew could cut / its carts could take. */
  cut: number;
  haul: number;
  fansNeeded: number;
  /** What it digs now: the seam at its end. */
  seam: Feature | null;
  left: number;
  /** Months until the seam runs out, by what is really taken away (null: not being dug, or nobody comes for it). */
  months: number | null;
  flooded: boolean;
  /** Why it does less than it could. */
  why: string | null;
}

export type MineState = 'setup' | 'alarm' | 'flood' | 'nostop' | 'full' | 'work';
export interface MineReport {
  state: MineState;
  /** Of the first mine's four steps (gallery, miner, cart, lift): how many are done. */
  step: number;
  /** Units a month: what the miners cut, the carts take, the lift brings up; and what comes out of it. */
  cut: number;
  haul: number;
  lift: number;
  out: number;
  slow: 'cut' | 'haul' | 'lift';
  /** Coal left in the seams being dug / in all the seams of the bought ground. */
  digging: number;
  left: number;
  /** Coal in seams a gallery has reached, but nobody works there. */
  waiting: number;
  /** Units a month really taken away lately (null: nobody has come yet). */
  hauled: number | null;
  /** Months the seams being dug last, by what is really taken away (null: none is dug, or nobody comes for it). */
  months: number | null;
  /** A gallery with a crew is on its way to a seam. */
  coming: boolean;
  pumpsNeeded: number;
  wages: number;
}

type Listener = () => void;
const keyOf = (side: MineSide, row: number) => `${side}${row}`;

export class MineSim {
  /** Territories bought. */
  owned = 1;
  /** Rows the shaft is deep; ordered depth. */
  shaft = 2;
  shaftGoal = 2;
  readonly galleries = new Map<string, Gallery>();
  store: Partial<Record<GearKind, number>> = {};
  lift = 0;
  pumps = 0;
  rest = false;
  /** Height of the water in the shaft (rows from its bottom). */
  water = 0;
  /** A pocket of water broke in: nobody works until it is out. */
  alarm = false;
  /** Units brought up so far. */
  mined = 0;
  /** Coal is coming up just now (for the picture and the sounds). */
  running = false;
  /** Told of finds, floods … (production.ts passes them on). */
  onEvent: ((e: MineEvent) => void) | null = null;
  /** The last few of them (not saved). */
  news: Array<MineEvent & { id: number }> = [];

  private taken = new Map<string, number>();
  private readonly drilled = new Set<string>();
  private readonly opened = new Set<string>();
  private grounds = new Map<number, Ground>();
  private carry = 0;
  /** Seconds machines have stood under water. */
  private wet = 0;
  private stops = true;
  private room = true;
  /** Bought for good (upgrades.ts). */
  upgrades = new Set<keyof typeof MINE_UPGRADES>();
  /** Taken away, a decaying sum (see `hauled`), and for how long it has been counted (s; null: nobody has come yet). */
  private sent = 0;
  private sentFor: number | null = null;
  private version = 0;
  private nextNews = 1;
  private readonly listeners = new Set<Listener>();

  constructor(readonly seed: number) {}

  // ------------------------------------------------------------ the ground

  ground(t: number): Ground {
    let g = this.grounds.get(t);
    if (!g) this.grounds.set(t, (g = groundAt(this.seed, t)));
    return g;
  }
  /** Rows with galleries, in the bought ground. */
  lanes(): number[] {
    return Array.from({ length: this.owned }, (_, t) => this.ground(t).lanes).flat();
  }
  /** The things along a lane, from the shaft outwards. */
  along(side: MineSide, row: number): Feature[] {
    return this.ground(Math.floor(row / TERRITORY)).features.filter((f) => f.side === side && f.row === row).sort((p, q) => p.a - q.a);
  }
  feature(id: string): Feature | null {
    return this.ground(Number(id.split(':')[0])).features.find((f) => f.id === id) ?? null;
  }
  /** Coal left in a seam. */
  left(f: Feature): number {
    return Math.max(0, f.coal - (this.taken.get(f.id) ?? 0));
  }
  isDrilled = (f: Feature) => this.drilled.has(f.id);
  isOpen = (f: Feature) => this.opened.has(f.id);
  gallery(side: MineSide, row: number): Gallery | null {
    return this.galleries.get(keyOf(side, row)) ?? null;
  }
  /** The next thing a gallery runs into: a seam with coal in it, or an unopened pocket. */
  next(side: MineSide, row: number): Feature | null {
    return this.along(side, row).find((f) => (f.kind === 'seam' ? this.left(f) > 0 : !this.opened.has(f.id))) ?? null;
  }
  /** The seam a gallery has got to (its crew can work), or null. */
  face(g: Gallery): Feature | null {
    const f = this.next(g.side, g.row);
    return f && f.kind === 'seam' && g.len >= f.a - 1e-6 ? f : null;
  }
  /** The seam it is dug towards, or has got to. */
  private target(g: Gallery): Feature | null {
    const f = this.next(g.side, g.row);
    return f && f.kind === 'seam' && Math.max(g.goal, g.len) >= f.a - 1e-6 ? f : null;
  }

  // ------------------------------------------------------------ digging

  /**
   * A gallery along `row` to cell `to`: how far it can go for now, its price
   * (with the shaft down to it) — or why not.
   */
  planDig(side: MineSide, row: number, to: number): { to: number; cost: number; why: string | null; pocket: Feature | null; seam: Feature | null } {
    const no = (why: string) => ({ to: 0, cost: 0, why, pocket: null, seam: null });
    if (row >= this.owned * TERRITORY) return no('Ez a terület még nem a tiéd');
    if (!this.lanes().includes(row)) return no('Itt nem lehet járat');
    if (row === this.ground(0).lanes[0] && side === 'L') return no('Itt a pihenő helye');
    const g = this.gallery(side, row), from = g ? Math.max(g.goal, g.len) : 0;
    const f = this.next(side, row);
    if (f?.kind === 'seam' && from >= f.a - 1e-6) return no('Itt a telep: tegyél ide bányászt');
    let end = Math.max(1, Math.min(REACH[side], Math.ceil(to)));
    let pocket: Feature | null = null, seam: Feature | null = null;
    if (f && end > f.a - (f.kind === 'seam' ? 1 : 0)) {
      if (f.kind === 'seam') {
        end = f.a;
        seam = f;
      } else {
        end = f.a + f.n;
        pocket = f;
      }
    }
    if (end <= from + 1e-6) return no(from >= REACH[side] ? 'Itt a terület széle' : 'Ez már ki van ásva');
    let cost = Math.ceil(end - from) * digPrice(row);
    for (let r = Math.max(this.shaftGoal, 0); r <= row; r++) cost += sinkPrice(r);
    return { to: end, cost: Math.round(cost), why: null, pocket, seam };
  }

  /** Order it (`now`: it is there at once). */
  dig(side: MineSide, row: number, to: number, now = false): boolean {
    const p = this.planDig(side, row, to);
    if (p.why) return false;
    this.shaftGoal = Math.max(this.shaftGoal, row + 1);
    let g = this.gallery(side, row);
    if (!g) this.galleries.set(keyOf(side, row), (g = { side, row, len: 0, goal: 0, miner: 0, cart: 0, fan: 0, cutter: 0, engine: 0, broken: { fan: 0, cutter: 0, engine: 0 } }));
    g.goal = p.to;
    if (now) {
      this.shaft = this.shaftGoal;
      g.len = p.to;
    }
    this.touch();
    return true;
  }

  buyTerritory(): void {
    this.owned++;
    this.touch();
  }

  /** Why a pocket can't be drilled, or null. */
  drillProblem(f: Feature): string | null {
    if (f.kind !== 'pocket' || this.opened.has(f.id)) return 'Itt nincs mit megfúrni';
    if (Math.floor(f.row / TERRITORY) >= this.owned) return 'Ez a terület még nem a tiéd';
    return this.drilled.has(f.id) ? 'Ezt már megfúrtad' : null;
  }
  drill(f: Feature): void {
    this.drilled.add(f.id);
    this.touch();
  }

  // ------------------------------------------------------------ gear

  /** What the next one costs: nothing while there is one in the store. */
  priceOf(kind: GearKind): number {
    return (this.store[kind] ?? 0) > 0 ? 0 : GEAR[kind].cost;
  }
  /** Why it can't go into this gallery, or null. */
  addProblem(kind: PlacedKind, g: Gallery): string | null {
    if ((kind === 'miner' || kind === 'cutter') && g.miner + g.cutter * 2 + (kind === 'cutter' ? 2 : 1) > FACE_ROOM) return 'Itt már nem fér el több';
    if ((kind === 'cutter' || kind === 'engine') && g[kind]) return 'Egy járatba egy elég';
    if (g.cutter && (kind === 'cart' || kind === 'engine')) return 'A fejtőgép szalagja viszi el a szenet';
    if (kind === 'fan' ? g.fan >= 4 : kind === 'cart' && g.cart >= 6) return 'Itt már nem fér el több';
    if (!this.target(g)) return this.next(g.side, g.row)?.kind === 'seam' ? 'Ez a járat még nem éri el a telepet' : 'Ebben a járatban nincs szén';
    return null;
  }
  add(kind: PlacedKind, g: Gallery): boolean {
    if (this.addProblem(kind, g)) return false;
    this.use(kind);
    g[kind]++;
    this.clear(g);
    this.touch();
    return true;
  }
  /** Behind a cutting machine there is a belt: carts and engine go to the store, and without miners the fans too. */
  private clear(g: Gallery): void {
    if (!g.cutter) return;
    for (const k of ['cart', 'engine', 'fan'] as const) {
      if (k === 'fan' && g.miner) continue;
      if (g[k]) this.store[k] = (this.store[k] ?? 0) + g[k];
      g[k] = 0;
      if (k !== 'cart') g.broken[k] = 0;
    }
  }
  /** Back into the store. */
  remove(kind: PlacedKind, g: Gallery): boolean {
    // (A ruined machine is kept in place until it is mended.)
    const whole = g[kind] - (kind === 'miner' || kind === 'cart' ? 0 : g.broken[kind]);
    if (whole <= 0) return false;
    g[kind]--;
    this.store[kind] = (this.store[kind] ?? 0) + 1;
    this.touch();
    return true;
  }
  addPump(): void {
    this.use('pump');
    this.pumps++;
    this.touch();
  }
  addRest(): void {
    this.rest = true;
    this.touch();
  }
  raiseLift(): void {
    this.lift++;
    this.touch();
  }
  repairCost(g: Gallery): number {
    return Math.round(MACHINES.reduce((a, k) => a + g.broken[k] * GEAR[k].cost, 0) * REPAIR);
  }
  repair(g: Gallery): void {
    for (const k of MACHINES) g.broken[k] = 0;
    this.touch();
  }
  private use(kind: GearKind): void {
    const n = this.store[kind] ?? 0;
    if (n > 0) this.store[kind] = n - 1;
  }

  // ------------------------------------------------------------ how it goes

  /** Pumps needed for the mine to stay dry. */
  pumpsNeeded(depth = this.shaftGoal): number {
    return Math.floor((depth + 1) / 8);
  }
  fansNeeded(g: Pick<Gallery, 'side' | 'row'> & { goal: number; len: number }): number {
    const f = this.next(g.side, g.row), end = f?.kind === 'seam' ? f.a + f.n : Math.max(g.goal, g.len);
    const hot = this.ground(Math.floor(g.row / TERRITORY)).theme === 'hot' ? 1 : 0;
    return Math.min(3, Math.max(0, Math.ceil((end + g.row / 2 - 9) / 14)) + hot);
  }
  /** The row the water stands at (its surface; Infinity: dry). */
  waterRow(): number {
    return this.water > 0.02 ? this.shaft - this.water : Infinity;
  }
  flooded(g: Pick<Gallery, 'row'>): boolean {
    return this.waterRow() < g.row + 0.75;
  }
  private speed(): number {
    return (this.rest ? REST_SPEED : 1) * (this.upgrades.has('crew') ? CREW_SPEED : 1);
  }

  /** Units a month cut in a gallery (only people need air), and what can be taken to the shaft (`reach`: its length). */
  private rates(g: Gallery, reach: number): { cut: number; haul: number; stuffy: boolean } {
    const cutter = g.cutter - g.broken.cutter, stuffy = g.miner > 0 && g.fan - g.broken.fan < this.fansNeeded(g);
    return {
      cut: (g.miner * MINER_RATE * (stuffy ? STUFFY : 1) + cutter * CUTTER_RATE) * this.speed(),
      haul: cutter > 0 ? BELT_RATE : g.cart * cartRate(reach) * (g.engine - g.broken.engine > 0 ? 2 : 1),
      stuffy,
    };
  }

  galleryReport(g: Gallery): GalleryReport {
    const seam = this.face(g), to = this.target(g), fansNeeded = this.fansNeeded(g), flooded = this.flooded(g);
    const { cut, haul, stuffy } = this.rates(g, to ? to.a + to.n : Math.max(g.goal, 1));
    const left = seam ? this.left(seam) : 0;
    const pace = seam && !flooded ? this.paceOf(cut, haul) : 0;
    const why = flooded
      ? 'Víz alatt áll'
      : this.repairCost(g) > 0
        ? 'Tönkrement gép: javítsd meg'
        : g.len < g.goal - 1e-6
          ? null
          : !seam
            ? null
            : !g.miner && !g.cutter
              ? 'Nincs, aki kivágja a szenet'
              : !g.cart && !g.cutter
                ? 'Nincs csille, ami elvinné'
                : stuffy
                  ? `Kevés a levegő: kell ${fansNeeded > 1 ? `${fansNeeded} szellőző` : 'egy szellőző'}`
                  : null;
    return { cut, haul, fansNeeded, seam, left, months: this.lasts(left, pace), flooded, why };
  }

  /** Months `coal` lasts where `pace` a month could come out: while the stops are full nobody digs, so only what is taken away counts. */
  private lasts(coal: number, pace: number): number | null {
    const { sum, lift } = this.flow(), out = Math.min(sum, lift), sent = this.hauled();
    if (pace <= 0 || out <= 0 || sent === null || sent < HARDLY) return null;
    return coal / (pace * Math.min(1, sent / out));
  }

  /** Units a month a gallery can give, its share of the lift taken into account. */
  private paceOf(cut: number, haul: number): number {
    const { sum, lift } = this.flow();
    const own = Math.min(cut, haul);
    return sum > lift ? (own * lift) / sum : own;
  }

  /** Units a month: all the galleries' (each the less of its crew and carts), the lift's. */
  private flow(): { parts: Array<{ g: Gallery; seam: Feature; own: number }>; cut: number; sum: number; lift: number } {
    const parts: Array<{ g: Gallery; seam: Feature; own: number }> = [];
    let cutAll = 0, sum = 0, deep = 0;
    for (const g of this.galleries.values()) {
      const seam = this.face(g);
      if (!seam || this.flooded(g)) continue;
      const { cut, haul } = this.rates(g, seam.a + seam.n), own = Math.min(cut, haul);
      cutAll += cut;
      sum += own;
      deep += own * g.row;
      if (own > 0) parts.push({ g, seam, own });
    }
    return { parts, cut: cutAll, sum, lift: this.lift ? liftRate(this.lift, sum > 0 ? deep / sum : 1) : 0 };
  }

  report(): MineReport {
    const { parts, cut, sum, lift } = this.flow();
    let haul = 0, digging = 0, waiting = 0, left = 0;
    const gs = [...this.galleries.values()];
    for (const g of gs) {
      const seam = this.face(g);
      if (!seam) continue;
      haul += this.galleryReport(g).haul;
      if (!parts.some((p) => p.g === g)) waiting += this.left(seam);
    }
    for (const p of parts) digging += this.left(p.seam);
    for (let t = 0; t < this.owned; t++) for (const f of this.ground(t).features) left += this.left(f);
    const out = Math.min(sum, lift);
    const step = !gs.some((g) => this.target(g)) ? 0 : !gs.some((g) => g.miner + g.cutter) ? 1 : !gs.some((g) => g.cart + g.cutter) ? 2 : !this.lift ? 3 : 4;
    return {
      // (Once coal has come up, the first steps are not to be explained again.)
      state: step < 4 && !(this.lift && this.mined > 0) ? 'setup' : this.alarm ? 'alarm' : this.pumps < this.pumpsNeeded() ? 'flood' : !this.stops ? 'nostop' : !this.room ? 'full' : 'work',
      step,
      cut,
      haul,
      lift,
      out,
      slow: lift < sum - 0.01 ? 'lift' : sum < cut * 0.98 ? 'haul' : 'cut',
      digging,
      left,
      waiting,
      hauled: this.hauled(),
      months: this.lasts(digging, out),
      coming: gs.some((g) => g.miner + g.cutter > 0 && !this.face(g) && !!this.target(g)),
      pumpsNeeded: this.pumpsNeeded(),
      wages: this.wages(),
    };
  }

  /** What the people and the machines cost a month (what lies in the store costs nothing). */
  wages(): number {
    let n = liftWage(this.lift) + this.pumps * GEAR.pump.wage + (this.rest ? REST.wage : 0);
    for (const g of this.galleries.values()) for (const k of PLACED) n += g[k] * GEAR[k].wage;
    return n;
  }

  // ------------------------------------------------------------ time

  /**
   * `dt` seconds go by. `stops`: somebody can take the coal; `room`: they have
   * place for it. Returns the whole units that came up.
   */
  tick(dt: number, stops: boolean, room: boolean): number {
    if (this.sentFor !== null) {
      this.sent *= Math.exp(-dt / SENT_OVER);
      this.sentFor += dt;
    }
    this.stops = stops;
    this.room = room;
    let changed = false;
    if (!this.alarm) {
      if (this.shaft < this.shaftGoal) {
        this.shaft = Math.min(this.shaftGoal, this.shaft + SINK_SPEED * dt);
        changed = true;
      }
      for (const g of this.galleries.values()) {
        if (g.len >= g.goal - 1e-6 || this.shaft < g.row + 1 || this.flooded(g)) continue;
        g.len = Math.min(g.goal, g.len + DIG_SPEED * dt);
        const f = this.next(g.side, g.row);
        if (f && f.kind === 'pocket' && g.len >= f.a) this.open(f, g);
        changed = true;
      }
    }
    this.tickWater(dt);
    let units = 0;
    this.running = false;
    if (!this.alarm && this.lift && stops && room) {
      const { parts, sum, lift } = this.flow();
      if (sum > 0) {
        this.running = true;
        const k = (Math.min(1, lift / sum) * dt) / MONTH;
        for (const { g, seam, own } of parts) {
          const n = Math.min(this.left(seam), own * k);
          this.taken.set(seam.id, (this.taken.get(seam.id) ?? 0) + n);
          this.carry += n;
          const left = this.left(seam);
          g.len = seam.a + seam.n * (1 - left / seam.coal);
          g.goal = Math.max(g.goal, g.len);
          if (left <= 1e-6) this.exhaust(seam, g);
        }
        units = Math.floor(this.carry + 1e-9);
        this.carry -= units;
        this.mined += units;
      }
    }
    if (changed) this.touch();
    return units;
  }

  /** Units a second it would give if there were room for them (production.ts judges the service by it). */
  pace(): number {
    if (this.alarm) return 0;
    const { sum, lift } = this.flow();
    return Math.min(sum, lift) / MONTH;
  }

  private open(f: Feature, g: Gallery): void {
    this.opened.add(f.id);
    g.len = Math.max(g.len, f.a + f.n);
    g.goal = Math.max(g.goal, g.len);
    const money = f.worth ?? 0, usd = `$${money.toLocaleString('hu-HU')}`, row = f.row;
    if (f.holds === 'crystal') this.tell({ kind: 'crystal', icon: '💎', text: `Kristálybarlang! ${usd}`, money, tone: 'good', row });
    else if (f.holds === 'bones') this.tell({ kind: 'bones', icon: '🦕', text: `Őslénycsontok! A múzeum ${usd}-t fizet értük`, money, tone: 'good', row });
    else if (f.holds === 'water') {
      this.alarm = true;
      // (It runs down to the bottom of the shaft.)
      this.water = Math.max(this.water, Math.min(this.shaft - 0.5, this.water + 2.5 + Math.floor(f.row / TERRITORY) * 0.5));
      this.tell({ kind: 'water', icon: '🌊', text: this.pumps ? 'Vízbetörés! Áll a munka, amíg ki nem szivattyúzzák' : 'Vízbetörés! Vegyél szivattyút: addig áll a bánya', money: 0, tone: 'bad', row });
    } else this.tell({ kind: 'nothing', icon: '🪨', text: 'Az üreg üres: itt nem volt semmi', money: 0, tone: 'warn', row });
  }

  private exhaust(seam: Feature, g: Gallery): void {
    this.taken.set(seam.id, seam.coal);
    g.len = seam.a + seam.n;
    g.goal = Math.max(g.goal, g.len);
    g.broken = { fan: 0, cutter: 0, engine: 0 };
    for (const k of PLACED) {
      if (g[k]) this.store[k] = (this.store[k] ?? 0) + g[k];
      g[k] = 0;
    }
    this.tell({ kind: 'empty', icon: '🪨', text: 'Kimerült egy széntelep. Ami ott dolgozott, a raktárban van: ingyen lerakhatod máshol', money: 0, tone: 'warn', row: seam.row });
    this.touch();
  }

  private tickWater(dt: number): void {
    const spare = this.pumps - this.pumpsNeeded(this.shaft), was = this.water;
    if (this.alarm) this.water -= this.pumps * WATER_OUT * dt;
    else if (spare < 0) this.water += -spare * WATER_IN * dt;
    else this.water -= (spare + 0.5) * WATER_OUT * dt;
    this.water = Math.max(0, Math.min(this.shaft - 0.5, this.water));
    if (this.alarm && this.water <= 0) {
      this.alarm = false;
      this.tell({ kind: 'pumped', icon: '✅', text: 'Kiszivattyúzták a vizet: folytatódik a munka', money: 0, tone: 'good', row: 0 });
    }
    if (was === this.water) return;
    // Machines standing in it too long are ruined.
    const under = [...this.galleries.values()].filter((g) => this.flooded(g) && MACHINES.some((k) => g[k] > g.broken[k]));
    this.wet = under.length ? this.wet + dt : 0;
    if (this.wet < DROWN_TIME) return;
    this.wet = 0;
    for (const g of under) for (const k of MACHINES) g.broken[k] = g[k];
    this.tell({ kind: 'ruined', icon: '🔧', text: 'A víz tönkretett néhány gépet: a járatnál megjavíttathatod', money: 0, tone: 'bad', row: under[0].row });
    this.touch();
  }

  private tell(e: MineEvent): void {
    this.news = [...this.news, { ...e, id: this.nextNews++ }].slice(-3);
    this.onEvent?.(e);
    this.touch();
  }

  // ------------------------------------------------------------ a ready mine

  /**
   * Set up galleries, crews, carts … until the mine gives about `want` units a
   * month, on the easiest seams not yet dug (`now`: dug at once). Returns the
   * price of it all. Only for mines of old saves, the automatic player and the
   * tests: the player builds their mine by hand.
   */
  settle(want: number, now = false): number {
    let cost = 0;
    const buy = (kind: GearKind) => (cost += this.priceOf(kind));
    const planned = () => {
      let own = 0, deep = 0;
      for (const g of this.galleries.values()) {
        const f = this.target(g);
        if (!f) continue;
        const { cut, haul } = this.rates({ ...g, fan: 9 }, f.a + f.n), n = Math.min(cut, haul);
        own += n;
        deep += n * g.row;
      }
      return { own, row: own > 0 ? deep / own : 1 };
    };
    const seams = Array.from({ length: this.owned }, (_, t) => this.ground(t).features)
      .flat()
      .filter((f) => f.kind === 'seam' && this.left(f) > 0 && this.next(f.side, f.row) === f)
      .sort((p, q) => p.row * 2 + p.a - q.row * 2 - q.a);
    for (const f of seams) {
      if (planned().own >= want - 0.5) break;
      const plan = this.planDig(f.side, f.row, f.a);
      if (!plan.why) {
        cost += plan.cost;
        this.dig(f.side, f.row, f.a, now);
      }
      const g = this.gallery(f.side, f.row);
      if (!g) continue;
      if (want - planned().own > MINER_RATE * 3 && !this.addProblem('cutter', g)) {
        buy('cutter');
        this.add('cutter', g);
      }
      const crew = () => (g.miner * MINER_RATE + g.cutter * CUTTER_RATE) * this.speed(), haul = () => (g.cutter ? BELT_RATE : g.cart * cartRate(f.a + f.n));
      for (const before = planned().own - Math.min(crew(), haul()); before + crew() < want - 0.5 && !this.addProblem('miner', g); ) {
        buy('miner');
        this.add('miner', g);
      }
      while (haul() < crew() - 0.5 && !this.addProblem('cart', g)) {
        buy('cart');
        this.add('cart', g);
      }
      while (g.miner && g.fan < this.fansNeeded(g)) {
        buy('fan');
        this.add('fan', g);
      }
    }
    while (this.pumps < this.pumpsNeeded()) {
      buy('pump');
      this.addPump();
    }
    for (let p = planned(); (!this.lift || liftRate(this.lift, p.row) < Math.min(p.own, want) - 0.5); p = planned()) {
      cost += liftPrice(this.lift + 1);
      this.raiseLift();
    }
    return cost;
  }
  /** The price of `settle(want)`, without doing it. */
  settlePrice(want: number): number {
    const m = MineSim.from(this.exportState());
    return m.settle(want);
  }

  // ------------------------------------------------------------ save, listeners

  exportState(): MineSave {
    return {
      seed: this.seed,
      owned: this.owned,
      shaft: this.shaft,
      shaftGoal: this.shaftGoal,
      galleries: [...this.galleries.values()].map((g) => ({ ...g, broken: { ...g.broken } })),
      taken: Object.fromEntries(this.taken),
      drilled: [...this.drilled],
      opened: [...this.opened],
      store: { ...this.store },
      lift: this.lift,
      pumps: this.pumps,
      rest: this.rest,
      water: this.water,
      alarm: this.alarm,
      wet: this.wet,
      mined: this.mined,
      upgrades: [...this.upgrades],
      ...(this.sentFor === null ? {} : { sent: [this.sent, this.sentFor] as [number, number] }),
    };
  }
  /** (`level`: the industry's, in a save from when there were levels.) */
  static from(s: MineSave, level = 1): MineSim {
    const m = new MineSim(s.seed);
    m.upgrades = savedUpgrades(MINE_UPGRADES, s.upgrades, level, { crew: 5 });
    if (s.sent) [m.sent, m.sentFor] = s.sent;
    m.owned = s.owned;
    m.shaft = s.shaft;
    m.shaftGoal = s.shaftGoal;
    for (const g of s.galleries) m.galleries.set(keyOf(g.side, g.row), { ...g, broken: { ...g.broken } });
    m.taken = new Map(Object.entries(s.taken));
    for (const id of s.drilled) m.drilled.add(id);
    for (const id of s.opened) m.opened.add(id);
    m.store = { ...s.store };
    m.lift = s.lift;
    m.pumps = s.pumps;
    m.rest = s.rest;
    m.water = s.water;
    m.alarm = s.alarm;
    m.wet = s.wet;
    m.mined = s.mined;
    // (Before 2026-12-28 a cutting machine needed carts and air too.)
    for (const g of m.galleries.values()) m.clear(g);
    return m;
  }

  buyUpgrade(k: keyof typeof MINE_UPGRADES): void {
    this.upgrades.add(k);
    this.touch();
  }
  /** Coal was taken away from the mine's stops (negative: brought back). */
  took(n: number): void {
    this.sent = Math.max(0, this.sent + n);
    this.sentFor ??= 0;
  }
  /** Coal really taken away a month, over the last few (null: nobody has come for it yet). */
  hauled(): number | null {
    if (this.sentFor === null) return null;
    // (The first loads count over a month at least.)
    return (this.sent / (SENT_OVER * (1 - Math.exp(-Math.max(MONTH, this.sentFor) / SENT_OVER)))) * MONTH;
  }
  /** Nothing has been built yet. */
  get empty(): boolean {
    return !this.galleries.size && !this.lift && !this.pumps && !this.rest && this.owned === 1 && !this.upgrades.size;
  }

  getVersion = (): number => this.version;
  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
  private touch(): void {
    this.version++;
    for (const l of this.listeners) l();
  }
}
