/**
 * Roads — the player's road network: asphalt with shoulders and edge lines,
 * round junction corners, pavements / lamps / zebra crossings by the city,
 * rutted dirt roads, motorways. The shapes are made in roadMesh.ts; here they
 * are four merged meshes (four draw calls however long the network is).
 */

import { useEffect, useLayoutEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { TerrainMap } from '../sim';
import { patchRef } from './cloudShadows';
import { buildRoads } from './roadMesh';

export interface RoadsProps {
  map: TerrainMap;
  cellSize: number;
}

/** Layers a hair above each other: the offset keeps them apart from far away too. */
const layer = (offset: number, extra: THREE.MeshStandardMaterialParameters = {}) => {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    side: THREE.DoubleSide,
    polygonOffset: offset !== 0,
    polygonOffsetFactor: offset,
    polygonOffsetUnits: offset,
    ...extra,
  });
  patchRef(m);
  return m;
};
const MAT = {
  ground: layer(-1),
  top: layer(-2),
  marks: layer(-4, { roughness: 0.7 }),
  props: layer(0, { roughness: 0.6, side: THREE.FrontSide, flatShading: true }),
};

export function Roads({ map, cellSize }: RoadsProps) {
  const gl = useThree((s) => s.gl);
  const geo = useMemo(() => {
    const s = buildRoads(map, cellSize);
    return { ground: s.ground.geometry(), top: s.top.geometry(), marks: s.marks.geometry(), props: s.props.geometry() };
  }, [map, cellSize]);
  useLayoutEffect(() => () => Object.values(geo).forEach((g) => g?.dispose()), [geo]);
  // The shadows are baked: the lamps and rails cast theirs from the next bake.
  useEffect(() => {
    gl.shadowMap.needsUpdate = true;
  }, [geo, gl]);
  return (
    <group>
      {geo.ground && <mesh geometry={geo.ground} material={MAT.ground} receiveShadow />}
      {geo.top && <mesh geometry={geo.top} material={MAT.top} receiveShadow />}
      {geo.marks && <mesh geometry={geo.marks} material={MAT.marks} receiveShadow />}
      {geo.props && <mesh geometry={geo.props} material={MAT.props} castShadow receiveShadow />}
    </group>
  );
}
