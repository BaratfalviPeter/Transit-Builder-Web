/**
 * CityLabel — the city card floating above the city square: its level, what
 * the next one asks for, and the button (ui/CityCard.tsx). Before the city is
 * founded it is the sign of the empty plot.
 *
 * drei <Html>, like BuildingIcons; only its button takes pointer events.
 */

import { Html } from '@react-three/drei';
import { useMemo } from 'react';
import { CellType, CITY_LEVELS, cityBounds, useCity, useCitySnapshot, useGuide, type TerrainMap } from '../sim';
import { CityProgress, levelName } from '../ui/CityCard';
import { CELL_STYLE } from './terrainStyle';
import './cityLabel.css';

const FLAT_TOP = CELL_STYLE[CellType.Empty].scaleY;

export function CityLabel({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const dev = useCity();
  const city = useCitySnapshot();
  const { at: target } = useGuide();
  const half = (map.size - 1) / 2;

  const box = useMemo(() => cityBounds(map), [map]);
  if (!box) return null;

  // Above the middle of the city, over its tallest buildings.
  const y = (FLAT_TOP + (city.level ? 4.5 : 5.2)) * cellSize;
  return (
    <Html
      position={[((box.x0 + box.x1) / 2 - half) * cellSize, y, ((box.z0 + box.z1) / 2 - half) * cellSize]}
      center
      distanceFactor={16}
      zIndexRange={[10, 0]}
      occlude={false}
    >
      <div className={`citycard${target && map.cells[Math.round(target[0])]?.[Math.round(target[1])] === CellType.CityCenter ? ' is-target' : ''}`}>
        <div className="citycard__head">
          <span className="citycard__icon">{CITY_LEVELS[city.level].icon}</span>
          <span className="citycard__title">{levelName(city.level)}</span>
          <span className="citycard__pop">{city.level ? `${city.population.toLocaleString('hu-HU')} lakos` : `${Math.floor((city.site?.done ?? 0) * 100)}%`}</span>
        </div>
        <CityProgress city={city} dev={dev} />
      </div>
    </Html>
  );
}
