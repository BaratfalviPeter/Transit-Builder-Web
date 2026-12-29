/**
 * TownStage — the 3D scene of the city's inside, plain three.js: it is given
 * the town (sim/town.ts) and draws it every frame; it never changes it.
 *
 * The roads are one sheet, laid anew when a road changes; homes, trees and
 * cars are instanced; the places are models of their own.
 */

import * as THREE from 'three';
import { rnd } from '../render/modelKit';
import { MAT, Swarm, clamp, ease, model } from '../factory/FactoryStage';
import { DIR, HALL, HOME_LEVELS, KINDS, Land, PLACE_SIZES, TH, TW, cell, cellX, cellZ, inTown, type Home, type Place, type TownSim } from '../sim/town';
import { drawPose, type Fly } from '../sim/townTraffic';
import { GRASS, OX, OZ, WATER_Y, flyLine, flySheet, landSheet, roadSheet, wx, wz } from './ground';
import * as M from './models';
import { TransitStage } from './TransitStage';
import { Ways } from './ways';
import { CityShow } from './CityShow';
import { Districts } from './districts';
import { Flows } from './flows';

/** What the mouse is about to do. */
export interface Mark {
  tone: 'ok' | 'bad';
  cells: number[];
  /** A fast road about to be built. */
  fly?: { a: number; b: number };
}

const ROOF: Record<string, string> = { market: '#d9614c', office: '#5a92c9', works: '#e9b04a', school: '#64a86f', cinema: '#9b78c2' };
/** Mixed towns: cars and people in all sorts of colours. */
const CARS = ['#c9584a', '#4f83b5', '#e0b04c', '#f1ece0', '#6c9a72', '#5b6270', '#a9b4bd', '#8d6f9e'];
const SHEET = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
const FLAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
const WATER = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.05 });
const tone = (color: string, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
const MARK = { ok: tone('#3aa98a', 0.42), bad: tone('#e2543d', 0.45) };
const GHOST = new THREE.MeshBasicMaterial({ color: '#ffd58d', transparent: true, opacity: 0.65, side: THREE.DoubleSide });
const LAMP = { go: '#4fd07f', stop: '#f2543f', off: '#6b6f73' };
const TREES = 260, FOOT = 0.024, MARKS = 160;
/** Days a new home of a planned town is a building site. */
const SITE_DAYS = 2.2;

/** Between two angles, the short way round. */
const turn = (a: number, b: number, u: number): number => a + (((((b - a) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) * u;

interface Shown {
  o: THREE.Group;
  key: string;
  at: number;
}

export class TownStage {
  readonly root = new THREE.Group();
  /** Seconds since it was opened. */
  time = 0;
  private readonly roads = new THREE.Mesh(new THREE.BufferGeometry(), FLAT);
  private readonly flies = new THREE.Mesh(new THREE.BufferGeometry(), SHEET);
  private readonly ghost = new THREE.Mesh(new THREE.BufferGeometry(), GHOST);
  private readonly marks: Record<Mark['tone'], THREE.InstancedMesh>;
  readonly grid: THREE.LineSegments;
  private readonly homes: Swarm[][] = [];
  private readonly roofs: Swarm[] = [];
  private readonly trees: Swarm[];
  private readonly bushes: Swarm;
  private readonly paint: Swarm;
  private readonly rest: Swarm;
  private readonly vans: Swarm;
  private readonly islands: Swarm;
  private readonly posts: Swarm;
  private readonly rails: Swarm;
  private readonly pillars: Swarm;
  private readonly lamps: THREE.InstancedMesh;
  private readonly places = new Map<number, Shown>();
  private readonly gates = new Map<number, THREE.Group>();
  /** When a home was first seen / last grew here (for popping up), and which way it faces. */
  private readonly seen = new Map<number, { level: number; at: number; a: number }>();
  private readonly green: Array<{ c: number; x: number; z: number; s: number; look: number }> = [];
  /** Who goes where, over a home or a place. */
  readonly ways: Ways;
  readonly transit: TransitStage;
  /** The town hall, the building site, the holiday. */
  readonly show: CityShow;
  /** Which districts people want to get between. */
  readonly flows: Flows;
  private readonly districts: Districts;
  private laid = -1;
  private stood = '';
  private readonly geometry: THREE.BufferGeometry[] = [];

  constructor(private readonly town: TownSim, light: boolean) {
    const root = this.root;
    const { land, water } = landSheet(town);
    this.geometry.push(land, water);
    const ground = new THREE.Mesh(land, SHEET);
    ground.receiveShadow = true;
    root.add(ground, new THREE.Mesh(water, WATER));
    this.roads.receiveShadow = this.flies.receiveShadow = this.flies.castShadow = true;
    this.ghost.visible = false;
    root.add(this.roads, this.flies, this.ghost);

    const sky = new THREE.HemisphereLight('#fff6e6', '#cfcf9a', 1.5);
    root.add(sky);
    const sun = new THREE.DirectionalLight('#ffe2b8', 2.5);
    sun.position.set(-26, 40, 22);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(light ? 2048 : 4096);
    Object.assign(sun.shadow.camera, { left: -31, right: 31, top: 24, bottom: -24, near: 5, far: 95 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    root.add(sun);

    const swarm = (g: Parameters<typeof model>[0], max: number) => new Swarm(g, max, root);
    for (let l = 1; l <= HOME_LEVELS; l++) {
      this.homes.push(Array.from({ length: M.LOOKS }, (_, k) => swarm(M.homeBody(l, k), 90)));
      this.roofs.push(swarm(M.homeRoof(l), 220));
    }
    this.trees = [0, 1, 2].map((k) => swarm(M.treeModel(k), TREES + 120));
    this.bushes = swarm(M.bush(), TREES);
    this.paint = swarm(M.carPaint(), 320);
    this.rest = swarm(M.carRest(), 320);
    this.vans = swarm(M.van(), 24);
    this.islands = swarm(M.island(), 24);
    this.posts = swarm(M.post(), 60);
    this.rails = swarm(M.bridgeRail(), 90);
    this.pillars = swarm(M.pillar(), 90);
    this.lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), 400);
    this.lamps.frustumCulled = false;
    this.lamps.setColorAt(0, new THREE.Color());
    root.add(this.lamps);

    const tiles = (t: Mark['tone']) => {
      const m = new THREE.InstancedMesh(M.TILE_GEO, MARK[t], MARKS);
      m.frustumCulled = false;
      m.count = 0;
      root.add(m);
      return m;
    };
    this.marks = { ok: tiles('ok'), bad: tiles('bad') };
    const line: number[] = [], y = 0.01;
    for (let x = 0; x <= TW; x++) line.push(OX - 0.5 + x, y, OZ - 0.5, OX - 0.5 + x, y, OZ - 0.5 + TH);
    for (let z = 0; z <= TH; z++) line.push(OX - 0.5, y, OZ - 0.5 + z, OX - 0.5 + TW, y, OZ - 0.5 + z);
    this.grid = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(line, 3)), new THREE.LineBasicMaterial({ color: '#fffbe8', transparent: true, opacity: 0.22 }));
    this.grid.visible = false;
    root.add(this.grid);

    this.ways = new Ways(town, root);
    this.transit = new TransitStage(town, root);
    this.show = new CityShow(town, root, sky, sun);
    this.districts = new Districts(town, root);
    this.flows = new Flows(town, root);
    this.plant();
  }

  /** Trees and bushes: in groups, thicker towards the edges. */
  private plant(): void {
    for (let i = 0; i < 3000 && this.green.length < TREES; i++) {
      const x = rnd(i) * (TW + 2) - 1.5, z = rnd(i + 5000) * (TH + 2) - 1.5, cx = Math.round(x), cz = Math.round(z);
      const wood = Math.sin(x * 0.42 + 1) + Math.sin(z * 0.5 + x * 0.2) + rnd(i + 9000) * 1.6, mid = Math.hypot((x - HALL[0]) / 1.35, z - HALL[1]);
      if (wood < 1.55 - Math.min(0.7, mid / 30)) continue;
      const on = inTown(cx, cz) ? cell(cx, cz) : -1;
      if (on >= 0 && this.town.land[on] !== Land.Grass) continue;
      // (Clear of the river's banks.)
      if (on >= 0 && [-1, 1].some((d) => inTown(cx + d, cz) && this.town.land[on + d] === Land.Water && Math.abs(cx + d - x) < 0.95)) continue;
      this.green.push({ c: on, x: x + OX, z: z + OZ, s: 0.75 + rnd(i + 200) * 0.55, look: rnd(i + 300) < 0.18 ? 3 : Math.floor(rnd(i + 400) * 3) });
    }
  }

  /** Which way a building at the end of a road faces. */
  private faces(h: Home): number {
    const m = this.town.arms[h.at];
    for (let d = 0; d < 8; d++) if (m & (1 << d)) return Math.atan2(DIR[d][0], DIR[d][1]);
    return ((h.look % 4) * Math.PI) / 2;
  }

  /** A point on the ground under a ray, in cells (whole numbers: the middles). */
  hit(ray: THREE.Ray): { x: number; z: number } | null {
    const p = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    return p && { x: p.x - OX, z: p.z - OZ };
  }

  setMark(mark: Mark | null): void {
    const m4 = new THREE.Matrix4();
    for (const t of ['ok', 'bad'] as const) {
      const cells = mark?.tone === t ? mark.cells : [], m = this.marks[t];
      cells.slice(0, MARKS).forEach((c, i) => m.setMatrixAt(i, m4.makeTranslation(wx(c), 0.045, wz(c))));
      m.count = Math.min(MARKS, cells.length);
      m.instanceMatrix.needsUpdate = true;
    }
    this.ghost.visible = !!mark?.fly;
    if (mark?.fly) {
      const { a, b } = mark.fly, dir = (p: number, q: number) => (Math.round(Math.atan2(cellZ(q) - cellZ(p), cellX(q) - cellX(p)) / (Math.PI / 4)) + 8) % 8;
      this.ghost.geometry.dispose();
      this.ghost.geometry = flySheet([{ a, b, da: dir(a, b), db: dir(b, a), len: 0 }]);
    }
  }

  // ------------------------------------------------------------------ what changes seldom

  private layRoads(): void {
    const t = this.town;
    this.roads.geometry.dispose();
    this.roads.geometry = roadSheet(t);
    this.flies.geometry.dispose();
    this.flies.geometry = flySheet(t.flies);
    this.rails.clear();
    this.islands.clear();
    this.posts.clear();
    this.pillars.clear();
    for (let c = 0; c < t.arms.length; c++) {
      if (!t.arms[c] || t.land[c] !== Land.Water) continue;
      const d = [0, 1, 2, 3, 4, 5, 6, 7].find((k) => t.arms[c] & (1 << k))!, a = Math.atan2(-DIR[d][1], DIR[d][0]);
      this.rails.put(wx(c), 0, wz(c), a);
      // (A slanting bridge needs one between two cells, too.)
      if (d % 2) this.rails.put(wx(c) + DIR[d][0] / 2, 0, wz(c) + DIR[d][1] / 2, a);
    }
    for (const r of t.rounds) this.islands.put(wx(r.at), 0, wz(r.at), 0, 0.64);
    for (const c of t.lights) {
      const [x, z] = this.corner(c);
      this.posts.put(x, FOOT, z);
    }
    for (const f of t.flies) this.standFly(f);
    for (const s of [this.rails, this.islands, this.posts, this.pillars]) s.done();
  }
  /** Pillars under a fast road, not in the middle of a street. */
  private standFly(f: Fly): void {
    const way = flyLine(f);
    let last = way[0];
    for (const p of way) {
      const far = Math.hypot(p[0] - last[0], p[2] - last[2]);
      const x = Math.round(p[0] - OX), z = Math.round(p[2] - OZ), c = inTown(x, z) ? cell(x, z) : -1;
      if (p[1] < 0.5 || far < 1.8 || c < 0 || this.town.arms[c] || this.town.isEnd(c)) continue;
      last = p;
      const foot = this.town.land[c] === Land.Water ? WATER_Y : 0;
      this.pillars.put(p[0], foot, p[2], 0, 1, undefined, p[1] - foot);
    }
  }
  /** A free corner of a crossing, for the light. */
  private corner(c: number): [number, number] {
    const m = this.town.allArms(c), d = [7, 1, 3, 5].find((k) => !(m & (1 << k))) ?? 7;
    return [wx(c) + DIR[d][0] * 0.43, wz(c) + DIR[d][1] * 0.43];
  }

  private plantAgain(): void {
    const t = this.town;
    for (const s of [...this.trees, this.bushes]) s.clear();
    for (const g of this.green) {
      if (!t.founded && CityShow.keepsFree(g.x, g.z)) continue;
      if (g.c >= 0 && (t.arms[g.c] || t.isEnd(g.c) || t.transit.taken(g.c) || t.land[g.c] !== Land.Grass)) continue;
      // (Not over a road or a wall next to it.)
      if (g.c >= 0 && [0, 1, 2, 3, 4, 5, 6, 7].some((d) => {
        const n = t.to(g.c, d);
        return n >= 0 && (t.arms[n] || t.isEnd(n) || t.transit.taken(n)) && Math.max(Math.abs(wx(n) - g.x), Math.abs(wz(n) - g.z)) < 0.74;
      })) continue;
      (this.trees[g.look] ?? this.bushes).put(g.x, 0, g.z, g.s * 9, g.look === 3 ? g.s * 1.3 : g.s);
    }
    // The rows of an avenue, where no tram runs yet.
    for (const [c, axis] of t.greens) {
      if (t.arms[c] || t.transit.taken(c)) continue;
      const odd = (axis ? cellZ(c) : cellX(c)) % 2;
      this.trees[odd ? 0 : 1].put(wx(c), 0, wz(c), c * 7, 0.72);
    }
    for (const s of [...this.trees, this.bushes]) s.done();
  }

  private setPlaces(): void {
    const t = this.town;
    for (const p of t.places) {
      const key = `${p.kind} ${p.site ? 'site' : p.size}`, old = this.places.get(p.id);
      if (old?.key === key) continue;
      if (old) this.root.remove(old.o);
      const o = model(p.site ? M.siteModel(p.kind) : M.placeModel(p.kind, Math.min(PLACE_SIZES, p.size)), this.root), [x, z] = middle(p);
      o.position.set(x, 0, z);
      o.rotation.y = (-p.rot * Math.PI) / 2;
      this.places.set(p.id, { o, key, at: this.time });
    }
    for (const [id, s] of this.places)
      if (!t.places.some((p) => p.id === id)) {
        this.root.remove(s.o);
        this.places.delete(id);
      }
    for (const g of t.gates) {
      if (this.gates.has(g.at)) continue;
      const o = model(M.gate(), this.root);
      o.position.set(wx(g.at), 0, wz(g.at));
      o.rotation.y = g.side === 'N' || g.side === 'S' ? Math.PI / 2 : 0;
      this.gates.set(g.at, o);
    }
  }

  // ------------------------------------------------------------------ every frame

  frame(dt: number): void {
    const t = this.town, step = Math.min(dt, 0.1), first = this.laid < 0;
    this.time += step;
    const stood = `${t.founded} ${t.homes.length} ${t.places.map((p) => (p.site ? 0 : p.size)).join()} ${t.gates.length} ${t.districts} ${t.resting} ${t.transit.version}`;
    if (this.laid !== t.roads || this.stood !== stood) {
      if (this.laid !== t.roads) this.layRoads();
      this.laid = t.roads;
      this.stood = stood;
      this.setPlaces();
      this.plantAgain();
      this.show.stand();
      this.districts.stand();
    }
    this.putHomes(step, first);
    for (const s of this.places.values()) s.o.scale.setScalar(first ? 1 : pop(this.time - s.at));
    if (first) for (const s of this.places.values()) s.at = -9;
    this.putCars();
    this.putLamps();
    this.show.frame(step);
    this.ways.frame(step);
    this.transit.frame(step, clamp((performance.now() - t.steppedAt) / t.stepGap), (home, id) => this.tint(home, id));
    this.flows.frame(step);
  }

  private roof(h: Home): string {
    if (h.kind) return ROOF[h.kind];
    const { roofs } = this.town.natureOf(this.town.zone[h.at])!;
    return roofs[(h.look * 5 + h.id) % roofs.length];
  }
  /** The colour of somebody from a home (their car). */
  private tint(h: Home, n: number): string {
    return h.kind ? ROOF[h.kind] : CARS[(n * 5 + h.id) % CARS.length];
  }
  private putHomes(step: number, first: boolean): void {
    for (const row of this.homes) for (const s of row) s.clear();
    for (const s of this.roofs) s.clear();
    this.districts.begin();
    for (const h of this.town.homes) {
      const face = this.faces(h);
      let s = this.seen.get(h.id);
      if (!s) this.seen.set(h.id, (s = { level: h.level, at: first ? -9 : this.time, a: face }));
      if (s.level !== h.level) {
        s.level = h.level;
        s.at = this.time;
      }
      s.a = turn(s.a, face, 1 - Math.exp(-step * 9));
      // (Building goes on with the days: it stands still while the game does.)
      const age = this.town.districts && h.level === 1 && !first ? this.town.day - h.born : SITE_DAYS;
      if (s.at > -9 && age < SITE_DAYS) {
        this.districts.frame(wx(h.at), wz(h.at), s.a, age / SITE_DAYS);
        s.at = this.time;
        continue;
      }
      const k = pop(this.time - s.at), l = Math.min(HOME_LEVELS, h.level) - 1, x = wx(h.at), z = wz(h.at);
      this.homes[l][h.look % M.LOOKS].put(x, 0, z, s.a, k);
      this.roofs[l].put(x, 0, z, s.a, k, this.roof(h));
    }
    for (const row of this.homes) for (const s of row) s.done();
    for (const s of this.roofs) s.done();
    this.districts.done();
  }

  private readonly at = [0, 0, 0, 0];
  private putCars(): void {
    const t = this.town, u = clamp((performance.now() - t.steppedAt) / t.stepGap);
    for (const s of [this.paint, this.rest, this.vans]) s.clear();
    for (const c of t.traffic.cars) {
      if (c.bus) continue;
      drawPose(c, u, this.at);
      const x = this.at[0] + OX, y = this.at[1] + FOOT, z = this.at[2] + OZ, a = this.at[3];
      if (c.gate) this.vans.put(x, y, z, a);
      else {
        this.paint.put(x, y, z, a, 1, this.tint(c.home!, c.id));
        this.rest.put(x, y, z, a);
      }
    }
    for (const s of [this.paint, this.rest, this.vans]) s.done();
  }

  /** The lights: a bar over each street's stop line, green or red, and the lamp on the post. */
  private putLamps(): void {
    const t = this.town, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    let n = 0;
    const put = (x: number, y: number, z: number, a: number, size: [number, number, number], color: string) => {
      if (n >= 400) return;
      this.lamps.setMatrixAt(n, m4.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, a), new THREE.Vector3(...size)));
      this.lamps.setColorAt(n++, col.set(color));
    };
    for (const c of t.lights) {
      const m = t.allArms(c), [px, pz] = this.corner(c);
      let k = 0;
      for (let d = 0; d < 8; d++) {
        if (!(m & (1 << d)) || t.homeAt(t.to(c, d))) continue;
        const go = t.traffic.green(c, d), l = Math.hypot(...DIR[d]), dx = DIR[d][0] / l, dz = DIR[d][1] / l;
        // On the side they come in on.
        put(wx(c) + dx * 0.44 + dz * 0.17, 0.034, wz(c) + dz * 0.44 - dx * 0.17, Math.atan2(-dz, dx), [0.05, 0.012, 0.26], go ? LAMP.go : LAMP.stop);
        if (k++ < 4) put(px + dx * 0.05, 0.47 + FOOT + (go ? -0.045 : 0.045), pz + dz * 0.05, 0, [0.05, 0.05, 0.05], go ? LAMP.go : LAMP.stop);
      }
    }
    this.lamps.count = n;
    this.lamps.instanceMatrix.needsUpdate = true;
    this.lamps.instanceColor!.needsUpdate = true;
  }

  dispose(): void {
    this.ways.dispose();
    this.districts.dispose();
    this.flows.dispose();
    this.show.dispose();
    this.transit.dispose();
    for (const g of [...this.geometry, this.roads.geometry, this.flies.geometry, this.ghost.geometry, this.grid.geometry]) g.dispose();
    for (const s of [...this.homes.flat(), ...this.roofs, ...this.trees, this.bushes, this.paint, this.rest, this.vans, this.islands, this.posts, this.rails, this.pillars]) s.dispose();
    for (const m of [this.lamps, this.marks.ok, this.marks.bad]) m.dispose();
  }
}

/** The middle of a place (world). */
export function middle(p: Pick<Place, 'x' | 'z' | 'rot'>): [number, number] {
  const [w, d] = p.rot % 2 ? [2, 3] : [3, 2];
  return [p.x + (w - 1) / 2 + OX, p.z + (d - 1) / 2 + OZ];
}
/** Up out of the ground, a little too far, and back. */
function pop(t: number): number {
  const u = clamp(t / 0.55);
  return u >= 1 ? 1 : Math.max(0.01, ease(u) + Math.sin(u * Math.PI) * 0.16);
}
export { GRASS, KINDS, MAT };
