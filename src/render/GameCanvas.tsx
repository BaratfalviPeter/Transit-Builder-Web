/**
 * GameCanvas — the root R3F scene.
 *
 * Composes the camera rig, lighting, terrain (flat tiles + ramp-like hills),
 * roads, auto-generated industry, the auto-growing city, and the tool-driven
 * click interaction.
 *
 * Clicking the floor resolves the world point to a grid cell and dispatches on
 * the active tool (from GameState): build a road (deducting its cost if
 * affordable) or bulldoze a road. The terrain and game state live in shared
 * stores so the canvas, toolbar, and HUD all stay in sync.
 */

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { sunPosition, useVisual, useVisualKeys } from './visualSettings';
import { applyNight, setSkyClock, setSunDir, skyAt, type Sky } from './dayNight';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_CONFIG } from './config';
import { CameraRig } from './CameraRig';
import { SoundDriver } from '../audio/SoundDriver';
import { Clouds } from './CloudLayer';
import { Birds } from './Birds';
import { Life } from './Life';
import { LandSurface } from './land/LandSurface';
import { SkyPicture } from './skyPicture';
import { Roads } from './Roads';
import { Rails } from './Rails';
import { Industries } from './Industries';
import { EditorGizmo, EditorPick } from '../dev/ModelEditor';
import { PerfProbe } from '../dev/perf';
import { FrameLimiter, useQuality } from './quality';
import { StationPreview, Stations, type StationHover } from './Stations';
import { NetworkView, Trucks } from './Transport';
import { Trains } from './Trains';
import { RailSignals, SignalPreview } from './Signals';
import { LevelCrossings } from './LevelCrossings';
import { RoundIslands } from './RoundIslands';
import { TrafficControls, TrafficPreview } from './TrafficControls';
import { DepotPlacement, OilDepotPlacement } from './Stations';
import { PipePreview, Pipes } from './Pipes';
import { Structures, StructurePreview, type StructPlan } from './Structures';
import { BuildingIcons } from './BuildingIcons';
import { CityBuildings } from './CityBuildings';
import { CityPlot } from './CityPlot';
import { CityLabel } from './CityLabel';
import { usePointerBuild } from './usePointerBuild';
import { TerraformSelection } from './TerraformSelection';
import { PathPreview, InterchangePreview } from './PathPreview';
import {
  CellType,
  cityBounds,
  selection,
  stationAt,
  canStartRoute,
  controlOfTool,
  controlProblem,
  roundSpot,
  depotProblem,
  oilDepotProblem,
  pipeCost,
  pipePath,
  type DepotRot,
  industryAnchorOf,
  interiorAt,
  interiorOf,
  structurePrice,
  snapSpan,
  type StructureKind,
  MAX_PLATFORM_EXT,
  PLATFORM_CELL_PRICE,
  sideAt,
  signalSpot,
  type SignalSpot,
  guide,
  stationProblem,
  TOOLS,
  usePathPlan,
  usePathPlanSnapshot,
  useCitySnapshot,
  useGame,
  useGameSnapshot,
  useTerraformPlan,
  useTerraformSnapshot,
  useTerrainMap,
  useTerrainStore,
  useInteriorSnapshot,
  useTransport,
  useTransportSnapshot,
  type StopKind,
  type TerrainMap,
  highwayPlan,
  rampProblem,
  isInterchangeTool,
  RAMP_PRICE,
  interchangeSpot,
  type InterchangePlan,
  roadOverHighway,
  planCost,
  roadKindOf,
} from '../sim';
import { getDev } from '../dev/modelEditorStore';

/**
 * GameClock — advances the in-game date from the render loop, scaled by the
 * current game speed (pause/normal/fast). Lives inside the Canvas so it can use
 * useFrame; it mutates GameState imperatively and only publishes on whole-day
 * changes (no per-frame React re-renders).
 */
export function GameClock() {
  const game = useGame();
  useFrame((_, delta) => {
    game.tickClock(delta);
  });
  return null;
}

/**
 * Overlay renderers (roads, rails, industry, forest, icons) depend on cell
 * TYPES and (for slope conforming) heights, but NOT on ordinary terraforming.
 * The terrain surface patches itself in place on height edits; to keep those
 * edits snappy we stop the overlays from re-rendering/rebuilding their geometry
 * unless `cellsVersion` (type changes) or `cellSize` actually changed.
 *
 * `map` identity changes on every edit (incl. pure height edits), so a default
 * React.memo wouldn't help — this comparator keys on the content signature.
 */
function sameCells(
  a: { map: TerrainMap; cellSize: number },
  b: { map: TerrainMap; cellSize: number },
): boolean {
  return (
    a.cellSize === b.cellSize &&
    a.map.cellsVersion === b.map.cellsVersion &&
    a.map.seed === b.map.seed &&
    a.map.size === b.map.size
  );
}

const IndustriesM = memo(Industries, sameCells);
// Stations also redraw when a stop changes without its cells (a refinery's new column).
const StationsM = memo(Stations, (a, b) => sameCells(a, b) && a.map.stations === b.map.stations);
const BuildingIconsM = memo(BuildingIcons, sameCells);
/** A road / rail can be undone this long after it was built. */
const UNDO_MS = 60_000;
// Roads also redraw their stop lines when a control comes or goes.
const RoadsM = memo(Roads, (a, b) => sameCells(a, b) && a.map.controls === b.map.controls);
const RailsM = memo(Rails, sameCells);
const BirdsM = memo(Birds, sameCells);
const LifeM = memo(Life, sameCells);

/**
 * Half-extent of the orthographic shadow frustum. The map is 121 cells × 1 =
 * 122 units; its half-diagonal (~86) plus margin covers it from any angle.
 */
const SHADOW_EXTENT = 92;

/**
 * Lights + exposure + background, all driven live by the "Látvány" tuner
 * (visualSettings). The sun aims at the origin (map centre) from the chosen
 * azimuth/elevation, far enough out that the whole map is in front of the
 * shadow camera's near plane.
 */
function Lights() {
  const v = useVisual();
  const q = useQuality();
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    gl.toneMappingExposure = v.exposure;
  }, [gl, v.exposure]);

  // The sky is a tall thin picture behind everything; the distance fades into its middle colour.
  const picture = useMemo(() => new SkyPicture(), []);
  useEffect(() => {
    scene.background = picture.texture;
    scene.fog = new THREE.Fog('#ffffff', 130, 520);
    return () => {
      scene.background = scene.fog = null;
      picture.texture.dispose();
    };
  }, [scene, picture]);

  const amb = useRef<THREE.AmbientLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const sunRef = useRef<THREE.DirectionalLight>(null);
  // A new shadow-map size needs a fresh render target (three only allocates
  // it once), then a re-bake.
  useEffect(() => {
    const sun = sunRef.current;
    if (!sun) return;
    sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    gl.shadowMap.needsUpdate = true;
  }, [gl, q.shadowMap]);
  // Time of day (0 = midnight, 0.5 = noon). Starts at the slider value and
  // runs forward while the cycle is on.
  const tod = useRef(v.timeOfDay);
  const sky = useRef<Sky | undefined>(undefined);
  const lastStep = useRef<number | null>(null);
  const vRef = useRef(v);
  vRef.current = v;
  useEffect(() => {
    tod.current = v.timeOfDay;
  }, [v.timeOfDay]);
  // A tuned sun/light value changed: force a re-light (+ shadow refresh).
  useEffect(() => {
    lastStep.current = null;
  }, [v.sunAzimuth, v.sunElevation]);

  useFrame((_, delta) => {
    const vv = vRef.current;
    if (vv.dayCycle) tod.current = (tod.current + Math.min(delta, 0.1) / Math.max(10, vv.dayLength)) % 1;
    const sk = (sky.current = skyAt(vv.dayCycle ? tod.current : vv.timeOfDay, vv, sky.current));
    setSkyClock(vv.dayCycle ? tod.current : vv.timeOfDay);
    const sun = sunRef.current;
    if (sun) {
      sun.color.copy(sk.lightColor);
      sun.intensity = sk.lightIntensity;
      const stepKey = sk.sun ? sk.step : -1;
      if (stepKey !== lastStep.current) {
        lastStep.current = stepKey;
        sun.position.set(...sk.pos);
        sun.updateMatrixWorld();
        setSunDir(sun.position);
        gl.shadowMap.needsUpdate = true; // sun moved one step → re-bake shadows
      }
    }
    if (amb.current) {
      amb.current.color.copy(sk.ambientColor);
      amb.current.intensity = sk.ambientIntensity;
    }
    if (hemi.current) {
      hemi.current.color.copy(sk.hemiSky);
      hemi.current.groundColor.copy(sk.hemiGround);
      hemi.current.intensity = sk.hemiIntensity;
    }
    picture.paint(sk);
    if (scene.fog) scene.fog.color.copy(sk.background);
    applyNight(sk.night);
  });

  const sunPos = sunPosition(v.sunAzimuth, v.sunElevation);
  return (
    <>
      <ambientLight ref={amb} intensity={v.ambientIntensity} color={v.ambientColor} />
      <hemisphereLight ref={hemi} args={[v.hemiSky, v.hemiGround, v.hemiIntensity]} />
      <directionalLight
        ref={sunRef}
        position={sunPos}
        color={v.sunColor}
        intensity={v.sunIntensity}
        castShadow
        shadow-mapSize-width={q.shadowMap}
        shadow-mapSize-height={q.shadowMap}
        shadow-camera-left={-SHADOW_EXTENT}
        shadow-camera-right={SHADOW_EXTENT}
        shadow-camera-top={SHADOW_EXTENT}
        shadow-camera-bottom={-SHADOW_EXTENT}
        shadow-camera-near={1}
        shadow-camera-far={320}
        shadow-bias={v.shadowBias}
        shadow-normalBias={v.shadowNormalBias}
      />
    </>
  );
}

/**
 * ShadowController — the key FPS fix.
 *
 * The scene's static shadow casters (≈1700 trees, rocks, terrain, buildings)
 * never move, so re-rendering the shadow map 60×/s is pure waste. We turn OFF
 * the renderer's automatic shadow updates and only recompute the shadow map
 * when something actually changed:
 *   - once on mount and whenever the map (cellsVersion/seed/size) changes,
 *   - whenever a sun/shadow setting in the tuner changes,
 *   - every frame ONLY while the user opted into moving cloud/bird shadows.
 *
 * This is the same idea as drei's <BakeShadows> (freeze the shadow map), but
 * driven so that moving shadow-casters (clouds/birds) still work when enabled,
 * instead of being frozen forever.
 */
function ShadowController({
  mapSig,
  live,
  sunSig,
}: {
  mapSig: string;
  live: boolean;
  sunSig: string;
}) {
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    gl.shadowMap.autoUpdate = live;
    gl.shadowMap.needsUpdate = true; // recompute once now
  }, [gl, live, mapSig, sunSig]);

  // While not live, nudge one extra update on the next frame so geometry that
  // streams in (instanced trees fill their matrices in a layout effect) is
  // captured even if it lands a tick after mount.
  const framesLeft = useRef(2);
  useEffect(() => {
    framesLeft.current = 2;
  }, [mapSig, sunSig, live]);
  useFrame(() => {
    if (live) return;
    if (framesLeft.current > 0) {
      framesLeft.current--;
      gl.shadowMap.needsUpdate = true;
    }
  });
  return null;
}

/** Stop a tool docks onto an industry side (null = not a stop tool). */
function stopToolKind(id: string): StopKind | null {
  return id === 'station' ? 'rail' : id === 'truckstop' ? 'truck' : null;
}

/** The structure a tool builds (null = not a bridge / tunnel tool). */
function structKindOf(id: string): StructureKind | null {
  return id === 'bridge' || id === 'tunnel' ? id : null;
}

/** Track type a tool plans with the two-click planner (null = not a track tool). */
function trackOf(id: string): CellType.Road | CellType.Rail | null {
  return id === 'road' || id === 'dirtroad' || id === 'highway' ? CellType.Road : id === 'rail' ? CellType.Rail : null;
}

function Scene() {
  const { cellSize } = DEFAULT_CONFIG;

  const terrain = useTerrainStore();
  const game = useGame();
  const { activeTool, money } = useGameSnapshot();
  const plan = useTerraformPlan();
  const planSnap = useTerraformSnapshot();
  const pathPlan = usePathPlan();
  const pathSnap = usePathPlanSnapshot();
  const transport = useTransport();
  const { view: networkView } = useTransportSnapshot();
  const map = useTerrainMap();
  const hwPreview = useMemo(
    () => (activeTool === 'highway' && pathSnap.pathbuildingState !== 'idle' ? highwayPlan(map, pathSnap.previewPath) : null),
    [activeTool, pathSnap, map],
  );
  const half = (map.size - 1) / 2;

  // Leaving the raise/lower tools cancels an in-progress selection (but not a
  // batch that's already building).
  useEffect(() => {
    if (activeTool !== 'raise' && activeTool !== 'lower') {
      if (plan.getPhase() === 'selecting') plan.clear();
    }
  }, [activeTool, plan]);

  // The growing city buildings (CityDriver steps them with the game clock).
  const { buildings } = useCitySnapshot();

  // Remember the last cell acted on during a drag so we don't re-process the
  // same cell many times as the pointer wiggles within it.
  const lastCell = useRef<string | null>(null);

  /** World point -> terrain cell index (grid is centered on origin). */
  const cellOf = useCallback(
    (worldX: number, worldZ: number) => ({
      x: Math.round(worldX / cellSize + half),
      z: Math.round(worldZ / cellSize + half),
    }),
    [cellSize, half],
  );

  /** World point -> continuous grid coords (cell centre = integer). */
  const gridOf = useCallback(
    (worldX: number, worldZ: number) => ({ x: worldX / cellSize + half, z: worldZ / cellSize + half }),
    [cellSize, half],
  );

  // Drag-painting tools (bulldoze, terraform selection). Road and rail use the
  // two-click A→B planner below instead.
  const clearing = useRef<'road' | 'rail' | undefined>(undefined);
  const handlePaint = useCallback(
    (worldX: number, worldZ: number) => {
      if (transport.getSnapshot().view) return; // network view: no building
      const { x, z } = cellOf(worldX, worldZ);
      const tool = TOOLS[game.getActiveTool()];
      const key = `${x},${z}`;
      if (key === lastCell.current) return;
      const first = lastCell.current === null;
      lastCell.current = key;

      switch (tool.id) {
        case 'bulldoze': {
          // What the drag started on goes whole all along; a single click takes a lamp / sign only.
          if (first) {
            const c = terrain.inBounds(x, z) ? terrain.getMap().cells[x][z] : null;
            clearing.current = c === CellType.Road ? 'road' : c === CellType.Rail ? 'rail' : undefined;
          }
          terrain.bulldoze(x, z, first ? undefined : clearing.current);
          return;
        }
        case 'raise':
        case 'lower': {
          // Terraforming is batched: clicks/drag only SELECT cells (shown as a
          // red grid). The actual edit happens on confirm (see SidePanel), in
          // one batch. Only sculptable cells can be selected.
          if (!terrain.canTerraform(x, z)) return;
          plan.addCell(x, z, tool.id);
          return;
        }
        default:
          return; // select: no-op; road/rail: click mode
      }
    },
    [terrain, game, plan, cellOf, transport],
  );

  const handleDragChange = useCallback(() => {
    lastCell.current = null;
  }, []);

  // ---- Station tool: hover an industry side, click to dock a station ------
  const [stationHover, setStationHover] = useState<StationHover | null>(null);
  // Rail station platform length (Q cycles 6 / 8 / 10 / 12 cells).
  const platformExt = useRef(0);
  // Which way a truck stop's drive runs (Q turns it round).
  const yardFlip = useRef(false);
  const lastStationW = useRef<[number, number] | null>(null);
  const stationTarget = useCallback(
    (wx: number, wz: number): StationHover | null => {
      const { x, z } = cellOf(wx, wz);
      if (!terrain.inBounds(x, z)) return null;
      const m = terrain.getMap();
      const t = sideAt(m, x, z);
      const tool = game.getActiveTool();
      const ext = tool === 'station' ? platformExt.current : 0;
      const yard = stopToolKind(tool) === 'truck';
      return t ? { ...t, ext, yard, flip: yard && yardFlip.current, problem: guide.lockText(m.cells[t.anchor[0]][t.anchor[1]]) ?? stationProblem(m, t.anchor, t.side, ext, yard) } : null;
    },
    [terrain, cellOf, game],
  );
  useEffect(() => {
    if (stopToolKind(activeTool) === null) setStationHover(null);
    if (stopToolKind(activeTool) === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyQ' || (e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      if (activeTool === 'station') platformExt.current = (platformExt.current + 1) % (MAX_PLATFORM_EXT + 1);
      else yardFlip.current = !yardFlip.current;
      if (lastStationW.current) setStationHover(stationTarget(...lastStationW.current));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTool, stationTarget]);

  // ---- Bridge / tunnel tool: drag (or click) from one end to the other ----------
  const [structPlan, setStructPlanState] = useState<StructPlan | null>(null);
  const structRef = useRef<StructPlan | null>(null);
  const setStructPlan = useCallback((p: StructPlan | null) => {
    structRef.current = p;
    setStructPlanState(p);
  }, []);
  /** The plan from `a` to the cell under (wx, wz), kept on a's row / column. */
  const structTo = useCallback(
    (kind: StructureKind, a: [number, number], wx: number, wz: number): StructPlan => {
      const { x, z } = cellOf(wx, wz);
      const b: [number, number] = Math.abs(x - a[0]) >= Math.abs(z - a[1]) ? [x, a[1]] : [a[0], z];
      // Its ends snap to the nearest place it can stand (e.g. the foot of the hill).
      const s = snapSpan(terrain.getMap(), kind, a, b);
      return { kind, from: a, to: b, ...s, cost: structurePrice(kind, s.a, s.b) };
    },
    [terrain, cellOf],
  );
  const buildStructPlan = useCallback(() => {
    const p = structRef.current;
    setStructPlan(null);
    if (!p || p.problem || !game.canAfford(p.cost)) return;
    if (terrain.buildStructure(p.kind, p.a, p.b)) game.spend(p.cost);
  }, [game, terrain, setStructPlan]);
  useEffect(() => {
    if (!structKindOf(activeTool)) setStructPlan(null);
  }, [activeTool, setStructPlan]);

  // ---- Pipe tool: click the start, then each next point (an L of pipe); Esc ends --
  const [pipeStart, setPipeStart] = useState<[number, number] | null>(null);
  const pipeStartRef = useRef<[number, number] | null>(null);
  const [pipeEnd, setPipeEnd] = useState<[number, number] | null>(null);
  useEffect(() => {
    const stop = () => {
      pipeStartRef.current = null;
      setPipeStart(null);
    };
    if (activeTool !== 'pipe') {
      stop();
      setPipeEnd(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') stop();
    };
    const onCtx = () => stop();
    window.addEventListener('keydown', onKey);
    window.addEventListener('contextmenu', onCtx);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('contextmenu', onCtx);
    };
  }, [activeTool]);

  // ---- Depot tool: hover a spot (the lot is centred on it), Q turns it ---------
  const [depotRot, setDepotRot] = useState<DepotRot>(0);
  const depotRotRef = useRef<DepotRot>(0);
  depotRotRef.current = depotRot;
  const [depotHover, setDepotHover] = useState<{ x0: number; z0: number; problem: string | null } | null>(null);
  const depotTarget = useCallback(
    (wx: number, wz: number) => {
      const { x, z } = cellOf(wx, wz);
      if (game.getActiveTool() === 'oildepot' || game.getActiveTool() === 'refinery') {
        const x0 = x - 3, z0 = z - 3;
        return { x0, z0, problem: oilDepotProblem(terrain.getMap(), x0, z0, depotRotRef.current) };
      }
      const x0 = x - 2, z0 = z - 2;
      return { x0, z0, problem: depotProblem(terrain.getMap(), x0, z0, depotRotRef.current) };
    },
    [terrain, cellOf, game],
  );
  const lastHoverW = useRef<[number, number] | null>(null);
  useEffect(() => {
    if (activeTool !== 'depot' && activeTool !== 'oildepot' && activeTool !== 'refinery') {
      setDepotHover(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyQ' || (e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      const r = ((depotRotRef.current + 1) % 4) as DepotRot;
      depotRotRef.current = r;
      setDepotRot(r);
      if (lastHoverW.current) setDepotHover(depotTarget(...lastHoverW.current));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTool, depotTarget]);

  // ---- Traffic tools: hover a road cell, click to place ---------------------
  const [trafficHover, setTrafficHover] = useState<{ x: number; z: number; problem: string | null; plan?: InterchangePlan } | null>(null);
  // Q with the ramp tool: the old one-cell ramp instead of the long slip roads.
  const shortRampRef = useRef(false);
  const lastTrafficW = useRef<[number, number] | null>(null);
  const trafficTarget = useCallback(
    (wx: number, wz: number): { x: number; z: number; problem: string | null; plan?: InterchangePlan } | null => {
      const kind = controlOfTool(game.getActiveTool());
      const { x, z } = cellOf(wx, wz);
      if (isInterchangeTool(game.getActiveTool()) && terrain.inBounds(x, z)) {
        const full = game.getActiveTool() === 'interchange';
        if (!full && shortRampRef.current) return { x, z, problem: rampProblem(terrain.getMap(), x, z) };
        const plan = interchangeSpot(terrain.getMap(), x, z, full);
        return plan ? { x: plan.x, z: plan.z, problem: plan.problem, plan } : { x, z, problem: 'Autópálya mellé / fölé vidd' };
      }
      if (game.getActiveTool() === 'biground' && terrain.inBounds(x, z)) return roundSpot(terrain.getMap(), x, z);
      if (!kind || !terrain.inBounds(x, z)) return null;
      return { x, z, problem: controlProblem(terrain.getMap(), x, z, kind) };
    },
    [game, terrain, cellOf],
  );
  useEffect(() => {
    if (controlOfTool(activeTool) === null && !isInterchangeTool(activeTool) && activeTool !== 'biground') setTrafficHover(null);
    if (activeTool !== 'ramp') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyQ' || e.repeat || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement | null)?.tagName ?? '')) return;
      shortRampRef.current = !shortRampRef.current;
      if (lastTrafficW.current) setTrafficHover(trafficTarget(...lastTrafficW.current));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTool, trafficTarget]);

  // ---- Signal tool: hover a track, click to place / turn round -----------
  const [signalHover, setSignalHover] = useState<SignalSpot | null>(null);
  useEffect(() => {
    if (activeTool !== 'signal') setSignalHover(null);
  }, [activeTool]);

  // ---- Two-click (Point A → Point B) road/rail planner -------------------
  //   idle          --click valid cell-->  selecting_end (A = startNode)
  //   selecting_end --hover-->             A* preview (green / red hologram)
  //   selecting_end --click-->             build previewPath, pay, -> idle
  //   selecting_end --right-click / Esc--> cancel, -> idle
  // The 2nd click builds the piece and the next one starts at its end,
  // until Esc / right click. Shift: straight on only.
  useEffect(() => {
    if (trackOf(activeTool) === null) return;
    const set = (e: KeyboardEvent) => {
      if (e.key === 'Shift') pathPlan.setStraight(terrain.getMap(), e.type === 'keydown');
      // Q: right-angled roads, or curves and diagonals too.
      if (e.code === 'KeyQ' && e.type === 'keydown' && !e.repeat && (roadKindOf(activeTool) || activeTool === 'highway') && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement | null)?.tagName ?? '')) pathPlan.toggleSquare(terrain.getMap());
    };
    const off = () => pathPlan.setStraight(terrain.getMap(), false);
    window.addEventListener('keydown', set);
    window.addEventListener('keyup', set);
    window.addEventListener('blur', off);
    return () => {
      window.removeEventListener('keydown', set);
      window.removeEventListener('keyup', set);
      window.removeEventListener('blur', off);
      off();
    };
  }, [activeTool, pathPlan, terrain]);

  /** Undo (Ctrl / Cmd + Z): what the last roads / rails replaced, and their price. */
  const undoStack = useRef<Array<{ before: TerrainMap; after: TerrainMap; cost: number; at: number }>>([]);
  /** Build the current plan (road, motorway or rail) and pay for it. False if it can't be. */
  const buildPlan = useCallback((): boolean => {
    const p = pathPlan.getSnapshot();
    const tool = game.getActiveTool();
    const before = terrain.getMap();
    const kind = tool === 'highway' ? 'highway' : roadKindOf(tool) ?? 'main';
    const cost = planCost(before, p, kind);
    if (!game.canAfford(cost)) return false;
    if (p.type === CellType.Rail) {
      if (p.blocked || !p.rail || p.rail.pts.length < 4 || terrain.buildRail(p.rail) === 0) return false;
    } else if (kind === 'highway') {
      const h = highwayPlan(before, p.previewPath);
      if (h.problem || terrain.buildHighway(h) === 0) return false;
    } else {
      if (p.blocked || p.previewPath.length === 0 || roadOverHighway(before, p.previewPath, p.spans)) return false;
      terrain.buildPath(p.previewPath, kind, p.spans);
    }
    const after = terrain.getMap();
    if (after === before) return false;
    game.spend(cost);
    undoStack.current.push({ before, after, cost, at: performance.now() });
    if (undoStack.current.length > 20) undoStack.current.shift();
    return true;
  }, [pathPlan, game, terrain]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement | null)?.tagName ?? '')) return;
      const u = undoStack.current.pop();
      if (!u) return;
      e.preventDefault();
      // Only at once, and only if nothing else has been built since.
      if (performance.now() - u.at > UNDO_MS || !terrain.restore(u.before, u.after)) {
        undoStack.current = [];
        return;
      }
      game.refund(u.cost);
      const prev = undoStack.current[undoStack.current.length - 1];
      if (prev && prev.after === u.before) prev.after = terrain.getMap();
      pathPlan.clear();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [terrain, game, pathPlan]);

  /** Release of a drawing drag: build what was drawn (if it can be and is paid for). */
  const finishDrawing = useCallback(() => {
    const p = pathPlan.getSnapshot();
    if (p.pathbuildingState !== 'drawing') return;
    if (p.type === CellType.Rail || p.previewPath.length > 1) buildPlan();
    pathPlan.clear();
  }, [pathPlan, buildPlan]);

  const clickMode = useMemo(
    () => ({
      // Select: a click (not a drag — that pans) on an industry opens its interior.
      active: () => {
        const t = game.getActiveTool();
        if (transport.getSnapshot().view) return false; // network view: stop markers take the clicks
        return trackOf(t) !== null || stopToolKind(t) !== null || controlOfTool(t) !== null || isInterchangeTool(t) || t === 'biground' || structKindOf(t) !== null || t === 'depot' || t === 'oildepot' || t === 'refinery' || t === 'pipe' || t === 'signal' || (t === 'select' && !getDev().editorOn);
      },
      onHover: (wx: number, wz: number) => {
        const sk = structKindOf(game.getActiveTool());
        if (sk) {
          const p = structRef.current;
          if (p) {
            const q = structTo(sk, p.from, wx, wz);
            if (q.to[0] !== p.to[0] || q.to[1] !== p.to[1]) setStructPlan(q);
          }
          return;
        }
        if (game.getActiveTool() === 'signal') {
          const g = gridOf(wx, wz);
          const h = signalSpot(terrain.getMap(), g.x, g.z);
          setSignalHover((cur) =>
            cur && h && cur.x === h.x && cur.z === h.z && cur.mode === h.mode && cur.problem === h.problem && cur.existing === h.existing ? cur : h,
          );
          return;
        }
        if (game.getActiveTool() === 'pipe') {
          const c = cellOf(wx, wz);
          setPipeEnd((cur) => (cur && cur[0] === c.x && cur[1] === c.z ? cur : [c.x, c.z]));
          return;
        }
        if (game.getActiveTool() === 'depot' || game.getActiveTool() === 'oildepot' || game.getActiveTool() === 'refinery') {
          lastHoverW.current = [wx, wz];
          const h = depotTarget(wx, wz);
          setDepotHover((cur) => (cur && cur.x0 === h.x0 && cur.z0 === h.z0 && cur.problem === h.problem ? cur : h));
          return;
        }
        if (controlOfTool(game.getActiveTool()) !== null || isInterchangeTool(game.getActiveTool()) || game.getActiveTool() === 'biground') {
          lastTrafficW.current = [wx, wz];
          const h = trafficTarget(wx, wz);
          setTrafficHover((cur) => (cur && h && cur.x === h.x && cur.z === h.z && cur.problem === h.problem ? cur : h));
          return;
        }
        if (stopToolKind(game.getActiveTool()) !== null) {
          lastStationW.current = [wx, wz];
          const h = stationTarget(wx, wz);
          setStationHover((cur) =>
            cur && h && cur.anchor[0] === h.anchor[0] && cur.anchor[1] === h.anchor[1] && cur.side === h.side && cur.problem === h.problem && cur.ext === h.ext
              ? cur
              : h,
          );
          return;
        }
        if (pathPlan.getSnapshot().pathbuildingState !== 'selecting_end') return;
        const g = gridOf(wx, wz);
        if (!terrain.inBounds(Math.round(g.x), Math.round(g.z))) return;
        pathPlan.preview(terrain.getMap(), g);
      },
      // Road / rail: dragging draws the track along the cursor (see PathPlan).
      dragStart: (wx: number, wz: number) => {
        const sk = structKindOf(game.getActiveTool());
        if (sk) {
          const { x, z } = cellOf(wx, wz);
          setStructPlan(structTo(sk, [x, z], wx, wz));
          return true;
        }
        const type = trackOf(game.getActiveTool());
        if (type === null || pathPlan.getSnapshot().pathbuildingState === 'selecting_end') return false;
        // On an empty bridge / tunnel a click lays the road / rail (onClick).
        const c = cellOf(wx, wz);
        const span = interiorAt(terrain.getMap(), c.x, c.z);
        if (span && !span.carries) return false;
        const g = gridOf(wx, wz);
        return pathPlan.drawBegin(terrain.getMap(), g, type, game.getActiveTool() === 'highway');
      },
      dragMove: (wx: number, wz: number) => {
        const p = structRef.current;
        if (p) {
          const q = structTo(p.kind, p.from, wx, wz);
          if (q.to[0] !== p.to[0] || q.to[1] !== p.to[1]) setStructPlan(q);
          return;
        }
        pathPlan.drawTo(terrain.getMap(), gridOf(wx, wz));
      },
      dragEnd: () => {
        if (structRef.current) buildStructPlan();
        else finishDrawing();
      },
      onClick: (wx: number, wz: number) => {
        const tool = TOOLS[game.getActiveTool()];
        if (tool.id === 'select') {
          const { x, z } = cellOf(wx, wz);
          if (!terrain.inBounds(x, z)) return;
          const m = terrain.getMap();
          // An industry (or one of its stops): its panel (stops in / out, shares); a depot: its limits.
          const st = stationAt(m, x, z);
          const a = industryAnchorOf(m, x, z) ?? (st && m.cells[st.anchor[0]][st.anchor[1]] !== CellType.CityCenter ? st.anchor : null);
          // The city (or one of its stops): its panel, the way inside.
          const city = !a && (m.cells[x][z] === CellType.CityCenter || st) ? cityBounds(m) : null;
          selection.set(a ? [a[0], a[1]] : city ? [city.x0, city.z0] : null);
          return;
        }
        const sk = structKindOf(tool.id);
        if (sk) {
          const p = structRef.current;
          if (!p) {
            const { x, z } = cellOf(wx, wz);
            setStructPlan(structTo(sk, [x, z], wx, wz));
          } else {
            setStructPlan(structTo(sk, p.from, wx, wz));
            buildStructPlan();
          }
          return;
        }
        if (tool.id === 'signal') {
          const g = gridOf(wx, wz);
          const h = signalSpot(terrain.getMap(), g.x, g.z);
          if (!h || h.problem) return;
          if (h.existing >= 0) terrain.placeSignal(g.x, g.z); // turn it round (free)
          else if (game.canAfford(tool.cost) && terrain.placeSignal(g.x, g.z) === 'new') game.spend(tool.cost);
          setSignalHover(signalSpot(terrain.getMap(), g.x, g.z));
          return;
        }
        if (tool.id === 'depot' || tool.id === 'oildepot' || tool.id === 'refinery') {
          const h = depotTarget(wx, wz);
          if (h.problem || !game.canAfford(tool.cost)) return;
          const ok =
            tool.id === 'depot'
              ? terrain.buildDepot(h.x0, h.z0, depotRotRef.current)
              : terrain.buildOilDepot(h.x0, h.z0, depotRotRef.current, tool.id === 'refinery' ? 'refinery' : 'oil');
          if (ok) game.spend(tool.cost);
          setDepotHover(depotTarget(wx, wz));
          return;
        }
        if (tool.id === 'pipe') {
          // First click: the start; next clicks lay an L of pipe to the cursor and
          // go on from there (Esc / right click: done).
          const c = cellOf(wx, wz);
          const a = pipeStartRef.current;
          if (!a) {
            pipeStartRef.current = [c.x, c.z];
            setPipeStart([c.x, c.z]);
            return;
          }
          const path = pipePath(a, [c.x, c.z]);
          const cost = pipeCost(terrain.getMap(), path);
          if (!game.canAfford(cost)) return;
          if (terrain.layPipe(path) > 0) game.spend(cost);
          pipeStartRef.current = [c.x, c.z];
          setPipeStart([c.x, c.z]);
          return;
        }
        if (isInterchangeTool(tool.id)) {
          const h = trafficTarget(wx, wz);
          const cost = h?.plan?.cost ?? RAMP_PRICE;
          if (!h || h.problem || !game.canAfford(cost)) return;
          const before = terrain.getMap();
          if (h.plan ? terrain.buildInterchange(h.plan) : terrain.buildRamp(h.x, h.z)) {
            game.spend(cost);
            undoStack.current.push({ before, after: terrain.getMap(), cost, at: performance.now() });
          }
          setTrafficHover(trafficTarget(wx, wz));
          return;
        }
        if (tool.id === 'biground') {
          const h = trafficTarget(wx, wz);
          if (!h || h.problem || !game.canAfford(tool.cost)) return;
          const before = terrain.getMap();
          if (terrain.buildRound(h.x, h.z)) {
            game.spend(tool.cost);
            undoStack.current.push({ before, after: terrain.getMap(), cost: tool.cost, at: performance.now() });
          }
          setTrafficHover(trafficTarget(wx, wz));
          return;
        }
        const control = controlOfTool(tool.id);
        if (control) {
          const h = trafficTarget(wx, wz);
          if (!h || h.problem || !game.canAfford(tool.cost)) return;
          if (terrain.setControl(h.x, h.z, control)) game.spend(tool.cost);
          setTrafficHover(trafficTarget(wx, wz));
          return;
        }
        const stop = stopToolKind(tool.id);
        if (stop) {
          const h = stationTarget(wx, wz);
          if (!h) return;
          const cost = tool.cost + 2 * h.ext * PLATFORM_CELL_PRICE;
          if (h.problem || !game.canAfford(cost)) return;
          if (terrain.buildStation(h.anchor, h.side, stop, h.ext, h.flip)) game.spend(cost);
          setStationHover(stationTarget(wx, wz));
          return;
        }
        const type = trackOf(tool.id);
        if (type === null) return;
        const g = gridOf(wx, wz);
        if (!terrain.inBounds(Math.round(g.x), Math.round(g.z))) return;
        const m = terrain.getMap();
        const snap = pathPlan.getSnapshot();

        // A click on an empty bridge / tunnel lays the road / rail on it.
        if (snap.pathbuildingState === 'idle') {
          const c = cellOf(wx, wz);
          const span = interiorAt(m, c.x, c.z);
          if (span && !span.carries) {
            const cost = interiorOf(span).length * tool.cost;
            if (game.canAfford(cost) && terrain.layOnStructure(span.id, type === CellType.Rail ? 'rail' : 'road')) game.spend(cost);
            return;
          }
        }

        if (snap.pathbuildingState === 'idle') {
          // Point A: must be a point the track can use.
          if (canStartRoute(m, g, type)) pathPlan.begin(m, g, type, tool.id === 'highway');
          return;
        }

        // Point B: make sure the route ends exactly at the clicked point.
        pathPlan.preview(m, g, true);
        const p = pathPlan.getSnapshot();
        // Red hologram = refuse (blocked route or not enough money).
        if (!buildPlan()) return;
        // Chain: the next piece starts where this one ended.
        if (type === CellType.Rail && p.rail) {
          const n = p.rail.pts.length;
          pathPlan.continueRail(terrain.getMap(), { x: p.rail.pts[n - 2], z: p.rail.pts[n - 1] });
        } else if (tool.id === 'highway') pathPlan.clear();
        else pathPlan.continueRoad(terrain.getMap(), p.previewPath[p.previewPath.length - 1]);
      },
    }),
    [game, terrain, pathPlan, gridOf, stationTarget, trafficTarget, depotTarget, cellOf, transport, finishDrawing, buildPlan, structTo, buildStructPlan, setStructPlan],
  );

  // Switching tool (or road <-> rail) drops an unfinished plan.
  useEffect(() => {
    const s = pathPlan.getSnapshot();
    if (s.pathbuildingState !== 'idle' && trackOf(activeTool) !== s.type) pathPlan.clear();
  }, [activeTool, pathPlan]);

  // The map changed while planning (another build, city growth): re-route.
  useEffect(() => {
    pathPlan.refresh(terrain.getMap());
  }, [map.cellsVersion, map.version, terrain, pathPlan]);

  // Cancel: Escape, or a right CLICK (press + release without dragging — a
  // right DRAG still orbits the camera).
  useEffect(() => {
    let rightDown: { x: number; y: number } | null = null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Esc cancels an unfinished route / bridge; with none, it drops the tool.
      if (structRef.current) setStructPlan(null);
      else if (pathPlan.getSnapshot().pathbuildingState !== 'idle') pathPlan.clear();
      else game.setActiveTool('select');
    };
    const onDown = (e: PointerEvent) => {
      if (e.button === 2) rightDown = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      if (e.button !== 2 || !rightDown) return;
      const moved = Math.hypot(e.clientX - rightDown.x, e.clientY - rightDown.y);
      rightDown = null;
      if (moved < 6) {
        pathPlan.clear();
        setStructPlan(null);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerup', onUp, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onUp, true);
    };
  }, [pathPlan, game, setStructPlan]);

  // Shared click + drag handlers, attached to the terrain surface so each hit
  // lands on the real geometry under the cursor.
  const buildHandlers = usePointerBuild(handlePaint, handleDragChange, clickMode);

  // Safety net: if the pointer is released anywhere (even off the pick plane),
  // clear the dedupe key so a stuck drag can't keep painting.
  useEffect(() => {
    const onUp = () => {
      lastCell.current = null;
      // A drawing drag released off the map: build it all the same.
      if (pathPlan.getSnapshot().pathbuildingState === 'drawing') finishDrawing();
    };
    window.addEventListener('pointerup', onUp);
    return () => window.removeEventListener('pointerup', onUp);
  }, [pathPlan, finishDrawing]);

  // Shadow-map updates: static by default (compute once), live only when the
  // user turns on moving cloud/bird shadows. Sun settings trigger a recompute.
  const shadowVis = useVisualKeys([
    'cloudShadows',
    'cloudsVisible',
    'birdsVisible',
    'sunAzimuth',
    'sunElevation',
    'sunIntensity',
    'shadowBias',
    'shadowNormalBias',
  ] as const);
  const { liveShadows: liveOptIn } = useVisualKeys(['liveShadows'] as const);
  // Only pay for 60 fps shadow updates when the user opts in AND something that
  // moves actually casts a shadow. Otherwise the shadow map is computed once.
  const liveShadows =
    liveOptIn &&
    ((shadowVis.cloudShadows && shadowVis.cloudsVisible) || shadowVis.birdsVisible);
  // (Without live mode clouds still cast cheap shader-projected shadows.)
  const sunSig = [
    shadowVis.sunAzimuth,
    shadowVis.sunElevation,
    shadowVis.sunIntensity,
    shadowVis.shadowBias,
    shadowVis.shadowNormalBias,
  ].join('|');
  const mapSig = `${map.seed}:${map.size}:${map.cellsVersion}`;

  return (
    <>
      <CameraRig cellSize={cellSize} />
      <SoundDriver cellSize={cellSize} />
      <GameClock />
      <PerfProbe />
      <ShadowController mapSig={mapSig} live={liveShadows} sunSig={sunSig} />

      {/* Lighting — warm "diorama" look: soft warm ambient, a cool sky / green
          ground bounce, and one strong shadow-casting sun. */}
      <Lights />

      {/* The land: ground, water, plants, the board's cut side. Carries the
          build handlers, so every click hits the surface under the cursor. */}
      <LandSurface map={map} handlers={buildHandlers} building={activeTool !== 'select' && !networkView} />
      {/* Sailboats on the lakes. */}
      <LifeM map={map} cellSize={cellSize} />
      {/* Overlays below are memoized on cellsVersion, so a pure terraform
          (height) edit doesn't rebuild their geometry — only the land
          does. They refresh when a cell TYPE changes. */}
      {/* Drifting low-poly clouds (cast soft shadows on the map). */}
      <Clouds extent={(map.size / 2) * cellSize + 14} seed={map.seed} />
      {/* Little flocks circling over the forests. */}
      <BirdsM map={map} cellSize={cellSize} />
      {/* Auto-generated special buildings (mills, mines, power plant, factory). */}
      <EditorPick>
        <IndustriesM map={map} cellSize={cellSize} />
        {/* Stations docked onto industry sides (their track is in Rails). */}
        <StationsM map={map} cellSize={cellSize} />
      </EditorPick>
      {/* Lights, signs, roundabout islands. */}
      <TrafficControls map={map} cellSize={cellSize} />
      <RoundIslands map={map} cellSize={cellSize} />
      {structPlan && <StructurePreview map={map} cellSize={cellSize} plan={structPlan} canAfford={money >= structPlan.cost} />}
      {activeTool === 'pipe' && <PipePreview map={map} cellSize={cellSize} start={pipeStart} end={pipeEnd} money={money} />}
      {depotHover && (activeTool === 'oildepot' || activeTool === 'refinery') && (
        <OilDepotPlacement
          map={map}
          cellSize={cellSize}
          x0={depotHover.x0}
          z0={depotHover.z0}
          rot={depotRot}
          problem={depotHover.problem}
          cost={TOOLS[activeTool].cost}
          canAfford={money >= TOOLS[activeTool].cost}
          refinery={activeTool === 'refinery'}
        />
      )}
      {depotHover && activeTool === 'depot' && (
        <DepotPlacement
          map={map}
          cellSize={cellSize}
          x0={depotHover.x0}
          z0={depotHover.z0}
          rot={depotRot}
          problem={depotHover.problem}
          cost={TOOLS.depot.cost}
          canAfford={money >= TOOLS.depot.cost}
        />
      )}
      {trafficHover?.plan && isInterchangeTool(activeTool) && (
        <InterchangePreview map={map} cellSize={cellSize} plan={trafficHover.plan} label={activeTool === 'ramp' ? 'Le- és felhajtó' : 'Csomópont'} canAfford={money >= trafficHover.plan.cost} />
      )}
      {trafficHover && !trafficHover.plan && (controlOfTool(activeTool) || isInterchangeTool(activeTool) || activeTool === 'biground') && (
        <TrafficPreview
          map={map}
          cellSize={cellSize}
          x={trafficHover.x}
          z={trafficHover.z}
          kind={controlOfTool(activeTool) ?? (activeTool === 'biground' ? 'biground' : 'ramp')}
          problem={trafficHover.problem}
          cost={activeTool === 'ramp' ? RAMP_PRICE : TOOLS[activeTool].cost}
          canAfford={money >= (activeTool === 'ramp' ? RAMP_PRICE : TOOLS[activeTool].cost)}
        />
      )}
      {/* Trucks on their lines (+ the "+$" of deliveries). */}
      <Trucks map={map} cellSize={cellSize} />
      <Trains map={map} cellSize={cellSize} />
      <RailSignals map={map} cellSize={cellSize} />
      <LevelCrossings map={map} cellSize={cellSize} />
      {signalHover && activeTool === 'signal' && (
        <SignalPreview map={map} cellSize={cellSize} spot={signalHover} canAfford={money >= TOOLS.signal.cost} />
      )}
      {/* Network view: grey veil, stops, metro-style lines (Járatok tab). */}
      {networkView && <NetworkView map={map} cellSize={cellSize} />}
      {stationHover && (
        <StationPreview
          map={map}
          cellSize={cellSize}
          hover={stationHover}
          kind={stopToolKind(activeTool) ?? 'rail'}
          cost={TOOLS[activeTool].cost + 2 * stationHover.ext * PLATFORM_CELL_PRICE}
          canAfford={money >= TOOLS[activeTool].cost + 2 * stationHover.ext * PLATFORM_CELL_PRICE}
        />
      )}
      {/* Dev model editor: selection outline + move / rotate / scale gizmo. */}
      <EditorGizmo />
      {/* Floating UI icons above special buildings (for easy identification). */}
      <BuildingIconsM map={map} cellSize={cellSize} />
      <CityLabel map={map} cellSize={cellSize} />
      {/* Roads: flat on ground, raised onto hills. */}
      <RoadsM map={map} cellSize={cellSize} />
      {/* Rails: gravel bed + sleepers + metal rails, slope-aware. */}
      <RailsM map={map} cellSize={cellSize} />
      <Structures map={map} cellSize={cellSize} />
      <Pipes map={map} cellSize={cellSize} />

      {/* Auto-spawned city buildings that grow taller as they level up. */}
      <CityBuildings buildings={buildings} map={map} cellSize={cellSize} />
      <CityPlot map={map} cellSize={cellSize} />

      {/* Pending terraform selection: red while selecting, yellow while the
          short build timer runs. */}
      <TerraformSelection plan={planSnap} map={map} cellSize={cellSize} />

      {/* Two-click road/rail planner: green hologram of the A* route, red if
          blocked or unaffordable. */}
      {pathSnap.pathbuildingState !== 'idle' && (
        <PathPreview
          path={pathSnap.previewPath}
          spans={hwPreview && !hwPreview.problem ? hwPreview.spans : pathSnap.spans}
          highway={hwPreview && !hwPreview.problem ? hwPreview : null}
          red={
            pathSnap.blocked ||
            money < planCost(map, pathSnap, activeTool === 'highway' ? 'highway' : roadKindOf(activeTool) ?? 'main') ||
            (activeTool === 'highway' && !!hwPreview?.problem) ||
            ((activeTool === 'road' || activeTool === 'dirtroad') && !!roadOverHighway(map, pathSnap.previewPath, pathSnap.spans))
          }
          map={map}
          cellSize={cellSize}
          rail={pathSnap.type === CellType.Rail}
          railPts={pathSnap.rail?.pts}
          switchAtStart={pathSnap.rail?.start?.kind === 'mid'}
          switchAtEnd={pathSnap.rail?.end?.kind === 'mid'}
          start={pathSnap.startNode}
        />
      )}
    </>
  );
}

export function GameCanvas() {
  // While a factory's inside is open the map isn't visible: stop rendering it
  // (the clock goes on in there, see FactoryView).
  const { open } = useInteriorSnapshot();
  const q = useQuality();
  return (
    <Canvas
      frameloop={open ? 'never' : q.fps > 0 ? 'demand' : 'always'}
      dpr={q.dpr}
      shadows="soft"
      camera={{ position: [90, 90, 90], fov: 50, near: 0.1, far: 2000 }}
      style={{ position: 'absolute', inset: 0 }}
    >
      <Scene />
      {!open && q.fps > 0 && <FrameLimiter fps={q.fps} />}
    </Canvas>
  );
}
