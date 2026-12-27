/**
 * Land — the look of the big map's ground, worked out from the simulation's
 * terrain (pure data, no three.js scene; everything in cell units).
 *
 * A grid of vertices, two per cell. Wherever something stands on the ground
 * (roads, rails, stations, buildings, tunnels, pipes) the surface is EXACTLY
 * the simulation's (`cornerHeightAt`), so those sit flush. Everywhere else it
 * is only drawn: shores are rounded, hills softened, high mountains craggy.
 *
 * `follow(map)` compares the new map with the last one and works out again
 * only the 24×24 cell blocks an edit touches; `takeDirty()` tells the renderer
 * which ones those are.
 */
import { CellType as T, approachOf, cornerHeightAt, industryAnchorOf, interiorOf, structureOnGround, trenchAt, tunnelPart, type TerrainMap } from '../../sim';
import { CELL_STYLE } from '../terrainStyle';

/** The flat ground's height. */
export const TOP = CELL_STYLE[T.Empty].scaleY;
/** The one height of all water: a little below the ground. */
export const WATER_LEVEL = TOP - 0.2;
/** Vertices per cell. */
export const R = 2;
/** A block of ground (one mesh) and a tile of plants, in cells. */
export const BLOCK = 24;
export const TILE = 12;
/** How far (cells) an edit changes its surroundings. */
const REACH = 3;
const PAD = 5;

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const ease = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, u: number) => a + (b - a) * u;

/** Deterministic 0..1 number of an integer pair + salt. */
export function hash(a: number, b: number, salt: number): number {
  let h = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(salt, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/** Smooth noise, 0..1. */
export function noise(x: number, y: number, salt: number): number {
  const X = Math.floor(x), Y = Math.floor(y), u = ease(0, 1, x - X), v = ease(0, 1, y - Y);
  return mix(mix(hash(X, Y, salt), hash(X + 1, Y, salt), u), mix(hash(X, Y + 1, salt), hash(X + 1, Y + 1, salt), u), v);
}
export const cloudy = (x: number, y: number, salt: number) => noise(x, y, salt) * 0.55 + noise(x * 2.1, y * 2.1, salt + 1) * 0.3 + noise(x * 4.3, y * 4.3, salt + 2) * 0.15;

/** Does (x, z) belong to a mine's lot? The ground is open there: the model brings its own pit. */
export function isMineLot(map: TerrainMap, x: number, z: number): boolean {
  const t = map.cells[x][z];
  if (t !== T.Mine && t !== T.IndustryLot) return false;
  const a = industryAnchorOf(map, x, z);
  return a !== null && map.cells[a[0]][a[1]] === T.Mine;
}
/** Does (x, z) belong to the oil rig's lot (open water)? */
export function isOffshoreLot(map: TerrainMap, x: number, z: number): boolean {
  const t = map.cells[x][z];
  if (t !== T.OilRig && t !== T.IndustryLot) return false;
  const a = industryAnchorOf(map, x, z);
  return a !== null && map.cells[a[0]][a[1]] === T.OilRig;
}

/** What a cell is to the ground (bits). */
export const BUSY = 1, WET = 2, WOOD = 4, HOLE = 8, PAVED = 16, BUILT = 32;

function kindOf(map: TerrainMap, x: number, z: number, pipes: ReadonlySet<number>): number {
  const t = map.cells[x][z];
  if (t === T.Water || isOffshoreLot(map, x, z)) return WET | (structureOnGround(map, x, z) && trenchAt(map, x, z) ? HOLE : 0);
  let k = t === T.Forest ? WOOD : 0;
  const part = tunnelPart(map, x, z);
  if (isMineLot(map, x, z) || trenchAt(map, x, z) || part === 'cut') k |= HOLE;
  const built = !(t === T.Empty || t === T.Forest || t === T.Hill) || structureOnGround(map, x, z);
  if (built) k |= BUSY | (t === T.CityCenter ? PAVED : BUILT);
  if (part === 'covered' || pipes.has(x * map.size + z)) k |= BUSY;
  return k;
}

/** Smooths an w×h window of values in place (each pass spreads one vertex further). */
function blur(a: Float32Array, w: number, h: number, passes: number): Float32Array {
  const q = new Float32Array(w * h);
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < w; i++) {
      const up = Math.max(0, i - 1) * h, at = i * h, down = Math.min(w - 1, i + 1) * h;
      for (let j = 0; j < h; j++) q[at + j] = (a[up + j] + 2 * a[at + j] + a[down + j]) / 4;
    }
    for (let i = 0; i < w; i++) {
      const at = i * h;
      for (let j = 0; j < h; j++) a[at + j] = (q[at + Math.max(0, j - 1)] + 2 * q[at + j] + q[at + Math.min(h - 1, j + 1)]) / 4;
    }
  }
  return a;
}

export interface Dirty {
  blocks: number[];
  tiles: number[];
  /** The water's outline or the depth under it changed. */
  water: boolean;
  /** The ground along the map's edge changed. */
  edge: boolean;
}

export class Land {
  readonly S: number;
  /** Vertices along a side. */
  readonly N: number;
  readonly seed: number;
  /** Blocks / tiles along a side (the last one takes the rest). */
  readonly blocks: number;
  readonly tiles: number;
  map: TerrainMap;
  /** Per vertex (i along x · N + j along z): height, place, and how much water / forest / trodden earth is around. */
  readonly y: Float32Array;
  readonly px: Float32Array;
  readonly pz: Float32Array;
  readonly wet: Float32Array;
  readonly wood: Float32Array;
  readonly dust: Float32Array;
  /** Per cell (x · S + z). */
  readonly kind: Uint8Array;
  highest = 1;
  private pipes: ReadonlySet<number>;
  private readonly dirtyBlocks = new Set<number>();
  private readonly dirtyTiles = new Set<number>();
  private dirtyWater = false;
  private dirtyEdge = false;

  constructor(map: TerrainMap) {
    this.map = map;
    this.S = map.size;
    this.N = map.size * R + 1;
    this.seed = map.seed;
    this.blocks = Math.max(1, Math.floor(map.size / BLOCK));
    this.tiles = Math.max(1, Math.floor(map.size / TILE));
    const n = this.N * this.N;
    this.y = new Float32Array(n);
    this.px = new Float32Array(n);
    this.pz = new Float32Array(n);
    this.wet = new Float32Array(n);
    this.wood = new Float32Array(n);
    this.dust = new Float32Array(n);
    this.kind = new Uint8Array(map.size * map.size);
    this.pipes = new Set(map.pipes ?? []);
    for (let x = 0; x < this.S; x++) for (let z = 0; z < this.S; z++) this.kind[x * this.S + z] = kindOf(map, x, z, this.pipes);
    for (let b = 0; b < this.blocks * this.blocks; b++) this.shape(b);
    this.measure();
  }

  /** Everything has to be drawn (a new renderer). */
  allDirty(): void {
    for (let b = 0; b < this.blocks * this.blocks; b++) this.dirtyBlocks.add(b);
    for (let t = 0; t < this.tiles * this.tiles; t++) this.dirtyTiles.add(t);
    this.dirtyWater = this.dirtyEdge = true;
  }

  /** The cells of a block / tile: [x0, z0, x1, z1), `count` of them along a side. */
  static cells(i: number, count: number, step: number, S: number): [number, number, number, number] {
    const a = Math.floor(i / count), b = i % count;
    return [a * step, b * step, a === count - 1 ? S : (a + 1) * step, b === count - 1 ? S : (b + 1) * step];
  }

  /** The renderer takes over what has to be drawn again. */
  takeDirty(): Dirty {
    const d: Dirty = { blocks: [...this.dirtyBlocks], tiles: [...this.dirtyTiles], water: this.dirtyWater, edge: this.dirtyEdge };
    this.dirtyBlocks.clear();
    this.dirtyTiles.clear();
    this.dirtyWater = this.dirtyEdge = false;
    return d;
  }

  /** Follows an edit of the map. */
  follow(map: TerrainMap): void {
    const prev = this.map;
    if (prev === map) return;
    this.map = map;
    const { S } = this, changed: number[] = [];
    for (let x = 0; x < S; x++) {
      const c = map.cells[x], pc = prev.cells[x], h = map.heights[x], ph = prev.heights[x];
      if (c === pc && h === ph) continue;
      for (let z = 0; z < S; z++) if (c[z] !== pc[z] || h[z] !== ph[z]) changed.push(x * S + z);
    }
    if (map.cleared !== prev.cleared) {
      for (const k of map.cleared ?? []) if (!prev.cleared?.has(k)) changed.push(k);
      for (const k of prev.cleared ?? []) if (!map.cleared?.has(k)) changed.push(k);
    }
    if (map.pipes !== prev.pipes) {
      const now = new Set(map.pipes ?? []);
      for (const k of now) if (!this.pipes.has(k)) changed.push(k);
      for (const k of this.pipes) if (!now.has(k)) changed.push(k);
      this.pipes = now;
    }
    if (map.structures !== prev.structures) {
      const was = new Set(prev.structures ?? []), is = new Set(map.structures ?? []);
      for (const s of new Set([...was, ...is])) {
        if (was.has(s) && is.has(s)) continue;
        for (const [x, z] of [s.a, s.b, ...interiorOf(s), ...approachOf(s)]) if (x >= 0 && z >= 0 && x < S && z < S) changed.push(x * S + z);
      }
    }
    if (!changed.length) return;
    const near = new Uint8Array(S * S);
    for (const k of changed) {
      const x = Math.floor(k / S), z = k % S;
      for (let a = Math.max(0, x - REACH); a <= Math.min(S - 1, x + REACH); a++) near.fill(1, a * S + Math.max(0, z - REACH), a * S + Math.min(S - 1, z + REACH) + 1);
    }
    const blocks = new Set<number>();
    for (let x = 0; x < S; x++) for (let z = 0; z < S; z++) {
      if (!near[x * S + z]) continue;
      const k = kindOf(map, x, z, this.pipes);
      if ((k | this.kind[x * S + z]) & WET) this.dirtyWater = true;
      if (x === 0 || z === 0 || x === S - 1 || z === S - 1) this.dirtyEdge = true;
      this.kind[x * S + z] = k;
      blocks.add(Math.min(this.blocks - 1, Math.floor(x / BLOCK)) * this.blocks + Math.min(this.blocks - 1, Math.floor(z / BLOCK)));
      this.dirtyTiles.add(Math.min(this.tiles - 1, Math.floor(x / TILE)) * this.tiles + Math.min(this.tiles - 1, Math.floor(z / TILE)));
    }
    for (const b of blocks) {
      this.shape(b);
      this.dirtyBlocks.add(b);
    }
    this.measure();
  }

  private measure(): void {
    let top = 0;
    for (const h of this.y) if (h > top) top = h;
    this.highest = top;
  }

  /** Works out the vertices of one block. */
  private shape(block: number): void {
    const { S, N, map, seed, kind } = this, last = N - 1;
    const [x0, z0, x1, z1] = Land.cells(block, this.blocks, BLOCK, S);
    // The window: the block's vertices, and enough around them for the smoothing.
    const i0 = Math.max(0, x0 * R - PAD), i1 = Math.min(last, x1 * R + PAD), j0 = Math.max(0, z0 * R - PAD), j1 = Math.min(last, z1 * R + PAD);
    const w = i1 - i0 + 1, h = j1 - j0 + 1;
    const wet = new Float32Array(w * h), wood = new Float32Array(w * h), dust = new Float32Array(w * h), soft = new Float32Array(w * h);
    const c = (x: number, z: number) => cornerHeightAt(map, x, z);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = (i - i0) * h + j - j0;
      // The (1, 2 or 4) cells that meet at this vertex.
      const ax = Math.max(0, (i - 1) >> 1), bx = Math.min(S - 1, i >> 1), az = Math.max(0, (j - 1) >> 1), bz = Math.min(S - 1, j >> 1);
      let n = 0, a = 0, b = 0, d = 0;
      for (let x = ax; x <= bx; x++) for (let z = az; z <= bz; z++) {
        const q = kind[x * S + z];
        n++;
        if (q & WET) a++;
        if (q & WOOD) b++;
        if (q & BUILT) d++;
      }
      wet[k] = a / n;
      wood[k] = b / n;
      dust[k] = d / n;
      const gx = i >> 1, gz = j >> 1, u = i & 1, v = j & 1;
      soft[k] = u && v ? (c(gx, gz) + c(gx + 1, gz + 1)) / 2 : u ? (c(gx, gz) + c(gx + 1, gz)) / 2 : v ? (c(gx, gz) + c(gx, gz + 1)) / 2 : c(gx, gz);
    }
    const exact = soft.slice(), pure = wet.slice();
    blur(wet, w, h, 4);
    blur(wood, w, h, 3);
    blur(dust, w, h, 3);
    blur(soft, w, h, 4);
    const busyNear = (i: number, j: number, r: number) => {
      for (let x = Math.max(0, ((i - 1) >> 1) - r); x <= Math.min(S - 1, (i >> 1) + r); x++) for (let z = Math.max(0, ((j - 1) >> 1) - r); z <= Math.min(S - 1, (j >> 1) + r); z++) if (kind[x * S + z] & BUSY) return true;
      return false;
    };
    for (let i = x0 * R; i <= Math.min(last, x1 * R); i++) for (let j = z0 * R; j <= Math.min(last, z1 * R); j++) {
      const k = (i - i0) * h + j - j0, K = i * N + j, border = i === 0 || j === 0 || i === last || j === last;
      // However narrow, water stays water and land stays land (corners are rounded).
      let s = wet[k];
      if (pure[k] === 1) s = Math.max(s, 0.62);
      else if (pure[k] === 0) s = Math.min(s, 0.4);
      const fixed = busyNear(i, j, 0), close = fixed || busyNear(i, j, 1);
      let y = exact[k];
      if (!fixed) {
        const top = close ? mix(exact[k], soft[k], 0.5) : soft[k];
        // High up it is broken rock.
        const crag = ease(1, 3, top);
        y = top * (1 + 0.42 * crag);
        if (crag > 0) y += crag * ((0.5 - Math.abs(cloudy(i * 0.2, j * 0.2, seed + 5) - 0.5) * 3.4) * 1.3 + (hash(i, j, seed + 6) - 0.5) * 0.4);
        // Flat meadows are a little uneven, but never above the overlays that rest on them.
        if (!close) y += (hash(i, j, seed + 7) - 0.75) * 0.06 + (cloudy(i * 0.06, j * 0.06, seed + 8) - 0.7) * 0.08;
        if (s >= 0.5) y = WATER_LEVEL - TOP - mix(0.02, 0.9, ease(0.5, 1, s));
        else if (s > 0.16) y = mix(y, WATER_LEVEL - TOP + 0.02, ease(0.16, 0.5, s));
      }
      const loose = fixed || border ? 0 : 0.4;
      this.y[K] = TOP + y;
      this.px[K] = i / R - S / 2 + (hash(i, j, seed + 21) - 0.5) * loose;
      this.pz[K] = j / R - S / 2 + (hash(i, j, seed + 22) - 0.5) * loose;
      this.wet[K] = s;
      this.wood[K] = wood[k];
      this.dust[K] = dust[k];
    }
  }

  /** A per-vertex value anywhere (world place). */
  at(f: Float32Array, wx: number, wz: number): number {
    const { N } = this, a = clamp((wx + this.S / 2) * R, 0, N - 1.001), b = clamp((wz + this.S / 2) * R, 0, N - 1.001);
    const i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, k = i * N + j;
    return (f[k] * (1 - u) + f[k + N] * u) * (1 - v) + (f[k + 1] * (1 - u) + f[k + N + 1] * u) * v;
  }
  /** The height of the drawn surface, water included. */
  top(wx: number, wz: number): number {
    return Math.max(WATER_LEVEL, this.at(this.y, wx, wz));
  }

  /**
   * How far along the ray (from `o`, unit direction `d`) it meets the surface;
   * null = it misses the map. Walks the height grid: no triangles, no search tree.
   */
  hit(o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }): number | null {
    const half = this.S / 2 - 1e-3;
    let near = 0, far = Infinity;
    const clip = (from: number, dir: number, lo: number, hi: number) => {
      if (Math.abs(dir) < 1e-9) {
        if (from < lo || from > hi) far = -1;
        return;
      }
      const a = (lo - from) / dir, b = (hi - from) / dir;
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
    };
    clip(o.x, d.x, -half, half);
    clip(o.z, d.z, -half, half);
    clip(o.y, d.y, WATER_LEVEL - 0.01, this.highest + 0.01);
    if (far < near) return null;
    const above = (t: number) => o.y + d.y * t - this.top(o.x + d.x * t, o.z + d.z * t);
    const step = 0.2;
    let a = near;
    if (above(a) <= 0) return a;
    while (a < far) {
      let b = Math.min(far, a + step);
      if (above(b) <= 0) {
        for (let i = 0; i < 12; i++) {
          const m = (a + b) / 2;
          if (above(m) <= 0) b = m;
          else a = m;
        }
        return b;
      }
      a = b;
    }
    return null;
  }
}

let current: Land | null = null;
/** The land of this map (follows the edits; one map at a time). */
export function landOf(map: TerrainMap): Land {
  if (!current || current.seed !== map.seed || current.S !== map.size) current = new Land(map);
  else current.follow(map);
  return current;
}
