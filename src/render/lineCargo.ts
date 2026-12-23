import { CellType, isDepot, isOilLot, type Item, type Line, type TerrainMap } from '../sim';

/** What a line sets out to carry: by the first stop on it whose industry gives something (its empty vehicles look the part). */
export function lineCargo(line: Line, map: TerrainMap): Item | null {
  for (const id of line.stops) {
    const st = map.stations?.find((s) => s.id === id);
    if (!st) continue;
    if (isOilLot(st)) return 'oil';
    if (isDepot(st)) continue;
    const cell = map.cells[st.anchor[0]]?.[st.anchor[1]];
    if (cell === CellType.Mine) return 'ore';
    if (cell === CellType.LumberMill) return 'plank';
    if (cell === CellType.Factory) return 'goods';
  }
  return null;
}
