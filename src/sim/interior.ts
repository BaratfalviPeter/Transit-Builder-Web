/**
 * What the industries deal in: the goods, what each industry takes in, their
 * names and icons — and the four directions of a build grid (see factory.ts,
 * the inside of a factory).
 *
 * Pure TypeScript.
 */

import { CellType } from './terrain';

/** Goods that are carried on the map. */
export type Item = 'ore' | 'crushed' | 'log' | 'plank' | 'oil' | 'goods' | 'fuel';

/** `value`: base delivery price per unit (see transport.ts). */
export const ITEMS: Record<Item, { label: string; icon: string; color: string; value: number }> = {
  ore: { label: 'Szén', icon: '🪨', color: '#3b3b3f', value: 13 },
  crushed: { label: 'Zúzott érc', icon: '🧱', color: '#9cc2de', value: 16 },
  log: { label: 'Rönk', icon: '🪵', color: '#7a5233', value: 8 },
  plank: { label: 'Deszka', icon: '🟫', color: '#d6a868', value: 17 },
  oil: { label: 'Olaj', icon: '🛢️', color: '#24262c', value: 20 },
  goods: { label: 'Áru', icon: '📦', color: '#e0782f', value: 30 },
  // Refined from oil at a refinery (refinery.ts); the city buys it.
  fuel: { label: 'Benzin', icon: '⛽', color: '#e8c547', value: 52 },
};

/** What each industry takes in through its gates (and pays for on delivery). */
export const ACCEPTS: Partial<Record<CellType, Item[]>> = {
  [CellType.Factory]: ['plank'],
  // Coal only: the oil goes to a refinery (oilDepot.ts) — petrol for the city.
  [CellType.PowerPlant]: ['ore', 'crushed'],
  // The city (its stops on the city square's sides): paid by its demand
  // (CityDevelopment.ts), not stocked.
  [CellType.CityCenter]: ['goods', 'plank', 'fuel'],
};

/** Industry icon (stop labels, line lists). */
export const INDUSTRY_ICON: Partial<Record<CellType, string>> = {
  [CellType.Mine]: '⛏️',
  [CellType.LumberMill]: '🪓',
  [CellType.OilRig]: '🛢️',
  [CellType.Factory]: '⚙️',
  [CellType.PowerPlant]: '⚡',
  [CellType.CityCenter]: '🏙️',
};

export const INDUSTRY_NAME: Partial<Record<CellType, string>> = {
  [CellType.Mine]: 'Bánya',
  [CellType.LumberMill]: 'Fatelep',
  [CellType.OilRig]: 'Olajfúró',
  [CellType.Factory]: 'Gyár',
  [CellType.PowerPlant]: 'Erőmű',
  [CellType.CityCenter]: 'Város',
};

/** Rotation: 0 = output towards +X (E), 1 = +Z (S), 2 = −X (W), 3 = −Z (N). */
export type Rot = 0 | 1 | 2 | 3;
export const ROT_DIR: ReadonlyArray<[number, number]> = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];
