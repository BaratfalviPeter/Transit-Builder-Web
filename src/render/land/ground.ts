/** The ground's meshes: a block of the surface, and the cut side of the board. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { interiorAt, tunnelPart } from '../../sim';
import { Kit, type V3 } from '../modelKit';
import { BLOCK, HOLE, Land, PAVED, R, TOP, WATER_LEVEL, clamp, cloudy, ease, hash, noise } from './survey';

const col = (h: string) => new THREE.Color(h);
const G = {
  lush: col('#6f9a48'), mid: col('#88a74c'), sun: col('#a9b758'), dry: col('#c9b364'), deep: col('#5d8844'), moss: col('#567539'), needle: col('#8c7a42'),
  sand: col('#ecd6a0'), damp: col('#cfae78'), bed: col('#b99f6c'), dirt: col('#b28a58'),
  rockA: col('#a39a8c'), rockB: col('#8d8378'), rockC: col('#b8a78f'), rust: col('#b08a64'), snow: col('#fbf8f2'), pave: col('#d9cdb4'), yard: col('#b3bd72'), earth: col('#7a5536'),
};
const OUT = new THREE.Color(), TMP = new THREE.Color();
/** How deep the walls of an opening in the ground go. */
const FLOOR = TOP - 3.2;

/** Packed triangles: place (float), normal (bytes) and colour (16 bit): 24 bytes a vertex. */
class Sheet {
  private readonly pos: Float32Array;
  private readonly nor: Int8Array;
  private readonly col: Uint16Array;
  private n = 0;
  constructor(triangles: number) {
    this.pos = new Float32Array(triangles * 9);
    this.nor = new Int8Array(triangles * 12);
    this.col = new Uint16Array(triangles * 12);
  }
  tri(p: ArrayLike<number>, nx: number, ny: number, nz: number, c: THREE.Color): void {
    this.pos.set(p, this.n * 3);
    for (let i = 0; i < 3; i++) {
      const o = this.n++ * 4;
      this.nor[o] = nx * 127;
      this.nor[o + 1] = ny * 127;
      this.nor[o + 2] = nz * 127;
      this.col[o] = clamp(c.r) * 65535;
      this.col[o + 1] = clamp(c.g) * 65535;
      this.col[o + 2] = clamp(c.b) * 65535;
      this.col[o + 3] = 65535;
    }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), n = this.n;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.slice(0, n * 4), 4, true));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.slice(0, n * 4), 4, true));
    g.computeBoundingSphere();
    return g;
  }
}

/** One block of the surface: a colour per triangle, blended from what is around it. */
export function blockGeometry(l: Land, block: number): THREE.BufferGeometry {
  const { N, S, y, px, pz, seed, kind } = l;
  const [x0, z0, x1, z1] = Land.cells(block, l.blocks, BLOCK, S);
  const sheet = new Sheet((x1 - x0) * (z1 - z0) * (R * R * 2 + 8)), p = new Float32Array(9);
  const tri = (a: number, b: number, d: number, k: number, paved: boolean) => {
    p[0] = px[a]; p[1] = y[a]; p[2] = pz[a];
    p[3] = px[b]; p[4] = y[b]; p[5] = pz[b];
    p[6] = px[d]; p[7] = y[d]; p[8] = pz[d];
    const ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2], vx = p[6] - p[0], vy = p[7] - p[1], vz = p[8] - p[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const mx = (p[0] + p[3] + p[6]) / 3, mz = (p[2] + p[5] + p[8]) / 3, h = (p[1] + p[4] + p[7]) / 3 - TOP;
    const r = hash(a, d, seed + 31 + k);
    if (paved) OUT.copy(G.pave).lerp(G.yard, ease(0.4, 0.5, cloudy(mx * 0.6, mz * 0.6, seed + 77)) * 0.9);
    else {
      const w = (l.wet[a] + l.wet[b] + l.wet[d]) / 3, f = (l.wood[a] + l.wood[b] + l.wood[d]) / 3, du = (l.dust[a] + l.dust[b] + l.dust[d]) / 3;
      const big = cloudy(mx * 0.055 + 9, mz * 0.055 + 3, seed + 41), small = cloudy(mx * 0.27, mz * 0.27, seed + 43);
      OUT.copy(G.mid).lerp(G.lush, ease(0.32, 0.52, 0.84 - big)).lerp(G.sun, ease(0.5, 0.66, big) * 0.8).lerp(G.dry, ease(0.6, 0.76, big * 0.6 + small * 0.45) * 0.75).lerp(G.deep, ease(0.25, 0.45, 0.7 - small) * 0.45);
      if (f > 0.05) OUT.lerp(G.moss, ease(0.05, 0.55, f) * 0.85).lerp(G.needle, ease(0.4, 0.9, f) * (0.1 + 0.35 * r));
      if (du > 0.2) OUT.lerp(G.dirt, ease(0.25, 0.75, du) * 0.45 * (0.55 + small * 0.8));
      // Rock where it is steep and high, snow on the peaks.
      const steep = 1 - ny, rock = clamp(ease(0.16, 0.34, steep) * ease(0.35, 1.1, h) + ease(1.7, 2.7, h + (small - 0.5) * 1.4));
      if (rock > 0) OUT.lerp(TMP.copy(G.rockA).lerp(G.rockB, small * 1.1).lerp(G.rockC, r * 0.55).lerp(G.rust, ease(0.55, 0.8, noise(mx * 0.4, h * 2.6, seed)) * 0.5), rock);
      if (h > 2.6) OUT.lerp(G.snow, ease(4.1, 5, h + (small - 0.5) * 1.6 - steep * 0.7));
      // The shore: sand, wet sand, the bed.
      if (w > 0.14 && h < 0.6) OUT.lerp(G.sand, ease(0.17, 0.3, w + (small - 0.5) * 0.12)).lerp(G.damp, ease(0.4, 0.5, w)).lerp(G.bed, ease(0.5, 0.7, w));
    }
    sheet.tri(p, nx, ny, nz, OUT.multiplyScalar(0.95 + r * 0.1));
  };
  for (let x = x0; x < x1; x++) for (let z = z0; z < z1; z++) {
    const q = kind[x * S + z];
    if (q & HOLE) {
      walls(l, sheet, x, z);
      continue;
    }
    for (let i = x * R; i < (x + 1) * R; i++) for (let j = z * R; j < (z + 1) * R; j++) {
      const a = i * N + j, b = a + 1, d = a + N, e = d + 1, paved = !!(q & PAVED);
      if ((i + j) % 2) {
        tri(a, b, d, 0, paved);
        tri(d, b, e, 1, paved);
      } else {
        tri(a, b, e, 0, paved);
        tri(a, e, d, 1, paved);
      }
    }
  }
  return sheet.build();
}

/** The earth walls round an opening (a mine's pit, an underpass, a tunnel's cutting). */
function walls(l: Land, sheet: Sheet, x: number, z: number): void {
  const { map, S, N, kind } = l, half = S / 2;
  for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const nx = x + dx, nz = z + dz;
    if (nx < 0 || nz < 0 || nx >= S || nz >= S || kind[nx * S + nz] & HOLE) continue;
    // No wall across the tube of a hill tunnel: one looks into it.
    if (tunnelPart(map, nx, nz) === 'covered') {
      const s = interiorAt(map, nx, nz)!;
      if (s.a[1] === s.b[1] ? dx !== 0 : dz !== 0) continue;
    }
    // The shared edge, seen from inside the opening.
    const ends: Array<[number, number]> = dx === -1 ? [[x, z + 1], [x, z]] : dx === 1 ? [[x + 1, z], [x + 1, z + 1]] : dz === -1 ? [[x, z], [x + 1, z]] : [[x + 1, z + 1], [x, z + 1]];
    const [[ax, az], [bx, bz]] = ends, ay = l.y[ax * R * N + az * R], by = l.y[bx * R * N + bz * R];
    const A: V3 = [ax - half, ay, az - half], B: V3 = [bx - half, by, bz - half], C: V3 = [bx - half, FLOOR, bz - half], D: V3 = [ax - half, FLOOR, az - half];
    sheet.tri([...A, ...D, ...C], -dx, 0, -dz, G.earth);
    sheet.tri([...A, ...C, ...B], -dx, 0, -dz, G.earth);
  }
}

/** The layers of the cut side: [how far below the grass it ends, two shades]. */
const LAYERS: Array<[number, string, string]> = [
  [0.16, '#7d9c48', '#8cab50'], [0.75, '#8a5c3a', '#96673f'], [1.7, '#b07a4c', '#bd8957'], [2.5, '#d2a268', '#dcb07a'],
  [3.7, '#a39684', '#b1a491'], [4.3, '#75695f', '#665b53'], [5.8, '#8f8478', '#9c9184'], [8.2, '#77706a', '#857c74'],
];
const ROCKS = ['#c9bda8', '#aaa090', '#8f867b', '#d8c7a5'];
/** Vertices of the ground a step of the cut side spans (it needs no finer detail). */
const SPAN = 2;

/** The cut side of the board: wavy layers of earth with stones, and the water in section. */
export function edgeGeometry(l: Land): THREE.BufferGeometry {
  const { N, S, y } = l, half = S / 2, kit = new Kit(), pos: number[] = [], shade: number[] = [];
  const steps = (N - 1) / SPAN;
  // Three sides lie in the shade most of the day: a little lighter, so their layers still show.
  let lift = 1;
  const face = (pts: V3[], c: THREE.Color) => {
    for (const p of pts) {
      pos.push(...p);
      shade.push(c.r * lift, c.g * lift, c.b * lift);
    }
  };
  const floor = (t: number, s: number) => -6.4 - cloudy(t * 0.16, s * 9.1, 5) * 3.4;
  for (let s = 0; s < 4; s++) {
    lift = s === 0 ? 1 : 1.7;
    const place = (t: number, yy: number, inn: number): V3 => {
      const a = clamp(t, inn, S - inn) - half, b = half - inn;
      return s === 0 ? [a, yy, b] : s === 1 ? [b, yy, -a] : s === 2 ? [-a, yy, -b] : [-b, yy, a];
    };
    const top = (q: number) => {
      const i = clamp(q, 0, N - 1);
      return s === 0 ? y[i * N + N - 1] : s === 1 ? y[(N - 1) * N + (N - 1 - i)] : s === 2 ? y[(N - 1 - i) * N] : y[i];
    };
    const line = (li: number, u: number): V3 => {
      const q = u * SPAN, tp = top(q);
      if (li < 0) return place(q / R, tp, 0);
      // The corners belong to two sides: the same there from both.
      const corner = u === 0 || u === steps, t = corner ? 7 : q / R, side = corner ? 9 : s, key = corner ? 0 : q;
      const last = li === LAYERS.length - 1, low = floor(t, side);
      const wave = (cloudy(t * 0.12, li * 3.7, side * 5 + 3) - 0.5) * (li === 0 ? 0.12 : 0.9) + (hash(key, li, side + 60) - 0.5) * (li === 0 ? 0.08 : 0.24);
      const yy = last ? low : Math.max(low + (LAYERS.length - 1 - li) * 0.2, Math.min(tp - 0.05 * (li + 1), TOP - LAYERS[li][0] + wave + (tp - TOP) * Math.max(0, 1 - li * 0.3)));
      return place(q / R, yy, corner ? 0.12 * (li + 1) : (li + 1) * 0.1 + hash(key, li, side + 61) * 0.45 * Math.min(1, li * 0.5));
    };
    // The top edge follows every vertex of the ground, so no gap shows.
    for (let q = 0; q < N - 1; q++) {
      const u = Math.floor(q / SPAN), a = line(0, u), b = line(0, u + 1), f = (k: number) => (q + k - u * SPAN) / SPAN;
      const low = (k: number): V3 => [a[0] + (b[0] - a[0]) * f(k), a[1] + (b[1] - a[1]) * f(k), a[2] + (b[2] - a[2]) * f(k)];
      const A = place(q / R, top(q), 0), B = place((q + 1) / R, top(q + 1), 0);
      OUT.set(LAYERS[0][1]).lerp(TMP.set(LAYERS[0][2]), hash(q, 0, s + 62));
      face([A, low(0), B], OUT);
      face([B, low(0), low(1)], OUT);
    }
    for (let li = 1; li < LAYERS.length; li++) for (let u = 0; u < steps; u++) {
      const a = line(li - 1, u), b = line(li - 1, u + 1), d = line(li, u), e = line(li, u + 1);
      for (let i = 0; i < 2; i++) {
        OUT.set(LAYERS[li][1]).lerp(TMP.set(LAYERS[li][2]), hash(u * 4 + i, li, s + 62)).multiplyScalar(0.93 + hash(u * 2, li * 2 + i, 63) * 0.14);
        face(i ? [b, d, e] : [a, d, b], OUT);
      }
    }
    for (let q = 0; q < 46; q++) {
      const t = 2 + hash(q, s, 81) * (S - 4), dy = 1 + hash(q, s, 82) * 4.6, r = 0.16 + hash(q, s, 83) * 0.34;
      const g = new THREE.IcosahedronGeometry(r, 0).scale(1.2, 0.85, 1.2).rotateY(q).translate(...place(t, Math.min(top(Math.round(t * R)), TOP) - dy, 0.18 + dy * 0.06));
      g.computeVertexNormals();
      kit.add(g, ROCKS[q % 4]);
    }
    for (let q = 0; q < N - 1; q++) {
      const a = top(q), b = top(q + 1);
      if (a >= WATER_LEVEL && b >= WATER_LEVEL) continue;
      const w = (v: number) => Math.min(WATER_LEVEL, v), at = (k: number, yy: number) => place((q + k) / R, yy, -0.02);
      const A = at(0, WATER_LEVEL), B = at(1, WATER_LEVEL), C = at(0, w(a)), D = at(1, w(b));
      // Darker towards the bed.
      for (const p of [A, C, B, B, C, D]) {
        OUT.set('#7cc4c2').lerp(TMP.set('#3f8ea0'), clamp((WATER_LEVEL - p[1]) / 0.9));
        pos.push(...p);
        shade.push(OUT.r * lift, OUT.g * lift, OUT.b * lift);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
  g.computeVertexNormals();
  return mergeGeometries([g, kit.build().matte!])!;
}
