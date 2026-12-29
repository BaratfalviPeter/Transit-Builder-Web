/**
 * Ways — who goes where, painted on the streets: a ribbon in the colour of the
 * roofs from every home to the place, wider where more homes share it, with
 * white dots running the way the cars go. (The cars drive over it.)
 */

import * as THREE from 'three';
import { clamp } from '../factory/FactoryStage';
import { cellX, cellZ, type TownSim } from '../sim/town';
import { rounded, type P2 } from '../sim/transit';
import { OX, OZ, Sheet, flyLine } from './ground';

type P3 = readonly [number, number, number];
/** Over the streets and the tram's rails; the dots' distance, speed (cells a second), most of them. */
const Y = 0.04, EVERY = 1.5, RUN = 1.6, DOTS = 700;
/** From this many homes on the ribbon is this wide (half). */
const WIDE = [[1, 0.085], [3, 0.125], [7, 0.17]] as const;

/** One home's way: its points, and how far each still is from the end. */
interface Trail {
  pts: P3[];
  left: number[];
}

export class Ways {
  readonly root = new THREE.Group();
  private readonly paint = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, transparent: true });
  private readonly white = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false, transparent: true });
  private readonly band = new THREE.Mesh(new THREE.BufferGeometry(), this.paint);
  private readonly dots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.045, 10).rotateX(-Math.PI / 2), this.white, DOTS);
  private trails: Trail[] = [];
  private since = 0;
  /** The dots run from where the ways meet. */
  private away = false;

  constructor(private readonly town: TownSim, parent: THREE.Object3D) {
    this.band.frustumCulled = this.dots.frustumCulled = false;
    this.band.renderOrder = 1;
    this.dots.renderOrder = 2;
    this.root.add(this.band, this.dots);
    this.root.visible = false;
    parent.add(this.root);
  }

  /** `ways`: cells from each home to the place (`out`: people go the other way, from a home to its places); they run together on the way and never part again. */
  show(what: { color: string; ways: readonly number[][]; at: number; out?: boolean } | null): void {
    this.root.visible = what !== null;
    this.trails = [];
    if (!what) return;
    this.since = 0;
    this.away = what.out ?? false;
    const { color, ways, at } = what, s = new Sheet(), shared = new Map<number, number>();
    for (const w of ways) for (const c of w) shared.set(c, (shared.get(c) ?? 0) + 1);
    const lines = WIDE.flatMap(([from, half]) =>
      ways.map((w) => w.slice(w.findIndex((c) => shared.get(c)! >= from))).filter((w) => w.length > 1 && shared.get(w[0])! >= from).map((w) => ({ half, pts: this.line(w) })),
    );
    // All the white first, so that no edge crosses a colour where ways meet.
    for (const { half, pts } of lines) {
      s.band(pts, half + 0.045, '#ffffff');
      s.disc(pts[0][0], pts[0][1], pts[0][2], half + 0.045, '#ffffff');
    }
    for (const { half, pts } of lines) {
      s.band(pts, half, color, 0.005);
      s.disc(pts[0][0], pts[0][1] + 0.005, pts[0][2], half, color);
    }
    const ring = (c: number, r: number) => {
      const x = cellX(c) + OX, z = cellZ(c) + OZ;
      s.disc(x, Y + 0.006, z, r, '#ffffff');
      s.disc(x, Y + 0.009, z, r - 0.07, color);
    };
    for (const w of ways) ring(w[0], 0.5);
    if (!ways.length) ring(at, 0.5);
    else {
      const c = ways[0][ways[0].length - 1];
      ring(c, 0.36);
      s.disc(cellX(c) + OX, Y + 0.012, cellZ(c) + OZ, 0.15, '#ffffff');
    }
    this.band.geometry.dispose();
    this.band.geometry = s.build();

    // The dots: each stretch of street once, up to where it joins one that has them.
    const done = new Set<number>();
    for (const w of ways) {
      const meet = w.findIndex((c) => done.has(c)), own = this.line(meet < 0 ? w : w.slice(0, meet + 1));
      const rest = meet < 0 ? 0 : length(this.line(w.slice(meet)));
      for (const c of w) done.add(c);
      const left = own.map(() => rest);
      for (let i = own.length - 2; i >= 0; i--) left[i] = left[i + 1] + Math.hypot(own[i + 1][0] - own[i][0], own[i + 1][2] - own[i][2]);
      this.trails.push({ pts: own, left });
    }
    this.frame(0);
  }

  /** Along the cells; over a fast road up in the air. */
  private line(cells: readonly number[]): P3[] {
    const out: P3[] = [];
    let run: P2[] = [];
    const flush = () => {
      if (run.length > 1) for (const [x, z] of rounded(run, 0.5)) out.push([x + OX, Y, z + OZ]);
      else for (const [x, z] of run) out.push([x + OX, Y, z + OZ]);
      run = [];
    };
    cells.forEach((c, i) => {
      run.push([cellX(c), cellZ(c)]);
      const next = cells[i + 1];
      if (next === undefined || this.town.dirOf(c, next) >= 0) return;
      const f = this.town.flies.find((q) => (q.a === c && q.b === next) || (q.b === c && q.a === next));
      flush();
      if (!f) return;
      const over = flyLine(f).map(([x, y, z]): P3 => [x, y + Y + 0.005, z]);
      out.push(...(f.a === c ? over : over.reverse()));
    });
    flush();
    return out;
  }

  frame(dt: number): void {
    if (!this.root.visible) return;
    this.since += dt;
    const seen = clamp(this.since / 0.18), m = new THREE.Matrix4();
    this.paint.opacity = seen;
    this.white.opacity = seen * 0.95;
    let n = 0;
    for (const { pts, left } of this.trails) {
      const start = left[0];
      let i = 0;
      // (Counted from the end, so they run on evenly where ways meet.)
      const run = (this.since * RUN) % EVERY, on = this.away ? EVERY - run : run;
      for (let k = Math.floor((start + on) / EVERY); k >= 0 && n < DOTS; k--) {
        const d = k * EVERY - on;
        if (d > start || d < left[left.length - 1]) continue;
        while (i < left.length - 2 && left[i + 1] > d) i++;
        const u = clamp((left[i] - d) / (left[i] - left[i + 1] || 1)), a = pts[i], b = pts[i + 1];
        if (b) this.dots.setMatrixAt(n++, m.makeTranslation(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u + 0.014, a[2] + (b[2] - a[2]) * u));
      }
    }
    this.dots.count = n;
    this.dots.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.band.geometry.dispose();
    this.dots.geometry.dispose();
    this.dots.dispose();
    this.paint.dispose();
    this.white.dispose();
  }
}

function length(p: readonly P3[]): number {
  let l = 0;
  for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][2] - p[i - 1][2]);
  return l;
}
