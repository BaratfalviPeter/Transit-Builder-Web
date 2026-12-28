/**
 * alerts — what stands still or goes wrong in the player's network, said out
 * loud: a factory without planks, a line without a road, trains blocking each
 * other, a depot with no room, a city that stopped growing …
 *
 * `findProblems` looks at the simulation (pure, no memory); `AlertCenter`
 * remembers them from day to day: a problem is only reported once it has
 * lasted its `after` days (a factory between two trucks is no news), and it
 * goes away by itself CLEAR_DAYS after it was solved. It also holds the short
 * notices (toasts) — of new problems and of good news. Not saved.
 */

import { useSyncExternalStore } from 'react';
import { POWER_MIN, type CitySnapshot } from './CityDevelopment';
import { CITY_LEVELS } from './cityLevels';
import { KINDS, type TownSim } from './town';
import { CROWD, RIDES } from './transit';
import type { MonthRecord } from './GameState';
import { ACCEPTS, INDUSTRY_ICON, INDUSTRY_NAME, ITEMS } from './interior';
import { isRefinery } from './oilDepot';
import { LINE_STEPS, PLANKS_PER_LOAD } from './factory';
import { SOON, VERY_SOON } from './mine';
import { WOOD_SOON } from './mill';
import { REFINERY_STEPS, STUFF_NAME } from './refinery';
import { PLANT_STEPS, WINTER, type Bottleneck } from './plant';
import { FIXED_PRODUCTION, STATION_CAPACITY, type ProductionSim } from './production';
import { stopGivesOut, stopTakesIn, type Station } from './stations';
import { CellType, cityBounds, type TerrainMap } from './terrain';
import { stopCenter, stopLabel, type TransportSim } from './transport';

export interface Problem {
  /** The same problem keeps its key. */
  key: string;
  icon: string;
  text: string;
  /** What to do about it. */
  hint: string;
  /** Where (grid coords; the camera goes there), the industry's anchor, the line. */
  at?: readonly [number, number];
  anchor?: readonly [number, number];
  line?: number;
  /** bad: something stands; warn: could be better. */
  tone: 'bad' | 'warn';
  /** Reported once it has lasted this many days. */
  after: number;
}

export interface AlertInput {
  map: TerrainMap;
  transport: TransportSim;
  production: ProductionSim;
  city: CitySnapshot;
  /** Its inside. */
  town?: TownSim;
  history: readonly MonthRecord[];
}

/** An extractor mostly stands: less than this share of what it could give is taken away. */
const NEGLECTED = 0.3;
/** Months in a row a line must lose money. */
const LOSING_MONTHS = 3;
/** Held-up seconds per cell a month that make a jam worth reporting (a truck standing there all the time: 60). */
const JAM = 48;

/** What to do when a power plant can't keep up. */
export const PLANT_CURE: Record<Bottleneck, string> = {
  coal: 'Kevés szén érkezik: több jármű kell a bányától, vagy egy második bánya.',
  stoker: 'Kevés a fűtő: vegyél fel még, vagy tedd közelebb a kazánt a szénhez.',
  boiler: 'Kellene még egy kazán.',
  pipe: 'A gőzcső nem bír többet: húzz vastagabbat vagy egy másodikat.',
  engine: 'A gép nem bír több gőzt: kellene még egy, vagy egy turbina.',
};

/** "gyár" → "A gyár", "erőmű" → "Az erőmű". */
const the = (name: string) => `${/^[aáeéiíoóöőuúüű]/i.test(name) ? 'Az' : 'A'} ${name.toLowerCase()}`;

/** Everything wrong right now. */
export function findProblems({ map, transport, production, city, town, history }: AlertInput): Problem[] {
  const out: Problem[] = [];
  const { lines, noRoute, stalled } = transport.getSnapshot();
  const stations = map.stations ?? [];
  const byId = new Map(stations.map((s) => [s.id, s]));
  const served = new Set(lines.filter((l) => l.vehicles > 0).flatMap((l) => l.stops));

  // The industries with stops, and the refineries.
  const industries = new Map<string, Station[]>();
  for (const s of stations) {
    const key = `${s.anchor[0]},${s.anchor[1]}`;
    industries.set(key, [...(industries.get(key) ?? []), s]);
  }
  for (const [key, stops] of industries) {
    const [ax, az] = stops[0].anchor;
    if (isRefinery(stops[0])) {
      const plant = production.refine(stops[0].id), r = plant.report();
      const at = stopCenter(stops[0]), inside = 'Kijelölés → finomító → Belépés a finomítóba';
      const tell = (k: string, text: string, hint: string, tone: Problem['tone'], after: number) => out.push({ key: `${k} ${key}`, icon: '🏭', text, hint, at, anchor: stops[0].anchor, tone, after });
      if (r.step < REFINERY_STEPS) tell('refine', plant.empty ? 'A finomító üres: nem készít benzint' : 'A finomító nem készít benzint: nincs összekötve', `${inside}: ${r.why ? r.why.toLowerCase() : 'kemence → torony → tartály, csövekkel összekötve'}.`, 'bad', 3);
      else if (r.state === 'full') tell('full', 'A finomító leállt: nem fér több benzin', 'Vidd a benzint a városba (több kamion / vonat).', 'bad', 15);
      else if (r.state === 'nooil' && served.has(stops[0].id)) tell('input', 'A finomító áll: nincs olaj', 'Hozz bele olajat az olajdepóból (több jármű).', 'bad', 60);
      else if (r.over && r.waste > 0.25) tell('flare', `Megtelt a ${STUFF_NAME[r.over]} tartálya: az olaj ${Math.round(r.waste * 100)}%-a elég a fáklyán`, `${inside}: magasabb torony, keverő vagy krakkoló segít.`, 'warn', 30);
      continue;
    }
    const type = map.cells[ax][az];
    const p = FIXED_PRODUCTION[type];
    if (!p) continue;
    const base = { icon: INDUSTRY_ICON[type] ?? '🏭', at: [ax + 2.5, az + 2.5] as const, anchor: [ax, az] as const };
    const name = the(INDUSTRY_NAME[type] ?? 'épület');
    if (type === CellType.Factory) {
      const r = production.floor([ax, az]).report(0);
      if (r.step < LINE_STEPS) {
        out.push({
          ...base,
          key: `line ${key}`,
          text: r.state === 'empty' ? 'A gyár üres: még nem termel' : 'A gyár nem termel: nincs kész a gyártósor',
          hint: `Kijelölés → gyár → Belépés a gyárba: ${r.why && r.state === 'broken' ? r.why.toLowerCase() : 'fűrész → összeszerelő → csomagoló → rakodó, szalaggal összekötve'}.`,
          tone: 'bad',
          after: 3,
        });
        continue;
      }
    }
    if (type === CellType.PowerPlant) {
      const plant = production.plant([ax, az]), r = plant.report();
      const tell = (k: string, text: string, hint: string, tone: Problem['tone'], after: number) => out.push({ ...base, key: `plant ${k} ${key}`, text, hint, tone, after });
      const inside = 'Kijelölés → erőmű → Belépés az erőműbe';
      const month = new Date(production.date()).getUTCMonth();
      const reserve = r.tank === null ? 0 : (r.tank * plant.holds()) / 90;
      if (r.step < PLANT_STEPS) {
        tell('setup', plant.empty ? 'Az erőmű üres: nem ad áramot' : 'Az erőmű nem ad áramot: nincs kész a kör', `${inside}: ${r.why ? r.why.toLowerCase() : 'kazán → gőzgép → generátor, csövekkel összekötve, és egy fűtő'}.`, 'bad', 3);
        continue;
      }
      if (r.state === 'short') tell('short', `Kevés az áram: ${Math.round((r.mw / Math.max(1, r.need)) * 100)}%-át adja annak, amit a város kér`, r.slow ? PLANT_CURE[r.slow] : inside, 'bad', 6);
      else if (r.outgrown !== null && r.outgrown < 2.5) tell('soon', `Kb. ${Math.max(1, Math.round(r.outgrown))} hónap múlva kevés lesz az áram`, r.slow ? PLANT_CURE[r.slow] : 'Bővítsd az erőművet, amíg van idő.', 'warn', 5);
      else if (month >= 8 && month <= 10 && r.winterNeed > r.cap + reserve)
        tell('winter', r.tank === null ? 'Jön a tél: az erőmű nem fogja bírni' : `Jön a tél, a tartalék csak ${Math.round(r.tank * 100)}%`, `Télen a város ${Math.round((WINTER - 1) * 100)}%-kal több áramot kér. Bővíts, vagy tölts tele egy gőztartályt (Teljes fűtés).`, 'warn', 5);
    }
    const takes = ACCEPTS[type] ?? [];
    if (takes.length) {
      const brought = stops.some((s) => stopTakesIn(s) && served.has(s.id));
      const stock = stops.reduce((a, s) => a + takes.reduce((b, i) => b + (production.inboundStock(s.id)[i] ?? 0), 0), 0);
      if (brought && stock < (p.turns ? PLANKS_PER_LOAD : 1))
        out.push({
          ...base,
          key: `input ${key}`,
          text: p.burns ? `${name} áll: nincs szén` : `${name} áll: nincs ${ITEMS[takes[0]].label.toLowerCase()}`,
          hint: p.burns ? 'Kevés szén érkezik: több jármű kell a bányától, vagy egy második bánya.' : 'Kevés alapanyag érkezik: több jármű vagy még egy fatelep kell.',
          tone: 'bad',
          after: 60,
        });
    }
    const makes = p.makes ?? p.turns?.to;
    if (!makes) continue;
    if (type === CellType.Mine) {
      const mine = production.mine(map, [ax, az]), r = mine.report();
      const tell = (k: string, text: string, hint: string, tone: Problem['tone'], after: number) => out.push({ ...base, key: `mine ${k} ${key}`, text, hint, tone, after });
      const inside = 'Kijelölés → bánya → Belépés a bányába';
      if (r.state === 'setup') tell('setup', 'A bánya még nem termel', `${inside}: járat a szénig, bányász, csille, kas.`, 'bad', 3);
      else if (r.state === 'alarm') tell('alarm', 'Víz tört be a bányába: áll a munka', mine.pumps ? 'Szivattyúzzák. Több szivattyúval gyorsabb.' : 'Vegyél szivattyút a bányában.', 'bad', 0);
      else if (r.state === 'flood') tell('flood', 'Emelkedik a víz a bányában', `${r.pumpsNeeded} szivattyú kell, most ${mine.pumps} van.`, 'bad', 2);
      else if (r.digging < 1 && r.coming) continue;
      else if (r.digging < 1) tell('empty', 'A bányában elfogyott a fejthető szén', r.left > 1 ? `${inside}: áss járatot egy másik telephez. A megvett gépek ingyen lerakhatók.` : `${inside}: vedd meg a következő területet.`, 'bad', 2);
      else if (r.months !== null && r.months < VERY_SOON && !r.coming) tell('soon2', `A bánya szene kb. ${Math.max(1, Math.round(r.months))} hónap múlva elfogy`, 'Kezdd el kiásni a következő telepet.', 'bad', 1);
      else if (r.months !== null && r.months < SOON && !r.coming) tell('soon6', `A bánya szene kb. ${Math.round(r.months)} hónapra elég`, 'Nézz új telep után, vagy vedd meg a következő területet.', 'warn', 1);
    }
    if (type === CellType.LumberMill) {
      const r = production.mill(map, [ax, az]).report();
      const tell = (k: string, text: string, hint: string, tone: Problem['tone'], after: number) => out.push({ ...base, key: `mill ${k} ${key}`, text, hint, tone, after });
      const inside = 'Kijelölés → fatelep → Belépés a fatelepre';
      if (r.step < 3) tell('setup', 'A fatelep még nem termel', `${inside}: favágó, ló, fűrészsor, ültető.`, 'bad', 3);
      else if (r.step < 4) tell('plant', 'A fatelepen senki nem ültet új fát', `${inside}: vegyél fel ültetőt, különben elfogy az erdő.`, 'warn', 10);
      else if (r.fallen) tell('storm', `Vihar a fatelepen: ${r.fallen} kidőlt fa hever az erdőben`, 'A favágók összeszedik. Több favágóval nem korhadnak el.', 'warn', 5);
      else if (r.state === 'dry') tell('dry', 'A fatelepen nincs vágható fa', r.next !== null ? `A következő kb. ${Math.max(1, Math.round(r.next))} hónap múlva érik be. Vegyél még egy parcellát.` : 'Vegyél még egy parcellát, vagy állíts be korábbi vágást.', 'bad', 5);
      else if (r.short !== null && r.short < WOOD_SOON) tell('short', `A fatelep többet vág, mint amennyi nő: kb. ${Math.max(1, Math.round(r.short))} hónap múlva elfogy az érett fa`, 'Vegyél új parcellát, vagy több ültetőt.', 'warn', 8);
    }
    const outs = stops.filter(stopGivesOut);
    const st = production.industry([ax, az]);
    if (outs.length && outs.every((s) => production.stationTotal(s.id) >= STATION_CAPACITY - 0.5)) {
      if (!outs.some((s) => served.has(s.id)))
        out.push({ ...base, key: `full ${key}`, text: `${name} leállt: senki nem viszi el, amit termel`, hint: `Indíts járatot, ami elviszi: ${ITEMS[makes].icon} ${ITEMS[makes].label}.`, tone: 'bad', after: 45 });
      else if (st.served !== null && st.served < NEGLECTED)
        out.push({ ...base, key: `weak ${key}`, text: `${name} sokat áll: csak a ${Math.round(st.served * 100)}%-át viszed el annak, amit adni tudna`, hint: 'Adj több járművet a járathoz, ami innen szállít, vagy küldj haza pár embert.', tone: 'warn', after: 20 });
    }
  }

  for (const l of lines) {
    const base = { line: l.id, icon: l.kind === 'rail' ? '🚆' : '🚚' };
    const first = l.stops.map((id) => byId.get(id)).find((s) => !!s);
    const at = first && stopCenter(first);
    if (l.vehicles <= 0) continue;
    if (noRoute.includes(l.id))
      out.push({
        ...base,
        key: `route ${l.id}`,
        text: l.stops.some((id) => !byId.has(id)) ? `${l.name}: elbontott megálló van benne` : `${l.name}: nincs ${l.kind === 'rail' ? 'sín' : 'út'} a megállók között`,
        hint: l.kind === 'rail' ? 'Kösd össze a vágányokat; a végállomáson hurok kell.' : 'A rakodó és a raktár behajtójához ÉS kihajtójához is kell út.',
        at,
        tone: 'bad',
        after: 8,
      });
    if (stalled.includes(l.id))
      out.push({ ...base, key: `stall ${l.id}`, text: `${l.name}: a vonatok egymásra várnak`, hint: 'Építs kitérőt, második vágányt vagy jelzőket.', at, tone: 'bad', after: 15 });
    for (const m of transport.fullMarks(l.id)) {
      const s = byId.get(m.stop);
      if (s)
        out.push({
          ...base,
          key: `room ${m.stop} ${m.item}`,
          text: `Nincs hely: ${ITEMS[m.item].label.toLowerCase()} — ${stopLabel(map, s)}`,
          hint: 'Többet hoznak ide, mint amennyi elfogy vagy amennyit elvisznek innen.',
          at: stopCenter(s),
          tone: 'warn',
          after: 20,
        });
    }
    // (Its first month doesn't count: the first load takes a while.)
    const [older, ...months] = history.slice(-LOSING_MONTHS - 1).map((h) => h.lines[l.id]);
    if (older && months.length === LOSING_MONTHS && months.every((m) => m && m.cost > 0 && m.income < m.cost)) {
      const loss = months.reduce((a, m) => a + m.cost - m.income, 0) / LOSING_MONTHS;
      out.push({ ...base, key: `loss ${l.id}`, text: `${l.name}: ${LOSING_MONTHS} hónapja veszteséges (havi\u00a0−\u2060$${Math.round(loss).toLocaleString('hu-HU')})`, hint: 'Kevesebb jármű, vagy olyan áru kell, amiből több van.', at, tone: 'warn', after: 0 });
    }
  }

  if (city.ready || (city.level && city.holiday === null && city.powerSat !== null && city.powerSat < POWER_MIN)) {
    const b = cityBounds(map), up = CITY_LEVELS[city.level + 1];
    const at = b ? ([(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2] as const) : undefined;
    if (city.ready) out.push({ key: `city ready ${city.level}`, icon: '🎉', text: city.level ? `A város továbbfejleszthető: ${up.name}` : 'Minden megvan: megalapíthatod a várost', hint: 'A gomb a város kártyáján van.', at, tone: 'warn', after: 0 });
    else out.push({ key: 'city power', icon: '⚡', text: 'Kevés az áram a városban', hint: 'Nézz be az erőműbe: elég-e a szén, a kazán, a gép?', at, tone: 'bad', after: 10 });
  }

  if (town?.founded && city.holiday === null) {
    const b = cityBounds(map), r = town.report();
    const at = b ? ([(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2] as const) : undefined, say = (key: string, text: string, hint: string, tone: Problem['tone'], after: number) => out.push({ key: `town ${key}`, icon: '🏙️', text, hint, at, tone, after });
    if (r.state === 'cut') say('cut', `A városban ${r.cut} ház nincs bekötve`, 'Kijelölés → város → Belépés: húzz hozzájuk utat.', 'bad', 5);
    else if (r.state === 'jam') say('jam', 'Bedugultak a város utcái', 'Bent egy második út, híd, lámpa vagy körforgalom segít.', 'bad', 5);
    else if (r.hot && r.hot.heat > 0.4) say('hot', `A városban túl sokan várnak: ${KINDS[r.hot.kind].label.toLowerCase()}`, 'Nézz be: ha megtelik a piros kör, egy időre bezár.', 'warn', 3);
    else if (r.cut + r.cutPlaces > 1) say('loose', `A városban ${r.cut + r.cutPlaces} új épület vár útra`, 'Kijelölés → város → Belépés.', 'warn', 15);
  }

  if (town?.founded) {
    const T = town.transit, b = cityBounds(map), at = b ? ([(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2] as const) : undefined;
    const cut = T.lines.find((l) => l.broken), full = T.lines.find((l) => l.cars < T.maxCars(l) && l.stops.some((c) => T.waitingAt(l.kind, c) >= CROWD));
    if (cut) out.push({ key: 'town line cut', icon: '🚌', text: `Nem jár a városi ${cut.no}. buszvonal`, hint: 'Megszakadt az út a megállói közt: kösd össze újra, vagy szüntesd meg.', at, tone: 'bad', after: 2 });
    else if (full) out.push({ key: 'town line full', icon: RIDES[full.kind].icon, text: `Tömeg vár a megállóban: ${full.no}. ${RIDES[full.kind].label.toLowerCase()}vonal`, hint: 'Belépés a városba → Vonalak: tegyél rá még egy járművet.', at, tone: 'warn', after: 6 });
  }

  const jam = transport.hotspots()[0];
  if (jam && jam.secs >= JAM)
    out.push({ key: 'jam', icon: '🚦', text: 'Dugó van az utakon', hint: 'Járatok → Forgalom: a piros utakon állnak a járművek. Másik út, jobb kereszteződés vagy kevesebb kamion segít.', at: [jam.x, jam.z], tone: 'warn', after: 10 });
  return out;
}

export interface Alert extends Problem {
  /** The day it began / was last seen (game days). */
  since: number;
  seen: number;
}

export interface Toast {
  id: number;
  icon: string;
  text: string;
  tone: 'bad' | 'warn' | 'good';
  at?: readonly [number, number];
}

export interface AlertSnapshot {
  /** Reported problems, the bad ones first. */
  alerts: readonly Alert[];
  toasts: readonly Toast[];
}

/** A solved problem's report goes away after this many days. */
export const CLEAR_DAYS = 4;
/** The same problem pops up again only after this many days. */
const QUIET_DAYS = 120;
/** At most this many toasts at once. */
const MAX_TOASTS = 3;

export class AlertCenter {
  private known = new Map<string, Alert>();
  private muted = new Set<string>();
  private told = new Map<string, number>();
  private toasts: Toast[] = [];
  private nextToast = 1;
  private snap: AlertSnapshot = { alerts: [], toasts: [] };
  private listeners = new Set<() => void>();

  getSnapshot = (): AlertSnapshot => this.snap;
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  /** Today's problems. */
  update(day: number, found: readonly Problem[]): void {
    for (const p of found) {
      const k = this.known.get(p.key);
      this.known.set(p.key, { ...p, since: k?.since ?? day, seen: day });
    }
    for (const [key, a] of this.known)
      if (day - a.seen > CLEAR_DAYS) {
        this.known.delete(key);
        this.muted.delete(key);
      }
    for (const a of this.known.values()) {
      if (a.seen !== day || day - a.since < a.after || this.muted.has(a.key)) continue;
      const told = this.told.get(a.key);
      if (told === undefined || day - told > QUIET_DAYS) this.toast({ icon: a.icon, text: a.text, tone: a.tone, at: a.at });
      this.told.set(a.key, day);
    }
    this.publish();
  }

  toast(t: Omit<Toast, 'id'>): void {
    this.toasts = [...this.toasts, { ...t, id: this.nextToast++ }].slice(-MAX_TOASTS);
    this.publish();
  }

  dropToast(id: number): void {
    if (!this.toasts.some((t) => t.id === id)) return;
    this.toasts = this.toasts.filter((t) => t.id !== id);
    this.publish();
  }

  /** Not to be told of this one until it is solved (and comes up again). */
  mute(key: string): void {
    this.muted.add(key);
    this.publish();
  }

  /** Another game. */
  reset(): void {
    this.known.clear();
    this.muted.clear();
    this.told.clear();
    this.toasts = [];
    this.publish();
  }

  private publish(): void {
    const alerts = [...this.known.values()]
      .filter((a) => a.seen - a.since >= a.after && !this.muted.has(a.key))
      .sort((a, b) => (a.tone === b.tone ? a.since - b.since : a.tone === 'bad' ? -1 : 1));
    const was = this.snap;
    // (Same reports, same toasts: no re-render every day.)
    if (was.toasts === this.toasts && was.alerts.length === alerts.length && was.alerts.every((a, i) => a.key === alerts[i].key && a.text === alerts[i].text)) return;
    this.snap = { alerts, toasts: this.toasts };
    for (const l of this.listeners) l();
  }
}

/** The game's one alert center. */
export const alertCenter = new AlertCenter();

export function useAlerts(): AlertSnapshot {
  return useSyncExternalStore(alertCenter.subscribe, alertCenter.getSnapshot);
}
