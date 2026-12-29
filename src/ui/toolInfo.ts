/**
 * What the player is told about the build tools: their icon, key, the group
 * they are in (Dock.tsx), a sentence on what each is for, and how to use it.
 */

import { DIRT_SPEED, type ToolId } from '../sim';

export const TOOL_ICON: Record<ToolId, string> = {
  select: '🖱️',
  raise: '⛰️',
  lower: '🕳️',
  bulldoze: '🚜',
  road: '🚗',
  dirtroad: '🟫',
  highway: '🛣️',
  ramp: '↪️',
  interchange: '🔀',
  rail: '🚆',
  station: '🚉',
  truckstop: '🚚',
  depot: '🏬',
  oildepot: '🛢️',
  refinery: '🏭',
  pipe: '〰️',
  signal: '🚥',
  yield: '🔻',
  stop: '🛑',
  light: '🚦',
  roundabout: '🔄',
  biground: '🎡',
  bridge: '🌉',
  tunnel: '🚇',
};

/** Tool shortcuts: KeyboardEvent.code → tool, and the label shown. */
export const KEYS: Array<{ code: string; label: string; tool: ToolId }> = [
  { code: 'KeyV', label: 'V', tool: 'select' },
  { code: 'KeyR', label: 'R', tool: 'raise' },
  { code: 'KeyF', label: 'F', tool: 'lower' },
  { code: 'KeyB', label: 'B', tool: 'bulldoze' },
  { code: 'KeyE', label: 'E', tool: 'dirtroad' },
  { code: 'Digit1', label: '1', tool: 'road' },
  { code: 'KeyX', label: 'X', tool: 'highway' },
  { code: 'KeyC', label: 'C', tool: 'ramp' },
  { code: 'KeyL', label: 'L', tool: 'interchange' },
  { code: 'Digit2', label: '2', tool: 'rail' },
  { code: 'Digit3', label: '3', tool: 'station' },
  { code: 'Digit4', label: '4', tool: 'truckstop' },
  { code: 'Digit5', label: '5', tool: 'yield' },
  { code: 'Digit6', label: '6', tool: 'stop' },
  { code: 'Digit7', label: '7', tool: 'light' },
  { code: 'Digit8', label: '8', tool: 'roundabout' },
  { code: 'KeyO', label: 'O', tool: 'biground' },
  { code: 'Digit9', label: '9', tool: 'depot' },
  { code: 'KeyG', label: 'G', tool: 'signal' },
  { code: 'KeyN', label: 'N', tool: 'bridge' },
  { code: 'KeyU', label: 'U', tool: 'tunnel' },
];
export const KEY_OF = Object.fromEntries(KEYS.map((k) => [k.tool, k.label])) as Partial<Record<ToolId, string>>;

export interface ToolGroup {
  id: string;
  title: string;
  icon: string;
  tools: ToolId[];
}
/** The dock's groups. (A bridge carries a road or a track, a station is a stop and a railway thing: in both.) */
export const GROUPS: ToolGroup[] = [
  { id: 'road', title: 'Út', icon: '🛣️', tools: ['dirtroad', 'road', 'highway', 'ramp', 'interchange', 'bridge', 'tunnel'] },
  { id: 'rail', title: 'Vasút', icon: '🛤️', tools: ['rail', 'station', 'signal', 'bridge', 'tunnel'] },
  { id: 'stop', title: 'Megállók', icon: '🚏', tools: ['truckstop', 'station', 'depot'] },
  { id: 'oil', title: 'Olaj', icon: '🛢️', tools: ['pipe', 'oildepot', 'refinery'] },
  { id: 'traffic', title: 'Forgalom', icon: '🚦', tools: ['yield', 'stop', 'light', 'roundabout', 'biground'] },
  { id: 'land', title: 'Terep', icon: '⛰️', tools: ['raise', 'lower'] },
];

/** Priced by the cell. */
export const PER_CELL: ReadonlySet<ToolId> = new Set<ToolId>(['road', 'dirtroad', 'highway', 'rail', 'raise', 'lower', 'pipe', 'bridge', 'tunnel']);

/** What it is for, on its card. */
export const ABOUT: Record<ToolId, string> = {
  select: 'Épületek, megállók megnyitása',
  bulldoze: 'Út, sín, megálló, tábla, fa eltüntetése',
  dirtroad: 'Olcsó, de lassabb, és jobban kopnak rajta a kamionok',
  road: 'Gyors aszfaltút; földútra húzva felújítja',
  highway: 'Kétszer két sáv, másfélszeres sebesség',
  ramp: 'Az autópálya egyik irányához',
  interchange: 'Az autópálya mindkét irányához',
  bridge: 'Víz vagy völgy fölé; utána húzz rá utat vagy sínt',
  tunnel: 'Hegyen át, vagy út és sín alatt',
  rail: 'Vonatoknak; a végén fordítóhurok kell',
  station: 'Vonatmegálló egy épület oldalára',
  signal: 'Szakaszokra osztja a pályát: több vonat fér el',
  truckstop: 'Kamionmegálló egy épület oldalára',
  depot: 'Átrakóhely: egyik járat hozza, a másik viszi',
  pipe: 'Az olajfúrótól az olajdepóig, víz alatt is',
  oildepot: 'Ide érkezik az olaj, innen viszi kamion vagy vonat',
  refinery: 'Olajból benzint csinál a városnak',
  yield: 'Innen elengedik a többieket',
  stop: 'Itt mindig megállnak',
  light: 'A két irány felváltva kap zöldet',
  roundabout: 'Kis kereszteződésre, helyben',
  biground: 'Forgalmas kereszteződésre, 5×5 mező',
  raise: 'Magasabbra emeli a talajt, vizet is feltölt',
  lower: 'Lejjebb viszi a talajt',
};

export interface Hint {
  /** What to do. */
  text: string;
  /** Keys that work meanwhile. */
  keys?: Array<[key: string, what: string]>;
  /** The rules, for who asks. */
  more?: string;
}
const ESC: [string, string] = ['Esc', 'mégse'];
const UNDO: [string, string] = ['Ctrl+Z', 'visszavonás'];
/** How to use the active tool (the line above the dock). */
export const HINT: Record<ToolId, Hint> = {
  select: { text: 'Kattints egy épületre vagy megállóra', keys: [['WASD', 'mozgás'], ['Jobb húzás', 'forgatás'], ['Görgő', 'közelítés']] },
  bulldoze: {
    text: 'Kattints arra, ami nem kell, vagy húzd végig rajta az egeret',
    keys: [ESC],
    more: 'Úton végighúzva az egész út eltűnik, a táblákkal és a lámpákkal együtt; a keresztező sín megmarad (és fordítva). Egy kattintás a lámpát vagy a táblát szedi le, a második az utat.',
  },
  road: {
    text: 'Húzd az egeret a célig, vagy kattintgass darabonként',
    keys: [['Q', 'íves / derékszögű'], ['Shift', 'egyenes'], UNDO, ESC],
    more: 'Kikerüli az akadályokat, a fákat kivágja, a víz fölé hidat, az autópálya alá aluljárót épít. Földútra húzva felújítja.',
  },
  dirtroad: {
    text: 'Húzd az egeret a célig, vagy kattintgass darabonként',
    keys: [['Q', 'íves / derékszögű'], ['Shift', 'egyenes'], UNDO, ESC],
    more: `A kamionok ${Math.round(DIRT_SPEED * 100)}%-os sebességgel mennek rajta, és jobban kopnak. Később Főúttal (1) ráhúzva felújítható.`,
  },
  highway: {
    text: 'Húzd végig: amerre húzod, az a menetirány, mellette balra megy a másik',
    keys: [['Q', 'íves / derékszögű'], ESC],
    more: 'A végein útvég van, oda köss utat. Víz és völgy fölött magától híd, hegyen át alagút lesz. Keresztezni csak aluljáróval lehet, egyenes, nem átlós szakaszon.',
  },
  ramp: {
    text: 'Kattints egy egyenes autópálya mellé, arra az oldalra, ahova kell',
    keys: [['Q', 'régi, 1 mezős'], UNDO, ESC],
    more: '13 mező egyenes, sík szakasz kell. A le- és a felhajtó kint találkozik, oda köss utat. Csak az egyik irányt szolgálja: a másikhoz a túloldalra is kell.',
  },
  interchange: {
    text: 'Kattints egy egyenes autópálya-szakaszra',
    keys: [UNDO, ESC],
    more: '13 mező egyenes kell, mindkét oldalon 3 szabad mezővel. Mindkét irány le- és felhajtóját megépíti, aluljáróval összekötve; a két végéhez köss utat.',
  },
  rail: {
    text: 'Húzd az egeret a célig; oldalra húzva kanyarodik',
    keys: [['Shift', 'egyenes'], UNDO, ESC],
    more: 'Kattintgatva is megy: minden kattintás lerak egy darabot, és onnan folytatod. A vonat nem tolat, ezért a végállomáson fordítóhurok kell.',
  },
  signal: {
    text: 'Kattints a sínre: arra az oldalára, ahol a kurzor van',
    keys: [ESC],
    more: 'Az ott, jobb kéz felől haladó vonatoknak szól. Újra rákattintva megfordul, a Bontás leszedi. Váltótól legyen 1–2 mezőre.',
  },
  station: {
    text: 'Kattints egy épület telkének az oldalára',
    keys: [['Q', 'peronhossz: 6 / 8 / 10 / 12'], ESC],
    more: 'Hosszú vonatnak hosszú peron kell. A vágány mindkét végét bekötheted, például egy hurokba.',
  },
  truckstop: {
    text: 'Kattints egy épület telkének az oldalára, utána köss utat MINDKÉT végéhez: egyirányú',
    keys: [['Q', 'irány'], ESC],
    more: 'Az egyik végén hajtanak be a kamionok, a másikon ki, ezért kell út mindkettőhöz. Sárga tábla mutatja, amelyik még hiányzik.',
  },
  depot: {
    text: 'Kattints egy 6×6-os sík helyre, utána köss utat a be- és a kihajtóhoz',
    keys: [['Q', 'forgatás'], ESC],
    more: 'Amit az egyik járat itt lerak, azt egy másik továbbviszi.',
  },
  oildepot: {
    text: 'Kattints egy 7×6-os sík helyre; a narancs mezőhöz köss utat',
    keys: [['Q', 'forgatás'], ESC],
    more: 'Olajvezetékkel kösd össze az olajfúróval.',
  },
  refinery: {
    text: 'Kattints egy 7×6-os sík helyre; a narancs mezőhöz köss utat',
    keys: [['Q', 'forgatás'], ESC],
    more: 'Kamionnal vagy vonattal hozz bele olajat, belül rakd össze, a benzint pedig vidd a városba.',
  },
  pipe: { text: 'Kattints a fúrónál, majd tovább az olajdepóig', keys: [ESC], more: 'Víz alatt is megy. A fizetés a legközelebbi parttól számít, a Bontás leszedi.' },
  yield: { text: 'Kattints a kereszteződés előtti útmezőre', keys: [ESC] },
  stop: { text: 'Kattints a kereszteződés előtti útmezőre', keys: [ESC] },
  light: { text: 'Kattints egy kereszteződésre', keys: [ESC] },
  roundabout: { text: 'Kattints egy kereszteződésre: a kamionok a sziget körül mennek', keys: [ESC] },
  biground: {
    text: 'Kattints egy 5×5-ös sík helyre vagy egy meglévő kereszteződésre',
    keys: [UNDO, ESC],
    more: 'Az utak a négy oldal közepén futnak be. Egyszerre több kamion megy benne körbe, a körön haladónak van elsőbbsége.',
  },
  bridge: {
    text: 'Húzd egyenesen az egyik parttól a másikig, utána húzz rá utat vagy sínt',
    keys: [ESC],
    more: 'A két vége legyen egy szinttel magasabban annál, ami alatta van, vagy legyen alatta víz.',
  },
  tunnel: { text: 'Húzd egyenesen a hegy egyik lábától a másikig, utána húzz rá utat vagy sínt', keys: [ESC], more: 'Út és sín alatt is átmegy, aluljáróként.' },
  raise: { text: 'Húzd végig a mezőkön, majd kattints az Építésre', keys: [ESC] },
  lower: { text: 'Húzd végig a mezőkön, majd kattints az Építésre', keys: [ESC] },
};
