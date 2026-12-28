import { describe, expect, it } from 'vitest';
import { PoseGrid } from '../src/sim/poseGrid';
import type { TruckPose } from '../src/sim';
import { random } from './helpers/world';

describe('ki van a közelben', () => {
  it('ugyanazokat találja meg, mint ha mindenkit végignézne', () => {
    const rnd = random(7);
    const trucks = Array.from({ length: 80 }, (_, i) => ({ id: i + 1 }));
    const grid = new PoseGrid(trucks);
    const at = new Map<number, [number, number]>();
    for (let i = 0; i < 4000; i++) {
      const id = 1 + Math.floor(rnd() * 80);
      if (rnd() < 0.1) {
        grid.delete(id);
        at.delete(id);
      } else {
        const p: [number, number] = [rnd() * 70 - 3, rnd() * 70 - 3];
        grid.set(id, { x: p[0], z: p[1] } as TruckPose);
        at.set(id, p);
      }
      const x = rnd() * 70, z = rnd() * 70, r = rnd() * 7;
      const ids = grid.near(x, z, r).map((t) => t.id);
      expect(ids).toEqual([...new Set(ids)].sort((a, b) => a - b));
      for (const [k, q] of at) if (Math.hypot(q[0] - x, q[1] - z) <= r) expect(ids).toContain(k);
      for (const k of ids) expect(at.has(k)).toBe(true);
    }
  });
});
