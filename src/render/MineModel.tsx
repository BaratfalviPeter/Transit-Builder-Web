/**
 * MineModel — the coal mine (bánya) on a 3×3-cell lot, 2nd version (modelKit).
 *
 *   an open pit whose haul road winds down past black coal seams, dump trucks
 *   on it, an excavator at the bottom → the crusher at the rim → a gallery up
 *   to the washery → three loading silos and the coal heap. Behind: the brick
 *   winding house and the red headframe with its turning wheels.
 *
 * Built in CELL UNITS, scaled by `cellSize`. Y = 0 is the ground; the terrain
 * under the lot is cut out (TerrainSurface: a mine lot is a hole), the pit goes
 * down to −PIT.depth. −Z = back, +Z = front, +X = right.
 */

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { coalHeap, Kit, Parts, rnd, type Geoms, type V3 } from './modelKit';
import { barrel, C, crate, gable, gridWindow, lamp, mast, person, railing, tree } from './modelParts';
import { Steam } from './PowerPlantModel';

export interface MineModelProps {
  position?: V3;
  scale?: number;
  rotationY?: number;
  /** Animation time offset (seconds). */
  phase?: number;
}

const RED = '#b5402f', RED_D = '#8c3126', BRICK = '#a9583f', BRICK_D = '#84412f', ROOF = '#4d535c', RIB = '#41464e', COAL = '#26272c';
const DIRT = '#b79a70', ROAD = '#a58961';
/** The deck's top. */
const Y = 0.03;
/** Lot half-size: a hair in from the terrain's walls round the hole. */
const E = 1.49;

// ---------------------------------------------------------------- the pit

/** Centre, rim radius; the road: width, shrink of its radius and drop per turn, turns; its way in from the deck (segments). */
const PIT = { x: -0.45, z: 0.44, r: 0.93, road: 0.14, shrink: 0.215, drop: 0.38, turns: 2.5, a0: 0.95 };
const N = 48;
const WAY_IN = 9;
const END = PIT.turns * N;
const FLOOR = Y - PIT.drop * PIT.turns;
/** The road's inner edge, height and angle at segment s (0 = the rim, END = the floor). */
const roadIn = (s: number) => PIT.r - PIT.road - (PIT.shrink * s) / N;
const roadY = (s: number) => Y - (PIT.drop * Math.max(0, s)) / N;
const angle = (s: number) => PIT.a0 + (s / N) * Math.PI * 2;
const inPit = (r: number, a: number, y: number): V3 => [PIT.x + Math.cos(a) * r, y, PIT.z + Math.sin(a) * r];

/** Rock layers: the lower edge of each, its colour (black: the coal seams). */
const LAYERS: Array<[number, string]> = [
  [-0.09, '#8d6f48'], [-0.2, '#b58f5f'], [-0.29, COAL], [-0.42, '#9a8468'], [-0.53, '#7f7263'], [-0.65, COAL], [-0.8, '#8a8178'], [-2, '#5d5852'],
];

function pit(k: Kit): void {
  const tris = new Map<string, number[]>();
  // Faces up / to the pit's axis: a, b at segment i, c, d at i + 1.
  const quad = (color: string, a: V3, b: V3, c: V3, d: V3) => {
    const v = tris.get(color) ?? [];
    tris.set(color, v);
    v.push(...a, ...b, ...c, ...b, ...d, ...c);
  };
  /** The rock face between two edges (top, foot: radius and height at i and i + 1), in layers. */
  const face = (i: number, r1: [number, number], y1: [number, number], r0: [number, number], y0: [number, number]) => {
    let from = 1;
    for (const [low, color] of LAYERS) {
      const at = (e: 0 | 1, y: number): V3 => {
        const c = Math.min(y1[e], Math.max(y0[e], y));
        const u = (c - y0[e]) / Math.max(1e-6, y1[e] - y0[e]);
        const rough = u > 0.02 && u < 0.98 ? (rnd((((i + e) % N) + N) * 3.1 + low * 40 + (y === low ? 0 : 7)) - 0.5) * 0.022 : 0;
        return inPit(r0[e] + (r1[e] - r0[e]) * u + rough, angle(i + e), c);
      };
      const a = at(0, from), b = at(0, low), c = at(1, from), d = at(1, low);
      if (a[1] - b[1] > 1e-5 || c[1] - d[1] > 1e-5) quad(color, a, b, c, d);
      from = low;
    }
  };
  // The face's top edge over segment i: the rim, the way in, then the road a turn above.
  const topR = (i: number) => (i < N - WAY_IN ? PIT.r : i < N ? PIT.r - (PIT.road * (i - (N - WAY_IN))) / WAY_IN : roadIn(i - N));
  for (let i = 0; i < END; i++) {
    const out: [number, number] = [roadIn(i) + PIT.road, roadIn(i + 1) + PIT.road];
    face(i, [topR(i), topR(i + 1)], [roadY(i - N), roadY(i + 1 - N)], out, [roadY(i), roadY(i + 1)]);
    const y0 = roadY(i), y1 = roadY(i + 1), a0 = angle(i), a1 = angle(i + 1);
    quad(ROAD, inPit(out[0], a0, y0), inPit(roadIn(i), a0, y0), inPit(out[1], a1, y1), inPit(roadIn(i + 1), a1, y1));
  }
  // The way in: a strip of the deck reaching over the lower road.
  for (let i = -WAY_IN; i < 0; i++) {
    const r = (j: number) => PIT.r - (PIT.road * (j + WAY_IN)) / WAY_IN;
    quad(ROAD, inPit(PIT.r, angle(i), Y), inPit(r(i), angle(i), Y), inPit(PIT.r, angle(i + 1), Y), inPit(r(i + 1), angle(i + 1), Y));
  }
  // The last turn's inner face, the floor.
  const foot = (i: number) => roadIn(i) - 0.07 * ((roadY(i) - FLOOR) / PIT.drop);
  for (let i = END - N; i < END; i++) {
    face(i, [roadIn(i), roadIn(i + 1)], [roadY(i), roadY(i + 1)], [foot(i), foot(i + 1)], [FLOOR, FLOOR]);
    quad(i % 3 ? COAL : '#33343a', inPit(foot(i), angle(i), FLOOR), inPit(0, 0, FLOOR), inPit(foot(i + 1), angle(i + 1), FLOOR), inPit(0, 0, FLOOR));
  }
  // The floor's step where the road runs onto it.
  quad(COAL, inPit(roadIn(END - N), angle(END), roadY(END - N)), inPit(roadIn(END - N), angle(END), FLOOR), inPit(roadIn(END), angle(END), roadY(END - N)), inPit(roadIn(END), angle(END), FLOOR));
  for (const [color, v] of tris) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    let n = 0;
    k.add(g, color, undefined, () => 0.9 + rnd(Math.floor(n++ / 6) * 1.7) * 0.2);
  }
  // Marker posts along the road's open edge, boulders at the faces' feet.
  for (let i = 2; i < END - 6; i += 4) {
    const [x, y, z] = inPit(roadIn(i) + 0.008, angle(i), roadY(i));
    k.box(i % 8 === 2 ? C.white : RED, [x, y + 0.014, z], [0.009, 0.032, 0.009]);
  }
  for (let i = 0; i < 46; i++) {
    const s = rnd(i) * (END - 4), r = 0.01 + rnd(i + 50) * 0.013;
    const [x, y, z] = inPit(roadIn(s) + PIT.road - 0.006, angle(s), roadY(s));
    k.add(new THREE.IcosahedronGeometry(r, 0).rotateY(i).translate(x, y + r * 0.4, z), i % 3 ? '#8b7a63' : COAL);
  }
}

function deck(k: Kit): void {
  const shape = new THREE.Shape([new THREE.Vector2(-E, -E), new THREE.Vector2(E, -E), new THREE.Vector2(E, E), new THREE.Vector2(-E, E)]);
  const circle = (r: number) => new THREE.Path(Array.from({ length: N }, (_, i) => new THREE.Vector2(PIT.x + Math.cos(angle(i)) * r, -(PIT.z + Math.sin(angle(i)) * r))));
  shape.holes.push(circle(PIT.r));
  k.add(new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, Y - 0.06, 0), C.slab);
  // Trodden earth round the pit and up to the crusher.
  const earth = new THREE.Shape(Array.from({ length: N }, (_, i) => {
    const r = Math.min(PIT.r + 0.085 + rnd(i) * 0.035, 1.02);
    return new THREE.Vector2(PIT.x + Math.cos(angle(i)) * r, -(PIT.z + Math.sin(angle(i)) * r));
  }));
  earth.holes.push(circle(PIT.r));
  k.add(new THREE.ShapeGeometry(earth).rotateX(-Math.PI / 2).translate(0, Y + 0.004, 0), DIRT);
  k.box(DIRT, [0.63, Y + 0.001, 0.3], [0.32, 0.008, 0.42]);
  k.box(C.asphalt, [1.02, Y + 0.002, 1.2], [0.84, 0.01, 0.44]);
  for (let i = -2; i <= 2; i++) if (i > 0) k.box(C.joint, [i * 0.5, Y, 0], [0.012, 0.004, 2.9]);
  k.box(C.joint, [0, Y, -0.98], [2.9, 0.004, 0.012]);
  k.box(C.joint, [1.02, Y, -0.45], [0.9, 0.004, 0.012]);
  for (const [x, z, w, d] of [[0, -1.46, 2.98, 0.06], [-1.46, 0, 0.06, 2.86], [1.46, 0, 0.06, 2.86], [-0.42, 1.46, 2.0, 0.06], [1.42, 1.46, 0.14, 0.06]]) k.box(C.curb, [x, Y + 0.025, z], [w, 0.07, d]);
  // Fence round the pit, open where the trucks come in.
  const pts: V3[] = [];
  for (let i = 2; i <= N - WAY_IN - 3; i++) pts.push(inPit(PIT.r + 0.028, angle(i), Y));
  for (let i = 0; i + 2 < pts.length; i += 2) railing(k, [pts[i], pts[i + 2]], 0.065);
}

// ---------------------------------------------------------------- buildings

const HEAD = { x: -0.28, z: -1.0, h: 1.3 };
const HOUSE = { x: -1.05, z: -1.03, w: 0.62, d: 0.56, h: 0.42 };
const WASH = { x: 0.92, z: -0.98, w: 0.8, d: 0.72, h: 0.78 };
const SILO = { x: 1.2, z: [-0.16, 0.2, 0.56], r: 0.155, h: 0.62, legs: 0.2 };
const CRUSH: V3 = [0.72, Y, 0.27];

/** An arched, lit window in a brick wall facing +Z / −Z (s). */
function arch(k: Kit, x: number, y: number, z: number, w: number, h: number, s: number): void {
  k.box(C.cream, [x, y + h / 2, z + s * 0.003], [w + 0.026, h + 0.012, 0.012]);
  k.add(new THREE.CylinderGeometry(w / 2 + 0.013, w / 2 + 0.013, 0.012, 12).rotateX(Math.PI / 2).translate(x, y + h, z + s * 0.003), C.cream);
  k.as('glow', () => {
    k.box(C.window, [x, y + h / 2, z + s * 0.009], [w, h, 0.008]);
    k.add(new THREE.CylinderGeometry(w / 2, w / 2, 0.008, 12).rotateX(Math.PI / 2).translate(x, y + h, z + s * 0.009), C.window);
  });
  k.box(RED_D, [x, y + h / 2 + w / 4, z + s * 0.014], [0.008, h + w / 2, 0.005]);
  for (const v of [0.33, 0.7, 1]) k.box(RED_D, [x, y + h * v, z + s * 0.014], [w, 0.008, 0.005]);
}

function windingHouse(k: Kit): void {
  const { x, z, w, d, h } = HOUSE;
  gable(k, x, Y, z, [w, h, d], 0.2, { wall: BRICK, foot: BRICK_D, roof: ROOF, rib: RIB });
  k.box(C.cream, [x, Y + h - 0.01, z], [w + 0.02, 0.022, d + 0.02]);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) k.wall(BRICK_D, x - w / 2 + 0.02 + (i * (w - 0.04)) / 3, Y, z + (s * d) / 2, [0.04, h - 0.02, 0.022]);
    for (let i = 0; i < 3; i++) arch(k, x + (i - 1) * 0.193, Y + 0.12, z + (s * d) / 2, 0.095, 0.16, s);
  }
  // The gable ends: round window, a door; the ropes' slot in the roof.
  for (const s of [-1, 1]) {
    k.as('glow', () => k.add(new THREE.CylinderGeometry(0.05, 0.05, 0.01, 14).rotateZ(Math.PI / 2).translate(x + s * (w / 2 + 0.004), Y + h + 0.075, z), C.window));
    k.add(new THREE.TorusGeometry(0.052, 0.009, 4, 14).rotateY(Math.PI / 2).translate(x + s * (w / 2 + 0.008), Y + h + 0.075, z), C.cream);
  }
  k.box(C.cream, [x + w / 2, Y + 0.12, z], [0.014, 0.25, 0.17]);
  k.box(RED_D, [x + w / 2 + 0.006, Y + 0.115, z], [0.012, 0.23, 0.14]);
  k.box(C.black, [x + 0.2, Y + h + 0.19, z], [0.1, 0.09, 0.13]);
  // Chimney.
  const cx = x - 0.2, cz = z - 0.34;
  k.wall(BRICK_D, cx, Y, cz, [0.16, 0.1, 0.14]);
  k.cyl(BRICK, [cx, Y + 0.1, cz], 0.042, 0.06, 0.95, 14);
  for (const u of [0.62, 0.98]) k.cyl(C.cream, [cx, Y + 0.1 + u, cz], 0.055, 0.055, 0.03, 14);
}

function headframe(k: Kit): void {
  const { x, z, h } = HEAD;
  // The shaft building at its foot.
  k.wall(BRICK, x, Y, z, [0.44, 0.3, 0.42]);
  k.box(BRICK_D, [x, Y + 0.025, z], [0.46, 0.05, 0.44]);
  k.box(C.cream, [x, Y + 0.305, z], [0.48, 0.022, 0.46]);
  k.box(ROOF, [x, Y + 0.322, z], [0.44, 0.012, 0.42]);
  for (const s of [-1, 1]) arch(k, x + s * 0.12, Y + 0.09, z + 0.21, 0.08, 0.1, 1);
  gridWindow(k, [x + 0.22, Y + 0.17, z], 0.24, 0.13, 'x+', 4, 4, 2, RED_D);
  gridWindow(k, [x, Y + 0.17, z - 0.21], 0.28, 0.13, 'z-', 5, 4, 2, RED_D);
  k.as('metal', () => {
    mast(k, RED, [x, Y + 0.32, z], 0.13, 0.085, h - 0.32, 5, 0.026, 0.011);
    // Stays towards the winding house: they take the ropes' pull.
    for (const s of [-1, 1]) k.bar(RED, [x - 0.36, Y, z + s * 0.17], [x - 0.07, Y + h, z + s * 0.08], 0.03);
    for (const u of [0.3, 0.55, 0.78]) {
      const px = x - 0.36 + 0.29 * u, w = 0.17 - 0.09 * u;
      k.bar(RED, [px, Y + h * u, z - w], [px, Y + h * u, z + w], 0.015);
    }
    k.box(C.dark, [x, Y + h, z], [0.32, 0.018, 0.27]);
    for (const s of [-1, 1]) k.bar(RED, [x, Y + h, z + s * 0.12], [x, Y + h + 0.16, z + s * 0.12], 0.02);
  });
  const p = Y + h + 0.009;
  railing(k, [[x - 0.155, p, z - 0.13], [x + 0.155, p, z - 0.13], [x + 0.155, p, z + 0.13], [x - 0.155, p, z + 0.13], [x - 0.155, p, z - 0.13]], 0.06);
  // Its little roof over the wheels, a flag.
  for (const s of [-1, 1]) k.box(ROOF, [x + s * 0.09, Y + h + 0.335, z], [0.2, 0.014, 0.28], [0, 0, -s * 0.35]);
  k.as('metal', () => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.bar(RED_D, [x + sx * 0.15, Y + h, z + sz * 0.125], [x + sx * 0.15, Y + h + 0.31, z + sz * 0.125], 0.012);
    k.bar(C.dark, [x, Y + h + 0.36, z], [x, Y + h + 0.52, z], 0.009);
  });
  k.box(C.yellow, [x + 0.05, Y + h + 0.485, z], [0.09, 0.05, 0.005]);
  // Ropes to the winding house.
  k.as('metal', () => {
    for (const s of [-1, 1]) k.bar(C.black, [HOUSE.x + 0.24, Y + HOUSE.h + 0.2, HOUSE.z + s * 0.04], [x - 0.04, Y + h + 0.27, z + s * 0.05], 0.007);
  });
}

function washery(k: Kit): void {
  const { x, z, w, d, h } = WASH;
  // Brick below, light cladding above, big windows, a lantern on the roof.
  k.wall(BRICK, x, Y, z, [w, 0.26, d]);
  k.box(BRICK_D, [x, Y + 0.025, z], [w + 0.02, 0.05, d + 0.02]);
  gable(k, x, Y + 0.26, z, [w + 0.02, h - 0.26, d + 0.02], 0.2, { wall: '#d9cfb8', roof: ROOF, rib: RIB, trim: RED });
  k.box(RED, [x, Y + 0.265, z], [w + 0.05, 0.03, d + 0.05]);
  for (let i = 1; i < 16; i++) for (const s of [-1, 1]) k.box('#c4b99f', [x - w / 2 + (i * w) / 16, Y + 0.52, z + s * (d / 2 + 0.012)], [0.008, 0.46, 0.008]);
  for (const s of [-1, 1] as const) {
    for (let i = 0; i < 3; i++) gridWindow(k, [x + (i - 1) * 0.25, Y + 0.55, z + s * (d / 2 + 0.014)], 0.17, 0.24, s > 0 ? 'z+' : 'z-', 30 + i + s, 3, 4, RED_D);
    gridWindow(k, [x + s * (w / 2 + 0.012), Y + 0.55, z], 0.4, 0.22, s > 0 ? 'x+' : 'x-', 40 + s, 5, 3, RED_D);
  }
  for (const i of [-1, 1]) arch(k, x + i * 0.25, Y + 0.07, z + d / 2, 0.1, 0.09, 1);
  k.box(C.cream, [x, Y + 0.105, z + d / 2 + 0.002], [0.2, 0.21, 0.012]);
  k.box(RED_D, [x, Y + 0.1, z + d / 2 + 0.008], [0.17, 0.2, 0.01]);
  gable(k, x, Y + h + 0.13, z, [w * 0.6, 0.12, 0.2], 0.05, { wall: '#d9cfb8', roof: ROOF, rib: RIB, trim: RED }, 0.025);
  k.as('glow', () => {
    for (let i = 0; i < 6; i++) k.box(i % 3 ? C.window : C.windowDim, [x + (i - 2.5) * 0.074, Y + h + 0.205, z + 0.102], [0.055, 0.05, 0.006]);
  });
  k.as('metal', () => {
    for (const i of [-1, 1]) k.bar(C.pipe, [x + (i * w) / 2, Y, z + d / 2 + 0.03], [x + (i * w) / 2, Y + h, z + d / 2 + 0.03], 0.013);
  });
}

/** An enclosed conveyor gallery from a to b on trestles standing on the deck. */
function gallery(k: Kit, a: V3, b: V3, legs: number[], w = 0.13): void {
  k.bar('#d9cfb8', a, b, w, 0.13);
  const up = (p: V3, y: number): V3 => [p[0], p[1] + y, p[2]];
  k.bar(ROOF, up(a, 0.072), up(b, 0.072), w + 0.03, 0.018);
  k.bar(RED, up(a, -0.06), up(b, -0.06), w + 0.016, 0.02);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.round(len / 0.12);
  k.as('glow', () => {
    for (let i = 1; i < n; i++) {
      const u = i / n, v = u + 0.035 / len;
      const at = (t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + 0.012, a[2] + (b[2] - a[2]) * t];
      k.bar(i % 3 ? C.window : C.windowDim, at(u), at(v), w + 0.006, 0.04);
    }
  });
  const side = new THREE.Vector3(b[2] - a[2], 0, a[0] - b[0]).normalize().multiplyScalar(w * 0.55);
  k.as('metal', () => {
    for (const u of legs) {
      const p: V3 = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - 0.07, a[2] + (b[2] - a[2]) * u];
      for (const s of [-1, 1]) k.bar(RED, [p[0] + side.x * s * 1.5, Y, p[2] + side.z * s * 1.5], [p[0] + side.x * s, p[1], p[2] + side.z * s], 0.018);
      k.bar(RED, [p[0] - side.x * 1.3, (p[1] + Y) / 2, p[2] - side.z * 1.3], [p[0] + side.x * 1.3, (p[1] + Y) / 2, p[2] + side.z * 1.3], 0.011);
    }
  });
}

function silos(k: Kit): void {
  const { x, r, h, legs } = SILO, y = Y + legs;
  for (const [i, z] of SILO.z.entries()) {
    k.as('metal', () => {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.bar(C.dark, [x + sx * 0.11, Y, z + sz * 0.11], [x + sx * 0.11, y + 0.03, z + sz * 0.11], 0.026);
    });
    k.cyl(C.dark, [x, y - 0.08, z], 0.13, 0.035, 0.09, 16);
    k.cyl(C.cream, [x, y, z], r, r, h, 22);
    k.cyl(RED, [x, y + h * 0.68, z], r + 0.004, r + 0.004, 0.085, 22);
    for (const v of [0.02, 0.33, 0.96]) k.cyl('#cfc4aa', [x, y + h * v, z], r + 0.006, r + 0.006, 0.016, 22);
    k.cyl(ROOF, [x, y + h, z], 0.05, r + 0.014, 0.075, 22);
    // Its number, as bars.
    for (let j = 0; j <= i; j++) k.box(C.white, [x + r + 0.001, y + h * 0.75, z + (j - i / 2) * 0.03], [0.012, 0.055, 0.012]);
    coalHeap2(k, x, z, 0.075, 0.035);
  }
  // The distributor along their tops, a ladder.
  gallery(k, [x, y + h + 0.13, -0.42], [x, y + h + 0.13, SILO.z[2] + 0.1], [], 0.12);
  k.as('metal', () => {
    for (const s of [-0.014, 0.014]) k.bar(C.dark, [x + s, Y, SILO.z[2] + r + 0.014], [x + s, y + h, SILO.z[2] + r + 0.014], 0.006);
    for (let i = 0; i < 20; i++) k.bar(C.dark, [x - 0.014, Y + 0.03 + i * 0.041, SILO.z[2] + r + 0.014], [x + 0.014, Y + 0.03 + i * 0.041, SILO.z[2] + r + 0.014], 0.005);
  });
}

function coalHeap2(k: Kit, x: number, z: number, r: number, h: number): void {
  k.add(new THREE.ConeGeometry(r, h, 9).translate(x, Y + h / 2 + 0.004, z), COAL);
}

function crusher(k: Kit): void {
  const [x, y, z] = CRUSH;
  k.wall(C.slab, x, y, z, [0.2, 0.05, 0.26]);
  // The hopper: four sloping plates, coal in it.
  k.add(new THREE.CylinderGeometry(0.155, 0.075, 0.15, 4, 1, true).rotateY(Math.PI / 4).translate(x, y + 0.125, z), C.yellow);
  k.add(new THREE.CylinderGeometry(0.15, 0.07, 0.15, 4, 1, true).rotateY(Math.PI / 4).scale(-1, 1, 1).translate(x, y + 0.128, z), '#b98f22');
  k.add(new THREE.ConeGeometry(0.13, 0.05, 4).rotateY(Math.PI / 4).translate(x, y + 0.18, z), COAL);
  k.box(RED, [x + 0.1, y + 0.08, z], [0.08, 0.14, 0.16]);
}

function yard(k: Kit): void {
  // Coal heap in a walled bay, the way in at the front.
  k.at([0.86, 0, 1.0], 0, () => coalHeap(k, 0, Y, 0.5, 0.3, 0.13));
  k.wall('#c9c2b4', 0.86, Y, 0.83, [0.56, 0.1, 0.03]);
  for (const s of [-1, 1]) k.wall('#c9c2b4', 0.86 + s * 0.28, Y, 0.95, [0.03, 0.1, 0.24]);
  // Office with a green in front.
  gable(k, 0.29, Y, -1.2, [0.3, 0.2, 0.3], 0.1, { wall: C.cream, foot: BRICK_D, roof: RED_D, rib: '#74281f' }, 0.03);
  gridWindow(k, [0.23, Y + 0.115, -1.05], 0.1, 0.08, 'z+', 8, 2, 2, RED_D);
  k.box(RED_D, [0.36, Y + 0.075, -1.047], [0.07, 0.14, 0.01]);
  tree(k, 0.12, Y, -0.93, 0.26, false, 3);
  tree(k, 0.44, Y, -0.83, 0.2, false, 8);
  tree(k, -1.36, Y, -0.62, 0.24, true, 1);
  tree(k, -1.33, Y, 1.33, 0.26, true, 2);
  tree(k, -1.19, Y, 1.37, 0.18, true, 5);
  tree(k, 0.42, Y, 1.32, 0.22, false, 6);
  // Pit props, barrels, crates, a mine cart on show.
  for (let i = 0; i < 9; i++) {
    const row = i < 4 ? 0 : i < 7 ? 1 : 2, c = i - [0, 4, 7][row];
    k.add(new THREE.CylinderGeometry(0.018, 0.018, 0.26, 7).rotateZ(Math.PI / 2).translate(-0.66, Y + 0.018 + row * 0.031, -0.68 + c * 0.037 + row * 0.0185), i % 2 ? C.wood : C.plankB);
  }
  for (const [x, z, c] of [[-1.38, -1.36, C.blue], [-0.66, -1.33, C.orange], [-0.58, -1.35, C.blue], [0.55, -0.62, C.orange]] as const) barrel(k, x, Y, z, c);
  crate(k, 0.47, Y, -0.55, 0.075, 0.2);
  crate(k, 0.07, Y, -1.32, 0.08, 0.5);
  mineCart(k, 0.45, 1.12, 0.6);
  for (const [x, z, d] of [[0.55, -0.42, 1], [1.4, 0.92, -1], [0.56, 1.38, 1], [-1.4, 1.1, 1]] as const) lamp(k, x, Y, z, d);
  person(k, 0.6, 0.02, C.blue, C.yellow, Y);
  person(k, 0.2, -0.76, C.orange, C.white, Y);
  person(k, 1.13, 1.1, C.orange, C.yellow, Y);
  for (const x of [0.62, 1.33]) {
    k.wall(BRICK, x, Y, 1.44, [0.07, 0.2, 0.07]);
    k.box(C.cream, [x, Y + 0.205, 1.44], [0.085, 0.018, 0.085]);
  }
}

function mineCart(k: Kit, x: number, z: number, turn: number): void {
  k.at([x, Y, z], turn, () => {
    for (const s of [-1, 1]) k.box(C.steel, [0, 0.008, s * 0.035], [0.24, 0.012, 0.01]);
    for (let i = 0; i < 4; i++) k.box(C.wood, [-0.09 + i * 0.06, 0.003, 0], [0.022, 0.008, 0.11]);
    k.plate(RED, [[-0.075, 0.1], [0.075, 0.1], [0.055, 0.03], [-0.055, 0.03]], 0.08, [0, 0, 0]);
    k.box(C.dark, [0, 0.1, 0], [0.158, 0.008, 0.088]);
    k.add(new THREE.ConeGeometry(0.055, 0.035, 6).translate(0, 0.118, 0), COAL);
    for (const a of [-1, 1]) for (const s of [-1, 1]) k.add(new THREE.CylinderGeometry(0.018, 0.018, 0.01, 10).rotateX(Math.PI / 2).translate(a * 0.038, 0.03, s * 0.036), C.black);
  });
}

// ---------------------------------------------------------------- moving parts

interface Built {
  mine: Geoms;
  wheel: Geoms;
  dumper: Geoms;
  load: Geoms;
  digger: Geoms;
}
let cache: Built | null = null;

function geoms(): Built {
  if (cache) return cache;
  const make = (f: (q: Kit) => void) => {
    const q = new Kit();
    f(q);
    return q.build();
  };
  cache = {
    mine: make((k) => {
      pit(k);
      deck(k);
      windingHouse(k);
      headframe(k);
      washery(k);
      silos(k);
      crusher(k);
      gallery(k, [CRUSH[0] + 0.12, Y + 0.13, CRUSH[2] - 0.04], [0.92, Y + 0.66, -0.6], [0.35, 0.72]);
      yard(k);
    }),
    // A spoked rope wheel facing ±Z.
    wheel: make((k) => {
      k.add(new THREE.TorusGeometry(0.125, 0.012, 5, 22), C.dark);
      for (let i = 0; i < 4; i++) k.box(C.yellow, [0, 0, 0], [0.245, 0.014, 0.01], [0, 0, (i * Math.PI) / 4]);
      k.add(new THREE.CylinderGeometry(0.024, 0.024, 0.04, 10).rotateX(Math.PI / 2), C.dark);
    }),
    // The dump truck drives towards +X.
    dumper: make((k) => {
      k.box(C.dark, [0, 0.022, 0], [0.1, 0.012, 0.034]);
      k.box(C.yellow, [0.036, 0.034, 0], [0.034, 0.026, 0.05]);
      k.box(C.yellow, [0.026, 0.058, 0.012], [0.026, 0.026, 0.026]);
      k.box('#3d4a55', [0.0395, 0.06, 0.012], [0.003, 0.016, 0.022]);
      k.plate(C.yellow, [[-0.058, 0.05], [-0.05, 0.034], [0.006, 0.03], [0.014, 0.068], [-0.058, 0.062]], 0.056, [0, 0, 0]);
      k.box(C.yellow, [0.026, 0.074, 0], [0.036, 0.005, 0.05]);
      for (const x of [0.03, -0.028]) for (const s of [-1, 1]) k.add(new THREE.CylinderGeometry(0.016, 0.016, 0.013, 10).rotateX(Math.PI / 2).translate(x, 0.016, s * 0.023), C.black);
    }),
    load: make((k) => k.add(new THREE.IcosahedronGeometry(0.03, 0).scale(1, 0.55, 0.8).translate(-0.022, 0.066, 0), COAL)),
    // The excavator: arm along +X.
    digger: make((k) => {
      k.box(C.yellow, [-0.02, 0.07, 0], [0.12, 0.055, 0.09]);
      k.box(C.dark, [-0.075, 0.065, 0], [0.03, 0.06, 0.092]);
      k.box(C.yellow, [0.025, 0.11, 0.024], [0.045, 0.04, 0.04]);
      k.box('#3d4a55', [0.049, 0.112, 0.024], [0.004, 0.028, 0.032]);
      k.bar(C.yellow, [0.03, 0.08, -0.018], [0.13, 0.17, -0.018], 0.02, 0.026);
      k.bar(C.yellow, [0.13, 0.17, -0.018], [0.2, 0.075, -0.018], 0.016, 0.02);
      k.bar(C.steel, [0.05, 0.07, -0.018], [0.1, 0.13, -0.018], 0.009);
      k.plate(C.dark, [[-0.03, 0.03], [0.02, 0.035], [0.024, -0.005], [-0.012, -0.022], [-0.034, -0.01]], 0.05, [0.2, 0.05, -0.018]);
    }),
  };
  return cache;
}

/** Seconds for a dump truck's round: a third of it each way, standing in between. */
const ROUND = 66;
const TRUCKS = 3;
const TOP = -WAY_IN - 1;
const BOTTOM = END - 3;

function Machines({ phase }: { phase: number }) {
  const g = geoms();
  const wheels = useRef<Array<THREE.Group | null>>([]);
  const trucks = useRef<Array<THREE.Group | null>>([]);
  const loads = useRef<Array<THREE.Group | null>>([]);
  const digger = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const t = clock.getElapsedTime() + phase;
    // The cage goes down and up again: the wheels turn, slow down, turn back.
    wheels.current.forEach((w, i) => {
      if (w) w.rotation.z = Math.sin(t * 0.32) * 9 * (i ? -1 : 1);
    });
    trucks.current.forEach((o, i) => {
      if (!o) return;
      const u = (t / ROUND + i / TRUCKS) % 1;
      const down = Math.min(1, u / 0.44), up = Math.min(1, Math.max(0, (u - 0.5) / 0.44));
      const s = TOP + (BOTTOM - TOP) * (down - up);
      // Each drives on its own side; at the ends it swings round to the other.
      const turn = u < 0.5 ? Math.max(0, (u - 0.44) / 0.06) : 1 - Math.max(0, (u - 0.94) / 0.06);
      const lane = 0.033 * (1 - 2 * turn);
      const way = s < 0 ? (PIT.road * -s) / WAY_IN : 0;
      const [x, y, z] = inPit(roadIn(Math.max(0, s)) + PIT.road / 2 + way + lane, angle(s), roadY(s));
      o.position.set(x, y, z);
      o.rotation.set(0, -angle(s) - Math.PI / 2 - turn * Math.PI, 0);
      const l = loads.current[i];
      if (l) l.visible = u > 0.47 && u < 0.97;
    });
    if (digger.current) digger.current.rotation.y = Math.sin(t * 0.55) * 1.1 + 0.6;
  });
  return (
    <>
      {[-1, 1].map((s, i) => (
        <group key={s} ref={(o) => (wheels.current[i] = o)} position={[HEAD.x, Y + HEAD.h + 0.155, HEAD.z + s * 0.05]}>
          <Parts g={g.wheel} cast={false} />
        </group>
      ))}
      {Array.from({ length: TRUCKS }, (_, i) => (
        <group key={i} name="dumper" ref={(o) => (trucks.current[i] = o)}>
          <Parts g={g.dumper} cast={false} />
          <group ref={(o) => (loads.current[i] = o)}>
            <Parts g={g.load} cast={false} />
          </group>
        </group>
      ))}
      <group ref={digger} name="digger" position={[PIT.x, FLOOR, PIT.z]}>
        <Parts g={g.digger} cast={false} />
      </group>
    </>
  );
}

export function MineModel({ position = [0, 0, 0], scale = 1, rotationY = 0, phase = 0 }: MineModelProps) {
  return (
    <group position={position} scale={scale} rotation={[0, rotationY, 0]}>
      <Parts g={geoms().mine} />
      <Machines phase={phase} />
      <Steam origin={[HOUSE.x - 0.2, Y + 1.12, HOUSE.z - 0.34]} count={6} rise={0.8} spread={0.25} size={0.08} color="#c9ccd0" phase={phase} />
      <Steam origin={[CRUSH[0], Y + 0.2, CRUSH[2]]} count={3} rise={0.2} spread={0.12} size={0.04} color="#b9a98d" phase={phase + 1.3} />
    </group>
  );
}
