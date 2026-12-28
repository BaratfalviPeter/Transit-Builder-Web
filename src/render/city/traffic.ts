/**
 * The traffic on the city's streets on the big map: two rings round the square,
 * one in each direction, everybody equally fast. The rings never cross, so
 * nobody can run into anybody.
 */

import { rnd } from '../modelKit';
import { BEND, LANE } from './scenery';
import { STREET } from './plan';

export interface Driver { kind: 'car' | 'bus' | 'tram'; lap: 'in' | 'out'; s: number }
interface Place { x: number; z: number; yaw: number }

/** A square ring with round corners: half its side, the radius of the corners; `back`: the other way round. */
function ring(half: number, r: number, back: boolean): { length: number; at: (s: number) => Place } {
  const side = 2 * (half - r), arc = (Math.PI / 2) * r, length = 4 * (side + arc);
  return {
    length,
    at(way) {
      let s = (back ? -way : way) % length;
      if (s < 0) s += length;
      const q = Math.min(3, Math.floor(s / (side + arc)));
      s -= q * (side + arc);
      // Along the south side to the west, and round the corner; then turned for the other sides.
      const a = Math.max(0, s - side) / r;
      let x = s < side ? half - r - s : -(half - r) - Math.sin(a) * r, z = s < side ? half : half - r + Math.cos(a) * r;
      let hx = -Math.cos(a), hz = -Math.sin(a);
      for (let i = 0; i < q; i++) [x, z, hx, hz] = [-z, x, -hz, hx];
      return { x, z, yaw: Math.atan2(-hz, hx) + (back ? Math.PI : 0) };
    },
  };
}
export const LAPS = { in: ring(STREET - LANE, BEND, false), out: ring(STREET + LANE, BEND + 2 * LANE, true) };

/** How far apart they are at least (the longest, a bus, is 0.43). */
const APART = 0.62;
/** A tram's cars, coupled. */
const COUPLED = 0.35;

/** Who drives: more cars at every level; a bus and a tram if there are lines. */
export function driveRound(level: number, bus: boolean, tram: boolean): Driver[] {
  const out: Driver[] = [], cars = [0, 1, 2, 4, 5, 6][level];
  for (const lap of ['in', 'out'] as const) {
    let s = 0;
    if (tram && lap === 'in') {
      for (let i = 0; i < 3; i++) out.push({ kind: 'tram', lap, s: i * COUPLED });
      s = 2 * COUPLED + APART;
    }
    const n = cars + (bus ? 1 : 0), room = LAPS[lap].length - s, step = room / n;
    for (let i = 0; i < n; i++) out.push({ kind: bus && i === Math.floor(n / 2) ? 'bus' : 'car', lap, s: s + i * step + rnd(i + level) * Math.max(0, step - APART) * 0.6 });
  }
  return out;
}
