/**
 * townTrips — how long people in the city take to a place, by car and with the
 * lines, and why (for the player to read; nothing here changes the game).
 *
 * The times are the very ones people decide by (transit.ts `offer`): what they
 * expect. How they really came is counted at the place (`byCar`, `byLine`).
 * Only reasons are given, never what to do about them.
 */

import { KINDS, VAN_LOAD, cellX, cellZ, type Home, type Place, type TownReport, type TownSim } from './town';
import { TOO_LONG } from './townTraffic';
import { PARKING, TOO_NEAR, WALK, WALK_FAR, type Leg } from './transit';

/** Why nobody can ride from a home to a place. */
export type NoRide = 'none' | 'near' | 'place' | 'home' | 'apart' | 'broken';
export interface Trip {
  place: Place;
  /** Homes of its colour (a mixed town: those most of them come from); those with a road there; those who could ride there. */
  homes: number;
  roads: number;
  rides: number;
  /** Of those who could ride: how many are there sooner than by car. */
  sooner: number;
  /** Seconds, on average over the homes (over those who could ride, if there are any). */
  car: { all: number; go: number; jam: number; park: number } | null;
  line: { all: number; walk: number; wait: number; ride: number } | null;
  /** Why it is so where nobody can ride. */
  noRide: NoRide | null;
  /** Of those who came lately, the share by car; null: too few to tell. */
  byCar: number | null;
  /** The worst first, at most three. */
  why: string[];
}
export interface Trips {
  /** The slowest by car first. */
  rows: Trip[];
  /** Of all who came lately, the share by car; null: too few to tell. */
  byCar: number | null;
}

/** So many must have come before their share is told. */
const TELL = 3, MOST = 3;
const far = (a: number, b: number) => Math.hypot(cellX(a) - cellX(b), cellZ(a) - cellZ(b));
const share = (car: number, line: number) => (car + line < TELL ? null : car / (car + line));
/** From it: "a piactól", "a mozitól", "az üzemtől". */
const FROM: Readonly<Record<Place['kind'], string>> = { market: 'a piactól', office: 'az irodaháztól', works: 'az üzemtől', school: 'az iskolától', cinema: 'a mozitól' };

export function noRide(town: TownSim, h: Home, p: Place): NoRide {
  const lines = town.transit.lines, near = (c: number, of: boolean) => lines.some((l) => l.broken === of && l.stops.some((s) => far(s, c) <= WALK_FAR));
  if (!lines.length) return 'none';
  if (far(h.at, p.at) <= TOO_NEAR) return 'near';
  const home = near(h.at, false), place = near(p.at, false);
  if ((!home && near(h.at, true)) || (!place && near(p.at, true))) return 'broken';
  return !place ? 'place' : !home ? 'home' : 'apart';
}

/** Walking, waiting and riding on a way with the lines. */
function parts(town: TownSim, h: Home, p: Place, way: { time: number; legs: Leg[] }) {
  const T = town.transit, { legs } = way;
  let walk = (far(h.at, legs[0].a) + far(legs[legs.length - 1].b, p.at)) / WALK, wait = 0;
  legs.forEach((g, i) => {
    const l = T.lines.find((q) => q.id === g.line);
    if (l) wait += T.waitAt(l, g.a);
    if (i) walk += far(legs[i - 1].b, g.a) / WALK;
  });
  // (The way is some days old, the waiting is of now.)
  wait = Math.min(wait, Math.max(0, way.time - walk));
  return { all: way.time, walk, wait, ride: Math.max(0, way.time - walk - wait) };
}

export function tripTo(town: TownSim, p: Place): Trip {
  const T = town.transit, homes = town.visitors(p);
  const all = homes.map((h) => {
    const way = T.route(h, p);
    return { h, drive: T.drive(h, p), line: way && parts(town, h, p, way), legs: way?.legs ?? [] };
  });
  const ride = all.filter((a) => a.line), road = all.filter((a) => a.drive);
  // (Both of the same homes, or they couldn't be compared.)
  const both = ride.filter((a) => a.drive), by = both.length ? both : road;
  const mean = <A>(of: readonly A[], f: (a: A) => number) => of.reduce((s, a) => s + f(a), 0) / of.length;
  const go = by.length ? mean(by, (a) => a.drive!.go) : 0, jam = by.length ? mean(by, (a) => a.drive!.jam) : 0;
  const car = by.length ? { all: go + jam + PARKING, go, jam, park: PARKING } : null;
  const line = ride.length ? { all: mean(ride, (a) => a.line!.all), walk: mean(ride, (a) => a.line!.walk), wait: mean(ride, (a) => a.line!.wait), ride: mean(ride, (a) => a.line!.ride) } : null;
  const count: Record<NoRide, number> = { none: 0, near: 0, place: 0, home: 0, apart: 0, broken: 0 };
  for (const a of all) if (!a.line) count[noRide(town, a.h, p)]++;
  const most = (Object.keys(count) as NoRide[]).reduce((a, b) => (count[b] > count[a] ? b : a), 'none');
  const sooner = ride.filter((a) => !a.drive || a.line!.all < a.drive.go + a.drive.jam + PARKING).length;
  const trip: Trip = { place: p, homes: homes.length, roads: road.length, rides: ride.length, sooner, car, line, noRide: line || !homes.length ? null : most, byCar: share(p.byCar ?? 0, p.byLine ?? 0), why: [] };
  trip.why = reasons(town, trip, count, all).slice(0, MOST);
  return trip;
}

function reasons(town: TownSim, t: Trip, count: Record<NoRide, number>, all: ReadonlyArray<{ h: Home; drive: { go: number; jam: number } | null; legs: Leg[] }>): string[] {
  const { place: p, car, line } = t, out: string[] = [], T = town.transit, roof = town.mixed ? 'ház' : `${KINDS[p.kind].roof.toLowerCase()} ház`;
  if (!t.homes) return [`Még nincs ${roof} a városban, ahonnan ide járnának.`];
  if (p.shut !== null) out.push('Bezárt, mert túl sokan vártak hiába. Magától kinyit.');
  if (t.roads < t.homes) out.push(t.roads ? `${t.homes} ${roof}ból ${t.homes - t.roads} nincs úttal bekötve ide.` : `Egyetlen ${roof}ból sem vezet ide út.`);
  if (p.kind === 'market' && p.stock < 1) out.push(emptyShelf(town, p));
  // Nobody sets out.
  if (p.shut === null && p.pins > p.coming + p.riding && t.roads) {
    const free = all.filter((a) => a.drive && a.h.cars > 0);
    if (!free.length) out.push(`Mind a ${t.homes} ${roof} autói úton vannak: többen várnak, mint ahány autó van.`);
    else if (free.every((a) => town.traffic.cells(a.h.at, p.at)!.some((c) => town.traffic.jamAt(c) > TOO_LONG))) out.push('Akkora a sor, hogy autóval most el sem indulnak.');
  }
  if (car && car.jam >= car.all * 0.25) out.push(car.jam > car.all / 2 ? 'Az autóút több mint fele állás a dugóban.' : `Az autóútból ${Math.round(car.jam)} mp állás a dugóban.`);
  // The lines.
  if (line) {
    const legs = all.flatMap((a) => a.legs), full = legs.some((g) => {
      const l = T.lines.find((q) => q.id === g.line);
      return l && T.waitAt(l, g.a) > T.headway(l) * 0.75;
    });
    if (full) out.push('Van megálló, ahol nem férnek fel mind az első járműre.');
    else if (line.wait > line.ride) out.push('A várakozás hosszabb, mint maga az utazás.');
    else if (line.walk > line.ride) out.push('A séta hosszabb, mint maga az utazás.');
    const jam = legs.some((g) => {
      const l = T.lines.find((q) => q.id === g.line);
      return l?.kind === 'bus' && T.slowed(l) > 1.6;
    });
    if (jam) out.push('A busz is a dugóban áll.');
  }
  const { near, place, home, apart, broken } = count, only = all.length;
  if (place) out.push(`${FROM[p.kind][0].toUpperCase()}${FROM[p.kind].slice(1)} ${WALK_FAR} mezőn belül nincs megálló, ahol jár vonal.`);
  else if (broken) out.push('Megszakadt egy vonal, amivel jöhetnének.');
  else if (home) out.push(`${only} ${roof}ból ${home} messze van a megállóktól (${WALK_FAR} mezőnél messzebb): onnan csak autóval jönnek.`);
  else if (apart) out.push(`${only} ${roof}ból ${apart} mellett van megálló, de onnan nem visz ide vonal.`);
  if (near) out.push(near === only ? `Minden ${roof} túl közel van a buszozáshoz (${TOO_NEAR} mezőn belül): mindig autóval jönnek.` : `${only} ${roof}ból ${near} túl közel van a buszozáshoz (${TOO_NEAR} mezőn belül): onnan mindig autóval jönnek.`);
  return out;
}

/** The true reason of an empty shelf. */
export function emptyShelf(town: TownSim, p: Place): string {
  const vans = town.traffic.cars.filter((c) => c.gate && c.to === p);
  if (!town.gates.some((g) => town.traffic.field(p.at).dist[g.at] < Infinity)) return 'Üres a polc: a kaputól nem vezet ide út a furgonoknak.';
  if (vans.some((c) => c.stood > 5)) return 'Üres a polc: a furgon a dugóban áll.';
  if (vans.length) return 'Üres a polc: a furgon már úton van.';
  if (town.goods < VAN_LOAD) return `Üres a polc: kevés az áru a kapuknál (${Math.floor(town.goods)}, egy furgon ${VAN_LOAD}-cal indul).`;
  return town.gates.some((g) => g.vans > 0) ? 'Üres a polc: a furgon mindjárt indul.' : 'Üres a polc: minden furgon máshol jár.';
}

export function tripsOf(town: TownSim): Trips {
  const rows = town.places.map((p) => tripTo(town, p)).sort((a, b) => (b.car?.all ?? 999) - (a.car?.all ?? 999) || a.place.id - b.place.id);
  const sum = (f: (p: Place) => number | undefined) => town.places.reduce((a, p) => a + (f(p) ?? 0), 0);
  return { rows, byCar: share(sum((p) => p.byCar), sum((p) => p.byLine)) };
}

/** The one thing that matters most in the city now, in a line; at which place, if at one. */
export function worstOf(town: TownSim, r: TownReport, t: Trips): { text: string; place: Place | null; bad: boolean } {
  const say = (text: string, place: Place | null = null, bad = true) => ({ text, place, bad }), about = (p: Place) => t.rows.find((q) => q.place === p)?.why.find((w) => !w.startsWith('Bezárt')) ?? '';
  const name = (p: Place) => `${KINDS[p.kind].icon} ${KINDS[p.kind].label}`;
  if (r.state === 'cut') return say(`❗ ${r.cut} ház nincs bekötve: amíg ilyen sok van, a város nem fejleszthető.`);
  if (r.noVans) return say('🚐 A furgonok nem érnek el egyetlen piachoz sem.');
  if (r.hot) return say(`${name(r.hot)}: túl sokan várnak, mindjárt bezár. ${about(r.hot)}`, r.hot);
  const shut = town.places.find((p) => p.shut !== null);
  if (shut) return say(`${name(shut)} zárva. ${about(shut)}`, shut);
  const slow = t.rows.find((q) => q.car && q.car.jam > q.car.all / 2);
  if (r.state === 'jam' || (r.flow < 0.8 && slow)) return say(slow?.car ? `${name(slow.place)}: ${Math.round(slow.car.all)} mp az út autóval, ebből ${Math.round(slow.car.jam)} dugó.` : 'Sokan nem érnek oda, ahova mennének.', slow?.place ?? null);
  if (r.cut) return say(`❗ ${r.cut} ház nincs bekötve: akik ott laknak, nem érnek oda sehova.`, null, false);
  if (r.cutPlaces) return say(`❗ ${r.cutPlaces} hely nincs bekötve: oda senki nem jut el.`, null, false);
  const bare = town.places.find((p) => p.kind === 'market' && p.stock < 1);
  if (bare) return say(`${name(bare)}: ${emptyShelf(town, bare)}`, bare, false);
  if (slow?.car) return say(`${name(slow.place)}: ${Math.round(slow.car.all)} mp az út autóval, ebből ${Math.round(slow.car.jam)} dugó.`, slow.place, false);
  if (town.mixed && r.flow < 0.8) {
    const all = town.wishes.length, out = town.wishes.filter((w) => w.home.cars <= 0).length;
    return say(out > all / 2 ? `🏠 ${out} társaság arra vár, hogy hazaérjen az autójuk.` : 'Sokan nem érnek oda, ahova mennének.', null, false);
  }
  return { text: '✅ Most nincs nagyobb gond.', place: null, bad: false };
}

