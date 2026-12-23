/**
 * The truck stop's yard: it works exactly like the freight depot (depot.ts).
 * Outside the industry's side lie three rows — the ramp with the building, the
 * yard (loading bays) and the drive (Road cells). The drive is one-way: the
 * player's road joins it at its two ENDS (`yardFront` in stations.ts), trucks
 * come in at one, back in to a numbered door, load, and leave by the other.
 * `Station.flip` turns the direction round.
 *
 * `yardLot(st)` is the stop as a (virtual) depot lot, laid so that lz 3 is the
 * ramp, lz 4 the bays and lz 5 the drive: the depot's paths, bays and rules all
 * take it. Stops built before yards existed (`Station.yard` unset) keep the
 * old way: trucks halt on the road row. Pure TypeScript.
 */

import { YARD_LX, type DepotRot } from './depot';
import { stationGeom, type Side, type Station } from './stations';

/** Loading bays (doors) of a truck stop. */
export const YARD_BAYS = YARD_LX.length;

export const hasYard = (st: Station): boolean => st.kind === 'truck' && !!st.yard;

const ROT: Record<Side, DepotRot> = { S: 0, W: 1, N: 2, E: 3 };
const lots = new WeakMap<Station, Station>();

/** A truck stop with a yard as the depot lot it works like. */
export function yardLot(st: Station): Station {
  let lot = lots.get(st);
  if (!lot) {
    const [px, pz] = stationGeom(st.anchor, st.side).platform[0];
    const anchor: [number, number] = st.side === 'S' ? [px, pz - 3] : st.side === 'N' ? [px, pz - 2] : st.side === 'W' ? [px - 2, pz] : [px - 3, pz];
    lots.set(st, (lot = { id: st.id, anchor, side: st.side, kind: 'depot', rot: ROT[st.side], yard: true, flip: st.flip }));
  }
  return lot;
}
