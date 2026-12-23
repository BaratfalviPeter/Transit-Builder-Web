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
