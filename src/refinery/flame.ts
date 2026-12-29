/**
 * The flame of the flare: three tongues within each other (red, orange, pale
 * core), made of rings that waver upwards and lean with the wind, and a few
 * licks that tear off its tip. One small mesh, bent anew every frame.
 */

import * as THREE from 'three';

const RINGS = 11, SIDES = 9;
/** Radius along the height: narrow at the burner, a belly, a drawn-out tip. */
const wide = (u: number) => Math.sin(Math.PI * Math.min(1, u * 0.96 + 0.04) ** 0.62) * (1 - u) ** 0.35;
interface Tongue { r: number; h: number; low: string; top: string; opacity: number; seed: number }
const TONGUES: readonly Tongue[] = [
  { r: 0.52, h: 2.3, low: '#ff8a2a', top: '#e8401c', opacity: 0.82, seed: 0 },
  { r: 0.36, h: 1.65, low: '#ffc043', top: '#ff7a26', opacity: 0.92, seed: 2.1 },
  { r: 0.2, h: 1.0, low: '#fffbe0', top: '#ffd75e', opacity: 1, seed: 4.4 },
];
const LICKS = 5;

export class FlareFlame {
  readonly root = new THREE.Group();
  private readonly tongues: Array<{ g: THREE.BufferGeometry; def: Tongue }> = [];
  private readonly licks: THREE.Mesh[] = [];

  constructor() {
    for (const def of TONGUES) {
      const g = new THREE.BufferGeometry(), cs: number[] = [], index: number[] = [], a = new THREE.Color(def.low), b = new THREE.Color(def.top), c = new THREE.Color();
      for (let i = 0; i <= RINGS; i++) for (let j = 0; j < SIDES; j++) {
        c.copy(a).lerp(b, (i / RINGS) ** 0.8);
        cs.push(c.r, c.g, c.b);
        if (i < RINGS) {
          const p = i * SIDES + j, q = i * SIDES + ((j + 1) % SIDES);
          index.push(p, p + SIDES, q, q, p + SIDES, q + SIDES);
        }
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((RINGS + 1) * SIDES * 3), 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3));
      g.setIndex(index);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: def.opacity, depthWrite: false }));
      m.frustumCulled = false;
      // (From the outside in: the pale core shines through.)
      m.renderOrder = 1 + this.tongues.length;
      this.root.add(m);
      this.tongues.push({ g, def });
    }
    const drop = new THREE.OctahedronGeometry(0.13, 0).scale(0.75, 1.7, 0.75), paint = new THREE.MeshBasicMaterial({ color: '#ff7a26', toneMapped: false });
    for (let i = 0; i < LICKS; i++) {
      const m = new THREE.Mesh(drop, paint);
      this.licks.push(m);
      this.root.add(m);
    }
  }

  /** `size` 0…: how much burns; `t`: seconds. */
  frame(size: number, t: number): void {
    this.root.visible = size > 0.03;
    if (!this.root.visible) return;
    const s = 0.45 + size * 0.75;
    /** The wind bends it more the higher it is; waves run up along it. */
    const lean = (y: number): [number, number] => {
      const u = y / 2.4;
      return [(0.55 + Math.sin(t * 0.7) * 0.2) * u * u + Math.sin(t * 6 - y * 3.4) * 0.11 * u, Math.sin(t * 4.7 - y * 2.9 + 1) * 0.1 * u];
    };
    for (const { g, def } of this.tongues) {
      const p = g.getAttribute('position') as THREE.BufferAttribute, h = def.h * (1 + Math.sin(t * 9 + def.seed) * 0.07 + Math.sin(t * 5.3 + def.seed * 2) * 0.09);
      for (let i = 0; i <= RINGS; i++) {
        const u = i / RINGS, y = u * h, [x, z] = lean(y);
        for (let j = 0; j < SIDES; j++) {
          const a = (j / SIDES) * Math.PI * 2 + u * 1.1, r = i === RINGS ? 0 : def.r * wide(u) * (1 + Math.sin(a * 2 + t * 7 - y * 5 + def.seed) * 0.16 + Math.sin(a * 3 - t * 5 - y * 4) * 0.09);
          p.setXYZ(i * SIDES + j, (x + Math.cos(a) * r) * s, y * s, (z + Math.sin(a) * r) * s);
        }
      }
      p.needsUpdate = true;
    }
    this.licks.forEach((m, i) => {
      const u = (t * 0.9 + i / LICKS) % 1, y = 1.7 + u * 1.7, [x, z] = lean(y);
      m.position.set((x + Math.sin(i * 2.4 + t) * 0.12) * s, y * s, (z + Math.cos(i * 1.9 + t) * 0.1) * s);
      m.scale.setScalar(Math.max(0.001, Math.sin(Math.PI * u) * (1 - u * 0.4)) * s);
      m.rotation.set(0, t * 2 + i, 0.3);
    });
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    });
  }
}
