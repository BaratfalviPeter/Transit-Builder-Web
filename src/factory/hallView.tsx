/**
 * hallView — what the views of the halls (the factory's, the power plant's) have in
 * common: the scene with its camera and pointer, the keys, the frame around it
 * (top bar, hint, dock), laying lines by dragging.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as Orbit } from 'three-stdlib';
import { MAX_INDUSTRY_LEVEL, useGame, useGameSnapshot, type GameSpeed } from '../sim';
import { GameClock } from '../render/GameCanvas';
import { FrameLimiter, useQuality } from '../render/quality';
import type { Pins } from '../ui/Pin';
import { placePins } from '../ui/Pin';
import { tileAt } from './FactoryStage';
import { T } from './hall';
import './factory.css';

export type Tile = [number, number];
interface Placed {
  readonly x: number;
  readonly z: number;
}
export const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.round(Math.abs(n)).toLocaleString('hu-HU')}`;
/** Seconds the roof takes to come off, and the camera to arrive. */
const OPENING = 1.9;

export const CAMERA_KEYS: Record<string, 'up' | 'down' | 'left' | 'right'> = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
};

// ---------------------------------------------------------------- 3D

/** Where the camera looks: at `target`, from the direction `from`, this far (further on a screen narrower than `wide`). */
export interface HallCamera {
  target: THREE.Vector3;
  from: THREE.Vector3;
  far: number;
  wide: number;
}
export type OnTile<P> = (kind: 'move' | 'down' | 'click', tile: Tile | null, part: P | null) => void;
interface SceneProps<P extends Placed> {
  stage: { readonly root: THREE.Object3D; dispose: () => void };
  view: HallCamera;
  /** Draw what the simulation shows (u: how far the roof is open, 0–1). */
  onFrame: (dt: number, speed: number, u: number) => void;
  pins: Pins;
  /** Keys held for moving the camera. */
  keys: Set<string>;
  building: boolean;
  /** Finds the part the pointer is on (choosing, pulling down); null: it goes by the floor's tiles. */
  seek: ((ray: THREE.Ray) => P | null) | null;
  onTile: OnTile<P>;
  /** What is being laid runs this high: the pointer is on that, not on the floor behind it. */
  height?: number;
}

function HallScene<P extends Placed>({ stage, view, onFrame, pins, keys, building, seek, onTile, height = T }: SceneProps<P>) {
  const { camera, size, gl } = useThree();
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
  const far = useMemo(() => view.far * Math.max(1, view.wide / (size.width / Math.max(1, size.height))), [view, size.width, size.height]);

  useFrame((_, dt) => {
    const step = Math.min(dt, 0.1);
    time.current += step;
    const u = Math.min(1, Math.max(0, time.current - 0.25) / OPENING);
    onFrame(dt, game.getSpeed(), u);
    if ((shade.current -= dt) <= 0) {
      shade.current = 0.15;
      if (eco) gl.shadowMap.needsUpdate = true;
    }
    const c = controls.current;
    if (u < 1) {
      // Swing in from further away.
      const k = 1 - (1 - u) ** 3, a = (1 - k) * 0.5;
      const dir = view.from.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
      camera.position.copy(view.target).addScaledVector(dir, far * (1.45 - 0.45 * k));
      camera.lookAt(view.target);
      c?.target.copy(view.target);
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
    placePins(pins, camera, size, u >= 1);
  });

  // Pointer → tile of the floor.
  const last = useRef<PointerEvent | null>(null);
  useEffect(() => {
    const el = gl.domElement, ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -height), hit = new THREE.Vector3();
    let down: [number, number] | null = null;
    const at = (e: PointerEvent): [Tile | null, P | null] => {
      const r = el.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
      const p = seek?.(ray.ray) ?? null;
      if (p) return [[p.x, p.z], p];
      return [ray.ray.intersectPlane(plane, hit) ? tileAt(hit.x, hit.z) : null, null];
    };
    const move = (e: PointerEvent) => {
      last.current = e;
      onTile('move', ...at(e));
    };
    // (Another tool in the same place may mean another tile.)
    if (last.current) onTile('move', ...at(last.current));
    const press = (e: PointerEvent) => {
      if (e.button !== 0) return;
      down = [e.clientX, e.clientY];
      onTile('down', ...at(e));
    };
    const click = (e: PointerEvent) => {
      if (e.button === 0 && down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) onTile('click', ...at(e));
      down = null;
    };
    const leave = () => {
      last.current = null;
      onTile('move', null, null);
    };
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
  }, [gl, camera, seek, onTile, height]);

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

// ---------------------------------------------------------------- laying lines

/** One tile on from `a` towards `b`. */
function stepTo([x, z]: Tile, [bx, bz]: Tile): Tile[] {
  const dx = bx - x, dz = bz - z;
  const sx: Tile = [x + Math.sign(dx), z], sz: Tile = [x, z + Math.sign(dz)];
  return (Math.abs(dx) >= Math.abs(dz) ? [sx, sz] : [sz, sx]).filter(([i, j]) => i !== x || j !== z);
}
/** The path being dragged, on to `tile` over the tiles that are free; going back over itself takes it back. */
export function dragTo(path: Tile[], tile: Tile, free: (x: number, z: number) => boolean): Tile[] {
  let next = path;
  for (let guard = 0; guard < 40; guard++) {
    const end = next[next.length - 1];
    if (end[0] === tile[0] && end[1] === tile[1]) break;
    const way: Tile | undefined = stepTo(end, tile).find(([x, z]) => free(x, z));
    if (!way) break;
    const k = next.findIndex(([x, z]) => x === way[0] && z === way[1]);
    next = k >= 0 ? next.slice(0, k + 1) : [...next, way];
  }
  return next;
}

// ---------------------------------------------------------------- keys

export interface HallActions {
  undo: () => void;
  /** Esc: one step back (the path, the tool, the choice, the view). */
  back: () => void;
  turn: () => void;
  clear: () => void;
  select: () => void;
  removePicked: () => void;
  /** Number keys: the dock's n-th tool (0–8). */
  tool: (n: number) => void;
}
/** The hall's keys, before the map's; those for the camera go into the set it gives back. */
export function useHallKeys(actions: HallActions): Set<string> {
  const [keys] = useState(() => new Set<string>());
  const act = useRef(actions);
  act.current = actions;
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName, a = act.current;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      // Pause and speed work as on the map; every other key is for the hall.
      if (e.code === 'Space' || e.code === 'KeyT') return;
      e.stopPropagation();
      const dir = CAMERA_KEYS[e.code], ctrl = e.ctrlKey || e.metaKey;
      if (dir && !ctrl) {
        keys.add(dir);
        return;
      }
      if (e.repeat) return;
      if (ctrl && e.code === 'KeyZ') {
        e.preventDefault();
        a.undo();
      } else if (ctrl || e.altKey) return;
      else if (e.code === 'Escape') a.back();
      else if (e.code === 'KeyQ' || e.code === 'KeyR') a.turn();
      else if (e.code === 'KeyB') a.clear();
      else if (e.code === 'KeyV') a.select();
      else if (e.code === 'Delete' || e.code === 'Backspace') a.removePicked();
      else if (/^Digit[1-9]$/.test(e.code)) a.tool(Number(e.code.slice(5)) - 1);
    };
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
  return keys;
}

// ---------------------------------------------------------------- the frame

export interface DockTool {
  key: string;
  icon: ReactNode;
  name: string;
  title: string;
  cost: string;
  locked: boolean;
  /** Chosen / what the line needs next. */
  mark: 'on' | 'next' | null;
  pick: () => void;
}
interface HallFrameProps<P extends Placed> {
  title: string;
  level: number;
  levelTitle: string;
  leaving: boolean;
  close: () => void;
  scene: SceneProps<P>;
  /** The labels floating over the hall. */
  labels: ReactNode;
  /** The card on the right. */
  children: ReactNode;
  hint: string;
  bad: boolean;
  tools: DockTool[];
  rot: number;
  onTurn: () => void;
  onUndo: (() => void) | null;
  removing: boolean;
  onRemove: () => void;
}
const SPEEDS: Array<[GameSpeed, string, string]> = [[0, '⏸', 'Szünet (Szóköz)'], [1, '▶', 'Normál'], [3, '▶▶', 'Gyors (T)']];

export function HallFrame<P extends Placed>(p: HallFrameProps<P>) {
  const game = useGame();
  const snap = useGameSnapshot();
  const q = useQuality();
  return (
    <div className={`ui fv${p.leaving ? ' is-leaving' : ''}`} onContextMenu={(e) => e.preventDefault()}>
      <Canvas
        className="fv-canvas"
        frameloop={q.fps > 0 ? 'demand' : 'always'}
        dpr={q.dpr}
        shadows="soft"
        camera={{ position: [22, 24, 22], fov: 28, near: 0.5, far: 220 }}
        style={{ position: 'absolute', inset: 0, cursor: p.scene.building ? 'crosshair' : 'default' }}
      >
        {q.fps > 0 && <FrameLimiter fps={q.fps} />}
        <GameClock />
        <HallScene {...p.scene} />
      </Canvas>
      <div className="fv-vignette" />
      <div className="fv-pins">{p.labels}</div>

      <div className="ui-card fv-top">
        <b>{p.title}</b>
        <span className="fv-level" title={p.levelTitle}>
          <i>{'●'.repeat(p.level)}</i>
          {'●'.repeat(MAX_INDUSTRY_LEVEL - p.level)}
        </span>
        <span className={`fv-money${snap.money < 0 ? ' is-minus' : ''}`}>{money(snap.money)}</span>
        <span className="fv-speed">
          {SPEEDS.map(([s, label, title]) => (
            <button key={s} type="button" title={title} className={snap.speed === s ? 'is-on' : ''} onClick={() => game.setSpeed(s)}>
              {label}
            </button>
          ))}
        </span>
      </div>
      <button type="button" className="ui-card fv-close" onClick={p.close} title="Esc">
        ← Vissza a térképre
      </button>
      {p.children}

      <div className="fv-bottom">
        <div className={`fv-hint${p.bad ? ' is-bad' : ''}`}>{p.hint}</div>
        <div className="ui-dock fv-dock">
          {p.tools.map((t) => (
            <button key={t.key} type="button" className={`fv-tool${t.mark ? ` is-${t.mark}` : ''}`} disabled={t.locked} onClick={t.pick} title={t.title}>
              <span className="fv-tool__icon">{t.icon}</span>
              <span>{t.name}</span>
              <span className="fv-tool__cost">{t.cost}</span>
            </button>
          ))}
          <span className="fv-dock__gap" />
          <button type="button" className="fv-tool" onClick={p.onTurn} title="Forgatás (Q)">
            <span className="fv-tool__icon" style={{ transform: `rotate(${p.rot * 90}deg)` }}>
              ⮕
            </span>
            <span>Forgatás</span>
            <span className="fv-tool__cost">Q</span>
          </button>
          <button type="button" className="fv-tool" disabled={!p.onUndo} onClick={p.onUndo ?? undefined} title="Az utolsó változtatás visszavonása (Ctrl / Cmd + Z)">
            <span className="fv-tool__icon">↩️</span>
            <span>Vissza</span>
            <span className="fv-tool__cost">⌘Z</span>
          </button>
          <button type="button" className={`fv-tool${p.removing ? ' is-on is-red' : ''}`} onClick={p.onRemove} title="Bontás (B): a teljes árát visszakapod">
            <span className="fv-tool__icon">🧹</span>
            <span>Bontás</span>
            <span className="fv-tool__cost">B</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/** The card's steps while the hall isn't ready: done, now (with what to do), later. */
export function Steps({ steps, at }: { steps: ReadonlyArray<readonly [string, string]>; at: number }) {
  return (
    <ol className="fv-steps">
      {steps.map(([name, text], i) => (
        <li key={name} className={i < at ? 'is-done' : i === at ? 'is-now' : ''}>
          {i < at ? '✅' : `${i + 1}.`} {i === at ? text : name}
        </li>
      ))}
    </ol>
  );
}
