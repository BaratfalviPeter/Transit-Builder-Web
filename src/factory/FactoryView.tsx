/**
 * FactoryView — the inside of a factory over the whole screen: the 3D hall
 * (FactoryStage in its own Canvas; the map's Canvas rests meanwhile), the
 * building tools, and a card telling how the line does and what holds it back.
 * What is built and how it runs: sim/factory.ts.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as Orbit } from 'three-stdlib';
import {
  MACHINES,
  MAX_INDUSTRY_LEVEL,
  PIECES,
  PORT,
  STARTER,
  STATION_CAPACITY,
  cornerFor,
  costOf,
  isMachine,
  pieceProblem,
  portOf,
  stopGivesOut,
  useGame,
  useGameSnapshot,
  useInteriorSnapshot,
  useInteriorStore,
  useProductionVersion,
  useTerrainStore,
  type FactoryFloor,
  type FloorReport,
  type GameSpeed,
  type MachineKind,
  type Piece,
  type PieceKind,
  type Rot,
} from '../sim';
import { play } from '../audio/engine';
import { GameClock } from '../render/GameCanvas';
import { FrameLimiter, useQuality } from '../render/quality';
import { BAY_AT, FactoryStage, PLANKS_AT, labelOver, pieceOn, tileAt, worldAt } from './FactoryStage';
import { T } from './hall';
import { useFactorySound } from './useFactorySound';
import './factory.css';

type Tool = PieceKind | 'remove' | null;
type Draft = Omit<Piece, 'id'>;
const TOOLS = Object.keys(PIECES) as PieceKind[];
const SHORT: Partial<Record<PieceKind, string>> = { sofa: 'Pihenő', lamp: 'Lámpa' };
const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.round(Math.abs(n)).toLocaleString('hu-HU')}`;
/** Seconds the roof takes to come off, and the camera to arrive. */
const OPENING = 1.9;

export function FactoryView() {
  const { open } = useInteriorSnapshot();
  return open ? <Hall key={open.join()} anchor={open} /> : null;
}

// ---------------------------------------------------------------- 3D

/** Labels pinned over places of the hall. */
type Pins = Set<{ el: HTMLElement; at: THREE.Vector3 }>;
function Pin({ pins, at, children, className = '' }: { pins: Pins; at: THREE.Vector3; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const pin = { el: ref.current, at };
    pins.add(pin);
    return () => void pins.delete(pin);
  }, [pins, at]);
  return (
    <div ref={ref} className={`fv-pin ${className}`}>
      {children}
    </div>
  );
}

interface SceneProps {
  stage: FactoryStage;
  anchor: readonly [number, number];
  pins: Pins;
  /** Keys held for moving the camera. */
  keys: Set<string>;
  building: boolean;
  /** Pieces the pointer looks for (choosing, pulling down); null: it goes by the floor's tiles. */
  seek: FactoryFloor | null;
  onTile: (kind: 'move' | 'down' | 'click', tile: [number, number] | null) => void;
}

const HOME = { target: new THREE.Vector3(-0.2, 0.3, 0.8), from: new THREE.Vector3(0.55, 0.62, 0.6).normalize() };

function Scene({ stage, anchor, pins, keys, building, seek, onTile }: SceneProps) {
  const { camera, size, gl } = useThree();
  const prod = useInteriorStore().production;
  const terrain = useTerrainStore();
  const game = useGame();
  const q = useQuality();
  const controls = useRef<Orbit>(null);
  const time = useRef(0);
  useEffect(() => () => stage.dispose(), [stage]);
  useEffect(() => {
    gl.toneMappingExposure = 0.95;
  }, [gl]);
  // Weak graphics: the shadows only follow a few times a second.
  const eco = q.preset === 'eco';
  const shade = useRef(0);
  useEffect(() => {
    gl.shadowMap.autoUpdate = !eco;
  }, [gl, eco]);

  /** Far enough to see the whole hall on this screen. */
  const far = useMemo(() => 32 * Math.max(1, 1.65 / (size.width / Math.max(1, size.height))), [size.width, size.height]);

  useFrame((_, dt) => {
    const step = Math.min(dt, 0.1);
    time.current += step;
    const u = Math.min(1, Math.max(0, time.current - 0.25) / OPENING);
    const map = terrain.getMap();
    let goods = 0;
    for (const st of map.stations ?? []) if (st.anchor[0] === anchor[0] && st.anchor[1] === anchor[1]) goods += prod.stationTotal(st.id);
    stage.frame(dt, game.getSpeed(), u, { planks: prod.planksAt(map, anchor), goods, level: prod.industry(anchor).level });
    if ((shade.current -= dt) <= 0) {
      shade.current = 0.15;
      if (eco) gl.shadowMap.needsUpdate = true;
    }
    const c = controls.current;
    if (u < 1) {
      // Swing in from further away.
      const k = 1 - (1 - u) ** 3, a = (1 - k) * 0.5;
      const dir = HOME.from.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
      camera.position.copy(HOME.target).addScaledVector(dir, far * (1.45 - 0.45 * k));
      camera.lookAt(HOME.target);
      c?.target.copy(HOME.target);
    } else if (c && keys.size) {
      const v = new THREE.Vector3().subVectors(c.target, camera.position).setY(0).normalize();
      const side = new THREE.Vector3(-v.z, 0, v.x);
      const f = (keys.has('up') ? 1 : 0) - (keys.has('down') ? 1 : 0), r = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0);
      const move = v.multiplyScalar(f).add(side.multiplyScalar(r)).multiplyScalar(step * camera.position.distanceTo(c.target) * 0.7);
      c.target.add(move);
      camera.position.add(move);
    }
    if (c) {
      // Not away from the hall.
      const was = c.target.clone();
      c.target.set(THREE.MathUtils.clamp(was.x, -10, 10), THREE.MathUtils.clamp(was.y, 0, 2), THREE.MathUtils.clamp(was.z, -7, 9));
      camera.position.add(c.target.clone().sub(was));
    }
    camera.updateMatrixWorld();
    for (const { el, at } of pins) {
      const p = at.clone().project(camera);
      el.style.transform = `translate(-50%, -100%) translate(${((p.x + 1) / 2) * size.width}px, ${((1 - p.y) / 2) * size.height}px)`;
      el.style.opacity = u < 1 ? '0' : '1';
    }
  });

  // Pointer → tile of the floor.
  useEffect(() => {
    const el = gl.domElement, ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -T), hit = new THREE.Vector3();
    let down: [number, number] | null = null;
    const at = (e: PointerEvent): [number, number] | null => {
      const r = el.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
      const p = seek && pieceOn(ray.ray, seek.pieces);
      if (p) return [p.x, p.z];
      return ray.ray.intersectPlane(plane, hit) ? tileAt(hit.x, hit.z) : null;
    };
    const move = (e: PointerEvent) => onTile('move', at(e));
    const press = (e: PointerEvent) => {
      if (e.button !== 0) return;
      down = [e.clientX, e.clientY];
      onTile('down', at(e));
    };
    const click = (e: PointerEvent) => {
      if (e.button === 0 && down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) onTile('click', at(e));
      down = null;
    };
    const leave = () => onTile('move', null);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerdown', press);
    el.addEventListener('pointerup', click);
    el.addEventListener('pointerleave', leave);
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerdown', press);
      el.removeEventListener('pointerup', click);
      el.removeEventListener('pointerleave', leave);
    };
  }, [gl, camera, seek, onTile]);

  return (
    <>
      <primitive object={stage.root} />
      <OrbitControls
        ref={controls}
        enableDamping
        dampingFactor={0.12}
        minDistance={5}
        maxDistance={far * 1.35}
        maxPolarAngle={1.25}
        // The left button builds, or (without a tool) moves the view.
        mouseButtons={{ LEFT: building ? (-1 as THREE.MOUSE) : THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE }}
        screenSpacePanning={false}
      />
    </>
  );
}

// ---------------------------------------------------------------- laying belts

/** One tile on from `a` towards `b`. */
function stepTo([x, z]: [number, number], [bx, bz]: [number, number]): Array<[number, number]> {
  const dx = bx - x, dz = bz - z;
  const sx: [number, number] = [x + Math.sign(dx), z], sz: [number, number] = [x, z + Math.sign(dz)];
  return (Math.abs(dx) >= Math.abs(dz) ? [sx, sz] : [sz, sx]).filter(([i, j]) => i !== x || j !== z);
}
const dirOf = (a: readonly [number, number], b: readonly [number, number]): Rot => (b[0] > a[0] ? 0 : b[1] > a[1] ? 1 : b[0] < a[0] ? 2 : 3);

/** Belts along `path`; its last one turns towards what it can feed there. */
function beltsOn(floor: FactoryFloor, path: ReadonlyArray<[number, number]>, rot: Rot): Draft[] {
  const n = path.length, [x, z] = path[n - 1];
  let last: Rot = n > 1 ? dirOf(path[n - 2], path[n - 1]) : rot;
  if (n === 1) for (const p of floor.pieces) if (isMachine(p.kind) && portOf(p, 1).join() === `${x},${z}`) last = p.rot;
  if (Math.abs(x - PORT[0]) + Math.abs(z - PORT[1]) === 1) last = dirOf([x, z], PORT);
  for (const p of floor.pieces) if (isMachine(p.kind) && portOf(p, -1).join() === `${x},${z}`) last = p.rot;
  return path.map((t, i) => ({ kind: 'belt', x: t[0], z: t[1], rot: i < n - 1 ? dirOf(t, path[i + 1]) : last }));
}

// ---------------------------------------------------------------- the view

function Hall({ anchor }: { anchor: readonly [number, number] }) {
  const store = useInteriorStore();
  const prod = store.production;
  const terrain = useTerrainStore();
  const game = useGame();
  const snap = useGameSnapshot();
  const q = useQuality();
  useProductionVersion();
  const floor = prod.floor(anchor);
  const pieces = useSyncExternalStore(floor.subscribe, floor.getPieces);
  const eco = q.preset === 'eco';
  const stage = useMemo(() => new FactoryStage(floor, eco), [floor, eco]);
  const [pins] = useState<Pins>(() => new Set());
  const [keys] = useState(() => new Set<string>());
  useFactorySound(floor);

  const [tool, setTool] = useState<Tool>(null);
  const [rot, setRot] = useState<Rot>(0);
  const [hover, setHover] = useState<[number, number] | null>(null);
  const [path, setPath] = useState<Array<[number, number]> | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [leaving, setLeaving] = useState(false);

  const map = terrain.getMap();
  const level = prod.industry(anchor).level;
  const stops = (map.stations ?? []).filter((s) => s.anchor[0] === anchor[0] && s.anchor[1] === anchor[1]);
  const planks = Math.floor(prod.planksAt(map, anchor));
  const goods = stops.reduce((a, s) => a + prod.stationTotal(s.id), 0);
  const room = stops.filter(stopGivesOut).length * STATION_CAPACITY;
  const report = floor.report(planks);
  const sel = pieces.find((p) => p.id === picked) ?? null;

  const close = useCallback(() => {
    setLeaving(true);
    setTimeout(() => store.close(), 220);
  }, [store]);
  useEffect(() => {
    if (snap.bankrupt) store.close();
  }, [snap.bankrupt, store]);

  // ------------------------------------------------------------ changing the layout
  /** Put `next` in place if there is money for it. */
  const apply = (next: readonly Piece[], sound: 'build' | 'demolish' | 'clack' = 'build'): boolean => {
    const cost = costOf(next) - costOf(floor.pieces);
    if (cost > 0 && !game.canAfford(cost)) {
      play('warn', { gap: 0.5 });
      return false;
    }
    floor.set(next);
    if (cost > 0) game.spend(cost);
    else game.refund(-cost);
    play(sound, { gap: 0.06 });
    return true;
  };
  const undo = () => {
    const cost = floor.undoCost();
    if (cost === null || (cost > 0 && !game.canAfford(cost))) return;
    floor.undo();
    if (cost > 0) game.spend(cost);
    else game.refund(-cost);
    play('demolish', { gain: 0.5 });
  };
  const remove = (p: Piece) => apply(floor.pieces.filter((x) => x.id !== p.id), 'demolish');
  const turn = (p: Piece) => {
    const all = floor.turned(p);
    if (!all) play('warn', { gap: 0.5 });
    else if (apply(all, 'clack')) setPicked(all[all.length - 1].id);
  };

  /** What the tool would build at the cursor, and why it can't. */
  const draft = ((): { ps: Draft[]; why: string | null; cost: number } | null => {
    if (!tool || tool === 'remove' || !(hover || path)) return null;
    const at = hover ?? [0, 0];
    let ps: Draft[];
    if (tool === 'belt') ps = beltsOn(floor, path ?? [at], rot);
    else {
      const [x, z] = cornerFor(tool, at[0], at[1], rot);
      ps = [{ kind: tool, x, z, rot }];
    }
    const cost = costOf(floor.with(ps)) - costOf(floor.pieces);
    const why = ps.map((p) => pieceProblem(floor.pieces, p, level)).find(Boolean) ?? (cost > 0 && !game.canAfford(cost) ? 'Nincs rá elég pénz' : null);
    return { ps, why, cost };
  })();
  const draftKey = draft ? JSON.stringify([draft.ps, draft.why]) : '';
  useEffect(() => {
    const [ps, why] = draftKey ? (JSON.parse(draftKey) as [Draft[], string | null]) : [null, null];
    stage.setGhost(ps, !why);
  }, [stage, draftKey]);
  const doomed = tool === 'remove' && hover ? floor.at(hover[0], hover[1]) : null;
  useEffect(() => stage.setPick(doomed ?? sel, !!doomed), [stage, doomed, sel]);
  useEffect(() => stage.showGrid(tool !== null), [stage, tool]);

  // ------------------------------------------------------------ pointer
  const pointer = useRef<SceneProps['onTile']>(() => {});
  /** Pulling pieces down by dragging. */
  const wiping = useRef(false);
  pointer.current = (kind, tile) => {
    if (kind === 'move') {
      setHover((h) => (h && tile && h[0] === tile[0] && h[1] === tile[1] ? h : tile));
      if (path && tile) {
        let next = path;
        for (let guard = 0; guard < 40; guard++) {
          const end = next[next.length - 1];
          if (end[0] === tile[0] && end[1] === tile[1]) break;
          const way: [number, number] | undefined = stepTo(end, tile).find(([x, z]) => !pieceProblem(floor.pieces, { kind: 'belt', x, z, rot: 0 }, level));
          if (!way) break;
          // Going back over itself takes it back.
          const k = next.findIndex(([x, z]) => x === way[0] && z === way[1]);
          next = k >= 0 ? next.slice(0, k + 1) : [...next, way];
        }
        if (next !== path) setPath(next);
      }
      if (wiping.current && tile) {
        const p = floor.at(tile[0], tile[1]);
        if (p?.kind === 'belt') remove(p);
      }
      return;
    }
    if (!tile) return;
    if (kind === 'down') {
      if (tool === 'belt' && !pieceProblem(floor.pieces, { kind: 'belt', x: tile[0], z: tile[1], rot: 0 }, level)) setPath([tile]);
      else if (tool === 'remove') {
        wiping.current = true;
        const p = floor.at(tile[0], tile[1]);
        if (p) remove(p);
      }
      return;
    }
    if (!tool) setPicked(floor.at(tile[0], tile[1])?.id ?? null);
    else if (tool !== 'belt' && tool !== 'remove') {
      if (draft && !draft.why) apply(floor.with(draft.ps));
      else play('warn', { gap: 0.5 });
    }
  };
  const release = useRef(() => {});
  release.current = () => {
    wiping.current = false;
    if (!path) return;
    const ps = beltsOn(floor, path, rot);
    setPath(null);
    if (apply(floor.with(ps), 'clack')) setRot(ps[ps.length - 1].rot);
  };
  useEffect(() => {
    const up = () => release.current();
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, []);
  const onTile = useCallback<SceneProps['onTile']>((k, t) => pointer.current(k, t), []);

  // ------------------------------------------------------------ keys
  const pick = (t: Tool) => {
    setPath(null);
    setPicked(null);
    setTool((was) => (was === t ? null : t));
  };
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    // Pause and speed work as on the map; every other key is for the hall.
    if (e.code === 'Space' || e.code === 'KeyT') return;
    e.stopPropagation();
    const dir = CAMERA_KEYS[e.code];
    if (dir && !e.ctrlKey && !e.metaKey) {
      keys.add(dir);
      return;
    }
    if (e.repeat) return;
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
      e.preventDefault();
      undo();
    } else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (e.code === 'Escape') {
      if (path) setPath(null);
      else if (tool) setTool(null);
      else if (sel) setPicked(null);
      else close();
    } else if (e.code === 'KeyQ' || e.code === 'KeyR') {
      if (sel && !tool) turn(sel);
      else setRot((r) => ((r + 1) % 4) as Rot);
    } else if (e.code === 'KeyB') pick('remove');
    else if (e.code === 'KeyV') pick(null);
    else if ((e.code === 'Delete' || e.code === 'Backspace') && sel) remove(sel);
    else if (/^Digit[1-9]$/.test(e.code)) pick(TOOLS[Number(e.code.slice(5)) - 1]);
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

  const starterCost = costOf(STARTER);
  const spot = report.spot ? `${report.spot.join()}` : '';
  const spotAt = useMemo(() => {
    const [x, z] = spot.split(',').map(Number);
    return worldAt(x || 0, z || 0, 1.15);
  }, [spot]);
  const selAt = useMemo(() => (sel ? labelOver(sel) : null), [sel]);

  const hint = draft?.why
    ? `⛔ ${draft.why}`
    : tool === 'remove'
      ? 'Bontás: kattints arra, ami nem kell (szalagoknál húzhatod is). A teljes árát visszakapod.'
      : tool
        ? `${PIECES[tool].hint.replace(/\.$/, '')}${tool === 'belt' || tool === 'split' || isMachine(tool) ? ' · Q: forgatás' : ''}${draft && draft.cost ? ` · ${draft.cost > 0 ? money(draft.cost) : `visszajár ${money(-draft.cost)}`}` : ''} · Esc: vége`
        : 'Húzás: mozgás · jobb húzás: forgatás · görgő: zoom · kattints egy gépre: mit csinál éppen';

  return (
    <div className={`ui fv${leaving ? ' is-leaving' : ''}`} onContextMenu={(e) => e.preventDefault()}>
      <Canvas
        className="fv-canvas"
        frameloop={q.fps > 0 ? 'demand' : 'always'}
        dpr={q.dpr}
        shadows="soft"
        camera={{ position: [22, 24, 22], fov: 28, near: 0.5, far: 220 }}
        style={{ position: 'absolute', inset: 0, cursor: tool ? 'crosshair' : 'default' }}
      >
        {q.fps > 0 && <FrameLimiter fps={q.fps} />}
        <GameClock />
        <Scene stage={stage} anchor={anchor} pins={pins} keys={keys} building={tool !== null} seek={!tool || tool === 'remove' ? floor : null} onTile={onTile} />
      </Canvas>
      <div className="fv-vignette" />

      <div className="fv-pins">
        <Pin pins={pins} at={PLANKS_AT}>
          🟫 {planks} deszka vár
        </Pin>
        <Pin pins={pins} at={BAY_AT} className={report.state === 'full' ? 'is-bad' : ''}>
          📦 {Math.floor(goods)} / {room} áru vár
        </Pin>
        {report.spot && !tool && (
          <Pin pins={pins} at={spotAt} className="is-bad">
            ⚠️ {report.why}
          </Pin>
        )}
        {sel && selAt && <PieceCard key={sel.id} pins={pins} at={selAt} floor={floor} piece={sel} onTurn={() => turn(sel)} onRemove={() => remove(sel)} />}
      </div>

      <div className="ui-card fv-top">
        <b>⚙️ A gyár belseje</b>
        <span className="fv-level" title="A gyár szintje: nő, ha elviszed, amit termel">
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

      <Report report={report} level={level} hasStops={stops.length > 0} starter={pieces.length ? null : starterCost} poor={!game.canAfford(starterCost)} onStarter={() => apply(floor.with(STARTER))} />

      <div className="fv-bottom">
        <div className={`fv-hint${draft?.why ? ' is-bad' : ''}`}>{hint}</div>
        <div className="ui-dock fv-dock">
          {TOOLS.map((k, i) => {
            const d = PIECES[k], locked = level < (d.level ?? 1);
            return (
              <button key={k} type="button" className={`fv-tool${tool === k ? ' is-on' : ''}`} disabled={locked} onClick={() => pick(k)} title={`${d.label} (${i + 1}): ${d.hint}`}>
                <span className="fv-tool__icon">{d.icon}</span>
                <span>{SHORT[k] ?? d.label}</span>
                <span className="fv-tool__cost">{locked ? `${d.level}. szinttől` : `$${d.cost}`}</span>
              </button>
            );
          })}
          <span className="fv-dock__gap" />
          <button type="button" className="fv-tool" onClick={() => (sel && !tool ? turn(sel) : setRot(((rot + 1) % 4) as Rot))} title="Forgatás (Q)">
            <span className="fv-tool__icon" style={{ transform: `rotate(${rot * 90}deg)` }}>
              ⮕
            </span>
            <span>Forgatás</span>
            <span className="fv-tool__cost">Q</span>
          </button>
          <button type="button" className="fv-tool" disabled={floor.undoCost() === null} onClick={undo} title="Az utolsó változtatás visszavonása (Ctrl / Cmd + Z)">
            <span className="fv-tool__icon">↩️</span>
            <span>Vissza</span>
            <span className="fv-tool__cost">⌘Z</span>
          </button>
          <button type="button" className={`fv-tool${tool === 'remove' ? ' is-on is-red' : ''}`} onClick={() => pick('remove')} title="Bontás (B): a teljes árát visszakapod">
            <span className="fv-tool__icon">🧹</span>
            <span>Bontás</span>
            <span className="fv-tool__cost">B</span>
          </button>
        </div>
      </div>
    </div>
  );
}

const CAMERA_KEYS: Record<string, 'up' | 'down' | 'left' | 'right'> = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
};

// ---------------------------------------------------------------- cards

const STATE = { work: '🟢 dolgozik', wait: '🟡 anyagra vár', blocked: '🔴 nem tudja továbbadni' };

function PieceCard({ pins, at, floor, piece, onTurn, onRemove }: { pins: Pins; at: THREE.Vector3; floor: FactoryFloor; piece: Piece; onTurn: () => void; onRemove: () => void }) {
  const d = PIECES[piece.kind], m = isMachine(piece.kind) ? floor.machine(piece.id) : null;
  return (
    <Pin pins={pins} at={at} className="fv-pin--card">
      <b>
        {d.icon} {d.label}
      </b>
      {m && isMachine(piece.kind) && (
        <small>
          {STATE[m.state]} · az idő {Math.round(m.busy * 100)}%-ában · max. {Math.round(floor.rateOf(piece.kind))} / hó
        </small>
      )}
      {!m && <small>{d.hint}</small>}
      <span className="fv-pin__row">
        <button type="button" onClick={onTurn}>
          🔄 Forgatás
        </button>
        <button type="button" onClick={onRemove}>
          🧹 Bontás (+${d.cost})
        </button>
      </span>
    </Pin>
  );
}

const PERKS = [
  [3, '🎨 festőkabin'],
  [4, '🤖 robotok (az összeszerelés 1,5×)'],
  [5, '🚜 targonca (minden gép +25%)'],
] as const;

function Report({ report: r, level, hasStops, starter, poor, onStarter }: { report: FloorReport; level: number; hasStops: boolean; starter: number | null; poor: boolean; onStarter: () => void }) {
  const [open, setOpen] = useState(true);
  const name = (k: MachineKind) => `${PIECES[k].icon} ${PIECES[k].label}`;
  const kinds = (Object.keys(MACHINES) as MachineKind[]).filter((k) => r.count[k] > 0);
  const top = Math.max(...kinds.map((k) => r.cap[k]), 1);
  const next = PERKS.find(([l]) => l > level);
  return (
    <div className={`ui-card fv-report${open ? '' : ' is-shut'}`}>
      <button type="button" className="fv-report__head" onClick={() => setOpen(!open)} title={open ? 'Összecsukás' : 'Kinyitás'}>
        <b>{r.state === 'empty' ? 'Építs saját gyártósort!' : 'Hogy megy a sor?'}</b>
        <span>{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <>
          {r.state === 'empty' ? (
            <>
              <p>
                <b>🟫 deszka → 🪚 → 🦾 → 📦 → 🚚</b>
              </p>
              <p>
                A gyár enélkül is működik: 1 deszkából 1 árut ad. Ami viszont a te sorodon megy végig, abból <b>1,5 áru</b> lesz, festve <b>2</b>. Kösd össze a gépeket szalaggal, a végén a doboz
                menjen a rakodóhoz.
              </p>
              {starter !== null && (
                <button type="button" className="fv-main" disabled={poor} onClick={onStarter}>
                  ✨ Kész kis sor lerakása · ${starter}
                </button>
              )}
              <p className="fv-dim">Utána kedvedre bővítheted. Vagy kezdd üresen, a lenti eszközökkel.</p>
            </>
          ) : (
            <>
              {kinds.map((k) => (
                <div key={k} className="fv-cap" title={`${r.count[k]} gép, az idő ${Math.round(r.busy[k] * 100)}%-ában dolgozik`}>
                  <span>
                    {name(k)}
                    {r.count[k] > 1 && <i> ×{r.count[k]}</i>}
                  </span>
                  <b>{Math.round(r.cap[k])} / hó</b>
                  <div>
                    <i style={{ width: `${(r.cap[k] / top) * 100}%` }} className={r.slow === k ? 'is-slow' : ''} />
                  </div>
                </div>
              ))}
              <div className="fv-sum">
                {r.goodsOut < 0.5 ? (
                  <span className="fv-dim">Még nem ért a végére semmi.</span>
                ) : (
                  <>
                    <span>
                      🟫 {r.planksIn.toFixed(0)} → 📦 {r.goodsOut.toFixed(0)} áru / hó
                    </span>
                    <b title="Ennyivel több, mint amennyit a gyár a sorod nélkül adna">+{r.extra.toFixed(0)} áru</b>
                  </>
                )}
              </div>
              <Advice r={r} name={name} />
            </>
          )}
          {!hasStops && <p className="fv-tip is-bad">⚠️ A gyárnak nincs megállója: építs rakodót vagy vasútállomást az oldalára, és hozz deszkát.</p>}
          {next && (
            <p className="fv-dim">
              {next[0]}. szinttől: {next[1]}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function Advice({ r, name }: { r: FloorReport; name: (k: MachineKind) => string }) {
  const slow = r.slow ? name(r.slow) : '';
  if (r.state === 'missing') return <p className="fv-tip is-bad">⚠️ Hiányzik a sorból: {slow}.</p>;
  if (r.state === 'broken') return <p className="fv-tip is-bad">⚠️ {r.why}.</p>;
  if (r.state === 'full') return <p className="fv-tip is-bad">⚠️ Tele a rakodó: küldj érte több járművet.</p>;
  if (r.state === 'noplank') return <p className="fv-tip">💤 Nincs deszka: a sor a következő szállítmányra vár.</p>;
  // (Nothing has come through yet: nothing to praise.)
  if (r.state === 'ok' && r.goodsOut < 0.5) return null;
  if (r.state === 'slow')
    return (
      <p className="fv-tip">
        💡 Gyűlik a deszka. A leglassabb: {slow}. Tegyél mellé még egyet (elosztóval), így a sor többet bír.
      </p>
    );
  return <p className="fv-tip">✅ Jól megy, a sor bírja a deszkát.</p>;
}
