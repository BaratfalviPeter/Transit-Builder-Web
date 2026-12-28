/**
 * factory — the INSIDE of a factory: a hall with a grid where the player lays
 * out a furniture line, machines joined by belts:
 *
 *   planks → 🪚 saw → parts → 🦾 assembler → chair (→ 🎨 paint) → 📦 packer → box
 *
 * A factory starts empty and gives only what comes off its line: without a line
 * from the planks' pile to the loading bay its planks just pile up. What moves
 * on the belts is a LOAD of PLANKS_PER_LOAD planks; a box holds BOX_GOODS goods.
 *
 * Grid: tiles (x, z), FLOOR_W × FLOOR_D. Fixed places: the INTAKE (the planks'
 * pile and two belts bringing them in) and the BAY (boxes go in at PORT; from
 * there they are the goods waiting at the factory's stops). A machine is 2 long
 * and 3 wide: goods go in at its back and out at its front, on the middle lane.
 *
 * Pure TypeScript; `FactoryFloor` holds one hall: its layout (immutable arrays,
 * observable) and what is running on it (mutable, read by the 3D view).
 */

import { ROT_DIR, type Rot } from './interior';
import { FACTORY_UPGRADES, savedUpgrades } from './upgrades';

export const FLOOR_W = 18;
export const FLOOR_D = 12;

export type PieceKind = 'belt' | 'split' | 'saw' | 'assembler' | 'paint' | 'packer' | 'sofa' | 'plant' | 'lamp';
export type MachineKind = 'saw' | 'assembler' | 'paint' | 'packer';
/** What a piece of work is just now. */
export type Stage = 'plank' | 'parts' | 'chair' | 'painted' | 'box' | 'finebox';

export interface PieceDef {
  label: string;
  icon: string;
  cost: number;
  /** Tiles along its direction, and across it. */
  size: readonly [number, number];
  hint: string;
}

export const PIECES: Record<PieceKind, PieceDef> = {
  belt: { label: 'Futószalag', icon: '➡️', cost: 10, size: [1, 1], hint: 'Húzd végig, merre menjen az anyag.' },
  split: { label: 'Elosztó', icon: '🔀', cost: 40, size: [1, 1], hint: 'Szétosztja az anyagot a belőle kivezető szalagok között (előre, balra, jobbra).' },
  saw: { label: 'Fűrész', icon: '🪚', cost: 350, size: [2, 3], hint: 'Deszkából alkatrészt vág.' },
  assembler: { label: 'Összeszerelő', icon: '🦾', cost: 500, size: [2, 3], hint: 'Alkatrészből széket rak össze.' },
  paint: { label: 'Festőkabin', icon: '🎨', cost: 600, size: [2, 3], hint: 'Kifesti a széket: a festett szék több árut ér.' },
  packer: { label: 'Csomagoló', icon: '📦', cost: 400, size: [2, 3], hint: 'Bedobozolja a széket. A dobozt vezesd a rakodóhoz.' },
  sofa: { label: 'Pihenősarok', icon: '🛋️', cost: 200, size: [2, 2], hint: 'Egy pihenősarok 10%-kal gyorsítja az egész műhelyt (a többi már csak szép).' },
  plant: { label: 'Növény', icon: '🪴', cost: 20, size: [1, 1], hint: 'Csak a hangulat miatt.' },
  lamp: { label: 'Állólámpa', icon: '💡', cost: 40, size: [1, 1], hint: 'Csak a hangulat miatt.' },
};

export interface Piece {
  readonly id: number;
  readonly kind: PieceKind;
  /** Its corner tile with the smallest x and z (as turned). */
  readonly x: number;
  readonly z: number;
  /** Its direction (goods leave this way). */
  readonly rot: Rot;
}

interface MachineDef {
  takes: readonly Stage[];
  makes: (s: Stage) => Stage;
  /** Seconds per piece. */
  seconds: number;
}
export const MACHINES: Record<MachineKind, MachineDef> = {
  saw: { takes: ['plank'], makes: () => 'parts', seconds: 2.5 },
  assembler: { takes: ['parts'], makes: () => 'chair', seconds: 3.75 },
  paint: { takes: ['chair'], makes: () => 'painted', seconds: 2 },
  packer: { takes: ['chair', 'painted'], makes: (s) => (s === 'painted' ? 'finebox' : 'box'), seconds: 1.25 },
};
/** Who works at a machine, and who loads the boxes: $ a month each (wages.ts). The paint booth runs by itself. */
export const FACTORY_WAGE = 25;
export const isMachine = (k: PieceKind): k is MachineKind => k in MACHINES;
export const STAGE_LABEL: Record<Stage, string> = { plank: 'deszka', parts: 'alkatrész', chair: 'szék', painted: 'festett szék', box: 'doboz', finebox: 'doboz' };

/** Planks in one load (what goes along the belts, and into one box). */
export const PLANKS_PER_LOAD = 2;
/** Goods in a box: plain / painted chairs. */
export const BOX_GOODS = { box: 3, finebox: 4 } as const;
/** Tiles a second. */
export const BELT_SPEED = 2;
/** Robots put the chairs together this many times as fast. */
export const ROBOT_SPEED = 1.5;
/** A forklift serves the hall: every machine is faster. */
export const FORKLIFT_SPEED = 1.25;
export const SOFA_SPEED = 1.1;
/** Seconds in a month (rates are shown a month). */
const MONTH = 30;

/** The planks' place (pile + the fixed belts), and the loading bay: [x0, z0, x1, z1]. */
export const INTAKE = [0, 1, 1, 3] as const;
export const BAY = [0, 8, 3, 11] as const;
/** Boxes go into the bay here (from its right or from above). */
export const PORT: readonly [number, number] = [3, 8];
const FIXED: readonly Piece[] = [
  { id: -1, kind: 'belt', x: 0, z: 3, rot: 0 },
  { id: -2, kind: 'belt', x: 1, z: 3, rot: 0 },
];

type Layout = ReadonlyArray<Omit<Piece, 'id'>>;
const belts = (rot: Rot, ...at: Array<[number, number]>): Layout => at.map(([x, z]) => ({ kind: 'belt', x, z, rot }));
/**
 * Two complete lines, one machine of each kind / two saws and assemblers. Never
 * offered to the player, who has to put their own together: they are for the
 * factories of old saves, the balance bot and the tests (see `settle`).
 */
export const STARTER: Layout = [
  { kind: 'belt', x: 2, z: 3, rot: 0 },
  { kind: 'saw', x: 3, z: 2, rot: 0 },
  ...[5, 6].map((x) => ({ kind: 'belt' as const, x, z: 3, rot: 0 as Rot })),
  { kind: 'assembler', x: 7, z: 2, rot: 0 },
  ...[9, 10, 11].map((x) => ({ kind: 'belt' as const, x, z: 3, rot: 0 as Rot })),
  ...[3, 4, 5, 6, 7].map((z) => ({ kind: 'belt' as const, x: 12, z, rot: 1 as Rot })),
  ...[12, 11, 10].map((x) => ({ kind: 'belt' as const, x, z: 8, rot: 2 as Rot })),
  { kind: 'packer', x: 8, z: 7, rot: 2 },
  ...[7, 6, 5, 4].map((x) => ({ kind: 'belt' as const, x, z: 8, rot: 2 as Rot })),
];
export const DOUBLE: Layout = [
  { kind: 'split', x: 2, z: 3, rot: 0 },
  ...belts(1, [2, 4], [2, 5]),
  ...belts(0, [2, 6]),
  ...([2, 5] as const).flatMap((z): Layout => [
    ...belts(0, [3, z + 1], [6, z + 1], [9, z + 1]),
    { kind: 'saw', x: 4, z, rot: 0 },
    { kind: 'assembler', x: 7, z, rot: 0 },
  ]),
  ...belts(1, [10, 3], [10, 4], [10, 5], [10, 6], [10, 7], [10, 8]),
  ...belts(2, [10, 9], [7, 9], [6, 9], [5, 9]),
  { kind: 'packer', x: 8, z: 8, rot: 2 },
  ...belts(3, [4, 9]),
  ...belts(2, [4, 8]),
];

/** Its tiles in x and z, as turned. */
export function sizeOf(kind: PieceKind, rot: Rot): [number, number] {
  const [l, w] = PIECES[kind].size;
  return rot % 2 ? [w, l] : [l, w];
}
export function tilesOf(p: Pick<Piece, 'kind' | 'x' | 'z' | 'rot'>): Array<[number, number]> {
  const [w, d] = sizeOf(p.kind, p.rot);
  const out: Array<[number, number]> = [];
  for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) out.push([p.x + i, p.z + j]);
  return out;
}
/** Where a piece of `kind` goes when the cursor is on tile (x, z): centred on it. */
export function cornerFor(kind: PieceKind, x: number, z: number, rot: Rot): [number, number] {
  const [w, d] = sizeOf(kind, rot);
  return [x - Math.floor(w / 2), z - Math.floor(d / 2)];
}
/** A machine's tile just behind (`side` −1: goods come from there) / in front (+1: they go there). */
export function portOf(p: Pick<Piece, 'kind' | 'x' | 'z' | 'rot'>, side: 1 | -1): [number, number] {
  const [w, d] = sizeOf(p.kind, p.rot), [dx, dz] = ROT_DIR[p.rot];
  return [Math.floor(p.x + w / 2 + side * 1.5 * dx), Math.floor(p.z + d / 2 + side * 1.5 * dz)];
}
export const costOf = (ps: ReadonlyArray<Pick<Piece, 'kind'>>): number => ps.reduce((a, p) => a + PIECES[p.kind].cost, 0);
const inZone = (x: number, z: number, [x0, z0, x1, z1]: readonly [number, number, number, number]) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
const key = (x: number, z: number) => x * FLOOR_D + z;
const inside = (x: number, z: number) => x >= 0 && z >= 0 && x < FLOOR_W && z < FLOOR_D;

/** Why a piece can't stand there (for the player), or null. Machines may replace belts, belts other belts. */
export function pieceProblem(pieces: readonly Piece[], p: Pick<Piece, 'kind' | 'x' | 'z' | 'rot'>): string | null {
  const tiles = tilesOf(p);
  if (tiles.some(([x, z]) => !inside(x, z))) return 'Kilóg a csarnokból';
  if (tiles.some(([x, z]) => inZone(x, z, INTAKE))) return 'Itt érkezik a deszka';
  if (tiles.some(([x, z]) => inZone(x, z, BAY))) return 'Ez a rakodó helye';
  const mine = new Set(tiles.map(([x, z]) => key(x, z)));
  if (pieces.some((q) => !(q.kind === 'belt' || (q.kind === 'split' && p.kind === 'belt')) && tilesOf(q).some(([x, z]) => mine.has(key(x, z))))) return 'Itt már áll valami';
  return null;
}

// ---------------------------------------------------------------- running

/** One piece of work on the line. */
export interface Work {
  readonly id: number;
  stage: Stage;
}
interface BeltRt {
  item: Work | null;
  /** 0 at the tile's edge it came in by … 1 at the edge it leaves by (below 0: still coming in). */
  p: number;
  /** Direction it came in with. */
  from: Rot;
  /** Piece that gave the last item (they take turns). */
  last: number;
  /** Splitter: next way out. */
  turn: number;
}
export interface MachineRt {
  buf: Work[];
  work: Work | null;
  /** Seconds done of the piece in work. */
  t: number;
  out: Work | null;
  /** Seconds since something last went out of it. */
  gone: number;
  /** Share of the time it worked lately. */
  busy: number;
  state: 'work' | 'wait' | 'blocked';
}
/** Where an item is drawn (on a belt, or waiting before a machine): last tick and now. */
export interface Drawn {
  stage: Stage;
  id: number;
  a: [number, number, number];
  b: [number, number, number];
}
/** What the hall gets from / gives to the factory. */
export interface FloorHost {
  /** Take a load of planks from the stock; false: there aren't enough. */
  load(): boolean;
  /** Units of goods there is still room for. */
  room(): number;
  goods(n: number): void;
}

export interface FloorSave {
  pieces: Array<Omit<Piece, 'id'>>;
  /** Loads that were on the line (they go back to its beginning). */
  wip: number;
  /** Bought upgrades (not in saves from when the level brought them). */
  upgrades?: string[];
}

const BUF = 1;
/** Half the length of goods lying on a belt (tiles), and the gap kept between two of them. */
const HALF: Record<Stage, number> = { plank: 0.3, parts: 0.25, chair: 0.2, painted: 0.2, box: 0.23, finebox: 0.23 };
/** The more room they take in a bend. */
const ACROSS: Record<Stage, number> = { plank: 0.24, parts: 0.12, chair: 0.12, painted: 0.12, box: 0.12, finebox: 0.12 };
const GAP = 0.06;
export const spaceOf = (a: Stage, b: Stage) => HALF[a] + HALF[b] + GAP;
/** Where goods enter a machine, and where they come out of it (its middle: 0, its ends: ±1). */
export const MOUTH = -0.84;
export const EXIT = 0.4;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const soft = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};
/** Where the piece in work lies, `u` 0–1 of its work done; `out`: something still lies at the exit. */
export function workAt(kind: MachineKind, u: number, out: boolean): number {
  if (kind === 'saw') return u < 0.72 || out ? mix(MOUTH, out ? EXIT - spaceOf('plank', 'parts') : -0.2, Math.min(1, u / 0.72)) : EXIT;
  if (kind === 'assembler') return u < 0.12 ? mix(MOUTH, 0, soft(u / 0.12)) : out ? 0 : mix(0, EXIT, soft((u - 0.92) / 0.08));
  if (kind === 'paint') return out ? mix(MOUTH, -0.02, u) : mix(MOUTH, EXIT, u);
  return u < 0.5 ? mix(MOUTH, 0, soft(u / 0.4)) : out ? -0.08 : mix(0, EXIT, soft((u - 0.75) / 0.25));
}
/** Something lies at the exit of a machine, or has only just gone from it. */
export const exitTaken = (m: Pick<MachineRt, 'out' | 'gone'>) => !!m.out || m.gone * BELT_SPEED < 0.55;
/** The line is complete once its boxes get to the loading bay (FloorReport.step). */
export const LINE_STEPS = 4;
const STEP_OF: Record<MachineKind, number> = { saw: 1, assembler: 2, paint: 2, packer: 3 };
/** More planks waiting than this (about two truckloads): the line is too slow for them. */
const MANY = 45;
/** Averages of the rates are taken over about this many seconds. */
const TAU = 40;
type Listener = () => void;

/** The way on from a tile: a belt / splitter / machine, the bay, or nothing. */
type Target = { kind: 'piece'; piece: Piece; dir: Rot } | { kind: 'bay' };

export class FactoryFloor {
  private list: readonly Piece[] = [];
  private grid = new Map<number, Piece>();
  private byId = new Map<number, Piece>();
  /** Belts and machines, those further on first. */
  private order: Piece[] = [];
  private feeders = new Map<number, number[]>();
  private belts = new Map<number, BeltRt>();
  private machines = new Map<number, MachineRt>();
  private nextPiece = 1;
  private nextWork = 1;
  private wip = 0;
  private readonly listeners = new Set<Listener>();
  private past: Array<readonly Piece[]> = [];
  private drawnNow = new Map<number, Drawn>();
  /** Bought for good (upgrades.ts). */
  upgrades = new Set<keyof typeof FACTORY_UPGRADES>();

  /** Smoothed, a second: loads in, goods out. */
  private inRate = 0;
  private outRate = 0;
  private lately = { in: 0, out: 0 };
  /** Seconds it has been waiting: for planks / for room for the goods / since the last box. */
  private dry = 0;
  private full = 0;
  private sinceBox = 0;
  /** Boxes shipped so far (the view animates the new ones). */
  shipped = 0;
  lastFine = false;
  /** Real time of the last tick, and between the last two (ms). */
  tickAt = 0;
  tickGap = 100;

  constructor() {
    this.derive();
  }

  get pieces(): readonly Piece[] {
    return this.list;
  }
  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getPieces = (): readonly Piece[] => this.list;

  // ---------------------------------------------------------------- layout

  at(x: number, z: number): Piece | null {
    const p = this.grid.get(key(x, z));
    return p && p.id > 0 ? p : null;
  }

  /** The layout with `add` put on it (belts under them go); nothing is changed. */
  with(add: ReadonlyArray<Omit<Piece, 'id'>>): Piece[] {
    let next = this.list.slice();
    for (const a of add) {
      const mine = new Set(tilesOf(a).map(([x, z]) => key(x, z)));
      const same = next.find((q) => q.kind === a.kind && q.x === a.x && q.z === a.z);
      next = next.filter((q) => !tilesOf(q).some(([x, z]) => mine.has(key(x, z))));
      // The same belt turned keeps its number (and what is on it).
      next.push({ kind: a.kind, x: a.x, z: a.z, rot: a.rot, id: same?.id ?? this.nextPiece++ });
    }
    return next;
  }

  /** The layout with `p` turned a quarter about its middle (null: no room). */
  turned(p: Piece): Piece[] | null {
    const rot = ((p.rot + 1) % 4) as Rot;
    const a = cornerFor(p.kind, 0, 0, p.rot), b = cornerFor(p.kind, 0, 0, rot);
    const next = { kind: p.kind, rot, x: p.x - a[0] + b[0], z: p.z - a[1] + b[1] };
    if (pieceProblem(this.list.filter((q) => q.id !== p.id), next)) return null;
    // (It always covers a part of its old place, so `with` takes the old one away.)
    return this.with([next]);
  }

  /** Change the layout; returns what it costs (negative: money back). */
  set(next: readonly Piece[], remember = true): number {
    const cost = costOf(next) - costOf(this.list);
    if (remember) {
      this.past.push(this.list);
      if (this.past.length > 40) this.past.shift();
    }
    this.list = next;
    this.derive();
    for (const l of this.listeners) l();
    return cost;
  }

  /** What undoing the last change would cost, or null (nothing to undo). */
  undoCost(): number | null {
    const was = this.past[this.past.length - 1];
    return was ? costOf(was) - costOf(this.list) : null;
  }
  undo(): void {
    const was = this.past.pop();
    if (was) this.set(was, false);
  }

  private derive(): void {
    const all = [...FIXED, ...this.list];
    this.grid.clear();
    this.byId.clear();
    for (const p of all) {
      this.byId.set(p.id, p);
      for (const [x, z] of tilesOf(p)) this.grid.set(key(x, z), p);
    }
    // What stood on pieces taken away goes back to the beginning as planks.
    for (const [id, b] of this.belts)
      if (!this.byId.has(id)) {
        if (b.item) this.wip++;
        this.belts.delete(id);
      }
    for (const [id, m] of this.machines)
      if (!this.byId.has(id)) {
        this.wip += m.buf.length + (m.work ? 1 : 0) + (m.out ? 1 : 0);
        this.machines.delete(id);
      }
    this.feeders.clear();
    this.order = [];
    const seen = new Set<number>();
    const visit = (p: Piece): void => {
      if (seen.has(p.id)) return;
      seen.add(p.id);
      for (const t of this.targets(p)) {
        if (t.kind !== 'piece') continue;
        const f = this.feeders.get(t.piece.id);
        if (f) f.push(p.id);
        else this.feeders.set(t.piece.id, [p.id]);
        visit(t.piece);
      }
      if (p.kind === 'belt' || p.kind === 'split' || isMachine(p.kind)) this.order.push(p);
    };
    for (const p of all) visit(p);
  }

  /** Where goods leaving `p` can go. */
  targets(p: Piece): Target[] {
    if (p.kind === 'belt') return this.ahead(p.x, p.z, p.rot);
    if (p.kind === 'split') return [0, 3, 1].flatMap((d) => this.ahead(p.x, p.z, ((p.rot + d) % 4) as Rot));
    if (!isMachine(p.kind)) return [];
    const [x, z] = portOf(p, 1), [dx, dz] = ROT_DIR[p.rot];
    return this.ahead(x - dx, z - dz, p.rot);
  }

  private ahead(x: number, z: number, dir: Rot): Target[] {
    const nx = x + ROT_DIR[dir][0], nz = z + ROT_DIR[dir][1];
    if (nx === PORT[0] && nz === PORT[1]) return [{ kind: 'bay' }];
    const q = this.grid.get(key(nx, nz));
    if (!q || !inside(nx, nz)) return [];
    const back = ((dir + 2) % 4) as Rot;
    if (q.kind === 'belt') return q.rot === back || q.id === -1 ? [] : [{ kind: 'piece', piece: q, dir }];
    if (q.kind === 'split') return q.rot === back ? [] : [{ kind: 'piece', piece: q, dir }];
    if (!isMachine(q.kind) || q.rot !== dir) return [];
    const [bx, bz] = portOf(q, -1);
    return bx === x && bz === z ? [{ kind: 'piece', piece: q, dir }] : [];
  }

  /** The direction goods come into a belt from, when they don't come straight from behind (for drawing the bend). */
  bendOf(p: Piece): Rot {
    if (p.kind !== 'belt') return p.rot;
    let side: Rot | null = null;
    for (const id of this.feeders.get(p.id) ?? []) {
      const f = this.byId.get(id);
      for (const t of f ? this.targets(f) : []) {
        if (t.kind !== 'piece' || t.piece.id !== p.id) continue;
        if (t.dir === p.rot || side !== null) return p.rot;
        side = t.dir;
      }
    }
    return side ?? p.rot;
  }

  // ---------------------------------------------------------------- running

  belt(id: number): BeltRt {
    let b = this.belts.get(id);
    if (!b) this.belts.set(id, (b = { item: null, p: 0, from: this.byId.get(id)?.rot ?? 0, last: 0, turn: 0 }));
    return b;
  }
  machine(id: number): MachineRt {
    let m = this.machines.get(id);
    if (!m) this.machines.set(id, (m = { buf: [], work: null, t: 0, out: null, gone: 9, busy: 0, state: 'wait' }));
    return m;
  }

  /** How many times the basic speed a machine works at. */
  speedOf(kind: MachineKind): number {
    const cosy = this.list.some((p) => p.kind === 'sofa') ? SOFA_SPEED : 1;
    return cosy * (this.upgrades.has('forklift') ? FORKLIFT_SPEED : 1) * (kind === 'assembler' && this.upgrades.has('robots') ? ROBOT_SPEED : 1);
  }
  /** Those at the saws and packers, the assemblers (robots need nobody), and the loader (a forklift does it alone). */
  hands(): number {
    const at = (k: MachineKind) => this.list.filter((p) => p.kind === k).length;
    const n = at('saw') + at('packer') + (this.upgrades.has('robots') ? 0 : at('assembler'));
    return n && !this.upgrades.has('forklift') ? n + 1 : n;
  }
  wages(): number {
    return this.hands() * FACTORY_WAGE;
  }
  /** Planks a month one machine of `kind` can work up. */
  rateOf(kind: MachineKind): number {
    return (MONTH / MACHINES[kind].seconds) * this.speedOf(kind) * PLANKS_PER_LOAD;
  }

  /** Hand `w` on to `t`; false if it has to wait. */
  private give(from: number, t: Target, w: Work, over: number, host: FloorHost): boolean {
    if (t.kind === 'bay') {
      if (w.stage !== 'box' && w.stage !== 'finebox') return false;
      const n = BOX_GOODS[w.stage];
      if (host.room() < n) {
        this.full += 0.0001; // (marks it for this tick; see tick)
        return false;
      }
      host.goods(n);
      this.lately.out += n;
      this.shipped++;
      this.lastFine = w.stage === 'finebox';
      this.sinceBox = 0;
      return true;
    }
    const q = t.piece;
    if (isMachine(q.kind)) {
      const m = this.machine(q.id);
      if (m.buf.length >= BUF || !MACHINES[q.kind].takes.includes(w.stage)) return false;
      m.buf.push(w);
      return true;
    }
    const b = this.belt(q.id);
    if (b.item) return false;
    // Two lines meeting take turns.
    if (b.last === from && (this.feeders.get(q.id) ?? []).some((id) => id !== from && this.ready(id))) return false;
    b.item = w;
    b.p = over;
    b.from = t.dir;
    b.last = from;
    return true;
  }
  /** Has piece `id` something waiting to go on? */
  private ready(id: number): boolean {
    const p = this.byId.get(id);
    if (!p) return false;
    if (isMachine(p.kind)) return !!this.machines.get(id)?.out;
    const b = this.belts.get(id);
    return !!b?.item && b.p >= 1;
  }

  tick(dt: number, host: FloorHost): void {
    if (dt <= 0) return;
    const fullWas = this.full;
    // The planks come in.
    const first = this.belt(-1);
    if (!first.item) {
      const got = this.wip > 0 ? (this.wip--, true) : this.opens() && host.load();
      if (got) {
        first.item = { id: this.nextWork++, stage: 'plank' };
        first.p = -0.6;
        first.from = 0;
        this.lately.in++;
        this.dry = 0;
      } else this.dry += dt;
    } else this.dry = 0;
    for (const p of this.order) {
      if (isMachine(p.kind)) this.runMachine(p, p.kind, dt, host);
      else this.runBelt(p, dt, host);
    }
    this.full = this.full > fullWas ? fullWas + dt : 0;
    this.sinceBox += dt;
    const a = 1 - Math.exp(-dt / TAU);
    this.inRate += (this.lately.in / dt - this.inRate) * a;
    this.outRate += (this.lately.out / dt - this.outRate) * a;
    this.lately = { in: 0, out: 0 };
    this.draw();
  }

  /** Is there anything beyond the fixed belts (else no plank is taken off the pile)? */
  private opens(): boolean {
    return this.targets(FIXED[1]).length > 0;
  }

  private runBelt(p: Piece, dt: number, host: FloorHost): void {
    const b = this.belt(p.id);
    if (!b.item) return;
    b.p += dt * BELT_SPEED;
    if (b.p < 1) return;
    const ways = this.targets(p);
    const split = p.kind === 'split';
    for (let i = 0; i < ways.length; i++) {
      const k = split ? (b.turn + i) % ways.length : i;
      // (Out of the middle of a splitter there is half a tile to go to the next.)
      if (this.give(p.id, ways[k], b.item, Math.min(0.9, b.p - 1) - (split ? 0.5 : 0), host)) {
        b.item = null;
        b.p = 0;
        b.turn = k + 1;
        return;
      }
    }
    b.p = 1;
  }

  private runMachine(p: Piece, kind: MachineKind, dt: number, host: FloorHost): void {
    const m = this.machine(p.id), def = MACHINES[kind];
    if (m.out) {
      const [t] = this.targets(p);
      if (t && this.give(p.id, t, m.out, EXIT - 1, host)) {
        m.out = null;
        m.gone = 0;
      }
    } else m.gone += dt;
    if (!m.work && m.buf.length) {
      m.work = m.buf.shift() ?? null;
      m.t = 0;
    }
    m.state = m.work ? 'work' : 'wait';
    if (m.work) {
      m.t = Math.min(def.seconds, m.t + dt * this.speedOf(kind));
      if (m.t >= def.seconds) {
        // (Its place has to be clear first.)
        if (exitTaken(m)) m.state = 'blocked';
        else {
          m.work.stage = def.makes(m.work.stage);
          m.out = m.work;
          m.work = null;
          m.t = 0;
        }
      }
    }
    m.busy += ((m.state === 'work' ? 1 : 0) - m.busy) * (1 - Math.exp(-dt / TAU));
  }

  /** Goods a second it could make, but there is no room for them at the stops (it counts as offered and not taken). */
  heldBack(): number {
    if (this.full <= 2) return 0;
    const { cap, slow } = this.report(0);
    return slow ? (cap[slow] / PLANKS_PER_LOAD / MONTH) * BOX_GOODS.box : 0;
  }

  /** What a ready line for `planks` a month would cost more than what stands here (0: it is there already). */
  settlePrice(planks: number): number {
    const plan = this.plan(planks);
    return plan ? Math.max(0, costOf(plan) - costOf(this.list)) : 0;
  }
  /** Put a ready line in for about `planks` a month, unless the one here does (old saves, the bot; not the player). */
  settle(planks: number): void {
    const plan = this.plan(planks);
    if (!plan) return;
    this.list = [];
    this.set(this.with(plan), false);
    this.past = [];
  }
  private plan(planks: number): Layout | null {
    const r = this.report(0);
    const makes = r.step === LINE_STEPS && r.slow ? r.cap[r.slow] : 0;
    if (makes >= planks || (makes > 0 && this.list.length >= DOUBLE.length)) return null;
    return makes > 0 || planks > this.rateOf('assembler') ? DOUBLE : STARTER;
  }

  // ---------------------------------------------------------------- for the view

  /** Items on the belts, where they were and where they are. */
  drawn(): Iterable<Drawn> {
    return this.drawnNow.values();
  }
  private draw(): void {
    const now = typeof performance === 'undefined' ? 0 : performance.now();
    this.tickGap = Math.min(250, Math.max(20, now - this.tickAt));
    this.tickAt = now;
    const next = new Map<number, Drawn>();
    const put = (w: Work, at: Drawn['b']) => next.set(w.id, { id: w.id, stage: w.stage, a: this.drawnNow.get(w.id)?.b ?? at, b: at });
    // Those further on first: whatever waits stays behind what lies before it.
    this.lined.clear();
    const lay = new Map<number, { on: number; c: number }>();
    for (const p of this.order) {
      if (isMachine(p.kind)) {
        const [w] = this.machine(p.id).buf;
        if (!w) continue;
        const [mx, mz] = middleOf(p), [dx, dz] = ROT_DIR[p.rot], x = this.waitsAt(p, p.kind);
        put(w, [mx + dx * x, mz + dz * x, Math.atan2(-dz, dx)]);
        continue;
      }
      const b = this.belt(p.id);
      if (!b.item) continue;
      const { item } = b, split = p.kind === 'split', ways = this.targets(p), rooms = ways.map((t) => this.roomTo(t, p.id, item));
      // (On a splitter: whatever has just turned off is still in the way of all.)
      const near = split ? rooms.filter((_, i) => this.leaves(ways[i])) : [];
      const room = near.length ? Math.min(...near) : Math.max(...rooms);
      // How far along its tile (a splitter's way ends half a tile on); nothing ever goes back.
      const long = split ? 0.5 : 1, was = this.lay.get(item.id);
      const least = !was ? -Infinity : was.on === p.id ? was.c : Math.max(b.p < 0 && !split ? -0.5 : -1, was.c - 1);
      const c = Math.max(least, ways.length ? Math.min(b.p * long, long + room) : b.p * long);
      lay.set(item.id, { on: p.id, c });
      this.lined.set(p.id, c);
      put(item, beltPoint(p, b.from, c / long));
    }
    this.lay = lay;
    this.drawnNow = next;
  }
  /** How far along their tiles the goods lie now. */
  private readonly lined = new Map<number, number>();
  /** Every piece on a belt: the tile it is drawn on, and how far along. */
  private lay = new Map<number, { on: number; c: number }>();
  /** Has what lies on `t` only just come off the splitter before it? */
  private leaves(t: Target): boolean {
    return t.kind === 'piece' && !!this.belts.get(t.piece.id)?.item && (this.lined.get(t.piece.id) ?? 1) < 0.28;
  }
  /** Where the piece before a machine waits, from its middle. */
  private waitsAt(p: Piece, kind: MachineKind): number {
    const m = this.machine(p.id), [w] = m.buf;
    return m.work && w ? Math.min(MOUTH, workAt(kind, m.t / MACHINES[kind].seconds, exitTaken(m)) - spaceOf(w.stage, m.work.stage)) : MOUTH;
  }
  /** How far over the end of its tile `w` may lie (negative: it stops before it), for what lies on `t`. */
  private roomTo(t: Target, from: number, w: Work, deep = 0): number {
    if (t.kind === 'bay') return 0;
    const q = t.piece;
    if (isMachine(q.kind)) {
      const m = this.machine(q.id), [b] = m.buf;
      if (b) return 1 + this.waitsAt(q, q.kind) - spaceOf(w.stage, b.stage) - this.turns(q, from, w);
      return m.work ? 1 + workAt(q.kind, m.t / MACHINES[q.kind].seconds, exitTaken(m)) - spaceOf(w.stage, m.work.stage) - this.turns(q, from, w) : 0;
    }
    const b = this.belt(q.id), feeders = this.feeders.get(q.id) ?? [];
    // Two lines meeting: the one whose turn it isn't leaves room for the other to pass.
    const passes = b.item ? b.last !== from : b.last === from && feeders.some((id) => id !== from && this.lines(id));
    if (feeders.length > 1 && passes) return -spaceOf(w.stage, (b.item ?? w).stage) - this.turns(q, from, w);
    if (b.item) return (this.lined.get(q.id) ?? 0) - spaceOf(w.stage, b.item.stage) - this.turns(q, from, w);
    // (Nothing on it: but what lies on the next one may still reach back.)
    const on = deep < 1 ? this.targets(q) : [];
    return on.length ? Math.min(0, (q.kind === 'split' ? 0.5 : 1) + Math.max(...on.map((o) => this.roomTo(o, q.id, w, deep + 1)))) : 0;
  }
  /** Round a bend more room is needed: they stand across each other, and the way (a quarter circle) is shorter than a tile. */
  private turns(q: Piece, from: number, w: Work): number {
    const p = this.byId.get(from), bends = (t?: Piece) => t?.kind === 'belt' && this.bendOf(t) !== t.rot;
    return bends(p) || bends(q) ? ACROSS[w.stage] : 0;
  }
  /** Is there something on `id` about to go on? */
  private lines(id: number): boolean {
    const b = this.belts.get(id);
    return b ? !!b.item && b.p > 0.4 : this.ready(id);
  }

  report(planks: number): FloorReport {
    const count = { saw: 0, assembler: 0, paint: 0, packer: 0 } as Record<MachineKind, number>;
    const busy = { saw: 0, assembler: 0, paint: 0, packer: 0 } as Record<MachineKind, number>;
    for (const p of this.list)
      if (isMachine(p.kind)) {
        count[p.kind]++;
        busy[p.kind] += this.machines.get(p.id)?.busy ?? 0;
      }
    const kinds = (Object.keys(count) as MachineKind[]).filter((k) => count[k] > 0);
    const cap = Object.fromEntries((Object.keys(count) as MachineKind[]).map((k) => [k, count[k] * this.rateOf(k)])) as Record<MachineKind, number>;
    for (const k of kinds) busy[k] /= count[k];
    const slow = kinds.filter((k) => k !== 'paint' || busy.paint > 0.02).reduce<MachineKind | null>((a, k) => (a === null || cap[k] < cap[a] ? k : a), null);
    const { step, wrong } = this.walk();
    const base = { step, count, busy, cap, slow, planksIn: this.inRate * MONTH * PLANKS_PER_LOAD, goodsOut: this.outRate * MONTH, spot: null };
    const missing = (['saw', 'assembler', 'packer'] as const).find((k) => !count[k]);
    if (!this.list.length) return { ...base, state: 'empty' };
    if (missing) return { ...base, state: 'missing', slow: missing };
    if (this.full > 2) return { ...base, state: 'full' };
    if (wrong) return { ...base, state: 'broken', ...wrong };
    if (planks < PLANKS_PER_LOAD && this.dry > 3) return { ...base, state: 'noplank' };
    if (planks > MANY && this.sinceBox < 30) return { ...base, state: 'slow' };
    return { ...base, state: 'ok' };
  }

  /** Walk on from the planks: how far the line gets (see FloorReport.step), and the first place where goods can't go on. */
  private walk(): { step: number; wrong: { spot: [number, number]; why: string } | null } {
    type Step = { p: Piece; s: Stage };
    let step = 0;
    let first: { spot: [number, number]; why: string } | null = null;
    const todo: Step[] = [{ p: FIXED[0], s: 'plank' }];
    const seen = new Set<string>();
    while (todo.length) {
      const { p, s } = todo.shift() as Step;
      if (seen.has(p.id + s)) continue;
      seen.add(p.id + s);
      const out = isMachine(p.kind) ? MACHINES[p.kind].makes(s) : s;
      const ways = this.targets(p);
      const [w, d] = sizeOf(p.kind, p.rot);
      const spot: [number, number] = [p.x + w / 2, p.z + d / 2];
      if (!ways.length) first ??= { spot, why: isMachine(p.kind) ? `Innen nem megy tovább a ${STAGE_LABEL[out]}: kösd rá egy szalagra` : 'Itt megszakad a szalag' };
      let wrong = '';
      for (const t of ways) {
        if (t.kind === 'bay') {
          if (out === 'box' || out === 'finebox') step = LINE_STEPS;
          else wrong = `A rakodóhoz csak doboz mehet (ez ${STAGE_LABEL[out]})`;
        } else if (isMachine(t.piece.kind) && !MACHINES[t.piece.kind].takes.includes(out))
          wrong = `${PIECES[t.piece.kind].label}: ${MACHINES[t.piece.kind].takes.map((q) => STAGE_LABEL[q])[0]} kell bele, nem ${STAGE_LABEL[out]}`;
        else {
          if (isMachine(t.piece.kind)) step = Math.max(step, STEP_OF[t.piece.kind]);
          todo.push({ p: t.piece, s: out });
        }
      }
      if (wrong) first ??= { spot, why: wrong };
    }
    return { step, wrong: first };
  }

  // ---------------------------------------------------------------- saving

  exportState(): FloorSave {
    let wip = this.wip;
    for (const b of this.belts.values()) if (b.item) wip++;
    for (const m of this.machines.values()) wip += m.buf.length + (m.work ? 1 : 0) + (m.out ? 1 : 0);
    return { pieces: this.list.map(({ kind, x, z, rot }) => ({ kind, x, z, rot })), wip, upgrades: [...this.upgrades] };
  }
  buyUpgrade(k: keyof typeof FACTORY_UPGRADES): void {
    this.upgrades = new Set([...this.upgrades, k]);
    for (const l of this.listeners) l();
  }
  /** (`level`: the industry's, in a save from when there were levels.) */
  static from(s: FloorSave, level = 1): FactoryFloor {
    const f = new FactoryFloor();
    f.upgrades = savedUpgrades(FACTORY_UPGRADES, s.upgrades, level, { robots: 4, forklift: 5 });
    // (Only what can really stand there: a save may come from another version.)
    let ok: Piece[] = [];
    for (const p of s.pieces) if (p.kind in PIECES && !pieceProblem(ok, p)) ok = [...ok, { ...p, id: f.nextPiece++ }];
    f.list = ok;
    f.derive();
    f.wip = Math.max(0, Math.floor(s.wip) || 0);
    return f;
  }
}

export interface FloorReport {
  /** How far the planks get: 1 to a saw, 2 its parts to an assembler, 3 the chairs to a packer, LINE_STEPS the boxes to the loading bay (it works). */
  step: number;
  /** `slow`: planks pile up, the slowest machine holds the line back. */
  state: 'empty' | 'missing' | 'broken' | 'noplank' | 'full' | 'slow' | 'ok';
  count: Record<MachineKind, number>;
  /** Planks a month all machines of a kind can work up / share of the time they work. */
  cap: Record<MachineKind, number>;
  busy: Record<MachineKind, number>;
  /** The kind that limits the line (state 'missing': the one there is none of). */
  slow: MachineKind | null;
  /** A month: planks taken in, goods made. */
  planksIn: number;
  goodsOut: number;
  /** Where the line is broken (tiles), and why. */
  spot: [number, number] | null;
  why?: string;
}

/** Middle of a piece (tiles). */
const middleOf = (p: Piece): [number, number] => {
  const t = tilesOf(p);
  return [t.reduce((a, [x]) => a + x + 0.5, 0) / t.length, t.reduce((a, [, z]) => a + z + 0.5, 0) / t.length];
};
/** Point (tiles) and heading of an item `p` of the way over belt / splitter `b`, having come in with `from`. */
export function beltPoint(b: Pick<Piece, 'kind' | 'x' | 'z' | 'rot'>, from: Rot, p: number): [number, number, number] {
  const cx = b.x + 0.5, cz = b.z + 0.5;
  const [fx, fz] = ROT_DIR[from], [dx, dz] = ROT_DIR[b.rot];
  // Splitter: to its middle.
  if (b.kind === 'split') return [cx - fx * 0.5 * (1 - p), cz - fz * 0.5 * (1 - p), Math.atan2(-fz, fx)];
  if (p < 0 || from === b.rot) {
    const s = p - 0.5;
    return [cx + fx * s, cz + fz * s, Math.atan2(-fz, fx)];
  }
  // A quarter turn: from the middle of one edge to the middle of the next.
  const q = 1 - p;
  return [cx - fx * 0.5 * q * q + dx * 0.5 * p * p, cz - fz * 0.5 * q * q + dz * 0.5 * p * p, Math.atan2(-(fz * q + dz * p), fx * q + dx * p)];
}
