/**
 * mill — the INSIDE of a lumber mill: a planted forest along a river, and the
 * saw line that makes planks of it. A mill starts empty and gives nothing:
 * planks come from what the player has set up.
 *
 *   🪓 lumberjacks fell the ripe trees → 🐎 horses / 🚚 trucks take the logs to
 *   the water (from the bank they float down by themselves) → the pond →
 *   ⚙️ lift, debarker, saw, binder → the stops       (🌱 planters plant anew)
 *
 * The land is PLOTS of 24 trees each. Every tree is a real one: it has a kind
 * and an age, grows, is felled and planted again. A plot is told once what to
 * plant, when to fell and whether to thin; the people then go where there is
 * work. More plots can be bought next to the ones owned, the far bank needs a
 * bridge. The paths between them come by themselves.
 *
 * Unlike a mine the forest never runs out, but it can be felled faster than it
 * grows (`report().short`: the months until there is nothing ripe left).
 *
 * Positions are the scene's (src/mill/): +X right, +Z towards the viewer, the
 * river runs from the back to the front, the pond and the saw hall are to the
 * front. Pure TypeScript; mutable and observable (`subscribe`, `getVersion`).
 * The money is the caller's business: every order has its price asked first.
 */

import { MILL_UPGRADES, savedUpgrades } from './upgrades';

/** Seconds in a month (production.ts). */
const MONTH = 30;

// ---------------------------------------------------------------- trees

export type TreeKind = 'pine' | 'poplar' | 'oak';
export const TREE_KINDS: readonly TreeKind[] = ['pine', 'poplar', 'oak'];
/** What a tree is: 0 seedling, 1 young, 2 ripe, 3 old. */
export type TreeStage = 0 | 1 | 2 | 3;
export const STAGE_NAME = ['csemete', 'fiatal', 'érett', 'öreg'] as const;
export interface TreeDef {
  label: string;
  icon: string;
  /** Months until it is young / ripe / old. */
  ages: readonly [number, number, number];
  /** Logs it gives when young / ripe / old. */
  logs: readonly [number, number, number];
  /** Price of a seedling. */
  seed: number;
  /** Paid for each of its logs besides the planks (furniture makers). */
  extra: number;
  hint: string;
}
export const TREES: Record<TreeKind, TreeDef> = {
  pine: { label: 'Fenyő', icon: '🌲', ages: [2, 6.5, 12.5], logs: [1, 4, 6], seed: 3, extra: 0, hint: 'Olcsó, elég gyors, és mindenhol jól nő: a hegyoldalon is.' },
  poplar: { label: 'Nyár', icon: '🌿', ages: [1.3, 4.5, 9], logs: [1, 3, 4], seed: 5, extra: 0, hint: 'A leggyorsabb, de csak a vízparton: máshol alig nő.' },
  oak: { label: 'Tölgy', icon: '🌳', ages: [4, 13, 24], logs: [1, 5, 9], seed: 12, extra: 22, hint: 'Lassú, de sokat ér: a bútorosok minden rönkjéért külön fizetnek.' },
};
export type Felling = 'young' | 'ripe' | 'old';
export const FELLINGS: readonly Felling[] = ['young', 'ripe', 'old'];
/** A tree the thinning left more light grows bigger. */
export const THIN_BONUS = 1.5;

export const stageOf = (kind: TreeKind, age: number): TreeStage => {
  const a = TREES[kind].ages;
  return age < a[0] ? 0 : age < a[1] ? 1 : age < a[2] ? 2 : 3;
};
export const logsOf = (kind: TreeKind, age: number, big = false): number => {
  const s = stageOf(kind, age);
  return s ? TREES[kind].logs[s - 1] * (big ? THIN_BONUS : 1) : 0;
};
/** The age (months) at which a plot's trees are to be felled. */
export const fellAge = (kind: TreeKind, when: Felling) => TREES[kind].ages[FELLINGS.indexOf(when)];

export interface Tree {
  /** Null: nothing stands here (a stump, a hole). */
  kind: TreeKind | null;
  /** Months. */
  age: number;
  /** Seconds it has been lying since a storm (−1: it stands). */
  down: number;
  /** Its weak neighbour was taken out: it grows bigger. */
  big: boolean;
  /** Taken out by the thinning: planted again only when its neighbours are felled too. */
  hold: boolean;
}

// ---------------------------------------------------------------- the land

export type PlotType = 'near' | 'river' | 'far' | 'hill' | 'oak' | 'giant';
export const PLOT_TYPES: Record<PlotType, { label: string; icon: string; price: number; hint: string }> = {
  near: { label: 'Erdei parcella', icon: '🌲', price: 900, hint: 'Lovas vagy autó viszi le a rönköt.' },
  river: { label: 'Vízparti parcella', icon: '🌊', price: 1400, hint: 'A rönk magától leúszik a folyón, a nyár itt nő a leggyorsabban.' },
  far: { label: 'Távoli parcella', icon: '🚚', price: 600, hint: 'Olcsó, de messze van: ide faszállító autó kell.' },
  hill: { label: 'Hegyoldal', icon: '⛰️', price: 700, hint: 'Csak a fenyő szereti, és messze van.' },
  oak: { label: 'Öreg tölgyes', icon: '🦌', price: 3000, hint: 'Száz éves tölgyek: a bútorosok sokat adnak értük.' },
  giant: { label: 'Az óriásfa', icon: '🌳', price: 2200, hint: 'Egy hatalmas fa áll itt: kivághatod, vagy hagyod, hogy magot szórjon.' },
};
/** How well a kind grows on a type of land. */
export function suits(kind: TreeKind, type: PlotType): number {
  if (type === 'hill') return kind === 'pine' ? 1 : 0.5;
  return kind === 'poplar' && type !== 'river' ? 0.4 : 1;
}

export type XZ = readonly [number, number];
export interface PlotDef {
  readonly id: number;
  readonly type: PlotType;
  /** Its place in the grid (columns from 3 on: the far bank). */
  readonly col: number;
  readonly row: number;
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
}
/** The lanes between the plots: middle line. */
export const LANE_A = 3.55;
export const LANE_B = -12.4;
export const CROSS_L = -12.7;
export const CROSS_R = 20.2;
const COLS: ReadonlyArray<readonly [number, number]> = [[-10.8, -4.2], [-21.6, -14.9], [-29.3, -22.2], [3.8, 11.2], [11.8, 19.2], [21.2, 28.6]];
const ROWS: ReadonlyArray<readonly [number, number]> = [[6.1, 12.1], [-4.4, 1.3], [-10, -4.9], [-20.3, -14.9]];
const LAND: ReadonlyArray<readonly [PlotType, number, number]> = [
  ['near', 0, 0], ['near', 0, 1], ['river', 0, 2], ['river', 0, 3],
  ['near', 1, 0], ['near', 1, 1], ['near', 1, 2], ['oak', 1, 3],
  ['far', 2, 0], ['far', 2, 1], ['hill', 2, 2], ['hill', 2, 3],
  ['river', 3, 2], ['river', 3, 3], ['near', 4, 2], ['giant', 4, 3],
  ['hill', 5, 2], ['hill', 5, 3], ['far', 5, 1], ['far', 5, 0],
];
export const PLOTS: readonly PlotDef[] = LAND.map(([type, col, row], id) => ({ id, type, col, row, x0: COLS[col][0], x1: COLS[col][1], z0: ROWS[row][0], z1: ROWS[row][1] }));
/** The two plots by the pond a mill starts with: a young wood and a ripe one. */
export const FIRST_PLOTS: readonly number[] = [0, 1];
const YOUNG_PLOT = 0;
export const middle = (p: PlotDef): XZ => [(p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2];
export const isFarBank = (p: PlotDef) => p.col >= 3;
export const BRIDGE = { label: 'Fahíd', icon: '🌉', cost: 1800, wage: 10, hint: 'Átvisz a túlpartra: ott is vehetsz parcellát.' } as const;

/** The river's middle line, from the back to the front (x at z). */
const RIVER: readonly XZ[] = [[-2.6, -26], [-1.4, -21.5], [0.7, -17.5], [0.2, -14], [-0.4, -11.5], [-0.9, -7.6], [0.1, -4], [1.1, -0.6], [1.3, 3], [0.6, 7], [-0.6, 10], [-0.4, 14]];
export const riverAt = (z: number): number => {
  let i = 1;
  while (i < RIVER.length - 1 && RIVER[i][1] < z) i++;
  const [ax, az] = RIVER[i - 1], [bx, bz] = RIVER[i], u = Math.min(1, Math.max(0, (z - az) / (bz - az)));
  return ax + (bx - ax) * u * u * (3 - 2 * u);
};
/** The pond's middle, and its half width and length. */
export const POND_AT = [1.2, 4.6, 3.1, 2.9] as const;
/** About the distance to the bank (below 0: in the water). */
export function bank(x: number, z: number): number {
  const lean = (riverAt(z + 0.5) - riverAt(z - 0.5)) ** 2;
  const river = Math.abs(x - riverAt(z)) / Math.sqrt(1 + lean) - 1.25;
  const pond = (Math.hypot((x - POND_AT[0]) / POND_AT[2], (z - POND_AT[1]) / POND_AT[3]) - 1) * POND_AT[3];
  const wave = Math.sin(x * 2 + z * 0.7) * 0.06 + Math.sin(x * 0.75 - z * 2.3 + 2) * 0.05;
  return Math.min(river, pond) + wave;
}

const SPOT_X = 6, SPOT_Z = 4;
const jitter = (i: number) => {
  const s = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s) - 0.5;
};
/** Where the trees of a plot stand. */
export const SPOTS: ReadonlyArray<readonly XZ[]> = PLOTS.map((p) => {
  const out: XZ[] = [], [mx, mz] = middle(p);
  for (let j = 0; j < SPOT_Z; j++)
    for (let i = 0; i < SPOT_X; i++) {
      const n = p.id * 31 + j * SPOT_X + i;
      const x = p.x0 + 0.75 + ((p.x1 - p.x0 - 1.5) * (i + (j % 2 ? 0.25 : -0.25) + 0.25)) / (SPOT_X - 0.5) + jitter(n * 3) * 0.3;
      const z = p.z0 + 0.8 + ((p.z1 - p.z0 - 1.6) * j) / (SPOT_Z - 1) + jitter(n * 7) * 0.3;
      if (p.type !== 'giant' || Math.hypot(x - mx, z - mz) > 1.9) out.push([x, z]);
    }
  return out;
});

/** Where vehicles tip the logs into the water: the pond, and the two ends of the upper lane. */
export type Tip = 'pond' | 'left' | 'right';
export const TIPS: Record<Tip, XZ> = { pond: [-3.6, LANE_A], left: [-3.6, LANE_B], right: [2.9, LANE_B] };
export const tipOf = (p: PlotDef): Tip => (isFarBank(p) ? 'right' : p.row <= 1 ? 'pond' : 'left');
/** The way from a plot's landing to the water (points along the lanes). */
export function wayOf(p: PlotDef, kind: 'horse' | 'truck' = 'horse'): XZ[] {
  const [, mz] = middle(p);
  // (Trucks load farther from the water: another one has room to turn there.)
  const mx = kind === 'truck' && p.col === 0 ? p.x0 + 1 : middle(p)[0];
  if (p.col === 5 && p.row <= 1) return [[CROSS_R, mz], [CROSS_R, LANE_B], TIPS.right];
  return [[mx, p.row <= 1 ? LANE_A : LANE_B], TIPS[tipOf(p)]];
}
/** From one tipping place to another. */
export function between(a: Tip, b: Tip): XZ[] {
  if (a === b) return [TIPS[a]];
  const all: XZ[] = [TIPS.pond, [CROSS_L, LANE_A], [CROSS_L, LANE_B], TIPS.left, TIPS.right], at = { pond: 0, left: 3, right: 4 };
  const way = all.slice(Math.min(at[a], at[b]), Math.max(at[a], at[b]) + 1);
  return at[a] < at[b] ? way : way.reverse();
}
export const wayLength = (pts: readonly XZ[]): number => {
  let n = 0;
  for (let i = 1; i < pts.length; i++) n += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return n;
};
/** The point `d` along a way, and the direction there. */
export function along(pts: readonly XZ[], d: number): { x: number; z: number; dx: number; dz: number } {
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], l = Math.hypot(bx - ax, bz - az);
    if (l < 1e-6) continue;
    if (d <= l || i === pts.length - 1) {
      const u = Math.min(1, Math.max(0, d / l));
      return { x: ax + (bx - ax) * u, z: az + (bz - az) * u, dx: (bx - ax) / l, dz: (bz - az) / l };
    }
    d -= l;
  }
  return { x: pts[0][0], z: pts[0][1], dx: 1, dz: 0 };
}

// Horses have a path of their own beside the trucks' road, each with its own
// bridge and tipping place: they meet only where a road turns across a path.

type Kind = 'horse' | 'truck';
/** How far the road / the path is from the lane's middle (the horses are on the inner side of the round). */
export const APART = 1.43;
const APART_X = 1;
/** They keep to the right: this far from the middle of their road. */
export const KEEP: Record<Kind, number> = { horse: 0.46, truck: 0.62 };
const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;
/** The same way, on the road of the trucks / the path of the horses. */
export function roadFor(kind: Kind, pts: readonly XZ[]): XZ[] {
  const s = kind === 'truck' ? 1 : -1;
  return pts.map(([x, z]) => {
    const a = same(z, LANE_A), b = same(z, LANE_B);
    const pond = a && same(x, TIPS.pond[0]) && kind === 'horse';
    return [pond ? -2.3 : same(x, CROSS_L) ? x - s * APART_X : x, z + (Number(a) - Number(b)) * s * APART];
  });
}

// ---------------------------------------------------------------- people, vehicles, machines

export type CrewKind = 'cutter' | 'planter' | 'horse' | 'truck';
export const CREW_KINDS: readonly CrewKind[] = ['cutter', 'planter', 'horse', 'truck'];
export const CREW: Record<CrewKind, { label: string; icon: string; cost: number; wage: number; hint: string }> = {
  cutter: { label: 'Favágó', icon: '🪓', cost: 250, wage: 25, hint: 'Kivágja, ami megérett. Maga megy oda, ahol dolga van.' },
  planter: { label: 'Ültető', icon: '🌱', cost: 200, wage: 18, hint: 'Új csemetét ültet a kivágott fák helyére: enélkül elfogy az erdő.' },
  horse: { label: 'Ló', icon: '🐎', cost: 350, wage: 12, hint: 'A közeli parcellákról a vízhez húzza a rönköket.' },
  truck: { label: 'Faszállító', icon: '🚚', cost: 1500, wage: 40, hint: 'Négyszer annyit visz, mint a ló, és a távoli parcellákra is elmegy.' },
};
export const isHauler = (k: CrewKind): k is 'horse' | 'truck' => k === 'horse' || k === 'truck';
/** Logs a load, units a second, seconds of loading / unloading; how far it goes. */
export const HAUL: Record<'horse' | 'truck', { load: number; speed: number; stand: number; reach: number }> = {
  horse: { load: 4, speed: 2.2, stand: 1.5, reach: 16 },
  truck: { load: 16, speed: 4.4, stand: 3, reach: Infinity },
};
/** The logs' own trips, one for every horse and truck: only these count, always in the same time. What is seen on the road (`Hauler`) merely acts them out. */
export interface Trip {
  kind: 'horse' | 'truck';
  phase: 'idle' | 'go' | 'load' | 'back' | 'tip';
  t: number;
  T: number;
  tip: Tip;
  plot: number;
  /** Logs on it. */
  n: number;
}
const FELL = 4.2;
const PLANT = 2.2;
const WALK = 3;
/** The longest walk (they know the short cuts). */
const WALK_MAX = 4;
/** What a walk takes on average (for the estimates). */
const WALK_MEAN = 0.8;
/** Logs a landing holds. */
export const LANDING = 36;
/** Logs the pond holds. */
export const POND = 80;
/** The river's speed. */
const DRIFT = 1.5;

export type MachineId = 'lift' | 'peel' | 'saw' | 'tie';
export const MACHINES: readonly MachineId[] = ['lift', 'peel', 'saw', 'tie'];
export const MACHINE: Record<MachineId, { label: string; icon: string; cost: number; hint: string }> = {
  lift: { label: 'Rönkkiemelő', icon: '⛓️', cost: 200, hint: 'Kihúzza a rönköt a tóból a sorra.' },
  peel: { label: 'Háncsoló', icon: '🪵', cost: 250, hint: 'Lehántja a kérget.' },
  saw: { label: 'Szeletelő', icon: '🪚', cost: 350, hint: 'Deszkákra vágja a rönköt.' },
  tie: { label: 'Kötegelő', icon: '📦', cost: 200, hint: 'Kötegbe pántolja a deszkát: így viszi el a járatod.' },
};
/** Logs a month through a machine of size `k`; the price of that size; its cost a month. */
export const machineRate = (k: number) => (k ? 20 * k ** 1.15 : 0);
export const machinePrice = (id: MachineId, k: number) => Math.round((MACHINE[id].cost * k ** 1.15) / 10) * 10;
export const machineWage = (k: number) => 6 * k;
/** The biggest a machine gets. */
export const BIGGEST = 6;
/** What the big hall / the skilled people bring. */
export const HALL_BONUS = 1.15;
export const SKILL_BONUS = 1.15;

/** Money for the giant tree. */
export const GIANT_WORTH = 4000;
/** Seconds between two seedlings of the giant's seeds, in its own plot and in each one next to it. */
const SEEDING = 4;
/** Trees a storm fells rot after this long (s). */
export const ROT = 90;
/** Months between storms. */
const STORM: readonly [number, number] = [14, 26];

/** Months left when the player is told (alerts.ts). */
export const WOOD_SOON = 4;

// ---------------------------------------------------------------- the mill

export interface PlotSettings {
  kind: TreeKind;
  when: Felling;
  thin: boolean;
}
export interface Plot extends PlotSettings {
  readonly def: PlotDef;
  owned: boolean;
  trees: Tree[];
  /** `now`: everything is felled; `rest`: nobody touches it. */
  mode: 'auto' | 'now' | 'rest';
  /** Logs waiting at its landing. */
  logs: number;
  /** The giant tree still stands. */
  giant: boolean;
  /** Logs felled here a month, lately. */
  cut: number;
}

export interface Worker {
  id: number;
  kind: 'cutter' | 'planter';
  /** Where it was, and where it goes / works. */
  from: XZ;
  at: XZ;
  phase: 'idle' | 'walk' | 'work';
  t: number;
  T: number;
  /** Its tree: plot, spot (−1: none). */
  plot: number;
  spot: number;
}
/** A horse or a truck as it is seen: it waits for the others, but brings in nothing (see `Trip`). */
export interface Hauler {
  id: number;
  kind: 'horse' | 'truck';
  phase: 'idle' | 'go' | 'load' | 'back' | 'tip';
  /** Seconds of standing (loading, tipping), and of how many. */
  t: number;
  T: number;
  /** How far it is along `way` (idle: how far it moved up from the water). */
  d: number;
  /** It came to its landing from beyond it: it need not turn there. */
  faces: boolean;
  /** Seconds it has been waiting for somebody in its way. */
  held: number;
  tip: Tip;
  plot: number;
  /** Logs on it, and how many it goes for. */
  n: number;
  takes: number;
  way: XZ[];
}
/** Seconds of turning round: after it arrives at a landing, and after it has tipped. */
const TURN: Record<Kind, number> = { horse: 0.6, truck: 1.1 };
/** From its middle to its front (the horse: to the one who leads it) and its back (with logs behind it), half its width. */
const BODY: Record<Kind, { front: number; back: number; logs: number; r: number }> = {
  horse: { front: 1.2, back: 0.75, logs: 3.3, r: 0.4 },
  truck: { front: 1.95, back: 1.85, logs: 1.85, r: 0.55 },
};
/** Seconds it is seen loading / tipping (with the turning it takes about as long as its trip). */
const STAND: Record<Kind, number> = { horse: 1.1, truck: 2.6 };
/** Where the ones without work stand along the road: never where others load (more than four go home, off the picture). */
const ROW = [0, 10.4, 19, 23.2];
const rowOf = (n: number) => ROW[n] ?? ROW[3] + (n - 3) * 8;
/** Nobody waits for ever: after so many seconds they squeeze past. */
const PATIENCE = 2.5;

export interface HaulerPose {
  x: number;
  z: number;
  /** Where it heads (a rotation round Y; 0: +X). */
  turn: number;
  turning: boolean;
}
/** Where a hauler is, `ahead` further on. */
export function haulerPose(h: Hauler, ahead = 0): HaulerPose {
  const len = wayLength(h.way), k = KEEP[h.kind], T = TURN[h.kind];
  const on = (d: number, back: boolean, u = 0): HaulerPose => {
    const p = along(h.way, Math.min(len, Math.max(0, d))), s = back ? -1 : 1, side = k * (1 - 2 * u), a = Math.atan2(-p.dz * s, p.dx * s);
    return { x: p.x - p.dz * s * side, z: p.z + p.dx * s * side, turn: a + Math.PI * u, turning: u > 0 && u < 1 };
  };
  if (h.phase === 'go' || h.phase === 'back') return on(h.d + ahead, false);
  // (It turns on the spot: at the landing first, at the water when it is empty.)
  if (h.phase === 'load') return on(h.d, false, h.faces ? 0 : Math.min(1, h.t / T));
  if (h.phase === 'tip') return on(h.d, false, Math.min(1, Math.max(0, (h.t - (h.T - T)) / T)));
  return on(len - h.d - ahead, true);
}
/** Where those without work stand: along the road from the water. */
const rowAt = (kind: Kind, tip: Tip): XZ[] => {
  const [[x, z]] = roadFor(kind, [TIPS[tip]]);
  return [[x + (tip === 'right' ? 90 : -90), z], [x, z]];
};
/** The ground a hauler takes up: a line with a width. */
interface Body { ax: number; az: number; bx: number; bz: number; r: number }
export function haulerBody(h: Hauler, ahead = 0): Body {
  const p = haulerPose(h, ahead), b = BODY[h.kind], c = Math.cos(p.turn), s = -Math.sin(p.turn), f = b.front - b.r, q = (h.phase === 'load' ? h.t >= TURN[h.kind] : h.n > 0) ? b.logs - b.r : b.back - b.r;
  return { ax: p.x + c * f, az: p.z + s * f, bx: p.x - c * q, bz: p.z - s * q, r: b.r };
}
/** Free space between two bodies (below 0: they are in each other). */
export function gapOf(a: Body, b: Body): number {
  let best = Infinity;
  const to = (x: number, z: number, o: Body) => {
    const dx = o.bx - o.ax, dz = o.bz - o.az, l = dx * dx + dz * dz, u = l ? Math.min(1, Math.max(0, ((x - o.ax) * dx + (z - o.az) * dz) / l)) : 0;
    best = Math.min(best, Math.hypot(x - o.ax - dx * u, z - o.az - dz * u));
  };
  to(a.ax, a.az, b);
  to(a.bx, a.bz, b);
  to(b.ax, b.az, a);
  to(b.bx, b.bz, a);
  const side = (px: number, pz: number, qx: number, qz: number, x: number, z: number) => Math.sign((qx - px) * (z - pz) - (qz - pz) * (x - px));
  if (side(a.ax, a.az, a.bx, a.bz, b.ax, b.az) !== side(a.ax, a.az, a.bx, a.bz, b.bx, b.bz) && side(b.ax, b.az, b.bx, b.bz, a.ax, a.az) !== side(b.ax, b.az, b.bx, b.bz, a.bx, a.bz)) best = 0;
  return best - a.r - b.r;
}
export interface Raft {
  id: number;
  /** Where it was put into the water, how many logs, and the seconds gone / to go. */
  z: number;
  n: number;
  t: number;
  T: number;
}

export interface MillEvent {
  kind: 'storm' | 'rot' | 'giant' | 'oak' | 'dry';
  icon: string;
  text: string;
  /** Money (whoever listens has to book it). */
  money: number;
  tone: 'good' | 'warn' | 'bad';
  /** Only money, not news. */
  quiet?: boolean;
}

export type MillState = 'setup' | 'nostop' | 'full' | 'dry' | 'work';
export interface MillReport {
  state: MillState;
  /** Of the first four steps (lumberjack, transport, saw line, planter): how many are done. */
  step: number;
  /** Logs a month: the people could fell / the vehicles take / the line saw; what grows again; what it all gives. */
  cut: number;
  haul: number;
  line: number;
  grow: number;
  out: number;
  slow: 'cut' | 'haul' | 'line';
  /** The machine that holds up the line. */
  machine: MachineId;
  /** Logs that could be felled now. */
  ripe: number;
  /** Months until the next tree is ripe (null: none grows). */
  next: number | null;
  /** Months until the ripe wood runs out at this pace (null: it grows back in time). */
  short: number | null;
  /** Plots nobody can fetch the logs from. */
  cutOff: number;
  /** Trees lying after a storm. */
  fallen: number;
  wages: number;
}

export interface MillSave {
  seed: number;
  plots: Array<{ id: number; kind: TreeKind; when: Felling; thin: boolean; mode: Plot['mode']; logs: number; giant: boolean; cut: number; /** kind (0 none …), age, flags, down — of each tree. */ trees: number[] }>;
  bridge: boolean;
  crew: Record<CrewKind, number>;
  store: Record<CrewKind, number>;
  machines: Record<MachineId, number>;
  pond: number;
  /** Logs on their way. */
  river: Array<[number, number, number, number]>;
  sawn: number;
  storm: number;
  cash: number;
  seeds: number;
  made: number;
  /** Bought upgrades (not in saves from when the level brought them). */
  upgrades?: string[];
  /** Share of the last months without room for the planks. */
  idle?: number;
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

type Listener = () => void;
const none = (): Record<CrewKind, number> => ({ cutter: 0, planter: 0, horse: 0, truck: 0 });
const nobody = (): Tree => ({ kind: null, age: 0, down: -1, big: false, hold: false });
const dist = (a: XZ, b: XZ) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Where people wait for work: by the pond, on the first plots' side. */
const REST_AT: XZ = [-4.6, 4.3];

/** The wood on a plot nobody has touched. */
function wild(def: PlotDef, seed: number): Tree[] {
  const rnd = random(Math.imul(seed ^ 0x51ed270b, 31) + def.id * 7919);
  return SPOTS[def.id].map((): Tree => {
    const r = rnd(), age = (from: number, to: number) => from + rnd() * (to - from);
    if (def.id === YOUNG_PLOT) return { ...nobody(), kind: 'pine', age: age(2.6, 4.4) };
    if (FIRST_PLOTS.includes(def.id)) return { ...nobody(), kind: 'pine', age: age(7.2, 10.5) };
    if (def.type === 'oak') return { ...nobody(), kind: 'oak', age: age(22, 30) };
    if (def.type === 'hill') return { ...nobody(), kind: 'pine', age: age(3, 15) };
    if (def.type === 'river' && r < 0.45) return { ...nobody(), kind: 'poplar', age: age(2, 9) };
    return r < 0.72 ? { ...nobody(), kind: 'pine', age: age(3, 14) } : { ...nobody(), kind: 'oak', age: age(6, 20) };
  });
}

export class MillSim {
  readonly plots: Plot[];
  bridge = false;
  crew = none();
  /** Dismissed: free to hire again. */
  store = none();
  machines: Record<MachineId, number> = { lift: 0, peel: 0, saw: 0, tie: 0 };
  workers: Worker[] = [];
  haulers: Hauler[] = [];
  /** What really brings the logs in. */
  trips: Trip[] = [];
  /** Trips that have begun and nobody was seen leaving for yet. */
  private shown: Array<{ kind: Kind; plot: number; n: number }> = [];
  /** Logs floating down to the pond. */
  rafts: Raft[] = [];
  pond = 0;
  /** Planks made so far. */
  sawn = 0;
  /** The line is sawing just now (for the picture and the sounds). */
  running = false;
  /** Trees felled / planted so far (for the picture and the sounds; not saved). */
  felled = 0;
  planted = 0;
  onEvent: ((e: MillEvent) => void) | null = null;
  /** The last few of them (not saved). */
  news: Array<MillEvent & { id: number }> = [];

  private readonly rnd: () => number;
  private carry = 0;
  /** Share of the last three months spent waiting for room at the stops. */
  private idle = 0;
  /** Planks made a month, lately. */
  private made = 0;
  /** Seconds until the next storm. */
  private storm: number;
  /** Paid for oak logs / for seedlings since the last month's end. */
  private cash = 0;
  private seeds = 0;
  private slowT = 0;
  private seeding = 0;
  private stops = true;
  private room = true;
  /** Bought for good (upgrades.ts). */
  upgrades = new Set<keyof typeof MILL_UPGRADES>();
  private nextId = 1;
  private version = 0;
  private nextNews = 1;
  private cached: { version: number; tick: number; r: MillReport } | null = null;
  private readonly listeners = new Set<Listener>();

  constructor(readonly seed: number) {
    this.rnd = random(seed ^ 0x2545f491);
    this.storm = this.stormIn();
    this.plots = PLOTS.map((def) => ({
      def,
      owned: FIRST_PLOTS.includes(def.id),
      trees: wild(def, seed),
      kind: def.type === 'river' ? 'poplar' : def.type === 'oak' ? 'oak' : 'pine',
      when: 'ripe',
      thin: false,
      mode: 'auto',
      logs: 0,
      giant: def.type === 'giant',
      cut: 0,
    }));
  }
  private stormIn(): number {
    return (STORM[0] + this.rnd() * (STORM[1] - STORM[0])) * MONTH;
  }

  // ------------------------------------------------------------ land

  get owned(): Plot[] {
    return this.plots.filter((p) => p.owned);
  }
  private neighbours(p: Plot): Plot[] {
    return this.plots.filter((q) => isFarBank(q.def) === isFarBank(p.def) && Math.abs(q.def.col - p.def.col) + Math.abs(q.def.row - p.def.row) === 1);
  }
  /** Each plot costs more than the one before. */
  plotPrice(p: Plot): number {
    const more = this.owned.length - FIRST_PLOTS.length;
    return Math.round((PLOT_TYPES[p.def.type].price * (1 + 0.12 * more)) / 50) * 50;
  }
  /** Why it can't be bought, or null. */
  plotProblem(p: Plot): string | null {
    if (p.owned) return 'Ez már a tiéd';
    if (isFarBank(p.def) && !this.bridge) return 'A túlpartra előbb híd kell';
    if (isFarBank(p.def) && p.def.type === 'river') return null; // (The bridge ends here.)
    return this.neighbours(p).some((q) => q.owned) ? null : 'Csak a tiéd melletti parcellát veheted meg';
  }
  buyPlot(p: Plot): boolean {
    if (this.plotProblem(p)) return false;
    p.owned = true;
    this.touch();
    return true;
  }
  buildBridge(): void {
    this.bridge = true;
    this.touch();
  }
  set(p: Plot, s: Partial<PlotSettings & Pick<Plot, 'mode'>>): void {
    Object.assign(p, s);
    this.touch();
  }
  /** The money for it comes as an event. */
  fellGiant(p: Plot): void {
    if (!p.giant || !p.owned) return;
    p.giant = false;
    this.tell({ kind: 'giant', icon: '🌳', text: `Kidőlt az óriásfa: $${GIANT_WORTH.toLocaleString('hu-HU')}`, money: GIANT_WORTH, tone: 'good' });
  }
  /** The giant's seeds reach this plot. */
  seeded(p: Plot): boolean {
    const g = this.plots.find((q) => q.giant && q.owned);
    return !!g && (g === p || this.neighbours(g).includes(p));
  }

  // ------------------------------------------------------------ people, machines

  /** What the next one costs: nothing while there is one dismissed. */
  hirePrice(kind: CrewKind): number {
    return this.store[kind] > 0 ? 0 : CREW[kind].cost;
  }
  hire(kind: CrewKind): void {
    if (this.store[kind] > 0) this.store[kind]--;
    this.crew[kind]++;
    this.staff();
    this.touch();
  }
  dismiss(kind: CrewKind): boolean {
    if (this.crew[kind] <= 0) return false;
    this.crew[kind]--;
    this.store[kind]++;
    this.staff();
    this.touch();
    return true;
  }
  machineProblem(id: MachineId): string | null {
    const k = this.machines[id] + 1;
    return k > BIGGEST ? 'Ennél nagyobb nincs' : null;
  }
  upgrade(id: MachineId): boolean {
    if (this.machineProblem(id)) return false;
    this.machines[id]++;
    this.touch();
    return true;
  }
  /** As many figures as people. */
  private staff(): void {
    for (const kind of ['cutter', 'planter'] as const) {
      const have = this.workers.filter((w) => w.kind === kind);
      for (let i = have.length; i < this.crew[kind]; i++) {
        const at: XZ = [REST_AT[0] - (i % 4) * 0.5 - (kind === 'planter' ? 2.4 : 0), REST_AT[1] + Math.floor(i / 4) * 0.45];
        this.workers.push({ id: this.nextId++, kind, from: at, at, phase: 'idle', t: 0, T: 0.5, plot: -1, spot: -1 });
      }
      for (const w of have.slice(this.crew[kind])) this.workers.splice(this.workers.indexOf(w), 1);
    }
    for (const kind of ['horse', 'truck'] as const) {
      const have = this.haulers.filter((h) => h.kind === kind);
      for (let i = have.length; i < this.crew[kind]; i++)
        this.haulers.push({ id: this.nextId++, kind, phase: 'idle', t: 0, T: 0.5, d: rowOf(this.crew[kind] - 1 - i), faces: false, held: 0, tip: 'pond', plot: -1, n: 0, takes: 0, way: rowAt(kind, 'pond') });
      for (const h of have.slice(this.crew[kind])) this.haulers.splice(this.haulers.indexOf(h), 1);
      const trips = this.trips.filter((t) => t.kind === kind);
      for (let i = trips.length; i < this.crew[kind]; i++) this.trips.push({ kind, phase: 'idle', t: 0, T: 0.5, tip: 'pond', plot: -1, n: 0 });
      for (const t of trips.slice(this.crew[kind])) {
        // (What it carried is not lost.)
        if (t.n > 0 && t.plot >= 0) this.plots[t.plot].logs += t.n;
        this.trips.splice(this.trips.indexOf(t), 1);
      }
    }
  }

  // ------------------------------------------------------------ how it goes

  private skill(): number {
    return this.upgrades.has('skill') ? SKILL_BONUS : 1;
  }
  /** Logs a month the line saws. */
  lineRate(): number {
    return Math.min(...MACHINES.map((m) => machineRate(this.machines[m]))) * (this.upgrades.has('hall') ? HALL_BONUS : 1);
  }
  /** Something can fetch the logs of a plot. */
  reached(p: Plot): boolean {
    return p.def.type === 'river' || this.crew.truck > 0 || (this.crew.horse > 0 && wayLength(wayOf(p.def)) <= HAUL.horse.reach);
  }
  /** Is this tree to be felled now? (Thinning: only the weak one of three.) */
  private due(p: Plot, i: number): 'fell' | 'thin' | null {
    const t = p.trees[i];
    if (!t.kind || t.down >= 0 || p.mode === 'rest') return null;
    if (p.mode === 'now') return stageOf(t.kind, t.age) ? 'fell' : null;
    if (t.age >= fellAge(t.kind, p.when)) return 'fell';
    if (!p.thin || p.when === 'young' || i % 3 !== 1 || t.age < TREES[t.kind].ages[1] / 2) return null;
    const a = p.trees[i - 1], b = p.trees[i + 1];
    return a?.kind && b?.kind && a.down < 0 && b.down < 0 ? 'thin' : null;
  }
  /** Logs a month a plot can give for ever, planted again as it is set now. */
  growth(p: Plot): number {
    if (p.mode === 'rest') return 0;
    const age = fellAge(p.kind, p.when) / suits(p.kind, p.def.type) + 0.5;
    return (p.trees.length * TREES[p.kind].logs[FELLINGS.indexOf(p.when)] * (p.thin && p.when !== 'young' ? 1 + 0.06 : 1)) / age;
  }
  /** Logs that could be felled on a plot now. */
  ripeOn(p: Plot): number {
    let n = 0;
    p.trees.forEach((t, i) => {
      if (t.kind && (t.down >= 0 || this.due(p, i) === 'fell')) n += logsOf(t.kind, t.age, t.big);
    });
    return n;
  }
  /** Months until the next tree of a plot is ready for the axe (0: now; null: none grows). */
  nextOn(p: Plot): number | null {
    let best = Infinity;
    if (p.mode !== 'rest') for (const t of p.trees) if (t.kind && t.down < 0) best = Math.min(best, Math.max(0, fellAge(t.kind, p.when) - t.age) / suits(t.kind, p.def.type));
    return best < Infinity ? best : null;
  }

  /** (Asked for often; made anew twice a second at most.) */
  report(): MillReport {
    const tick = Math.floor(this.clock * 2);
    if (this.cached && this.cached.version === this.version && this.cached.tick === tick) return this.cached.r;
    const r = this.makeReport();
    this.cached = { version: this.version, tick, r };
    return r;
  }
  private clock = 0;

  private makeReport(): MillReport {
    const mine = this.owned, { crew } = this;
    let trees = 0, logs = 0, river = 0, cutOff = 0, ripe = 0, fallen = 0, reach = 0, near = 0, nearN = 0, farN = 0, free = 0;
    let next: number | null = null;
    for (const p of mine) {
      const g = this.growth(p), ok = this.reached(p);
      const perTree = TREES[p.kind].logs[FELLINGS.indexOf(p.when)];
      logs += g;
      trees += g / perTree;
      if (this.seeded(p)) free += g / perTree;
      if (p.def.type === 'river') river += g;
      else {
        const l = wayLength(wayOf(p.def));
        reach += l;
        farN++;
        if (l <= HAUL.horse.reach) {
          near += l;
          nearN++;
        }
      }
      for (const t of p.trees) if (t.kind && t.down >= 0) fallen++;
      if (!ok) {
        cutOff++;
        continue;
      }
      ripe += this.ripeOn(p);
      const n = this.nextOn(p);
      if (n !== null && (next === null || n < next)) next = n;
    }
    const mean = trees > 0 ? logs / trees : TREES.pine.logs[1];
    const cut = ((crew.cutter * MONTH) / (FELL + WALK_MEAN)) * this.skill() * mean;
    const plant = ((crew.planter * MONTH) / (PLANT + WALK_MEAN)) * this.skill() + free;
    const grow = logs * Math.min(1, trees > 0 ? plant / trees : 0);
    const trip = (k: 'horse' | 'truck', d: number) => (crew[k] * HAUL[k].load * MONTH) / ((2 * d) / HAUL[k].speed + 2 * HAUL[k].stand);
    const carried = (nearN ? trip('horse', near / nearN) : 0) + (farN ? trip('truck', reach / farN) : 0);
    const share = logs > 0 ? river / logs : 0;
    const haul = share > 0.95 ? 999 : share > 0 ? Math.min(999, carried > 0 ? carried / (1 - share) : river) : carried;
    const line = this.lineRate(), can = Math.min(cut, haul, line);
    // (While the stops are full nothing is sawn: only what is taken away counts.)
    const short = can > 0 ? this.runsShort(can * (1 - this.idle), plant > 0) : null;
    const step = !crew.cutter ? 0 : haul <= 0 ? 1 : line <= 0 ? 2 : !crew.planter ? 3 : 4;
    const waiting = this.pond >= 1 || this.rafts.length > 0 || mine.some((p) => p.logs >= 1 && this.reached(p)) || this.trips.some((t) => t.n > 0);
    return {
      state: step < 3 || (step < 4 && this.sawn < 30) ? 'setup' : !this.stops ? 'nostop' : !this.room ? 'full' : ripe < 1 && !waiting ? 'dry' : 'work',
      step,
      cut,
      haul,
      line,
      grow,
      out: short !== null && short < 1.5 ? Math.min(can, grow) : can,
      slow: line <= cut && line <= haul ? 'line' : haul < cut ? 'haul' : 'cut',
      machine: MACHINES.reduce((a, m) => (this.machines[m] < this.machines[a] ? m : a), MACHINES[0]),
      ripe,
      next,
      short,
      cutOff,
      fallen,
      wages: this.wages(),
    };
  }

  /** Taking `rate` logs a month: months until there is nothing ripe left (null: not within a year and a half). */
  private runsShort(rate: number, planting: boolean): number | null {
    const HORIZON = 18, come: Array<[number, number]> = [];
    for (const p of this.owned) {
      if (p.mode === 'rest' || !this.reached(p)) continue;
      const v = suits(p.kind, p.def.type), again = fellAge(p.kind, p.when) / v + 0.7, n = TREES[p.kind].logs[FELLINGS.indexOf(p.when)];
      for (const t of p.trees) {
        let at = 0.7 - again;
        if (t.kind) {
          at = Math.max(0, fellAge(t.kind, p.when) - t.age) / suits(t.kind, p.def.type);
          come.push([at, logsOf(t.kind, Math.max(t.age, fellAge(t.kind, p.when)), t.big)]);
        }
        // (Felled when its turn comes, some time after it is ripe.)
        if (planting) for (let u = at + again + (t.kind ? 1 : 0); u < HORIZON; u += again) come.push([u, n]);
      }
    }
    come.sort((a, b) => a[0] - b[0]);
    let have = this.pond;
    for (const p of this.owned) have += p.logs;
    for (const [at, n] of come) {
      if (have < rate * at - rate * 0.6) return have / rate;
      have += n;
    }
    return have < rate * HORIZON ? have / rate : null;
  }

  /** Planks a month, lately. */
  get lately(): number {
    return this.made;
  }
  /** What the people, animals and machines cost a month, with the seedlings planted since the last one. */
  wages(): number {
    let n = this.bridge ? BRIDGE.wage : 0;
    for (const k of CREW_KINDS) n += this.crew[k] * CREW[k].wage;
    for (const m of MACHINES) n += machineWage(this.machines[m]);
    return Math.round(n + this.seeds);
  }
  /** A month is over (its wages have been paid): the furniture makers pay for the oak. */
  closeMonth(): void {
    this.seeds = 0;
    const money = Math.round(this.cash);
    this.cash = 0;
    if (money > 0) this.tell({ kind: 'oak', icon: '🌳', text: `A bútorosok fizettek a tölgyért: $${money.toLocaleString('hu-HU')}`, money, tone: 'good', quiet: true });
  }

  // ------------------------------------------------------------ time

  /**
   * `dt` seconds go by. `stops`: somebody can take the planks; `room`: they
   * have place for them. Returns the whole units made.
   */
  tick(dt: number, stops: boolean, room: boolean): number {
    this.stops = stops;
    this.room = room;
    if (this.empty) return 0;
    this.idle += ((room ? 0 : 1) - this.idle) * Math.min(1, dt / (3 * MONTH));
    this.clock += dt;
    // (Slow things: twice a second.)
    this.slowT += dt;
    if (this.slowT >= 0.5) {
      this.grow(this.slowT);
      this.slowT = 0;
    }
    for (const w of this.workers) this.tickWorker(w, dt);
    for (const t of this.trips) this.tickTrip(t, dt);
    for (const h of [...this.haulers]) this.tickHauler(h, dt);
    for (const r of this.rafts) r.t += dt;
    if (this.rafts.some((r) => r.t >= r.T)) {
      for (const r of this.rafts) if (r.t >= r.T) this.pond += r.n;
      this.rafts = this.rafts.filter((r) => r.t < r.T);
    }
    let units = 0;
    this.running = false;
    const rate = this.lineRate();
    if (rate > 0 && stops && room && this.pond > 0) {
      this.running = true;
      const n = Math.min(this.pond, (rate / MONTH) * dt);
      this.pond -= n;
      this.carry += n;
      units = Math.floor(this.carry + 1e-9);
      this.carry -= units;
      this.sawn += units;
      this.made += n * 0.5;
    }
    this.made *= Math.exp(-dt / (MONTH * 2));
    return units;
  }

  /** Units a second it would give if there were room for them (production.ts: nobody takes them away). */
  pace(): number {
    const r = this.report();
    return r.step < 3 ? 0 : Math.min(r.out, r.grow || r.out) / MONTH;
  }

  private grow(dt: number): void {
    const months = dt / MONTH;
    let rotten = 0;
    for (const p of this.plots) {
      if (!p.owned) continue;
      p.cut *= Math.exp(-dt / (MONTH * 3));
      for (let i = 0; i < p.trees.length; i++) {
        const t = p.trees[i];
        if (!t.kind) continue;
        if (t.down < 0) t.age += months * suits(t.kind, p.def.type);
        else if ((t.down += dt) >= ROT) {
          rotten++;
          this.clear(p, i);
        }
      }
    }
    if (rotten) this.tell({ kind: 'rot', icon: '🍄', text: `Elkorhadt ${rotten} kidőlt fa: nem jutott rá favágó`, money: 0, tone: 'warn' });
    this.seeding += dt;
    if (this.seeding >= SEEDING) {
      this.seeding = 0;
      for (const p of this.plots) {
        if (!p.owned || !this.seeded(p)) continue;
        const i = p.trees.findIndex((t, n) => !t.kind && !t.hold && !this.workers.some((w) => w.plot === p.def.id && w.spot === n));
        if (i >= 0) p.trees[i] = { ...nobody(), kind: p.kind };
      }
    }
    this.storm -= dt;
    if (this.storm <= 0) this.blow();
  }

  /** A storm fells some of the tallest trees of one plot. (Public for the tests.) */
  blow(): void {
    this.storm = this.stormIn();
    const tall = (p: Plot) => p.trees.map((t, i) => [t, i] as const).filter(([t]) => t.kind && t.down < 0 && stageOf(t.kind, t.age) >= 2);
    const able = this.owned.filter((p) => tall(p).length >= 6);
    if (!able.length || this.sawn < 30) return;
    const p = able[Math.floor(this.rnd() * able.length)], at = tall(p), n = Math.min(at.length, 5 + Math.floor(this.rnd() * 4));
    for (let k = 0; k < n; k++) {
      const [[t, i]] = at.splice(Math.floor(this.rnd() * at.length), 1);
      if (!this.workers.some((w) => w.plot === p.def.id && w.spot === i)) t.down = 0;
    }
    this.tell({ kind: 'storm', icon: '🌪️', text: `Vihar! ${n} fa kidőlt: a favágók most ezeket szedik össze, mielőtt elkorhadnak`, money: 0, tone: 'bad' });
  }

  /** A tree is gone from its place. */
  private clear(p: Plot, i: number, thinned = false): void {
    p.trees[i] = { ...nobody(), hold: thinned };
    const g = i - (i % 3);
    if (thinned) {
      for (const j of [g, g + 2]) if (p.trees[j]) p.trees[j].big = true;
    } else if (i % 3 !== 1 && p.trees[g + 1]) p.trees[g + 1].hold = false;
  }

  private tickWorker(w: Worker, dt: number): void {
    w.t += dt * this.skill();
    if (w.t < w.T) return;
    if (w.phase === 'walk') {
      w.phase = 'work';
      w.t = 0;
      w.T = w.kind === 'cutter' ? FELL : PLANT;
      return;
    }
    if (w.phase === 'work') this.done(w);
    const job = w.kind === 'cutter' ? this.fellNext(w) : this.plantNext(w);
    w.t = 0;
    w.from = w.at;
    if (!job) {
      w.phase = 'idle';
      w.T = 1;
      w.plot = w.spot = -1;
      return;
    }
    [w.plot, w.spot] = job;
    const [x, z] = SPOTS[w.plot][w.spot];
    // (Beside the tree, not in it.)
    w.at = [x - 0.75, z + 0.35];
    w.phase = 'walk';
    w.T = Math.min(WALK_MAX, dist(w.from, w.at) / WALK);
  }
  private done(w: Worker): void {
    const p = this.plots[w.plot], t = p?.trees[w.spot];
    if (!p || !t) return;
    if (w.kind === 'planter') {
      if (t.kind || t.hold) return;
      p.trees[w.spot] = { ...nobody(), kind: p.kind };
      this.seeds += TREES[p.kind].seed;
      this.planted++;
      return;
    }
    if (!t.kind) return;
    const thin = t.down < 0 && this.due(p, w.spot) === 'thin';
    const n = logsOf(t.kind, t.age, t.big);
    this.cash += n * TREES[t.kind].extra;
    p.cut += n / 3;
    this.felled++;
    this.clear(p, w.spot, thin);
    if (p.def.type === 'river') this.float((p.def.z0 + p.def.z1) / 2, n);
    else p.logs += n;
    if (p.mode === 'now' && !p.trees.some((_, i) => this.due(p, i))) p.mode = 'auto';
  }
  private float(z: number, n: number): void {
    if (n > 0) this.rafts.push({ id: this.nextId++, z, n, t: 0, T: Math.max(1.5, (3 - z) / DRIFT) });
  }

  private taken(w: Worker, plot: number, spot: number): boolean {
    return this.workers.some((o) => o !== w && o.kind === w.kind && o.plot === plot && o.spot === spot);
  }
  private fellNext(w: Worker): [number, number] | null {
    let best: [number, number] | null = null, low = Infinity;
    for (const p of this.plots) {
      if (!p.owned || p.logs >= LANDING || this.pond + this.afloat() > POND) continue;
      for (let i = 0; i < p.trees.length; i++) {
        const t = p.trees[i];
        if (!t.kind) continue;
        const due = t.down >= 0 ? 'fallen' : this.due(p, i);
        if (!due) continue;
        // Lying trees first, then the ripe ones, thinning when nothing else is to do.
        const score = (due === 'fallen' ? 0 : p.mode === 'now' ? 100 : due === 'fell' ? 200 : 300) + (this.reached(p) ? 0 : 1000) + dist(w.at, SPOTS[p.def.id][i]);
        if (score < low && !this.taken(w, p.def.id, i)) {
          low = score;
          best = [p.def.id, i];
        }
      }
    }
    return best;
  }
  private plantNext(w: Worker): [number, number] | null {
    let best: [number, number] | null = null, low = Infinity;
    for (const p of this.plots) {
      if (!p.owned || p.mode !== 'auto') continue;
      for (let i = 0; i < p.trees.length; i++) {
        if (p.trees[i].kind || p.trees[i].hold) continue;
        const d = dist(w.at, SPOTS[p.def.id][i]);
        if (d < low && !this.taken(w, p.def.id, i)) {
          low = d;
          best = [p.def.id, i];
        }
      }
    }
    return best;
  }
  /** Logs on their way in the river. */
  private afloat(): number {
    let n = 0;
    for (const r of this.rafts) n += r.n;
    return n;
  }

  /** Is somebody in its way, if it goes `step` on (or turns round where it is)? */
  private inTheWay(h: Hauler, step: number): Hauler | null {
    const p = haulerPose(h), c = Math.cos(p.turn), w = -Math.sin(p.turn), disc = (o: Hauler, q: HaulerPose): Body => ({ ax: q.x, az: q.z, bx: q.x, bz: q.z, r: BODY[o.kind].front });
    const now = haulerBody(h), next = step > 0 ? haulerBody(h, step + 0.12) : disc(h, p);
    for (const o of this.haulers) {
      if (o === h) continue;
      const q = haulerPose(o), same = Math.cos(q.turn - p.turn) > 0.9, body = q.turning ? disc(o, q) : haulerBody(o);
      if (step <= 0) {
        // (Two that wait for each other: the first one turns.)
        if (gapOf(next, body) < 0 && !((o.phase === 'load' || o.phase === 'tip') && !q.turning && o.held > h.held)) return o;
        continue;
      }
      if ((q.x - p.x) * c + (q.z - p.z) * w <= 0) continue;
      // Behind another: room is left for it to turn round.
      const gap = Math.min(gapOf(next, body), same ? gapOf(next, disc(o, q)) : Infinity);
      if (gap < 0.08 && (same || gap < gapOf(now, body))) return o;
    }
    return null;
  }

  private tickTrip(h: Trip, dt: number): void {
    h.t += dt * (h.phase === 'load' || h.phase === 'tip' ? this.skill() : 1);
    if (h.t < h.T) return;
    const spec = HAUL[h.kind];
    h.t = 0;
    if (h.phase === 'go') {
      h.phase = 'load';
      h.T = spec.stand;
      return;
    }
    if (h.phase === 'load') {
      const p = this.plots[h.plot];
      h.n = Math.min(spec.load, p.logs);
      p.logs -= h.n;
      h.tip = tipOf(p.def);
      h.phase = 'back';
      h.T = wayLength(wayOf(p.def)) / spec.speed;
      return;
    }
    if (h.phase === 'back') {
      h.phase = 'tip';
      h.T = spec.stand;
      return;
    }
    if (h.phase === 'tip') {
      if (h.tip === 'pond') this.pond += h.n;
      else this.float(LANE_B, h.n);
      h.n = 0;
    }
    h.phase = 'idle';
    h.T = 0.8;
    h.plot = -1;
    if (this.pond > POND) return;
    let best: Plot | null = null, high = 0, there = 0;
    for (const p of this.plots) {
      if (!p.owned || p.def.type === 'river' || wayLength(wayOf(p.def)) > spec.reach) continue;
      let left = p.logs;
      for (const o of this.trips) if (o !== h && o.plot === p.def.id && (o.phase === 'go' || o.phase === 'load')) left -= HAUL[o.kind].load;
      // A full load, or what is there when nobody fells more.
      const least = this.workers.some((w) => w.kind === 'cutter' && w.plot === p.def.id) ? Math.min(spec.load, 8) : 0.5;
      if (left < least) continue;
      // (A truck leaves the near ones to the horses while there is something farther.)
      const score = Math.min(left, spec.load) + (h.kind === 'truck' && this.crew.horse > 0 && wayLength(wayOf(p.def)) > HAUL.horse.reach ? 20 : 0);
      if (score > high) {
        high = score;
        best = p;
        there = left;
      }
    }
    if (!best) return;
    h.plot = best.def.id;
    h.phase = 'go';
    h.T = wayLength([...between(h.tip, tipOf(best.def)), ...[...wayOf(best.def)].reverse().slice(1)]) / spec.speed;
    // (Those on the road may be late: they leave out the oldest ones.)
    const mine = this.shown.filter((q) => q.kind === h.kind);
    if (mine.length >= this.crew[h.kind]) this.shown.splice(this.shown.indexOf(mine[0]), 1);
    this.shown.push({ kind: h.kind, plot: h.plot, n: Math.min(spec.load, there) });
  }

  private tickHauler(h: Hauler, dt: number): void {
    const spec = HAUL[h.kind], turn = TURN[h.kind];
    /** May it, or has it waited long enough? */
    const free = (o: Hauler | null) => {
      h.held = o ? h.held + dt : 0;
      return !o || h.held > PATIENCE;
    };
    if (h.phase === 'go' || h.phase === 'back') {
      const left = wayLength(h.way) - h.d, step = Math.min(left, spec.speed * dt), o = this.inTheWay(h, step);
      // (Behind one that is loading at the same landing it loads where it is.)
      const beside = h.kind === 'truck' && h.phase === 'go' && o?.phase === 'load' && o.plot === h.plot && o.kind === h.kind && left < 4.3 && h.d > 5;
      if (!beside && !free(o)) return;
      if (!beside) h.d += step;
      if (!beside && left > step) return;
      h.phase = h.phase === 'go' ? 'load' : 'tip';
      h.t = h.held = 0;
      h.T = STAND[h.kind];
      return;
    }
    if (h.phase === 'load') {
      if (h.t === 0 && !h.faces && !free(this.inTheWay(h, 0))) return;
      h.t += dt * this.skill();
      if (h.t < h.T) return;
      const p = this.plots[h.plot], left = wayLength(h.way) - h.d;
      h.n = h.takes;
      h.tip = tipOf(p.def);
      h.way = roadFor(h.kind, wayOf(p.def, h.kind));
      h.d = left;
      h.phase = 'back';
      return;
    }
    if (h.phase === 'tip') {
      const to = h.t + dt * this.skill();
      if (to >= h.T - turn) h.n = 0;
      if (h.t < h.T - turn && to >= h.T - turn && !free(this.inTheWay(h, 0))) return;
      h.t = to;
      if (h.t < h.T) return;
      h.phase = 'idle';
      h.way = rowAt(h.kind, h.tip);
      h.d = 0;
      h.plot = -1;
      h.t = h.T;
      // (The last one here: the others had moved up.)
      this.haulers.splice(this.haulers.indexOf(h), 1);
      this.haulers = [...this.haulers, h];
    }
    // Idle: it makes room for those that come after it, and the first of the row takes the next load.
    const same = this.haulers.filter((o) => o.kind === h.kind && o.tip === h.tip), me = same.indexOf(h);
    const room = rowOf(same.filter((o, i) => (o.phase === 'idle' && i > me) || o.phase === 'tip').length);
    if (h.d < room) h.d = Math.min(room, h.d + spec.speed * dt);
    h.t += dt;
    if (h.t < h.T) return;
    h.t = 0;
    h.T = 0.2;
    const idle = same.filter((o) => o.phase === 'idle');
    const ride = this.shown.find((q) => {
      if (q.kind !== h.kind) return false;
      // (The one that stands nearest before it goes; else the first one beyond it.)
      const { def } = this.plots[q.plot], far = tipOf(def) === h.tip ? wayLength(roadFor(h.kind, wayOf(def, h.kind))) : Infinity;
      return idle.reduce((a, o) => ((o.d <= far) !== (a.d <= far) ? o.d <= far : o.d <= far ? o.d > a.d : o.d < a.d) ? o : a, h) === h;
    });
    if (!ride) return;
    this.shown.splice(this.shown.indexOf(ride), 1);
    const best = this.plots[ride.plot];
    h.takes = ride.n;
    const at = along(h.way, wayLength(h.way) - h.d);
    h.plot = best.def.id;
    h.way = [[at.x, at.z], ...roadFor(h.kind, [...between(h.tip, tipOf(best.def)), ...[...wayOf(best.def, h.kind)].reverse().slice(1)]).slice(1)];
    h.phase = 'go';
    h.d = h.held = 0;
    const end = along(h.way, wayLength(h.way)), home = along(roadFor(h.kind, wayOf(best.def, h.kind)), 0);
    h.faces = end.dx * home.dx + end.dz * home.dz > 0.5;
  }

  private tell(e: MillEvent): void {
    if (!e.quiet) this.news = [...this.news, { ...e, id: this.nextNews++ }].slice(-3);
    this.onEvent?.(e);
    this.touch();
  }

  // ------------------------------------------------------------ a ready mill

  /**
   * Buy land, people and machines until the mill gives about `want` planks a
   * month (`mixed`: with trees of every age, as if it had worked for long).
   * Returns the price of it all. Only for mills of old saves, the automatic
   * player and the tests: the player builds theirs by hand.
   */
  settle(want: number, mixed = false): number {
    let cost = 0;
    const grows = () => this.owned.reduce((a, p) => a + this.growth(p), 0);
    while (grows() < want * 1.12) {
      const able = this.plots.filter((p) => !this.plotProblem(p) && p.def.type !== 'oak').sort((a, b) => this.plotPrice(a) / this.growth(a) + wayLength(wayOf(a.def)) * 3 - this.plotPrice(b) / this.growth(b) - wayLength(wayOf(b.def)) * 3);
      if (!able.length) {
        if (this.bridge) break;
        cost += BRIDGE.cost;
        this.buildBridge();
        continue;
      }
      cost += this.plotPrice(able[0]);
      this.buyPlot(able[0]);
    }
    const buy = (k: CrewKind) => {
      cost += this.hirePrice(k);
      this.hire(k);
    };
    for (const m of MACHINES)
      while (machineRate(this.machines[m]) * (this.upgrades.has('hall') ? HALL_BONUS : 1) < want - 0.5 && !this.machineProblem(m)) {
        cost += machinePrice(m, this.machines[m] + 1);
        this.upgrade(m);
      }
    const far = this.owned.some((p) => p.def.type !== 'river' && wayLength(wayOf(p.def)) > HAUL.horse.reach);
    if (far && !this.crew.truck) buy('truck');
    for (let guard = 0; guard < 60; guard++) {
      const r = this.report();
      if (r.cut < want * 1.15) buy('cutter');
      else if (r.haul < want * 1.15) buy(want > 60 ? 'truck' : 'horse');
      else if (r.grow < Math.min(want * 1.1, grows()) - 0.5) buy('planter');
      else break;
    }
    if (mixed) {
      this.pond = Math.max(this.pond, Math.min(POND, want));
      for (const p of this.owned)
        for (const t of p.trees) {
          t.kind = p.kind;
          t.age = this.rnd() * fellAge(p.kind, p.when) * 1.1;
          t.down = -1;
          t.big = t.hold = false;
        }
    }
    this.touch();
    return cost;
  }
  /** The price of `settle(want)`, without doing it. */
  settlePrice(want: number): number {
    const m = MillSim.from(this.exportState());
    return m.settle(want);
  }

  // ------------------------------------------------------------ save, listeners

  exportState(): MillSave {
    const r2 = (x: number) => Math.round(x * 100) / 100;
    return {
      seed: this.seed,
      // (What nobody has touched grows from the seed again.)
      plots: this.owned.map((p) => ({
        id: p.def.id,
        kind: p.kind,
        when: p.when,
        thin: p.thin,
        mode: p.mode,
        // Loads on the road are put back.
        logs: r2(p.logs + this.trips.reduce((a, t) => a + (t.plot === p.def.id ? t.n : 0), 0)),
        giant: p.giant,
        cut: r2(p.cut),
        trees: p.trees.flatMap((t) => [t.kind ? TREE_KINDS.indexOf(t.kind) + 1 : 0, r2(t.age), (t.big ? 1 : 0) + (t.hold ? 2 : 0), r2(t.down)]),
      })),
      bridge: this.bridge,
      crew: { ...this.crew },
      store: { ...this.store },
      machines: { ...this.machines },
      pond: r2(this.pond),
      river: this.rafts.map((r) => [r.z, r2(r.n), r2(r.t), r2(r.T)]),
      sawn: this.sawn,
      storm: r2(this.storm),
      cash: r2(this.cash),
      seeds: this.seeds,
      made: r2(this.made),
      idle: r2(this.idle),
      upgrades: [...this.upgrades],
    };
  }
  /** (`level`: the industry's, in a save from when there were levels.) */
  static from(s: MillSave, level = 1): MillSim {
    const m = new MillSim(s.seed);
    m.upgrades = savedUpgrades(MILL_UPGRADES, s.upgrades, level, { hall: 3, skill: 5 });
    for (const q of s.plots) {
      const p = m.plots[q.id];
      if (!p) continue;
      p.owned = true;
      Object.assign(p, { kind: q.kind, when: q.when, thin: q.thin, mode: q.mode, logs: q.logs, giant: q.giant, cut: q.cut });
      p.trees = p.trees.map((_, i) => {
        const [k = 0, age = 0, f = 0, down = -1] = q.trees.slice(i * 4, i * 4 + 4);
        return { kind: k ? TREE_KINDS[k - 1] : null, age, down, big: (f & 1) > 0, hold: (f & 2) > 0 };
      });
    }
    m.bridge = s.bridge;
    m.crew = { ...s.crew };
    m.store = { ...s.store };
    m.machines = { ...s.machines };
    m.pond = s.pond;
    m.rafts = s.river.map(([z, n, t, T]) => ({ id: m.nextId++, z, n, t, T }));
    m.sawn = s.sawn;
    m.storm = s.storm;
    m.cash = s.cash;
    m.seeds = s.seeds;
    m.made = s.made;
    m.idle = s.idle ?? 0;
    m.staff();
    return m;
  }

  buyUpgrade(k: keyof typeof MILL_UPGRADES): void {
    this.upgrades.add(k);
    this.touch();
  }
  /** Nothing has been set up yet. */
  get empty(): boolean {
    return !this.bridge && !this.upgrades.size && CREW_KINDS.every((k) => !this.crew[k] && !this.store[k]) && MACHINES.every((m) => !this.machines[m]) && this.owned.length <= FIRST_PLOTS.length;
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
