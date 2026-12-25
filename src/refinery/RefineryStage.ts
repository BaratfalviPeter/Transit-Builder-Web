/**
 * RefineryStage — the 3D scene of a refinery's inside, plain three.js: it is
 * given the running refinery (sim/refinery.ts) and draws it every frame. It never
 * changes anything there.
 *
 * Pipes, the beads that show which way they flow, vapour and smoke are instanced;
 * the machines are single models (what moves in them apart).
 */

import * as THREE from 'three';
import { CUTS, HALL_D, HALL_W, cutOf, isPipe, openings, partSize, partTiles, pipeEnds, portEnds, portsOf, type Cut, type Opening, type Part, type PartKind, type Placed, type RefinerySim, type Stuff } from '../sim/refinery';
import { Kit, rnd, type Geoms, type Slot, type V3 } from '../render/modelKit';
import { ARROW_G, BOX, GHOST, LAMP_G, MAT, SIGNAL, Swarm, TILE, Worker, clamp, ease, mix, mod, model, turnOf } from '../factory/FactoryStage';
import { SUN, kit } from '../factory/hall';
import { CAT_AT, cat } from '../factory/pieces';
import * as P from './hall';
import * as M from './models';

const { T, X0, X1, Z0, Z1 } = P;
const { Y, PAINT } = M;
const TILES = HALL_W * HALL_D;
const PUFFS = 500, BEADS = 700;
const m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color();

const midOf = (p: Placed): [number, number] => {
  const [w, d] = partSize(p.kind, p.rot);
  return [X0 + p.x + w / 2, Z0 + p.z + d / 2];
};
/** A point of a machine's own frame, in the hall. */
const fromPart = (p: Placed, [x, y, z]: V3): V3 => {
  const [mx, mz] = midOf(p), a = turnOf(p.rot), c = Math.cos(a), s = Math.sin(a);
  return [mx + c * x + s * z, y, mz - s * x + c * z];
};

/** A machine or piece of furniture as it stands in the hall. */
interface Shown {
  part: Part;
  /** What it was built from (see `sign`). */
  sign: string;
  o: THREE.Group;
  age: number;
  fire?: THREE.Object3D;
  paddles?: THREE.Object3D;
  ripples?: THREE.Object3D;
  glow?: THREE.Object3D;
  liquid?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  cat?: THREE.Object3D;
  man?: Worker;
  lamp?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  gas?: THREE.Object3D;
}

const GLASS = new THREE.MeshStandardMaterial({ color: '#dff3ee', transparent: true, opacity: 0.2, roughness: 0.1, depthWrite: false });
const PANE = new THREE.CylinderGeometry(M.TANK.r - 0.01, M.TANK.r - 0.01, M.TANK.h, 24, 1, true, M.AZ - 0.45, 0.9);
const BLEND = new THREE.CylinderGeometry(M.VAT.r - 0.05, M.VAT.r - 0.05, 0.95, 28).translate(0, 0.475, 0);
const VAT_GLASS = new THREE.CylinderGeometry(M.VAT.r, M.VAT.r, M.VAT.h, 28, 1, true);
const HOLO = new THREE.MeshStandardMaterial({ color: '#8fc7ff', emissive: '#4f9dff', emissiveIntensity: 0.5, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
const TAP_MARK = new THREE.MeshBasicMaterial({ color: '#fff2b0', transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
const arrows = new Map<Stuff, THREE.Material>();
const arrowOf = (s: Stuff): THREE.Material => {
  let m = arrows.get(s);
  // (The oil's black would not be seen.)
  if (!m) arrows.set(s, (m = new THREE.MeshBasicMaterial({ color: s === 'crude' ? '#6c7fa8' : PAINT[s], transparent: true, opacity: 0.96, depthTest: false, depthWrite: false })));
  return m;
};

export class RefineryStage {
  readonly root = new THREE.Group();
  private readonly roofs: THREE.Object3D[] = [];
  private readonly front: THREE.Object3D;
  private readonly right: THREE.Object3D;
  private readonly lorry: THREE.Object3D;
  private readonly flame: THREE.Object3D;
  private readonly flareLight: THREE.PointLight | null = null;
  private readonly hubs: Swarm;
  private readonly arms: Swarm;
  private readonly bands: Swarm;
  private readonly caps: Swarm;
  private readonly posts: Swarm;
  private readonly beads: THREE.InstancedMesh;
  private bn = 0;
  private readonly puffs: THREE.InstancedMesh;
  private pn = 0;
  private readonly shown = new Map<number, Shown>();
  private readonly crude: THREE.Mesh;
  private readonly driver: Worker;
  private readonly grid: THREE.LineSegments;
  private readonly ghost = new THREE.Group();
  private readonly pick = new THREE.Group();
  private readonly wanted = new THREE.Group();
  private readonly plan = new THREE.Group();
  private readonly sun: THREE.DirectionalLight;
  private parts: readonly Part[] = [];
  private t = 0;
  private burn = 0;

  /** `light`: for weak machines — smaller shadows, no light from the lamps. */
  constructor(private readonly plant: RefinerySim, light = false) {
    const g = P.refineryHall(), { root } = this;
    model(g.still, root);
    model(g.lamps, root, false);
    for (let i = 0; i < P.ROOFS; i++) {
      const o = model(g.roof, root);
      o.position.set(X0 + (i * HALL_W) / P.ROOFS, P.H + 0.14, 0);
      this.roofs.push(o);
    }
    this.front = model(g.front, root);
    this.right = model(g.right, root);
    this.lorry = model(g.lorry, root);
    this.flame = model(P.flame(), root, false);
    this.flame.position.set(P.FLARE[0], P.FLARE[1] + 0.12, P.FLARE[2]);
    this.hubs = new Swarm(M.PIPE().hub, TILES * 3, root);
    this.arms = new Swarm(M.PIPE().arm, TILES * 6, root);
    this.bands = new Swarm(M.band(), TILES * 3, root);
    this.caps = new Swarm(M.cap(), TILES, root);
    this.posts = new Swarm(M.post(), TILES * 2, root);
    this.beads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ toneMapped: false }), BEADS);
    this.puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), PUFFS);
    for (const m of [this.beads, this.puffs]) {
      m.setColorAt(0, col.set('#fff'));
      m.frustumCulled = false;
    }
    const { DEPOT } = P;
    this.crude = new THREE.Mesh(new THREE.CylinderGeometry(DEPOT.r - 0.1, DEPOT.r - 0.1, 1, 26).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: PAINT.crude, roughness: 0.25 }));
    this.crude.position.set(DEPOT.x, 0.12, DEPOT.z);
    root.add(this.beads, this.puffs, this.crude, this.ghost, this.pick, this.wanted, this.plan);
    this.driver = new Worker(root, P.LORRY[0] - 2.9, P.LORRY[2] + 1.5, 0.4, 0);

    root.add(new THREE.HemisphereLight('#fff1dc', '#a98a62', 1.65));
    this.sun = new THREE.DirectionalLight('#ffd09a', 4.1);
    this.sun.position.copy(SUN).multiplyScalar(32);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(light ? 1024 : 2048);
    Object.assign(this.sun.shadow.camera, { left: -19, right: 19, top: 16, bottom: -15, near: 1, far: 78 });
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.03;
    const fill = new THREE.DirectionalLight('#ffe0c4', 1.05);
    fill.position.set(9, 9, 12);
    root.add(this.sun, fill);
    if (!light) {
      for (const [x, y, z] of P.LAMPS) {
        const l = new THREE.PointLight('#ffb765', 7, 8, 1.7);
        l.position.set(x, y - 0.25, z + 0.3);
        root.add(l);
      }
      this.flareLight = new THREE.PointLight('#ff8a3a', 0, 14, 1.6);
      this.flareLight.position.set(P.FLARE[0], P.FLARE[1] + 0.9, P.FLARE[2] + 0.8);
      root.add(this.flareLight);
    }

    const line: number[] = [], y = T + 0.012;
    for (let x = 0; x <= HALL_W; x++) line.push(X0 + x, y, Z0, X0 + x, y, Z1);
    for (let z = 0; z <= HALL_D; z++) line.push(X0, y, Z0 + z, X1, y, Z0 + z);
    this.grid = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(line, 3)), new THREE.LineBasicMaterial({ color: '#6b5a48', transparent: true, opacity: 0.3 }));
    this.grid.visible = false;
    root.add(this.grid);
  }

  private get swarms(): Swarm[] {
    return [this.hubs, this.arms, this.bands, this.caps, this.posts];
  }

  dispose(): void {
    for (const s of this.swarms) s.dispose();
    this.beads.dispose();
    this.puffs.dispose();
    this.sun.shadow.map?.dispose();
    for (const s of this.shown.values()) this.drop(s);
  }
  private drop(s: Shown): void {
    this.root.remove(s.o);
    if (s.man) this.root.remove(s.man.o);
    s.lamp?.material.dispose();
    s.liquid?.material.dispose();
    s.gas?.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
  }

  // ---------------------------------------------------------------- building

  showGrid(on: boolean): void {
    this.grid.visible = on;
  }
  private tiles(ps: readonly Placed[], mat: THREE.Material, into: THREE.Group): void {
    for (const p of ps) {
      const [w, d] = partSize(p.kind, p.rot), [x, z] = midOf(p);
      const m = new THREE.Mesh(BOX, mat);
      m.scale.set(w - 0.06, 0.02, d - 0.06);
      m.position.set(x, T + 0.03, z);
      into.add(m);
    }
  }
  /** Parts about to be built (null: none); `ok` false: they can't be. */
  setGhost(ps: readonly Placed[] | null, ok = true): void {
    this.ghost.clear();
    if (!ps) return;
    this.tiles(ps, ok ? TILE.ok : TILE.bad, this.ghost);
    const ghost = (g: Geoms, x: number, y: number, z: number, a: number) => {
      const o = new THREE.Group();
      for (const s of Object.keys(g) as Slot[]) o.add(new THREE.Mesh(g[s], s === 'glow' ? MAT.glow : ok ? GHOST.ok : GHOST.bad));
      o.position.set(x, y, z);
      o.rotation.y = a;
      this.ghost.add(o);
    };
    for (const p of ps) {
      const [x, z] = midOf(p);
      if (isPipe(p.kind)) {
        ghost(M.PIPE().hub, x, Y[p.kind], z, 0);
        const on = (p.ends ?? 0) | portEnds(this.plant.parts, p);
        for (let r = 0; r < 4; r++) if (on & (1 << r)) ghost(M.PIPE().arm, x, Y[p.kind], z, turnOf(r));
        continue;
      }
      ghost(M.partGeoms(p), x, 0.02, z, turnOf(p.rot));
      const s = M.standing(p);
      if (s) ghost(s, x, 0.02, z, 0);
    }
    if (ps.length === 1 && !isPipe(ps[0].kind)) this.marks(ps[0], this.ghost);
  }
  private arrow(at: readonly [number, number], y: number, dir: number, out: boolean, stuff: Stuff, size: number, into: THREE.Group): void {
    const a = new THREE.Mesh(ARROW_G, arrowOf(stuff));
    a.position.set(X0 + at[0] + 0.5, y, Z0 + at[1] + 0.5);
    a.rotation.y = turnOf(dir) + (out ? 0 : Math.PI);
    a.scale.setScalar(size);
    a.renderOrder = 5;
    into.add(a);
  }
  /** Where a machine wants its pipes: arrows on the floor, in the stuff's colour (out: away from it, in: towards it). */
  private marks(p: Placed, into: THREE.Group): void {
    for (const q of portsOf(p.kind === 'tower' ? { ...p, taps: CUTS } : p)) this.arrow(q.at, T + 0.07, q.dir, q.out, p.kind === 'tank' ? (this.plant.tank((p as Part).id)?.stuff ?? 'petrol') : q.takes[0], 1.35, into);
  }
  /** Part picked out on the floor (selected / about to be pulled down). */
  setPick(p: Part | null, bad = false): void {
    this.pick.clear();
    if (!p) return;
    this.tiles([p], bad ? TILE.bad : TILE.pick, this.pick);
    if (!bad && !isPipe(p.kind)) this.marks(p, this.pick);
  }
  /** With a pipe in hand: arrows, as high as that pipe would run, at every end that has none yet (`only`: of this stuff). */
  setWanted(on: boolean, only: Stuff | null = null): void {
    this.wanted.clear();
    if (on) for (const o of openings(this.plant.parts)) if (!only || only === o.stuff) this.arrow(o.at, Y[o.stuff], o.dir, o.out, o.stuff, 1.9, this.wanted);
  }
  /** On the tower: the next floor, or the floors a tap for `tap` would let out (null: neither). */
  setPlan(what: 'floor' | Cut | null, ok = true): void {
    this.plan.clear();
    const t = this.plant.tower;
    if (!t || !what) return;
    const [x, z] = midOf(t), n = t.floors ?? 1, ring = (i: number, m: THREE.Material) => {
      const o = new THREE.Mesh(M.nextFloor(), m);
      o.position.set(x, M.BASE + (i + 0.5) * M.FH, z);
      o.renderOrder = 4;
      this.plan.add(o);
    };
    if (what === 'floor') ring(n, ok ? HOLO : GHOST.bad);
    else for (let i = 0; i < n; i++) if (cutOf(i, n) === what) ring(i, TAP_MARK);
  }

  // ---------------------------------------------------------------- layout → models

  private sync(): void {
    const { parts } = this.plant;
    if (parts === this.parts) return;
    const first = !this.parts.length && !this.shown.size;
    this.parts = parts;
    const ids = new Map(parts.map((p) => [p.id, p]));
    for (const [id, s] of this.shown) {
      const p = ids.get(id);
      if (p && this.sign(p) === s.sign) {
        s.part = p;
        continue;
      }
      this.drop(s);
      this.shown.delete(id);
      // (One that only changed doesn't drop into place anew.)
      if (p) this.shown.set(id, this.make(p, true));
    }
    const taken = new Set<string>();
    for (const p of parts) if (!isPipe(p.kind)) for (const t of partTiles(p)) taken.add(t.join());
    for (const p of parts) if (!isPipe(p.kind) && !this.shown.has(p.id)) this.shown.set(p.id, this.make(p, first));
    for (const s of this.shown.values()) this.staff(s, taken);

    for (const s of this.swarms) s.clear();
    const under = new Map<string, number>();
    for (const p of parts) if (isPipe(p.kind)) under.set(`${p.x},${p.z}`, Math.min(Y[p.kind], under.get(`${p.x},${p.z}`) ?? Infinity));
    for (const p of parts) {
      if (!isPipe(p.kind)) continue;
      const [x, z] = midOf(p), y = Y[p.kind], c = PAINT[p.kind], on = pipeEnds(parts, p) | portEnds(parts, p);
      const arms = [0, 1, 2, 3].filter((r) => on & (1 << r));
      for (const r of arms) {
        this.arms.put(x, y, z, turnOf(r), 1, c);
        if (r < 2) this.bands.put(x, y, z, turnOf(r));
      }
      // (An end that leads nowhere is shut.)
      if (arms.length === 1) this.caps.put(x, y, z, turnOf((arms[0] + 2) % 4));
      else if (!arms.length) for (const r of [0, 2]) this.caps.put(x, y, z, turnOf(r));
      const bend = arms.length !== 2 || (arms[0] + 2) % 4 !== arms[1];
      if (bend) this.hubs.put(x, y, z, 0, 1, c);
      // A post at the bends and at every third tile, where no lower pipe is in its way.
      if ((bend || (p.x + p.z) % 3 === 0) && under.get(`${p.x},${p.z}`) === y) this.posts.put(x, T, z, 0, 1, undefined, y - T);
    }
    for (const s of this.swarms) s.done();
  }

  /** The pipes joined to a tank: at its back, at its front. */
  private tankPipes(p: Part): Array<Stuff | null> {
    return portsOf(p).map((t) => (this.parts.find((q) => isPipe(q.kind) && q.x === t.at[0] && q.z === t.at[1] && portEnds(this.parts, q) & (1 << ((t.dir + 2) % 4)))?.kind as Stuff | undefined) ?? null);
  }
  /** All that its model depends on. */
  private sign(p: Part): string {
    return [p.x, p.z, p.rot, p.floors, p.taps, p.kind === 'tank' ? this.tankPipes(p) : ''].join();
  }

  private make(p: Part, still: boolean): Shown {
    const o = new THREE.Group(), [x, z] = midOf(p), own = model(M.partGeoms(p, p.x + p.z), o);
    this.root.add(o);
    o.position.set(x, 0, z);
    own.rotation.y = turnOf(p.rot);
    const s: Shown = { part: p, sign: this.sign(p), o, age: still ? 9 : 0 };
    const up = M.standing(p);
    if (up) model(up, o);
    const add = (g: Geoms, at: V3, parent: THREE.Object3D, cast = true) => {
      const q = model(g, parent, cast);
      q.position.set(...at);
      return q;
    };
    const vat = (g: THREE.BufferGeometry, y: number, opacity = 1) => {
      s.liquid = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ roughness: 0.25, emissiveIntensity: 0.3, transparent: opacity < 1, opacity }));
      s.liquid.position.y = y;
      o.add(s.liquid);
    };
    if (p.kind === 'sofa') s.cat = add(cat(), CAT_AT, own);
    else if (p.kind === 'furnace') s.fire = add(M.fire(), M.FIRE, own, false);
    else if (p.kind === 'tank') {
      vat(M.liquid(), M.TANK.y);
      const g = new THREE.Mesh(PANE, GLASS);
      g.position.y = M.TANK.y + M.TANK.h / 2;
      o.add(g);
      this.tankPipes(p).forEach((stuff, i) => stuff && model(M.tankPipe(stuff, i ? 1 : -1), own));
    } else if (p.kind === 'mixer') {
      vat(BLEND, M.VAT.y + 0.02, 0.8);
      const g = new THREE.Mesh(VAT_GLASS, GLASS);
      g.position.y = M.VAT.y + M.VAT.h / 2;
      o.add(g);
      s.paddles = add(M.paddles(), [0, M.VAT.y + 0.05, 0], o);
      s.ripples = add(M.ripples(), [0, M.VAT.y + 0.99, 0], o, false);
    } else if (p.kind === 'cracker') s.glow = add(M.crackerGlow(), M.CRACK_GLOW, o, false);
    else if (p.kind === 'tower') s.gas = this.gasLine(p, o);
    if (LAMP[p.kind]) {
      s.lamp = new THREE.Mesh(LAMP_G, new THREE.MeshBasicMaterial({ toneMapped: false }));
      s.lamp.position.set(...(LAMP[p.kind] as V3));
      if (p.kind === 'tower') s.lamp.position.y = M.towerTop(p.floors ?? 1) + ((p.floors ?? 1) < 3 ? 0.1 : 0.85);
      (p.kind === 'furnace' ? own : o).add(s.lamp);
    }
    return s;
  }
  /** Off the tower's head, over the wall to the flare. */
  private gasLine(p: Part, o: THREE.Group): THREE.Object3D | undefined {
    if ((p.floors ?? 1) < 3) return undefined;
    const [x, z] = midOf(p), top = M.towerTop(p.floors ?? 1), [ox, oy, oz] = P.OVER;
    const high = Math.abs(top + 1.15 - oy) < 0.5 ? oy : top + 1.15;
    const pts: V3[] = [[0, top + 0.7, 0], [0, high, 0], [0, high, oz - z - 0.5]];
    if (high !== oy) pts.push([0, oy, oz - z - 0.5]);
    pts.push([ox - x, oy, oz - z - 0.5]);
    return model(kit((k: Kit) => k.as('metal', () => k.pipe(M.GAS, pts, 0.1, 0.25, 9))), o);
  }
  /** Who works at a machine: before it, if there is room. */
  private staff(s: Shown, taken: ReadonlySet<string>): void {
    const { part } = s, seed = part.id;
    const at: V3 | null = part.kind === 'furnace' ? fromPart(part, [0.55, 0, 1.4]) : part.kind === 'lab' ? fromPart(part, [-0.2, 0, 0.55]) : part.kind === 'mixer' ? [midOf(part)[0] - 0.4, 0, midOf(part)[1] + 1.85] : null;
    if (s.man) this.root.remove(s.man.o);
    s.man = undefined;
    if (!at) return;
    const i = Math.floor(at[0] - X0), j = Math.floor(at[2] - Z0);
    if (part.kind !== 'lab' && (i < 0 || j < 0 || i >= HALL_W || j >= HALL_D || taken.has(`${i},${j}`))) return;
    const [mx, mz] = part.kind === 'lab' ? [fromPart(part, [-0.2, 0, -0.5])[0], fromPart(part, [-0.2, 0, -0.5])[2]] : midOf(part);
    s.man = new Worker(this.root, at[0], at[2], Math.atan2(-(mz - at[2]), mx - at[0]), seed);
  }

  // ---------------------------------------------------------------- every frame

  private puff(x: number, y: number, z: number, r: number, color: string): void {
    if (this.pn >= PUFFS || r <= 0.001) return;
    this.puffs.setMatrixAt(this.pn, m4.compose(pos.set(x, y, z), quat.identity(), scl.setScalar(r)));
    this.puffs.setColorAt(this.pn++, col.set(color));
  }
  private bead(x: number, y: number, z: number, r: number, color: string): void {
    if (this.bn >= BEADS || r <= 0) return;
    this.beads.setMatrixAt(this.bn, m4.compose(pos.set(x, y, z), quat.identity(), scl.setScalar(r)));
    this.beads.setColorAt(this.bn++, col.set(color));
  }

  /** `dt`: real seconds, `speed`: the game's (0 = paused), `open` 0–1: how far the roof is off, `oil` 0–1: what waits outside. */
  frame(dt: number, speed: number, open: number, oil: number): void {
    const d = Math.min(dt, 0.1) * speed;
    this.t += d;
    this.sync();
    this.pn = this.bn = 0;
    const run = this.plant.run(), moving = speed > 0 ? performance.now() / 1000 : this.t;
    for (const s of this.shown.values()) this.moveMachine(s, dt, d, run);
    this.flowing(run);
    this.crude.scale.y = Math.max(0.02, oil * (P.DEPOT.h - 0.15));
    this.lorry.visible = this.plant.report().step >= 3;
    this.driver.o.visible = this.lorry.visible;
    this.driver.pose(moving, 'idle', 2);
    // The flare: its flame is what burns there.
    const lost = this.plant.flare();
    this.burn += ((run > 0.02 || lost > 0.01 ? 0.22 + Math.min(1.25, lost * 1.7) : 0) - this.burn) * (1 - Math.exp(-dt / 0.7));
    this.flame.visible = this.burn > 0.03;
    const f = 1 + Math.sin(this.t * 13) * 0.05 + Math.sin(this.t * 7.7) * 0.05;
    this.flame.scale.set(this.burn * (2 - f), this.burn * f, this.burn * (2 - f));
    if (this.flareLight) this.flareLight.intensity = this.burn * 26;
    // Dust in the sun.
    const now = performance.now() / 1000;
    for (let i = 0; i < 60; i++) {
      const x = X0 + 0.6 + rnd(i) * (HALL_W - 1.2), z = Z0 + 0.6 + rnd(i + 70) * (HALL_D - 2);
      this.puff(x + Math.sin(now * 0.4 + i) * 0.15, 0.4 + mod(rnd(i + 140) * 2.6 + now * 0.05 * (0.5 + rnd(i)), 2.6), z, 0.011, '#ffe9b8');
    }
    this.roof(open);
    for (const [m, n] of [[this.puffs, this.pn], [this.beads, this.bn]] as const) {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  private moveMachine(s: Shown, dt: number, d: number, run: number): void {
    const { part, o } = s, { t } = this;
    if (s.age < 1) {
      // New: it drops into place.
      s.age += dt / 0.35;
      const u = clamp(s.age);
      o.scale.setScalar(Math.max(0.05, 1 + 1.6 * (u - 1) ** 3 + 0.6 * (u - 1) ** 2));
    } else o.scale.setScalar(1);
    if (s.cat) s.cat.scale.set(1, 1 + Math.sin(performance.now() / 550) * 0.05, 1);
    const u = this.plant.unit(part), works = u.works && run > 0.03;
    if (s.lamp) s.lamp.material.color.set(u.why && !u.works ? SIGNAL.blocked : works ? SIGNAL.work : SIGNAL.wait);
    if (s.man) s.man.pose(works ? t : performance.now() / 1000, works ? 'work' : 'idle', part.id);
    if (s.fire) {
      s.fire.visible = works;
      const f = 0.92 + Math.sin(t * 11 + part.id) * 0.06 + Math.sin(t * 17.3) * 0.04;
      s.fire.scale.set(1, (0.65 + run * 0.4) * f, 1);
      if (works) for (let i = 0; i < 10; i++) {
        const q = mod(t * 0.14 + i / 10 + part.id * 0.13, 1), at = fromPart(part, M.STACK);
        this.puff(at[0] + q * 1.9 + Math.sin(i * 5 + t * 0.4) * 0.12 * q, at[1] + 0.2 + q * 1.9, at[2] - q * 0.6, (0.13 + q * 0.34) * Math.min(1, (1 - q) * 4) * (0.6 + run * 0.4), i % 3 ? '#fbeedd' : '#e9dccb');
      }
    }
    if (part.kind === 'tower' && works) {
      // Vapour coming up on every floor.
      const n = part.floors ?? 1, [x, z] = midOf(part);
      for (let i = 0; i < n; i++) for (let j = 0; j < 6; j++) {
        const q = mod(t * (0.35 + rnd(i * 7 + j) * 0.25) + rnd(i * 9 + j * 3), 1), a = M.AZ + (rnd(i * 9 + j) - 0.5) * 2, r = 0.25 + rnd(i * 5 + j + 40) * 0.55;
        const c = `#${col.set(M.floorPaint(i, n)).lerp(WHITE, 0.45).getHexString()}`;
        this.puff(x + Math.sin(a) * r, M.BASE + i * M.FH + 0.24 + q * (M.FH - 0.32), z + Math.cos(a) * r, (0.04 + rnd(j + i * 2) * 0.07) * Math.min(1, (1 - q) * 4, q * 5), c);
      }
    }
    if (s.liquid) {
      let c = PAINT.petrol, full = 1;
      if (part.kind === 'tank') {
        const q = this.plant.tank(part.id);
        full = q?.full ?? 0;
        c = PAINT[q?.stuff ?? 'petrol'];
      } else if (this.plant.grade !== 'plain' && !this.plant.gradeProblem(this.plant.grade)) c = '#ffe07a';
      s.liquid.visible = full > 0.005 && (part.kind === 'tank' || u.works);
      s.liquid.material.color.set(c);
      s.liquid.material.emissive.set(c);
      if (part.kind === 'tank') s.liquid.scale.y = Math.max(0.01, full * (M.TANK.h - 0.06));
    }
    if (s.paddles) s.paddles.rotation.y -= works ? d * 2.2 : 0;
    if (s.ripples) {
      s.ripples.visible = works;
      s.ripples.rotation.y -= d * 1.3;
    }
    if (s.glow) {
      const q = this.plant.cracking();
      s.glow.visible = q > 0.03;
      s.glow.scale.setScalar(0.86 + Math.sin(t * 6) * 0.05 + q * 0.09);
    }
  }

  /** Light runs along the pipes that work. */
  private flowing(run: number): void {
    if (run <= 0.03) return;
    const cracks = this.plant.cracking() > 0.03;
    for (const f of this.plant.flows()) {
      if (f.stuff === 'cracked' && !cracks) continue;
      const u = mod(this.t * 1.5 * (0.4 + run * 0.6), 1), [ax, az] = f.a, [bx, bz] = f.b;
      this.bead(X0 + 0.5 + mix(ax, bx, u), Y[f.stuff] + 0.09, Z0 + 0.5 + mix(az, bz, u), 0.055, BEAD[f.stuff]);
    }
  }

  private roof(open: number): void {
    this.roofs.forEach((o, i) => {
      const u = ease(clamp(open * 1.9 - i * 0.18));
      o.position.y = P.H + 0.14 + u * u * 14;
      o.rotation.z = u * 0.12;
      o.visible = u < 0.995;
    });
    const w = ease(clamp(open * 1.9 - 0.75));
    this.front.position.y = this.right.position.y = -w * (P.H + 0.35);
    this.front.visible = this.right.visible = w < 0.97;
  }
}

const WHITE = new THREE.Color('#fff');
const BEAD: Record<Stuff, string> = { crude: '#aab6d8', hot: '#ffd9a0', petrol: '#fff3c4', mid: '#ffe0b8', heavy: '#ffb98a', cracked: '#ffffff', fuel: '#e2ffd8' };
const LAMP: Partial<Record<PartKind, V3>> = { furnace: [1.0, T + 2.2, 0.6], tower: [0, 0, 0], tank: [0, T + 2.35, 0], mixer: [0, T + 2.56, 0], cracker: [0, 2.8, 0.25] };

/** World point over a place of the grid (tiles, may be fractional). */
export const worldAt = (x: number, z: number, y: number): THREE.Vector3 => new THREE.Vector3(X0 + x, y, Z0 + z);
const HIGH: Partial<Record<PartKind, number>> = { furnace: 2.2, tank: 2.2, mixer: 2.4, cracker: 2.6, lab: 1.3, sofa: 0.8, plant: 0.8 };
const heightOf = (p: Placed): number => (isPipe(p.kind) ? Y[p.kind] + 0.14 : p.kind === 'tower' ? M.towerTop(p.floors ?? 1) + 0.6 : (HIGH[p.kind] ?? 1));
/** What a ray meets first: a machine's body or a pipe where it runs, not only the floor under it — and how high (or null). */
export function partOn(ray: THREE.Ray, parts: readonly Part[]): { part: Part; y: number } | null {
  let best: { part: Part; y: number } | null = null, near = Infinity;
  for (const p of parts) {
    const [w, d] = partSize(p.kind, p.rot), [x, z] = midOf(p), hit = new THREE.Vector3(), line = isPipe(p.kind);
    const e = line ? 0.24 : p.kind === 'tower' ? 0.35 : 0.08;
    const box = new THREE.Box3(new THREE.Vector3(x - w / 2 + e, line ? Y[p.kind as Stuff] - 0.14 : T, z - d / 2 + e), new THREE.Vector3(x + w / 2 - e, heightOf(p), z + d / 2 - e));
    if (!ray.intersectBox(box, hit)) continue;
    const at = hit.distanceTo(ray.origin);
    if (at < near) [near, best] = [at, { part: p, y: hit.y }];
  }
  return best;
}
/** The floor of the tower at height y. */
export const floorAt = (y: number, floors: number): number => clamp(Math.floor((y - M.BASE) / M.FH), 0, floors - 1);
/** The open end whose arrow a ray passes by. */
export function openingOn(ray: THREE.Ray, open: readonly Opening[]): Opening | null {
  let best: Opening | null = null, near = 0.42;
  for (const o of open) {
    const d = ray.distanceToPoint(worldAt(o.at[0] + 0.5, o.at[1] + 0.5, Y[o.stuff]));
    if (d < near) [near, best] = [d, o];
  }
  return best;
}
export const labelOver = (p: Placed): THREE.Vector3 => {
  const [x, z] = midOf(p);
  return new THREE.Vector3(x, p.kind === 'tower' ? Math.min(4.2, heightOf(p)) : heightOf(p) + 0.35, z);
};
/** Beside the tower, at its next floor. */
export const nextFloorAt = (t: Part): THREE.Vector3 => {
  const [x, z] = midOf(t);
  return new THREE.Vector3(x, M.BASE + ((t.floors ?? 1) + 1.1) * M.FH, z);
};
export const FLARE_AT = new THREE.Vector3(P.FLARE[0], P.FLARE[1] + 1.9, P.FLARE[2]);
export const OIL_AT = new THREE.Vector3(P.DEPOT.x, P.DEPOT.h + 1.0, P.DEPOT.z);
