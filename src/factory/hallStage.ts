/**
 * hallStage — what the scenes of the halls with pipes (power plant, refinery)
 * have in common: the sun, the grid on the floor, tiles and ghosts of what is
 * about to be built, small instanced balls (beads, smoke, dust), and the roof
 * and walls that open.
 */

import * as THREE from 'three';
import { rnd, type Geoms, type Slot, type V3 } from '../render/modelKit';
import type { Rot } from '../sim';
import { BOX, GHOST, MAT, clamp, ease, mod, turnOf } from './FactoryStage';
import { SUN, T } from './hall';

const m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), col = new THREE.Color();

/** Balls of any size and colour, put anew every frame. */
export class Dots {
  private readonly mesh: THREE.InstancedMesh;
  private n = 0;
  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, private readonly max: number, root: THREE.Object3D) {
    this.mesh = new THREE.InstancedMesh(geometry, material, max);
    this.mesh.setColorAt(0, col.set('#fff'));
    this.mesh.frustumCulled = false;
    root.add(this.mesh);
  }
  static beads(max: number, root: THREE.Object3D): Dots {
    return new Dots(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ toneMapped: false }), max, root);
  }
  static puffs(max: number, root: THREE.Object3D): Dots {
    return new Dots(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), max, root);
  }
  begin(): void {
    this.n = 0;
  }
  put(x: number, y: number, z: number, r: number, color: string): void {
    if (this.n >= this.max || r <= 0.001) return;
    this.mesh.setMatrixAt(this.n, m4.compose(pos.set(x, y, z), quat.identity(), scl.setScalar(r)));
    this.mesh.setColorAt(this.n++, col.set(color));
  }
  /** A streak lying along heading `a`: `long` × `r`. */
  dash(x: number, y: number, z: number, a: number, long: number, r: number, color: string): void {
    if (this.n >= this.max || r <= 0.001) return;
    this.mesh.setMatrixAt(this.n, m4.compose(pos.set(x, y, z), quat.setFromAxisAngle(UP, a), scl.set(long, r * 0.6, r)));
    this.mesh.setColorAt(this.n++, col.set(color));
  }
  /** Dust in the sun, over a floor from (x0, z0), w × d. */
  dust(n: number, x0: number, z0: number, w: number, d: number): void {
    const now = performance.now() / 1000;
    for (let i = 0; i < n; i++) {
      const x = x0 + 0.6 + rnd(i) * (w - 1.2), z = z0 + 0.6 + rnd(i + 70) * (d - 2);
      this.put(x + Math.sin(now * 0.4 + i) * 0.15, 0.4 + mod(rnd(i + 140) * 2.6 + now * 0.05 * (0.5 + rnd(i)), 2.6), z, 0.011, '#ffe9b8');
    }
  }
  done(): void {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
  dispose(): void {
    this.mesh.dispose();
  }
}

/** Low, warm sun with shadows over the hall; `light`: for weak machines. */
export function sunlight(root: THREE.Object3D, light: boolean, look: { color: string; strength: number; far: number; fill: readonly [string, number] }): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(look.color, look.strength);
  sun.position.copy(SUN).multiplyScalar(look.far);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(light ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -19, right: 19, top: 16, bottom: -15, near: 1, far: 78 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  const fill = new THREE.DirectionalLight(...look.fill);
  fill.position.set(9, 9, 12);
  root.add(sun, fill);
  return sun;
}

/** The lines of the tiles, for building (hidden at first). */
export function floorGrid(root: THREE.Object3D, w: number, d: number, color: string, opacity: number): THREE.LineSegments {
  const line: number[] = [], y = T + 0.012, x0 = -w / 2, z0 = -d / 2;
  for (let x = 0; x <= w; x++) line.push(x0 + x, y, z0, x0 + x, y, z0 + d);
  for (let z = 0; z <= d; z++) line.push(x0, y, z0 + z, x0 + w, y, z0 + z);
  const grid = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(line, 3)), new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
  grid.visible = false;
  root.add(grid);
  return grid;
}

/** Where parts stand in a hall whose corner is (x0, z0). */
export function places<P extends { kind: string; x: number; z: number; rot: Rot }>(x0: number, z0: number, sizeOf: (kind: P['kind'], rot: Rot) => readonly [number, number]) {
  const midOf = (p: P): [number, number] => {
    const [w, d] = sizeOf(p.kind, p.rot);
    return [x0 + p.x + w / 2, z0 + p.z + d / 2];
  };
  /** A point of a machine's own frame, in the hall. */
  const fromPart = (p: P, [x, y, z]: V3): V3 => {
    const [mx, mz] = midOf(p), a = turnOf(p.rot), c = Math.cos(a), s = Math.sin(a);
    return [mx + c * x + s * z, y, mz - s * x + c * z];
  };
  /** A coloured plate under each part. */
  const plates = (ps: readonly P[], mat: THREE.Material, into: THREE.Group): void => {
    for (const p of ps) {
      const [w, d] = sizeOf(p.kind, p.rot), [x, z] = midOf(p), m = new THREE.Mesh(BOX, mat);
      m.scale.set(w - 0.06, 0.02, d - 0.06);
      m.position.set(x, T + 0.03, z);
      into.add(m);
    }
  };
  return { midOf, fromPart, plates };
}

/** A see-through model of something not built yet. */
export function ghostModel(g: Geoms, at: V3, turn: number, ok: boolean): THREE.Group {
  const o = new THREE.Group();
  for (const s of Object.keys(g) as Slot[]) o.add(new THREE.Mesh(g[s], s === 'glow' ? MAT.glow : ok ? GHOST.ok : GHOST.bad));
  o.position.set(...at);
  o.rotation.y = turn;
  return o;
}

/** A new machine drops into place (`age` 0–1). */
export const landing = (age: number): number => {
  const u = clamp(age);
  return u < 1 ? Math.max(0.05, 1 + 1.6 * (u - 1) ** 3 + 0.6 * (u - 1) ** 2) : 1;
};

/** The roof's pieces fly off one after the other, then the near walls sink; `open` 0–1, `h`: the walls' height. */
export function openHall(roofs: readonly THREE.Object3D[], walls: readonly THREE.Object3D[], open: number, h: number): void {
  roofs.forEach((o, i) => {
    const u = ease(clamp(open * 1.9 - i * 0.18));
    o.position.y = h + 0.14 + u * u * 14;
    o.rotation.z = u * 0.12;
    o.visible = u < 0.995;
  });
  const w = ease(clamp(open * 1.9 - 0.75));
  for (const o of walls) {
    o.position.y = -w * (h + 0.35);
    o.visible = w < 0.97;
  }
}
