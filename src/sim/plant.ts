/**
 * plant — the INSIDE of a power plant: a hall with a grid where the player puts
 * down the machines and lays the pipes between them, a closed round:
 *
 *   coal → 🔥 boiler → steam (copper) → ⚙️ engine / 🌀 turbine → generator → ⚡
 *              ↑__________________ water (blue) ________|
 *
 * A plant starts empty and gives no power until the round is closed and somebody
 * feeds the fire. From then on it looks after itself: it burns as much as the
 * city asks for. What it can give at most is worked out from the layout: coal to
 * the boilers (stokers, slower further from the coal; or a coal belt), steam
 * through the pipes (a tile of pipe carries only so much; a long way cools it),
 * what the engines take. A steam tank stores what is over, for the winter.
 *
 * Grid: tiles (x, z), HALL_W × HALL_D; the coal's bunker is fixed. Lines (steam
 * pipe, water pipe, coal belt) are laid tile by tile, each kind in a layer of its
 * own, so they may cross. A pipe goes on only where it was drawn (`ends`), so two
 * can run side by side; `drawPipe` says what a stroke of the mouse joins.
 *
 * Steam is counted in the coal it is made from (units a second).
 * Pure TypeScript.
 */

import { ROT_DIR, type Rot } from './interior';

export const HALL_W = 18;
export const HALL_D = 12;

export type UnitKind = 'boiler' | 'engine' | 'turbine' | 'generator' | 'tank';
export type LineKind = 'steam' | 'thick' | 'water' | 'belt';
export type PartKind = UnitKind | LineKind | 'sofa' | 'plant';
export type Layer = 'floor' | 'steam' | 'water' | 'belt';

export interface PartDef {
  label: string;
  icon: string;
  cost: number;
  /** Tiles along its direction, and across it. */
  size: readonly [number, number];
  layer: Layer;
  level?: number;
  hint: string;
}
export const PARTS: Record<PartKind, PartDef> = {
  boiler: { label: 'Kazán', icon: '🔥', cost: 2500, size: [2, 3], layer: 'floor', hint: 'Szénből gőzt csinál. Hátul kéri a vizet, elöl adja a gőzt. A szénhez közel gyorsabban etetik.' },
  engine: { label: 'Gőzgép', icon: '⚙️', cost: 1800, size: [2, 3], layer: 'floor', hint: 'A gőz hajtja: egy kazánnyit bír. Elöl forog a tengelye: oda kell a generátor.' },
  turbine: { label: 'Turbina', icon: '🌀', cost: 7000, size: [3, 3], layer: 'floor', level: 3, hint: 'Ugyanannyi szénből kétszer annyi áram, és két kazánnyi gőzt elbír.' },
  generator: { label: 'Generátor', icon: '⚡', cost: 900, size: [2, 3], layer: 'floor', hint: 'Áramot csinál. Tedd közvetlenül a gép tengelyéhez, egy vonalba vele.' },
  steam: { label: 'Gőzcső', icon: '🟠', cost: 30, size: [1, 1], layer: 'steam', hint: 'Húzd a kazántól a gépig. Egy kazán gőzét viszi el; hosszú úton kihűl.' },
  thick: { label: 'Vastag gőzcső', icon: '🟤', cost: 80, size: [1, 1], layer: 'steam', level: 3, hint: 'Két kazán gőzét is elviszi, és kevésbé hűl.' },
  water: { label: 'Vízcső', icon: '🔵', cost: 20, size: [1, 1], layer: 'water', hint: 'A gép oldalától vidd vissza a vizet a kazán hátuljához: így zárul be a kör.' },
  belt: { label: 'Szénszalag', icon: '🪨', cost: 120, size: [1, 1], layer: 'belt', level: 4, hint: 'A szénkupactól húzd el a kazánok mellett: azokhoz nem kell fűtő.' },
  tank: { label: 'Gőztartály', icon: '🛢️', cost: 3000, size: [2, 2], layer: 'floor', hint: 'Tartalék a télre: ami gőz fölösleges, azt elteszi. Tedd egy gőzcső mellé.' },
  sofa: { label: 'Pihenősarok', icon: '🛋️', cost: 200, size: [2, 2], layer: 'floor', hint: 'Egy pihenősarok 10%-kal gyorsítja a fűtőket (a többi már csak szép).' },
  plant: { label: 'Növény', icon: '🪴', cost: 20, size: [1, 1], layer: 'floor', hint: 'Csak a hangulat miatt.' },
};
const LINES: ReadonlySet<PartKind> = new Set<PartKind>(['steam', 'thick', 'water', 'belt']);
export const isLine = (k: PartKind): k is LineKind => LINES.has(k);
export const isDriver = (k: PartKind): k is 'engine' | 'turbine' => k === 'engine' || k === 'turbine';

export interface Part {
  readonly id: number;
  readonly kind: PartKind;
  /** Its corner tile with the smallest x and z (as turned). */
  readonly x: number;
  readonly z: number;
  readonly rot: Rot;
  /** Pipes: the sides it goes on to other pipes (bit = direction); left out: to every pipe beside it. */
  readonly ends?: number;
}
export type Placed = Pick<Part, 'kind' | 'x' | 'z' | 'rot' | 'ends'>;

// ---- what they can do

/** Coal a second a boiler burns at most. */
export const BOILER_RATE = 0.6;
/** Steam an engine / a turbine takes at most. */
export const INTAKE: Record<'engine' | 'turbine', number> = { engine: 0.6, turbine: 1.3 };
/** MW from one unit of coal a second. */
export const YIELD: Record<'engine' | 'turbine', number> = { engine: 850, turbine: 1600 };
/** Steam a tile of pipe lets through. */
export const PIPE_CAP: Record<'steam' | 'thick', number> = { steam: 0.62, thick: 1.9 };
/** Share of the power lost on every tile of steam pipe / of the way back of the water. */
const COOLS: Record<'steam' | 'thick', number> = { steam: 0.015, thick: 0.008 };
const WATER_COOLS = 0.003;
/** Coal a second one stoker shovels right beside the coal; at STOKER_FAR tiles only half. */
export const STOKER_RATE = 0.36;
const STOKER_FAR = 12;
export const STOKER = { label: 'Fűtő', icon: '👷', cost: 200, wage: 25 } as const;
export const SOFA_SPEED = 1.1;
/** A boiler can't burn less than this share of its best: too many of them waste coal. */
const LOW_FIRE = 0.15;
/** Steam a tank holds (MW · seconds it is good for). */
export const TANK_HOLDS = 12_000;
/** Cooling tower in the yard: turbines give more. */
export const TOWER = { label: 'Hűtőtorony', icon: '🗼', cost: 6000, level: 4, gain: 1.15 } as const;
/** From this level on the boilers have new burners. */
export const BURNER_LEVEL = 5;
export const BURNER_GAIN = 1.25;

/** Heating: how much of the city's need it covers, and how full it keeps the tanks. */
export type Fire = 'eco' | 'mid' | 'full';
export const FIRES: Record<Fire, { label: string; covers: number; tank: number; hint: string }> = {
  eco: { label: 'Takarék', covers: 0.85, tank: 0, hint: 'Kevesebb szén: a város 85%-ot kap, a tartályt nem tölti.' },
  mid: { label: 'Közepes', covers: 1.02, tank: 0.5, hint: 'Annyit éget, amennyit a város kér, a tartályt félig tölti.' },
  full: { label: 'Teljes', covers: 1.02, tank: 1, hint: 'A tartályt is teletölti: jó a tél előtt.' },
};

/** How much more the city needs just now: 1 in summer, WINTER in the middle of January. */
export const WINTER = 1.3;
export function winterOf(ms: number): number {
  const d = new Date(ms), day = d.getUTCMonth() * 30.44 + d.getUTCDate();
  return 1 + (WINTER - 1) * Math.max(0, Math.cos(((day - 15) / 365.25) * 2 * Math.PI)) ** 1.5;
}

// ---- layout

/** Where the coal lies: [x0, z0, x1, z1]. */
export const BUNKER = [0, 0, 2, 2] as const;

export function partSize(kind: PartKind, rot: Rot): [number, number] {
  const [l, w] = PARTS[kind].size;
  return rot % 2 ? [w, l] : [l, w];
}
export function partTiles(p: Placed): Array<[number, number]> {
  const [w, d] = partSize(p.kind, p.rot), out: Array<[number, number]> = [];
  for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) out.push([p.x + i, p.z + j]);
  return out;
}
/** Where a part goes when the cursor is on tile (x, z): centred on it. */
export function partCorner(kind: PartKind, x: number, z: number, rot: Rot): [number, number] {
  const [w, d] = partSize(kind, rot);
  return [x - Math.floor(w / 2), z - Math.floor(d / 2)];
}
/** A machine's own tile frame → tile of the hall: `along` its direction from its back, `across` from its left. */
function local(p: Placed, along: number, across: number): [number, number] {
  const [l, w] = PARTS[p.kind].size, [tw, td] = partSize(p.kind, p.rot);
  const [dx, dz] = ROT_DIR[p.rot], [sx, sz] = ROT_DIR[(p.rot + 1) % 4];
  const a = along + 0.5 - l / 2, b = across + 0.5 - w / 2;
  return [Math.floor(p.x + tw / 2 + dx * a + sx * b), Math.floor(p.z + td / 2 + dz * a + sz * b)];
}
export type PortKind = 'steam' | 'water' | 'shaft';
export interface Port {
  kind: PortKind;
  /** The tile just outside the machine, and the direction from the machine to it. */
  at: [number, number];
  dir: Rot;
  out: boolean;
}
/** Where a machine is joined to the rest. */
export function portsOf(p: Placed): Port[] {
  const back = ((p.rot + 2) % 4) as Rot, right = ((p.rot + 1) % 4) as Rot;
  switch (p.kind) {
    case 'boiler':
      return [{ kind: 'water', at: local(p, -1, 1), dir: back, out: false }, { kind: 'steam', at: local(p, 2, 1), dir: p.rot, out: true }];
    case 'engine':
    case 'turbine': {
      const l = PARTS[p.kind].size[0];
      return [
        { kind: 'steam', at: local(p, -1, 1), dir: back, out: false },
        { kind: 'water', at: local(p, l === 3 ? 1 : 0, 3), dir: right, out: true },
        { kind: 'shaft', at: local(p, l, 1), dir: p.rot, out: true },
      ];
    }
    case 'generator':
      return [{ kind: 'shaft', at: local(p, -1, 1), dir: back, out: false }];
    default:
      return [];
  }
}
export const partsCost = (ps: ReadonlyArray<Pick<Part, 'kind'>>): number => ps.reduce((a, p) => a + PARTS[p.kind].cost, 0);
const key = (x: number, z: number) => x * HALL_D + z;
const inside = (x: number, z: number) => x >= 0 && z >= 0 && x < HALL_W && z < HALL_D;
const inBunker = (x: number, z: number) => x >= BUNKER[0] && x <= BUNKER[2] && z >= BUNKER[1] && z <= BUNKER[3];
const layerOf = (k: PartKind): Layer => PARTS[k].layer;
/** Does putting `a` down take `b` away, where they share a tile (lines give way to machines and to their own kind)? */
const replaces = (a: PartKind, b: PartKind) => (isLine(b) ? !isLine(a) || layerOf(a) === layerOf(b) : false);
const clash = (a: PartKind, b: PartKind) => layerOf(a) === layerOf(b) || !isLine(a) || !isLine(b);

/** Why a part can't stand there (for the player), or null. */
export function partProblem(parts: readonly Part[], p: Placed, level: number): string | null {
  const need = PARTS[p.kind].level ?? 1;
  if (level < need) return `Az erőmű ${need}. szintjétől`;
  const tiles = partTiles(p);
  if (tiles.some(([x, z]) => !inside(x, z))) return 'Kilóg a csarnokból';
  if (tiles.some(([x, z]) => inBunker(x, z))) return 'Itt áll a szén';
  const mine = new Set(tiles.map(([x, z]) => key(x, z)));
  for (const q of parts) if (clash(p.kind, q.kind) && !replaces(p.kind, q.kind) && partTiles(q).some(([x, z]) => mine.has(key(x, z)))) return 'Itt már áll valami';
  return null;
}

/** A warning (it can stand there): no room is left for one of its pipes, or null. */
export function portShut(parts: readonly Part[], p: Placed): string | null {
  for (const { kind, at } of portsOf(p)) {
    if (kind === 'shaft') continue;
    if (!inside(...at) || inBunker(...at) || parts.some((q) => !isLine(q.kind) && partTiles(q).some(([x, z]) => x === at[0] && z === at[1])))
      return kind === 'steam' ? 'Itt nem fér el a gőzcsöve' : 'Itt nem fér el a vízcsöve';
  }
  return null;
}

// ---- which pipes are joined

const ALL = 15;
const opposite = (r: number): Rot => ((r + 2) % 4) as Rot;
/** Two pipes beside each other, `b` in direction `r` from `a`: are they one? */
const joined = (a: Placed, b: Placed, r: number) => !!((a.ends ?? ALL) & (1 << r) && (b.ends ?? ALL) & (1 << opposite(r)));
/** The sides on which a pipe really is joined to another one (bits). */
export function pipeEnds(parts: readonly Placed[], p: Placed): number {
  let n = 0;
  ROT_DIR.forEach(([dx, dz], r) => {
    if (parts.some((q) => layerOf(q.kind) === layerOf(p.kind) && q.x === p.x + dx && q.z === p.z + dz && joined(p, q, r))) n |= 1 << r;
  });
  return n;
}
/** The sides on which a pipe goes into a machine (bits; for a tank see `tankTap`). */
export function portEnds(parts: readonly Placed[], p: Placed): number {
  const want = layerOf(p.kind);
  let n = 0;
  for (const q of parts) if (!isLine(q.kind)) for (const t of portsOf(q)) if (t.kind === want && t.at[0] === p.x && t.at[1] === p.z) n |= 1 << opposite(t.dir);
  return n;
}
/** Where a steam tank hangs on its pipe: the pipe's tile, and the way from there to the tank (of several one that is `live`). */
export function tankTap(parts: readonly Placed[], tank: Placed, live?: (x: number, z: number) => boolean): { x: number; z: number; dir: Rot } | null {
  let tap: { x: number; z: number; dir: Rot } | null = null;
  for (const [x, z] of partTiles(tank))
    for (const [r, [dx, dz]] of ROT_DIR.entries()) {
      if (!parts.some((q) => layerOf(q.kind) === 'steam' && q.x === x + dx && q.z === z + dz)) continue;
      const here = { x: x + dx, z: z + dz, dir: opposite(r) };
      if (live?.(here.x, here.z)) return here;
      tap ??= here;
    }
  return tap;
}
const bits = (n: number) => ROT_DIR.filter((_, r) => n & (1 << r)).length;

/**
 * A pipe drawn along `path` (tiles one beside the other): its tiles, each joined to
 * the one before and after it, not to those it only runs along. An end left open is
 * joined to the pipe it runs into, or to another open end that points at it (whose tile is
 * then given back too, with its new `ends`).
 */
export function drawPipe(parts: readonly Placed[], kind: LineKind, path: ReadonlyArray<readonly [number, number]>): Placed[] {
  if (kind === 'belt') return path.map(([x, z]) => ({ kind, x, z, rot: 0 }));
  const at = (x: number, z: number) => parts.find((q) => layerOf(q.kind) === layerOf(kind) && q.x === x && q.z === z);
  const ends = path.map(([x, z]) => {
    const was = at(x, z);
    return was ? pipeEnds(parts, was) : 0;
  });
  for (let i = 1; i < path.length; i++) {
    const r = headed(path[i - 1], path[i]);
    ends[i - 1] |= 1 << r;
    ends[i] |= 1 << opposite(r);
  }
  const others = new Map<Placed, number>();
  const beside = (i: number, r: number): Placed | undefined => {
    const x = path[i][0] + ROT_DIR[r][0], z = path[i][1] + ROT_DIR[r][1];
    return path.some((t) => t[0] === x && t[1] === z) ? undefined : at(x, z);
  };
  /** Is there an open end in direction `r` that points here (a pipe beside it running the same way doesn't)? */
  const meets = (i: number, r: number): boolean => {
    const q = beside(i, r);
    if (!q) return false;
    const e = pipeEnds(parts, q) | portEnds(parts, q);
    return !e || e === 1 << r;
  };
  const join = (i: number, r: number) => {
    const q = beside(i, r);
    if (!q) return;
    ends[i] |= 1 << r;
    others.set(q, (others.get(q) ?? pipeEnds(parts, q)) | (1 << opposite(r)));
  };
  const all = [0, 1, 2, 3], last = path.length - 1;
  if (last === 0) {
    // One tile: it closes the gap between open ends, or goes on from the pipe beside it.
    if (at(...(path[0] as [number, number]))) return [{ kind, x: path[0][0], z: path[0][1], rot: 0, ends: ends[0] }];
    const near = all.filter((r) => beside(0, r)), loose = near.filter((r) => meets(0, r));
    for (const r of loose.length ? near.filter((q) => loose.includes(q) || loose.includes(opposite(q))) : near.slice(0, 1)) join(0, r);
  } else
    for (const [i, from] of [[0, 1], [last, last - 1]]) {
      const [x, z] = path[i], was = at(x, z);
      if (bits(ends[i] | portEnds(parts, { kind, x, z, rot: 0 })) > 1) continue;
      const ahead = headed(path[from], path[i]);
      if (beside(i, ahead)) join(i, ahead);
      else if (!was) {
        const r = all.find((q) => q !== opposite(ahead) && meets(i, q));
        if (r !== undefined) join(i, r);
      }
    }
  return [...path.map(([x, z], i): Placed => ({ kind, x, z, rot: 0, ends: ends[i] })), ...[...others].map(([q, e]): Placed => ({ kind: q.kind, x: q.x, z: q.z, rot: 0, ends: e }))];
}

type Layout = ReadonlyArray<Placed>;
const lay = (kind: LineKind, ...at: Array<[number, number]>): Layout => at.map(([x, z]) => ({ kind, x, z, rot: 0 }));
/** Tiles from a to b along a row / column, both ends included. */
const run = (x0: number, z0: number, x1: number, z1: number): Array<[number, number]> =>
  Array.from({ length: Math.abs(x1 - x0) + Math.abs(z1 - z0) + 1 }, (_, i) => [x0 + Math.sign(x1 - x0) * i, z0 + Math.sign(z1 - z0) * i]);
/**
 * Complete plants. Never offered to the player, who has to put their own
 * together: for old saves, the balance bot and the tests (see `settle`).
 */
const SMALL: Layout = [
  { kind: 'boiler', x: 4, z: 1, rot: 0 },
  { kind: 'engine', x: 8, z: 1, rot: 0 },
  { kind: 'generator', x: 10, z: 1, rot: 0 },
  ...lay('steam', [6, 2], [7, 2]),
  ...lay('water', ...run(8, 4, 3, 4), [3, 3], [3, 2]),
];
const DOUBLE: Layout = [
  ...SMALL,
  { kind: 'boiler', x: 4, z: 7, rot: 0 },
  { kind: 'engine', x: 8, z: 7, rot: 0 },
  { kind: 'generator', x: 10, z: 7, rot: 0 },
  ...lay('steam', [6, 8], [7, 8]),
  ...lay('water', ...run(8, 10, 3, 10), [3, 9], [3, 8]),
];
const MEDIUM: Layout = [
  { kind: 'boiler', x: 4, z: 1, rot: 0 },
  { kind: 'boiler', x: 4, z: 5, rot: 0 },
  { kind: 'turbine', x: 9, z: 3, rot: 0 },
  { kind: 'generator', x: 12, z: 3, rot: 0 },
  ...lay('thick', [6, 2], ...run(7, 2, 7, 6), [6, 6], [8, 4]),
  ...lay('water', ...run(10, 6, 10, 8), ...run(9, 8, 3, 8), ...run(3, 7, 3, 2)),
];
const BIG: Layout = [
  ...[0, 3, 8].map((z): Placed => ({ kind: 'boiler', x: 4, z, rot: 0 })),
  ...[1, 8].flatMap((z): Layout => [{ kind: 'turbine', x: 9, z, rot: 0 }, { kind: 'generator', x: 12, z, rot: 0 }]),
  { kind: 'tank', x: 8, z: 5, rot: 0 },
  ...lay('thick', [6, 1], [6, 4], [6, 9], ...run(7, 1, 7, 9), [8, 2], [8, 9]),
  ...lay('water', ...run(10, 4, 10, 7), ...run(9, 7, 3, 7), ...run(3, 1, 3, 6), [3, 8], [3, 9], [7, 8], [7, 9], [7, 10], ...run(7, 11, 10, 11)),
  ...lay('belt', ...run(3, 1, 3, 9)),
];

// ---------------------------------------------------------------- the network

/** How a machine is getting on (for its card and lamp). */
export type UnitState = 'work' | 'wait' | 'broken';

/** Steam that can flow: which boiler, which engine, how much, over how many tiles. */
interface Drive {
  id: number;
  kind: 'engine' | 'turbine';
  /** Most steam it can get, and the MW it makes of it. */
  steam: number;
  mw: number;
}

/** What the layout is good for (worked out anew when it, the crew or the level changes). */
interface Net {
  drives: Drive[];
  /** Most power (MW), and the steam for it. */
  cap: number;
  steam: number;
  /** Coal a second: the working boilers can burn / get fed; steam the engines can take. */
  burn: number;
  feed: number;
  takes: number;
  /** Boilers that work → coal a second they get. */
  fed: Map<number, number>;
  tanks: number[];
  /** Where tanks hang on a pipe (see `tankTap`). */
  taps: Array<{ x: number; z: number; dir: Rot }>;
  /** Part → what is wrong with it. */
  issues: Map<number, string>;
  step: number;
  /** Tiles steam and water run along (boiler → engine; engine → boiler). */
  flows: Array<{ kind: 'steam' | 'water'; path: Array<[number, number]>; from: number; to: number }>;
  /** Coal belt tiles in the order the coal goes over them, and the boilers they feed. */
  belts: Array<{ tile: [number, number]; from: Rot; to: Rot }>;
}

export interface PlantSave {
  parts: Placed[];
  stokers: number;
  fire: Fire;
  stored: number;
  tower: boolean;
  /** City need at the last months' ends (for the outlook). */
  needs: number[];
}
/** What the plant gets from outside. */
export interface PlantHost {
  /** Coal waiting at its stops / take some of it. */
  coal: number;
  burn(n: number): void;
  /** What the city wants of this plant now (MW; null: as much as it can), and how much of that is the winter's (1–WINTER). */
  need: number | null;
  winter: number;
}

export type Bottleneck = 'coal' | 'stoker' | 'boiler' | 'pipe' | 'engine';
export interface PlantReport {
  /** 1 a boiler, 2 its steam gets to an engine, 3 that has a generator, 4 the water comes back, PLANT_STEPS somebody feeds the fire. */
  step: number;
  state: 'setup' | 'nocoal' | 'short' | 'ok';
  /** MW: made now, wanted now, the most it could make. */
  mw: number;
  need: number;
  cap: number;
  /** MW from one unit of coal a month. */
  perCoal: number;
  /** Coal a month burned now; days the coal lasts (null: none is burned). */
  coal: number;
  days: number | null;
  slow: Bottleneck | null;
  /** Gauge: 0 none … 0.5 just right … 1 the valve blows. */
  pressure: number;
  valve: boolean;
  /** Tanks: filled (0–1), 0 of them: null. */
  tank: number | null;
  /** Need in the middle of winter; months till the city outgrows the plant (null: not soon). */
  winterNeed: number;
  outgrown: number | null;
  /** The first thing wrong in the layout: where (tiles), and why. */
  spot: [number, number] | null;
  why: string | null;
}
export const PLANT_STEPS = 5;
const MONTH = 30;
/** Output follows the need over about this many seconds. */
const TAU = 5;

type Listener = () => void;

export class PlantSim {
  private list: readonly Part[] = [];
  private grid: Record<Layer, Map<number, Part>> = { floor: new Map(), steam: new Map(), water: new Map(), belt: new Map() };
  private net: Net | null = null;
  private nextId = 1;
  private readonly listeners = new Set<Listener>();
  private past: Array<readonly Part[]> = [];
  private crew = 0;
  private firing: Fire = 'mid';
  private cooler = false;
  private level = 1;
  /** Steam in the tanks (MW · s). */
  private stored = 0;
  private mw = 0;
  /** Coal a second lately, and what was there / wanted at the last tick. */
  private burnRate = 0;
  private coal = 0;
  private need: number | null = null;
  private winter = 1;
  private needs: number[] = [];
  private press = 0;
  private blows = false;
  /** Seconds of play (for the view's fires and wheels). */
  time = 0;

  // ---------------------------------------------------------------- layout

  get parts(): readonly Part[] {
    return this.list;
  }
  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getParts = (): readonly Part[] => this.list;
  get empty(): boolean {
    return !this.list.length && !this.crew && !this.cooler;
  }
  get stokers(): number {
    return this.crew;
  }
  get fire(): Fire {
    return this.firing;
  }
  get tower(): boolean {
    return this.cooler;
  }

  /** What stands on a tile: the topmost thing, or that of one layer. */
  at(x: number, z: number, layer?: Layer): Part | null {
    const k = key(x, z);
    if (!inside(x, z)) return null;
    if (layer) return this.grid[layer].get(k) ?? null;
    return this.grid.floor.get(k) ?? this.grid.steam.get(k) ?? this.grid.belt.get(k) ?? this.grid.water.get(k) ?? null;
  }

  /** The layout with `add` put into it (the lines in its place go); nothing is changed. */
  with(add: Layout): Part[] {
    let next = this.list.slice();
    for (const a of add) {
      const mine = new Set(partTiles(a).map(([x, z]) => key(x, z)));
      next = next.filter((q) => !replaces(a.kind, q.kind) || !partTiles(q).some(([x, z]) => mine.has(key(x, z))));
      next.push({ ...bare(a), id: this.nextId++ });
    }
    return next;
  }
  /** The layout with `p` moved so that it is centred on (x, z), turned to `rot` (null: no room). */
  moved(p: Part, x: number, z: number, rot: Rot): Part[] | null {
    const [cx, cz] = partCorner(p.kind, x, z, rot), next = { kind: p.kind, x: cx, z: cz, rot };
    const rest = this.list.filter((q) => q.id !== p.id);
    if (partProblem(rest, next, Infinity)) return null;
    return [...this.with([next]).filter((q) => q.id !== p.id)];
  }
  /** The layout with `p` turned a quarter about its middle (null: no room). */
  turned(p: Part): Part[] | null {
    const [ax, az] = partCorner(p.kind, 0, 0, p.rot);
    return this.moved(p, p.x - ax, p.z - az, ((p.rot + 1) % 4) as Rot);
  }

  /** Change the layout; returns what it costs (negative: money back). */
  set(next: readonly Part[], remember = true): number {
    const cost = partsCost(next) - partsCost(this.list);
    if (remember) {
      this.past.push(this.list);
      if (this.past.length > 40) this.past.shift();
    }
    this.list = next;
    this.index();
    this.tell();
    return cost;
  }
  undoCost(): number | null {
    const was = this.past[this.past.length - 1];
    return was ? partsCost(was) - partsCost(this.list) : null;
  }
  undo(): void {
    const was = this.past.pop();
    if (was) this.set(was, false);
  }
  private index(): void {
    for (const g of Object.values(this.grid)) g.clear();
    for (const p of this.list) for (const [x, z] of partTiles(p)) this.grid[layerOf(p.kind)].set(key(x, z), p);
    this.net = null;
    // (A tank off its pipe for a moment keeps what is in it.)
    this.stored = Math.min(this.stored, this.list.filter((p) => p.kind === 'tank').length * TANK_HOLDS);
  }
  private tell(): void {
    for (const l of this.listeners) l();
  }

  // ---------------------------------------------------------------- people, switches

  hire(n = 1): void {
    this.crew = Math.max(0, this.crew + n);
    this.net = null;
    this.tell();
  }
  setFire(f: Fire): void {
    this.firing = f;
    this.tell();
  }
  buildTower(): void {
    this.cooler = true;
    this.net = null;
    this.tell();
  }
  setLevel(level: number): void {
    if (level === this.level) return;
    this.level = level;
    this.net = null;
  }
  getLevel(): number {
    return this.level;
  }
  wages(): number {
    return this.crew * STOKER.wage;
  }

  // ---------------------------------------------------------------- what the layout is good for

  /** Tiles of a layer joined to (x, z), each with its way back there: a breadth-first walk. */
  private reach(layer: 'steam' | 'water' | 'belt', starts: ReadonlyArray<[number, number]>): Map<number, { tile: [number, number]; prev: number }> {
    const g = this.grid[layer] as Map<number, Part>, seen = new Map<number, { tile: [number, number]; prev: number }>();
    const todo: Array<[number, number]> = [];
    for (const s of starts) if (inside(...s) && g.has(key(...s)) && !seen.has(key(...s))) {
      seen.set(key(...s), { tile: s, prev: -1 });
      todo.push(s);
    }
    for (let i = 0; i < todo.length; i++) {
      const [x, z] = todo[i];
      const from = g.get(key(x, z)) as Part;
      for (const [r, [dx, dz]] of ROT_DIR.entries()) {
        const nx = x + dx, nz = z + dz, k = key(nx, nz), q = inside(nx, nz) ? g.get(k) : undefined;
        if (!q || seen.has(k) || !joined(from, q, r)) continue;
        seen.set(k, { tile: [nx, nz], prev: key(x, z) });
        todo.push([nx, nz]);
      }
    }
    return seen;
  }

  /** Most steam from the boilers to the engines through the pipes (the better ones first). */
  private flow(boilers: Array<{ at: number; rate: number }>, drives: Array<{ at: number; takes: number }>): Array<{ steam: number; cools: number }> {
    // Every tile is two nodes, joined by an edge as strong as its pipe.
    const S = 0, E = 1, node = (k: number, out: 0 | 1) => 2 + k * 2 + out;
    const to: number[] = [], cap: number[] = [], edges = new Map<number, number[]>();
    const link = (a: number, b: number, c: number) => {
      for (const [u, v, w] of [[a, b, c], [b, a, 0]]) {
        const l = edges.get(u);
        if (l) l.push(to.length);
        else edges.set(u, [to.length]);
        to.push(v);
        cap.push(w);
      }
    };
    const pipes = this.grid.steam;
    for (const [k, p] of pipes) {
      link(node(k, 0), node(k, 1), PIPE_CAP[p.kind as 'steam' | 'thick']);
      const x = Math.floor(k / HALL_D), z = k % HALL_D;
      for (const [r, [dx, dz]] of ROT_DIR.entries()) {
        const q = inside(x + dx, z + dz) ? pipes.get(key(x + dx, z + dz)) : undefined;
        if (q && joined(p, q, r)) link(node(k, 1), node(key(x + dx, z + dz), 0), 9);
      }
    }
    for (const b of boilers) if (pipes.has(b.at)) link(S, node(b.at, 0), b.rate);
    const got = drives.map(() => ({ steam: 0, cools: 0 }));
    drives.forEach((d, i) => {
      if (!pipes.has(d.at)) return;
      link(node(d.at, 1), E, d.takes);
      for (let guard = 0; guard < 60; guard++) {
        const via = new Map<number, number>([[S, -1]]), todo = [S];
        for (let j = 0; j < todo.length && !via.has(E); j++)
          for (const e of edges.get(todo[j]) ?? []) if (cap[e] > 1e-6 && !via.has(to[e])) {
            via.set(to[e], e);
            todo.push(to[e]);
          }
        if (!via.has(E)) break;
        let most = Infinity, cools = 0;
        for (let v = E; v !== S; v = to[(via.get(v) as number) ^ 1]) {
          most = Math.min(most, cap[via.get(v) as number]);
          const pipe = v >= 2 && v % 2 ? pipes.get((v - 3) / 2) : undefined;
          if (pipe) cools += COOLS[pipe.kind as 'steam' | 'thick'];
        }
        for (let v = E; v !== S; v = to[(via.get(v) as number) ^ 1]) {
          cap[via.get(v) as number] -= most;
          cap[(via.get(v) as number) ^ 1] += most;
        }
        got[i].steam += most;
        got[i].cools += most * cools;
      }
    });
    return got;
  }

  private work(): Net {
    if (this.net) return this.net;
    const { list } = this;
    const issues = new Map<number, string>();
    const boilers = list.filter((p) => p.kind === 'boiler'), drives = list.filter((p): p is Part & { kind: 'engine' | 'turbine' } => isDriver(p.kind));
    const port = (p: Part, kind: PortKind) => portsOf(p).find((q) => q.kind === kind) as Port;
    const shut = (p: Part, kind: PortKind) => {
      const [x, z] = port(p, kind).at;
      return !inside(x, z) || inBunker(x, z) || !!this.at(x, z, 'floor');
    };
    // Who is joined to whom: steam from the boilers, water from the engines.
    const steam = new Map(boilers.map((b) => [b.id, this.reach('steam', [port(b, 'steam').at])]));
    const water = new Map(drives.map((d) => [d.id, this.reach('water', [port(d, 'water').at])]));
    const k = (p: Part, kind: PortKind) => key(...port(p, kind).at);
    const gets = (d: Part, b: Part) => steam.get(b.id)?.has(k(d, 'steam')) ?? false;
    const backTo = (d: Part, b: Part) => water.get(d.id)?.has(k(b, 'water')) ?? false;
    const gens = list.filter((p) => p.kind === 'generator');
    const driven = new Map<number, Part>();
    for (const d of drives) {
      const s = port(d, 'shaft');
      const g = gens.find((q) => q.rot % 2 === d.rot % 2 && this.at(...s.at, 'floor')?.id === q.id && this.middle(q, d));
      if (g) driven.set(d.id, g);
    }
    for (const b of boilers) {
      if (shut(b, 'steam')) issues.set(b.id, 'Elöl nem fér ki a gőzcső: hagyj neki egy mezőt');
      else if (shut(b, 'water')) issues.set(b.id, 'Hátul nem fér be a vízcső: hagyj neki egy mezőt');
      else if (!drives.some((d) => gets(d, b))) issues.set(b.id, drives.length ? 'Innen nem jut gőz a géphez: húzz gőzcsövet az elejétől' : 'Kell egy gép, amit a gőz hajt');
      else if (!drives.some((d) => backTo(d, b))) issues.set(b.id, 'Nem kap vizet: húzz kék csövet a hátuljához');
    }
    for (const d of drives) {
      if (shut(d, 'steam')) issues.set(d.id, 'Hátul nem fér be a gőzcső: hagyj neki egy mezőt');
      else if (!boilers.some((b) => gets(d, b))) issues.set(d.id, 'Nem kap gőzt: húzz gőzcsövet a hátuljához');
      else if (!driven.has(d.id)) issues.set(d.id, 'Nincs generátor a tengelyén: tedd közvetlenül elé, egy vonalba');
      else if (shut(d, 'water')) issues.set(d.id, 'Oldalt nem fér ki a vízcső: hagyj neki egy mezőt');
      else if (!boilers.some((b) => backTo(d, b))) issues.set(d.id, 'Nem megy vissza a víz: húzz kék csövet innen a kazán hátuljához');
    }
    for (const g of gens) if (![...driven.values()].includes(g)) issues.set(g.id, 'Nem hajtja semmi: egy gép tengelyéhez kell érnie');
    const goodB = boilers.filter((b) => !issues.has(b.id)), goodD = drives.filter((d) => !issues.has(d.id));

    // Coal: by belt, or by the stokers (the nearest boilers first).
    const starts: Array<[number, number]> = [];
    for (let i = 0; i <= BUNKER[3]; i++) starts.push([BUNKER[2] + 1, i]);
    for (let i = 0; i <= BUNKER[2]; i++) starts.push([i, BUNKER[3] + 1]);
    const belt = this.reach('belt', starts);
    const rate = BOILER_RATE * (this.level >= BURNER_LEVEL ? BURNER_GAIN : 1);
    const pace = STOKER_RATE * (list.some((p) => p.kind === 'sofa') ? SOFA_SPEED : 1);
    const fed = new Map<number, number>(), byBelt: Array<[number, Part]> = [];
    let hands = this.crew;
    const beside = (b: Part) => partTiles(b).flatMap(([x, z]) => ROT_DIR.map(([dx, dz]): [number, number] => [x + dx, z + dz])).find(([x, z]) => inside(x, z) && belt.has(key(x, z)));
    for (const b of [...goodB].sort((p, q) => coalWay(p) - coalWay(q))) {
      const by = beside(b);
      if (by) {
        fed.set(b.id, rate);
        byBelt.push([key(...by), b]);
        continue;
      }
      const each = pace / (1 + coalWay(b) / STOKER_FAR), n = Math.min(hands, rate / each);
      hands -= n;
      fed.set(b.id, n * each);
    }

    // Steam: what gets from the boilers that burn to the engines (turbines first).
    const order = [...goodD].sort((p, q) => YIELD[q.kind] - YIELD[p.kind]);
    const got = this.flow(goodB.map((b) => ({ at: k(b, 'steam'), rate: fed.get(b.id) ?? 0 })), order.map((d) => ({ at: k(d, 'steam'), takes: INTAKE[d.kind] })));
    const flows: Net['flows'] = [];
    const trace = (m: Map<number, { tile: [number, number]; prev: number }>, end: number) => {
      const path: Array<[number, number]> = [];
      for (let at = m.get(end); at; at = m.get(at.prev)) path.push(at.tile);
      return path.reverse();
    };
    const nearest = <A extends Part>(all: A[], len: (a: A) => number): A | null => all.reduce<A | null>((a, b) => (len(b) > 0 && (!a || len(b) < len(a)) ? b : a), null);
    for (const b of goodB) {
      const from = steam.get(b.id) as ReturnType<PlantSim['reach']>;
      const d = nearest(goodD, (q) => trace(from, k(q, 'steam')).length);
      if (d) flows.push({ kind: 'steam', path: trace(from, k(d, 'steam')), from: b.id, to: d.id });
    }
    for (const d of goodD) {
      const have = flows.some((f) => f.kind === 'steam' && f.to === d.id);
      const b = have ? null : nearest(goodB, (q) => trace(steam.get(q.id) as ReturnType<PlantSim['reach']>, k(d, 'steam')).length);
      if (b) flows.push({ kind: 'steam', path: trace(steam.get(b.id) as ReturnType<PlantSim['reach']>, k(d, 'steam')), from: b.id, to: d.id });
    }
    const wet = (d: Part, b: Part) => trace(water.get(d.id) as ReturnType<PlantSim['reach']>, k(b, 'water'));
    let wayBack = 0;
    for (const b of goodB) {
      const d = nearest(goodD, (q) => wet(q, b).length);
      if (!d) continue;
      const path = wet(d, b);
      wayBack = Math.max(wayBack, path.length);
      flows.push({ kind: 'water', path, from: d.id, to: b.id });
    }
    for (const d of goodD) {
      if (flows.some((f) => f.kind === 'water' && f.from === d.id)) continue;
      const b = nearest(goodB, (q) => wet(d, q).length);
      if (b) flows.push({ kind: 'water', path: wet(d, b), from: d.id, to: b.id });
    }
    const out: Drive[] = order.map((d, i) => {
      const { steam: s, cools } = got[i];
      const keeps = Math.max(0.3, 1 - (s > 0 ? cools / s : 0) - WATER_COOLS * wayBack) * (this.cooler && d.kind === 'turbine' ? TOWER.gain : 1);
      return { id: d.id, kind: d.kind, steam: s, mw: s * YIELD[d.kind] * keeps };
    });

    // Tanks have to touch a pipe that is in use.
    const live = new Set(goodB.flatMap((b) => [...(steam.get(b.id)?.keys() ?? [])]));
    const tanks: number[] = [], taps: Net['taps'] = [];
    const isLive = (x: number, z: number) => live.has(key(x, z));
    for (const t of list) {
      if (t.kind !== 'tank') continue;
      const tap = tankTap(list, t, isLive);
      if (tap) taps.push(tap);
      if (tap && goodD.length && isLive(tap.x, tap.z)) tanks.push(t.id);
      else issues.set(t.id, 'Nincs rákötve: egy működő gőzcső mellé tedd');
    }
    // Coal belts, on from the bunker.
    const belts: Net['belts'] = [];
    const used = new Set<number>();
    for (const [end] of byBelt) for (let at = belt.get(end), next: Rot | null = null; at; ) {
      const id = key(...at.tile), prev = belt.get(at.prev);
      const from: Rot = prev ? headed(prev.tile, at.tile) : at.tile[0] > BUNKER[2] ? 0 : 1;
      if (!used.has(id)) belts.push({ tile: at.tile, from, to: next ?? from });
      used.add(id);
      next = from;
      at = prev;
    }

    // How far the building has got.
    let step = 0;
    if (boilers.length) step = 1;
    const run2 = drives.filter((d) => boilers.some((b) => gets(d, b)));
    if (run2.length) step = 2;
    if (run2.some((d) => driven.has(d.id))) step = 3;
    if (goodB.length && goodD.length) step = 4;
    if (step === 4 && [...fed.values()].some((v) => v > 0)) step = PLANT_STEPS;
    return (this.net = {
      drives: out,
      cap: out.reduce((a, d) => a + d.mw, 0),
      steam: out.reduce((a, d) => a + d.steam, 0),
      burn: goodB.length * rate,
      feed: [...fed.values()].reduce((a, v) => a + v, 0),
      takes: goodD.reduce((a, d) => a + INTAKE[d.kind], 0),
      fed,
      tanks,
      taps,
      issues,
      step,
      flows,
      belts,
    });
  }
  /** Is generator `g` in line with the shaft of `d`? */
  private middle(g: Part, d: Part): boolean {
    const [gw, gd] = partSize(g.kind, g.rot), [dw, dd] = partSize(d.kind, d.rot);
    return d.rot % 2 ? g.x + gw / 2 === d.x + dw / 2 : g.z + gd / 2 === d.z + dd / 2;
  }
  /** Steam all the tanks hold. */
  holds(): number {
    return this.work().tanks.length * TANK_HOLDS;
  }

  // ---------------------------------------------------------------- running

  tick(dt: number, host: PlantHost, level: number): void {
    if (dt <= 0) return;
    this.setLevel(level);
    this.time += dt;
    const n = this.work();
    const { coal } = host;
    this.coal = coal;
    this.need = host.need;
    this.winter = host.winter;
    const f = FIRES[this.firing], holds = this.holds();
    const want = host.need === null ? n.cap : host.need * f.covers;
    // Steam for it, by the best engines first.
    let left = want, steam = 0;
    const each = n.steam > 0 ? n.cap / n.steam : 0;
    for (const d of n.drives) {
      const mw = Math.min(left, d.mw);
      if (d.mw > 0) steam += (mw / d.mw) * d.steam;
      left -= mw;
    }
    // What the boilers can do more goes into the tanks.
    const room = Math.max(0, holds * f.tank - this.stored);
    const spare = left <= 0 && each > 0 ? Math.min(n.steam - steam, room / each / dt) : 0;
    // (No less than a low fire in every boiler that is fed.)
    const low = n.fed.size && steam + spare > 0 ? Math.min(n.feed, n.burn * LOW_FIRE) : 0;
    const wish = Math.max(steam + spare, low);
    const burn = Math.min(wish, coal / dt);
    if (burn > 0) host.burn(burn * dt);
    const part = wish > 0 ? burn / wish : 0;
    let made = (want - Math.max(0, left)) * part;
    this.stored = Math.min(Math.max(holds, this.stored), this.stored + spare * part * each * dt);
    // Short of steam: the tanks help, as much as the engines can still take.
    const engines = n.drives.reduce((a, d) => a + INTAKE[d.kind] * YIELD[d.kind], 0);
    const help = Math.min(want - made, engines - made, holds > 0 ? this.stored / dt : 0);
    if (help > 0) {
      this.stored -= help * dt;
      made += help;
    }
    const a = 1 - Math.exp(-dt / TAU);
    this.mw += (made - this.mw) * a;
    this.burnRate += (burn - this.burnRate) * a;
    // The gauge: what there is of steam against what is wanted.
    this.blows = burn > steam + spare + 1e-6 || (left > 1 && n.feed > n.steam * 1.08 && coal > 0);
    const goal = burn <= 0 && help <= 0 ? 0 : this.blows ? 0.88 : want > 0 ? 0.55 * Math.min(1, made / want) ** 1.5 : 0.5;
    this.press += (goal - this.press) * (1 - Math.exp(-dt / 4));
  }

  /** MW it gives now. */
  power(): number {
    return this.mw;
  }
  /** The most it can give (MW). */
  capacity(): number {
    return this.work().cap;
  }
  closeMonth(): void {
    if (this.need === null) return;
    this.needs.push(this.need / this.winter);
    if (this.needs.length > 4) this.needs.shift();
  }

  report(): PlantReport {
    const n = this.work();
    const need = this.need ?? n.cap, base = need / this.winter;
    const short = n.step === PLANT_STEPS && need > n.cap * 1.02 + 1 && this.mw < need * 0.95;
    const nocoal = n.step === PLANT_STEPS && this.coal < 1;
    // What holds it back: the first of coal → boilers → pipes → engines that can't keep up.
    let slow: Bottleneck | null = null;
    if (nocoal) slow = 'coal';
    else if (need > n.cap * 0.97)
      slow = n.takes <= n.steam + 0.02 ? 'engine' : n.feed > n.steam + 0.02 ? 'pipe' : n.feed < n.burn - 0.02 ? 'stoker' : 'boiler';
    // The outlook: the city keeps growing as in the last months.
    const { needs } = this;
    const grows = needs.length > 1 ? (needs[needs.length - 1] - needs[0]) / (needs.length - 1) : 0;
    const till = grows > 1 ? (n.cap - need) / grows : null;
    const first = this.list.find((p) => n.issues.has(p.id));
    const [w, d] = first ? partSize(first.kind, first.rot) : [0, 0];
    return {
      step: n.step,
      state: n.step < PLANT_STEPS ? 'setup' : nocoal ? 'nocoal' : short ? 'short' : 'ok',
      mw: this.mw,
      need,
      cap: n.cap,
      perCoal: n.steam > 0 ? n.cap / n.steam / MONTH : 0,
      coal: this.burnRate * MONTH,
      days: this.burnRate > 0.001 ? this.coal / this.burnRate : null,
      slow,
      pressure: this.press,
      valve: this.blows,
      tank: n.tanks.length ? Math.min(1, this.stored / this.holds()) : null,
      winterNeed: base * WINTER,
      outgrown: till !== null && till > 0 && till < 12 ? till : null,
      spot: first ? [first.x + w / 2, first.z + d / 2] : null,
      why: first ? (n.issues.get(first.id) ?? null) : null,
    };
  }

  // ---------------------------------------------------------------- for the view

  /** How a machine does: a word for its card, and how hard it works (0–1). */
  unit(p: Part): { state: UnitState; why: string | null; run: number } {
    const n = this.work(), why = n.issues.get(p.id) ?? null;
    if (why) return { state: 'broken', why, run: 0 };
    const run = n.steam > 0 ? Math.min(1, this.burnRate / Math.max(0.01, Math.min(n.feed, n.steam * 1.1))) : 0;
    if (p.kind === 'boiler') {
      const fed = n.fed.get(p.id) ?? 0;
      if (fed <= 0) return { state: 'wait', why: 'nincs, aki etesse: vegyél fel fűtőt', run: 0 };
      if (this.coal < 1) return { state: 'wait', why: 'nincs szén', run: 0 };
      return { state: 'work', why: null, run };
    }
    if (isDriver(p.kind) || p.kind === 'generator') {
      const full = n.drives.reduce((a, d) => a + d.mw, 0);
      const r = full > 0 ? Math.min(1, this.mw / full) : 0;
      return r > 0.02 ? { state: 'work', why: null, run: r } : { state: 'wait', why: 'nem kap gőzt', run: 0 };
    }
    return { state: 'work', why: null, run: 0 };
  }
  /** Coal a second a boiler gets (0: nobody feeds it), and the most it could burn. */
  fed(id: number): { now: number; most: number } {
    return { now: this.work().fed.get(id) ?? 0, most: BOILER_RATE * (this.level >= BURNER_LEVEL ? BURNER_GAIN : 1) };
  }
  /** Most MW an engine can make here. */
  best(id: number): number {
    return this.work().drives.find((d) => d.id === id)?.mw ?? 0;
  }
  /** Where the tanks hang on their pipes. */
  taps(): Net['taps'] {
    return this.work().taps;
  }
  flows(): Net['flows'] {
    return this.work().flows;
  }
  belts(): Net['belts'] {
    return this.work().belts;
  }

  // ---------------------------------------------------------------- ready plants (old saves, the bot, tests; not the player)

  private plan(mw: number): { parts: Layout; stokers: number; tower: boolean } | null {
    if (this.work().cap >= mw) return null;
    const best = this.work().cap;
    if (mw <= 400 && best < 390) return { parts: SMALL, stokers: 3, tower: false };
    if (this.level < 3) return best < 780 ? { parts: DOUBLE, stokers: 8, tower: false } : null;
    if ((mw <= 1500 || this.level < 4) && best < 1500) return { parts: MEDIUM, stokers: 6, tower: false };
    if (this.level < 4) return null;
    // (Without its tank and cooling tower first.)
    if (mw <= 2200 && best < 2000) return { parts: BIG.filter((p) => p.kind !== 'tank'), stokers: 0, tower: false };
    return this.cooler ? null : { parts: BIG, stokers: 0, tower: true };
  }
  /** What a ready plant for `mw` would cost more than what stands here. */
  settlePrice(mw: number, level = this.level): number {
    this.setLevel(level);
    const p = this.plan(mw);
    if (!p) return 0;
    return Math.max(0, partsCost(p.parts) - partsCost(this.list)) + Math.max(0, p.stokers - this.crew) * STOKER.cost + (p.tower && !this.cooler ? TOWER.cost : 0);
  }
  settle(mw: number, level = this.level): void {
    this.setLevel(level);
    const p = this.plan(mw);
    if (!p) return;
    this.list = [];
    this.set(this.with(p.parts), false);
    this.past = [];
    this.crew = p.stokers;
    this.cooler ||= p.tower;
    this.net = null;
    this.tell();
  }

  // ---------------------------------------------------------------- saving

  exportState(): PlantSave {
    return { parts: this.list.map(bare), stokers: this.crew, fire: this.firing, stored: this.stored, tower: this.cooler, needs: [...this.needs] };
  }
  static from(s: PlantSave): PlantSim {
    const p = new PlantSim();
    // (Only what can really stand there: a save may come from another version.)
    const ok: Part[] = [];
    for (const q of s.parts ?? []) if (q.kind in PARTS && !partProblem(ok, q, Infinity)) ok.push({ ...bare(q), id: p.nextId++ });
    p.list = ok;
    p.index();
    p.crew = Math.max(0, Math.floor(s.stokers) || 0);
    p.net = null;
    p.firing = s.fire in FIRES ? s.fire : 'mid';
    p.cooler = !!s.tower;
    p.stored = Math.min(ok.filter((q) => q.kind === 'tank').length * TANK_HOLDS, Math.max(0, s.stored || 0));
    p.needs = (s.needs ?? []).filter((v) => Number.isFinite(v));
    return p;
  }
}

/** A part without its id. */
const bare = ({ kind, x, z, rot, ends }: Placed): Placed => (ends === undefined ? { kind, x, z, rot } : { kind, x, z, rot, ends });
/** Tiles between the coal and a boiler. */
export const coalWay = (p: Placed): number => Math.max(0, p.x - BUNKER[2] - 1) + Math.max(0, p.z - BUNKER[3] - 1);
const headed = (a: readonly [number, number], b: readonly [number, number]): Rot => (b[0] > a[0] ? 0 : b[1] > a[1] ? 1 : b[0] < a[0] ? 2 : 3);
