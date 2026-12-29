/**
 * economy — the monthly running costs (the economic pressure).
 *
 *   - UPKEEP of the infrastructure, per month: road / rail per cell, stops,
 *     depots, signals, traffic controls, bridges / tunnels per spanned cell (UPKEEP);
 *   - RUNNING cost of the vehicles, per month: a truck, a locomotive and each
 *     wagon (RUNNING), booked to their line.
 *
 * Pure TypeScript. FinanceDriver (useFinance.ts) charges
 * them into GameState at every month's end (`closeMonth`).
 */

import { DIRT_WEAR } from './roads';
import { isDepot } from './depot';
import { OIL_START_BAYS, OIL_START_TRACKS, isOilLot, isRefinery } from './oilDepot';
import { LineWalker } from './railNet';
import { stopKind } from './stations';
import type { MonthRecord } from './GameState';
import { CellType, type TerrainMap } from './terrain';
import { DEFAULT_WAGONS, type Line } from './transport';

/** Monthly upkeep ($). */
export const UPKEEP = {
  roadCell: 1,
  /** A dirt road (roads.ts): cheap to keep. */
  dirtCell: 0.3,
  /** A motorway cell (one carriageway; highway.ts). */
  highwayCell: 4,
  railCell: 2,
  railStation: 50,
  truckStop: 25,
  depot: 300,
  oilDepot: 200,
  refinery: 300,
  /** Each truck bay / rail track beyond what a new depot has. */
  oilBay: 40,
  oilTrack: 60,
  pipeCell: 1,
  signal: 8,
  light: 15,
  roundabout: 15,
  bigRound: 40,
  sign: 3,
  bridgeCell: 6,
  tunnelCell: 10,
} as const;

/** Monthly running cost of a vehicle ($). */
export const RUNNING = { truck: 250, loco: 900, wagon: 90 } as const;

export interface UpkeepItem {
  label: string;
  count: number;
  /** Unit: 'cella' or 'db'. */
  unit: string;
  cost: number;
}

/** Itemised monthly upkeep of everything built on `map`. */
export function upkeepOf(map: TerrainMap): UpkeepItem[] {
  let road = 0, dirt = 0, motorway = 0;
  for (let x = 0; x < map.size; x++)
    for (let z = 0; z < map.size; z++) {
      if (map.cells[x][z] !== CellType.Road) continue;
      const k = x * map.size + z;
      if (map.highway?.has(k)) motorway++;
      else if (map.dirt?.has(k)) dirt++;
      else road++;
    }
  let rail = 0;
  for (const e of map.railNet?.edges ?? []) rail += new LineWalker(e.pts).total;
  let stations = 0, stops = 0, depots = 0, oil = 0, oilExtra = 0, refineries = 0, refExtra = 0;
  for (const s of map.stations ?? []) {
    if (isDepot(s)) depots++;
    else if (isOilLot(s)) {
      // The lot's extra bays / tracks.
      const extra =
        Math.max(0, (s.bays ?? OIL_START_BAYS) - OIL_START_BAYS) * UPKEEP.oilBay +
        Math.max(0, (s.tracks ?? OIL_START_TRACKS) - OIL_START_TRACKS) * UPKEEP.oilTrack;
      if (isRefinery(s)) {
        refineries++;
        refExtra += extra;
      } else {
        oil++;
        oilExtra += extra;
      }
    }
    else if (stopKind(s) === 'truck') stops++;
    else stations++;
  }
  let lights = 0, rounds = 0, signs = 0;
  for (const k of map.controls?.values() ?? []) {
    if (k === 'light') lights++;
    else if (k === 'roundabout') rounds++;
    else signs++;
  }
  const signals = map.signals?.length ?? 0;
  let bridge = 0, tunnel = 0;
  for (const s of map.structures ?? []) {
    const len = Math.abs(s.b[0] - s.a[0]) + Math.abs(s.b[1] - s.a[1]) - 1;
    if (s.kind === 'bridge') bridge += len;
    else tunnel += len;
  }
  const items: UpkeepItem[] = [
    { label: 'Főút', count: road, unit: 'cella', cost: road * UPKEEP.roadCell },
    { label: 'Földút', count: dirt, unit: 'cella', cost: dirt * UPKEEP.dirtCell },
    { label: 'Autópálya', count: motorway, unit: 'cella', cost: motorway * UPKEEP.highwayCell },
    { label: 'Sín', count: Math.round(rail), unit: 'cella', cost: rail * UPKEEP.railCell },
    { label: 'Vasútállomás', count: stations, unit: 'db', cost: stations * UPKEEP.railStation },
    { label: 'Kamionrakodó', count: stops, unit: 'db', cost: stops * UPKEEP.truckStop },
    { label: 'Raktár', count: depots, unit: 'db', cost: depots * UPKEEP.depot },
    { label: 'Olajdepó', count: oil, unit: 'db', cost: oil * UPKEEP.oilDepot + oilExtra },
    { label: 'Finomító', count: refineries, unit: 'db', cost: refineries * UPKEEP.refinery + refExtra },
    { label: 'Olajvezeték', count: map.pipes?.length ?? 0, unit: 'cella', cost: (map.pipes?.length ?? 0) * UPKEEP.pipeCell },
    { label: 'Jelző', count: signals, unit: 'db', cost: signals * UPKEEP.signal },
    { label: 'Nagy körforgalom', count: map.rounds?.length ?? 0, unit: 'db', cost: (map.rounds?.length ?? 0) * UPKEEP.bigRound },
    { label: 'Lámpa / körforgalom', count: lights + rounds, unit: 'db', cost: lights * UPKEEP.light + rounds * UPKEEP.roundabout },
    { label: 'Tábla', count: signs, unit: 'db', cost: signs * UPKEEP.sign },
    { label: 'Híd', count: bridge, unit: 'cella', cost: bridge * UPKEEP.bridgeCell },
    { label: 'Alagút', count: tunnel, unit: 'cella', cost: tunnel * UPKEEP.tunnelCell },
  ];
  return items.filter((i) => i.count > 0).map((i) => ({ ...i, cost: Math.round(i.cost) }));
}

/** Mean of the last closed months (≤ `months`): what came in, what every month takes, what is left for building. The chapters' rewards don't count. */
export function usualMonth(history: readonly MonthRecord[], months = 3): { months: number; income: number; costs: number; left: number } | null {
  const h = history.slice(-months);
  if (!h.length) return null;
  const mean = (f: (r: MonthRecord) => number) => h.reduce((a, r) => a + f(r), 0) / h.length;
  const income = mean((r) => r.cat.income - (r.rewards ?? 0));
  const costs = mean((r) => r.cat.upkeep + r.cat.running + r.cat.wages + r.cat.interest);
  return { months: h.length, income, costs, left: income - costs };
}

/** Monthly running cost of one line's vehicles. */
export function runningOf(line: Line, dirtShare = 0): number {
  // Trucks wear faster on dirt roads (`dirtShare`: TransportSim.dirtShare).
  if (line.kind === 'truck') return Math.round(line.vehicles * RUNNING.truck * (1 + DIRT_WEAR * dirtShare));
  return line.vehicles * (RUNNING.loco + (line.wagons ?? DEFAULT_WAGONS) * RUNNING.wagon);
}
