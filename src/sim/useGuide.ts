/** React bindings of the first chapters (guide.ts), and the driver that tells the guide and the city how things stand. */

import { useEffect, useSyncExternalStore } from 'react';
import { guide, type GuideSnapshot } from './guide';
import { useCity } from './useCityDevelopment';
import { useInteriorStore } from './useInterior';
import { useTerrainStore } from './useTerrain';
import { useTransport } from './useTransport';

export function useGuide(): GuideSnapshot {
  return useSyncExternalStore(guide.subscribe, guide.getSnapshot);
}

/** Real milliseconds between two looks at the tasks. */
const LOOK_MS = 400;

export function GuideDriver(): null {
  const terrain = useTerrainStore();
  const transport = useTransport();
  const { production } = useInteriorStore();
  const city = useCity();
  useEffect(() => {
    const hold = () => city.setLimit(guide.cityLimit());
    hold();
    const off = guide.subscribe(hold);
    const id = setInterval(() => {
      if (!guide.over) guide.update({ map: terrain.getMap(), transport, production, city: city.getSnapshot(), town: city.town });
    }, LOOK_MS);
    return () => {
      off();
      clearInterval(id);
    };
  }, [terrain, transport, production, city]);
  return null;
}
