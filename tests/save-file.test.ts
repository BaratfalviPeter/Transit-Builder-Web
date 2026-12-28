import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { infoOf, readSaveFile, SAVE_VERSION, saveFileName, type SaveData } from '../src/sim';
import { SLOW_MS, SpeedWatch, WARM_UP_MS } from '../src/render/speedWatch';

const sample = (v: number) => gunzipSync(readFileSync(new URL(`./fixtures/save-v${v}.json.gz`, import.meta.url))).toString();

describe('a mentés fájlban', () => {
  it('a letöltött játék ugyanaz marad', () => {
    const save = readSaveFile(sample(SAVE_VERSION)).save!;
    expect(readSaveFile(JSON.stringify(save)).save).toEqual(save);
    const info = infoOf(save);
    expect(info.people).toBe(Math.round(save.city.people));
    expect(saveFileName(save)).toBe(`transit-builder-${info.date}-${info.people}-lakos.json`);
  });
  it('régi mentés fájlból is betölthető', () => expect(readSaveFile(sample(1)).save?.version).toBe(SAVE_VERSION));
  it('más fájlra, újabb és sérült mentésre megmondja, mi a baj', () => {
    const broken = (change: (s: SaveData) => void) => {
      const s = JSON.parse(sample(SAVE_VERSION)) as SaveData;
      change(s);
      return readSaveFile(JSON.stringify(s)).problem;
    };
    for (const text of ['', 'szia', 'null', '[]', '{"version":2}']) expect(readSaveFile(text).problem).toMatch(/Ez nem a játék mentése/);
    expect(broken((s) => (s.version = SAVE_VERSION + 1))).toMatch(/újabb/);
    expect(broken((s) => s.map.cells.pop())).toMatch(/sérült/);
    expect(broken((s) => (s.game.dateMs = 'x' as never))).toMatch(/sérült/);
    expect(broken((s) => (s.city = null as never))).toMatch(/sérült/);
    expect(broken((s) => (s.lines = {} as never))).toMatch(/sérült/);
  });
});

describe('automatikus grafika', () => {
  /** Frames `gap(t)` ms apart for `ms`; when it was found slow. */
  const watch = (ms: number, gap: (t: number) => number, w = new SpeedWatch(), from = 0): number | null => {
    for (let t = from; t < from + ms; t += gap(t)) if (w.frame(t)) return t;
    return null;
  };
  it('ami elég gyors, azon nem változtat', () => {
    for (const ms of [8, 16.7, SLOW_MS - 2]) expect(watch(120_000, () => ms)).toBeNull();
  });
  it('ha tartósan akad, negyed percen belül szól', () => {
    for (const ms of [33, 100, 700]) {
      const at = watch(60_000, () => ms)!;
      expect(at).toBeGreaterThan(WARM_UP_MS + 8000);
      expect(at).toBeLessThan(22_000);
    }
  });
  it('a betöltés, egy-egy döccenés és egy rövid akadás nem számít', () => {
    expect(watch(120_000, (t) => (t < 5000 ? 200 : 16.7))).toBeNull();
    expect(watch(120_000, (t) => (Math.floor(t / 1000) % 4 ? 16.7 : 250))).toBeNull();
    expect(watch(120_000, (t) => (t % 30_000 > 25_000 ? 60 : 16.7))).toBeNull();
  });
  it('ha közben másik lapon volt, elölről kezdi', () => {
    const w = new SpeedWatch();
    expect(watch(12_000, () => 40, w)).toBeNull();
    expect(watch(12_000, () => 40, w, 60_000)).toBeNull();
  });
});
