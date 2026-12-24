import { readdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CellType,
  CityDevelopment,
  GameState,
  mapOf,
  migrate,
  PathPlan,
  planRail,
  readSave,
  SAVE_KEY,
  SAVE_VERSION,
  signalSpot,
  TerrainStore,
  toSave,
  upkeepOf,
  type SaveData,
  type Side,
  type TerrainMap,
} from '../src/sim';
import { ProductionSim } from '../src/sim/production';
import { count, random } from './helpers/world';
import { World } from './helpers/watch';

const DAY = 864e5;

/** A real map with a bit of everything built on it at random. */
function busyMap(seed: number): TerrainStore {
  const store = new TerrainStore({ seed });
  const n = store.getMap().size;
  const rnd = random(seed);
  const spot = () => ({ x: 8 + Math.floor(rnd() * (n - 16)), z: 8 + Math.floor(rnd() * (n - 16)) });
  const near = (v: number) => Math.max(5, Math.min(n - 6, v + Math.floor(rnd() * 40 - 20)));
  for (let i = 0; i < 80; i++) {
    const m = store.getMap(), a = spot(), b = { x: near(a.x), z: near(a.z) };
    const k = i % 8;
    if (k < 3) {
      const p = new PathPlan();
      if (!p.drawBegin(m, a, CellType.Road)) continue;
      p.drawTo(m, b);
      const r = p.getSnapshot();
      if (!r.blocked && r.previewPath.length > 1) store.buildPath(r.previewPath, k ? 'main' : 'dirt', r.spans);
    } else if (k === 3) {
      const p = planRail(m, a, b);
      if (!p.blocked) store.buildRail(p);
    } else if (k === 4) store.buildRound(a.x, a.z);
    else if (k === 5) {
      for (let u = 0; u < 60; u++) {
        const p = spot();
        if (u % 2 ? store.buildDepot(p.x, p.z, 0) : store.buildOilDepot(p.x, p.z, 1, 'refinery')) break;
      }
    } else if (k === 6) {
      for (let u = 0; u < 200; u++) {
        const p = spot();
        const s = signalSpot(m, p.x, p.z);
        if (s && !s.problem && store.placeSignal(p.x, p.z)) break;
      }
    } else {
      const industries = [CellType.LumberMill, CellType.Factory, CellType.Mine, CellType.PowerPlant];
      m.cells.forEach((r, x) =>
        r.forEach((c, z) => {
          if (industries.includes(c) && rnd() < 0.3) store.buildStation([x, z], 'NSWE'[Math.floor(rnd() * 4)] as Side, rnd() < 0.5 ? 'truck' : 'rail', 1);
        }),
      );
    }
  }
  const depot = store.getMap().stations?.find((s) => s.kind === 'depot');
  if (depot) store.setDepotLimit(depot.id, 'goods', 120);
  return store;
}

/** The map's fields that hold something (an empty Set and a missing one are the same). */
const filled = (m: TerrainMap) => Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined && (v as { size?: number })?.size !== 0));

const fixtures = readdirSync(new URL('./fixtures', import.meta.url)).filter((f) => /^save-v\d+.*\.json\.gz$/.test(f));
const load = (f: string): SaveData => JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/${f}`, import.meta.url))).toString());

describe('mentés', () => {
  it.each([2, 5])('kimentve és visszatöltve ugyanaz a játék (%i-as térkép)', (seed) => {
    const store = busyMap(seed);
    const map = store.getMap();
    expect(count(map, CellType.Road)).toBeGreaterThan(50);
    expect(map.stations!.length).toBeGreaterThan(3);
    const game = new GameState(50_000);
    game.spend(1234);
    game.earn(777, 3);
    game.borrow();
    game.closeMonth({ upkeep: 5, running: 6, lineCost: { 3: 6 } });
    const city = new CityDevelopment(map);
    for (let d = 1; d < 70; d++) city.advance(1, Date.UTC(1970, 0, 1) + d * DAY, random(d));
    const prod = new ProductionSim();
    for (let i = 0; i < 200; i++) prod.tick(0.5, [], map);
    prod.closeMonth();

    const text = JSON.stringify(toSave({ map, lines: [], game: game.exportState(), city: city.exportState(), production: prod.exportState() }));
    const s = migrate(JSON.parse(text))!;
    const back = new TerrainStore({ seed: 99 });
    back.load(mapOf(s));
    expect(filled(mapOf(s))).toEqual(filled(map));
    expect(upkeepOf(back.getMap())).toEqual(upkeepOf(map));
    const g2 = new GameState(1);
    g2.importState(s.game);
    expect(g2.exportState()).toEqual(game.exportState());
    const c2 = new CityDevelopment(back.getMap());
    c2.importState(s.city, back.getMap());
    expect(c2.exportState()).toEqual(city.exportState());
    const p2 = new ProductionSim();
    p2.importState(s.production);
    expect(JSON.parse(JSON.stringify(p2.exportState()))).toEqual(s.production);
  });

  it('ugyanaz a mag ugyanazt a térképet adja', () => {
    const [a, b, c] = [7, 7, 8].map((seed) => new TerrainStore({ seed }).getMap());
    expect(a.cells).toEqual(b.cells);
    expect(a.heights).toEqual(b.heights);
    expect(a.cells).not.toEqual(c.cells);
  });

  // Saves made by earlier versions of the game: players' games must go on loading.
  it('van minta a mostani mentésformátumból', () => {
    expect(fixtures.some((f) => f.startsWith(`save-v${SAVE_VERSION}`))).toBe(true);
  });

  it.each(fixtures)('régi mentés betöltődik, és a járatai járnak: %s', (f) => {
    const s = migrate(load(f))!;
    expect(s).not.toBeNull();
    const store = new TerrainStore({ seed: 1 });
    store.load(mapOf(s));
    const w = new World(store);
    w.prod.importState(s.production);
    w.sim.reset(s.lines);
    new CityDevelopment(store.getMap()).importState(s.city, store.getMap());
    const game = new GameState(1);
    game.importState(s.game);
    expect(game.getMoney()).toBe(s.game.money);
    w.run(120);
    expect(w.sim.getSnapshot().noRoute).toEqual([]);
    expect(Object.keys(w.report.payments).length).toBeGreaterThan(0);
    expect(w.report.faults).toEqual([]);
  });

  it('a régebbi formátumot lépésenként alakítja át, az ismeretlent nem fogadja el', () => {
    const old = { version: 1, savedAt: 0, map: { cells: [[0]] } } as unknown as SaveData;
    const steps = {
      1: (s: SaveData) => ({ ...s, savedAt: s.savedAt + 1 }),
      2: (s: SaveData) => ({ ...s, savedAt: s.savedAt + 10 }),
    };
    expect(migrate(old, 3, steps)).toMatchObject({ version: 3, savedAt: 11 });
    expect(migrate(old, 4, steps)).toBeNull();
    expect(migrate({ ...old, version: 9 }, 3, steps)).toBeNull();
    for (const bad of [null, 5, 'x', {}, { version: SAVE_VERSION }]) expect(migrate(bad)).toBeNull();
  });
});

describe('a böngésző tárolója', () => {
  const data = new Map<string, string>();
  beforeEach(() => {
    data.clear();
    vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v), removeItem: (k: string) => data.delete(k) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('jó mentést visszaad, és nem tesz félre másolatot', () => {
    data.set(SAVE_KEY, JSON.stringify(load(fixtures[0])));
    expect(readSave()?.version).toBe(SAVE_VERSION);
    expect(data.size).toBe(1);
  });

  it.each(['{ sérült', JSON.stringify({ version: 999, map: { cells: [] } })])('amit nem tud betölteni, azt félreteszi: %s', (raw) => {
    data.set(SAVE_KEY, raw);
    expect(readSave()).toBeNull();
    expect(data.get(`${SAVE_KEY}:broken`)).toBe(raw);
  });
});
