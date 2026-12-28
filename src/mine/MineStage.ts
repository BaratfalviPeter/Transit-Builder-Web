/**
 * MineStage — the 3D scene of a mine's inside, plain three.js: it is given the
 * running mine (sim/mine.ts) and draws it every frame. It never changes
 * anything there.
 *
 * The ground is made a territory at a time, and only the WINDOW of them round
 * the camera exists: the mine may be as deep as it likes. A part is made anew
 * when what is dug in it has changed (`sign`).
 */

import * as THREE from 'three';
import { TERRITORY, type Gallery, type MineSide, type MineSim } from '../sim/mine';
import { cat } from '../factory/pieces';
import { kit } from '../factory/hall';
import { rnd, type Geoms, type Slot, type V3 } from '../render/modelKit';
import * as M from './models';
import { BACK, CH, Digs, LightMap, S, SHAFT, WINDOW, X0, X1, ZB, clamp, dirOf, ease, faceLumps, faceZ, floorOf, mix, mod, moleHome, rockOf, lengthOf, xAt } from './ground';

const { RZ, SK, CG, HEAD } = M;
const TOP = 4.35;
const flat = (color: string, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
const CELL = { ok: flat('#5fe0b8', 0.5), bad: flat('#ff6b57', 0.5), find: flat('#ffd25e', 0.55) };
const LINE = new THREE.LineBasicMaterial({ color: '#fff3d6', transparent: true, opacity: 0.28 });
const PICK = { on: new THREE.LineBasicMaterial({ color: '#ffd25e' }), drop: new THREE.LineBasicMaterial({ color: '#5fe0b8' }), bad: new THREE.LineBasicMaterial({ color: '#ff8a5c' }) };
const m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), eul = new THREE.Euler(), col = new THREE.Color();

const cache = new Map<string, Geoms>();
const cached = (key: string, f: () => Geoms): Geoms => {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = f()));
  return g;
};
const cartG = (i: number) => cached(`cart${i % M.CARTS.length}`, () => M.cart(M.CARTS[i % M.CARTS.length]));

type Paint = Record<Slot, THREE.Material>;
function model(mat: Paint, g: Geoms, parent: THREE.Object3D, cast = true): THREE.Group {
  const o = new THREE.Group();
  for (const s of Object.keys(g) as Slot[]) {
    const m = new THREE.Mesh(g[s], mat[s]);
    m.castShadow = cast && s !== 'glow';
    m.receiveShadow = s !== 'glow';
    o.add(m);
  }
  parent.add(o);
  return o;
}

/** A miner; its feet at y 0, facing +X. */
class Man {
  readonly o = new THREE.Group();
  private readonly arms: THREE.Group[];
  constructor(mat: Paint, parent: THREE.Object3D, coat: number, pick = false, hat = '#efb83a') {
    const g = cached(`man${coat % 4}${hat}`, () => M.miner(coat, hat).body), a = cached(`arm${coat % 4}`, () => M.miner(coat).arm);
    model(mat, g, this.o);
    model(mat, M.headLamp(), this.o);
    this.arms = [-1, 1].map((s) => {
      const arm = model(mat, a, this.o);
      arm.position.set(0, 0.62, s * 0.17);
      if (s === 1 && pick) model(mat, M.PICK(), arm);
      return arm;
    });
    parent.add(this.o);
  }
  at(x: number, y: number, z: number, turn: number): this {
    this.o.visible = true;
    this.o.position.set(x, y, z);
    this.o.rotation.set(0, turn, 0);
    return this;
  }
  work(t: number, seed: number): void {
    const u = mod(t * 1.25 + seed, 1), r = u < 0.6 ? mix(0.7, 2.5, ease(u / 0.6)) : mix(2.5, 0.7, ((u - 0.6) / 0.4) ** 2);
    this.hold(r - 0.15, r);
    this.o.rotation.z = (r - 1.6) * 0.06;
  }
  walk(t: number): void {
    this.o.position.y += Math.abs(Math.sin(t * 9)) * 0.045;
  }
  hold(a: number, b = a): void {
    this.arms[0].rotation.z = a;
    this.arms[1].rotation.z = b;
  }
}

/** People, carts and machines of one gallery. */
class Crew {
  readonly o = new THREE.Group();
  men: Man[] = [];
  pusher: Man;
  carts: Array<{ o: THREE.Group; heap: THREE.Group }> = [];
  readonly bin: THREE.Group;
  readonly binCoal: THREE.Group;
  readonly belt: THREE.Group;
  engine: THREE.Group;
  driver: Man;
  cutter = new THREE.Group();
  readonly feed: THREE.Group;
  readonly feedFlat: THREE.Group;
  boom: THREE.Group;
  drum: THREE.Group;
  fans: THREE.Group[] = [];
  wheels: THREE.Group[] = [];
  constructor(private readonly mat: Paint, parent: THREE.Object3D, private readonly seed: number) {
    this.pusher = new Man(mat, this.o, seed);
    this.bin = model(mat, M.bin(), this.o);
    this.binCoal = model(mat, M.binCoal(), this.bin);
    this.belt = model(mat, M.cartBelt(), this.bin);
    this.engine = model(mat, M.engine(), this.o);
    this.driver = new Man(mat, this.o, seed + 3, false, '#f1ede2');
    model(mat, M.cutter(), this.cutter);
    this.feed = model(mat, M.floorBeltEnd(), this.o);
    this.feedFlat = model(mat, M.floorBelt(), this.feed);
    this.feedFlat.position.x = M.FLOOR_BELT.x;
    this.boom = model(mat, M.boom(), this.cutter);
    this.boom.position.set(...M.BOOM_AT);
    this.drum = model(mat, M.drum(), this.boom);
    this.drum.position.set(...M.DRUM_AT);
    this.o.add(this.cutter);
    parent.add(this.o);
  }
  /** As many as there should be. */
  fit(men: number, carts: number, fans: number): void {
    while (this.men.length < men) this.men.push(new Man(this.mat, this.o, this.seed + this.men.length + 1, true));
    while (this.carts.length < carts) {
      const o = model(this.mat, cartG(this.seed + this.carts.length), this.o);
      this.carts.push({ o, heap: model(this.mat, M.cartCoal(), o) });
    }
    while (this.fans.length < fans) {
      const f = model(this.mat, M.fanBox(), this.o);
      this.fans.push(f);
      this.wheels.push(model(this.mat, M.fanWheel(), f));
    }
    this.men.forEach((m, i) => (m.o.visible = i < men));
    this.carts.forEach((c, i) => (c.o.visible = i < carts));
    this.fans.forEach((f, i) => (f.visible = i < fans));
  }
}

interface Chunk {
  t: number;
  sign: string;
  o: THREE.Group;
  /** Made for it alone. */
  own: THREE.BufferGeometry[];
}

export class MineStage {
  readonly root = new THREE.Group();
  private readonly light = new LightMap();
  private readonly mat: Paint;
  private readonly cave: THREE.MeshStandardMaterial;
  private readonly front: THREE.MeshStandardMaterial;
  private readonly coal: THREE.MeshStandardMaterial;
  private readonly chunks = new Map<number, Chunk>();
  private lightSign = '';
  private lightAge = 0;
  private first = 0;
  private lid: THREE.Group | null = null;

  private readonly above = new THREE.Group();
  private stores: THREE.Group[] = [];
  private readonly wheels: THREE.Group[];
  private readonly ropes: THREE.Mesh[];
  private readonly skip: THREE.Group;
  private readonly skipCoal: THREE.Group;
  private readonly cage: THREE.Group;
  private readonly riders: Man[];
  private readonly lorry = new THREE.Group();
  private readonly lorryCoal: THREE.Group;
  private readonly yardMen: Man[];
  private readonly resting = new THREE.Group();
  private readonly resters: Man[];
  private readonly bird: THREE.Group;
  private readonly kitty: THREE.Group;
  private readonly mole: THREE.Group;
  private readonly crews = new Map<string, Crew>();
  private pumps: THREE.Group[] = [];
  private pumpSign = '';
  private riser: THREE.Group | null = null;
  private readonly water: THREE.Mesh;

  private readonly puffs: THREE.InstancedMesh;
  private readonly bits: THREE.InstancedMesh;
  private pn = 0;
  private bn = 0;
  private t = 0;
  /** The skip's round: what it does, since when, where from / to. */
  private lift = { at: 0, stage: 'idle' as 'idle' | 'down' | 'load' | 'up' | 'tip', from: TOP, y: TOP, row: 0, side: 'R' as MineSide, next: 0 };
  /** Coal in the galleries' bins (0…1), and the chute from the bin to the skip. */
  private readonly bins = new Map<string, number>();
  private readonly chute: THREE.Group;
  /** Game time of this frame. */
  private step = 0;
  private carried = { stage: 'top' as 'top' | 'down' | 'low' | 'up', at: 0, y: 0.1, to: 0 };
  /** How busy the belt is (it runs on for a while). */
  private busy = 0;
  private lorryAt = 0;

  private readonly sun = new THREE.DirectionalLight('#ffcb92', 3.9);
  private readonly grid = new THREE.Group();
  private gridSign = '';
  private readonly ghost = new THREE.Group();
  private pick: THREE.LineSegments | null = null;
  private readonly glow: THREE.Texture;
  /** Coal tipped into the skip so far / hacks of the picks (for the sounds). */
  tips = 0;

  constructor(private readonly mine: MineSim, eco: boolean) {
    const L = this.light;
    this.mat = {
      matte: L.light(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 })),
      metal: L.light(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.25 })),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    };
    this.cave = L.light(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide, flatShading: true }));
    this.front = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
    this.coal = L.light(new THREE.MeshStandardMaterial({ color: '#2c2d35', roughness: 0.6, metalness: 0.1, flatShading: true }));
    this.glow = glowTexture();
    const { root, mat, above } = this;

    root.add(new THREE.HemisphereLight('#fff0dc', '#b39070', 1.75));
    const { sun } = this;
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(eco ? 1024 : 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 17, bottom: -19, near: 1, far: 90 });
    root.add(sun, sun.target);

    // The yard.
    root.add(above);
    for (const g of [M.yard(), M.houses(), M.headframe()]) model(mat, g, above);
    this.stores = [M.smallStore(), M.bigStore()].map((g) => model(mat, g, above));
    this.wheels = [SK + 0.62, CG + 0.62].map((x, i) => {
      const o = model(mat, M.wheel(), above);
      o.position.set(x, HEAD + 0.35, i ? -1.7 : -1.1);
      const a = o.position.clone().add(new THREE.Vector3(0.3, 0.55, 0)), b = new THREE.Vector3(2.5 + i * 0.5, 2.55, -5.2);
      const r = this.rope(above);
      r.position.copy(a).add(b).multiplyScalar(0.5);
      r.scale.set(1, a.distanceTo(b), 1);
      r.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      return o;
    });
    this.ropes = [this.rope(root), this.rope(root)];
    this.chute = model(mat, M.chute(), root);
    this.skip = model(mat, M.skip(), root);
    this.skipCoal = model(mat, M.skipCoal(), this.skip);
    this.cage = model(mat, M.cage(), root);
    this.riders = [new Man(mat, this.cage, 2), new Man(mat, this.cage, 0)];
    model(mat, M.lorry(), this.lorry);
    this.lorryCoal = model(mat, M.lorryCoal(), this.lorry);
    above.add(this.lorry);
    this.yardMen = [new Man(mat, above, 0, false, '#f1ede2'), new Man(mat, above, 1, false, '#5b86a8'), new Man(mat, above, 2)];

    // The rest room, the mole.
    model(mat, M.restRoom(), this.resting);
    this.bird = model(mat, M.birdCage(), this.resting);
    this.bird.position.set(...M.BIRD);
    this.kitty = model(mat, cat(), this.resting);
    this.kitty.position.set(-13.75, -2.47, BACK + 0.66);
    this.resters = [new Man(mat, this.resting, 1, false, '#f1ede2'), new Man(mat, this.resting, 3)];
    root.add(this.resting);
    this.mole = model(mat, M.mole(), root);
    this.mole.position.set(13.3, -2.95, -0.55);

    this.water = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: '#2f93b0', emissive: '#125a78', emissiveIntensity: 0.55, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.72 }),
    );
    this.water.visible = false;
    root.add(this.water);

    const ball = new THREE.IcosahedronGeometry(1, 0);
    this.puffs = new THREE.InstancedMesh(ball, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8 }), 420);
    this.bits = new THREE.InstancedMesh(ball, this.coal, 900);
    for (const m of [this.puffs, this.bits]) {
      m.frustumCulled = false;
      root.add(m);
    }
    this.bits.castShadow = true;
    root.add(this.grid, this.ghost);
    this.grid.visible = false;

    this.window(0);
    this.build(99);
    this.lid = new THREE.Group();
    const digs = new Digs(mine, 0, TERRITORY * 2);
    for (const t of [0, 1]) {
      const m = new THREE.Mesh(rockOf(digs, t, true).front, this.front);
      m.receiveShadow = true;
      this.lid.add(m);
    }
    root.add(this.lid);
  }

  dispose(): void {
    for (const c of this.chunks.values()) c.own.forEach((g) => g.dispose());
    this.lid?.children.forEach((m) => (m as THREE.Mesh).geometry.dispose());
    this.puffs.dispose();
    this.bits.dispose();
    this.light.dispose();
    this.glow.dispose();
    this.sun.shadow.map?.dispose();
    for (const m of [...this.halos.values(), ...Object.values(this.mat), this.cave, this.front, this.coal]) m.dispose();
  }

  private rope(parent: THREE.Object3D): THREE.Mesh {
    const m = new THREE.Mesh(ROPE_G, ROPE);
    parent.add(m);
    return m;
  }

  // ------------------------------------------------------------ the ground

  /** What a chunk's picture depends on. */
  private sign(t: number): string {
    const { mine } = this, from = t * TERRITORY - 3, to = (t + 1) * TERRITORY + 3;
    let s = `${t < mine.owned}|${clamp(Math.round(mine.shaft * 2) / 2, from, to)}|${t === 0 && mine.rest}`;
    for (const g of mine.galleries.values()) if (g.row >= from && g.row < to) s += `|${g.side}${g.row}:${g.len >= g.goal ? Math.round(lengthOf(mine, g) * 5) : Math.round(lengthOf(mine, g) * 2.5) * 2},${g.fan > 0},${this.workFace(g) !== null},${mine.along(g.side, g.row).filter(mine.isOpen).length}`;
    return s;
  }
  /** Where a gallery's seam is being cut (world x), or null. */
  private workFace(g: Gallery): number | null {
    return this.mine.face(g) ? xAt(g.side, lengthOf(this.mine, g)) : null;
  }
  /** Is coal cut and taken away there? (Without miners the carts wait, empty.) */
  private manned(g: Gallery): boolean {
    return this.mine.face(g) !== null && (g.cutter > g.broken.cutter || (g.cart > 0 && g.miner > 0)) && !this.mine.flooded(g);
  }

  private window(viewY: number): void {
    this.first = Math.max(0, Math.floor(-viewY / CH) - 1);
  }

  /** Make up to `max` chunks that are missing or out of date. */
  private build(max: number): void {
    const { mine, first } = this;
    for (const [t, c] of this.chunks)
      if (t < first || t >= first + WINDOW) {
        this.drop(c);
        this.chunks.delete(t);
      }
    let all = `${first}`;
    // (From the camera's own chunk outwards.)
    for (const t of [first + 1, first, first + 2]) {
      const sign = this.sign(t), was = this.chunks.get(t);
      all += `/${sign}`;
      if (was?.sign === sign || max <= 0) continue;
      max--;
      if (was) this.drop(was);
      this.chunks.set(t, this.chunk(t, sign));
    }
    if (all !== this.lightSign && this.lightAge <= 0) {
      this.lightSign = all;
      this.lightAge = 0.4;
      this.light.bake(new Digs(mine, first * TERRITORY - 3, (first + WINDOW) * TERRITORY + 2), first === 0 ? 1 : -first * CH, -(first + WINDOW) * CH);
    }
  }
  private drop(c: Chunk): void {
    this.root.remove(c.o);
    c.own.forEach((g) => g.dispose());
    c.o.traverse((o) => o instanceof THREE.InstancedMesh && o.dispose());
  }

  private chunk(t: number, sign: string): Chunk {
    const { mine } = this, o = new THREE.Group(), own: THREE.BufferGeometry[] = [];
    const r0 = t * TERRITORY, r1 = r0 + TERRITORY, digs = new Digs(mine, r0 - 4, r1 + 4), rock = rockOf(digs, t);
    const put = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const q = new THREE.Mesh(g, m);
      q.castShadow = q.receiveShadow = true;
      o.add(q);
      own.push(g);
    };
    put(rock.front, this.front);
    put(rock.cave, this.cave);
    const galleries = [...mine.galleries.values()].filter((g) => g.row >= r0 && g.row < r1 && g.len > 0.02);
    for (const g of galleries) {
      const x = this.workFace(g), f = mine.face(g);
      if (x !== null && f) rock.lumps.push(...faceLumps(x, floorOf(g.row), (mine.left(f) < f.coal && lengthOf(mine, g) > f.a + 0.3 ? f.high : 1) * S, dirOf(g.side)));
    }
    if (rock.lumps.length) {
      const m = new THREE.InstancedMesh(LUMP_G, this.coal, rock.lumps.length);
      rock.lumps.forEach((x, i) => m.setMatrixAt(i, x));
      m.castShadow = true;
      m.frustumCulled = false;
      o.add(m);
    }
    const fittings = kit((k) => this.fit(k, digs, t, galleries));
    for (const g of Object.values(fittings)) own.push(g);
    model(this.mat, fittings, o);
    for (const g of Object.values(this.sides(digs, t))) {
      own.push(g);
      o.add(new THREE.Mesh(g, this.front));
    }
    // Glow round the lamps.
    for (const [x, y, r, c] of digs.lamps) {
      if (y > -r0 * S || y <= -r1 * S || c === '#ffcf96' || c === '#ffd9a0') continue;
      const s = new THREE.Sprite(this.halo(c));
      s.position.set(x, y, -1.8);
      s.scale.setScalar(r * 0.62);
      o.add(s);
    }
    this.root.add(o);
    return { t, sign, o, own };
  }
  private readonly halos = new Map<string, THREE.SpriteMaterial>();
  private halo(c: string): THREE.SpriteMaterial {
    let m = this.halos.get(c);
    if (!m) this.halos.set(c, (m = new THREE.SpriteMaterial({ map: this.glow, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 })));
    return m;
  }

  /** Left, right and back of the block. */
  private sides(digs: Digs, t: number): Geoms {
    return kit((k) => {
      const N = 20;
      for (const s of [-1, 1])
        for (let i = 0; i < N; i++) {
          const y = -(t + (i + 0.5) / N) * CH;
          k.box(t < this.mine.owned ? digs.layer(s * X1, y) : '#4e4652', [s * (X1 - 0.06), y, ZB / 2 - 0.08], [0.12, CH / N + 0.002, -ZB - 0.16]);
        }
      k.box('#5c4f50', [0, -(t + 0.5) * CH, ZB], [X1 * 2, CH, 0.2]);
    });
  }

  /** Props, rails, lamps, the shaft's timber, what the pockets held, stones. */
  private fit(k: Parameters<typeof M.prop>[0], digs: Digs, t: number, galleries: Gallery[]): void {
    const { mine } = this, y1 = -t * CH, y0 = y1 - CH, deep = -mine.shaft * S - 0.4;
    // The shaft.
    const a = Math.max(y0, deep), b = t ? y1 : 0.2;
    if (a < b) {
      const h = b - a, m = (a + b) / 2;
      for (const x of [-4.4, -3, -1.6]) k.box('#7a5236', [x, m, BACK + 0.2], [0.14, h, 0.14]);
      for (let y = Math.ceil(a / 1.5) * 1.5 + 0.4; y < Math.min(b, -0.3); y += 1.5) k.box('#7a5236', [-3, y, BACK + 0.2], [3, 0.12, 0.12]);
      const up = t ? b : 5.9;
      for (const x of [SK, CG]) for (const s of [-0.58, 0.58]) k.box('#8d939b', [x + s, (a + up) / 2, -1.9], [0.05, up - a, 0.05]);
    }
    for (const [x, y, , color] of digs.lamps) if (color === '#ffb45e' && y < y1 && y >= y0) M.hangLamp(k, x, y);
    const rows = [...galleries];
    if (t === 0 && mine.rest) {
      for (let x = SHAFT[0] - 0.75; x > -10.4; x -= 1.5) M.prop(k, x, -3);
      stripes(k, SHAFT[0], -3);
    }
    for (const g of rows) {
      const y = floorOf(g.row), dir = dirOf(g.side), edge = xAt(g.side, 0), cells = lengthOf(mine, g), len = cells * S;
      const [p, q] = dir > 0 ? [edge, edge + len] : [edge - len, edge];
      const things = mine.along(g.side, g.row).filter((f) => (f.kind === 'seam' ? mine.left(f) < f.coal : mine.isOpen(f)));
      if (len > 1) M.rails(k, dir > 0 ? p : p + 0.5, dir > 0 ? q - 0.5 : q, y);
      stripes(k, edge, y);
      for (let d = 0.5; d < cells - 0.25; d += 1) {
        const f = things.find((f) => d > f.a - 0.1 && d < f.a + f.n + 0.2);
        // (A cave needs none; in a worked-out seam they are tall, and fewer.)
        if (f?.kind === 'pocket' || (f && Math.floor(d - f.a) % 2 === 0)) continue;
        M.prop(k, edge + dir * d * S, y, f ? f.high * S - 0.08 : S);
      }
      if (g.fan > 0) M.airPipe(k, dir > 0 ? p + 1.5 : p + 0.8, dir > 0 ? q - 0.8 : q - 1.5, y + 1.12);
      if (cells > 2.2 && g.row % 2) M.crateAt(k, edge + dir * 1.55 * S, y);
      for (const f of things) {
        if (f.kind !== 'pocket') continue;
        const u = xAt(f.side, f.a), v = xAt(f.side, f.a + f.n), x0 = Math.min(u, v), x1 = Math.max(u, v), seed = f.row * 7 + f.a;
        if (f.holds === 'crystal') M.crystals(k, x0, x1, y, f.high * S, seed);
        else if (f.holds === 'bones') k.at([(x0 + x1) / 2 - 0.2, y + 1, BACK + 0.32], 0, () => M.skeleton(k), Math.min(0.8, (x1 - x0) / 5.6));
        else M.dripstones(k, x0, x1, y + f.high * S, seed, f.holds === 'water' ? '#7fc4d8' : '#a68c80');
      }
    }
    // In the cut face: roots, stones, shells — where the rock is whole.
    const whole = (x: number, y: number, m = 0.35) => digs.field(x, y) < -m && digs.seam(x, y) < -0.2 && digs.known(x, y) > 0.5;
    if (t === 0) for (let i = 0; i < 26; i++) { const x = X0 + 0.6 + i * 1.27 + rnd(i) * 0.5; if (digs.field(x, -0.7) < -0.3) M.root(k, x, i); }
    const theme = mine.ground(t).theme;
    for (let i = 0; i < 90; i++) {
      const x = X0 + 0.4 + rnd(i * 3 + t) * 32, y = y1 - 0.7 - rnd(i * 5 + t * 3) * (CH - 1);
      if (!whole(x, y)) continue;
      const z = faceZ(x, y) + 0.02;
      if (theme === 'crystal' && i % 3 === 0) k.as(i % 2 ? 'metal' : 'glow', () => k.add(new THREE.OctahedronGeometry(0.13 + rnd(i) * 0.12, 0).scale(0.6, 1.3, 0.6).rotateZ(rnd(i) * 3).translate(x, y, z), i % 2 ? '#9d8bf2' : '#8ff5e6'));
      else if (theme === 'hot' && i % 3 === 0) k.as('glow', () => { let [u, v] = [x, y]; for (let j = 0; j < 4; j++) { const n: V3 = [u + 0.2 + rnd(i + j) * 0.3, v + (rnd(i * 3 + j) - 0.5) * 0.5, z + 0.03]; if (digs.field(n[0], n[1]) > -0.2 || n[0] > X1 - 0.4) break; k.bar(j % 2 ? '#ff9a3c' : '#ff7a2c', [u, v, z + 0.03], n, 0.06, 0.02); [u, v] = n; } });
      else M.stone(k, x, y, z, i, theme === 'slate' || theme === 'crystal' ? ['#a3a2b0', '#5f6072', '#c3c0cc'][i % 3] : theme === 'hot' ? ['#4a2a2c', '#b9684a', '#6d3932'][i % 3] : ['#d8c3a0', '#8d7768', '#b59a80'][i % 3]);
    }
    for (let i = 0; i < 4; i++) { const x = X0 + 1 + rnd(i + t * 5) * 31, y = y1 - 3 - rnd(i * 3 + t) * 10; if (theme !== 'hot' && whole(x, y, 0.7)) M.ammonite(k, x, y, 0.2 + rnd(i) * 0.12); }
  }

  // ------------------------------------------------------------ marks for building

  /** Outlines of the places for galleries. */
  showGrid(on: boolean): void {
    this.grid.visible = on;
  }
  private drawGrid(): void {
    const sign = `${this.first}|${this.mine.owned}`;
    if (sign === this.gridSign) return;
    this.gridSign = sign;
    for (const c of [...this.grid.children]) (c as THREE.LineSegments).geometry.dispose();
    this.grid.clear();
    const p: number[] = [];
    for (const row of this.mine.lanes()) {
      if (row < this.first * TERRITORY || row >= (this.first + WINDOW) * TERRITORY) continue;
      const y = floorOf(row);
      for (const [a, b] of [[X0, SHAFT[0]], [SHAFT[1], X1]]) {
        p.push(a, y, 0.32, b, y, 0.32, a, y + S, 0.32, b, y + S, 0.32);
        for (let x = a; x <= b + 0.01; x += S) p.push(x, y, 0.32, x, y + S, 0.32);
      }
    }
    this.grid.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)), LINE));
  }
  /** Cells of a planned gallery (null: none). */
  setGhost(g: { side: MineSide; row: number; from: number; to: number; tone: keyof typeof CELL } | null): void {
    this.ghost.clear();
    if (!g) return;
    for (let i = Math.floor(g.from); i < g.to; i++) {
      const m = new THREE.Mesh(PLANE_G, CELL[g.tone]);
      m.position.set((xAt(g.side, i) + xAt(g.side, i + 1)) / 2, floorOf(g.row) + S / 2, 0.36);
      this.ghost.add(m);
    }
  }
  /** A frame round a gallery (or a stretch of rock). */
  setPick(p: { side: MineSide; row: number; from: number; to: number; high?: number; tone: keyof typeof PICK } | null): void {
    if (this.pick) {
      this.root.remove(this.pick);
      this.pick.geometry.dispose();
      this.pick = null;
    }
    if (!p) return;
    const a = xAt(p.side, p.from), b = xAt(p.side, p.to), h = (p.high ?? 1) * S;
    const g = new THREE.EdgesGeometry(new THREE.BoxGeometry(Math.abs(b - a) + 0.1, h + 0.1, 0.05));
    this.pick = new THREE.LineSegments(g, PICK[p.tone]);
    this.pick.position.set((a + b) / 2, floorOf(p.row) + h / 2, 0.36);
    this.root.add(this.pick);
  }

  // ------------------------------------------------------------ every frame

  private puff(x: number, y: number, z: number, r: number, c: string): void {
    if (r <= 0.001 || this.pn >= 420) return;
    this.puffs.setMatrixAt(this.pn, m4.compose(pos.set(x, y, z), quat.identity(), scl.setScalar(r)));
    this.puffs.setColorAt(this.pn++, col.set(c));
  }
  private bit(x: number, y: number, z: number, r: number, a: number): void {
    if (this.bn >= 900) return;
    this.bits.setMatrixAt(this.bn++, m4.compose(pos.set(x, y, z), quat.setFromEuler(eul.set(a, a * 1.3, 0)), scl.setScalar(r)));
  }

  /** `open` 0…1: the lid of rock slides off; `viewY`: the height the camera looks at. */
  frame(dt: number, speed: number, open: number, viewY: number): void {
    const { mine } = this, step = Math.min(dt, 0.1) * (speed > 1 ? 1.8 : speed);
    this.t += step;
    this.step = step;
    this.lightAge -= dt;
    this.window(viewY);
    this.build(1);
    if (this.grid.visible) this.drawGrid();
    const sy = Math.round((clamp(viewY, -1e6, -4) + 4) / 4) * 4 - 4;
    this.sun.position.set(-20, sy + 34, 26);
    this.sun.target.position.set(0, sy, 0);
    if (this.lid) {
      this.lid.position.set(0, -CH * 1.3 * ease(open), 0.3);
      if (open >= 1) {
        this.root.remove(this.lid);
        this.lid.children.forEach((m) => (m as THREE.Mesh).geometry.dispose());
        this.lid = null;
      }
    }
    this.pn = this.bn = 0;
    const down = mine.alarm;
    this.above.visible = this.first === 0;
    this.drawShaft(step, down);
    if (this.above.visible) this.drawYard(step);
    this.drawGalleries(down);
    this.drawPumps();
    const w = mine.waterRow();
    this.water.visible = w < Infinity;
    if (this.water.visible) {
      const y = -w * S + Math.sin(this.t * 1.2) * 0.02, y0 = -mine.shaft * S - 0.6;
      this.water.scale.set(X1 - X0 - 0.4, Math.max(0.05, y - y0), -BACK - 0.27);
      this.water.position.set(0, (y + y0) / 2, (BACK - 0.27) / 2);
    }
    this.puffs.count = this.pn;
    this.bits.count = this.bn;
    this.puffs.instanceMatrix.needsUpdate = this.bits.instanceMatrix.needsUpdate = true;
    if (this.puffs.instanceColor) this.puffs.instanceColor.needsUpdate = true;
  }

  /** The skip fetching coal from the galleries at work, the cage with the miners. */
  private drawShaft(step: number, down: boolean): void {
    const { mine, lift, carried: c, t } = this;
    const jobs = mine.running ? [...mine.galleries.values()].filter((g) => this.manned(g)) : [], rows = jobs.map((g) => g.row);
    const coal = (g: { side: MineSide; row: number }) => this.bins.get(`${g.side}${g.row}`) ?? 0.7;
    // (Where nobody looks, the bins fill by themselves.)
    for (const g of jobs) if (!this.crews.has(`${g.side}${g.row}`)) this.bins.set(`${g.side}${g.row}`, Math.min(1, coal(g) + step * 0.08));
    const deepest = Math.max(1, ...rows), pace = 1 / Math.max(1.6, (deepest * S) / 9);
    lift.at += step;
    const go = (stage: typeof lift.stage) => ((lift.stage = stage), (lift.at = 0), (lift.from = lift.y));
    this.chute.visible = false;
    if (lift.stage === 'idle') {
      // To the fullest bin.
      const g = jobs.reduce<Gallery | null>((a, b) => (a && coal(a) >= coal(b) ? a : b), null);
      if (g && coal(g) > 0.4) {
        lift.next++;
        lift.row = g.row;
        lift.side = g.side;
        go('down');
      }
    } else if (lift.stage === 'down') {
      const to = floorOf(lift.row) - 0.95, u = clamp(lift.at * pace);
      lift.y = mix(lift.from, to, ease(u));
      if (u >= 1) go('load');
    } else if (lift.stage === 'load') {
      const dir = dirOf(lift.side), y = floorOf(lift.row), from = xAt(lift.side, 0) + dir * M.BIN[0], to = SK + dir * 0.47;
      // (On the left the chute crosses the cage's way: it waits till that is clear.)
      if (dir < 0 && (c.stage === 'down' || c.stage === 'up' || Math.abs(c.y + 0.75 - y) < 1.1)) lift.at = 0;
      const at = lift.at, out = ease(at / 0.45) * (1 - ease((at - 1.75) / 0.4));
      this.chute.visible = out > 0.02;
      this.chute.position.set(from, y, RZ);
      this.chute.scale.set(Math.max(0.02, (Math.abs(from - to) - 0.02) * out), 1, 1);
      this.chute.rotation.y = dir > 0 ? 0 : Math.PI;
      if (at > 0.45 && at < 1.6) this.bins.set(`${lift.side}${lift.row}`, Math.max(0, coal(lift) - step));
      for (let i = 0; i < 26; i++) {
        const q = clamp((at - 0.45 - rnd(i) * 0.65) / 0.6);
        if (q > 0 && q < 1) this.bit(q < 0.8 ? mix(from, to, q / 0.8) : mix(to, SK, (q - 0.8) / 0.2), y + mix(0.3, -0.06, q), RZ + (rnd(i * 3) - 0.5) * 0.26, 0.07 + rnd(i) * 0.04, i + t * 6);
      }
      if (at > 2.15) {
        go('up');
        this.tips++;
      }
    } else if (lift.stage === 'up') {
      const u = clamp(lift.at * pace);
      lift.y = mix(lift.from, TOP, ease(u));
      if (u >= 1) {
        go('tip');
        this.busy = 14;
      }
    } else if (lift.stage === 'tip') {
      for (let i = 0; i < 30; i++) {
        // Out of the leaning skip into the tray, through the back of the tower into the hopper, then along the chute into the funnel.
        const u = clamp(lift.at * 0.85 - 0.2 - rnd(i) * 0.4), q = u / 0.2, h = (u - 0.2) / 0.28, r = (u - 0.56) / 0.44, side = rnd(i * 3) - 0.5;
        if (u <= 0 || u >= 1) continue;
        if (q < 1) this.bit(SK + side * 0.5, mix(TOP + 0.95, M.TIP[1] + 0.1, q * q), mix(RZ - 0.35, M.TIP[2] + 0.05, q), 0.12 + rnd(i) * 0.05, i + t * 3);
        else if (h < 1) this.bit(SK + side * 0.42, mix(M.TIP[1], M.HOPPER[1] + 0.3, h) + 0.08, mix(M.TIP[2], M.HOPPER[2], h), 0.12 + rnd(i) * 0.05, i + t * 3);
        else if (r > 0) this.bit(mix(SK - 0.1, M.TIP_END[0], r), mix(M.HOPPER[1] - 0.12, M.TIP_END[1] + 0.1, r), mix(M.HOPPER[2], M.TIP_END[2], r) + side * 0.34, 0.1 + rnd(i) * 0.05, i + t * 3);
      }
      if (lift.at > 1.9) go('idle');
    }
    this.skip.visible = this.ropes[0].visible = mine.lift > 0;
    this.skip.position.set(SK, lift.y, RZ);
    this.skip.rotation.x = lift.stage === 'tip' ? -Math.sin(clamp(lift.at / 1.3) * Math.PI) * 0.5 : 0;
    this.skipCoal.visible = (lift.stage === 'load' && lift.at > 1) || lift.stage === 'up' || (lift.stage === 'tip' && lift.at < 0.4);

    // The cage: down with a shift, up again; at an alarm it stays up.
    c.at += step;
    const men = rows.length > 0 && !down, turn = (stage: typeof c.stage) => ((c.stage = stage), (c.at = 0));
    const crossed = lift.stage === 'load' && lift.side === 'L' && lift.at > 0;
    if (c.stage === 'top' && men && c.at > 6 && !crossed) {
      c.to = floorOf(rows[Math.floor(rnd(this.lift.next) * rows.length)]) + 0.05;
      turn('down');
    } else if (c.stage === 'down') {
      const u = clamp(c.at * pace * 0.8);
      c.y = mix(0.1, c.to, ease(u));
      if (u >= 1) turn('low');
    } else if (c.stage === 'low' && c.at > 5 && !crossed) turn('up');
    else if (c.stage === 'up') {
      const u = clamp(c.at * pace * 0.8);
      c.y = mix(c.to, 0.1, ease(u));
      if (u >= 1) turn('top');
    }
    this.cage.position.set(CG, c.y, RZ);
    this.riders.forEach((m, i) => {
      m.at(i * 0.42 - 0.2, 0.08, i * 0.35 - 0.2, -1.2 - i * 0.7).hold(0.1);
      m.o.visible = mine.lift > 0 && (c.stage !== 'low' || c.at < 1) && !(c.stage === 'top' && !men);
    });
    [lift.y + 1.7, c.y + 1.5].forEach((y, i) => {
      this.ropes[i].position.set(i ? CG : SK, (y + HEAD + 0.35) / 2, i ? -1.7 : -1.1);
      this.ropes[i].scale.set(1, HEAD + 0.35 - y, 1);
      this.wheels[i].rotation.z = y / 0.62;
    });
  }

  private drawYard(step: number): void {
    const { t, mine } = this, big = mine.lift >= 3;
    this.busy = Math.max(0, this.busy - step);
    this.stores[0].visible = !big;
    this.stores[1].visible = big;
    const end = M.beltEnd(big), A = M.BELT_A, running = this.busy > 0;
    if (running)
      for (let i = 0; i < 46; i++) {
        const u = mod(i / 46 + t * 0.09, 1);
        // (It runs empty from its tail on.)
        if (rnd(i * 7) < 0.25 || u < 0.9 - this.busy * 0.09 || (mine.mined < 3 && u > 0.5)) continue;
        this.bit(mix(A[0], end[0], u), mix(A[1], end[1], u) + 0.12, mix(A[2], end[2], u) + (rnd(i) - 0.5) * 0.3, 0.09 + rnd(i * 3) * 0.06, i);
      }
    // The lorry: comes, is loaded, goes.
    if (running || this.lorryAt > 0) this.lorryAt += step;
    const L = this.lorryAt;
    if (L > 14) this.lorryAt = 0;
    const lx = L < 2 ? mix(-6.6, 0, ease(L / 2)) : L > 11 ? mix(0, -6.6, ((L - 11) / 3) ** 2) : 0;
    this.lorry.position.set(M.LORRY_AT[0] + lx, M.LORRY_AT[1], M.LORRY_AT[2]);
    this.lorry.scale.setScalar(clamp((lx + 6.1) / 1.6 + 0.02));
    this.lorry.visible = L > 0 && lx > -5.9;
    this.lorryCoal.position.y = mix(0.75, 1.12, clamp((L - 2.4) / 7));
    this.lorryCoal.visible = L > 2.6;
    if (L > 2.3 && L < 9.6)
      for (let i = 0; i < 24; i++) {
        const u = mod(i / 24 + t * 1.6, 1);
        this.bit(M.SILO + (rnd(i) - 0.5) * 0.3, mix(big ? 2.1 : 1.7, 1.15, u * u), mix(big ? -2.86 : -2.98, M.LORRY_AT[2], u), 0.07 + rnd(i) * 0.05, i + t * 4);
      }
    this.yardMen[0].at(-7.2, 0.1, -1.1, -2.4).hold(0.2, L > 1 && L < 11 ? 1.6 + Math.sin(t * 3) * 0.3 : 0.2);
    this.yardMen[1].at(9.6, 0.1, -2.2, -1.3).hold(1.7 + Math.sin(t * 1.2) * 0.2);
    this.yardMen[2].at(13.6, 0.1, -1.4, -1.2).hold(0.2);
    for (const [x, y, z, r] of [[4.1, 4.9, -6.4, mine.lift ? 0.32 : 0], [9.2, 2.5, -5.7, 0.14], [12.6, 2.5, -5.8, 0.14]])
      for (let i = 0; i < 7; i++) {
        const u = mod(t * 0.16 + i / 7 + x, 1);
        this.puff(x + u * u * 1.6 + Math.sin(u * 7 + i) * 0.1, y + u * 2.4, z, r * (0.35 + u) * (1 - u * u), '#f7ebdc');
      }
    // The rest room, the mole.
    this.resting.visible = mine.rest;
    if (mine.rest) {
      this.resters[0].at(-12.95, -2.94, -0.95, -0.35).hold(0.9 + Math.max(0, Math.sin(t * 0.9)) * 0.9, 0.2);
      this.resters[1].at(-11.8, -2.94, -0.85, Math.PI + 0.5).hold(0.3, 0.8 + Math.max(0, Math.sin(t * 0.7 + 2)) * 0.8);
      this.bird.rotation.z = Math.sin(t * 1.6) * 0.06;
      this.kitty.scale.y = 1 + Math.sin(t * 1.8) * 0.05;
    }
    this.mole.visible = moleHome(mine);
    this.mole.position.y = -3.05 + ease(Math.sin(t * 0.8) * 1.4 + 0.9) * 0.12;
    this.mole.rotation.y = Math.sin(t * 0.6) * 0.4;
  }

  private drawGalleries(down: boolean): void {
    const { mine, first } = this, seen = new Set<string>();
    for (const g of mine.galleries.values()) {
      if (g.row < first * TERRITORY || g.row >= (first + WINDOW) * TERRITORY) continue;
      const key = `${g.side}${g.row}`;
      let crew = this.crews.get(key);
      if (!crew) this.crews.set(key, (crew = new Crew(this.mat, this.root, g.row + (g.side === 'R' ? 1 : 0))));
      crew.o.visible = true;
      seen.add(key);
      this.drawGallery(g, crew, down);
    }
    for (const [key, c] of this.crews)
      if (!seen.has(key)) {
        this.root.remove(c.o);
        this.crews.delete(key);
      }
  }

  private drawGallery(g: Gallery, crew: Crew, down: boolean): void {
    const { mine, t } = this, y = floorOf(g.row), dir = dirOf(g.side), edge = xAt(g.side, 0), len = lengthOf(mine, g) * S;
    const X = (d: number) => edge + dir * d, facing = (a: number) => (dir > 0 ? a : Math.PI - a);
    const face = mine.face(g) !== null, digging = !face && g.len < g.goal - 1e-6, wet = mine.flooded(g);
    const crewed = !down && !wet, manned = this.manned(g), work = crewed && manned && mine.running;
    // (Nobody waits in the dark: until the gallery gets there, those who dig are shown.)
    const men = !crewed || g.len < 0.4 ? 0 : digging ? 2 : face ? g.miner : 0;
    // The first cart stands by the bin at the shaft (`near`); up to `end` there is room behind it.
    const near = M.BIN[0] + M.BIN[1] + 0.45, end = len;
    const carts = face && !g.cutter ? Math.min(g.cart, Math.max(1, Math.floor((end - near - 0.4) / 1.02))) : 0;
    crew.fit(men, carts, face || digging ? g.fan : 0);
    const seed = g.row * 0.37, hack = (d: number, h: number, s: number, dust: string) => {
      for (let i = 0; i < 7; i++) {
        const u = mod(t * 1.25 + s + i * 0.03 - 0.95, 1), v = rnd(i + s * 9 + Math.floor(t * 1.25 + s - 0.95));
        if (u < 0.45) this.bit(X(d - u * (0.7 + v)), y + h + u * 1.4 - u * u * 6, RZ + (v - 0.5) * 1.1, 0.045 + v * 0.03, i + t * 8);
      }
      for (let i = 0; i < 4; i++) {
        const u = mod(t * 0.6 + s + i / 4, 1);
        this.puff(X(d - 0.15 - u * 0.5), y + h + u * 0.35, -0.8 - rnd(i) * 0.8, 0.07 * Math.sin(u * Math.PI), dust);
      }
    };
    crew.men.forEach((m, i) => {
      if (i >= men) return;
      const behind = i > 1 ? 0.95 : 0, cut = g.cutter && !digging ? 2.9 : 0;
      m.at(X(Math.max(0.3, len - 0.5 - behind - cut)), y + 0.02, [-0.5, -2.0, -0.85, -1.75][i], facing(0));
      if (digging || work) {
        m.work(t, seed + i * 0.45);
        if (!cut) hack(len - 0.12, 0.75, seed + i * 0.45, digging ? '#c9a06d' : '#d9a06a');
      } else m.hold(0.15);
    });

    // The carts go to the shaft and back, all together.
    const far = Math.max(near, end - 1.4 - (carts - 1) * 1.02), way = (far - near) / 2.1;
    const T = 1.4 * carts + 2.4 + 2 * way, u = work ? mod(t + seed * 11, T) : 1.4 * carts + way + 1, tipT = 1.4 * carts;
    const out = clamp((u - tipT) / Math.max(0.01, way)), back = clamp((u - (T - way)) / Math.max(0.01, way));
    const d = u < tipT ? near : mix(near, far, u > T - way ? 1 - ease(back) : ease(out)), moving = work && far - near > 0.05 && ((out > 0 && out < 1) || back > 0);
    let filled = 0;
    crew.carts.forEach((c, i) => {
      if (i >= carts) return;
      const v = (u - i * 1.4) / 1.4, tip = v > 0 && v < 1 ? Math.sin(ease(v) * Math.PI) * 1.05 : 0;
      const full = !manned ? 0 : u < tipT ? 1 - ease((v - 0.25) / 0.35) : u < tipT + way ? 0 : clamp(((u - tipT - way) / 2.4) * carts - (carts - 1 - i));
      // The first one tips into the bin, those behind it sideways on the belt.
      const side = i > 0, at = d + i * 1.02;
      c.o.position.set(X(side ? at : at - Math.sin(tip) * 0.1), y + 0.05 + Math.sin(tip) * 0.5, side ? RZ - Math.sin(tip) * 0.1 : RZ);
      c.o.rotation.set(side ? tip : 0, 0, side ? 0 : tip * dir);
      c.heap.visible = full > 0.05;
      c.heap.position.y = -0.22 * (1 - full);
      if (tip > 0.3)
        for (let j = 0; j < 10; j++) {
          const q = clamp(v * 1.7 - 0.25 - rnd(j) * 0.6);
          if (q > 0 && q < 1) this.bit(X(side ? at : mix(near - 0.72, near - 0.86, q)) + (rnd(j) - 0.5) * (side ? 0.7 : 0.3), y + mix(0.62, side ? 0.42 : 0.24, q), RZ + (side ? mix(0.6, M.BELT_Z, q) : (rnd(j * 3) - 0.5) * 0.5), 0.08 + rnd(j) * 0.05, j + t * 6);
        }
      if (tip > 0.3 && v < 0.75) filled += this.step * 0.9;
    });
    // Along the belt, from the cart that is being tipped to the bin.
    const tipped = Math.floor(u / 1.4);
    if (work && u < tipT && tipped > 0)
      for (let j = 0; j < 9 * tipped; j++) {
        const q = mod(j / (9 * tipped) + t * (0.9 / tipped), 1);
        this.bit(X(mix(near + tipped * 1.02, near - 0.6, q)), y + 0.44, RZ + M.BELT_Z + (rnd(j) - 0.5) * 0.14, 0.075, j);
      }
    const key = `${g.side}${g.row}`, bin = clamp((this.bins.get(key) ?? (manned ? 0.7 : 0)) + filled);
    if (face) this.bins.set(key, bin);
    if (g.cutter && work) filled += this.step * 0.25;
    crew.bin.visible = carts > 0 || (face && g.cutter > 0);
    crew.bin.position.set(edge, y, RZ);
    crew.bin.rotation.y = dir > 0 ? 0 : Math.PI;
    // (The left side is turned round: its belt lies on the other side of the bin's own axis.)
    crew.bin.scale.z = crew.bin.rotation.y ? -1 : 1;
    crew.belt.visible = carts > 1;
    crew.belt.position.x = M.BIN[0] + M.BIN[1] - 0.06;
    crew.belt.scale.x = Math.max(0.1, (carts - 1) * 1.02 + 0.75);
    crew.binCoal.visible = bin > 0.08;
    crew.binCoal.position.y = -0.2 * (1 - bin);
    // Loading them.
    if (work && carts && u > tipT + way && u < T - way)
      for (let i = 0; i < 6; i++) {
        const q = mod(t * 0.9 + i / 6, 1);
        this.bit(X(mix(len - 0.4, d + (carts - 1) * 1.02, q)), y + 0.4 + Math.sin(q * Math.PI) * 0.7 + q * 0.3, RZ, 0.075, i + t * 5);
      }
    const last = d + (carts - 1) * 1.02, pull = carts > 0 && crewed;
    crew.engine.visible = crew.driver.o.visible = pull && g.engine > 0 && last + 1.6 < end;
    crew.pusher.o.visible = pull && !g.engine && last + 0.95 < end;
    if (g.engine) {
      crew.engine.position.set(X(last + 1.08), y + 0.05, RZ);
      crew.engine.rotation.y = dir > 0 ? 0 : Math.PI;
      if (crew.driver.o.visible) crew.driver.at(X(last + 1.38), y + 0.2, RZ, facing(Math.PI)).hold(1.1);
    } else if (crew.pusher.o.visible) {
      const outward = u >= tipT && u < tipT + way;
      crew.pusher.at(X(last + 0.78), y + 0.05, RZ, facing(outward ? 0 : Math.PI)).hold(outward ? -0.9 : 1.35);
      if (moving) crew.pusher.walk(t);
    }

    // The cutting machine.
    crew.cutter.visible = face && g.cutter > 0;
    crew.feed.visible = crew.cutter.visible;
    if (crew.cutter.visible) {
      crew.feed.position.set(edge, y, RZ);
      crew.feed.rotation.y = dir > 0 ? 0 : Math.PI;
      crew.feedFlat.scale.x = Math.max(0.05, len - 2.7 - M.FLOOR_BELT.x);
      const on = work && !g.broken.cutter, cx = len - 1.95, sw = on ? Math.sin(t * 0.9) * 0.36 + 0.24 : -0.1;
      crew.cutter.position.set(X(cx + (on ? Math.sin(t * 0.45) * 0.06 : 0)), y + (on ? Math.abs(Math.sin(t * 24)) * 0.012 : 0), -1.2);
      crew.cutter.rotation.y = dir > 0 ? 0 : Math.PI;
      crew.boom.rotation.z = sw;
      if (on) crew.drum.rotation.z = -t * 9;
      if (on) {
        const bd = cx + 0.6 + Math.cos(sw) * 1.15 + 0.3, by = y + 0.72 + Math.sin(sw) * 1.15;
        for (let i = 0; i < 22; i++) {
          const q = mod(t * 1.5 + i / 22, 1);
          this.bit(X(bd - q * (0.4 + rnd(i) * 0.7)), Math.max(y + 0.06, by + q * 0.9 * rnd(i * 3) - q * q * 1.9), -1.2 + (rnd(i * 5) - 0.5) * 1.2, 0.05 + rnd(i) * 0.05, i + t * 7);
        }
        for (let i = 0; i < 10; i++) {
          const q = mod(t * 0.5 + i / 10, 1);
          this.puff(X(bd - 0.1 - q * 0.9), by + q * 0.5, -1.2 + (rnd(i) - 0.5) * 1.3, 0.12 * Math.sin(q * Math.PI), '#c99468');
        }
        // Under the machine and along its belt, up over the bin's rim.
        const { x: foot, y: low, top } = M.FLOOR_BELT, from = cx - 0.7, to = M.BIN[0] + M.BIN[1] - 0.25, n = Math.min(60, Math.round((from - to) * 4));
        for (let i = 0; i < n; i++) {
          const v = from - mod(t * 0.75 + (i / n) * (from - to), from - to);
          this.bit(X(v), y + (v > foot ? low : mix(top, low, clamp((v - to) / (foot - to)))) + 0.08, RZ + (rnd(i) - 0.5) * 0.24, 0.07 + rnd(i * 3) * 0.035, i);
        }
      }
    }
    crew.fans.forEach((f, i) => {
      f.position.set(X(0.95 + i * 2.6), y + 1.12, BACK + 0.4);
      if (i >= g.broken.fan && !wet) crew.wheels[i].rotation.x = t * 11;
    });
    // Ruined machines smoke a little.
    if ((g.broken.cutter || g.broken.fan || g.broken.engine) && !wet)
      for (let i = 0; i < 5; i++) {
        const q = mod(t * 0.3 + i / 5, 1);
        this.puff(X((g.broken.cutter ? len - 2.2 : 0.95) + Math.sin(i + q * 4) * 0.1), y + 0.9 + q * 0.5, -1.1, 0.12 * Math.sin(q * Math.PI), '#5a5458');
      }
  }

  /** Pumps along the shaft's back wall (one every few rows), their pipe up to the grass. */
  private drawPumps(): void {
    const { mine } = this, depth = Math.max(1, Math.round(mine.shaft * 2) / 2), sign = `${mine.pumps}|${depth}`;
    if (sign !== this.pumpSign) {
      this.pumpSign = sign;
      for (const p of this.pumps) this.root.remove(p);
      if (this.riser) {
        this.root.remove(this.riser);
        this.riser.children.forEach((m) => (m as THREE.Mesh).geometry.dispose());
        this.riser = null;
      }
      const lowest = -depth * S + 0.05;
      this.pumps = Array.from({ length: mine.pumps }, (_, i) => {
        const p = model(this.mat, M.pump(), this.root);
        // (Every 8 rows, the spare ones above each other at the bottom.)
        p.position.set(-3, Math.max(lowest + (i % 3) * 0.95, Math.min(-2, lowest + Math.floor(i / 3) * 8 * S)), BACK + 0.55);
        return p;
      });
      if (mine.pumps) {
        const h = -lowest + 0.6;
        this.riser = model(this.mat, M.riser(h), this.root);
        this.riser.position.set(-3.38, lowest + 0.3, BACK + 0.42);
      }
    }
    if (mine.water > 0.02) this.pumps.forEach((p, i) => (p.rotation.z = Math.sin(this.t * 26 + i) * 0.02));
  }

}

const ROPE = new THREE.MeshStandardMaterial({ color: '#2f333a' });
const ROPE_G = new THREE.BoxGeometry(0.035, 1, 0.035);
const LUMP_G = new THREE.IcosahedronGeometry(1, 0);
const PLANE_G = new THREE.PlaneGeometry(S - 0.1, S - 0.1);

/** Yellow and black sill of a landing. */
function stripes(k: Parameters<typeof M.prop>[0], x: number, y: number): void {
  for (let i = 0; i < 6; i++) k.box(i % 2 ? '#2f333a' : '#efc04a', [x, y + 0.015, -0.15 - i * 0.36], [0.16, 0.04, 0.36]);
}

function glowTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,0.75)');
  r.addColorStop(0.35, 'rgba(255,255,255,0.22)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
