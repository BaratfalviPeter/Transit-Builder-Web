/**
 * models — the machines and pipes of the refinery (modelKit): the brick furnace
 * with the coil in its fire, the distillation tower with its front cut open so
 * that every floor can be seen, the tank with its window, the glass mixer, the
 * round red cracker, the laboratory.
 *
 * A machine's frame: its middle is the origin, it faces +X; the pipes go in at
 * −X and out at +X (see portsOf in sim/refinery.ts), each at the height its
 * stuff runs at everywhere (Y). What moves is apart.
 */

import * as THREE from 'three';
import { Kit, rnd, type Geoms, type V3 } from '../render/modelKit';
import { T, kit, pot } from '../factory/hall';
import { pieceGeoms } from '../factory/pieces';
import { BRASS, COP, CREAM, IRON, IRON_D, RED, TEAL, TEAL_D, cylZ, flat, tor } from '../plant/models';
import { TAP_SIDE, cutOf, type Cut, type PartKind, type Placed, type Stuff } from '../sim/refinery';

/** What each stuff is painted: the same in the tower, the pipe and the tank. */
export const PAINT: Record<Stuff, string> = { crude: '#3a3843', hot: '#e0533a', petrol: '#ffc93a', mid: '#f08a35', heavy: '#8a4630', cracked: '#ffe9a8', fuel: '#6fc66a' };
export const GAS = '#a9d6d0';
/** The height each runs at: high enough apart to cross. */
export const Y: Record<Stuff, number> = { fuel: 0.36, crude: 0.75, hot: 1.25, heavy: 1.68, mid: 2.08, petrol: 2.48, cracked: 2.88 };
export const R_PIPE = 0.105;

const lazy = <A>(f: () => A): (() => A) => {
  let v: A | null = null;
  return () => (v ??= f());
};
/** An arc of a cylinder's wall from angle a to b (0 = towards +Z, turning to +X); `inner`: seen from inside. */
const arc = (r: number, h: number, a: number, b: number, inner = false): THREE.BufferGeometry => {
  const g = new THREE.CylinderGeometry(r, r, h, 24, 1, true, a, b - a);
  if (inner) {
    const ix = (g.index as THREE.BufferAttribute).array;
    for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]];
  }
  return flat(g);
};
/** A torus lying flat, open towards `az` by ±`cut`. */
const hoop = (R: number, r: number, az: number, cut: number): THREE.BufferGeometry => new THREE.TorusGeometry(R, r, 5, 26, Math.PI * 2 - cut * 2).rotateX(Math.PI / 2).rotateY(az + cut - Math.PI / 2 + Math.PI * 2 - cut * 2);

// ---------------------------------------------------------------- pipes (white: the stuff's colour comes with every copy)

export const PIPE = lazy(() => ({
  hub: kit((k) => k.as('metal', () => k.add(new THREE.SphereGeometry(R_PIPE * 1.12, 10, 7), '#fff'))),
  arm: kit((k) => k.as('metal', () => k.add(flat(new THREE.CylinderGeometry(R_PIPE, R_PIPE, 0.5, 10, 1, true).rotateZ(Math.PI / 2).translate(0.25, 0, 0)), '#fff'))),
}));
/** The brass ring where two tiles of pipe meet, and the red cap of an open end. */
export const band = lazy(() => kit((k) => k.as('metal', () => tor(k, BRASS, [0.5, 0, 0], R_PIPE + 0.02, 0.03, 'x', 12))));
export const cap = lazy(() =>
  kit((k) => {
    k.add(flat(new THREE.CylinderGeometry(R_PIPE + 0.05, R_PIPE + 0.05, 0.09, 12).rotateZ(Math.PI / 2).translate(0.06, 0, 0)), RED);
    k.as('metal', () => tor(k, BRASS, [0.02, 0, 0], R_PIPE + 0.045, 0.02, 'x', 12));
  }),
);
/** A post, 1 high (set as high as its pipe). */
export const post = lazy(() => kit((k) => k.bar(TEAL_D, [0, 0, 0], [0, 1, 0], 0.07)));
const flange = (k: Kit, x: number, y: number, z: number) => tor(k, BRASS, [x, y, z], R_PIPE + 0.035, 0.035, 'x', 12);
/** The pipe stub of a machine: from the tile's edge at the stuff's height, on through `pts`. */
const stub = (k: Kit, s: Stuff, x: number, z: number, ...pts: V3[]) => {
  k.pipe(PAINT[s], [[x, Y[s], z], ...pts], R_PIPE + 0.005, 0.16, 10);
  flange(k, x - Math.sign(x) * 0.05, Y[s], z);
};
/** A tank's own pipe for `s`, at its front (+X) or back: down from the pipe's height and in. */
const tankPipes = new Map<string, Geoms>();
export function tankPipe(s: Stuff, side: 1 | -1): Geoms {
  const key = `${s} ${side}`;
  let g = tankPipes.get(key);
  if (!g) tankPipes.set(key, (g = kit((k) => k.as('metal', () => stub(k, s, side, -0.5, [side * 0.84, Y[s], -0.5], [side * 0.84, 0.5, -0.5], [side * 0.5, 0.5, -0.5])))));
  return g;
}

// ---------------------------------------------------------------- the furnace

/** The fire's place, and the chimney's mouth. */
export const FIRE: V3 = [0, T + 0.2, 0.2];
export const STACK: V3 = [-0.75, 5.1, -0.45];
const furnace = (k: Kit) => {
  const w = 2.7, h = 2.0, d = 1.8;
  k.at([0, T, 0], 0, () => {
    k.wall('#a6573d', 0, 0, -d / 2 + 0.13, [w, h, 0.26], 0.8);
    for (const s of [-1, 1]) k.wall('#a6573d', s * (w / 2 - 0.15), 0, 0, [0.3, h, d], 0.8);
    k.box('#5d3329', [0, 0.08, 0], [w, 0.16, d]);
    k.box('#a6573d', [0, h - 0.15, d / 2 - 0.13], [w, 0.3, 0.26]);
    k.box('#a6573d', [0, 0.17, d / 2 - 0.13], [w, 0.34, 0.26]);
    for (let r = 0; r < 12; r++) for (let i = 0; i < 4; i++) if (rnd(r * 9 + i * 5) > 0.45) for (const s of [-1, 1]) k.box(['#bd6e4e', '#93482f', '#c98264'][(r + i) % 3], [s * (w / 2 + 0.005), 0.1 + r * 0.155, -0.72 + i * 0.44 + (r % 2) * 0.12], [0.03, 0.12, 0.36]);
    for (let i = 0; i < 6; i++) {
      k.box(['#bd6e4e', '#93482f'][i % 2], [-1.08 + i * 0.43, h - 0.15, d / 2 + 0.005], [0.36, 0.2, 0.03]);
      k.box(['#93482f', '#bd6e4e'][i % 2], [-1.08 + i * 0.43, 0.2, d / 2 + 0.005], [0.36, 0.17, 0.03]);
    }
    k.box(CREAM, [0, h + 0.05, 0], [w + 0.18, 0.12, d + 0.16]);
    k.as('metal', () => {
      // The coil: the oil runs through the fire.
      const pts: V3[] = [];
      for (let i = 0; i < 4; i++) {
        const y = 0.95 + i * 0.2, s = i % 2 ? 1 : -1;
        pts.push([s * 0.95, y, 0.2], [s * -0.95, y, 0.2]);
      }
      k.pipe(COP, pts, 0.07, 0.09, 8);
      for (const s of [-1, 1]) k.box(IRON, [s * 1.06, 0.98, d / 2 + 0.01], [0.07, 1.2, 0.07]);
      cylZ(k, BRASS, -0.95, h - 0.14, d / 2 + 0.05, 0.17, 0.08, 18);
      cylZ(k, '#f7f1df', -0.95, h - 0.14, d / 2 + 0.1, 0.135, 0.02, 18);
      k.box(RED, [-0.91, h - 0.11, d / 2 + 0.115], [0.12, 0.025, 0.01], [0, 0, 0.7]);
    });
    k.as('glow', () => k.box('#7d2412', [0, 0.98, -d / 2 + 0.28], [2.1, 1.3, 0.02]));
    k.cyl('#b0593f', [STACK[0], h + 0.1, STACK[2]], 0.25, 0.37, STACK[1] - h - 0.35, 14);
    for (const u of [0.35, 0.75]) k.cyl(CREAM, [STACK[0], h + 0.1 + (STACK[1] - h - 0.35) * u, STACK[2]], 0.375 - u * 0.12, 0.39 - u * 0.12, 0.16, 14);
    k.cyl(CREAM, [STACK[0], STACK[1] - 0.3, STACK[2]], 0.34, 0.29, 0.18, 14);
    k.cyl('#2a2320', [STACK[0], STACK[1] - 0.14, STACK[2]], 0.21, 0.21, 0.03, 12);
  });
  k.as('metal', () => {
    // (Tiles across: 0 is the back half, 1 the front one.)
    stub(k, 'crude', -1.5, 0.5, [-1.3, Y.crude, 0.5]);
    stub(k, 'hot', 1.5, 0.5, [1.3, Y.hot, 0.5]);
  });
};
export const fire = lazy(() =>
  kit((k) =>
    k.as('glow', () => {
      for (let i = 0; i < 10; i++) {
        const x = -0.9 + i * 0.2, q = 0.5 + rnd(i + 3) * 0.45;
        k.add(new THREE.ConeGeometry(0.15, q, 5).translate(x, q / 2, -0.22 + rnd(i) * 0.25), '#ff7a26');
        k.add(new THREE.ConeGeometry(0.095, q * 0.68, 5).translate(x, q * 0.34, 0.0 + rnd(i) * 0.25), '#ffc64a');
        if (i % 2) k.add(new THREE.ConeGeometry(0.05, q * 0.4, 5).translate(x, q * 0.2, 0.12 + rnd(i) * 0.25), '#fff2b5');
      }
    }),
  ),
);

// ---------------------------------------------------------------- the tower (its opening looks at the camera, however it is turned)

export const FH = 0.84, BASE = T + 0.62, RT = 1.13;
export const AZ = 0.42;
const CUT = 0.98;
export const towerTop = (floors: number): number => BASE + floors * FH;
const FLOOR_PAINT: Record<Cut, readonly string[]> = { petrol: ['#ffc93a', '#ffd55c', '#ffe07a', '#ffe894'], mid: ['#f08a35', '#f39b45', '#f7a63a'], heavy: ['#8a4630'] };
/** What a floor is filled with, by its height among those of its kind. */
export function floorPaint(i: number, floors: number): string {
  const c = cutOf(i, floors), from = Array.from({ length: floors }, (_, j) => j).find((j) => cutOf(j, floors) === c) ?? 0;
  const p = FLOOR_PAINT[c];
  return p[Math.min(p.length - 1, i - from)];
}
/** One floor of the shell: standing at y, painted inside. */
function shell(k: Kit, y: number, i: number, paint: string): void {
  k.add(arc(RT, FH, AZ + CUT, AZ - CUT + Math.PI * 2).translate(0, y + FH / 2, 0), i % 2 ? '#e4d6b8' : CREAM);
  k.add(arc(RT - 0.09, FH, AZ + CUT, AZ - CUT + Math.PI * 2, true).translate(0, y + FH / 2, 0), paint, undefined, () => 0.62);
  k.as('metal', () => {
    for (const s of [-1, 1]) {
      const a = AZ + s * CUT;
      k.box(BRASS, [Math.sin(a) * (RT - 0.045), y + FH / 2, Math.cos(a) * (RT - 0.045)], [0.05, FH, 0.13], [0, a, 0]);
    }
    k.add(hoop(RT + 0.03, 0.045, AZ, CUT).translate(0, y, 0), TEAL);
  });
}
/** The tower itself, in the hall's frame (not turned with its rot). */
export const towerGeoms = (floors: number): Geoms =>
  kit((k) => {
    k.cyl('#b0593f', [0, T, 0], RT + 0.05, RT + 0.17, BASE - T, 24);
    for (let i = 0; i < 18; i++) {
      const a = i * 0.349;
      k.box('#c67a58', [Math.sin(a) * (RT + 0.12), T + 0.14 + (i % 3) * 0.17, Math.cos(a) * (RT + 0.12)], [0.3, 0.1, 0.06], [0, a, 0]);
    }
    k.as('metal', () => k.ring(BRASS, [0, BASE, 0], RT + 0.06, 0.055, 28));
    const top = towerTop(floors);
    for (let i = 0; i < floors; i++) {
      const y = BASE + i * FH, c = floorPaint(i, floors);
      shell(k, y, i, c);
      // Its tray: what gathered there, and the bubble caps the vapour comes up through.
      k.as('metal', () => {
        k.cyl('#8f979e', [0, y + 0.06, 0], RT - 0.1, RT - 0.1, 0.05, 24);
        for (let j = 0; j < 6; j++) {
          const a = AZ - 0.75 + (j % 4) * 0.5 + (j > 3 ? 0.5 : 0), r = j > 3 ? 0.36 : 0.76;
          k.cyl(BRASS, [Math.sin(a) * r, y + 0.1, Math.cos(a) * r], 0.07, 0.1, 0.19, 8);
        }
      });
      k.as('glow', () => k.cyl(c, [0, y + 0.1, 0], RT - 0.11, RT - 0.11, 0.09, 24));
    }
    if (floors >= 3) k.as('metal', () => {
      k.add(flat(new THREE.SphereGeometry(RT + 0.02, 24, 8, 0, 6.3, 0, Math.PI / 2).scale(1, 0.58, 1).translate(0, top, 0)), COP);
      k.ring(BRASS, [0, top, 0], RT + 0.05, 0.055, 28);
      k.cyl(COP, [0, top + 0.54, 0], 0.2, 0.26, 0.26, 12);
    });
    else k.as('metal', () => k.add(hoop(RT + 0.03, 0.05, AZ, CUT).translate(0, top, 0), BRASS));
    // Ladder and galleries on the far side.
    k.as('metal', () => {
      const lx = -RT - 0.12, lz = -0.25;
      for (const s of [-0.15, 0.15]) k.bar(TEAL_D, [lx, T, lz + s], [lx, top + 0.3, lz + s], 0.04);
      for (let y = 0.35; y < top + 0.2; y += 0.24) k.bar(TEAL_D, [lx, y, lz - 0.15], [lx, y, lz + 0.15], 0.028);
      for (let f = 3; f < floors; f += 3) {
        const y = BASE + f * FH + 0.02, a0 = AZ + CUT + 0.15, a1 = AZ - CUT + Math.PI * 2 - 0.15, n = 14;
        const at = (t: number, r: number, h: number): V3 => [Math.sin(t) * r, y + h, Math.cos(t) * r];
        for (let q = 0; q < n; q++) {
          const a = a0 + ((a1 - a0) * (q + 0.5)) / n, b = a0 + ((a1 - a0) * (q + 1.5)) / n;
          k.box('#7d828b', at(a, RT + 0.2, 0), [0.5, 0.045, 0.32], [0, a, 0]);
          k.bar(RED, at(a, RT + 0.34, 0), at(a, RT + 0.34, 0.36), 0.03);
          if (q < n - 1) for (const h of [0.19, 0.36]) k.bar(RED, at(a, RT + 0.34, h), at(b, RT + 0.34, h), 0.028);
        }
      }
    });
  });
/** The floor a tap for `cut` is on. */
export const tapFloor = (cut: Cut, floors: number): number => {
  const mine = Array.from({ length: floors }, (_, i) => i).filter((i) => cutOf(i, floors) === cut);
  return mine[Math.floor((mine.length - 1) / 2)] ?? 0;
};
/** Its pipes, in the machine's own frame: the hot oil in, and what the taps let out, down to where it runs on. */
export const towerPipes = (floors: number, taps: readonly Cut[]): Geoms =>
  kit((k) =>
    k.as('metal', () => {
      stub(k, 'hot', -1.5, 0, [-1.0, Y.hot, 0]);
      for (const c of taps) {
        const z = TAP_SIDE[c] - 1, y = BASE + (tapFloor(c, floors) + 0.45) * FH, x = z ? 0.7 : 1.05, off = Math.abs(y - Y[c]);
        if (off < 0.36) stub(k, c, 1.5, z, [1.2, Y[c], z], [x, Y[c], z * 0.9]);
        else stub(k, c, 1.5, z, [1.32, Y[c], z], [1.32, y, z], [x, y, z * 0.9]);
        k.cyl(BRASS, [1.32, y + 0.08, z], 0.045, 0.06, 0.2, 8);
        tor(k, RED, [1.32, y + 0.3, z], 0.15, 0.032, 'y', 14);
      }
    }),
  );
/** The next floor, hanging where it would go. */
export const nextFloor = lazy(() => new THREE.CylinderGeometry(RT + 0.03, RT + 0.03, FH - 0.06, 24, 1, true));

// ---------------------------------------------------------------- tank, mixer, cracker, laboratory

/** The tank's window looks at the camera too: how full it is, and with what. */
export const TANK = { r: 0.82, h: 1.85, y: T + 0.1 };
const WIN = 0.45;
const tank = (k: Kit) => {
  const { r, h, y } = TANK;
  k.cyl('#bdb4a4', [0, T - 0.03, 0], r + 0.1, r + 0.14, 0.14, 24);
  k.as('metal', () => {
    for (const u of [0.02, 0.5, 0.98]) k.add(new THREE.TorusGeometry(r - 0.02, 0.035, 5, 26).rotateX(Math.PI / 2).translate(0, y + h * u, 0), TEAL_D);
  });
};
/** What doesn't turn with the tank: its wall, open at the window, and its roof. */
export const tankShell = lazy(() =>
  kit((k) => {
    const { r, h, y } = TANK;
    k.add(arc(r, h, AZ + WIN, AZ - WIN + Math.PI * 2).translate(0, y + h / 2, 0), CREAM);
    k.add(arc(r - 0.06, h, AZ + WIN, AZ - WIN + Math.PI * 2, true).translate(0, y + h / 2, 0), '#6b6157');
    k.as('metal', () => {
      k.add(flat(new THREE.ConeGeometry(r + 0.06, 0.27, 24).translate(0, y + h + 0.135, 0)), TEAL);
      k.cyl(BRASS, [0, y + h + 0.22, 0], 0.07, 0.1, 0.18, 9);
      for (const s of [-1, 1]) {
        const a = AZ + s * WIN;
        k.box(BRASS, [Math.sin(a) * r, y + h / 2, Math.cos(a) * r], [0.07, h, 0.07], [0, a, 0]);
      }
    });
  }),
);
/** 1 high (set to how full it is); white: painted by what is in it. */
export const liquid = lazy(() => new THREE.CylinderGeometry(TANK.r - 0.07, TANK.r - 0.07, 1, 24).translate(0, 0.5, 0));

/** The mixer's vat. */
export const VAT = { r: 1.0, y: T + 0.42, h: 1.2 };
const mixer = (k: Kit) => {
  k.cyl('#cfc6b6', [0, T, 0], 1.32, 1.38, 0.14, 28);
  k.as('metal', () => {
    k.cyl(TEAL, [0, T + 0.14, 0], 1.08, 1.08, 0.28, 28);
    k.ring(BRASS, [0, VAT.y, 0], 1.09, 0.05, 28);
    k.ring(BRASS, [0, VAT.y + VAT.h, 0], 1.07, 0.06, 28);
    for (let i = 0; i < 8; i++) {
      const a = i * 0.785 + 0.2, x = Math.sin(a) * 1.07, z = Math.cos(a) * 1.07;
      k.bar(BRASS, [x, VAT.y - 0.05, z], [x, VAT.y + VAT.h, z], 0.05);
    }
    // The beam with the motor (its shaft and paddles: `paddles`).
    k.box(TEAL_D, [0, T + 1.95, 0], [0.26, 0.13, 2.7]);
    for (const s of [-1, 1]) k.bar(TEAL_D, [0, T, s * 1.3], [0, T + 1.95, s * 1.3], 0.12);
    k.cyl(RED, [0, T + 2.0, 0], 0.23, 0.27, 0.38, 16);
    k.cyl(BRASS, [0, T + 2.38, 0], 0.1, 0.17, 0.1, 14);
    // Three pipes come in over its rim, one goes out below.
    stub(k, 'petrol', -1.5, -1, [-0.45, Y.petrol, -1], [-0.45, Y.petrol, -0.6], [-0.45, 1.75, -0.6]);
    stub(k, 'cracked', -1.5, 0, [-0.6, Y.cracked, 0], [-0.6, 1.75, 0]);
    stub(k, 'mid', -1.5, 1, [-0.45, Y.mid, 1], [-0.45, Y.mid, 0.6], [-0.45, 1.75, 0.6]);
    stub(k, 'fuel', 1.5, 0, [1.0, Y.fuel, 0]);
  });
};
export const paddles = lazy(() =>
  kit((k) =>
    k.as('metal', () => {
      k.cyl('#c9ced4', [0, 0.1, 0], 0.045, 0.045, 1.5, 8);
      for (let i = 0; i < 3; i++) k.at([0, 0.45, 0], i * 2.094, () => k.box('#c9ced4', [0.44, 0, 0], [0.78, 0.32, 0.05]));
    }),
  ),
);
/** The rings the stirring makes on top. */
export const ripples = lazy(() =>
  kit((k) => k.as('glow', () => ([[0.82, 0.3], [0.6, 1.6], [0.38, 3]] as const).forEach(([r, a]) => k.add(new THREE.TorusGeometry(r, 0.02, 4, 24, 4).rotateX(Math.PI / 2).rotateY(a), '#fff6d0')))),
);

const POT = 1.45;
const cracker = (k: Kit) => {
  k.box('#cfc6b6', [0, T + 0.05, 0], [2.6, 0.1, 2.6]);
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.bar(IRON_D, [a * 0.92, T, b * 0.92], [a * 0.58, 0.95, b * 0.58], 0.12);
  k.as('metal', () => {
    k.add(flat(new THREE.IcosahedronGeometry(1.06, 3).translate(0, POT, 0)), RED);
    k.ring(BRASS, [0, POT, 0], 1.09, 0.07, 28);
    for (let i = 0; i < 14; i++) k.add(new THREE.SphereGeometry(0.05, 6, 5).translate(Math.cos(i * 0.449) * 1.15, POT + 0.07, Math.sin(i * 0.449) * 1.15), IRON_D);
    k.cyl(COP, [0, 2.38, 0], 0.26, 0.38, 0.34, 16);
    // In at the back: residue and middle distillate; out at the top.
    stub(k, 'heavy', -1.5, -1, [-0.95, Y.heavy, -1], [-0.6, Y.heavy, -0.6]);
    stub(k, 'mid', -1.5, 1, [-0.95, Y.mid, 1], [-0.4, Y.mid, 0.5]);
    stub(k, 'cracked', 1.5, 0, [0, Y.cracked, 0], [0, 2.5, 0]);
  });
};
/** Its face (looks at the camera): two gauges and the window to the fire. */
export const crackerFace = lazy(() =>
  kit((k) =>
    k.at([0, POT, 0], 0.38, () => {
      k.as('metal', () => {
        for (const s of [-1, 1]) {
          cylZ(k, BRASS, s * 0.29, 0.4, 0.96, 0.23, 0.1, 18);
          cylZ(k, '#f7f1df', s * 0.29, 0.4, 1.02, 0.185, 0.02, 18);
          k.box(IRON_D, [s * 0.29 + 0.03, 0.44, 1.035], [0.14, 0.028, 0.01], [0, 0, s > 0 ? 1.2 : 0.7]);
        }
        cylZ(k, IRON_D, 0, -0.3, 1.0, 0.31, 0.12, 18);
        tor(k, BRASS, [0, -0.3, 1.06], 0.31, 0.042, 'z', 18);
      });
    }),
  ),
);
export const CRACK_GLOW: V3 = [Math.sin(0.38) * 1.07, POT - 0.3, Math.cos(0.38) * 1.07];
export const crackerGlow = lazy(() =>
  kit((k) =>
    k.at([0, 0, 0], 0.38, () =>
      k.as('glow', () => {
        cylZ(k, '#ff9a3c', 0, 0, 0, 0.255, 0.02, 18);
        cylZ(k, '#ffd97a', 0, -0.03, 0.015, 0.14, 0.02, 14);
      }),
    ),
  ),
);
/** The laboratory bench, its front to +Z: little flasks of everything the tower gives. */
const lab = (k: Kit) =>
  k.at([0, T, -0.35], 0, () => {
    k.wall(TEAL, 0, 0, 0, [2.5, 0.78, 0.8], 0.85);
    k.box('#8a5a38', [0, 0.82, 0], [2.65, 0.08, 0.95]);
    for (let i = 0; i < 4; i++) {
      k.box(CREAM, [-0.92 + i * 0.61, 0.45, 0.41], [0.5, 0.5, 0.02]);
      k.add(new THREE.SphereGeometry(0.035, 6, 5).translate(-0.92 + i * 0.61, 0.55, 0.44), BRASS);
    }
    k.box('#8a5a38', [-0.55, 1.14, -0.2], [1.3, 0.05, 0.2]);
    for (const s of [-1.15, 0.05]) k.box('#8a5a38', [s, 1.0, -0.2], [0.05, 0.3, 0.2]);
    k.as('glow', () => {
      [PAINT.petrol, PAINT.cracked, PAINT.mid, PAINT.heavy, PAINT.crude].forEach((c, i) => k.cyl(c, [-1.02 + i * 0.235, 1.17, -0.2], 0.07, 0.07, 0.24, 10));
      k.add(new THREE.ConeGeometry(0.2, 0.26, 14).translate(0.45, 0.99, 0.05), PAINT.petrol);
      k.add(new THREE.SphereGeometry(0.15, 12, 9).translate(0.88, 1.12, -0.05), PAINT.mid);
      k.add(new THREE.ConeGeometry(0.05, 0.12, 6).translate(0.88, 0.92, -0.05), '#6fc3ff');
    });
    k.as('metal', () => k.ring(BRASS, [0.88, 0.98, -0.05], 0.1, 0.02, 12));
    k.box(CREAM, [0.35, 0.87, 0.3], [0.4, 0.02, 0.28], [0, 0.2, 0]);
    k.cyl(RED, [-0.2, 0.86, 0.25], 0.06, 0.055, 0.12, 10);
  });

const DRAW: Partial<Record<PartKind, (k: Kit) => void>> = { furnace, tank, mixer, cracker, lab };
const cache = new Map<string, Geoms>();
/** A machine or piece of furniture, in its own frame (the tower: its pipes only). */
export function partGeoms(p: Pick<Placed, 'kind' | 'floors' | 'taps'>, seed = 0): Geoms {
  const s = p.kind === 'plant' ? seed % 6 : 0, key = p.kind === 'tower' ? `tower ${p.floors} ${p.taps?.join()}` : `${p.kind} ${s}`;
  let g = cache.get(key);
  if (!g) {
    const { kind } = p;
    if (kind === 'tower') g = towerPipes(p.floors ?? 1, p.taps ?? []);
    else g = kind === 'sofa' ? pieceGeoms('sofa') : kind === 'plant' ? kit((k) => pot(k, 0, T, 0, 1.35, s + 1)) : kit(DRAW[kind] ?? (() => {}));
    cache.set(key, g);
  }
  return g;
}
/** What stands with it but never turns with it (it looks at the camera), or null. */
export function standing(p: Pick<Placed, 'kind' | 'floors'>): Geoms | null {
  if (p.kind === 'tank') return tankShell();
  if (p.kind === 'cracker') return crackerFace();
  if (p.kind !== 'tower') return null;
  const key = `shell ${p.floors}`;
  let g = cache.get(key);
  if (!g) cache.set(key, (g = towerGeoms(p.floors ?? 1)));
  return g;
}
