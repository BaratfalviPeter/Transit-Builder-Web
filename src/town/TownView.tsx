/**
 * TownView — the inside of the city over the whole screen (TownStage in its
 * own Canvas; the map's Canvas rests meanwhile): homes and places turn up by
 * themselves, the player draws the roads between them. How it works: sim/town.ts.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CITY_LEVELS, CellType, cityWindow, useCity, useCityWindow, useCitySnapshot, useGame, useGameSnapshot, useInteriorSnapshot, useCityTrial, useInteriorStore, useSave, useTerrainStore, type GameSpeed } from '../sim';
import { PARTY, RIDES, RIDE_KINDS, type Line, type Plan, type Ride } from '../sim/transit';
import { AVENUE_FROM, DISTRICTS, GOODS, RAZE_FINE, GOOD_KINDS, KINDS, PEOPLE_PER_HOME, TH, TW, cell, inTown, patience, type Good, type Place, type TownReport, type TownSim, type WaysOver } from '../sim/town';
import { play } from '../audio/engine';
import { CAMERA_KEYS } from '../factory/hallView';
import { clamp, ease, mix } from '../factory/FactoryStage';
import { GameClock } from '../render/GameCanvas';
import { FrameLimiter, useQuality } from '../render/quality';
import { CityProgress, levelName } from '../ui/CityCard';
import { Pin, placePins, type Pins } from '../ui/Pin';
import { TownStage, middle, type Mark } from './TownStage';
import type { Draft } from './TransitStage';
import { wx, wz } from './ground';
import { placeTop } from './models';
import { LinesCard, RideOpened, RidePin, StopPin } from './Lines';
import { LinePen, StopPen } from './linePen';
import { AvenuePen, Pen } from './pen';
import { districtMiddle } from './districts';
import type { Flow } from './flows';
import { WHO, WHO_KINDS } from '../sim/townPeople';
import { TownGuide, TripsCard, useTrips } from './Trips';
import { worstOf, type Trips } from '../sim/townTrips';
import { useTownSound } from './useTownSound';
import '../factory/factory.css';
import '../mine/mine.css';
import './town.css';
import './trips.css';

type Tool = Ride | 'road' | 'avenue' | 'lane' | 'light' | 'round' | 'fly' | 'erase' | 'raze' | null;
const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.round(Math.abs(n)).toLocaleString('hu-HU')}`;
const OPENING = 1.6;
const NEAR = 9;

export function TownView() {
  const { open } = useInteriorSnapshot();
  const map = useTerrainStore().getMap();
  const city = useCity();
  const trial = useCityTrial();
  useCitySnapshot();
  return open && map.cells[open[0]][open[1]] === CellType.CityCenter ? <Inside key={`${open.join()} ${city.town.founded} ${trial}`} town={city.town} /> : null;
}

// ---------------------------------------------------------------- 3D

interface Look {
  x: number;
  z: number;
  far: number;
  az: number;
  el: number;
}
type PointerKind = 'down' | 'move' | 'up' | 'leave';
/** A point on the ground in cells, or null (off the land). */
type OnPointer = (kind: PointerKind, p: { x: number; z: number } | null) => void;

function Scene({ stage, look, pins, keys, draws, onPointer }: { stage: TownStage; look: Look; pins: Pins; keys: Set<string>; draws: { now: boolean }; onPointer: OnPointer }) {
  const { camera, size, gl, scene } = useThree();
  const q = useQuality();
  const now = useRef<Look | null>(null);
  useEffect(() => () => stage.dispose(), [stage]);
  const eco = q.preset === 'eco', shade = useRef(0), sky = useRef('0.00');
  useEffect(() => {
    gl.toneMappingExposure = 0.95;
    gl.shadowMap.autoUpdate = !eco;
  }, [gl, eco]);
  /** From this far the whole land is seen. */
  const wide = useMemo(() => clamp((TW + 6) / (0.4617 * (size.width / Math.max(1, size.height))), 62, 130), [size.width, size.height]);

  useFrame((_, dt) => {
    const step = Math.min(dt, 0.1);
    if (keys.size) {
      const f = (keys.has('up') ? 1 : 0) - (keys.has('down') ? 1 : 0), r = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0), v = step * look.far * 0.55;
      look.x += (r * Math.cos(look.az) - f * Math.sin(look.az)) * v;
      look.z += (-r * Math.sin(look.az) - f * Math.cos(look.az)) * v;
    }
    look.far = clamp(look.far, NEAR, wide);
    look.x = clamp(look.x, -TW / 2 + 2, TW / 2 - 2);
    look.z = clamp(look.z, -TH / 2 + 1, TH / 2 - 1);
    look.el = clamp(look.el, 0.42, 1.5);
    const n = (now.current ??= { ...look }), k = 1 - Math.exp(-step * 12);
    for (const key of ['x', 'z', 'far', 'az', 'el'] as const) n[key] = mix(n[key], look[key], k);
    const e = 1 - ease(clamp((stage.time - 0.2) / OPENING)), far = n.far * (1 + e * 0.5), az = n.az + e * 0.35, el = n.el - e * 0.12;
    camera.position.set(n.x + Math.sin(az) * Math.cos(el) * far, Math.sin(el) * far, n.z + Math.cos(az) * Math.cos(el) * far);
    camera.lookAt(n.x, 0, n.z);
    camera.updateMatrixWorld();
    stage.frame(dt);
    // (The evening of a holiday: the sky behind the picture.)
    const eve = stage.show.eve.toFixed(2);
    if (eve !== sky.current) gl.domElement.closest<HTMLElement>('.twn')?.style.setProperty('--eve', (sky.current = eve));
    // The picture, then the lines (or what is below the ground) over it.
    const over = stage.transit;
    gl.autoClear = true;
    gl.render(scene, camera);
    if (over.shown) {
      gl.autoClear = false;
      gl.render(over.dim, camera);
      gl.clearDepth();
      gl.render(over.over, camera);
      gl.autoClear = true;
    }
    if ((shade.current -= dt) <= 0) {
      shade.current = 0.2;
      if (eco) gl.shadowMap.needsUpdate = true;
    }
    placePins(pins, camera, size, e < 0.02);
  }, 1);

  useEffect(() => {
    const el = gl.domElement, ray = new THREE.Raycaster();
    const at = (e: MouseEvent) => {
      const r = el.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
      return stage.hit(ray.ray);
    };
    let drag: { x: number; y: number; how: 'draw' | 'pan' | 'turn' } | null = null;
    const move = (e: PointerEvent) => {
      if (!drag || drag.how === 'draw') return onPointer('move', at(e));
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y, per = (look.far * 0.4617) / el.clientHeight;
      drag = { ...drag, x: e.clientX, y: e.clientY };
      if (drag.how === 'turn') {
        look.az -= dx * 0.005;
        look.el += dy * 0.004;
      } else {
        const fy = dy / Math.sin(look.el);
        look.x -= (dx * Math.cos(look.az) + fy * Math.sin(look.az)) * per;
        look.z -= (-dx * Math.sin(look.az) + fy * Math.cos(look.az)) * per;
      }
    };
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, how: e.button === 2 ? 'turn' : draws.now && e.button === 0 ? 'draw' : 'pan' };
      if (drag.how === 'draw') onPointer('down', at(e));
    };
    const up = (e: PointerEvent) => {
      if (drag?.how === 'draw') onPointer('up', at(e));
      drag = null;
    };
    const leave = () => !drag && onPointer('leave', null);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      // Towards the pointer.
      const p = at(e), was = look.far;
      look.far = clamp(was * Math.exp(clamp(e.deltaY, -80, 80) * 0.0022), NEAR, wide);
      if (p) {
        const m = 1 - look.far / was, x = p.x - (TW - 1) / 2, z = p.z - (TH - 1) / 2;
        look.x += (x - look.x) * m;
        look.z += (z - look.z) * m;
      }
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('wheel', wheel);
    };
  }, [gl, camera, look, wide, stage, draws, onPointer]);

  return <primitive object={stage.root} />;
}

// ---------------------------------------------------------------- the view

const HINT: Record<Exclude<Tool, null>, string> = {
  road: 'Húzd az egeret egyik mezőről a másikra: ott lesz az út · minden ház a színének megfelelő helyre jár · jobb gomb: forgatás',
  avenue: 'Húzd egyenesen: két út lesz, köztük szabad sáv a fáknak vagy a villamosnak · utca csak ott keresztezi, ahol te átvezeted',
  light: 'Kattints egy kereszteződésre: felváltva engedi az irányokat · újra rákattintva leszeded',
  round: 'Kattints egy kereszteződésre: körforgalom lesz belőle · 3×3 szabad mező kell hozzá',
  fly: 'Kattints egy útra, aztán egy másikra: a házak fölött összeköti őket',
  erase: 'Kattints vagy húzd végig, amit elbontanál · a teljes árát visszakapod',
  lane: 'Kattints egy sugárút közepére: ott csak a buszok járnak · újra rákattintva visszakerülnek a fák',
  raze: 'Kattints egy házra: lebontod · büntetést fizetsz, és a lakói elköltöznek, amíg nem épül nekik új ház',
  bus: 'Kattints (vagy húzz) megállóról megállóra · vonal végéről indulva meghosszabbítod · Esc: kész',
  tram: 'Kattints megállóról megállóra: a sín a megállókon egyenesen megy át · vonal végéről meghosszabbítod · Esc: kész',
  metro: 'Kattints megállóról megállóra: az alagút bármi alatt átmegy · vonal végéről meghosszabbítod · Esc: kész',
};
/** (Where homes have no colour.) */
const MIXED_HINT = 'Húzd az egeret egyik mezőről a másikra: ott lesz az út · mindenki mindenhova jár, inkább közelre · jobb gomb: forgatás';
const STOP_HINT: Record<Ride, string> = {
  bus: 'Kattints egy utcára: ide kerül a megálló',
  tram: 'Kattints egy üres mezőre: ide kerül a megálló · Q: elfordítod a sín irányát',
  metro: 'Kattints egy üres mezőre: ide kerül a lejárat',
};

function Inside({ town }: { town: TownSim }) {
  const store = useInteriorStore();
  const game = useGame();
  const snap = useGameSnapshot();
  const city = useCitySnapshot();
  const dev = useCity();
  const save = useSave();
  const q = useQuality();
  useSyncExternalStore(town.subscribe, town.getVersion);
  const eco = q.preset === 'eco';
  const stage = useMemo(() => new TownStage(town, eco), [town, eco]);
  const pen = useMemo(() => new Pen(town), [town]);
  const wide = useMemo(() => new AvenuePen(town), [town]);
  const [pins] = useState<Pins>(() => new Set());
  const [keys] = useState(() => new Set<string>());
  const [look] = useState<Look>(() => ({ x: -5, z: 0.5, far: 42, az: 0.12, el: 0.98 }));
  useTownSound(town, look);
  const { level, holiday, lit } = city, done = city.site?.done ?? 0;
  useEffect(() => stage.show.set({ level, done, holiday, lit }), [stage, level, done, holiday, lit]);
  useEffect(() => {
    stage.show.onBang = () => play('firework', { gain: 0.5, pan: Math.random() - 0.5, gap: 0.12 });
  }, [stage]);

  const founded = town.founded, feast = city.holiday !== null, asked = useCityWindow();
  const [tool, setTool] = useState<Tool>(founded ? 'road' : null);
  const [hover, setHover] = useState(-1);
  /** First end of a fast road. */
  const [from, setFrom] = useState(-1);
  const ride = tool && tool in RIDES ? (tool as Ride) : null;
  /** First the stops are put down, then the lines drawn over them. */
  const [stops, setStops] = useState(true);
  const linePen = useMemo(() => (ride && !stops ? new LinePen(town, ride) : null), [town, ride, stops]);
  const stopPen = useMemo(() => (ride && stops ? new StopPen(town, ride) : null), [town, ride, stops]);
  const [why, setWhy] = useState<{ text: string; n: number } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const report = town.report();
  /** The card about how people get about: open, with this place opened in it; the page of the rules. */
  const trips = useTrips(town);
  const [about, setAbout] = useState(false);
  const [at, setAt] = useState<number | null>(null);
  const [guide, setGuide] = useState<number | null>(null);
  const opened = about && !(tool && tool in RIDES) ? town.places.find((p) => p.id === at) : undefined;
  const mapSeed = useTerrainStore().getMap().seed;

  const close = useCallback(() => {
    setLeaving(true);
    setTimeout(() => (dev.trial ? save.leaveTrial() : store.close()), 220);
  }, [store, dev, save]);
  useEffect(() => {
    if (snap.bankrupt) store.close();
  }, [snap.bankrupt, store]);
  useEffect(() => {
    if (town.founded) town.welcome();
  }, [town, mapSeed]);

  // A new district: there we look.
  const planning = feast && town.districts > 0, fresh = planning ? town.districts : 0;
  useEffect(() => {
    if (fresh < 2) return;
    const m = districtMiddle(town, fresh);
    // (A mixed town: with the districts its people will go to.)
    Object.assign(look, town.mixed ? { x: m.x * 0.5, z: m.z * 0.5, far: 52 } : { x: m.x, z: m.z, far: 34 });
  }, [town, look, fresh]);

  const complain = (text: string | null) => {
    if (!text) return;
    setWhy((w) => ({ text, n: (w?.n ?? 0) + 1 }));
    play('warn', { gap: 0.8, gain: 0.5 });
  };
  useEffect(() => {
    if (!why) return;
    const id = setTimeout(() => setWhy(null), 3500);
    return () => clearTimeout(id);
  }, [why]);

  // ------------------------------------------------------------ the pointer
  const pointer = useRef<OnPointer>(() => {});
  const held = useRef(false);
  /** Bumped when only the pen moved on. */
  const [, redraw] = useState(0);
  pointer.current = (kind, p) => {
    const c = p && inTown(Math.round(p.x), Math.round(p.z)) ? cell(Math.round(p.x), Math.round(p.z)) : -1;
    if (kind === 'leave') return setHover(-1);
    setHover(c);
    if (kind === 'down') held.current = true;
    if (stopPen) {
      if (!p) return;
      if (kind === 'down') {
        const had = town.transit.version, problem = stopPen.down(p.x, p.z, (n) => game.canAfford(n) && game.spend(n));
        if (problem) complain(problem);
        else if (town.transit.version !== had) {
          setWhy(null);
          play('build');
        }
      } else stopPen.move(p.x, p.z);
      redraw((n) => n + 1);
    } else if (linePen) {
      const pay = (n: Plan) => game.canAfford(n.price) && game.spend(n.price);
      if (!p) return;
      const had = town.transit.version, problem = kind === 'down' ? linePen.down(p.x, p.z, pay) : kind === 'up' ? linePen.up(p.x, p.z, pay) : (linePen.move(p.x, p.z), null);
      if (problem) complain(problem);
      if (town.transit.version !== had) {
        setWhy(null);
        play('build');
      } else if (kind === 'down' && !problem) play('click');
      redraw((n) => n + 1);
    } else if (tool === 'road') {
      const drawn = pen.drawn, was = pen.why, over = pen.over;
      if (kind === 'down' && p) pen.begin(p.x, p.z);
      else if (kind === 'move' && pen.on && p) pen.to(p.x, p.z);
      else if (kind === 'up') pen.end();
      if (pen.why && pen.why !== was) complain(pen.why);
      if (pen.drawn > drawn) {
        setWhy(null);
        play('road', { gap: 0.07, gain: 0.55 });
      }
      if (pen.over !== over) redraw((n) => n + 1);
    } else if (tool === 'avenue') {
      if (kind === 'down' && p) wide.begin(p.x, p.z);
      else if (kind === 'move' && p) wide.move(p.x, p.z);
      else if (kind === 'up' && wide.at >= 0) {
        const problem = wide.end();
        if (problem) complain(problem);
        else {
          setWhy(null);
          play('build');
        }
      }
      redraw((n) => n + 1);
    } else if (tool === 'erase' && held.current && kind !== 'up' && c >= 0) {
      const T = town.transit, on = RIDE_KINDS.find((k) => T.stopAt(k, c));
      if (on) {
        const back = T.unplace(on, c);
        if (typeof back === 'string') complain(back);
        else {
          game.refund(back);
          play('demolish');
        }
      } else if (town.erase(c)) play('demolish', { gap: 0.08, gain: 0.5 });
    } else if (kind === 'down' && c >= 0) {
      if (tool === 'light') {
        const problem = town.lightProblem(c);
        if (problem) complain(problem);
        else if (town.light(c)) play('clack');
      } else if (tool === 'round') {
        const problem = town.roundProblem(c);
        if (problem) complain(problem);
        else if (town.round(c)) play('build');
      } else if (tool === 'fly') {
        const problem = from < 0 ? town.flyProblem(c) : town.flyProblem(from, c);
        if (problem) complain(problem);
        else if (from < 0) {
          setFrom(c);
          play('click');
        } else if (town.fly(from, c)) {
          setFrom(-1);
          play('build');
        }
      } else if (tool === 'lane' || tool === 'raze') {
        const problem = tool === 'lane' ? town.laneProblem(c) : town.razeProblem(c);
        if (problem) complain(problem);
        else if (tool === 'lane' ? town.lane(c) : town.raze(c)) play(tool === 'lane' ? 'build' : 'demolish');
      }
    }
    if (kind === 'up') held.current = false;
  };
  const onPointer = useCallback<OnPointer>((k, p) => pointer.current(k, p), []);

  let mark: Mark | null = null;
  const tileOf = (problem: string | null, cells: number[]): Mark => ({ tone: problem ? 'bad' : 'ok', cells });
  if (tool === 'road') {
    if (pen.over) mark = { tone: 'ok', cells: pen.over.way };
    else if (hover >= 0) mark = { tone: 'ok', cells: [hover] };
  } else if (hover >= 0) {
    if (tool === 'avenue') mark = wide.at >= 0 ? tileOf(wide.problem(), wide.cells) : { tone: 'ok', cells: [hover] };
    else if (tool === 'erase') mark = town.arms[hover] || town.greens.has(hover) || RIDE_KINDS.some((k) => town.transit.stopAt(k, hover)) || town.rounds.some((r) => r.at === hover) ? { tone: 'bad', cells: [hover] } : null;
    else if (tool === 'lane') mark = tileOf(town.laneProblem(hover), town.greens.has(hover) ? town.strip(hover) : [hover]);
    else if (tool === 'raze') mark = { tone: 'bad', cells: [hover] };
    else if (tool === 'light') mark = tileOf(town.lightProblem(hover), [hover]);
    else if (tool === 'round') mark = tileOf(town.roundProblem(hover), [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => [hover % TW + i, Math.floor(hover / TW) + j] as const)).filter(([x, z]) => inTown(x, z)).map(([x, z]) => cell(x, z)));
    else if (tool === 'fly') {
      const problem = from < 0 ? town.flyProblem(hover) : town.flyProblem(from, hover);
      mark = { ...tileOf(problem, from < 0 ? [hover] : [from, hover]), ...(from >= 0 && !problem ? { fly: { a: from, b: hover } } : {}) };
    }
  }
  // Over a home or a place, with nothing being built: who goes where, and which way.
  const ways = hover >= 0 && (tool === null || (tool === 'road' && !pen.on)) ? town.waysOver(hover) : null;
  if (ways) mark = null;
  // (Otherwise those of the place opened in the card.)
  const shown = ways ?? (opened && !pen.on ? town.waysOver(opened.at) : null);
  const waysKey = shown ? JSON.stringify({ color: shown.kind ? KINDS[shown.kind].color : '#3f6fa8', ways: shown.ways, at: ways ? hover : opened!.at, out: shown.kind === null }) : 'null';
  useEffect(() => stage.ways.show(JSON.parse(waysKey) as Parameters<typeof stage.ways.show>[0]), [stage, waysKey]);
  // Which districts people want to get between: while planning, or when asked for.
  const [flowsOn, setFlowsOn] = useState<boolean | null>(null);
  const flowing = town.mixed && !ride && (flowsOn ?? (planning && town.districts > 1));
  const [flows, setFlows] = useState<Flow[]>([]);
  useEffect(() => {
    const draw = () => setFlows(stage.flows.show(flowing));
    draw();
    if (!flowing) return;
    const id = setInterval(draw, 2000);
    return () => clearInterval(id);
  }, [stage, flowing, fresh]);
  const toggleFlows = () => {
    if (ride) setTool('road');
    setFlowsOn(!flowing);
    play('click');
  };
  const draft = (stopPen ?? linePen)?.draft() ?? null, draftKey = JSON.stringify(draft);
  useEffect(() => stage.transit.setDraft(JSON.parse(draftKey) as Draft | null), [stage, draftKey]);
  useEffect(() => {
    stage.transit.view = ride === 'metro' ? 'below' : ride ? 'lines' : 'off';
  }, [stage, ride]);
  const markKey = JSON.stringify(mark);
  useEffect(() => stage.setMark(JSON.parse(markKey) as Mark | null), [stage, markKey]);
  const draws = tool !== null;
  useEffect(() => void (stage.grid.visible = draws), [stage, draws]);
  // (The scene reads it at the press itself: it is never one picture late.)
  const [drawing] = useState({ now: true });
  drawing.now = draws;

  // ------------------------------------------------------------ tools
  const pick = (t: Tool) => {
    setFrom(-1);
    setWhy(null);
    // (With two stops waiting for a line it is the line's turn.)
    if (t && t in RIDES) setStops(town.transit.stops.filter((s) => s.kind === t).length < 2);
    setTool((was) => (was === t ? null : t));
  };
  const toggleAbout = (id: number | null = null) => {
    if (ride) setTool('road');
    setAbout(id !== null || !about || ride !== null);
    if (id !== null) openPlace(id);
    play('click');
  };
  /** A place's row is opened: the city moves so that it is seen beside the card. */
  const openPlace = (id: number | null) => {
    setAt(id);
    const p = town.places.find((q) => q.id === id), el = root.current;
    if (!p || !el) return;
    const [x, z] = middle(p), aside = ((look.far * 0.4617) / el.clientHeight) * Math.min(250, el.clientWidth * 0.2);
    Object.assign(look, { x: x + Math.cos(look.az) * aside, z: z - Math.sin(look.az) * aside });
  };
  const dock: Array<{ tool: Exclude<Tool, null>; id: string; icon: string; label: string; good?: Good; cost?: string; shut?: boolean; hint: string }> = [
    // (An avenue: only where the town is planned.)
    ...GOOD_KINDS.filter((g) => g !== 'avenue' || town.districts > 0).map((g) => ({ tool: (g === 'bridge' ? 'road' : g) as Exclude<Tool, null>, id: g, icon: GOODS[g].icon, label: GOODS[g].label, good: g, hint: GOODS[g].hint, ...(g === 'avenue' ? { good: undefined, shut: city.population < AVENUE_FROM, cost: city.population < AVENUE_FROM ? `${AVENUE_FROM.toLocaleString('hu-HU')} 👥` : `${money(GOODS.avenue.price + 2 * GOODS.road.price)} / mező` } : {}) })),
    ...RIDE_KINDS.map((k) => ({ tool: k, id: k, icon: RIDES[k].icon, label: RIDES[k].label, cost: town.transit.lock(k) ? `${RIDES[k].from.toLocaleString('hu-HU')} 👥` : `${town.transit.lines.filter((l) => l.kind === k).length} vonal · ${town.transit.stopsOf(k).size} 🚏`, shut: town.transit.lock(k) !== null, hint: RIDES[k].hint })),
    ...(town.mixed ? [{ tool: 'lane' as const, id: 'lane', icon: '🟥', label: 'Buszsáv', shut: city.population < AVENUE_FROM, cost: city.population < AVENUE_FROM ? `${AVENUE_FROM.toLocaleString('hu-HU')} 👥` : `${money(GOODS.road.price)} / mező`, hint: HINT.lane }] : []),
    { tool: 'erase', id: 'erase', icon: '🧹', label: 'Bontás', hint: HINT.erase },
    ...(town.mixed ? [{ tool: 'raze' as const, id: 'raze', icon: '🏚️', label: 'Házbontás', cost: `${money(RAZE_FINE)}-tól`, hint: HINT.raze }] : []),
  ];
  const act = (i: number) => {
    const d = dock[i];
    if (!d) return;
    if (d.id === 'bridge') {
      setTool('road');
      setWhy({ text: 'Húzd át az utat a folyón: a híd magától megépül', n: 0 });
    } else if (d.shut) setWhy({ text: `${d.label}: ${(d.id === 'avenue' || d.id === 'lane' ? AVENUE_FROM : RIDES[d.id as Ride].from).toLocaleString('hu-HU')} lakosnál nyílik meg`, n: 0 });
    else pick(d.tool);
  };
  const lineActs = {
    cars: (l: Line, n: 1 | -1) => {
      const T = town.transit;
      if (n > 0 && !(game.canAfford(T.carPrice(l.kind)) && game.spend(T.carPrice(l.kind), 'vehicles'))) return complain('Erre most nincs elég pénzed');
      if (n < 0) game.refund(T.carBack(l.kind), 'vehicles');
      T.setCars(l, l.cars + n);
      play('click');
    },
    remove: (l: Line) => {
      linePen?.stop();
      game.refund(town.transit.worth(l));
      town.transit.remove(l);
      play('demolish');
    },
    show: (l: Line) => {
      const x = l.stops.reduce((a, c) => a + wx(c), 0) / l.stops.length, z = l.stops.reduce((a, c) => a + wz(c), 0) / l.stops.length;
      Object.assign(look, { x, z });
    },
  };

  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    // Pause and speed work as on the map; every other key is for the city.
    if (e.code === 'Space' || e.code === 'KeyT') return;
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const dir = CAMERA_KEYS[e.code];
    if (dir) return void keys.add(dir);
    if (e.repeat) return;
    if (e.code === 'Escape' && cityWindow.get()) return cityWindow.set(null);
    if (cityWindow.get()) return;
    if (guide !== null) {
      if (e.code === 'Escape' || e.code === 'KeyK') setGuide(null);
      return;
    }
    if (e.code === 'Escape') {
      if (linePen?.stop()) redraw((n) => n + 1);
      else if (from >= 0) setFrom(-1);
      else if (tool && tool !== 'road') setTool('road');
      else if (about) setAbout(false);
      else close();
    } else if (e.code === 'KeyQ' && stopPen) {
      stopPen.turn();
      redraw((n) => n + 1);
    } else if (e.code === 'KeyE' && ride) setStops(!stops);
    else if (!founded) return;
    else if (e.code === 'KeyK') toggleAbout();
    else if (e.code === 'KeyM' && town.mixed) toggleFlows();
    else if (e.code === 'KeyV') pick(null);
    else if (e.code === 'KeyB') pick('erase');
    else if (/^Digit[1-9]$/.test(e.code)) act(Number(e.code.slice(5)) - 1);
  };
  useEffect(() => {
    const down = (e: KeyboardEvent) => onKey.current(e);
    const up = (e: KeyboardEvent) => keys.delete(CAMERA_KEYS[e.code]);
    const blur = () => keys.clear();
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', blur);
    };
  }, [keys]);

  // ------------------------------------------------------------ the last piece of news
  const [seen, setSeen] = useState(() => town.news.reduce((a, n) => Math.max(a, n.id), 0));
  const news = town.news.find((n) => n.id > seen) ?? null;
  const newsId = news?.id;
  useEffect(() => {
    if (!newsId) return;
    play('click', { gain: 0.6 });
    const id = setTimeout(() => setSeen(newsId), 5500);
    return () => clearTimeout(id);
  }, [newsId]);

  const reach = stopPen && stopPen.over >= 0 && !stopPen.problem() ? town.transit.around(stopPen.over) : null;
  const have = ride ? town.transit.stopsOf(ride).size : 0;
  const stopHint = ride && stops ? stopPen?.there ? `🚏 Megálló kész (${have})${have > 1 ? ' · jöhet a 2. Vonal (E)' : ' · tegyél le még egyet'}` : `${stopPen?.over !== undefined && stopPen.over >= 0 && stopPen.problem() ? stopPen.problem() : STOP_HINT[ride]} · ${money(RIDES[ride].stop)}${reach ? ` · sétatávon 🏠 ${reach.homes} ház, 🏢 ${reach.places} hely` : ''}` : null;
  const drawHint = tool === 'avenue' && wide.at >= 0 && wide.to !== wide.at ? wide.problem() ?? `🌳 Sugárút: ${money(town.avenueCost(wide.at, wide.to))} · engedd el, és megépül` : !pen.on ? null : pen.over ? `🌉 Híd: ${money(town.costOf(town.bridgeOf(pen.at, pen.over.way)))} · húzd át a túlpartra` : pen.drawn > 0 ? `🛣️ ${pen.cost() < 0 ? 'Visszajött' : 'Ez az út eddig'}: ${money(Math.abs(pen.cost()))}` : null;
  const overHome = hover >= 0 ? town.homeAt(hover) : null;
  const hint = why ? why.text : drawHint ? drawHint : ways ? waysText(ways, town, hover) : tool === 'raze' && overHome ? `🏚️ ${(overHome.level * PEOPLE_PER_HOME).toLocaleString('hu-HU')} lakos háza: a büntetés ${money(town.razeFine(overHome))}, és ennyien elköltöznek` : stopHint ? stopHint : tool ? (tool === 'fly' && from >= 0 ? 'Kattints a másik végére · Esc: mégse' : ride && linePen?.next ? (typeof linePen.next === 'string' ? linePen.next : `${linePen.line ? 'Tovább eddig' : `Új ${RIDES[ride].label.toLowerCase()}vonal, benne egy jármű`}: ${money(linePen.next.price)} · kattints · Esc: kész`) : tool === 'road' && town.mixed ? MIXED_HINT : HINT[tool]) : 'Húzás: mozgás · jobb gomb: forgatás · görgő: zoom · 1: útépítés';

  return (
    <div ref={root} className={`ui fv mnv twn${ride === 'metro' ? ' is-below' : ride ? ' is-lines' : ''}${leaving ? ' is-leaving' : ''}`} onContextMenu={(e) => e.preventDefault()}>
      {!feast && !asked && <RideOpened town={town} onEnter={(k) => pick(k)} />}
      <Canvas
        className="fv-canvas"
        frameloop={q.fps > 0 ? 'demand' : 'always'}
        dpr={q.dpr}
        shadows="soft"
        camera={{ position: [10, 40, 50], fov: 26, near: 1, far: 260 }}
        style={{ position: 'absolute', inset: 0, cursor: draws ? 'crosshair' : 'grab' }}
      >
        {q.fps > 0 && <FrameLimiter fps={q.fps} />}
        <GameClock />
        <Scene stage={stage} look={look} pins={pins} keys={keys} draws={drawing} onPointer={onPointer} />
      </Canvas>
      <div className="fv-vignette" />

      <div className="fv-pins">
        {town.places.map((p) => p.site ? (
          <SitePin key={`s${p.id}`} pins={pins} p={p} joined={town.plan()?.sites.find((s) => s.place === p)?.joined ?? false} />
        ) : (
          <PlacePin key={p.id} pins={pins} p={p} loose={report.loose.includes(p.at)} day={town.day} />
        ))}
        {town.districts > 0 && DISTRICTS.map((name, i) => (i > town.districts || (i === fresh && i > 1)) && <DistrictPin key={name} pins={pins} town={town} zone={i} />)}
        {flows.map((f) => <FlowPin key={`f${f.a}${f.b}`} pins={pins} f={f} />)}
        {town.homes.filter((h) => report.loose.includes(h.at) && !(planning && town.arms[h.at])).map((h) => (
          <LoosePin key={h.id} pins={pins} at={h.at} />
        ))}
        {report.jam && ride !== 'metro' && <JamPin pins={pins} at={report.jam.at} />}
        {RIDE_KINDS.filter((k) => ride !== 'metro' || k === 'metro').flatMap((k) => [...town.transit.stopsOf(k)].map((c) => <StopPin key={`${k}${c}`} pins={pins} town={town} kind={k} at={c} always={ride !== null && (k === 'metro') === (ride === 'metro')} />))}
        {ride !== null && town.transit.runners.filter((v) => (v.line.kind === 'metro') === (ride === 'metro')).map((v) => <RidePin key={`v${v.id}`} pins={pins} stage={stage.transit} id={v.id} n={v.riders.length * PARTY} seats={RIDES[v.line.kind].seats} color={v.line.color} />)}
      </div>

      <div className="ui-card fv-top">
        <b>
          {dev.trial ? '🧪' : CITY_LEVELS[level].icon} {dev.trial ? 'Próbaváros' : founded ? 'A város belseje' : 'A városod telke'}
        </b>
        {founded && <span>👥 {city.population.toLocaleString('hu-HU')} lakos</span>}
        <span className={`fv-money${snap.money < 0 ? ' is-minus' : ''}`}>{money(snap.money)}</span>
        <span className="fv-speed">
          {([[0, '⏸', 'Szünet (Szóköz)'], [1, '▶', 'Normál'], [3, '▶▶', 'Gyors (T)']] as Array<[GameSpeed, string, string]>).map(([s, label, title]) => (
            <button key={s} type="button" title={title} className={snap.speed === s ? 'is-on' : ''} onClick={() => game.setSpeed(s)}>
              {label}
            </button>
          ))}
        </span>
      </div>
      <button type="button" className="ui-card fv-close" onClick={close} title="Esc">
        {dev.trial ? '← Vissza a játékodhoz' : '← Vissza a térképre'}
      </button>

      <div className="twn-left">
        <div className="ui-card twn-feast">
          <b>
            {CITY_LEVELS[level].icon} {levelName(level)}
          </b>
          <CityProgress city={city} dev={dev} />
          {dev.trial && (
            <button type="button" className="twn-again" onClick={() => save.enterTrial(true)} title="Eldobja ezt a próbavárost, és egy másikkal kezdi elölről">
              ↺ Új próbaváros
            </button>
          )}
        </div>
      </div>

      {news && (
        <button
          type="button"
          className="mnv-news"
          key={`n${news.id}`}
          onClick={() => {
            if (news.at !== undefined) Object.assign(look, { x: wx(news.at), z: wz(news.at), far: Math.min(look.far, 30) });
            setSeen(news.id);
          }}
        >
          {news.icon} {news.text}
        </button>
      )}

      {!founded ? null : ride ? <LinesCard town={town} kind={ride} acts={lineActs} poor={(n) => !game.canAfford(n)} onClose={() => setTool('road')} /> : about ? <TripsCard town={town} trips={trips} open={at} onOpen={openPlace} onGuide={() => setGuide(0)} onClose={() => setAbout(false)} /> : <Report town={town} r={report} feast={feast} trips={trips} onOpen={toggleAbout} flows={flowing} onFlows={toggleFlows} />}
      {guide !== null && <TownGuide town={town} page={guide} onPage={setGuide} onClose={() => setGuide(null)} />}

      <div className="fv-bottom">
        {ride && (
          <div className="twn-steps">
            {([[true, '🚏 1. Megálló', 'Leteszed, hol álljon meg'], [false, '✏️ 2. Vonal', 'Megállóról megállóra húzod a járatot']] as const).map(([s, label, title]) => (
              <button key={label} type="button" className={stops === s ? 'is-on' : ''} title={`${title} (E: váltás)`} onClick={() => setStops(s)}>
                {label}
              </button>
            ))}
          </div>
        )}
        <div className={`fv-hint${why ? ' is-bad' : ''}`}>{founded ? hint : 'Ide épül a városod. Ahogy jön a deszka és az áru, úgy nőnek a házak · húzás: mozgás · jobb gomb: forgatás'}</div>
        {founded && <div className="ui-dock fv-dock">
          {dock.map((d, i) => {
            const g = d.good, free = g ? town.freeLeft(g) : 0, price = g ? GOODS[g].price : 0;
            return (
              <button key={d.id} type="button" className={`fv-tool${tool === d.tool && d.id !== 'bridge' ? (d.id === 'erase' || d.id === 'raze' ? ' is-red' : ' is-on') : ''}${d.shut ? ' is-locked' : ''}`} onClick={() => act(i)} title={`${d.label} (${i + 1}): ${d.hint}${g ? ` · fenntartás ${money(GOODS[g].keep)} / hó` : ''}`}>
                <span className="fv-tool__icon">{d.icon}</span>
                <span>{d.label}</span>
                <span className={`fv-tool__cost${g && !free && !game.canAfford(price) ? ' is-out' : ''}`}>{g ? (free ? `${free} ingyen` : `${money(price)}${g === 'road' ? ' / mező' : ''}`) : d.cost ?? 'visszakapod'}</span>
              </button>
            );
          })}
        </div>}
      </div>
    </div>
  );
}

/** Who goes where, for the hint line. */
function waysText({ kind, home, ways, cut, to: kinds }: WaysOver, town: TownSim, c: number): string {
  if (kinds) {
    const n = town.natureOf(town.zone[c])!;
    if (!kinds.length) return `${n.icon} ${n.label} · az ünnep után derül ki, hova járnak`;
    return `Innen járnak: ${kinds.map((k) => `${KINDS[k.kind].icon} ${Math.round(k.share * 100)}%`).join(' · ')}${cut ? ` · ❗ ${cut} helyre nem vezet út` : ''} — ${n.label}: ${WHO_KINDS.map((w) => `${WHO[w].icon} ${WHO[w].label.toLowerCase()} ${n.who[w]}%`).join(', ')}`;
  }
  if (!kind) return '';
  const k = KINDS[kind], to = `${k.icon} ${k.label.toLowerCase()}`;
  if (home) return ways.length ? `Innen ide járnak: ${to} · út: ${ways[0].length - 1} mező · minél rövidebb, annál többször fordulnak` : `Innen ide járnának: ${to}, de nem vezet oda út`;
  if (town.mixed) return ways.length ? `${to}: legtöbben ebből a ${ways.length} házból járnak ide${cut ? ` · ${cut} ház nem éri el` : ''}` : `${to}: most senki nem jár ide`;
  return `${to}: ${ways.length} ${k.roof} tetejű házból járnak ide, mindig a legközelebbi szabad autó indul${cut ? ` · ${cut} ház nem éri el` : ''}`;
}

// ---------------------------------------------------------------- labels

/** Over a place: its waiting people as dots, and how near it is to shutting. */
function PlacePin({ pins, p, loose, day }: { pins: Pins; p: Place; loose: boolean; day: number }) {
  const { kind, size, x, z, rot } = p;
  const at = useMemo(() => {
    const [mx, mz] = middle({ x, z, rot });
    return new THREE.Vector3(mx, placeTop(kind, size) + 0.35, mz);
  }, [kind, size, x, z, rot]);
  const k = KINDS[kind], most = patience(size), n = Math.min(Math.max(0, p.pins - p.riding), most + 6), empty = kind === 'market' && p.stock <= 0;
  const look = { '--kind': k.color, '--heat': `${Math.round(p.heat * 100)}%`, '--cols': Math.min(5, Math.max(1, n)) } as React.CSSProperties;
  return (
    <Pin pins={pins} at={at} className={`twn-wait${p.shut !== null ? ' is-shut' : p.heat > 0.4 ? ' is-hot' : ''}`}>
      <span className="twn-wait__ring" style={look}>
        <span>{p.shut !== null ? '🔒' : k.icon}</span>
      </span>
      {p.shut !== null ? (
        <span>zárva · {Math.max(1, Math.ceil(p.shut - day))} nap</span>
      ) : loose ? (
        <span>nincs bekötve</span>
      ) : empty ? (
        <span>üres a polc</span>
      ) : n > 0 ? (
        <span className="twn-wait__dots" style={look}>
          {Array.from({ length: n }, (_, i) => (
            <i key={i} className={i >= most ? 'is-over' : ''} />
          ))}
        </span>
      ) : (
        <span>{k.label}</span>
      )}
    </Pin>
  );
}
/** A flag: here will be a big place. */
function SitePin({ pins, p, joined }: { pins: Pins; p: Place; joined: boolean }) {
  const { kind, x, z, rot } = p, k = KINDS[kind];
  const at = useMemo(() => {
    const [mx, mz] = middle({ x, z, rot });
    return new THREE.Vector3(mx, 1.75, mz);
  }, [x, z, rot]);
  return (
    <Pin pins={pins} at={at} className={`twn-wait twn-site${joined ? ' is-joined' : ''}`}>
      <span className="twn-wait__ring" style={{ '--kind': k.color, '--heat': '0%' } as React.CSSProperties}>
        <span>{k.icon}</span>
      </span>
      <span>
        {k.label} helye{joined ? ' ✓' : ': vezess ide utat'}
      </span>
    </Pin>
  );
}
/** The name of a district: the new one, or one that isn't open yet. */
function DistrictPin({ pins, town, zone }: { pins: Pins; town: TownSim; zone: number }) {
  const at = useMemo(() => districtMiddle(town, zone), [town, zone]), shut = zone > town.districts;
  return (
    <Pin pins={pins} at={at} className={`twn-zone${shut ? ' is-shut' : ''}`}>
      {shut ? `🔒 ${town.titleOf(zone)} · ${zone}. szint` : town.titleOf(zone)}
    </Pin>
  );
}
/** On a bow between two districts: how many want to go, how many of them ride. */
function FlowPin({ pins, f }: { pins: Pins; f: Flow }) {
  return (
    <Pin pins={pins} at={f.top} className="twn-flow">
      <b>az utazások {Math.round(f.share * 100)}%-a</b>
      {f.byCar !== null && <span>🚗 {Math.round(f.byCar * 100)}% · 🚌 {100 - Math.round(f.byCar * 100)}%</span>}
    </Pin>
  );
}
function LoosePin({ pins, at }: { pins: Pins; at: number }) {
  const v = useMemo(() => new THREE.Vector3(wx(at), 0.95, wz(at)), [at]);
  return (
    <Pin pins={pins} at={v} className="twn-loose">
      !
    </Pin>
  );
}
function JamPin({ pins, at }: { pins: Pins; at: number }) {
  const v = useMemo(() => new THREE.Vector3(wx(at), 0.4, wz(at)), [at]);
  return (
    <Pin pins={pins} at={v} className="is-bad">
      🚗 Itt áll a sor
    </Pin>
  );
}

// ---------------------------------------------------------------- cards

function Report({ town, r, feast, trips, onOpen, flows, onFlows }: { town: TownSim; r: TownReport; feast: boolean; trips: Trips; onOpen: (place?: number | null) => void; flows: boolean; onFlows: () => void }) {
  const [open, setOpen] = useState(true);
  const flow = Math.round(r.flow * 100), worst = worstOf(town, r, trips);
  return (
    <div className={`ui-card fv-report${open ? '' : ' is-shut'}`}>
      <button type="button" className="fv-report__head" onClick={() => setOpen(!open)} title={open ? 'Összecsukás' : 'Kinyitás'}>
        <b>Hogy megy a város?</b>
        <span>{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <>
          <div className="fv-cap" title="Akik el akartak jutni valahova, azok közül ennyien értek oda az utóbbi másfél hónapban">
            <span>🚗 Odaérnek, ahova mennének</span>
            <b>{flow}%</b>
            <div>
              <i style={{ width: `${flow}%` }} className={r.flow < 0.8 ? 'is-slow' : undefined} />
            </div>
          </div>
          {feast ? (
            <p className="fv-tip">{town.mixed ? town.districts === 1 ? '🎉 Csak a városháza és az első épületek állnak: minden utcát te húzol meg. Kösd össze az épületeket és a kaput, a karóknál lesznek majd a házak.' : `🎉 Ünnep van, most tervezel. ${town.natureOf(town.districts)!.icon} ${town.natureOf(town.districts)!.about} Az ívek mutatják, melyik városrészből hova járnak majd a legtöbben.` : town.districts ? '🎉 Ünnep van, most tervezel. A karók mutatják, hova épülhet majd ház: az utcáid mellé, magától bekötve. Hogy melyikből ki hova jár, az csak utána derül ki.' : '🎉 Ünnep van: senki nem autózik, senki nem vár. Az utak közben átépíthetők.'}</p>
          ) : (
            <button type="button" className={`trp-worst${worst.bad ? ' is-bad' : ''}`} onClick={() => onOpen(worst.place?.id)} title="Miért? Megnyitja a Közlekedést">
              {worst.text}
            </button>
          )}
          <button type="button" className="trp-open" onClick={() => onOpen()}>
            📊 Közlekedés <kbd>K</kbd>
          </button>
          {town.mixed && (
            <button type="button" className={`trp-open${flows ? ' is-on' : ''}`} onClick={onFlows} title="Melyik városrészből melyikbe mennének a legtöbben">
              🧭 Ki hova járna? <kbd>M</kbd>
            </button>
          )}
        </>
      )}
    </div>
  );
}
