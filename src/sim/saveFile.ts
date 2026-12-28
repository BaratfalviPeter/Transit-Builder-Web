/**
 * saveFile — the saved game as a file the player keeps, or sends to somebody.
 * The same data as the browser's own save (save.ts), as plain JSON, so an old
 * file loads as long as an old save does. A file may be anything, so it is
 * looked through before the running game is touched.
 */

import { CITY_LEVELS } from './cityLevels';
import { migrate, SAVE_VERSION, type SaveData } from './save';

/** What the player sees of a save before it replaces the running game. */
export interface SaveInfo {
  /** The game's date, "1974-05-12". */
  date: string;
  level: string;
  people: number;
  money: number;
  savedAt: number;
}

export function infoOf(s: SaveData): SaveInfo {
  return {
    date: new Date(s.game.dateMs).toISOString().slice(0, 10),
    level: CITY_LEVELS[s.city.level]?.name ?? CITY_LEVELS[0].name,
    people: Math.round(s.city.people),
    money: Math.round(s.game.money),
    savedAt: s.savedAt,
  };
}

export function saveFileName(s: SaveData): string {
  const { date, people } = infoOf(s);
  return `transit-builder-${date}-${people}-lakos.json`;
}

const NOT_ONE = 'Ez nem a játék mentése. A „Mentés fájlba” gombbal letöltött .json fájlt válaszd.';
const BROKEN = 'Ez a mentés sérült, nem lehet betölteni.';

/** The save in a file's text, brought up to date, or why it can't be loaded. */
export function readSaveFile(text: string): { save: SaveData; problem?: undefined } | { save?: undefined; problem: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { problem: NOT_ONE };
  }
  const r = raw as Partial<SaveData> | null;
  if (!r || typeof r !== 'object' || typeof r.version !== 'number' || !r.map || !r.game) return { problem: NOT_ONE };
  if (r.version > SAVE_VERSION) return { problem: 'Ez a mentés a játék egy újabb változatából való. Frissítsd az oldalt, és próbáld újra.' };
  try {
    const save = migrate(raw);
    if (!save) return { problem: BROKEN };
    const { size, cells } = save.map;
    const whole = Array.isArray(cells) && cells.length === size && cells.every((c) => Array.isArray(c) && c.length === size);
    if (!whole || !Array.isArray(save.lines) || !Number.isFinite(save.game.money) || !save.production) return { problem: BROKEN };
    infoOf(save); // (A date or a city that makes no sense throws here.)
    return { save };
  } catch {
    return { problem: BROKEN };
  }
}
