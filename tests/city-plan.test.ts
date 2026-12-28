/**
 * The city on the big map: every building stands on its own, none runs into
 * another, a street or a tree. Measured on the finished models.
 */

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ALLEY, EDGE, STREET, cityPlan, footprint, streetHalf, type Lot, type Rect } from '../src/render/city/plan';
import { lotModel } from '../src/render/city/houses';
import { LAPS, driveRound } from '../src/render/city/traffic';

/** The least that must be left between two buildings, roofs and awnings included. */
const GAP = 0.13;
const boxOf = (l: Lot): Rect => {
  const m = lotModel(l), box = new THREE.Box3();
  for (const g of [m.body, m.panes]) {
    if (!g) continue;
    g.computeBoundingBox();
    box.union(g.boundingBox!);
  }
  box.applyMatrix4(new THREE.Matrix4().makeRotationY((l.turn * Math.PI) / 2).setPosition(l.x, 0, l.z));
  return { x0: box.min.x, z0: box.min.z, x1: box.max.x, z1: box.max.z };
};
const apart = (a: Rect, b: Rect) => Math.max(a.x0 - b.x1, b.x0 - a.x1, a.z0 - b.z1, b.z0 - a.z1);
const name = (l: Lot) => `${l.kind} ${l.top} (${l.x.toFixed(2)}; ${l.z.toFixed(2)}) ${l.w.toFixed(2)}×${l.d.toFixed(2)}`;

describe('the city on the big map', () => {
  for (const level of [1, 2, 3, 4, 5])
    it(`level ${level}: no building runs into another`, () => {
      const wrong: string[] = [];
      for (const seed of [1, 5, 77]) {
        const { lots, trees } = cityPlan(level, seed), at = lots.map(boxOf), h = streetHalf(level);
        const square: Rect = { x0: -STREET + h, z0: -STREET + h, x1: STREET - h, z1: STREET - h };
        lots.forEach((l, i) => {
          const f = footprint(l), b = at[i];
          if (b.x0 < f.x0 - 1e-3 || b.z0 < f.z0 - 1e-3 || b.x1 > f.x1 + 1e-3 || b.z1 > f.z1 + 1e-3) wrong.push(`${name(l)} sticks out of its plot`);
          for (let j = i + 1; j < lots.length; j++) if (apart(b, at[j]) < GAP) wrong.push(`${name(l)} – ${name(lots[j])}: ${apart(b, at[j]).toFixed(2)}`);
          if (apart(b, square) < 0) wrong.push(`${name(l)} on the square`);
          for (const v of [-STREET, STREET])
            for (const r of [{ x0: -EDGE, x1: EDGE, z0: v - h, z1: v + h }, { z0: -EDGE, z1: EDGE, x0: v - h, x1: v + h }]) if (apart(b, r) < 0) wrong.push(`${name(l)} on a street`);
          if (Math.max(-b.x0, b.x1, -b.z0, b.z1) > 5.5) wrong.push(`${name(l)} off the plot`);
          for (const t of trees) if (apart(b, { x0: t.x - t.h * 0.3, x1: t.x + t.h * 0.3, z0: t.z - t.h * 0.3, z1: t.z + t.h * 0.3 }) < 0) wrong.push(`${name(l)} – tree`);
        });
      }
      expect(wrong).toEqual([]);
    });

  it('gets denser and higher level by level, and looks the same every time', () => {
    const size = (level: number) => cityPlan(level, 5).lots.reduce((a, l) => a + l.w * l.d * l.floors, 0);
    for (let l = 2; l <= 5; l++) expect(size(l)).toBeGreaterThan(size(l - 1) * 1.2);
    expect(cityPlan(4, 9)).toEqual(cityPlan(4, 9));
    expect(ALLEY).toBeGreaterThan(GAP);
  });

  it('the traffic keeps to the streets round the square, and nobody runs into anybody', () => {
    for (const level of [1, 3, 5])
      for (const [bus, tram] of [[false, false], [true, true]]) {
        const drivers = driveRound(level, bus, tram), h = streetHalf(level);
        for (let way = 0; way < 16; way += 0.05) {
          const at = drivers.map((d) => ({ ...d, ...LAPS[d.lap].at(d.s + way) }));
          at.forEach((a, i) => {
            const off = Math.min(Math.abs(Math.abs(a.x) - STREET), Math.abs(Math.abs(a.z) - STREET));
            expect(off).toBeLessThan(h - 0.06);
            for (const b of at.slice(i + 1)) if (a.kind !== 'tram' || b.kind !== 'tram') expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(a.lap === b.lap ? 0.44 : 0.2);
          });
        }
      }
  });
});
