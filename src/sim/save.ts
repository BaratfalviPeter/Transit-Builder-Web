/**
 * save — the game as JSON in the browser (localStorage).
 *
 * Saved: the map with everything built on it (cells, heights, rail network,
 * stops, signals, traffic controls, cleared scenery), the lines, the money /
 * books / loan / date, the city and the stop stocks. NOT saved: where the
 * vehicles are — on loading they start again from their lines' stops.
 *
 * Pure TypeScript; the React side (useSave.ts) decides when to save / load.
 */

import type { ContractSave } from './contracts';
import type { HwDir } from './highway';
import { cityFromV1, type CitySave, type CitySaveV1 } from './CityDevelopment';
import type { GameSave } from './GameState';
import type { GuideSave } from './guide';
import type { ProductionSave } from './production';
import type { TerrainMap } from './terrain';
import type { ControlKind } from './traffic';
import type { Line } from './transport';

export const SAVE_KEY = 'transit-builder:save';
/** Bump when the format changes incompatibly, with a step in MIGRATIONS (below). */
export const SAVE_VERSION = 2;

/** The map as plain JSON (its Set / Map fields as arrays). */
type MapSave = Omit<TerrainMap, 'cleared' | 'controls' | 'dirt' | 'highway' | 'ramps' | 'roadDiag' | 'roadCut'> & {
  cleared?: number[];
  dirt?: number[];
  roadDiag?: number[];
  roadCut?: number[];
  highway?: Array<[number, HwDir]>;
  ramps?: number[];
  controls?: Array<[number, ControlKind]>;
};

export interface SaveData {
  version: number;
  /** Real time of the save (ms). */
  savedAt: number;
  map: MapSave;
  lines: Line[];
  game: GameSave;
  city: CitySave;
  production: ProductionSave;
  /** (Not in saves from before the contracts.) */
  contracts?: ContractSave;
  /** The first chapters (not in saves from before them: everything is open). */
  guide?: GuideSave;
  /** Real seconds played (playTime.ts; not in older saves). */
  played?: number;
}

export interface SaveParts {
  map: TerrainMap;
  lines: readonly Line[];
  game: GameSave;
  city: CitySave;
  production: ProductionSave;
  /** (Not in saves from before the contracts.) */
  contracts?: ContractSave;
  guide?: GuideSave;
  /** Real seconds played (playTime.ts; not in older saves). */
  played?: number;
}

export function toSave(p: SaveParts): SaveData {
  const { cleared, controls, dirt, highway, ramps, roadDiag, roadCut, ...rest } = p.map;
  return {
    version: SAVE_VERSION,
    savedAt: Date.now(),
    map: {
      ...rest,
      ...(cleared ? { cleared: [...cleared] } : {}),
      ...(controls ? { controls: [...controls] } : {}),
      ...(dirt?.size ? { dirt: [...dirt] } : {}),
      ...(highway?.size ? { highway: [...highway] } : {}),
      ...(roadDiag?.size ? { roadDiag: [...roadDiag] } : {}),
      ...(roadCut?.size ? { roadCut: [...roadCut] } : {}),
      ...(ramps?.size ? { ramps: [...ramps] } : {}),
    },
    lines: p.lines.slice(),
    game: p.game,
    city: p.city,
    production: p.production,
    ...(p.contracts ? { contracts: p.contracts } : {}),
    ...(p.guide ? { guide: p.guide } : {}),
    ...(p.played ? { played: p.played } : {}),
  };
}

/** The map of a save, with its Set / Map fields rebuilt. */
export function mapOf(s: SaveData): TerrainMap {
  const { cleared, controls, dirt, highway, ramps, roadDiag, roadCut, ...rest } = s.map;
  return {
    ...rest,
    ...(cleared ? { cleared: new Set(cleared) } : {}),
    ...(controls ? { controls: new Map(controls) } : {}),
    ...(dirt ? { dirt: new Set(dirt) } : {}),
    ...(highway ? { highway: new Map(highway) } : {}),
    ...(roadDiag ? { roadDiag: new Set(roadDiag) } : {}),
    ...(roadCut ? { roadCut: new Set(roadCut) } : {}),
    ...(ramps ? { ramps: new Set(ramps) } : {}),
  };
}

/** Write the save; false if the browser refused (storage full / blocked). */
export function writeSave(p: SaveParts, key = SAVE_KEY): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(toSave(p)));
    return true;
  } catch {
    return false;
  }
}

/**
 * How to turn a save of version `n` into one of version `n + 1`. When the
 * format changes: raise SAVE_VERSION, add the step here, and add a save of the
 * old version to tests/fixtures (tests/save.test.ts loads them all).
 */
export const MIGRATIONS: Readonly<Record<number, (old: SaveData) => SaveData>> = {
  // The city got levels (it grew by itself), and its chapter comes before the power's.
  1: (old) => {
    const g = old.guide, early = !!g && g.chapter < 2;
    const { halfAt, ...game } = old.game as GameSave & { halfAt?: number | null };
    return {
      ...old,
      city: cityFromV1(old.city as unknown as CitySaveV1, early, g?.got ?? {}),
      // (Before the lines inside, 5000 people were the goal.)
      game: { ...game, goalAt: halfAt === undefined ? null : game.goalAt },
      ...(g ? { guide: { ...g, chapter: [0, 1, 3, 2][g.chapter] ?? g.chapter } } : {}),
    };
  },
};

/** A parsed save brought up to version `to`; null if it isn't a save, or there is no way to (e.g. it's newer). */
export function migrate(raw: unknown, to = SAVE_VERSION, steps = MIGRATIONS): SaveData | null {
  let s = raw as SaveData | null;
  if (!s || typeof s !== 'object' || typeof s.version !== 'number') return null;
  while (s.version < to) {
    const step: ((old: SaveData) => SaveData) | undefined = steps[s.version];
    if (!step) return null;
    s = { ...step(s), version: s.version + 1 };
  }
  return s.version === to && s.map?.cells ? s : null;
}

/** The stored save (an older one brought up to date), or null (none, or unreadable: then a copy is put aside). */
export function readSave(key = SAVE_KEY): SaveData | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
    if (!raw) return null;
    const s = migrate(JSON.parse(raw));
    if (s) return s;
  } catch {
    /* unreadable, or no storage at all */
  }
  if (raw && key === SAVE_KEY) keepBrokenSave();
  return null;
}

/** Put a save that couldn't be loaded aside (one: the last), so a new game doesn't overwrite it for good. */
export function keepBrokenSave(): void {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) localStorage.setItem(`${SAVE_KEY}:broken`, raw);
  } catch {
    /* no room for a copy */
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    /* blocked storage: nothing to clear */
  }
}
