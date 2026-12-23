/**
 * CityBuildings — the auto-growing town, as low-poly buildings (cityModels):
 * cottages → houses → tenements with shops → apartment blocks → towers, by the
 * development level of each CityCenter building (CityDevelopment).
 *
 * Every kind (level × look) is instanced: two draw calls (building, windows)
 * for each kind standing in the town. The windows are glass by day (some lit)
 * and glow warm at night (day/night cycle).
 */

import { useLayoutEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Building, TerrainMap } from '../sim';
import { CELL_STYLE } from './terrainStyle';
import { CellType } from '../sim';
import { patchCloudShadows } from './cloudShadows';
import { registerNightGlow } from './dayNight';
import { MATS } from './modelKit';
import { cityBuilding, LEVELS, VARIANTS } from './cityModels';

export interface CityBuildingsProps {
  buildings: Building[];
  map: TerrainMap;
  cellSize: number;
}

const CITY_TILE_TOP = CELL_STYLE[CellType.CityCenter].scaleY;

const WIN_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, emissive: '#ffcf73', emissiveIntensity: 0 });
patchCloudShadows(WIN_MAT);
registerNightGlow(WIN_MAT, 0, 1.6);

function hash01(a: number, b: number, salt: number): number {
  let h = (a * 374761393 + b * 668265263 + salt * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function CityBuildings({ buildings, map, cellSize }: CityBuildingsProps) {
  const half = (map.size - 1) / 2;
  const kinds = useMemo(() => {
    const out = new Map<number, THREE.Matrix4[]>();
    const d = new THREE.Object3D();
    for (const b of buildings) {
      const variant = Math.floor(hash01(b.x, b.z, map.seed + 62) * VARIANTS);
      const id = (Math.max(1, Math.min(LEVELS, b.level)) - 1) * VARIANTS + variant;
      d.position.set((b.x - half) * cellSize, CITY_TILE_TOP * cellSize, (b.z - half) * cellSize);
      d.rotation.y = Math.floor(hash01(b.x, b.z, map.seed + 61) * 4) * (Math.PI / 2);
      d.scale.setScalar(cellSize);
      d.updateMatrix();
      if (!out.has(id)) out.set(id, []);
      out.get(id)!.push(d.matrix.clone());
    }
    return [...out];
  }, [buildings, map.seed, half, cellSize]);
  // The shadow map is baked (ShadowController): bake the new buildings' shadows too.
  const gl = useThree((s) => s.gl);
  useLayoutEffect(() => {
    gl.shadowMap.needsUpdate = true;
  }, [gl, kinds]);
  return (
    <>
      {kinds.map(([id, at]) => (
        <Kind key={id} level={Math.floor(id / VARIANTS) + 1} variant={id % VARIANTS} at={at} />
      ))}
    </>
  );
}

/** All buildings of one kind. */
function Kind({ level, variant, at }: { level: number; variant: number; at: THREE.Matrix4[] }) {
  const g = cityBuilding(level, variant);
  // Room for a few more, so growth seldom makes new buffers.
  const room = Math.ceil(at.length / 16) * 16;
  const body = useRef<THREE.InstancedMesh>(null);
  const glass = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    for (const m of [body.current, glass.current]) {
      if (!m) continue;
      at.forEach((mat, i) => m.setMatrixAt(i, mat));
      m.count = at.length;
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }, [at, room]);
  return (
    <group key={room}>
      <instancedMesh ref={body} args={[g.matte, MATS.matte, room]} castShadow receiveShadow />
      <instancedMesh ref={glass} args={[g.glow, WIN_MAT, room]} />
    </group>
  );
}
