/**
 * CityShow — what the city's level looks like inside: the town hall and how it
 * rises, the empty plot and the building site before there is a city, the
 * holiday (garlands, stalls, a crowd, fireworks in the evening), and the
 * lamps: dark until the first power. Only draws; TownStage calls it.
 */

import * as THREE from 'three';
import { rnd, type Geoms } from '../render/modelKit';
import { MAT, Swarm, clamp, ease, mix, model } from '../factory/FactoryStage';
import { HALL, Land, cell, cellX, cellZ, inTown, type TownSim } from '../sim/town';
import { HOLIDAY_DAYS } from '../sim/cityLevels';
import { OX, OZ, wx, wz } from './ground';
import * as M from './models';
import { FOLK, PLOTS, SITE_STEPS, STALLS, folk, hallAt, hallTop, post, scaffold, site, spark, stall, streetLamp } from './halls';

export interface CityState {
  level: number;
  /** How far the building site is (0–1). */
  done: number;
  /** Days left of the holiday; null: none. */
  holiday: number | null;
  lit: boolean;
}

const HX = HALL[0] + OX, HZ = HALL[1] + OZ;
/** The new hall is up after so many days of the holiday. */
const RISE_DAYS = 18;
/** Seconds of evening: at the start of a holiday, and when the lamps go on for the first time. */
const FEAST = 28, LAMPS_ON = 13;
const COLORS = ['#e2543d', '#f0b53c', '#4f9fd8', '#5fb86a', '#d97ab0', '#fff0c0'];
const SPARKS = ['#ff6a5a', '#ffd05a', '#6fd0ff', '#8ff0a0', '#ff9ae0', '#fff2c0'];
const ROCKETS = 7, BURST = 95, FLIGHT = 3;
/** Shines in the dark whatever the town's own lights do. */
const BRIGHT = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
const GLOW = MAT.glow as THREE.MeshBasicMaterial;
const WIRE = new THREE.LineBasicMaterial({ color: '#4a3d36' });
const POSTS: ReadonlyArray<readonly [number, number]> = [[-1.7, -1.7], [1.7, -1.7], [1.7, 1.75], [-1.7, 1.75], [-4.45, 1.55], [4.55, 1.55], [-1.6, 4.55], [4.55, 4.55], [4.55, -1.6], [-4.55, -1.6], [-4.55, 4.55], [1.6, 4.55]];
const WIRES = [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2], [1, 3], [3, 4], [2, 5], [3, 6], [5, 7], [8, 5], [1, 8], [0, 9], [9, 4], [4, 10], [10, 6], [6, 11], [11, 7], [2, 11]] as const;
const STANDS: ReadonlyArray<readonly [number, number]> = [[-2, 2.3], [2, 2.3], [-2, 1.4], [2, 1.4], [-2, 4], [4, 2.3], [-4, 2.3], [-2, 5]];

/** Which cities have been seen without light: the lamps' first evening is shown once. */
const wasDark = new WeakSet<TownSim>();

export class CityShow {
  /** 0 day … 1 evening. */
  eve = 0;
  /** A rocket has just burst (for its sound). */
  onBang: (() => void) | null = null;
  private now: CityState | null = null;
  private evening = 0;
  private time = 0;
  private hall: THREE.Group | null = null;
  private hallLevel = 0;
  private up = 1;
  private readonly scaffold: THREE.Group;
  private plot: THREE.Group | null = null;
  private plotStep = -1;
  private crews: Swarm[] = [];
  private readonly party = new THREE.Group();
  private readonly crowd: Swarm[];
  private readonly stalls: Swarm[];
  private readonly posts: Swarm;
  private readonly bulbs: Swarm;
  private readonly wires = new THREE.LineSegments(new THREE.BufferGeometry(), WIRE);
  private readonly fire: Swarm;
  private readonly lamps: Swarm;
  private readonly pools: THREE.InstancedMesh;
  private readonly spots: Array<{ x: number; z: number; p: number }> = [];
  private readonly lampAt: Array<[number, number]> = [];
  private readonly burst: number[] = Array.from({ length: ROCKETS }, () => -1);
  private readonly day: { hemi: [number, THREE.Color]; sun: [number, THREE.Color] };
  private readonly pool = new THREE.MeshBasicMaterial({ map: glowPicture(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });

  constructor(private readonly town: TownSim, private readonly root: THREE.Object3D, private readonly hemi: THREE.HemisphereLight, private readonly sun: THREE.DirectionalLight) {
    this.day = { hemi: [hemi.intensity, hemi.color.clone()], sun: [sun.intensity, sun.color.clone()] };
    this.scaffold = model(scaffold(), root);
    this.scaffold.position.set(HX, 0, HZ);
    this.scaffold.visible = false;
    this.party.visible = false;
    root.add(this.party);
    const swarm = (g: Geoms, max: number, on: THREE.Object3D = this.party) => new Swarm(g, max, on);
    this.crowd = Array.from({ length: FOLK }, (_, i) => swarm(folk(i), 60));
    this.stalls = STALLS.map((_, i) => swarm(stall(i), 4));
    this.posts = swarm(post(), POSTS.length);
    this.bulbs = swarm(spark(), 420);
    this.fire = swarm(spark(), ROCKETS * BURST * 2);
    this.lamps = swarm(streetLamp(), 60, root);
    this.party.add(this.wires);
    this.party.traverse(brighten);
    this.pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.pool, 340);
    this.pools.frustumCulled = false;
    this.pools.visible = false;
    root.add(this.pools);
  }

  /** The city's state now. `first`: the view has just been opened. */
  set(s: CityState): void {
    const was = this.now;
    this.now = s;
    // An evening with fireworks: right after the button was pressed (a city just opened counts, too).
    if (s.holiday !== null && (was ? was.holiday === null || was.level !== s.level : s.holiday > HOLIDAY_DAYS - 4)) this.evening = FEAST;
    if (s.level && !s.lit) wasDark.add(this.town);
    else if (s.lit && s.holiday === null && wasDark.delete(this.town)) this.evening = LAMPS_ON;
    if (s.level !== this.hallLevel) {
      if (this.hall) this.root.remove(this.hall);
      this.hall = s.level ? model(hallAt(s.level), this.root) : null;
      this.hall?.position.set(HX, 0, HZ);
      this.hallLevel = s.level;
      this.up = this.rising();
    }
    const step = s.level ? -1 : Math.round(s.done * SITE_STEPS);
    if (step !== this.plotStep) {
      if (this.plot) this.root.remove(this.plot);
      for (const c of this.crews) c.dispose();
      this.crews = [];
      this.plot = step < 0 ? null : model(site(step), this.root);
      this.plot?.position.set(HX, 0, HZ);
      this.plotStep = step;
      if (this.plot && step > 0) this.crew(this.plot, step / SITE_STEPS);
    }
    this.party.visible = s.holiday !== null;
    this.stand();
  }
  /** A cell trees leave free for the plot. */
  static keepsFree(x: number, z: number): boolean {
    const X = x - HX, Z = z - HZ;
    return (Math.abs(X) < 6.8 && Z > -5 && Z < 6.8) || (X < 0 && X > -21 && Z > -0.6 && Z < 6.4);
  }

  /** How far the new hall is up (0–1). */
  private rising(): number {
    const { holiday } = this.now!;
    return holiday === null ? 1 : clamp((HOLIDAY_DAYS - holiday) / RISE_DAYS);
  }
  /** Workers and vans on the building site. */
  private crew(on: THREE.Object3D, u: number): void {
    const looks = Array.from({ length: FOLK }, (_, i) => new Swarm(folk(i), 8, on));
    for (let i = 0; i < 30; i++) {
      const [x, z] = i < PLOTS.length ? [PLOTS[i][0] + 0.5, PLOTS[i][1] + 0.42] : i < 20 ? [-7.4 + rnd(i) * 2.2, 0.6 + rnd(i + 3) * 1.6] : [rnd(i) * 4 - 2, 1.4 + rnd(i + 8) * 0.8];
      looks[i % FOLK].put(x, 0.02, z, rnd(i + 1) * 6, 0.46);
    }
    for (const l of looks) l.done();
    const vans = new Swarm(M.van(), 4, on);
    [[-7.2, 3.16, 0], [-11.4, 3.16, 0], [-14.4, 2.84, Math.PI], [-4.1, 2.84, Math.PI]].slice(0, 2 + Math.round(u * 2)).forEach(([x, z, a]) => vans.put(x, 0.03, z, a, 1.35));
    vans.done();
    this.crews = [...looks, vans];
  }

  /** Where things can stand has changed (a road, a home): set the holiday's things out again, and the lamps. */
  stand(): void {
    const t = this.town;
    const free = (x: number, z: number, road = true) => {
      const cx = Math.round(x + HALL[0]), cz = Math.round(z + HALL[1]);
      if (!inTown(cx, cz)) return false;
      const c = cell(cx, cz);
      return t.land[c] !== Land.Water && !t.isEnd(c) && !t.transit.taken(c) && (road || !t.arms[c]);
    };
    if (this.party.visible) {
      const ok = POSTS.map(([x, z]) => free(x, z)), line: number[] = [];
      this.posts.clear();
      this.bulbs.clear();
      POSTS.forEach(([x, z], i) => ok[i] && this.posts.put(HX + x, 0, HZ + z));
      WIRES.forEach(([a, b], s) => {
        if (!ok[a] || !ok[b]) return;
        const [ax, az] = POSTS[a], [bx, bz] = POSTS[b], n = Math.round(Math.hypot(bx - ax, bz - az) / 0.19);
        let last = [HX + ax, 1.12, HZ + az];
        for (let i = 1; i <= n; i++) {
          const u = i / n, p = [HX + mix(ax, bx, u), 1.12 - 1.36 * u * (1 - u), HZ + mix(az, bz, u)];
          line.push(...last, ...p);
          if (i < n) this.bulbs.put(p[0], p[1] - 0.035, p[2], 0, 1, COLORS[(i + s) % COLORS.length]);
          last = p;
        }
      });
      this.posts.done();
      this.bulbs.done();
      this.wires.geometry.dispose();
      this.wires.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
      let n = 0;
      for (const s of this.stalls) s.clear();
      for (const [x, z] of STANDS) if (n < 6 && free(x, z, false)) this.stalls[n++ % STALLS.length].put(HX + x, 0.02, HZ + z);
      for (const s of this.stalls) s.done();
      this.spots.length = 0;
      for (let i = 0; i < 700 && this.spots.length < 300; i++) {
        const x = -4.8 + rnd(i) * 9.6, z = -1.35 + rnd(i + 500) * 6.2;
        if ((Math.abs(x) < 1.55 && z < 0.65) || Math.hypot(x, z - 0.95) < 0.55 || !free(x, z)) continue;
        this.spots.push({ x: HX + x, z: HZ + z, p: rnd(i + 9) });
      }
    }
    // Lamps along the streets, at a corner nobody uses.
    this.lampAt.length = 0;
    for (let c = 0; c < t.arms.length && this.lampAt.length < 60; c++) {
      const x = cellX(c), z = cellZ(c);
      if (!t.arms[c] || t.land[c] !== Land.Grass || (x * 2 + z * 3) % 5) continue;
      const m = t.allArms(c), d = [[1, 1], [-1, 1], [-1, -1], [1, -1]].findIndex((_, k) => !(m & (1 << (k * 2 + 1))));
      if (d >= 0) this.lampAt.push([wx(c) + [1, -1, -1, 1][d] * 0.4, wz(c) + [1, 1, -1, -1][d] * 0.4]);
    }
    const m4 = new THREE.Matrix4();
    let n = 0;
    const disc = (x: number, z: number, s: number) => n < 340 && this.pools.setMatrixAt(n++, m4.makeScale(s, 1, s).setPosition(x, 0.05, z));
    for (const [x, z] of this.lampAt) disc(x, z, 3);
    for (const h of t.homes) disc(wx(h.at), wz(h.at), 1.7);
    if (this.now?.level) disc(HX, HZ + 0.5, 5);
    this.pools.count = n;
    this.pools.instanceMatrix.needsUpdate = true;
  }

  frame(step: number): void {
    const s = this.now;
    if (!s) return;
    this.time += step;
    this.evening = Math.max(0, this.evening - step);
    this.eve += ((this.evening > 0 ? 1 : 0) - this.eve) * (1 - Math.exp(-step * 1.4));
    if (this.eve < 0.004) this.eve = 0;
    this.light(s);
    if (this.hall) {
      this.up += clamp((this.rising() - this.up) * 4, -1, 1) * Math.min(1, step);
      const done = this.up > 0.985, top = hallTop(s.level);
      this.hall.scale.y = done ? 1 : 0.04 + 0.96 * ease(clamp(this.up));
      this.scaffold.visible = !done;
      this.scaffold.scale.y = top;
    }
    if (this.party.visible) this.feast();
  }

  /** Evening light, and the lamps in it. */
  private light(s: CityState): void {
    const e = this.eve, lamps = s.lit ? clamp(e * 1.6 - 0.4) : 0;
    this.hemi.intensity = this.day.hemi[0] * mix(1, 0.5, e);
    this.hemi.color.copy(this.day.hemi[1]).lerp(NIGHT, e);
    this.sun.intensity = this.day.sun[0] * mix(1, 0.28, e);
    this.sun.color.copy(this.day.sun[1]).lerp(DUSK, e);
    GLOW.color.setScalar(s.lit || !s.level ? 1 : mix(0.62, 0.16, e));
    this.pools.visible = lamps > 0.02;
    this.pool.opacity = lamps * 0.75;
    this.lamps.clear();
    if (e > 0.02 && s.level) for (const [x, z] of this.lampAt) this.lamps.put(x, 0, z, 0, Math.min(1, e * 2));
    this.lamps.done();
  }

  /** The crowd, and the fireworks while it is evening. */
  private feast(): void {
    const t = this.time;
    for (const c of this.crowd) c.clear();
    this.spots.forEach(({ x, z, p }, i) => {
      const dances = i % 3 === 0;
      this.crowd[i % FOLK].put(x + (dances ? Math.cos(t * 2 + i) * 0.05 : 0), 0.03 + Math.abs(Math.sin(t * 5 + p * 9)) * (dances ? 0.055 : 0.015), z, p * 6 + (dances ? t * 2 : 0), 0.4);
    });
    for (const c of this.crowd) c.done();
    this.fire.clear();
    if (this.eve > 0.45)
      for (let j = 0; j < ROCKETS; j++) {
        const T = t / FLIGHT + j / ROCKETS, k = Math.floor(T), u = T - k, s = k * ROCKETS + j;
        const x = HX - 6 + rnd(s) * 12, z = HZ - 3.2 - rnd(s + 3) * 3, top = 4.6 + rnd(s + 5) * 2.4;
        if (u < 0.28) {
          const v = u / 0.28;
          for (let i = 0; i < 6; i++) this.fire.put(x, top * (1 - (1 - v) ** 2) - i * 0.12, z, 0, 2 - i * 0.26, '#ffe9b0');
          continue;
        }
        if (this.burst[j] !== k) {
          this.burst[j] = k;
          this.onBang?.();
        }
        const v = (u - 0.28) / 0.72, R = (1.2 + rnd(s + 7) * 0.9) * (1 - (1 - v) ** 3), size = (1 - v * v) * Math.min(1, 0.25 + v * 7) * 2.1;
        for (let i = 0; i < BURST; i++) {
          const y = 1 - (2 * (i + 0.5)) / BURST, r = Math.sqrt(1 - y * y), a = i * 2.399, color = SPARKS[(s + (i % 5 === 0 ? 1 : 0)) % SPARKS.length];
          for (const q of [1, 0.86]) this.fire.put(x + Math.cos(a) * r * R * q, top + y * R * q - v * v * 0.9, z + Math.sin(a) * r * R * q, 0, size * (q < 1 ? 0.6 : 1), color);
        }
      }
    this.fire.done();
  }

  dispose(): void {
    GLOW.color.setScalar(1);
    for (const s of [...this.crowd, ...this.stalls, ...this.crews, this.posts, this.bulbs, this.fire, this.lamps]) s.dispose();
    this.pools.dispose();
    this.pool.map?.dispose();
    this.pool.dispose();
    this.wires.geometry.dispose();
  }
}

const NIGHT = new THREE.Color('#8f9ff0'), DUSK = new THREE.Color('#ffa07c');
function brighten(o: THREE.Object3D): void {
  if (o instanceof THREE.Mesh && o.material === MAT.glow) o.material = BRIGHT;
}
/** A soft round light on the ground. */
function glowPicture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,190,100,.42)');
  r.addColorStop(0.45, 'rgba(255,170,80,.15)');
  r.addColorStop(1, 'rgba(255,160,70,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
