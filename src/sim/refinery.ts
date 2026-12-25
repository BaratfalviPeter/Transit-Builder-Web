/**
 * refinery — the INSIDE of a refinery: a hall with a grid where the player puts
 * down the machines, raises the distillation tower floor by floor, and lays the
 * pipes between them:
 *
 *   oil → 🔥 furnace → 🗼 tower ─ petrol ─→ 🛢️ tank → 🥣 mixer → ⛽ lorry / train
 *                          ├─ middle ──→ 🛢️ tank → mixer / cracker
 *                          └─ residue ─→ 🛢️ tank → ♨️ cracker → petrol again → mixer
 *
 * A refinery starts empty and gives nothing until the petrol gets from the tower
 * to the lorries. From then on it looks after itself: it heats as much oil as
 * comes, and slows down when its petrol has nowhere to go. What nobody uses
 * burns on the flare — the bigger the flame, the more money goes up in it.
 *
 * The higher the tower, the more petrol comes from the same oil. The mixer makes
 * a better grade (better paid) when it gets enough petrol from the cracker.
 *
 * Grid: tiles (x, z), HALL_W × HALL_D; the oil comes in at INLET, the petrol goes
 * out at OUTLET. Every stuff has pipes of its own kind (`Stuff`), each in a layer
 * of its own, so they may cross; which pipes are joined: piping.ts.
 *
 * Amounts are in units of oil. Pure TypeScript.
 */

import { ROT_DIR, type Rot } from './interior';
import { bits, joined, opposite, piping } from './piping';

export const HALL_W = 18;
export const HALL_D = 12;

export type UnitKind = 'furnace' | 'tower' | 'tank' | 'mixer' | 'cracker' | 'lab' | 'sofa' | 'plant';
/** What runs in the pipes. */
export type Stuff = 'crude' | 'hot' | 'petrol' | 'mid' | 'heavy' | 'cracked' | 'fuel';
export type PartKind = UnitKind | Stuff;
/** What comes off the tower. */
export type Cut = 'petrol' | 'mid' | 'heavy';
export const CUTS: readonly Cut[] = ['petrol', 'mid', 'heavy'];

export interface PartDef {
  label: string;
  icon: string;
  cost: number;
  /** Tiles along its direction, and across it. */
  size: readonly [number, number];
  level?: number;
  /** As many as may stand here. */
  max?: number;
  hint: string;
}
export const PIPE_COST = 20;
const pipe = (label: string, icon: string): PartDef => ({ label, icon, cost: PIPE_COST, size: [1, 1], hint: 'Csővezeték: kattints rá a Bontással, ha nem kell.' });
export const PARTS: Record<PartKind, PartDef> = {
  furnace: { label: 'Kemence', icon: '🔥', cost: 2500, size: [3, 2], max: 3, hint: 'Felforrósítja az olajat. Az egyik végén kéri, a másikon adja tovább a toronynak.' },
  tower: { label: 'Lepárlótorony', icon: '🗼', cost: 2000, size: [3, 3], max: 1, hint: 'Itt válik szét a forró olaj. Emeletenként építed: minél magasabb, annál több benzin lesz ugyanannyi olajból.' },
  tank: { label: 'Tartály', icon: '🛢️', cost: 800, size: [2, 2], hint: 'A torony csapjaiból ide folyik minden. Mindegy, melyik oldalán mész be.' },
  mixer: { label: 'Keverő', icon: '🥣', cost: 3000, size: [3, 3], level: 2, max: 1, hint: 'A benzinhez egy kis középpárlatot is kever, így több lesz belőle. Később jobb benzint is készít.' },
  cracker: { label: 'Krakkoló', icon: '♨️', cost: 8000, size: [3, 3], level: 4, max: 2, hint: 'A maradékból és a középpárlatból is benzint csinál. Ez kell a jobb benzinhez.' },
  lab: { label: 'Labor', icon: '🧪', cost: 1500, size: [3, 2], level: 3, max: 1, hint: 'Pontosabb lepárlás: egy kicsivel több benzin. Nélküle nincs jó és prémium benzin.' },
  sofa: { label: 'Pihenősarok', icon: '🛋️', cost: 200, size: [2, 2], hint: 'Egy pihenősarok 5%-kal gyorsítja a kemencéket (a többi már csak szép).' },
  plant: { label: 'Növény', icon: '🪴', cost: 20, size: [1, 1], hint: 'Csak a hangulat miatt.' },
  crude: pipe('Olajcső', '⚫'),
  hot: pipe('Forró olaj csöve', '🔴'),
  petrol: pipe('Benzincső', '🟡'),
  mid: pipe('Középpárlat csöve', '🟠'),
  heavy: pipe('Maradék csöve', '🟤'),
  cracked: pipe('Krakkolt benzin csöve', '⚪'),
  fuel: pipe('Kész benzin csöve', '🟢'),
};
/** What is in a pipe, in words. */
export const STUFF_NAME: Record<Stuff, string> = {
  crude: 'olaj', hot: 'forró olaj', petrol: 'benzin', mid: 'középpárlat', heavy: 'maradék', cracked: 'krakkolt benzin', fuel: 'kész benzin',
};
const STUFFS: ReadonlySet<PartKind> = new Set<PartKind>(['crude', 'hot', 'petrol', 'mid', 'heavy', 'cracked', 'fuel']);
export const isPipe = (k: PartKind): k is Stuff => STUFFS.has(k);

export interface Part {
  readonly id: number;
  readonly kind: PartKind;
  /** Its corner tile with the smallest x and z (as turned). */
  readonly x: number;
  readonly z: number;
  readonly rot: Rot;
  /** Pipes: the sides it goes on to other pipes and into machines (see piping.ts). */
  readonly ends?: number;
  /** The tower: how high it is, and what has a tap. */
  readonly floors?: number;
  readonly taps?: readonly Cut[];
}
export type Placed = Omit<Part, 'id'>;

// ---- what they can do

/** Oil a second a furnace heats. */
export const FURNACE_RATE = 0.8;
/** From this level on the furnaces have new burners. */
export const BURNER_LEVEL = 5;
export const BURNER_GAIN = 1.25;
export const SOFA_SPEED = 1.05;
/** Share of the heat lost on every tile of the hot pipe after the first two. */
const COOLS = 0.02;

/** The tower: the fewest floors it works with, and the most by the refinery's level. */
export const MIN_FLOORS = 3;
const TALLEST = [4, 5, 6, 7, 8];
export const maxFloors = (level: number): number => TALLEST[Math.min(TALLEST.length, Math.max(1, level)) - 1];
export const FLOOR_COST = 1500;
export const TAP_COST = 300;
/** Of 100 oil: petrol / middle distillate / residue by the number of floors (from MIN_FLOORS on); the rest is gas. */
const YIELDS: ReadonlyArray<Record<Cut, number>> = [
  { petrol: 0.44, mid: 0.24, heavy: 0.28 },
  { petrol: 0.52, mid: 0.22, heavy: 0.22 },
  { petrol: 0.58, mid: 0.2, heavy: 0.18 },
  { petrol: 0.63, mid: 0.18, heavy: 0.15 },
  { petrol: 0.67, mid: 0.165, heavy: 0.125 },
  { petrol: 0.7, mid: 0.155, heavy: 0.105 },
];
/** With a laboratory this much more petrol (from the middle). */
const LAB_GAIN = 0.03;
export function yieldOf(floors: number, lab = false): Record<Cut, number> {
  const y = YIELDS[Math.min(YIELDS.length, Math.max(MIN_FLOORS, floors) - MIN_FLOORS + 1) - 1];
  return lab ? { petrol: y.petrol + LAB_GAIN, mid: y.mid - LAB_GAIN, heavy: y.heavy } : y;
}
/** What gathers on a floor (0 = the lowest). */
export function cutOf(floor: number, floors: number): Cut {
  if (floor === 0) return 'heavy';
  return floor >= floors - Math.ceil((floors - 1) / 2) ? 'petrol' : 'mid';
}

/** A tank holds this much. */
export const TANK_HOLDS = 60;
/** Residue and middle distillate a second a cracker takes in; the petrol it makes of one; what it holds. */
export const CRACK_RATE = 0.4;
export const CRACK_YIELD = 0.75;
const CRACK_HOLDS = 20;
/** The pumps would empty a tank in about this many seconds: the more it holds, the faster. */
const DRAIN = 14;

/** Grades of petrol: how much better they are paid, and what goes into them (cracked petrol at least, middle distillate at most). */
export type Grade = 'plain' | 'good' | 'premium';
export const GRADES: Record<Grade, { label: string; pay: number; cracked: number; mid: number; level: number; hint: string }> = {
  plain: { label: 'Sima', pay: 1, cracked: 0, mid: 0.15, level: 1, hint: 'Bármiből elkészül: ebből lesz a legtöbb.' },
  good: { label: 'Jó', pay: 1.2, cracked: 0.1, mid: 0.1, level: 4, hint: 'Legalább 10% krakkolt benzin kell bele.' },
  premium: { label: 'Prémium', pay: 1.4, cracked: 0.25, mid: 0, level: 5, hint: 'Legalább 25% krakkolt benzin kell bele, és nem kerülhet bele középpárlat.' },
};
/** What the mixer makes of what it has: the chosen grade as far as the cracked petrol goes, plain petrol of the rest. */
export function mix(have: { petrol: number; cracked: number; mid: number }, grade: Grade): { petrol: number; cracked: number; mid: number; best: number; plain: number } {
  const g = GRADES[grade], light = have.petrol + have.cracked;
  let best = 0, petrol = 0, cracked = 0, mid = 0;
  if (g.cracked > 0) {
    best = Math.min(light / (1 - g.mid), have.cracked / g.cracked, g.mid > 0 ? have.mid / g.mid : Infinity);
    mid = best * g.mid;
    // (No more of the cracked than it needs, as long as there is other petrol.)
    petrol = Math.min(have.petrol, best * (1 - g.mid - g.cracked));
    cracked = best - mid - petrol;
  }
  const rest = light - petrol - cracked, m = Math.min(have.mid - mid, (rest * GRADES.plain.mid) / (1 - GRADES.plain.mid));
  return { petrol: have.petrol, cracked: have.cracked, mid: mid + m, best, plain: rest + m };
}

/** To reach the next level: petrol a month taken away, on average (index: the level now). */
export const REFINERY_LEVEL_FUEL = [0, 8, 14, 22, 36] as const;
const TOP_LEVEL = 5;

// ---- layout

export function partSize(kind: PartKind, rot: Rot): [number, number] {
  const [l, w] = PARTS[kind].size;
  return rot % 2 ? [w, l] : [l, w];
}
export function partTiles(p: Pick<Placed, 'kind' | 'x' | 'z' | 'rot'>): Array<[number, number]> {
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
export interface Port {
  /** What may run there (a tank: whatever comes first). */
  takes: readonly Stuff[];
  /** The tile just outside the machine, and the direction from the machine to it. */
  at: [number, number];
  dir: Rot;
  out: boolean;
}
/** Where the oil comes into the hall, and where the petrol leaves it. */
export const INLET: Port = { takes: ['crude'], at: [0, 4], dir: 0, out: true };
export const OUTLET: Port = { takes: ['petrol', 'fuel'], at: [HALL_W - 1, 8], dir: 2, out: false };

/** The tower's taps, by what they give: which of the three tiles before it. */
export const TAP_SIDE: Record<Cut, number> = { petrol: 0, mid: 1, heavy: 2 };
/** Where a machine is joined to the rest. */
export function portsOf(p: Placed): Port[] {
  const back = opposite(p.rot), l = PARTS[p.kind].size[0];
  const inn = (across: number, ...takes: Stuff[]): Port => ({ takes, at: local(p, -1, across), dir: back, out: false });
  const out = (across: number, ...takes: Stuff[]): Port => ({ takes, at: local(p, l, across), dir: p.rot, out: true });
  switch (p.kind) {
    case 'furnace':
      return [inn(1, 'crude'), out(1, 'hot')];
    case 'tower':
      return [inn(1, 'hot'), ...CUTS.filter((c) => p.taps?.includes(c)).map((c) => out(TAP_SIDE[c], c))];
    case 'tank':
      return [inn(0, ...CUTS, 'cracked'), out(0, ...CUTS, 'cracked')];
    case 'mixer':
      return [inn(0, 'petrol'), inn(1, 'cracked'), inn(2, 'mid'), out(1, 'fuel')];
    case 'cracker':
      return [inn(0, 'heavy'), inn(2, 'mid'), out(1, 'cracked')];
    default:
      return [];
  }
}
export const costOf = (p: Pick<Placed, 'kind' | 'floors' | 'taps'>): number => PARTS[p.kind].cost + (p.kind === 'tower' ? ((p.floors ?? 1) - 1) * FLOOR_COST + (p.taps?.length ?? 0) * TAP_COST : 0);
export const partsCost = (ps: ReadonlyArray<Pick<Placed, 'kind' | 'floors' | 'taps'>>): number => ps.reduce((a, p) => a + costOf(p), 0);

const key = (x: number, z: number) => x * HALL_D + z;
const inside = (x: number, z: number) => x >= 0 && z >= 0 && x < HALL_W && z < HALL_D;
const same = (a: readonly [number, number], b: readonly [number, number]) => a[0] === b[0] && a[1] === b[1];
/** Pipes of different stuff cross; machines share their tiles with nothing. */
const clash = (a: PartKind, b: PartKind) => !isPipe(a) || !isPipe(b) || a === b;
/** Does putting `a` down take `b` away, where they share a tile (pipes give way to machines and to their own kind)? */
const replaces = (a: PartKind, b: PartKind) => isPipe(b) && (!isPipe(a) || a === b);

/** Why a part can't stand there (for the player), or null. */
export function partProblem(parts: readonly Part[], p: Placed, level: number): string | null {
  const def = PARTS[p.kind], need = def.level ?? 1;
  if (level < need) return `A finomító ${need}. szintjétől`;
  if (def.max && parts.filter((q) => q.kind === p.kind).length >= def.max) return def.max > 1 ? `Legfeljebb ${def.max} fér a csarnokba` : 'Egy elég belőle';
  const tiles = partTiles(p);
  if (tiles.some(([x, z]) => !inside(x, z))) return 'Kilóg a csarnokból';
  if (!isPipe(p.kind) && tiles.some((t) => same(t, INLET.at))) return 'Itt jön be az olaj';
  if (!isPipe(p.kind) && tiles.some((t) => same(t, OUTLET.at))) return 'Itt megy ki a benzin';
  const mine = new Set(tiles.map(([x, z]) => key(x, z)));
  for (const q of parts) if (clash(p.kind, q.kind) && !replaces(p.kind, q.kind) && partTiles(q).some(([x, z]) => mine.has(key(x, z)))) return 'Itt már áll valami';
  return null;
}
/** A machine's side is shut: something stands before it, or the wall. */
const shutAt = (parts: readonly Placed[], at: readonly [number, number]) => !inside(...(at as [number, number])) || parts.some((q) => !isPipe(q.kind) && partTiles(q).some((t) => same(t, at)));
/** A warning (it can stand there): no room is left for one of its pipes, or null. */
export function portShut(parts: readonly Part[], p: Placed): string | null {
  const ports = portsOf(p.kind === 'tower' ? { ...p, taps: CUTS } : p), shut = ports.filter((q) => shutAt(parts, q.at));
  return shut.length > (p.kind === 'tank' ? 1 : 0) ? 'Itt nem fér el a csöve' : null;
}

// ---- which pipes are joined

/** Does a pipe go into this side of a machine: it was drawn there, or its loose end lies before it (one that only runs past doesn't). */
function enters(parts: readonly Placed[], p: Placed, port: Port): boolean {
  if (!same(port.at, [p.x, p.z]) || !(port.takes as readonly PartKind[]).includes(p.kind)) return false;
  return !!((p.ends ?? 15) & (1 << opposite(port.dir))) || bits(tubes.pipeEnds(parts, p)) <= 1;
}
/** What a tank is for: whatever pipe came first (null: none yet). */
export function tankStuff(parts: readonly Placed[], tank: Placed): Cut | 'cracked' | null {
  const ports = portsOf(tank);
  return (parts.find((q) => isPipe(q.kind) && ports.some((t) => enters(parts, q, t)))?.kind as Cut | undefined) ?? null;
}
const goesInto = (parts: readonly Placed[], p: Placed, q: Placed, port: Port) => enters(parts, p, port) && (q.kind !== 'tank' || tankStuff(parts, q) === p.kind);
/** The sides on which a pipe goes into a machine, or out of the hall (bits). */
export function portEnds(parts: readonly Placed[], p: Placed): number {
  let n = 0;
  for (const t of [INLET, OUTLET]) if (enters(parts, p, t)) n |= 1 << opposite(t.dir);
  for (const q of parts) if (!isPipe(q.kind)) for (const t of portsOf(q)) if (goesInto(parts, p, q, t)) n |= 1 << opposite(t.dir);
  return n;
}
const tubes = piping<PartKind, Placed>((k) => k, portEnds);
/** The sides on which a pipe really is joined to another one (bits). */
export const pipeEnds = (parts: readonly Placed[], p: Placed): number => tubes.pipeEnds(parts, p);

/** What a pipe drawn along `path` lays and joins: where it begins and ends before a machine that takes it, it goes in. */
export function drawPipe(parts: readonly Placed[], kind: Stuff, path: ReadonlyArray<readonly [number, number]>): Placed[] {
  const out: Placed[] = tubes.draw(parts, kind, path);
  const ports = [...parts.filter((q) => !isPipe(q.kind)).flatMap((q) => portsOf(q).filter(() => q.kind !== 'tank' || (tankStuff(parts, q) ?? kind) === kind)), INLET, OUTLET].filter((t) => t.takes.includes(kind));
  for (const at of [path[0], path[path.length - 1]]) {
    const i = out.findIndex((p) => same([p.x, p.z], at));
    for (const t of ports) if (same(t.at, at)) out[i] = { ...out[i], ends: (out[i].ends ?? 0) | (1 << opposite(t.dir)) };
  }
  return out;
}

export interface Opening {
  stuff: Stuff;
  at: [number, number];
  dir: Rot;
  out: boolean;
}
/** The ends of the machines (and of the hall) with no pipe yet. */
export function openings(parts: readonly Placed[]): Opening[] {
  const out: Opening[] = [];
  const has = (t: Port, stuff: Stuff) => parts.some((p) => p.kind === stuff && enters(parts, p, t));
  const add = (t: Port, stuff: Stuff) => !has(t, stuff) && !shutAt(parts, t.at) && out.push({ stuff, at: t.at, dir: t.dir, out: t.out });
  add(INLET, 'crude');
  if (!has(OUTLET, 'fuel') && !has(OUTLET, 'petrol')) add(OUTLET, parts.some((p) => p.kind === 'mixer') ? 'fuel' : 'petrol');
  for (const q of parts) {
    const tank = q.kind === 'tank' ? tankStuff(parts, q) : null;
    for (const t of portsOf(q)) if (q.kind !== 'tank') add(t, t.takes[0]);
    else if (tank) add({ ...t, out: true }, tank);
  }
  return out;
}
/** What a pipe begun on tile (x, z) would carry: what an open end there gives, or the pipe there does (null: nothing begins there). */
export function stuffAt(parts: readonly Placed[], x: number, z: number): Stuff | null {
  const open = openings(parts).filter((o) => same(o.at, [x, z]));
  if (open.length) return (open.find((o) => o.out) ?? open[0]).stuff;
  const here = parts.filter((p) => isPipe(p.kind) && p.x === x && p.z === z);
  const loose = here.find((p) => bits(pipeEnds(parts, p) | portEnds(parts, p)) <= 1);
  return ((loose ?? here[here.length - 1])?.kind as Stuff | undefined) ?? null;
}

type Layout = ReadonlyArray<Placed>;
/** Pipes along corners (tiles), joined to every pipe of their kind beside them. */
const lay = (kind: Stuff, ...corners: Array<[number, number]>): Layout => {
  const out: Placed[] = [{ kind, x: corners[0][0], z: corners[0][1], rot: 0 }];
  for (let i = 1; i < corners.length; i++) {
    const [ax, az] = corners[i - 1], [bx, bz] = corners[i];
    for (let n = 1; n <= Math.abs(bx - ax) + Math.abs(bz - az); n++) out.push({ kind, x: ax + Math.sign(bx - ax) * n, z: az + Math.sign(bz - az) * n, rot: 0 });
  }
  return out;
};
/**
 * Complete refineries. Never offered to the player, who has to put their own
 * together: for old saves, the balance bot and the tests (see `settle`).
 */
const FURNACES: readonly Layout[] = [
  [{ kind: 'furnace', x: 2, z: 3, rot: 0 }, ...lay('crude', [0, 4], [1, 4]), ...lay('hot', [5, 4], [6, 4])],
  [{ kind: 'furnace', x: 2, z: 6, rot: 0 }, ...lay('crude', [1, 5], [1, 7]), ...lay('hot', [5, 7], [5, 5])],
  [{ kind: 'furnace', x: 2, z: 9, rot: 0 }, ...lay('crude', [1, 8], [1, 10]), ...lay('hot', [5, 10], [5, 8])],
];
const TOWER = (floors: number, ...taps: Cut[]): Placed => ({ kind: 'tower', x: 7, z: 3, rot: 0, floors, taps });
const PETROL: Layout = [{ kind: 'tank', x: 12, z: 1, rot: 0 }, ...lay('petrol', [10, 3], [10, 1], [11, 1])];
const SMALL: Layout = [...FURNACES[0], TOWER(4, 'petrol'), ...PETROL, ...lay('petrol', [14, 1], [17, 1], [17, 8])];
const MEDIUM: Layout = [
  ...FURNACES[0],
  ...FURNACES[1],
  TOWER(6, ...CUTS),
  ...PETROL,
  { kind: 'tank', x: 12, z: 4, rot: 0 },
  { kind: 'tank', x: 8, z: 8, rot: 0 },
  { kind: 'mixer', x: 15, z: 4, rot: 1 },
  ...lay('petrol', [14, 1], [17, 1], [17, 3]),
  ...lay('mid', [10, 4], [11, 4]),
  ...lay('mid', [14, 4], [14, 3], [15, 3]),
  ...lay('heavy', [10, 5], [10, 8]),
  ...lay('fuel', [16, 7], [16, 8], [17, 8]),
];
const BIG: Layout = [
  ...MEDIUM.map((p) => (p.kind === 'tower' ? TOWER(7, ...CUTS) : p)),
  { kind: 'cracker', x: 11, z: 8, rot: 3 },
  { kind: 'lab', x: 2, z: 0, rot: 0 },
  ...lay('heavy', [10, 9], [10, 11], [11, 11]),
  ...lay('mid', [14, 5], [14, 11], [13, 11]),
  ...lay('cracked', [12, 7], [14, 7], [14, 2], [16, 2], [16, 3]),
];

// ---------------------------------------------------------------- the network

/** Where one stuff gets to. */
interface Line {
  /** Ids of the tanks on it. */
  tanks: number[];
  /** Machines it gets into (0: out of the hall), with the tiles of pipe on the way there. */
  into: Map<number, number>;
}
/** One step along a pipe, from a tile's middle to the next one's (for the beads that show the flow). */
export interface Flow {
  stuff: Stuff;
  a: [number, number];
  b: [number, number];
}
/** What the layout is good for (worked out anew when it or the level changes). */
interface Net {
  tower: Part | null;
  /** Oil a second the furnaces send up the tower. */
  heat: number;
  yields: Record<Cut, number>;
  /** What the tanks for it hold. */
  holds: Record<Cut | 'cracked', number>;
  /** The petrol goes out through the mixer / straight. */
  mixer: boolean;
  direct: boolean;
  /** The mixer gets middle distillate / cracked petrol. */
  mid: boolean;
  /** Crackers at work, and what they get. */
  crackers: number;
  cracks: { heavy: boolean; mid: boolean };
  lab: boolean;
  working: Set<number>;
  tanks: Map<number, Cut | 'cracked'>;
  issues: Map<number, string>;
  step: number;
  flows: Flow[];
}

export interface RefinerySave {
  parts: Placed[];
  level: number;
  grade: Grade;
  stock: Record<Cut | 'cracked', number>;
  /** Petrol taken away a month, on average, and the months since the level changed. */
  sent: number;
  months: number;
  /** How much better than plain the petrol waiting for the lorries is paid. */
  pay: number;
}
/** What the refinery gets from outside. */
export interface RefineryHost {
  /** Oil waiting / take some of it. */
  oil: number;
  burn(n: number): void;
  /** Room for petrol at the lorries / leave some there (`pay`: how much better than plain it is paid). */
  room: number;
  put(n: number, pay: number): void;
}

/** What 100 units of oil turn into here. */
export interface Outcome {
  /** Petrol, how much better than plain it is paid on average, and what burns on the flare. */
  fuel: number;
  pay: number;
  lost: number;
  /** What the petrol is made of (shares of it), and the share that is of the chosen grade. */
  shares: { petrol: number; cracked: number; mid: number };
  best: number;
}
export type Bottleneck = 'oil' | 'full' | 'furnace';
export interface RefineryReport {
  /** 1 a furnace gets oil, 2 the hot oil gets to a tower high enough, 3 its petrol to a tank, REFINERY_STEPS that out to the lorries. */
  step: number;
  state: 'setup' | 'nooil' | 'full' | 'ok';
  /** Oil a month: used now, the most it could use. */
  oil: number;
  cap: number;
  /** Petrol a month now. */
  fuel: number;
  /** Share of the oil that burns on the flare now. */
  waste: number;
  outcome: Outcome;
  /** Filled (0–1) / null: no tank for it. */
  tanks: Record<Cut | 'cracked', number | null>;
  /** What burns because its tank is full. */
  over: Cut | null;
  /** The first thing wrong in the layout: where (tiles), and why. */
  spot: [number, number] | null;
  why: string | null;
}
export const REFINERY_STEPS = 4;
const MONTH = 30;
/** What is shown follows what happens over about this many seconds. */
const TAU = 4;

type Listener = () => void;
const none = (): Record<Cut | 'cracked', number> => ({ petrol: 0, mid: 0, heavy: 0, cracked: 0 });

export class RefinerySim {
  private list: readonly Part[] = [];
  private net: Net | null = null;
  private nextId = 1;
  private readonly listeners = new Set<Listener>();
  private past: Array<readonly Part[]> = [];
  private chosen: Grade = 'plain';
  private level = 1;
  private stock = none();
  /** Smoothed: oil used, petrol made, burned on the flare, going through the crackers (a second). */
  private now = { oil: 0, fuel: 0, lost: 0, crack: 0 };
  private oil = 0;
  private room = Infinity;
  private spilt: Record<Cut, number> = { petrol: 0, mid: 0, heavy: 0 };
  private sentNow = 0;
  private sent = 0;
  private months = 0;
  /** See RefinerySave. */
  pay = 1;
  /** The level went up at the last month's end. */
  trend = 0;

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
    return !this.list.length;
  }
  get grade(): Grade {
    return this.chosen;
  }
  get tower(): Part | null {
    return this.list.find((p) => p.kind === 'tower') ?? null;
  }

  /** The layout with `add` put into it (the pipes in its place go); nothing is changed. */
  with(add: Layout): Part[] {
    let next = this.list.slice();
    for (const a of add) {
      const mine = new Set(partTiles(a).map(([x, z]) => key(x, z)));
      next = next.filter((q) => !replaces(a.kind, q.kind) || !partTiles(q).some(([x, z]) => mine.has(key(x, z))));
      next.push({ ...bare(a), id: this.nextId++ });
    }
    return next;
  }
  /** The layout with `p` turned a quarter about its middle (null: no room). */
  turned(p: Part): Part[] | null {
    const [ax, az] = partCorner(p.kind, 0, 0, p.rot), rot = ((p.rot + 1) % 4) as Rot;
    const [x, z] = partCorner(p.kind, p.x - ax, p.z - az, rot), next: Placed = { ...bare(p), x, z, rot };
    if (partProblem(this.list.filter((q) => q.id !== p.id), next, Infinity)) return null;
    return this.with([next]).filter((q) => q.id !== p.id);
  }
  /** The layout with the tower changed. */
  private towered(change: (t: Part) => Partial<Placed>): Part[] {
    return this.list.map((p) => (p.kind === 'tower' ? { ...p, ...change(p) } : p));
  }
  /** Why the tower can't get one more floor, or null. */
  floorProblem(): string | null {
    const t = this.tower;
    if (!t) return 'Előbb tedd le a tornyot';
    if ((t.floors ?? 1) < maxFloors(this.level)) return null;
    return this.level < TOP_LEVEL ? `Ennél magasabb a ${this.level + 1}. szinttől lehet` : 'Ennél magasabb nem lehet';
  }
  withFloor(): Part[] {
    return this.towered((t) => ({ floors: (t.floors ?? 1) + 1 }));
  }
  /** The layout with a tap for `cut` put on the tower, or taken off it. */
  withTap(cut: Cut, on = true): Part[] {
    return this.towered((t) => ({ taps: CUTS.filter((c) => (c === cut ? on : t.taps?.includes(c))) }));
  }

  /** Change the layout; returns what it costs (negative: money back). */
  set(next: readonly Part[], remember = true): number {
    const cost = partsCost(next) - partsCost(this.list);
    if (remember) {
      this.past.push(this.list);
      if (this.past.length > 40) this.past.shift();
    }
    this.list = next;
    this.net = null;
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
  private tell(): void {
    for (const l of this.listeners) l();
  }
  setGrade(g: Grade): void {
    this.chosen = g;
    this.tell();
  }
  /** Why this grade can't be made here, or null. */
  gradeProblem(g: Grade): string | null {
    if (this.level < GRADES[g].level) return `${GRADES[g].level}. szinttől`;
    if (g === 'plain') return null;
    const n = this.work();
    if (!n.lab) return 'Labor kell hozzá';
    return n.crackers ? null : 'Működő krakkoló kell hozzá';
  }
  getLevel(): number {
    return this.level;
  }
  /** Petrol was taken away (negative: brought back). */
  took(n: number): void {
    this.sentNow = Math.max(0, this.sentNow + n);
  }

  // ---------------------------------------------------------------- what the layout is good for

  /** Along the pipes of `kind` from these open sides on, through the tanks. */
  private walk(kind: Stuff, starts: readonly Port[], flows: Flow[]): Line {
    const { list } = this;
    const pipes = new Map(list.filter((p) => p.kind === kind).map((p) => [key(p.x, p.z), p]));
    const line: Line = { tanks: [], into: new Map() };
    const ends = [{ id: 0, q: null as Part | null, port: OUTLET }, ...list.filter((q) => !isPipe(q.kind)).flatMap((q) => portsOf(q).map((port) => ({ id: q.id, q, port })))].filter(
      (e) => e.port.takes.includes(kind) && (e.q?.kind !== 'tank' || tankStuff(list, e.q) === kind),
    );
    const seen = new Map<number, { prev: number; way: number }>(), todo: number[] = [], used = new Set<number>();
    const go = (k: number, prev: number, way: number) => {
      if (seen.has(k)) return;
      seen.set(k, { prev, way });
      todo.push(k);
    };
    for (const s of starts) {
      const p = pipes.get(key(...s.at));
      if (inside(...s.at) && p && enters(list, p, s)) go(key(...s.at), -1, 1);
    }
    const mark = (k: number) => {
      for (let at = k; at >= 0 && !used.has(at); at = seen.get(at)?.prev ?? -1) used.add(at);
    };
    for (let i = 0; i < todo.length; i++) {
      const k = todo[i], p = pipes.get(k) as Part, { way } = seen.get(k) as { way: number };
      ROT_DIR.forEach(([dx, dz], r) => {
        const q = inside(p.x + dx, p.z + dz) ? pipes.get(key(p.x + dx, p.z + dz)) : undefined;
        if (q && joined(p, q, r)) go(key(q.x, q.z), k, way + 1);
      });
      for (const e of ends) {
        if (!enters(list, p, e.port) || (e.port.out && e.q?.kind !== 'tank')) continue;
        mark(k);
        if (e.q?.kind !== 'tank') {
          if (!line.into.has(e.id)) line.into.set(e.id, way);
        } else if (!line.tanks.includes(e.id)) {
          line.tanks.push(e.id);
          for (const o of ends) {
            const next = o.id === e.id && o.port !== e.port ? pipes.get(key(...o.port.at)) : undefined;
            if (next && inside(...o.port.at) && enters(list, next, o.port)) go(key(next.x, next.z), k, way + 3);
          }
        }
      }
    }
    for (const k of used) {
      const prev = seen.get(k)?.prev ?? -1, a = pipes.get(prev), b = pipes.get(k);
      if (a && b && Math.abs(a.x - b.x) + Math.abs(a.z - b.z) === 1) flows.push({ stuff: kind, a: [a.x, a.z], b: [b.x, b.z] });
    }
    return line;
  }

  private work(): Net {
    if (this.net) return this.net;
    const { list } = this, issues = new Map<number, string>(), flows: Flow[] = [], working = new Set<number>();
    const of = (kind: PartKind) => list.filter((p) => p.kind === kind);
    const outs = (ps: readonly Part[], kind: Stuff) => ps.flatMap((p) => portsOf(p).filter((t) => t.out && t.takes[0] === kind));
    const furnaces = of('furnace'), tower = this.tower, crackers = of('cracker'), mixer = of('mixer')[0] ?? null;
    const crude = this.walk('crude', [INLET], flows);
    // The hot oil, from each furnace on its own (its way counts: it cools).
    let heat = 0;
    const speed = FURNACE_RATE * (this.level >= BURNER_LEVEL ? BURNER_GAIN : 1) * (of('sofa').length ? SOFA_SPEED : 1);
    const hot = furnaces.filter((f) => {
      const seen: Flow[] = [], way = this.walk('hot', outs([f], 'hot'), seen).into.get(tower?.id ?? -1);
      const fed = crude.into.has(f.id);
      if (shutAt(list, portsOf(f)[0].at)) issues.set(f.id, 'Nem fér oda az olaj csöve: hagyj a végénél egy mezőt');
      else if (!fed) issues.set(f.id, 'Nem kap olajat: húzz ide csövet a bal fal fekete csonkjától');
      else if (way === undefined) issues.set(f.id, tower ? 'Nem jut tovább a forró olaj: húzz csövet a piros nyíltól a toronyhoz' : 'Kell egy torony, ahová a forró olaj megy');
      if (!fed || way === undefined) return false;
      flows.push(...seen);
      heat += speed * Math.max(0.5, 1 - COOLS * Math.max(0, way - 2));
      working.add(f.id);
      return true;
    });
    const high = (tower?.floors ?? 1) >= MIN_FLOORS, lines = {} as Record<Cut | 'cracked' | 'fuel', Line>;
    const from = tower ? [tower] : [];
    for (const c of CUTS) lines[c] = this.walk(c, outs(from, c), flows);
    lines.fuel = this.walk('fuel', mixer ? outs([mixer], 'fuel') : [], flows);
    lines.cracked = this.walk('cracked', outs(crackers, 'cracked'), flows);
    const holds = none(), tanks = new Map<number, Cut | 'cracked'>();
    for (const c of [...CUTS, 'cracked'] as const) {
      holds[c] = lines[c].tanks.length * TANK_HOLDS;
      for (const id of lines[c].tanks) tanks.set(id, c);
    }
    const stored = (c: Cut, id: number) => holds[c] > 0 && lines[c].into.has(id);
    const mixes = !!mixer && stored('petrol', mixer.id) && lines.fuel.into.has(0);
    const direct = !mixes && stored('petrol', 0);
    const lab = of('lab').length > 0;
    let cracks = 0;
    const gets = { heavy: false, mid: false };
    for (const c of crackers) {
      const h = stored('heavy', c.id), m = stored('mid', c.id), own = this.walk('cracked', outs([c], 'cracked'), []);
      if (!h && !m) issues.set(c.id, 'Nem kap semmit: köss ide egy tartályt a maradékkal (vagy a középpárlattal)');
      else if (!mixer || !own.into.has(mixer.id)) issues.set(c.id, mixer ? 'Nem megy innen semmi a keverőbe: húzz oda csövet az elejétől' : 'Kell hozzá egy keverő, ahová a benzinje megy');
      else {
        cracks++;
        gets.heavy ||= h;
        gets.mid ||= m;
        working.add(c.id);
      }
    }
    if (tower) {
      if (!high) issues.set(tower.id, `Még alacsony: legalább ${MIN_FLOORS} emelet kell (most ${tower.floors ?? 1})`);
      else if (!hot.length) issues.set(tower.id, furnaces.length ? 'Nem kap forró olajat: húzz ide csövet a kemence végétől' : 'Kell egy kemence, ami felforrósítja az olajat');
      else if (!tower.taps?.includes('petrol')) issues.set(tower.id, 'Nincs benzincsapja: tegyél csapot az egyik sárga emeletre');
      else if (!lines.petrol.tanks.length) issues.set(tower.id, 'A benzin nem jut tartályba: húzz csövet a sárga nyíltól egy tartályhoz');
      else {
        working.add(tower.id);
        const dry = (['mid', 'heavy'] as const).find((c) => tower.taps?.includes(c) && !lines[c].tanks.length);
        if (dry) issues.set(tower.id, `A ${STUFF_NAME[dry]} csapja nincs tartályra kötve: elég a fáklyán`);
      }
    }
    if (mixer && !mixes) issues.set(mixer.id, stored('petrol', mixer.id) ? 'Nem jut ki a kész benzin: húzz csövet az elejétől a jobb fal csonkjáig' : 'Nem kap benzint: húzz ide csövet a benzintartálytól');
    else if (mixer) working.add(mixer.id);
    for (const t of of('tank')) {
      const c = tanks.get(t.id);
      if (!c) issues.set(t.id, tankStuff(list, t) ? 'A cső nem ér el a toronyig' : 'Üres: köss rá egy csövet a torony valamelyik csapjától');
      else if (c === 'petrol' && !mixes && !direct) issues.set(t.id, 'Innen nem megy tovább a benzin: húzz csövet a jobb fal csonkjáig');
      else working.add(t.id);
    }
    let step = 0;
    if (furnaces.some((f) => crude.into.has(f.id))) step = 1;
    if (hot.length && high) step = 2;
    if (step === 2 && holds.petrol > 0) step = 3;
    if (step === 3 && (mixes || direct)) step = REFINERY_STEPS;
    return (this.net = {
      tower,
      heat,
      yields: yieldOf(tower?.floors ?? 1, lab),
      holds,
      mixer: mixes,
      direct,
      mid: mixes && stored('mid', (mixer as Part).id),
      crackers: mixes ? cracks : 0,
      cracks: gets,
      lab,
      working,
      tanks,
      issues,
      step,
      flows,
    });
  }

  // ---------------------------------------------------------------- running

  /** The chosen grade, if it can be made. */
  private making(g = this.chosen): Grade {
    return this.gradeProblem(g) ? 'plain' : g;
  }

  tick(dt: number, host: RefineryHost): void {
    if (dt <= 0) return;
    const n = this.work(), { stock } = this;
    this.oil = host.oil;
    this.room = host.room;
    // The furnaces hold back when the petrol's tanks fill up.
    const free = n.holds.petrol > 0 ? Math.min(1, Math.max(0, (n.holds.petrol - stock.petrol) / (n.holds.petrol * 0.15))) : 0;
    const used = n.step >= 3 ? Math.min(n.heat * free * dt, host.oil) : 0;
    if (used > 0) host.burn(used);
    const drain = 1 - Math.exp(-dt / DRAIN);
    // Up the tower: every cut to its tanks, what doesn't fit (and the gas) to the flare.
    let lost = used * (1 - n.yields.petrol - n.yields.mid - n.yields.heavy);
    for (const c of CUTS) {
      const all = used * n.yields[c], k = Math.min(all, Math.max(0, n.holds[c] - stock[c]));
      stock[c] += k;
      lost += all - k;
      this.spilt[c] += ((n.holds[c] > 0 ? all - k : 0) / dt - this.spilt[c]) * (1 - Math.exp(-dt / TAU));
    }
    // The crackers: the residue first, then the middle the mixer has no use for.
    let crack = 0;
    const roomC = Math.max(0, n.holds.cracked + CRACK_HOLDS - stock.cracked) / CRACK_YIELD;
    if (n.crackers) {
      const most = Math.min(CRACK_RATE * n.crackers * dt, roomC);
      const h = n.cracks.heavy ? Math.min(most, stock.heavy * drain) : 0;
      const keep = n.mid && GRADES[this.making()].mid > 0 ? n.holds.mid * 0.3 : 0;
      const m = n.cracks.mid ? Math.min(most - h, Math.max(0, stock.mid - keep) * drain) : 0;
      stock.heavy -= h;
      stock.mid -= m;
      crack = h + m;
      stock.cracked += crack * CRACK_YIELD;
      lost += crack * (1 - CRACK_YIELD);
    }
    // Out to the lorries, through the mixer or straight.
    let fuel = 0;
    if (host.room > 0 && (n.mixer || n.direct)) {
      const petrol = stock.petrol * drain;
      const out = n.mixer ? mix({ petrol, cracked: stock.cracked * drain, mid: n.mid ? stock.mid : 0 }, this.making()) : { petrol, cracked: 0, mid: 0, best: 0, plain: petrol };
      const all = out.best + out.plain, part = all > 0 ? Math.min(1, host.room / all) : 0;
      for (const c of ['petrol', 'cracked', 'mid'] as const) stock[c] = Math.max(0, stock[c] - out[c] * part);
      fuel = all * part;
      if (fuel > 0) host.put(fuel, (out.best * GRADES[this.making()].pay + out.plain) / all);
    }
    const a = 1 - Math.exp(-dt / TAU), { now } = this;
    now.oil += (used / dt - now.oil) * a;
    now.fuel += (fuel / dt - now.fuel) * a;
    now.lost += (lost / dt - now.lost) * a;
    now.crack += (crack / dt - now.crack) * a;
  }

  closeMonth(): void {
    this.sent += (this.sentNow - this.sent) / 3;
    this.sentNow = 0;
    this.months++;
    this.trend = 0;
    if (this.level < TOP_LEVEL && this.months >= 2 && this.sent >= REFINERY_LEVEL_FUEL[this.level]) {
      this.level++;
      this.months = 0;
      this.trend = 1;
      this.net = null;
      this.tell();
    }
  }

  /** What 100 oil turn into in the long run, with this grade. */
  outcome(grade: Grade = this.chosen): Outcome {
    const n = this.work(), y = n.yields, g = this.making(grade);
    const rate = Math.max(0.01, n.heat);
    const got = (c: Cut) => (n.holds[c] > 0 ? y[c] : 0), petrol = got('petrol'), mid = got('mid'), heavy = got('heavy');
    const most = (CRACK_RATE * n.crackers) / rate, h = n.cracks.heavy ? Math.min(most, heavy) : 0;
    let m = 0, out = { petrol, cracked: 0, mid: 0, best: 0, plain: petrol };
    if (n.mixer)
      for (let i = 0; i < 6; i++) {
        const cracked = (h + m) * CRACK_YIELD;
        out = mix({ petrol, cracked, mid: n.mid ? mid - m : 0 }, g);
        if (n.cracks.mid && n.crackers) m = Math.min(most - h, mid - out.mid);
      }
    const fuel = out.best + out.plain, all = Math.max(0.001, fuel);
    return {
      fuel: fuel * 100,
      pay: (out.best * GRADES[g].pay + out.plain) / all,
      lost: Math.max(0, 1 - fuel) * 100,
      shares: { petrol: out.petrol / all, cracked: out.cracked / all, mid: out.mid / all },
      best: out.best / all,
    };
  }

  report(): RefineryReport {
    const n = this.work(), { now } = this;
    const full = this.room < 1 && n.step === REFINERY_STEPS;
    const first = this.list.find((p) => n.issues.has(p.id));
    const [w, d] = first ? partSize(first.kind, first.rot) : [0, 0];
    const share = (c: Cut | 'cracked') => (n.holds[c] > 0 ? Math.min(1, this.stock[c] / n.holds[c]) : null);
    return {
      step: n.step,
      state: n.step < REFINERY_STEPS ? 'setup' : full ? 'full' : this.oil < 1 && now.oil < 0.05 * Math.max(0.1, n.heat) ? 'nooil' : 'ok',
      oil: now.oil * MONTH,
      cap: n.heat * MONTH,
      fuel: now.fuel * MONTH,
      waste: now.oil > 0.01 ? Math.min(1, now.lost / now.oil) : 0,
      outcome: this.outcome(),
      tanks: { petrol: share('petrol'), mid: share('mid'), heavy: share('heavy'), cracked: share('cracked') },
      over: (['heavy', 'mid', 'petrol'] as const).find((c) => this.spilt[c] > 0.02) ?? null,
      spot: first ? [first.x + w / 2, first.z + d / 2] : null,
      why: first ? (n.issues.get(first.id) ?? null) : null,
    };
  }
  /** How hard it works, 0–1. */
  run(): number {
    const { heat } = this.work();
    return heat > 0 ? Math.min(1, this.now.oil / heat) : 0;
  }
  /** Burned on the flare / going through the crackers (a second). */
  flare(): number {
    return this.now.lost;
  }
  cracking(): number {
    const { crackers } = this.work();
    return crackers ? Math.min(1, this.now.crack / (CRACK_RATE * crackers)) : 0;
  }
  /** How it looks from outside: 1 a tower, 2 a high one, 3 with a cracker. */
  size(): number {
    return 1 + ((this.tower?.floors ?? 1) >= 6 ? 1 : 0) + (this.list.some((p) => p.kind === 'cracker') ? 1 : 0);
  }

  // ---------------------------------------------------------------- for the view

  /** How a machine does: what is wrong with it (null: nothing), and does it run. */
  unit(p: Part): { why: string | null; works: boolean } {
    const n = this.work();
    return { why: n.issues.get(p.id) ?? null, works: n.working.has(p.id) };
  }
  /** What a tank holds, and how full it is. */
  tank(id: number): { stuff: Cut | 'cracked'; full: number } | null {
    const n = this.work(), stuff = n.tanks.get(id);
    return stuff ? { stuff, full: Math.min(1, this.stock[stuff] / n.holds[stuff]) } : null;
  }
  flows(): readonly Flow[] {
    return this.work().flows;
  }

  // ---------------------------------------------------------------- ready refineries (old saves, the bot, tests; not the player)

  /** `size` 1: a small one (petrol only), 2: with the mixer, 3: with the cracker and three furnaces. */
  settle(size: 1 | 2 | 3): void {
    this.level = Math.max(this.level, [2, 3, 4][size - 1]);
    if (size < 3) this.list = this.with0(size === 1 ? SMALL : MEDIUM);
    else this.list = this.with0([...BIG, ...FURNACES[2]]);
    this.past = [];
    this.net = null;
    this.chosen = size === 3 ? 'good' : 'plain';
    this.tell();
  }
  settlePrice(size: 1 | 2 | 3): number {
    return Math.max(0, partsCost(size === 1 ? SMALL : size === 2 ? MEDIUM : [...BIG, ...FURNACES[2]]) - partsCost(this.list));
  }
  private with0(l: Layout): Part[] {
    this.list = [];
    return this.with(l);
  }

  // ---------------------------------------------------------------- saving

  exportState(): RefinerySave {
    return { parts: this.list.map(bare), level: this.level, grade: this.chosen, stock: { ...this.stock }, sent: this.sent, months: this.months, pay: this.pay };
  }
  static from(s: RefinerySave): RefinerySim {
    const r = new RefinerySim(), num = (v: unknown, a: number, b: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : or);
    // (Only what can really stand there: a save may come from another version.)
    const ok: Part[] = [];
    for (const q of s.parts ?? []) {
      if (!(q.kind in PARTS) || partProblem(ok, q, Infinity)) continue;
      const p = q.kind === 'tower' ? { ...bare(q), floors: Math.round(num(q.floors, 1, maxFloors(TOP_LEVEL), 1)), taps: CUTS.filter((c) => q.taps?.includes(c)) } : bare(q);
      ok.push({ ...p, id: r.nextId++ });
    }
    r.list = ok;
    r.level = Math.round(num(s.level, 1, TOP_LEVEL, 1));
    r.chosen = s.grade in GRADES ? s.grade : 'plain';
    for (const c of [...CUTS, 'cracked'] as const) r.stock[c] = num(s.stock?.[c], 0, 9 * TANK_HOLDS, 0);
    r.sent = num(s.sent, 0, 1e4, 0);
    r.months = num(s.months, 0, 1e4, 0);
    r.pay = num(s.pay, 1, 2, 1);
    return r;
  }
}

/** A part without its id. */
const bare = ({ kind, x, z, rot, ends, floors, taps }: Placed): Placed => ({
  kind, x, z, rot,
  ...(ends === undefined ? {} : { ends }),
  ...(kind === 'tower' ? { floors: floors ?? 1, taps: taps ?? [] } : {}),
});
