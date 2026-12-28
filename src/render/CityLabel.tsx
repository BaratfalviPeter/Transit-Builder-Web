/**
 * CityLabel — the city card floating above the city square: its level, what
 * the next one asks for, and the button (ui/CityCard.tsx). Before the city is
 * founded it is the sign of the empty plot.
 *
 * drei <Html>, like BuildingIcons; only its button takes pointer events. drei
 * only says where it goes, the size is set here: it grows as the camera comes
 * closer, but only to MAX_SCALE, and it stays below the top bar while the city
 * itself is in the picture.
 */

import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import { CellType, CITY_LEVELS, cityBounds, useCity, useCitySnapshot, useGuide, type TerrainMap } from '../sim';
import { CityProgress, levelName } from '../ui/CityCard';
import { CELL_STYLE } from './terrainStyle';
import './cityLabel.css';

const FLAT_TOP = CELL_STYLE[CellType.Empty].scaleY;

/** At this distance (cells) from the camera a CSS px of the card is about a cell / the screen's height. */
const DISTANCE = 16;
/** The card is never drawn larger than this. */
const MAX_SCALE = 0.65;
/** Between the top bar and the card (px). */
const GAP = 10;

export function CityLabel({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const dev = useCity();
  const city = useCitySnapshot();
  const { at: target } = useGuide();
  const half = (map.size - 1) / 2;

  const box = useMemo(() => cityBounds(map), [map]);
  // Above the middle of the city, over its tallest buildings.
  const y = (FLAT_TOP + [5.2, 4.5, 4.5, 4.5, 4.5, 5.6][city.level]) * cellSize;
  const x = box ? ((box.x0 + box.x1) / 2 - half) * cellSize : 0, z = box ? ((box.z0 + box.z1) / 2 - half) * cellSize : 0;

  const card = useRef<HTMLDivElement>(null);
  const at = useRef({ v: new Vector3(), style: '' });
  useFrame(({ camera, size }) => {
    const el = card.current, { v } = at.current;
    if (!el) return;
    let scale = 1;
    if (camera instanceof PerspectiveCamera) scale = DISTANCE / (2 * Math.tan((camera.fov * Math.PI) / 360) * v.set(x, y, z).distanceTo(camera.position));
    else if (camera instanceof OrthographicCamera) scale = camera.zoom * DISTANCE;
    scale = Math.min(scale, MAX_SCALE);
    const onScreen = (h: number) => ((1 - v.set(x, h, z).project(camera).y) / 2) * size.height;
    const top = Number.parseFloat(document.documentElement.style.getPropertyValue('--hud-top')) || 0;
    // Down from under the bar, but not below the city's ground.
    const need = top + GAP + (el.offsetHeight * scale) / 2 - onScreen(y);
    const down = Math.max(0, Math.min(need, onScreen(0) - onScreen(y)));
    const style = `translateY(${down.toFixed(1)}px) scale(${scale.toFixed(4)})`;
    if (style !== at.current.style || el.style.transform === '') el.style.transform = at.current.style = style;
  });
  if (!box) return null;

  return (
    <Html
      position={[x, y, z]}
      center
      style={{ pointerEvents: 'none' }}
      zIndexRange={[10, 0]}
      occlude={false}
    >
      <div ref={card} className={`citycard${target && map.cells[Math.round(target[0])]?.[Math.round(target[1])] === CellType.CityCenter ? ' is-target' : ''}`}>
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
