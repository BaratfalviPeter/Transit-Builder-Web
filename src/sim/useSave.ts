/**
 * SaveProvider — saving / loading the game (save.ts) in the browser:
 *   - on start: continue the stored game, if there is one;
 *   - autosave every AUTOSAVE_MS, and when the tab is hidden / closed;
 *   - `useSave()`: save now, load a game from a file (saveFile.ts), start a new
 *     game, when it was last saved.
 */

import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TRIAL_DATE, TRIAL_KEY, cityTrial } from './cityTrial';
import { cityWindow } from './cityWindow';
import { clearSave, keepBrokenSave, mapOf, readSave, writeSave, toSave, type SaveData, type SaveParts } from './save';
import { alertCenter } from './alerts';
import { guide } from './guide';
import { playTime } from './playTime';
import { useContracts } from './useContracts';
import { useCity } from './useCityDevelopment';
import { useGame } from './useGameState';
import { selection } from './selection';
import { useInteriorStore } from './useInterior';
import { cityBounds } from './terrain';
import { useTerrainStore } from './useTerrain';
import { useTransport } from './useTransport';

/** Real ms between autosaves. */
const AUTOSAVE_MS = 60_000;

export interface SaveApi {
  /** Save right now; false if the browser refused. */
  saveNow(): boolean;
  /** The game as it would be saved now (for the bug reports). */
  current(): SaveData;
  /** Go on with another game (one from a file); false: it couldn't be loaded, and the running game stays. */
  load(save: SaveData): boolean;
  /** Throw the current game away: a new map, empty network, starting money. */
  newGame(): void;
  /** Try out only the inside of the city (cityTrial.ts); `fresh`: a new one, not the last one. The game waits meanwhile. */
  enterTrial(fresh?: boolean): void;
  /** Back to the game as it was. */
  leaveTrial(): void;
  /** Real time of the last save / load (ms), or null. */
  lastSaved: number | null;
}

const Ctx = createContext<SaveApi | null>(null);

export function SaveProvider({ children }: { children: ReactNode }) {
  const terrain = useTerrainStore();
  const game = useGame();
  const transport = useTransport();
  const city = useCity();
  const interiors = useInteriorStore();
  const contracts = useContracts();
  const [lastSaved, setLastSaved] = useState<number | null>(null);

  const parts = useCallback(
    (): SaveParts => ({
      map: terrain.getMap(),
      lines: transport.getSnapshot().lines,
      game: game.exportState(),
      city: city.exportState(),
      production: interiors.production.exportState(),
      contracts: contracts.exportState(),
      guide: guide.exportState(),
      played: playTime.seconds(),
    }),
    [terrain, transport, game, city, interiors, contracts],
  );
  const current = useCallback(() => toSave(parts()), [parts]);

  const saveNow = useCallback(() => {
    // (The trial city has a place of its own: the player's save stays as it is.)
    if (cityTrial.on) return writeSave(parts(), TRIAL_KEY);
    const ok = writeSave(parts());
    if (ok) setLastSaved(Date.now());
    return ok;
  }, [parts]);

  const put = useCallback(
    (s: SaveData) => {
      terrain.load(mapOf(s));
      city.importState(s.city, terrain.getMap());
      transport.reset(s.lines);
      game.importState(s.game);
      interiors.production.importState(s.production);
      contracts.importState(s.contracts);
      guide.importState(s.guide);
      playTime.set(s.played);
    },
    [terrain, transport, game, city, interiors, contracts],
  );

  /** Close what shows the running game: another one comes. */
  const leave = useCallback(() => {
    interiors.close();
    cityWindow.set(null);
    selection.set(null);
    game.setActiveTool('select');
    alertCenter.reset();
  }, [interiors, game]);

  const load = useCallback(
    (save: SaveData) => {
      // (A copy: the running game goes on changing what it is made of.)
      const before = JSON.stringify(current());
      leave();
      try {
        put(save);
      } catch (e) {
        console.warn('A mentés nem tölthető be', e);
        put(JSON.parse(before) as SaveData);
        return false;
      }
      // (At once, so a reload goes on with this one.)
      saveNow();
      return true;
    },
    [current, leave, put, saveNow],
  );

  const newGame = useCallback(() => {
    clearSave();
    leave();
    terrain.regenerate({ size: terrain.getMap().size });
    city.reset(terrain.getMap());
    transport.reset([]);
    game.importState(null);
    interiors.production.importState(null);
    contracts.importState(null);
    guide.reset();
    playTime.set(0);
    setLastSaved(null);
  }, [terrain, transport, game, city, interiors, contracts, leave]);

  /** The player's game while the city is tried out. */
  const kept = useRef<string | null>(null);
  const enterTrial = useCallback(
    (fresh = false) => {
      if (!cityTrial.on) {
        kept.current = JSON.stringify(current());
        saveNow();
      }
      leave();
      cityTrial.start();
      city.trial = true;
      // (One from before the mixed rules isn't gone on with.)
      const old = fresh ? null : readSave(TRIAL_KEY), last = old?.city?.town?.mixed ? old : null;
      if (last) put(last);
      else {
        terrain.regenerate({ size: terrain.getMap().size });
        transport.reset([]);
        game.importState(null);
        game.importState({ ...game.exportState(), dateMs: TRIAL_DATE });
        interiors.production.importState(null);
        contracts.importState(null);
        guide.importState(undefined);
        playTime.set(0);
        city.startTrial(terrain.getMap());
        city.town.welcome();
      }
      game.setEndless();
      const box = cityBounds(terrain.getMap());
      if (box) interiors.open([box.x0, box.z0]);
    },
    [current, saveNow, leave, put, terrain, transport, game, interiors, contracts, city],
  );
  const leaveTrial = useCallback(() => {
    if (!cityTrial.on || !kept.current) return;
    saveNow();
    leave();
    cityTrial.stop();
    city.trial = false;
    put(JSON.parse(kept.current) as SaveData);
    kept.current = null;
  }, [saveNow, leave, put, city]);

  // Continue the stored game (once, on start).
  useEffect(() => {
    const s = readSave();
    if (!s) return;
    try {
      put(s);
      setLastSaved(s.savedAt);
    } catch (e) {
      // A broken save: drop it and start fresh rather than not starting at all.
      console.error('Hibás mentés, új játék indul', e);
      keepBrokenSave();
      newGame();
    }
  }, [put, newGame]);

  // Autosave: on a timer, and when the tab goes away.
  useEffect(() => {
    const id = setInterval(saveNow, AUTOSAVE_MS);
    const onHide = () => {
      if (document.visibilityState === 'hidden') saveNow();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', saveNow);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', saveNow);
    };
  }, [saveNow]);

  const api = useMemo(() => ({ saveNow, current, load, newGame, enterTrial, leaveTrial, lastSaved }), [saveNow, current, load, newGame, enterTrial, leaveTrial, lastSaved]);
  return createElement(Ctx.Provider, { value: api }, children);
}

export function useSave(): SaveApi {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSave must be used within a <SaveProvider>');
  return s;
}
