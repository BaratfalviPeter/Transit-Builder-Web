/**
 * TransitStage — the buses, trams and the underground of the city's inside
 * (sim/transit.ts), drawn into TownStage's scene; and a second scene laid over
 * the picture: the lines as ribbons while one is drawn, or what is below the
 * ground, with the city dimmed. It never changes the town.
 */

import * as THREE from 'three';
import { Swarm, clamp, mix } from '../factory/FactoryStage';
import { drawPose } from '../sim/townTraffic';
import { DIR, Land, cell, cellX, cellZ, inTown, type Home, type TownSim } from '../sim/town';
import { METRO_CAR, PARTS, PARTY, TRAM_CAR, rounded, type Line, type P2, type Plan, type Ride, type Runner } from '../sim/transit';
import { OX, OZ, Sheet } from './ground';
import * as M from './models';

/** Off; the lines on the streets; below the ground. */
export type LineView = 'off' | 'lines' | 'below';
/** A line being drawn: what is there of it, and the next piece up to the pointer. */
export interface Draft {
  kind: Ride;
  color: string;
  /** Points in cells. */
  way: P2[];
  stops: number[];
  bad: boolean;
}

/** The underground is drawn this deep. */
const DEEP = -0.5, TOP = 0.024;
const BAD = '#e2543d', INK = '#27344a', IDLE = '#8b96a5';
const SHEET = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
const FLAT = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide });
const VEIL = {
  vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: 'uniform vec3 tint; uniform float much; void main() { gl_FragColor = vec4(tint, much); }',
};
type Both = [Swarm, Swarm];
/** Who goes together: where each stands, how tall. */
const FAMILY = ([[-0.026, 0, 1.15], [0.03, 0.022, 1.05], [0.012, -0.036, 0.75]] as const).slice(0, PARTY);

export class TransitStage {
  /** Drawn over the picture (its own lights). */
  readonly over = new THREE.Scene();
  /** Dims the picture; drawn before `over`. */
  readonly dim = new THREE.Scene();
  view: LineView = 'off';
  /** How far the view has come on: lines, below. */
  private lit = 0;
  private dark = 0;
  /** Where each vehicle is on the screen's side of things, for its label (world). */
  readonly heads = new Map<number, THREE.Vector3>();
  private readonly track = new THREE.Mesh(new THREE.BufferGeometry(), SHEET);
  private readonly ribbons = new THREE.Mesh(new THREE.BufferGeometry(), FLAT);
  private readonly tubes = new THREE.Mesh(new THREE.BufferGeometry(), FLAT);
  private readonly pen = new THREE.Mesh(new THREE.BufferGeometry(), FLAT);
  private readonly veil: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly bus: Both;
  private readonly tram: Swarm[];
  private readonly train: Swarm[];
  private readonly pawns: Swarm;
  private readonly deep: Swarm;
  private readonly fixed: Record<'stop' | 'platform' | 'entrance', Both>;
  private readonly masts: Swarm;
  private readonly rails: Swarm;
  private laid = '';

  constructor(private readonly town: TownSim, root: THREE.Object3D) {
    const swarm = (g: ConstructorParameters<typeof Swarm>[0], max: number, to: THREE.Object3D = root) => new Swarm(g, max, to), over = this.over;
    this.track.receiveShadow = true;
    root.add(this.track);
    this.bus = [swarm(M.busPaint(), 70), swarm(M.busRest(), 70)];
    this.tram = [swarm(M.tramPaint(TRAM_CAR), 300), ...[1, 0, -1].map((e) => swarm(M.tramRest(TRAM_CAR, e), 100))];
    this.pawns = swarm(M.pawn(), 1500);
    this.fixed = {
      stop: [swarm(M.busStopPaint(), 170), swarm(M.busStopRest(), 170)],
      platform: [swarm(M.platformPaint(), 170), swarm(M.platformRest(), 170)],
      entrance: [swarm(M.entrancePaint(), 80), swarm(M.entranceRest(), 80)],
    };
    this.masts = swarm(M.mast(), 300);
    this.rails = swarm(M.bridgeRail(), 60);

    this.veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ ...VEIL, uniforms: { tint: { value: new THREE.Color() }, much: { value: 0 } }, transparent: true, depthTest: false, depthWrite: false }));
    this.veil.frustumCulled = false;
    this.dim.add(this.veil);
    const sun = new THREE.DirectionalLight('#fff3dd', 1.6);
    sun.position.set(-10, 20, 12);
    over.add(new THREE.HemisphereLight('#ffffff', '#8fa2c0', 2.3), sun, this.ribbons, this.tubes, this.pen);
    for (const m of [this.ribbons, this.tubes, this.pen]) m.frustumCulled = false;
    this.train = [swarm(M.metroPaint(METRO_CAR), 300, over), ...[1, 0, -1].map((e) => swarm(M.metroRest(METRO_CAR, e), 100, over))];
    this.deep = swarm(M.pawn(), 1200, over);
  }

  /** Is the scene over the picture needed now? */
  get shown(): boolean {
    return this.lit > 0.01 || this.dark > 0.01;
  }

  // ------------------------------------------------------------------ what changes seldom

  /** The two tracks of a line, or one of its rails: points beside the middle. */
  private beside(l: Line, dir: 1 | -1, off: number): P2[] {
    const { track } = this.town.transit.trackFor(l), out: P2[] = [];
    for (let s = 0; s <= track.len + 1e-6; s += 0.12) {
      const [x, z, dx, dz] = track.pos(s), side = this.town.transit.sideAt(l, track.len, s, dir) + off;
      out.push([x - dz * side, z + dx * side]);
    }
    return out;
  }
  private lay(): void {
    const t = this.town, T = t.transit, sheet = new Sheet(), below = new Sheet(), lines = new Sheet();
    const band = (s: Sheet, pts: readonly P2[], half: number, color: string, y: number) => s.band(pts.map(([x, z]) => [x + OX, y, z + OZ] as const), half, color);
    for (const b of Object.values(this.fixed)) for (const s of b) s.clear();
    this.masts.clear();
    this.rails.clear();
    const put = (b: Both, x: number, z: number, a: number, color: string, y = 0) => {
      b[0].put(x + OX, y, z + OZ, a, 1, color);
      b[1].put(x + OX, y, z + OZ, a);
    };
    const buses = T.lines.filter((l) => l.kind === 'bus'), done = new Set<number>();
    for (const l of T.lines) {
      if (l.kind === 'bus') {
        l.stops.forEach((_, i) => {
          for (const dir of [1, -1] as const) {
            if (i + dir < 0 || i + dir >= l.stops.length) continue;
            const k = T.kerb(l, i, dir);
            put(this.fixed.stop, k.x, k.z, Math.atan2(-k.az, k.ax), l.color);
          }
        });
        const off = (buses.indexOf(l) - (buses.length - 1) / 2) * 0.17;
        for (let i = 1; i < l.stops.length; i++) {
          const way = t.traffic.cells(l.stops[i - 1], l.stops[i], true);
          if (!way || way.length < 2) continue;
          const pts = rounded(way.map((c): P2 => [cellX(c), cellZ(c)]), 0.5).map((p, k, a): P2 => {
            const q = a[Math.min(a.length - 1, k + 1)], r = a[Math.max(0, k - 1)], n = Math.hypot(q[0] - r[0], q[1] - r[1]) || 1;
            return [p[0] - ((q[1] - r[1]) / n) * off, p[1] + ((q[0] - r[0]) / n) * off];
          });
          band(lines, pts, 0.12, '#ffffff', 0.05);
          band(lines, pts, 0.08, l.color, 0.055);
        }
      } else {
        const { track, at } = T.trackFor(l), mid = track.pts;
        if (l.kind === 'tram') {
          for (const [half, color, y] of [[0.43, '#a9bd78', 0.013], [0.37, '#b9d083', 0.016]] as const) band(sheet, mid, half, color, y);
          for (const dir of [1, -1] as const) for (const o of [-0.055, 0.055]) band(sheet, this.beside(l, dir, o), 0.011, '#6d7278', 0.031);
          l.way.forEach((c, i) => {
            if (t.land[c] !== Land.Water) return;
            const o = l.way[i + 1] ?? l.way[i - 1], d = t.dirOf(c, o);
            this.rails.put(cellX(c) + OX, 0, cellZ(c) + OZ, Math.atan2(-DIR[d][1], DIR[d][0]));
          });
          for (let s = 0.9; s < track.len; s += 1.8) {
            const [x, z, dx, dz] = track.pos(s), c = inTown(Math.round(x), Math.round(z)) ? cell(Math.round(x), Math.round(z)) : -1;
            if (c >= 0 && !t.arms[c] && t.land[c] === Land.Grass && !at.some((a) => Math.abs(a - s) < 0.7)) this.masts.put(x + OX, 0, z + OZ, Math.atan2(-dz, dx));
          }
          at.forEach((s) => {
            const [x, z, dx, dz] = track.pos(s);
            for (const e of [1, -1]) put(this.fixed.platform, x - dz * e * 0.4, z + dx * e * 0.4, Math.atan2(-dz * e, dx * e), l.color);
          });
          band(lines, mid, 0.2, '#ffffff', 0.05);
          band(lines, mid, 0.14, l.color, 0.055);
        } else {
          for (const c of l.stops) if (!done.has(c)) {
            done.add(c);
            put(this.fixed.entrance, cellX(c), cellZ(c), 0, l.color, 0.004);
          }
          band(below, mid, 0.6, '#ffffff', DEEP - 0.06);
          band(below, mid, 0.52, l.color, DEEP - 0.05);
          const way = l.stops.map((c): P2 => [cellX(c), cellZ(c)]);
          band(lines, way, 0.16, '#ffffff', 0.04);
          band(lines, way, 0.1, l.color, 0.045);
        }
      }
      for (const c of l.stops) {
        lines.disc(cellX(c) + OX, 0.06, cellZ(c) + OZ, 0.34, l.color);
        lines.disc(cellX(c) + OX, 0.065, cellZ(c) + OZ, 0.23, '#ffffff');
      }
    }
    // Stops no line goes to yet.
    for (const s of T.stops) {
      if (T.served(s)) continue;
      const x = cellX(s.at), z = cellZ(s.at), m = t.allArms(s.at), street = m & 0x55 ? (m & 0x44 ? 2 : 0) : m & 0x22 ? 1 : 3;
      const [ax, az] = DIR[s.kind === 'bus' ? street : Math.max(0, s.axis)], n = Math.hypot(ax, az), dx = ax / n, dz = az / n;
      if (s.kind === 'metro') {
        put(this.fixed.entrance, x, z, 0, IDLE, 0.004);
        below.disc(x + OX, DEEP - 0.045, z + OZ, 1.15, '#ffffff');
        below.disc(x + OX, DEEP - 0.04, z + OZ, 1.02, IDLE);
      } else {
        if (s.kind === 'tram') {
          const along = (o: number, e: number): P2 => [x + dx * e - dz * o, z + dz * e + dx * o];
          for (const [half, color, y] of [[0.43, '#a9bd78', 0.013], [0.37, '#b9d083', 0.016]] as const) band(sheet, [along(0, -0.5), along(0, 0.5)], half, color, y);
          for (const side of [-0.17, 0.17]) for (const o of [-0.055, 0.055]) band(sheet, [along(side + o, -0.5), along(side + o, 0.5)], 0.011, '#6d7278', 0.031);
        }
        const [b, off] = s.kind === 'bus' ? [this.fixed.stop, 0.49] : [this.fixed.platform, 0.4];
        for (const e of [1, -1]) put(b, x - dz * e * off, z + dx * e * off, Math.atan2(-dz * e, dx * e), IDLE);
      }
      lines.disc(x + OX, 0.06, z + OZ, 0.34, IDLE);
      lines.disc(x + OX, 0.065, z + OZ, 0.23, '#ffffff');
    }
    // Stations over the tubes, the tracks over both.
    for (const l of T.lines) if (l.kind === 'metro') {
      for (const c of l.stops) {
        below.disc(cellX(c) + OX, DEEP - 0.045, cellZ(c) + OZ, 1.15, '#ffffff');
        below.disc(cellX(c) + OX, DEEP - 0.04, cellZ(c) + OZ, 1.02, '#f3e9d3');
      }
    }
    for (const l of T.lines) if (l.kind === 'metro') for (const dir of [1, -1] as const) band(below, this.beside(l, dir, 0), 0.075, INK, DEEP - 0.02);
    for (const b of Object.values(this.fixed)) for (const s of b) s.done();
    this.masts.done();
    this.rails.done();
    for (const [m, s] of [[this.track, sheet], [this.ribbons, lines], [this.tubes, below]] as const) {
      m.geometry.dispose();
      m.geometry = s.build();
    }
  }

  setDraft(d: Draft | null): void {
    const s = new Sheet(), y = d?.kind === 'metro' ? DEEP + 0.45 : 0.08;
    if (d) {
      const color = d.bad ? BAD : d.color;
      if (d.way.length > 1) {
        const pts = rounded(d.way, 0.5).map(([x, z]) => [x + OX, y, z + OZ] as const);
        s.band(pts, 0.24, '#ffffff');
        s.band(pts, 0.17, color, 0.006);
      }
      for (const c of d.stops) {
        s.disc(cellX(c) + OX, y + 0.01, cellZ(c) + OZ, 0.42, color);
        s.disc(cellX(c) + OX, y + 0.016, cellZ(c) + OZ, 0.29, '#ffffff');
      }
    }
    this.pen.geometry.dispose();
    this.pen.geometry = s.build();
  }

  // ------------------------------------------------------------------ every frame

  /** `u`: how far between the last two steps in time. */
  frame(dt: number, u: number, tint: (home: Home, id: number) => string): void {
    const t = this.town, T = t.transit, k = 1 - Math.exp(-dt * 9);
    const key = `${T.version} ${t.roads}`;
    if (this.laid !== key) {
      this.laid = key;
      this.lay();
    }
    this.lit = mix(this.lit, this.view === 'lines' ? 1 : 0, k);
    this.dark = mix(this.dark, this.view === 'below' ? 1 : 0, k);
    const deep = this.dark > this.lit, veil = this.veil.material.uniforms;
    (veil.tint.value as THREE.Color).set(deep ? '#101b2e' : '#efeee2');
    veil.much.value = deep ? this.dark * 0.66 : this.lit * 0.42;
    this.ribbons.visible = !deep && this.lit > 0.4;
    this.tubes.visible = deep && this.dark > 0.4;

    for (const s of [...this.bus, ...this.tram, ...this.train, this.pawns, this.deep]) s.clear();
    for (const id of this.heads.keys()) if (!T.runners.some((v) => v.id === id)) this.heads.delete(id);
    for (const v of T.runners) this.put(v, u, deep);
    for (const r of T.riders) {
      if (r.state === 'ride') continue;
      const x = mix(r.wx, r.x, u), z = mix(r.wz, r.z, u), color = tint(r.home, r.id);
      const l = r.state === 'wait' ? T.lines.find((o) => o.id === r.legs[r.leg].line) : undefined;
      if (l?.kind === 'metro') {
        if (this.tubes.visible) {
          const [bx, bz] = T.below(r, l);
          for (const [ox, oz, h] of FAMILY) this.deep.put(bx + ox * 2.2 + OX, DEEP - 0.03, bz + oz * 2.2 + OZ, 0, 2.2 * h, color);
        }
        continue;
      }
      FAMILY.forEach(([ox, oz, h], i) => {
        const hop = r.state === 'walk' ? Math.abs(Math.sin((r.t + u * t.stepGap * 0.001) * 9 + i)) * 0.02 : 0;
        this.pawns.put(x + ox + OX, (l ? 0.04 : TOP) + hop, z + oz + OZ, 0, h, color);
      });
    }
    for (const s of [...this.bus, ...this.tram, ...this.train, this.pawns, this.deep]) s.done();
  }

  private readonly at = [0, 0, 0, 0];
  private put(v: Runner, u: number, deep: boolean): void {
    const l = v.line;
    let head = this.heads.get(v.id);
    if (!head) this.heads.set(v.id, (head = new THREE.Vector3()));
    if (v.car) {
      drawPose(v.car, u, this.at);
      const x = this.at[0] + OX, y = this.at[1] + TOP, z = this.at[2] + OZ, a = this.at[3];
      this.bus[0].put(x, y, z, a, 1, l.color);
      this.bus[1].put(x, y, z, a);
      head.set(x, y + 0.42, z);
      return;
    }
    const metro = l.kind === 'metro';
    if (metro && !deep) return void head.set(0, -99, 0);
    const T = this.town.transit, { track } = T.trackFor(l), part = metro ? METRO_CAR : TRAM_CAR, list = metro ? this.train : this.tram, y = metro ? DEEP : TOP + 0.002;
    const s = mix(v.was, v.s, u), at = (p: number): P2 => {
      const q = clamp(p / track.len) * track.len, [x, z, dx, dz] = track.pos(q), side = T.sideAt(l, track.len, q, v.dir);
      return [x - dz * side, z + dx * side];
    };
    for (let k = 0; k < PARTS; k++) {
      const m = s + v.dir * (1 - k) * (part + 0.03), a = at(m + (v.dir * part) / 2), b = at(m - (v.dir * part) / 2), x = (a[0] + b[0]) / 2 + OX, z = (a[1] + b[1]) / 2 + OZ, h = Math.atan2(-(a[1] - b[1]), a[0] - b[0]);
      list[0].put(x, y, z, h, 1, l.color);
      list[1 + k].put(x, y, z, h);
      if (k === 1) head.set(x, y + (metro ? 0.75 : 0.5), z);
    }
  }

  dispose(): void {
    for (const s of [...this.bus, ...this.tram, ...this.train, this.pawns, this.deep, ...Object.values(this.fixed).flat(), this.masts, this.rails]) s.dispose();
    for (const m of [this.track, this.ribbons, this.tubes, this.pen, this.veil]) m.geometry.dispose();
    this.veil.material.dispose();
  }
}

/** The points of a planned line, from its first stop. */
export function wayOfPlan(town: TownSim, p: Pick<Plan, 'kind' | 'stops' | 'way'>): P2[] {
  const mid = (c: number): P2 => [cellX(c), cellZ(c)];
  if (p.kind === 'tram') return p.way.map(mid);
  if (p.kind === 'metro') return p.stops.map(mid);
  return p.stops.flatMap((c, i) => (i ? (town.traffic.cells(p.stops[i - 1], c, true) ?? [c]).slice(1) : [c])).map(mid);
}
