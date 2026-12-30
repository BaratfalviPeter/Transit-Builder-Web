/**
 * The first half hour, in four chapters: the lumber mill (planks to build the
 * city of) → the factory (goods) → the city is founded, and its inside → the
 * mine and the power plant (power). Each opens its industries and tools once the one before
 * is DONE (never by the clock); its end is paid for. After the last one
 * everything is open, as in a save from before the chapters, or when the
 * player skips them.
 *
 * Pure TypeScript; `GuideDriver` (useGuide.ts) feeds it, ui/Guide.tsx shows it.
 */

import { LINE_STEPS } from './factory';
import type { Item } from './interior';
import { INDUSTRY_NAME } from './interior';
import { PLANT_STEPS } from './plant';
import type { ProductionSim } from './production';
import { stationProblem, type Side, type Station } from './stations';
import { CellType, type TerrainMap } from './terrain';
import type { TownSim } from './town';
import type { ToolId } from './tools';
import type { TransportSim } from './transport';
import type { CitySnapshot } from './CityDevelopment';
import { CITY_LEVELS } from './cityLevels';
import { openEnds, yardEnds } from './yardEnds';

/** What the tasks are judged by. */
export interface GuideWorld {
  map: TerrainMap;
  transport: TransportSim;
  production: ProductionSim;
  city: CitySnapshot;
  town: TownSim;
}

type At = readonly [number, number];
export type GuidePlace = 'mill' | 'factory' | 'mine' | 'plant' | 'city';

export interface GuideTask {
  id: string;
  text: string;
  hint: string | ((w: GuideWorld) => string);
  /** Where it is to be done, and with what: a tool, or the lines' panel. */
  at?: GuidePlace;
  tool?: ToolId;
  lines?: boolean;
  /** Once done it stays done (the others can be undone: a road torn up again). */
  keep?: boolean;
  done(w: GuideWorld, g: Guide): boolean;
  /** How far it is, if that can be told. */
  count?(w: GuideWorld, g: Guide): [now: number, of: number, unit: string];
}

export interface Chapter {
  title: string;
  icon: string;
  /** What it is about, in the window that opens it. */
  about: string;
  /** What opens with it, in the same window. */
  news: string[];
  types: CellType[];
  tools: ToolId[];
  items: Item[];
  reward: number;
  tasks: GuideTask[];
}

/** Money a new game starts with; with all the rewards it makes START_MONEY + 35 000. */
export const START_MONEY = 15_000;
/** Units of the first deliveries that count as "it works". */
const FIRST_LOADS = 20;
/** People who are to get where they want to inside the city. */
const FIRST_TRIPS = 30;
/** Power (MW) that counts as "it works": the smallest complete plant gives more. (What the city needs comes to more.) */
const FIRST_POWER = 300;

const TYPE_OF: Record<GuidePlace, CellType> = {
  mill: CellType.LumberMill,
  factory: CellType.Factory,
  mine: CellType.Mine,
  plant: CellType.PowerPlant,
  city: CellType.CityCenter,
};

const typeAt = (map: TerrainMap, s: Station) => (s.kind === 'depot' || s.kind === 'oil' || s.kind === 'refinery' ? null : map.cells[s.anchor[0]][s.anchor[1]]);
const stopsAt = (map: TerrainMap, p: GuidePlace) => (map.stations ?? []).filter((s) => typeAt(map, s) === TYPE_OF[p]);
/** A road there and back between a stop of each. */
const joined = ({ map, transport }: GuideWorld, a: GuidePlace, b: GuidePlace) =>
  stopsAt(map, a).some((s) => stopsAt(map, b).some((t) => transport.route(map, s, t) && transport.route(map, t, s)));
/** A line that calls at both, with a way between them. */
const served = ({ map, transport }: GuideWorld, a: GuidePlace, b: GuidePlace) => {
  const { lines, noRoute } = transport.getSnapshot();
  const [from, to] = [a, b].map((p) => new Set(stopsAt(map, p).map((s) => s.id)));
  return lines.some((l) => l.vehicles > 0 && !noRoute.includes(l.id) && l.stops.some((s) => from.has(s)) && l.stops.some((s) => to.has(s)));
};
const inside = (w: GuideWorld, p: GuidePlace, ready: (at: At) => boolean) => stopsAt(w.map, p).some((s) => ready(s.anchor));

const LINE_HINT = 'Nyisd meg a Járatokat (J) → Új kamionjárat, és kattints sorban a két rakodóra. A kamiont magától megveszi.';
const YARD_OF: Record<GuidePlace, string> = { mill: 'a fatelep', factory: 'a gyár', mine: 'a bánya', plant: 'az erőmű', city: 'a város' };
const YARD_ADJ: Record<GuidePlace, string> = { mill: 'fatelepi', factory: 'gyári', mine: 'bányai', plant: 'erőművi', city: 'városi' };
/** "x", "x és y", "x, y és z". */
const listed = (l: readonly string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} és ${l[l.length - 1]}` : (l[0] ?? ''));
/** The stop of a place nearest to being joined. */
const yardAt = (map: TerrainMap, p: GuidePlace) => {
  const ends = (s: Station) => yardEnds(map, s).filter((e) => e.joined).length;
  return [...stopsAt(map, p)].sort((a, b) => ends(b) - ends(a))[0] as Station | undefined;
};
/** What a road task still lacks: a stop (its chapter was jumped over), a road at one end of a yard, or the way between them. */
const roadHint = (...places: [GuidePlace, GuidePlace]) => ({ map }: GuideWorld): string => {
  const none = places.filter((p) => !yardAt(map, p));
  if (none.length) return `Ehhez előbb rakodó kell ide is: ${listed(none.map((p) => YARD_OF[p]))}. (Megállók → Kamionrakodó)`;
  const yards = places.map((p) => [p, yardAt(map, p)!] as const);
  const open = yards.filter(([, s]) => openEnds(map, s));
  if (!open.length) return `A rakodók végeinél van út, de ${listed(places.map((p) => YARD_OF[p]))} útjai még nem érnek össze. Húzz utat az egyik úthálózattól a másikig: oda és vissza is el kell jutni.`;
  const any = yards.some(([, s]) => yardEnds(map, s).some((e) => e.joined));
  return any
    ? `A rakodó egyirányú: az egyik végén be, a másikon ki. Még kell út: ${listed(open.map(([p, s]) => `a ${YARD_ADJ[p]} rakodó ${openEnds(map, s)}`))}.`
    : 'Húzd az egeret az egyik rakodótól a másikig. A rakodó egyirányú: az egyik végén behajtanak, a másikon ki, ezért MINDKÉT végéhez kell út. A sárga táblák mutatják, hova.';
};
/** How many ends of the yards have a road. */
const endsJoined = (...places: GuidePlace[]) => ({ map }: GuideWorld): [number, number, string] => {
  const ends = places.flatMap((p) => {
    const s = yardAt(map, p);
    return s ? yardEnds(map, s) : [];
  });
  return [ends.filter((e) => e.joined).length, 2 * places.length, 'vég bekötve'];
};
/** The mill whose planks go to the factory works inside. (There may be others, never started.) */
const millFeeds = (w: GuideWorld) => {
  const factories = new Set(stopsAt(w.map, 'factory').map((s) => s.id));
  const lines = w.transport.getSnapshot().lines.filter((l) => l.vehicles > 0 && l.stops.some((s) => factories.has(s)));
  return stopsAt(w.map, 'mill').some((s) => lines.some((l) => l.stops.includes(s.id)) && w.production.mill(w.map, s.anchor).report().step >= 4);
};
/** No line brings it to the city (its chapter was jumped over). */
const noLine = (w: GuideWorld, p: 'mill' | 'factory') => !served(w, p, 'city');

export const CHAPTERS: readonly Chapter[] = [
  {
    title: 'A fatelep',
    icon: '🪓',
    about: 'A város helye még üres. Vigyél oda deszkát: abból épülnek az első házak, és az építésvezető fizet érte.',
    news: ['🪓 Fatelep: fából deszka', '🛣️ Utak és kamionrakodók'],
    types: [CellType.LumberMill, CellType.CityCenter],
    tools: ['select', 'bulldoze', 'dirtroad', 'road', 'truckstop'],
    items: ['plank'],
    reward: 5000,
    tasks: [
      { id: 'mill stop', text: 'Építs rakodót a fatelep mellé', hint: 'Megállók → Kamionrakodó (4), és kattints a fatelep telkének az egyik oldalára.', at: 'mill', tool: 'truckstop', done: (w) => stopsAt(w.map, 'mill').length > 0 },
      { id: 'city stop', text: 'Építs egy másikat a leendő város szélére', hint: 'Ugyanazzal az eszközzel kattints a kitűzött telek egyik oldalára.', at: 'city', tool: 'truckstop', done: (w) => stopsAt(w.map, 'city').length > 0 },
      { id: 'mill road', text: 'Kösd össze a két rakodót, mindkét végüknél', hint: roadHint('mill', 'city'), count: endsJoined('mill', 'city'), at: 'mill', tool: 'dirtroad', done: (w) => joined(w, 'mill', 'city') },
      {
        id: 'mill in',
        text: 'Lépj be a fatelepre, és indítsd be',
        hint: 'Kattints a fatelepre, majd: Belépés a fatelepre. Bent lépésről lépésre végigvezet.',
        at: 'mill',
        tool: 'select',
        keep: true,
        done: (w) => inside(w, 'mill', (at) => w.production.mill(w.map, at).report().step >= 4),
      },
      { id: 'mill line', text: 'Indíts járatot a fateleptől az építkezésre', hint: LINE_HINT, at: 'mill', lines: true, done: (w) => served(w, 'mill', 'city') },
      {
        id: 'planks',
        text: 'Érkezzen meg az első deszka',
        hint: 'A kamion most már magától jár. Ha sietnél, gyorsítsd az időt (T).',
        at: 'city',
        keep: true,
        done: (_, g) => g.got('plank') >= FIRST_LOADS,
        count: (_, g) => [g.got('plank'), FIRST_LOADS, 'deszka'],
      },
    ],
  },
  {
    title: 'A gyár',
    icon: '⚙️',
    about: 'A deszkánál többet ér, ami készül belőle. A gyár árut csinál, és a városhoz az is kell.',
    news: ['⚙️ Gyár: deszkából áru', '🌉 Hidak és alagutak', '⛰️ Tereprendezés'],
    types: [CellType.Factory],
    tools: ['bridge', 'tunnel', 'raise', 'lower'],
    items: ['goods'],
    reward: 12_000,
    tasks: [
      { id: 'factory stop', text: 'Építs rakodót a gyár mellé', hint: 'Megállók → Kamionrakodó (4), a gyár telkének az egyik oldalára.', at: 'factory', tool: 'truckstop', done: (w) => stopsAt(w.map, 'factory').length > 0 },
      { id: 'factory road', text: 'Kösd össze a gyárat egy fateleppel, a rakodók mindkét végénél', hint: roadHint('mill', 'factory'), count: endsJoined('mill', 'factory'), at: 'factory', tool: 'dirtroad', done: (w) => joined(w, 'mill', 'factory') },
      { id: 'factory line', text: 'Vigyél deszkát a gyárba', hint: `Egy másik járat kell, a fateleptől a gyárig. ${LINE_HINT}`, at: 'factory', lines: true, done: (w) => served(w, 'mill', 'factory') },
      {
        id: 'factory in',
        text: 'Rakd össze a gyártósort',
        hint: 'Kattints a gyárra, majd: Belépés a gyárba. Fűrész → összeszerelő → csomagoló → rakodó, szalaggal összekötve.',
        at: 'factory',
        tool: 'select',
        keep: true,
        done: (w) => inside(w, 'factory', (at) => w.production.floor(at).report(0).step >= LINE_STEPS),
      },
      { id: 'goods road', text: 'Legyen út a gyártól az építkezésig is', hint: roadHint('factory', 'city'), count: endsJoined('factory', 'city'), at: 'factory', tool: 'dirtroad', done: (w) => joined(w, 'factory', 'city') },
      { id: 'goods line', text: 'Indíts járatot a gyárból az építkezésre', hint: LINE_HINT, at: 'factory', lines: true, done: (w) => served(w, 'factory', 'city') },
      {
        id: 'goods',
        text: 'Érkezzen meg az első áru',
        hint: (w) =>
          millFeeds(w)
            ? 'Amíg vársz: a fatelepen bent több favágóval és géppel több deszka lesz.'
            : 'Az a fatelep, ahonnan a gyár a deszkát kapja, még nem termel: kattints rá, majd Belépés a fatelepre, és indítsd be.',
        at: 'city',
        keep: true,
        done: (_, g) => g.got('goods') >= FIRST_LOADS,
        count: (_, g) => [g.got('goods'), FIRST_LOADS, 'áru'],
      },
    ],
  },
  {
    title: 'Városalapítás',
    icon: '🎉',
    about: 'Ha megvan a deszka és az áru, megalapíthatod a várost. Utána bent te építed az utcáit.',
    news: ['🎉 Városalapítás', '🏙️ A város belseje: utcák, hidak, lámpák', '🚦 Lámpák, táblák, körforgalom'],
    types: [],
    tools: ['yield', 'stop', 'light', 'roundabout', 'biground'],
    items: [],
    reward: 10_000,
    tasks: [
      {
        id: 'site',
        text: 'Gyűljön össze az anyag az építkezésen',
        hint: (w) => {
          const { city } = w;
          const lack = city.site?.parts.filter((c) => !c.ok).map((c) => `${Math.ceil(c.need - c.now)} ${c.id === 'goods' ? 'áru' : 'deszka'}`).join(' és ');
          const from = [noLine(w, 'mill') ? 'a fateleptől' : '', noLine(w, 'factory') ? 'a gyárból' : ''].filter(Boolean);
          if (!lack) return '';
          return from.length ? `Még ${lack} kell. Ehhez járat kell ${listed(from)} az építkezésre.` : `Még ${lack} kell. Több kamionnal gyorsabb.`;
        },
        at: 'city',
        keep: true,
        done: (w) => w.city.level > 0 || w.city.ready,
        count: (w) => [100 * (w.city.site?.done ?? 1), 100, '%'],
      },
      {
        id: 'found',
        text: 'Alapítsd meg a várost!',
        hint: 'Minden megvan. Nyomd meg a gombot a város kártyáján, vagy kattints a telekre.',
        at: 'city',
        tool: 'select',
        done: (w) => w.city.level > 0,
      },
      {
        id: 'streets',
        text: 'Lépj be a városba, és kösd be a házakat',
        hint: ({ town }) => `Kattints a városra, majd: Belépés a városba. ${town.districts ? 'A zászló az irodaház helye: húzz oda utat egy meglévő utcától.' : 'Húzz utat minden háztól ahhoz a helyhez, amelyik ugyanolyan színű.'}`,
        at: 'city',
        tool: 'select',
        keep: true,
        done: (w) => {
          if (!w.town.founded || !w.town.welcomed) return false;
          if (w.town.districts) return w.town.plan()?.ok ?? true;
          const r = w.town.report();
          return r.homes > 0 && r.behind === 0 && r.cut + r.cutPlaces === 0;
        },
      },
      {
        id: 'trips',
        text: `Jusson célba ${FIRST_TRIPS} ember a városban`,
        hint: ({ city }) => (city.holiday === null ? 'Ha dugó van, egy második út segít.' : 'Most ünnep van, mindenki pihen. Ha kész vagy az utakkal, nyomd meg bent: Kezdődjön az élet!'),
        at: 'city',
        tool: 'select',
        keep: true,
        done: (w) => w.town.trips >= FIRST_TRIPS,
        count: (w) => [w.town.trips, FIRST_TRIPS, 'ember'],
      },
    ],
  },
  {
    title: 'Áram a városnak',
    icon: '⚡',
    about: 'Este sötét a város: áram kell neki. Az erőmű szénből csinálja, a szén a bányából jön.',
    news: ['⛏️ Bánya: szén', '⚡ Erőmű: szénből áram, magától eljut a városba'],
    types: [CellType.Mine, CellType.PowerPlant],
    tools: [],
    items: ['ore'],
    reward: 8000,
    tasks: [
      { id: 'mine stop', text: 'Építs rakodót a bánya mellé', hint: 'Megállók → Kamionrakodó (4), a bánya telkének az egyik oldalára.', at: 'mine', tool: 'truckstop', done: (w) => stopsAt(w.map, 'mine').length > 0 },
      { id: 'plant stop', text: 'És egyet az erőmű mellé', hint: 'Ugyanazzal az eszközzel, az erőmű telkének az egyik oldalára.', at: 'plant', tool: 'truckstop', done: (w) => stopsAt(w.map, 'plant').length > 0 },
      { id: 'coal road', text: 'Kösd össze a bányát és az erőművet, a rakodók mindkét végénél', hint: roadHint('mine', 'plant'), count: endsJoined('mine', 'plant'), at: 'mine', tool: 'dirtroad', done: (w) => joined(w, 'mine', 'plant') },
      {
        id: 'mine in',
        text: 'Nyisd meg a bányát',
        hint: 'Kattints a bányára, majd: Belépés a bányába. Járat a szénig, bányász, csille, kas.',
        at: 'mine',
        tool: 'select',
        keep: true,
        done: (w) => inside(w, 'mine', (at) => w.production.mine(w.map, at).report().step >= 4),
      },
      { id: 'coal line', text: 'Vigyél szenet az erőműbe', hint: LINE_HINT, at: 'mine', lines: true, done: (w) => served(w, 'mine', 'plant') },
      {
        id: 'plant in',
        text: 'Rakd össze az erőművet',
        hint: 'Kattints az erőműre, majd: Belépés az erőműbe. Kazán → gép → generátor, csövekkel összekötve, és egy fűtő.',
        at: 'plant',
        tool: 'select',
        keep: true,
        done: (w) => inside(w, 'plant', (at) => w.production.plant(at).report().step >= PLANT_STEPS),
      },
      {
        id: 'power',
        text: 'Jusson áram a városba',
        hint: ({ city }) =>
          city.level > 0 ? 'Magától odaér, amint szén van az erőműben. Ha kevés, nézz be: a kártyája megmondja, mi a szűk pont.' : 'Ehhez előbb város kell: vigyél deszkát és árut az építkezésre, és alapítsd meg.',
        at: 'plant',
        keep: true,
        done: (w) => w.city.power.supply >= FIRST_POWER,
        count: (w) => [w.city.power.supply, FIRST_POWER, 'MW'],
      },
    ],
  },
];

/** What opens after the last chapter. */
export const FREE_NEWS: readonly string[] = ['🚆 Vasút: sín, állomás, jelzők', '🛢️ Olaj: vezeték, depó, finomító', '🛣️ Autópálya, csomópontok, raktár', '📜 Szerződések: külön jutalom, ha időre szállítasz', `🏘️ A következő szint: ${CITY_LEVELS[2].name}`];

/** Problems that are the current task anyway, or only news to who knows the game. */
const HUSHED = /^(mill setup|mill plant|line|mine setup|plant setup|full|weak|input|loss|city ready|city power) ?/;

export interface GuideSave {
  /** The chapter played (0…); CHAPTERS.length: everything is open. */
  chapter: number;
  /** The player has begun (seen the welcome). */
  begun: boolean;
  /** The chapter is done, its reward not yet taken. */
  won: boolean;
  /** …because the player jumped over it. */
  passed?: boolean;
  got: Partial<Record<Item, number>>;
  kept: string[];
}

export interface GuideSnapshot extends Readonly<GuideSave> {
  /** Its tasks, done or not. */
  done: readonly boolean[];
  /** The one to do now (−1: none). */
  now: number;
  count: readonly [number, number, string] | null;
  hint: string;
  /** Where that is. */
  at: At | null;
}

const EMPTY = { done: [] as boolean[], now: -1, count: null, hint: '', at: null };

export class Guide {
  private s: GuideSave = Guide.fresh();
  private snap: GuideSnapshot = { ...this.s, ...EMPTY };
  private readonly listeners = new Set<() => void>();
  private spots: { key: string; at: Partial<Record<GuidePlace, At>> } = { key: '', at: {} };

  private static fresh(): GuideSave {
    return { chapter: 0, begun: false, won: false, got: {}, kept: [] };
  }

  getSnapshot = (): GuideSnapshot => this.snap;
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  /** Everything is open. */
  get over(): boolean {
    return this.s.chapter >= CHAPTERS.length;
  }
  get chapter(): Chapter | null {
    return CHAPTERS[this.s.chapter] ?? null;
  }
  /** May the player use it already? */
  allows(tool: ToolId): boolean {
    return this.over || CHAPTERS.some((c, i) => i <= this.s.chapter && c.tools.includes(tool));
  }
  /** The chapter (0…) that opens this kind of industry; CHAPTERS.length: after them; null: it is open. */
  lockOf(type: CellType): number | null {
    if (this.over) return null;
    const k = CHAPTERS.findIndex((c) => c.types.includes(type));
    return k < 0 ? CHAPTERS.length : k <= this.s.chapter ? null : k;
  }
  /** Why nothing can be built at it yet (null: it can). */
  lockText(type: CellType): string | null {
    const k = this.lockOf(type);
    if (k === null) return null;
    return `${INDUSTRY_NAME[type] ?? 'Ez'}: 🔒 ${k < CHAPTERS.length ? `a ${k + 1}. fejezetben nyílik meg` : 'a fejezetek után nyílik meg'}`;
  }
  /** Is it spoken of yet (the city's card)? */
  knows(item: Item): boolean {
    return this.over || CHAPTERS.some((c, i) => i <= this.s.chapter && c.items.includes(item));
  }
  /** Has the power come up? */
  get power(): boolean {
    return this.knows('ore');
  }
  /** Not worth an alert now. */
  hushes(key: string): boolean {
    return !this.over && HUSHED.test(key);
  }
  got(item: Item): number {
    return this.s.got[item] ?? 0;
  }

  /** `n` units of `item` got to the city. */
  delivered(item: Item, n: number): void {
    if (this.over) return;
    this.s = { ...this.s, got: { ...this.s.got, [item]: this.got(item) + n } };
  }

  /** The welcome was read. */
  begin(): void {
    this.s = { ...this.s, begun: true };
    this.publish(this.snap);
  }

  /** How far the chapter is. */
  update(w: GuideWorld): void {
    const c = this.chapter;
    if (!c || this.s.won) return;
    const done = c.tasks.map((t) => {
      if (t.keep && this.s.kept.includes(t.id)) return true;
      const ok = t.done(w, this);
      if (ok && t.keep) this.s = { ...this.s, kept: [...this.s.kept, t.id] };
      return ok;
    });
    const now = done.indexOf(false), task = c.tasks[now];
    if (now < 0) this.s = { ...this.s, won: true };
    const [n, of, unit] = task?.count?.(w, this) ?? [];
    this.publish({ done, now, count: n === undefined ? null : [Math.floor(n), of!, unit!], hint: typeof task?.hint === 'function' ? task.hint(w) : (task?.hint ?? ''), at: task?.at ? this.placeOf(w.map, task.at) : null });
  }

  /** The chapter is over: the next one opens. Returns the reward. */
  claim(): number {
    const c = this.chapter;
    if (!c || !this.s.won) return 0;
    this.s = { ...this.s, chapter: this.s.chapter + 1, won: false, passed: false, kept: [] };
    this.publish(EMPTY);
    return c.reward;
  }

  /** Jump over this chapter only: it counts as done, its reward and the next one come as always (`claim`). */
  pass(): void {
    if (!this.chapter || this.s.won) return;
    this.s = { ...this.s, won: true, passed: true };
    this.publish(EMPTY);
  }

  /** No more chapters: everything opens. Returns the rewards still ahead. */
  skip(): number {
    const left = CHAPTERS.slice(this.s.chapter).reduce((a, c) => a + c.reward, 0);
    this.s = { ...Guide.fresh(), chapter: CHAPTERS.length, begun: true };
    this.publish(EMPTY);
    return left;
  }

  /** A new game. */
  reset(): void {
    this.s = Guide.fresh();
    this.publish(EMPTY);
  }
  exportState(): GuideSave {
    return this.s;
  }
  /** (A save from before the chapters: everything is open.) */
  importState(s: GuideSave | undefined): void {
    this.s = s ? { ...Guide.fresh(), ...s } : { ...Guide.fresh(), chapter: CHAPTERS.length, begun: true };
    this.publish(EMPTY);
  }

  /** The one to use: where the player has a stop, else the nearest that has room for one. */
  placeOf(map: TerrainMap, p: GuidePlace): At | null {
    const key = `${map.seed} ${(map.stations ?? []).map((s) => s.id).join()}`;
    if (this.spots.key !== key) this.spots = { key, at: this.pick(map) };
    return this.spots.at[p] ?? null;
  }
  private pick(map: TerrainMap): Partial<Record<GuidePlace, At>> {
    const all: Partial<Record<CellType, At[]>> = {};
    map.cells.forEach((r, x) => r.forEach((c, z) => (Object.values(TYPE_OF).includes(c) ? (all[c] ??= []).push([x, z]) : 0)));
    const far = (a: At, b: At) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const room = (at: At) => (['N', 'S', 'W', 'E'] as Side[]).filter((s) => !stationProblem(map, at, s, 0, true)).length;
    const best = (p: GuidePlace, cost: (at: At) => number): At | undefined => {
      const mine = stopsAt(map, p)[0]?.anchor;
      const list = all[TYPE_OF[p]] ?? [], free = list.filter((a) => room(a) > 0);
      // (One with room all round is easier to build at.)
      const price = new Map((free.length ? free : list).map((a) => [a, cost(a) + 5 * (4 - room(a))]));
      return mine ?? [...price.keys()].sort((a, b) => price.get(a)! - price.get(b)!)[0];
    };
    const square = all[CellType.CityCenter] ?? [];
    if (!square.length) return {};
    const mid = [0, 1].map((i) => square.reduce((a, c) => a + c[i], 0) / square.length) as unknown as At;
    const works = all[CellType.Factory] ?? [], pits = all[CellType.Mine] ?? [];
    const nearest = (at: At, list: readonly At[]) => list.reduce((a, b) => Math.min(a, far(at, b)), Infinity);
    const mill = best('mill', (a) => 1.5 * far(a, mid) + (works.length ? nearest(a, works) : 0));
    const factory = best('factory', (a) => far(a, mid) + (mill ? far(a, mill) : 0));
    const plant = best('plant', (a) => nearest(a, pits));
    const mine = best('mine', (a) => (plant ? far(a, plant) : 0));
    return { mill, factory, plant, mine, city: mid };
  }

  private publish(part: Pick<GuideSnapshot, 'done' | 'now' | 'count' | 'hint' | 'at'>): void {
    const next: GuideSnapshot = { ...this.s, done: part.done, now: part.now, count: part.count, hint: part.hint, at: part.at };
    const seen = ({ got: _, ...r }: GuideSnapshot) => JSON.stringify(r);
    if (seen(next) === seen(this.snap)) return;
    this.snap = next;
    for (const l of this.listeners) l();
  }
}

/** The game's one guide. */
export const guide = new Guide();
