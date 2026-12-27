/**
 * SoundDriver — listens to the game and makes it sound (in the main Canvas:
 * the camera is the ear). It only watches: the simulation knows nothing of
 * sound.
 *
 *   - building: the terrain store's edits, by the active tool;
 *   - money, industry levels, goal, going broke; clicks on buttons;
 *   - vehicles: engines of the nearest trucks / trains, brakes, reversing
 *     beep, rail joints, horn and bell at level crossings;
 *   - surroundings: wind (more from high up), birds by forests, water, the
 *     city, machinery of the nearest industry.
 */

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import {
  CellType,
  isRefinery,
  laneAt,
  LARGE_INDUSTRY,
  oilCenter,
  useGame,
  useInteriorStore,
  useTerrainStore,
  useTransport,
  type Payment,
  type TerrainMap,
  type ToolId,
} from '../sim';
import { audio, initAudio, play, type Mixer } from './engine';
import { HumLoop, NoiseLoop, TrainLoop, TruckLoop, type SoundName } from './synth';

/** Seconds between updates of the running sounds. */
const STEP = 1 / 15;
/** Only this many engines sound at once (the nearest). */
const MAX_TRUCKS = 6;
const MAX_TRAINS = 3;
/** Half loudness at this distance from the camera (world units). */
const NEAR = 9;
/** Engines quieter than this aren't played. */
const HUSH = 0.03;
/** Rail joints this far apart (cells). */
const JOINT = 2.4;

const TOOL_SOUND: Partial<Record<ToolId, SoundName>> = {
  raise: 'dig',
  lower: 'dig',
  bulldoze: 'demolish',
  road: 'road',
  dirtroad: 'road',
  highway: 'road',
  ramp: 'road',
  interchange: 'road',
  rail: 'rail',
  signal: 'rail',
  pipe: 'rail',
};
/** What an industry is heard doing now and then. */
const WORK: Partial<Record<CellType, SoundName>> = {
  [CellType.Mine]: 'rocks',
  [CellType.LumberMill]: 'saw',
  [CellType.Factory]: 'press',
  [CellType.OilRig]: 'pump',
};

interface Surroundings {
  water: number;
  forest: number;
  city: number;
  /** (`refinery`: that station, not an industry of the map.) */
  industry: { type: CellType; x: number; z: number; d: number; refinery?: number } | null;
}
/** What is around a grid position (shares of the cells nearby; the nearest industry). */
function lookAround(map: TerrainMap, x: number, z: number): Surroundings {
  const R = 9;
  const out: Surroundings = { water: 0, forest: 0, city: 0, industry: null };
  let n = 0;
  for (let i = Math.max(0, Math.round(x) - R); i <= Math.min(map.size - 1, Math.round(x) + R); i++)
    for (let j = Math.max(0, Math.round(z) - R); j <= Math.min(map.size - 1, Math.round(z) + R); j++) {
      n++;
      const c = map.cells[i][j];
      if (c === CellType.Water) out.water++;
      else if (c === CellType.Forest) out.forest++;
      else if (c === CellType.CityCenter) out.city++;
      if (LARGE_INDUSTRY.has(c) && c !== CellType.CityCenter) {
        const d = Math.hypot(i - x, j - z);
        if (!out.industry || d < out.industry.d) out.industry = { type: c, x: i, z: j, d };
      }
    }
  for (const st of map.stations ?? []) {
    if (!isRefinery(st)) continue;
    const [cx, cz] = oilCenter(st), d = Math.hypot(cx - x, cz - z);
    if (d < R + 3 && (!out.industry || d < out.industry.d)) out.industry = { type: CellType.Station, x: cx, z: cz, d, refinery: st.id };
  }
  if (n) {
    out.water /= n;
    out.forest /= n;
    out.city /= n;
  }
  return out;
}

interface Voices {
  mixer: Mixer;
  wind: NoiseLoop;
  water: NoiseLoop;
  city: NoiseLoop;
  hum: HumLoop;
  trucks: Map<number, TruckLoop>;
  trains: Map<number, TrainLoop>;
}
function makeVoices(m: Mixer): Voices {
  const amb = m.bus.ambience;
  return {
    mixer: m,
    wind: new NoiseLoop(m.ctx, amb, 'lowpass', 380, 0.4, 0.6, 0.11),
    water: new NoiseLoop(m.ctx, amb, 'bandpass', 700, 0.5, 0.7, 0.23),
    city: new NoiseLoop(m.ctx, amb, 'lowpass', 260, 0.6, 0.3, 0.17),
    hum: new HumLoop(m.ctx, amb),
    trucks: new Map(),
    trains: new Map(),
  };
}

export function SoundDriver({ cellSize }: { cellSize: number }): null {
  const terrain = useTerrainStore();
  const transport = useTransport();
  const game = useGame();
  const interiors = useInteriorStore();
  const { production } = interiors;
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3 } | null;

  // ------------------------------------------------------------ events
  useEffect(() => {
    const undo = initAudio();
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.('button, input[type="checkbox"]')) play('click');
    };
    document.addEventListener('click', onClick, true);

    let map = terrain.getMap();
    const offTerrain = terrain.subscribe(() => {
      const next = terrain.getMap();
      const prev = map;
      map = next;
      if (next === prev || next.seed !== prev.seed) return; // a new map
      const tool = game.getActiveTool();
      const name = TOOL_SOUND[tool];
      if (name) play(name, { gap: 0.09 });
      // Anything else built (not just a stop's setting changed).
      else if (next.cellsVersion !== prev.cellsVersion || tool !== 'select') play('build', { gap: 0.2 });
    });

    let g = game.getSnapshot();
    const offGame = game.subscribe(() => {
      const s = game.getSnapshot();
      const p = g;
      g = s;
      const nextDays = s.dateMs - p.dateMs;
      if (nextDays < 0 || nextDays > 5 * 86_400_000) return; // loaded / new game
      if (s.month.cat.vehicles > p.month.cat.vehicles && s.money < p.money) play('truckHorn', { gain: 0.6, gap: 0.5 });
      if ((s.goalAt !== null && p.goalAt === null) || (s.halfAt !== null && p.halfAt === null)) play('goal');
      if (s.negMonths > p.negMonths || (s.bankrupt && !p.bankrupt)) play('warn');
    });

    return () => {
      undo();
      document.removeEventListener('click', onClick, true);
      offTerrain();
      offGame();
    };
  }, [terrain, game]);

  // ------------------------------------------------------------ running sounds
  const voices = useRef<Voices | null>(null);
  const mem = useMemo(
    () => ({
      wait: 0,
      look: 0,
      around: { water: 0, forest: 0, city: 0, industry: null } as Surroundings,
      paid: new WeakSet<Payment>(),
      /** Trucks that got up to speed since they last stood still. */
      moving: new Set<number>(),
      /** Train id → rail joint it is at, its speed, when it last blew its horn. */
      train: new Map<number, { joint: number; v: number; horn: number }>(),
      closed: new Set<number>(),
      nextWork: 0,
      nextBird: 0,
      levels: new Map<string, number>(),
      seed: NaN,
      right: new THREE.Vector3(),
      at: new THREE.Vector3(),
    }),
    [],
  );

  // Inside a factory the map isn't heard (nor drawn: no frames come here then).
  useEffect(
    () =>
      interiors.subscribe(() => {
        const v = voices.current;
        if (v && interiors.getSnapshot().open) for (const l of [v.wind, v.water, v.city, v.hum, ...v.trucks.values(), ...v.trains.values()]) l.place(0);
      }),
    [interiors],
  );

  useFrame((_, dt) => {
    mem.wait += dt;
    if (mem.wait < STEP) return;
    const step = mem.wait;
    mem.wait = 0;
    const m = audio();
    if (!m) return;
    let v = voices.current;
    if (!v || v.mixer !== m) voices.current = v = makeVoices(m);

    const map = terrain.getMap();
    const half = (map.size - 1) / 2;
    const now = m.ctx.currentTime;
    const running = game.getSpeed() > 0;
    mem.right.setFromMatrixColumn(camera.matrixWorld, 0);
    /** How loud and how far left / right a grid position is heard. */
    const hear = (x: number, z: number): { gain: number; pan: number } => {
      mem.at.set((x - half) * cellSize, 0, (z - half) * cellSize).sub(camera.position);
      const d = mem.at.length();
      return { gain: 1 / (1 + (d / NEAR) ** 2), pan: (0.8 * mem.at.dot(mem.right)) / Math.max(4, d) };
    };

    // A new map: forget the vehicles and levels of the old one.
    if (mem.seed !== map.seed) {
      mem.seed = map.seed;
      mem.moving.clear();
      mem.train.clear();
      mem.closed.clear();
      mem.levels.clear();
      mem.look = 0;
    }

    // Deliveries: quiet from afar, but always heard a little.
    for (const p of transport.payments) {
      if (mem.paid.has(p)) continue;
      mem.paid.add(p);
      const h = hear(p.x, p.z);
      play('coin', { gain: Math.min(0.8, 0.12 + h.gain), pan: h.pan, gap: 0.25 });
    }

    // ---------------------------------------------------- trucks
    const trucks = transport.allTrucks().flatMap((t) => {
      const p = running ? transport.drawPose(t) : null;
      if (!p) return [];
      const h = hear(p.x, p.z);
      if (Math.abs(t.v) > 1) mem.moving.add(t.id);
      const halted = Math.abs(t.v) < 0.05 && mem.moving.delete(t.id);
      if (h.gain < HUSH) return [];
      if (halted) play('airBrake', { bus: 'vehicles', gain: h.gain * 0.8, pan: h.pan, gap: 0.4 });
      if (t.depot?.phase === 'back' && t.v > 0.05) play('reverseBeep', { bus: 'vehicles', gain: h.gain, pan: h.pan, gap: 0.55 });
      return [{ id: t.id, v: t.v, h }];
    });
    trucks.sort((a, b) => b.h.gain - a.h.gain).length = Math.min(trucks.length, MAX_TRUCKS);
    follow(v.trucks, trucks, () => new TruckLoop(m.ctx, m.bus.vehicles), 0.55);

    // ---------------------------------------------------- trains
    const closed = new Set<number>();
    const trains = transport.allTrains().flatMap((t) => {
      if (!running || !t.path) return [];
      const s = transport.trainDrawS(t);
      const [x, z] = laneAt(t.path, s);
      const h = hear(x, z);
      const joint = Math.floor(s / JOINT);
      let st = mem.train.get(t.id);
      if (!st) mem.train.set(t.id, (st = { joint, v: t.v, horn: -99 }));
      if (joint !== st.joint) play('clack', { bus: 'vehicles', gain: h.gain * Math.min(1, 0.4 + t.v / 5), pan: h.pan, gap: 0.12 });
      const blow = (name: SoundName, gain: number) => {
        if (now - st!.horn < 5) return;
        st!.horn = now;
        play(name, { bus: 'vehicles', gain: Math.max(0.03, h.gain) * gain, pan: h.pan, gap: 1.2 });
      };
      if (st.v < 0.02 && t.v >= 0.02) blow('trainToot', 0.6);
      for (const c of t.crossings.keys())
        if (transport.crossingClosed(c)) {
          closed.add(c);
          if (!mem.closed.has(c)) blow('trainHorn', 0.9);
        }
      st.joint = joint;
      st.v = t.v;
      return h.gain < HUSH ? [] : [{ id: t.id, v: t.v, h }];
    });
    mem.closed = closed;
    trains.sort((a, b) => b.h.gain - a.h.gain).length = Math.min(trains.length, MAX_TRAINS);
    follow(v.trains, trains, () => new TrainLoop(m.ctx, m.bus.vehicles), 0.95);

    // The bell of the nearest closed level crossing.
    let bell = { gain: 0, pan: 0 };
    for (const c of closed) {
      const h = hear(Math.floor(c / map.size), c % map.size);
      if (h.gain > bell.gain) bell = h;
    }
    if (bell.gain > HUSH) play('crossingBell', { bus: 'vehicles', gain: bell.gain, pan: bell.pan, gap: 0.42 });

    // ---------------------------------------------------- surroundings
    const target = controls?.target ?? camera.position;
    const height = camera.position.distanceTo(target);
    /** 1 right down among things … 0 high above. */
    const low = Math.min(1, Math.max(0, 1 - (height - 8) / 55));
    const tx = target.x / cellSize + half, tz = target.z / cellSize + half;
    if ((mem.look -= step) <= 0) {
      mem.look = 0.5;
      mem.around = lookAround(map, tx, tz);
      // Industries moving up / down a level.
      if (map.stations)
        for (const s of map.stations) {
          const key = s.anchor.join(), lv = production.industry(s.anchor).level, was = mem.levels.get(key);
          mem.levels.set(key, lv);
          if (was !== undefined && was !== lv) play(lv > was ? 'levelUp' : 'levelDown', { gain: 0.6, gap: 1 });
        }
    }
    const a = mem.around;
    v.wind.place(0.08 + 0.2 * (1 - low), 0, 0.6);
    v.water.place(low * Math.min(1, a.water * 2.5) * 0.16, 0, 0.6);
    v.city.place(low * Math.min(1, a.city * 4) * 0.3, 0, 0.6);
    if (now > mem.nextBird) {
      mem.nextBird = now + 0.8 + Math.random() * 4;
      if (Math.random() < 0.15 + a.forest * 2.5) play('bird', { bus: 'ambience', gain: low * (0.35 + Math.random() * 0.65), pan: Math.random() * 1.6 - 0.8 });
    }
    const ind = a.industry;
    // (A refinery is silent while it stands.)
    const works = ind?.refinery === undefined || production.refinery(ind.refinery).run > 0.08;
    const h = ind && running && works ? hear(ind.x, ind.z) : null;
    v.hum.place(h ? Math.min(0.5, h.gain) * 0.3 : 0, h?.pan ?? 0, 0.4);
    if (ind && h && now > mem.nextWork) {
      mem.nextWork = now + 2 + Math.random() * 3.5;
      const w = ind.refinery !== undefined ? 'refinery' : WORK[ind.type];
      if (w) play(w, { bus: 'ambience', gain: Math.min(1, h.gain * 1.4), pan: h.pan });
    }
  });

  return null;
}

/** Keep one engine loop per listed vehicle: start the new ones, stop those gone. */
function follow<L extends TruckLoop | TrainLoop>(
  loops: Map<number, L>,
  heard: Array<{ id: number; v: number; h: { gain: number; pan: number } }>,
  make: () => L,
  level: number,
): void {
  const ids = new Set(heard.map((q) => q.id));
  for (const [id, l] of loops)
    if (!ids.has(id)) {
      l.stop();
      loops.delete(id);
    }
  for (const q of heard) {
    let l = loops.get(q.id);
    if (!l) loops.set(q.id, (l = make()));
    l.drive(q.v);
    l.place(q.h.gain * level, q.h.pan);
  }
}
