/**
 * CoalPlantModel — the coal power plant (erőmű) on a 3×3-cell lot, 2nd version
 * (the 1st: PowerPlantModel.tsx, kept in the model viewer for comparison; its
 * small helpers — Box, Pipe, Steam — are used by the other models).
 *
 * It shows the whole chain, front-left to front-right:
 *   coal yard (pile, travelling grab crane) → crusher house → inclined conveyor
 *   gallery → tall boiler house (lightning sign) → brick turbine hall →
 *   transformers → switchyard → pylon; behind: flue-gas filter on legs, ash
 *   silo, striped chimney; on the left the two hyperbolic cooling towers.
 *
 * −Z = back, +Z = front (gate), +X = right. Cell units; the slab's top is y = 0.1.
 *
 * Built from vertex-coloured parts merged into THREE geometries (matte, metal,
 * glowing) by `Kit`, once for all plants: a plant is ~10 draw calls. Walls get
 * a slight dark-to-light gradient from the ground up (soft contact shading).
 */

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchCloudShadows } from './cloudShadows';
import { Steam } from './PowerPlantModel';

type V3 = [number, number, number];
type Slot = 'matte' | 'metal' | 'glow';

export interface CoalPlantModelProps {
  position?: V3;
  scale?: number;
  rotationY?: number;
  /** Animation time offset (seconds). */
  phase?: number;
}

const MATS: Record<Slot, THREE.Material> = {
  matte: patchCloudShadows(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })),
  metal: patchCloudShadows(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.3 })),
  glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
};
const LAMP_MAT = new THREE.MeshBasicMaterial({ color: '#ff4a35', toneMapped: false });
const LAMP_GEO = new THREE.SphereGeometry(0.022, 8, 6);

const C = {
  slab: '#d8d2c6', curb: '#ece6da', joint: '#bfb7a8', asphalt: '#6b6761', gravel: '#a49c8d', line: '#e9e3d2',
  brick: '#9a4a35', brickDark: '#7c3827', stone: '#dccfb6', roof: '#5a5c61', roofRib: '#4a4c52',
  slate: '#6b7892', slateRib: '#5a6680', slateDark: '#434a59', band: '#e2dacb',
  tower: '#dedad0', towerShade: '#bdb8ac', towerDark: '#33353a', water: '#5d93a8',
  steel: '#7d828b', dark: '#2f333a', pipe: '#9aa0a7', filter: '#a7adb3', filterRib: '#8b9197',
  rust: '#8f4a2f', blue: '#4f7fae', yellow: '#e8b82e', red: '#cf4030', white: '#f1ede2',
  coal: '#26272b', wood: '#7a4a2e', crate: '#a8794a', grass: '#7f8a48', leaf: '#5f7d3a',
  window: '#ffd36b', windowDim: '#f0a94a', glass: '#3d4a55', ceramic: '#c9b8a0',
};

// ---------------------------------------------------------------- the kit

const UP = new THREE.Vector3(0, 1, 0);

/** Collects simple coloured parts and merges them per material. */
class Kit {
  private parts: Record<Slot, THREE.BufferGeometry[]> = { matte: [], metal: [], glow: [] };
  slot: Slot = 'matte';

  /** Add geometry `g` (consumed): moved by `m`, painted `color`; `shade`: colour factor per point. */
  add(g: THREE.BufferGeometry, color: string, m?: THREE.Matrix4, shade?: (x: number, y: number, z: number) => number): void {
    if (m) g.applyMatrix4(m);
    const out = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(out.attributes)) if (name !== 'position' && name !== 'normal') out.deleteAttribute(name);
    const p = out.getAttribute('position');
    const c = new THREE.Color(color);
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const k = shade ? shade(p.getX(i), p.getY(i), p.getZ(i)) : 1;
      col[i * 3] = c.r * k;
      col[i * 3 + 1] = c.g * k;
      col[i * 3 + 2] = c.b * k;
    }
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.parts[this.slot].push(out);
  }

  /** Run `f` with another material slot. */
  as(slot: Slot, f: () => void): void {
    const was = this.slot;
    this.slot = slot;
    f();
    this.slot = was;
  }

  /** A box: centre, size. */
  box(color: string, p: V3, s: V3, rot?: V3): void {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...p),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rot ?? [0, 0, 0]))),
      new THREE.Vector3(...s),
    );
    this.add(new THREE.BoxGeometry(1, 1, 1), color, m);
  }

  /** A box standing on `y0`, darker at its foot. */
  wall(color: string, x: number, y0: number, z: number, s: V3, foot = 0.72): void {
    this.add(new THREE.BoxGeometry(...s).translate(x, y0 + s[1] / 2, z), color, undefined, (_x, y) => foot + (1 - foot) * Math.min(1, (y - y0) / s[1]));
  }

  /** An upright (tapered) cylinder standing on p. */
  cyl(color: string, p: V3, rTop: number, rBot: number, h: number, seg = 12, turn = 0): void {
    this.add(new THREE.CylinderGeometry(rTop, rBot, h, seg).rotateY(turn).translate(p[0], p[1] + h / 2, p[2]), color);
  }

  ring(color: string, p: V3, R: number, r: number, seg = 20): void {
    this.add(new THREE.TorusGeometry(R, r, 4, seg).rotateX(Math.PI / 2).translate(...p), color);
  }

  /** A square bar from a to b. */
  bar(color: string, a: V3, b: V3, w: number, h = w): void {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const d = B.clone().sub(A);
    const len = d.length();
    const m = new THREE.Matrix4();
    const upright = Math.hypot(d.x, d.z) < 1e-6;
    if (upright) m.makeTranslation((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2).scale(new THREE.Vector3(w, len, w));
    else {
      m.lookAt(B, A, UP).setPosition(A.add(B).multiplyScalar(0.5)).scale(new THREE.Vector3(w, h, len));
    }
    const g = new THREE.BoxGeometry(1, 1, 1);
    // A thin bar's end faces are never seen (faces: ±x, ±y, ±z; 6 indices each).
    if (w < 0.017) {
      const all = Array.from(g.index!.array);
      g.setIndex(upright ? all.filter((_, i) => i < 12 || i >= 24) : all.slice(0, 24));
    }
    this.add(g, color, m);
  }

  /** A round pipe along points, its corners rounded with radius R. */
  pipe(color: string, pts: V3[], r: number, R = r * 2, seg = 8): void {
    const v = pts.map((p) => new THREE.Vector3(...p));
    const path = new THREE.CurvePath<THREE.Vector3>();
    let from = v[0];
    for (let i = 1; i < v.length - 1; i++) {
      const a = v[i].clone().add(v[i - 1].clone().sub(v[i]).setLength(R));
      const b = v[i].clone().add(v[i + 1].clone().sub(v[i]).setLength(R));
      path.add(new THREE.LineCurve3(from, a));
      path.add(new THREE.QuadraticBezierCurve3(a, v[i], b));
      from = b;
    }
    path.add(new THREE.LineCurve3(from, v[v.length - 1]));
    this.add(new THREE.TubeGeometry(path, v.length > 2 ? v.length * 5 : 1, r, seg), color);
  }

  /** A wire hanging from a to b. */
  wire(a: V3, b: V3, sag: number): void {
    const N = 4;
    const at = (i: number): V3 => {
      const t = i / N;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
    };
    for (let i = 0; i < N; i++) this.bar(C.dark, at(i), at(i + 1), 0.007);
  }

  /** Extrude a 2-D outline (x, y) along Z, centred on z = 0, then place it. */
  plate(color: string, pts: Array<[number, number]>, depth: number, p: V3, rotY = 0): void {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth, bevelEnabled: false });
    this.add(g.translate(0, 0, -depth / 2).rotateY(rotY).translate(...p), color);
  }

  build(): Partial<Record<Slot, THREE.BufferGeometry>> {
    const out: Partial<Record<Slot, THREE.BufferGeometry>> = {};
    for (const k of Object.keys(this.parts) as Slot[]) {
      if (!this.parts[k].length) continue;
      out[k] = mergeGeometries(this.parts[k], false)!;
      this.parts[k].forEach((g) => g.dispose());
    }
    return out;
  }
}

/** A steady pseudo-random number 0–1. */
const rnd = (i: number) => {
  const s = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};

const Y = 0.1; // the slab's top

// ---------------------------------------------------------------- ground

function ground(k: Kit): void {
  k.box(C.slab, [0, 0.05, 0], [3, 0.1, 3]);
  for (let i = -2; i <= 2; i++) {
    k.box(C.joint, [i * 0.5, Y, 0], [0.012, 0.004, 2.9]);
    k.box(C.joint, [0, Y, i * 0.5], [2.9, 0.004, 0.012]);
  }
  // Curb, open at the gate (front).
  k.box(C.curb, [0, 0.13, -1.47], [3, 0.07, 0.06]);
  k.box(C.curb, [-1.47, 0.13, 0], [0.06, 0.07, 2.88]);
  k.box(C.curb, [1.47, 0.13, 0], [0.06, 0.07, 2.88]);
  k.box(C.curb, [-0.72, 0.13, 1.47], [1.56, 0.07, 0.06]);
  k.box(C.curb, [0.95, 0.13, 1.47], [1.1, 0.07, 0.06]);
  // The road in from the gate to the crusher house, and the switchyard's gravel.
  k.box(C.asphalt, [0.23, Y + 0.004, 1.06], [0.32, 0.012, 0.88]);
  k.box(C.asphalt, [-0.02, Y + 0.004, 0.76], [0.5, 0.012, 0.28]);
  for (let i = 0; i < 4; i++) k.box(C.line, [0.23, Y + 0.012, 0.98 + i * 0.14], [0.014, 0.004, 0.07]);
  k.box(C.gravel, [0.94, Y + 0.004, 0.83], [0.92, 0.014, 1.1]);
}

// ---------------------------------------------------------------- cooling towers

const TOWERS: Array<[number, number]> = [
  [-0.96, -0.93],
  [-0.96, -0.02],
];
const TOWER_H = 1.22;
/** The shell's radius at height t (0 foot … 1 rim): a hyperbola, narrowest at 3/4. */
const towerR = (t: number) => 0.262 * Math.sqrt(1 + ((t - 0.76) / 0.6) ** 2 * (t < 0.76 ? 1.05 : 1.5));

function coolingTower(k: Kit, x: number, z: number, seed: number): void {
  const y0 = Y + 0.15;
  // Basin with water, and the shell's raking columns.
  k.cyl(C.towerShade, [x, Y, z], 0.47, 0.48, 0.05, 28);
  k.cyl(C.water, [x, Y + 0.045, z], 0.435, 0.435, 0.01, 28);
  k.cyl(C.towerDark, [x, Y + 0.05, z], 0.33, 0.36, 0.1, 20);
  const r0 = towerR(0);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2, b = a + Math.PI / 18;
    for (const c of [a - Math.PI / 18, b])
      k.bar(C.tower, [x + Math.cos(a) * 0.435, Y + 0.05, z + Math.sin(a) * 0.435], [x + Math.cos(c) * r0, y0 + 0.01, z + Math.sin(c) * r0], 0.014);
  }
  // The shell: smooth outside, dark inside; weathered streaks down from the rim.
  const outer: THREE.Vector2[] = [];
  const ROWS = 9;
  for (let i = 0; i <= ROWS; i++) outer.push(new THREE.Vector2(towerR(i / ROWS), (i / ROWS) * TOWER_H));
  const SEG = 28;
  const streak = (px: number, py: number, pz: number) => {
    const a = Math.round((Math.atan2(pz - z, px - x) / (Math.PI * 2)) * SEG + SEG) % SEG;
    const t = (py - y0) / TOWER_H;
    return 0.86 + 0.14 * Math.min(1, t * 2.2) - Math.max(0, t - 0.35) * 0.28 * rnd(a + seed * 50);
  };
  k.add(new THREE.LatheGeometry(outer, SEG).translate(x, y0, z), C.tower, undefined, streak);
  const inner = outer.slice(5).reverse().map((p) => new THREE.Vector2(p.x - 0.018, p.y));
  k.add(new THREE.LatheGeometry(inner, SEG).translate(x, y0, z), '#6d6b66');
  k.cyl(C.towerDark, [x, y0 + TOWER_H * 0.7, z], 0.25, 0.25, 0.01, 24);
  // Foot beam, rim with a walkway, ladder.
  k.ring(C.towerShade, [x, y0 + 0.005, z], r0, 0.018, SEG);
  k.ring(C.curb, [x, y0 + TOWER_H, z], towerR(1) - 0.008, 0.02, SEG);
  k.as('metal', () => {
    k.ring(C.steel, [x, y0 + TOWER_H * 0.93, z], towerR(0.93) + 0.02, 0.008, SEG);
    const la = 0.5 + seed; // towards the front-right
    const P = (t: number, off: number, side: number): V3 => {
      const r = towerR(t) + off;
      return [x + Math.cos(la) * r - Math.sin(la) * side, y0 + t * TOWER_H, z + Math.sin(la) * r + Math.cos(la) * side];
    };
    for (let i = 0; i < 6; i++) for (const s of [-0.016, 0.016]) k.bar(C.dark, P(i * 0.155, 0.012, s), P((i + 1) * 0.155, 0.012, s), 0.006);
    for (let i = 1; i < 18; i++) k.bar(C.dark, P(i * 0.0517, 0.012, -0.016), P(i * 0.0517, 0.012, 0.016), 0.005);
  });
}

// ---------------------------------------------------------------- turbine hall

const HALL = { x0: -0.18, x1: 1.34, z0: -0.42, z1: 0.12, h: 0.4, ridge: 0.17 };

function turbineHall(k: Kit): void {
  const { x0, x1, z0, z1, h, ridge } = HALL;
  const L = x1 - x0, D = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  k.box(C.stone, [cx, Y + 0.025, cz], [L + 0.05, 0.05, D + 0.05]);
  k.wall(C.brick, cx, Y, cz, [L, h, D]);
  k.box(C.stone, [cx, Y + h - 0.012, cz], [L + 0.035, 0.024, D + 0.035]);
  k.plate(C.brick, [[-D / 2, 0], [D / 2, 0], [0, ridge]], L - 0.01, [cx, Y + h, cz], Math.PI / 2);
  // Front and back: pilasters and tall windows; two bays of the front are doors.
  const BAYS = 8, bw = L / BAYS;
  for (const [z, dir] of [[z1, 1], [z0, -1]] as const) {
    for (let i = 0; i <= BAYS; i++) k.wall(C.brickDark, x0 + i * bw + (i === 0 ? 0.02 : i === BAYS ? -0.02 : 0), Y, z + dir * 0.009, [0.034, h - 0.02, 0.022]);
    for (let i = 0; i < BAYS; i++) {
      const x = x0 + (i + 0.5) * bw;
      if (dir > 0 && i === 2) {
        k.box(C.slateDark, [x, Y + 0.12, z + 0.006], [0.13, 0.24, 0.012]);
        for (let j = 0; j < 5; j++) k.box(C.steel, [x, Y + 0.03 + j * 0.045, z + 0.014], [0.12, 0.006, 0.006]);
        k.box(C.stone, [x, Y + 0.25, z + 0.012], [0.15, 0.022, 0.024]);
        continue;
      }
      const lit = rnd(i + (dir > 0 ? 3 : 40)) > 0.25;
      k.box(C.stone, [x, Y + 0.088, z + dir * 0.01], [0.115, 0.016, 0.026]);
      k.as('glow', () => {
        k.box(lit ? C.window : '#5b6670', [x, Y + 0.205, z + dir * 0.004], [0.092, 0.21, 0.01]);
        k.plate(lit ? C.window : '#5b6670', archPts(0.046), 0.01, [x, Y + 0.31, z + dir * 0.004]);
      });
      k.box(C.slateDark, [x, Y + 0.23, z + dir * 0.008], [0.008, 0.25, 0.008]);
      for (const y of [0.17, 0.24, 0.31]) k.box(C.slateDark, [x, Y + y, z + dir * 0.008], [0.092, 0.007, 0.008]);
    }
  }
  // Right gable: a big sliding door, round window.
  k.box(C.stone, [x1 + 0.005, Y + 0.15, cz], [0.012, 0.3, 0.28]);
  k.box('#3f5a78', [x1 + 0.012, Y + 0.135, cz], [0.012, 0.27, 0.24]);
  k.box(C.yellow, [x1 + 0.02, Y + 0.05, cz], [0.004, 0.018, 0.24]);
  k.box(C.slateDark, [x1 + 0.02, Y + 0.135, cz], [0.004, 0.27, 0.008]);
  k.as('glow', () => k.add(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 16).rotateZ(Math.PI / 2).translate(x1 + 0.002, Y + h + 0.045, cz), C.window));
  k.add(new THREE.TorusGeometry(0.052, 0.009, 5, 18).rotateY(Math.PI / 2).translate(x1 + 0.006, Y + h + 0.045, cz), C.stone);
  // Roof: two slopes with standing seams, the lantern (roof monitor) along the ridge.
  const slope = Math.hypot(D / 2, ridge) + 0.05, tilt = Math.atan2(ridge, D / 2);
  for (const s of [1, -1]) {
    const mz = cz + s * (Math.cos(tilt) * slope) / 2, my = Y + h + ridge + 0.012 - (Math.sin(tilt) * slope) / 2;
    k.box(C.roof, [cx, my, mz], [L + 0.08, 0.02, slope], [s * tilt, 0, 0]);
    for (let i = 0; i <= 16; i++) k.box(C.roofRib, [x0 - 0.03 + (i * (L + 0.06)) / 16, my + 0.011, mz + s * 0.004], [0.01, 0.012, slope], [s * tilt, 0, 0]);
  }
  const ly = Y + h + ridge;
  k.box(C.slate, [cx, ly + 0.02, cz], [L - 0.34, 0.09, 0.14]);
  k.as('glow', () => {
    for (let i = 0; i < 9; i++) for (const s of [1, -1]) k.box(C.window, [cx - 0.52 + i * 0.13, ly + 0.03, cz + s * 0.07], [0.095, 0.04, 0.008]);
  });
  k.box(C.roof, [cx, ly + 0.073, cz], [L - 0.28, 0.018, 0.19]);
  k.as('metal', () => {
    for (const x of [x0 + 0.42, cx, x1 - 0.42]) {
      k.cyl(C.pipe, [x, ly + 0.08, cz], 0.022, 0.022, 0.045, 10);
      k.cyl(C.steel, [x, ly + 0.125, cz], 0.012, 0.036, 0.018, 10);
    }
  });
}

/** A half-disc outline of radius r (flat side at y = 0). */
function archPts(r: number): Array<[number, number]> {
  return Array.from({ length: 9 }, (_, i) => [Math.cos((i / 8) * Math.PI) * r, Math.sin((i / 8) * Math.PI) * r]);
}

// ---------------------------------------------------------------- boiler house

const BOIL = { x: -0.13, z: -0.84, w: 0.62, d: 0.72, h: 1.12 };

function boilerHouse(k: Kit): void {
  const { x, z, w, d, h } = BOIL;
  const xr = x + w / 2, xl = x - w / 2, zf = z + d / 2, zb = z - d / 2;
  k.wall(C.stone, x, Y, z, [w + 0.03, 0.14, d + 0.03], 0.8);
  k.wall(C.slate, x, Y + 0.14, z, [w, h - 0.14, d], 0.8);
  // Cladding ribs, light bands, corner posts.
  for (let i = 1; i < 10; i++) {
    for (const zz of [zf, zb]) k.box(C.slateRib, [xl + (i * w) / 10, Y + 0.14 + (h - 0.16) / 2, zz], [0.012, h - 0.18, 0.014]);
    for (const xx of [xl, xr]) k.box(C.slateRib, [xx, Y + 0.14 + (h - 0.16) / 2, zb + (i * d) / 10], [0.014, h - 0.18, 0.012]);
  }
  k.box(C.band, [x, Y + h - 0.23, z], [w + 0.022, 0.035, d + 0.022]);
  k.box(C.rust, [x, Y + h - 0.262, z], [w + 0.02, 0.016, d + 0.02]);
  for (const cx of [xl, xr]) for (const cz of [zf, zb]) k.box(C.slateDark, [cx, Y + h / 2, cz], [0.04, h, 0.04]);
  k.box(C.slateDark, [x, Y + h + 0.012, z], [w + 0.06, 0.03, d + 0.06]);
  // Lit window strips: up the right and left sides, the back, above the hall in front.
  k.as('glow', () => {
    for (let r = 0; r < 5; r++) {
      for (const [zz, i] of [[z - 0.23, 0], [z + 0.23, 1]] as const) {
        const col = rnd(r * 3 + i) > 0.3 ? C.window : C.windowDim;
        k.box(col, [xr + 0.006, Y + 0.25 + r * 0.115, zz], [0.012, 0.055, 0.09]);
        k.box(col, [xl - 0.006, Y + 0.25 + r * 0.115, zz], [0.012, 0.055, 0.09]);
      }
      k.box(rnd(r + 9) > 0.3 ? C.window : C.windowDim, [x + 0.12, Y + 0.25 + r * 0.115, zb - 0.006], [0.2, 0.055, 0.012]);
    }
    for (let i = 0; i < 3; i++) k.box(C.window, [x + 0.02 + i * 0.105, Y + h - 0.33, zf + 0.006], [0.07, 0.05, 0.012]);
  });
  // Back: louvres and a door.
  k.box(C.slateDark, [x - 0.17, Y + 0.36, zb - 0.005], [0.16, 0.24, 0.012]);
  for (let i = 0; i < 6; i++) k.box(C.steel, [x - 0.17, Y + 0.27 + i * 0.037, zb - 0.013], [0.15, 0.008, 0.012]);
  k.box('#8a3f26', [x - 0.17, Y + 0.095, zb - 0.018], [0.1, 0.19, 0.012]);
  // The sign: a yellow lightning bolt on a dark disc, high on the front.
  k.add(new THREE.CylinderGeometry(0.105, 0.105, 0.02, 24).rotateX(Math.PI / 2).translate(x + 0.13, Y + h - 0.105, zf + 0.012), C.dark);
  k.add(new THREE.TorusGeometry(0.103, 0.01, 6, 24).translate(x + 0.13, Y + h - 0.105, zf + 0.02), C.yellow);
  k.as('glow', () =>
    k.plate('#ffc93a', [[0.018, 0.078], [-0.045, -0.012], [-0.006, -0.012], [-0.022, -0.08], [0.046, 0.018], [0.006, 0.018], [0.036, 0.078]], 0.012, [x + 0.13, Y + h - 0.105, zf + 0.026]),
  );
  // Penthouse (coal bunkers), roof plant, railing.
  const ry = Y + h + 0.027;
  k.wall(C.slate, x - 0.02, ry, z + 0.03, [0.42, 0.17, 0.44], 0.85);
  k.box(C.slateDark, [x - 0.02, ry + 0.18, z + 0.03], [0.46, 0.022, 0.48]);
  k.as('glow', () => {
    for (let i = 0; i < 4; i++) {
      k.box(C.window, [x + 0.192, ry + 0.1, z - 0.11 + i * 0.095], [0.008, 0.045, 0.06]);
      k.box(C.window, [x - 0.17 + i * 0.1, ry + 0.1, z + 0.252], [0.06, 0.045, 0.008]);
    }
  });
  k.as('metal', () => {
    for (const [px, pz, ph] of [[0.24, -0.26, 0.26], [0.16, -0.28, 0.2]] as const) {
      k.cyl(C.pipe, [x + px, ry, z + pz], 0.026, 0.026, ph, 10);
      k.ring(C.rust, [x + px, ry + ph, z + pz], 0.026, 0.008, 10);
    }
    for (const px of [-0.13, 0.02]) {
      k.box(C.pipe, [x + px, ry + 0.215, z + 0.03], [0.11, 0.05, 0.13]);
      k.cyl(C.dark, [x + px, ry + 0.24, z + 0.03], 0.042, 0.042, 0.008, 12);
    }
    const e = 0.012;
    railing(k, [[xl + e, ry, zf - e], [xr - e, ry, zf - e], [xr - e, ry, zb + e], [xl + e, ry, zb + e], [xl + e, ry, zf - e]]);
    // Zig-zag stairs up the right side.
    const sx = xr + 0.045;
    for (let f = 0; f < 4; f++) {
      const y0 = Y + 0.02 + f * 0.205, up = f % 2 === 0;
      const za = z + (up ? 0.13 : -0.13), zb2 = z + (up ? -0.13 : 0.13);
      k.bar(C.steel, [sx, y0, za], [sx, y0 + 0.205, zb2], 0.044, 0.01);
      k.bar(C.yellow, [sx + 0.026, y0 + 0.06, za], [sx + 0.026, y0 + 0.265, zb2], 0.007);
      k.box(C.steel, [sx - 0.005, y0 + 0.205, z + (up ? -0.16 : 0.16)], [0.07, 0.01, 0.07]);
    }
    for (const zz of [-0.19, 0.19]) k.bar(C.steel, [sx + 0.028, Y, z + zz], [sx + 0.028, Y + 0.86, z + zz], 0.012);
  });
}

/** A yellow handrail along points. */
function railing(k: Kit, pts: V3[], h = 0.075): void {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 0.15));
    k.bar(C.yellow, [a[0], a[1] + h, a[2]], [b[0], b[1] + h, b[2]], 0.009);
    k.bar(C.yellow, [a[0], a[1] + h * 0.5, a[2]], [b[0], b[1] + h * 0.5, b[2]], 0.006);
    for (let j = 0; j < n; j++) {
      const t = j / n;
      const p: V3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      k.bar(C.yellow, p, [p[0], p[1] + h, p[2]], 0.009);
    }
  }
}

// ---------------------------------------------------------------- flue gas: filter, chimney, ash

const CHIM: [number, number] = [1.2, -1.14];
const CHIM_H = 2.2;

function flueGas(k: Kit): void {
  const fx = 0.68, fz = -0.98, w = 0.46, d = 0.46, y0 = Y + 0.34, h = 0.36;
  k.as('metal', () => {
    // The duct out of the boiler house, widening into the filter.
    k.box(C.pipe, [0.31, Y + 0.6, fz], [0.28, 0.15, 0.2]);
    k.box(C.filterRib, [0.27, Y + 0.6, fz], [0.02, 0.18, 0.23]);
    k.box(C.filterRib, [0.4, Y + 0.6, fz], [0.02, 0.18, 0.23]);
    // Filter: ribbed casing on legs, hoppers below, rectifiers on top.
    k.wall(C.filter, fx, y0, fz, [w, h, d], 0.85);
    for (let i = 0; i <= 6; i++) {
      for (const s of [1, -1]) k.box(C.filterRib, [fx - w / 2 + (i * w) / 6, y0 + h / 2, fz + (s * d) / 2], [0.014, h, 0.018]);
      k.box(C.filterRib, [fx + w / 2, y0 + h / 2, fz - d / 2 + (i * d) / 6], [0.018, h, 0.014]);
    }
    for (const y of [y0, y0 + h]) k.box(C.steel, [fx, y, fz], [w + 0.03, 0.022, d + 0.03]);
    for (const px of [-0.115, 0.115])
      for (const pz of [-0.115, 0.115]) {
        k.cyl(C.pipe, [fx + px, y0 - 0.17, fz + pz], 0.155, 0.028, 0.17, 4, Math.PI / 4);
        k.cyl(C.dark, [fx + px, y0 - 0.2, fz + pz], 0.02, 0.02, 0.04, 8);
      }
    for (const px of [-1, 0, 1]) for (const pz of [-1, 1]) k.bar(C.dark, [fx + (px * w) / 2, Y, fz + (pz * d) / 2], [fx + (px * w) / 2, y0, fz + (pz * d) / 2], 0.022);
    for (const pz of [-1, 1])
      for (const s of [-1, 1]) k.bar(C.steel, [fx, Y + 0.02, fz + (pz * d) / 2], [fx + (s * w) / 2, y0 - 0.02, fz + (pz * d) / 2], 0.01);
    for (const px of [-0.12, 0.04]) {
      k.box(C.blue, [fx + px, y0 + h + 0.04, fz - 0.06], [0.09, 0.06, 0.12]);
      k.cyl(C.ceramic, [fx + px, y0 + h + 0.07, fz - 0.06], 0.01, 0.014, 0.05, 8);
    }
    const ty = y0 + h + 0.011, ex = w / 2, ez = d / 2;
    railing(k, [[fx - ex, ty, fz + ez], [fx + ex, ty, fz + ez], [fx + ex, ty, fz - ez], [fx - ex, ty, fz - ez]], 0.065);
    // Fan and duct to the chimney.
    k.pipe(C.pipe, [[fx + w / 2 - 0.02, y0 + 0.13, CHIM[1] + 0.03], [CHIM[0], y0 + 0.13, CHIM[1] + 0.03]], 0.07, 0.1, 12);
    for (const x of [0.95, 1.03]) k.add(new THREE.TorusGeometry(0.072, 0.009, 5, 14).rotateY(Math.PI / 2).translate(x, y0 + 0.13, CHIM[1] + 0.03), C.steel);
    // Ash silo.
    const [sx, sz] = [1.2, -0.68];
    k.cyl(C.white, [sx, Y + 0.2, sz], 0.115, 0.115, 0.34, 18);
    k.cyl(C.filterRib, [sx, Y + 0.54, sz], 0.02, 0.12, 0.07, 18);
    k.cyl(C.pipe, [sx, Y + 0.09, sz], 0.115, 0.03, 0.11, 18);
    for (const y of [0.24, 0.38, 0.52]) k.ring(C.steel, [sx, Y + y, sz], 0.117, 0.006, 18);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.bar(C.dark, [sx + a * 0.08, Y, sz + b * 0.08], [sx + a * 0.08, Y + 0.24, sz + b * 0.08], 0.016);
    k.pipe(C.rust, [[fx + 0.1, y0 - 0.2, fz + 0.115], [fx + 0.1, Y + 0.1, fz + 0.33], [sx - 0.17, Y + 0.1, fz + 0.33], [sx - 0.17, Y + 0.64, sz], [sx, Y + 0.6, sz]], 0.014, 0.05, 6);
  });
  // Chimney: concrete shaft, red-white top, galleries, ladder.
  const [cx, cz] = CHIM;
  const R = (t: number) => 0.135 - 0.062 * Math.pow(t, 0.8);
  k.wall(C.stone, cx, Y, cz, [0.36, 0.08, 0.36], 0.85);
  const N = 11;
  for (let i = 0; i < N; i++) {
    const t0 = i / N, t1 = (i + 1) / N;
    k.add(new THREE.CylinderGeometry(R(t1), R(t0), CHIM_H / N, 18, 1, true).translate(cx, Y + 0.08 + ((t0 + t1) / 2) * CHIM_H, cz), i < 5 ? C.towerShade : i % 2 ? C.red : C.white);
  }
  k.cyl(C.dark, [cx, Y + 0.08 + CHIM_H, cz], R(1) + 0.012, R(1) + 0.012, 0.035, 20);
  k.as('metal', () => {
    for (const t of [5 / N, 9 / N]) {
      const y = Y + 0.08 + t * CHIM_H, r = R(t) + 0.045;
      k.cyl(C.dark, [cx, y - 0.006, cz], r, r, 0.014, 18);
      k.ring(C.yellow, [cx, y + 0.06, cz], r - 0.004, 0.005, 18);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        k.bar(C.yellow, [cx + Math.cos(a) * (r - 0.004), y, cz + Math.sin(a) * (r - 0.004)], [cx + Math.cos(a) * (r - 0.004), y + 0.06, cz + Math.sin(a) * (r - 0.004)], 0.006);
      }
    }
    for (const s of [-0.014, 0.014]) k.bar(C.dark, [cx + s, Y + 0.08, cz + R(0) + 0.012], [cx + s, Y + 0.08 + CHIM_H * 0.98, cz + R(1) + 0.012], 0.006);
  });
}

// ---------------------------------------------------------------- coal: conveyor, crusher, yard

const CONV = { x: -0.34, from: [0.98, 0.44] as const, to: [-0.44, 1.12] as const };

function coalHandling(k: Kit): void {
  const { x, from, to } = CONV;
  const at = (t: number): V3 => [x, from[1] + (to[1] - from[1]) * t, from[0] + (to[0] - from[0]) * t];
  const ang = Math.atan2(to[1] - from[1], from[0] - to[0]);
  const len = Math.hypot(to[1] - from[1], to[0] - from[0]);
  const mid = at(0.5);
  const off = (p: V3, up: number): V3 => [p[0], p[1] + Math.cos(ang) * up, p[2] + Math.sin(ang) * up];
  // The gallery: a cladded tube with a light roof and little lit windows.
  k.box(C.slate, mid, [0.125, 0.115, len], [ang, 0, 0]);
  k.box(C.band, off(mid, 0.064), [0.15, 0.014, len + 0.02], [ang, 0, 0]);
  k.box(C.slateDark, off(mid, -0.062), [0.14, 0.014, len], [ang, 0, 0]);
  for (let i = 0; i <= 14; i++) {
    const p = at(i / 14);
    k.box(C.rust, p, [0.14, 0.122, 0.012], [ang, 0, 0]);
    if (i < 14 && i % 2 === 0) k.as('glow', () => k.box(C.window, off(at((i + 0.5) / 14), 0.012), [0.131, 0.036, 0.055], [ang, 0, 0]));
  }
  // Trestles.
  k.as('metal', () => {
    for (const t of [0.27, 0.56]) {
      const p = off(at(t), -0.07);
      for (const s of [-1, 1]) k.bar(C.dark, [x + s * 0.12, Y, p[2]], [x + s * 0.05, p[1], p[2]], 0.02);
      const ym = Y + (p[1] - Y) * 0.5;
      k.bar(C.dark, [x - 0.085, ym, p[2]], [x + 0.085, ym, p[2]], 0.012);
      k.bar(C.steel, [x - 0.12, Y, p[2]], [x + 0.085, ym, p[2]], 0.009);
      k.bar(C.steel, [x + 0.12, Y, p[2]], [x - 0.085, ym, p[2]], 0.009);
      k.box(C.stone, [x, Y + 0.012, p[2]], [0.3, 0.024, 0.06]);
    }
  });
  // Crusher house.
  const cz = 1.04;
  k.wall(C.brick, x, Y, cz, [0.27, 0.42, 0.27]);
  k.box(C.stone, [x, Y + 0.42, cz], [0.3, 0.02, 0.3]);
  k.add(new THREE.CylinderGeometry(0.03, 0.222, 0.1, 4).rotateY(Math.PI / 4).translate(x, Y + 0.48, cz), C.roof);
  for (const s of [-1, 1]) for (const zz of [-1, 1]) k.wall(C.brickDark, x + s * 0.13, Y, cz + zz * 0.13, [0.03, 0.41, 0.03]);
  k.as('glow', () => {
    for (const dz of [-0.055, 0.055]) k.box(C.window, [x + 0.136, Y + 0.3, cz + dz], [0.008, 0.07, 0.05]);
    k.box(C.window, [x, Y + 0.3, cz + 0.136], [0.07, 0.07, 0.008]);
  });
  k.box(C.slateDark, [x + 0.137, Y + 0.1, cz], [0.012, 0.2, 0.13]);
  // The feeder belt from the pile.
  k.bar(C.dark, [-0.72, Y + 0.09, cz], [x - 0.12, Y + 0.2, cz], 0.075, 0.022);
  k.bar(C.yellow, [-0.72, Y + 0.115, cz + 0.042], [x - 0.13, Y + 0.225, cz + 0.042], 0.01, 0.03);
  k.bar(C.yellow, [-0.72, Y + 0.115, cz - 0.042], [x - 0.13, Y + 0.225, cz - 0.042], 0.01, 0.03);
  for (let i = 0; i < 7; i++) k.add(new THREE.IcosahedronGeometry(0.018 + rnd(i) * 0.01, 0).translate(-0.7 + i * 0.036, Y + 0.115 + i * 0.0115, cz + (rnd(i + 5) - 0.5) * 0.03), C.coal);
  // The yard: retaining walls and the pile.
  k.wall(C.towerShade, -1.385, Y, 0.98, [0.05, 0.17, 0.72], 0.75);
  k.wall(C.towerShade, -0.99, Y, 0.625, [0.82, 0.17, 0.05], 0.75);
  coalPile(k, -1.0, 0.99, 0.72, 0.66, 0.27);
}

/** The coal pile: two overlapping heaps (rings of jittered facets) and loose lumps round them. */
function coalPile(k: Kit, cx: number, cz: number, w: number, d: number, h: number): void {
  const heap = (x: number, z: number, rx: number, rz: number, top: number, seed: number) => {
    const RINGS = 6, SEG = 17;
    const at = (r: number, a: number): V3 => {
      const t = r / RINGS, i = seed + r * 31 + (a % SEG);
      const jit = r === 0 ? 0 : (rnd(i) - 0.5) * (r === RINGS ? 0.1 : 0.16);
      const ang = ((a + (r % 2) * 0.5) / SEG) * Math.PI * 2;
      const rr = t * (1 + jit);
      // Straight flanks, a rounded top.
      const y = r === RINGS ? 0 : top * (1 - Math.pow(t, 1.25)) * (1 + (rnd(i + 7) - 0.5) * 0.16);
      return [x + Math.cos(ang) * rr * rx, Y + 0.002 + y, z + Math.sin(ang) * rr * rz];
    };
    const v: number[] = [];
    for (let r = 0; r < RINGS; r++)
      for (let a = 0; a < SEG; a++) {
        // Odd rings are turned half a step: pick the matching diagonal.
        const p0 = at(r, a), p1 = at(r, a + 1), q0 = at(r + 1, a), q1 = at(r + 1, a + 1);
        const tris = r === 0 ? [p0, q1, q0] : r % 2 ? [p0, q1, q0, p0, p1, q1] : [p0, p1, q0, p1, q1, q0];
        for (const p of tris) v.push(...p);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    // One tone per facet.
    const tone = Array.from({ length: v.length / 9 }, (_, i) => 0.75 + rnd(i * 1.7 + seed) * 0.7);
    let n = 0;
    k.add(g, '#34363c', undefined, () => tone[Math.floor(n++ / 3)]);
  };
  heap(cx - w * 0.12, cz, w * 0.38, d * 0.47, h, 1);
  heap(cx + w * 0.24, cz + d * 0.06, w * 0.27, d * 0.38, h * 0.72, 60);
  for (let i = 0; i < 18; i++) {
    const a = rnd(i) * Math.PI * 2, r = 0.95 + rnd(i + 20) * 0.12;
    k.add(new THREE.IcosahedronGeometry(0.012 + rnd(i + 40) * 0.016, 0).translate(cx + Math.cos(a) * r * w * 0.5, Y + 0.012, cz + Math.sin(a) * r * d * 0.47), C.coal);
  }
}

// ---------------------------------------------------------------- switchyard

const PYLON: [number, number] = [1.16, 1.14];

function insulator(k: Kit, x: number, y: number, z: number, h: number, r = 0.013): void {
  const n = Math.max(2, Math.round(h / 0.03));
  // A stack of little skirts (open cones; the core shows between them).
  k.add(new THREE.CylinderGeometry(r * 0.6, r * 0.6, h, 5, 1, true).translate(x, y + h / 2, z), C.ceramic);
  for (let i = 0; i < n; i++) k.add(new THREE.CylinderGeometry(r * 0.6, r * 1.35, 0.014, 7, 1, true).translate(x, y + ((i + 0.5) * h) / n, z), C.ceramic);
}

function switchyard(k: Kit): void {
  // Three transformers behind the hall wall, fire walls between them.
  const tz = 0.33;
  const xs = [0.63, 0.9, 1.17];
  k.as('metal', () => {
    for (const x of xs) {
      k.box(C.stone, [x, Y + 0.02, tz], [0.21, 0.028, 0.23]);
      k.wall(C.pipe, x, Y + 0.034, tz, [0.12, 0.13, 0.13], 0.8);
      k.box(C.steel, [x, Y + 0.168, tz], [0.13, 0.012, 0.14]);
      for (const s of [-1, 1]) for (let i = 0; i < 5; i++) k.box(C.filterRib, [x + s * 0.078, Y + 0.095, tz - 0.045 + i * 0.022], [0.036, 0.1, 0.009]);
      k.add(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 10).rotateZ(Math.PI / 2).translate(x, Y + 0.215, tz - 0.05), C.pipe);
      for (const s of [-0.035, 0.035]) k.bar(C.dark, [x + s, Y + 0.17, tz - 0.05], [x + s, Y + 0.2, tz - 0.05], 0.009);
      k.box(C.yellow, [x, Y + 0.11, tz + 0.067], [0.03, 0.03, 0.004]);
    }
  });
  for (const x of xs) for (const s of [-0.036, 0, 0.036]) insulator(k, x + s, Y + 0.172, tz + 0.03, 0.06, 0.009);
  for (const x of [0.765, 1.035]) k.wall(C.towerShade, x, Y, tz, [0.028, 0.25, 0.24], 0.8);
  // Portals with hanging insulators; breakers between.
  const X0 = 0.56, X1 = 1.24;
  k.as('metal', () => {
    for (const z of [0.6, 0.9]) {
      for (const x of [X0, X1]) {
        for (const s of [-0.035, 0.035]) k.bar(C.steel, [x, Y, z + s], [x, Y + 0.46, z + s * 0.25], 0.012);
        for (let i = 0; i < 4; i++) {
          const w0 = 0.035 - i * 0.0062, y0 = Y + i * 0.11, s = i % 2 ? 1 : -1;
          k.bar(C.steel, [x, y0, z + s * w0], [x, y0 + 0.11, z - s * (w0 - 0.006)], 0.007);
        }
      }
      for (const dy of [0.42, 0.46]) k.bar(C.steel, [X0 - 0.03, Y + dy, z], [X1 + 0.03, Y + dy, z], 0.012);
      for (let i = 0; i < 10; i++) {
        const xa = X0 + (i * (X1 - X0)) / 10, xb = X0 + ((i + 1) * (X1 - X0)) / 10;
        k.bar(C.steel, [xa, Y + (i % 2 ? 0.46 : 0.42), z], [xb, Y + (i % 2 ? 0.42 : 0.46), z], 0.007);
      }
    }
    for (const x of xs) k.box(C.filterRib, [x, Y + 0.05, 0.75], [0.13, 0.08, 0.05]);
  });
  const wx = [0.72, 0.9, 1.08];
  for (const z of [0.6, 0.9]) for (const x of wx) insulator(k, x, Y + 0.345, z, 0.07, 0.011);
  for (const x of xs) for (const s of [-0.04, 0.04]) insulator(k, x + s, Y + 0.09, 0.75, 0.12, 0.011);
  for (let i = 0; i < 3; i++) {
    k.wire([xs[i], Y + 0.232, tz + 0.03], [wx[i], Y + 0.345, 0.6], 0.012);
    k.wire([wx[i], Y + 0.345, 0.6], [xs[i] - 0.04, Y + 0.21, 0.75], 0.01);
    k.wire([xs[i] + 0.04, Y + 0.21, 0.75], [wx[i], Y + 0.345, 0.9], 0.01);
  }
  // The pylon: a tapering lattice tower with three arms.
  const [px, pz] = PYLON;
  const H = 1.02, foot = 0.1, neck = 0.024;
  const half = (y: number) => (y > 0.62 ? neck : foot + (neck - foot) * (y / 0.62));
  const corner = (y: number, i: number): V3 => {
    const w = half(y);
    return [px + (i === 0 || i === 3 ? -w : w), Y + y, pz + (i < 2 ? -w : w)];
  };
  const levels = [0, 0.24, 0.45, 0.62, 0.75, 0.88, H];
  k.as('metal', () => {
    for (let l = 0; l < levels.length - 1; l++)
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        k.bar(C.steel, corner(levels[l], i), corner(levels[l + 1], i), 0.01);
        k.bar(C.steel, corner(levels[l], i), corner(levels[l + 1], j), 0.005);
        k.bar(C.steel, corner(levels[l], j), corner(levels[l + 1], i), 0.005);
        k.bar(C.steel, corner(levels[l + 1], i), corner(levels[l + 1], j), 0.005);
      }
    k.cyl(C.steel, [px, Y + H, pz], 0.002, 0.03, 0.07, 4, Math.PI / 4);
    for (const [y, r] of ARMS)
      for (const s of [-1, 1]) {
        for (const zz of [-neck, neck]) k.bar(C.steel, [px + s * neck, Y + y, pz + zz], [px + s * r, Y + y, pz], 0.009);
        k.bar(C.steel, [px + s * neck, Y + y + 0.07, pz], [px + s * r, Y + y, pz], 0.008);
      }
  });
  for (let i = 0; i < 4; i++) k.box(C.stone, [corner(0, i)[0], Y + 0.015, corner(0, i)[2]], [0.05, 0.03, 0.05]);
  ARMS.forEach(([y, r]) => {
    for (const s of [-1, 1]) insulator(k, px + s * r, Y + y - 0.065, pz, 0.06, 0.011);
  });
  // Down to the second portal.
  k.wire([wx[0], Y + 0.42, 0.9], [px - ARMS[0][1], Y + ARMS[0][0] - 0.065, pz], 0.03);
  k.wire([wx[1], Y + 0.42, 0.9], [px - ARMS[1][1], Y + ARMS[1][0] - 0.065, pz], 0.03);
  k.wire([wx[2], Y + 0.42, 0.9], [px - ARMS[2][1], Y + ARMS[2][0] - 0.065, pz], 0.03);
  // Fence.
  fence(k, [[0.5, 0.56], [0.5, 1.36], [1.39, 1.36], [1.39, 0.29]]);
}
/** The pylon's arms: height, reach. */
const ARMS: Array<[number, number]> = [
  [0.66, 0.15],
  [0.78, 0.2],
  [0.9, 0.13],
];

function fence(k: Kit, pts: Array<[number, number]>): void {
  k.as('metal', () => {
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const n = Math.round(Math.hypot(bx - ax, bz - az) / 0.13);
      for (const y of [0.05, 0.13]) k.bar(C.pipe, [ax, Y + y, az], [bx, Y + y, bz], 0.007);
      for (let j = 0; j <= n; j++) {
        const x = ax + ((bx - ax) * j) / n, z = az + ((bz - az) * j) / n;
        k.bar(C.dark, [x, Y, z], [x, Y + 0.145, z], 0.012);
      }
    }
  });
}

// ---------------------------------------------------------------- office, pipes, small things

function office(k: Kit): void {
  const x = 0.13, z = 0.36, w = 0.46, d = 0.24, h = 0.28;
  k.wall(C.white, x, Y, z, [w, h, d], 0.82);
  k.box(C.blue, [x, Y + h + 0.012, z], [w + 0.035, 0.026, d + 0.035]);
  k.box(C.roof, [x, Y + h + 0.026, z], [w - 0.01, 0.006, d - 0.01]);
  k.as('glow', () => {
    for (const y of [0.09, 0.205])
      for (let i = 0; i < 5; i++) {
        const lit = rnd(i * 7 + y * 100) > 0.42;
        if (y < 0.1 && i === 3) continue;
        k.box(lit ? C.window : '#53626f', [x - 0.172 + i * 0.086, Y + y, z + d / 2 + 0.003], [0.056, 0.055, 0.008]);
      }
    for (const y of [0.09, 0.205]) for (const s of [-1, 1]) k.box('#53626f', [x + s * (w / 2 + 0.003), Y + y, z], [0.008, 0.055, 0.11]);
  });
  k.box('#3f5a78', [x + 0.086, Y + 0.07, z + d / 2 + 0.004], [0.062, 0.14, 0.01]);
  k.box(C.blue, [x + 0.086, Y + 0.155, z + d / 2 + 0.03], [0.1, 0.012, 0.06]);
  k.as('metal', () => {
    k.box(C.pipe, [x - 0.12, Y + h + 0.055, z], [0.1, 0.055, 0.08]);
    k.cyl(C.dark, [x - 0.12, Y + h + 0.083, z], 0.03, 0.03, 0.006, 10);
    k.bar(C.dark, [x + 0.17, Y + h, z - 0.06], [x + 0.17, Y + h + 0.2, z - 0.06], 0.007);
    k.bar(C.dark, [x + 0.14, Y + h + 0.17, z - 0.06], [x + 0.2, Y + h + 0.17, z - 0.06], 0.006);
  });
  // A strip of green with two trees and a hedge.
  k.box(C.grass, [x - 0.02, Y + 0.012, 0.55], [0.4, 0.024, 0.09]);
  for (const [tx, s] of [[x - 0.17, 1], [x + 0.02, 0.85]] as const) {
    k.cyl(C.wood, [tx, Y + 0.02, 0.55], 0.008, 0.011, 0.07, 6);
    k.add(facet(new THREE.IcosahedronGeometry(0.058 * s, 1).scale(1, 1.25, 1).translate(tx, Y + 0.13, 0.55)), C.leaf, undefined, (_x, y) => 0.75 + (y - Y) * 2);
  }
  k.wall(C.leaf, x + 0.12, Y + 0.02, 0.55, [0.1, 0.045, 0.05], 0.7);
}

/** Flat-shade a geometry. */
function facet(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const f = g.index ? g.toNonIndexed() : g;
  f.computeVertexNormals();
  return f;
}

function pipesAndProps(k: Kit): void {
  k.as('metal', () => {
    // Cooling water: a pair of mains along the towers, into the turbine hall.
    const y = Y + 0.065;
    k.pipe(C.blue, [[-0.55, y, -0.62], [-0.49, y, -0.62], [-0.49, y, -0.1], [HALL.x0, y, -0.1]], 0.036, 0.07, 10);
    k.pipe(C.rust, [[-0.52, y, 0.02], [HALL.x0, y, 0.02]], 0.036, 0.07, 10);
    for (const [x, z] of [[-0.42, -0.1], [-0.26, -0.1], [-0.42, 0.02], [-0.26, 0.02]]) k.add(new THREE.TorusGeometry(0.038, 0.009, 4, 10).rotateY(Math.PI / 2).translate(x, y, z), C.steel);
    for (const z of [-0.3, -0.48]) k.add(new THREE.TorusGeometry(0.038, 0.009, 4, 10).translate(-0.49, y, z), C.steel);
    // Steam lines from the boiler house over the hall's back.
    for (const [x, m] of [[0.0, C.pipe], [0.1, C.rust]] as const) k.pipe(m, [[x, Y + 0.5, -0.5], [x, Y + 0.5, -0.4]], 0.03, 0.05, 10);
    // Lamp posts.
    for (const [x, z, s] of [[0.44, 1.3, -1], [0.02, 1.3, 1], [-0.52, 0.42, 1]] as const) {
      k.bar(C.dark, [x, Y, z], [x, Y + 0.3, z], 0.01);
      k.bar(C.dark, [x, Y + 0.3, z], [x + s * 0.06, Y + 0.31, z], 0.008);
    }
    // Barrels.
    for (const [x, z, c] of [[-1.38, 0.5, C.blue], [-1.3, 0.52, C.rust], [-1.35, 0.42, '#3f5a78'], [0.36, -1.36, C.blue], [0.28, -1.38, C.rust]] as const) {
      k.cyl(c, [x, Y, z], 0.033, 0.033, 0.085, 10);
      k.ring(C.dark, [x, Y + 0.05, z], 0.033, 0.003, 10);
    }
  });
  k.as('glow', () => {
    for (const [x, z] of [[0.38, 1.3], [0.08, 1.3], [-0.46, 0.42]]) k.box('#fff0bd', [x, Y + 0.302, z], [0.035, 0.01, 0.02]);
  });
  // Crates on pallets, behind the filter and by the gable door.
  for (const [x, z] of [[1.41, -0.38], [0.02, 1.02]] as const) {
    if (z > 0) continue;
    k.box('#b48a5a', [x - 0.02, Y + 0.012, z], [0.1, 0.022, 0.13]);
    k.box(C.crate, [x - 0.02, Y + 0.062, z - 0.025], [0.075, 0.075, 0.07]);
    k.box('#7d5634', [x - 0.02, Y + 0.047, z + 0.04], [0.055, 0.048, 0.05]);
  }
  // Gate barrier.
  k.box(C.white, [0.44, Y + 0.05, 1.42], [0.045, 0.1, 0.045]);
  for (let i = 0; i < 5; i++) k.bar(i % 2 ? C.white : C.red, [0.43 - i * 0.05, Y + 0.1 + i * 0.045, 1.42], [0.38 - i * 0.05, Y + 0.145 + i * 0.045, 1.42], 0.013);
  // A wheel loader by the pile.
  const [lx, lz] = [-0.6, 0.78];
  k.box(C.yellow, [lx, Y + 0.066, lz], [0.075, 0.05, 0.13]);
  k.box(C.yellow, [lx, Y + 0.09, lz + 0.035], [0.07, 0.025, 0.055]);
  k.box(C.dark, [lx, Y + 0.118, lz - 0.01], [0.058, 0.06, 0.05]);
  k.box(C.yellow, [lx, Y + 0.152, lz - 0.01], [0.066, 0.01, 0.058]);
  for (const sx of [-1, 1]) for (const sz of [-0.045, 0.045]) k.add(new THREE.CylinderGeometry(0.03, 0.03, 0.026, 12).rotateZ(Math.PI / 2).translate(lx + sx * 0.043, Y + 0.03, lz + sz), '#1f2125');
  k.bar(C.yellow, [lx - 0.02, Y + 0.075, lz - 0.05], [lx - 0.02, Y + 0.04, lz - 0.12], 0.012);
  k.bar(C.yellow, [lx + 0.02, Y + 0.075, lz - 0.05], [lx + 0.02, Y + 0.04, lz - 0.12], 0.012);
  k.box(C.steel, [lx, Y + 0.03, lz - 0.13], [0.1, 0.045, 0.03]);
}

// ---------------------------------------------------------------- moving: the grab crane

const CRANE = { z0: 0.665, z1: 1.36, y: 0.5 };

function craneParts(): { frame: Kit; trolley: Kit } {
  const { z0, z1, y } = CRANE;
  const frame = new Kit();
  frame.slot = 'metal';
  for (const z of [z0, z1]) {
    for (const s of [-1, 1]) frame.bar(C.yellow, [s * 0.085, Y + 0.03, z], [s * 0.04, y, z], 0.022);
    frame.box(C.dark, [0, Y + 0.022, z], [0.23, 0.03, 0.03]);
    frame.bar(C.yellow, [-0.065, Y + 0.2, z], [0.065, Y + 0.2, z], 0.014);
  }
  for (const s of [-0.04, 0.04]) {
    for (const dy of [0, 0.07]) frame.bar(C.yellow, [s, y + dy, z0 - 0.03], [s, y + dy, z1 + 0.03], 0.014);
    for (let i = 0; i < 10; i++) {
      const a = z0 + ((z1 - z0) * i) / 10, b = z0 + ((z1 - z0) * (i + 1)) / 10;
      frame.bar(C.yellow, [s, y + (i % 2 ? 0.07 : 0), a], [s, y + (i % 2 ? 0 : 0.07), b], 0.008);
    }
  }
  frame.box(C.slateDark, [0.085, y - 0.03, z1 - 0.06], [0.065, 0.075, 0.08]);
  const trolley = new Kit();
  trolley.slot = 'metal';
  trolley.box(C.dark, [0, y + 0.09, 0], [0.11, 0.035, 0.08]);
  trolley.box(C.red, [0, y + 0.12, 0], [0.05, 0.03, 0.05]);
  return { frame, trolley };
}

function grabParts(): Kit {
  const g = new Kit();
  g.slot = 'metal';
  for (const s of [-1, 1]) {
    g.plate(C.dark, [[0, 0], [s * 0.05, 0.005], [s * 0.052, -0.035], [0, -0.06]], 0.07, [0, 0, 0]);
    g.bar(C.dark, [s * 0.035, 0, 0], [0, 0.045, 0], 0.01);
  }
  g.box(C.yellow, [0, 0.048, 0], [0.03, 0.02, 0.05]);
  return g;
}

// ---------------------------------------------------------------- the model

type Geoms = Partial<Record<Slot, THREE.BufferGeometry>>;
let cache: { plant: Geoms; frame: Geoms; trolley: Geoms; grab: Geoms } | null = null;

/** The merged geometry (built once, shared by every plant). */
function geoms() {
  if (cache) return cache;
  const k = new Kit();
  ground(k);
  TOWERS.forEach(([x, z], i) => coolingTower(k, x, z, i));
  turbineHall(k);
  boilerHouse(k);
  flueGas(k);
  coalHandling(k);
  switchyard(k);
  office(k);
  pipesAndProps(k);
  const { frame, trolley } = craneParts();
  cache = { plant: k.build(), frame: frame.build(), trolley: trolley.build(), grab: grabParts().build() };
  return cache;
}

function Parts({ g }: { g: Geoms }) {
  return (
    <>
      {(Object.keys(g) as Slot[]).map((s) => (
        <mesh key={s} geometry={g[s]} material={MATS[s]} castShadow={s !== 'glow'} receiveShadow={s !== 'glow'} />
      ))}
    </>
  );
}

/** The grab crane over the coal pile: travels, dips into the pile, comes up. */
function GrabCrane({ phase }: { phase: number }) {
  const g = geoms();
  const crane = useRef<THREE.Group>(null);
  const trolley = useRef<THREE.Group>(null);
  const grab = useRef<THREE.Group>(null);
  const rope = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const t = clock.getElapsedTime() + phase;
    if (!crane.current || !trolley.current || !grab.current || !rope.current) return;
    crane.current.position.x = -0.98 + Math.sin(t * 0.16) * 0.2;
    trolley.current.position.z = 1.0 + Math.sin(t * 0.37) * 0.17;
    const drop = 0.09 + 0.05 * (1 - Math.cos(t * 0.74)); // 0.09 … 0.19 below the beam
    grab.current.position.y = CRANE.y - drop;
    rope.current.scale.y = drop;
    rope.current.position.y = CRANE.y + 0.05 - drop / 2;
  });
  return (
    <group ref={crane} name="grab-crane">
      <Parts g={g.frame} />
      <group ref={trolley} name="trolley">
        <Parts g={g.trolley} />
        <mesh ref={rope} material={ROPE_MAT} geometry={ROPE_GEO} />
        <group ref={grab} name="grab">
          <Parts g={g.grab} />
        </group>
      </group>
    </group>
  );
}
const ROPE_MAT = new THREE.MeshStandardMaterial({ color: '#1d1f23' });
const ROPE_GEO = new THREE.BoxGeometry(0.008, 1, 0.008);

/** Blinking aviation lights on the chimney, the towers' rims and the pylon. */
function AviationLights({ phase }: { phase: number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.visible = (clock.getElapsedTime() + phase) % 1.6 < 0.7;
  });
  const spots = useMemo<V3[]>(() => {
    const out: V3[] = [];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.8;
      out.push([CHIM[0] + Math.cos(a) * 0.1, Y + 0.08 + CHIM_H + 0.02, CHIM[1] + Math.sin(a) * 0.1]);
    }
    for (const [x, z] of TOWERS) out.push([x + 0.2, Y + 0.15 + TOWER_H + 0.025, z + 0.2]);
    out.push([PYLON[0], Y + 1.09, PYLON[1]]);
    return out;
  }, []);
  return (
    <group ref={ref} name="aviation-lights">
      {spots.map((p, i) => (
        <mesh key={i} position={p} geometry={LAMP_GEO} material={LAMP_MAT} />
      ))}
    </group>
  );
}

export function CoalPlantModel({ position = [0, 0, 0], scale = 1, rotationY = 0, phase = 0 }: CoalPlantModelProps) {
  const g = geoms();
  return (
    <group position={position} scale={scale} rotation={[0, rotationY, 0]}>
      <Parts g={g.plant} />
      <GrabCrane phase={phase} />
      <AviationLights phase={phase} />
      {TOWERS.map(([x, z], i) => (
        <Steam key={i} origin={[x, Y + 0.1 + TOWER_H, z]} count={12} rise={1.05} spread={0.34} size={0.17} phase={phase + i * 1.7} />
      ))}
      <Steam origin={[CHIM[0], Y + 0.12 + CHIM_H, CHIM[1]]} count={6} rise={0.8} spread={0.32} size={0.1} color="#b9bcc0" phase={phase + 0.6} />
      <Steam origin={[BOIL.x + 0.24, Y + BOIL.h + 0.28, BOIL.z - 0.26]} count={3} rise={0.4} spread={0.12} size={0.05} phase={phase + 2.3} />
    </group>
  );
}
