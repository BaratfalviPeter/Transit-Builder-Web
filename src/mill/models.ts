/** Models of the lumber mill's inside: trees, logs, people's tools, vehicles, the hall and its machines. (Built once, shared.) */

import * as THREE from 'three';
import { type MachineId, type TreeKind, type TreeStage } from '../sim/mill';
import { Kit, rnd, type Geoms, type V3 } from '../render/modelKit';
import { C } from '../render/modelParts';
import { FLOOR, HALL, WATER, clamp, flat, kit, mix } from './land';

const cache = new Map<string, Geoms>();
/** Made the first time it is asked for. */
export const cached = (key: string, f: (k: Kit) => void): Geoms => {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = kit(f)));
  return g;
};

// ---------------------------------------------------------------- trees
const jag = (r: number, h: number, seg: number, seed: number) => {
  const g = new THREE.ConeGeometry(r, h, seg, 1, false), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), R = Math.hypot(x, z); if (R < 0.01) continue; const a = Math.round((Math.atan2(z, x) / 6.2832) * seg + seg) % seg; const f = (a % 2 ? 0.8 : 1.06) + (rnd(seed + a) - 0.5) * 0.16; p.setXYZ(i, x * f, y - (a % 2 ? 0 : h * 0.09) + (rnd(seed + a * 3) - 0.5) * h * 0.07, z * f); }
  return flat(g);
};
const blob = (r: number, seed: number, sy = 0.86) => {
  const g = new THREE.IcosahedronGeometry(r, 1), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), f = 0.88 + rnd(Math.round(x * 40 / r) * 3 + Math.round(y * 40 / r) * 7 + Math.round(z * 40 / r) * 11 + seed) * 0.24; p.setXYZ(i, x * f, y * f * sy, z * f); }
  return flat(g);
};
const BARK = '#7b5233', BARK_D = '#63402a', PALE = '#eec48a', PALE_D = '#d9a865';
/** A tree; stage 0 seedling, 1 young, 2 ripe, 3 old. */
/** Heights by stage. */
export const TALL: Record<TreeKind, number[]> = { pine: [0.42, 1.75, 3.7, 4.9], oak: [0.36, 1.45, 3.1, 4.3], poplar: [0.45, 2.1, 4.5, 5.4] };
const GREENS: Record<TreeKind, string[]> = { pine: ['#3c6a45', '#4b7c4a', '#5f9152', '#76a45a'], oak: ['#6d8a3a', '#7f9b40', '#94ac49', '#a9bb55'], poplar: ['#7d9c46', '#92b04e', '#a8c25b', '#bcd06a'] };
function treeOn(k: Kit, kind: TreeKind, stage: number, seed: number): void {
  const H = TALL[kind][stage] * (0.94 + rnd(seed) * 0.12), G = GREENS[kind];
  if (stage === 0) {
    k.bar('#8a6a3c', [0, 0, 0], [0, H * 0.7, 0], 0.035);
    if (kind === 'pine') for (let i = 0; i < 2; i++) k.add(jag(0.15 - i * 0.05, 0.22, 7, seed + i).translate(0, H * (0.45 + i * 0.34), 0), G[2 + i]);
    else for (let i = 0; i < 4; i++) k.add(blob(kind === 'oak' ? 0.09 : 0.07, seed + i, kind === 'oak' ? 0.8 : 1.3).translate(Math.cos(i * 2.1) * 0.08, H * (0.5 + i * 0.16), Math.sin(i * 2.1) * 0.08), G[1 + (i % 3)]);
    return;
  }
  const r = H * (kind === 'oak' ? [0, 0.035, 0.05, 0.075][stage] : [0, 0.026, 0.034, 0.045][stage]);
  const tr = kind === 'poplar' ? '#b9a888' : stage === 3 ? BARK_D : BARK;
  if (kind === 'pine') {
    k.add(flat(new THREE.CylinderGeometry(r * 0.35, r, H * 0.8, 7).translate(0, H * 0.4, 0)), tr);
    const n = [0, 4, 6, 7][stage], bare = [0, 0.1, 0.2, 0.26][stage], W = H * [0, 0.27, 0.25, 0.27][stage];
    for (let i = 0; i < n; i++) { const u = i / (n - 1), y = mix(bare, 0.86, u) * H, R = mix(W, W * 0.24, u ** 0.9), h = H * mix(0.27, 0.17, u); const base = G[Math.min(3, Math.floor(u * 3 + rnd(seed + i) * 0.9))]; k.add(jag(R, h, 11, seed * 7 + i * 13).rotateY(i * 1.3).translate((rnd(seed + i * 3) - 0.5) * r, y + h * 0.42, 0), base, undefined, (x, yy, z) => 0.66 + 0.42 * clamp(Math.hypot(x, z) / R) + 0.05 * clamp((yy - y) / h)); }
  } else if (kind === 'oak') {
    k.add(flat(new THREE.CylinderGeometry(r * 0.7, r * 1.15, H * 0.5, 8).translate(0, H * 0.25, 0)), tr);
    for (let i = 0; i < 5; i++) k.bar(tr, [0, 0.03, 0], [Math.cos(i * 1.26 + seed) * r * 2, 0, Math.sin(i * 1.26 + seed) * r * 2], r * 0.55);
    const n = [0, 5, 9, 13][stage], W = H * [0, 0.22, 0.3, 0.36][stage];
    for (let i = 0; i < n; i++) { const a = i * 2.4 + seed, q = i === 0 ? 0 : Math.sqrt(i / n), y = H * mix(0.86, 0.5, q ** 1.6) + (rnd(seed + i) - 0.5) * H * 0.05, x = Math.cos(a) * W * q, z = Math.sin(a) * W * q, R = H * [0, 0.17, 0.165, 0.15][stage] * (0.85 + rnd(seed + i * 5) * 0.35); if (i % 2 && stage > 1) k.bar(tr, [0, H * 0.4, 0], [x * 0.85, y, z * 0.85], r * 0.5); k.add(blob(R, seed + i * 9).translate(x, y, z), G[Math.min(3, Math.floor(clamp((y / H - 0.45) / 0.4) * 2.6 + rnd(seed + i * 7) * 1.2))], undefined, (_x, yy) => 0.74 + 0.32 * clamp((yy - y + R) / (2 * R))); }
  } else {
    k.add(flat(new THREE.CylinderGeometry(r * 0.4, r, H * 0.7, 7).translate(0, H * 0.35, 0)), tr);
    const n = [0, 5, 8, 9][stage];
    for (let i = 0; i < n; i++) { const u = i / (n - 1), y = H * mix(0.26, 0.93, u), R = H * [0, 0.12, 0.115, 0.135][stage] * Math.sin(mix(0.75, 2.75, u)) + 0.04; k.add(blob(R, seed + i * 9, 1.35).translate((rnd(seed + i) - 0.5) * R * 0.5, y, (rnd(seed + i * 3) - 0.5) * R * 0.5), G[Math.min(3, Math.floor(u * 2.4 + rnd(seed + i * 7) * 1.4))], undefined, (_x, yy) => 0.78 + 0.28 * clamp((yy - y + R) / (2 * R))); }
  }
}export const VARIANTS = 3;
export const tree = (kind: TreeKind, stage: TreeStage, v: number) => cached(`${kind}${stage}${v}`, (k) => treeOn(k, kind, stage, v * 17 + 3));
export const giant = () => cached('giant', (k) => {
  const T = '#7a5236';
  k.add(flat(new THREE.CylinderGeometry(0.42, 0.78, 4.6, 11, 4).translate(0, 2.3, 0)), T, undefined, (x, y, z) => 0.72 + 0.34 * clamp(y / 3) + 0.12 * Math.sin(Math.atan2(z, x) * 9));
  for (let i = 0; i < 8; i++) { const a = i * 0.785 + 0.2, R = 1.25 + rnd(i) * 0.6; k.bar('#6b452d', [Math.cos(a) * 0.4, 0.75, Math.sin(a) * 0.4], [Math.cos(a) * 0.95, 0.18, Math.sin(a) * 0.95], 0.3); k.bar('#6b452d', [Math.cos(a) * 0.9, 0.2, Math.sin(a) * 0.9], [Math.cos(a + 0.15) * R, -0.02, Math.sin(a + 0.15) * R], 0.19); }
  for (let i = 0; i < 8; i++) { const a = i * 0.9, y = 3 + (i % 4) * 0.5; k.bar(T, [0, y, 0], [Math.cos(a) * 1.9, y + 1.2, Math.sin(a) * 1.9], 0.24); }
  const G = ['#4f7a40', '#628d45', '#7ba24c', '#98b757'];
  for (let i = 0; i < 26; i++) { const a = i * 2.4, q = Math.sqrt(i / 26), y = mix(7.3, 4.5, q ** 1.7) + (rnd(i) - 0.5) * 0.4, R = 0.92 * (0.8 + rnd(i * 3) * 0.4), x = Math.cos(a) * 2.75 * q, z = Math.sin(a) * 2.75 * q; k.add(blob(R, i * 9).translate(x, y, z), G[Math.min(3, Math.floor(clamp((y - 4.2) / 3) * 2.7 + rnd(i * 7) * 1.2))], undefined, (_x, yy) => 0.72 + 0.34 * clamp((yy - y + R) / (2 * R))); }
  // An owl's hollow, a swing.
  k.add(new THREE.SphereGeometry(0.2, 10, 8).scale(1, 1.25, 0.4).translate(0.05, 2.3, 0.56), '#2b1c14');
  k.add(flat(new THREE.SphereGeometry(0.12, 8, 6).scale(1, 1.2, 0.8).translate(0.05, 2.22, 0.64)), '#c9a06a'); for (const s of [-1, 1]) { k.box('#fff6d8', [0.05 + s * 0.045, 2.28, 0.735], [0.055, 0.055, 0.02]); k.box('#241a14', [0.05 + s * 0.045, 2.28, 0.748], [0.024, 0.024, 0.01]); }
});
export const giantStump = () => cached('giantStump', (k) => {
  k.add(flat(new THREE.CylinderGeometry(0.7, 0.8, 0.55, 11).translate(0, 0.27, 0)), '#7a5236');
  k.cyl('#efc88e', [0, 0.54, 0], 0.64, 0.64, 0.02, 11); k.cyl('#d99f5e', [0, 0.55, 0], 0.4, 0.4, 0.02, 11); k.cyl('#efc88e', [0, 0.56, 0], 0.18, 0.18, 0.02, 9);
  for (let i = 0; i < 8; i++) { const a = i * 0.785 + 0.2, R = 1.25 + rnd(i) * 0.6; k.bar('#6b452d', [Math.cos(a) * 0.6, 0.24, Math.sin(a) * 0.6], [Math.cos(a + 0.15) * R, -0.02, Math.sin(a + 0.15) * R], 0.19); }
});
const logOn = (k: Kit, r: number, len: number, bark = true, seed = 0) => {
  k.add(flat(new THREE.CylinderGeometry(r * 0.95, r, len, 10, 1, true).rotateZ(Math.PI / 2)), bark ? (seed % 2 ? BARK : '#8a5d3a') : PALE);
  if (bark) for (let i = 0; i < 5; i++) { const a = i * 1.26 + seed; k.box(BARK_D, [(rnd(i + seed) - 0.5) * len * 0.5, Math.cos(a) * r * 0.97, Math.sin(a) * r * 0.97], [len * 0.35, 0.02, 0.03], [a, 0, 0]); }
  for (const s of [-1, 1]) { k.add(new THREE.CylinderGeometry(r * 0.97, r * 0.97, 0.01, 10).rotateZ(Math.PI / 2).translate((s * len) / 2, 0, 0), bark ? BARK_D : PALE_D); k.add(new THREE.CylinderGeometry(r * 0.84, r * 0.84, 0.014, 10).rotateZ(Math.PI / 2).translate(s * (len / 2 + 0.002), 0, 0), '#efc88e'); k.add(new THREE.CylinderGeometry(r * 0.5, r * 0.5, 0.018, 10).rotateZ(Math.PI / 2).translate(s * (len / 2 + 0.003), 0, 0), '#d99f5e'); k.add(new THREE.CylinderGeometry(r * 0.2, r * 0.2, 0.022, 8).rotateZ(Math.PI / 2).translate(s * (len / 2 + 0.004), 0, 0), '#efc88e'); }
};export const log = (i: number, bark = true, len = 2.1, r = 0.19) => cached(`log${i % 2}${bark}${len}${r}`, (k) => logOn(k, r, len, bark, i % 2));
export const stump = () => cached('stump', (k) => { k.add(flat(new THREE.CylinderGeometry(0.17, 0.23, 0.24, 9).translate(0, 0.12, 0)), BARK); k.cyl('#efc88e', [0, 0.235, 0], 0.15, 0.15, 0.014, 9); k.cyl('#d99f5e', [0, 0.24, 0], 0.09, 0.09, 0.014, 9); k.cyl('#efc88e', [0, 0.245, 0], 0.04, 0.04, 0.014, 7); for (let j = 0; j < 4; j++) k.bar(BARK, [0, 0.07, 0], [Math.cos(j * 1.6) * 0.33, 0, Math.sin(j * 1.6) * 0.33], 0.09); });
/** A freshly planted seedling's mound. */
export const mound = () => cached('mound', (k) => k.cyl('#6f4730', [0, 0, 0], 0.07, 0.19, 0.06, 8));

// ---------------------------------------------------------------- people and animals
export type ToolKind = 'axe' | 'pole' | 'spade' | 'rake';
/** Held in the hand at the end of an arm. */
export const tool = (tool: ToolKind) => cached(`tool-${tool}`, (k) => {
  if (tool === 'axe') { k.bar('#a5764a', [0, -0.25, 0], [0.62, -0.3, 0], 0.045); k.as('metal', () => k.box('#aab3bb', [0.6, -0.38, 0], [0.13, 0.24, 0.05])); k.box('#c8402f', [0.6, -0.27, 0], [0.11, 0.06, 0.06]); }
  if (tool === 'pole') { k.bar('#c08f57', [-0.55, -0.2, 0], [1.5, -0.45, 0], 0.05); k.as('metal', () => k.box('#aab3bb', [1.52, -0.45, 0], [0.14, 0.05, 0.05])); }
  if (tool === 'spade') { k.bar('#a5764a', [0, 0.35, 0.02], [0, -0.55, 0.02], 0.045); k.as('metal', () => k.box('#aab3bb', [0, -0.68, 0.02], [0.05, 0.28, 0.2])); }
  if (tool === 'rake') { k.bar('#a5764a', [-0.3, -0.1, 0], [0.9, -0.5, 0], 0.04); k.box('#a5764a', [0.92, -0.52, 0], [0.05, 0.05, 0.42]); }});
export const deer = (antler: boolean) => cached(`deer${antler}`, (k) => {
  const c = '#b57a48', d = '#8f5c36';
  k.add(flat(new THREE.CylinderGeometry(0.14, 0.16, 0.6, 8).rotateZ(Math.PI / 2).translate(0, 0.62, 0)), c); k.box('#ead9ba', [0, 0.5, 0], [0.42, 0.05, 0.16]);
  for (const x of [-0.22, 0.22]) for (const z of [-0.08, 0.08]) k.bar(d, [x, 0, z], [x * 0.95, 0.56, z], 0.05);
  k.bar(c, [0.25, 0.66, 0], [0.44, 0.98, 0], 0.13); k.box(c, [0.53, 1.03, 0], [0.26, 0.14, 0.14]); k.box(d, [0.67, 1.0, 0], [0.06, 0.08, 0.09]); k.box('#f4ead2', [-0.32, 0.68, 0], [0.06, 0.13, 0.1]);
  for (const s of [-1, 1]) { k.box(c, [0.44, 1.12, s * 0.12], [0.05, 0.07, 0.13]); k.box('#241a14', [0.56, 1.06, s * 0.073], [0.035, 0.035, 0.01]); if (antler) { k.bar('#e6d3a8', [0.46, 1.1, s * 0.04], [0.36, 1.42, s * 0.2], 0.03); k.bar('#e6d3a8', [0.41, 1.26, s * 0.12], [0.56, 1.4, s * 0.2], 0.025); k.bar('#e6d3a8', [0.36, 1.42, s * 0.2], [0.44, 1.58, s * 0.24], 0.025); } }
});export const horse = () => cached('horse', (k) => {
  const c = '#a8693c', d = '#4a2f20', w = '#f1e6cf';
  k.add(flat(new THREE.CylinderGeometry(0.26, 0.29, 1.05, 9).rotateZ(Math.PI / 2).translate(0, 0.98, 0)), c);
  for (const [x, z, s] of [[-0.42, -0.14, -0.1], [-0.4, 0.14, 0.12], [0.4, -0.14, 0.14], [0.42, 0.14, -0.08]]) { k.bar(c, [x, 0.9, z], [x + s, 0.28, z], 0.13); k.box(w, [x + s, 0.12, z], [0.16, 0.24, 0.15]); }
  k.bar(c, [0.42, 1.1, 0], [0.78, 1.62, 0], 0.28, 0.24); k.box(c, [0.95, 1.6, 0], [0.42, 0.22, 0.2], [0, 0, -0.45]); k.box(w, [1.02, 1.62, 0], [0.3, 0.12, 0.08], [0, 0, -0.45]);
  for (let i = 0; i < 6; i++) k.box(d, [0.36 + i * 0.07, 1.36 + i * 0.09, 0], [0.13, 0.16, 0.08], [0, 0, 0.6]);
  for (const s of [-1, 1]) { k.box(c, [0.78, 1.8, s * 0.07], [0.06, 0.14, 0.05]); k.bar('#6d3d24', [0.3, 1.02, s * 0.29], [-0.75, 0.72, s * 0.26], 0.035); }
  k.bar(d, [-0.52, 1.15, 0], [-0.72, 0.55, 0], 0.11);
  k.add(new THREE.TorusGeometry(0.3, 0.06, 6, 12).rotateY(Math.PI / 2).rotateZ(0.5).translate(0.42, 1.12, 0), '#c8402f'); k.box('#c8402f', [0, 1.02, 0], [0.12, 0.6, 0.6]);
});

// ---------------------------------------------------------------- vehicles, planks
/** A truck 4.7 long, its cab towards +X: with stakes for logs, or a flat bed for planks. */
export const truck = (cab: string, bed: 'logs' | 'planks') => cached(`truck${cab}${bed}`, (k) => {
  k.box('#4a4a50', [0, 0.42, 0], [4.7, 0.14, 0.7]);
  k.wall(cab, 1.85, 0.42, 0, [1.05, 1.15, 1.4], 0.85); k.box('#efe6cf', [1.83, 1.61, 0], [1.0, 0.09, 1.34]);
  k.box('#2f4a55', [2.385, 1.18, 0], [0.03, 0.44, 1.2]); k.box('#4a4a50', [2.45, 0.42, 0], [0.12, 0.2, 1.4]); k.box('#efe6cf', [2.39, 0.72, 0], [0.03, 0.2, 0.6]);
  for (const s of [-1, 1]) { k.box('#2f4a55', [1.98, 1.18, s * 0.705], [0.6, 0.4, 0.02]); k.as('glow', () => k.box('#fff0bd', [2.39, 0.72, s * 0.5], [0.03, 0.14, 0.2])); for (const x of [-1.75, -1.1, 1.75]) { k.add(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 16).rotateX(Math.PI / 2).translate(x, 0.33, s * 0.58), '#2f333a'); k.add(new THREE.CylinderGeometry(0.16, 0.16, 0.26, 10).rotateX(Math.PI / 2).translate(x, 0.33, s * 0.59), '#efe6cf'); } }
  k.box(cab, [-0.65, 0.53, 0], [3.5, 0.1, 1.4]);
  if (bed === 'logs') {
    for (const x of [-1.9, -0.7, 0.6]) for (const s of [-1, 1]) k.box('#4a4a50', [x, 1.05, s * 0.68], [0.09, 1, 0.07]);
  }
});
/** What lies on it: `n` of 8 logs. */
export const truckLogs = (n: number) => cached(`truckLogs${n}`, (k) => {
  for (let i = 0; i < n; i++) {
    const l = Math.floor(i / 3), j = i % 3;
    k.at([-0.65 + (rnd(i) - 0.5) * 0.12, 0.79 + l * 0.38, (j - (l === 2 ? 0.5 : 1)) * 0.43], 0, () => logOn(k, 0.21, 3.2, true, i));
  }
});
/** A strapped bundle of planks, 1.6 long, foot at y. */
function bundleOn(k: Kit, x: number, y: number, z: number, L = 1.55, layers = 6): void {
  for (const s of [-1, 1]) k.box(C.wood, [x + s * L * 0.3, y + 0.04, z], [0.1, 0.08, 1.02]);
  for (let l = 0; l < layers; l++) for (let i = 0; i < 5; i++) k.box(['#ecc088', '#e0b073', '#f2cc98'][Math.floor(rnd(l * 9 + i + x) * 3)], [x + (rnd(l * 5 + i) - 0.5) * 0.05, y + 0.12 + l * 0.1, z - 0.4 + i * 0.2], [L, 0.088, 0.186]);
  for (const s of [-1, 1]) k.box('#c8402f', [x + s * L * 0.3, y + 0.075 + layers * 0.05, z], [0.05, layers * 0.1 + 0.02, 1.02]);
}
export const bundle = () => cached('bundle', (k) => bundleOn(k, 0, 0, 0, 1.5, 5));

// ---------------------------------------------------------------- the hall and its line
/** The line runs along +X at this z; the conveyor's top; the machines' places on it. */
export const LINE = 4.6;
export const BELT = FLOOR + 0.78;
export const PLACE: Record<MachineId, number> = { lift: 4.6, peel: 8.6, saw: 12.3, tie: 16.1 };
const FY = FLOOR, BY = BELT, WY = WATER, DEB = PLACE.peel, SAW = PLACE.saw, TIE = PLACE.tie;
const WOOD = '#b8703f', WOOD_B = '#a86237', BEAM = '#6d3d24', GREEN = '#4d7a55', GREEN_D = '#3e6446';

/** The floor of boards with its low sill: always there. */
export const hallFloor = () => cached('hallFloor', (k) => {
  const { x0, x1, z0, z1 } = HALL, W = x1 - x0, D = z1 - z0;
    // Stone foot, a floor of boards.
    k.box('#b9b2a4', [(x0 + x1) / 2, FY - 0.32, (z0 + z1) / 2], [W + 0.3, 0.6, D + 0.3]);
    for (let j = 0; j < 22; j++) { const z = z0 + ((j + 0.5) * D) / 22; let x = x0, i = 0; while (x < x1 - 0.01) { const l = Math.min(x1 - x, 1.6 + rnd(j * 7 + i) * 2.2); k.box(['#dcab72', '#d39f64', '#e4b67f', '#cd985e'][Math.floor(rnd(j * 5 + i * 3) * 4)], [x + l / 2, FY - 0.015, z], [l - 0.025, 0.03, D / 22 - 0.02]); x += l; i++; } }
    // Front and left: a low sill.
    k.box('#f1e8d2', [(x0 + x1) / 2, FY + 0.03, z1 + 0.08], [W + 0.3, 0.12, 0.2]); k.box('#f1e8d2', [x0 - 0.08, FY + 0.03, (z0 + z1) / 2], [0.2, 0.12, D + 0.3]);
});
/** The big mill (from its 3rd level): boarded walls, windows, lamps, the sawdust silo. */
export const bigHall = () => cached('bigHall', (k) => {
  const { x0, x1, z0, z1 } = HALL, W = x1 - x0, D = z1 - z0, H = 3.3;
    // Boarded walls with windows: back (z0), right (x1).
    const wall = (len: number, holes: Array<[number, number, number, number]>, at: (u: number, y: number, off: number) => V3, size: (w: number, h: number, t: number) => V3) => {
      const n = Math.round(len / 0.3);
      for (let i = 0; i < n; i++) { const u = ((i + 0.5) * len) / n, h = holes.find((q) => u > q[0] && u < q[0] + q[2]); const c = i % 3 ? WOOD : WOOD_B; const seg = (a: number, b: number) => k.wall(c, ...(() => { const p = at(u, a, 0); return [p[0], p[1], p[2]] as const; })(), size(len / n - 0.018, b - a, 0.14), a === FY ? 0.8 : 1); if (h) { seg(FY, h[1]); seg(h[1] + h[3], FY + H); } else seg(FY, FY + H); }
      for (const [u, y, w, h] of holes) {
        for (const [a, b, c, d] of [[u + w / 2, y, w + 0.24, 0.12], [u + w / 2, y + h, w + 0.24, 0.12]]) k.box('#f1e8d2', at(a, b, 0), size(c, d, 0.24));
        for (const e of [0, 1]) k.box('#f1e8d2', at(u + w * e, y + h / 2, 0), size(0.12, h, 0.22));
        for (let i = 1; i < 4; i++) k.box(GREEN, at(u + (w * i) / 4, y + h / 2, 0), size(0.05, h, 0.08)); for (let i = 1; i < 3; i++) k.box(GREEN, at(u + w / 2, y + (h * i) / 3, 0), size(w, 0.05, 0.08));
      }
      for (let i = 0; i <= Math.round(len / 3.35); i++) { const u = (i * len) / Math.round(len / 3.35); k.box(BEAM, at(u, FY + H / 2, 0.1), size(0.24, H + 0.1, 0.24)); k.bar(BEAM, at(u, FY + H - 0.75, 0.15), at(u, FY + H + 0.05, 0.85), 0.13); }
      k.box(BEAM, at(len / 2, FY + H, 0.1), size(len + 0.2, 0.22, 0.26)); k.box('#f1e8d2', at(len / 2, FY + H + 0.15, 0), size(len + 0.34, 0.09, 0.4)); k.box('#8f8a80', at(len / 2, FY + 0.12, 0), size(len + 0.1, 0.3, 0.24));
    };
    wall(W, [0, 1, 2, 3].map((i) => [0.75 + i * 3.35, FY + 1, 1.85, 1.6] as [number, number, number, number]), (u, y, o) => [x0 + u, y, z0 + o], (w, h, t) => [w, h, t]);
    wall(D, [[0.85, FY + 1, 2.3, 1.6], [4.9, FY, 2.6, 2.5]], (u, y, o) => [x1 - o, y, z0 + u], (w, h, t) => [t, h, w]);
    // The green roof's edge kept over the back wall.
    for (let i = 0; i < 34; i++) k.box(i % 2 ? GREEN : GREEN_D, [x0 - 0.1 + ((i + 0.5) * (W + 0.2)) / 34, FY + H - 0.12, z0 - 0.5], [(W + 0.2) / 34 - 0.01, 0.07, 1.15], [-0.5, 0, 0]);
    // Bulbs on a string, lamps.
    for (let i = 0; i < 4; i++) { const a: V3 = [x0 + i * 3.35, FY + H - 0.5, z0 + 0.35], b: V3 = [x0 + (i + 1) * 3.35, FY + H - 0.5, z0 + 0.35]; let was = a; for (let j = 1; j <= 8; j++) { const u = j / 8, p: V3 = [mix(a[0], b[0], u), a[1] - 0.35 * 4 * u * (1 - u), a[2]]; k.bar('#4a3426', was, p, 0.018); if (j < 8) k.as('glow', () => k.add(new THREE.SphereGeometry(0.045, 8, 6).translate(p[0], p[1] - 0.05, p[2]), '#ffe3a0')); was = p; } }
    // Sawdust: heap below, flying, the pipe to the silo.
    k.add(flat(new THREE.ConeGeometry(0.62, 0.36, 10).translate(SAW + 0.85, FY + 0.18, LINE + 1.0)), '#f0cd92'); k.add(flat(new THREE.ConeGeometry(0.36, 0.22, 9).translate(SAW + 1.45, FY + 0.11, LINE + 1.2)), '#e6bf80');
    k.pipe('#d98a4e', [[SAW, FY + 2.9, LINE - 0.5], [SAW, FY + 3.45, LINE - 0.5], [SAW, FY + 3.45, 1.9], [17.9, FY + 3.45, 1.9], [17.9, FY + 2.6, 1.9]], 0.13, 0.3, 10);
    k.cyl('#4d7a55', [17.9, FY + 1.35, 1.95], 0.62, 0.62, 1.1, 16); k.cyl('#3e6446', [17.9, FY + 2.45, 1.95], 0.2, 0.62, 0.35, 16); k.cyl('#3e6446', [17.9, FY + 0.7, 1.95], 0.62, 0.16, 0.65, 16); for (let i = 0; i < 4; i++) k.bar('#2f333a', [17.9 + Math.cos(i * 1.57 + 0.78) * 0.55, FY, 1.95 + Math.sin(i * 1.57 + 0.78) * 0.55], [17.9 + Math.cos(i * 1.57 + 0.78) * 0.55, FY + 1.5, 1.95 + Math.sin(i * 1.57 + 0.78) * 0.55], 0.07); k.cyl('#f0cd92', [17.9, FY, 1.95], 0.05, 0.4, 0.4, 10);
    // Workbench with saws at the back wall.
    k.box('#8a5a36', [9.2, FY + 0.72, 1.55], [2.2, 0.08, 0.6]); for (const x of [8.2, 10.2]) for (const z of [1.35, 1.75]) k.box('#6d3d24', [x, FY + 0.35, z], [0.1, 0.7, 0.1]); k.box('#c8402f', [8.7, FY + 0.88, 1.5], [0.5, 0.24, 0.3]); k.as('metal', () => k.cyl('#c9ced2', [9.7, FY + 0.76, 1.55], 0.24, 0.24, 0.03, 18));
    k.as('metal', () => { k.add(new THREE.CylinderGeometry(0.42, 0.42, 0.03, 24).rotateX(Math.PI / 2).translate(8.42, FY + 2.1, 1.16), '#cfd4d8'); }); k.add(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 12).rotateX(Math.PI / 2).translate(8.42, FY + 2.1, 1.17), '#c8402f');
});
/** Before that: an open shed over the back of the floor. */
export const shed = () => cached('shed', (k) => {
  const { x0, x1, z0 } = HALL, W = x1 - x0, zf = 3;
  for (let i = 0; i < 44; i++) if (i % 11 !== 7) k.wall(i % 3 ? WOOD : WOOD_B, x0 + ((i + 0.5) * W) / 44, FY, z0, [W / 44 - 0.02, 1.5 + (i % 4) * 0.03, 0.1], 0.8);
  for (let i = 0; i <= 4; i++) {
    const x = x0 + 0.1 + (i * (W - 0.2)) / 4;
    k.box(BEAM, [x, FY + 1.35, z0 + 0.1], [0.18, 2.7, 0.18]);
    k.box(BEAM, [x, FY + 1.12, zf], [0.15, 2.24, 0.15]);
    k.bar(BEAM, [x, FY + 2.64, z0 - 0.2], [x, FY + 2.2, zf + 0.3], 0.13);
  }
  for (let i = 0; i < 40; i++) k.box(i % 9 === 4 ? '#8a5d3a' : i % 2 ? GREEN : GREEN_D, [x0 - 0.2 + ((i + 0.5) * (W + 0.4)) / 40, FY + 2.52, (z0 + zf) / 2], [(W + 0.4) / 40 - 0.015, 0.06, zf - z0 + 0.8], [0.17, 0, 0]);
  k.box('#8a5a36', [9.2, FY + 0.72, 1.75], [2.2, 0.08, 0.6]);
  for (const x of [8.2, 10.2]) for (const z of [1.55, 1.95]) k.box('#6d3d24', [x, FY + 0.35, z], [0.1, 0.7, 0.1]);
  k.box('#c8402f', [8.7, FY + 0.88, 1.7], [0.5, 0.24, 0.3]);
});
export const conveyor = () => cached('conveyor', (k) => {
  const a = 6.5, b = 17.6;
  for (const s of [-1, 1]) k.box('#4b8b86', [(a + b) / 2, BY - 0.09, LINE + s * 0.5], [b - a, 0.16, 0.08]);
  const n = Math.round((b - a) / 0.26); for (let i = 0; i < n; i++) { const x = a + ((i + 0.5) * (b - a)) / n; k.add(new THREE.CylinderGeometry(0.07, 0.07, 0.94, 8).rotateX(Math.PI / 2).translate(x, BY - 0.07, LINE), i % 2 ? '#7d828b' : '#6b7079'); }
  for (let x = a + 0.25; x < b; x += 1.3) for (const s of [-1, 1]) k.box('#2b5c5b', [x, (FY + BY) / 2 - 0.08, LINE + s * 0.44], [0.1, BY - FY - 0.14, 0.1]);
});
/** The machines, at their places. */
export const machine: Record<MachineId, () => Geoms> = {
  lift: () => cached('m-lift', (k) => {
    // Log chain: from the pond up to the line.
    const a: V3 = [2.9, WY - 0.1, LINE], b: V3 = [6.5, BY - 0.12, LINE];
    for (const s of [-1, 1]) { k.bar(BEAM, [a[0], a[1], LINE + s * 0.46], [b[0], b[1], LINE + s * 0.46], 0.12, 0.2); for (const u of [0.35, 0.7]) { const x = mix(a[0], b[0], u), y = mix(a[1], b[1], u); k.box(BEAM, [x, (y - 0.7) / 2 , LINE + s * 0.46], [0.13, y + 0.7, 0.13]); } }
    k.bar('#5a4636', a, b, 0.8, 0.06);
    for (let i = 0; i < 13; i++) { const u = (i + 0.5) / 13; k.as('metal', () => k.add(new THREE.ConeGeometry(0.07, 0.17, 4).translate(mix(a[0], b[0], u), mix(a[1], b[1], u) + 0.1, LINE), '#c8402f')); }
  }),
  peel: () => cached('m-peel', (k) => {
    // Debarker: a ring of knives in a teal house.
    const T = '#3f8f8a', cy = BY + 0.3;
    for (const s of [-1, 1]) { k.wall(T, DEB, FY, LINE + s * 0.86, [1.15, 1.95, 0.42], 0.82); k.box('#f1e8d2', [DEB, FY + 1.97, LINE + s * 0.86], [1.22, 0.07, 0.48]); }
    k.box(T, [DEB, BY + 1.1, LINE], [1.19, 0.24, 2.18]); k.box('#f1e8d2', [DEB, BY + 1.23, LINE], [1.24, 0.08, 2.2]);
    for (const x of [-0.6, 0.6]) { k.add(new THREE.TorusGeometry(0.5, 0.1, 8, 22).rotateY(Math.PI / 2).translate(DEB + x, cy, LINE), '#efb83a'); for (let i = 0; i < 8; i++) { const q = i * 0.785 + 0.3; k.as('metal', () => k.bar('#dfe4e6', [DEB + x, cy + Math.sin(q) * 0.47, LINE + Math.cos(q) * 0.47], [DEB + x * 1.12, cy + Math.sin(q + 0.28) * 0.33, LINE + Math.cos(q + 0.28) * 0.33], 0.09, 0.03)); } }
    for (let i = 0; i < 6; i++) k.box(i % 2 ? '#2f333a' : '#efb83a', [DEB - 0.48 + i * 0.19, BY + 1.1, LINE + 1.1], [0.19, 0.16, 0.03]);
    k.as('glow', () => k.box('#7dff9c', [DEB + 0.4, FY + 1.4, LINE + 1.08], [0.1, 0.1, 0.02])); k.box('#2f333a', [DEB - 0.1, FY + 1.35, LINE + 1.08], [0.5, 0.32, 0.03]);
    // Bark falls down a chute in front, into a box.
    k.box('#2b5c5b', [DEB, FY + 0.72, LINE + 1.3], [0.8, 0.06, 0.6], [0.7, 0, 0]);
    for (const [x, z, w, d] of [[0, 1.52, 1.5, 0.06], [0, 2.38, 1.5, 0.06], [-0.75, 1.95, 0.06, 0.9], [0.75, 1.95, 0.06, 0.9]]) k.box('#a5764a', [DEB + x, FY + 0.26, LINE + z], [w, 0.52, d]);
    for (let i = 0; i < 70; i++) k.box(['#7b5233', '#8a5d3a', '#63402a', '#a87a4c'][i % 4], [DEB + (rnd(i) - 0.5) * 1.3, FY + 0.4 + rnd(i * 3) * 0.28 * (1 - Math.abs(rnd(i) - 0.5)), LINE + 1.95 + (rnd(i * 7) - 0.5) * 0.72], [0.32, 0.03, 0.1], [rnd(i) * 1.2, rnd(i * 5) * 6, rnd(i * 9) * 0.9 - 0.4]);
  }),
  saw: () => cached('m-saw', (k) => {
    // Frame saw: a tall yellow portal, blades side by side, a flywheel.
    const Y = '#e8a23a';
    k.wall('#8f8a80', SAW, FY, LINE, [1.3, 0.42, 2.3], 0.8);
    for (const s of [-1, 1]) { k.wall(Y, SAW, FY + 0.4, LINE + s * 0.88, [0.8, 2.15, 0.36], 0.86); k.box('#f1e8d2', [SAW + 0.41, FY + 1.5, LINE + s * 0.88], [0.03, 1.6, 0.1]); }
    k.box(Y, [SAW, FY + 2.68, LINE], [0.95, 0.42, 2.25]); k.box('#f1e8d2', [SAW, FY + 2.92, LINE], [1.02, 0.08, 2.32]);
    for (let i = 0; i < 9; i++) k.box(i % 2 ? '#2f333a' : '#efb83a', [SAW + 0.48, FY + 2.68, LINE - 0.88 + i * 0.22], [0.02, 0.18, 0.22]);
  }),
  tie: () => cached('m-tie', (k) => {
    // Binder: red portal with a reel of strap.
    const R = '#d9674a';
    for (const s of [-1, 1]) k.wall(R, TIE, FY, LINE + s * 0.88, [0.62, 1.95, 0.34], 0.84);
    k.box(R, [TIE, FY + 2.05, LINE], [0.72, 0.34, 2.15]); k.box('#f1e8d2', [TIE, FY + 2.25, LINE], [0.8, 0.07, 2.22]);
    for (const s of [-0.4, 0.4]) { k.add(new THREE.CylinderGeometry(0.34, 0.34, 0.12, 18).rotateX(Math.PI / 2).translate(TIE, FY + 2.68, LINE + s), '#f1e8d2'); k.add(new THREE.CylinderGeometry(0.26, 0.26, 0.15, 18).rotateX(Math.PI / 2).translate(TIE, FY + 2.68, LINE + s), '#c8402f'); k.box('#2f333a', [TIE, FY + 2.42, LINE + s], [0.1, 0.4, 0.05]); }
    k.box('#2f333a', [TIE, FY + 1.3, LINE + 1.07], [0.4, 0.34, 0.03]); k.as('glow', () => k.box('#7dff9c', [TIE, FY + 1.34, LINE + 1.09], [0.26, 0.12, 0.02]));
  }),
};
/** The saw's frame of blades (moves up and down), and its flywheel (round Z, at `WHEEL_AT`). */
export const blades = () => cached('blades', (k) => {
    k.box('#c8402f', [SAW, BY + 0.95, LINE], [0.34, 0.16, 1.3]); k.box('#c8402f', [SAW, BY - 0.14, LINE], [0.34, 0.12, 1.2]);
    k.as('metal', () => { for (let i = 0; i < 6; i++) { k.box('#e4e8ea', [SAW, BY + 0.4, LINE - 0.3 + i * 0.12], [0.2, 1, 0.018]); for (let j = 0; j < 9; j++) k.box('#e4e8ea', [SAW - 0.115, BY + 0.02 + j * 0.1, LINE - 0.3 + i * 0.12], [0.05, 0.05, 0.018], [0, 0, 0.78]); } });
});
export const WHEEL_AT: V3 = [SAW, FY + 1.45, LINE + 1.24];
export const flywheel = () => cached('flywheel', (k) => {
    k.add(new THREE.TorusGeometry(0.62, 0.08, 8, 26).translate(0, 0, 0), '#c8402f'); for (let i = 0; i < 3; i++) k.box('#f1e8d2', [0, 0, 0], [1.2, 0.07, 0.05], [0, 0, i * 1.05 + 0.3]); k.add(new THREE.CylinderGeometry(0.13, 0.13, 0.3, 12).rotateX(Math.PI / 2).translate(0, 0, -0.04), '#2f333a');
});
/** A log cut into planks that spread as they leave the saw. */
export const slices = () => cached('slices', (k) => {
  for (let i = 0; i < 6; i++) k.box(['#efc88e', '#e4b577', '#f5d3a0'][i % 3], [0, 0.28 - Math.abs(i - 2.5) * 0.012, -0.36 + i * 0.145 + (i - 2.5) * 0.03], [1.8, 0.52 - Math.abs(i - 2.5) * 0.05, 0.06], [0, (2.5 - i) * 0.035, 0]);
});
/** … and lying flat, on the way to the binder. */
export const boards = () => cached('boards', (k) => {
  for (let i = 0; i < 5; i++) for (let l = 0; l < 3; l++) k.box(['#efc88e', '#e4b577', '#f5d3a0'][(i + l) % 3], [(rnd(i + l * 3) - 0.5) * 0.12, 0.05 + l * 0.09, -0.4 + i * 0.2], [1.5, 0.08, 0.186]);
});
/** A lamp for each size of a machine. */
export const lampOf = (on: boolean) => cached(`lamp${on}`, (k) => {
  k.box('#2f333a', [0, 0, 0], [0.17, 0.05, 0.17]);
  k.as(on ? 'glow' : 'matte', () => k.add(new THREE.SphereGeometry(0.075, 8, 6).translate(0, 0.06, 0), on ? '#7dff9c' : '#59606b'));
});
/** Where they stand: on top of the machine. */
export const LAMP_AT: Record<MachineId, V3> = { lift: [6.2, BY + 0.12, LINE + 0.62], peel: [DEB, BY + 1.3, LINE + 0.9], saw: [SAW, FY + 3, LINE + 0.95], tie: [TIE, FY + 2.32, LINE + 0.92] };

/** The water wheel: it stands in the river, its axle (along X) turns the line in the hall. */
export const MILL_WHEEL: V3 = [2.14, 0.72, 0.35];
export const millWheel = () => cached('millWheel', (k) => {
  for (const z of [-0.32, 0.32]) {
    k.add(new THREE.TorusGeometry(1.15, 0.07, 6, 22).translate(0, 0, z), '#8a5a36');
    for (let i = 0; i < 4; i++) k.box('#8a5a36', [0, 0, z], [2.3, 0.09, 0.06], [0, 0, i * 0.785]);
  }
  for (let i = 0; i < 14; i++) { const a = i * 0.449; k.box('#a5764a', [Math.cos(a) * 1.18, Math.sin(a) * 1.18, 0], [0.3, 0.05, 0.62], [0, 0, a]); }
  k.add(new THREE.CylinderGeometry(0.12, 0.12, 1.6, 10).rotateX(Math.PI / 2), '#4a4a50');
});
export const axle = () => cached('axle', (k) => {
  const [x, y, z] = MILL_WHEEL;
  k.bar('#4a4a50', [x - 0.3, y, z], [6, y, z], 0.13);
  // Its trestle on the bank, and a second one before the hall.
  for (const at of [x + 0.62, 4.6]) {
    for (const s of [-1, 1]) k.bar('#6d3d24', [at, -0.6, z + s * 0.5], [at, y + 0.04, z + s * 0.08], 0.17);
    k.box('#8a5a36', [at, y, z], [0.26, 0.24, 0.34]);
  }
  k.bar('#8a5a36', [x + 0.62, y - 0.42, z + 0.3], [x + 0.62, y - 0.42, z - 0.3], 0.1);
});

// ---------------------------------------------------------------- the crane

/** The overhead crane: its rails run along X over the yard; the bridge reaches out over the lorry. */
export const CRANE = { x0: 11.1, x1: 18.72, back: 2.95, front: 9.62, y: FY + 3.95, out: 11.7 };
/** Columns and the two rails. */
export const craneway = () => cached('craneway', (k) => {
  const { x0, x1, back, front, y } = CRANE;
  for (const z of [back, front]) {
    k.box('#4b8b86', [(x0 + x1) / 2, y - 0.14, z], [x1 - x0 + 0.3, 0.26, 0.2]);
    k.box('#2b5c5b', [(x0 + x1) / 2, y - 0.29, z], [x1 - x0 + 0.3, 0.05, 0.3]);
    k.as('metal', () => k.box('#aab3bb', [(x0 + x1) / 2, y + 0.02, z], [x1 - x0 + 0.3, 0.06, 0.08]));
    for (const x of [x0, x1]) {
      const foot = z === front ? -0.05 : FY;
      k.wall('#4b8b86', x, foot, z, [0.22, y - 0.27 - foot, 0.22], 0.82);
      k.box('#8f8a80', [x, foot + 0.08, z], [0.42, 0.18, 0.42]);
      k.bar('#4b8b86', [x, y - 1, z], [x + (x === x0 ? 0.75 : -0.75), y - 0.3, z], 0.11);
      k.box('#efb83a', [x + (x === x0 ? -0.1 : 0.1), y + 0.1, z], [0.1, 0.24, 0.24]);
    }
  }
});
/** The bridge across them (moves along X; its middle at x 0). */
export const craneBridge = () => cached('craneBridge', (k) => {
  const { back, front, y, out } = CRANE, a = back - 0.25;
  for (const s of [-1, 1]) {
    k.box('#efb83a', [s * 0.34, y + 0.36, (a + out) / 2], [0.14, 0.34, out - a]);
    k.as('metal', () => k.box('#aab3bb', [s * 0.34, y + 0.55, (a + out) / 2], [0.06, 0.04, out - a]));
    for (let i = 0; i < 9; i++) k.box('#2f333a', [s * 0.42, y + 0.36, a + 0.5 + (i * (out - a - 1)) / 8], [0.02, 0.22, 0.16]);
  }
  for (const z of [a, out]) k.box('#d99a2b', [0, y + 0.36, z], [0.82, 0.36, 0.14]);
  for (const z of [back, front]) {
    k.box('#d99a2b', [0, y + 0.14, z], [1.3, 0.16, 0.2]);
    for (const s of [-1, 1]) k.add(new THREE.CylinderGeometry(0.1, 0.1, 0.16, 12).rotateX(Math.PI / 2).translate(s * 0.48, y + 0.13, z), '#2f333a');
  }
});
/** The trolley on the bridge (moves along Z; its middle at z 0). */
export const craneTrolley = () => cached('craneTrolley', (k) => {
  const y = CRANE.y + 0.58;
  k.box('#c8402f', [0, y + 0.1, 0], [0.86, 0.14, 0.7]);
  k.add(new THREE.CylinderGeometry(0.17, 0.17, 0.56, 14).rotateZ(Math.PI / 2).translate(0, y + 0.33, 0), '#4a4a50');
  k.box('#f1e8d2', [0.3, y + 0.32, 0.12], [0.2, 0.3, 0.3]);
});
/** What it grips a bundle with (its foot at the bundle's top). */
export const craneGrip = () => cached('craneGrip', (k) => {
  k.box('#efb83a', [0, 0.1, 0], [1.1, 0.1, 0.16]);
  for (const s of [-1, 1]) {
    k.box('#efb83a', [s * 0.5, 0.1, 0], [0.12, 0.12, 1.16]);
    for (const q of [-1, 1]) k.box('#2f333a', [s * 0.5, -0.24, q * 0.56], [0.1, 0.62, 0.05]);
  }
});
export const bird = () => cached('bird', (k) => {
  for (const s of [-1, 1]) k.box('#fff6e6', [0, 0.05, s * 0.15], [0.12, 0.02, 0.32], [s * -0.45, 0.5, 0]);
});
/** A streak on the water. */
export const foam = () => cached('foam', (k) => k.box('#d9efe9', [0, 0, 0], [0.5, 0.012, 0.035]));
