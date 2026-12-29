/**
 * MillStage — the 3D scene of a lumber mill's inside, plain three.js: it is
 * given the running mill (sim/mill.ts) and draws it every frame. It never
 * changes anything there.
 *
 * All the trees are instances (one mesh for each kind × stage × shape), and so
 * are the logs: the forest is a few dozen draw calls. The trees grow a little
 * every half second; only one that falls is a thing of its own for a moment.
 */

import * as THREE from 'three';
import { LANE_B, MACHINES, PLOTS, SPOTS, TREES, bank, haulerPose, middle, riverAt, stageOf, type Hauler, type MachineId, type MillSim, type Tree, type TreeStage, type Worker } from '../sim/mill';
import { COATS, arm, body, cat } from '../factory/pieces';
import { rnd, type Geoms, type Slot, type V3 } from '../render/modelKit';
import * as M from './models';
import { BEND, BEND_R, FLOOR, FRONT, WATER, X0, X1, Z0, Z1, bridge, clamp, decor, ease, fence, floorOf, ground, landGeometry, landing, lanesOf, mix, paintLand, roadY, waterGeometry, waterfall } from './land';

type Paint = Record<Slot, THREE.Material>;
const m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), eul = new THREE.Euler(), col = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
const mod = (a: number, n: number) => ((a % n) + n) % n;
/** Turn `a` towards `b` the short way. */
const turnTo = (a: number, b: number, k: number) => a + (mod(b - a + Math.PI, Math.PI * 2) - Math.PI) * k;

export type Tone = 'on' | 'free' | 'bad';
export interface Mark {
  id: number;
  tone: Tone;
}
const TONES: Record<Tone, THREE.Material> = {
  on: new THREE.MeshBasicMaterial({ color: '#7fc4ff', toneMapped: false }),
  free: new THREE.MeshBasicMaterial({ color: '#7dea9c', toneMapped: false }),
  bad: new THREE.MeshBasicMaterial({ color: '#ff8a5c', toneMapped: false }),
};

function model(mat: Paint, g: Geoms, parent: THREE.Object3D, at: V3 = [0, 0, 0], turn = 0): THREE.Group {
  const o = new THREE.Group();
  for (const s of Object.keys(g) as Slot[]) {
    const m = new THREE.Mesh(g[s], mat[s]);
    m.castShadow = m.receiveShadow = s !== 'glow';
    o.add(m);
  }
  o.position.set(...at);
  o.rotation.y = turn;
  parent.add(o);
  return o;
}

/** Many copies of one model, placed anew when they change. */
class Copies {
  private readonly meshes: THREE.InstancedMesh[];
  n = 0;
  constructor(mat: Paint, g: Geoms, parent: THREE.Object3D, private readonly max: number) {
    this.meshes = (Object.keys(g) as Slot[]).map((s) => {
      const m = new THREE.InstancedMesh(g[s], mat[s], max);
      m.castShadow = m.receiveShadow = s !== 'glow';
      m.frustumCulled = false;
      m.count = 0;
      parent.add(m);
      return m;
    });
  }
  begin(): void {
    this.n = 0;
  }
  put(x: number, y: number, z: number, turn: number, size = 1, tilt = 0, roll = 0): void {
    if (this.n >= this.max) return;
    m4.compose(pos.set(x, y, z), quat.setFromEuler(eul.set(roll, turn, tilt, 'YXZ')), scl.setScalar(size));
    for (const m of this.meshes) m.setMatrixAt(this.n, m4);
    this.n++;
  }
  end(): void {
    for (const m of this.meshes) {
      m.count = this.n;
      m.visible = this.n > 0;
      m.instanceMatrix.needsUpdate = true;
    }
  }
  dispose(): void {
    for (const m of this.meshes) m.dispose();
  }
}

/** A person; the feet at y 0, facing +X. */
class Man {
  readonly o = new THREE.Group();
  private readonly arms: THREE.Group[];
  constructor(mat: Paint, parent: THREE.Object3D, coat: number, tool?: M.ToolKind, hat = '#efb83a') {
    const c = COATS[coat % COATS.length];
    this.o.rotation.order = 'YXZ';
    model(mat, made(`body${c}${hat}`, () => body(c, hat)), this.o);
    this.arms = [1, -1].map((s) => {
      const a = model(mat, made(`arm${c}`, () => arm(c)), this.o, [0, 0.62, s * 0.17]);
      if (s === 1 && tool) model(mat, M.tool(tool), a);
      return a;
    });
    parent.add(this.o);
  }
  at(x: number, y: number, z: number, turn: number, lean = 0): void {
    this.o.visible = true;
    this.o.position.set(x, y, z);
    this.o.rotation.set(0, turn, -lean);
  }
  hold(a: number, b = a): void {
    this.arms[0].rotation.z = a;
    this.arms[1].rotation.z = b;
  }
  walk(t: number): void {
    this.o.position.y += Math.abs(Math.sin(t * 9)) * 0.045;
    this.hold(Math.sin(t * 9) * 0.5 + 0.2, -Math.sin(t * 9) * 0.5 + 0.2);
  }
}
const people = new Map<string, Geoms>();
const made = (key: string, f: () => Geoms): Geoms => {
  let g = people.get(key);
  if (!g) people.set(key, (g = f()));
  return g;
};

/** Where one stands now: follows the simulation (20 steps a second) softly. */
class Mover {
  x = NaN;
  z = NaN;
  turn = 0;
  moved = 0;
  /** `exact`: it turns by itself (no easing of the turn). */
  to(x: number, z: number, turn: number, dt: number, exact = false): void {
    if (Number.isNaN(this.x) || Math.hypot(x - this.x, z - this.z) > 6) {
      this.x = x;
      this.z = z;
      this.turn = turn;
      return;
    }
    const k = 1 - Math.exp(-dt * 14), dx = (x - this.x) * k, dz = (z - this.z) * k;
    this.x += dx;
    this.z += dz;
    this.moved = Math.hypot(dx, dz) / Math.max(1e-4, dt);
    this.turn = turnTo(this.turn, turn, 1 - Math.exp(-dt * (exact ? 20 : 7)));
  }
}

interface Team {
  h: Hauler;
  o: THREE.Group;
  man: Man | null;
  load: THREE.Group | null;
  loaded: number;
  at: Mover;
}
interface Falling {
  o: THREE.Group;
  t: number;
  dir: number;
}
interface Bit {
  p: THREE.Vector3;
  v: THREE.Vector3;
  t: number;
  life: number;
  size: number;
  color: string;
}

const BITS = 260;
/** The line's things: this far apart; from the water to the end of the conveyor. */
const GAP = 1.95;
const FROM = 3.2;
const TO = 17.3;
const YARD: V3[] = [0, 1].flatMap((l) => [12.2, 14.05, 15.9].map((x): V3 => [x, FLOOR + l * 0.62, 7.75]));
const DOCK = 12.6;
/** The lorry's size; where the bundles stand on it (its own units); a bundle's height, and where the crane takes one off the line. */
const LORRY = 0.85, BUNDLE_H = 0.62;
const ON_LORRY: V3[] = [0, 1].flatMap((l) => [-1.55, 0.24].map((x): V3 => [x, 0.58 + (l * 0.62) / LORRY, 0]));
const PICK: V3 = [17, M.BELT, M.LINE];
/** How high the bundle's foot is while the crane carries it. */
const HIGH = FLOOR + 1.95;
const WAY_OUT = BEND - DOCK + (Math.PI / 2) * BEND_R;

/** Where the logs of the pond lie: the nearest to the chain first. */
const FLOATING: Array<[number, number, number]> = (() => {
  const out: Array<[number, number, number]> = [];
  for (let j = 0; j < 14; j++)
    for (let i = 0; i < 3; i++) {
      const x = -1.6 + i * 2.15 + (j % 2) * 0.35, z = 1.9 + j * 0.42;
      if (bank(x - 1.05, z) < -0.12 && bank(x + 1.05, z) < -0.12) out.push([x, z, (rnd(i * 7 + j) - 0.5) * 0.24]);
    }
  return out.sort((a, b) => Math.hypot(a[0] - 2.4, a[1] - M.LINE) - Math.hypot(b[0] - 2.4, b[1] - M.LINE));
})();

export class MillStage {
  readonly root = new THREE.Group();
  /** Things to listen to (useMillSound.ts). */
  chops = 0;
  falls = 0;
  tips = 0;

  private t = 0;
  private readonly mat: Paint;
  private readonly sun = new THREE.DirectionalLight('#ffd9a0', 3.3);
  private readonly land: { g: THREE.BufferGeometry; top: number };
  private landSign = '';
  private readonly water: THREE.Mesh;
  private readonly foam: Copies;
  private readonly trees = new Map<string, Copies>();
  private readonly stumps: Copies;
  private readonly mounds: Copies;
  private readonly logs: Copies;
  private readonly bits: THREE.InstancedMesh;
  private flying: Bit[] = [];
  private readonly was = new WeakMap<Tree, { kind: Tree['kind']; stage: TreeStage; size: number; down: boolean }>();
  private readonly fallen: Falling[] = [];
  private grown = Infinity;
  private planted = '';
  private readonly fences = new Map<number, THREE.Group>();
  private readonly bridge: THREE.Group;
  private readonly giant: { tree: THREE.Group; stump: THREE.Group };
  private readonly men = new Map<number, { man: Man; at: Mover; chop: number }>();
  private readonly teams = new Map<number, Team>();
  private readonly halls: { shed: THREE.Group; big: THREE.Group };
  private readonly conveyor: THREE.Group;
  private readonly machines: Record<MachineId, THREE.Group>;
  private readonly lamps: Array<{ o: THREE.Group; id: MachineId; k: number }> = [];
  private readonly blades: THREE.Group;
  private readonly fly: THREE.Group;
  private readonly wheel: THREE.Group;
  private readonly items: Array<Record<'bark' | 'bare' | 'slices' | 'boards' | 'bundle', THREE.Group>> = [];
  private readonly rope = new THREE.MeshStandardMaterial({ color: '#3a3f45', roughness: 0.7 });
  private clock = 0;
  private lineV = 0;
  private readonly staff: Man[];
  private readonly rafter: Man;
  private readonly yard: THREE.Group[];
  private readonly lorry = new THREE.Group();
  private readonly lorryLoad: THREE.Group[];
  /** Bundles on the lorry. */
  private onLorry = 0;
  private lorryAt: { phase: 'away' | 'come' | 'load' | 'go'; t: number } = { phase: 'away', t: 0 };
  private readonly crane: { bridge: THREE.Group; trolley: THREE.Group; ropes: THREE.Mesh[]; grip: THREE.Group; load: THREE.Group };
  /** Where its hook is, and what it does: it takes a bundle from one place to another. */
  private readonly hook = { x: 15, z: 7, y: HIGH };
  private job: { from: V3; to: V3; x: number; z: number; t: number; onto: 'yard' | 'lorry' } | null = null;
  /** Bundles made since the opening, and those already in the yard. */
  private bundles: number;
  private inYard = 0;
  private readonly birds: THREE.Group[];
  private readonly deer: THREE.Group[];
  private readonly rings = new Map<number, THREE.BufferGeometry>();
  private readonly marks = new THREE.Group();

  constructor(private readonly mill: MillSim, eco: boolean) {
    const { root } = this;
    const mat = (this.mat = {
      matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }),
      metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.25 }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    });
    root.add(new THREE.HemisphereLight('#fff1dc', '#a98a62', 1.4));
    const { sun } = this;
    sun.position.set(-30, 30, 11);
    sun.target.position.set(0, 0, -4);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(eco ? 2048 : 4096);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.04;
    Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 27, bottom: -27, near: 1, far: 95 });
    root.add(sun, sun.target);
    const back = new THREE.DirectionalLight('#bcd4ff', 0.45);
    back.position.set(16, 12, -14);
    root.add(back);

    this.land = landGeometry();
    const earth = new THREE.Mesh(this.land.g, mat.matte);
    earth.receiveShadow = true;
    root.add(earth);
    this.water = new THREE.Mesh(waterGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.05, transparent: true, opacity: 0.9 }));
    this.water.receiveShadow = true;
    root.add(this.water);
    model(mat, made('waterfall', waterfall), root);
    model(mat, made('decor', decor), root);
    this.foam = new Copies(mat, made('foam', M.foam), root, 90);
    this.bridge = model(mat, made('bridge', bridge), root);

    this.stumps = new Copies(mat, M.stump(), root, 480);
    this.mounds = new Copies(mat, M.mound(), root, 480);
    this.logs = new Copies(mat, M.log(0), root, 420);
    this.bits = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.3, 0.6), new THREE.MeshStandardMaterial({ roughness: 0.9 }), BITS);
    this.bits.frustumCulled = false;
    root.add(this.bits);
    const g = PLOTS.find((p) => p.type === 'giant')!, [gx, gz] = middle(g);
    this.giant = { tree: model(mat, M.giant(), root, [gx, ground(gx, gz) - 0.05, gz], 0.4), stump: model(mat, M.giantStump(), root, [gx, ground(gx, gz) - 0.05, gz], 0.4) };

    model(mat, M.hallFloor(), root);
    this.halls = { shed: model(mat, M.shed(), root), big: model(mat, M.bigHall(), root) };
    this.conveyor = model(mat, M.conveyor(), root);
    this.machines = { lift: model(mat, M.machine.lift(), root), peel: model(mat, M.machine.peel(), root), saw: model(mat, M.machine.saw(), root), tie: model(mat, M.machine.tie(), root) };
    this.blades = model(mat, M.blades(), this.machines.saw);
    this.fly = model(mat, M.flywheel(), this.machines.saw, M.WHEEL_AT);
    for (const id of MACHINES)
      for (let k = 0; k < 6; k++) {
        const [x, y, z] = M.LAMP_AT[id];
        this.lamps.push({ o: model(mat, M.lampOf(true), root, [x + (k - 2.5) * 0.19, y, z]), id, k });
      }
    this.wheel = model(mat, M.millWheel(), root, M.MILL_WHEEL, Math.PI / 2);
    this.wheel.rotation.order = 'YXZ';
    model(mat, M.axle(), root);
    for (let i = 0; i * GAP < TO - FROM; i++)
      this.items.push({
        bark: model(mat, M.log(1, true, 1.65, 0.25), root),
        bare: model(mat, M.log(0, false, 1.65, 0.235), root),
        slices: model(mat, M.slices(), root),
        boards: model(mat, M.boards(), root),
        bundle: model(mat, M.bundle(), root),
      });
    this.staff = [new Man(mat, root, 0, 'rake'), new Man(mat, root, 1, undefined, '#f1e8d2'), new Man(mat, root, 2)];
    this.rafter = new Man(mat, root, 2, 'pole');
    this.yard = YARD.map((p) => model(mat, M.bundle(), root, p));
    model(mat, M.truck('#d9674a', 'planks'), this.lorry);
    this.lorryLoad = ON_LORRY.map((p) => {
      const o = model(mat, M.bundle(), this.lorry, p);
      o.scale.setScalar(1 / LORRY);
      return o;
    });
    root.add(this.lorry);
    model(mat, M.craneway(), root);
    const over = model(mat, M.craneBridge(), root), trolley = model(mat, M.craneTrolley(), over), grip = model(mat, M.craneGrip(), root);
    const rope = new THREE.CylinderGeometry(0.018, 0.018, 1, 5).translate(0, 0.5, 0);
    this.crane = {
      bridge: over,
      trolley,
      grip,
      load: model(mat, M.bundle(), grip, [0, -BUNDLE_H, 0]),
      ropes: [-1, 1].map((q) => {
        const o = new THREE.Mesh(rope, this.rope);
        o.userData.side = q;
        root.add(o);
        return o;
      }),
    };
    this.bundles = Math.floor(mill.sawn / 4);
    this.inYard = Math.min(3, this.bundles);
    model(mat, cat(), root, [10.4, FLOOR + 0.02, 7.9], 0.9);
    this.birds = Array.from({ length: 6 }, () => model(mat, M.bird(), root));
    this.deer = ([[14.6, -2.7, -0.5, 1], [16.1, -3.4, 0.6, 0.86], [15.4, -2, 0.2, 0.6]] as const).map(([x, z, a, s], i) => {
      const o = model(mat, M.deer(i === 0), root, [x, ground(x, z), z], a);
      o.scale.setScalar(s);
      return o;
    });
    root.add(this.marks);
  }

  dispose(): void {
    for (const c of [...this.trees.values(), this.stumps, this.mounds, this.logs, this.foam]) c.dispose();
    this.bits.dispose();
    this.bits.geometry.dispose();
    this.land.g.dispose();
    this.water.geometry.dispose();
    for (const g of this.rings.values()) g.dispose();
    this.crane.ropes[0].geometry.dispose();
    for (const m of [...Object.values(this.mat), this.water.material as THREE.Material, this.rope, this.bits.material as THREE.Material]) m.dispose();
    this.sun.shadow.map?.dispose();
  }

  // ------------------------------------------------------------ marks, picking

  setMarks(marks: readonly Mark[]): void {
    this.marks.clear();
    for (const { id, tone } of marks) {
      let g = this.rings.get(id);
      if (!g) this.rings.set(id, (g = ring(id)));
      this.marks.add(new THREE.Mesh(g, TONES[tone]));
    }
  }
  /** Where a ray meets the ground. */
  hit(ray: THREE.Ray): { x: number; z: number } | null {
    if (ray.direction.y > -0.02) return null;
    let a = (6 - ray.origin.y) / ray.direction.y;
    const end = (-1 - ray.origin.y) / ray.direction.y;
    for (let d = Math.max(0, a); d < end; d += 0.35) {
      ray.at(d, pos);
      if (pos.y < ground(pos.x, pos.z)) {
        // (Halve the last step a few times.)
        let lo = d - 0.35, hi = d;
        for (let i = 0; i < 6; i++) {
          a = (lo + hi) / 2;
          ray.at(a, pos);
          if (pos.y < ground(pos.x, pos.z)) hi = a;
          else lo = a;
        }
        return pos.x > X0 && pos.x < X1 && pos.z > Z0 && pos.z < Z1 ? { x: pos.x, z: pos.z } : null;
      }
    }
    return null;
  }

  // ------------------------------------------------------------ a frame

  /** `speed` 0: paused. `fetched`: somebody takes the planks away. */
  frame(dt: number, speed: number, fetched: boolean): void {
    const step = Math.min(dt, 0.1) * speed;
    this.t += step;
    const { mill } = this;
    this.drawLand();
    if ((this.grown += Math.max(step, 0.02)) >= 0.5 || this.planted !== `${mill.felled}/${mill.planted}/${mill.getVersion()}`) {
      this.grown = 0;
      this.planted = `${mill.felled}/${mill.planted}/${mill.getVersion()}`;
      this.drawTrees();
    }
    this.drawFalling(step);
    this.logs.begin();
    this.drawWorkers(step);
    this.drawHaulers(step);
    this.drawWater();
    this.drawLandings();
    this.logs.end();
    this.drawLine(step);
    this.drawYard(step, fetched);
    this.drawBits(step);
    this.birds.forEach((b, i) => {
      const a = this.t * 0.11 + i * 0.16 + Math.floor(i / 3) * 2.4, R = 15 + (i % 3) * 1.1;
      b.position.set(Math.cos(a) * R, 8 + Math.sin(this.t * 0.7 + i) * 0.4 + (i % 3) * 0.4, -5 + Math.sin(a) * R * 0.6);
      b.rotation.set(Math.sin(this.t * 7 + i) * 0.3, -a - Math.PI / 2, 0);
    });
    this.deer.forEach((d, i) => (d.rotation.z = -Math.max(0, Math.sin(this.t * 0.35 + i * 2)) * 0.12));
  }

  private drawLand(): void {
    const { mill } = this, floors = mill.plots.map(floorOf), lanes = lanesOf(mill), sign = floors.join() + JSON.stringify(lanes);
    if (sign === this.landSign) return;
    this.landSign = sign;
    paintLand(this.land.g, this.land.top, floors, lanes);
    this.bridge.visible = mill.bridge;
    for (const p of mill.plots) if (p.owned && !this.fences.has(p.def.id)) this.fences.set(p.def.id, model(this.mat, made(`fence${p.def.id}`, () => fence(p.def.id)), this.root));
  }

  private drawTrees(): void {
    for (const c of this.trees.values()) c.begin();
    this.stumps.begin();
    this.mounds.begin();
    for (const p of this.mill.plots) {
      if (p.def.type === 'giant') {
        const tree = p.giant;
        if (this.giant.tree.visible && !tree && this.t > 0.1) this.fell(this.giant.tree, 0.6, true);
        this.giant.tree.visible = tree;
        this.giant.stump.visible = !tree;
      }
      p.trees.forEach((t, i) => {
        const [x, z] = SPOTS[p.def.id][i], y = ground(x, z), n = p.def.id * 31 + i, turn = rnd(n * 1.3) * 6.28;
        const before = this.was.get(t);
        if (t.kind) {
          const ages = TREES[t.kind].ages, s = stageOf(t.kind, t.age), from = s ? ages[s - 1] : 0, to = ages[s as 0 | 1 | 2] ?? ages[2] * 1.7;
          const size = mix(0.8, 1.1, clamp((t.age - from) / (to - from))) * (0.92 + rnd(n + 70) * 0.16) * (t.big ? 1.12 : 1) * (s ? 1 : 1.25);
          this.copies(`${t.kind}${s}${n % M.VARIANTS}`, () => M.tree(t.kind!, s, n % M.VARIANTS)).put(x, y - 0.03 + (t.down >= 0 ? 0.25 : 0), z, turn, size, t.down >= 0 ? 1.5 : 0);
          if (s === 0) this.mounds.put(x, y, z, 0);
          if (!before) this.was.set(t, { kind: t.kind, stage: s, size, down: t.down >= 0 });
          else Object.assign(before, { kind: t.kind, stage: s, size, down: t.down >= 0 });
        } else if (p.owned) this.stumps.put(x, y - 0.02, z, turn, 0.9);
      });
    }
    for (const c of this.trees.values()) c.end();
    this.stumps.end();
    this.mounds.end();
  }
  private copies(key: string, g: () => Geoms): Copies {
    let c = this.trees.get(key);
    if (!c) {
      this.trees.set(key, (c = new Copies(this.mat, g(), this.root, 480)));
      c.begin();
    }
    return c;
  }

  /** A tree goes over. */
  private fell(src: THREE.Object3D, dir: number, clone = false): void {
    const o = clone ? src.clone() : (src as THREE.Group);
    o.visible = true;
    o.rotation.order = 'YXZ';
    this.root.add(o);
    this.fallen.push({ o: o as THREE.Group, t: 0, dir });
  }
  private drawFalling(dt: number): void {
    for (let i = this.fallen.length - 1; i >= 0; i--) {
      const f = this.fallen[i], was = f.t;
      f.t += dt;
      const u = clamp(f.t / 1.1);
      f.o.rotation.set(0, f.dir, -(u ** 2.4) * 1.5);
      if (was < 1.1 && f.t >= 1.1) {
        this.falls++;
        for (let k = 0; k < 10; k++) this.bit(f.o.position.x + Math.cos(f.dir) * k * 0.25, f.o.position.y + 0.2, f.o.position.z - Math.sin(f.dir) * k * 0.25, 1.4, 0.7, 0.09, k % 2 ? '#8aa04a' : '#5f9152');
      }
      if (f.t > 1.7) f.o.scale.multiplyScalar(Math.max(0.01, 1 - dt * 6));
      if (f.t > 2.2) {
        this.root.remove(f.o);
        this.fallen.splice(i, 1);
      }
    }
  }

  private drawWorkers(dt: number): void {
    const { mill } = this, here = new Set<number>();
    for (const w of mill.workers) {
      here.add(w.id);
      let e = this.men.get(w.id);
      if (!e) this.men.set(w.id, (e = { man: new Man(this.mat, this.root, w.id, w.kind === 'cutter' ? 'axe' : 'spade', w.kind === 'cutter' ? '#c8402f' : '#f1e8d2'), at: new Mover(), chop: 0 }));
      this.drawWorker(w, e, dt);
    }
    for (const [id, e] of this.men)
      if (!here.has(id)) {
        this.root.remove(e.man.o);
        this.men.delete(id);
      }
  }
  private drawWorker(w: Worker, e: { man: Man; at: Mover; chop: number }, dt: number): void {
    const u = w.phase === 'walk' ? clamp(w.t / Math.max(0.01, w.T)) : 1;
    const x = mix(w.from[0], w.at[0], u), z = mix(w.from[1], w.at[1], u);
    const going = w.phase === 'walk' && Math.hypot(w.at[0] - w.from[0], w.at[1] - w.from[1]) > 0.05;
    e.at.to(x, z, going ? Math.atan2(-(w.at[1] - w.from[1]), w.at[0] - w.from[0]) : w.phase === 'work' ? 0.43 : e.at.turn, dt || 1e-3);
    const y = Math.max(roadY(e.at.x, e.at.z, this.mill.bridge), ground(e.at.x, e.at.z));
    e.man.at(e.at.x, y, e.at.z, e.at.turn, w.phase === 'work' && w.kind === 'planter' ? 0.35 : 0);
    if (going) e.man.walk(this.t + w.id);
    else if (w.phase === 'work') {
      const s = mod(this.t * 1.5 + w.id * 0.37, 1);
      if (w.kind === 'cutter') {
        const r = s < 0.62 ? mix(0.6, 2.2, ease(s / 0.62)) : mix(2.2, 0.6, ((s - 0.62) / 0.38) ** 2);
        e.man.hold(r, r - 0.2);
        const n = Math.floor(this.t * 1.5 + w.id * 0.37);
        if (n !== e.chop) {
          e.chop = n;
          this.chops++;
          for (let k = 0; k < 3; k++) this.bit(e.at.x + 0.6, y + 0.4, e.at.z - 0.25, 1.3, 0.6, 0.07, k % 2 ? '#efc88e' : '#d9a865');
        }
      } else {
        e.man.hold(0.5 + Math.sin(s * 6.28) * 0.35, 0.8 + Math.sin(s * 6.28) * 0.3);
      }
      // (The one being felled falls when it is gone from the plot.)
      const t = this.mill.plots[w.plot]?.trees[w.spot];
      if (w.kind === 'cutter' && t?.kind) this.next.set(w.id, { t, plot: w.plot, spot: w.spot });
    } else e.man.hold(0.15, 0.1);
    const cut = this.next.get(w.id);
    if (cut && this.mill.plots[cut.plot].trees[cut.spot] !== cut.t) {
      const n = cut.plot * 31 + cut.spot, [cx, cz] = SPOTS[cut.plot][cut.spot];
      this.next.delete(w.id);
      const was = this.was.get(cut.t);
      this.was.delete(cut.t);
      if (was?.kind && was.stage && !was.down) {
        const o = model(this.mat, M.tree(was.kind, was.stage, n % M.VARIANTS), this.root, [cx, ground(cx, cz) + 0.1, cz]);
        o.scale.setScalar(was.size);
        this.fell(o, rnd(n + this.falls) * 1.6 - 0.8);
      }
    }
  }
  /** The tree each lumberjack is at. */
  private readonly next = new Map<number, { t: Tree; plot: number; spot: number }>();

  private drawHaulers(dt: number): void {
    const here = new Set<number>(), { mill } = this;
    for (const h of mill.haulers) {
      here.add(h.id);
      let e = this.teams.get(h.id);
      if (!e) {
        const o = model(this.mat, h.kind === 'horse' ? M.horse() : M.truck('#4b8b86', 'logs'), this.root);
        o.rotation.order = 'YXZ';
        o.scale.setScalar(h.kind === 'horse' ? 0.92 : 0.77);
        this.teams.set(h.id, (e = { h, o, man: h.kind === 'horse' ? new Man(this.mat, this.root, h.id, undefined, '#f1e8d2') : null, load: null, loaded: 0, at: new Mover() }));
      }
      this.drawTeam(e, h, dt);
    }
    for (const [id, e] of this.teams)
      if (!here.has(id)) {
        this.root.remove(e.o);
        if (e.man) this.root.remove(e.man.o);
        this.teams.delete(id);
      }
  }
  private drawTeam(e: Team, h: Hauler, dt: number): void {
    const { bridge } = this.mill, p = haulerPose(h);
    e.at.to(p.x, p.z, p.turn, dt || 1e-3, p.turning);
    // (More than four without work: they are at home, off the picture.)
    e.o.visible = e.at.x > X0 + 2 && e.at.x < X1 - 2;
    if (e.man) e.man.o.visible = e.o.visible;
    if (!e.o.visible) return;
    const { turn } = e.at, c = Math.cos(turn), s = -Math.sin(turn), L = h.kind === 'horse' ? 0.6 : 1.5;
    const ya = roadY(e.at.x + c * L, e.at.z + s * L, bridge), yb = roadY(e.at.x - c * L, e.at.z - s * L, bridge);
    e.o.position.set(e.at.x, (ya + yb) / 2, e.at.z);
    e.o.rotation.set(0, turn, Math.atan2(ya - yb, 2 * L));
    const n = h.phase === 'load' ? 0 : h.n, going = e.at.moved > 0.3;
    if (h.kind === 'horse') {
      if (going) e.o.position.y += Math.abs(Math.sin(this.t * 8 + h.id)) * 0.05;
      // (He leads it by the rein.)
      const mx = e.at.x + c * 1.12 - s * 0.24, mz = e.at.z + s * 1.12 + c * 0.24;
      e.man!.at(mx, roadY(mx, mz, bridge), mz, turn);
      if (going) e.man!.walk(this.t + h.id);
      e.man!.hold(0.2, 0.9);
      for (let i = 0; i < Math.min(4, Math.ceil(n)); i++) {
        const back = 2.35 + (i % 2) * 0.12, o = i < 3 ? (i - (Math.min(3, Math.ceil(n)) - 1) / 2) * 0.4 : 0, q = behind(h, back), lx = q.x + Math.sin(q.turn) * o, lz = q.z + Math.cos(q.turn) * o;
        this.logs.put(lx, roadY(lx, lz, bridge) + 0.2 + (i === 3 ? 0.33 : 0), lz, q.turn);
      }
    } else {
      const want = n > 0 ? clamp(Math.ceil(n / 2), 1, 8) : 0;
      if (want !== e.loaded) {
        if (e.load) e.o.remove(e.load);
        e.load = want ? model(this.mat, M.truckLogs(want), e.o) : null;
        if (!want) {
          this.tips++;
          for (let k = 0; k < 12; k++) this.bit(e.at.x + c * 2, WATER + 0.1, e.at.z + s * 2, 1.6, 1.5, 0.09, '#d9f1ec');
        }
        e.loaded = want;
      }
    }
  }

  private drawWater(): void {
    const { mill, t } = this;
    this.foam.begin();
    for (let i = 0; i < 80; i++) {
      const z = mix(Z0 + 0.3, Z1 - 0.3, mod(rnd(i) + t * (0.02 + rnd(i + 9) * 0.008), 1)), o = (rnd(i + 50) - 0.5) * 1.9, x = riverAt(z) + o;
      if (bank(x, z) < -0.15) this.foam.put(x, WATER + 0.035, z, Math.PI / 2 - (riverAt(z + 0.3) - riverAt(z - 0.3)) / 0.6 + Math.PI, 0.6 + rnd(i * 3) * 0.8);
    }
    this.foam.end();
    const n = Math.min(FLOATING.length, Math.ceil(mill.pond));
    for (let i = 0; i < n; i++) {
      const [x, z, a] = FLOATING[i];
      this.logs.put(x, WATER + 0.05 + Math.sin(t * 1.3 + i) * 0.02, z, a + Math.sin(t * 0.5 + i) * 0.03);
    }
    let rides: V3 | null = null;
    for (const r of mill.rafts) {
      const z = mix(r.z, 2.2, clamp(r.t / r.T));
      for (let i = 0; i < Math.min(6, Math.ceil(r.n)); i++) {
        const zz = Math.max(Z0 + 1, z - (i % 3) * 0.5 - Math.floor(i / 3) * 2.3), a = Math.atan2(-0.6, riverAt(zz + 0.3) - riverAt(zz - 0.3));
        const x = riverAt(zz) + ((i % 3) - 1) * 0.5, y = WATER + 0.05 + Math.sin(t * 1.7 + i + r.id) * 0.025;
        this.logs.put(x, y, zz, a + (rnd(r.id + i) - 0.5) * 0.25);
        if (i === 1 && !rides && z > -16) rides = [x, y + 0.19, zz];
      }
    }
    // The raftsman: on the logs that come down, else at the pond.
    const some = mill.rafts.length > 0 || mill.pond > 0;
    this.rafter.o.visible = some;
    if (rides) this.rafter.at(...rides, -Math.PI / 2);
    else if (some) this.rafter.at(-1.5, Math.max(0, ground(-1.5, 7.4)), 7.4, 0.8);
    this.rafter.hold(0.5 + Math.sin(t * 1.6) * 0.25, 0.9 + Math.sin(t * 1.6) * 0.25);
    this.water.position.y = Math.sin(t * 0.9) * 0.008;
  }

  /** Logs waiting at the plots' edges. */
  private drawLandings(): void {
    for (const p of this.mill.plots) {
      if (!p.owned || p.def.type === 'river') continue;
      const { x, z, turn } = landing(p.def.id), n = Math.min(12, Math.ceil(p.logs / 2));
      for (let i = 0; i < n; i++) {
        const heap = i < 6 ? 0 : 1, k = i % 6, l = k < 3 ? 0 : k < 5 ? 1 : 2, o = (l === 0 ? k - 1 : l === 1 ? k - 3.5 : 0) * 0.39, along = heap * -2.25;
        const lx = x + Math.cos(turn) * along + Math.sin(turn) * o, lz = z - Math.sin(turn) * along + Math.cos(turn) * o;
        this.logs.put(lx, ground(lx, lz) + 0.19 + l * 0.33, lz, turn + (rnd(i + p.def.id) - 0.5) * 0.06);
      }
    }
  }

  private drawLine(dt: number): void {
    const { mill, t } = this, all = MACHINES.every((m) => mill.machines[m] > 0), big = mill.upgrades.has('hall');
    this.halls.big.visible = big;
    this.halls.shed.visible = !big;
    this.conveyor.visible = mill.machines.peel + mill.machines.saw + mill.machines.tie > 0;
    for (const id of MACHINES) this.machines[id].visible = mill.machines[id] > 0;
    for (const l of this.lamps) l.o.visible = l.k < mill.machines[l.id];
    // (The things on it are logs, about as many as are sawn.)
    const v = mill.running ? Math.min(2.6, (mill.lineRate() / 30) * GAP) : 0;
    this.lineV = mix(this.lineV, v, 1 - Math.exp(-dt * 3));
    const go = this.lineV;
    this.clock += go * dt;
    const spin = go > 0.05 ? 1 : 0;
    this.blades.position.y = spin * Math.sin(t * 16) * 0.14;
    this.fly.rotation.z -= dt * (go > 0.05 ? 5 : 0);
    this.wheel.rotation.z -= dt * (0.25 + spin * 0.9);
    this.items.forEach((it, i) => {
      const x = FROM + mod(this.clock + i * GAP, this.items.length * GAP), shown = all && (mill.sawn > 0 || mill.running) && x < TO;
      const what = !shown ? null : x < M.PLACE.peel ? 'bark' : x < M.PLACE.saw ? 'bare' : x < 14.3 ? 'slices' : x < M.PLACE.tie ? 'boards' : 'bundle';
      for (const k of ['bark', 'bare', 'slices', 'boards', 'bundle'] as const) it[k].visible = k === what;
      if (!what) return;
      const u = clamp((x - 2.9) / 3.6), up = what === 'bark' ? mix(WATER - 0.1, M.BELT - 0.12, u) + 0.33 : M.BELT + (what === 'bare' ? 0.24 : -0.02);
      it[what].position.set(x, x > 6.5 && what === 'bark' ? M.BELT + 0.25 : up, M.LINE);
      it[what].rotation.z = what === 'bark' && x < 6.3 ? 0.4 : 0;
    });
    if (spin && dt > 0) {
      if (rnd(t * 91) < 0.55) this.bit(M.PLACE.peel + 0.7, M.BELT + 0.4, M.LINE + (rnd(t * 7) - 0.5), 1.3, 0.8, 0.13, ['#7b5233', '#a87a4c', '#d9a865'][Math.floor(rnd(t * 13) * 3)]);
      if (rnd(t * 77) < 0.8) this.bit(M.PLACE.saw + 0.4, M.BELT + 0.4, M.LINE + 0.4 + rnd(t * 5) * 0.5, 0.9, 0.9, 0.045, '#f6dba6');
    }
    const s = Math.sin(t * 2.2) * spin;
    const at: Array<[MachineId, V3, number]> = [['peel', [7.45, FLOOR, 6.35], Math.PI / 2 + 0.3], ['saw', [11.2, FLOOR, 6.2], Math.PI / 2 + 0.2], ['tie', [15.2, FLOOR, 6.15], Math.PI / 2 - 0.2]];
    at.forEach(([id, p, a], i) => {
      const m = this.staff[i];
      m.o.visible = mill.machines[id] > 0;
      m.at(...p, a);
      m.o.visible = mill.machines[id] > 0;
      m.hold(1.3 + s * 0.25 * (i % 2 ? 1 : -1), 1.15 - s * 0.25);
    });
  }

  /** Bundles taken to the yard and onto the lorry by the crane. */
  private drawYard(dt: number, fetched: boolean): void {
    const n = Math.floor(this.mill.sawn / 4), L = this.lorryAt;
    if (this.bundles < n - 6) this.bundles = n - 6;
    L.t += dt;
    if (L.phase === 'away' && this.inYard >= ON_LORRY.length && fetched) this.lorryAt = { phase: 'come', t: 0 };
    else if (L.phase === 'come' && L.t > 3) this.lorryAt = { phase: 'load', t: 0 };
    else if (L.phase === 'load' && this.onLorry >= ON_LORRY.length && !this.job) this.lorryAt = { phase: 'go', t: 0 };
    else if (L.phase === 'go' && L.t > 3.2) {
      this.lorryAt = { phase: 'away', t: 0 };
      this.onLorry = 0;
    }
    const { phase, t } = this.lorryAt;
    this.drawCrane(dt, n, phase === 'load');
    this.yard.forEach((b, i) => (b.visible = i < this.inYard));
    this.lorry.visible = phase !== 'away';
    this.lorryLoad.forEach((b, i) => (b.visible = i < this.onLorry));
    const d = phase === 'come' ? WAY_OUT * (1 - ease(t / 3)) : phase === 'go' ? WAY_OUT * clamp(t / 3.2) ** 1.7 : 0;
    const straight = BEND - DOCK, a = d > straight ? (d - straight) / BEND_R : 0;
    this.lorry.position.set(a ? BEND + Math.sin(a) * BEND_R : DOCK + d, 0.02, a ? FRONT + BEND_R - Math.cos(a) * BEND_R : FRONT);
    this.lorry.rotation.y = -a;
    this.lorry.scale.setScalar(LORRY * clamp((WAY_OUT - d) / 1.3, 0.001, 1));
  }
  /** `made`: bundles sawn so far; `loading`: the lorry waits. */
  private drawCrane(dt: number, made: number, loading: boolean): void {
    const { hook, crane } = this;
    if (!this.job) {
      const start = (from: V3, to: V3, onto: 'yard' | 'lorry') => (this.job = { from, to, x: hook.x, z: hook.z, t: 0, onto });
      if (loading && this.onLorry < ON_LORRY.length && this.inYard > 0) {
        const [x, y] = ON_LORRY[this.onLorry];
        start(YARD[this.inYard - 1], [DOCK + x * LORRY, 0.02 + y * LORRY, FRONT], 'lorry');
      } else if (this.bundles < made && this.inYard < YARD.length) {
        this.bundles++;
        start(PICK, YARD[this.inYard], 'yard');
      }
    }
    let holds = false;
    const { job } = this;
    if (job) {
      // To the bundle, down, up; over to its place, down, up.
      const { from, to } = job, a = 0.25 + Math.hypot(from[0] - job.x, from[2] - job.z) / 7, b = 0.25 + Math.hypot(to[0] - from[0], to[2] - from[2]) / 6, D = 0.4;
      const was = job.t, t = (job.t += dt);
      const at = (T: number) => clamp((t - T) / D), high = Math.max(HIGH, from[1], to[1]), go = a + 2 * D, end = go + b + 2 * D;
      if (t < go) {
        // (Along the hall first, then in over the line; with a bundle the other way: clear of the machines.)
        hook.x = mix(job.x, from[0], ease(t / a / 0.7));
        hook.z = mix(job.z, from[2], ease((t / a - 0.35) / 0.65));
        hook.y = mix(high, from[1], ease(at(a)) - ease(at(a + D)));
      } else {
        hook.z = mix(from[2], to[2], ease((t - go) / b / 0.6));
        hook.x = mix(from[0], to[0], ease(((t - go) / b - 0.3) / 0.7));
        hook.y = mix(high, to[1], ease(at(go + b)) - ease(at(go + b + D)));
      }
      holds = t >= a + D && t < go + b + D;
      if (was < a + D && t >= a + D && job.onto === 'lorry') this.inYard--;
      if (was < go + b + D && t >= go + b + D) {
        if (job.onto === 'lorry') this.onLorry++;
        else this.inYard++;
      }
      if (t >= end) this.job = null;
    }
    const top = hook.y + BUNDLE_H;
    crane.bridge.position.x = hook.x;
    crane.trolley.position.z = hook.z;
    crane.grip.position.set(hook.x, top, hook.z);
    crane.load.visible = holds;
    for (const r of crane.ropes) {
      r.position.set(hook.x + r.userData.side * 0.3, top + 0.12, hook.z);
      r.scale.y = M.CRANE.y + 0.7 - top - 0.12;
    }
  }

  // ------------------------------------------------------------ chips and dust

  private bit(x: number, y: number, z: number, v: number, up: number, size: number, color: string): void {
    if (this.flying.length >= BITS) this.flying.shift();
    this.flying.push({ p: new THREE.Vector3(x, y, z), v: new THREE.Vector3((Math.random() - 0.5) * v, up + Math.random() * v, (Math.random() - 0.5) * v), t: 0, life: 0.7 + Math.random() * 0.5, size, color });
  }
  private drawBits(dt: number): void {
    this.flying = this.flying.filter((b) => (b.t += dt) < b.life);
    this.flying.forEach((b, i) => {
      b.v.y -= dt * 4.5;
      b.p.addScaledVector(b.v, dt);
      m4.compose(b.p, quat.setFromAxisAngle(UP, i + b.t * 5), scl.setScalar(b.size * clamp((b.life - b.t) * 5)));
      this.bits.setMatrixAt(i, m4);
      this.bits.setColorAt(i, col.set(b.color));
    });
    this.bits.count = this.flying.length;
    this.bits.instanceMatrix.needsUpdate = true;
    if (this.bits.instanceColor) this.bits.instanceColor.needsUpdate = true;
  }
}

/** Where what a hauler pulls `back` behind itself is: it follows the same way. */
function behind(h: Hauler, back: number): { x: number; z: number; turn: number } {
  const p = haulerPose(h, -Math.min(back, h.phase === 'tip' ? back : h.d)), rest = h.phase === 'tip' ? 0 : Math.max(0, back - h.d);
  return { x: p.x - Math.cos(p.turn) * rest, z: p.z + Math.sin(p.turn) * rest, turn: p.turn };
}

/** A glowing band round a plot, on the ground. */
function ring(id: number): THREE.BufferGeometry {
  const p = PLOTS[id], N = 26, m = 0.16, out: number[] = [];
  const corners: Array<[number, number]> = [[p.x0 - m, p.z0 - m], [p.x1 + m, p.z0 - m], [p.x1 + m, p.z1 + m], [p.x0 - m, p.z1 + m]];
  const line: Array<[number, number]> = [];
  corners.forEach(([x, z], c) => {
    const [x2, z2] = corners[(c + 1) % 4];
    for (let i = 0; i < N; i++) line.push([mix(x, x2, i / N), mix(z, z2, i / N)]);
  });
  const [mx, mz] = middle(p), wide = 0.13;
  const at = ([x, z]: [number, number], o: number): V3 => {
    const X = x + Math.sign(x - mx) * (Math.abs(x - mx) > (p.x1 - p.x0) / 2 ? o : 0), Z = z + Math.sign(z - mz) * (Math.abs(z - mz) > (p.z1 - p.z0) / 2 ? o : 0);
    return [X, Math.max(WATER, ground(X, Z)) + 0.13, Z];
  };
  line.forEach((q, i) => {
    const r = line[(i + 1) % line.length], a = at(q, 0), b = at(r, 0), c = at(q, wide), d = at(r, wide);
    out.push(...a, ...c, ...b, ...b, ...c, ...d, ...a, ...b, ...c, ...b, ...d, ...c);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return g;
}
/** (For labels.) */
export const above = (id: number, up: number): THREE.Vector3 => {
  const [x, z] = middle(PLOTS[id]);
  return new THREE.Vector3(x, ground(x, z) + up, z);
};
export const bridgeAt = () => new THREE.Vector3(riverAt(LANE_B), 1.1, LANE_B);
