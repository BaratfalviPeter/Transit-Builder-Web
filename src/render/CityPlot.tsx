/**
 * CityPlot — before the city is founded: its empty plot on the map, pegged
 * out, with a sign; then a building site that grows with what is brought there
 * (sim/CityDevelopment.ts `site`). One model, built anew a step at a time.
 */

import { useLayoutEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import { CellType, cityBounds, useCitySnapshot, type TerrainMap } from '../sim';
import { cached, kit } from '../town/models';
import { SITE_STEPS, board, crane, frame, hut, stack } from '../town/halls';
import { crate } from './modelParts';
import { Parts, rnd } from './modelKit';
import { CELL_STYLE } from './terrainStyle';

/** The plot, w × d cells round its middle, as far as `step`. */
const plot = cached((w: number, d: number, step: number) =>
  kit((k) => {
    const W = w / 2 - 0.12, D = d / 2 - 0.12, u = step / SITE_STEPS;
    k.box('#c9b27e', [0, 0.02, 0], [W * 2, 0.05, D * 2]);
    for (let i = 0; i < w * d * 1.6; i++) k.box(i % 2 ? '#bda571' : '#d4bf8d', [(rnd(i) - 0.5) * W * 1.86, 0.047, (rnd(i + 90) - 0.5) * D * 1.86], [0.3 + rnd(i + 3) * 0.5, 0.004, 0.2 + rnd(i + 5) * 0.3]);
    // Pegs and string all round.
    const n = [Math.round(w / 1.4), Math.round(d / 1.4)], pegs: Array<[number, number]> = [];
    for (let i = 0; i < n[0]; i++) pegs.push([-W + (2 * W * i) / n[0], -D]);
    for (let i = 0; i < n[1]; i++) pegs.push([W, -D + (2 * D * i) / n[1]]);
    for (let i = 0; i < n[0]; i++) pegs.push([W - (2 * W * i) / n[0], D]);
    for (let i = 0; i < n[1]; i++) pegs.push([-W, D - (2 * D * i) / n[1]]);
    pegs.forEach(([x, z], i) => {
      const q = pegs[(i + 1) % pegs.length];
      k.box('#fff6e2', [x, 0.16, z], [0.07, 0.32, 0.07]);
      k.box('#c8493a', [x, 0.34, z], [0.09, 0.09, 0.09]);
      k.bar('#fffaf0', [x, 0.27, z], [q[0], 0.27, q[1]], 0.02);
    });
    board(k, 0, 0.3, 0.4, 1.7);
    hut(k, W - 1.1, D - 0.9, -0.4, 0.8);
    if (!step) return;
    // The houses to be, in rows; the middle is left for the sign and the crane.
    const lots: Array<[number, number]> = [];
    for (let x = -W + 1; x <= W - 0.9; x += 1.75) for (let z = -D + 1; z <= D - 0.9; z += 1.75) if (Math.hypot(x, z) > 1.5 && !(x > W - 2.4 && z > D - 2) && !(x < -W + 2.4 && z > 0)) lots.push([x, z]);
    lots.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
    lots.forEach(([x, z], i) => {
      const stage = Math.min(2, Math.floor(u * 4.6 - (i / lots.length) * 2.6));
      if (stage >= 0) frame(k, x, z, stage, (i * Math.PI) / 2);
    });
    for (let i = 0; i < Math.round(6 * u); i++) stack(k, -W + 0.6 + (i % 3) * 0.6, D - 0.7 - Math.floor(i / 3) * 1.05, i);
    for (let i = 0; i < Math.round(9 * u); i++) crate(k, -W + 0.5 + (i % 3) * 0.36, 0.05 + Math.floor(i / 6) * 0.3, 0.4 + (Math.floor(i / 3) % 2) * 0.36, 0.3, 0);
    crane(k, 1.1, -1.1, 0.75);
  }));

export function CityPlot({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const { site } = useCitySnapshot();
  const box = useMemo(() => cityBounds(map), [map]);
  const step = site && box ? Math.round(site.done * SITE_STEPS) : -1;
  // (The shadow map is baked: ShadowController.)
  const gl = useThree((s) => s.gl);
  useLayoutEffect(() => {
    gl.shadowMap.needsUpdate = true;
  }, [gl, step]);
  if (!box || step < 0) return null;
  const half = (map.size - 1) / 2;
  return (
    <group position={[((box.x0 + box.x1) / 2 - half) * cellSize, CELL_STYLE[CellType.CityCenter].scaleY * cellSize, ((box.z0 + box.z1) / 2 - half) * cellSize]} scale={cellSize}>
      <Parts g={plot(box.x1 - box.x0 + 1, box.z1 - box.z0 + 1, step)} />
    </group>
  );
}
