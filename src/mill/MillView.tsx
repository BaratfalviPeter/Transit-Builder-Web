/**
 * MillView — the inside of a lumber mill over the whole screen: the planted
 * forest by the river and the saw hall (MillStage in its own Canvas; the map's
 * Canvas rests meanwhile), the tools, and a card telling how much it gives and
 * what holds it back. How a mill works: sim/mill.ts.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  CellType,
  MAX_INDUSTRY_LEVEL,
  useGame,
  useGameSnapshot,
  useInteriorSnapshot,
  useInteriorStore,
  useProductionVersion,
  useTerrainStore,
  type GameSpeed,
} from '../sim';
import {
  BRIDGE,
  CREW,
  CREW_KINDS,
  FELLINGS,
  FIRST_PLOTS,
  GIANT_WORTH,
  HALL_LEVEL,
  MACHINE,
  MACHINES,
  PLOT_TYPES,
  SKILL_LEVEL,
  STAGE_NAME,
  TREES,
  TREE_KINDS,
  WOOD_SOON,
  isFarBank,
  machineLimit,
  machinePrice,
  machineRate,
  suits,
  type CrewKind,
  type Felling,
  type MachineId,
  type MillReport,
  type MillSim,
  type Plot,
} from '../sim/mill';
import { play } from '../audio/engine';
import { CAMERA_KEYS } from '../factory/FactoryView';
import { GameClock } from '../render/GameCanvas';
import { FrameLimiter, useQuality } from '../render/quality';
import { Pin, placePins, type Pins } from '../ui/Pin';
import { MillStage, above, bridgeAt, type Mark } from './MillStage';
import { LAMP_AT } from './models';
import { X0, X1, clamp, ease, mix, plotAt } from './land';
import { useMillSound } from './useMillSound';
import '../factory/factory.css';
import '../mine/mine.css';
import './mill.css';

type Tool = 'plot' | 'machines' | null;
const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.round(Math.abs(n)).toLocaleString('hu-HU')}`;
const within = (m: number) => (m < 1 ? '1 hónapon belül' : `kb. ${Math.round(m)} hónap múlva`);
const FELL_NAME: Record<Felling, string> = { young: 'Fiatalon', ripe: 'Éretten', old: 'Öregen' };
const OPENING = 2;

export function MillView() {
  const { open } = useInteriorSnapshot();
  const map = useTerrainStore().getMap();
  return open && map.cells[open[0]][open[1]] === CellType.LumberMill ? <Inside key={open.join()} anchor={open} /> : null;
}

// ---------------------------------------------------------------- 3D

/** Where the camera looks on the ground, from how far, and turned how much. */
interface Look {
  x: number;
  z: number;
  far: number;
  az: number;
  el: number;
}
interface SceneProps {
  stage: MillStage;
  look: Look;
  pins: Pins;
  keys: Set<string>;
  fetched: boolean;
  onPlot: (kind: 'move' | 'click', id: number | null) => void;
}

const GROUND = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const NEAR = 11;

function Scene({ stage, look, pins, keys, fetched, onPlot }: SceneProps) {
  const { camera, size, gl } = useThree();
  const game = useGame();
  const q = useQuality();
  const time = useRef(0);
  /** What is on the screen now: follows `look` softly. */
  const now = useRef<Look | null>(null);
  useEffect(() => () => stage.dispose(), [stage]);
  const eco = q.preset === 'eco', shade = useRef(0);
  useEffect(() => {
    gl.toneMappingExposure = 0.92;
    gl.shadowMap.autoUpdate = !eco;
  }, [gl, eco]);
  /** From this far the whole land is seen. */
  const wide = useMemo(() => clamp(60 / (0.4617 * (size.width / Math.max(1, size.height))), 66, 130), [size.width, size.height]);

  useFrame((_, dt) => {
    const step = Math.min(dt, 0.1);
    time.current += step;
    const u = clamp((time.current - 0.3) / OPENING);
    if (keys.size) {
      const f = (keys.has('up') ? 1 : 0) - (keys.has('down') ? 1 : 0), r = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0), v = step * look.far * 0.5;
      look.x += (r * Math.cos(look.az) - f * Math.sin(look.az)) * v;
      look.z += (-r * Math.sin(look.az) - f * Math.cos(look.az)) * v;
    }
    look.far = clamp(look.far, NEAR, wide * 1.1);
    look.x = clamp(look.x, X0 + 3, X1 - 3);
    look.z = clamp(look.z, -18, 11);
    look.el = clamp(look.el, 0.28, 1.35);
    const n = (now.current ??= { ...look }), k = 1 - Math.exp(-step * 11);
    for (const key of ['x', 'z', 'far', 'az', 'el'] as const) n[key] = mix(n[key], look[key], k);
    const e = 1 - ease(u), far = n.far * (1 + e * 0.45), az = n.az + e * 0.5, el = n.el - e * 0.12, y = -clamp(n.z / -15) * -1.5;
    camera.position.set(n.x + Math.sin(az) * Math.cos(el) * far, y + Math.sin(el) * far, n.z + Math.cos(az) * Math.cos(el) * far);
    camera.lookAt(n.x, y, n.z);
    camera.updateMatrixWorld();
    stage.frame(dt, game.getSpeed(), fetched);
    if ((shade.current -= dt) <= 0) {
      shade.current = 0.15;
      if (eco) gl.shadowMap.needsUpdate = true;
    }
    placePins(pins, camera, size, u >= 1);
  });

  useEffect(() => {
    const el = gl.domElement, ray = new THREE.Raycaster(), hit = new THREE.Vector3();
    const aim = (e: MouseEvent) => {
      const r = el.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
      return ray.ray;
    };
    const at = (e: MouseEvent): number | null => {
      const p = stage.hit(aim(e));
      return p ? (plotAt(p.x, p.z, 0.2)?.id ?? null) : null;
    };
    let drag: { x: number; y: number; turn: boolean; far: number } | null = null;
    const move = (e: PointerEvent) => {
      if (!drag) return onPlot('move', at(e));
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y, per = (look.far * 0.4617) / el.clientHeight;
      drag = { ...drag, x: e.clientX, y: e.clientY, far: drag.far + Math.hypot(dx, dy) };
      if (drag.turn) {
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
      drag = { x: e.clientX, y: e.clientY, turn: e.button === 2, far: 0 };
    };
    const up = (e: PointerEvent) => {
      if (drag && !drag.turn && drag.far < 6) onPlot('click', at(e));
      drag = null;
    };
    const leave = () => onPlot('move', null);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      // Towards the pointer.
      const p = aim(e).intersectPlane(GROUND, hit), was = look.far;
      look.far = clamp(was * Math.exp(clamp(e.deltaY, -80, 80) * 0.0022), NEAR, wide * 1.1);
      if (p) {
        const m = 1 - look.far / was;
        look.x += (p.x - look.x) * m;
        look.z += (p.z - look.z) * m;
      }
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('wheel', wheel);
    };
  }, [gl, camera, look, wide, stage, onPlot]);

  return <primitive object={stage.root} />;
}

// ---------------------------------------------------------------- the view

function Inside({ anchor }: { anchor: readonly [number, number] }) {
  const store = useInteriorStore();
  const prod = store.production;
  const map = useTerrainStore().getMap();
  const game = useGame();
  const snap = useGameSnapshot();
  const q = useQuality();
  useProductionVersion();
  const mill = prod.mill(map, anchor);
  useSyncExternalStore(mill.subscribe, mill.getVersion);
  const eco = q.preset === 'eco';
  const stage = useMemo(() => new MillStage(mill, eco), [mill, eco]);
  const [pins] = useState<Pins>(() => new Set());
  const [keys] = useState(() => new Set<string>());
  const [look] = useState<Look>(() => ({ x: -0.5, z: -1.5, far: 62, az: 0.24, el: 0.66 }));
  useMillSound(mill, stage, look);

  const [tool, setTool] = useState<Tool>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [leaving, setLeaving] = useState(false);

  const level = prod.industry(anchor).level;
  // (It may have been opened before its first step in time.)
  mill.setLevel(level);
  const hasStops = (map.stations ?? []).some((s) => s.anchor[0] === anchor[0] && s.anchor[1] === anchor[1]);
  const report = mill.report();
  const sel = picked === null ? null : mill.plots[picked];

  const close = useCallback(() => {
    setLeaving(true);
    setTimeout(() => store.close(), 220);
  }, [store]);
  useEffect(() => {
    if (snap.bankrupt) store.close();
  }, [snap.bankrupt, store]);

  // ------------------------------------------------------------ buying
  const pay = (cost: number, act: () => void, sound: 'build' | 'dig' | 'clack' = 'build'): boolean => {
    if (cost > 0 && !game.canAfford(cost)) {
      play('warn', { gap: 0.5 });
      return false;
    }
    if (cost > 0) game.spend(cost);
    act();
    play(sound, { gap: 0.06 });
    return true;
  };
  const poor = (cost: number) => cost > 0 && !game.canAfford(cost);
  const buyPlot = (p: Plot) => {
    if (mill.plotProblem(p)) play('warn', { gap: 0.5 });
    else pay(mill.plotPrice(p), () => mill.buyPlot(p), 'dig');
  };

  // ------------------------------------------------------------ marks
  const over = hover === null ? null : mill.plots[hover];
  const marks: Mark[] = [];
  if (tool === 'plot') for (const p of mill.plots) if (!p.owned && !mill.plotProblem(p)) marks.push({ id: p.def.id, tone: p === over ? 'on' : 'free' });
  if (tool === 'plot' && over && !over.owned && mill.plotProblem(over)) marks.push({ id: over.def.id, tone: 'bad' });
  if (tool !== 'plot') for (const p of [over?.owned ? over : null, sel]) if (p && !marks.some((m) => m.id === p.def.id)) marks.push({ id: p.def.id, tone: p === sel ? 'on' : 'free' });
  const markKey = JSON.stringify(marks);
  useEffect(() => stage.setMarks(JSON.parse(markKey) as Mark[]), [stage, markKey]);

  const pointer = useRef<SceneProps['onPlot']>(() => {});
  pointer.current = (kind, id) => {
    if (kind === 'move') return setHover(id);
    const p = id === null ? null : mill.plots[id];
    if (tool === 'plot') {
      if (p && !p.owned) return buyPlot(p);
      if (!p) return;
    }
    if (tool) setTool(null);
    setPicked(p && p.def.id !== picked ? p.def.id : null);
  };
  const onPlot = useCallback<SceneProps['onPlot']>((k, id) => pointer.current(k, id), []);

  // ------------------------------------------------------------ tools
  const pick = (t: Tool) => {
    setPicked(null);
    // (The machines are looked at from near, the plots from far.)
    if (t === 'machines' && tool !== t) Object.assign(look, { x: 13.5, z: 4.6, far: Math.min(look.far, 32) });
    else if (t === 'plot' && tool !== t && look.far < 45) Object.assign(look, { x: -0.5, z: -1.5, far: 62 });
    setTool((was) => (was === t ? null : t));
  };
  const cheapest = Math.min(...mill.plots.filter((p) => !mill.plotProblem(p)).map((p) => mill.plotPrice(p)));
  const next: Partial<Record<string, boolean>> = { cutter: report.step === 0, horse: report.step === 1, machines: report.step === 2, planter: report.step === 3 };
  const dock: Array<{ id: string; icon: string; label: string; cost: string; hint: string; tool?: Tool; act?: () => void; off?: boolean }> = [
    { id: 'plot', tool: 'plot', icon: '🟩', label: 'Új parcella', cost: cheapest < Infinity ? `${money(cheapest)}-tól` : 'nincs több', hint: 'Még egy darab erdő a tiéd mellett: megmutatja, melyiket veheted meg' },
    { id: 'bridge', icon: BRIDGE.icon, label: BRIDGE.label, cost: mill.bridge ? 'kész' : money(BRIDGE.cost), hint: BRIDGE.hint, act: () => pay(BRIDGE.cost, () => mill.buildBridge()), off: mill.bridge },
    ...CREW_KINDS.map((k) => ({
      id: k,
      icon: CREW[k].icon,
      label: mill.crew[k] ? `${CREW[k].label} (${mill.crew[k]})` : CREW[k].label,
      cost: mill.store[k] ? 'visszahívod' : money(CREW[k].cost),
      hint: `${CREW[k].hint} Bére ${money(CREW[k].wage)} / hó.`,
      act: () => void pay(mill.hirePrice(k), () => mill.hire(k), 'clack'),
    })),
    { id: 'machines', tool: 'machines', icon: '⚙️', label: 'Gépek', cost: 'fűrészsor', hint: 'A fűrészsor négy gépe: megveszed, később nagyobbra cseréled' },
  ];

  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    // Pause and speed work as on the map; every other key is for the mill.
    if (e.code === 'Space' || e.code === 'KeyT') return;
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const dir = CAMERA_KEYS[e.code];
    if (dir) {
      keys.add(dir);
      return;
    }
    if (e.repeat) return;
    if (e.code === 'Escape') {
      if (tool) setTool(null);
      else if (sel) setPicked(null);
      else close();
    } else if (e.code === 'KeyV') {
      setTool(null);
      setPicked(null);
    } else if (/^Digit[1-9]$/.test(e.code)) {
      const d = dock[Number(e.code.slice(5)) - 1];
      if (!d || d.off) return;
      if (d.act) d.act();
      else pick(d.tool ?? null);
    }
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
  const [seen, setSeen] = useState(() => mill.news.reduce((a, n) => Math.max(a, n.id), 0));
  const news = mill.news.find((n) => n.id > seen) ?? null;
  const newsId = news?.id;
  useEffect(() => {
    if (!newsId) return;
    const id = setTimeout(() => setSeen(newsId), 6500);
    return () => clearTimeout(id);
  }, [newsId]);

  const overWhy = tool === 'plot' && over && !over.owned ? mill.plotProblem(over) : null;
  const hint =
    tool === 'plot'
      ? overWhy
        ? `⛔ ${overWhy}`
        : over && !over.owned
          ? `Kattints: megveszed · ${PLOT_TYPES[over.def.type].label} · ${money(mill.plotPrice(over))} · ${PLOT_TYPES[over.def.type].hint}`
          : `Kattints egy zölddel keretezett parcellára · az út magától megépül hozzá${mill.bridge ? '' : ' · a túlpartra fahíd kell'} · Esc: vége`
      : tool === 'machines'
        ? 'Mind a négy gép kell: a leggyengébb dönti el, mennyit bír a sor · Esc: vége'
        : over?.owned
          ? 'Kattints: mit ültessenek, mikor vágják ki'
          : 'Húzás: mozgás · jobb gomb: forgatás · görgő: zoom · kattints egy parcellára a beállításaihoz';

  const place = (p: Plot, up: number) => <PlotPin key={p.def.id} pins={pins} mill={mill} p={p} up={up} buying={tool === 'plot'} />;

  return (
    <div className={`ui fv mnv mlv${leaving ? ' is-leaving' : ''}`} onContextMenu={(e) => e.preventDefault()}>
      <Canvas
        className="fv-canvas"
        frameloop={q.fps > 0 ? 'demand' : 'always'}
        dpr={q.dpr}
        shadows="soft"
        camera={{ position: [10, 40, 50], fov: 26, near: 1, far: 260 }}
        style={{ position: 'absolute', inset: 0, cursor: over && (tool === 'plot' ? !over.owned : over.owned) ? 'pointer' : 'default' }}
      >
        {q.fps > 0 && <FrameLimiter fps={q.fps} />}
        <GameClock />
        <Scene stage={stage} look={look} pins={pins} keys={keys} fetched={hasStops && report.state !== 'full'} onPlot={onPlot} />
      </Canvas>
      <div className="fv-vignette" />

      <div className="fv-pins">
        {mill.plots.filter((p) => (tool === 'plot' ? !p.owned && !mill.plotProblem(p) : tool === null && p.owned)).map((p) => place(p, tool === 'plot' ? 3.6 : 4.2))}
        {tool === 'plot' && !mill.bridge && <BridgePin pins={pins} />}
        {tool === 'machines' && MACHINES.map((id) => <MachinePin key={id} pins={pins} mill={mill} id={id} />)}
      </div>

      <div className="ui-card fv-top">
        <b>🌲 A fatelep belseje</b>
        <span className="fv-level" title="A fatelep szintje: nő, ha elviszed a deszkát. Magasabb szinten nagyobb gépek jönnek.">
          <i>{'●'.repeat(level)}</i>
          {'●'.repeat(MAX_INDUSTRY_LEVEL - level)}
        </span>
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
        ← Vissza a térképre
      </button>

      {news && (
        <div className={`mnv-news is-${news.tone}`} key={news.id}>
          {news.icon} {news.text}
        </div>
      )}

      {tool === 'machines' ? (
        <Machines mill={mill} poor={poor} onBuy={(id) => pay(machinePrice(id, mill.machines[id] + 1), () => mill.upgrade(id))} />
      ) : sel?.owned ? (
        <PlotCard mill={mill} p={sel} r={report} onClose={() => setPicked(null)} />
      ) : sel ? (
        <WildCard mill={mill} p={sel} poor={poor(mill.plotPrice(sel))} onBuy={() => buyPlot(sel)} onClose={() => setPicked(null)} />
      ) : (
        <Report r={report} mill={mill} level={level} hasStops={hasStops} onDismiss={(k) => mill.dismiss(k) && play('clack', { gain: 0.6 })} />
      )}

      <div className="fv-bottom">
        <div className={`fv-hint${hint.startsWith('⛔') ? ' is-bad' : ''}`}>{hint}</div>
        <div className="ui-dock fv-dock">
          {dock.map((d, i) => (
            <button
              key={d.id}
              type="button"
              className={`fv-tool${d.tool && tool === d.tool ? ' is-on' : ''}${next[d.id] && !(d.tool && tool === d.tool) ? ' is-next' : ''}`}
              disabled={d.off}
              onClick={d.act ?? (() => pick(d.tool ?? null))}
              title={`${d.label} (${i + 1}): ${d.hint}`}
            >
              <span className="fv-tool__icon">{d.icon}</span>
              <span>{d.label}</span>
              <span className="fv-tool__cost">{d.cost}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- labels

/** Over a plot: what is going on there (only when there is something to tell), or its price. */
function PlotPin({ pins, mill, p, up, buying }: { pins: Pins; mill: MillSim; p: Plot; up: number; buying: boolean }) {
  const at = useMemo(() => above(p.def.id, up), [p, up]);
  const d = PLOT_TYPES[p.def.type];
  if (buying)
    return (
      <Pin pins={pins} at={at}>
        {d.icon} {d.label} · {money(mill.plotPrice(p))}
      </Pin>
    );
  const down = p.trees.filter((t) => t.down >= 0).length;
  if (down)
    return (
      <Pin pins={pins} at={at} className="is-bad">
        🌪️ {down} kidőlt fa
      </Pin>
    );
  if (!mill.reached(p) && p.logs >= 1)
    return (
      <Pin pins={pins} at={at} className="is-bad">
        ⚠️ Nincs, ami elvigye a rönköt
      </Pin>
    );
  if (p.mode === 'rest') return <Pin pins={pins} at={at} className="mnv-pin-soft">🌿 Pihen</Pin>;
  const next = mill.nextOn(p);
  if (mill.ripeOn(p) >= 1) return null;
  return (
    <Pin pins={pins} at={at} className="mnv-pin-soft">
      {next === null ? '🌱 Ültetésre vár' : `⏳ ${within(next)} vágható`}
    </Pin>
  );
}
function BridgePin({ pins }: { pins: Pins }) {
  const at = useMemo(bridgeAt, []);
  return (
    <Pin pins={pins} at={at} className="mnv-pin-soft">
      🌉 Ide jön a fahíd · {money(BRIDGE.cost)}
    </Pin>
  );
}
function MachinePin({ pins, mill, id }: { pins: Pins; mill: MillSim; id: MachineId }) {
  const at = useMemo(() => new THREE.Vector3(...LAMP_AT[id]).add(new THREE.Vector3(id === 'lift' ? -1.2 : 0, 0.7, -0.6)), [id]);
  const k = mill.machines[id];
  return (
    <Pin pins={pins} at={at} className={k ? '' : 'is-bad'}>
      {MACHINE[id].icon} {MACHINE[id].label}
      {k ? ` · ${k}. méret` : ' · hiányzik'}
    </Pin>
  );
}

// ---------------------------------------------------------------- cards

function Card({ title, onClose, children }: { title: ReactNode; onClose?: () => void; children: ReactNode }) {
  return (
    <div className="ui-card fv-report mlv-card">
      <div className="mlv-card__head">
        <b>{title}</b>
        {onClose && (
          <button type="button" onClick={onClose} title="Bezárás (Esc)">
            ✕
          </button>
        )}
      </div>
      {children}
    </div>
  );
}
function Bar({ name, n, top, tone }: { name: string; n: number; top: number; tone?: string }) {
  return (
    <div className="fv-cap">
      <span>{name}</span>
      <b>{Math.round(n)} rönk / hó</b>
      <div>
        <i style={{ width: `${clamp(n / Math.max(1, top)) * 100}%` }} className={tone} />
      </div>
    </div>
  );
}

function PlotCard({ mill, p, r, onClose }: { mill: MillSim; p: Plot; r: MillReport; onClose: () => void }) {
  const d = PLOT_TYPES[p.def.type], old = FELLINGS.indexOf(p.when) + 1;
  const count = [0, 0, 0, 0];
  for (const t of p.trees) if (t.kind) count[t.age < TREES[t.kind].ages[0] ? 0 : t.age < TREES[t.kind].ages[1] ? 1 : t.age < TREES[t.kind].ages[2] ? 2 : 3]++;
  const grow = mill.growth(p) * (mill.crew.planter || mill.seeded(p) ? 1 : 0), next = mill.nextOn(p);
  const set = (s: Parameters<MillSim['set']>[1]) => {
    mill.set(p, s);
    play('click', { gap: 0.05 });
  };
  return (
    <Card title={`${d.icon} ${d.label} · ${p.trees.filter((t) => t.kind).length} fa`} onClose={onClose}>
      <p className="fv-dim">
        {count.map((n, i) => (n ? `${n} ${STAGE_NAME[i]}` : '')).filter(Boolean).join(' · ') || 'Üres: ültetésre vár'}
        {p.logs >= 1 && ` · 🪵 ${Math.round(p.logs)} rönk vár`}
      </p>
      <label>Mit ültessenek?</label>
      <div className="mlv-choice">
        {TREE_KINDS.map((k) => (
          <button key={k} type="button" className={p.kind === k ? 'is-on' : ''} title={`${TREES[k].hint} Csemete: ${money(TREES[k].seed)}`} onClick={() => set({ kind: k })}>
            {TREES[k].icon} {TREES[k].label}
          </button>
        ))}
      </div>
      <p className={`fv-dim${suits(p.kind, p.def.type) < 1 ? ' is-bad' : ''}`}>{suits(p.kind, p.def.type) < 1 ? `⚠️ Itt rosszul nő: ${Math.round(suits(p.kind, p.def.type) * 100)}%-os sebességgel.` : TREES[p.kind].hint}</p>
      <label>Mikor vágják ki?</label>
      <div className="mlv-choice">
        {FELLINGS.map((w, i) => (
          <button key={w} type="button" className={p.when === w ? 'is-on' : ''} title={`${TREES[p.kind].ages[i]} hónaposan, ${TREES[p.kind].logs[i]} rönk egy fa`} onClick={() => set({ when: w })}>
            {FELL_NAME[w]}
            <small>{TREES[p.kind].logs[i]} rönk</small>
          </button>
        ))}
      </div>
      <button type="button" className={`mlv-switch${p.thin ? ' is-on' : ''}`} disabled={p.when === 'young'} title="Félidőben minden harmadik fát kivágják, a többi több fényt kap és nagyobbra nő" onClick={() => set({ thin: !p.thin })}>
        <span>✂️ Ritkítás félidőben</span>
        <i />
      </button>
      <Bar name="Kivágnak" n={p.cut} top={Math.max(p.cut, grow)} tone="is-slow" />
      <Bar name="Visszanő" n={grow} top={Math.max(p.cut, grow)} />
      {p.mode === 'now' ? (
        <p className="fv-tip">🪓 Mindet kivágják, ami már ad rönköt.</p>
      ) : p.mode === 'rest' ? (
        <p className="fv-tip">🌿 Pihen: nem vágnak és nem ültetnek, a fák öregszenek.</p>
      ) : !mill.crew.planter && !mill.seeded(p) ? (
        <p className="fv-tip is-bad">🌱 Nincs ültető: a kivágott fák helye üres marad.</p>
      ) : r.short !== null && r.short < 12 ? (
        <p className="fv-tip">⏳ Többet vágsz, mint amennyi nő: {within(r.short)} elfogy a {STAGE_NAME[old]} fa.</p>
      ) : next ? (
        <p className="fv-tip">⏳ A következő fa {within(next)} vágható.</p>
      ) : null}
      {mill.seeded(p) && <p className="fv-dim">🌳 Az óriásfa magjai ide is hullanak: ingyen nő az erdő.</p>}
      <div className="mlv-two">
        <button type="button" className={p.mode === 'now' ? 'is-on' : 'is-axe'} onClick={() => set({ mode: p.mode === 'now' ? 'auto' : 'now' })}>
          {p.mode === 'now' ? 'Mégse' : '🪓 Vágd ki most'}
        </button>
        <button type="button" className={p.mode === 'rest' ? 'is-on' : ''} onClick={() => set({ mode: p.mode === 'rest' ? 'auto' : 'rest' })}>
          {p.mode === 'rest' ? '▶ Dolgozhatnak' : '🌿 Pihenjen'}
        </button>
      </div>
      {p.giant && <Giant onFell={() => mill.fellGiant(p)} />}
    </Card>
  );
}
function Giant({ onFell }: { onFell: () => void }) {
  const [sure, setSure] = useState(false);
  return (
    <>
      <p className="fv-dim">🌳 Az óriásfa magot szór: ezen és a szomszédos parcelláidon ingyen nő újra az erdő. Ha kivágod, egyszer {money(GIANT_WORTH)} jár érte.</p>
      <button type="button" className="fv-main mlv-red" onClick={() => (sure ? onFell() : setSure(true))}>
        {sure ? `Biztos? Kivágom · +${money(GIANT_WORTH)}` : '🪓 Az óriásfa kivágása'}
      </button>
    </>
  );
}

function WildCard({ mill, p, poor, onBuy, onClose }: { mill: MillSim; p: Plot; poor: boolean; onBuy: () => void; onClose: () => void }) {
  const d = PLOT_TYPES[p.def.type], why = mill.plotProblem(p);
  const wood = p.trees.reduce((a, t) => a + (t.kind ? TREES[t.kind].logs[Math.max(0, t.age < TREES[t.kind].ages[1] ? 0 : t.age < TREES[t.kind].ages[2] ? 1 : 2)] : 0), 0);
  return (
    <Card title={`${d.icon} ${d.label}`} onClose={onClose}>
      <p className="fv-dim">{d.hint}</p>
      <p>
        {p.trees.length} fa, most kb. {Math.round(wood)} rönk.
      </p>
      {why ? (
        <p className="fv-tip is-bad">🔒 {why}</p>
      ) : (
        <button type="button" className="fv-main" disabled={poor} onClick={onBuy}>
          Megveszem · {money(mill.plotPrice(p))}
        </button>
      )}
    </Card>
  );
}

function Machines({ mill, poor, onBuy }: { mill: MillSim; poor: (cost: number) => boolean; onBuy: (id: MachineId) => void }) {
  const boost = mill.lineRate() / Math.max(0.001, machineRate(Math.min(...MACHINES.map((m) => mill.machines[m])))) || 1;
  const least = Math.min(...MACHINES.map((m) => mill.machines[m]));
  return (
    <Card title="⚙️ A fűrészsor gépei">
      <p className="fv-dim">A rönk a tóból mind a négyen átmegy: a leggyengébb dönt.</p>
      {MACHINES.map((id) => {
        const k = mill.machines[id], cost = machinePrice(id, k + 1), why = mill.machineProblem(id);
        return (
          <div key={id} className={`mlv-machine${k === least && least < Math.max(...MACHINES.map((m) => mill.machines[m])) ? ' is-slow' : ''}`} title={MACHINE[id].hint}>
            <span>
              {MACHINE[id].icon} <b>{MACHINE[id].label}</b>
              <small>{k ? `${k}. méret · ${Math.round(machineRate(k) * boost)} rönk / hó` : MACHINE[id].hint}</small>
            </span>
            <button type="button" disabled={!!why || poor(cost)} onClick={() => onBuy(id)}>
              {why ? k >= machineLimit(6) ? 'legnagyobb' : `${k}. szinttől` : <>{k ? 'Nagyobb' : 'Megveszem'}<br />{money(cost)}</>}
            </button>
          </div>
        );
      })}
    </Card>
  );
}

const STEPS: ReadonlyArray<readonly [string, string]> = [
  ['Favágó', 'Vegyél fel egy favágót: van egy érett parcellád'],
  ['Ló', 'Vegyél egy lovat: a tóhoz húzza a rönköket'],
  ['Fűrészsor', 'Vedd meg mind a négy gépet (Gépek)'],
  ['Ültető', 'Vegyél fel egy ültetőt, hogy ne fogyjon el az erdő'],
];

function Report({ r, mill, level, hasStops, onDismiss }: { r: MillReport; mill: MillSim; level: number; hasStops: boolean; onDismiss: (k: CrewKind) => void }) {
  const [open, setOpen] = useState(true);
  const floats = r.haul >= 999, top = Math.max(r.cut, floats ? 0 : r.haul, r.line, r.grow, 1);
  const setup = r.state === 'setup' && r.step < 4;
  const people = CREW_KINDS.filter((k) => mill.crew[k]);
  return (
    <div className={`ui-card fv-report${open ? '' : ' is-shut'}`}>
      <button type="button" className="fv-report__head" onClick={() => setOpen(!open)} title={open ? 'Összecsukás' : 'Kinyitás'}>
        <b>{setup ? 'Indítsd be a fatelepet!' : 'Hogy megy a fatelep?'}</b>
        <span>{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <>
          {setup ? (
            <>
              <p className="fv-dim">Amíg ez a négy nincs meg, nem lesz (vagy hamar elfogy) a deszka.</p>
              <ol className="fv-steps">
                {STEPS.map(([name, text], i) => (
                  <li key={name} className={i < r.step ? 'is-done' : i === r.step ? 'is-now' : ''}>
                    {i < r.step ? '✅' : `${i + 1}.`} {i === r.step ? text : name}
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <>
              <Bar name="🌱 Visszanő" n={r.grow} top={top} tone={r.grow < r.out - 1 ? 'is-slow' : ''} />
              <Bar name="🪓 Favágók bírják" n={r.cut} top={top} tone={r.slow === 'cut' ? 'is-slow' : ''} />
              {floats ? <p className="fv-dim">🌊 Minden rönk a folyón úszik le.</p> : <Bar name="🐎 Szállítás bírja" n={r.haul} top={top} tone={r.slow === 'haul' ? 'is-slow' : ''} />}
              <Bar name="⚙️ Fűrészsor bírja" n={r.line} top={top} tone={r.slow === 'line' ? 'is-slow' : ''} />
              <div className="fv-sum">
                <span>💵 bér: {money(r.wages)} / hó</span>
                <b>🪵 {Math.round(mill.lately)} deszka / hó</b>
              </div>
              <Advice r={r} mill={mill} />
            </>
          )}
          {people.length > 0 && (
            <div className="mlv-crew">
              {people.map((k) => (
                <span key={k} title={`${CREW[k].label}: ${money(CREW[k].wage)} / hó`}>
                  {CREW[k].icon} {mill.crew[k]}
                  <button type="button" title={`Eggyel kevesebb ${CREW[k].label.toLowerCase()} (később ingyen visszahívod)`} onClick={() => onDismiss(k)}>
                    −
                  </button>
                </span>
              ))}
            </div>
          )}
          {!hasStops && <p className="fv-tip is-bad">⚠️ A fatelepnek nincs megállója: építs mellé rakodót vagy vasútállomást.</p>}
          {!setup && level < SKILL_LEVEL && <p className="fv-dim">{level + 1}. szinttől: {level + 1 === HALL_LEVEL ? 'nagy csarnok (+15%), ' : level + 1 === SKILL_LEVEL ? 'gyakorlott emberek (+15%), ' : ''}nagyobb gépek</p>}
        </>
      )}
    </div>
  );
}

function Advice({ r, mill }: { r: MillReport; mill: MillSim }) {
  if (r.fallen) return <p className="fv-tip is-bad">🌪️ {r.fallen} fa kidőlt: a favágók ezekkel kezdik. Több favágóval nem korhadnak el.</p>;
  if (r.state === 'nostop') return null;
  if (r.state === 'full') return <p className="fv-tip is-bad">⚠️ Tele a rakodó: küldj érte több járművet.</p>;
  if (r.cutOff) return <p className="fv-tip is-bad">⚠️ {r.cutOff} parcelláról nincs, ami elvigye a rönköt: oda faszállító autó kell.</p>;
  if (r.state === 'dry') return <p className="fv-tip is-bad">⏳ Nincs vágható fa{r.next !== null ? `, a következő ${within(r.next)}` : ''}. Vegyél még egy parcellát.</p>;
  if (r.short !== null && r.short < 12)
    return (
      <p className={`fv-tip${r.short < WOOD_SOON ? ' is-bad' : ''}`}>
        ⏳ Többet vágsz, mint amennyi nő: {within(r.short)} elfogy a vágható fa. Vegyél új parcellát{mill.owned.length > FIRST_PLOTS.length && !mill.owned.some((p) => isFarBank(p.def)) && !mill.bridge ? ' (a túlparton is van)' : ''} vagy több ültetőt.
      </p>
    );
  const more = { line: `nagyobb géppel: ${MACHINE[r.machine].label.toLowerCase()}`, haul: 'még egy lóval vagy faszállítóval', cut: 'még egy favágóval' }[r.slow];
  return <p className="fv-tip">💡 Többet adna {more}.</p>;
}
