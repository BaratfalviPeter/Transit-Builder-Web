/**
 * GridFloor — the visible reference grid lines only.
 *
 * Building/picking now happens on the unified TerrainSurface mesh (which is the
 * real geometry everywhere), so this component no longer owns an invisible pick
 * plane — it just draws drei's <Grid> helper for visual reference, sitting just
 * above the grass surface so the lines read on flat ground.
 */

import * as THREE from 'three';
import { Grid } from '@react-three/drei';
import { useVisualKeys } from './visualSettings';
import { CellType, isUnderpass, RAMP_CELLS, type TerrainMap } from '../sim';
import { CELL_STYLE } from './terrainStyle';

export interface GridFloorProps {
  map: TerrainMap;
  cellSize: number;
  gridHalfExtent: number;
}

const FLAT_TOP = CELL_STYLE[CellType.Empty].scaleY;

/** Unseen, but in the depth buffer: nothing drawn after it shows through. */
const COVER = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });

/** Keeps the grid's lines out of the tunnels' cuttings and the underpasses' trenches. */
function GridCovers({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const half = (map.size - 1) / 2;
  return (
    <>
      {(map.structures ?? []).map((s) => {
        if (s.kind !== 'tunnel') return null;
        const more = isUnderpass(map, s) ? RAMP_CELLS * 2 : 0;
        const w = Math.abs(s.b[0] - s.a[0]), d = Math.abs(s.b[1] - s.a[1]);
        const x = (s.a[0] + s.b[0]) / 2 - half, z = (s.a[1] + s.b[1]) / 2 - half;
        return (
          <mesh
            key={s.id}
            material={COVER}
            renderOrder={GRID_ORDER - 1}
            position={[x * cellSize, (FLAT_TOP + s.level + 0.012) * cellSize, z * cellSize]}
            rotation-x={-Math.PI / 2}
          >
            <planeGeometry args={[(w ? w - 1 + more : 1) * cellSize, (d ? d - 1 + more : 1) * cellSize]} />
          </mesh>
        );
      })}
    </>
  );
}

/** Drawn after the other see-through things (the covers must not hide those). */
const GRID_ORDER = 6;

export function GridFloor({ map, cellSize, gridHalfExtent }: GridFloorProps) {
  const size = gridHalfExtent * 2 * cellSize;
  const vis = useVisualKeys(['gridVisible', 'gridCell', 'gridSection'] as const);
  if (!vis.gridVisible) return null;

  return (
    <>
      <GridCovers map={map} cellSize={cellSize} />
      <Grid
        renderOrder={GRID_ORDER}
        // drei's <Grid> draws lines through the origin (0, ±cellSize, …), but a
        // cell CENTER sits at (i-half)*cellSize — i.e. ON a line intersection.
        // Shift the grid by half a cell in X/Z so each cell center lands in the
        // MIDDLE of a grid square, matching where roads/buildings render.
        position={[
          cellSize / 2,
          FLAT_TOP * cellSize + 0.01 * cellSize,
          cellSize / 2,
        ]}
        args={[size, size]}
        cellSize={cellSize}
        cellThickness={0.6}
        cellColor={vis.gridCell}
        sectionSize={cellSize * 5}
        sectionThickness={0.9}
        sectionColor={vis.gridSection}
        infiniteGrid={false}
        fadeDistance={size * 1.5}
        fadeStrength={1}
        followCamera={false}
      />
    </>
  );
}
