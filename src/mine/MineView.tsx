/**
 * MineView — the inside of a mine over the whole screen: the cutaway of the
 * ground (MineStage in its own Canvas; the map's Canvas rests meanwhile), the
 * tools, and a card telling how much comes up and what holds it back.
 * How a mine works: sim/mine.ts.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  CREW_LEVEL,
  CellType,
  DRILL_PRICE,
  GEAR,
  MAX_INDUSTRY_LEVEL,
  ODDS,
  PLACED,
  REST,
  ROW_M,
  SOON,
  TERRITORY,
  THEME_NAME,
  liftLimit,
  liftPrice,
  liftRate,
  territoryCoal,
  territoryPrice,
  useGame,
  useGameSnapshot,
  useInteriorSnapshot,
  useInteriorStore,
  useProductionVersion,
  useTerrainStore,
  type Feature,
  type Gallery,
  type GameSpeed,
  type Holds,
  type MineReport,
  type MineSide,
  type MineSim,
  type PlacedKind,
  type Theme,
} from '../sim';
import { play } from '../audio/engine';
import { CAMERA_KEYS } from '../factory/FactoryView';
import { GameClock } from '../render/GameCanvas';
import { FrameLimiter, useQuality } from '../render/quality';
import { Pin, placePins, type Pins } from '../ui/Pin';
import { MineStage } from './MineStage';
import { CH, S, clamp, ease, floorOf, mix, placeAt, xAt } from './ground';
import { useMineSound } from './useMineSound';
import '../factory/factory.css';
import './mine.css';

type Tool = 'dig' | PlacedKind | 'drill' | null;
const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.round(Math.abs(n)).toLocaleString('hu-HU')}`;
const metres = (row: number) => `${row > 0 ? '−' : ''}${Math.round(row * ROW_M)} m`;
const months = (m: number) => (m < 1 ? 'kevesebb mint 1 hónap' : `kb. ${Math.round(m)} hónap`);
const TONE: Record<Theme, string> = { clay: '#c9a06d', sand: '#c08d5c', slate: '#767888', crystal: '#8d7daa', hot: '#a85d3e' };
const HOLDS: Record<Holds, string> = { crystal: '💎 kristály', bones: '🦕 őslény', water: '🌊 víz', nothing: '🪨 semmi' };
const OPENING = 2;

export function MineView() {
  const { open } = useInteriorSnapshot();
  const map = useTerrainStore().getMap();
  return open && map.cells[open[0]][open[1]] === CellType.Mine ? <Inside key={open.join()} anchor={open} /> : null;
}

// ---------------------------------------------------------------- 3D

/** Where the camera looks (x, y on the cut face), from how far, and turned how much. */
interface Look {
  x: number;
  y: number;
  far: number;
  az: number;
  el: number;
}
type Place = ReturnType<typeof placeAt>;

interface SceneProps {
  stage: MineStage;
  mine: MineSim;
  look: Look;
  pins: Pins;
  keys: Set<string>;
  building: boolean;
  onPlace: (kind: 'move' | 'down' | 'up', p: Place) => void;
  /** Told the depth looked at (rows), every frame. */
  onDepth: (row: number) => void;
}

const FACE = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.1);

function Scene({ stage, mine, look, pins, keys, building, onPlace, onDepth }: SceneProps) {
  const { camera, size, gl } = useThree();
  const game = useGame();
  const q = useQuality();
  const time = useRef(0);
  /** What is on the screen now: follows `look` softly. */
  const now = useRef<Look | null>(null);
  useEffect(() => () => stage.dispose(), [stage]);
  const eco = q.preset === 'eco', shade = useRef(0);
  useEffect(() => {
    gl.toneMappingExposure = 0.95;
    gl.shadowMap.autoUpdate = !eco;
  }, [gl, eco]);
  /** From this far the whole width of the ground is seen. */
  const wide = useMemo(() => clamp(41 / (0.4617 * (size.width / Math.max(1, size.height))), 38, 90), [size.width, size.height]);
  const first = useRef(true);
  if (first.current) {
    first.current = false;
    look.far = wide;
  }

  const aim = (l: Look) => {
    camera.position.set(l.x + Math.sin(l.az) * Math.cos(l.el) * l.far, l.y + Math.sin(l.el) * l.far, Math.cos(l.az) * Math.cos(l.el) * l.far);
    camera.lookAt(l.x, l.y, 0);
    camera.updateMatrixWorld();
  };

  useFrame((_, dt) => {
    const step = Math.min(dt, 0.1);
    time.current += step;
    const u = clamp((time.current - 0.3) / OPENING);
    if (keys.size) {
      const f = (keys.has('up') ? 1 : 0) - (keys.has('down') ? 1 : 0), r = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0);
      look.x += r * step * look.far * 0.45;
      look.y += f * step * look.far * 0.45;
    }
    look.far = clamp(look.far, 9, wide * 1.15);
    look.x = clamp(look.x, -14, 14);
    look.y = clamp(look.y, -mine.owned * CH - 3, 3);
    look.az = clamp(look.az, -0.6, 0.6);
    look.el = clamp(look.el, -0.1, 0.55);
    const n = (now.current ??= { ...look }), k = 1 - Math.exp(-step * 11);
    for (const key of ['x', 'y', 'far', 'az', 'el'] as const) n[key] = mix(n[key], look[key], k);
    const e = 1 - ease(u);
    aim({ x: n.x, y: n.y + e * 2, far: n.far * (1 + e * 0.35), az: n.az + e * 0.35, el: n.el + e * 0.12 });
    stage.frame(dt, game.getSpeed(), u, n.y);
    if ((shade.current -= dt) <= 0) {
      shade.current = 0.15;
      if (eco) gl.shadowMap.needsUpdate = true;
    }
    placePins(pins, camera, size, u >= 1);
    onDepth(Math.max(0, -n.y / S));
  });

  useEffect(() => {
    const el = gl.domElement, ray = new THREE.Raycaster(), hit = new THREE.Vector3();
    const point = (e: MouseEvent): THREE.Vector3 | null => {
      const r = el.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
      return ray.ray.intersectPlane(FACE, hit);
    };
    const at = (e: MouseEvent): Place => {
      const p = point(e);
      return p && placeAt(p.x, p.y);
    };
    let drag: { x: number; y: number; turn: boolean; far: number } | null = null, pressed = false;
    const move = (e: PointerEvent) => {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y, per = (look.far * 0.4617) / el.clientHeight;
        drag = { ...drag, x: e.clientX, y: e.clientY, far: drag.far + Math.hypot(dx, dy) };
        if (drag.turn) {
          look.az -= dx * 0.004;
          look.el += dy * 0.004;
        } else {
          look.x -= dx * per;
          look.y += dy * per;
        }
      }
      onPlace('move', at(e));
    };
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      if (e.button === 0 && building) {
        pressed = true;
        onPlace('down', at(e));
      } else drag = { x: e.clientX, y: e.clientY, turn: e.button === 2, far: 0 };
    };
    const up = (e: PointerEvent) => {
      if (pressed || (drag && !drag.turn && drag.far < 6)) onPlace('up', at(e));
      drag = null;
      pressed = false;
    };
    const leave = () => onPlace('move', null);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      // Towards the pointer.
      const p = point(e), was = look.far;
      look.far = clamp(was * Math.exp(clamp(e.deltaY, -80, 80) * 0.0022), 9, wide * 1.15);
      if (p) {
        const m = 1 - look.far / was;
        look.x += (p.x - look.x) * m;
        look.y += (p.y - look.y) * m;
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
  }, [gl, camera, look, wide, building, onPlace]);

  return <primitive object={stage.root} />;
}

// ---------------------------------------------------------------- the view

/** The lane nearest to a row. */
const laneBy = (mine: MineSim, row: number) => {
  const lanes = mine.lanes();
  return lanes.reduce((a, r) => (Math.abs(r - row) < Math.abs(a - row) ? r : a), lanes[0]);
};

function Inside({ anchor }: { anchor: readonly [number, number] }) {
  const store = useInteriorStore();
  const prod = store.production;
  const map = useTerrainStore().getMap();
  const game = useGame();
  const snap = useGameSnapshot();
  const q = useQuality();
  useProductionVersion();
  const mine = prod.mine(map, anchor);
  useSyncExternalStore(mine.subscribe, mine.getVersion);
  const eco = q.preset === 'eco';
  const stage = useMemo(() => new MineStage(mine, eco), [mine, eco]);
  const [pins] = useState<Pins>(() => new Set());
  const [keys] = useState(() => new Set<string>());
  const [look] = useState<Look>(() => ({ x: 0, y: -3.2, far: 46, az: 0.1, el: 0.13 }));
  useMineSound(mine, stage);

  const [tool, setTool] = useState<Tool>(null);
  const [hover, setHover] = useState<Place>(null);
  /** The gallery being drawn: its lane stays, only its length follows the pointer. */
  const [drawn, setDrawn] = useState<{ side: MineSide; row: number } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const depth = useRef<HTMLDivElement>(null), deep = useRef<HTMLDivElement>(null);
  const [viewed, setViewed] = useState(0);

  const level = prod.industry(anchor).level;
  // (It may have been opened before its first step in time.)
  mine.setLevel(level);
  const hasStops = (map.stations ?? []).some((s) => s.anchor[0] === anchor[0] && s.anchor[1] === anchor[1]);
  const report = mine.report();
  const sel = picked ? (mine.galleries.get(picked) ?? null) : null;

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

  /** The gallery the tool would dig. */
  const plan = (() => {
    if (tool !== 'dig' || !(hover?.side || drawn)) return null;
    const side = drawn?.side ?? hover!.side!;
    if (!drawn && hover!.row >= mine.owned * TERRITORY) return { side, row: hover!.row, to: 0, from: 0, cost: 0, why: 'Ez a terület még nem a tiéd: vedd meg előbb', pocket: null, seam: null };
    const row = drawn?.row ?? laneBy(mine, hover!.row), g = mine.gallery(side, row), from = g ? Math.max(g.goal, g.len) : 0;
    const p = mine.planDig(side, row, hover?.side === side ? hover.cell + 1 : 1);
    return { side, row, from, ...p, why: p.why ?? (poor(p.cost) ? `Nincs rá elég pénz (${money(p.cost)})` : null) };
  })();
  const planKey = plan ? JSON.stringify([plan.side, plan.row, plan.from, plan.why ? plan.from + 1 : plan.to, plan.why ? 'bad' : plan.pocket ? 'find' : 'ok']) : '';
  useEffect(() => {
    if (!planKey) return stage.setGhost(null);
    const [side, row, from, to, tone] = JSON.parse(planKey) as [MineSide, number, number, number, 'ok' | 'bad' | 'find'];
    stage.setGhost({ side, row, from, to, tone });
  }, [stage, planKey]);
  useEffect(() => stage.showGrid(tool === 'dig'), [stage, tool]);

  /** The gallery / pocket under the pointer. */
  const galleryAt = (p: Place): Gallery | null => {
    if (!p?.side) return null;
    const near = [...mine.galleries.values()].filter((g) => g.side === p.side && p.cell < Math.max(g.goal, g.len) + 4 && p.row <= g.row && p.row >= g.row - 1);
    return near.sort((a, b) => a.row - b.row)[0] ?? null;
  };
  const pocketAt = (p: Place): Feature | null =>
    p?.side && p.row < mine.owned * TERRITORY
      ? (mine.ground(Math.floor(p.row / TERRITORY)).features.find((f) => f.kind === 'pocket' && f.side === p.side && Math.abs(p.row - f.row + 0.25) <= 1 && p.cell >= f.a - 1 && p.cell <= f.a + f.n && !mine.isOpen(f)) ?? null)
      : null;
  const over = tool !== 'dig' && tool !== 'drill' ? galleryAt(hover) : null;
  const overPocket = tool === 'drill' ? pocketAt(hover) : null;
  const placing = tool && tool !== 'dig' && tool !== 'drill' ? tool : null;
  const why = placing && over ? mine.addProblem(placing, over) : null;
  const mark = tool === 'drill' ? overPocket : (over ?? sel);
  const markKey = mark
    ? JSON.stringify('id' in mark ? [mark.side, mark.row, mark.a, mark.a + mark.n, mark.high, 'on'] : [mark.side, mark.row, 0, Math.max(mark.goal, mark.len, 1), 1, !placing ? 'on' : why ? 'bad' : 'drop'])
    : '';
  useEffect(() => {
    if (!markKey) return stage.setPick(null);
    const [side, row, from, to, high, tone] = JSON.parse(markKey) as [MineSide, number, number, number, number, 'on' | 'drop' | 'bad'];
    stage.setPick({ side, row, from, to, high, tone });
  }, [stage, markKey]);

  // ------------------------------------------------------------ pointer
  const pointer = useRef<SceneProps['onPlace']>(() => {});
  pointer.current = (kind, p) => {
    if (kind === 'move') {
      setHover((h) => (h && p && h.side === p.side && h.row === p.row && h.cell === p.cell ? h : p));
      return;
    }
    if (kind === 'down') {
      if (tool === 'dig' && p?.side && p.row < mine.owned * TERRITORY) setDrawn({ side: p.side, row: laneBy(mine, p.row) });
      return;
    }
    if (tool === 'dig') {
      setDrawn(null);
      if (!plan) return;
      if (plan.why) play('warn', { gap: 0.5 });
      else pay(plan.cost, () => mine.dig(plan.side, plan.row, plan.to), 'dig');
    } else if (tool === 'drill') {
      const f = pocketAt(p);
      if (!f || mine.drillProblem(f)) play('warn', { gap: 0.5 });
      else pay(DRILL_PRICE, () => mine.drill(f), 'dig');
    } else if (placing) {
      const g = galleryAt(p);
      if (!g || mine.addProblem(placing, g)) play('warn', { gap: 0.5 });
      else pay(mine.priceOf(placing), () => mine.add(placing, g), 'clack');
    } else {
      const g = galleryAt(p);
      setPicked(g ? `${g.side}${g.row}` : null);
    }
  };
  const onPlace = useCallback<SceneProps['onPlace']>((k, p) => pointer.current(k, p), []);
  const onDepth = useCallback((row: number) => {
    if (depth.current) depth.current.textContent = row < 1 ? 'Felszín' : metres(row);
    if (deep.current) deep.current.style.opacity = String(clamp((row - 6) / 8));
    setViewed((v) => (v === Math.floor(row / TERRITORY) ? v : Math.floor(row / TERRITORY)));
  }, []);

  // ------------------------------------------------------------ tools
  const pick = (t: Tool) => {
    setDrawn(null);
    setPicked(null);
    setTool((was) => (was === t ? null : t));
  };
  const nextLift = liftPrice(mine.lift + 1), liftMax = mine.lift >= liftLimit(level);
  const ground = territoryPrice(mine.owned);
  const buyGround = () =>
    pay(ground, () => {
      mine.buyTerritory();
      look.y = -(mine.owned - 0.55) * CH;
    });
  const dock: Array<{ id: string; icon: string; label: string; cost: string; hint: string; tool?: Tool; act?: () => void; off?: boolean; next?: boolean }> = [
    { id: 'dig', tool: 'dig', icon: '⛏️', label: 'Járat', cost: 'húzd', hint: 'Járat ásása az aknától a telepig (az akna magától mélyül hozzá)', next: report.step === 0 },
    ...PLACED.map((k) => {
      const d = GEAR[k], n = mine.store[k] ?? 0, locked = level < (d.level ?? 1);
      return {
        id: k, tool: k as Tool, icon: k === 'miner' ? '👷' : d.icon, label: d.label, hint: d.hint, off: locked,
        cost: locked ? `${d.level}. szinttől` : n ? `${n} raktárban` : money(d.cost),
        next: (report.step === 1 && k === 'miner') || (report.step === 2 && k === 'cart'),
      };
    }),
    { id: 'lift', icon: '🛗', label: mine.lift ? `Kas (${mine.lift}.)` : 'Kas', cost: liftMax ? `${level + 1}. szinttől` : money(nextLift), hint: `Felhozza a szenet az aknán${mine.lift ? ` · most max. ${Math.round(report.lift)}, erősebb kassal ${Math.round(liftRate(mine.lift + 1, 1) * (report.lift / liftRate(mine.lift, 1)))} / hó` : ''}`, act: () => pay(nextLift, () => mine.raiseLift()), off: liftMax, next: report.step === 3 },
    { id: 'pump', icon: '💧', label: `Szivattyú${mine.pumps ? ` (${mine.pumps})` : ''}`, cost: mine.store.pump ? `${mine.store.pump} raktárban` : money(GEAR.pump.cost), hint: `${GEAR.pump.hint} Most ${mine.pumpsNeeded()} kell a szárazon tartáshoz.`, act: () => pay(mine.priceOf('pump'), () => mine.addPump()), next: report.state === 'flood' || (report.state === 'alarm' && !mine.pumps) },
    { id: 'rest', icon: REST.icon, label: REST.label, cost: mine.rest ? 'kész' : money(REST.cost), hint: REST.hint, act: () => pay(REST.cost, () => mine.addRest()), off: mine.rest },
    { id: 'drill', tool: 'drill', icon: '🔩', label: 'Próbafúrás', cost: money(DRILL_PRICE), hint: 'Megmondja, mire van esély egy ismeretlen üregben (❓), mielőtt beleásol' },
  ];

  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    // Pause and speed work as on the map; every other key is for the mine.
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
      if (drawn) setDrawn(null);
      else if (tool) setTool(null);
      else if (sel) setPicked(null);
      else close();
    } else if (e.code === 'KeyV') pick(null);
    else if (/^(Digit[0-9]|Backquote)$/.test(e.code)) {
      const d = dock[e.code === 'Backquote' || e.code === 'Digit0' ? 9 : Number(e.code.slice(5)) - 1];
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
  const [seen, setSeen] = useState(() => mine.news.reduce((a, n) => Math.max(a, n.id), 0));
  const news = mine.news.find((n) => n.id > seen) ?? null;
  const newsId = news?.id;
  useEffect(() => {
    if (!newsId) return;
    const id = setTimeout(() => setSeen(newsId), 6500);
    return () => clearTimeout(id);
  }, [newsId]);

  // ------------------------------------------------------------ another mine's size
  const like = Math.max(0, ...prod.mineList().filter((m) => m.mine !== mine).map((m) => m.mine.report().out));
  const copyPrice = like > 1 && report.out < like * 0.6 ? mine.settlePrice(like, level) : 0;

  const hint = plan
    ? plan.why
      ? `⛔ ${plan.why}`
      : `${metres(plan.row + 1)} · ${money(plan.cost)}${plan.seam ? ` · eléri a telepet: ${Math.round(mine.left(plan.seam))} szén` : ''}${plan.pocket ? ' · ❓ ismeretlen üregbe ásol: lehet kincs, lehet víz' : ''}${mine.pumpsNeeded(Math.max(mine.shaftGoal, plan.row + 1)) > mine.pumps ? ` · 💧 ilyen mélyen ${mine.pumpsNeeded(Math.max(mine.shaftGoal, plan.row + 1))} szivattyú kell` : ''}`
    : placing
      ? why
        ? `⛔ ${why}`
        : `${over ? 'Kattints: ide kerül' : GEAR[placing].hint} · ${mine.priceOf(placing) ? money(GEAR[placing].cost) : 'ingyen, a raktárból'} · Esc: vége`
      : tool === 'dig'
        ? 'Húzd ki a járatot az aknától a széntelepig · Esc: vége'
        : tool === 'drill'
          ? overPocket && mine.drillProblem(overPocket)
            ? `⛔ ${mine.drillProblem(overPocket)}`
            : `Kattints egy ismeretlen üregre (❓): megtudod az esélyeket · ${money(DRILL_PRICE)} · Esc: vége`
          : 'Húzás: mozgás · görgő: zoom · W / S: le és fel · kattints egy járatra: ki dolgozik ott';

  const bands = [viewed - 1, viewed, viewed + 1, viewed + 2].filter((t) => t >= 0 && t <= mine.owned);

  return (
    <div className={`ui fv mnv${leaving ? ' is-leaving' : ''}${mine.alarm ? ' is-alarm' : ''}`} onContextMenu={(e) => e.preventDefault()}>
      <div className="mnv-deep" ref={deep} />
      <Canvas
        className="fv-canvas"
        frameloop={q.fps > 0 ? 'demand' : 'always'}
        dpr={q.dpr}
        shadows="soft"
        camera={{ position: [6, 4, 46], fov: 26, near: 0.5, far: 220 }}
        style={{ position: 'absolute', inset: 0, cursor: tool ? 'crosshair' : 'default' }}
      >
        {q.fps > 0 && <FrameLimiter fps={q.fps} />}
        <GameClock />
        <Scene stage={stage} mine={mine} look={look} pins={pins} keys={keys} building={tool !== null} onPlace={onPlace} onDepth={onDepth} />
      </Canvas>
      <div className="fv-vignette" />

      <div className="fv-pins">
        {bands.filter((t) => t < mine.owned).flatMap((t) => mine.ground(t).features.map((f) => <Thing key={f.id} pins={pins} mine={mine} f={f} />))}
        {viewed >= mine.owned - 2 && <NextGround key={mine.owned} pins={pins} mine={mine} price={ground} poor={poor(ground)} onBuy={buyGround} />}
        {sel && !tool && (
          <GalleryCard
            key={picked}
            pins={pins}
            mine={mine}
            g={sel}
            poor={poor}
            onAdd={(k) => pay(mine.priceOf(k), () => mine.add(k, sel), 'clack')}
            onRemove={(k) => mine.remove(k, sel) && play('clack', { gain: 0.6 })}
            onRepair={() => pay(mine.repairCost(sel), () => mine.repair(sel))}
          />
        )}
      </div>

      <div className="ui-card fv-top">
        <b>⛏️ A bánya mélye</b>
        <span className="fv-level" title="A bánya szintje: nő, ha elviszed, amit felhoz. Magasabb szinten jobb gépek jönnek.">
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

      <div className="ui-card mnv-depth">
        <div className="mnv-depth__now" ref={depth} />
        {bands.map((t) => (
          <button
            key={t}
            type="button"
            className={t === viewed ? 'is-on' : ''}
            style={{ '--tone': t < mine.owned ? TONE[mine.ground(t).theme] : '#4e4652' } as React.CSSProperties}
            onClick={() => (look.y = t === 0 ? -3.2 : -(t + 0.45) * CH)}
          >
            {t < mine.owned ? THEME_NAME[mine.ground(t).theme] : '🔒 Új terület'}
            <small>{metres(t * TERRITORY)}</small>
          </button>
        ))}
      </div>

      {news && (
        <div className={`mnv-news is-${news.tone}`} key={news.id}>
          {news.icon} {news.text}
        </div>
      )}

      <Report r={report} mine={mine} level={level} hasStops={hasStops} copy={copyPrice} like={like} poor={poor(copyPrice)} onCopy={() => pay(copyPrice, () => mine.settle(like))} />

      <div className="fv-bottom">
        <div className={`fv-hint${hint.startsWith('⛔') ? ' is-bad' : ''}`}>{hint}</div>
        <div className="ui-dock fv-dock">
          {dock.map((d, i) => (
            <button
              key={d.id}
              type="button"
              className={`fv-tool${d.tool && tool === d.tool ? ' is-on' : ''}${d.next && !(d.tool && tool === d.tool) ? ' is-next' : ''}`}
              disabled={d.off}
              onClick={d.act ?? (() => pick(d.tool ?? null))}
              title={`${d.label} (${(i + 1) % 10}): ${d.hint}`}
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

/** Over a seam: what is left of it; over a pocket: what may be in it. */
function Thing({ pins, mine, f }: { pins: Pins; mine: MineSim; f: Feature }) {
  const at = useMemo(() => new THREE.Vector3((xAt(f.side, f.a) + xAt(f.side, f.a + f.n)) / 2, floorOf(f.row) + f.high * S - 0.1, 0.3), [f]);
  if (f.kind === 'seam') {
    const left = Math.round(mine.left(f));
    if (left < 1) return null;
    const g = mine.gallery(f.side, f.row), r = g && mine.face(g) === f ? mine.galleryReport(g) : null;
    return (
      <Pin pins={pins} at={at} className={r?.why ? 'is-bad' : r?.months && r.months < SOON ? 'is-bad' : 'mnv-pin-soft'}>
        🪨 {left} szén{r?.why ? ` · ⚠️ ${r.why.split(':')[0].toLowerCase()}` : r?.months ? ` · ${months(r.months)}` : ''}
      </Pin>
    );
  }
  if (mine.isOpen(f)) return null;
  return (
    <Pin pins={pins} at={at} className="mnv-pin-soft">
      {mine.isDrilled(f) && f.odds ? (
        <>
          {ODDS[f.odds].label}
          <br />
          {(Object.entries(ODDS[f.odds].odds) as Array<[Holds, number]>).filter(([, p]) => p).map(([h, p]) => `${HOLDS[h]} ${p}%`).join(' · ')}
        </>
      ) : (
        '❓ ismeretlen üreg'
      )}
    </Pin>
  );
}

function NextGround({ pins, mine, price, poor, onBuy }: { pins: Pins; mine: MineSim; price: number; poor: boolean; onBuy: () => void }) {
  const t = mine.owned, at = useMemo(() => new THREE.Vector3(5, -t * CH - 1.6, 0.3), [t]);
  return (
    <Pin pins={pins} at={at} className="fv-pin--card">
      <b>
        🔒 Új terület: {metres(t * TERRITORY)} … {metres((t + 1) * TERRITORY)}
      </b>
      <small>{territoryCoal(t).toLocaleString('hu-HU')} szén a kutatók szerint, és ismeretlen üregek</small>
      <button type="button" className="fv-main" disabled={poor} onClick={onBuy}>
        Megveszem · {money(price)}
      </button>
    </Pin>
  );
}

interface CardProps {
  pins: Pins;
  mine: MineSim;
  g: Gallery;
  poor: (cost: number) => boolean;
  onAdd: (k: PlacedKind) => void;
  onRemove: (k: PlacedKind) => void;
  onRepair: () => void;
}
function GalleryCard({ pins, mine, g, poor, onAdd, onRemove, onRepair }: CardProps) {
  const r = mine.galleryReport(g), mend = mine.repairCost(g), mid = Math.round(Math.max(1, g.len) / 2);
  const at = useMemo(() => new THREE.Vector3(xAt(g.side, mid), floorOf(g.row) + S * 1.1, 0.3), [g, mid]);
  const goes = r.seam ? null : mine.next(g.side, g.row);
  return (
    <Pin pins={pins} at={at} className="fv-pin--card">
      <b>
        Járat · {metres(g.row + 1)}
        {r.seam && ` · 🪨 ${Math.round(r.left)} szén`}
      </b>
      <small>
        {g.len < g.goal - 1e-6
          ? '⛏️ Ássák…'
          : r.seam
            ? `Kivágnak ${Math.round(r.cut)}, elvisznek ${Math.round(r.haul)} / hó${r.months ? ` · ${months(r.months)}ra elég` : ''}`
            : goes
              ? goes.kind === 'seam'
                ? 'Még nem éri el a telepet: ásd tovább'
                : 'Tovább ásva egy ismeretlen üreg jön'
              : 'Itt már nincs mit kifejteni'}
      </small>
      {r.why && <small className="fv-tip is-bad">⚠️ {r.why}</small>}
      <div className="mnv-gear">
        {PLACED.map((k) => {
          const no = mine.addProblem(k, g), cost = mine.priceOf(k);
          if (no && !g[k]) return null;
          return [
            <span key="n">
              {k === 'miner' ? '👷' : GEAR[k].icon} {GEAR[k].label} <i>{no ? '' : cost ? money(cost) : 'raktárból'}</i>
            </span>,
            <button key="-" type="button" disabled={!g[k]} title="Vissza a raktárba (később ingyen lerakhatod)" onClick={() => onRemove(k)}>
              −
            </button>,
            <b key="c">{g[k]}</b>,
            <button key="+" type="button" disabled={!!no || poor(cost)} title={no ?? GEAR[k].hint} onClick={() => onAdd(k)}>
              +
            </button>,
          ];
        })}
      </div>
      {mend > 0 && (
        <button type="button" className="fv-main" disabled={poor(mend) || r.flooded} onClick={onRepair}>
          🔧 Javítás · {money(mend)}
        </button>
      )}
    </Pin>
  );
}

// ---------------------------------------------------------------- how the mine does

const STEPS = [
  ['Járat', 'Válaszd a ⛏️ Járatot, és kattints a széntelep elejére, jobbra az aknától.'],
  ['Bányászok', 'Tegyél 👷 bányászt a járatba (kettő jó kezdet).'],
  ['Csille', 'Kell egy 🛒 csille, ami az aknához viszi a szenet.'],
  ['Kas', 'Vedd meg a 🛗 kast: az hozza fel a szenet.'],
] as const;
const PERKS = [
  [3, '🚂 mozdony (2× annyi csille)'],
  [4, '🚜 fejtőgép'],
  [CREW_LEVEL, '⭐ tapasztalt csapat (+15%)'],
] as const;

function Report({ r, mine, level, hasStops, copy, like, poor, onCopy }: { r: MineReport; mine: MineSim; level: number; hasStops: boolean; copy: number; like: number; poor: boolean; onCopy: () => void }) {
  const [open, setOpen] = useState(true);
  const bars = [
    ['cut', '👷 Fejtés', r.cut],
    ['haul', '🛒 Csillék', r.haul],
    ['lift', '🛗 Kas', r.lift],
  ] as const;
  const top = Math.max(r.cut, r.haul, r.lift, 1), next = PERKS.find(([l]) => l > level);
  const stored = PLACED.filter((k) => mine.store[k]).map((k) => `${mine.store[k]} ${GEAR[k].label.toLowerCase()}`);
  const setup = r.state === 'setup';
  return (
    <div className={`ui-card fv-report${open ? '' : ' is-shut'}`}>
      <button type="button" className="fv-report__head" onClick={() => setOpen(!open)} title={open ? 'Összecsukás' : 'Kinyitás'}>
        <b>{setup ? 'Nyisd meg a bányát!' : 'Hogy megy a bánya?'}</b>
        <span>{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <>
          {setup ? (
            <>
              <p className="fv-dim">Amíg ez a négy nincs meg, nem jön fel szén.</p>
              <ol className="mnv-steps">
                {STEPS.map(([name, text], i) => (
                  <li key={name} className={i < r.step ? 'is-done' : i === r.step ? 'is-now' : ''}>
                    {i < r.step ? '✅' : `${i + 1}.`} {i === r.step ? text : name}
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <>
              {bars.map(([k, name, n]) => (
                <div key={k} className="fv-cap">
                  <span>{name}</span>
                  <b>{Math.round(n)} / hó</b>
                  <div>
                    <i style={{ width: `${(n / top) * 100}%` }} className={r.slow === k ? 'is-slow' : ''} />
                  </div>
                </div>
              ))}
              <div className="fv-sum">
                <span>
                  💵 bér, gépek: {money(r.wages)} / hó
                </span>
                <b>🪨 {Math.round(r.out)} / hó</b>
              </div>
              <Advice r={r} mine={mine} />
            </>
          )}
          {copy > 0 && (
            <button type="button" className="fv-main" disabled={poor} onClick={onCopy} title="Megépíti a legkönnyebben elérhető telepeken">
              ✨ Legyen akkora, mint a másik bányád ({Math.round(like)} / hó) · {money(copy)}
            </button>
          )}
          {stored.length > 0 && <p className="fv-dim">📦 Raktárban, ingyen lerakható: {stored.join(', ')}</p>}
          {!hasStops && <p className="fv-tip is-bad">⚠️ A bányának nincs megállója: építs mellé rakodót vagy vasútállomást.</p>}
          {next && !setup && (
            <p className="fv-dim">
              {next[0]}. szinttől: {next[1]}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function Advice({ r, mine }: { r: MineReport; mine: MineSim }) {
  if (r.state === 'alarm') return <p className="fv-tip is-bad">🌊 Riadó! {mine.pumps ? `${mine.pumps} szivattyú dolgozik: többel hamarabb kész.` : 'Vegyél szivattyút, addig áll a munka.'}</p>;
  if (r.state === 'flood') return <p className="fv-tip is-bad">💧 Emelkedik a víz: {r.pumpsNeeded} szivattyú kell, most {mine.pumps} van.</p>;
  if (r.state === 'nostop') return null;
  if (r.state === 'full') return <p className="fv-tip is-bad">⚠️ Tele a rakodó: küldj érte több járművet.</p>;
  if (r.digging < 1) return r.coming ? <p className="fv-tip">⛏️ Ássák az utat a telephez.</p> : <p className="fv-tip is-bad">⚠️ Most sehol nem fejtenek szenet: áss egy új telephez{r.left < 1 ? ', előbb vegyél új területet' : ''}.</p>;
  if (r.months !== null && r.months < SOON)
    return (
      <p className="fv-tip is-bad">
        ⏳ A fejtett telepek {months(r.months)}ra elegendők. {r.left - r.digging > 50 ? 'Kezdj el ásni a következőhöz.' : 'Nincs több telep: vegyél új területet lent.'}
      </p>
    );
  const more = { lift: 'erősebb kassal', haul: 'több csillével', cut: 'több bányásszal' }[r.slow];
  return (
    <p className="fv-tip">
      💡 Többet adna {more}.{r.months !== null && ` A fejtett telepek még ${months(r.months)}ig tartanak.`}
    </p>
  );
}
