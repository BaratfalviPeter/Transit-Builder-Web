/**
 * roadMesh — the shape of the road network, as merged geometry.
 *
 * Every road cell is cut into thin SLICES across its main axis: at each `t`
 * along it the asphalt reaches `edge(t)` on both sides and the shoulder (or
 * the pavement, near the city) from there to the cell's edge. Where a road
 * branches off, `edge` follows a round fillet that runs a little into the next
 * cell too, so junction corners are round. A bend is the same in polar form.
 *
 * All points are laid on the ground through the cell's corner heights (`Drape`),
 * so flat and sloping cells come out of the same code. Four sheets:
 * `ground` (shoulder / pavement / dirt verge), `top` (asphalt / dirt), `marks`
 * (paint, wheel ruts) and `props` (lamps, posts, guard rails).
 * Units: cells (scaled by cellSize when built). Pure geometry.
 */

import * as THREE from 'three';
import {
  activeControl,
  CellType,
  cellCornerHeights,
  cutAt,
  levelAt as levelAtCell,
  hasRailAt,
  HW_VEC,
  hwAt,
  bitCount,
  DIR8,
  mapNet,
  routeNet,
  isDirt,
  armCell,
  roundAt,
  roadLinkDir,
  roadLinked,
  signJunction,
  slipCells,
  stationAt,
  type HwDir,
  type TerrainMap,
} from '../sim';
import { band, highways, hwLines, middles, roundedLine } from './hwMesh';
import { isLifted, roadRise } from './crossings';
import { roundabout } from './roundMesh';
import { curvedCell, holoLine, isCurved, type EndMark } from './roadCurve';
import { groundAtGrid } from './railGeometry';
import { CELL_STYLE } from './terrainStyle';

const FLAT_TOP = CELL_STYLE[CellType.Empty].scaleY;
/** Half width of the asphalt (a truck's outer side runs at ~0.31). */
export const ROAD_HALF = 0.4;
/** Radius of the round junction corners. */
export const FILLET = 0.24;
export const DIRT_HALF = 0.39;
/** A square turn is this much wider on the inside (dirt / asphalt): the trailers cut the corner. */
const TURN_DIRT = 0.07, TURN = 0.04;
/** Heights above the ground. */
export const Y_GROUND = 0.014, Y_TOP = 0.024, Y_MARK = 0.03, Y_WALK = 0.042;
/** Roads this near to the city centre have pavements, lamps and zebra crossings. */
const TOWN = 4;

export const ROAD_COLORS = {
  asphalt: '#565960', town: '#5d6066', highway: '#4a4d55', shoulder: '#8d8468', walk: '#c3bcad', curb: '#ddd7c9',
  dirt: '#94734d', verge: '#7f7440', rut: '#765838', tuft: '#74793a', line: '#efeada', stop: '#f4f0e2',
  steel: '#aeb4ba', post: '#efece2', red: '#c8402f', dark: '#3a3e45', lamp: '#ffe2a0',
};
export type ColorName = keyof typeof ROAD_COLORS;
const RGB = Object.fromEntries(
  Object.entries(ROAD_COLORS).map(([k, v]) => [k, new THREE.Color(v).toArray()]),
) as Record<ColorName, [number, number, number]>;

export type V3 = [number, number, number];
/** Cell-local (u, v in −0.5…0.5) + height above the ground → world. */
export type Drape = (u: number, v: number, y: number) => V3;

export class Sheet {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  tri(a: V3, b: V3, c: V3, color: ColorName): void {
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    const k = RGB[color], r = k[0], g = k[1], l = k[2];
    this.col.push(r, g, l, r, g, l, r, g, l);
  }
  /** A quad seen from above (wound so that it faces up). */
  quad(a: V3, b: V3, c: V3, d: V3, color: ColorName): void {
    const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) + ((c[2] - a[2]) * (d[0] - a[0]) - (c[0] - a[0]) * (d[2] - a[2]));
    if (up >= 0) {
      this.tri(a, b, c, color);
      this.tri(a, c, d, color);
    } else {
      this.tri(a, c, b, color);
      this.tri(a, d, c, color);
    }
  }
  /** A box: base centre `p`, half sizes along `ax` (unit, horizontal) and across it, height. */
  box(p: V3, ax: [number, number], hl: number, hw: number, h: number, color: ColorName): void {
    const [ux, uz] = ax;
    const at = (l: number, w: number, y: number): V3 => [p[0] + ux * l - uz * w, p[1] + y, p[2] + uz * l + ux * w];
    const c: V3[] = [];
    for (const y of [0, h]) for (const [l, w] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) c.push(at(l, w, y));
    const f = (i: number, j: number, k: number, m: number) => {
      this.tri(c[i], c[j], c[k], color);
      this.tri(c[i], c[k], c[m], color);
    };
    f(7, 6, 5, 4);
    f(4, 5, 1, 0);
    f(5, 6, 2, 1);
    f(6, 7, 3, 2);
    f(7, 4, 0, 3);
    f(0, 1, 2, 3);
  }
  geometry(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

export interface RoadSheets {
  ground: Sheet;
  top: Sheet;
  marks: Sheet;
  props: Sheet;
}
const newSheets = (): RoadSheets => ({ ground: new Sheet(), top: new Sheet(), marks: new Sheet(), props: new Sheet() });

/** A painted strip along the polyline `pts` (cell-local), half width `hw`. */
export function strip(out: Sheet, D: Drape, pts: ReadonlyArray<readonly [number, number]>, hw: number, y: number, color: ColorName): void {
  for (let i = 1; i < pts.length; i++) {
    const [u0, v0] = pts[i - 1], [u1, v1] = pts[i];
    const l = Math.hypot(u1 - u0, v1 - v0);
    if (l < 1e-5) continue;
    const nx = (-(v1 - v0) / l) * hw, nz = ((u1 - u0) / l) * hw;
    out.quad(D(u0 + nx, v0 + nz, y), D(u1 + nx, v1 + nz, y), D(u1 - nx, v1 - nz, y), D(u0 - nx, v0 - nz, y), color);
  }
}

const hash = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** Smooth noise (−1…1) along a road's edge; the same for both cells at their shared edge. */
export function wobble(x: number, z: number): number {
  const f = 3.3, a = x * f, b = z * f;
  const i = Math.floor(a), j = Math.floor(b), p = a - i, q = b - j;
  const m = (hash(i, j) * (1 - p) + hash(i + 1, j) * p) * (1 - q) + (hash(i, j + 1) * (1 - p) + hash(i + 1, j + 1) * p) * q;
  return m * 2 - 1;
}

/** How far a fillet beginning at the next cell widens the road, `d` from the shared edge. */
export const flare = (d: number, on: boolean): number => {
  const k = ROAD_HALF + FILLET - 0.5; // its length in this cell
  if (!on || d >= k) return 0;
  return FILLET - Math.sqrt(Math.max(0, FILLET * FILLET - (k - d) * (k - d)));
};

const DIRS = [0, 1, 2, 3] as const;
/** Sample points of a slice where fillets may be. */
const FINE = [-0.5, -0.48, -0.455, -0.43, -0.4, -0.36, 0.36, 0.4, 0.43, 0.455, 0.48, 0.5];

export interface CellShape {
  /** Links to the 4 neighbours (HW_VEC order: +x, +z, −x, −z). */
  arms: readonly [boolean, boolean, boolean, boolean];
  /** Has the neighbour in direction `d` a branch towards `e`? (Its fillet runs into this cell.) */
  branch: (d: number, e: number) => boolean;
  /** The block of 4 cells between arms `d` and `e` is all road (no corner between them). */
  solid: (d: number, e: number) => boolean;
  dirt: boolean;
  town: boolean;
  /** Paved right to the cell's edges (a yard). */
  full?: boolean;
  roundabout?: boolean;
  /** World cell (for the dirt's uneven edge). */
  x: number;
  z: number;
  /** It climbs over a track here or nearby: cut into finer slices. */
  lifted?: boolean;
}

type Edge = (t: number) => number;

/** The surface of a road cell: asphalt / dirt, with its shoulder / pavement. Returns its edge lines' polylines. */
function surface(S: RoadSheets, D: Drape, c: CellShape, color: ColorName): Array<Array<[number, number]>> {
  const { arms } = c;
  const count = arms.filter(Boolean).length;
  const half = c.dirt ? DIRT_HALF : ROAD_HALF;
  const rough = (u: number, v: number) => (c.dirt ? 0.035 * wobble(c.x + u, c.z + v) : 0);
  const outer = (e: number) => (c.dirt ? Math.min(0.5, e + 0.06) : 0.5);
  const gy = c.town ? Y_WALK : Y_GROUND;
  const gc: ColorName = c.dirt ? 'verge' : c.town ? 'walk' : 'shoulder';
  const lines: Array<Array<[number, number]>> = [];

  const isTurn = count === 2 && !(arms[0] && arms[2]) && !(arms[1] && arms[3]);
  if (isTurn) {
    const dx = arms[0] ? 0 : 2, dz = arms[1] ? 1 : 3;
    const sx = arms[0] ? 1 : -1, sz = arms[1] ? 1 : -1;
    const solid = c.solid(dx, dz);
    // Round the corner between the arms: angle 0 at the x arm … 90° at the z arm.
    const at = (r: number, a: number): [number, number] => [sx * (0.5 - r * Math.sin(a)), sz * (0.5 - r * Math.cos(a))];
    const N = 12;
    const opp = (d: number) => (d + 2) % 4;
    let prev: [number, number, number, number, number] | null = null;
    const l0: Array<[number, number]> = [], l1: Array<[number, number]> = [];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * (Math.PI / 2);
      const near = Math.min(a, Math.PI / 2 - a) * 0.9;
      const xEnd = a < Math.PI / 4;
      // The side away from the corner: widened by a branch of the neighbour going that way.
      const fo = flare(near, c.branch(xEnd ? dx : dz, xEnd ? opp(dz) : opp(dx)));
      const fi = flare(near, c.branch(xEnd ? dx : dz, xEnd ? dz : dx));
      const [ou, ov] = at(0.5 + half, a);
      const ro = c.full ? 1 : 0.5 + half + fo + rough(ou, ov);
      const [iu, iv] = at(0.5 - half, a);
      const ri = solid || c.full ? 0 : Math.max(0, 0.5 - half - fi - rough(iu, iv) - (c.dirt ? TURN_DIRT : TURN) * Math.sin(2 * a));
      const rO = c.full ? 1 : 0.5 + outer(ro - 0.5), rI = c.dirt ? Math.max(0, ri - 0.06) : 0;
      if (prev) {
        const [pa, pri, pro, prI, prO] = prev;
        const q = (sheet: Sheet, r0: number, r1: number, p0: number, p1: number, y: number, col: ColorName) => {
          const A = at(p0, pa), B = at(p1, pa), C = at(r1, a), E = at(r0, a);
          sheet.quad(D(A[0], A[1], y), D(B[0], B[1], y), D(C[0], C[1], y), D(E[0], E[1], y), col);
        };
        q(S.top, ri, ro, pri, pro, Y_TOP, color);
        if (rO > ro + 1e-4) q(S.ground, ro, rO, pro, prO, gy, gc);
        if (ri > 1e-4) q(S.ground, rI, ri, prI, pri, gy, gc);
        if (c.town && !c.dirt) {
          if (rO > ro + 1e-4) curb(S.ground, D, at(pro, pa), at(ro, a), at(0.5, (a + pa) / 2), at(0.5, (a + pa) / 2));
          if (ri > 1e-4) curb(S.ground, D, at(pri, pa), at(ri, a), at(0.5, (a + pa) / 2), at(0.5, (a + pa) / 2));
        }
      }
      prev = [a, ri, ro, rI, rO];
      l0.push(at(ro - 0.035, a));
      if (!solid) l1.push(at(ri + 0.035, a));
    }
    lines.push(l0);
    if (l1.length > 1) lines.push(l1);
    return lines;
  }

  // Slices across the main axis (x if it runs through, or the dead end's own).
  const alongX = arms[0] && arms[2] ? true : arms[1] && arms[3] ? false : arms[0] || arms[2] || count === 0;
  const dPlus = alongX ? 0 : 1, dMinus = alongX ? 2 : 3;
  const P = (t: number, w: number): [number, number] => (alongX ? [t, w] : [w, t]);
  const through = arms[dPlus] && arms[dMinus];
  const edges = [1, -1].map((side): { edge: Edge; out: Edge } => {
    const d = alongX ? (side > 0 ? 1 : 3) : side > 0 ? 0 : 2;
    const edge: Edge = (t) => {
      if (c.full) return 0.5;
      const toward = t >= 0 ? dPlus : dMinus;
      let e: number;
      const m = Math.abs(t);
      if (arms[d]) {
        if (m <= ROAD_HALF || c.solid(toward, d)) e = 0.5;
        else e = Math.min(0.5, ROAD_HALF + FILLET - Math.sqrt(Math.max(0, FILLET * FILLET - (m - ROAD_HALF - FILLET) ** 2)));
      } else if (!through && !arms[toward]) e = Math.sqrt(Math.max(0, half * half - t * t)); // the round end
      else e = half + flare(0.5 - m, c.branch(toward, d));
      if (c.roundabout) e = Math.max(e, Math.sqrt(Math.max(0, 0.499 * 0.499 - t * t)));
      const [u, v] = P(t, side * half);
      return e > 0 && e < 0.5 ? Math.min(0.5, e + rough(u, v)) : e;
    };
    const out: Edge = (t) => {
      if (!through && !arms[t >= 0 ? dPlus : dMinus]) {
        const r = c.dirt ? half + 0.06 : 0.5;
        return Math.max(edge(t), Math.sqrt(Math.max(0, r * r - t * t)));
      }
      return outer(edge(t));
    };
    return { edge, out };
  });
  const ts: number[] = [];
  const junction = count >= 3 || c.roundabout;
  if (!through) for (let i = 0; i <= 20; i++) ts.push(-0.5 + i / 20);
  else if (c.roundabout) for (let i = 0; i <= 24; i++) ts.push(-0.5 + i / 24);
  else {
    const fine = junction || DIRS.some((d) => arms[d] && DIRS.some((e) => e % 2 !== d % 2 && c.branch(d, e)));
    if (c.dirt) ts.push(-0.5, -0.25, 0, 0.25, 0.5);
    if (fine) ts.push(...FINE);
    if (c.lifted) for (let i = 0; i <= 10; i++) ts.push(-0.5 + i / 10);
    if (!ts.length) ts.push(-0.5, 0.5);
    ts.sort((a, b) => a - b);
  }
  const lineOf: Array<Array<[number, number]>> = [[], []];
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i], p = i ? ts[i - 1] : t;
    if (i && t - p > 1e-6) {
      const e0 = edges[0].edge(p), e1 = edges[0].edge(t), f0 = edges[1].edge(p), f1 = edges[1].edge(t);
      const at = (tt: number, w: number, y: number) => D(...P(tt, w), y);
      if (e0 + e1 + f0 + f1 > 1e-4) S.top.quad(at(p, e0, Y_TOP), at(t, e1, Y_TOP), at(t, -f1, Y_TOP), at(p, -f0, Y_TOP), color);
      for (const [k, side] of [[0, 1], [1, -1]] as const) {
        const a0 = edges[k].edge(p), a1 = edges[k].edge(t), o0 = edges[k].out(p), o1 = edges[k].out(t);
        if (o0 - a0 < 1e-4 && o1 - a1 < 1e-4) continue;
        S.ground.quad(at(p, side * a0, gy), at(t, side * a1, gy), at(t, side * o1, gy), at(p, side * o0, gy), gc);
        if (c.town && !c.dirt) curb(S.ground, D, P(p, side * a0), P(t, side * a1), P(p, side * o0), P(t, side * o1));
      }
    }
    for (const [k, side] of [[0, 1], [1, -1]] as const) {
      const e = edges[k].edge(t);
      if (e > 0.02 && e < 0.499) lineOf[k].push(P(t, side * (e - 0.035)));
      else if (lineOf[k].length) {
        lines.push(lineOf[k]);
        lineOf[k] = [];
      }
    }
  }
  for (const l of lineOf) if (l.length > 1) lines.push(l);
  return lines;
}

/** The kerb of a pavement: a pale stone edge standing on the asphalt's side. */
export function curb(out: Sheet, D: Drape, a: [number, number], b: [number, number], oa: [number, number], ob: [number, number]): void {
  out.quad(D(a[0], a[1], Y_TOP - 0.01), D(b[0], b[1], Y_TOP - 0.01), D(b[0], b[1], Y_WALK), D(a[0], a[1], Y_WALK), 'curb');
  const to = (p: [number, number], q: [number, number]): [number, number] => {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const k = Math.min(1, 0.022 / l);
    return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
  };
  const a2 = to(a, oa), b2 = to(b, ob);
  out.quad(D(a[0], a[1], Y_WALK + 0.002), D(b[0], b[1], Y_WALK + 0.002), D(b2[0], b2[1], Y_WALK + 0.002), D(a2[0], a2[1], Y_WALK + 0.002), 'curb');
}

/** The arc of a bend at lateral offset `o` (+ = away from the inner corner), from angle a0 to a1. */
function bendArc(arms: CellShape['arms'], o: number, a0 = 0, a1 = Math.PI / 2, n = 10): Array<[number, number]> {
  const sx = arms[0] ? 1 : -1, sz = arms[1] ? 1 : -1;
  const out: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push([sx * (0.5 - (0.5 + o) * Math.sin(a)), sz * (0.5 - (0.5 + o) * Math.cos(a))]);
  }
  return out;
}

const inMap = (map: TerrainMap, x: number, z: number) => x >= 0 && z >= 0 && x < map.size && z < map.size;

/** Does road cell (x, z) go on in direction `d` (a joined road, a bridge, a tunnel)? */
function linked(map: TerrainMap, x: number, z: number, d: number): boolean {
  const [dx, dz] = HW_VEC[d as HwDir];
  if (!inMap(map, x + dx, z + dz)) return false;
  return (map.cells[x + dx][z + dz] === CellType.Road && roadLinked(map, x, z, x + dx, z + dz)) || roadLinkDir(map, x, z, dx, dz);
}

/** As `drapeOf`, for shapes that reach past the cell: every point on the ground it is over. */
function drapeOver(map: TerrainMap, x: number, z: number, cellSize: number): Drape {
  const near = new Map<number, Drape>();
  return (u, v, y) => {
    const a = Math.min(map.size - 1, Math.max(0, x + Math.round(u))), b = Math.min(map.size - 1, Math.max(0, z + Math.round(v)));
    const k = a * map.size + b;
    let d = near.get(k);
    if (!d) near.set(k, (d = drapeOf(map, a, b, cellSize)));
    return d(u - (a - x), v - (b - z), y);
  };
}

function drapeOf(map: TerrainMap, x: number, z: number, cellSize: number, level?: number): Drape {
  const half = (map.size - 1) / 2;
  const [h00, h10, h11, h01] = level === undefined ? cellCornerHeights(map, x, z) : [level, level, level, level];
  const lifted = level === undefined && map.cells[x][z] === CellType.Road && hwAt(map, x, z) < 0 && isLifted(map, x, z);
  return (u, v, y) => {
    const p = u + 0.5, q = v + 0.5;
    const h = (h00 * (1 - p) + h10 * p) * (1 - q) + (h01 * (1 - p) + h11 * p) * q + (lifted ? roadRise(map, x + Math.min(0.499, Math.max(-0.499, u)), z + Math.min(0.499, Math.max(-0.499, v))) : 0);
    return [(x - half + u) * cellSize, (FLAT_TOP + h + y) * cellSize, (z - half + v) * cellSize];
  };
}

/** Cells near the city centre (by index). */
function townCells(map: TerrainMap): Uint8Array {
  const n = map.size, out = new Uint8Array(n * n);
  for (let x = 0; x < n; x++)
    for (let z = 0; z < n; z++) {
      if (map.cells[x][z] !== CellType.CityCenter) continue;
      for (let a = Math.max(0, x - TOWN); a <= Math.min(n - 1, x + TOWN); a++) for (let b = Math.max(0, z - TOWN); b <= Math.min(n - 1, z + TOWN); b++) out[a * n + b] = 1;
    }
  return out;
}

export const DASH_HW = 0.015;

/** Build the whole network. */
export function buildRoads(map: TerrainMap, cellSize: number): RoadSheets {
  const S = newSheets();
  const n = map.size;
  const town = townCells(map);
  // Links of every ordinary road cell (4 bits), once.
  const links = new Uint8Array(n * n);
  const roads: number[] = [];
  for (let x = 0; x < n; x++)
    for (let z = 0; z < n; z++) {
      if (map.cells[x][z] !== CellType.Road) continue;
      const k = x * n + z;
      roads.push(k);
      if (hwAt(map, x, z) >= 0) continue;
      for (const d of DIRS) if (linked(map, x, z, d)) links[k] |= 1 << d;
    }
  const bit = (x: number, z: number, d: number) => inMap(map, x, z) && (links[x * n + z] & (1 << d)) !== 0;
  const COUNT = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
  const net = map.roadDiag?.size ? mapNet(map) : null;
  const slips = slipCells(map);
  const fanout = (x: number, z: number) => (!inMap(map, x, z) ? 0 : net && hwAt(map, x, z) < 0 ? bitCount(net.dirs(x, z)) : COUNT[links[x * n + z]]);

  for (const k of roads) {
    const x = Math.floor(k / n), z = k % n;
    if (cutAt(map, x, z)) continue; // an underpass's ramp: Structures.tsx
    if (roundAt(map, x, z)) continue; // an arm of a large roundabout: below
    const D = drapeOf(map, x, z, cellSize);
    if (hwAt(map, x, z) >= 0) continue; // motorways: below
    const arms = DIRS.map((d) => bit(x, z, d)) as unknown as CellShape['arms'];
    const count = fanout(x, z);
    const dirt = isDirt(map, x, z);
    const rail = hasRailAt(map, x, z);
    const control = activeControl(map, x, z);
    const roundabout = control === 'roundabout';
    const solid = (d: number, e: number) => {
      const [ax, az] = HW_VEC[d as HwDir], [bx, bz] = HW_VEC[e as HwDir];
      return bit(x + ax, z + az, e) && bit(x + bx, z + bz, d);
    };
    const c: CellShape = {
      x, z, arms, dirt, roundabout, solid,
      town: town[k] === 1 && !dirt,
      full: !!stationAt(map, x, z),
      lifted: isLifted(map, x, z),
      branch: (d, e) => {
        const [ax, az] = HW_VEC[d as HwDir];
        return arms[d] && !arms[e] && bit(x + ax, z + az, e) && fanout(x + ax, z + az) >= 3;
      },
    };
    if (c.lifted) bank(S.ground, D, map, x, z, cellSize);
    const oneWay = slips.get(k);
    if (net && (oneWay !== undefined || isCurved(net, x, z))) {
      const own = control === 'yield' || control === 'stop' ? control : null;
      const sign = own ? signJunction(map, x, z) : null;
      const end = (d: number): EndMark | null => {
        const jx = x + DIR8[d][0], jz = z + DIR8[d][1];
        if (map.cells[jx]?.[jz] !== CellType.Road || fanout(jx, jz) < 3 || cutAt(map, jx, jz)) return null;
        const light = activeControl(map, jx, jz) === 'light';
        return { zebra: c.town && !stationAt(map, jx, jz), bar: sign && sign[0] === jx && sign[1] === jz ? own : light ? 'stop' : null };
      };
      const drop = (dx: number, dz: number) => map.cells[x + dx]?.[z + dz] === CellType.Water;
      curvedCell(S, drapeOver(map, x, z, cellSize), { net, x, z, dirt, lifted: c.lifted, town: c.town, bare: rail || !!c.full, roundabout, solid, end, drop, oneWay, over: map.highway?.size ? (u, v) => hwAt(map, Math.round(x + u), Math.round(z + v)) >= 0 : undefined }, dirt ? 'dirt' : c.town ? 'town' : 'asphalt', cellSize);
      continue;
    }
    const lines = surface(S, D, c, dirt ? 'dirt' : c.town ? 'town' : 'asphalt');
    const straight = count === 2 && ((arms[0] && arms[2]) || (arms[1] && arms[3]));
    const alongX = arms[0] && arms[2] ? true : arms[1] && arms[3] ? false : arms[0] || arms[2];
    const block = DIRS.some((d) => arms[d] && arms[(d + 1) % 4] && solid(d, (d + 1) % 4));
    if (dirt) {
      if (!rail && !c.full) dirtMarks(S.marks, D, c, count, alongX);
      continue;
    }
    if (!c.town && !c.full && !rail) for (const l of lines) strip(S.marks, D, l, 0.009, Y_MARK, 'line');
    if (!rail && !block) paint(S.marks, map, D, c, count, alongX, { bit, fanout, town: (a, b) => town[a * n + b] === 1 });
    if (!rail && !c.full) furniture(S.props, map, D, c, straight, alongX, cellSize);
  }
  highways(S, drapeOver(map, 0, 0, cellSize), map);
  for (const r of map.rounds ?? []) {
    const arms = DIRS.map((d) => bit(...armCell(r, d), d));
    roundabout(S, drapeOver(map, r.x, r.z, cellSize), arms, DIRS.some((d) => arms[d] && town[armCell(r, d)[0] * n + armCell(r, d)[1]] === 1));
  }
  return S;
}

/** The earth sides of a road that climbs over a track: from its edges down to the ground beside it. */
function bank(out: Sheet, D: Drape, map: TerrainMap, x: number, z: number, cs: number): void {
  const half = (map.size - 1) / 2;
  for (const d of DIRS) {
    const [dx, dz] = HW_VEC[d as HwDir];
    if (!inMap(map, x + dx, z + dz) || map.cells[x + dx][z + dz] === CellType.Road) continue;
    let prev: [V3, V3] | null = null;
    for (let i = 0; i <= 10; i++) {
      const t = -0.5 + i / 10, u = dx ? dx * 0.499 : t, v = dz ? dz * 0.499 : t;
      const rise = roadRise(map, x + Math.min(0.499, Math.max(-0.499, u)), z + Math.min(0.499, Math.max(-0.499, v))), foot = 0.5 + rise * 1.6 + 0.02;
      const gx = x + (dx ? dx * foot : t), gz = z + (dz ? dz * foot : t);
      const now: [V3, V3] = [D(u, v, Y_GROUND), [(gx - half) * cs, (groundAtGrid(map, gx, gz) - 0.012) * cs, (gz - half) * cs]];
      if (prev && rise > 0.002) out.quad(prev[0], now[0], now[1], prev[1], 'verge');
      prev = now;
    }
  }
}

/** Wheel ruts and a grassy middle on a dirt road. */
function dirtMarks(M: Sheet, D: Drape, c: CellShape, count: number, alongX: boolean): void {
  const { arms } = c;
  const turn = count === 2 && !(arms[0] && arms[2]) && !(arms[1] && arms[3]);
  const RUTS = [-0.255, -0.145, 0.145, 0.255];
  const tuft = (pts: Array<[number, number]>, i: number) => {
    if (hash(c.x * 7 + i, c.z * 3) > 0.35) strip(M, D, pts, 0.016 + 0.02 * hash(c.z + i, c.x), Y_MARK, 'tuft');
  };
  if (turn) {
    for (const o of RUTS) strip(M, D, bendArc(arms, o), 0.022, Y_MARK, 'rut');
    for (let i = 0; i < 3; i++) tuft(bendArc(arms, 0, 0.1 + i * 0.5, 0.45 + i * 0.5, 3), i);
    return;
  }
  const P = (t: number, w: number, ax: boolean): [number, number] => (ax ? [t, w] : [w, t]);
  const run = (a: number, b: number, ax: boolean) => {
    for (const o of RUTS) strip(M, D, [P(a, o, ax), P(b, o, ax)], 0.022, Y_MARK, 'rut');
  };
  if (arms[0] && arms[2]) run(-0.5, 0.5, true);
  else if (arms[0] || arms[2]) run(arms[0] ? 0 : -0.5, arms[0] ? 0.5 : 0, true);
  if (arms[1] && arms[3]) run(-0.5, 0.5, false);
  else if (arms[1] || arms[3]) run(arms[1] ? 0 : -0.5, arms[1] ? 0.5 : 0, false);
  if (count <= 2)
    for (let i = 0; i < 4; i++) {
      const t = -0.45 + i * 0.25;
      if (count === 2 || (arms[alongX ? 0 : 1] ? t > -0.1 : t < 0)) tuft([P(t, 0, alongX), P(t + 0.15, 0, alongX)], i);
    }
}

interface Net {
  bit: (x: number, z: number, d: number) => boolean;
  fanout: (x: number, z: number) => number;
  town: (x: number, z: number) => boolean;
}

/** Centre dashes, stop / give-way lines, zebra crossings, the roundabout's ring. */
function paint(M: Sheet, map: TerrainMap, D: Drape, c: CellShape, count: number, alongX: boolean, net: Net): void {
  const { arms, x, z } = c;
  if (c.roundabout) {
    const ring: Array<[number, number]> = [];
    for (let i = 0; i <= 28; i++) ring.push([Math.cos((i / 28) * Math.PI * 2) * 0.16, Math.sin((i / 28) * Math.PI * 2) * 0.16]);
    strip(M, D, ring, 0.008, Y_MARK, 'line');
    return;
  }
  if (count >= 4 || count === 0) return;
  if (count === 2 && !(arms[0] && arms[2]) && !(arms[1] && arms[3])) {
    for (const a of [0.2, 0.98]) strip(M, D, bendArc(arms, 0, a, a + 0.42, 5), DASH_HW, Y_MARK, 'line');
    return;
  }
  const P = (t: number, w: number): [number, number] => (alongX ? [t, w] : [w, t]);
  for (const s of [1, -1]) {
    const d = alongX ? (s > 0 ? 0 : 2) : s > 0 ? 1 : 3;
    if (!arms[d]) continue;
    // What is ahead: a junction with lights, a sign on this cell, a crossing for people.
    const [dx, dz] = HW_VEC[d as HwDir];
    const jx = x + dx, jz = z + dz;
    const junction = count === 2 && map.cells[jx]?.[jz] === CellType.Road && net.fanout(jx, jz) >= 3 && !cutAt(map, jx, jz);
    const own = activeControl(map, x, z);
    const sign = own === 'yield' || own === 'stop' ? signJunction(map, x, z) : null;
    const signed = sign && sign[0] === jx && sign[1] === jz ? own : null;
    const zebra = junction && c.town && !stationAt(map, jx, jz);
    const light = junction && activeControl(map, jx, jz) === 'light';
    // Right of the heading (dx, dz) is (−dz, dx): in P's w coordinate.
    const r = alongX ? s : -s;
    if (zebra) for (let i = 0; i < 6; i++) strip(M, D, [P(s * 0.27, -0.325 + i * 0.13), P(s * 0.43, -0.325 + i * 0.13)], 0.032, Y_MARK, 'stop');
    const bar = zebra ? 0.2 : 0.4;
    if (light || signed === 'stop') strip(M, D, [P(s * bar, r * 0.03), P(s * bar, r * 0.35)], 0.024, Y_MARK, 'stop');
    else if (signed === 'yield')
      for (let i = 0; i < 4; i++) {
        const w = r * (0.07 + i * 0.08);
        const a = D(...P(s * (bar - 0.07), w), Y_MARK), b = D(...P(s * bar, w - 0.03), Y_MARK), e = D(...P(s * bar, w + 0.03), Y_MARK);
        M.quad(a, b, e, e, 'stop');
      }
    if (zebra) strip(M, D, [P(0, 0), P(s * 0.15, 0)], DASH_HW, Y_MARK, 'line');
    else if (light || signed) strip(M, D, [P(s * 0.05, 0), P(s * 0.4, 0)], DASH_HW, Y_MARK, 'line');
    else strip(M, D, [P(s * 0.13, 0), P(s * 0.37, 0)], DASH_HW, Y_MARK, 'line');
  }
}

/** A guard rail along `pts` (cell-local). */
export function guard(B: Sheet, D: Drape, cs: number, pts: Array<[number, number]>): void {
  for (let i = 1; i < pts.length; i++) {
    const a = D(pts[i - 1][0], pts[i - 1][1], 0.075), b = D(pts[i][0], pts[i][1], 0.075);
    // The beam (a double-sided band, a hand high) …
    const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    const nx = (-(b[2] - a[2]) / l) * 0.009 * cs, nz = ((b[0] - a[0]) / l) * 0.009 * cs, h = 0.045 * cs;
    const at = (p: V3, s: number, y: number): V3 => [p[0] + nx * s, p[1] + y, p[2] + nz * s];
    B.quad(at(a, 1, h), at(b, 1, h), at(b, -1, h), at(a, -1, h), 'steel');
    for (const s of [1, -1]) {
      const q: V3[] = [at(a, s, 0), at(b, s, 0), at(b, s, h), at(a, s, h)];
      if (s > 0) q.reverse();
      B.tri(q[0], q[1], q[2], 'steel');
      B.tri(q[0], q[2], q[3], 'steel');
    }
  }
  // … on posts.
  const step = Math.max(1, Math.round(pts.length / 3));
  for (let i = 0; i < pts.length - 1; i += step) B.box(D(pts[i][0], pts[i][1], 0), [1, 0], 0.012 * cs, 0.012 * cs, 0.115 * cs, 'dark');
}
/** A marker post at the roadside. */
export function markerPost(B: Sheet, p: V3, cs: number): void {
  B.box(p, [1, 0], 0.011 * cs, 0.011 * cs, 0.09 * cs, 'post');
  B.box([p[0], p[1] + 0.06 * cs, p[2]], [1, 0], 0.0125 * cs, 0.0125 * cs, 0.016 * cs, 'red');
}
/** A street lamp at `base`, its arm reaching over the road (`inw`). */
export function lampPost(B: Sheet, base: V3, inw: [number, number], cs: number): void {
  B.box(base, [1, 0], 0.016 * cs, 0.016 * cs, 0.05 * cs, 'dark');
  B.box(base, [1, 0], 0.008 * cs, 0.008 * cs, 0.52 * cs, 'dark');
  const mid = (l: number, y: number): V3 => [base[0] + inw[0] * l * cs, base[1] + y * cs, base[2] + inw[1] * l * cs];
  B.box(mid(0.07, 0.51), inw, 0.08 * cs, 0.006 * cs, 0.012 * cs, 'dark');
  B.box(mid(0.14, 0.488), inw, 0.034 * cs, 0.018 * cs, 0.022 * cs, 'dark');
  B.box(mid(0.14, 0.482), inw, 0.028 * cs, 0.013 * cs, 0.007 * cs, 'lamp');
}

/** Lamps by the city, marker posts in the country, guard rails above water / a drop. */
function furniture(B: Sheet, map: TerrainMap, D: Drape, c: CellShape, straight: boolean, alongX: boolean, cs: number): void {
  const { arms, x, z } = c;
  const along = alongX ? x : z;
  const corners = cellCornerHeights(map, x, z);
  const low = Math.min(...corners);
  const drop = (d: number) => {
    const [dx, dz] = HW_VEC[d as HwDir];
    if (!inMap(map, x + dx, z + dz)) return false;
    const t = map.cells[x + dx][z + dz];
    if (t === CellType.Water) return true;
    if (t !== CellType.Empty && t !== CellType.Hill && t !== CellType.Forest) return false;
    return Math.min(...cellCornerHeights(map, x + dx, z + dz)) < low - 0.3;
  };
  const rail = (pts: Array<[number, number]>) => guard(B, D, cs, pts);
  if (!straight) {
    const turn = arms.filter(Boolean).length === 2;
    if (turn && !c.town && DIRS.some((d) => !arms[d] && drop(d))) rail(bendArc(arms, 0.455, 0, Math.PI / 2, 8));
    return;
  }
  const P = (t: number, w: number): [number, number] => (alongX ? [t, w] : [w, t]);
  for (const side of [1, -1]) {
    const d = alongX ? (side > 0 ? 1 : 3) : side > 0 ? 0 : 2;
    if (drop(d)) {
      rail([P(-0.5, side * 0.455), P(0, side * 0.455), P(0.5, side * 0.455)]);
      continue;
    }
    if (!c.town) {
      if (along % 2) continue;
      markerPost(B, D(...P(0, side * 0.46), 0), cs);
    } else if (((along % 4) + 4) % 4 === (side > 0 ? 0 : 2)) {
      lampPost(B, D(...P(0, side * 0.456), Y_WALK), alongX ? [0, -side] : [-side, 0], cs);
    }
  }
}

export const HW_EDGE = 0.43; // edge lines: this far from the lane divider

/** A piece of a band from `left` (at either end) of the line to `to` right of it. */
function bandTo(S: Sheet, D: Drape, [a, b]: ReadonlyArray<{ x: number; z: number; tx: number; tz: number }>, left: [number, number], to: number | ((end: 0 | 1) => number), y: number): void {
  const at = (p: typeof a, w: number) => D(p.x - p.tz * w, p.z + p.tx * w, y), r = (e: 0 | 1) => (typeof to === 'number' ? to : to(e));
  S.quad(at(a, -left[0]), at(b, -left[1]), at(b, r(1)), at(a, r(0)), 'line');
}

/** A planned motorway (its cells with their directions, end caps, bridges) or slip roads (`ways`), as a hologram. */
export function buildHighwayHologram(
  map: TerrainMap,
  cellSize: number,
  plan: {
    cells?: ReadonlyArray<{ x: number; z: number; d: number }>;
    caps?: ReadonlyArray<{ x: number; z: number }>;
    spans?: ReadonlyArray<{ a: readonly [number, number]; b: readonly [number, number]; kind: string }>;
    ways?: ReadonlyArray<ReadonlyArray<{ x: number; z: number }>>;
  },
): { top: THREE.BufferGeometry | null; line: THREE.BufferGeometry | null } {
  const S = newSheets(), line = new Sheet(), n = map.size;
  const over = drapeOver(map, 0, 0, cellSize);
  const D: Drape = (u, v, y) => over(u, v, y + 0.06);
  // One wide road: both directions up to the middle, a line there and along its two edges.
  const lines = hwLines(new Map((plan.cells ?? []).map((c) => [c.x * n + c.z, c.d])), n), mids = middles(lines);
  lines.forEach((l, li) => {
    for (let i = 1; i < l.length; i++) {
      const two = l.slice(i - 1, i + 1), m = Math.max(mids[li][i - 1], mids[li][i]);
      bandTo(S.top, D, two, [mids[li][i - 1] || 0.5, mids[li][i] || 0.5], 0.5, Y_TOP);
      band(line, D, two, 0.44, 0.5, 0.04, 'line');
      if (m) bandTo(line, D, two, [mids[li][i - 1] || m, mids[li][i] || m], (k) => -(mids[li][i - 1 + k] || m) + 0.035, 0.04);
      else band(line, D, two, -0.5, -0.44, 0.04, 'line');
    }
  });
  for (const c of plan.caps ?? []) S.top.quad(D(c.x - 0.45, c.z - 0.45, Y_TOP), D(c.x + 0.45, c.z - 0.45, Y_TOP), D(c.x + 0.45, c.z + 0.45, Y_TOP), D(c.x - 0.45, c.z + 0.45, Y_TOP), 'line');
  for (const { a, b, kind } of plan.spans ?? []) {
    const flat = drapeOf(map, 0, 0, cellSize, levelAtCell(map, a) - (kind === 'tunnel' ? 0.02 : 0));
    const E: Drape = (u, v, y) => flat(u, v, y + 0.06);
    const dx = Math.sign(b[0] - a[0]), dz = Math.sign(b[1] - a[1]);
    const l = [0, 1].map((i) => ({ x: i ? b[0] - dx / 2 : a[0] + dx / 2, z: i ? b[1] - dz / 2 : a[1] + dz / 2, tx: dx, tz: dz }));
    band(S.top, E, l, -0.45, 0.45, Y_TOP, 'line');
    band(line, E, l, -0.04, 0.04, 0.04, 'line');
  }
  for (const w of plan.ways ?? []) {
    const l = roundedLine(w, 0.5);
    band(S.top, D, l, -ROAD_HALF, ROAD_HALF, Y_TOP + 0.01, 'line');
    band(line, D, l, -0.04, 0.04, 0.05, 'line');
  }
  return { top: S.top.geometry(), line: line.geometry() };
}

/** The planned route as a road-shaped hologram (surface, centre line). */
export function buildRoadHologram(
  map: TerrainMap,
  cellSize: number,
  cells: ReadonlyArray<{ x: number; z: number }>,
  /** Cells of a planned bridge: the deck's height. */
  levelAt: (x: number, z: number) => number | undefined,
): { top: THREE.BufferGeometry | null; line: THREE.BufferGeometry | null } {
  const n = map.size, S = newSheets(), line = new Sheet();
  const links = new Map<number, number>();
  const key = (x: number, z: number) => x * n + z;
  for (const c of cells) links.set(key(c.x, c.z), 0);
  const join = (a: { x: number; z: number }, b: { x: number; z: number }) => {
    const d = HW_VEC.findIndex(([dx, dz]) => a.x + dx === b.x && a.z + dz === b.z);
    if (d < 0) return;
    links.set(key(a.x, a.z), links.get(key(a.x, a.z))! | (1 << d));
    links.set(key(b.x, b.z), links.get(key(b.x, b.z))! | (1 << (d + 2) % 4));
  };
  for (let i = 1; i < cells.length; i++) join(cells[i - 1], cells[i]);
  const bit = (x: number, z: number, d: number) => ((links.get(key(x, z)) ?? 0) & (1 << d)) !== 0;
  const net = routeNet(map, cells);
  for (const k of links.keys()) {
    const x = Math.floor(k / n), z = k % n;
    if (isCurved(net, x, z)) {
      const over = drapeOver(map, x, z, cellSize);
      const D: Drape = (u, v, y) => over(u, v, y + 0.06);
      curvedCell(S, D, { net, x, z, dirt: false, town: false, bare: true, roundabout: false, solid: () => false, end: () => null, drop: () => false }, 'line', cellSize);
      if (bitCount(net.dirs(x, z)) <= 2) strip(line, D, holoLine(net, x, z), 0.05, 0.04, 'line');
      continue;
    }
    const base = drapeOf(map, x, z, cellSize, levelAt(x, z));
    const D: Drape = (u, v, y) => base(u, v, y + 0.06);
    const arms = DIRS.map((d) => bit(x, z, d)) as unknown as CellShape['arms'];
    const solid = (d: number, e: number) => {
      const [ax, az] = HW_VEC[d as HwDir], [bx, bz] = HW_VEC[e as HwDir];
      return bit(x + ax, z + az, e) && bit(x + bx, z + bz, d);
    };
    surface(S, D, { x, z, arms, solid, branch: () => false, dirt: false, town: false, full: false }, 'line');
    const count = arms.filter(Boolean).length;
    if (count === 2 && !(arms[0] && arms[2]) && !(arms[1] && arms[3])) strip(line, D, bendArc(arms, 0), 0.05, 0.04, 'line');
    else for (const d of DIRS) if (arms[d]) strip(line, D, [[0, 0], [HW_VEC[d][0] * 0.5, HW_VEC[d][1] * 0.5]], 0.05, 0.04, 'line');
  }
  return { top: S.top.geometry(), line: line.geometry() };
}
