/**
 * PlantView — the inside of a power plant over the whole screen: the 3D hall
 * (PlantStage in its own Canvas; the map's Canvas rests meanwhile), the building
 * tools, and a card with the gauge: does it make what the city asks for, and what
 * holds it back. The rules: sim/plant.ts.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as Orbit } from 'three-stdlib';
import {
  CellType,
  MAX_INDUSTRY_LEVEL,
  PLANT_STEPS,
  useGame,
  useGameSnapshot,
  useInteriorSnapshot,
  useInteriorStore,
  useProductionVersion,
  useTerrainStore,
  type GameSpeed,
  type PlantReport,
  type PlantSim,
  type Rot,
} from '../sim';
import { BURNER_LEVEL, FIRES, PARTS, STOKER, TOWER, coalWay, isDriver, isLine, partCorner, partProblem, partsCost, portShut, type Bottleneck, type Fire, type Part, type PartKind, type Placed } from '../sim/plant';
import { PLANT_LEVEL_MW, POWER_PRICE } from '../sim/production';
import { play } from '../audio/engine';
import { CAMERA_KEYS } from '../factory/FactoryView';
import { GameClock } from '../render/GameCanvas';
import { FrameLimiter, useQuality } from '../render/quality';
import { Pin, placePins, type Pins } from '../ui/Pin';
import { COAL_AT, PlantStage, TOWN_AT, labelOver, partOn, tileAt, worldAt } from './PlantStage';
import { T } from './hall';
import { usePlantSound } from './usePlantSound';
import '../factory/factory.css';
import './plant.css';

type Tool = PartKind | 'remove' | null;
const TOOLS: PartKind[] = ['boiler', 'engine', 'turbine', 'generator', 'steam', 'thick', 'water', 'belt', 'tank', 'sofa', 'plant'];
const SHORT: Partial<Record<PartKind, string>> = { thick: 'Vastag cső', sofa: 'Pihenő' };
const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.round(Math.abs(n)).toLocaleString('hu-HU')}`;
const mw = (n: number) => `${Math.round(n).toLocaleString('hu-HU')} MW`;
/** Seconds the roof takes to come off, and the camera to arrive. */
const OPENING = 1.9;

export function PlantView() {
  const { open } = useInteriorSnapshot();
  const map = useTerrainStore().getMap();
  return open && map.cells[open[0]][open[1]] === CellType.PowerPlant ? <Hall key={open.join()} anchor={open} /> : null;
}

// ---------------------------------------------------------------- 3D

interface SceneProps {
  stage: PlantStage;
  plant: PlantSim;
  anchor: readonly [number, number];
  pins: Pins;
  /** Keys held for moving the camera. */
  keys: Set<string>;
  building: boolean;
  /** The pointer looks for parts (choosing, pulling down), not for the floor's tiles. */
  seek: boolean;
  onTile: (kind: 'move' | 'down' | 'click', tile: [number, number] | null, part: Part | null) => void;
}

const HOME = { target: new THREE.Vector3(0.7, 0.3, 0.7), from: new THREE.Vector3(0.3, 0.66, 0.78).normalize() };

function Scene({ stage, plant, anchor, pins, keys, building, seek, onTile }: SceneProps) {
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
  const far = useMemo(() => 33 * Math.max(1, 1.75 / (size.width / Math.max(1, size.height))), [size.width, size.height]);

  useFrame((_, dt) => {
    const step = Math.min(dt, 0.1);
    time.current += step;
    const u = Math.min(1, Math.max(0, time.current - 0.25) / OPENING);
    const map = terrain.getMap();
    let coal = 0;
    for (const st of map.stations ?? []) if (st.anchor[0] === anchor[0] && st.anchor[1] === anchor[1]) coal += prod.inboundStock(st.id).ore ?? 0;
    stage.frame(dt, game.getSpeed(), u, { coal, report: plant.report() });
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
    placePins(pins, camera, size, u >= 1);
  });

  // Pointer → tile of the floor.
  useEffect(() => {
    const el = gl.domElement, ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -T), hit = new THREE.Vector3();
    let down: [number, number] | null = null;
    const at = (e: PointerEvent): [[number, number] | null, Part | null] => {
      const r = el.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
      const p = seek ? partOn(ray.ray, plant.parts) : null;
      if (p) return [[p.x, p.z], p];
      return [ray.ray.intersectPlane(plane, hit) ? tileAt(hit.x, hit.z) : null, null];
    };
    const move = (e: PointerEvent) => onTile('move', ...at(e));
    const press = (e: PointerEvent) => {
      if (e.button !== 0) return;
      down = [e.clientX, e.clientY];
      onTile('down', ...at(e));
    };
    const click = (e: PointerEvent) => {
      if (e.button === 0 && down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) onTile('click', ...at(e));
      down = null;
    };
    const leave = () => onTile('move', null, null);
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
  }, [gl, camera, plant, seek, onTile]);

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

/** One tile on from `a` towards `b`. */
function stepTo([x, z]: [number, number], [bx, bz]: [number, number]): Array<[number, number]> {
  const dx = bx - x, dz = bz - z;
  const sx: [number, number] = [x + Math.sign(dx), z], sz: [number, number] = [x, z + Math.sign(dz)];
  return (Math.abs(dx) >= Math.abs(dz) ? [sx, sz] : [sz, sx]).filter(([i, j]) => i !== x || j !== z);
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
  const plant = prod.plant(anchor);
  const parts = useSyncExternalStore(plant.subscribe, plant.getParts);
  const eco = q.preset === 'eco';
  const stage = useMemo(() => new PlantStage(plant, eco), [plant, eco]);
  const [pins] = useState<Pins>(() => new Set());
  const [keys] = useState(() => new Set<string>());
  usePlantSound(plant);

  const [tool, setTool] = useState<Tool>(null);
  const [rot, setRot] = useState<Rot>(0);
  const [hover, setHover] = useState<[number, number] | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [path, setPath] = useState<Array<[number, number]> | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [leaving, setLeaving] = useState(false);

  const map = terrain.getMap();
  const level = prod.industry(anchor).level;
  plant.setLevel(level);
  const stops = (map.stations ?? []).filter((s) => s.anchor[0] === anchor[0] && s.anchor[1] === anchor[1]);
  const coal = Math.floor(stops.reduce((a, s) => a + (prod.inboundStock(s.id).ore ?? 0), 0));
  const report = plant.report();
  const sel = parts.find((p) => p.id === picked) ?? null;

  const close = useCallback(() => {
    setLeaving(true);
    setTimeout(() => store.close(), 220);
  }, [store]);
  useEffect(() => {
    if (snap.bankrupt) store.close();
  }, [snap.bankrupt, store]);

  // ------------------------------------------------------------ changing the layout
  const pay = (cost: number): boolean => {
    if (cost > 0 && !game.canAfford(cost)) {
      play('warn', { gap: 0.5 });
      return false;
    }
    if (cost > 0) game.spend(cost);
    else if (cost < 0) game.refund(-cost);
    return true;
  };
  /** Put `next` in place if there is money for it. */
  const apply = (next: readonly Part[], sound: 'build' | 'demolish' | 'clack' = 'build'): boolean => {
    if (!pay(partsCost(next) - partsCost(plant.parts))) return false;
    plant.set(next);
    play(sound, { gap: 0.06 });
    return true;
  };
  const undo = () => {
    const cost = plant.undoCost();
    if (cost === null || !pay(cost)) return;
    plant.undo();
    play('demolish', { gain: 0.5 });
  };
  const remove = (p: Part) => apply(plant.parts.filter((x) => x.id !== p.id), 'demolish');
  const turn = (p: Part) => {
    const all = plant.turned(p);
    if (!all) play('warn', { gap: 0.5 });
    else if (apply(all, 'clack')) setPicked(all[all.length - 1].id);
  };

  /** What the tool would build at the cursor, and why it can't. */
  const draft = ((): { ps: Placed[]; why: string | null; cost: number } | null => {
    if (!tool || tool === 'remove' || !(hover || path)) return null;
    let ps: Placed[];
    if (isLine(tool)) ps = (path ?? (hover ? [hover] : [])).map(([x, z]) => ({ kind: tool, x, z, rot: 0 }));
    else {
      const at = hover ?? [0, 0], [x, z] = partCorner(tool, at[0], at[1], rot);
      ps = [{ kind: tool, x, z, rot }];
    }
    const cost = partsCost(plant.with(ps)) - partsCost(plant.parts);
    const why = ps.map((p) => partProblem(plant.parts, p, level)).find(Boolean) ?? (cost > 0 && !game.canAfford(cost) ? 'Nincs rá elég pénz' : null);
    return { ps, why, cost };
  })();
  const draftKey = draft ? JSON.stringify([draft.ps, draft.why]) : '';
  useEffect(() => {
    const [ps, why] = draftKey ? (JSON.parse(draftKey) as [Placed[], string | null]) : [null, null];
    stage.setGhost(ps, !why);
  }, [stage, draftKey, parts]);
  const doomed = tool === 'remove' ? (parts.find((p) => p.id === over) ?? null) : null;
  useEffect(() => stage.setPick(doomed ?? sel, !!doomed), [stage, doomed, sel]);
  useEffect(() => stage.showGrid(tool !== null), [stage, tool]);

  // ------------------------------------------------------------ pointer
  const pointer = useRef<SceneProps['onTile']>(() => {});
  /** Pulling lines down by dragging: this kind of them. */
  const wiping = useRef<PartKind | null>(null);
  pointer.current = (kind, tile, part) => {
    if (kind === 'move') {
      setHover((h) => (h && tile && h[0] === tile[0] && h[1] === tile[1] ? h : tile));
      setOver(part?.id ?? null);
      if (path && tile && tool && tool !== 'remove') {
        const laying = tool as PartKind;
        let next = path;
        for (let guard = 0; guard < 40; guard++) {
          const end = next[next.length - 1];
          if (end[0] === tile[0] && end[1] === tile[1]) break;
          const way: [number, number] | undefined = stepTo(end, tile).find(([x, z]) => !partProblem(plant.parts, { kind: laying, x, z, rot: 0 }, level));
          if (!way) break;
          // Going back over itself takes it back.
          const k = next.findIndex(([x, z]) => x === way[0] && z === way[1]);
          next = k >= 0 ? next.slice(0, k + 1) : [...next, way];
        }
        if (next !== path) setPath(next);
      }
      if (part && wiping.current === part.kind) remove(part);
      return;
    }
    if (kind === 'down') {
      if (tool === 'remove') {
        if (!part) return;
        wiping.current = isLine(part.kind) ? part.kind : null;
        remove(part);
      } else if (tile && tool && isLine(tool) && !partProblem(plant.parts, { kind: tool, x: tile[0], z: tile[1], rot: 0 }, level)) setPath([tile]);
      return;
    }
    if (!tool) setPicked(part?.id ?? null);
    else if (tool !== 'remove' && !isLine(tool)) {
      if (draft && !draft.why) apply(plant.with(draft.ps));
      else play('warn', { gap: 0.5 });
    }
  };
  const release = useRef(() => {});
  release.current = () => {
    wiping.current = null;
    if (!path || !tool || tool === 'remove' || !isLine(tool)) return;
    setPath(null);
    apply(plant.with(path.map(([x, z]) => ({ kind: tool, x, z, rot: 0 }))), 'clack');
  };
  useEffect(() => {
    const up = () => release.current();
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, []);
  const onTile = useCallback<SceneProps['onTile']>((k, t, p) => pointer.current(k, t, p), []);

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
    else if (/^Digit[1-9]$/.test(e.code)) {
      const t = TOOLS[Number(e.code.slice(5)) - 1];
      if (level >= (PARTS[t].level ?? 1)) pick(t);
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

  /** What the round needs next (while it isn't closed): the tool to take. */
  const next: Tool = report.step === 0 ? 'boiler' : report.step === 1 ? (parts.some((p) => isDriver(p.kind)) ? 'steam' : 'engine') : report.step === 2 ? 'generator' : report.step === 3 ? 'water' : null;
  const spot = report.spot ? report.spot.join() : '';
  const spotAt = useMemo(() => {
    const [x, z] = spot.split(',').map(Number);
    return worldAt(x || 0, z || 0, 2.75);
  }, [spot]);
  const selAt = useMemo(() => (sel ? labelOver(sel) : null), [sel]);

  const tight = draft && !draft.why && draft.ps.length === 1 ? portShut(plant.parts, draft.ps[0]) : null;
  const hint = draft?.why
    ? `⛔ ${draft.why}`
    : tight
      ? `⚠️ ${tight}: hagyj ki egy mezőt a nyílnál · Q: forgatás`
    : tool === 'remove'
      ? 'Bontás: kattints arra, ami nem kell (csöveknél húzhatod is). A teljes árát visszakapod.'
      : tool
        ? `${PARTS[tool].hint.replace(/\.$/, '')}${isLine(tool) || tool === 'plant' ? '' : ' · Q: forgatás'}${draft && draft.cost ? ` · ${draft.cost > 0 ? money(draft.cost) : `visszajár ${money(-draft.cost)}`}` : ''} · Esc: vége`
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
        <Scene stage={stage} plant={plant} anchor={anchor} pins={pins} keys={keys} building={tool !== null} seek={!tool || tool === 'remove'} onTile={onTile} />
      </Canvas>
      <div className="fv-vignette" />

      <div className="fv-pins">
        {!(report.spot && !tool && !sel && report.spot[0] + report.spot[1] < 11) && (
          <Pin pins={pins} at={COAL_AT} className={report.state === 'nocoal' ? 'is-bad' : ''}>
            ⚫ {coal} szén vár{report.days !== null && report.days < 90 ? ` · kb. ${Math.round(report.days)} napra elég` : ''}
          </Pin>
        )}
        <Pin pins={pins} at={TOWN_AT} className={report.need > 0 && report.mw < report.need * 0.8 ? 'is-bad' : ''}>
          🏙️ {report.need > 0 && report.mw >= 1 ? `a város ${Math.min(100, Math.round((report.mw / report.need) * 100))}%-a kap áramot` : 'innen még nem kap áramot a város'}
        </Pin>
        {report.spot && !tool && !sel && (
          <Pin pins={pins} at={spotAt} className="is-bad">
            ⚠️ {report.why}
          </Pin>
        )}
        {sel && selAt && <PartCard key={sel.id} pins={pins} at={selAt} plant={plant} part={sel} onTurn={() => turn(sel)} onRemove={() => remove(sel)} />}
      </div>

      <div className="ui-card fv-top">
        <b>⚡ Az erőmű belseje</b>
        <span className="fv-level" title="Az erőmű szintje: azzal nő, hogy sok áramot ad a városnak">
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

      <Report
        r={report}
        plant={plant}
        level={level}
        hasStops={stops.length > 0}
        onHire={(n) => (n < 0 || pay(STOKER.cost)) && plant.hire(n)}
        onTower={() => pay(TOWER.cost) && (plant.buildTower(), play('build'))}
        canPay={(n) => game.canAfford(n)}
      />

      <div className="fv-bottom">
        <div className={`fv-hint${draft?.why || tight ? ' is-bad' : ''}`}>{hint}</div>
        <div className="ui-dock fv-dock">
          {TOOLS.map((k, i) => {
            const d = PARTS[k], locked = level < (d.level ?? 1);
            return (
              <button key={k} type="button" className={`fv-tool${tool === k ? ' is-on' : next === k ? ' is-next' : ''}`} disabled={locked} onClick={() => pick(k)} title={`${d.label}${i < 9 ? ` (${i + 1})` : ''}: ${d.hint}`}>
                <span className="fv-tool__icon">{isLine(k) && k !== 'belt' ? <i className={`pw-pipe is-${k}`} /> : d.icon}</span>
                <span>{SHORT[k] ?? d.label}</span>
                <span className="fv-tool__cost">{locked ? `${d.level}. szinttől` : `$${d.cost}${isLine(k) ? ' / mező' : ''}`}</span>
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
          <button type="button" className="fv-tool" disabled={plant.undoCost() === null} onClick={undo} title="Az utolsó változtatás visszavonása (Ctrl / Cmd + Z)">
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

// ---------------------------------------------------------------- cards

const STATE = { work: '🟢 dolgozik', wait: '🟡 vár', broken: '🔴 nincs bekötve' };

function PartCard({ pins, at, plant, part, onTurn, onRemove }: { pins: Pins; at: THREE.Vector3; plant: PlantSim; part: Part; onTurn: () => void; onRemove: () => void }) {
  const d = PARTS[part.kind], line = isLine(part.kind), machine = !line && part.kind !== 'sofa' && part.kind !== 'plant';
  const u = plant.unit(part);
  let more = '';
  if (part.kind === 'boiler' && u.state !== 'broken') {
    const f = plant.fed(part.id);
    more = ` · ${Math.round(f.now * 30)} szenet kap havonta, ${Math.round(f.most * 30)}-at bírna · ${coalWay(part)} mezőre a széntől`;
  } else if (isDriver(part.kind) && u.state !== 'broken') more = ` · itt legfeljebb ${mw(plant.best(part.id))}`;
  return (
    <Pin pins={pins} at={at} className="fv-pin--card">
      <b>
        {d.icon} {d.label}
      </b>
      <small>{machine ? `${STATE[u.state]}${u.why ? `${u.state === 'broken' ? ':' : ' –'} ${u.why}` : ''}${more}` : d.hint}</small>
      <span className="fv-pin__row">
        {!line && part.kind !== 'plant' && (
          <button type="button" onClick={onTurn}>
            🔄 Forgatás
          </button>
        )}
        <button type="button" onClick={onRemove}>
          🧹 Bontás (+${d.cost})
        </button>
      </span>
    </Pin>
  );
}

const STEPS = [
  ['Kazán', 'Tegyél le egy 🔥 kazánt a szénkupac közelébe. Hátul kéri a vizet, elöl adja a gőzt.'],
  ['Gőzgép és gőzcső', 'Kell egy ⚙️ gőzgép, és a kazán elejétől húzz hozzá narancssárga gőzcsövet.'],
  ['Generátor', 'A gőzgép tengelyéhez (a sárga nyílnál) tedd oda a ⚡ generátort, egy vonalba vele.'],
  ['Vízcső', 'A gép oldalától (kék nyíl) vidd vissza a kék vízcsövet a kazán hátuljához: így zárul be a kör.'],
  ['Fűtők', 'Vegyél fel 👷 fűtőket, ők lapátolják a szenet. Egy kazánhoz 2–3 kell.'],
] as const;
const PERKS = [
  [3, '🌀 turbina, vastag gőzcső'],
  [4, '🪨 szénszalag, 🗼 hűtőtorony'],
  [5, '🔥 új égők (a kazánok +25%)'],
] as const;
const TIP: Record<Bottleneck, string> = {
  coal: 'Nincs elég szén: küldj több járatot a bányából.',
  stoker: 'A kazán többet bírna, de lassan etetik: vegyél fel még egy fűtőt, vagy tedd közelebb a szénhez.',
  boiler: 'Kevés a gőz: tegyél mellé még egy kazánt.',
  pipe: 'Van gőz, de nem fér át a csövön: húzz mellé másikat, vagy cseréld vastagra.',
  engine: 'Van gőz, de a gép nem bír többet: kell még egy gép generátorral (vagy turbina).',
};

/** The big gauge once more: dark, green, red. */
function Gauge({ p }: { p: number }) {
  const at = (u: number, r: number) => {
    const a = Math.PI * (1 - u);
    return `${50 + Math.cos(a) * r} ${50 - Math.sin(a) * r}`;
  };
  const arc = (a: number, b: number) => `M ${at(a, 40)} A 40 40 0 0 1 ${at(b, 40)}`;
  return (
    <svg viewBox="0 0 100 58" className="pw-gauge" role="img" aria-label="Gőznyomás">
      <path d={arc(0.01, 0.32)} stroke="#8793a5" />
      <path d={arc(0.35, 0.72)} stroke="#62d98a" />
      <path d={arc(0.75, 0.99)} stroke="#ff7a5c" />
      <g style={{ transform: `rotate(${p * 180}deg)` }}>
        <line x1="54" y1="50" x2="18" y2="50" />
      </g>
      <circle cx="50" cy="50" r="5" />
    </svg>
  );
}

interface ReportProps {
  r: PlantReport;
  plant: PlantSim;
  level: number;
  hasStops: boolean;
  onHire: (n: number) => void;
  onTower: () => void;
  canPay: (n: number) => boolean;
}
function Report({ r, plant, level, hasStops, onHire, onTower, canPay }: ReportProps) {
  const [open, setOpen] = useState(true);
  const ready = r.step >= PLANT_STEPS;
  const next = PERKS.find(([l]) => l > level);
  const top = Math.max(r.need, r.cap, 1);
  const people = (
    <div className="pw-row">
      <span title={`${STOKER.cost} $ felvenni, ${STOKER.wage} $ / hó a bére`}>
        👷 {plant.stokers} fűtő {plant.wages() > 0 && <i>· {money(plant.wages())} / hó</i>}
      </span>
      <span className="pw-btns">
        <button type="button" disabled={plant.stokers < 1} onClick={() => onHire(-1)} title="Egy fűtő elbocsátása">
          −
        </button>
        <button type="button" disabled={!canPay(STOKER.cost)} className={r.step === 4 ? 'is-next' : ''} onClick={() => onHire(1)} title={`Egy fűtő felvétele: ${money(STOKER.cost)}`}>
          + {money(STOKER.cost)}
        </button>
      </span>
    </div>
  );
  return (
    <div className={`ui-card fv-report${open ? '' : ' is-shut'}`}>
      <button type="button" className="fv-report__head" onClick={() => setOpen(!open)} title={open ? 'Összecsukás' : 'Kinyitás'}>
        <b>{ready ? 'Hogy megy az erőmű?' : 'Rakd össze az erőművet!'}</b>
        <span>{open ? '▾' : '▸'}</span>
      </button>
      {open && !ready && (
        <>
          <p className="fv-dim">Szén → gőz → áram, a víz pedig visszamegy a kazánba. Amíg a kör nincs kész, a városnak nincs árama.</p>
          <ol className="fv-steps">
            {STEPS.map(([name, text], i) => (
              <li key={name} className={i < r.step ? 'is-done' : i === r.step ? 'is-now' : ''}>
                {i < r.step ? '✅' : `${i + 1}.`} {i === r.step ? text : name}
              </li>
            ))}
          </ol>
          {people}
        </>
      )}
      {open && ready && (
        <>
          <div className="pw-now">
            <Gauge p={r.pressure} />
            <div>
              <span>Termelsz</span>
              <b className={r.state === 'ok' ? '' : 'is-bad'}>{mw(r.mw)}</b>
              <span>A város kér</span>
              <b>{mw(r.need)}</b>
            </div>
          </div>
          <div className="fv-cap" title="Ennyit tudna most ez az erőmű, ha a város ennyit kérne">
            <span>Legfeljebb</span>
            <b>{mw(r.cap)}</b>
            <div>
              <i style={{ width: `${(r.cap / top) * 100}%` }} className={r.cap < r.need ? 'is-slow' : ''} />
            </div>
          </div>
          {r.tank !== null && (
            <div className="fv-cap" title="Ami gőz fölösleges, ide kerül; hidegben ebből pótol">
              <span>🛢️ Gőztartály</span>
              <b>{Math.round(r.tank * 100)}%</b>
              <div>
                <i style={{ width: `${r.tank * 100}%`, background: '#ffb35c' }} />
              </div>
            </div>
          )}
          {(hasStops || r.state !== 'nocoal') && <Advice r={r} />}
          <div className="fv-sum pw-sum">
            <span title="Ennyi áramot ad egész hónapban, ha havonta 1 szenet kap">1 szén = {Math.round(r.perCoal)} MW</span>
            <span>⚫ {Math.round(r.coal)} szén / hó</span>
            <span title={`A város ${POWER_PRICE.toLocaleString('hu-HU')} $-t fizet egy MW-ért havonta`}>💵 +{money(Math.min(r.mw, r.need) * POWER_PRICE)} / hó</span>
          </div>
          {people}
          <div className="pw-row">
            <span>Fűtés</span>
            <span className="pw-btns">
              {(Object.keys(FIRES) as Fire[]).map((f) => (
                <button key={f} type="button" className={plant.fire === f ? 'is-on' : ''} title={FIRES[f].hint} onClick={() => plant.setFire(f)}>
                  {FIRES[f].label}
                </button>
              ))}
            </span>
          </div>
          {level >= TOWER.level && (
            <div className="pw-row">
              <span title={`A turbinák ${Math.round((TOWER.gain - 1) * 100)}%-kal több áramot adnak`}>🗼 Hűtőtorony</span>
              {plant.tower ? (
                <i>kész (+{Math.round((TOWER.gain - 1) * 100)}%)</i>
              ) : (
                <span className="pw-btns">
                  <button type="button" disabled={!canPay(TOWER.cost)} onClick={onTower}>
                    + {money(TOWER.cost)}
                  </button>
                </span>
              )}
            </div>
          )}
        </>
      )}
      {open && (
        <>
          {!hasStops && <p className="fv-tip is-bad">⚠️ Az erőműnek nincs megállója: építs rakodót vagy vasútállomást az oldalára, és hozz szenet a bányából.</p>}
          {next && (
            <p className="fv-dim">
              {next[0]}. szinttől: {next[1]}. Szintlépéshez néhány hónapig átlag {mw(PLANT_LEVEL_MW[level])} áramot adj.
            </p>
          )}
          {level >= BURNER_LEVEL && <p className="fv-dim">🔥 Új égők: a kazánok 25%-kal többet bírnak.</p>}
        </>
      )}
    </div>
  );
}

function Advice({ r }: { r: PlantReport }) {
  if (r.state === 'nocoal') return <p className="fv-tip is-bad">⚠️ {TIP.coal}</p>;
  if (r.valve && r.slow) return <p className="fv-tip is-bad">💨 Fúj a szelep! {TIP[r.slow]}</p>;
  if (r.state === 'short') return <p className="fv-tip is-bad">⚠️ Kevés az áram. {r.slow && TIP[r.slow]}</p>;
  if (r.winterNeed > r.cap && r.tank === null) return <p className="fv-tip">❄️ Télen a város kb. {mw(r.winterNeed)}-ot kér majd: ez kevés lesz. {r.slow && TIP[r.slow]}</p>;
  if (r.outgrown !== null) return <p className="fv-tip">📈 A város nő: kb. {Math.max(1, Math.round(r.outgrown))} hónap múlva kevés lesz ez az erőmű.</p>;
  if (r.mw < 1) return null;
  return <p className="fv-tip">✅ Jól megy, a város megkapja, amit kér.</p>;
}
