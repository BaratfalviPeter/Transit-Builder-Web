/**
 * The truck stop's yard: trucks back in to its numbered doors, like at the
 * freight depot. Outside the industry's side lie three rows — the ramp with
 * the building, the yard (loading bays), and the road (ordinary Road cells,
 * joined to the network at its two ENDS only: `yardFront` in stations.ts).
 *
 * It uses the depot's local frame (depot.ts), laid so that lz 3 is the ramp,
 * lz 4 the bays and lz 5 the road; lx 0…5 runs along the side. A truck comes
 * in at one end, stops past its bay (`dir` +1: heading +lx), backs in, and
 * later pulls out onward to the other end: straight out there if its route
 * goes that way, else round the turning loop (beside the last bay) and back.
 *
 * Stops built before yards existed (`Station.yard` unset) keep the old way:
 * trucks halt on the road row. Pure TypeScript.
 */

import { depotToWorld, worldToDepot, type DepotDir, type DepotRot } from './depot';
import { stationGeom, type Side, type Station } from './stations';

type Cell = [number, number];

export const hasYard = (st: Station): boolean => st.kind === 'truck' && !!st.yard;

/** Bay centres along the side (local lx) — the doors of TruckStopModel. */
export const YARD_BAY_LX: readonly number[] = [1.24, 2.08, 2.92, 3.76];
/** Local lz of the ramp's edge, where a backed-in trailer's rear stops. */
const RAMP_LZ = 3.54;
/** A truck's front (lane point) → the trailer's rear. */
const TRUCK_REAR = 0.85;
/** Where a bay's path starts (inside the ramp) and where it starts to turn (lz). */
const PATH_LZ = 3.3;
const TURN_LZ = 4.4;
/** Sideways reach of the turn, and how far past it a truck stands before backing in. */
const TURN = 0.6;
const CLEAR = 0.95;
/** The road's lanes (local lz): heading +lx / −lx (right-hand traffic). */
const laneLz = (dir: DepotDir) => (dir > 0 ? 5.2 : 4.8);

const ROT: Record<Side, DepotRot> = { S: 0, W: 1, N: 2, E: 3 };

/** The stop's local frame, as a (virtual) depot lot. */
function frame(st: Station): Station {
  const [px, pz] = stationGeom(st.anchor, st.side).platform[0];
  const anchor: Cell = st.side === 'S' ? [px, pz - 3] : st.side === 'N' ? [px, pz - 2] : st.side === 'W' ? [px - 2, pz] : [px - 3, pz];
  return { id: st.id, anchor, side: st.side, kind: 'depot', rot: ROT[st.side] };
}

const world = (f: Station, pts: Cell[]): Cell[] => pts.map(([lx, lz]) => depotToWorld(f, lx, lz));

/** Turn from a bay (heading out) onto the road's `dir` lane. */
function turnOut(bx: number, dir: DepotDir): Cell[] {
  const lz = laneLz(dir), out: Cell[] = [];
  for (let k = 0; k <= 8; k++) {
    const t = k / 8, u = 1 - t;
    out.push([bx + t * t * dir * TURN, u * u * TURN_LZ + 2 * u * t * lz + t * t * lz]);
  }
  return out;
}

/**
 * The turning loop at the `dir` end: off the `dir` lane, round to the left
 * through the yard row, and down onto the lane back (local lx, lz; clear of
 * the last bay's truck).
 */
export function yardLoop(dir: DepotDir): Cell[] {
  const R = 0.5, x0 = 4.87, z0 = 5.2 - R; // (for +1; mirrored for −1)
  const fall = Math.acos(1 - 0.6 / (2 * R)); // how far past its top it turns before easing onto the lane
  const out: Cell[] = [];
  for (let k = 0; k <= 16; k++) {
    const a = ((Math.PI + fall) * k) / 16;
    out.push([x0 + Math.sin(a) * R, z0 + Math.cos(a) * R]);
  }
  const [mx, mz] = out[out.length - 1];
  const cx = mx - Math.sin(fall) * R, cz = mz - Math.cos(fall) * R;
  for (let k = 1; k <= 6; k++) {
    const a = fall * (1 - k / 6);
    out.push([cx + Math.sin(a) * R, cz + Math.cos(a) * R]);
  }
  // At the other end the truck comes on the inner lane: the mirrored loop, driven the other way.
  return dir > 0 ? out : out.reverse().map(([x, z]): Cell => [5 - x, z]);
}

export interface YardWayIn {
  dir: DepotDir;
  /** The route's cells, carried on along the row to about the turn point … */
  cells: Cell[];
  /** … and how much longer (+) / shorter (−) than its last cell's centre the lane is. */
  trim: number;
  /** The bay's path (forward = leaving): it stands at sP before backing in, at sDock docked. */
  pts: Cell[];
  sP: number;
  sDock: number;
}

/** How a truck coming by `route` (ending on the road row) gets to bay `i` working `dir`, or null if it can't. */
export function yardWayIn(st: Station, route: readonly Cell[], i: number, dir: DepotDir): YardWayIn | null {
  const f = frame(st);
  const end = route[route.length - 1];
  const e = Math.round(worldToDepot(f, end[0], end[1])[0]);
  const prev = route.length > 1 ? worldToDepot(f, ...route[route.length - 2])[0] : e;
  // In at an end: only onward.
  if (dir > 0 ? prev > -0.5 : prev < 5.5) return null;
  const bx = YARD_BAY_LX[i];
  const tp = bx + dir * (TURN + CLEAR);
  if ((tp - e) * dir < 0.9 || tp < -0.4 || tp > 5.4) return null;
  const last = Math.round(tp);
  const cells = route.slice();
  for (let lx = e + dir; (last - lx) * dir >= 0; lx += dir) cells.push(depotToWorld(f, lx, 5));
  const pts: Cell[] = [[bx, PATH_LZ], ...turnOut(bx, dir), [tp, laneLz(dir)]];
  let sP = 0;
  for (let k = 1; k < pts.length; k++) sP += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  return { dir, cells, trim: (tp - last) * dir, pts: world(f, pts), sP, sDock: dockS };
}

/** Lane distance of a docked truck on its bay's path. */
const dockS = RAMP_LZ - PATH_LZ + TRUCK_REAR;

/** A bay's path for a truck that is simply there (a new one, docked): heading straight out. */
export function yardDocked(st: Station, i: number): { pts: Cell[]; sDock: number } {
  const bx = YARD_BAY_LX[i];
  return { pts: world(frame(st), [[bx, PATH_LZ], [bx, TURN_LZ + 0.1]]), sDock: dockS };
}

export interface YardWayOut {
  /** Along the row this way, out of the bay. */
  dir: DepotDir;
  /** From the ramp onto the road (and round the loop, if it goes back) … */
  head: Cell[];
  /** … of which this many points are the turn out of the bay … */
  turn: number;
  /** … where it joins the lane of these cells (the row's, then the route's). */
  cells: Cell[];
}

/**
 * The way from bay `i` onto `route` (starting on the road row), or null
 * (nowhere to go). `came`: which way the truck works through the yard — it
 * goes on that way (0, a new truck: the way its route leaves).
 */
export function yardWayOut(st: Station, route: readonly Cell[], i: number, came: DepotDir | 0): YardWayOut | null {
  if (route.length < 2) return null;
  const f = frame(st);
  const bx = YARD_BAY_LX[i];
  const e = Math.round(worldToDepot(f, route[0][0], route[0][1])[0]);
  const [nx] = worldToDepot(f, route[1][0], route[1][1]);
  const leaves: DepotDir | 0 = nx < -0.5 ? -1 : nx > 5.5 ? 1 : 0;
  if (!leaves) return null;
  // The door at the very end on the inner lane's side (dir −1) has no room for the loop:
  // the truck turns right there, straight onto the outer lane back.
  const dir = came < 0 && leaves > 0 && i === 0 ? leaves : came || leaves;
  const turn = [[bx, PATH_LZ] as Cell, ...turnOut(bx, dir)];
  const cells: Cell[] = [];
  const from = dir === leaves ? Math.round(bx) : dir > 0 ? 5 : 0;
  for (let lx = from; (e - lx) * leaves > 0; lx += leaves) cells.push(depotToWorld(f, lx, 5));
  return { dir, head: world(f, dir === leaves ? turn : [...turn, ...yardLoop(dir)]), turn: turn.length, cells: [...cells, ...route] };
}

/**
 * Is world point (x, z) where a truck working `dir` swings while backing into
 * bay `i`? `whole`: or anywhere on the stop's road and yard rows.
 */
export function inYardZone(st: Station, i: number, dir: DepotDir, x: number, z: number, whole = false): boolean {
  const [lx, lz] = worldToDepot(frame(st), x, z);
  const a = (lx - YARD_BAY_LX[i]) * dir;
  return (whole ? lx > -0.6 && lx < 5.6 : a >= -0.3 && a <= TURN + 0.3) && lz >= 3.9 && lz <= 5.5;
}
