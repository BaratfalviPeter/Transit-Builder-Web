/**
 * The truck stop's yard: trucks back in to its numbered doors, like at the
 * freight depot. Outside the industry's side lie three rows — the ramp with
 * the building, the yard (loading bays), and the road (ordinary Road cells,
 * joined to the network at either end or from the front).
 *
 * It uses the depot's local frame (depot.ts), laid so that lz 3 is the ramp,
 * lz 4 the bays and lz 5 the road; lx 0…5 runs along the side. A truck comes
 * along the road, stops past its bay (`dir` +1: heading +lx), backs in, and
 * later pulls out toward wherever its route leaves the row.
 *
 * Stops built before yards existed (`Station.yard` unset) keep the old way:
 * trucks halt on the road row. Pure TypeScript.
 */

import { depotToWorld, worldToDepot, type DepotDir, type DepotRot } from './depot';
import { stationGeom, type Side, type Station } from './stations';

type Cell = [number, number];

export const hasYard = (st: Station): boolean => st.kind === 'truck' && !!st.yard;

/** Bay centres along the side (local lx) — the doors of TruckStopModel. */
export const YARD_BAY_LX: readonly number[] = [0.22, 1.34, 2.46, 3.58];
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

export interface YardWayIn {
  dir: DepotDir;
  /** Where it turns in from a road in front of the row (lx); null: in at an end. */
  front: number | null;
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
  // In at an end: only onward. From the front: either way.
  if ((prev < e - 0.5 && dir < 0) || (prev > e + 0.5 && dir > 0)) return null;
  const bx = YARD_BAY_LX[i];
  const tp = bx + dir * (TURN + CLEAR);
  if ((tp - e) * dir < 0.9 || tp < -0.4 || tp > 5.4) return null;
  const last = Math.round(tp);
  const cells = route.slice();
  for (let lx = e + dir; (last - lx) * dir >= 0; lx += dir) cells.push(depotToWorld(f, lx, 5));
  const pts: Cell[] = [[bx, PATH_LZ], ...turnOut(bx, dir), [tp, laneLz(dir)]];
  let sP = 0;
  for (let k = 1; k < pts.length; k++) sP += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  return { dir, front: Math.abs(prev - e) > 0.5 ? null : e, cells, trim: (tp - last) * dir, pts: world(f, pts), sP, sDock: dockS };
}

/** Lane distance of a docked truck on its bay's path. */
const dockS = RAMP_LZ - PATH_LZ + TRUCK_REAR;

/** A bay's path for a truck that is simply there (a new one, docked): heading straight out. */
export function yardDocked(st: Station, i: number): { pts: Cell[]; sDock: number } {
  const bx = YARD_BAY_LX[i];
  return { pts: world(frame(st), [[bx, PATH_LZ], [bx, TURN_LZ + 0.1]]), sDock: dockS };
}

export interface YardWayOut {
  /** Along the row this way — or 0: straight across, onto a road in front of the bay. */
  dir: DepotDir | 0;
  /** Where it turns off to a road in front of the row (lx); null: out at an end. */
  front: number | null;
  /** From the ramp onto the road … */
  head: Cell[];
  /** … where it joins the lane of these cells (the row's, then the route's). */
  cells: Cell[];
}

/** The way from bay `i` onto `route` (starting on the road row), or null (nowhere to go). */
export function yardWayOut(st: Station, route: readonly Cell[], i: number): YardWayOut | null {
  if (route.length < 2) return null;
  const f = frame(st);
  const bx = YARD_BAY_LX[i];
  const e = Math.round(worldToDepot(f, route[0][0], route[0][1])[0]);
  const [nx] = worldToDepot(f, route[1][0], route[1][1]);
  const dir: DepotDir | 0 = nx < -0.5 ? -1 : nx > 5.5 ? 1 : bx >= e + 1.1 ? -1 : bx <= e - 1.1 ? 1 : 0;
  if (dir === 0) {
    // An S across the road into the right lane of the road ahead.
    const x1 = e - 0.2, head: Cell[] = [[bx, PATH_LZ]];
    for (let k = 0; k <= 10; k++) {
      const t = k / 10, w = t * t * (3 - 2 * t);
      head.push([bx + (x1 - bx) * w, TURN_LZ + (5.48 - TURN_LZ) * t]);
    }
    return { dir, front: e, head: world(f, head), cells: route.slice() };
  }
  const cells: Cell[] = [];
  for (let lx = Math.round(bx); (e - lx) * dir > 0; lx += dir) cells.push(depotToWorld(f, lx, 5));
  return { dir, front: nx < -0.5 || nx > 5.5 ? null : e, head: world(f, [[bx, PATH_LZ], ...turnOut(bx, dir)]), cells: [...cells, ...route] };
}

/** Is world point (x, z) where a truck working `dir` swings while backing into bay `i`? */
export function inYardZone(st: Station, i: number, dir: DepotDir, x: number, z: number): boolean {
  const [lx, lz] = worldToDepot(frame(st), x, z);
  const a = (lx - YARD_BAY_LX[i]) * dir;
  return a >= -0.3 && a <= TURN + 0.3 && lz >= 3.9 && lz <= 5.5;
}
