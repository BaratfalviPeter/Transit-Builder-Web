/**
 * Upgrades of the insides (mine, lumber mill, factory, power plant, refinery):
 * bought once, for good. (They used to come with the industry's level; there
 * are no levels any more: what is built inside decides what a place gives.)
 */

export interface Upgrade {
  label: string;
  icon: string;
  cost: number;
  hint: string;
}

export const MINE_UPGRADES = {
  crew: { label: 'Tapasztalt csapat', icon: '⭐', cost: 4000, hint: 'Képzés: a bányászok és a gépek 15%-kal többet vágnak.' },
} as const satisfies Record<string, Upgrade>;
export const MILL_UPGRADES = {
  hall: { label: 'Nagy csarnok', icon: '🏠', cost: 4000, hint: 'A fűrészsor minden gépe 15%-kal gyorsabb.' },
  skill: { label: 'Gyakorlott emberek', icon: '⭐', cost: 4000, hint: 'Képzés: mindenki 15%-kal gyorsabban dolgozik.' },
} as const satisfies Record<string, Upgrade>;
export const FACTORY_UPGRADES = {
  robots: { label: 'Robotok', icon: '🤖', cost: 4000, hint: 'Az összeszerelés 1,5× olyan gyors, és nem kell hozzá munkás (nincs bére).' },
  forklift: { label: 'Targonca', icon: '🚜', cost: 3000, hint: 'Minden gép 25%-kal gyorsabb, és nem kell külön rakodómunkás.' },
} as const satisfies Record<string, Upgrade>;
export const PLANT_UPGRADES = {
  burners: { label: 'Új égők', icon: '🔥', cost: 6000, hint: 'A kazánok 25%-kal többet bírnak. (Akkor segít, ha a gépek is elbírják a több gőzt.)' },
} as const satisfies Record<string, Upgrade>;
export const REFINERY_UPGRADES = {
  burners: { label: 'Új égők', icon: '🔥', cost: 6000, hint: 'A kemencék 25%-kal többet bírnak.' },
} as const satisfies Record<string, Upgrade>;

/** The saved upgrades that exist; a save from the time of the levels has what its level had brought. */
export function savedUpgrades<K extends string>(all: Record<K, Upgrade>, saved: readonly string[] | undefined, level: number, from: Record<K, number>): Set<K> {
  const ids = Object.keys(all) as K[];
  return new Set(ids.filter((k) => (saved ? saved.includes(k) : level >= from[k])));
}
