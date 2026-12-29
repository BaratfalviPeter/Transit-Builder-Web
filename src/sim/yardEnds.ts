/**
 * The two ends of a truck stop's (or a freight depot's) one-way drive: trucks
 * come in at one and leave at the other, so a road must get to BOTH. Which of
 * them has none yet: for the signs on the map, the first chapters' road tasks
 * and the lines without a way. Pure TypeScript.
 */

import { depotEntrance, depotExit, driveCells, isDepot } from './depot';
import { roadLinked } from './highway';
import { diagLinked } from './roadDiag';
import type { Station } from './stations';
import type { TerrainMap } from './terrain';
import { hasYard, yardLot } from './truckYard';

export interface YardEnd {
  way: 'in' | 'out';
  /** Its last cell, and the step from it away from the drive: the road is to come from there. */
  at: readonly [number, number];
  away: readonly [number, number];
  /** A road gets to it. */
  joined: boolean;
}

/** Empty for stops without such a drive. */
export function yardEnds(map: TerrainMap, st: Station): YardEnd[] {
  if (!hasYard(st) && !isDepot(st)) return [];
  const lot = isDepot(st) ? st : yardLot(st), drive = driveCells(lot), own = new Set(drive.map(([x, z]) => `${x},${z}`));
  const [dx, dz] = [0, 1].map((i) => Math.sign(drive[1][i] - drive[0][i]));
  const joined = ([x, z]: readonly [number, number]) => {
    for (let i = -1; i <= 1; i++)
      for (let k = -1; k <= 1; k++) {
        if ((!i && !k) || own.has(`${x + i},${z + k}`)) continue;
        if (i && k ? diagLinked(map, x, z, x + i, z + k) : roadLinked(map, x, z, x + i, z + k)) return true;
      }
    return false;
  };
  const [a, b] = [depotEntrance(lot), depotExit(lot)];
  return [
    { way: 'in', at: a, away: [-dx, -dz], joined: joined(a) },
    { way: 'out', at: b, away: [dx, dz], joined: joined(b) },
  ];
}

/** "behajtójához", "be- és kihajtójához": the ends of this stop still without a road (null: none). */
export function openEnds(map: TerrainMap, st: Station): string | null {
  const open = yardEnds(map, st).filter((e) => !e.joined);
  if (!open.length) return null;
  return open.length > 1 ? 'be- és kihajtójához' : open[0].way === 'in' ? 'behajtójához' : 'kihajtójához';
}

/** Why a truck line has no way: the first of its stops with an end no road gets to. */
export function noWayHint(map: TerrainMap, stops: readonly number[]): string {
  const why = 'egyirányú, az egyik végén behajtanak, a másikon ki';
  for (const [i, id] of stops.entries()) {
    const st = map.stations?.find((s) => s.id === id), open = st && openEnds(map, st);
    if (open) return `${i === 0 || i === 4 ? 'Az' : 'A'} ${i + 1}. megálló ${open} még kell út: ${why}.`;
  }
  return 'A megállók végei be vannak kötve, de az utak nem érnek össze (oda és vissza is kell).';
}
