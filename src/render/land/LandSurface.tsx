/**
 * LandSurface — the big map: ground, water, plants and the board's cut side.
 *
 * The numbers come from `survey.ts`; here they become meshes. An edit draws
 * only the blocks and tiles it touched again. The mouse meets the height grid
 * itself (`Land.hit`), not the triangles, so there is nothing to keep in step.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { TerrainMap } from '../../sim';
import { useQuality } from '../quality';
import type { PointerBuildHandlers } from '../usePointerBuild';
import { useVisualKeys } from '../visualSettings';
import { blockGeometry, edgeGeometry } from './ground';
import { GRID, GROUND, PLAIN, TIME, WATER } from './materials';
import { Grove } from './plants';
import { WATER_LEVEL, landOf, type Land } from './survey';
import { paintDepth, waterGeometry } from './water';

/** The scene's side of one map's land. */
class LandMeshes {
  readonly group = new THREE.Group();
  readonly grove: Grove;
  private readonly blocks: THREE.Mesh[];
  private readonly edge = new THREE.Mesh(new THREE.BufferGeometry(), PLAIN);
  private readonly water = new THREE.Mesh(new THREE.BufferGeometry(), WATER);

  constructor(readonly land: Land) {
    land.allDirty();
    this.grove = new Grove(land);
    this.blocks = Array.from({ length: land.blocks * land.blocks }, () => {
      const m = new THREE.Mesh(new THREE.BufferGeometry(), GROUND);
      m.castShadow = m.receiveShadow = true;
      return m;
    });
    this.water.position.y = WATER_LEVEL;
    this.water.receiveShadow = true;
    this.group.add(...this.blocks, this.edge, this.water, this.grove.group);
  }
  /** Draws what changed. Returns whether anything did. */
  refresh(): boolean {
    const { land } = this, d = land.takeDirty();
    const renew = (m: THREE.Mesh, g: THREE.BufferGeometry) => {
      m.geometry.dispose();
      m.geometry = g;
    };
    for (const b of d.blocks) renew(this.blocks[b], blockGeometry(land, b));
    if (d.edge) renew(this.edge, edgeGeometry(land));
    if (d.water) {
      renew(this.water, waterGeometry(land));
      this.water.visible = this.water.geometry.getAttribute('position').count > 0;
      paintDepth(land);
    }
    this.grove.grow(d.tiles);
    return d.blocks.length > 0;
  }
  dispose(): void {
    for (const m of [...this.blocks, this.edge, this.water]) m.geometry.dispose();
    this.grove.dispose();
  }
}

export interface LandSurfaceProps {
  map: TerrainMap;
  handlers?: PointerBuildHandlers;
  /** Show the building grid round the cursor. */
  building: boolean;
}

export function LandSurface({ map, handlers, building }: LandSurfaceProps) {
  const gl = useThree((s) => s.gl);
  const { detail } = useQuality();
  const { gridVisible } = useVisualKeys(['gridVisible'] as const);
  const land = landOf(map);
  const meshes = useMemo(() => new LandMeshes(land), [land]);
  useLayoutEffect(() => {
    if (meshes.refresh()) gl.shadowMap.needsUpdate = true;
  }, [gl, map, meshes]);
  useEffect(() => () => meshes.dispose(), [meshes]);

  const grid = building && gridVisible;
  useFrame(({ camera }, dt) => {
    TIME.value += Math.min(dt, 0.1);
    GRID.value.z += ((grid ? 0.5 : 0) - GRID.value.z) * Math.min(1, dt * 10);
    if (GRID.value.z < 0.01 && !grid) GRID.value.z = 0;
    meshes.grove.look(camera, detail);
  });

  const raycast = useMemo(
    () =>
      function hit(this: THREE.Object3D, ray: THREE.Raycaster, out: THREE.Intersection[]) {
        const t = land.hit(ray.ray.origin, ray.ray.direction);
        if (t === null) return;
        const point = ray.ray.at(t, new THREE.Vector3());
        GRID.value.x = point.x;
        GRID.value.y = point.z;
        out.push({ distance: t, point, object: this });
      },
    [land],
  );

  return (
    <>
      <primitive object={meshes.group} />
      {/* Never drawn: it only catches the mouse. */}
      <mesh visible={false} raycast={raycast} {...handlers} />
    </>
  );
}
