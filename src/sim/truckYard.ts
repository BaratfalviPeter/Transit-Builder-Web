/**
 * The truck stop's yard. Outside the industry's side lie three rows — the ramp
 * with the building, the yard (the loading lane along the ramp), and the road
 * (ordinary Road cells, joined to the network at its two ENDS only:
 * `yardFront` in stations.ts).
 *
 * No backing: a truck drives in, stops alongside the ramp behind the others
 * (loaded from the side), rolls on, turns round at the far end and leaves on
 * the road — or goes straight out there, if its route leads that way.
 *
 * It uses the depot's local frame (depot.ts), laid so that lz 3 is the ramp,
 * lz 4 the yard and lz 5 the road; lx 0…5 runs along the side. All trucks in
 * the loading lane head the same way (`dir`: +1 = +lx), whichever end they
 * come from. Paths are worked out in the "forward" frame: x along `dir`.
 *
 * Stops built before yards existed (`Station.yard` unset) keep the old way:
 * trucks halt on the road row. Pure TypeScript.
 */

import { depotToWorld, worldToDepot, type DepotDir, type DepotRot } from './depot';
import { roadLinked } from './highway';
import { stationGeom, type Side, type Station } from './stations';
import type { TerrainMap } from './terrain';

type Cell = [number, number];

export const hasYard = (st: Station): boolean => st.kind === 'truck' && !!st.yard;

/** Where the trucks' fronts stand in the loading lane (forward x), the rearmost first. */
const STAND_X: readonly number[] = [2.3, 3.35, 4.4];
export const YARD_STANDS = STAND_X.length;
/** The building's doors (local lx): one by each stand. */
export const YARD_DOOR_LX: readonly number[] = [1.45, 2.5, 3.55];
/** The loading lane's centre (local lz), close along the ramp. */
export const YARD_LANE_LZ = 3.7;
/** The road's lanes (local lz): heading +lx / −lx (right-hand traffic). */
const laneLz = (dir: DepotDir) => (dir > 0 ? 5.2 : 4.8);
/** How near the row's ends (forward x −0.5 / 5.5) the turns reach. */
const NEAR = -0.4, FAR = 5.4;

const ROT: Record<Side, DepotRot> = { S: 0, W: 1, N: 2, E: 3 };

/** The stop's local frame, as a (virtual) depot lot. */
function frame(st: Station): Station {
  const [px, pz] = stationGeom(st.anchor, st.side).platform[0];
  const anchor: Cell = st.side === 'S' ? [px, pz - 3] : st.side === 'N' ? [px, pz - 2] : st.side === 'W' ? [px - 2, pz] : [px - 3, pz];
  return { id: st.id, anchor, side: st.side, kind: 'depot', rot: ROT[st.side] };
}

/** Forward-frame points → the world. */
const world = (f: Station, dir: DepotDir, pts: Cell[]): Cell[] => pts.map(([x, lz]) => depotToWorld(f, dir > 0 ? x : 5 - x, lz));

/** An S from (x0, z0) to (x1, z1), level (along x) at both ends: two equal arcs, a straight between if it is steep. */
function sCurve(x0: number, z0: number, x1: number, z1: number): Cell[] {
  const H = x1 - x0, D = Math.abs(z1 - z0), up = Math.sign(z1 - z0);
  const a = Math.min(Math.PI / 2, 2 * Math.atan2(D, H));
  const r = H / (2 * Math.sin(a));
  const out: Cell[] = [];
  for (let k = 0; k <= 8; k++) out.push([x0 + r * Math.sin((a * k) / 8), z0 + up * r * (1 - Math.cos((a * k) / 8))]);
  for (let k = 8; k >= 0; k--) out.push([x1 - r * Math.sin((a * k) / 8), z1 - up * r * (1 - Math.cos((a * k) / 8))]);
  return out;
}

/** Half a circle from (x, z0) to (x, z1), bulging toward `side` (±1 along x). */
function uTurn(x: number, z0: number, z1: number, side: 1 | -1): Cell[] {
  const c = (z0 + z1) / 2, h = (z0 - z1) / 2, r = Math.abs(h);
  return Array.from({ length: 17 }, (_, k): Cell => [x + side * r * Math.sin((Math.PI * k) / 16), c + h * Math.cos((Math.PI * k) / 16)]);
}

/** The turning circle at the `dir` end as painted on the yard (local lx, lz). */
export function yardLoop(dir: DepotDir): Cell[] {
  const z = laneLz(-dir as DepotDir);
  return uTurn(FAR - (z - YARD_LANE_LZ) / 2, YARD_LANE_LZ, z, 1).map(([x, lz]): Cell => [dir > 0 ? x : 5 - x, lz]);
}

/** Which way an empty stop is worked: onward from the end that has a road (both: +1). */
export function yardDir(map: TerrainMap, st: Station): DepotDir {
  const f = frame(st);
  const joined = (lx: number, out: number) => {
    const a = depotToWorld(f, lx, 5), b = depotToWorld(f, out, 5);
    return roadLinked(map, a[0], a[1], b[0], b[1]);
  };
  return !joined(0, -1) && joined(5, 6) ? -1 : 1;
}

export interface YardWayIn {
  /** The route's cells, carried on along the row if it has to turn at the other end first … */
  cells: Cell[];
  /** … and from its lane into the loading lane, up to the stand. */
  tail: Cell[];
  /** It crosses the inner lane on its way (see inYardCrossing). */
  crosses: boolean;
}

/** How a truck coming by `route` (ending on the road row) gets to stand `i` when the stop works `dir`, or null. */
export function yardWayIn(st: Station, route: readonly Cell[], i: number, dir: DepotDir): YardWayIn | null {
  if (route.length < 2) return null;
  const f = frame(st);
  const end = route[route.length - 1];
  const e = Math.round(worldToDepot(f, end[0], end[1])[0]);
  const prev = worldToDepot(f, ...route[route.length - 2])[0];
  const comes: DepotDir | 0 = prev < -0.5 ? 1 : prev > 5.5 ? -1 : 0;
  if (!comes) return null;
  const z = laneLz(comes), stand: Cell = [STAND_X[i], YARD_LANE_LZ];
  // (Only the +lx lane is the outer one: from it, across the inner one.)
  const crosses = comes > 0;
  if (comes === dir) return { cells: route.slice(), tail: world(f, dir, [...sCurve(-0.45, z, 1.05, YARD_LANE_LZ), stand]), crosses };
  // From the other end: past the stands, and round into the lane.
  const cells = route.slice(), last = dir > 0 ? 0 : 5;
  for (let lx = e + comes; (last - lx) * comes >= 0; lx += comes) cells.push(depotToWorld(f, lx, 5));
  const r = (z - YARD_LANE_LZ) / 2;
  return { cells, tail: world(f, dir, [...uTurn(NEAR + r, z, YARD_LANE_LZ, -1), stand]), crosses };
}

/** A truck simply there at stand `i` (a new one): its lane, standing at the end. */
export const yardStand = (st: Station, i: number, dir: DepotDir): Cell[] =>
  world(frame(st), dir, [[STAND_X[i] - 1, YARD_LANE_LZ], [STAND_X[i], YARD_LANE_LZ]]);

export interface YardWayOut {
  /** From behind the stand (1 cell back) along the loading lane and onto the road … */
  head: Cell[];
  /** … where it joins the lane of these cells (the row's, then the route's). */
  cells: Cell[];
}

/** The way from stand `i` (the stop working `dir`) onto `route` (starting on the road row), or null (nowhere to go). */
export function yardWayOut(st: Station, route: readonly Cell[], i: number, dir: DepotDir): YardWayOut | null {
  if (route.length < 2) return null;
  const f = frame(st);
  const e = Math.round(worldToDepot(f, route[0][0], route[0][1])[0]);
  const [nx] = worldToDepot(f, route[1][0], route[1][1]);
  const leaves: DepotDir | 0 = nx < -0.5 ? -1 : nx > 5.5 ? 1 : 0;
  if (!leaves) return null;
  const from: Cell = [STAND_X[i] - 1, YARD_LANE_LZ], z = laneLz(leaves);
  if (leaves === dir) return { head: world(f, dir, [from, ...sCurve(STAND_X[YARD_STANDS - 1] + 0.05, YARD_LANE_LZ, 5.45, z)]), cells: route.slice() };
  const cells: Cell[] = [];
  for (let lx = dir > 0 ? 5 : 0; (e - lx) * leaves > 0; lx += leaves) cells.push(depotToWorld(f, lx, 5));
  return { head: world(f, dir, [from, ...uTurn(FAR - (z - YARD_LANE_LZ) / 2, YARD_LANE_LZ, z, 1)]), cells: [...cells, ...route] };
}

/** Is world point (x, z) where trucks coming in cross the inner lane (at the entrance of a stop working `dir`)? */
export function inYardCrossing(st: Station, dir: DepotDir, x: number, z: number): boolean {
  const [lx, lz] = worldToDepot(frame(st), x, z);
  const a = dir > 0 ? lx : 5 - lx;
  return a >= -0.45 && a <= 1.35 && lz >= 4.1 && lz <= 5.0;
}

/** Is world point (x, z) on the stop's road or yard row? */
export function inYardRows(st: Station, x: number, z: number): boolean {
  const [lx, lz] = worldToDepot(frame(st), x, z);
  return lx > -0.6 && lx < 5.6 && lz >= 3.5 && lz <= 5.5;
}
