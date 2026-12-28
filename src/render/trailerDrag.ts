/**
 * The drawn trailer's heading: dragged behind the tractor like a real one, but
 * kept on the road (the simulation's own pose has it exactly on the lane).
 */

import { TRAILER_AXLE, type TruckPose } from '../sim';

/** The trailer may swing at most this far off the tractor's heading (no jackknife). */
const MAX_SWING = 1.25;
/**
 * Its axle runs at most this far off the lane (cells): it cuts the corner a
 * little, as trailers do, but its wheels steer along rather than over the grass.
 */
const MAX_CUT = 0.05;

export interface Drag { ax: number; az: number; hx: number; hz: number }

/**
 * The axle is pulled straight toward the fifth wheel (a tractrix), so in a
 * bend it cuts inside the tractor's track and swings back in line after it.
 * Backing up (or a jump — a new route, just shown) puts it back on the lane.
 */
export function trailerYaw(drag: { current: Drag | null }, p: TruckPose, backing: boolean): number {
  const L = TRAILER_AXLE;
  // Where it would be right on the lane.
  const lx = p.x - Math.cos(p.trailerYaw) * L, lz = p.z + Math.sin(p.trailerYaw) * L;
  const onLane = () => {
    drag.current = { ax: lx, az: lz, hx: p.x, hz: p.z };
    return p.trailerYaw;
  };
  const d = drag.current;
  if (!d || backing) return onLane();
  const mx = p.x - d.hx, mz = p.z - d.hz;
  // Jumped, or the hitch moves back toward the axle: off the drag.
  if (Math.hypot(mx, mz) > 0.6 || mx * (p.x - d.ax) + mz * (p.z - d.az) < -1e-4) return onLane();
  const pull = (ax: number, az: number) => {
    const yaw = Math.atan2(az - p.z, p.x - ax);
    d.ax = p.x - Math.cos(yaw) * L;
    d.az = p.z + Math.sin(yaw) * L;
    return yaw;
  };
  let yaw = pull(d.ax, d.az);
  const ox = d.ax - lx, oz = d.az - lz, off = Math.hypot(ox, oz);
  if (off > MAX_CUT) yaw = pull(lx + (ox / off) * MAX_CUT, lz + (oz / off) * MAX_CUT);
  // Not round past the tractor (a jackknife): clamp the swing.
  const turn = Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw));
  if (Math.abs(turn) > MAX_SWING) {
    yaw = p.yaw + Math.sign(turn) * MAX_SWING;
    d.ax = p.x - Math.cos(yaw) * L;
    d.az = p.z + Math.sin(yaw) * L;
  } else yaw = p.yaw + turn;
  d.hx = p.x;
  d.hz = p.z;
  return yaw;
}
