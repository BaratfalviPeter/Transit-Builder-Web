/**
 * FactoryStage — the 3D scene of a factory's inside, plain three.js: it is
 * given the running hall (sim/factory.ts) and draws it every frame. It never
 * changes anything there.
 *
 * What moves many times over (goods, belts, dust) is instanced; the bay's
 * robot, pallet and lorry play out what the hall has shipped.
 */

import * as THREE from 'three';
import { BAY, BELT_SPEED, EXIT, FLOOR_D, FLOOR_W, INTAKE, MACHINES, PIECES, PORT, beltPoint, isMachine, portOf, sizeOf, tilesOf, workAt, type FactoryFloor, type MachineKind, type Piece } from '../sim/factory';
import { rnd, type Geoms, type Slot, type V3 } from '../render/modelKit';
import { H, LAMPS, LANE_X, PALLET_Z, ROOFS, SUN, T, X0, Z0, Z1, hallGeoms, kit, sunbeams } from './hall';
import * as M from './pieces';

const { BY } = M;
export const MAT: Record<Slot, THREE.Material> = {
  matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }),
  metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.25 }),
  glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
};
export const GHOST = {
  ok: new THREE.MeshStandardMaterial({ vertexColors: true, color: '#a5f5dc', transparent: true, opacity: 0.75, emissive: '#2f9c80', emissiveIntensity: 0.45 }),
  bad: new THREE.MeshStandardMaterial({ vertexColors: true, color: '#ffb0a0', transparent: true, opacity: 0.7, emissive: '#c0392b', emissiveIntensity: 0.5 }),
};
const flat = (color: string, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
export const TILE = { ok: flat('#7fe3c4', 0.4), bad: flat('#ff6b57', 0.45), pick: flat('#5aa2ff', 0.4) };
export const ARROW = flat('#ffd25e', 0.95);
export const SIGNAL = { work: '#62d98a', wait: '#ffd36b', blocked: '#ff6b57' };

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const ease = (x: number) => {
  const u = clamp(x);
  return u * u * (3 - 2 * u);
};
export const mix = (a: number, b: number, u: number) => a + (b - a) * u;
export const mod = (a: number, n: number) => ((a % n) + n) % n;
/** Turning about Y for a piece's direction. */
export const turnOf = (rot: number) => (-rot * Math.PI) / 2;
const midOf = (p: Pick<Piece, 'kind' | 'x' | 'z' | 'rot'>): [number, number] => {
  const [w, d] = sizeOf(p.kind, p.rot);
  return [X0 + p.x + w / 2, Z0 + p.z + d / 2];
};

export function model(g: Geoms, parent: THREE.Object3D, cast = true): THREE.Group {
  const o = new THREE.Group();
  for (const s of Object.keys(g) as Slot[]) {
    const m = new THREE.Mesh(g[s], MAT[s]);
    m.castShadow = cast && s !== 'glow';
    m.receiveShadow = s !== 'glow';
    o.add(m);
  }
  parent.add(o);
  return o;
}

const m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

/** Many copies of one model, set anew every frame. */
export class Swarm {
  private readonly meshes: THREE.InstancedMesh[];
  private n = 0;
  constructor(g: Geoms, private readonly max: number, parent: THREE.Object3D) {
    this.meshes = (Object.keys(g) as Slot[]).map((s) => {
      const m = new THREE.InstancedMesh(g[s], MAT[s], max);
      m.castShadow = m.receiveShadow = s !== 'glow';
      m.frustumCulled = false;
      parent.add(m);
      return m;
    });
  }
  clear(): void {
    this.n = 0;
  }
  /** `color`: painted over (for a white model), `tall`: stretched upwards. */
  put(x: number, y: number, z: number, a = 0, s = 1, color?: string, tall = 1): void {
    if (this.n >= this.max || s <= 0) return;
    m4.compose(pos.set(x, y, z), quat.setFromAxisAngle(UP, a), scl.set(s, s * tall, s));
    for (const m of this.meshes) {
      m.setMatrixAt(this.n, m4);
      if (color) m.setColorAt(this.n, col.set(color));
    }
    this.n++;
  }
  done(): void {
    for (const m of this.meshes) {
      m.count = this.n;
      m.visible = this.n > 0;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
  dispose(): void {
    for (const m of this.meshes) m.dispose();
  }
}

/** A robot arm; `to` puts its gripper on a point (in its parent's frame). */
class Robot {
  private readonly head = new THREE.Group();
  private readonly up: THREE.Group;
  private readonly low: THREE.Group;
  private readonly hand: THREE.Group;
  constructor(parent: THREE.Object3D, private readonly x: number, private readonly z: number, color: string, private readonly L = M.ROBOT.L) {
    model(M.robotBase(color), parent).position.set(x, 0, z);
    const g = M.robotParts(color, L);
    model(g.head, this.head);
    this.up = model(g.up, this.head);
    this.low = model(g.low, this.head);
    this.hand = model(g.hand, this.head);
    this.head.position.set(x, M.ROBOT.h0, z);
    parent.add(this.head);
  }
  to(x: number, y: number, z: number): void {
    const L = this.L, dx = x - this.x, dz = z - this.z;
    const r = Math.max(0.3, Math.hypot(dx, dz)), v = y + 0.27 - M.ROBOT.h0;
    const d = Math.min(Math.hypot(r, v), 2 * L - 0.02);
    const a = Math.atan2(v, r) + Math.acos(clamp(d / (2 * L), -1, 1));
    const ex = Math.cos(a) * L, ey = Math.sin(a) * L, b = Math.atan2(v - ey, r - ex);
    this.head.rotation.y = Math.atan2(-dz, dx);
    this.up.rotation.z = a;
    this.low.position.set(ex, ey, 0);
    this.low.rotation.z = b;
    this.hand.position.set(ex + Math.cos(b) * L, ey + Math.sin(b) * L, 0);
  }
}

export class Worker {
  readonly o = new THREE.Group();
  private readonly arms: THREE.Group[];
  constructor(parent: THREE.Object3D, x: number, z: number, public a: number, seed: number) {
    const coat = M.COATS[seed % M.COATS.length];
    model(M.body(coat, seed % 5 === 3 ? '#f1ede2' : '#efb83a'), this.o);
    this.arms = [-1, 1].map((s) => {
      const g = model(M.arm(coat), this.o);
      g.position.set(0, 0.62, s * 0.17);
      return g;
    });
    this.o.scale.setScalar(1.12);
    this.o.position.set(x, T, z);
    parent.add(this.o);
  }
  pose(t: number, how: 'work' | 'idle' | 'carry', seed: number): void {
    const s = t * (how === 'work' ? 5 : how === 'carry' ? 7 : 1.4) + seed * 1.7;
    this.o.position.y = T + Math.abs(Math.sin(s)) * (how === 'idle' ? 0.006 : 0.02);
    this.o.rotation.y = this.a + (how === 'carry' ? 0 : Math.sin(s * 0.3) * 0.18);
    this.arms.forEach((g, j) => (g.rotation.z = how === 'work' ? 1.05 + Math.sin(s + j * 2) * 0.35 : how === 'carry' ? 1.35 : 0.1 + Math.sin(s + j) * 0.06));
  }
}

/** A machine or piece of furniture as it stands in the hall. */
interface Shown {
  piece: Piece;
  o: THREE.Group;
  age: number;
  /** Turning / moving part, and the signal lamp. */
  part?: THREE.Object3D;
  lamp?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  worker?: Worker;
  robots?: Robot[];
  robotic: boolean;
}

/** What the bay is just doing. */
interface Bay {
  queue: boolean[];
  /** Box on its way from the table to the pallet. */
  move: { fine: boolean; u: number } | null;
  done: boolean[];
  /** Seconds into taking the full pallet away; null: loading. */
  trip: number | null;
  /** Seconds into the lorry leaving and the next one coming; null: it is there. */
  away: number | null;
  /** Middle of the first pallet on the lorry (from its back). */
  deep: number;
  seen: number;
}
const SLOTS = 8;
const TRIP = 5.2;
const LORRY_Z = Z1 + 0.42;
const FRONT_BED = 0.72;
const DEEP_BED = 1.95;
const PORT_X = X0 + PORT[0] + 0.5;
const PORT_Z = Z0 + PORT[1] + 0.5;
const slotAt = (i: number): V3 => [i % 2 ? 0.235 : -0.235, 0.12 + (i >= 4 ? 0.445 : 0), i % 4 >= 2 ? 0.235 : -0.235];

export interface Watch {
  /** Planks waiting at the factory, goods waiting at its stops. */
  planks: number;
  goods: number;
}

export class FactoryStage {
  readonly root = new THREE.Group();
  private readonly roofs: THREE.Object3D[] = [];
  private readonly front: THREE.Object3D;
  private readonly right: THREE.Object3D;
  private readonly strings: THREE.Object3D;
  private readonly goods = new Map<string, Swarm>();
  private readonly belts: { straight: Swarm; bend: Swarm; flip: Swarm; split: Swarm };
  private readonly arrows: THREE.InstancedMesh;
  private readonly puffs: THREE.InstancedMesh;
  private readonly beams: THREE.ShaderMaterial;
  private readonly shown = new Map<number, Shown>();
  private readonly duct = new THREE.Group();
  private readonly grid: THREE.LineSegments;
  private readonly ghost = new THREE.Group();
  private readonly pick = new THREE.Group();
  private readonly stack = new THREE.Group();
  private stackLayers = -1;
  private readonly lorry: THREE.Group;
  private readonly fork = new THREE.Group();
  private readonly forkBody: THREE.Group;
  private readonly truckBody: THREE.Group;
  private readonly lift: THREE.Group;
  private bayRobot: Robot | null = null;
  private bayRobotO = new THREE.Group();
  private readonly bayWorker: Worker;
  private readonly bay: Bay;
  private pieces: readonly Piece[] = [];
  private pn = 0;
  private t = 0;
  private goodsWas = -1;
  /** Its upgrades, as last drawn (null: nothing has been drawn). */
  private upgrades: ReadonlySet<string> | null = null;

  /** `light`: for weak machines — smaller shadows, no light from the lamps. */
  constructor(private readonly floor: FactoryFloor, light = false) {
    const g = hallGeoms(), { root } = this;
    model(g.still, root);
    model(g.lamps, root, false);
    this.strings = model(g.strings, root, false);
    for (let i = 0; i < ROOFS; i++) {
      const o = model(g.roof, root);
      o.position.set(X0 + (i * FLOOR_W) / ROOFS, H + 0.14, 0);
      this.roofs.push(o);
    }
    this.front = model(g.front, root);
    this.right = model(g.right, root);
    for (const [k, geo] of Object.entries(M.goodsGeoms())) this.goods.set(k, new Swarm(geo, 120, root));
    const belts = (geo: Geoms) => new Swarm(geo, FLOOR_W * FLOOR_D, root);
    this.belts = { straight: belts(M.beltStraight()), bend: belts(M.beltBend()), flip: belts(M.beltBendFlip()), split: belts(M.splitter()) };
    this.arrows = new THREE.InstancedMesh(M.chevron(), new THREE.MeshBasicMaterial({ color: '#8d8a86', side: THREE.DoubleSide }), FLOOR_W * FLOOR_D);
    this.puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 1 }), 500);
    this.puffs.setColorAt(0, col.set('#fff'));
    this.arrows.frustumCulled = this.puffs.frustumCulled = false;
    root.add(this.arrows, this.puffs, this.duct, this.ghost, this.pick, this.stack);
    this.stack.position.set(X0 + 1, T, Z0 + 1.95);
    this.lorry = model(M.lorry(), root);
    this.forkBody = model(M.forklift(), this.fork);
    this.truckBody = model(M.palletTruck(), this.fork);
    this.lift = model(M.forks(), this.fork);
    root.add(this.fork, this.bayRobotO);
    this.bayWorker = new Worker(root, 0, 0, 0, 3);
    const seen = floor.shipped;
    this.bay = { queue: [], move: null, done: Array.from({ length: seen % SLOTS }, () => false), trip: null, away: null, deep: DEEP_BED, seen };

    // Light.
    root.add(new THREE.HemisphereLight('#fff0dc', '#b39070', 1.7));
    const sun = new THREE.DirectionalLight('#ffc98c', 4.4);
    sun.position.copy(SUN).multiplyScalar(30);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(light ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 13, bottom: -13, near: 1, far: 70 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    const fill = new THREE.DirectionalLight('#ffdcc0', 0.95);
    fill.position.set(9, 9, 12);
    root.add(sun, fill);
    for (const [x, y, z] of light ? [] : LAMPS) {
      const l = new THREE.PointLight('#ffb765', 10, 8, 1.7);
      l.position.set(x, y - 0.25, z);
      root.add(l);
    }
    this.beams = new THREE.ShaderMaterial({
      // (Premultiplied, alpha 0: only adds light, and leaves the see-through sky alone.)
      transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { k: { value: 1 } },
      vertexShader: 'attribute float a; varying float v; void main(){ v=a; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying float v; uniform float k; void main(){ gl_FragColor=vec4(vec3(1.,.72,.42)*v*.08*k,0.); }',
    });
    root.add(new THREE.Mesh(sunbeams(), this.beams));

    // Building grid.
    const line: number[] = [], y = T + 0.012;
    for (let x = 0; x <= FLOOR_W; x++) line.push(X0 + x, y, Z0, X0 + x, y, Z1);
    for (let z = 0; z <= FLOOR_D; z++) line.push(X0, y, Z0 + z, -X0, y, Z0 + z);
    this.grid = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(line, 3)), new THREE.LineBasicMaterial({ color: '#fff6dd', transparent: true, opacity: 0.45 }));
    this.grid.visible = false;
    root.add(this.grid);
  }

  dispose(): void {
    for (const s of [...this.goods.values(), ...Object.values(this.belts)]) s.dispose();
    this.arrows.dispose();
    this.puffs.dispose();
  }

  // ---------------------------------------------------------------- building

  showGrid(on: boolean): void {
    this.grid.visible = on;
  }

  private tiles(ps: ReadonlyArray<Pick<Piece, 'kind' | 'x' | 'z' | 'rot'>>, mat: THREE.Material, into: THREE.Group): void {
    for (const p of ps) {
      const [w, d] = sizeOf(p.kind, p.rot), [x, z] = midOf(p);
      const m = new THREE.Mesh(BOX, mat);
      m.scale.set(w - 0.06, 0.02, d - 0.06);
      m.position.set(x, T + 0.03, z);
      into.add(m);
    }
  }
  /** Pieces about to be built (null: none); `ok` false: they can't be. */
  setGhost(ps: ReadonlyArray<Pick<Piece, 'kind' | 'x' | 'z' | 'rot'>> | null, ok = true): void {
    this.ghost.clear();
    if (!ps) return;
    this.tiles(ps, ok ? TILE.ok : TILE.bad, this.ghost);
    for (const p of ps) {
      const o = new THREE.Group(), g = M.pieceGeoms(p.kind);
      for (const s of Object.keys(g) as Slot[]) o.add(new THREE.Mesh(g[s], s === 'glow' ? MAT.glow : ok ? GHOST.ok : GHOST.bad));
      const [x, z] = midOf(p);
      o.position.set(x, 0.03, z);
      o.rotation.y = turnOf(p.rot);
      this.ghost.add(o);
      if (p.kind === 'belt') this.arrow(x, z, p.rot, BY + 0.06, 0.8);
      else if (isMachine(p.kind))
        for (const side of [-1, 1] as const) {
          const [px, pz] = portOf(p, side);
          this.arrow(X0 + px + 0.5, Z0 + pz + 0.5, p.rot, T + 0.06, 1.3);
        }
    }
  }
  private arrow(x: number, z: number, rot: number, y: number, s: number): void {
    const a = new THREE.Mesh(ARROW_G, ARROW);
    a.position.set(x, y, z);
    a.rotation.y = turnOf(rot);
    a.scale.setScalar(s);
    this.ghost.add(a);
  }
  /** Piece picked out on the floor (selected / about to be pulled down). */
  setPick(p: Piece | null, bad = false): void {
    this.pick.clear();
    if (p) this.tiles([p], bad ? TILE.bad : TILE.pick, this.pick);
  }

  // ---------------------------------------------------------------- layout → models

  private sync(): void {
    const { pieces, upgrades } = this.floor;
    if (pieces === this.pieces && upgrades === this.upgrades) return;
    const first = !this.upgrades;
    this.pieces = pieces;
    this.upgrades = upgrades;
    const robotic = upgrades.has('robots'), lift = upgrades.has('forklift');
    const ids = new Map(pieces.map((p) => [p.id, p]));
    for (const [id, s] of this.shown) {
      const p = ids.get(id);
      if (p && p.rot === s.piece.rot && (p.kind !== 'assembler' || s.robotic === robotic)) continue;
      this.root.remove(s.o);
      s.lamp?.material.dispose();
      this.shown.delete(id);
    }
    for (const p of pieces) {
      if (p.kind === 'belt' || p.kind === 'split' || this.shown.has(p.id)) continue;
      this.shown.set(p.id, this.make(p, robotic, first));
    }
    // Belts.
    for (const s of Object.values(this.belts)) s.clear();
    for (const p of [...FIXED_BELTS, ...pieces]) {
      if (p.kind !== 'belt' && p.kind !== 'split') continue;
      const [x, z] = midOf(p), a = turnOf(p.rot), bend = (this.floor.bendOf(p) - p.rot + 4) % 4;
      (p.kind === 'split' ? this.belts.split : bend === 1 ? this.belts.bend : bend === 3 ? this.belts.flip : this.belts.straight).put(x, 0, z, a);
    }
    for (const s of Object.values(this.belts)) s.done();
    this.pipes();
    this.strings.visible = upgrades.size > 0;
    if (robotic && !this.bayRobot) this.bayRobot = new Robot(this.bayRobotO, PORT_X - 0.35, PORT_Z + 1.62, '#4f8fb0', 1.12);
    this.bayRobotO.visible = robotic;
    // (With the robot there, the worker only has the pallet truck to push.)
    this.bayWorker.o.visible = !lift;
    this.forkBody.visible = lift;
    this.truckBody.visible = !lift;
  }

  private make(p: Piece, robotic: boolean, still: boolean): Shown {
    const o = model(M.pieceGeoms(p.kind, p.x + p.z), this.root);
    const [x, z] = midOf(p);
    o.position.set(x, 0, z);
    o.rotation.y = turnOf(p.rot);
    const s: Shown = { piece: p, o, age: still ? 9 : 0, robotic };
    if (p.kind === 'sofa') {
      s.part = model(M.cat(), o);
      s.part.position.set(...M.CAT_AT);
    }
    if (!isMachine(p.kind)) return s;
    s.lamp = new THREE.Mesh(LAMP_G, new THREE.MeshBasicMaterial({ toneMapped: false }));
    s.lamp.position.set(...M.LAMP_AT[p.kind]);
    o.add(s.lamp);
    if (p.kind === 'saw') {
      s.part = model(M.blade(), o);
      s.part.position.set(0, BY + 0.4, 0.05);
    } else if (p.kind === 'packer') s.part = model(M.press(), o);
    if (p.kind === 'assembler' && robotic) s.robots = [new Robot(o, -0.4, -1.14, '#e8a23a'), new Robot(o, 0.4, 1.14, '#d9674a')];
    else if (p.kind !== 'paint') s.worker = new Worker(o, M.WORKER_AT[0], M.WORKER_AT[2], Math.PI / 2, p.id);
    return s;
  }

  /** The dust pipe along the back wall, joined to every saw and paint booth. */
  private pipes(): void {
    for (const c of this.duct.children) c.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
    this.duct.clear();
    const y = 2.95, z = Z0 + 0.55, ends: number[] = [];
    const g = kit((k) =>
      k.as('metal', () => {
        for (const { kind, ...p } of this.pieces) {
          const top = isMachine(kind) && M.PIPE_AT[kind];
          if (!top) continue;
          const [mx, mz] = midOf({ kind, ...p }), a = turnOf(p.rot);
          const x = mx + Math.cos(a) * top[0] + Math.sin(a) * top[2], pz = mz - Math.sin(a) * top[0] + Math.cos(a) * top[2];
          k.pipe('#d98a4e', [[x, top[1], pz], [x, y, pz], [x, y, z]], 0.085, 0.22);
          ends.push(x);
        }
        if (!ends.length) return;
        const a = Math.min(...ends) - 0.3;
        k.pipe('#d98a4e', [[a, y, z], [-X0 - 0.5, y, z], [-X0 - 0.5, H + 0.05, z]], 0.12, 0.25);
      }),
    );
    if (ends.length) model(g, this.duct);
  }

  // ---------------------------------------------------------------- every frame

  private good(kind: string, x: number, y: number, z: number, a = 0, s = 1): void {
    this.goods.get(kind)?.put(x, y, z, a, s);
  }
  private puff(x: number, y: number, z: number, r: number, color: string): void {
    if (this.pn >= 500 || r <= 0.001) return;
    this.puffs.setMatrixAt(this.pn, m4.compose(pos.set(x, y, z), quat.identity(), scl.setScalar(r)));
    this.puffs.setColorAt(this.pn++, col.set(color));
  }

  /** `dt`: real seconds, `speed`: the game's (0 = paused), `open` 0–1: how far the roof is off. */
  frame(dt: number, speed: number, open: number, w: Watch): void {
    const d = Math.min(dt, 0.1) * speed;
    this.t += d;
    this.sync();
    for (const s of this.goods.values()) s.clear();
    this.pn = 0;
    this.pace = d * BELT_SPEED * 2.2;
    this.moveBelts();
    const since = speed > 0 ? Math.min(0.12, (performance.now() - this.floor.tickAt) / 1000) * speed : 0;
    for (const s of this.shown.values()) this.moveMachine(s, since, dt);
    this.lay = this.laid;
    this.laid = new Map();
    this.moveBay(d, w);
    this.stock(w.planks);
    this.motes();
    this.roof(open);
    for (const s of this.goods.values()) s.done();
    this.puffs.count = this.pn;
    this.puffs.instanceMatrix.needsUpdate = true;
    if (this.puffs.instanceColor) this.puffs.instanceColor.needsUpdate = true;
  }

  /** Goods never jump: what has to close up slides there (its place in the last picture → its place now). */
  private glide(id: number, x: number, z: number): [number, number] {
    const was = this.lay.get(id), dx = was ? x - was[0] : 0, dz = was ? z - was[1] : 0, far = Math.hypot(dx, dz);
    const at: [number, number] = was && far > this.pace && far < 3 ? [was[0] + (dx * this.pace) / far, was[1] + (dz * this.pace) / far] : [x, z];
    this.laid.set(id, at);
    return at;
  }
  private lay = new Map<number, [number, number]>();
  private laid = new Map<number, [number, number]>();
  private pace = 0;

  private moveBelts(): void {
    const { floor } = this;
    const u = clamp((performance.now() - floor.tickAt) / floor.tickGap);
    for (const { a, b, stage, id } of floor.drawn()) {
      const turn = a[2] + Math.atan2(Math.sin(b[2] - a[2]), Math.cos(b[2] - a[2])) * u;
      const chair = stage === 'chair' || stage === 'painted' || stage === 'box' || stage === 'finebox';
      const [x, z] = this.glide(id, X0 + mix(a[0], b[0], u), Z0 + mix(a[1], b[1], u));
      this.good(M.goodOf(stage, id), x, BY, z, turn + (chair ? Math.PI : 0));
    }
    let n = 0;
    const q = mod(this.t * 1.5, 1);
    for (const p of [...FIXED_BELTS, ...this.pieces]) {
      if (p.kind !== 'belt') continue;
      const [x, z, a] = beltPoint(p, floor.bendOf(p), q);
      this.arrows.setMatrixAt(n++, m4.compose(pos.set(X0 + x, BY + 0.003, Z0 + z), quat.setFromAxisAngle(UP, a), scl.setScalar(1)));
    }
    this.arrows.count = n;
    this.arrows.instanceMatrix.needsUpdate = true;
  }

  private moveMachine(s: Shown, since: number, dt: number): void {
    const { piece, o } = s, { kind } = piece;
    if (s.age < 1) {
      // New: it drops into place.
      s.age += dt / 0.35;
      const u = clamp(s.age), b = 1 + 1.6 * (u - 1) ** 3 + 0.6 * (u - 1) ** 2;
      o.scale.setScalar(Math.max(0.05, b));
    } else o.scale.setScalar(1);
    if (kind === 'sofa') {
      s.part?.scale.set(1, 1 + Math.sin(performance.now() / 550) * 0.05, 1);
      const a = turnOf(piece.rot), mx = 0.28, mz = -0.08;
      for (let i = 0; i < 5; i++) {
        const q = mod(performance.now() / 2800 + i / 5, 1);
        this.puff(o.position.x + Math.cos(a) * mx + Math.sin(a) * mz + Math.sin(q * 6 + i) * 0.03, T + 0.5 + q * 0.4, o.position.z - Math.sin(a) * mx + Math.cos(a) * mz, 0.026 * Math.sin(q * Math.PI), '#fff8ec');
      }
      return;
    }
    if (!isMachine(kind)) return;
    const rt = this.floor.machine(piece.id), dur = MACHINES[kind].seconds;
    const busy = !!rt.work && rt.state !== 'blocked';
    const u = rt.work ? clamp((rt.t + since * this.floor.speedOf(kind)) / dur) : 0;
    s.lamp?.material.color.set(SIGNAL[rt.state]);
    const a = turnOf(piece.rot), cos = Math.cos(a), sin = Math.sin(a), { t } = this;
    const at = (x: number, z: number): [number, number] => [o.position.x + cos * x + sin * z, o.position.z - sin * x + cos * z];
    const put = (g: string, x: number, y = BY + 0.02, turn = 0, size = 1, id?: number) => {
      const p = at(x, 0), [wx, wz] = id === undefined ? p : this.glide(id, ...p);
      this.good(g, wx, y, wz, a + turn, size);
    };
    const dust = (x: number, y: number, z: number, r: number, c: string) => {
      const [wx, wz] = at(x, z);
      this.puff(wx, y, wz, r, c);
    };
    const { work, out } = rt;
    const x = workAt(kind, u, !!out);
    if (out) put(M.goodOf(out.stage, out.id), EXIT, BY + 0.02, Math.PI, 1, out.id);
    if (kind === 'saw') {
      if (s.part && busy) s.part.rotation.z = -t * 14;
      if (work) put(u < 0.72 || out ? 'plank' : 'parts', x, BY + 0.02, 0, 1, work.id);
      if (busy && u > 0.15 && u < 0.85)
        for (let i = 0; i < 22; i++) {
          const q = mod(t * 1.3 + rnd(i), 1);
          dust(0.25 + q * (0.4 + rnd(i) * 0.6), BY + 0.35 + q * 0.6 - q * q * 1.25, (rnd(i + 50) * 1.6 - 0.8) * q, 0.028 * (1 - q * 0.6), i % 2 ? '#e9c58b' : '#dcae72');
        }
    } else if (kind === 'assembler') {
      if (work) put(u < 0.12 ? 'parts' : u < 0.35 ? 'legs' : u < 0.62 ? 'frame' : 'chair', x, BY + 0.02, Math.PI + ease((u - 0.12) / 0.78) * Math.PI * 2, 1, work.id);
      const on = busy && u > 0.14 && u < 0.88;
      if (on) for (let i = 0; i < 7; i++) {
        const q = mod(t * 2.6 + rnd(i + 5), 1);
        dust(Math.cos(i * 0.9) * q * 0.35, BY + 0.34 + q * 0.35 - q * q * 0.5, Math.sin(i * 0.9) * q * 0.35, 0.018 * (1 - q), '#ffdf8a');
      }
      if (s.robots) {
        const [A, B] = s.robots, off = on ? 0 : 1, f = (o2: number) => Math.sin((u * 3.75 + o2) * 6.283);
        A.to(-0.08 + f(0) * 0.1 * (1 - off) - off * 0.3, BY + 0.3 + (on ? Math.abs(f(0.2)) * 0.18 : 0.35), -0.16 - off * 0.3);
        B.to(0.08 + f(0.7) * 0.1 * (1 - off) + off * 0.3, BY + 0.3 + (on ? Math.abs(f(0.6)) * 0.18 : 0.35), 0.16 + off * 0.3);
      }
    } else if (kind === 'paint') {
      if (work) {
        put(u < 0.5 ? 'chair' : M.goodOf('painted', work.id), x, BY + 0.02, Math.PI, 1, work.id);
        if (busy && u > 0.2 && u < 0.85)
          for (let i = 0; i < 16; i++) {
            const q = mod(t * 1.8 + rnd(i + 9), 1), e = i % 2 ? 1 : -1;
            dust(mix(-0.84, 0.4, u) * 0.5 + (rnd(i + 3) - 0.5) * 0.5, BY + 0.55 - q * 0.25 + (rnd(i) - 0.5) * 0.2, e * (0.58 - q * 0.45), 0.03 + q * 0.05, M.paintOf(work.id));
          }
      }
    } else {
      if (work) {
        if (u < 0.5) put(M.goodOf(work.stage, work.id), x, BY + 0.02, Math.PI, 1, work.id);
        else put(work.stage === 'painted' ? 'finebox' : 'box', x, BY + 0.01, Math.PI, 1, work.id);
      }
      s.part?.position.set(0, BY + 0.9 - (work ? Math.sin(clamp((u - 0.25) / 0.5) * Math.PI) * 0.36 : 0), 0);
    }
    s.worker?.pose(busy ? t : performance.now() / 1000, busy ? 'work' : 'idle', piece.id);
  }

  /** Boxes from the table to the pallet; the full pallet onto the lorry. */
  private moveBay(d: number, w: Watch): void {
    const { bay, floor } = this;
    // (More shipped than can be played out — fast game, or the view just opened: only the last few are shown.)
    for (; bay.seen < floor.shipped; bay.seen++) if (bay.queue.length < 5) bay.queue.push(floor.lastFine);
    // A vehicle has taken goods away: the lorry goes too, and the next one comes.
    if (this.goodsWas >= 0 && w.goods < this.goodsWas - 7 && bay.away === null && bay.trip === null) bay.away = 0;
    this.goodsWas = w.goods;
    let lorryZ = LORRY_Z;
    if (bay.away !== null) {
      bay.away += d;
      const a = bay.away;
      lorryZ += a < 2.5 ? (a / 2.5) ** 2 * 14 : (1 - ease((a - 2.8) / 2.6)) * 14;
      if (a > 5.5) bay.away = null;
    }
    const gone = lorryZ - LORRY_Z;
    this.lorry.position.set(LANE_X, 0, lorryZ);
    // Off the edge of the yard it isn't drawn: it shrinks away into the distance.
    const size = clamp(1 - (gone - 2.5) / 2.5);
    this.lorry.visible = size > 0.01;
    this.lorry.scale.setScalar(Math.max(0.01, size));

    // Loading.
    if (!bay.move && bay.queue.length && bay.trip === null && bay.done.length < SLOTS) bay.move = { fine: bay.queue.shift() as boolean, u: 0 };
    let hand: V3 = [PORT_X, BY + 0.75, PORT_Z];
    const robotic = this.floor.upgrades.has('robots');
    let go = 0, holds = false;
    if (bay.move) {
      const m = bay.move, [sx, sy, sz] = slotAt(bay.done.length);
      m.u += d / (bay.queue.length > 1 ? 0.8 : 1.5);
      const goal: V3 = [LANE_X + sx, T + sy, PALLET_Z + sz];
      if (robotic) {
        const u = ease((m.u - 0.12) / 0.45), back = ease((m.u - 0.6) / 0.4), k = m.u < 0.6 ? u : 1 - back;
        hand = [mix(PORT_X, goal[0], k), mix(BY, goal[1], k) + Math.sin(k * Math.PI) * 0.5 + 0.44, mix(PORT_Z, goal[2], k)];
        if (m.u < 0.6) this.good(m.fine ? 'finebox' : 'box', hand[0], hand[1] - 0.44, hand[2], Math.PI);
      } else {
        go = m.u < 0.55 ? ease((m.u - 0.12) / 0.38) : 1 - ease((m.u - 0.62) / 0.38);
        holds = m.u < 0.6;
        const fx = this.bayWorker.o.position.x + Math.cos(this.bayWorker.a) * 0.42, fz = this.bayWorker.o.position.z - Math.sin(this.bayWorker.a) * 0.42;
        const take = ease(m.u / 0.12), drop = ease((m.u - 0.5) / 0.1);
        if (holds) this.good(m.fine ? 'finebox' : 'box', mix(mix(PORT_X, fx, take), goal[0], drop), mix(mix(BY, T + 0.45, take), goal[1], drop), mix(mix(PORT_Z, fz, take), goal[2], drop), Math.PI);
      }
      if (m.u >= 1) {
        bay.done.push(m.fine);
        bay.move = null;
      } else if (m.u >= 0.6) this.good(m.fine ? 'finebox' : 'box', ...goal, Math.PI);
    } else if (bay.queue.length) this.good(bay.queue[0] ? 'finebox' : 'box', PORT_X, BY, PORT_Z, Math.PI);
    const wk = this.bayWorker;
    if (robotic) this.bayRobot?.to(...hand);
    else {
      // Between the table and the pallet.
      wk.o.position.set(mix(PORT_X - 0.62, LANE_X + 0.88, go), T, mix(PORT_Z + 0.35, PALLET_Z - 0.35, go));
      wk.a = mix(0.45, Math.PI + 0.35, ease(go * 1.6));
      wk.pose(this.t, holds ? 'carry' : 'idle', 1);
    }

    // The pallet, and who takes it away.
    if (bay.trip === null && bay.done.length >= SLOTS && bay.away === null) bay.trip = 0;
    if (bay.trip !== null) bay.trip += d;
    const tr = bay.trip ?? 0, on = bay.trip !== null;
    const toLorry = ease((tr - 0.6) / 1.7), home = ease((tr - 2.9) / 1.6);
    const up = ease(tr / 0.5) * 0.08 + ease((tr - 0.7) / 1) * (M.BED_Y - T - 0.02) - ease((tr - 2.4) / 0.4) * 0.06;
    const bedZ = LORRY_Z + FRONT_BED;
    const palletZ = mix(PALLET_Z, bedZ, toLorry);
    const carried = tr < 2.8;
    if (!on || carried) this.pallet(LANE_X, T + (on ? up : 0), palletZ, bay.done);
    if (on && tr > 4.2) this.pallet(LANE_X, T, PALLET_Z, [], ease((tr - 4.2) / 0.4));
    const away = on ? 0 : 0.55;
    this.fork.position.set(LANE_X, T, (carried ? palletZ : mix(bedZ, PALLET_Z, home)) - M.FORK_REACH - away * clamp(1 - (bay.done.length >= SLOTS ? 1 : 0)));
    this.fork.rotation.y = -Math.PI / 2;
    if (on || robotic) {
      // Pushes the pallet truck.
      wk.o.position.set(LANE_X, T, this.fork.position.z - 0.62);
      wk.a = -Math.PI / 2;
      wk.pose(this.t, on ? 'carry' : 'idle', 1);
    }
    this.lift.position.y = on ? (carried ? up : (M.BED_Y - T - 0.04) * (1 - home)) : 0;
    if (tr >= TRIP) {
      bay.trip = null;
      bay.done = [];
      if (w.goods < 45) bay.deep = FRONT_BED;
    }
    // On the lorry: as much as waits at the stops.
    bay.deep = Math.min(DEEP_BED, bay.deep + d * 1.4);
    const shown = on && carried ? Math.min(1, Math.ceil(w.goods / 45)) : on && !carried && tr < TRIP ? 2 : w.goods >= 45 ? 2 : w.goods >= 4 ? 1 : 0;
    if (gone < 3.2) {
      if (on && !carried && w.goods < 45) this.pallet(LANE_X, M.BED_Y, lorryZ + FRONT_BED, FULL);
      else {
        if (shown > 0) this.pallet(LANE_X, M.BED_Y, lorryZ + bay.deep, FULL);
        if (shown > 1) this.pallet(LANE_X, M.BED_Y, lorryZ + FRONT_BED, FULL);
      }
    }
  }
  private pallet(x: number, y: number, z: number, boxes: readonly boolean[], size = 1): void {
    this.good('pallet', x, y, z, 0, size);
    boxes.forEach((fine, i) => {
      const [sx, sy, sz] = slotAt(i);
      this.good(fine ? 'finebox' : 'box', x + sx, y + sy, z + sz, Math.PI);
    });
  }

  private stock(planks: number): void {
    const n = planks < 1 ? 0 : clamp(Math.ceil(planks / 12), 1, 10);
    if (n === this.stackLayers) return;
    this.stackLayers = n;
    this.stack.clear();
    if (n) model(M.plankStack(n), this.stack);
  }

  private motes(): void {
    const t = performance.now() / 1000;
    for (let i = 0; i < 90; i++) {
      const x = X0 + 0.6 + rnd(i) * (FLOOR_W - 1.4), z = Z0 + 0.6 + rnd(i + 70) * (FLOOR_D - 3);
      this.puff(x + Math.sin(t * 0.4 + i) * 0.15, 0.4 + mod(rnd(i + 140) * 2.6 + t * 0.05 * (0.5 + rnd(i)), 2.6), z, 0.011, '#ffe9b8');
    }
  }

  private roof(open: number): void {
    this.roofs.forEach((o, i) => {
      const u = ease(clamp(open * 1.9 - i * 0.18));
      o.position.y = H + 0.14 + u * u * 14;
      o.rotation.z = u * 0.12;
      o.visible = u < 0.995;
    });
    const w = ease(clamp(open * 1.9 - 0.75));
    this.front.position.y = this.right.position.y = -w * (H + 0.35);
    this.front.visible = this.right.visible = w < 0.97;
    this.beams.uniforms.k.value = ease(open * 2 - 1);
  }
}

const FULL: readonly boolean[] = Array.from({ length: SLOTS }, () => false);
const FIXED_BELTS: readonly Piece[] = [0, 1].map((x) => ({ id: -1 - x, kind: 'belt' as const, x, z: INTAKE[3], rot: 0 as const }));
export const BOX = new THREE.BoxGeometry(1, 1, 1);
export const LAMP_G = new THREE.SphereGeometry(0.065, 10, 8);
export const ARROW_G = (() => {
  const s = new THREE.Shape([[-0.28, -0.09], [0.04, -0.09], [0.04, -0.24], [0.34, 0], [0.04, 0.24], [0.04, 0.09], [-0.28, 0.09]].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2);
})();

/** Tile under a point of the floor (world x, z), or null. */
export function tileAt(x: number, z: number): [number, number] | null {
  const i = Math.floor(x - X0), j = Math.floor(z - Z0);
  return i >= 0 && j >= 0 && i < FLOOR_W && j < FLOOR_D ? [i, j] : null;
}
/** The piece a ray meets first — its body, not only the floor under it (or null). */
export function pieceOn(ray: THREE.Ray, pieces: readonly Piece[]): Piece | null {
  let best: Piece | null = null, near = Infinity;
  for (const p of pieces) {
    const [w, d] = sizeOf(p.kind, p.rot), [x, z] = midOf(p), hit = new THREE.Vector3();
    const h = isMachine(p.kind) ? 1.7 : p.kind === 'lamp' ? 1.6 : 0.8, r = p.kind === 'lamp' || p.kind === 'plant' ? 0.3 : 0.45;
    const box = new THREE.Box3(new THREE.Vector3(x - w / 2 + 0.5 - r, T, z - d / 2 + 0.5 - r), new THREE.Vector3(x + w / 2 - 0.5 + r, h, z + d / 2 - 0.5 + r));
    if (!ray.intersectBox(box, hit)) continue;
    const at = hit.distanceTo(ray.origin);
    if (at < near) [near, best] = [at, p];
  }
  return best;
}
/** World point over a place of the grid (tiles, may be fractional). */
export const worldAt = (x: number, z: number, y: number): THREE.Vector3 => new THREE.Vector3(X0 + x, y, Z0 + z);
/** Labels: over the planks, the bay, a piece. */
export const PLANKS_AT = worldAt(1, INTAKE[1] + 0.95, 1.7);
export const BAY_AT = worldAt((BAY[0] + BAY[2] + 1) / 2, BAY[1] + 1.2, 1.9);
export const labelOver = (p: Piece): THREE.Vector3 => {
  const [x, z] = midOf(p);
  return new THREE.Vector3(x, isMachine(p.kind) ? 2.1 : 1.1, z);
};
export const pieceName = (k: MachineKind | Piece['kind']): string => `${PIECES[k].icon} ${PIECES[k].label}`;
export { tilesOf };
