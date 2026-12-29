/**
 * districts — planned towns: what shows how the town is laid out. The districts
 * that haven't opened yet lie in the shade; during the holiday the new one has a
 * dashed border, and pegs show where homes can go up. (The flags are places:
 * models.ts `siteModel`; the rules: sim/town.ts.) The green strips of avenues, too.
 */

import * as THREE from 'three';
import { Swarm } from '../factory/FactoryStage';
import { TH, TW, cell, cellX, cellZ, inTown, type TownSim } from '../sim/town';
import { Sheet, wx, wz } from './ground';
import { houseFrame } from './halls';
import * as M from './models';

const SHADE = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
const DASH = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
const GREEN = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
const Y = 0.034;

/** Along one side of a cell (d: 0, 2, 4, 6), a dash. */
function dash(s: Sheet, c: number, d: number, color: string): void {
  const x = wx(c), z = wz(c), [dx, dz] = [[1, 0], [0, 1], [-1, 0], [0, -1]][d / 2];
  const at = (k: number): [number, number, number] => [x + dx * 0.5 + dz * k, Y + 0.012, z + dz * 0.5 + dx * k];
  s.band([at(-0.3), at(0.3)], 0.06, color);
}
/** The middle of an avenue's strip through each cell without a road over it. */
export function greenSheet(t: TownSim): THREE.BufferGeometry {
  const s = new Sheet();
  for (const [c, axis] of t.greens) {
    const lane = [axis, axis + 4].filter((d) => t.to(c, d) >= 0 && t.arms[c] & (1 << d) && t.busOnly(c, t.to(c, d)));
    if (t.arms[c] && !lane.length) continue;
    const x = wx(c), z = wz(c), [u, v] = axis ? [0, 0.57] : [0.57, 0];
    // A bus lane: red, a white line on each side and in the middle. (Over a street across it only the lane itself.)
    if (lane.length) {
      const across = (t.arms[c] & ~((1 << axis) | (1 << (axis + 4)))) !== 0, [p, q] = axis ? [0, 0.5] : [0.5, 0];
      if (across) continue;
      s.band([[x - u, 0.0135, z - v], [x + u, 0.0135, z + v]], 0.5, '#e4dcc0');
      s.band([[x - u, 0.02, z - v], [x + u, 0.02, z + v]], 0.36, '#c9705c');
      for (const e of [-0.33, 0.33]) s.band([[x - p + (axis ? e : 0), 0.023, z - q + (axis ? 0 : e)], [x + p + (axis ? e : 0), 0.023, z + q + (axis ? 0 : e)]], 0.016, '#fff6e6');
      s.band([[x - p * 0.5, 0.023, z - q * 0.5], [x + p * 0.5, 0.023, z + q * 0.5]], 0.014, '#fff6e6');
      continue;
    }
    s.band([[x - u, 0.0135, z - v], [x + u, 0.0135, z + v]], 0.5, '#e4dcc0');
    s.band([[x - u, 0.015, z - v], [x + u, 0.015, z + v]], 0.42, '#a9c873');
  }
  return s.build();
}
/** The middle of a district (world), for its label. */
export function districtMiddle(t: TownSim, zone: number): THREE.Vector3 {
  let n = 0, x = 0, z = 0;
  t.zone.forEach((k, c) => {
    if (k !== zone) return;
    n++;
    x += wx(c);
    z += wz(c);
  });
  return new THREE.Vector3(x / Math.max(1, n), 0.3, z / Math.max(1, n));
}

export class Districts {
  private readonly shade = new THREE.Mesh(new THREE.BufferGeometry(), SHADE);
  private readonly border = new THREE.Mesh(new THREE.BufferGeometry(), DASH);
  private readonly greens = new THREE.Mesh(new THREE.BufferGeometry(), GREEN);
  private readonly pegs: Swarm;
  private readonly frames: Swarm[];
  private key = '';
  private roads = -1;

  constructor(private readonly town: TownSim, root: THREE.Object3D) {
    this.greens.receiveShadow = true;
    this.shade.renderOrder = 1;
    root.add(this.shade, this.border, this.greens);
    this.pegs = new Swarm(M.pegs(), 420, root);
    this.frames = [0, 1, 2].map((k) => new Swarm(houseFrame(k), 40, root));
  }

  /** Something was built, or a district opened. */
  stand(): void {
    const t = this.town, key = `${t.districts} ${t.resting}`;
    if (key !== this.key) {
      this.key = key;
      this.roads = -1;
      this.outline();
    }
    if (this.roads === t.roads) return;
    this.roads = t.roads;
    this.greens.geometry.dispose();
    this.greens.geometry = greenSheet(t);
    this.pegs.clear();
    if (t.districts && t.resting) for (const c of t.plots(t.districts)) this.pegs.put(wx(c), 0, wz(c));
    this.pegs.done();
  }
  private outline(): void {
    const t = this.town, shade = new Sheet(), line = new Sheet(), fresh = t.resting && t.districts > 1 ? t.districts : 0;
    if (t.districts)
      for (let c = 0; c < TW * TH; c++) {
        const zone = t.zone[c], shut = t.closed(c);
        if (shut) shade.band([[wx(c) - 0.5, Y, wz(c)], [wx(c) + 0.5, Y, wz(c)]], 0.5, '#3b4152');
        if (!zone || (!shut && zone !== fresh)) continue;
        for (const [d, dx, dz] of [[0, 1, 0], [2, 0, 1], [4, -1, 0], [6, 0, -1]] as const) {
          const x = cellX(c) + dx, z = cellZ(c) + dz, n = inTown(x, z) ? t.zone[cell(x, z)] : 0;
          // (Along the river only round the new one.)
          if (n !== zone && (n || !shut) && !(shut && n === fresh && fresh)) dash(line, c, d, shut ? '#d5d8e0' : '#ffffff');
        }
      }
    for (const [mesh, sheet] of [[this.shade, shade], [this.border, line]] as const) {
      mesh.geometry.dispose();
      mesh.geometry = sheet.build();
      mesh.visible = mesh.geometry.getAttribute('position').count > 0;
    }
  }

  /** Homes going up: the building site at (x, z), how far it is (0–1). */
  begin(): void {
    for (const f of this.frames) f.clear();
  }
  frame(x: number, z: number, a: number, u: number): void {
    this.frames[Math.min(2, Math.floor(u * 3))].put(x, 0, z, a);
  }
  done(): void {
    for (const f of this.frames) f.done();
  }
  dispose(): void {
    for (const m of [this.shade, this.border, this.greens]) m.geometry.dispose();
    for (const s of [this.pegs, ...this.frames]) s.dispose();
  }
}
