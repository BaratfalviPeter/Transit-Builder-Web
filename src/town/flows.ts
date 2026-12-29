/**
 * Flows — which districts people want to get between (mixed towns, sim/town.ts
 * `demand`): a bow over the roofs from district to district, wider where more of
 * them go; the part that goes by bus, tram or underground in green, by car in orange.
 */

import * as THREE from 'three';
import { clamp } from '../factory/FactoryStage';
import type { TownSim } from '../sim/town';
import type { Demand } from '../sim/townPeople';
import { OX, OZ, Sheet } from './ground';

/** So many are shown, if they are at least this share of the biggest. */
const MOST = 6, LEAST = 0.12, SEEN = 0.8;
const CAR = '#e58a3c', LINE = '#2c9c72', DARK = '#4d7fb8';
export interface Flow extends Demand {
  /** Its highest point (world), for the label. */
  top: THREE.Vector3;
  /** Of all trips in the town. */
  share: number;
}

export class Flows {
  private readonly mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false }));
  private on = false;

  constructor(private readonly town: TownSim, parent: THREE.Object3D) {
    this.mesh.renderOrder = 5;
    this.mesh.frustumCulled = this.mesh.visible = false;
    parent.add(this.mesh);
  }

  /** Draw them anew (or hide them); what is shown, for the labels. */
  show(on: boolean): Flow[] {
    this.on = on;
    if (!on) return [];
    const every = this.town.demand(), sum = every.reduce((a, d) => a + d.n, 0) || 1, all = every.filter((d) => d.a !== d.b && d.a > 0), top = all[0]?.n ?? 0, s = new Sheet(), out: Flow[] = [];
    for (const d of all.slice(0, MOST)) {
      if (d.n < top * LEAST) continue;
      const [ax, az] = this.town.middleOf(d.a), [bx, bz] = this.town.middleOf(d.b), len = Math.hypot(bx - ax, bz - az) || 1, side = Math.min(2.2, len * 0.12), high = 1.2 + len * 0.09;
      const at = (u: number, y = 0): [number, number, number] => {
        const k = 4 * u * (1 - u);
        return [ax + (bx - ax) * u - ((bz - az) / len) * side * k + OX, 0.3 + high * k + y, az + (bz - az) * u + ((bx - ax) / len) * side * k + OZ];
      };
      const line = (a: number, b: number, y: number) => Array.from({ length: 25 }, (_, i) => at(a + ((b - a) * i) / 24, y)), half = 0.08 + 0.24 * (d.n / top);
      s.band(line(0, 1, 0), half + 0.07, '#fffdf6');
      const car = d.byCar ?? 1;
      if (d.byCar === null) s.band(line(0, 1, 0.01), half, DARK);
      else {
        if (car > 0.01) s.band(line(0, car, 0.01), half, CAR);
        if (car < 0.99) s.band(line(car, 1, 0.01), half, LINE);
      }
      for (const u of [0, 1]) {
        const [x, y, z] = at(u, 0.02);
        s.disc(x, y, z, half + 0.27, '#fffdf6');
        s.disc(x, y + 0.01, z, half + 0.18, DARK);
      }
      out.push({ ...d, share: d.n / sum, top: new THREE.Vector3(...at(0.5, 0.2)) });
    }
    this.mesh.geometry.dispose();
    this.mesh.geometry = s.build();
    return out;
  }

  frame(dt: number): void {
    const m = this.mesh.material;
    m.opacity = Math.min(SEEN, clamp(m.opacity + (this.on ? dt : -dt) * 5));
    this.mesh.visible = m.opacity > 0.01;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
