/**
 * TerraformSelection — draws the pending terraform selection on the grid:
 *   - SELECTING phase: a RED outlined tile on each chosen cell.
 *   - BUILDING phase:  a YELLOW "under construction" tile (hazard look) on
 *     each cell while the short build timer runs.
 *
 * These are thin flat markers hovering just above each cell's surface top, so
 * they read clearly without affecting picking (they're non-interactive).
 */

import { useMemo } from 'react';
import * as THREE from 'three';
import {
  cornerHeightAt,
  CellType,
  type TerrainMap,
  type TerraformSnapshot,
} from '../sim';
import { landOf } from './land/survey';
import { CELL_STYLE } from './terrainStyle';

export interface TerraformSelectionProps {
  plan: TerraformSnapshot;
  map: TerrainMap;
  cellSize: number;
}

const FLAT_TOP = CELL_STYLE[CellType.Empty].scaleY;
// Shared by every marker.
const TILE_GEO = new THREE.PlaneGeometry(0.92, 0.92).rotateX(-Math.PI / 2);
const EDGE_GEO = new THREE.EdgesGeometry(TILE_GEO);
const FILL = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
const LINE = new THREE.LineBasicMaterial();
const SELECT_COLOR = '#e23c2f'; // red while selecting
const BUILD_COLOR = '#f2c438'; // yellow while under construction

export function TerraformSelection({
  plan,
  map,
  cellSize,
}: TerraformSelectionProps) {
  const half = (map.size - 1) / 2;
  const color = plan.phase === 'building' ? BUILD_COLOR : SELECT_COLOR;

  const markers = useMemo(() => {
    const land = landOf(map);
    return plan.cells.map(({ x, z }) => {
      // On the drawn land's highest point in the cell (hills are uneven).
      let top = FLAT_TOP + cornerHeightAt(map, x, z);
      for (const u of [-0.4, 0, 0.4]) for (const v of [-0.4, 0, 0.4]) top = Math.max(top, land.top(x - half + u, z - half + v));
      return { key: `${x},${z}`, pos: [(x - half) * cellSize, (top + 0.06) * cellSize, (z - half) * cellSize] as [number, number, number] };
    });
  }, [plan.cells, map, cellSize, half]);

  if (markers.length === 0) return null;
  FILL.color.set(color);
  FILL.opacity = plan.phase === 'building' ? 0.35 : 0.25;
  LINE.color.set(color);
  return (
    <group>
      {markers.map(({ key, pos }) => (
        <group key={key} position={pos} scale={cellSize}>
          <mesh geometry={TILE_GEO} material={FILL} />
          <lineSegments geometry={EDGE_GEO} material={LINE} />
        </group>
      ))}
    </group>
  );
}
