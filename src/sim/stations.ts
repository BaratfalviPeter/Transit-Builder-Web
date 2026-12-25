/**
 * Stations — the connection points between an industry and the transport
 * network (the "gates" between the macro map and an industry's interior).
 *
 * A stop attaches to one SIDE of a large industry's 6×6 lot, just outside
 * it: a platform row along the side and, behind it, a straight row as long as
 * the side — for a RAIL station a through-track (an ordinary rail-network
 * edge, so the rail planner can join it at either end), for a TRUCK stop a
 * road (ordinary Road cells, so it joins the road network) with a yard row
 * between: trucks back in to the ramp there (truckYard.ts). At most one stop
 * per side; each is a gate of the industry's interior.
 *
 * The CITY works the same way: a stop takes a 6×6 window of the city square
 * that touches one of its sides (`cityAnchor` — its anchor is a CityCenter
 * cell), slid along the side to where the cursor is; several stops fit on a
 * side. They are the gates of the city (see CityDevelopment.ts).
 *
 * Pure TypeScript.
 */

import { structureAt, trenchAt } from './structures';
import {
  canBuildRoadAt,
  CellType,
  cityBounds,
  cornerHeightAt,
  industryAnchorOf,
  industryFootprint,
  LARGE_INDUSTRY,
  type TerrainMap,
} from './terrain';
import { depotAt, driveCells, isDepot, type DepotRot } from './depot';
import type { Item } from './interior';
import { oilDepotAt } from './oilDepot';

/** Which side of the lot: N = −Z, S = +Z, W = −X, E = +X. */
export type Side = 'N' | 'S' | 'W' | 'E';

/** Rail station, truck stop, a freight depot (see depot.ts) or an oil depot (oilDepot.ts). */
export type StopKind = 'rail' | 'truck' | 'depot' | 'oil' | 'refinery';

export interface Station {
  readonly id: number;
  /** Anchor cell of the industry it serves. */
  readonly anchor: readonly [number, number];
  readonly side: Side;
  /** Missing = 'rail' (stations built before truck stops existed). */
  readonly kind?: StopKind;
  /** A depot's quarter turns (its anchor is the lot's min corner; `side` unused). */
  readonly rot?: DepotRot;
  /** An oil depot's truck bays (1–5, missing = 2) and rail tracks (1–3, missing = 1). */
  readonly bays?: number;
  readonly tracks?: number;
  /** A refinery's units, in saves from before it had an inside (production.ts). */
  readonly units?: number;
  /** A rail station's platform runs this many cells past the lot at each end (0…3). */
  readonly ext?: number;
  /** A truck stop with a yard row (truckYard.ts); unset: an old one, trucks halt on its road. */
  readonly yard?: boolean;
  /** Its one-way drive runs the other way (in at the other end). */
  readonly flip?: boolean;
  /** What it does for its industry: deliveries in, products out, or both (missing = both). */
  readonly role?: StopRole;
  /** Its share of the industry's output among the stops that take output (0…100; missing = 50). */
  readonly share?: number;
  /** A depot: at most this much of each kind (missing = as much as fits). */
  readonly limits?: Partial<Record<Item, number>>;
}

/** A stop's job at its industry. */
export type StopRole = 'both' | 'in' | 'out';
export const stopRole = (s: Station): StopRole => s.role ?? 'both';
/** Takes deliveries for its industry / gets the industry's products. */
export const stopTakesIn = (s: Station): boolean => stopRole(s) !== 'out';
export const stopGivesOut = (s: Station): boolean => stopRole(s) !== 'in';
export const DEFAULT_SHARE = 50;
export const stopShare = (s: Station): number => s.share ?? DEFAULT_SHARE;

/** Longest platform extension (cells at each end): platforms of 6, 8, 10 or 12 cells. */
export const MAX_PLATFORM_EXT = 3;
/** Price of the platform's extra cells (each). */
export const PLATFORM_CELL_PRICE = 100;

export const stopKind = (s: Station): StopKind => s.kind ?? 'rail';

/** Where a station on (anchor, side) lies. */
export interface StationGeom {
  /** Platform cells (next to the lot), along the side. */
  platform: Array<[number, number]>;
  /** The yard row of a truck stop (loading bays), between them; empty without one. */
  yard: Array<[number, number]>;
  /** Outer row (rail track or road), along the side. */
  track: Array<[number, number]>;
  /** Track centre-line [x0, z0, x1, z1] (a rail-network edge). */
  trackPts: number[];
  /** Outward unit normal of the side (from the lot towards the track). */
  out: [number, number];
}

/** Rows a station takes outside the lot: platform + track. */
export const STATION_DEPTH = 2;

/** Cell bounds of the lot around `anchor`. */
function lotBounds(anchor: readonly [number, number]) {
  const t = industryFootprint(CellType.Mine);
  return { x0: anchor[0] + t.lo, x1: anchor[0] + t.hi, z0: anchor[1] + t.lo, z1: anchor[1] + t.hi };
}

export function stationGeom(anchor: readonly [number, number], side: Side, ext = 0, withYard = false): StationGeom {
  const { x0, x1, z0, z1 } = lotBounds(anchor);
  const platform: Array<[number, number]> = [];
  const yard: Array<[number, number]> = [];
  const track: Array<[number, number]> = [];
  const alongX = side === 'N' || side === 'S';
  const [a0, a1] = alongX ? [x0 - ext, x1 + ext] : [z0 - ext, z1 + ext];
  // Rows outside the side: platform first, then (the yard and) the track.
  const rowP = side === 'N' ? z0 - 1 : side === 'S' ? z1 + 1 : side === 'W' ? x0 - 1 : x1 + 1;
  const sign = side === 'N' || side === 'W' ? -1 : 1;
  const rowT = rowP + sign * (withYard ? 2 : 1);
  for (let a = a0; a <= a1; a++) {
    platform.push(alongX ? [a, rowP] : [rowP, a]);
    if (withYard) yard.push(alongX ? [a, rowP + sign] : [rowP + sign, a]);
    track.push(alongX ? [a, rowT] : [rowT, a]);
  }
  const trackPts = alongX ? [a0, rowT, a1, rowT] : [rowT, a0, rowT, a1];
  const out: [number, number] = side === 'N' ? [0, -1] : side === 'S' ? [0, 1] : side === 'W' ? [-1, 0] : [1, 0];
  return { platform, yard, track, trackPts, out };
}

/** Where a built station lies. */
export const geomOf = (s: Station): StationGeom => stationGeom(s.anchor, s.side, s.ext, s.yard);

/** Truck stops with a yard: their road cells → the way out to the front (cells), per station list. */
const yardFronts = new WeakMap<readonly Station[], Map<string, [number, number]>>();

/**
 * Would the step between two neighbouring cells cross the front of a truck
 * stop's yard? Its road row joins the network only at its two ends.
 */
export function yardFront(map: TerrainMap, ax: number, az: number, bx: number, bz: number): boolean {
  const list = map.stations;
  if (!list?.length) return false;
  let m = yardFronts.get(list);
  if (!m) {
    m = new Map();
    for (const s of list) {
      if (s.kind !== 'truck' || !s.yard) continue;
      const g = geomOf(s);
      for (const [x, z] of g.track) m.set(`${x},${z}`, g.out);
    }
    yardFronts.set(list, m);
  }
  if (!m.size) return false;
  const a = m.get(`${ax},${az}`), b = m.get(`${bx},${bz}`);
  return (!!a && bx - ax === a[0] && bz - az === a[1]) || (!!b && ax - bx === b[0] && az - bz === b[1]);
}

/** The road cells inside lots worked one-way (truck stops' yards, depots' drives) → the lot, per station list. */
const lotRoads = new WeakMap<readonly Station[], Map<number, number>>();
/** Would the step run along a yard's / a depot's own drive? (New roads go round it, or its far end stays unconnected.) */
export function alongYard(map: TerrainMap, ax: number, az: number, bx: number, bz: number): boolean {
  const list = map.stations;
  if (!list?.length) return false;
  let m = lotRoads.get(list);
  if (!m) {
    m = new Map();
    for (const s of list) for (const [x, z] of isDepot(s) ? driveCells(s) : s.kind === 'truck' && s.yard ? geomOf(s).track : []) m.set(x * map.size + z, s.id);
    lotRoads.set(list, m);
  }
  const a = m.get(ax * map.size + az);
  return a !== undefined && a === m.get(bx * map.size + bz);
}

/** The station (if any) on that side of that industry. */
export function stationOn(map: TerrainMap, anchor: readonly [number, number], side: Side): Station | null {
  return map.stations?.find((s) => s.kind !== 'depot' && s.kind !== 'oil' && s.kind !== 'refinery' && s.anchor[0] === anchor[0] && s.anchor[1] === anchor[1] && s.side === side) ?? null;
}

/** The station (or depot) whose cells cover (x, z), or null. */
export function stationAt(map: TerrainMap, x: number, z: number): Station | null {
  const d = depotAt(map, x, z) ?? oilDepotAt(map, x, z);
  if (d) return d;
  for (const s of map.stations ?? []) {
    if (s.kind === 'depot' || s.kind === 'oil' || s.kind === 'refinery') continue;
    const g = geomOf(s);
    if ([...g.platform, ...g.yard, ...g.track].some(([a, b]) => a === x && b === z)) return s;
  }
  return null;
}

/**
 * A city stop's anchor for `side` with the cursor at `along` (x for N/S, z for
 * W/E): the 6×6 window inside the city square touching that side, centred on
 * the cursor and kept inside the square. Null without a city.
 */
export function cityAnchor(map: TerrainMap, side: Side, along: number): [number, number] | null {
  const b = cityBounds(map);
  if (!b) return null;
  const { lo, hi } = industryFootprint(CellType.Mine);
  const clamp = (v: number, a: number, c: number) => Math.max(a, Math.min(c, v));
  if (side === 'N' || side === 'S') {
    const ax = clamp(along, b.x0 - lo, b.x1 - hi);
    return [ax, side === 'N' ? b.z0 - lo : b.z1 - hi];
  }
  const az = clamp(along, b.z0 - lo, b.z1 - hi);
  return [side === 'W' ? b.x0 - lo : b.x1 - hi, az];
}

/** Is (anchor, side) a valid city stop window (inside the square, on that side)? */
function cityWindowOk(map: TerrainMap, anchor: readonly [number, number], side: Side): boolean {
  const b = cityBounds(map);
  if (!b) return false;
  const { x0, x1, z0, z1 } = lotBounds(anchor);
  if (x0 < b.x0 || x1 > b.x1 || z0 < b.z0 || z1 > b.z1) return false;
  return side === 'N' ? z0 === b.z0 : side === 'S' ? z1 === b.z1 : side === 'W' ? x0 === b.x0 : x1 === b.x1;
}

/** The city side the cursor at (x, z) points at: inside the square near a side, or the band just outside it. */
function citySideAt(map: TerrainMap, x: number, z: number): { anchor: [number, number]; side: Side } | null {
  const b = cityBounds(map);
  if (!b) return null;
  const R = STATION_DEPTH;
  if (x < b.x0 - R || x > b.x1 + R || z < b.z0 - R || z > b.z1 + R) return null;
  const inX = x >= b.x0 && x <= b.x1, inZ = z >= b.z0 && z <= b.z1;
  // Distance to each side (negative = outside it); only sides the cursor faces.
  const opts: Array<[number, Side]> = [];
  if (inX) opts.push([z - b.z0, 'N'], [b.z1 - z, 'S']);
  if (inZ) opts.push([x - b.x0, 'W'], [b.x1 - x, 'E']);
  if (!opts.length) return null; // a corner
  opts.sort((p, q) => p[0] - q[0]);
  const side = opts[0][1];
  const anchor = cityAnchor(map, side, side === 'N' || side === 'S' ? x : z);
  return anchor && { anchor, side };
}

/**
 * The industry side the cursor at (x, z) points at: a cell in the
 * two-row band just outside a side, or a cell of the lot itself (its nearest
 * side). Null when no large industry is that close.
 */
export function sideAt(map: TerrainMap, x: number, z: number): { anchor: [number, number]; side: Side } | null {
  const city = citySideAt(map, x, z);
  if (city) return city;
  const inLot = industryAnchorOf(map, x, z);
  if (inLot) {
    const { x0, x1, z0, z1 } = lotBounds(inLot);
    const d: Array<[number, Side]> = [
      [z - z0, 'N'],
      [z1 - z, 'S'],
      [x - x0, 'W'],
      [x1 - x, 'E'],
    ];
    d.sort((a, b) => a[0] - b[0]);
    return { anchor: inLot, side: d[0][1] };
  }
  const R = STATION_DEPTH;
  const { lo, hi } = industryFootprint(CellType.Mine);
  for (let ax = x - hi - R; ax <= x - lo + R; ax++)
    for (let az = z - hi - R; az <= z - lo + R; az++) {
      if (ax < 0 || az < 0 || ax >= map.size || az >= map.size) continue;
      if (!LARGE_INDUSTRY.has(map.cells[ax][az])) continue;
      const { x0, x1, z0, z1 } = lotBounds([ax, az]);
      if (x >= x0 && x <= x1 && z >= z0 - R && z < z0) return { anchor: [ax, az], side: 'N' };
      if (x >= x0 && x <= x1 && z > z1 && z <= z1 + R) return { anchor: [ax, az], side: 'S' };
      if (z >= z0 && z <= z1 && x >= x0 - R && x < x0) return { anchor: [ax, az], side: 'W' };
      if (z >= z0 && z <= z1 && x > x1 && x <= x1 + R) return { anchor: [ax, az], side: 'E' };
    }
  return null;
}

/** Why a station can't go on (anchor, side) — Hungarian, for the UI — or null. */
export function stationProblem(map: TerrainMap, anchor: readonly [number, number], side: Side, ext = 0, withYard = false): string | null {
  const type = map.cells[anchor[0]][anchor[1]];
  if (type === CellType.CityCenter) {
    if (!cityWindowOk(map, anchor, side)) return 'Itt nincs város';
  } else if (!LARGE_INDUSTRY.has(type)) return 'Itt nincs ipar';
  if (type === CellType.OilRig) return 'A fúrótoronyhoz nem építhető megálló';
  if (stationOn(map, anchor, side)) return 'Ezen az oldalon már van megálló';
  const level = cornerHeightAt(map, anchor[0], anchor[1]);
  const g = stationGeom(anchor, side, ext, withYard);
  for (const [x, z] of [...g.platform, ...g.yard, ...g.track]) {
    if (x < 0 || z < 0 || x >= map.size || z >= map.size) return 'Kilógna a térképről';
    if (map.cells[x][z] !== CellType.Empty || structureAt(map, x, z) || trenchAt(map, x, z)) return 'Nincs elég szabad hely az oldal mentén';
    for (const [cx, cz] of [
      [x, z],
      [x + 1, z],
      [x, z + 1],
      [x + 1, z + 1],
    ])
      if (cornerHeightAt(map, cx, cz) !== level) return 'A terep nem sík (vagy nem a telek szintjén van)';
  }
  // A yard is joined at its two ends: a road must be able to get to both.
  if (withYard)
    for (const [i, k] of [[0, 1], [g.track.length - 1, g.track.length - 2]]) {
      const x = 2 * g.track[i][0] - g.track[k][0], z = 2 * g.track[i][1] - g.track[k][1];
      if (map.cells[x]?.[z] !== CellType.Road && !canBuildRoadAt(map, x, z, true)) return 'A rakodó egyik végéhez nem férne oda út (mindkettőhöz kell)';
    }
  return null;
}
