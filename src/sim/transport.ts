/**
 * Transport — lines and the vehicles running them (trucks for now).
 *
 * A LINE is a coloured loop over stops (truck stops on industry sides). Its
 * trucks drive stop → stop over the road network; at each stop they first
 * UNLOAD what that industry takes (ACCEPTS — it goes in through the gate and
 * pays: units × value × distance factor), then LOAD what a later stop of the
 * line takes from the stop's outgoing stock.
 *
 * Trucks drive on the RIGHT lane of a smooth lane path (rounded corners:
 * right turns tight, left turns wide) and are articulated: the tractor and
 * the trailer each follow the lane (see `pose`). Traffic rules:
 *   - keep a gap to whatever is ahead in the lane (also at stop queues);
 *   - junctions (road cells with 3+ road neighbours): enter only if the
 *     junction is free AND there is room for the whole truck past it (no
 *     blocking the box); the junction is reserved until the trailer is out;
 *   - traffic controls (traffic.ts): wait for green at lights; at a STOP
 *     sign halt at the line; at a STOP / yield sign give way to trucks
 *     coming from the arms without a sign; drive round a roundabout's island;
 *   - pulling out of a stop gives way to the traffic;
 *   - two trucks waiting for each other elsewhere: the one with the other
 *     on its RIGHT gives way;
 *   - a real deadlock (trucks waiting for each other in a circle — not just a
 *     long queue) is broken: one truck of the circle drives on for a moment.
 *
 * Trucks speed up and brake gradually (ACCEL / DECEL): they slow down for
 * bends (lateral grip A_LAT), for a truck ahead, for a junction they will
 * have to wait at and for the end of their route.
 *
 * Depots (depot.ts) are stops too: a truck waits at the entrance while no
 * bay is free that it can reach without crossing another manoeuvring truck
 * (two may work at once if their bays are far enough apart), drives past
 * the bay, backs in, unloads what no other
 * stop of its line takes and loads what one does (that's the sorting), then
 * leaves by the exit. Cargo remembers where it came from: the final
 * delivery pays for the whole distance from that origin.
 *
 * Rail lines run TRAINS (rail.ts routes them): forward only, so the line
 * needs loops to turn round. Before leaving a stop a train reserves its way
 * (the track edges and the cells it shares with other tracks) up to the next
 * signal facing it (signals.ts) — or to the next stop if there is none; it
 * goes only when nobody else holds any of it, asks for the next block as it
 * nears a signal (halting at it while that is taken, or taking a free
 * parallel track), and frees the track behind its last wagon. Level crossings close for trucks while a
 * train is near; a train brakes for a truck still on one.
 *
 * Lines are immutable snapshot data (for the UI); the vehicles are mutable
 * runtime state, read by the 3D view every frame. Pure TypeScript.
 */

import { deckBoxes, groundStepOk, inBoxes, interiorAt, otherLevel, roadLinkFrom } from './structures';
import {
  CellType,
  getSlopeKind,
  HILL_STEP,
  type SlopeKind,
  type TerrainMap,
} from './terrain';
import { PoseGrid, TRUCK_REACH } from './poseGrid';
import { hasRailAt, roadCrossingAxis } from './railNet';
import { geomOf, stopGivesOut, stopKind, stopTakesIn, type Station } from './stations';
import { ACCEPTS, INDUSTRY_ICON, INDUSTRY_NAME, ITEMS, type Item } from './interior';
import {
  bayApproach,
  bayPath,
  bayUsable,
  DEPOT_BAYS,
  DEPOT_CAPACITY,
  depotCenter,
  depotEntrance,
  depotExit,
  depotLimit,
  driveCells,
  driveDir,
  inBayZone,
  isDepot,
  type DepotDir,
} from './depot';
import { hasYard, YARD_BAYS, yardLot } from './truckYard';
import { GATE_ZONE, STUB, isOilLot, isRefinery, lotAccepts, lotProduct, oilBayPath, oilCenter, oilLayout, oilStub, oilWorldToDesign } from './oilDepot';
import { PLANKS_PER_LOAD } from './factory';
import { FIXED_PRODUCTION, type ProductionSim } from './production';

/** Pays a delivery (to the game's money), booked to the line that made it. */
export type Earn = (amount: number, lineId: number) => void;

/** The city's market (CityDevelopment): takes deliveries, says how many units to pay for. */
export interface MarketSink {
  deliver(item: Item, n: number): number;
  /** True: the money comes later (the city has a holiday). */
  hold?(amount: number, line: number): boolean;
}
import { brakeCapOn, laneAt, nearestS, polyLane, type Lane, type LaneRing } from './lane';
import { DIRT_SPEED, DIRT_STEP, HIGHWAY_STEP, MAIN_STEP, isDirt } from './roads';
import type { RailNet } from './railNet';
import { HIGHWAY_SPEED, HW_VEC, hwAt, isRamp, roadJumpOk, roadLinked, roadStep } from './highway';

export { laneAt, nearestS, polyLane, type Lane };
import { activeControl, lightAxis, lightState } from './traffic';
import { diagLinked, DIR8, junctionCell, roadCell, roundArm, type Round } from './roadDiag';
import { hwReach } from './hwShape';
import { armCell, ROUND_R, ROUND_TURN } from './rounds';
import { bendReach, mapNet } from './roadShape';
import {
  CAR_GAP,
  CAR_LEN,
  clipPath,
  locate,
  LOCO_LEN,
  makePath,
  netOf,
  pathAt,
  pathSignals,
  pathCells,
  pathValid,
  railRoute,
  againstSignal,
  signalRoute,
  stopTargets,
  trackBehind,
  type RailPath,
} from './rail';
import { hasRailAt as railAt } from './railNet';
import { SIGNAL_STOP } from './signals';

export interface Line {
  readonly id: number;
  readonly name: string;
  readonly color: string;
  readonly kind: LineKind;
  /** Stop (station) ids, visited in order and then back to the first. */
  readonly stops: readonly number[];
  /** Trucks / trains assigned. */
  readonly vehicles: number;
  /** Rail lines: wagons per train. */
  readonly wagons?: number;
  /** Full load: at a stop that has cargo for it, a vehicle waits until it is full. */
  readonly fullLoad?: boolean;
  /** Kinds of cargo its vehicles don't load. */
  readonly skip?: readonly Item[];
}

/** Truck lines run on the roads, rail lines (trains) on the tracks. */
export type LineKind = 'truck' | 'rail';

export interface TransportSnapshot {
  lines: readonly Line[];
  /** The network (lines) view is open. */
  view: boolean;
  /** …showing the traffic (green – red roads) instead of the lines. */
  traffic: boolean;
  /** Stops picked so far for a new line, or null when not drafting. */
  draft: readonly number[] | null;
  /** What kind of line the draft is. */
  draftKind: LineKind;
  /** The line picked out on the network view (the others fade), or null. */
  focus: number | null;
  /** Rail lines whose trains have been waiting long for the track (it's taken). */
  stalled: readonly number[];
  /** Lines whose trucks find no road between two stops. */
  noRoute: readonly number[];
  /** Bumped when trucks are added / removed (re-render the truck list). */
  fleet: number;
}

/** Price of one truck; half is refunded when one is sold. */
export const TRUCK_PRICE = 1500;
/** Truck load (units). */
export const TRUCK_CAPACITY = 20;
/** Truck top speed (cells per game second). */
const TRUCK_SPEED = 3;
/** A truck merging onto a motorway waits while one is closer than this (cells) behind the merge point. */
const MERGE_GAP = 3.5;
/** The overtaking lane (sideways from the right lane, cells; − = left) and how fast trucks change lanes (cells/s). */
const LEFT_LANE = -0.4;
const LANE_CHANGE = 0.5;
/** Overtake only with this much motorway ahead (cells); back in before it ends / the exit. */
const OVERTAKE_AHEAD = 3;
/** It is back in the right lane, or halted in the left one, this far before the motorway ends for it; from MERGE_BACK on it is let in. */
const MERGE_STOP = 1.2, MERGE_BACK = 4.5;
/** Acceleration and (comfortable) braking (cells/s²). */
const ACCEL = 2.4;
const DECEL = 4.5;
/** Lateral grip: the speed in a bend of radius r is at most √(A_LAT·r). */
const A_LAT = 5.5;
/** Speed through a free junction (cells/s). */
const JUNCTION_SPEED = 1.7;
/** Slowest creep while closing up to something (cells/s). */
const CREEP = 0.3;
/** Lane offset to the right of the road centre (cells). */
const LANE = 0.2;
/** Front of the tractor → its fifth wheel (hitch), and hitch → trailer axles (cells). */
export const TRUCK_HITCH = 0.22;
export const TRAILER_AXLE = 0.5;
/** A junction stays reserved until the truck's front is this far past it (its trailer is out). */
const JUNCTION_TAIL = TRUCK_HITCH + TRAILER_AXLE + 0.2;
/** Clear road wanted ahead of the tractor's front (cells). */
const LOOK_AHEAD = 0.55;
/** Two body points closer than this collide (lanes are 2·LANE apart). */
const BODY_GAP = 0.27;
/** Seconds waiting before a truck checks for a deadlock circle. */
const DEADLOCK_CHECK = 3;
/** Seconds a deadlocked truck may drive ignoring the others. */
const DEADLOCK_PASS = 2;
/** Slower than this (cells/s) the truck ahead counts as standing in a queue. */
const CRAWL = 0.7;
/** A truck waiting at a line stops this far (cells) before the junction. */
const STOP_LINE = 0.18;
/** Seconds a truck halts at a STOP sign. */
const STOP_HOLD = 1;
/** How far ahead (cells) a truck at a sign looks for traffic it must let by. */
const YIELD_LOOK = 1.8;
/** Radius (cells) trucks drive round a roundabout's island. */
export const ROUNDABOUT_R = 0.34;
/**
 * Large roundabouts: a truck about to join waits (this far before the lot's
 * edge) while one on the ring is due at its place within RING_GAP cells, or
 * has just gone by (RING_PAST: its trailer), and while RING_MAX are on it.
 */
const RING_LINE = 0.1;
const RING_GAP = 2.1;
const RING_PAST = 1.05;
const RING_MAX = 6;
/** Routing cost of a quarter of the ring. */
const RING_STEP = 4 * MAIN_STEP;
/** Rounding of the way off / onto a motorway by a slip road. */
export const SLIP_REACH = 0.9;
/** Longest rounding of a hairpin at a slanted junction (cells along both roads). */
const HAIRPIN = 0.85;
/** Seconds stopped at a stop (un)loading. */
const STOP_TIME = 2;
/** Delivery pay grows with the distance carried (cells). */
const DISTANCE_SCALE = 25;
/**
 * Time pay: a delivery is paid in full when it got there at least PAY_SPEED
 * cells (straight line) a second, plus PAY_GRACE seconds; slower, the pay
 * drops in proportion, down to MIN_PAY_FACTOR.
 */
export const PAY_SPEED = 1.2;
const PAY_GRACE = 12;
export const MIN_PAY_FACTOR = 0.4;
/** Pay factor of a delivery over `dist` cells that took `secs`. */
export function timeFactor(dist: number, secs: number): number {
  const expected = dist / PAY_SPEED + PAY_GRACE;
  return Math.max(MIN_PAY_FACTOR, Math.min(1, expected / Math.max(secs, 1e-6)));
}

/** A line's figures over a month (see TransportSim.lineStats). */
export interface LineFigures {
  /** Units delivered. */
  units: number;
  /** Σ units × time factor (÷ units = the mean time factor). */
  paidW: number;
  /** Vehicle-seconds on the line / of them held up (traffic, signals, full yards). */
  time: number;
  held: number;
  /** Cells driven, of them on a dirt road (roads.ts: wear → running cost). */
  dist: number;
  dirt: number;
  /** How the vehicles are used: cells driven with cargo, Σ cells × how full (0–1), seconds standing for a full load. */
  loadedDist: number;
  loadW: number;
  wait: number;
}
const noFigures = (): LineFigures => ({ units: 0, paidW: 0, time: 0, held: 0, dist: 0, dirt: 0, loadedDist: 0, loadW: 0, wait: 0 });

/** How well a line's vehicles are used (from its figures). */
export interface LineUse {
  /** Mean load of the vehicles when they carry something (0–1), and the share of the way they carry something. */
  load: number;
  loaded: number;
  /** Share of the time standing for a full load / held up. */
  wait: number;
  held: number;
}
/** Null: too little driven to tell. */
export function lineUse(f: LineFigures): LineUse | null {
  if (f.dist < 20 || f.time <= 0) return null;
  return { load: f.loadedDist > 0 ? f.loadW / f.loadedDist : 0, loaded: f.loadedDist / f.dist, wait: f.wait / f.time, held: f.held / f.time };
}
/** Held-up seconds per cell this month above which it shows as a jam (network view). */
export const HOTSPOT_MIN = 20;

export const LINE_COLORS = ['#e74c3c', '#3498db', '#2ecc71', '#f1c40f', '#9b59b6', '#e67e22', '#1abc9c', '#ff6fb5'];

type Cell = [number, number];

export interface Truck {
  readonly id: number;
  readonly lineId: number;
  /** Index (in the line's stops) of the stop it's at / heading to. */
  target: number;
  path: Cell[] | null;
  /** Distance travelled along `lane` (cells). */
  s: number;
  /** `s` and `lane` at the previous tick (the renderer draws in between). */
  prevS: number;
  prevLane: Lane | null;
  /** Smooth right-lane path built from `path` (s runs along it). */
  lane: Lane | null;
  /**
   * Sideways from the lane (cells, right +): on a motorway the overtaking
   * lane is at LEFT_LANE; `latTo` = where it is changing to; `prevLat` for
   * the drawing.
   */
  lat?: number;
  latTo?: number;
  /** In a motorway's left lane: this far on it ends for this truck (unset: not soon). */
  mergeIn?: number;
  prevLat?: number;
  /** Current speed (cells/s; backwards while backing into a bay). */
  v: number;
  /** 'depot': in a depot's yard (see `depot`). */
  state: 'stop' | 'drive' | 'noroute' | 'depot';
  /** The visit to a depot under way (state 'depot'). */
  depot: DepotVisit | null;
  timer: number;
  /** Seconds it has been held up by traffic. */
  blocked: number;
  /** Junction cells (x·n + z) it has reserved, until `s` passes `holdUntil`. */
  holds: number[];
  holdUntil: number;
  /** The truck it is waiting for (null = not waiting). */
  waitFor: number | null;
  /** Seconds left of a deadlock pass (ignores the traffic). */
  pass: number;
  /** When it last got one (`clock`): they take turns. */
  passed?: number;
  /** The road ahead was pulled up: how far along its lane it still goes, and how long it has waited there. */
  cut?: number;
  lost?: number;
  /** Junction cell it already halted for at a STOP sign (-1 = none). */
  stopDone: number;
  cargo: Partial<Record<Item, number>>;
  /** Where each kind of cargo came from (grid coords; for the distance pay). */
  origin: Partial<Record<Item, [number, number]>>;
  /** When each kind of cargo was loaded (`clock`, weighted mean; for the time pay). */
  since: Partial<Record<Item, number>>;
  /** Standing at a stop until it is full. */
  filling?: boolean;
  /** What it couldn't get rid of (or didn't load, going empty), and at which stop: no room there. */
  full?: FullMark;
}

/** A truck's visit to a depot: wait → in (past the bay) → back (in) → load → out. */
export interface DepotVisit {
  phase: 'wait' | 'in' | 'back' | 'load' | 'out';
  /** An oil depot's drive-through bay (see oilDepot.ts): in → load → out, no backing in. */
  oil?: boolean;
  /** Which end it came in at (+1: lx 0, −1: lx 5; see depot.ts). */
  dir: DepotDir;
  bay: number;
  /** The bay's path (forward = leaving), and where on it the truck turns / docks. */
  bayLane: Lane | null;
  sP: number;
  sDock: number;
}

/** How far (cells) before a depot's drive a truck waits while its bays are full. */
const GATE_HOLD = 1.0;
/** Speed (cells/s) in a depot's yard, and backing in. */
const YARD_SPEED = 2.2;
const REVERSE_SPEED = 1.3;
/** Along a bay's path (bayPath, from the dock): the front in the bay's mouth / on the drive, turned. */
const BAY_MOUTH = 1.4;
const BAY_TURN = 2.2;
/**
 * Two trucks may manoeuvre in a yard at once when their bays are at least
 * this many apart and the one driving in goes to the bay nearer the
 * entrance (so neither crosses the other's path).
 */
const BAY_APART = 3;

/** A truck manoeuvring in a depot's yard: driving in to / pulling out of a bay. */
interface YardClaim {
  truck: number;
  kind: 'in' | 'out';
  bay: number;
  /** Pulling out: already along the drive, on its way out (the next one may drive in behind it). */
  gone?: boolean;
}

/** Prices: a locomotive and each wagon; half is refunded when sold. */
export const LOCO_PRICE = 5000;
export const WAGON_PRICE = 1000;
/** Wagons per train (a rail line's choice) and what each carries (units). */
export const DEFAULT_WAGONS = 3;
export const MIN_WAGONS = 1;
export const MAX_WAGONS = 6;
export const WAGON_CAPACITY = 30;
/** Price of a train of `wagons` wagons. */
export const trainPrice = (wagons: number): number => LOCO_PRICE + wagons * WAGON_PRICE;
/** A train from the loco's front to the last wagon's end (cells). */
export const trainLength = (wagons: number): number => LOCO_LEN + wagons * (CAR_LEN + CAR_GAP);
/** Train top speed, acceleration, braking (cells, s) and grip in bends. */
const TRAIN_SPEED = 4;
const TRAIN_ACCEL = 0.8;
const TRAIN_DECEL = 1.6;
const TRAIN_A_LAT = 4;
/** Seconds a train stands at a stop (un)loading. */
/** A truck waiting for a full load gives up (goes) once one queued behind it has waited this long (s). */
const FULL_LOAD_YIELD = 4;
const TRAIN_STOP_TIME = 4;
/**
 * Seconds a wagon fills under an oil depot's gantry before the train pulls
 * forward by one car (CAR_PITCH) for the next ("előreállós" loading).
 */
const OIL_WAGON_TIME = 2.5;
const CAR_PITCH = CAR_LEN + CAR_GAP;
/** A level crossing closes for trucks when a train's front is this close (cells). */
const ON_CROSSING = 0.56; // a truck this near a crossing's centre is on it (halted at its line, 0.65 away, it isn't)
const CROSSING_CLOSE = 8;
/** Seconds a train may wait for the track before its line shows a warning. */
const STALL_WARN = 20;
/** Seconds a truck waits at the end of a road pulled up before it starts over from its last stop. */
const LOST_TIME = 12;

export interface Train {
  readonly id: number;
  readonly lineId: number;
  /** Index (in the line's stops) of the stop it's at / heading to. */
  target: number;
  /** Its path (null: not on the network yet / any more); the front is at `s`. */
  path: RailPath | null;
  s: number;
  /** `s` and `path` at the previous tick (the renderer draws in between). */
  prevS: number;
  prevPath: RailPath | null;
  v: number;
  /** How far the front may go on `path` for now (short of a taken platform). */
  limit: number;
  state: 'stop' | 'drive' | 'noroute';
  timer: number;
  /** Seconds waiting for the track. */
  blocked: number;
  cargo: Partial<Record<Item, number>>;
  origin: Partial<Record<Item, [number, number]>>;
  since: Partial<Record<Item, number>>;
  /** Standing at a stop until it is full. */
  filling?: boolean;
  /** What it couldn't get rid of (or didn't load, going empty), and at which stop: no room there. */
  full?: FullMark;
  /** Its wagons (the line's choice, taken on at a stop) and its length (cells). */
  wagons: number;
  len: number;
  /** Reserved track ('e' + edge id, 'c' + shared cell) → path distance the front leaves it at. */
  holds: Map<string, number>;
  /** Level crossings on its path: road cell → [enter, leave] path distances of the front. */
  crossings: Map<number, Array<[number, number]>>;
  /**
   * At an oil depot: the wagon (0 = first) under the gantry now. The train pulls
   * forward one car at a time to fill them all; unset elsewhere.
   */
  fill?: number;
  /** Waiting for taken track: nothing to try again until one of these is let go. */
  sleep?: Sleep;
}

/**
 * A train that couldn't get the next block: asking again gives the same
 * answer until the track that was in its way changes hands (`railHeld`), or
 * the map or its line does. So it sleeps; `holdTrack` / `freeTrack` wake it.
 */
interface Sleep {
  map: TerrainMap;
  lines: readonly Line[];
  path: RailPath;
  limit: number;
  /** The track ('e…' / 'c…') whose holder decides. */
  keys: Set<string>;
  /** It stands at the signal, and has looked for a way round. */
  stood: boolean;
}

/** A stop with no room for what a vehicle would bring it. */
export interface FullMark {
  stop: number;
  item: Item;
}

/** A recent payment (shown as a floating "+$" over the stop). */
export interface Payment {
  amount: number;
  x: number;
  z: number;
  /** Game seconds since the payment. */
  age: number;
}

type Listener = () => void;

// ---------------------------------------------------------------- roads

const DX = [1, -1, 0, 0];
const DZ = [0, 0, 1, -1];

/** May a vehicle pass a cell of this slope kind along heading d? */
function axisOk(kind: SlopeKind, d: number): boolean {
  if (kind === 'slopeX') return d < 2;
  if (kind === 'slopeZ') return d >= 2;
  return true;
}

/** What a stop takes in: its industry's ACCEPTS — or, at a refinery, oil. */
export function stopAccepts(map: TerrainMap, st: Station): readonly Item[] {
  if (isOilLot(st)) return lotAccepts(st);
  return ACCEPTS[map.cells[st.anchor[0]][st.anchor[1]]] ?? [];
}

/** What a stop hands out: its industry's product (an oil depot's oil, a refinery's petrol). */
export function stopMakes(map: TerrainMap, st: Station): Item | null {
  if (isOilLot(st)) return lotProduct(st);
  if (isDepot(st) || !stopGivesOut(st)) return null;
  const p = FIXED_PRODUCTION[map.cells[st.anchor[0]][st.anchor[1]]];
  return p?.makes ?? p?.turns?.to ?? null;
}

/** The kinds of cargo a line can carry: given out at one of its stops, taken in at another. */
export function lineItems(map: TerrainMap, line: Pick<Line, 'stops'>): Item[] {
  const stops = line.stops.map((id) => map.stations?.find((s) => s.id === id)).filter((s): s is Station => !!s);
  return (Object.keys(ITEMS) as Item[]).filter((item) =>
    stops.some((a) => {
      const depot = isDepot(a);
      if (!depot && stopMakes(map, a) !== item) return false;
      return stops.some((b) => b.id !== a.id && (isDepot(b) ? !depot : stopTakesIn(b) && stopAccepts(map, b).includes(item)));
    }),
  );
}

/** The road row of a truck stop (where trucks stop); a depot's drive. */
export function stopCells(st: Station): Cell[] {
  if (isOilLot(st)) return [oilStub(st)];
  return isDepot(st) ? driveCells(st) : geomOf(st).track;
}

/** The depot lot a stop is worked as: a depot itself, a truck stop with a yard — or null. */
const backInLot = (st: Station): Station | null => (isDepot(st) ? st : hasYard(st) ? yardLot(st) : null);

/** Road cells a truck heading TO a stop aims for (a depot: its entrance). */
function arriveCells(st: Station): Cell[] {
  const lot = backInLot(st);
  return lot ? [depotEntrance(lot)] : stopCells(st);
}
/** Road cells a truck LEAVING a stop starts from (a depot: its exit). */
function leaveCells(st: Station): Cell[] {
  const lot = backInLot(st);
  return lot ? [depotExit(lot)] : stopCells(st);
}
/**
 * Road route honouring the depots' one-way drives (entrance → exit). A depot
 * whose exit isn't connected onward gives no route (the line shows it).
 */
function oneWayRoute(map: TerrainMap, from: Cell[], to: Cell[]): Cell[] | null {
  return roadRoute(map, from, to, true);
}

/**
 * The first step of `path` from index `k` on that no longer exists (a road
 * pulled up, a link gone): its index, or -1 while the way is whole.
 */
function brokenStep(map: TerrainMap, path: Cell[], k: number): number {
  const road = ([x, z]: Cell) => map.cells[x]?.[z] === CellType.Road;
  for (let i = k; i + 1 < path.length; i++) {
    const [x, z] = path[i], [nx, nz] = path[i + 1];
    if (!road(path[i]) || !road(path[i + 1])) return i;
    const ax = Math.abs(nx - x), az = Math.abs(nz - z);
    let ok: boolean;
    if (ax === 1 && az === 1) ok = diagLinked(map, x, z, nx, nz) && roadStep(map, x, z, nx, nz);
    else if (ax + az === 1) ok = groundStepOk(map, { x, z }, { x: nx, z: nz }) && roadStep(map, x, z, nx, nz);
    else {
      // Over a bridge / through a tunnel, or round a large roundabout.
      const to = roadLinkFrom(map, x, z)?.to;
      ok = (!!to && to[0] === nx && to[1] === nz) || (!!roundArm(map, x, z) && !!roundArm(map, nx, nz));
    }
    if (!ok) return i;
  }
  return -1;
}

/** Display name of a stop: the industry it serves, or the depot. */
export function stopLabel(map: TerrainMap, st: Station | null | undefined): string {
  if (!st) return '?';
  if (isDepot(st)) return '🏬 Raktár';
  if (isRefinery(st)) return '🏭 Finomító';
  if (isOilLot(st)) return '🛢️ Olajdepó';
  const t = map.cells[st.anchor[0]][st.anchor[1]];
  return `${INDUSTRY_ICON[t] ?? ''} ${INDUSTRY_NAME[t] ?? ''}`.trim() || '?';
}

/** Centre of a stop's road row (grid coords); a depot's lot centre. */
export function stopCenter(st: Station): [number, number] {
  if (isDepot(st)) return depotCenter(st);
  if (isOilLot(st)) return oilCenter(st);
  const c = stopCells(st);
  const a = c[0];
  const b = c[c.length - 1];
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/**
 * Shortest road route (cell list) from any `from` cell to any `to` cell over
 * existing Road cells, obeying the road rules (one height level per step,
 * ramps along their axis, level crossings straight). Null if not connected.
 */
export function roadRoute(map: TerrainMap, from: Cell[], to: Cell[], oneWay = false): Cell[] | null {
  const n = map.size;
  const isRoad = (x: number, z: number) => x >= 0 && z >= 0 && x < n && z < n && map.cells[x][z] === CellType.Road;
  const kind = (x: number, z: number): SlopeKind => {
    const k = getSlopeKind(map, x, z);
    return k === 'invalid' ? 'flat' : k;
  };
  const crossing = (x: number, z: number): 'x' | 'z' | null => (hasRailAt(map, x, z) ? (roadCrossingAxis(map, x, z) ?? 'x') : null);
  const goal = new Set(to.map(([x, z]) => x * n + z));
  // A depot's (a truck stop's) drive is one-way (entrance → exit): no steps back along it.
  const noStep = new Set<number>();
  if (oneWay)
    for (const st of map.stations ?? []) {
      const lot = backInLot(st);
      if (!lot) continue;
      const d = driveCells(lot);
      for (let i = 1; i < d.length; i++) noStep.add((d[i][0] * n + d[i][1]) * n * n + d[i - 1][0] * n + d[i - 1][1]);
    }

  // Dijkstra with buckets (Dial): a step costs the time it takes (a dirt road
  // is slower, roads.ts). With main roads only it is the old breadth-first
  // search, ties and all (FIFO buckets).
  const dirt = map.dirt?.size ? map.dirt : null;
  const hw = map.highway?.size ? map.highway : null;
  const stepCost = (k: number) => (hw?.has(k) ? HIGHWAY_STEP : dirt?.has(k) ? DIRT_STEP : MAIN_STEP);
  const prev = new Int32Array(n * n).fill(-2);
  const dist = new Int32Array(n * n).fill(0x7fffffff);
  const buckets: number[][] = [];
  const push = (k: number, d: number) => (buckets[d] ??= []).push(k);
  for (const [x, z] of from) {
    if (!isRoad(x, z)) continue;
    const c = x * n + z;
    if (prev[c] !== -2) continue;
    prev[c] = -1;
    dist[c] = 0;
    push(c, 0);
  }
  const relax = (c: number, k: number, len = 1) => {
    const d = dist[c] + Math.round(stepCost(k) * len);
    if (d >= dist[k]) return;
    dist[k] = d;
    prev[k] = c;
    push(k, d);
  };
  for (let b = 0; b < buckets.length; b++) {
    const q = buckets[b];
    if (!q) continue;
    for (let h = 0; h < q.length; h++) {
      const c = q[h];
      if (dist[c] !== b) continue; // stale (reached cheaper since)
      if (goal.has(c)) {
        const path: Cell[] = [];
        for (let k = c; k >= 0; k = prev[k]) path.push([(k / n) | 0, k % n]);
        return path.reverse();
      }
      const x = (c / n) | 0, z = c % n;
      // Over a bridge / through a tunnel: straight on to the far abutment.
      const link = roadLinkFrom(map, x, z);
      if (link && isRoad(link.to[0], link.to[1]) && (!hw || roadJumpOk(map, x, z, link.to[0], link.to[1]))) relax(c, link.to[0] * n + link.to[1]);
      for (let d = 0; d < 4; d++) {
        const nx = x + DX[d], nz = z + DZ[d];
        if (!isRoad(nx, nz)) continue;
        const k = nx * n + nz;
        if (prev[k] === -1 || noStep.has(c * n * n + k)) continue;
        if (!groundStepOk(map, { x, z }, { x: nx, z: nz })) continue; // along a span: only over / through it
        if (!axisOk(kind(x, z), d) || !axisOk(kind(nx, nz), d)) continue;
        if (Math.abs(map.heights[nx][nz] - map.heights[x][z]) > HILL_STEP + 1e-6) continue;
        const axis = d < 2 ? 'x' : 'z';
        const ca = crossing(x, z), cb = crossing(nx, nz);
        if ((ca && ca !== axis) || (cb && cb !== axis)) continue;
        if (hw && !roadStep(map, x, z, nx, nz)) continue; // motorway: one-way, on / off at ramps
        relax(c, k);
      }
      // Round a large roundabout to its next arm (one-way).
      const arm = map.rounds?.length ? roundArm(map, x, z) : null;
      if (arm) {
        const [ax, az] = armCell(arm.r, (arm.d + 3) % 4);
        if (isRoad(ax, az) && prev[ax * n + az] !== -1) relax(c, ax * n + az, RING_STEP / stepCost(ax * n + az));
      }
      // Diagonal roads: corner to corner.
      if (map.roadDiag?.size)
        for (let d = 4; d < 8; d++) {
          const nx = x + DIR8[d][0], nz = z + DIR8[d][1];
          if (isRoad(nx, nz) && prev[nx * n + nz] !== -1 && diagLinked(map, x, z, nx, nz) && (!hw || roadStep(map, x, z, nx, nz))) relax(c, nx * n + nz, Math.SQRT2);
        }
    }
  }
  return null;
}

// ---------------------------------------------------------------- lanes

/**
 * The right lane along a cell route: offset by LANE to the right, corners
 * rounded with a quadratic curve (from the cell edge before to the cell edge
 * after; its control point is where the two offset lanes meet — so a right
 * turn is tight and a left turn wide). A U-turn swings round the cell. Bends
 * with a diagonal arm are arcs, `reach` cells long on both sides (roadShape.ts).
 * Between two arms of a large roundabout (`round`) it runs round the ring.
 */
export function buildLane(
  path: Cell[],
  roundabout?: (x: number, z: number) => boolean,
  reach?: (x: number, z: number) => number,
  round?: (x: number, z: number) => { r: Round; d: number } | null,
  /** An old right-angled motorway corner there (an arc too)? */
  hwBend?: (x: number, z: number) => boolean,
): Lane {
  const rings: Array<{ x: number; z: number; i0: number; on: number; off: number; i1: number; a0: number }> = [];
  const xs: number[] = [];
  const zs: number[] = [];
  const push = (x: number, z: number) => {
    const n = xs.length;
    if (n && Math.abs(xs[n - 1] - x) < 1e-6 && Math.abs(zs[n - 1] - z) < 1e-6) return;
    xs.push(x);
    zs.push(z);
  };
  // Unit steps (a route jumps over a bridge / tunnel: abutment → abutment).
  const dir = (i: number): [number, number] => {
    const dx = Math.sign(path[i + 1][0] - path[i][0]), dz = Math.sign(path[i + 1][1] - path[i][1]);
    return dx && dz ? [dx * Math.SQRT1_2, dz * Math.SQRT1_2] : [dx, dz];
  };
  // Right of heading (dx, dz) is (−dz, dx).
  const right = ([dx, dz]: [number, number]): [number, number] => [-dz * LANE, dx * LANE];
  const quad = (ax: number, az: number, kx: number, kz: number, bx: number, bz: number) => {
    for (let k = 0; k <= 6; k++) {
      const t = k / 6, u = 1 - t;
      push(u * u * ax + 2 * u * t * kx + t * t * bx, u * u * az + 2 * u * t * kz + t * t * bz);
    }
  };
  /** Is the way straight on through cell `i`? (Then a curve may reach into it.) */
  const straight = (i: number) => {
    if (i <= 0 || i >= path.length - 1) return true;
    const a = dir(i - 1), b = dir(i);
    return a[0] === b[0] && a[1] === b[1];
  };
  const step = (i: number) => Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
  /** Through a large roundabout: in at path[i] (side `a`), out at side `b`. */
  const throughRing = (r: Round, a: number, b: number) => {
    const at = (d: number, along: number, w: number): [number, number] => {
      const [ux, uz] = DIR8[d];
      return [r.x + ux * along - uz * w, r.z + uz * along + ux * w];
    };
    // The way in curves right, onto the circle: about a centre outside it (`side` −1: in, 1: out).
    const reachR = ROUND_R + ROUND_TURN, w = LANE + ROUND_TURN, along = Math.sqrt(reachR * reachR - w * w);
    const phi = Math.atan2(w, along); // from the arm's axis to where the curve meets the circle
    const bend = (d: number, side: -1 | 1) => {
      const N = 8;
      for (let k = 0; k <= N; k++) {
        // From the lane (square to the arm) to the circle, or back.
        const f = ((side < 0 ? k : N - k) / N) * (Math.PI / 2 - phi);
        push(...at(d, along - ROUND_TURN * Math.sin(f), side * (w - ROUND_TURN * Math.cos(f))));
      }
    };
    const angle = (d: number) => Math.atan2(DIR8[d][1], DIR8[d][0]);
    const i0 = xs.length;
    bend(a, -1);
    const on = xs.length - 1, a0 = angle(a) - phi;
    let sweep = a0 - (angle(b) + phi);
    while (sweep <= 0.05) sweep += Math.PI * 2;
    const N = Math.ceil(sweep / 0.12);
    for (let k = 1; k < N; k++) push(r.x + Math.cos(a0 - (sweep * k) / N) * ROUND_R, r.z + Math.sin(a0 - (sweep * k) / N) * ROUND_R);
    const off = xs.length;
    bend(b, 1);
    rings.push({ x: r.x, z: r.z, i0, on, off, i1: xs.length - 1, a0 });
  };
  if (path.length === 1) push(path[0][0], path[0][1]);
  else {
    const r0 = right(dir(0));
    push(path[0][0] + r0[0], path[0][1] + r0[1]);
    for (let i = 1; i < path.length - 1; i++) {
      const [cx, cz] = path[i];
      const arm = round?.(cx, cz);
      if (arm) {
        let j = i;
        while (j + 1 < path.length && round!(...path[j + 1])?.r === arm.r) j++;
        if (j > i && j < path.length - 1) {
          throughRing(arm.r, arm.d, round!(...path[j])!.d);
          i = j;
          continue;
        }
      }
      const din = dir(i - 1), dout = dir(i);
      const rin = right(din), rout = right(dout);
      if (roundabout?.(cx, cz)) {
        // Round the island counter-clockwise (as seen from above: the angle
        // atan2(z, x) DEcreases), easing in from / out to the lane.
        const ex = cx - din[0] * 0.5 + rin[0], ez = cz - din[1] * 0.5 + rin[1];
        const xx = cx + dout[0] * 0.5 + rout[0], xz = cz + dout[1] * 0.5 + rout[1];
        const a0 = Math.atan2(ez - cz, ex - cx), a1 = Math.atan2(xz - cz, xx - cx);
        let sweep = a0 - a1;
        while (sweep <= 0.2) sweep += Math.PI * 2;
        const r0 = Math.hypot(ex - cx, ez - cz);
        const N = Math.max(8, Math.ceil(sweep / 0.2));
        for (let k = 0; k <= N; k++) {
          const f = k / N;
          const a = a0 - sweep * f;
          const ease = Math.min(1, f / 0.22, (1 - f) / 0.22);
          const r = r0 + (ROUNDABOUT_R - r0) * Math.sin((ease * Math.PI) / 2);
          push(cx + Math.cos(a) * r, cz + Math.sin(a) * r);
        }
        continue;
      }
      if (din[0] === dout[0] && din[1] === dout[1]) continue; // straight on
      const cos = din[0] * dout[0] + din[1] * dout[1];
      const slant = (v: [number, number]) => v[0] !== 0 && v[1] !== 0;
      if (cos > -0.99 && (slant(din) || slant(dout) || (hwBend?.(cx, cz) ?? false))) {
        const turn = Math.acos(cos), left = din[0] * dout[1] - din[1] * dout[0] < 0;
        // A hairpin (a slanted junction, the sharp way round) swings out as far as the roads go straight.
        const room = Math.min(step(i - 1) - (straight(i - 1) ? 0 : 0.5), step(i) - (straight(i + 1) ? 0 : 0.5), HAIRPIN);
        const T = cos > -0.1 ? reach?.(cx, cz) || 0.5 : room, R = T / Math.tan(turn / 2);
        // The arc's centre is square off its start; the lane runs LANE inside / outside it.
        const q = left ? -1 : 1;
        const sx = cx - din[0] * T, sz = cz - din[1] * T;
        const ox = sx - din[1] * R * q, oz = sz + din[0] * R * q;
        const N = Math.max(4, Math.ceil(turn / 0.1));
        for (let k = 0; k <= N; k++) {
          const a = (q * turn * k) / N, c = Math.cos(a), s = Math.sin(a);
          // From the centre back to the lane: the start's left (right) hand, turned by a.
          const lx = din[1] * q, lz = -din[0] * q, r = R - LANE * q;
          push(ox + (lx * c - lz * s) * r, oz + (lx * s + lz * c) * r);
        }
        continue;
      }
      if (cos < -0.99) {
        // U-turn (dead end): swing round the far side of the cell.
        quad(cx + rin[0], cz + rin[1], cx + din[0] * 0.45, cz + din[1] * 0.45, cx + rout[0], cz + rout[1]);
        continue;
      }
      quad(
        cx - din[0] * 0.5 + rin[0], cz - din[1] * 0.5 + rin[1],
        cx + rin[0] + rout[0], cz + rin[1] + rout[1],
        cx + dout[0] * 0.5 + rout[0], cz + dout[1] * 0.5 + rout[1],
      );
    }
    const last = path.length - 1;
    const rl = right(dir(last - 1));
    push(path[last][0] + rl[0], path[last][1] + rl[1]);
  }
  const cum = [0];
  for (let i = 1; i < xs.length; i++) cum.push(cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]));
  const deck = deckBoxes(path);
  const lane: Lane = { xs, zs, cum, length: cum[cum.length - 1] };
  if (deck.length) lane.deck = deck;
  if (rings.length) lane.rings = rings.map((q): LaneRing => ({ x: q.x, z: q.z, a0: q.a0, s0: cum[q.i0], on: cum[q.on], off: cum[q.off], s1: cum[q.i1] }));
  return lane;
}

/** The stretches of a lane on dirt road / motorway cells (sampled every 0.1): [s0, s1, speed factor]. */
function speedZones(lane: Lane, map: TerrainMap): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  let open = -1, cur = 1;
  const factor = (x: number, z: number) => (hwAt(map, x, z) >= 0 ? HIGHWAY_SPEED : isDirt(map, x, z) ? DIRT_SPEED : 1);
  for (let s = 0; s <= lane.length + 1e-6; s += 0.1) {
    const [x, z] = laneAt(lane, s);
    // Up on a motorway bridge / in its tunnel: motorway speed (its abutment says).
    const span = inBoxes(lane.deck, x, z) ? interiorAt(map, Math.round(x), Math.round(z)) : null;
    const f = span ? (hwAt(map, span.a[0], span.a[1]) >= 0 ? HIGHWAY_SPEED : 1) : factor(...roadCell(map, x, z));
    if (Math.abs(f - cur) < 1e-6) continue;
    if (open >= 0) out.push([open, s, cur]);
    open = Math.abs(f - 1) < 1e-6 ? -1 : s;
    cur = f;
  }
  if (open >= 0) out.push([open, lane.length, cur]);
  return out;
}

/** The truck speed cap at `s` for the bends ahead and a stop at `stopAt` (see lane.ts). */
const brakeCap = (l: Lane, s: number, top: number, stopAt = Infinity) => brakeCapOn(l, s, top, DECEL, A_LAT, stopAt);

/**
 * Where on a new lane a parked truck (pose `p`) carries on from: the point
 * by its front when the lane runs that way past it, else the lane's start.
 */
function startS(l: Lane, p: TruckPose | undefined): number {
  if (!p) return 0;
  const s = nearestS(l, p.front, 3.5);
  const [x, z] = laneAt(l, s);
  const [x2, z2] = laneAt(l, s + 0.1);
  const along = ((x2 - x) * Math.cos(p.yaw) - (z2 - z) * Math.sin(p.yaw)) / 0.1;
  return Math.hypot(x - p.front[0], z - p.front[1]) < 0.3 && along > 0.7 ? s : 0;
}

/** Where an articulated truck is (grid coords; yaw about Y, 0 = +X). */
export interface TruckPose {
  /** Fifth wheel (hitch): the tractor's and the trailer's pivot. */
  x: number;
  z: number;
  /** Tractor heading. */
  yaw: number;
  /** Trailer heading. */
  trailerYaw: number;
  /** Front of the tractor / rear of the trailer (for traffic checks). */
  front: [number, number];
  rear: [number, number];
  /** Up on a bridge / down in a tunnel (another level than the ground roads). */
  deck?: boolean;
  /** The structures its lane runs over / through (`Lane.deck`). */
  boxes?: Lane['deck'];
}

/** A point `lat` to the right of lane `l` at `s` (lat 0: on it). */
function laneAtLat(l: Lane, s: number, lat: number): [number, number] {
  const p = laneAt(l, s);
  if (!lat) return p;
  const a = laneAt(l, s - 0.05), b = laneAt(l, s + 0.05);
  const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const tx = (b[0] - a[0]) / tl, tz = (b[1] - a[1]) / tl;
  return [p[0] - tz * lat, p[1] + tx * lat];
}

function poseOnLane(l: Lane, s: number, lat = 0): TruckPose {
  const f = laneAtLat(l, s, lat);
  const h = laneAtLat(l, s - TRUCK_HITCH, lat);
  const a = laneAtLat(l, s - TRUCK_HITCH - TRAILER_AXLE, lat);
  const yaw = (p: [number, number], q: [number, number]) => Math.atan2(-(p[1] - q[1]), p[0] - q[0]);
  const ty = yaw(h, a);
  // Rear end: a bit past the trailer axles, along the trailer.
  const rear: [number, number] = [a[0] - Math.cos(ty) * 0.1, a[1] + Math.sin(ty) * 0.1];
  return { x: h[0], z: h[1], yaw: yaw(f, h), trailerYaw: ty, front: f, rear };
}

// ---------------------------------------------------------------- sim

export class TransportSim {
  private snap: TransportSnapshot = { lines: [], view: false, traffic: false, draft: null, draftKind: 'truck', focus: null, noRoute: [], stalled: [], fleet: 0 };
  private trucks: Truck[] = [];
  private trains: Train[] = [];
  private nextLine = 1;
  private nextTruck = 1;
  private nextTrain = 1;
  /** Reserved track (see Train.holds) → the train holding it. */
  private railHeld = new Map<string, number>();
  /** The track network of the last tick (see settleTrains). */
  private railSeen: RailNet | null = null;
  private routeCache = new Map<string, Cell[] | null>();
  /** Yard zones claimed this tick by trucks driving to / backing into a bay. */
  private zones: Array<{ st: Station; bay: number; dir: DepotDir; owner: number }> = [];
  /** Depot id → the trucks manoeuvring in its yard. */
  private yard = new Map<number, YardClaim[]>();
  /** Depot id → which truck holds each loading bay (null = free). */
  private bays = new Map<number, Array<number | null>>();
  /** Game seconds since the start (drives the traffic lights). */
  clock = 0;
  /** Trucks waiting at a yard's gate for a bay (this tick). */
  private atGate = new Set<number>();
  /** Where trucks on a lane wait for the yard at its end (see gateHold). */
  private gates = new WeakMap<Lane, { version: number; hold: number }>();
  /** Real time (ms) of the last tick and the usual gap between ticks (drawing in between). */
  private tickAt = 0;
  private tickGap = 50;
  /** Junction cell → the truck that reserved it. */
  private reserved = new Map<number, number>();
  /** 1 = junction cell (cached per map version). */
  private junctions: Uint8Array | null = null;
  private junctionVersion = -1;
  private routeVersion = -1;
  /** The map the trucks' ways were last checked on (see settleTrucks). */
  private roadSeen = -1;
  readonly payments: Payment[] = [];
  /** Per line: this month's / last month's figures. */
  private stats = new Map<number, { month: LineFigures; last: LineFigures | null }>();
  /** Held-up vehicle-seconds per cell (x·n + z) this month (smoothed with the last). */
  private heldCells = new Map<number, number>();
  /** Vehicle-seconds per cell, the same way (how busy it is). */
  private busyCells = new Map<number, number>();
  private mapSize = 0;
  /** The city behind the market (set every tick). */
  private market: MarketSink | null = null;
  private readonly listeners = new Set<Listener>();

  getSnapshot(): TransportSnapshot {
    return this.snap;
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  /** A line's figures: this month so far and the last whole month. */
  lineStats(id: number): { month: LineFigures; last: LineFigures | null } {
    return this.stats.get(id) ?? { month: noFigures(), last: null };
  }

  /**
   * The share of a truck line's driving on dirt roads (0–1): this month so
   * far, else the last month's. Wears the trucks: a higher running cost.
   */
  dirtShare(id: number): number {
    const st = this.stats.get(id);
    const f = st && st.month.dist > 1 ? st.month : st?.last;
    return f && f.dist > 0 ? f.dirt / f.dist : 0;
  }

  /** Where the traffic stands most (cells, held-up seconds), for the network view. */
  hotspots(): Array<{ x: number; z: number; secs: number }> {
    const out: Array<{ x: number; z: number; secs: number }> = [];
    const n = this.mapSize || 1;
    for (const [k, secs] of this.heldCells) if (secs >= HOTSPOT_MIN) out.push({ x: Math.floor(k / n), z: k % n, secs });
    return out.sort((a, b) => b.secs - a.secs).slice(0, 12);
  }

  /**
   * The traffic per cell for the traffic view: `secs` = vehicle-seconds a
   * month spent there, `held` = the share of them standing (0–1).
   */
  trafficCells(): Array<{ x: number; z: number; secs: number; held: number }> {
    const out: Array<{ x: number; z: number; secs: number; held: number }> = [];
    const n = this.mapSize || 1;
    for (const [k, secs] of this.busyCells) if (secs >= 0.4) out.push({ x: Math.floor(k / n), z: k % n, secs, held: Math.min(1, (this.heldCells.get(k) ?? 0) / secs) });
    return out;
  }

  /** What was just delivered (units, to a stop of `to`; the contracts count it). */
  onDeliver: ((item: Item, n: number, to: Station) => void) | null = null;

  /** A month is over: this month's figures become the last. */
  closeMonth(): void {
    for (const st of this.stats.values()) {
      st.last = st.month;
      st.month = noFigures();
    }
    // Jams fade: half carries over.
    for (const cells of [this.heldCells, this.busyCells])
      for (const [k, v] of cells) {
        if (v < 0.5) cells.delete(k);
        else cells.set(k, v / 2);
      }
  }

  private figures(lineId: number): LineFigures {
    let st = this.stats.get(lineId);
    if (!st) this.stats.set(lineId, (st = { month: noFigures(), last: null }));
    return st.month;
  }

  /** Current trucks (mutable runtime objects; read-only for callers). */
  allTrucks(): readonly Truck[] {
    return this.trucks;
  }

  /** Current trains (mutable runtime objects; read-only for callers). */
  allTrains(): readonly Train[] {
    return this.trains;
  }

  setView(on: boolean): void {
    if (this.snap.view === on) return;
    this.set({ view: on, draft: on ? this.snap.draft : null, focus: on ? this.snap.focus : null });
  }

  /** Pick a line out on the network view (null: none). */
  setFocus(id: number | null): void {
    if (this.snap.focus !== id) this.set({ focus: id });
  }

  /** The network view shows the traffic / the lines. */
  setTraffic(on: boolean): void {
    if (this.snap.traffic !== on) this.set({ traffic: on, draft: on ? null : this.snap.draft });
  }

  startDraft(kind: LineKind = 'truck'): void {
    this.set({ draft: [], draftKind: kind, traffic: false, focus: null });
  }

  cancelDraft(): void {
    this.set({ draft: null });
  }

  /** Add a stop to the line being drafted (no immediate repeats). */
  addDraftStop(id: number): void {
    const d = this.snap.draft;
    if (!d || d[d.length - 1] === id) return;
    this.set({ draft: d.concat(id) });
  }

  /**
   * Start over with `lines` (a loaded game, or none for a new one): every
   * vehicle and reservation goes; the lines' vehicles start again from their
   * stops on the next ticks.
   */
  reset(lines: readonly Line[] = []): void {
    this.trucks = [];
    this.trains = [];
    this.railHeld.clear();
    this.routeCache.clear();
    this.routeVersion = -1;
    this.roadSeen = -1;
    this.zones = [];
    this.yard.clear();
    this.bays.clear();
    this.reserved.clear();
    this.junctions = null;
    this.junctionVersion = -1;
    this.payments.length = 0;
    this.stats.clear();
    this.heldCells.clear();
    this.busyCells.clear();
    this.nextLine = lines.reduce((m, l) => Math.max(m, l.id), 0) + 1;
    this.set({ lines: lines.slice(), view: false, draft: null, focus: null, noRoute: [], stalled: [], fleet: this.snap.fleet + 1 });
  }

  /** Turn the draft into a line (with one truck). Returns it, or null. */
  finishDraft(): Line | null {
    const d = this.snap.draft;
    if (!d || d.length < 2) return null;
    const id = this.nextLine++;
    const line: Line = {
      id,
      name: `${id}. járat`,
      color: LINE_COLORS[(id - 1) % LINE_COLORS.length],
      kind: this.snap.draftKind,
      stops: d.slice(),
      vehicles: 1,
      ...(this.snap.draftKind === 'rail' ? { wagons: DEFAULT_WAGONS } : {}),
    };
    this.set({ lines: this.snap.lines.concat(line), draft: null });
    return line;
  }

  removeLine(id: number): void {
    for (const t of this.trucks)
      if (t.lineId === id) {
        this.release(t);
        this.leaveDepot(t);
      }
    this.trucks = this.trucks.filter((t) => t.lineId !== id);
    for (const t of this.trains) if (t.lineId === id) this.releaseTrack(t);
    this.trains = this.trains.filter((t) => t.lineId !== id);
    this.set({ lines: this.snap.lines.filter((l) => l.id !== id), fleet: this.snap.fleet + 1 });
  }

  /** A rail line's train length (trains take it on at their next stop). */
  setWagons(id: number, n: number): void {
    const w = Math.max(MIN_WAGONS, Math.min(MAX_WAGONS, n));
    this.set({ lines: this.snap.lines.map((l) => (l.id === id ? { ...l, wagons: w } : l)) });
  }

  setFullLoad(id: number, on: boolean): void {
    this.set({ lines: this.snap.lines.map((l) => (l.id === id ? { ...l, fullLoad: on } : l)) });
  }

  /** Whether a line's vehicles load `item`. */
  setCarries(id: number, item: Item, on: boolean): void {
    this.set({
      lines: this.snap.lines.map((l) => {
        if (l.id !== id) return l;
        const skip = (l.skip ?? []).filter((i) => i !== item);
        return { ...l, skip: on ? skip : [...skip, item] };
      }),
    });
  }

  /** The stops a line's vehicles found full (each once). */
  fullMarks(lineId: number): FullMark[] {
    const out: FullMark[] = [];
    for (const t of [...this.trucks, ...this.trains])
      if (t.lineId === lineId && t.full && !out.some((m) => m.stop === t.full!.stop && m.item === t.full!.item)) out.push(t.full);
    return out;
  }

  setVehicles(id: number, n: number): void {
    this.set({ lines: this.snap.lines.map((l) => (l.id === id ? { ...l, vehicles: Math.max(0, n) } : l)) });
  }

  /** Road route of each leg of a line (for drawing). */
  linePaths(map: TerrainMap, line: Line): Array<Cell[] | null> {
    const st = (id: number) => map.stations?.find((s) => s.id === id) ?? null;
    return line.stops.map((a, i) => this.route(map, st(a), st(line.stops[(i + 1) % line.stops.length])));
  }

  /**
   * A rail line's way round (from its first stop through all of them and
   * back), as one polyline — or null if a leg has no forward route.
   */
  railLinePath(map: TerrainMap, stops: readonly number[], closed = true): Array<[number, number]> | null {
    const net = netOf(map);
    const st = (id: number) => map.stations?.find((s) => s.id === id) ?? null;
    const first = st(stops[0]);
    if (!first || stops.length < 2) return null;
    const legs = closed ? stops.length : stops.length - 1;
    // Start from any way of standing at the first stop that gets round.
    for (const start of stopTargets(net, first)) {
      const pts: Array<[number, number]> = [];
      let from = start as { edge: number; along: number; fwd: boolean };
      let ok = true;
      for (let i = 0; i < legs && ok; i++) {
        const to = st(stops[(i + 1) % stops.length]);
        const r = to ? railRoute(net, from, stopTargets(net, to)) : null;
        if (!r) {
          ok = false;
          break;
        }
        const p = makePath(net, r.segs);
        for (let k = 0; k < p.xs.length; k++) pts.push([p.xs[k], p.zs[k]]);
        from = r.target;
      }
      if (ok) return pts;
    }
    return null;
  }

  /** Route between two stops (cached per map version). */
  route(map: TerrainMap, a: Station | null, b: Station | null): Cell[] | null {
    if (!a || !b) return null;
    if (this.routeVersion !== map.cellsVersion) {
      this.routeCache.clear();
      this.routeVersion = map.cellsVersion;
    }
    const key = `${a.id}>${b.id}`;
    if (!this.routeCache.has(key)) this.routeCache.set(key, oneWayRoute(map, leaveCells(a), arriveCells(b)));
    return this.routeCache.get(key) ?? null;
  }

  /**
   * Advance the trucks by `dt` game seconds. `earn` is paid for deliveries
   * (amount and where, for the floating "+$").
   */
  tick(dt: number, map: TerrainMap, prod: ProductionSim, earn: Earn, market?: MarketSink): void {
    this.market = market ?? null;
    for (let i = this.payments.length - 1; i >= 0; i--) {
      this.payments[i].age += dt;
      if (this.payments[i].age > 3) this.payments.splice(i, 1);
    }
    // Remember where everyone was: the renderer moves them smoothly from
    // there to the new place until the next tick.
    const now = globalThis.performance?.now() ?? Date.now();
    if (this.tickAt) this.tickGap += (Math.min(200, Math.max(10, now - this.tickAt)) - this.tickGap) * 0.2;
    this.tickAt = now;
    for (const t of this.trucks) {
      t.prevS = t.s;
      t.prevLane = t.lane;
      t.prevLat = t.lat;
    }
    for (const t of this.trains) {
      t.prevS = t.s;
      t.prevPath = t.path;
    }
    if (dt <= 0) return;
    this.clock += dt;
    this.syncFleet();
    this.mapSize = map.size;
    const blockedBefore = new Map<object, number>();
    for (const t of this.trucks) blockedBefore.set(t, t.blocked);
    for (const t of this.trains) blockedBefore.set(t, t.blocked);
    const byId = new Map((map.stations ?? []).map((s) => [s.id, s]));
    const noRoute = new Set<number>();
    // Everyone's position at the start of the tick (for the traffic rules).
    const poses = new PoseGrid(this.trucks);
    for (const t of this.trucks) {
      const p = this.pose(t);
      if (p) poses.set(t.id, p);
      t.pass = Math.max(0, t.pass - dt);
    }
    this.settleTrucks(byId, map);
    for (const t of this.trucks) this.checkMark(t, byId, prod);
    this.zones = [];
    this.atGate.clear();
    for (const t of this.trucks) {
      const v = t.depot;
      if (!v || (v.phase !== 'in' && v.phase !== 'back')) continue;
      const line = this.snap.lines.find((l) => l.id === t.lineId);
      const st = line ? byId.get(line.stops[t.target]) : undefined;
      if (st) this.zones.push({ st: backInLot(st) ?? st, bay: v.bay, dir: v.dir, owner: t.id });
    }
    for (const t of this.trucks) {
      const line = this.snap.lines.find((l) => l.id === t.lineId);
      if (!line) continue;
      const here = byId.get(line.stops[t.target]);
      if (!here || (stopKind(here) !== 'truck' && !isDepot(here) && !isOilLot(here))) {
        // Its stop is gone: off the road (it would stand in everyone's way).
        if (t.depot) this.leaveDepot(t);
        if (t.lane) this.setPath(t, null, map);
        t.state = 'noroute';
        noRoute.add(line.id);
        continue;
      }
      if (t.state === 'depot') {
        this.tickDepot(t, dt, line, here, byId, map, prod, earn, poses);
        continue;
      }
      if (t.state === 'stop') {
        t.timer -= dt;
        if (t.timer > 0) continue;
        // Full load — unless a truck queued behind it has been waiting on it a while:
        // then it goes with what it has (else e.g. the truck bringing the factory's
        // planks could never get to the stop, and the goods truck would wait forever).
        const blocking = this.trucks.some((q) => q !== t && q.waitFor === t.id && q.blocked > FULL_LOAD_YIELD);
        if (!blocking && this.waitForLoad(t, TRUCK_CAPACITY, line, here, byId, map, prod, earn)) {
          t.timer = 1; // waiting to fill up
          continue;
        }
        const next = (t.target + 1) % line.stops.length;
        // Pulling out (or out of the depot) gives way to the traffic.
        const r = this.route(map, here, byId.get(line.stops[next]) ?? null);
        const lane = r && r.length ? this.laneOf(r, map) : null;
        // It pulls out from where it stands (no jump back onto the queue).
        const s0 = lane ? startS(lane, poses.get(t.id)) : 0;
        if (lane && this.startBlocked(t, lane, s0, poses)) {
          t.timer = 0.3;
          t.blocked += 0.3;
          continue;
        }
        t.blocked = 0;
        t.waitFor = null;
        t.v = 0;
        this.serveStop(t, TRUCK_CAPACITY, line, here, byId, map, prod, earn);
        // Head for the next stop.
        this.setPath(t, r, map);
        if (t.lane) t.s = s0;
        t.target = next;
        t.state = t.path ? 'drive' : 'noroute';
        t.timer = 2;
        this.updatePose(t, poses);
      } else if (t.state === 'noroute') {
        noRoute.add(line.id);
        t.timer -= dt;
        if (t.timer > 0) continue;
        const prevStop = byId.get(line.stops[(t.target - 1 + line.stops.length) % line.stops.length]) ?? null;
        const r = this.route(map, prevStop, here);
        const lane = r?.length ? this.laneOf(r, map) : null;
        t.timer = 2;
        if (!lane || this.startBlocked(t, lane, 0, poses)) continue;
        this.setPath(t, r, map);
        t.state = 'drive';
        this.updatePose(t, poses); // (the next one sees it there)
      } else if (t.lane) {
        if (t.cut !== undefined && t.s >= t.cut - 0.03) {
          // The road ahead was pulled up: wait at its end for a new one; then
          // start over from the last stop.
          t.v = 0;
          t.waitFor = null;
          t.lost = (t.lost ?? 0) + dt;
          noRoute.add(line.id);
          if (t.lost > LOST_TIME) {
            this.setPath(t, null, map);
            t.state = 'noroute';
            t.timer = 0;
          }
          continue;
        }
        // Coming to a depot with no bay it can reach now: wait at its stop
        // line, out on the road — not in the yard. At the line it claims a
        // bay and its way in.
        const yardStop = isDepot(here) || isOilLot(here) || hasYard(here);
        const gate = yardStop && !t.depot ? t.lane.length - this.gateHold(t, map) : Infinity;
        // (One halted a hair before the line is at it, too: with somebody right
        // ahead it doesn't creep on, and would stand there for ever unseen.)
        if (t.s >= gate || (t.v < 1e-6 && t.s >= gate - 0.03)) {
          const bay = this.pickBay(here, t);
          if (bay < 0) {
            // (It may have reserved the junction ahead when there still was a
            // bay: free it, or the one who got the bay can never drive in.)
            if (t.holds.length && t.s < t.holdUntil - JUNCTION_TAIL) this.release(t);
            t.blocked += dt;
            t.v = 0;
            t.waitFor = this.yardList(here.id)[0]?.truck ?? null;
            this.atGate.add(t.id);
            continue;
          }
          this.bayList(here.id)[bay] = t.id;
          this.yardList(here.id).push({ truck: t.id, kind: 'in', bay });
          t.depot = { phase: 'wait', dir: driveDir(here), bay, bayLane: null, sP: 0, sDock: 0, oil: isOilLot(here) };
        }
        const xing = this.crossingAhead(t, map, 0.9);
        if (xing >= 0) {
          // A level crossing closed for a train: halt before it.
          t.blocked += dt;
          const room = this.heldUp(t, poses) ? 0 : xing;
          t.waitFor = null;
          if (room > 0.03) {
            t.v = Math.min(t.v, Math.sqrt(2 * DECEL * 1.6 * room));
            t.s += Math.min(t.v * dt, room);
            this.updatePose(t, poses);
          } else t.v = 0;
          continue;
        }
        const ring = this.ringWait(t, 0.9);
        if (ring >= 0) {
          // Someone on the large roundabout goes first: halt at its edge.
          t.blocked += dt;
          const w = t.waitFor;
          const room = this.heldUp(t, poses) ? 0 : ring;
          t.waitFor = w;
          if (room > 0.03) {
            t.v = Math.min(t.v, Math.sqrt(2 * DECEL * 1.6 * room));
            t.s += Math.min(t.v * dt, room);
            this.updatePose(t, poses);
          } else t.v = 0;
          continue;
        }
        if (this.junctionWait(t, map, poses)) {
          // Not to enter yet: brake to a halt at the line (still clear of
          // the truck ahead), not on the spot.
          const w = t.waitFor;
          const room = this.heldUp(t, poses) ? 0 : this.toJunctionLine(t, map);
          t.waitFor = w;
          t.blocked += dt;
          if (room > 0.03) {
            t.v = Math.min(t.v, Math.sqrt(2 * DECEL * 1.6 * room));
            t.s += Math.min(t.v * dt, room);
            this.updatePose(t, poses);
          } else t.v = 0;
          continue;
        }
        if (this.heldUp(t, poses)) {
          t.blocked += dt;
          t.v = 0;
          continue;
        }
        t.blocked = 0;
        t.waitFor = null;
        const stopAt = Math.min(t.lane.length, t.cut ?? Infinity, gate < Infinity && this.pickBay(here, t) < 0 ? gate : Infinity);
        this.steerLane(t, map, poses, dt);
        let cap = Math.min(brakeCap(t.lane, t.s, TRUCK_SPEED, stopAt), this.trafficCap(t, map, poses));
        if (stopAt - t.s > 0.02) cap = Math.max(cap, CREEP);
        cap = Math.min(cap, this.mergeCap(t, poses, dt));
        t.v = Math.min(t.v + ACCEL * dt, cap);
        t.s = Math.min(t.s + t.v * dt, t.lane.length);
        this.updatePose(t, poses);
        if (t.s >= t.lane.length) {
          t.s = t.lane.length;
          this.release(t); // parked at the stop: the junction is free again
          t.v = 0;
          if (yardStop) {
            // In at the entrance (the drive is one-way).
            t.state = 'depot';
            t.depot ??= { phase: 'wait', dir: driveDir(here), bay: -1, bayLane: null, sP: 0, sDock: 0, oil: isOilLot(here) };
          } else {
            t.state = 'stop';
            t.timer = STOP_TIME;
          }
        }
      }
    }
    this.breakDeadlocks();
    const stalled = new Set<number>();
    this.tickTrains(dt, map, byId, prod, earn, noRoute, stalled, poses);
    const nr = [...noRoute].sort((a, b) => a - b);
    if (nr.join() !== this.snap.noRoute.join()) this.set({ noRoute: nr });
    const sl = [...stalled].sort((a, b) => a - b);
    if (sl.join() !== this.snap.stalled.join()) this.set({ stalled: sl });
    // Line figures: time on the line / held up, and where (the jams).
    const n = map.size;
    const dirtMap = map.dirt?.size ? map : null;
    const note = (t: Truck | Train, cap: number, at: readonly [number, number] | null) => {
      const f = this.figures(t.lineId);
      const held = t.blocked > (blockedBefore.get(t) ?? 0);
      f.time += dt;
      if (held) f.held += dt;
      if (t.v > 0) {
        const ds = t.v * dt;
        t.filling = false;
        f.dist += ds;
        let load = 0;
        for (const v of Object.values(t.cargo)) load += v ?? 0;
        if (load > 0) {
          f.loadedDist += ds;
          f.loadW += ds * Math.min(1, load / cap);
        }
        if (at && dirtMap && isDirt(dirtMap, ...roadCell(dirtMap, at[0], at[1]))) f.dirt += ds;
      } else if (t.filling && !held) f.wait += dt;
      if (at) {
        const k = Math.round(at[0]) * n + Math.round(at[1]);
        if (held) this.heldCells.set(k, (this.heldCells.get(k) ?? 0) + dt);
        // (Standing at a stop, in a yard's bay is its job, not traffic.)
        if (held || t.v > 0) this.busyCells.set(k, (this.busyCells.get(k) ?? 0) + dt);
      }
    };
    for (const t of this.trucks) {
      const p = poses.get(t.id) ?? this.pose(t);
      note(t, TRUCK_CAPACITY, p ? [p.x, p.z] : null);
    }
    for (const t of this.trains) note(t, t.wagons * WAGON_CAPACITY, t.path ? laneAt(t.path, Math.min(t.s, t.path.length)) : null);
  }

  /** Note that `t` waits for `o`; returns true (= wait). */
  private waitOn(t: Truck, o: Truck): boolean {
    t.waitFor = o.id;
    return true;
  }

  /**
   * Deadlock breaker: follow who-waits-for-whom from every truck that has
   * waited a while; a chain that comes back to itself is a circle (a queue
   * just ends at someone moving). They take turns getting a pass.
   */
  private breakDeadlocks(): void {
    const byId = new Map(this.trucks.map((t) => [t.id, t]));
    for (const t of this.trucks) {
      if (t.waitFor === null || t.blocked < DEADLOCK_CHECK || t.pass > 0) continue;
      const circle: Truck[] = [t];
      let cur = byId.get(t.waitFor);
      while (cur && cur !== t && circle.length < 64 && cur.waitFor !== null && !circle.includes(cur)) {
        circle.push(cur);
        cur = byId.get(cur.waitFor);
      }
      if (cur !== t) continue;
      // The one who got it longest ago (always the same one may not help). Only
      // the traffic can be passed by: not one waiting for a free bay / door.
      const able = circle.filter((c) => c.state === 'drive' ? !this.atGate.has(c.id) : c.depot?.phase === 'out' || c.depot?.phase === 'in');
      if (!able.length) continue;
      const first = able.reduce((a, b) => ((b.passed ?? 0) - (a.passed ?? 0) || b.id - a.id) < 0 ? b : a, able[0]);
      first.pass = DEADLOCK_PASS;
      first.passed = this.clock;
    }
  }

  private release(t: Truck): void {
    for (const c of t.holds) if (this.reserved.get(c) === t.id) this.reserved.delete(c);
    t.holds = [];
  }

  private junctionMap(map: TerrainMap): Uint8Array {
    if (this.junctions && this.junctionVersion === map.cellsVersion) return this.junctions;
    const n = map.size;
    const road = (x: number, z: number) => x >= 0 && z >= 0 && x < n && z < n && map.cells[x][z] === CellType.Road;
    const j = new Uint8Array(n * n);
    for (let x = 0; x < n; x++)
      for (let z = 0; z < n; z++) {
        if (!road(x, z) || hwAt(map, x, z) >= 0) continue;
        let k = 0;
        for (let d = 0; d < 4; d++) if (road(x + DX[d], z + DZ[d]) && roadLinked(map, x, z, x + DX[d], z + DZ[d])) k++;
        for (let d = 4; d < 8; d++) if (diagLinked(map, x, z, x + DIR8[d][0], z + DIR8[d][1])) k++;
        if (roadLinkFrom(map, x, z)) k++; // the road over a bridge / through a tunnel
        if (k >= 3) j[x * n + z] = 1;
      }
    this.junctions = j;
    this.junctionVersion = map.cellsVersion;
    return j;
  }

  /**
   * Junction rule: before entering a junction, wait until it is free and
   * the road past it has room for the whole truck; then reserve it until
   * the trailer is out. True = wait.
   */
  private junctionWait(t: Truck, map: TerrainMap, poses: PoseGrid<Truck>): boolean {
    const lane = t.lane;
    if (!lane) return false;
    if (t.holds.length) {
      if (t.s < t.holdUntil) return false; // crossing: carry on
      this.release(t);
    }
    if (t.pass > 0) return false;
    if (this.mergeWait(t, map, poses)) return true;
    const n = map.size;
    const jm = this.junctionMap(map);
    const cellAt = (d: number) => {
      const [x, z] = laneAt(lane, d);
      if (inBoxes(lane.deck, x, z)) return -1; // up on a bridge: no junction below counts
      const [cx, cz] = junctionCell(map, x, z);
      return cx >= 0 && cz >= 0 && cx < n && cz < n ? cx * n + cz : -1;
    };
    const isJ = (c: number) => c >= 0 && jm[c] === 1;
    // Already in a junction (e.g. started in one): just drive on.
    if (isJ(cellAt(t.s))) return false;
    // The next junction close ahead.
    let sIn = -1;
    for (let d = t.s + 0.1; d <= Math.min(lane.length, t.s + 0.6); d += 0.1)
      if (isJ(cellAt(d))) {
        sIn = d;
        break;
      }
    if (sIn < 0) return false;
    // Its run of junction cells along the lane.
    const run = new Set<number>();
    let sOut = sIn;
    for (let d = sIn; d <= lane.length; d += 0.1) {
      const c = cellAt(d);
      if (!isJ(c)) break;
      run.add(c);
      sOut = d;
    }
    const ctl = this.controlWait(t, map, sIn, run, cellAt, poses);
    if (ctl === 'wait') return true;
    if (ctl === 'approach') return false; // up to the line, no reservation yet
    for (const c of run) {
      const h = this.reserved.get(c);
      if (h !== undefined && h !== t.id) {
        const holder = this.trucks.find((q) => q.id === h);
        if (holder && holder.holds.includes(c)) return this.waitOn(t, holder);
        this.reserved.delete(c); // stale
      }
    }
    // A large roundabout right behind it: not to stand in the junction waiting for that.
    if (this.ringWait(t, sOut - t.s + 1.2) >= 0) return true;
    // Room past the junction for the whole truck (or up to the stop).
    const end = Math.min(lane.length, sOut + TRUCK_HITCH + TRAILER_AXLE + 0.4);
    // Behind one standing (or crawling in a queue) there it has to stop with its trailer out of the junction too.
    const endStill = Math.min(lane.length, sOut + TRUCK_HITCH + TRAILER_AXLE + 0.25 + LOOK_AHEAD);
    const [mx, mz] = laneAt(lane, (sIn + endStill) / 2);
    for (const o of poses.near(mx, mz, (endStill - sIn) / 2 + BODY_GAP + TRUCK_REACH)) {
      const op = o !== t && poses.get(o.id);
      if (!op) continue;
      const body: Array<[number, number]> = [op.front, [op.x, op.z], op.rear, [(op.x + op.rear[0]) / 2, (op.z + op.rear[1]) / 2]];
      for (let d = sIn; d <= (o.v < CRAWL ? endStill : end) + 1e-6; d += 0.1) {
        const [px, pz] = laneAt(lane, d);
        for (const [bx, bz] of body) if (Math.hypot(bx - px, bz - pz) < BODY_GAP && !otherLevel(lane.deck, px, pz, op.boxes, bx, bz)) return this.waitOn(t, o);
      }
    }
    t.holds = [...run];
    for (const c of run) this.reserved.set(c, t.id);
    t.holdUntil = sOut + JUNCTION_TAIL;
    return false;
  }

  /**
   * About to join a large roundabout within `range` cells: how far it is to
   * the line at its edge if it has to wait there for the traffic on the ring
   * (noted as who it waits for), else −1.
   */
  private ringWait(t: Truck, range: number): number {
    if (!t.lane?.rings || t.pass > 0) return -1;
    const r = t.lane.rings.find((q) => q.s0 - RING_LINE >= t.s - 0.02);
    if (!r || r.s0 - RING_LINE - t.s > range) return -1;
    let on = 0, first: Truck | null = null;
    for (const o of this.trucks) {
      if (o === t || o.state !== 'drive' || !o.lane?.rings) continue;
      for (const q of o.lane.rings) {
        if (q.x !== r.x || q.z !== r.z || o.s <= q.s0 - RING_LINE + 0.05 || o.s > q.off + TRUCK_HITCH + TRAILER_AXLE) continue;
        on++;
        first ??= o;
        // Where (on its lane) it passes the place I join — unless it leaves before, or came in just here.
        const sweep = (((q.a0 - r.a0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        if (sweep < 0.01 || sweep > 2 * Math.PI - 0.01) continue;
        const there = q.on + sweep * ROUND_R;
        if (there > q.off + 0.05) continue;
        const gap = there - o.s;
        if (gap < RING_GAP && gap > -RING_PAST) {
          this.waitOn(t, o);
          return Math.max(0, r.s0 - RING_LINE - t.s);
        }
      }
    }
    if (on < RING_MAX || !first) return -1;
    this.waitOn(t, first);
    return Math.max(0, r.s0 - RING_LINE - t.s);
  }

  /**
   * Motorway lanes: stuck behind a slower truck (merging, slowing to leave),
   * a truck pulls out into the left lane if it's clear, and back in when the
   * right lane is clear again — or before the motorway ends / its exit.
   */
  private steerLane(t: Truck, map: TerrainMap, poses: PoseGrid<Truck>, dt: number): void {
    const lane = t.lane!;
    const lat = t.lat ?? 0;
    const onHw = (d: number) => {
      const [x, z] = laneAt(lane, t.s + d);
      if (inBoxes(lane.deck, x, z)) {
        const sp = interiorAt(map, Math.round(x), Math.round(z));
        return !!sp && hwAt(map, sp.a[0], sp.a[1]) >= 0;
      }
      return hwAt(map, ...roadCell(map, x, z)) >= 0;
    };
    // Is it straight there? (In a curve nobody changes lanes.)
    const heading = (d: number) => {
      const [ax, az] = laneAt(lane, t.s + d), [bx, bz] = laneAt(lane, t.s + d + 0.1);
      return Math.atan2(bz - az, bx - ax);
    };
    const straight = (a: number, b: number) => Math.cos(heading(a) - heading(b)) > 0.999 && Math.cos(heading(a) - heading((a + b) / 2)) > 0.999;
    let to = t.latTo ?? 0;
    // The motorway (on its straight lanes) for the next stretch?
    let ahead = true;
    for (let d = 0; d <= OVERTAKE_AHEAD; d += 0.25) if (!onHw(d)) ahead = false;
    // Out in the left lane: how far to where it ends.
    t.mergeIn = undefined;
    if (lat < -0.1)
      for (let d = 0; d <= MERGE_BACK; d += 0.1)
        if (!onHw(d)) {
          t.mergeIn = d;
          break;
        }
    const me = poses.get(t.id) ?? this.pose(t);
    if (!me) return;
    const hx = Math.cos(me.yaw), hz = -Math.sin(me.yaw);
    // Others relative to me: along my heading, and sideways (right +) from my lane's line.
    const rel = (p: readonly [number, number]) => {
      const dx = p[0] - me.front[0], dz = p[1] - me.front[1];
      return [dx * hx + dz * hz, -dx * hz + dz * hx + lat] as const;
    };
    const round = poses.near(me.front[0], me.front[1], 4.5);
    const laneFree = (want: number, back: number, front: number) => {
      for (const o of round) {
        const op = o !== t && poses.get(o.id);
        if (!op || !!op.deck !== !!me.deck) continue;
        for (const p of [op.front, [op.x, op.z] as [number, number], op.rear]) {
          const [along, side] = rel(p);
          if (Math.abs(side - want) < 0.25 && along > -back && along < front) return false;
        }
      }
      return true;
    };
    if (!ahead || !onHw(0)) {
      // Back in, now — but not into one beside it: it waits for a gap (see mergeCap).
      if (to === 0 || !onHw(0) || laneFree(0, 1, 0.5)) to = 0;
    }
    // Which lane it is (heading for): left of the middle between the two = the overtaking lane.
    else if (to > LEFT_LANE / 2 && lat > LEFT_LANE / 2 && straight(-0.5, OVERTAKE_AHEAD)) {
      // A slower truck close ahead in my lane?
      let slow = false;
      for (const o of round) {
        const op = o !== t && poses.get(o.id);
        if (!op || !!op.deck !== !!me.deck) continue;
        const [along, side] = rel(op.rear);
        if (Math.abs(side) < 0.2 && along > 0 && along < 2.2 && o.v < Math.max(t.v, TRUCK_SPEED) - 0.4) slow = true;
      }
      if (slow && laneFree(LEFT_LANE, 3, 2.5)) to = LEFT_LANE;
    } else if (to < LEFT_LANE / 2 && straight(-1, 2) && laneFree(0, 1.6, 2.2)) to = 0;
    t.latTo = to;
    const step = LANE_CHANGE * dt * Math.min(1, t.v / 0.8); // (not sideways on the spot)
    t.lat = Math.abs(to - lat) <= step ? to : lat + Math.sign(to - lat) * step;
  }

  /**
   * Where the left lane ends for somebody (`mergeIn`): it slows to a halt
   * there until there is a gap, and those behind it in the right lane let it in.
   */
  private mergeCap(t: Truck, poses: PoseGrid<Truck>, dt: number): number {
    if (t.mergeIn !== undefined) return t.latTo === 0 ? Infinity : Math.sqrt(2 * DECEL * Math.max(0, t.mergeIn - MERGE_STOP));
    const me = poses.get(t.id);
    if (!me || !t.lane?.fast || (t.lat ?? 0) < -0.1) return Infinity;
    const hx = Math.cos(me.yaw), hz = -Math.sin(me.yaw);
    let cap = Infinity;
    for (const o of poses.near(me.front[0], me.front[1], MERGE_BACK)) {
      const op = o !== t && o.mergeIn !== undefined && poses.get(o.id);
      if (!op || !!op.deck !== !!me.deck || Math.cos(op.yaw - me.yaw) < 0.9) continue;
      const rel = (p: readonly [number, number]) => [(p[0] - me.front[0]) * hx + (p[1] - me.front[1]) * hz, (p[1] - me.front[1]) * hx - (p[0] - me.front[0]) * hz];
      const side = rel(op.front)[1], tail = rel(op.rear)[0];
      // (Only one I can still stop behind: beside it I drive on, and it comes in after me.)
      if (tail < 0.25 || side > 0.05 || side < LEFT_LANE - 0.15) continue;
      cap = Math.min(cap, Math.sqrt(2 * DECEL * Math.max(0, tail - LOOK_AHEAD)));
    }
    return Math.max(cap, t.v - DECEL * 1.6 * dt);
  }

  /**
   * On a ramp, about to merge onto the motorway: give way to the traffic on
   * it (a truck on the carriageway close behind the merge point / in it).
   * True = wait.
   */
  private mergeWait(t: Truck, map: TerrainMap, poses: PoseGrid<Truck>): boolean {
    const lane = t.lane;
    if (!lane || !map.highway?.size) return false;
    const cell = (s: number) => {
      const [x, z] = laneAt(lane, s);
      return roadCell(map, x, z);
    };
    const [cx, cz] = cell(t.s);
    if (hwAt(map, cx, cz) >= 0) return false;
    let next: readonly [number, number] | null = null;
    for (let d = t.s + 0.1; d <= Math.min(lane.length, t.s + 0.8); d += 0.1) {
      const c = cell(d);
      if (c[0] !== cx || c[1] !== cz) {
        next = c;
        break;
      }
    }
    if (!next) return false;
    const h = hwAt(map, next[0], next[1]);
    if (h < 0 || h > 3 || (!isRamp(map, cx, cz) && !diagLinked(map, cx, cz, next[0], next[1]))) return false;
    const [vx, vz] = HW_VEC[h];
    for (const o of poses.near(next[0], next[1], MERGE_GAP + 0.6 + TRUCK_REACH)) {
      const op = o !== t && poses.get(o.id);
      if (!op) continue;
      for (const [px, pz] of [[op.x, op.z], op.front, op.rear] as Array<[number, number]>) {
        const rx = px - next[0], rz = pz - next[1];
        const along = rx * vx + rz * vz, lat = Math.abs(rx * vz - rz * vx);
        if (lat < 0.6 && along > -MERGE_GAP && along < 0.9) return this.waitOn(t, o);
      }
    }
    return false;
  }

  /**
   * Lights and signs before junction `run` (entered at lane distance sIn):
   * 'wait' at the line, 'approach' = drive on up to the line (must not enter
   * yet), 'go' = may enter (if the junction rules let it).
   */
  private controlWait(
    t: Truck,
    map: TerrainMap,
    sIn: number,
    run: Set<number>,
    cellAt: (d: number) => number,
    poses: PoseGrid<Truck>,
  ): 'go' | 'wait' | 'approach' {
    const n = map.size;
    const jIn = cellAt(sIn);
    const arm = cellAt(Math.max(0, sIn - 0.35));
    if (jIn < 0 || arm < 0 || arm === jIn) return 'go';
    const jx = Math.floor(jIn / n), jz = jIn % n;
    const ax = Math.floor(arm / n), az = arm % n;
    const atLine = sIn - t.s <= STOP_LINE;
    const hold = (): 'wait' => {
      t.waitFor = null;
      return 'wait';
    };
    // Traffic lights: red / amber → wait at the line.
    if (activeControl(map, jx, jz) === 'light' && lightState(this.clock, lightAxis(jx - ax, jz - az)) !== 'green') {
      return atLine ? hold() : 'approach';
    }
    const sign = activeControl(map, ax, az);
    if (sign !== 'stop' && sign !== 'yield') return 'go';
    // Give way: with nobody coming it drives on without stopping.
    if (!atLine) return sign === 'yield' && !this.comingOn(t, map, run, poses) ? 'go' : 'approach'; // (else up to the line first)
    // STOP: a full halt at the line, once per junction.
    if (sign === 'stop' && t.stopDone !== jIn) {
      if (t.blocked < STOP_HOLD) return hold();
      t.stopDone = jIn;
    }
    const first = this.comingOn(t, map, run, poses);
    if (!first) return 'go';
    this.waitOn(t, first);
    return 'wait';
  }

  /** At a sign before junction `run`: a truck about to enter it from an arm WITHOUT a sign (it goes first), or null. */
  private comingOn(t: Truck, map: TerrainMap, run: ReadonlySet<number>, poses: PoseGrid<Truck>): Truck | null {
    const n = map.size, [c0] = run;
    for (const o of poses.near(Math.floor(c0 / n), c0 % n, YIELD_LOOK + run.size + TRUCK_REACH)) {
      if (o === t || o.state !== 'drive' || !o.lane) continue;
      const ol = o.lane;
      const oc = (d: number) => {
        const [x, z] = laneAt(ol, d);
        if (inBoxes(ol.deck, x, z)) return -1;
        const [cx, cz] = junctionCell(map, x, z);
        return cx >= 0 && cz >= 0 && cx < n && cz < n ? cx * n + cz : -1;
      };
      if (run.has(oc(o.s))) continue; // already in it: the reservation handles it
      for (let d = o.s + 0.1; d <= Math.min(ol.length, o.s + YIELD_LOOK); d += 0.1) {
        if (!run.has(oc(d))) continue;
        const oa = oc(Math.max(0, d - 0.35));
        const k = oa >= 0 ? activeControl(map, Math.floor(oa / n), oa % n) : null;
        if (k !== 'stop' && k !== 'yield') return o;
        break;
      }
    }
    return null;
  }

  /**
   * Speed cap for what's ahead on the road: brake to stay LOOK_AHEAD behind
   * a truck ahead, and for a junction — to a stop at its line when it looks
   * like a wait there (taken, red light, a STOP sign, someone coming at a yield sign), else to JUNCTION_SPEED.
   */
  private trafficCap(t: Truck, map: TerrainMap, poses: PoseGrid<Truck>): number {
    const lane = t.lane;
    const me = poses.get(t.id);
    const top = TRUCK_SPEED * (lane?.fast ?? 1);
    if (!lane || !me || t.pass > 0) return top;
    const range = (top * top) / (2 * DECEL) + LOOK_AHEAD;
    let cap = top;
    // The nearest truck body on the lane ahead.
    const near: Array<[number, number, Lane['deck']]> = [];
    for (const o of poses.near(me.x, me.z, range + 1.5)) {
      const op = o !== t && poses.get(o.id);
      if (!op || Math.hypot(op.x - me.x, op.z - me.z) > range + 1.5) continue;
      if (Math.hypot(op.x - me.x, op.z - me.z) < 0.1) continue; // same spot (see heldUp)
      const dk = op.boxes;
      near.push([op.front[0], op.front[1], dk], [op.x, op.z, dk], [op.rear[0], op.rear[1], dk], [(op.x + op.rear[0]) / 2, (op.z + op.rear[1]) / 2, dk]);
    }
    if (near.length)
      for (let d = 0.12; d <= range; d += 0.1) {
        if (t.s + d > lane.length + 0.05) break;
        const [px, pz] = laneAtLat(lane, t.s + d, t.lat ?? 0);
        if (near.some(([bx, bz, dk]) => Math.hypot(bx - px, bz - pz) < BODY_GAP && !otherLevel(lane.deck, px, pz, dk, bx, bz))) {
          cap = Math.sqrt(2 * DECEL * Math.max(0, d - LOOK_AHEAD));
          break;
        }
      }
    // A level crossing closed ahead.
    const xing = this.crossingAhead(t, map, range);
    if (xing >= 0) cap = Math.min(cap, Math.sqrt(2 * DECEL * xing));
    // A large roundabout ahead, with traffic on it.
    if (lane.rings) {
      const w = t.waitFor, ring = this.ringWait(t, range);
      t.waitFor = w;
      if (ring >= 0) cap = Math.min(cap, Math.sqrt(2 * DECEL * ring));
    }
    // The next junction ahead (one this truck hasn't reserved yet).
    if (!t.holds.length) {
      const n = map.size;
      const jm = this.junctionMap(map);
      const cellAt = (d: number) => {
        const [x, z] = laneAt(lane, d);
        if (inBoxes(lane.deck, x, z)) return -1;
        const [cx, cz] = junctionCell(map, x, z);
        return cx >= 0 && cz >= 0 && cx < n && cz < n ? cx * n + cz : -1;
      };
      const runFrom = (d: number) => {
        const run = new Set<number>();
        for (let e = t.s + d; e <= lane.length; e += 0.1) {
          const c = cellAt(e);
          if (c < 0 || jm[c] !== 1) break;
          run.add(c);
        }
        return run;
      };
      const here = cellAt(t.s);
      if (here < 0 || jm[here] !== 1)
        for (let d = 0.1; d <= range && t.s + d <= lane.length; d += 0.1) {
          const c = cellAt(t.s + d);
          if (c < 0 || jm[c] !== 1) continue;
          const arm = cellAt(Math.max(0, t.s + d - 0.35));
          const jx = Math.floor(c / n), jz = c % n;
          const ax = Math.floor(arm / n), az = arm % n;
          const h = this.reserved.get(c);
          const sign = arm >= 0 ? activeControl(map, ax, az) : null;
          const wait =
            (h !== undefined && h !== t.id) ||
            sign === 'stop' ||
            (sign === 'yield' && !!this.comingOn(t, map, runFrom(d), poses)) ||
            (activeControl(map, jx, jz) === 'light' && lightState(this.clock, lightAxis(jx - ax, jz - az)) !== 'green');
          const toLine = Math.max(0, d - STOP_LINE - 0.05);
          cap = Math.min(cap, Math.sqrt((wait ? 0 : JUNCTION_SPEED ** 2) + 2 * DECEL * toLine));
          break;
        }
    }
    return cap;
  }

  /** Lane distance from `t` to the stop line of the junction just ahead (0: none / at it). */
  private toJunctionLine(t: Truck, map: TerrainMap): number {
    const lane = t.lane;
    if (!lane) return 0;
    const n = map.size;
    const jm = this.junctionMap(map);
    for (let d = 0.05; d <= 0.8 && t.s + d <= lane.length; d += 0.05) {
      const [x, z] = laneAt(lane, t.s + d);
      if (inBoxes(lane.deck, x, z)) continue;
      const [cx, cz] = junctionCell(map, x, z);
      if (cx >= 0 && cz >= 0 && cx < n && cz < n && jm[cx * n + cz] === 1) return Math.max(0, d - STOP_LINE);
    }
    return 0;
  }

  /** Later trucks in the same tick see where this one went. */
  private updatePose(t: Truck, poses: PoseGrid<Truck>): void {
    const p = this.pose(t);
    if (p) poses.set(t.id, p);
    else poses.delete(t.id);
  }

  /** The lane along a route (round any roundabouts on it). */
  private laneOf(path: Cell[], map: TerrainMap): Lane {
    const net = map.roadDiag?.size || map.highway?.size ? mapNet(map) : null;
    const lane = buildLane(path, (x, z) => activeControl(map, x, z) === 'roundabout', net ? (x, z) => (hwAt(map, x, z) >= 0 ? hwReach(map.highway!, map.size, x * map.size + z) || SLIP_REACH : bendReach(net, x, z)) : undefined, map.rounds?.length ? (x, z) => roundArm(map, x, z) : undefined, map.highway?.size ? (x, z) => map.highway!.has(x * map.size + z) && hwReach(map.highway!, map.size, x * map.size + z) > 0 : undefined);
    if (map.dirt?.size || map.highway?.size) {
      const zones = speedZones(lane, map);
      if (zones.length) {
        lane.zones = zones;
        lane.fast = Math.max(1, ...zones.map((z) => z[2]));
      }
    }
    return lane;
  }

  /**
   * The roads changed: trucks whose way was cut take another one from where
   * they are; with none they drive up to the gap and wait there (`cut`).
   */
  private settleTrucks(byId: Map<number, Station>, map: TerrainMap): void {
    if (this.roadSeen === map.cellsVersion) return;
    const first = this.roadSeen < 0;
    this.roadSeen = map.cellsVersion;
    if (first) return;
    for (const t of this.trucks) {
      if (t.state !== 'drive' || !t.path || !t.lane) continue;
      const path = t.path;
      const [fx, fz] = laneAt(t.lane, t.s);
      // The cell of its way it is at (on a bridge: the abutment behind).
      let k = 0, bd = Infinity;
      for (let i = 0; i + 1 < path.length; i++) {
        const [ax, az] = path[i], dx = path[i + 1][0] - ax, dz = path[i + 1][1] - az;
        const f = Math.min(1, Math.max(0, ((fx - ax) * dx + (fz - az) * dz) / (dx * dx + dz * dz)));
        const d = Math.hypot(ax + dx * f - fx, az + dz * f - fz);
        if (d < bd - 1e-6) {
          bd = d;
          k = f > 0.5 && Math.hypot(dx, dz) < 1.5 ? i + 1 : i;
        }
      }
      const at = brokenStep(map, path, k);
      if (at < 0) {
        t.cut = t.lost = undefined;
        continue;
      }
      // Another way on from here (not turning round on the spot).
      const line = this.snap.lines.find((l) => l.id === t.lineId);
      const to = line && byId.get(line.stops[t.target]);
      const p = at > k ? k + 1 : k;
      const r = to && map.cells[path[p][0]][path[p][1]] === CellType.Road ? oneWayRoute(map, [path[p]], arriveCells(to)) : null;
      const back = path[p - 1];
      if (r && r.length > 1 && !(back && r[1][0] === back[0] && r[1][1] === back[1])) {
        const np = [...path.slice(Math.max(0, p - 4), p), ...r];
        const lane = this.laneOf(np, map);
        const s = nearestS(lane, [fx, fz], 8);
        const [x, z] = laneAt(lane, s);
        if (Math.hypot(x - fx, z - fz) < 0.3) {
          const { v, lat, latTo, prevLat } = t;
          this.setPath(t, np, map);
          Object.assign(t, { s, v, lat, latTo, prevLat });
          continue;
        }
      }
      let cut = t.s, cd = Infinity;
      for (let s = t.s; s <= t.lane.length; s += 0.1) {
        const [x, z] = laneAt(t.lane, s);
        const d = Math.hypot(x - path[at][0], z - path[at][1]);
        if (d < cd - 1e-6) {
          cd = d;
          cut = s;
        }
      }
      t.cut = map.cells[path[k][0]][path[k][1]] === CellType.Road ? cut : t.s;
    }
  }

  private setPath(t: Truck, path: Cell[] | null, map: TerrainMap): void {
    this.release(t);
    t.path = path;
    t.lane = path && path.length ? this.laneOf(path, map) : null;
    t.lat = t.latTo = t.prevLat = 0;
    t.mergeIn = undefined;
    t.cut = t.lost = undefined;
    t.stopDone = -1;
    t.s = 0;
    t.blocked = 0;
  }

  /**
   * Must truck `t` wait? True if another truck's body is on its lane just
   * ahead. When two trucks block each other (a crossing), the one that has
   * the other on its right gives way (jobbkéz-szabály); ties by id. After
   * GRIDLOCK seconds a truck drives through anyway.
   */
  private heldUp(t: Truck, poses: PoseGrid<Truck>): boolean {
    if (!t.lane || t.pass > 0) return false;
    const me = poses.get(t.id);
    if (!me) return false;
    // Keep out of a depot yard zone where another truck is backing into a bay.
    if (this.zones.length) {
      const lane = t.lane;
      // (Through traffic only: the yard's own trucks share it by their claims, see yardFits.)
      const [fx, fz] = laneAt(lane, t.s);
      for (const zn of this.zones) {
        if (t.depot || zn.owner === t.id) continue;
        if (inBayZone(zn.st, zn.bay, zn.dir, fx, fz)) continue; // already in: drive on out
        for (let d = 0; d <= LOOK_AHEAD + 1e-6; d += 0.11) {
          const [px, pz] = laneAt(lane, t.s + d);
          if (inBayZone(zn.st, zn.bay, zn.dir, px, pz)) {
            const o = this.trucks.find((q) => q.id === zn.owner);
            return o ? this.waitOn(t, o) : true;
          }
        }
      }
    }
    for (const o of poses.near(me.x, me.z, LOOK_AHEAD + BODY_GAP + 2 * TRUCK_REACH)) {
      if (o === t) continue;
      const op = poses.get(o.id);
      if (!op) continue;
      // On the very same spot (trucks starting at one stop): a parked one is
      // ignored; of two leaving together the lower id goes first.
      if (Math.hypot(op.x - me.x, op.z - me.z) < 0.1) {
        if (o.state === 'drive' && t.id > o.id) return this.waitOn(t, o);
        continue;
      }
      if (!this.inWay(t, op)) continue;
      // Mutual block (crossing): the right-hand rule decides.
      if (o.state === 'drive' && this.inWay(o, me)) {
        const [hx, hz] = [Math.cos(me.yaw), -Math.sin(me.yaw)];
        const onRight = (op.x - me.x) * -hz + (op.z - me.z) * hx > 0;
        const meOnItsRight = (me.x - op.x) * Math.sin(op.yaw) + (me.z - op.z) * Math.cos(op.yaw) > 0;
        if (onRight === meOnItsRight ? t.id > o.id : onRight) return this.waitOn(t, o);
        continue;
      }
      return this.waitOn(t, o);
    }
    return false;
  }

  /**
   * Would a truck starting on `lane` at `s0` touch another one? It checks
   * its whole length and, pulling out of a stop, a bit more behind (traffic
   * coming up) — but not trucks waiting for it (the queue behind it: that
   * would lock both).
   */
  private startBlocked(t: Truck, lane: Lane, s0: number, poses: PoseGrid<Truck>): boolean {
    if (t.pass > 0) return false;
    const fresh = !t.path;
    const me = poses.get(t.id);
    const behind = TRUCK_HITCH + TRAILER_AXLE + (fresh ? 0.2 : 0.6);
    const [x0, z0] = laneAt(lane, s0);
    for (const o of poses.near(x0, z0, behind + BODY_GAP + 0.05 + TRUCK_REACH)) {
      const op = o !== t && poses.get(o.id);
      if (!op) continue;
      // Someone waiting for US to leave: leaving is what frees them.
      if (me && o.state === 'drive' && this.inWay(o, me)) continue;
      const body: Array<[number, number]> = [op.front, [op.x, op.z], op.rear];
      for (let d = -behind; d <= LOOK_AHEAD; d += 0.11) {
        const [px, pz] = laneAt(lane, s0 + d);
        for (const [bx, bz] of body) if (Math.hypot(bx - px, bz - pz) < BODY_GAP + 0.05 && !otherLevel(lane.deck, px, pz, op.boxes, bx, bz)) return this.waitOn(t, o);
      }
    }
    return false;
  }

  /** Is truck `o` (pose) on `t`'s lane within LOOK_AHEAD of its front? */
  private inWay(t: Truck, o: TruckPose): boolean {
    const lane = t.lane;
    if (!lane) return false;
    const body: Array<[number, number]> = [o.front, [o.x, o.z], o.rear, [(o.x + o.rear[0]) / 2, (o.z + o.rear[1]) / 2]];
    for (let d = 0.12; d <= LOOK_AHEAD + 1e-6; d += 0.11) {
      if (t.s + d > lane.length + 0.05) break;
      const [px, pz] = laneAtLat(lane, t.s + d, t.lat ?? 0);
      for (const [bx, bz] of body) if (Math.hypot(bx - px, bz - pz) < BODY_GAP && !otherLevel(lane.deck, px, pz, o.boxes, bx, bz)) return true;
    }
    return false;
  }

  /**
   * How far before the end of its route (a depot's entrance) a truck waits
   * for the yard: GATE_HOLD — or before the junction(s) in front of the
   * entrance, if its trailer would stand in one there: a waiting truck never
   * blocks a junction.
   */
  private gateHold(t: Truck, map: TerrainMap): number {
    const { path, lane } = t;
    if (!path || !lane || path.length < 2) return GATE_HOLD;
    const known = this.gates.get(lane);
    if (known?.version === map.cellsVersion) return known.hold;
    const jm = this.junctionMap(map);
    const n = map.size;
    let k = path.length - 2;
    while (k >= 0 && jm[path[k][0] * n + path[k][1]] === 1) k--;
    let hold = Math.max(GATE_HOLD, path.length - 1 - k - 0.45);
    const inJunction = (d: number) => {
      const [x, z] = laneAt(lane, d);
      if (inBoxes(lane.deck, x, z)) return false;
      const [cx, cz] = junctionCell(map, x, z);
      return cx >= 0 && cz >= 0 && cx < n && cz < n && jm[cx * n + cz] === 1;
    };
    // A junction under the truck standing there? Then it waits before that
    // (and before the one behind it, if they are close to each other).
    for (;;) {
      const at = lane.length - hold;
      let d = at;
      while (d > at - JUNCTION_TAIL && !inJunction(d)) d -= 0.05;
      if (d <= at - JUNCTION_TAIL) break;
      while (d > 0 && inJunction(d)) d -= 0.05;
      if (d < STOP_LINE + 0.1) break; // (it starts in there)
      hold = lane.length - d + STOP_LINE;
    }
    this.gates.set(lane, { version: map.cellsVersion, hold });
    return hold;
  }

  /** The trucks manoeuvring in a depot's yard (gone trucks dropped). */
  private yardList(id: number): YardClaim[] {
    let y = this.yard.get(id);
    if (!y) this.yard.set(id, (y = []));
    for (let i = y.length - 1; i >= 0; i--) if (!this.trucks.some((q) => q.id === y![i].truck)) y.splice(i, 1);
    return y;
  }

  /**
   * May truck `t` (null: any) start manoeuvring `kind` at bay `bay` beside
   * the others in the yard? Driving in: only to a bay BAY_APART nearer the
   * entrance than another one's, and not past a door someone is pulling out of.
   * Pulling out: not in front of one going to a bay farther in, and one after
   * the other. (On the drive they watch each other as on the road, see heldUp.)
   */
  private yardFits(id: number, kind: 'in' | 'out', bay: number, t: Truck | null): boolean {
    for (const c of this.yardList(id)) {
      if (c.truck === t?.id || c.gone) continue;
      if (kind === 'in' ? (c.kind === 'in' ? c.bay - bay < BAY_APART : c.bay <= bay) : c.kind === 'out' || bay <= c.bay) return false;
    }
    return true;
  }

  /**
   * The bay a truck arriving now would back into: the free one farthest from
   * the entrance that fits beside the yard's traffic (so the next truck can
   * take a near one at the same time), or -1.
   */
  private pickBay(st: Station, t: Truck | null): number {
    const bays = this.bayList(st.id);
    if (isOilLot(st)) {
      // Drive-through bays: the free one farthest from the access road first
      // (the next truck can take a nearer one while it pulls in).
      const n = oilLayout(st.bays ?? 2).bays.length;
      for (let i = 0; i < n; i++) if (bays[i] === null) return i;
      return -1;
    }
    for (let i = (hasYard(st) ? YARD_BAYS : bays.length) - 1; i >= 0; i--)
      if (bays[i] === null && bayUsable(backInLot(st) ?? st, i, driveDir(st)) && this.yardFits(st.id, 'in', i, t)) return i;
    return -1;
  }

  /** Drop a truck's yard claims (it docked / left). */
  private freeYard(t: Truck): void {
    for (const y of this.yard.values())
      for (let i = y.length - 1; i >= 0; i--) if (y[i].truck === t.id) y.splice(i, 1);
  }

  /** May a truck drive into the depot now (the entrance signal is green)? */
  depotOpen(id: number): boolean {
    const st: Station = { id, anchor: [0, 0], side: 'S', kind: 'depot' };
    return this.pickBay(st, null) >= 0;
  }

  /** Which bays of a depot hold (or are reserved by) a truck. */
  depotBays(id: number): boolean[] {
    const b = this.bays.get(id);
    return Array.from({ length: DEPOT_BAYS }, (_, i) => b?.[i] != null);
  }

  private bayList(id: number): Array<number | null> {
    let b = this.bays.get(id);
    if (!b) this.bays.set(id, (b = Array.from({ length: DEPOT_BAYS }, () => null)));
    return b;
  }

  /** Are all doors of a truck stop taken, with a truck waiting a while at its gate? */
  private doorNeeded(st: Station): boolean {
    if (this.bayList(st.id).slice(0, YARD_BAYS).includes(null)) return false;
    return this.trucks.some((q) => {
      if (q.state !== 'drive' || q.depot || q.blocked <= FULL_LOAD_YIELD || !q.lane) return false;
      return this.snap.lines.find((l) => l.id === q.lineId)?.stops[q.target] === st.id;
    });
  }

  /** Which doors of a truck stop have a truck backed in, by lx (its model). */
  yardBays(st: Station): boolean[] {
    const b = this.bays.get(st.id);
    const docked = Array.from({ length: YARD_BAYS }, (_, i) => b?.[i] != null && this.trucks.some((t) => t.id === b[i] && t.depot?.phase === 'load'));
    return st.flip ? docked.reverse() : docked;
  }

  /** Free a truck's bay and drop its depot visit. */
  private leaveDepot(t: Truck): void {
    for (const b of this.bays.values()) for (let i = 0; i < b.length; i++) if (b[i] === t.id) b[i] = null;
    this.freeYard(t);
    t.depot = null;
    if (t.state === 'depot') t.state = 'stop';
  }

  /**
   * A truck in a depot's yard: wait at the entrance until a bay is free,
   * drive past it, back in, (un)load, pull out and leave by the exit.
   */
  private tickDepot(
    t: Truck,
    dt: number,
    line: Line,
    here: Station,
    byId: Map<number, Station>,
    map: TerrainMap,
    prod: ProductionSim,
    earn: Earn,
    poses: PoseGrid<Truck>,
  ): void {
    const v = t.depot;
    if (!v) {
      t.state = 'stop';
      return;
    }
    if (isOilLot(here)) {
      this.tickOilDepot(t, dt, v, line, here, byId, map, prod, earn, poses);
      return;
    }
    if (v.phase === 'wait') {
      // Normally the bay was claimed at the stop line already.
      if (v.bay < 0) {
        const bay = this.pickBay(here, t);
        if (bay < 0) {
          t.blocked += dt; // the entrance signal is red
          return;
        }
        this.bayList(here.id)[bay] = t.id;
        this.yardList(here.id).push({ truck: t.id, kind: 'in', bay });
        v.bay = bay;
      }
      const path = bayPath(backInLot(here) ?? here, v.bay, v.dir);
      v.bayLane = polyLane(path.pts);
      v.sP = path.sP;
      v.sDock = path.sDock;
      t.lane = polyLane(bayApproach(backInLot(here) ?? here, v.bay, v.dir));
      t.s = 0;
      t.blocked = 0;
      v.phase = 'in';
    } else if (v.phase === 'in' && t.lane) {
      if (this.heldUp(t, poses)) {
        t.blocked += dt;
        t.v = 0;
        return;
      }
      t.blocked = 0;
      const cap = Math.max(Math.min(brakeCap(t.lane, t.s, YARD_SPEED, t.lane.length), this.trafficCap(t, map, poses)), CREEP);
      t.v = Math.min(t.v + ACCEL * dt, cap);
      t.s += dt * t.v;
      if (t.s >= t.lane.length) {
        // Stopped past the bay: from here on it moves along the bay's path.
        t.lane = v.bayLane;
        t.s = v.sP;
        t.v = 0;
        v.phase = 'back';
      }
    } else if (v.phase === 'back') {
      t.blocked = 0;
      // Backing in: ease off, creep the last bit up to the dock.
      const cap = Math.max(Math.min(REVERSE_SPEED, Math.sqrt(2 * DECEL * 0.5 * Math.max(0, t.s - v.sDock))), CREEP * 0.6);
      t.v = Math.min(t.v + ACCEL * 0.6 * dt, cap);
      t.s -= dt * t.v;
      // Its front is in the bay's mouth, the drive clear: the next one may manoeuvre.
      if (t.s <= BAY_MOUTH) this.freeYard(t);
      if (t.s <= v.sDock) {
        t.s = v.sDock;
        t.v = 0;
        this.serveStop(t, TRUCK_CAPACITY, line, here, byId, map, prod, earn);
        t.timer = STOP_TIME;
        v.phase = 'load';
        this.freeYard(t);
      }
    } else if (v.phase === 'load') {
      t.timer -= dt;
      if (t.timer <= 0) {
        // (A truck stop, full load: wait till it is — unless every door is taken
        // and someone has been waiting a while for one; see 'stop' above.)
        if (hasYard(here) && !this.doorNeeded(here) && this.waitForLoad(t, TRUCK_CAPACITY, line, here, byId, map, prod, earn)) {
          t.timer = 1;
          t.blocked = 0;
          t.waitFor = null;
          return;
        }
        if (this.yardFits(here.id, 'out', v.bay, t)) {
          this.yardList(here.id).push({ truck: t.id, kind: 'out', bay: v.bay });
          v.phase = 'out';
          t.blocked = 0;
        } else {
          t.blocked += dt;
          t.waitFor = this.yardList(here.id)[0]?.truck ?? null;
        }
      }
    } else if (v.phase === 'out' && t.lane) {
      if (!this.yardDrive(t, dt, map, poses)) return;
      if (t.s > BAY_TURN) for (const c of this.yardList(here.id)) if (c.truck === t.id) c.gone = true;
      if (t.s < t.lane.length) {
        this.updatePose(t, poses);
        return;
      }
      // Out on the road at the far end: free the bay, head for the next stop.
      if (!this.yardExit(t, dt, line, here, byId, map, poses)) return;
    }
    this.updatePose(t, poses);
  }

  /**
   * One step along a yard path (a depot's / an oil depot's): held up by a truck
   * ahead → stands (false); else speeds up toward YARD_SPEED (true).
   */
  private yardDrive(t: Truck, dt: number, map: TerrainMap, poses: PoseGrid<Truck>): boolean {
    if (!t.lane || this.heldUp(t, poses)) {
      t.blocked += dt;
      t.v = 0;
      return false;
    }
    t.blocked = 0;
    const cap = Math.max(Math.min(brakeCap(t.lane, t.s, YARD_SPEED), this.trafficCap(t, map, poses)), CREEP);
    t.v = Math.min(t.v + ACCEL * dt, cap);
    t.s += dt * t.v;
    return true;
  }

  /**
   * At the end of a yard path, out on the road: take the route to the next stop
   * — once its start is clear (false: still waiting). Frees the bay, drops the visit.
   */
  private yardExit(
    t: Truck,
    dt: number,
    line: Line,
    here: Station,
    byId: Map<number, Station>,
    map: TerrainMap,
    poses: PoseGrid<Truck>,
  ): boolean {
    if (!t.lane) return false;
    const front = laneAt(t.lane, t.lane.length);
    const next = (t.target + 1) % line.stops.length;
    const route = this.route(map, here, byId.get(line.stops[next]) ?? null);
    if (route && route.length) {
      const lane = this.laneOf(route, map);
      const ahead = { ...t, lane, s: nearestS(lane, front, 1.2), path: route } as Truck;
      if (this.heldUp(ahead, poses)) {
        t.s = t.lane.length;
        t.v = 0;
        t.blocked += dt;
        t.waitFor = ahead.waitFor;
        return false;
      }
    }
    this.leaveDepot(t);
    this.setPath(t, route, map);
    t.target = next;
    t.state = t.path ? 'drive' : 'noroute';
    t.timer = 2;
    // Pick the new route up where the truck is (no jump back).
    if (t.lane) t.s = nearestS(t.lane, front, 1.2);
    return true;
  }

  /**
   * What an oil depot's model shows (see OilDepotModel): each barrier up while a
   * truck is at it (in its half of the access road), each bay's light green
   * while the bay is free (come in), red while a truck has it.
   */
  oilDepotStatus(st: Station): { entry: boolean; exit: boolean; free: boolean[] } {
    let entry = false, exit = false;
    for (const t of this.trucks) {
      const p = this.drawPose(t);
      if (!p) continue;
      for (const [x, z] of [p.front, [p.x, p.z], p.rear] as Array<[number, number]>) {
        const [dx, dz] = oilWorldToDesign(st, x, z);
        if (dz < GATE_ZONE.z0 || dz > GATE_ZONE.z1) continue;
        if (dx >= STUB.c - STUB.h - 0.03 && dx < STUB.c) entry = true;
        else if (dx >= STUB.c && dx <= STUB.c + STUB.h + 0.03) exit = true;
      }
    }
    const bays = this.bays.get(st.id);
    const free = oilLayout(st.bays ?? 2).bays.map((_, i) => !bays || bays[i] === null || bays[i] === undefined);
    return { entry, exit, free };
  }

  /** Oil depot id → the truck driving out (one at a time: the bay lights take turns). */
  private oilOut = new Map<number, number>();

  /**
   * A truck at an oil depot (see oilDepot.ts): claim a bay, drive in along its
   * path to the stop line, load (full load: until full), wait for the way out
   * (one truck at a time — the bay lights take turns), round the U and out by
   * the access road, onto the route to the next stop.
   */
  private tickOilDepot(
    t: Truck,
    dt: number,
    v: DepotVisit,
    line: Line,
    here: Station,
    byId: Map<number, Station>,
    map: TerrainMap,
    prod: ProductionSim,
    earn: Earn,
    poses: PoseGrid<Truck>,
  ): void {
    if (v.phase === 'wait') {
      if (v.bay < 0) {
        const bay = this.pickBay(here, t);
        if (bay < 0) {
          t.blocked += dt;
          return;
        }
        this.bayList(here.id)[bay] = t.id;
        v.bay = bay;
      }
      const path = oilBayPath(here, v.bay);
      t.lane = polyLane(path.pts);
      v.sP = path.sStop;
      v.sDock = path.sOut;
      t.s = 0;
      t.blocked = 0;
      v.phase = 'in';
    } else if (v.phase === 'in' && t.lane) {
      if (this.heldUp(t, poses)) {
        t.blocked += dt;
        t.v = 0;
        return;
      }
      t.blocked = 0;
      const cap = Math.max(Math.min(brakeCap(t.lane, t.s, YARD_SPEED, v.sP), this.trafficCap(t, map, poses)), CREEP);
      t.v = Math.min(t.v + ACCEL * dt, cap);
      t.s = Math.min(t.s + dt * t.v, v.sP);
      if (t.s >= v.sP - 1e-3) {
        t.v = 0;
        this.serveStop(t, TRUCK_CAPACITY, line, here, byId, map, prod, earn);
        t.timer = STOP_TIME;
        v.phase = 'load';
      }
    } else if (v.phase === 'load') {
      t.timer -= dt;
      if (t.timer > 0) {
        this.updatePose(t, poses);
        return;
      }
      // Full load: top up until full (while a later stop takes the oil) —
      // unless a truck with oil for the refinery can't get in.
      if (!this.makesRoom(t, here) && this.oilWaits(t, TRUCK_CAPACITY, line, here, byId, map, prod)) {
        this.serveStop(t, TRUCK_CAPACITY, line, here, byId, map, prod, earn);
        t.timer = 1;
        this.updatePose(t, poses);
        return;
      }
      const busy = this.oilOut.get(here.id);
      if (busy !== undefined && busy !== t.id && this.trucks.some((q) => q.id === busy && q.depot?.oil && q.depot.phase === 'out')) {
        t.blocked += dt;
        t.waitFor = busy;
        this.updatePose(t, poses);
        return;
      }
      this.oilOut.set(here.id, t.id);
      // The bay is free for the next truck once this one has pulled out of it.
      v.phase = 'out';
      t.blocked = 0;
    } else if (v.phase === 'out' && t.lane) {
      if (!this.yardDrive(t, dt, map, poses)) return;
      const bays = this.bayList(here.id);
      if (t.s > v.sP + 1.4 && bays[v.bay] === t.id) bays[v.bay] = null;
      if (t.s < t.lane.length) {
        this.updatePose(t, poses);
        return;
      }
      // At the access road: on to the next stop (the way out is free again).
      if (!this.yardExit(t, dt, line, here, byId, map, poses)) return;
      if (this.oilOut.get(here.id) === t.id) this.oilOut.delete(here.id);
    }
    this.updatePose(t, poses);
  }

  /**
   * A factory / refinery with nothing left to work with, its input being this
   * line's to bring, and none of the line's vehicles bringing any: waiting here
   * for a full load of its product would last for ever.
   */
  private starved(line: Line, here: Station, byId: Map<number, Station>, map: TerrainMap, prod: ProductionSim): boolean {
    const input = isRefinery(here) ? lotAccepts(here)[0] : FIXED_PRODUCTION[map.cells[here.anchor[0]][here.anchor[1]]]?.turns?.from;
    if (!input || line.skip?.includes(input)) return false;
    const brings = line.stops.some((id) => {
      const s = byId.get(id);
      return !!s && id !== here.id && (isDepot(s) || stopMakes(map, s) === input);
    });
    if (!brings) return false;
    for (const s of byId.values())
      if (s.anchor[0] === here.anchor[0] && s.anchor[1] === here.anchor[1] && (prod.inboundStock(s.id)[input] ?? 0) >= (input === 'plank' ? PLANKS_PER_LOAD : 1)) return false;
    return ![...this.trucks, ...this.trains].some((q) => q.lineId === line.id && (q.cargo[input] ?? 0) > 0);
  }

  /** Full load at an oil depot / refinery: not full yet (up to `cap`), and a later stop takes its product. */
  private oilWaits(t: Pick<Truck, 'cargo' | 'filling'>, cap: number, line: Line, here: Station, byId: Map<number, Station>, map: TerrainMap, prod: ProductionSim): boolean {
    if (!line.fullLoad || this.starved(line, here, byId, map, prod)) return false;
    let load = 0;
    for (const n of Object.values(t.cargo)) load += n ?? 0;
    if (load >= cap) return false;
    return (t.filling = this.lotGives(line, here, byId, map));
  }

  /** Does this vehicle carry something refinery `here` takes in? */
  private feeds(t: Pick<Truck, 'cargo'>, here: Station): boolean {
    return lotAccepts(here).some((i) => (t.cargo[i] ?? 0) > 0);
  }

  /**
   * A refinery whose bays are all taken by trucks waiting for petrol, while one
   * bringing the oil for it stands outside: nothing would ever move again. The
   * fullest of them leaves with what it has (one at a time): is that `t`?
   */
  private makesRoom(t: Truck, here: Station): boolean {
    if (!isRefinery(here) || this.pickBay(here, null) >= 0) return false;
    const target = (q: Truck) => this.snap.lines.find((l) => l.id === q.lineId)?.stops[q.target];
    if (!this.trucks.some((q) => q.state === 'drive' && !q.depot && q.blocked > FULL_LOAD_YIELD && target(q) === here.id && this.feeds(q, here))) return false;
    const load = (q: Truck) => Object.values(q.cargo).reduce((a, n) => a + (n ?? 0), 0);
    let best: Truck | null = null;
    for (const id of this.bayList(here.id)) {
      const q = this.trucks.find((o) => o.id === id);
      if (!q) continue;
      if (q.depot?.phase !== 'load' || this.feeds(q, here)) return false; // a bay comes free by itself
      if (!best || load(q) > load(best)) best = q;
    }
    return best === t;
  }

  /** The same on rails: is a train with oil for refinery `here` held up while `t` stands there filling up? */
  private trackNeeded(t: Train, here: Station): boolean {
    if (!isRefinery(here)) return false;
    return this.trains.some((q) => {
      if (q === t || q.blocked <= FULL_LOAD_YIELD || !this.feeds(q, here)) return false;
      const stops = this.snap.lines.find((l) => l.id === q.lineId)?.stops ?? [];
      return stops[q.state === 'drive' ? q.target : (q.target + 1) % stops.length] === here.id;
    });
  }

  /** Does a later stop of the line take what this oil depot / refinery gives out? */
  private lotGives(line: Line, here: Station, byId: Map<number, Station>, map: TerrainMap): boolean {
    const item = lotProduct(here);
    if (line.skip?.includes(item)) return false;
    return line.stops.some((id) => {
      if (id === here.id) return false;
      const st = byId.get(id);
      return !!st && stopTakesIn(st) && stopAccepts(map, st).includes(item);
    });
  }

  /**
   * Full load (`line.fullLoad`): serve the stop now, and say whether to wait
   * for more — not full yet, and this stop's industry makes something a later
   * stop takes (a depot or a pure drop-off never holds it; nor does a depot
   * further on that is full: it would stand in the others' way). Cargo loaded here
   * counts its time from leaving (waiting to fill up doesn't cut the pay).
   */
  private waitForLoad(
    t: Pick<Truck, 'cargo' | 'origin' | 'since' | 'full' | 'filling'>,
    cap: number,
    line: Line,
    here: Station,
    byId: Map<number, Station>,
    map: TerrainMap,
    prod: ProductionSim,
    earn: Earn,
  ): boolean {
    // (Oil depots / refineries: oilWaits.)
    if (!line.fullLoad || isDepot(here) || isOilLot(here) || !stopGivesOut(here)) return false;
    const makes = stopMakes(map, here);
    if (!makes || line.skip?.includes(makes)) return false;
    let later = false;
    for (const id of line.stops) {
      if (id === here.id) continue;
      const st = byId.get(id);
      if (st && (isDepot(st) ? prod.depotRoom(st.id, makes, depotLimit(st, makes)) > 0 : stopTakesIn(st) && stopAccepts(map, st).includes(makes))) later = true;
    }
    if (!later || this.starved(line, here, byId, map, prod)) return false;
    this.serveStop(t, cap, line, here, byId, map, prod, earn);
    const [hx, hz] = stopCenter(here);
    const o = t.origin[makes];
    if (o && o[0] === hx && o[1] === hz) t.since[makes] = this.clock;
    let load = 0;
    for (const v of Object.values(t.cargo)) load += v ?? 0;
    return (t.filling = load < cap);
  }

  /** Drop a vehicle's "no room" mark once there is room for what it has (empty: for a truckload). */
  private checkMark(t: Pick<Truck, 'cargo' | 'full'>, byId: Map<number, Station>, prod: ProductionSim): void {
    if (!t.full) return;
    const { stop, item } = t.full;
    const s = byId.get(stop);
    const room = !s ? Infinity : isDepot(s) ? prod.depotRoom(s.id, item, depotLimit(s, item)) : prod.inboundRoom(s.id);
    if (room >= (t.cargo[item] || TRUCK_CAPACITY)) t.full = undefined;
  }

  /**
   * Unload what this stop takes (and get paid), then load (up to `cap`) for
   * later stops. What finds no room stays on the vehicle, which drives on (it
   * never stands in the way); coming back to where it was loaded, with still no
   * room for it, it is put back. A depot that is full isn't loaded for.
   */
  private serveStop(
    t: Pick<Truck, 'cargo' | 'origin' | 'since' | 'full'>,
    cap: number,
    line: Line,
    here: Station,
    byId: Map<number, Station>,
    map: TerrainMap,
    prod: ProductionSim,
    earn: Earn,
  ): void {
    const [hx, hz] = stopCenter(here);
    // What the line's OTHER stops take: industries their ACCEPTS, a depot
    // anything (it's a transfer point).
    const laterTakes = new Set<Item>();
    const depots: Station[] = [];
    for (const id of line.stops) {
      if (id === here.id) continue;
      const s = byId.get(id);
      if (!s) continue;
      if (isDepot(s)) depots.push(s);
      else if (stopTakesIn(s)) for (const it of stopAccepts(map, s)) laterTakes.add(it);
    }
    const depot = isDepot(here);
    const roomIn = (s: Station, item: Item) => prod.depotRoom(s.id, item, depotLimit(s, item));
    const depotTakes = (item: Item) => depots.some((s) => roomIn(s, item) > 0);
    // Room since at the stop that was full?
    this.checkMark(t, byId, prod);
    const made = stopMakes(map, here);
    // A city stop: the city takes all it accepts and pays by its demand.
    const city = !depot && map.cells[here.anchor[0]][here.anchor[1]] === CellType.CityCenter ? this.market : null;

    // Unload. An industry takes (and pays for) what it accepts; a depot
    // stores what this line can't deliver itself.
    // (A stop set to 'out' only gives its industry's products, takes nothing in.)
    const takes = depot ? null : stopTakesIn(here) ? stopAccepts(map, here) : [];
    let pay = 0;
    for (const item of Object.keys(t.cargo) as Item[]) {
      const n = t.cargo[item] ?? 0;
      if (!n) continue;
      const origin = t.origin[item] ?? [hx, hz];
      // Loaded when (a reload restarts the clock: never in the future).
      const since = Math.min(this.clock, t.since[item] ?? this.clock);
      if (depot) {
        if (laterTakes.has(item)) continue;
        const k = prod.store(here.id, item, n, origin, since, depotLimit(here, item));
        t.cargo[item] = n - k;
        if (k < n) t.full = { stop: here.id, item };
      } else {
        if (item === made && depots.length > 0 && !laterTakes.has(item) && !depotTakes(item)) {
          prod.giveBack(here.id, item, n);
          t.cargo[item] = 0;
        }
        if (!takes!.includes(item)) {
          if (!t.cargo[item]) {
            delete t.origin[item];
            delete t.since[item];
          }
          continue;
        }
        const k = city ? n : prod.deliver(here.id, item, n);
        t.cargo[item] = n - k;
        if (k < n) t.full = { stop: here.id, item };
        // Paid for the whole way from where the cargo came from (the city:
        // only what it still wants this month in full), less if it was slow.
        const units = city ? city.deliver(item, k) : k;
        const dist = Math.hypot(origin[0] - hx, origin[1] - hz);
        const f = timeFactor(dist, this.clock - since);
        const value = ITEMS[item].value * (city && item === 'fuel' ? prod.fuelPay() : 1);
        pay += Math.round(units * value * (1 + dist / DISTANCE_SCALE) * f);
        const fig = this.figures(line.id);
        fig.units += k;
        if (k > 0) this.onDeliver?.(item, k, here);
        fig.paidW += k * f;
      }
      if (!t.cargo[item]) {
        delete t.origin[item];
        delete t.since[item];
      }
    }
    if (pay > 0 && !city?.hold?.(pay, line.id)) {
      earn(pay, line.id);
      this.payments.push({ amount: pay, x: hx, z: hz, age: 0 });
    }

    // Load what a later stop takes (any cargo when a depot comes later).
    const wanted = new Set<Item>(laterTakes);
    if (!depot) for (const it of Object.keys(ITEMS) as Item[]) if (depotTakes(it)) wanted.add(it);
    for (const it of line.skip ?? []) wanted.delete(it);
    let load = 0;
    for (const v of Object.values(t.cargo)) load += v ?? 0;
    for (const item of wanted) {
      if (load >= cap || (!depot && !stopGivesOut(here))) break;
      const from = depot || isOilLot(here) ? prod.originOf(here.id, item) : ([hx, hz] as [number, number]);
      const when = Math.min(this.clock, (depot ? prod.sinceOf(here.id, item) : null) ?? this.clock);
      const k = prod.take(here.id, item, cap - load);
      if (k <= 0) continue;
      const had = t.cargo[item] ?? 0;
      const o = t.origin[item];
      const src = from ?? [hx, hz];
      // Mixed loads: the origin / load time is the weighted mean.
      t.origin[item] = o ? [(o[0] * had + src[0] * k) / (had + k), (o[1] * had + src[1] * k) / (had + k)] : src;
      const w = t.since[item];
      t.since[item] = w !== undefined && had > 0 ? (w * had + when * k) / (had + k) : when;
      t.cargo[item] = had + k;
      load += k;
    }
    // Going empty for a full depot: marked too — unless the player's own limit
    // for the kind is what's reached (then that's how it should be).
    if (load === 0 && made && !wanted.has(made) && !line.skip?.includes(made)) {
      const s = depots.find((d) => prod.stationTotal(d.id) >= DEPOT_CAPACITY);
      if (s) t.full = { stop: s.id, item: made };
    } else if (load > 0 && t.full && !t.cargo[t.full.item]) t.full = undefined;
  }

  // ------------------------------------------------------------ trains

  /** Advance the trains (see the header): stand, reserve the way on, run, arrive. */
  private tickTrains(
    dt: number,
    map: TerrainMap,
    byId: Map<number, Station>,
    prod: ProductionSim,
    earn: Earn,
    noRoute: Set<number>,
    stalled: Set<number>,
    poses: PoseGrid<Truck>,
  ): void {
    this.settleTrains(byId, map);
    for (const t of this.trains) {
      this.checkMark(t, byId, prod);
      const line = this.snap.lines.find((l) => l.id === t.lineId);
      if (!line) continue;
      if (!t.path) {
        t.timer -= dt;
        if (t.timer > 0) continue;
        t.timer = 1;
        const r = this.placeTrain(t, line, byId, map);
        if (r === 'noroute') noRoute.add(line.id);
        if (r !== 'go') continue;
      }
      const path = t.path!;
      if (t.state === 'stop' || t.state === 'noroute') {
        t.timer -= dt;
        if (t.timer > 0) {
          if (t.state === 'noroute') noRoute.add(line.id);
          if (t.blocked > STALL_WARN) stalled.add(line.id);
          continue;
        }
        const r = this.departTrain(t, line, byId, map, prod, earn);
        if (r === 'noroute') {
          t.state = 'noroute';
          t.timer = 1;
          noRoute.add(line.id);
        } else if (r === 'load') {
          t.state = 'stop'; // filling up (full load)
          t.timer = 1;
        } else if (r === 'wait') {
          t.state = 'stop';
          t.timer = 0.5;
          t.blocked += 0.5;
          if (t.blocked > STALL_WARN) stalled.add(line.id);
        } else {
          t.state = 'drive';
          t.blocked = 0;
        }
        continue;
      }
      // Nearing a signal (or a spot it waits at): ask for the next block in
      // time to run on; at a red one, try a free way round, else wait.
      if (t.fill === undefined && t.limit < path.length && t.limit - t.s < (t.v * t.v) / (2 * TRAIN_DECEL) + 1.5) {
        const at = t.s >= t.limit - 0.02;
        if (!this.asleep(t, map, at)) {
          t.sleep = undefined;
          const nb = this.nextBlock(map, path, t.limit + SIGNAL_STOP, t.len);
          const taken = this.takenIn(t, nb.need);
          if (taken === null) {
            this.reserve(t, nb.need);
            t.limit = nb.limit;
            t.blocked = 0;
          } else {
            const keys = new Set([taken]);
            if (!at || !this.rerouteAtSignal(t, line, byId, map, nb.need, keys))
              t.sleep = { map, lines: this.snap.lines, path, limit: t.limit, keys, stood: at };
          }
        }
        if (at && t.sleep) {
          t.v = 0;
          t.blocked += dt;
          if (t.blocked > STALL_WARN) stalled.add(line.id);
          continue;
        }
      }
      const path2 = t.path!;
      // Driving: brake for the bends, a truck stuck on a crossing, a red signal, the stop.
      const end = Math.min(path2.length, t.limit);
      let cap = brakeCapOn(path2, t.s, TRAIN_SPEED, TRAIN_DECEL, TRAIN_A_LAT, end);
      if (end - t.s > 0.02) cap = Math.max(cap, 0.2);
      cap = Math.min(cap, this.crossingCapTrain(t, map, poses));
      t.v = Math.min(t.v + TRAIN_ACCEL * dt, cap);
      t.s = Math.min(t.s + t.v * dt, end);
      this.freeBehind(t);
      if (t.s >= path2.length - 1e-6) {
        t.v = 0;
        t.state = 'stop';
        t.timer = TRAIN_STOP_TIME;
      } else if (t.fill !== undefined && t.s >= t.limit - 1e-3) {
        // Pulled forward by a car at the oil depot: the next wagon fills.
        t.v = 0;
        t.state = 'stop';
        t.timer = OIL_WAGON_TIME;
      }
    }
  }

  /**
   * The track changed (a switch built into it, a piece pulled up): find the
   * trains on the new network and let them carry on — or, if theirs is gone,
   * start over. First each gets the track it stands on, then the way ahead
   * (moving ones first), so none is let onto another's.
   */
  private settleTrains(byId: Map<number, Station>, map: TerrainMap): void {
    const net = netOf(map);
    if (this.railSeen === net) return;
    this.railSeen = net;
    const moved: Train[] = [];
    for (const t of this.trains) {
      if (!t.path) continue;
      if (pathValid(net, t.path)) {
        // (New switches / crossings on its way are its too.)
        this.reserve(t, this.stretchNeeds(map, t.path, t.s - t.len, Math.min(t.limit, t.path.length)));
        t.crossings = pathCells(map, t.path, 0, t.path.length).roads;
        continue;
      }
      const line = this.snap.lines.find((l) => l.id === t.lineId);
      if (line && this.refindTrain(t, line, byId, map)) moved.push(t);
      else {
        this.releaseTrack(t);
        t.path = null;
        t.state = 'stop';
        t.v = 0;
      }
    }
    for (const t of moved.sort((a, b) => b.v - a.v)) {
      if (t.limit >= t.path!.length) continue;
      const block = this.nextBlock(map, t.path!, t.s, t.len);
      if (!this.canReserve(t, block.need)) continue;
      this.reserve(t, block.need);
      t.limit = block.limit;
    }
  }

  /** The track between path distances `from` and `to`: edges and shared cells, until when each. */
  private stretchNeeds(map: TerrainMap, p: RailPath, from: number, to: number): Map<string, number> {
    const need = new Map<string, number>();
    for (const sg of p.segs) {
      const end = sg.s0 + Math.abs(sg.b - sg.a);
      if (end < from - 0.2 || sg.s0 > to + 0.05) continue;
      const k = 'e' + sg.edge;
      need.set(k, Math.max(need.get(k) ?? -Infinity, end));
    }
    for (const [c, [, s]] of pathCells(map, p, from, to).shared) need.set('c' + c, s + 0.3);
    return need;
  }

  /**
   * After the track under a train changed: rebuild its path from its tail
   * (on the new edges) to where it was heading; it holds the stretch it is on.
   * False if it can't be found.
   */
  private refindTrain(t: Train, line: Line, byId: Map<number, Station>, map: TerrainMap): boolean {
    const net = netOf(map);
    const old = t.path!;
    const back = Math.min(t.len + 1, t.s);
    const [tx, tz] = laneAt(old, t.s - back);
    const [hx, hz] = laneAt(old, t.s - back + 0.2);
    const tail = locate(net, tx, tz, hx - tx, hz - tz);
    const st = byId.get(line.stops[t.target]);
    if (!tail || !st) return false;
    const going = t.state === 'drive' && t.fill === undefined && t.s < old.length - 1e-6;
    let pieces: Array<[number, number, number]> | null = null;
    if (going) pieces = signalRoute(map, tail, stopTargets(net, st))?.segs ?? null;
    else {
      // Standing: just the stretch it stands on.
      const [fx, fz] = laneAt(old, t.s);
      const front = locate(net, fx, fz, hx - tx, hz - tz);
      if (front) pieces = railRoute(net, tail, [{ ...front, platform: 0 }])?.segs ?? null;
    }
    if (!pieces) return false;
    const np = makePath(net, pieces);
    this.releaseTrack(t);
    t.path = np;
    t.s = Math.min(back, np.length);
    t.limit = going ? t.s : Infinity;
    this.reserve(t, this.stretchNeeds(map, np, t.s - t.len, t.s));
    t.crossings = pathCells(map, np, 0, np.length).roads;
    return true;
  }

  /** Put a new train on the network, standing at its line's first stop (if it's free). */
  private placeTrain(t: Train, line: Line, byId: Map<number, Station>, map: TerrainMap): 'go' | 'wait' | 'noroute' {
    const net = netOf(map);
    const st = byId.get(line.stops[t.target]);
    if (!st) return 'noroute';
    const next = byId.get(line.stops[(t.target + 1) % line.stops.length]);
    const targets = stopTargets(net, st);
    if (!targets.length) return 'noroute';
    // Facing a way that leads on to the next stop, if there is one; best the way the signals run.
    const wrong = new Map(targets.map((tg) => [tg, (next && signalRoute(map, tg, stopTargets(net, next))?.wrong) ?? Infinity]));
    // (Never the other way while that one is taken: it would face the others head-on.)
    const least = Math.min(...wrong.values());
    const order = targets.filter((tg) => wrong.get(tg) === least);
    for (const tg of order) {
      // The platform from its tail end to the stopping point.
      // Its whole length on the track behind the stopping point.
      const w = makePath(net, trackBehind(net, tg, t.len));
      if (w.length < 1) continue;
      const need = this.trainNeeds(map, w, 0, t.len);
      if (!this.canReserve(t, need)) continue;
      t.path = w;
      t.s = w.length;
      t.v = 0;
      t.limit = Infinity;
      this.reserve(t, need);
      t.crossings = pathCells(map, w, 0, w.length).roads;
      t.state = 'stop';
      t.timer = TRAIN_STOP_TIME;
      return 'go';
    }
    return 'wait';
  }

  /**
   * A standing train's departure: (un)load and head for the next stop —
   * if the way there is free all along (it reserves it), else wait.
   */
  private departTrain(
    t: Train,
    line: Line,
    byId: Map<number, Station>,
    map: TerrainMap,
    prod: ProductionSim,
    earn: Earn,
  ): 'go' | 'wait' | 'load' | 'noroute' {
    const net = netOf(map);
    const path = t.path!;
    const here = byId.get(line.stops[t.target]);
    const nextI = (t.target + 1) % line.stops.length;
    const to = byId.get(line.stops[nextI]);
    if (!here || !to) return 'noroute';
    if (this.waitForLoad(t, t.wagons * WAGON_CAPACITY, line, here, byId, map, prod, earn)) return 'load';
    // An oil depot fills the wagon under its gantry (full load: until it's full),
    // then the train pulls forward one car for the next — off on its way after the last.
    const oil = isOilLot(here);
    const k = oil ? Math.min(t.fill ?? 0, t.wagons - 1) : 0;
    if (oil) {
      const cap = (k + 1) * WAGON_CAPACITY;
      this.serveStop(t, cap, line, here, byId, map, prod, earn);
      if (!this.trackNeeded(t, here) && this.oilWaits(t, cap, line, here, byId, map, prod)) return 'load';
    }
    // (Only where it loads: just unloading, it's done at once.)
    const creep = oil && k < t.wagons - 1 && this.lotGives(line, here, byId, map);
    // Take on the line's train length here — a longer train only if the
    // track behind is there and free for its extra wagons.
    const want = line.wagons ?? DEFAULT_WAGONS;
    if (want !== t.wagons) {
      const len = trainLength(want);
      const body = this.trainNeeds(map, path, t.s, len);
      if (want < t.wagons || (t.s >= len + 0.2 && this.canReserve(t, body))) {
        if (want > t.wagons) this.reserve(t, body);
        t.wagons = want;
        t.len = len;
        this.set({ fleet: this.snap.fleet + 1 });
      }
    }
    const from = pathAt(path, t.s);
    const targets = stopTargets(net, to);
    // Routes to each platform (and way of facing) of the next stop, nearest
    // first — preferring ones round track others hold (a passing loop).
    const held = (e: number) => {
      const h = this.railHeld.get('e' + e);
      return h !== undefined && h !== t.id;
    };
    const routesTo = (avoid?: (e: number) => boolean) =>
      targets
        .map((tg) => signalRoute(map, from, [tg], avoid))
        .filter((r): r is NonNullable<typeof r> => !!r && r.wrong <= least)
        .map((r) => ({ r, len: r.len }))
        .sort((x, y) => x.len - y.len);
    // Past the back of a signal only if every way there does.
    let least = Infinity;
    for (const { r } of routesTo()) least = Math.min(least, r.wrong);
    const any = routesTo();
    if (!any.length) return 'noroute';
    // Keep the bit of the old path the train stands on.
    const cut = Math.max(0, t.s - t.len - 1);
    const keep = clipPath(path, cut, t.s);
    const s0 = t.s - cut;
    const go = (np: RailPath, need: Map<string, number>, limit: number) => {
      if (!creep) this.serveStop(t, t.wagons * WAGON_CAPACITY, line, here, byId, map, prod, earn);
      for (const [key, u] of t.holds) t.holds.set(key, u - cut);
      t.path = np;
      t.s = s0;
      this.reserve(t, need);
      t.crossings = pathCells(map, np, 0, np.length).roads;
      if (creep) {
        // On along the way out by one car: the next wagon under the gantry.
        t.fill = k + 1;
        t.limit = Math.min(limit, s0 + CAR_PITCH);
      } else {
        t.fill = undefined;
        t.limit = limit;
        t.target = nextI;
      }
      return 'go' as const;
    };
    // With signals: also round the taken edges of the nearest route's first block.
    const first = this.nextBlock(map, makePath(net, [...keep, ...any[0].r.segs]), s0, t.len);
    const conflict = new Set<number>();
    for (const k of first.need.keys()) {
      const h = this.railHeld.get(k);
      if (k[0] === 'e' && h !== undefined && h !== t.id) conflict.add(Number(k.slice(1)));
    }
    const round = conflict.size ? [conflict, ...[...conflict].map((e) => new Set([e]))].flatMap((set) => routesTo((e) => set.has(e))) : [];
    let signalled = false;
    for (const { r } of [...routesTo(held), ...any, ...round]) {
      const np = makePath(net, [...keep, ...r.segs]);
      const block = this.nextBlock(map, np, s0, t.len);
      if (block.limit < Infinity) signalled = true;
      if (this.canReserve(t, block.need)) return go(np, block.need, block.limit);
    }
    // Signals on the way: wait for the first block here.
    if (signalled) return 'wait';
    // The way is taken: drive on as far as is safe to wait (short of the
    // taken track, where it blocks nobody's way on) — or wait here.
    const np = makePath(net, [...keep, ...any[0].r.segs]);
    const part = this.partialReserve(t, map, np, s0);
    return part ? go(np, part.need, part.limit) : 'wait';
  }

  /**
   * Where on path `p` (front now at `from`) a train may drive to and wait for
   * taken track ahead: the furthest node before it such that the track up to
   * there is free and every train holding the track ahead can still get on
   * its way round what this one would hold. Null: nowhere — wait here.
   */
  private partialReserve(t: Train, map: TerrainMap, p: RailPath, from: number): { need: Map<string, number>; limit: number } | null {
    const enter = new Map<string, number>();
    const leave = new Map<string, number>();
    for (const sg of p.segs) {
      const k = 'e' + sg.edge;
      if (!enter.has(k)) enter.set(k, sg.s0);
      leave.set(k, Math.max(leave.get(k) ?? -Infinity, sg.s0 + Math.abs(sg.b - sg.a)));
    }
    for (const [c, [a, b]] of pathCells(map, p, from - t.len, p.length).shared) {
      enter.set('c' + c, a - 0.3);
      leave.set('c' + c, b + 0.3);
    }
    const takenBy = (k: string) => {
      const h = this.railHeld.get(k);
      return h !== undefined && h !== t.id && this.trains.some((q) => q.id === h && q.path) ? h : null;
    };
    let conflict = Infinity;
    for (const [k, e] of enter) if (leave.get(k)! > from - t.len && takenBy(k) !== null) conflict = Math.min(conflict, e);
    if (conflict === Infinity || conflict <= from) return null;
    // Candidate waiting points: a cell short of each node before the conflict.
    const nodes = p.segs.map((sg) => sg.s0).filter((x) => x > from + 0.5 && x <= conflict + 1e-6);
    nodes.push(conflict);
    for (const node of [...new Set(nodes)].sort((a, b) => b - a)) {
      // Short of the node and of the cells round it shared with other track
      // (a switch's throat), so the other way past stays clear.
      let zone = node;
      for (let grew = true; grew; ) {
        grew = false;
        for (const [k, e] of enter)
          if (k[0] === 'c' && e < zone && e <= node + 0.5 && leave.get(k)! >= zone - 0.6) {
            zone = e;
            grew = true;
          }
      }
      const limit = zone - 0.4;
      if (limit <= from + 0.5) continue;
      const need = new Map<string, number>();
      for (const [k, e] of enter) if (e < limit + 0.05 && leave.get(k)! > from - t.len - 0.2) need.set(k, leave.get(k)!);
      if (!this.canReserve(t, need)) continue;
      // Everyone holding the track ahead must get past without the track
      // this train will stand on while it waits there.
      const mine = new Set<string>();
      for (const [k, e] of enter) if (e < limit + 0.05 && leave.get(k)! > limit - t.len - 0.15) mine.add(k);
      const holders = new Set<number>();
      for (const [k, e] of enter) {
        const h = e >= limit && takenBy(k);
        if (h) holders.add(h);
      }
      let ok = true;
      for (const h of holders) {
        const q = this.trains.find((x) => x.id === h)!;
        if (!this.canGetOn(q, map, mine)) ok = false;
      }
      if (ok) return { need, limit };
    }
    return null;
  }

  /** Could train `q` still go on its way (to its next stop) without the track in `taken` (edges 'e…', cells 'c…')? */
  private canGetOn(q: Train, map: TerrainMap, taken: Set<string>): boolean {
    const p = q.path;
    if (!p) return true;
    const clear = (path: RailPath, from: number) =>
      !clipPath(path, from, path.length).some(([e]) => taken.has('e' + e)) &&
      ![...pathCells(map, path, from, path.length).shared.keys()].some((c) => taken.has('c' + c));
    if (q.limit < p.length) return clear(p, q.s); // waiting on its own path: it needs that path
    const line = this.snap.lines.find((l) => l.id === q.lineId);
    if (!line) return true;
    const stops = map.stations ?? [];
    const next = stops.find((x) => x.id === line.stops[(q.target + 1) % line.stops.length]);
    if (!next) return true;
    const net = netOf(map);
    const from = pathAt(p, p.length);
    for (const tg of stopTargets(net, next)) {
      const r = railRoute(net, from, [tg], (e) => taken.has('e' + e));
      if (r && clear(makePath(net, r.segs), 0)) return true;
    }
    return false;
  }

  /**
   * The next block of path `p` after distance `from`: the track up to the
   * next signal facing the train (and where to halt before it), or — with
   * no signal left — all the rest of the way.
   */
  private nextBlock(map: TerrainMap, p: RailPath, from: number, len: number): { need: Map<string, number>; limit: number } {
    const sig = pathSignals(map, p).find((x) => x.s > from + 0.05);
    if (!sig) return { need: this.trainNeeds(map, p, from, len), limit: Infinity };
    const need = new Map<string, number>();
    for (const sg of p.segs) {
      const end = sg.s0 + Math.abs(sg.b - sg.a);
      if (sg.s0 >= sig.s - 1e-6 || end < from - len - 0.2) continue;
      const k = 'e' + sg.edge;
      need.set(k, Math.max(need.get(k) ?? -Infinity, end));
    }
    for (const [c, [a, b]] of pathCells(map, p, from - len, sig.s).shared) if (a < sig.s) need.set('c' + c, b + 0.3);
    return { need, limit: sig.s - SIGNAL_STOP };
  }

  /**
   * A train halted at a red signal: is there another way on to its stop
   * round the taken track (a passing loop's other track)? Takes it if its
   * first block is free; else notes in `keys` whose track it depends on.
   */
  private rerouteAtSignal(t: Train, line: Line, byId: Map<number, Station>, map: TerrainMap, blocked: Map<string, number>, keys: Set<string>): boolean {
    const net = netOf(map);
    const path = t.path!;
    const to = byId.get(line.stops[t.target]);
    if (!to) return false;
    // Round the taken edges of the block ahead (the rest of the way may be taken too: later blocks).
    const avoid = new Set<number>();
    for (const k of blocked.keys()) {
      const h = this.railHeld.get(k);
      if (k[0] === 'e') keys.add(k);
      if (k[0] === 'e' && h !== undefined && h !== t.id) avoid.add(Number(k.slice(1)));
    }
    if (!avoid.size) return false;
    const from = pathAt(path, t.s);
    const cut = Math.max(0, t.s - t.len - 1);
    const keep = clipPath(path, cut, t.s);
    const s0 = t.s - cut;
    // Round all of them, or round each one (the others may be further on).
    const sets = [avoid, ...[...avoid].map((e) => new Set([e]))];
    const against = againstSignal(map);
    const least = path.segs.filter((sg) => sg.s0 > t.s - 1e-6 && against(sg.edge, sg.b >= sg.a)).length;
    for (const set of avoid.size > 1 ? sets : [avoid])
    for (const tg of stopTargets(net, to)) {
      const r = signalRoute(map, from, [tg], (e) => set.has(e));
      if (!r || r.wrong > least) continue;
      const np = makePath(net, [...keep, ...r.segs]);
      const block = this.nextBlock(map, np, s0, t.len);
      const taken = this.takenIn(t, block.need);
      if (taken !== null) {
        keys.add(taken);
        continue;
      }
      for (const [k, u] of t.holds) t.holds.set(k, u - cut);
      t.path = np;
      t.s = s0;
      t.limit = block.limit;
      this.reserve(t, block.need);
      t.crossings = pathCells(map, np, 0, np.length).roads;
      t.blocked = 0;
      return true;
    }
    return false;
  }

  /**
   * Which signals show green now: those a train has reserved its way past
   * and not yet reached (keys `${index}:${sign}`, see rail.ts PathSignal).
   */
  signalGreens(map: TerrainMap): Set<string> {
    const out = new Set<string>();
    for (const t of this.trains) {
      if (!t.path) continue;
      for (const sg of pathSignals(map, t.path)) if (sg.s > t.s - 0.3 && sg.s < t.limit) out.add(`${sg.index}:${sg.sign}`);
    }
    return out;
  }

  /** The track a train on `p` needs from its front at `from` on: edges and shared cells. */
  private trainNeeds(map: TerrainMap, p: RailPath, from: number, len: number): Map<string, number> {
    const need = new Map<string, number>();
    for (const sg of p.segs) {
      const end = sg.s0 + Math.abs(sg.b - sg.a);
      if (end < from - len - 0.2) continue;
      const k = 'e' + sg.edge;
      need.set(k, Math.max(need.get(k) ?? -Infinity, end));
    }
    for (const [c, [, s]] of pathCells(map, p, from - len, p.length).shared) need.set('c' + c, s + 0.3);
    return need;
  }

  private canReserve(t: Train, need: Map<string, number>): boolean {
    return this.takenIn(t, need) === null;
  }

  /** The first of the track in `need` another train holds (null: it can have it all). */
  private takenIn(t: Train, need: Map<string, number>): string | null {
    for (const k of need.keys()) {
      const h = this.railHeld.get(k);
      if (h !== undefined && h !== t.id && this.trains.some((q) => q.id === h && q.path)) return k;
    }
    return null;
  }

  /** Is `t` still waiting for the same thing (see Sleep)? `at`: it is at the signal now. */
  private asleep(t: Train, map: TerrainMap, at: boolean): boolean {
    const w = t.sleep;
    return !!w && w.map === map && w.lines === this.snap.lines && w.path === t.path && w.limit === t.limit && (w.stood || !at);
  }

  private holdTrack(k: string, id: number): void {
    if (this.railHeld.get(k) === id) return;
    this.railHeld.set(k, id);
    this.wake(k);
  }

  private freeTrack(k: string, id: number): void {
    if (this.railHeld.get(k) !== id) return;
    this.railHeld.delete(k);
    this.wake(k);
  }

  /** Track `k` changed hands: whoever waits for it asks again. */
  private wake(k: string): void {
    for (const q of this.trains) if (q.sleep?.keys.has(k)) q.sleep = undefined;
  }

  private reserve(t: Train, need: Map<string, number>): void {
    for (const [k, u] of need) {
      t.holds.set(k, Math.max(t.holds.get(k) ?? -Infinity, u));
      this.holdTrack(k, t.id);
    }
  }

  /** Free the track the last wagon has left. */
  private freeBehind(t: Train): void {
    const tail = t.s - t.len - 0.15;
    for (const [k, u] of t.holds)
      if (u < tail) {
        t.holds.delete(k);
        this.freeTrack(k, t.id);
      }
  }

  private releaseTrack(t: Train): void {
    for (const k of t.holds.keys()) this.freeTrack(k, t.id);
    t.holds.clear();
    t.crossings.clear();
  }

  /** Is the level crossing at road cell `c` closed (a train near or on it)? */
  crossingClosed(c: number): boolean {
    for (const t of this.trains) {
      const r = t.path && t.crossings.get(c);
      if (r?.some(([a, b]) => t.s >= a - CROSSING_CLOSE && t.s - t.len <= b + 0.4)) return true;
    }
    return false;
  }
  /** Is a train on the crossing at `c`, or about to be? */
  private crossingTaken(c: number): boolean {
    return this.trains.some((t) => t.path && t.crossings.get(c)?.some(([a, b]) => t.s >= a - 1.5 && t.s - t.len <= b + 0.3));
  }

  /**
   * Distance from a truck to where it must halt before a closed level
   * crossing within `range` ahead, or -1 (none; or it is on it already).
   */
  private crossingAhead(t: Truck, map: TerrainMap, range: number): number {
    const lane = t.lane;
    if (!lane || !this.trains.length) return -1;
    const n = map.size;
    const cellAt = (d: number) => {
      const [x, z] = laneAt(lane, d);
      if (inBoxes(lane.deck, x, z)) return -1; // over / under the tracks
      const [cx, cz] = roadCell(map, x, z);
      return cx >= 0 && cz >= 0 && cx < n && cz < n ? cx * n + cz : -1;
    };
    const tracks = (c: number) => c >= 0 && map.cells[Math.floor(c / n)][c % n] === CellType.Road && railAt(map, Math.floor(c / n), c % n);
    const here = cellAt(t.s);
    let first = -1;
    for (let d = 0.1; d <= range && t.s + d <= lane.length; d += 0.1) {
      const c = cellAt(t.s + d);
      if (c === here || !tracks(c)) continue;
      first = d - 0.1; // (up to 0.1 short of it: its halting place is always clear of the train)
      break;
    }
    if (first < 0) return -1;
    const hold = Math.max(0, first - 0.15);
    // Still on the one before: on over this one too, unless a train is right there.
    const LEN = TRUCK_HITCH + TRAILER_AXLE + 0.35;
    for (let d = 0; d <= LEN; d += 0.1) if (tracks(cellAt(Math.max(0, t.s - d)))) return this.crossingTaken(cellAt(t.s + first + 0.1)) ? hold : -1;
    // Crossings a truck can't stop between count as one: all open, and room for it beyond the last.
    let last = first, used = false;
    for (let d = first; d <= last + LEN && t.s + d <= lane.length; d += 0.1) {
      const c = cellAt(t.s + d);
      if (!tracks(c)) continue;
      last = d;
      if (this.crossingClosed(c)) return hold;
      used ||= this.trains.some((q) => q.crossings.has(c));
    }
    if (used)
      for (const o of this.trucks) {
        const op = o !== t && o.v < 0.05 ? this.pose(o) : null;
        if (!op) continue;
        for (let d = last; d <= last + LEN + 0.1 && t.s + d <= lane.length; d += 0.15) {
          const [x, z] = laneAt(lane, t.s + d);
          if ([op.rear, [op.x, op.z]].some(([a, b]) => Math.hypot(a - x, b - z) < BODY_GAP && !otherLevel(lane.deck, x, z, op.boxes, a, b))) return hold;
        }
      }
    return -1;
  }

  /** Speed cap for a train: stop before a level crossing a truck is still on. */
  private crossingCapTrain(t: Train, map: TerrainMap, poses: PoseGrid<Truck>): number {
    if (!t.crossings.size || !this.trucks.length) return Infinity;
    const range = (TRAIN_SPEED * TRAIN_SPEED) / (2 * TRAIN_DECEL) + 1;
    let cap = Infinity;
    for (const [c, all] of t.crossings) {
      const at = all.find(([a]) => a - t.s >= 0.2);
      const ahead = at ? at[0] - t.s : Infinity;
      if (ahead > range) continue;
      const n = map.size;
      const cx = Math.floor(c / n), cz = c % n;
      for (const p of poses.values()) {
        const pts = [p.front, [p.x, p.z], p.rear];
        if (pts.some(([x, z]) => Math.abs(x - cx) < ON_CROSSING && Math.abs(z - cz) < ON_CROSSING && !inBoxes(p.boxes, x, z))) {
          cap = Math.min(cap, Math.sqrt(2 * TRAIN_DECEL * Math.max(0, ahead - 0.9)));
          break;
        }
      }
    }
    return cap;
  }

  /** Match the trucks on each line to its `vehicles` count. */
  private syncFleet(): void {
    let changed = false;
    for (const line of this.snap.lines) {
      if (line.kind === 'rail') {
        const mine = this.trains.filter((t) => t.lineId === line.id);
        for (let i = mine.length; i < line.vehicles; i++) {
          this.trains.push({
            id: this.nextTrain++,
            lineId: line.id,
            target: 0,
            path: null,
            s: 0,
            prevS: 0,
            prevPath: null,
            v: 0,
            limit: Infinity,
            state: 'stop',
            timer: 0,
            blocked: 0,
            cargo: {},
            origin: {},
            since: {},
            wagons: line.wagons ?? DEFAULT_WAGONS,
            len: trainLength(line.wagons ?? DEFAULT_WAGONS),
            holds: new Map(),
            crossings: new Map(),
          });
          changed = true;
        }
        if (mine.length > line.vehicles) {
          const drop = new Set(mine.slice(line.vehicles).map((t) => t.id));
          for (const t of mine.slice(line.vehicles)) this.releaseTrack(t);
          this.trains = this.trains.filter((t) => !drop.has(t.id));
          changed = true;
        }
        continue;
      }
      const mine = this.trucks.filter((t) => t.lineId === line.id);
      for (let i = mine.length; i < line.vehicles; i++) {
        // New trucks start at the first stop, a few seconds apart.
        this.trucks.push({
          id: this.nextTruck++,
          lineId: line.id,
          target: 0,
          path: null,
          lane: null,
          s: 0,
          prevS: 0,
          prevLane: null,
          state: 'stop',
          v: 0,
          timer: STOP_TIME + i * 3,
          blocked: 0,
          holds: [],
          holdUntil: 0,
          waitFor: null,
          pass: 0,
          stopDone: -1,
          cargo: {},
          origin: {},
          since: {},
          depot: null,
        });
        changed = true;
      }
      if (mine.length > line.vehicles) {
        const drop = new Set(mine.slice(line.vehicles).map((t) => t.id));
        for (const t of mine.slice(line.vehicles)) {
          this.release(t);
          this.leaveDepot(t);
        }
        this.trucks = this.trucks.filter((t) => !drop.has(t.id));
        changed = true;
      }
    }
    // Trucks of stops that vanished keep waiting; lines are not auto-removed.
    if (changed) this.set({ fleet: this.snap.fleet + 1 });
  }

  /** How far real time has got from the last tick towards the next (0…1). */
  private drawAlpha(): number {
    const now = globalThis.performance?.now() ?? Date.now();
    return Math.min(1, Math.max(0, (now - this.tickAt) / this.tickGap));
  }

  /** A truck's pose for drawing now: between the last two ticks (smooth at any frame rate). */
  drawPose(t: Truck): TruckPose | null {
    if (!t.lane) return null;
    if (t.prevLane !== t.lane) return this.pose(t);
    const k = this.drawAlpha();
    const lat = (t.prevLat ?? 0) + ((t.lat ?? 0) - (t.prevLat ?? 0)) * k;
    return poseOnLane(t.lane, t.prevS + (t.s - t.prevS) * k, lat);
  }

  /** A train's front for drawing now (path distance), between the last two ticks. */
  trainDrawS(t: Train): number {
    if (t.prevPath !== t.path) return t.s;
    return t.prevS + (t.s - t.prevS) * this.drawAlpha();
  }

  /**
   * Where a truck is (articulated pose), or null while it waits in the depot
   * (a new truck, before it first drives off; not drawn).
   */
  pose(t: Truck): TruckPose | null {
    if (!t.lane) return null;
    const p = poseOnLane(t.lane, t.s, t.lat ?? 0);
    if (t.lane.deck) {
      p.boxes = t.lane.deck;
      if (inBoxes(t.lane.deck, p.x, p.z)) p.deck = true;
    }
    return p;
  }

  private set(patch: Partial<TransportSnapshot>): void {
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l();
  }
}
