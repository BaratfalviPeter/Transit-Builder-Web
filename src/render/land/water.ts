/** The water: one sheet over every wet cell and its shore; its shader reads the depth from a small map. */
import * as THREE from 'three';
import { DEPTH } from './materials';
import { WATER_LEVEL, WET, clamp, hash, type Land } from './survey';

/** Water shallower than this all round is painted deeper. */
const SHALLOW = 0.35;

/** Refreshes the depth map (one point per ground vertex). */
export function paintDepth(l: Land): void {
  const { N, y } = l;
  let t = DEPTH.value;
  if (!t || t.image.width !== N) {
    t?.dispose();
    t = new THREE.DataTexture(new Uint8Array(N * N), N, N, THREE.RedFormat);
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.unpackAlignment = 1;
    DEPTH.value = t;
  }
  const data = t.image.data as unknown as Uint8Array;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    let d = WATER_LEVEL - y[i * N + j];
    if (d > 0) {
      // A pond of a cell or two never gets deep: painted deeper, or it would be all foam.
      let most = d;
      for (let a = Math.max(0, i - 4); a <= Math.min(N - 1, i + 4); a++) for (let b = Math.max(0, j - 4); b <= Math.min(N - 1, j + 4); b++) most = Math.max(most, WATER_LEVEL - y[a * N + b]);
      d *= clamp(SHALLOW / most, 1, 5);
    }
    data[j * N + i] = clamp(d + 0.2) * 255;
  }
  t.needsUpdate = true;
}

export function waterGeometry(l: Land): THREE.BufferGeometry {
  const { S, kind } = l, half = S / 2, pos: number[] = [], tone: number[] = [];
  const at = (i: number, j: number): [number, number, number] => {
    const loose = i > 0 && j > 0 && i < S && j < S ? 0.7 : 0;
    return [i - half + (hash(i, j, 71) - 0.5) * loose, 0, j - half + (hash(i, j, 72) - 0.5) * loose];
  };
  const wetNear = (x: number, z: number) => {
    for (let a = Math.max(0, x - 1); a <= Math.min(S - 1, x + 1); a++) for (let b = Math.max(0, z - 1); b <= Math.min(S - 1, z + 1); b++) if (kind[a * S + b] & WET) return true;
    return false;
  };
  for (let x = 0; x < S; x++) for (let z = 0; z < S; z++) {
    if (!wetNear(x, z)) continue;
    const a = at(x, z), b = at(x, z + 1), c = at(x + 1, z), d = at(x + 1, z + 1);
    const r = hash(x * 2, z, 73), q = hash(x * 2 + 1, z, 73);
    pos.push(...a, ...b, ...c, ...c, ...b, ...d);
    tone.push(r, r, r, q, q, q);
  }
  const g = new THREE.BufferGeometry(), up = new Int8Array((pos.length / 3) * 4);
  for (let i = 1; i < up.length; i += 4) up[i] = 127;
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(up, 4, true));
  g.setAttribute('tone', new THREE.Float32BufferAttribute(tone, 1));
  if (pos.length) g.computeBoundingSphere();
  return g;
}
