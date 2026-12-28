/**
 * CityLabel — the city card floating above the city square: population, what
 * comes to it a month and what it needs to grow, its power and whether it is
 * growing (see sim/CityDevelopment.ts).
 *
 * drei <Html>, like BuildingIcons; never takes pointer events.
 */

import { Html } from '@react-three/drei';
import { useMemo } from 'react';
import {
  CellType,
  CITY_ITEMS,
  cityBounds,
  GROWTH_ITEMS,
  guide,
  ITEMS,
  POP_PER_LEVEL,
  POWER_MIN,
  UNSUPPLIED_LEVELS,
  useCitySnapshot,
  useGuide,
  type CitySnapshot,
  type TerrainMap,
} from '../sim';
import { CELL_STYLE } from './terrainStyle';
import './cityLabel.css';

const FLAT_TOP = CELL_STYLE[CellType.Empty].scaleY;

const GROWTH_TEXT = {
  free: `Kisváros: ${(UNSUPPLIED_LEVELS * POP_PER_LEVEL).toLocaleString('hu-HU')} lakosig magától nő`,
  supplied: 'Nő',
  stalled: 'Nem nő',
  traffic: 'Alig nő — bent nem jutnak el az emberek (Kijelölés → város → Belépés)',
  waiting: 'Megvár: a következő fejezetben nő tovább',
  nopower: 'Nem nő — kevés az áram (nézz be az erőműbe)',
} as const;

/** MW → "1,25 GW" / "800 MW". */
export function formatPower(mw: number): string {
  return mw >= 1000 ? `${(mw / 1000).toLocaleString('hu-HU', { maximumFractionDigits: 2 })} GW` : `${Math.round(mw)} MW`;
}

/** Does the city grow, how fast, and what it lacks. */
export function growthText(city: CitySnapshot): string {
  const { growth, missing, pace, powerBack } = city;
  if (growth === 'nopower' && powerBack !== null) return `Már van elég áram: ${powerBack} nap múlva nő tovább`;
  if (growth === 'free' && !guide.over) return 'Kisváros: magától nő';
  if (growth === 'supplied') return `Nő, a leggyorsabb ütem ${Math.round(pace * 100)}%-ával — több szállítmánnyal gyorsabban`;
  if (growth !== 'stalled' || !missing) return GROWTH_TEXT[growth];
  const lack = GROWTH_ITEMS.filter((it) => missing[it]).map((it) => `${missing[it]} ${ITEMS[it].label.toLowerCase()}`).join(' és ');
  return `Nem nő: havonta még ${lack} kellene`;
}

/** What comes to the city a month, and what it needs to grow. */
export function CityNeeds({ city }: { city: CitySnapshot }) {
  useGuide();
  return (
    <>
      {CITY_ITEMS.filter((it) => guide.knows(it)).map((it) => {
        const now = city.rate[it] ?? 0, need = city.need[it] ?? 0, most = city.demand[it] ?? 0, goal = need || most;
        return (
          <div key={it} className="citycard__row" title={`Teljes áron havonta legfeljebb ${most} darabot vesz meg.${need ? ' Minél többet kap, annál gyorsabban nő.' : ''}`}>
            <span className="citycard__item">
              {ITEMS[it].icon} {ITEMS[it].label}
            </span>
            <span className="citycard__bar">
              <span className={'citycard__fill' + (need && now < need ? ' citycard__fill--low' : '')} style={{ width: `${goal > 0 ? Math.min(1, now / goal) * 100 : 0}%` }} />
            </span>
            <span className="citycard__num">{Math.round(now)} / hó</span>
            <span className="citycard__last">{need ? `a fejlődéshez kell ${need} / hó` : `nem kötelező, gyorsít (${most} / hó-ig)`}</span>
          </div>
        );
      })}
    </>
  );
}

export function CityLabel({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const city = useCitySnapshot();
  const { at: target } = useGuide();
  const half = (map.size - 1) / 2;

  const box = useMemo(() => cityBounds(map), [map]);
  if (!box) return null;

  // Above the middle of the city, over its tallest buildings.
  const y = (FLAT_TOP + 4.5) * cellSize;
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
          <span className="citycard__icon">🏙️</span>
          <span className="citycard__title">Város</span>
          <span className="citycard__pop">{city.population.toLocaleString('hu-HU')} lakos</span>
        </div>
        <CityNeeds city={city} />
        {guide.power && <div className="citycard__row" title="Áram: az erőművek automatikusan ellátják a várost, ha szenet kapnak">
          <span className="citycard__item">⚡ Áram</span>
          <span className="citycard__bar">
            <span
              className={'citycard__fill' + (city.power.supply < city.power.demand * POWER_MIN ? ' citycard__fill--low' : '')}
              style={{ width: `${city.power.demand > 0 ? Math.min(1, city.power.supply / city.power.demand) * 100 : 100}%` }}
            />
          </span>
          <span className="citycard__num">{formatPower(city.power.supply)}</span>
          <span className="citycard__last">
            igény {formatPower(city.power.demand)}
            {city.powerSat !== null && ` · az utóbbi hetekben ${Math.round(city.powerSat * 100)}% (min. ${Math.round(POWER_MIN * 100)}%)`}
          </span>
        </div>}
        <div className={`citycard__growth citycard__growth--${city.growth}`}>{growthText(city)}</div>
      </div>
    </Html>
  );
}
