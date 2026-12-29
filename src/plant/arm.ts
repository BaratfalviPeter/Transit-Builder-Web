/**
 * The arm that feeds a boiler from the coal belt: it stands before the boiler,
 * dips its scoop onto the belt, swings round and tips the coal into the fire.
 * Two links; the joints are worked out from where the scoop has to be.
 */

import * as THREE from 'three';
import type { V3 } from '../render/modelKit';
import { clamp, ease, mix, mod, model } from '../factory/FactoryStage';
import { T, kit } from '../factory/hall';
import { BRASS, IRON, IRON_D, TEAL, TEAL_D, cylX, cylZ, lazy, lump } from './models';

const SHOULDER = T + 0.95, AMBER = '#e0a63a';
/** How far under its wrist the scoop's lip is. */
const HANG = 0.3;

const foot = lazy(() =>
  kit((k) => {
    k.cyl(IRON_D, [0, T, 0], 0.26, 0.28, 0.08, 14);
    k.cyl(TEAL_D, [0, T + 0.08, 0], 0.17, 0.22, 0.34, 14);
    k.as('metal', () => k.ring(BRASS, [0, T + 0.43, 0], 0.18, 0.03, 16));
  }),
);
/** Turns on the foot: the shoulder, its motor (the arm goes out along +X). */
const shoulder = lazy(() =>
  kit((k) => {
    k.cyl(TEAL, [0, T + 0.44, 0], 0.13, 0.17, 0.32, 12);
    for (const s of [-1, 1]) k.box(TEAL, [0, SHOULDER - 0.06, s * 0.13], [0.24, 0.36, 0.06]);
    k.box(TEAL_D, [-0.2, T + 0.62, 0], [0.22, 0.24, 0.26]);
    k.as('metal', () => cylZ(k, BRASS, 0, SHOULDER, 0, 0.09, 0.38, 14));
  }),
);
/** A link one long, from the origin along +X. */
const link = (w: number) => () =>
  kit((k) => {
    k.box(AMBER, [0.5, 0, 0], [1, w, w * 0.9]);
    k.box('#c98d2c', [0.5, w * 0.52, 0], [0.7, 0.02, w * 0.5]);
  });
const upper = lazy(link(0.15)), fore = lazy(link(0.115));
const joint = lazy(() => kit((k) => k.as('metal', () => {
  cylZ(k, IRON, 0, 0, 0, 0.105, 0.24, 14);
  cylZ(k, BRASS, 0, 0, 0, 0.055, 0.27, 12);
})));
/** The scoop, hanging from its wrist; open to the top. */
const scoop = lazy(() =>
  kit((k) => {
    for (const s of [-1, 1]) k.bar(IRON_D, [0, 0, s * 0.15], [0, -0.16, s * 0.15], 0.035);
    k.as('metal', () => {
      cylX(k, BRASS, 0, 0, 0, 0.03, 0.03, 0.06, 8);
      k.box(IRON, [0, -HANG, 0], [0.32, 0.03, 0.3]);
      for (const s of [-1, 1]) k.box(IRON, [0, -HANG + 0.09, s * 0.15], [0.32, 0.19, 0.025]);
      k.box(IRON, [-0.16, -HANG + 0.09, 0], [0.025, 0.19, 0.3]);
      k.box('#c9ced4', [0.19, -HANG, 0], [0.09, 0.02, 0.3]);
    });
    k.bar(IRON_D, [0, 0, -0.17], [0, 0, 0.17], 0.04);
  }),
);

/** The way from a to b, the shorter one round. */
const round = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class FeedArm {
  private readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly links: THREE.Group[];
  private readonly elbow: THREE.Group;
  private readonly scoop: THREE.Group;
  private readonly load = new THREE.Group();
  private readonly long: number;
  private readonly from: { a: number; r: number };
  private readonly swing: number;
  private readonly toR: number;
  /** Where it is in its round (0–1). */
  u = 0.3;

  /** `at`: its foot; `belt`: the middle of the tile it takes from; `door`: the fire door; `boiler`: the middle of the boiler (it never swings over that). */
  constructor(private readonly parent: THREE.Object3D, at: V3, private readonly belt: V3, private readonly door: V3, boiler: V3) {
    const angle = (p: V3) => Math.atan2(-(p[2] - at[2]), p[0] - at[0]), far = (p: V3) => Math.hypot(p[0] - at[0], p[2] - at[2]);
    this.from = { a: angle(belt), r: far(belt) };
    this.toR = far(door);
    let turn = round(angle(door) - this.from.a);
    const past = round(angle(boiler) - this.from.a);
    if (Math.sign(past) === Math.sign(turn) && Math.abs(past) < Math.abs(turn)) turn -= Math.sign(turn) * Math.PI * 2;
    this.swing = turn;
    this.long = Math.max(0.62, (Math.max(this.from.r, this.toR) + 0.12) * 0.56);
    this.root.position.set(at[0], 0, at[2]);
    model(foot(), this.root);
    this.root.add(this.body);
    model(shoulder(), this.body);
    this.links = [upper(), fore()].map((g) => model(g, this.body));
    for (const l of this.links) l.scale.x = this.long;
    this.elbow = model(joint(), this.body);
    this.scoop = model(scoop(), this.body);
    for (const [x, y, z] of [[0, 0, 0], [0.08, 0.05, 0.07], [-0.07, 0.04, -0.07]]) model(lump(), this.load).position.set(x, -HANG + 0.09 + y, z);
    this.scoop.add(this.load);
    parent.add(this.root);
    this.frame(0, 0);
  }

  /** `run` 0–1: how hard the fire is fed. Gives how far the tipped coal is on its way into the door (null: none is). */
  frame(d: number, run: number): number | null {
    if (run > 0) this.u = mod(this.u + (d * (0.35 + run * 0.65)) / 2.6, 1);
    const { u } = this;
    // Down on the belt – up – round to the fire – tip – back.
    const go = u < 0.16 ? 0 : u < 0.46 ? ease((u - 0.16) / 0.3) : u < 0.66 ? 1 : 1 - ease((u - 0.66) / 0.34);
    const dip = u < 0.16 ? Math.sin((u / 0.16) * Math.PI) : 0, tip = u > 0.46 && u < 0.7 ? Math.sin(((u - 0.46) / 0.24) * Math.PI) : 0;
    const low = mix(this.belt[1] + 0.34 - dip * 0.26, this.door[1] + 0.1, go), y = low + HANG + Math.sin(go * Math.PI) * 0.32;
    // (Drawn in on the way, so it stays clear of the boiler's front.)
    const r = mix(this.from.r, this.toR, go) - Math.sin(go * Math.PI) * 0.12;
    this.body.rotation.y = this.from.a + this.swing * go;
    const h = y - SHOULDER, L = this.long, D = Math.min(L * 1.995, Math.hypot(r, h)), up = Math.atan2(h, r), bend = Math.acos(clamp(D / 2 / L));
    const a = up + bend, ex = Math.cos(a) * L, ey = SHOULDER + Math.sin(a) * L;
    const [one, two] = this.links;
    one.position.set(0, SHOULDER, 0);
    one.rotation.z = a;
    two.position.set(ex, ey, 0);
    two.rotation.z = up - bend;
    this.elbow.position.set(ex, ey, 0);
    this.scoop.position.set(ex + Math.cos(up - bend) * L, ey + Math.sin(up - bend) * L, 0);
    this.scoop.rotation.z = -tip * 1.15 - dip * 0.2;
    this.load.visible = u > 0.08 && u < 0.54;
    const q = (u - 0.53) / 0.12;
    return q > 0 && q < 1 ? q : null;
  }

  dispose(): void {
    this.parent.remove(this.root);
  }
}
