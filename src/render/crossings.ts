/**
 * Where a track crosses a road, the road climbs over the rails: a long, even
 * rise up to the rail tops and down again (only drawn; the simulation is flat).
 * The road mesh, the trucks and the barriers all ask `roadRise`.
 */
import { CellType, cutAt, hwAt, type TerrainMap } from '../sim';
import { groundAtGrid, sampleTrack } from './railGeometry';

/** The road's surface over the crossing: this much over the track's height (the rails stand a hair prouder). */
const ON_TOP = 0.105;
/** The road's own surface over the ground (roadMesh `Y_TOP`). */
const ROAD = 0.024;
/** Level this far from the track's middle, back on the ground `RAMP` cells further. */
const LEVEL = 0.24, RAMP = 1.7;
const REACH = LEVEL + RAMP;

/** One track over one stretch of road: its points there (x, z, the road's height on it). */
type Track = Array<[number, number, number]>;

const known = new WeakMap<TerrainMap, Map<number, Track[]>>();

/** For every cell near a crossing: the tracks that lift the road there. */
function tracksOf(map: TerrainMap): Map<number, Track[]> {
  const had = known.get(map);
  if (had) return had;
  const near = new Map<number, Track[]>(), n = map.size;
  known.set(map, near);
  const onRoad = (x: number, z: number) => map.cells[x]?.[z] === CellType.Road && !cutAt(map, x, z) && hwAt(map, x, z) < 0;
  const add = (t: Track) => {
    const cells = new Set<number>(), r = Math.ceil(REACH);
    for (const [px, pz] of t) {
      const cx = Math.round(px), cz = Math.round(pz);
      for (let x = Math.max(0, cx - r); x <= Math.min(n - 1, cx + r); x++) for (let z = Math.max(0, cz - r); z <= Math.min(n - 1, cz + r); z++) cells.add(x * n + z);
    }
    for (const k of cells) {
      const l = near.get(k);
      if (l) l.push(t);
      else near.set(k, [t]);
    }
  };
  for (const e of map.railNet?.edges ?? []) {
    if (e.structure !== undefined) continue;
    let over = false;
    for (let i = 0; i + 3 < e.pts.length && !over; i += 2) {
      const l = Math.hypot(e.pts[i + 2] - e.pts[i], e.pts[i + 3] - e.pts[i + 1]), m = Math.max(1, Math.ceil(l * 3));
      for (let k = 0; k <= m && !over; k++) over = onRoad(Math.round(e.pts[i] + ((e.pts[i + 2] - e.pts[i]) * k) / m), Math.round(e.pts[i + 1] + ((e.pts[i + 3] - e.pts[i + 1]) * k) / m));
    }
    if (!over) continue;
    const s = sampleTrack(map, e.pts);
    let run: Track = [];
    for (let i = 0; i <= s.n; i++) {
      if (i < s.n && onRoad(Math.round(s.x[i]), Math.round(s.z[i]))) run.push([s.x[i], s.z[i], s.h[i] + ON_TOP]);
      else if (run.length) {
        add(run);
        run = [];
      }
    }
  }
  return near;
}

/** Is the road in cell (x, z) lifted anywhere? */
export function isLifted(map: TerrainMap, x: number, z: number): boolean {
  return tracksOf(map).has(x * map.size + z);
}

/** How much higher than usual the road is at grid point (x, z), in cells. */
export function roadRise(map: TerrainMap, x: number, z: number): number {
  const all = tracksOf(map).get(Math.round(x) * map.size + Math.round(z));
  if (!all) return 0;
  let low = 1, sum = 0, weight = 0;
  for (const t of all) {
    let d = Infinity, h = 0;
    for (const [px, pz, ph] of t) {
      const q = (px - x) ** 2 + (pz - z) ** 2;
      if (q < d) {
        d = q;
        h = ph;
      }
    }
    const u = Math.min(1, Math.max(0, (REACH - Math.sqrt(d)) / RAMP)), w = u * u * (3 - 2 * u);
    low *= 1 - w;
    sum += h * w;
    weight += w;
  }
  return weight > 0 ? Math.max(0, sum / weight - ROAD - groundAtGrid(map, x, z)) * (1 - low) : 0;
}
