/**
 * pieces — the models of what stands in the hall: belts, machines, robots,
 * people, furniture, the goods, the lorry and the forklift. All modelKit
 * geometries, built once and shared.
 *
 * A machine's frame: its middle at the origin, floor at y = 0, goods go along
 * +X on the middle lane (z = 0, BY high); 2 long (x ±1), 3 wide (z ±1.5).
 */

import * as THREE from 'three';
import type { MachineKind, PieceKind, Stage } from '../sim/factory';
import { rnd, type Geoms, type Kit, type V3 } from '../render/modelKit';
import { C, carton, person } from '../render/modelParts';
import { T, kit, pot } from './hall';

/** Top of the belts. */
export const BY = 0.62;
const lazy = <A>(make: () => A) => {
  let v: A | undefined;
  return () => (v ??= make());
};

// ---------------------------------------------------------------- belts

/** Straight: along +X. */
export const beltStraight = lazy(() =>
  kit((k) => {
    k.box('#4a4a50', [0, BY - 0.03, 0], [1.012, 0.05, 0.68]);
    for (const s of [-1, 1]) {
      k.box('#4b8b86', [0, BY - 0.07, s * 0.38], [1.012, 0.17, 0.08]);
      k.box('#efe6cf', [0, BY + 0.022, s * 0.38], [1.012, 0.03, 0.09]);
    }
    for (const e of [-1, 1]) k.box('#2b5c5b', [0, (BY + T) / 2 - 0.06, e * 0.32], [0.08, BY - T - 0.1, 0.08]);
    k.box('#2b5c5b', [0, 0.25, 0], [0.05, 0.05, 0.6]);
  }),
);
/** Bend: goes out along +X, comes in from −Z (heading +Z); `flip`: from +Z. */
const bend = (flip: boolean) =>
  kit((k) => {
    const s = flip ? -1 : 1;
    // A quarter of a ring about the corner (0.5, −0.5 · s), from r0 to r1.
    const ring = (c: string, r0: number, r1: number, y: number, h: number) => {
      const shape = new THREE.Shape();
      shape.absarc(0, 0, r1, Math.PI / 2 - 0.012, Math.PI + 0.012, false);
      shape.absarc(0, 0, r0, Math.PI + 0.012, Math.PI / 2 - 0.012, true);
      const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 9 });
      // (x, y) of the shape → (x, z): lies down with its outer side towards ±Z.
      g.rotateX(s > 0 ? Math.PI / 2 : -Math.PI / 2);
      k.add(g.translate(0.5, s > 0 ? y + h : y, -0.5 * s), c);
    };
    ring('#4a4a50', 0.16, 0.84, BY - 0.055, 0.05);
    for (const r of [0.12, 0.88]) {
      ring('#4b8b86', r - 0.04, r + 0.04, BY - 0.155, 0.17);
      ring('#efe6cf', r - 0.045, r + 0.045, BY + 0.007, 0.03);
    }
    k.box('#2b5c5b', [-0.12, (BY + T) / 2 - 0.06, s * 0.12], [0.1, BY - T - 0.1, 0.1]);
  });
export const beltBend = lazy(() => bend(false));
export const beltBendFlip = lazy(() => bend(true));

export const splitter = lazy(() =>
  kit((k) => {
    k.wall('#5b6f8a', 0, T, 0, [0.94, 0.45, 0.94], 0.8);
    k.box('#efe6cf', [0, BY - 0.05, 0], [0.98, 0.07, 0.98]);
    k.cyl('#4a4a50', [0, BY - 0.03, 0], 0.38, 0.38, 0.03, 20);
    for (const r of [0, 1, 3]) k.at([0, 0, 0], (r * Math.PI) / 2, () => k.add(new THREE.ConeGeometry(0.1, 0.18, 3).rotateZ(-Math.PI / 2).scale(1, 0.12, 1).translate(0.24, BY + 0.01, 0), '#efc04a'));
  }),
);

/** The arrow moving along on a belt. */
export const chevron = lazy(() => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0.1, 0, 0, -0.05, 0, -0.17, 0, 0, -0.17, 0.1, 0, 0, 0, 0, -0.17, 0.15, 0, 0, 0.1, 0, 0, 0.15, 0, 0, 0, 0, 0.17, 0.1, 0, 0, 0, 0, 0.17, -0.05, 0, 0.17], 3));
  return g;
});

// ---------------------------------------------------------------- goods

const PAINTS = ['#d9583f', '#3f8f8a', '#efb83a', '#5b86a8'];
export const paintOf = (id: number) => PAINTS[id % PAINTS.length];
/** `part`: legs (> 0) → seat (> 0.34) → back (> 0.67). */
function chair(k: Kit, wood: string, part = 1): void {
  const h = 0.2;
  for (const a of [-1, 1]) for (const b of [-1, 1]) k.box(wood, [a * 0.1, h / 2, b * 0.1], [0.036, h, 0.036]);
  if (part > 0.34) k.box(wood, [0, h, 0], [0.26, 0.035, 0.26]);
  if (part > 0.67) {
    for (const b of [-1, 1]) k.box(wood, [-0.11, h + 0.15, b * 0.1], [0.036, 0.3, 0.036]);
    for (const y of [0.13, 0.24]) k.box(wood, [-0.11, h + y, 0], [0.03, 0.06, 0.2]);
  }
}
const seat = (wood: string, part = 1) => kit((k) => k.at([0, 0, 0], 0, () => chair(k, wood, part), 1.3));
const box = (label: string) =>
  kit((k) => {
    carton(k, 0, 0, 0, 0.44, '#cf9f66');
    for (const s of [-1, 1]) k.box(label, [0, 0.24, s * 0.222], [0.16, 0.14, 0.004]);
  });
export type Good = 'plank' | 'parts' | 'legs' | 'frame' | 'chair' | 'box' | 'finebox' | 'pallet' | `paint${number}`;
export const goodsGeoms = lazy(
  (): Record<string, Geoms> => ({
    plank: kit((k) => {
      for (let i = 0; i < 3; i++) for (let l = 0; l < 2; l++) k.box((i + l) % 2 ? C.plank : C.plankB, [((i * 7 + l) % 3) * 0.02 - 0.02, 0.035 + l * 0.06, -0.135 + i * 0.135], [0.6, 0.05, 0.125]);
    }),
    parts: kit((k) => {
      k.box('#7d5634', [0, 0.02, 0], [0.5, 0.04, 0.46]);
      for (let i = 0; i < 4; i++) k.box(C.plank, [-0.16 + i * 0.06, 0.06, -0.08], [0.036, 0.036, 0.2]);
      k.box(C.plankB, [0.13, 0.06, -0.04], [0.2, 0.035, 0.24]);
      for (let i = 0; i < 2; i++) k.box(C.plank, [-0.02, 0.06, 0.12 + i * 0.06], [0.32, 0.036, 0.036]);
    }),
    legs: seat(C.plank, 0.2),
    frame: seat(C.plank, 0.5),
    chair: seat(C.plank),
    ...Object.fromEntries(PAINTS.map((c, i) => [`paint${i}`, seat(c)])),
    box: box('#c9b48c'),
    finebox: box('#d9583f'),
    pallet: kit((k) => {
      for (let i = 0; i < 5; i++) k.box('#a5764a', [0, 0.1, -0.4 + i * 0.2], [1.02, 0.035, 0.15]);
      for (const s of [-1, 0, 1]) k.box(C.wood, [s * 0.44, 0.04, 0], [0.1, 0.08, 0.96]);
    }),
  }),
);
export const goodOf = (s: Stage, id: number): string => (s === 'painted' ? `paint${id % PAINTS.length}` : s);

// ---------------------------------------------------------------- machines

const MACHINE: Record<MachineKind, (k: Kit) => void> = {
  saw: (k) => {
    k.wall('#e8a23a', 0, T, 0, [1.84, 0.5, 1.4], 0.8);
    k.box('#efe6cf', [0, BY, 0], [1.96, 0.07, 1.5]);
    k.box('#4a4a50', [0, BY + 0.03, 0], [1.98, 0.02, 0.66]);
    k.wall('#d98f2c', 0, BY + 0.03, -0.56, [1.1, 0.95, 0.26], 0.9);
    k.wall('#d98f2c', 0, BY + 0.03, 0.56, [1.1, 0.22, 0.26], 0.9);
    k.box('#e8a23a', [0, BY + 0.98, -0.42], [1.2, 0.2, 0.62]);
    k.box('#efe6cf', [0, BY + 1.1, -0.42], [1.26, 0.05, 0.68]);
    for (let i = 0; i < 4; i++) k.box(i % 2 ? C.dark : C.yellow, [-0.42 + i * 0.28, BY + 0.98, -0.1], [0.28, 0.14, 0.02]);
    k.box('#efe6cf', [0, BY + 0.27, 0.56], [1.14, 0.04, 0.3]);
    k.box('#2f333a', [0.3, 0.42, 0.71], [0.34, 0.26, 0.03]);
    k.as('metal', () => k.cyl('#d98a4e', [0, BY + 1.1, -0.42], 0.12, 0.18, 0.12, 12));
  },
  assembler: (k) => {
    k.cyl('#5b6f8a', [0, T, 0], 0.6, 0.68, 0.46, 18);
    k.cyl('#efe6cf', [0, BY - 0.08, 0], 0.72, 0.72, 0.08, 24);
    // Short feeds from the belts to the table.
    for (const s of [-1, 1]) {
      k.box('#4a4a50', [s * 0.84, BY - 0.035, 0], [0.32, 0.05, 0.66]);
      for (const e of [-1, 1]) k.box('#4b8b86', [s * 0.84, BY - 0.07, e * 0.38], [0.32, 0.17, 0.08]);
      k.box('#2b5c5b', [s * 0.84, 0.3, 0], [0.1, 0.45, 0.5]);
    }
    k.as('glow', () => {
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * 6.283;
        k.box('#ffd98a', [Math.cos(a) * 0.65, 0.4, Math.sin(a) * 0.65], [0.05, 0.05, 0.05], [0, -a, 0]);
      }
    });
  },
  paint: (k) => {
    const w = 1.86, d = 1.7;
    k.box('#4a4a50', [0, BY - 0.03, 0], [2, 0.05, 0.66]);
    for (const s of [-1, 1]) {
      k.box('#4b8b86', [0, BY - 0.07, s * 0.38], [2, 0.17, 0.08]);
      for (const a of [-1, 1]) k.box('#3f8f8a', [(a * w) / 2, 0.95, (s * d) / 2], [0.13, 1.75, 0.13]);
      k.box('#3f8f8a', [0, 0.32, (s * d) / 2], [w, 0.5, 0.09]);
      k.box('#efe6cf', [0, 0.6, (s * d) / 2], [w, 0.05, 0.12]);
      // Nozzles.
      k.box('#efe6cf', [0, 1.15, s * 0.68], [0.5, 0.09, 0.09]);
      for (const x of [-0.18, 0, 0.18]) k.box('#efb83a', [x, 1.15, s * 0.6], [0.06, 0.06, 0.1]);
    }
    k.box('#3f8f8a', [0, 1.82, 0], [w + 0.14, 0.16, d + 0.2]);
    k.box('#efe6cf', [0, 1.92, 0], [w + 0.18, 0.06, d + 0.26]);
    PAINTS.forEach((c, i) => {
      k.cyl(c, [-0.6 + i * 0.4, 1.95, 0.55], 0.15, 0.15, 0.3, 12);
      k.cyl('#efe6cf', [-0.6 + i * 0.4, 2.25, 0.55], 0.155, 0.155, 0.04, 12);
    });
    k.as('metal', () => k.cyl('#d98a4e', [0, 1.95, -0.42], 0.1, 0.15, 0.14, 12));
  },
  packer: (k) => {
    k.wall('#d9674a', 0, T, 0, [1.84, 0.5, 1.3], 0.8);
    k.box('#efe6cf', [0, BY - 0.03, 0], [1.96, 0.07, 1.4]);
    k.box('#4a4a50', [0, BY + 0.001, 0], [1.98, 0.02, 0.66]);
    k.wall('#d9674a', 0, BY, -0.58, [1.3, 1.05, 0.3], 0.9);
    k.box('#efe6cf', [0, BY + 1.07, -0.55], [1.36, 0.06, 0.4]);
    k.box('#d9674a', [0, BY + 0.98, -0.1], [0.8, 0.2, 0.9]);
    for (let i = 0; i < 6; i++) k.box(i % 2 ? '#cf9f66' : '#c08f57', [0.2, BY + 1.13 + i * 0.035, -0.5], [0.6, 0.03, 0.36], [0, i * 0.03, 0]);
    k.add(new THREE.CylinderGeometry(0.16, 0.16, 0.14, 16).rotateX(Math.PI / 2).translate(-0.42, BY + 1.27, -0.55), '#f1ede2');
    k.add(new THREE.CylinderGeometry(0.05, 0.05, 0.16, 10).rotateX(Math.PI / 2).translate(-0.42, BY + 1.27, -0.55), '#c79a63');
    k.box('#2f333a', [-0.3, 0.42, 0.66], [0.34, 0.2, 0.03]);
  },
};

const DECOR: Partial<Record<PieceKind, (k: Kit) => void>> = {
  sofa: (k) => {
    k.at([0, 0, 0], 0, () => {
      k.cyl('#c9694f', [0, T, 0], 0.98, 0.98, 0.015, 28);
      k.cyl('#efe0bd', [0, T + 0.004, 0], 0.84, 0.84, 0.016, 28);
      k.cyl('#d98a6a', [0, T + 0.008, 0], 0.7, 0.7, 0.017, 28);
      // Faces along +X.
      k.at([-0.62, T, 0], 0, () => {
        k.box('#4b8b86', [0, 0.2, 0], [0.62, 0.24, 1.5]);
        k.box('#3b7d7a', [-0.24, 0.48, 0], [0.2, 0.5, 1.5]);
        for (const s of [-1, 1]) {
          k.box('#3b7d7a', [0, 0.32, s * 0.72], [0.64, 0.36, 0.16]);
          k.box('#5b9b95', [0.06, 0.36, s * 0.32], [0.48, 0.12, 0.6]);
        }
        k.box('#efb83a', [-0.06, 0.52, 0.42], [0.1, 0.28, 0.28], [0, 0, 0.3]);
        k.box('#efe6cf', [-0.06, 0.52, -0.45], [0.1, 0.26, 0.26], [0, 0.2, 0.3]);
      });
      k.cyl('#8a5a38', [0.36, T + 0.3, 0], 0.3, 0.3, 0.05, 16);
      k.cyl('#6d4a33', [0.36, T, 0], 0.05, 0.12, 0.3, 8);
      k.cyl('#d9583f', [0.28, T + 0.35, -0.08], 0.05, 0.045, 0.09, 10);
      k.box('#4f7fae', [0.45, T + 0.365, 0.1], [0.18, 0.03, 0.13], [0, 0.4, 0]);
    });
  },
  lamp: (k) => {
    k.cyl('#4a4a50', [0, T, 0], 0.16, 0.19, 0.05, 14);
    k.cyl('#d98a4e', [0, T + 0.05, 0], 0.022, 0.022, 1.3, 8);
    k.as('glow', () => k.cyl('#ffe0a0', [0, T + 1.24, 0], 0.13, 0.19, 0.24, 14));
    k.cyl('#efb83a', [0, T + 1.48, 0], 0.135, 0.135, 0.02, 14);
  },
};
const pieceCache = new Map<string, Geoms>();
export function pieceGeoms(kind: PieceKind, seed = 0): Geoms {
  if (kind === 'belt') return beltStraight();
  if (kind === 'split') return splitter();
  const key = kind === 'plant' ? `plant${seed % 6}` : kind;
  let g = pieceCache.get(key);
  if (!g) {
    g = kind === 'plant' ? kit((k) => pot(k, 0, T, 0, 1.35, (seed % 6) + 1)) : kit((MACHINE[kind as MachineKind] ?? DECOR[kind]) as (k: Kit) => void);
    pieceCache.set(key, g);
  }
  return g;
}

export const blade = lazy(() =>
  kit((k) =>
    k.as('metal', () => {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < 48; i++) {
        const r = i % 2 ? 0.42 : 0.48, a = (i / 48) * Math.PI * 2;
        pts.push([Math.cos(a) * r, Math.sin(a) * r]);
      }
      k.plate('#c9ced3', pts, 0.03, [0, 0, 0]);
      for (let i = 0; i < 4; i++) k.box('#8f959c', [Math.cos(i * 1.57) * 0.22, Math.sin(i * 1.57) * 0.22, 0], [0.09, 0.09, 0.034], [0, 0, i * 1.57]);
    }),
  ),
);
export const press = lazy(() =>
  kit((k) => {
    k.box('#efe6cf', [0, 0, 0], [0.56, 0.08, 0.5]);
    k.as('metal', () => k.cyl('#9aa0a7', [0, 0.04, 0], 0.06, 0.06, 0.4, 10));
  }),
);
/** A machine's signal lamp (green: works, yellow: waits, red: can't put its work down). */
export const LAMP_AT: Record<MachineKind, V3> = { saw: [0.42, BY + 1.2, -0.42], assembler: [-0.84, 0.72, -0.44], paint: [0.72, 2.03, -0.6], packer: [0.5, BY + 1.42, -0.55] };
/** Where a machine's worker stands. */
export const WORKER_AT: V3 = [0, 0, 1.16];
/** Top of the machines that are joined to the dust pipe (their frame). */
export const PIPE_AT: Partial<Record<MachineKind, V3>> = { saw: [0, BY + 1.2, -0.42], paint: [0, 2.05, -0.42] };

// ---------------------------------------------------------------- robots

export const ROBOT = { h0: 0.75, L: 0.95 };
export const robotBase = (color: string) =>
  kit((k) => {
    k.cyl('#4a4a50', [0, T, 0], 0.3, 0.36, 0.12, 14);
    k.cyl(color, [0, T + 0.12, 0], 0.2, 0.26, ROBOT.h0 - T - 0.2, 14);
  });
export const robotParts = (color: string, L: number) => ({
  head: kit((k) => {
    k.cyl('#efe6cf', [0, -0.16, 0], 0.19, 0.19, 0.12, 14);
    k.box(color, [0, 0.02, 0], [0.26, 0.24, 0.3]);
  }),
  up: kit((k) => {
    k.box(color, [L / 2, 0, 0], [L, 0.17, 0.16]);
    k.box('#efe6cf', [L / 2, 0, 0], [L * 0.5, 0.08, 0.17]);
    for (const p of [0, L]) k.add(new THREE.CylinderGeometry(0.13, 0.13, 0.24, 14).rotateX(Math.PI / 2).translate(p, 0, 0), '#4a4a50');
  }),
  low: kit((k) => {
    k.box(color, [L / 2, 0, 0], [L, 0.12, 0.12]);
    k.add(new THREE.CylinderGeometry(0.08, 0.08, 0.18, 12).rotateX(Math.PI / 2).translate(L, 0, 0), '#4a4a50');
  }),
  hand: kit((k) => {
    k.cyl('#9aa0a7', [0, -0.14, 0], 0.045, 0.045, 0.14, 8);
    k.box('#4a4a50', [0, -0.16, 0], [0.24, 0.05, 0.12]);
    for (const s of [-1, 1]) k.box('#efb83a', [s * 0.11, -0.22, 0], [0.03, 0.12, 0.1]);
  }),
});

// ---------------------------------------------------------------- people, cat

/** A worker facing +X, feet at y = 0; the arms are apart (shoulders at y 0.62, z ±0.17). */
export const COATS = ['#5b86a8', '#c9694f', '#7c9a5b', '#4b8b86'];
export const body = (coat: string, hat: string) =>
  kit((k) => {
    for (const s of [-1, 1]) {
      k.box('#4b5a72', [0, 0.17, s * 0.075], [0.11, 0.32, 0.1]);
      k.box('#5d3f2c', [0.03, 0.03, s * 0.075], [0.18, 0.07, 0.11]);
    }
    k.cyl(coat, [0, 0.31, 0], 0.13, 0.17, 0.36, 9);
    k.box('#efe6cf', [0.125, 0.43, 0], [0.06, 0.22, 0.17]);
    k.add(new THREE.SphereGeometry(0.135, 12, 9).translate(0, 0.79, 0), C.skin);
    k.add(new THREE.SphereGeometry(0.148, 12, 6, 0, 6.3, 0, 1.45).translate(-0.005, 0.81, 0), hat);
    k.box(hat, [0.12, 0.825, 0], [0.12, 0.025, 0.2]);
    for (const s of [-1, 1]) k.box('#2f333a', [0.128, 0.79, s * 0.048], [0.02, 0.035, 0.022]);
  });
export const arm = (coat: string) =>
  kit((k) => {
    k.box(coat, [0, -0.11, 0], [0.085, 0.24, 0.085]);
    k.add(new THREE.SphereGeometry(0.05, 8, 6).translate(0, -0.25, 0), C.skin);
  });
/** Curled up on the sofa (its frame: the sofa's). */
export const CAT_AT: V3 = [-0.52, T + 0.42, 0.1];
export const cat = lazy(() =>
  kit((k) => {
    const ball = (c: string, r: number, at: V3, s: V3 = [1, 1, 1], n = 12) => k.add(new THREE.SphereGeometry(r, n, Math.round(n * 0.7)).scale(...s).translate(...at), c);
    // A loaf with stripes over its back, the tail round its side.
    ball('#e39a4c', 0.17, [0, 0.1, 0], [1, 0.66, 1.25], 16);
    ball('#e39a4c', 0.1, [-0.09, 0.08, -0.1], [0.9, 0.85, 1.1]);
    for (const [z, r] of [[-0.12, 0.93], [-0.045, 1], [0.03, 0.99]]) k.add(new THREE.TorusGeometry(0.163 * r, 0.012, 5, 16, Math.PI * 0.7).rotateZ(Math.PI * 0.15).scale(1, 0.68, 1).translate(0, 0.104, z), '#c06f2c');
    k.add(new THREE.TorusGeometry(0.17, 0.028, 7, 16, 2.7).rotateX(Math.PI / 2).rotateY(-0.35).translate(0.02, 0.035, -0.04), '#c97f38');
    ball('#fbeedd', 0.03, [0.176, 0.035, 0.03]);
    for (const s of [-1, 1]) ball('#fbeedd', 0.036, [0.055 + s * 0.05, 0.028, 0.225], [1, 0.8, 1.5], 10);
    // The head, looking at you.
    k.at([0.055, 0.17, 0.2], 0.12, () => {
      ball('#e8a55a', 0.1, [0, 0, 0], [1.1, 0.95, 0.95], 16);
      for (const s of [-1, 1]) {
        k.add(new THREE.ConeGeometry(0.042, 0.085, 4).rotateY(Math.PI / 4).rotateZ(-s * 0.22).translate(s * 0.066, 0.112, -0.005), '#c97f38');
        k.add(new THREE.ConeGeometry(0.024, 0.055, 4).rotateY(Math.PI / 4).rotateZ(-s * 0.22).translate(s * 0.064, 0.106, 0.014), '#f2b8a2');
        ball('#fbeedd', 0.033, [s * 0.021, -0.034, 0.083], [1, 0.8, 0.75], 9);
        // Eyes: green, a dark slit, a glint.
        ball('#cfe27a', 0.024, [s * 0.043, 0.014, 0.079], [1, 1.05, 0.6], 10);
        ball('#23252b', 0.015, [s * 0.043, 0.014, 0.0885], [0.72, 1.25, 0.6], 8);
        for (const [y, a] of [[-0.024, 0.1], [-0.038, -0.1]]) k.box('#fff8ea', [s * 0.085, y, 0.082], [0.075, 0.003, 0.003], [0, -s * 0.35, s * a]);
      }
      k.as('glow', () => { for (const s of [-1, 1]) ball('#ffffff', 0.0055, [s * 0.043 + 0.006, 0.024, 0.0965], [1, 1, 1], 6); });
      ball('#e0787a', 0.012, [0, -0.013, 0.104], [1.2, 0.8, 0.8], 8);
      for (const x of [-0.03, 0, 0.03]) k.box('#c06f2c', [x, 0.075, 0.062], [0.011, 0.045, 0.012], [-0.65, 0, 0]);
    });
  }),
);

// ---------------------------------------------------------------- lorry, forklift, pallet truck, planks

/** Its back at z = 0, the cab towards +Z. */
export const lorry = lazy(() =>
  kit((k) => {
    k.box('#4a4a50', [0, 0.36, 1.9], [1.3, 0.14, 3.9]);
    k.box('#efe6cf', [0, 0.47, 1.35], [1.72, 0.09, 2.7]);
    for (const s of [-1, 1]) {
      k.box('#efe6cf', [s * 0.83, 1.1, 1.35], [0.06, 1.25, 2.7]);
      k.box('#d9674a', [s * 0.866, 0.9, 1.35], [0.02, 0.22, 2.7]);
    }
    k.box('#e6dabd', [0, 1.1, 2.68], [1.7, 1.25, 0.06]);
    for (let i = 0; i < 5; i++) k.box('#4a4a50', [0, 1.72, 0.1 + i * 0.62], [1.7, 0.05, 0.05]);
    k.wall('#d9674a', 0, 0.42, 3.4, [1.5, 1.05, 1.05], 0.85);
    k.box('#efe6cf', [0, 1.5, 3.36], [1.4, 0.08, 0.95]);
    k.box('#2f4a55', [0, 1.13, 3.93], [1.3, 0.42, 0.03]);
    for (const s of [-1, 1]) {
      k.box('#2f4a55', [s * 0.755, 1.13, 3.5], [0.02, 0.38, 0.6]);
      k.as('glow', () => k.box('#fff0bd', [s * 0.5, 0.62, 3.935], [0.2, 0.12, 0.02]));
      for (const z of [0.6, 1.15, 3.35]) {
        k.add(new THREE.CylinderGeometry(0.31, 0.31, 0.24, 16).rotateZ(Math.PI / 2).translate(s * 0.68, 0.31, z), '#2f333a');
        k.add(new THREE.CylinderGeometry(0.15, 0.15, 0.26, 10).rotateZ(Math.PI / 2).translate(s * 0.69, 0.31, z), '#efe6cf');
      }
    }
  }),
);
/** Bed of the lorry. */
export const BED_Y = 0.515;
/** Forks towards +X; the pallet's middle at x = 1.05. */
export const FORK_REACH = 1.05;
export const forklift = lazy(() =>
  kit((k) => {
    k.box('#efb83a', [-0.35, 0.34, 0], [0.95, 0.34, 0.66]);
    k.box('#d99f28', [-0.72, 0.52, 0], [0.26, 0.3, 0.62]);
    k.box('#4a4a50', [-0.35, 0.56, 0], [0.4, 0.1, 0.44]);
    for (const s of [-1, 1]) {
      k.bar('#4a4a50', [-0.68, 0.6, s * 0.28], [-0.55, 1.36, s * 0.28], 0.05);
      k.bar('#4a4a50', [0.08, 0.5, s * 0.28], [-0.08, 1.36, s * 0.28], 0.05);
      k.box('#4a4a50', [0.18, 0.72, s * 0.2], [0.07, 1.25, 0.07]);
      for (const x of [-0.66, 0]) k.add(new THREE.CylinderGeometry(0.17, 0.17, 0.14, 14).rotateX(Math.PI / 2).translate(x, 0.17, s * 0.32), '#2f333a');
    }
    k.box('#efb83a', [-0.32, 1.38, 0], [0.62, 0.05, 0.66]);
    k.at([-0.38, 0.3, 0], 0, () => person(k, 0, 0, '#5b86a8', C.white, 0), 9.5);
  }),
);
export const forks = lazy(() =>
  kit((k) => {
    for (const s of [-1, 1]) k.box('#6b6f76', [0.72, 0.05, s * 0.2], [1, 0.04, 0.1]);
    k.box('#6b6f76', [0.24, 0.22, 0], [0.05, 0.34, 0.5]);
  }),
);
/** A hand pallet truck (the forks are the same); its handle leans back to the worker. */
export const palletTruck = lazy(() =>
  kit((k) => {
    k.box('#d9674a', [0.12, 0.2, 0], [0.22, 0.28, 0.4]);
    k.bar('#4a4a50', [0.08, 0.3, 0], [-0.32, 0.86, 0], 0.045);
    k.bar('#4a4a50', [-0.32, 0.86, -0.16], [-0.32, 0.86, 0.16], 0.05);
    for (const s of [-1, 1]) k.add(new THREE.CylinderGeometry(0.08, 0.08, 0.07, 12).rotateX(Math.PI / 2).translate(0.1, 0.08, s * 0.12), '#2f333a');
  }),
);
/** The delivered planks: a stack `layers` (1–10) high. */
export const plankStack = (() => {
  const made: Geoms[] = [];
  return (layers: number): Geoms =>
    (made[layers] ??= kit((k) => {
      for (let l = 0; l < layers; l++)
        for (let i = 0; i < 7; i++)
          k.box([C.plank, C.plankB, '#e0b478'][Math.floor(rnd(l * 9 + i) * 3)], [(rnd(l * 5 + i) - 0.5) * 0.08, 0.09 + 0.045 + l * 0.095, -0.57 + i * 0.19], [1.6, 0.085, 0.175]);
    }));
})();
