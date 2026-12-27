import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { blockGeometry, edgeGeometry } from '../src/render/land/ground';
import { growTile } from '../src/render/land/plants';
import { BUSY, HOLE, Land, R, TOP, WATER_LEVEL, WET } from '../src/render/land/survey';
import { waterGeometry } from '../src/render/land/water';
import { CellType, HILL_STEP, TerrainStore, cornerHeightAt, findTrackPath } from '../src/sim';

const newMap = (seed: number) => new TerrainStore({ seed });

/** A long road somewhere on the map, built with the game's own planner. */
function buildRoad(t: TerrainStore, from: [number, number], to: [number, number]): number {
  const m = t.getMap();
  const free = ([x, z]: [number, number]): { x: number; z: number } => {
    for (let r = 0; r < 20; r++) for (let a = x - r; a <= x + r; a++) for (let b = z - r; b <= z + r; b++) if (m.cells[a]?.[b] === CellType.Empty) return { x: a, z: b };
    throw new Error('nincs szabad hely');
  };
  const { path } = findTrackPath(m, free(from), free(to), CellType.Road);
  t.buildPath(path);
  return path.length;
}

describe('a nagy térkép tája', () => {
  it('ahol áll valami, ott a talaj pontosan a szimulációé', () => {
    for (const seed of [3, 5]) {
      const t = newMap(seed);
      expect(buildRoad(t, [20, 20], [100, 100])).toBeGreaterThan(20);
      const map = t.getMap(), l = new Land(map), { S, N } = l;
      let busy = 0;
      for (let x = 0; x < S; x++) for (let z = 0; z < S; z++) {
        if (!(l.kind[x * S + z] & BUSY)) continue;
        busy++;
        for (const [a, b] of [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]]) {
          const k = a * R * N + b * R;
          expect(l.y[k]).toBeCloseTo(TOP + cornerHeightAt(map, a, b), 5);
          expect(l.px[k]).toBeCloseTo(a - S / 2, 5);
        }
      }
      expect(busy).toBeGreaterThan(300);
    }
  });

  it('a víz víz marad, a föld föld, bármilyen keskeny', () => {
    const t = newMap(4), m = t.getMap(), cells = m.cells.map((c) => [...c]);
    // A one cell wide canal, a one cell pond, and a one cell wide causeway across a lake.
    for (let z = 40; z < 60; z++) cells[60][z] = CellType.Water;
    cells[70][50] = CellType.Water;
    for (let x = 30; x < 40; x++) for (let z = 30; z < 40; z++) cells[x][z] = x === 35 ? CellType.Empty : CellType.Water;
    const heights = m.heights.map((h) => h.map(() => 0));
    const l = new Land({ ...m, cells, heights }), S = l.S;
    for (let x = 0; x < S; x++) for (let z = 0; z < S; z++) {
      const y = l.at(l.y, x - (S - 1) / 2, z - (S - 1) / 2);
      if (l.kind[x * S + z] & WET) expect(y).toBeLessThan(WATER_LEVEL);
      else expect(y).toBeGreaterThan(WATER_LEVEL);
    }
  });

  it('a sík rét sosem nyúlik a rá fektetett dolgok fölé', () => {
    const l = new Land(newMap(5).getMap());
    const flat = (x: number, z: number) => [0, 1].every((a) => [0, 1].every((b) => cornerHeightAt(l.map, x + a, z + b) === 0));
    for (let x = 6; x < l.S - 6; x++) for (let z = 6; z < l.S - 6; z++) {
      let level = true;
      for (let a = -4; a <= 4 && level; a++) for (let b = -4; b <= 4 && level; b++) level = flat(x + a, z + b);
      if (level) expect(l.at(l.y, x - 60, z - 60)).toBeLessThan(TOP + 0.045);
    }
  });

  it('szerkesztés után ugyanaz, mintha elölről számolná, és csak a környékét rajzolja újra', () => {
    const t = newMap(3), l = new Land(t.getMap());
    l.allDirty();
    expect(l.takeDirty().blocks.length).toBe(25);
    const same = () => {
      const fresh = new Land(t.getMap());
      for (const f of ['y', 'px', 'wet', 'wood', 'dust', 'kind'] as const) expect(Buffer.compare(Buffer.from(l[f].buffer), Buffer.from(fresh[f].buffer)), f).toBe(0);
    };
    buildRoad(t, [30, 30], [40, 34]);
    l.follow(t.getMap());
    const d = l.takeDirty();
    expect(d.blocks.length).toBeGreaterThan(0);
    expect(d.blocks.length).toBeLessThan(9);
    same();
    buildRoad(t, [10, 90], [110, 60]);
    l.follow(t.getMap());
    // Dig and raise: heights only, then water.
    const m = t.getMap(), cells: Array<{ x: number; z: number }> = [];
    for (let x = 50; x < 80 && cells.length < 12; x++) for (let z = 80; z < 100 && cells.length < 12; z++) if (m.cells[x][z] === CellType.Empty) cells.push({ x, z });
    t.terraformBatch(cells.map((c) => ({ ...c, delta: -HILL_STEP })));
    l.follow(t.getMap());
    expect(l.takeDirty().water).toBe(true);
    same();
    for (const { x, z } of cells.slice(0, 5)) t.bulldoze(x + 2, z);
    l.follow(t.getMap());
    same();
  });

  it('az egér oda talál, ahova mutat', () => {
    const l = new Land(newMap(5).getMap()), eye = new THREE.Vector3(70, 60, 45), dir = new THREE.Vector3();
    let hits = 0;
    for (let i = 0; i < 400; i++) {
      const x = ((i * 37) % 118) - 59, z = ((i * 53) % 118) - 59, at = new THREE.Vector3(x, l.top(x, z), z);
      dir.copy(at).sub(eye);
      const far = dir.length();
      dir.normalize();
      const d = l.hit(eye, dir);
      expect(d).not.toBeNull();
      // Nothing is behind the point aimed at; a hill may stand in front of it.
      expect(d!).toBeLessThan(far + 0.05);
      if (Math.abs(d! - far) < 0.05) hits++;
    }
    expect(hits).toBeGreaterThan(340);
    expect(l.hit(eye, dir.set(0, 1, 0))).toBeNull();
    expect(l.hit(new THREE.Vector3(200, 5, 0), dir.set(1, 0, 0))).toBeNull();
  });

  it('növény csak szabad helyen nő; a kivágott cellán nem marad fa', () => {
    const t = newMap(3);
    buildRoad(t, [20, 20], [100, 100]);
    const m = t.getMap(), wood: number[] = [];
    for (let x = 0; x < m.size; x++) for (let z = 0; z < m.size; z++) if (m.cells[x][z] === CellType.Forest && wood.length < 60) wood.push(x * m.size + z);
    for (const k of wood) t.bulldoze(Math.floor(k / m.size), k % m.size);
    const l = new Land(t.getMap()), S = l.S, cut = new Set(wood);
    let trees = 0;
    for (let i = 0; i < l.tiles * l.tiles; i++) for (const [sort, q] of growTile(l, i).at) for (let n = 0; n < q.m.length; n += 16) {
      const k = Math.round(q.m[n + 12] + (S - 1) / 2) * S + Math.round(q.m[n + 14] + (S - 1) / 2);
      expect([CellType.Empty, CellType.Forest, CellType.Hill, CellType.Water]).toContain(l.map.cells[Math.floor(k / S)][k % S]);
      if (['pineA', 'pineB', 'oakA', 'oakB', 'birch', 'bush'].includes(sort)) {
        trees++;
        expect(cut.has(k)).toBe(false);
      }
    }
    expect(trees).toBeGreaterThan(1500);
  });

  it('a hálók épek: nincs hibás szám, a bányánál lyuk van', () => {
    const l = new Land(newMap(5).getMap());
    const whole = (g: THREE.BufferGeometry) => {
      const p = g.getAttribute('position').array;
      expect(p.length).toBeGreaterThan(0);
      expect(p.every(Number.isFinite)).toBe(true);
      return p.length / 9;
    };
    let n = whole(edgeGeometry(l)) + whole(waterGeometry(l));
    for (let b = 0; b < l.blocks * l.blocks; b++) n += whole(blockGeometry(l, b));
    // Ground, water and the cut side together (the old ground alone was 175 000).
    expect(n).toBeLessThan(150_000);
    expect(l.kind.some((k) => k & HOLE)).toBe(true);
  });
});
