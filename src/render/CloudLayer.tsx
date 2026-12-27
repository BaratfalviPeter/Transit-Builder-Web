/**
 * Clouds — slowly drifting low-poly clouds high above the map.
 *
 * Each cloud is 3–5 overlapping white icosahedrons (detail 0/1) for a chunky,
 * faceted look. Clouds never pop in/out or hit an invisible wall:
 *   - Life cycle: every cloud slowly GROWS from nothing, lives a while, then
 *     SHRINKS away; when it has vanished it respawns somewhere else.
 *   - Edges: near the edge of the drift area clouds smoothly shrink to zero,
 *     so wrapping around to the other side is invisible.
 *   - Puffs individually "breathe" (slow ±scale), so shapes keep morphing.
 * Clouds cast shadows (toggle in the tuner) but receive none, and have no
 * pointer handlers, so they never block clicks on the terrain.
 */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getVisual, useVisualKeys } from './visualSettings';
import { getSunDir, nightFactor } from './dayNight';
import { CLOUD_PUFFS, MAX_CLOUD_PUFFS, drawCloudCover, setCloudStrength } from './cloudShadows';

export interface CloudsProps {
  /** Half-width of the area the clouds drift within (world units). */
  extent: number;
  seed?: number;
}

const PUFF = new THREE.Object3D();
/** The clouds' shadows are drawn again this often (s). */
const SHADOW_EVERY = 1 / 15;

const PUFF_GEOMS = [new THREE.IcosahedronGeometry(1, 0), new THREE.IcosahedronGeometry(1, 1)];
const CLOUD_MAT = new THREE.MeshStandardMaterial({
  color: '#ffffff',
  roughness: 1,
  flatShading: true,
  emissive: '#ffffff',
  emissiveIntensity: 0.25, // keep the shadowed undersides bright & fluffy
});

function rand(seed: number, i: number): number {
  let h = (seed * 2246822519 + i * 374761393) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

interface Puff {
  p: [number, number, number];
  r: number;
  g: number;
  breathe: number;
  breathePhase: number;
}
interface CloudDef {
  y: number;
  speed: number;
  /** Life cycle length (s) and start offset (0..1). */
  life: number;
  life0: number;
  puffs: Puff[];
}
/** Mutable per-cloud runtime state (position + respawn counter). */
interface CloudRun {
  x: number;
  z: number;
  lastCycle: number;
  spawns: number;
}

export function Clouds({ extent, seed = 7 }: CloudsProps) {
  const vis = useVisualKeys([
    'cloudsVisible',
    'cloudColor',
    'cloudGlow',
    'cloudCount',
    'cloudSpeed',
    'cloudShadows',
    'cloudShadowStrength',
    'liveShadows',
  ] as const);
  // Real shadow-map shadows only in "live" mode (the static map would freeze
  // them); otherwise the cheap projected shader shadow (cloudShadows.ts).
  const realShadows = vis.cloudShadows && vis.liveShadows;
  const shaderShadows = vis.cloudShadows && !vis.liveShadows && vis.cloudsVisible;
  setCloudStrength(vis.cloudShadowStrength);
  CLOUD_MAT.color.set(vis.cloudColor);
  CLOUD_MAT.emissive.set(vis.cloudColor);
  CLOUD_MAT.emissiveIntensity = vis.cloudGlow;
  const count = Math.round(vis.cloudCount);

  const clouds = useMemo<CloudDef[]>(() => {
    const out: CloudDef[] = [];
    let k = 0;
    const r = () => rand(seed, k++);
    for (let i = 0; i < count; i++) {
      const n = 3 + Math.floor(r() * 3); // 3–5 puffs
      const size = 1.6 + r() * 1.6;
      const puffs: Puff[] = [];
      for (let j = 0; j < n; j++) {
        const t = j / (n - 1) - 0.5;
        puffs.push({
          p: [t * size * 2.6, (r() - 0.3) * size * 0.4, (r() - 0.5) * size * 0.9],
          r: size * (1 - Math.abs(t) * 0.9) * (0.8 + r() * 0.35),
          g: r() < 0.5 ? 0 : 1,
          breathe: 0.25 + r() * 0.35,
          breathePhase: r() * Math.PI * 2,
        });
      }
      out.push({
        y: 15 + r() * 5,
        speed: 0.75 + r() * 0.5,
        life: 45 + r() * 50,
        life0: r(),
        puffs,
      });
    }
    return out;
  }, [count, seed]);

  // Runtime positions (kept across re-renders of the same cloud set).
  const run = useMemo<CloudRun[]>(
    () =>
      clouds.map((_, i) => ({
        x: -extent + ((i + rand(seed + 1, i) * 0.6) / Math.max(1, clouds.length)) * extent * 2,
        z: (rand(seed + 2, i) * 2 - 1) * extent * 0.85,
        lastCycle: -1,
        spawns: 0,
      })),
    [clouds, extent, seed],
  );

  // All puffs are two draw calls (one per shape), however many clouds there are.
  const puffs = useMemo(
    () =>
      PUFF_GEOMS.map((g, i) => {
        const m = new THREE.InstancedMesh(g, CLOUD_MAT, Math.max(1, clouds.flatMap((c) => c.puffs).filter((p) => p.g === i).length));
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.frustumCulled = false;
        m.count = 0;
        return m;
      }),
    [clouds],
  );
  useEffect(() => () => puffs.forEach((m) => m.dispose()), [puffs]);
  const speedRef = useRef(vis.cloudSpeed);
  speedRef.current = vis.cloudSpeed;
  const cloudGlowRef = useRef(vis.cloudGlow);
  cloudGlowRef.current = vis.cloudGlow;
  const cloudColorRef = useRef(new THREE.Color());
  cloudColorRef.current.set(vis.cloudColor);
  const cloudStrengthRef = useRef(vis.cloudShadowStrength);
  cloudStrengthRef.current = vis.cloudShadowStrength;
  const shaderRef = useRef(shaderShadows);
  shaderRef.current = shaderShadows;
  const realRef = useRef(realShadows);
  realRef.current = realShadows;
  const sinceShadow = useRef(SHADOW_EVERY);
  const sunDir = useMemo(() => new THREE.Vector3(), []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1); // no big jumps after a tab switch
    const t = state.clock.getElapsedTime();
    const v = getVisual();
    // Project along the CURRENT light (the sun moves with the day cycle).
    sunDir.copy(getSunDir());
    void v;
    // Clouds dim at night (no glowing white blobs), and their shadows fade
    // with the moonlight.
    const nf = nightFactor();
    CLOUD_MAT.emissiveIntensity = cloudGlowRef.current * (1 - nf * 0.9);
    CLOUD_MAT.color.copy(cloudColorRef.current).multiplyScalar(1 - nf * 0.55);
    setCloudStrength(shaderRef.current ? cloudStrengthRef.current * (1 - nf * 0.8) : 0);
    const puffsOut = CLOUD_PUFFS.uPuffs.value;
    let np = 0;
    const shown = [0, 0];
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      const s = run[i];

      // Life cycle: 0 → grow → live → shrink → 0, then respawn elsewhere.
      const lt = t / c.life + c.life0;
      const cycle = Math.floor(lt);
      const u = lt - cycle;
      if (s.lastCycle !== -1 && cycle !== s.lastCycle) {
        s.spawns++;
        s.x = (rand(seed + 3 + i, s.spawns) * 2 - 1) * extent * 0.8;
        s.z = (rand(seed + 4 + i, s.spawns) * 2 - 1) * extent * 0.85;
      }
      s.lastCycle = cycle;
      const life = smooth(u / 0.25) * smooth((1 - u) / 0.25);

      // Drift + smooth shrink near the drift-area edges (invisible wrap).
      s.x += c.speed * speedRef.current * dt;
      if (s.x > extent) s.x -= extent * 2;
      const edge = smooth((extent - Math.abs(s.x)) / (extent * 0.25));

      const k = life * edge;
      if (k <= 0.002) continue;
      for (const [j, p] of c.puffs.entries()) {
        // Puffs slowly breathe so the silhouette keeps morphing.
        const b = 1 + 0.15 * Math.sin(t * p.breathe + p.breathePhase);
        PUFF.position.set(s.x + p.p[0] * k, c.y + p.p[1] * k, s.z + p.p[2] * k);
        PUFF.rotation.set(j * 0.7, j * 1.3, 0);
        PUFF.scale.set(p.r * b * k, p.r * 0.8 * b * k, p.r * b * k);
        PUFF.updateMatrix();
        puffs[p.g].setMatrixAt(shown[p.g]++, PUFF.matrix);
        // Project this puff along the sun onto the ground for the shader
        // shadow (ground ≈ y 0).
        if (shaderRef.current && np < MAX_CLOUD_PUFFS) {
          const wx = s.x + p.p[0] * k;
          const wy = c.y + p.p[1] * k;
          const wz = s.z + p.p[2] * k;
          const f = wy / Math.max(0.05, sunDir.y);
          puffsOut[np++].set(wx - sunDir.x * f, wz - sunDir.z * f, p.r * b * k, 0);
        }
      }
    }
    puffs.forEach((m, g) => {
      m.count = shown[g];
      m.castShadow = realRef.current;
      m.instanceMatrix.needsUpdate = true;
    });
    // Clouds are slow: their shadows need no new picture every frame.
    sinceShadow.current += dt;
    if (shaderRef.current && sinceShadow.current > SHADOW_EVERY) {
      sinceShadow.current = 0;
      CLOUD_PUFFS.uCount.value = np;
      drawCloudCover(state.gl);
    }
  });

  if (!vis.cloudsVisible) return null;
  return (
    <>
      {puffs.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </>
  );
}
