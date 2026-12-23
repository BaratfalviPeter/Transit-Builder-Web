/**
 * modelKit — builds a detailed low-poly model as a few merged, vertex-coloured
 * geometries (one per material slot: matte, metal, glow), so a whole building
 * is ~3 draw calls. Used by CoalPlantModel, StationModel, TruckStopModel.
 *
 *   const k = new Kit(); k.wall('#9a4a35', x, y0, z, [w, h, d]); k.as('glow', () => …);
 *   const g = k.build();  …  <Parts g={g} />
 *
 * Build once at module level / in a cache and share it: never per render.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchCloudShadows } from './cloudShadows';

export type V3 = [number, number, number];
export type Slot = 'matte' | 'metal' | 'glow';
export type Geoms = Partial<Record<Slot, THREE.BufferGeometry>>;

export const MATS: Record<Slot, THREE.Material> = {
  matte: patchCloudShadows(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })),
  metal: patchCloudShadows(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.3 })),
  glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
};

const UP = new THREE.Vector3(0, 1, 0);

/** Collects simple coloured parts and merges them per material. */
export class Kit {
  private parts: Record<Slot, THREE.BufferGeometry[]> = { matte: [], metal: [], glow: [] };
  slot: Slot = 'matte';
  private frame: THREE.Matrix4 | null = null;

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
    if (this.frame) out.applyMatrix4(this.frame);
    this.parts[this.slot].push(out);
  }

  /** Run `f` with another material slot. */
  as(slot: Slot, f: () => void): void {
    const was = this.slot;
    this.slot = slot;
    f();
    this.slot = was;
  }

  /** Run `f` in a frame of its own: moved to `p`, turned about Y (then `scale`d). */
  at(p: V3, turn: number, f: () => void, scale = 1): void {
    const was = this.frame;
    const m = new THREE.Matrix4().makeRotationY(turn).scale(new THREE.Vector3(scale, scale, scale)).setPosition(...p);
    this.frame = was ? was.clone().multiply(m) : m;
    f();
    this.frame = was;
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
    for (let i = 0; i < N; i++) this.bar('#2f333a', at(i), at(i + 1), 0.007);
  }

  /** Extrude a 2-D outline (x, y) along Z, centred on z = 0, then place it. */
  plate(color: string, pts: Array<[number, number]>, depth: number, p: V3, rotY = 0): void {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth, bevelEnabled: false });
    this.add(g.translate(0, 0, -depth / 2).rotateY(rotY).translate(...p), color);
  }

  build(): Geoms {
    const out: Geoms = {};
    for (const k of Object.keys(this.parts) as Slot[]) {
      if (!this.parts[k].length) continue;
      out[k] = mergeGeometries(this.parts[k], false)!;
      this.parts[k].forEach((g) => g.dispose());
    }
    return out;
  }
}

/** A steady pseudo-random number 0–1. */
export const rnd = (i: number) => {
  const s = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};

/** A heap of coal in two humps: centre cx, its edge at height y, L × W wide, H high. */
export function coalHeap(k: Kit, cx: number, y: number, L: number, W: number, H: number): void {
  const NX = 16, NZ = 6;
  const at = (i: number, j: number): V3 => {
    const u = (i / NX) * 2 - 1, v = (j / NZ) * 2 - 1;
    const edge = i === 0 || j === 0 || i === NX || j === NZ;
    const n = rnd(i * 13 + j * 7);
    const hump = Math.max(0.55, Math.cos((u - 0.42) * 2), Math.cos((u + 0.42) * 2));
    const h = edge ? 0 : H * (1 - v * v) * hump * (1 - u ** 8) * (0.8 + n * 0.4);
    return [cx + (u * L) / 2 + (edge ? 0 : (n - 0.5) * L * 0.024), y + h, (v * W) / 2 + (edge ? 0 : (rnd(i * 5 + j * 11) - 0.5) * W * 0.05)];
  };
  const v: number[] = [];
  for (let i = 0; i < NX; i++)
    for (let j = 0; j < NZ; j++) {
      const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
      v.push(...a, ...c, ...b, ...b, ...c, ...d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  let n = 0;
  k.add(g, '#2b2c31', undefined, () => 0.7 + rnd(Math.floor(n++ / 3) * 1.3) * 0.9);
  for (let i = 0; i < 14; i++) {
    const x = cx + (rnd(i) - 0.5) * L * 0.85, z = (rnd(i + 30) - 0.5) * W * 0.55;
    k.add(new THREE.IcosahedronGeometry(H * (0.18 + rnd(i + 60) * 0.14), 0).translate(x, y + H * 0.68, z), i % 3 ? '#3a3b41' : '#232428');
  }
}

/** Soft contact shadow: a dark patch fading out at its edge, just over the ground (for vehicles: the
 * shadow map is baked, so they can't cast into it). */
export function contactShadow(x0: number, x1: number, w: number, y = 0.004): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const f = 0.045; // the fade's width
  const ring = (g: number, a: number) => {
    for (const [x, z] of [[x0 - g, -w - g], [x1 + g, -w - g], [x1 + g, w + g], [x0 - g, w + g]]) {
      pos.push(x, y, z);
      col.push(0, 0, 0, a);
    }
  };
  ring(-0.012, 0.5);
  ring(f, 0);
  idx.push(0, 2, 1, 0, 3, 2);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    idx.push(i, j, 4 + j, i, 4 + j, 4 + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  return g;
}
export const SHADOW_MAT = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });

/**
 * A built kit's meshes. `cast` false for small moving parts: the shadow map is
 * baked (ShadowController), their shadow would stay where they were.
 */
export function Parts({ g, cast = true }: { g: Geoms; cast?: boolean }) {
  return (
    <>
      {(Object.keys(g) as Slot[]).map((s) => (
        <mesh key={s} geometry={g[s]} material={MATS[s]} castShadow={cast && s !== 'glow'} receiveShadow={s !== 'glow'} />
      ))}
    </>
  );
}
