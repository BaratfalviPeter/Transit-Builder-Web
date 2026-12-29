/**
 * PlantStage — the 3D scene of a power plant's inside, plain three.js: it is
 * given the running plant (sim/plant.ts) and draws it every frame. It never
 * changes anything there.
 *
 * Pipes, coal, the beads that show which way steam and water go, and smoke are
 * instanced; the machines are single models (their turning parts apart).
 */

import * as THREE from 'three';
import { BUNKER, HALL_D, HALL_W, PARTS, isLine, partSize, portsOf, type LineKind, type Part, type PartKind, type PlantReport, type PlantSim, type Placed, pipeEnds, portEnds } from '../sim/plant';
import { rnd, type Geoms, type V3 } from '../render/modelKit';
import { ARROW, ARROW_G, BOX, LAMP_G, SIGNAL, Swarm, TILE, Worker, clamp, ease, mix, mod, model, turnOf } from '../factory/FactoryStage';
import { Dots, floorGrid, ghostModel, landing, openHall, places, sunlight } from '../factory/hallStage';
import { CAT_AT, cat } from '../factory/pieces';
import { FeedArm } from './arm';
import * as P from './hall';
import * as M from './models';

const { T, X0, Z0 } = P;
const TILES = HALL_W * HALL_D;
const PUFFS = 700;
const DIRS: ReadonlyArray<readonly [number, number]> = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const m4 = new THREE.Matrix4(), col = new THREE.Color();

const { midOf, fromPart, plates } = places<Placed>(X0, Z0, (k, r) => partSize(k as PartKind, r));

/** A machine or piece of furniture as it stands in the hall. */
interface Shown {
  part: Part;
  o: THREE.Group;
  age: number;
  /** What turns on its shaft; its fire; the pistons' rods and cranks. */
  spin: THREE.Object3D[];
  fire?: THREE.Object3D;
  rods: THREE.Object3D[];
  level?: THREE.Object3D;
  glass?: THREE.Object3D;
  cat?: THREE.Object3D;
  lamp?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}
/** A stoker: between the coal and a boiler. */
interface Stoker {
  who: Worker;
  spade: THREE.Object3D;
  coal: THREE.Object3D;
  u: number;
}
/** A path beads run along: points, the length up to each. */
/** One tile of a pipe that is in use, the way it flows. */
interface Run {
  kind: 'steam' | 'water';
  a: V3;
  b: V3;
  /** Heading, and how far above the pipe's middle the streaks show. */
  turn: number;
  lift: number;
  /** The machines that make it flow. */
  of: number[];
}

export interface PlantWatch {
  coal: number;
  report: PlantReport;
}

export class PlantStage {
  readonly root = new THREE.Group();
  private readonly roofs: THREE.Object3D[] = [];
  private readonly front: THREE.Object3D;
  private readonly right: THREE.Object3D;
  private readonly tower: THREE.Object3D;
  private readonly ducks: THREE.Object3D[];
  private readonly pipes: Record<'steam' | 'thick' | 'water', { hub: Swarm; arm: Swarm; cap: Swarm }>;
  private readonly posts: Swarm;
  private readonly belts: Swarm;
  private readonly beltHubs: Swarm;
  private readonly beltArms: Swarm;
  private readonly beltSides: Swarm;
  /** One at every boiler a belt feeds, by the boiler. */
  private readonly arms = new Map<number, { arm: FeedArm; sign: string; part: Part }>();
  private readonly lumps: Swarm;
  private readonly beads: Dots;
  private readonly puffs: Dots;
  private readonly windows: THREE.InstancedMesh;
  private lit = -1;
  private readonly hand = new THREE.Group();
  private readonly shown = new Map<number, Shown>();
  private readonly men: Stoker[] = [];
  private readonly runs: Run[] = [];
  private readonly grid: THREE.LineSegments;
  private readonly ghost = new THREE.Group();
  private readonly pick = new THREE.Group();
  private readonly wanted = new THREE.Group();
  private readonly sun: THREE.DirectionalLight;
  private parts: readonly Part[] = [];
  private drawn = false;
  private pile: THREE.Object3D;
  private heap = new THREE.Group();
  private heapWas = -1;
  private t = 0;
  /** Turns of the shafts. */
  private turn = 0;
  private spinning = 0;

  /** `light`: for weak machines — smaller shadows, no light from the lamps. */
  constructor(private readonly plant: PlantSim, light = false) {
    const g = P.plantHall(), { root } = this;
    model(g.still, root);
    this.pile = model(g.pile, root);
    model(g.lamps, root, false);
    for (let i = 0; i < P.ROOFS; i++) {
      const o = model(g.roof, root);
      o.position.set(X0 + (i * HALL_W) / P.ROOFS, P.H + 0.14, 0);
      this.roofs.push(o);
    }
    this.front = model(g.front, root);
    this.right = model(g.right, root);
    this.tower = model(g.tower, root);
    this.ducks = [false, true, true, false].map((small) => {
      const o = model(P.duck(small), this.tower, false);
      o.scale.setScalar(small ? 0.45 : 0.75);
      return o;
    });
    const swarm = (geo: Geoms, n = TILES) => new Swarm(geo, n, root);
    const pipe = M.PIPE(), cap = M.CAP();
    const of = (k: 'steam' | 'thick' | 'water') => ({ hub: swarm(pipe[k].hub), arm: swarm(pipe[k].arm, TILES * 4), cap: swarm(cap[k], TILES * 2) });
    this.pipes = { steam: of('steam'), thick: of('thick'), water: of('water') };
    this.posts = swarm(M.post());
    this.belts = swarm(M.conveyor());
    this.beltHubs = swarm(M.conveyorHub());
    this.beltArms = swarm(M.conveyorArm(), TILES * 4);
    this.beltSides = swarm(M.conveyorSide(), TILES * 4);
    this.lumps = swarm(M.lump(), 700);
    this.beads = Dots.beads(600, root);
    this.puffs = Dots.puffs(PUFFS, root);
    this.windows = new THREE.InstancedMesh(BOX, new THREE.MeshBasicMaterial({ toneMapped: false }), 120);
    this.windows.setColorAt(0, col.set('#fff'));
    this.windows.frustumCulled = false;
    root.add(this.windows, this.hand, this.ghost, this.pick, this.wanted, this.heap);
    this.hand.position.set(P.DIAL[0], P.DIAL[1], P.DIAL[2] + 0.09);
    const needle = new THREE.Mesh(BOX, new THREE.MeshBasicMaterial({ color: '#33363d' }));
    needle.scale.set(P.DIAL_R * 0.72, 0.045, 0.015);
    needle.position.x = P.DIAL_R * 0.27;
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.04, 16).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#c9533c' }));
    this.hand.add(needle, knob);
    this.board();

    root.add(new THREE.HemisphereLight('#fff0dc', '#b39070', 1.7));
    this.sun = sunlight(root, light, { color: '#ffc98c', strength: 4.4, far: 30, fill: ['#ffdcc0', 0.95] });
    for (const [x, y, z] of light ? [] : P.LAMPS) {
      const l = new THREE.PointLight('#ffb765', 9, 8, 1.7);
      l.position.set(x, y - 0.25, z);
      root.add(l);
    }

    this.grid = floorGrid(root, HALL_W, HALL_D, '#fff6dd', 0.45);
  }

  private get swarms(): Swarm[] {
    return [...Object.values(this.pipes).flatMap((p) => [p.hub, p.arm, p.cap]), this.posts, this.belts, this.beltHubs, this.beltArms, this.beltSides];
  }

  dispose(): void {
    for (const s of [...this.swarms, this.lumps]) s.dispose();
    for (const m of [this.beads, this.puffs, this.windows]) m.dispose();
    this.sun.shadow.map?.dispose();
    for (const s of this.shown.values()) s.lamp?.material.dispose();
  }

  // ---------------------------------------------------------------- building

  showGrid(on: boolean): void {
    this.grid.visible = on;
  }
  /** Parts about to be built (null: none); `ok` false: they can't be. */
  setGhost(ps: readonly Placed[] | null, ok = true): void {
    this.ghost.clear();
    if (!ps) return;
    plates(ps, ok ? TILE.ok : TILE.bad, this.ghost);
    const ghost = (g: Geoms, x: number, z: number, a: number) => this.ghost.add(ghostModel(g, [x, 0.02, z], a, ok));
    for (const p of ps) {
      const [x, z] = midOf(p);
      if (p.kind === 'belt') {
        ghost(M.conveyorHub(), x, z, 0);
        for (const r of [0, 1, 2, 3]) ghost(M.conveyorSide(), x, z, turnOf(r));
      }
      else if (isLine(p.kind)) {
        const g = M.PIPE()[p.kind as 'steam' | 'thick' | 'water'];
        ghost(g.hub, x, z, 0);
        const into = portEnds(this.plant.parts, p);
        DIRS.forEach((_, r) => {
          if (((p.ends ?? 0) | into) & (1 << r)) ghost(g.arm, x, z, turnOf(r));
        });
      } else {
        ghost(M.partGeoms(p.kind), x, z, turnOf(p.rot));
        if (p.kind === 'turbine') ghost({ metal: M.rotor().metal?.clone().translate(0, M.Y_SHAFT, 0) }, x, z, turnOf(p.rot));
        if (p.kind === 'engine') ghost({ metal: M.flywheel().metal?.clone().translate(...M.WHEEL) }, x, z, turnOf(p.rot));
      }
    }
    if (ps.length === 1 && !isLine(ps[0].kind)) this.marks(ps[0], this.ghost);
  }
  /** Where a machine wants its pipes: coloured arrows (out: away from it, in: towards it). */
  private marks(p: Placed, into: THREE.Group): void {
    for (const q of portsOf(p)) {
      const a = new THREE.Mesh(ARROW_G, q.kind === 'steam' ? STEAM_ARROW : q.kind === 'water' ? WATER_ARROW : ARROW);
      a.position.set(X0 + q.at[0] + 0.5, T + 0.07, Z0 + q.at[1] + 0.5);
      a.rotation.y = turnOf(q.dir) + (q.out ? 0 : Math.PI);
      a.scale.setScalar(1.35);
      into.add(a);
    }
  }
  /** Part picked out on the floor (selected / about to be pulled down). */
  setPick(p: Part | null, bad = false): void {
    this.pick.clear();
    if (!p) return;
    plates([p], bad ? TILE.bad : TILE.pick, this.pick);
    if (!bad && !isLine(p.kind)) this.marks(p, this.pick);
  }

  /** With a pipe in hand: arrows, as high as that pipe runs, at every machine's end that has none yet. */
  setWanted(kind: PartKind | null): void {
    this.wanted.clear();
    if (kind !== 'steam' && kind !== 'thick' && kind !== 'water') return;
    const layer = kind === 'water' ? 'water' : 'steam', y = layer === 'water' ? T + 0.3 : M.Y_STEAM + 0.05;
    for (const p of this.plant.parts)
      for (const q of portsOf(p)) {
        if (q.kind !== layer || this.plant.at(...q.at, layer) || this.plant.at(...q.at, 'floor')) continue;
        const a = new THREE.Mesh(ARROW_G, layer === 'water' ? WATER_ARROW : STEAM_ARROW);
        a.position.set(X0 + q.at[0] + 0.5, y, Z0 + q.at[1] + 0.5);
        a.rotation.y = turnOf(q.dir) + (q.out ? 0 : Math.PI);
        a.scale.setScalar(1.5);
        this.wanted.add(a);
      }
  }

  // ---------------------------------------------------------------- layout → models

  private sync(): void {
    const { parts } = this.plant;
    if (parts === this.parts && this.drawn) return;
    const first = !this.drawn;
    this.parts = parts;
    this.drawn = true;
    const ids = new Map(parts.map((p) => [p.id, p]));
    for (const [id, s] of this.shown) {
      const p = ids.get(id);
      if (p && p.rot === s.part.rot && p.x === s.part.x && p.z === s.part.z) continue;
      this.root.remove(s.o);
      s.lamp?.material.dispose();
      this.shown.delete(id);
    }
    for (const p of parts) if (!isLine(p.kind) && !this.shown.has(p.id)) this.shown.set(p.id, this.make(p, first));

    for (const s of this.swarms) s.clear();
    const beltAt = new Set<string>(parts.filter((p) => p.kind === 'belt').map((p) => `${p.x},${p.z}`));
    const wetAt = new Set<string>(parts.filter((p) => p.kind === 'water').map((p) => `${p.x},${p.z}`));
    // A tank's branch: from the pipe on into its dome.
    const taps = new Map<string, number>();
    for (const { x, z, dir } of this.plant.taps()) {
      const kind = this.plant.at(x, z, 'steam')?.kind === 'thick' ? 'thick' : 'steam';
      taps.set(`${x},${z}`, (taps.get(`${x},${z}`) ?? 0) | (1 << dir));
      this.pipes[kind].arm.put(X0 + x + 0.5 + DIRS[dir][0] * 0.5, 0, Z0 + z + 0.5 + DIRS[dir][1] * 0.5, turnOf(dir));
    }
    const taken = new Set<string>();
    for (const p of parts) if (!isLine(p.kind)) for (let i = 0; i < partSize(p.kind, p.rot)[0]; i++) for (let j = 0; j < partSize(p.kind, p.rot)[1]; j++) taken.add(`${p.x + i},${p.z + j}`);
    for (const p of parts) {
      if (!isLine(p.kind)) continue;
      const [x, z] = midOf(p), k = p.kind as LineKind;
      if (k === 'belt') {
        const along = [0, 1, 2, 3].filter((r) => beltAt.has(`${p.x + DIRS[r][0]},${p.z + DIRS[r][1]}`) || this.bunkerSide(p, r));
        const straight = along.length === 2 && along.every((r) => r % 2 === along[0] % 2);
        if (straight) this.belts.put(x, 0, z, turnOf(along[0]));
        else {
          this.beltHubs.put(x, 0, z);
          for (const r of [0, 1, 2, 3]) (along.includes(r) ? this.beltArms : this.beltSides).put(x, 0, z, turnOf(r));
        }
        continue;
      }
      const g = this.pipes[k], on = pipeEnds(parts, p) | portEnds(parts, p) | (k === 'water' ? 0 : (taps.get(`${p.x},${p.z}`) ?? 0));
      const arms = [0, 1, 2, 3].filter((r) => on & (1 << r));
      for (const r of arms) g.arm.put(x, 0, z, turnOf(r));
      // (An end that leads nowhere is shut.)
      if (arms.length === 1) g.cap.put(x, 0, z, turnOf((arms[0] + 2) % 4));
      else if (!arms.length) for (const r of [0, 2]) g.cap.put(x, 0, z, turnOf(r));
      // Posts at the bends and at every third tile (not where a belt or a water pipe runs).
      const bend = arms.length !== 2 || (arms[0] + 2) % 4 !== arms[1];
      if (bend) g.hub.put(x, 0, z);
      if (k !== 'water' && (bend || (p.x + p.z) % 3 === 0) && !beltAt.has(`${p.x},${p.z}`) && !wetAt.has(`${p.x},${p.z}`) && !taken.has(`${p.x},${p.z}`)) this.posts.put(x, 0, z);
    }
    this.makeArms(beltAt);
    for (const s of this.swarms) s.done();
    this.trace();
    this.crew();
  }
  private bunkerSide(p: Placed, r: number): boolean {
    const x = p.x + DIRS[r][0], z = p.z + DIRS[r][1];
    return x >= BUNKER[0] && x <= BUNKER[2] && z >= BUNKER[1] && z <= BUNKER[3];
  }
  /** The tile of `tiles` along a part's side that is nearest to its fire door. */
  private beside(p: Placed, tiles: ReadonlySet<string>): [number, number] | null {
    const [w, d] = partSize(p.kind, p.rot), [dx, , dz] = fromPart(p, M.DOOR);
    let best: [number, number] | null = null, near = Infinity;
    for (let i = -1; i <= w; i++) for (let j = -1; j <= d; j++) {
      if ((i < 0 || i === w) === (j < 0 || j === d) || !tiles.has(`${p.x + i},${p.z + j}`)) continue;
      const far = Math.hypot(X0 + p.x + i + 0.5 - dx, Z0 + p.z + j + 0.5 - dz);
      if (far < near) [best, near] = [[p.x + i, p.z + j], far];
    }
    return best;
  }
  /** The arms from the belt into the fires: before the boiler, on the side the belt is. */
  private makeArms(beltAt: ReadonlySet<string>): void {
    const gone = new Set(this.arms.keys());
    for (const p of this.parts) {
      const by = p.kind === 'boiler' ? this.beside(p, beltAt) : null;
      if (!by) continue;
      gone.delete(p.id);
      const sign = [p.x, p.z, p.rot, ...by].join(), was = this.arms.get(p.id);
      if (was?.sign === sign) {
        was.part = p;
        continue;
      }
      was?.arm.dispose();
      const belt: V3 = [X0 + by[0] + 0.5, M.Y_BELT, Z0 + by[1] + 0.5], [mx, mz] = midOf(p);
      const feet = [-1, 1].map((s) => fromPart(p, [s * 0.8, 0, 1.2])), far = (q: V3) => Math.hypot(q[0] - belt[0], q[2] - belt[2]);
      const at = far(feet[0]) <= far(feet[1]) ? feet[0] : feet[1];
      this.arms.set(p.id, { arm: new FeedArm(this.root, at, belt, fromPart(p, [M.DOOR[0], M.DOOR[1], M.DOOR[2] + 0.3]), [mx, 0, mz]), sign, part: p });
    }
    for (const id of gone) {
      this.arms.get(id)?.arm.dispose();
      this.arms.delete(id);
    }
  }

  private make(p: Part, still: boolean): Shown {
    const o = model(M.partGeoms(p.kind, p.kind === 'boiler' ? p.id : p.x + p.z), this.root);
    const [x, z] = midOf(p);
    o.position.set(x, 0, z);
    o.rotation.y = turnOf(p.rot);
    const s: Shown = { part: p, o, age: still ? 9 : 0, spin: [], rods: [] };
    const add = (g: Geoms, at: V3, cast = true) => {
      const q = model(g, o, cast);
      q.position.set(...at);
      return q;
    };
    if (p.kind === 'sofa') s.cat = add(cat(), CAT_AT);
    else if (p.kind === 'boiler') s.fire = add(M.fire(), M.DOOR, false);
    else if (p.kind === 'engine') {
      s.spin.push(add(M.flywheel(), M.WHEEL), ...M.PISTONS.map((x2) => add(M.crank(), [x2, M.Y_SHAFT, 0])));
      s.rods.push(...M.PISTONS.map((x2) => add(M.rod(), [x2, M.Y_SHAFT, 0])));
    } else if (p.kind === 'turbine') s.spin.push(add(M.rotor(), [0, M.Y_SHAFT, 0]));
    else if (p.kind === 'generator') s.spin.push(add(M.coupling(), [0, M.Y_SHAFT, 0]));
    else if (p.kind === 'tank') {
      const g = M.tankGlass();
      s.glass = add(g.frame, [0, 0, 0]);
      s.glass.rotation.y = -o.rotation.y;
      for (const m of s.glass.children) m.position.set(M.TANK_GLASS.x, 0, M.TANK_GLASS.z);
      s.level = model(g.level, s.glass, false);
      s.level.position.set(M.TANK_GLASS.x, M.TANK_GLASS.y, M.TANK_GLASS.z);
    }
    if (p.kind !== 'sofa' && p.kind !== 'plant') {
      s.lamp = new THREE.Mesh(LAMP_G, new THREE.MeshBasicMaterial({ toneMapped: false }));
      s.lamp.position.set(...LAMP[p.kind as keyof typeof LAMP]);
      o.add(s.lamp);
    }
    return s;
  }

  /** The way of the beads: out of the machine, along the pipe, into the next one. */
  private trace(): void {
    this.runs.length = 0;
    const by = new Map(this.parts.map((p) => [p.id, p])), seen = new Map<string, Run>();
    for (const f of this.plant.flows()) {
      const a = by.get(f.from), b = by.get(f.to);
      if (!a || !b || !f.path.length) continue;
      const y = f.kind === 'steam' ? M.Y_STEAM : M.Y_WATER, tile = ([x, z]: [number, number]): V3 => [X0 + x + 0.5, y, Z0 + z + 0.5];
      const pts: V3[] = [];
      if (f.kind === 'steam') pts.push(fromPart(a, [0.25, y, 0]));
      else pts.push(fromPart(a, [a.kind === 'turbine' ? 0 : -0.5, y, 1.2]));
      pts.push(...f.path.map(tile));
      pts.push(fromPart(b, f.kind === 'water' ? [-0.95, y, 0] : [b.kind === 'turbine' ? -0.8 : -0.4, y, 0]));
      const thick = f.kind === 'steam' && f.path.some(([x, z]) => this.plant.at(x, z, 'steam')?.kind === 'thick'), who = f.kind === 'steam' ? f.from : f.to;
      for (let i = 1; i < pts.length; i++) {
        // (Where ways share a pipe it is one stream, not one over the other.)
        const p = pts[i - 1], q = pts[i], id = [p, q].map((c) => `${c[0].toFixed(1)},${c[2].toFixed(1)}`).sort((m, n) => (m < n ? -1 : 1)).join(f.kind), was = seen.get(id);
        if (was) {
          was.of.push(who);
          continue;
        }
        const run: Run = { kind: f.kind, a: p, b: q, turn: Math.atan2(p[2] - q[2], q[0] - p[0]), lift: f.kind === 'water' ? 0.082 : thick ? 0.172 : 0.102, of: [who] };
        seen.set(id, run);
        this.runs.push(run);
      }
    }
  }

  /** As many stokers as hired (nine are shown at most). */
  private crew(): void {
    const n = Math.min(9, this.plant.stokers);
    while (this.men.length > n) this.root.remove((this.men.pop() as Stoker).who.o);
    while (this.men.length < n) {
      const i = this.men.length, who = new Worker(this.root, X0 + BUNKER[2] + 1.7, Z0 + 1 + i * 0.5, 0, i);
      const spade = model(M.spade(), who.o), coal = model(M.lump(), who.o);
      spade.position.set(0.05, 0.62, -0.1);
      coal.position.set(0.88, 0.24, 0);
      this.men.push({ who, spade, coal, u: rnd(i + 3) });
    }
  }

  /** The town on the wall: which windows there are. */
  private board(): void {
    let n = 0;
    P.HOUSES.forEach((h, j) => {
      for (let r = 0; r < Math.floor((h - 0.1) / 0.17); r++)
        for (const s of [-1, 1]) this.windows.setMatrixAt(n++, m4.makeScale(0.085, 0.09, 0.01).setPosition(P.BOARD[0] + P.houseX(j) + s * 0.07, P.BOARD[1] - 0.57 + r * 0.17, P.BOARD[2] + 0.066));
    });
    this.windows.count = n;
  }

  // ---------------------------------------------------------------- every frame

  /** `dt`: real seconds, `speed`: the game's (0 = paused), `open` 0–1: how far the roof is off. */
  frame(dt: number, speed: number, open: number, w: PlantWatch): void {
    const d = Math.min(dt, 0.1) * speed;
    this.t += d;
    this.sync();
    if (this.men.length !== Math.min(9, this.plant.stokers)) this.crew();
    this.puffs.begin();
    this.beads.begin();
    this.lumps.clear();
    // (Heavy: they take their time to start and to stop.)
    const run = w.report.cap > 0 ? clamp(w.report.mw / w.report.cap) : 0;
    this.spinning += ((run > 0.02 ? 0.45 + run * 0.55 : 0) - this.spinning) * (1 - Math.exp(-d / 1.6));
    this.turn += d * this.spinning * 6;
    for (const s of this.shown.values()) this.moveMachine(s, dt, w);
    this.stoke(d);
    this.coal(d, w.coal);
    this.feed(d, w.coal);
    this.beadsAlong(d);
    this.smoke(run, w.report);
    this.gauge(w.report, dt);
    openHall(this.roofs, [this.front, this.right], open, P.H);
    this.lumps.done();
    this.puffs.done();
    this.beads.done();
  }

  private moveMachine(s: Shown, dt: number, w: PlantWatch): void {
    const { part, o } = s;
    // New: it drops into place.
    s.age += dt / 0.35;
    o.scale.setScalar(landing(s.age));
    if (s.cat) s.cat.scale.set(1, 1 + Math.sin(performance.now() / 550) * 0.05, 1);
    if (!s.lamp) return;
    const u = this.plant.unit(part), works = u.state === 'work' && (part.kind === 'tank' || u.run > 0);
    s.lamp.material.color.set(u.state === 'broken' ? SIGNAL.blocked : works ? SIGNAL.work : SIGNAL.wait);
    const on = u.state === 'broken' || (isDriving(part.kind) && w.report.step < 4) ? 0 : 1;
    for (const q of s.spin) q.rotation.x = this.turn * on * (part.kind === 'engine' ? 0.55 : 1.4);
    s.rods.forEach((r, i) => {
      // The crank's pin goes round, the rod's foot with it, leaning.
      const a = this.turn * on * 0.55 + (i ? Math.PI * 0.6 : 0), pin = 0.15;
      const y = Math.cos(a) * pin, z = Math.sin(a) * pin;
      r.position.set(M.PISTONS[i], M.Y_SHAFT + y, z);
      r.rotation.x = Math.atan2(-z, 0.52);
      if (s.spin[i + 1]) s.spin[i + 1].rotation.x = a;
    });
    if (s.fire) {
      s.fire.visible = u.run > 0;
      const f = 0.9 + Math.sin(this.t * 11 + part.id) * 0.05 + Math.sin(this.t * 17.3) * 0.04;
      s.fire.scale.set(1, (0.7 + u.run * 0.3) * f, 1);
      for (let i = 0; i < 5 && u.run > 0; i++) {
        const q = mod(this.t * 1.1 + i / 5 + part.id * 0.3, 1);
        const at = fromPart(part, [M.DOOR[0] + (rnd(i + part.id) - 0.5) * 0.4, 0, M.DOOR[2] + 0.05 + q * 0.4]);
        this.beads.put(at[0], M.DOOR[1] - 0.1 + q * 0.7 - q * q * 0.35, at[2], 0.02 * (1 - q), '#ffb347');
      }
      // The valve blows when nobody takes the steam.
      if (w.report.valve && u.run > 0) for (let i = 0; i < 9; i++) {
        const q = mod(this.t * 1.5 + i / 9, 1), at = fromPart(part, [M.VALVE[0] + q * 0.5, M.VALVE[1] + 0.1 + q * 0.9, M.VALVE[2]]);
        this.puffs.put(...at, 0.04 + q * 0.15, '#fffaf0');
      }
    }
    if (s.level) s.level.scale.y = Math.max(0.001, (w.report.tank ?? 0) * M.TANK_GLASS.h);
  }

  private stoke(d: number): void {
    const { plant } = this;
    // (Those the belt feeds need nobody.)
    const beltAt = new Set(plant.parts.filter((p) => p.kind === 'belt').map((p) => `${p.x},${p.z}`));
    const fires = [...this.shown.values()].filter((s) => s.part.kind === 'boiler' && plant.unit(s.part).state !== 'broken' && !this.beside(s.part, beltAt)).map((s) => s.part);
    const bx = X0 + BUNKER[2] + 1.45, bz = Z0 + BUNKER[3] - 0.2;
    this.men.forEach((m, i) => {
      const b = fires[i % Math.max(1, fires.length)];
      const busy = !!b && plant.unit(b).run > 0;
      m.spade.visible = !!b;
      if (!b || !busy) {
        // Nothing to do: leaning on the spade in front of the coal.
        m.who.o.position.set(X0 + 0.55 + (i % 5) * 0.55, T, Z0 + BUNKER[3] + 1.45 + Math.floor(i / 5) * 0.6);
        m.who.a = -0.4 + i;
        m.coal.visible = false;
        m.who.pose(performance.now() / 1000, 'idle', i);
        return;
      }
      const [ex, , ez] = fromPart(b, [M.DOOR_STAND[0] + (Math.floor(i / fires.length) % 3) * 0.55 - 0.45, 0, M.DOOR_STAND[1] + 0.25 + (Math.floor(i / fires.length) % 2) * 0.2]);
      const sx = bx + (i % 2) * 0.35, sz = bz - (i % 4) * 0.5, way = Math.hypot(ex - sx, ez - sz);
      m.u = mod(m.u + (d * plant.unit(b).run) / (2.4 + way * 1.1), 1);
      const { u } = m;
      const go = u < 0.14 ? 0 : u < 0.48 ? ease((u - 0.14) / 0.34) : u < 0.64 ? 1 : 1 - ease((u - 0.64) / 0.36);
      // Round the corner of the boiler's front, not through it.
      const cornerX = sx, cornerZ = ez;
      const k = Math.abs(ez - sz) / Math.max(0.01, Math.abs(ez - sz) + Math.abs(ex - sx));
      const p: [number, number] = go < k ? [cornerX, mix(sz, cornerZ, go / Math.max(0.001, k))] : [mix(cornerX, ex, (go - k) / Math.max(0.001, 1 - k)), ez];
      m.who.o.position.set(p[0], T, p[1]);
      const out = u < 0.48, dig = u < 0.14, throws = u >= 0.48 && u < 0.64;
      const [fx, , fz] = fromPart(b, [M.DOOR[0], 0, 0]);
      const face = dig ? Math.PI : throws ? Math.atan2(-(fz - p[1]), fx - p[0]) : go < k ? (out === ez > sz ? -Math.PI / 2 : Math.PI / 2) : (ex > sx) === out ? 0 : Math.PI;
      m.who.a += Math.atan2(Math.sin(face - m.who.a), Math.cos(face - m.who.a)) * Math.min(1, d * 9);
      m.who.pose(this.t, dig || throws ? 'work' : 'carry', i);
      m.coal.visible = u > 0.08 && u < 0.56;
      m.spade.rotation.z = dig ? -0.35 + Math.sin((u / 0.14) * Math.PI) * 0.4 : throws ? Math.sin(((u - 0.48) / 0.16) * Math.PI) * 0.35 : 0;
    });
  }

  /** The arms at work, and the coal on its way out of a scoop into the fire. */
  private feed(d: number, coal: number): void {
    for (const { arm, part } of this.arms.values()) {
      const u = this.plant.unit(part), q = arm.frame(d, coal < 1 || u.state === 'broken' ? 0 : u.run);
      if (q === null) continue;
      for (let i = 0; i < 3; i++) {
        const e = clamp(q * 1.35 - i * 0.12), side = (i - 1) * 0.08, [x, , z] = fromPart(part, [M.DOOR[0] + side, 0, M.DOOR[2] + 0.22 - e * 0.36]);
        if (e > 0 && e < 1) this.lumps.put(x, M.DOOR[1] + 0.16 - e * e * 0.2, z, i * 2 + e * 3, 0.9);
      }
    }
  }

  private coal(d: number, coal: number): void {
    const n = coal < 1 ? 0 : clamp(Math.ceil(coal / 30), 1, 10);
    // (The yard outside empties too.)
    this.pile.visible = n > 0;
    this.pile.scale.y = 0.4 + 0.6 * Math.min(1, coal / 200);
    if (n !== this.heapWas) {
      this.heapWas = n;
      this.heap.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
      this.heap.clear();
      if (n) model(HEAP(n), this.heap);
    }
    // On the belts.
    const belts = this.plant.belts();
    if (!belts.length || coal < 1) return;
    let run = 0;
    for (const s of this.shown.values()) if (s.part.kind === 'boiler') run = Math.max(run, this.plant.unit(s.part).run);
    this.beltT += d * (run > 0 ? 0.5 + run * 0.5 : 0);
    for (const { tile, from, to } of belts) {
      const x = X0 + tile[0] + 0.5, z = Z0 + tile[1] + 0.5;
      for (let i = 0; i < 3; i++) {
        const u = mod(this.beltT + i / 3, 1), r = u < 0.5 ? from : to, e = u - 0.5, side = (rnd(i * 7 + tile[0] * 3 + tile[1]) - 0.5) * 0.22;
        this.lumps.put(x + DIRS[r][0] * e + DIRS[(r + 1) % 4][0] * side, M.Y_BELT + 0.07, z + DIRS[r][1] * e + DIRS[(r + 1) % 4][1] * side, i * 2 + tile[0], 0.85 + rnd(i + tile[1]) * 0.4);
      }
    }
  }
  private beltT = 0;

  /** Streaks run along the pipes that work, one a tile, in step: orange steam, pale water. */
  private beadsAlong(d: number): void {
    const runOf = (id: number) => {
      const s = this.shown.get(id);
      return s ? this.plant.unit(s.part).run : 0;
    };
    const on = this.runs.filter((r) => r.of.some((id) => runOf(id) > 0));
    for (const kind of ['steam', 'water'] as const) {
      const all = on.filter((r) => r.kind === kind), steam = kind === 'steam';
      if (!all.length) continue;
      this.flowT[kind] = mod(this.flowT[kind] + d * (steam ? 1.9 : 1.1) * (0.4 + Math.max(...all.map((r) => runOf(r.of[0]))) * 0.6), 1);
      const u = this.flowT[kind];
      for (const { a, b, turn, lift } of all) this.beads.dash(mix(a[0], b[0], u), a[1] + lift, mix(a[2], b[2], u), turn, steam ? 0.17 : 0.15, steam ? 0.045 : 0.03, steam ? '#ffd9a0' : '#c4ecfb');
    }
  }
  private readonly flowT = { steam: 0, water: 0 };

  private smoke(run: number, r: PlantReport): void {
    const { t } = this;
    if (r.coal > 0.5) for (let i = 0; i < 11; i++) {
      const q = mod(t * 0.13 + i / 11, 1);
      this.puffs.put(P.CHIMNEY[0] + q * 2.6 + Math.sin(i * 5 + t * 0.4) * 0.15 * q, P.CHIMNEY_H + 0.25 + q * 2.6, P.CHIMNEY[2] - q * 0.7, (0.2 + q * 0.5) * Math.min(1, (1 - q) * 4) * (0.6 + run * 0.4), i % 3 ? '#f1e8dd' : '#dcd2c7');
    }
    this.tower.visible = this.plant.tower;
    if (this.plant.tower) {
      if (run > 0.03) for (let i = 0; i < 12; i++) {
        const q = mod(t * 0.1 + i / 12, 1);
        this.puffs.put(P.TOWER[0] + Math.sin(i * 2.4) * 0.5 + q * 0.9, P.TOWER[1] + 4.75 + q * 2, P.TOWER[2] + Math.cos(i * 1.7) * 0.4, (0.42 + q * 0.4) * Math.min(1, (1 - q) * 3.5) * (0.6 + run * 0.4), '#fffdf8');
      }
      this.ducks.forEach((o, i) => {
        const a = performance.now() / 14000 + (i < 3 ? i * 0.28 : 2.9), [x, y, z] = P.pondAt(a, i < 3 ? 0.62 - i * 0.04 : 0.45);
        o.position.set(x, y + Math.sin(performance.now() / 700 + i) * 0.012, z);
        o.rotation.y = -a - Math.PI / 2;
      });
    }
    this.puffs.dust(70, X0, Z0, HALL_W, HALL_D);
  }

  private gauge(r: PlantReport, dt: number): void {
    const a = P.dialAt(clamp(r.pressure + Math.sin(performance.now() / 180) * 0.004 * (r.pressure > 0.05 ? 1 : 0)));
    this.hand.rotation.z += (a - this.hand.rotation.z) * Math.min(1, dt * 5);
    // The town's windows: as many lit as get power.
    const share = r.need > 0 ? clamp(r.mw / r.need) : 0, n = this.windows.count, on = share > 0.985 ? n : Math.floor(share * n);
    if (on === this.lit) return;
    this.lit = on;
    const order = Array.from({ length: n }, (_, i) => i).sort((p, q) => rnd(p * 3.7) - rnd(q * 3.7));
    order.forEach((i, k) => this.windows.setColorAt(i, col.set(k < on ? (i % 3 ? '#ffd36b' : '#ffe6a3') : '#243342')));
    if (this.windows.instanceColor) this.windows.instanceColor.needsUpdate = true;
  }
}

const isDriving = (k: PartKind) => k === 'engine' || k === 'turbine' || k === 'generator';
const arrow = (color: string) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false });
const STEAM_ARROW = arrow('#ff9a4a');
const WATER_ARROW = arrow('#5cc4ff');
const LAMP = {
  boiler: [0.72, 2.15, 0.35] as V3,
  engine: [-0.33, 2.02, 0.2] as V3,
  turbine: [1.36, 1.05, 0.05] as V3,
  generator: [0.28, 1.95, 0] as V3,
  tank: [0, 2.78, 0] as V3,
};
/** The coal in the bunker (n: 1–10). */
const HEAP = (n: number): Geoms =>
  P.kitOf((k) => {
    const u = n / 10, cx = X0 + 1.35, cz = Z0 + 1.35;
    P.heap(k, cx, T, cz, 0.62 + u * 0.72, Math.round(30 + u * 110), 5);
    if (n > 4) P.heap(k, X0 + 0.85, T, Z0 + 0.85, 0.5 + u * 0.35, 40, 8);
  });

/** Tile under a point of the floor (world x, z), or null. */
export function tileAt(x: number, z: number): [number, number] | null {
  const i = Math.floor(x - X0), j = Math.floor(z - Z0);
  return i >= 0 && j >= 0 && i < HALL_W && j < HALL_D ? [i, j] : null;
}
const HIGH: Partial<Record<PartKind, number>> = { boiler: 2.1, engine: 1.9, turbine: 1.6, generator: 1.6, tank: 2.4, sofa: 0.8, plant: 0.8 };
/** What a ray meets first: a machine's body or a pipe where it runs, not only the floor under it (or null). */
export function partOn(ray: THREE.Ray, parts: readonly Part[]): Part | null {
  let best: Part | null = null, near = Infinity;
  for (const p of parts) {
    const [w, d] = partSize(p.kind, p.rot), [x, z] = midOf(p), hit = new THREE.Vector3();
    const line = isLine(p.kind), y0 = p.kind === 'steam' || p.kind === 'thick' ? M.Y_STEAM - 0.2 : T, y1 = line ? (y0 > 1 ? M.Y_STEAM + 0.2 : p.kind === 'belt' ? 0.85 : 0.36) : (HIGH[p.kind] ?? 1);
    const e = line ? 0.2 : 0.08;
    const box = new THREE.Box3(new THREE.Vector3(x - w / 2 + e, y0, z - d / 2 + e), new THREE.Vector3(x + w / 2 - e, y1, z + d / 2 - e));
    if (!ray.intersectBox(box, hit)) continue;
    const at = hit.distanceTo(ray.origin);
    if (at < near) [near, best] = [at, p];
  }
  return best;
}
/** World point over a place of the grid (tiles, may be fractional). */
export const worldAt = (x: number, z: number, y: number): THREE.Vector3 => new THREE.Vector3(X0 + x, y, Z0 + z);
export const COAL_AT = worldAt(1.4, 1.4, 1.75);
export const TOWN_AT = new THREE.Vector3(P.BOARD[0], P.BOARD[1] + 0.95, P.BOARD[2]);
export const labelOver = (p: Part): THREE.Vector3 => {
  const [x, z] = midOf(p);
  return new THREE.Vector3(x, isLine(p.kind) ? (PARTS[p.kind].layer === 'steam' ? M.Y_STEAM + 0.25 : 0.9) : (HIGH[p.kind] ?? 1) + 0.35, z);
};
