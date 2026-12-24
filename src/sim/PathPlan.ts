/**
 * PathPlan — state of the two-click (Point A → Point B) road/rail planner.
 *
 * Pure TypeScript, observable (same pattern as TerraformPlan):
 *   - `pathbuildingState`: 'idle' (waiting for the first click) or
 *     'selecting_end' (A is fixed, the route follows the cursor);
 *   - `startNode`: the A cell (`startPt`: the exact clicked point);
 *   - `previewPath`: ROAD route cells from A to the hovered cell;
 *   - `rail`: RAIL plan — a smooth centre-line (railRoute.ts).
 * Both are drawn as the green (or red, if `blocked`) hologram.
 *
 * DRAWING ('drawing'): instead of two clicks the player drags, and it is
 * built on release.
 *
 * ROAD: the shortest route to the cursor with few bends, round obstacles
 * (pathfind.ts), bridging water and going under motorways by itself. A drag
 * steers it: cells further than TRAIL_NEAR from where the cursor went cost
 * extra, so of the many equally short routes it takes the one that was drawn.
 * Shift: straight on only. Clicking builds it and goes on from its end.
 *
 * RAIL (Voxel Tycoon-like): from its start the shortest track to the cursor,
 * any length — straight on from the start heading, then curves (swinging the
 * cursor sideways bends it). It only takes a small detour round obstacles
 * (railRoute DETOUR); a bigger one is shown red. Shift: straight on only.
 * Clicking lays it and the next piece starts at its end (Esc / right click
 * stops); a drag is built on release.
 *
 * Points are grid coordinates (cell centre = integer). The building itself is
 * done by the canvas (TerrainStore + GameState).
 */

import { hwAt } from './highway';
import { hwNext, hwPrev } from './hwShape';
import { DIR8, opp8 } from './roadDiag';
import { cellsToBuild, findTrackPath, isTrackPassable, type GridCell, type TrackType } from './pathfind';
import { interiorOf, type PlannedSpan } from './structures';
import { canRailCell, EMPTY_NET, snapToNet } from './railNet';
import { planRail, type RailPlan } from './railRoute';
import { CellType, type TerrainMap } from './terrain';

export type PlanStep = GridCell;

/** Unit steps of the 8 headings (0 = +x, counter-clockwise). */
const STEP: ReadonlyArray<[number, number]> = [
  [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1],
];

/**
 * The rail planner's goal. Straight (Shift): the cursor projected onto the
 * straight line on from the start — along the track the start snapped to,
 * else the octilinear direction closest to the cursor.
 */
function railGoal(start: GridPoint, goal: GridPoint, straight: boolean, from: RailPlan | null): GridPoint {
  if (!straight) return goal;
  const dx = goal.x - start.x, dz = goal.z - start.z;
  // Off a dead end: on along it (a switch from a mid-track snap must curve).
  const sn = from?.start?.kind === 'end' ? from.start : null;
  const o = sn ? { x: sn.x, z: sn.z } : { x: Math.round(start.x), z: Math.round(start.z) };
  let best = STEP[0], bd = -Infinity;
  for (const st of STEP) {
    if (sn && (Math.abs(st[0] * sn.tz - st[1] * sn.tx) > 1e-3 || st[0] * sn.tx + st[1] * sn.tz < 0)) continue;
    const d = (st[0] * dx + st[1] * dz) / Math.hypot(st[0], st[1]);
    if (d > bd) {
      bd = d;
      best = st;
    }
  }
  const k = Math.max(1, Math.round((best[0] * dx + best[1] * dz) / (best[0] * best[0] + best[1] * best[1])));
  return { x: o.x + best[0] * k, z: o.z + best[1] * k };
}

export interface GridPoint {
  x: number;
  z: number;
}

/** Can a route of `type` start at this point? */
export function canStartRoute(map: TerrainMap, p: GridPoint, type: TrackType): boolean {
  const c = { x: Math.round(p.x), z: Math.round(p.z) };
  if (c.x < 0 || c.z < 0 || c.x >= map.size || c.z >= map.size) return false;
  if (type === CellType.Rail) return !!snapToNet(map.railNet ?? EMPTY_NET, p.x, p.z) || canRailCell(map, c.x, c.z);
  return isTrackPassable(map, c.x, c.z, type);
}

/** How far from the drawn line a road may run at no extra cost (cells), and the cost beyond. */
const TRAIL_NEAR = 2;
const TRAIL_COST = 0.4;
/** … with diagonals (they save more by cutting across), and only once the way drawn bends this far off a straight line (share of its length + cells). */
const TRAIL_COST_DIAG = 1;
const TRAIL_BEND = 0.12;
const TRAIL_BEND_MIN = 2.5;
/** The cursor on something no road can be on: the route goes to a free cell this near instead. */
const GOAL_NEAR = 2;

/** Carrying on a motorway from its end (or the road cell joined to it): the direction it goes on in. */
function motorwayHead(map: TerrainMap, c: GridCell): number | undefined {
  if (!map.highway?.size) return undefined;
  const n = map.size, k = c.x * n + c.z, d = hwAt(map, c.x, c.z);
  if (d >= 0) return hwNext(map.highway, n, k) < 0 ? d : hwPrev(map.highway, n, k) < 0 ? opp8(d) : undefined;
  for (let e = 0; e < 4; e++) {
    const x = c.x + DIR8[e][0], z = c.z + DIR8[e][1], h = hwAt(map, x, z);
    if (h === opp8(e) || h === e) return opp8(e); // it ends here / starts from here
  }
  return undefined;
}

/** Why no road gets to cell `c` — Hungarian, for the plan card. */
function roadObstacle(map: TerrainMap, c: GridCell): string {
  const t = map.cells[c.x]?.[c.z];
  if (t === undefined) return 'A térkép szélén túl';
  if (t === CellType.Verge) return 'Átlós út széle — magára az útra kösd rá';
  if (t === CellType.Water) return 'Víz — húzd egyenesen a túlsó partig, és híd lesz belőle';
  if (map.highway?.has(c.x * map.size + c.z)) return 'Autópálya — húzd egyenesen a túloldalára: aluljáró lesz (vagy tegyél mellé felhajtót)';
  if (t === CellType.Rail) return 'Sín — csak egyenes szakaszon, merőlegesen lehet átmenni rajta';
  if (t === CellType.Empty || t === CellType.Hill || t === CellType.Forest) return 'Túl meredek — szintezd el (R / F), vagy kerüld meg';
  return 'Épület áll itt — kerüld meg';
}

export type PathBuildingState = 'idle' | 'selecting_end' | 'drawing';

export interface PathPlanSnapshot {
  pathbuildingState: PathBuildingState;
  startNode: GridCell | null;
  startPt: GridPoint | null;
  previewPath: PlanStep[];
  /** Rail plan (rail tool only). */
  rail: RailPlan | null;
  /** Track type being planned. */
  type: TrackType;
  /** Goal not reachable / not buildable — red hologram, click refused. */
  blocked: boolean;
  /** Bridges / underpasses a road plan builds on the way. */
  spans: PlannedSpan[];
  /** Roads: right angles only (Q), no diagonals and curves. */
  square: boolean;
  /** Why a road plan is blocked (Hungarian). */
  why: string | null;
  /** Cost units: new road cells, or rail length in cells. */
  newCells: number;
}

type Listener = () => void;

const IDLE: PathPlanSnapshot = {
  pathbuildingState: 'idle',
  startNode: null,
  startPt: null,
  previewPath: [],
  rail: null,
  type: CellType.Road,
  blocked: false,
  spans: [],
  square: false,
  why: null,
  newCells: 0,
};

export class PathPlan {
  private snap: PathPlanSnapshot = IDLE;
  private readonly listeners = new Set<Listener>();
  /** Last hovered goal key, to skip recomputing while the cursor stays put. */
  private lastGoal: string | null = null;
  private goalPt: GridPoint | null = null;
  /** Shift held: straight on only. */
  private straight = false;
  /** Right angles only, no diagonal roads (Q). */
  private square = false;
  /** Drawing a motorway: its own rules check the route (highway.ts). */
  private free = false;
  /** Road drawing: the cells near the cursor's way so far, and where it is now. */
  private near = new Set<number>();
  private pen: GridCell | null = null;
  private way: GridCell[] = [];

  getSnapshot(): PathPlanSnapshot {
    return this.snap;
  }

  /** First click: fix A and enter 'selecting_end'. */
  begin(map: TerrainMap, start: GridPoint, type: TrackType, free = false): void {
    this.free = free;
    this.near.clear();
    this.way = [];
    this.pen = null;
    const cell = { x: Math.round(start.x), z: Math.round(start.z) };
    this.snap = {
      ...IDLE,
      pathbuildingState: 'selecting_end',
      startNode: cell,
      startPt: { ...start },
      previewPath: type === CellType.Rail ? [] : [cell],
      type,
      newCells: type === CellType.Rail || map.cells[cell.x][cell.z] === type ? 0 : 1,
    };
    this.lastGoal = null;
    this.goalPt = { ...start };
    this.emit();
  }

  /** Hover: recompute the route to `goal` (no-op if it hasn't moved enough). */
  preview(map: TerrainMap, goal: GridPoint, force = false): void {
    const s = this.snap;
    if (s.pathbuildingState !== 'selecting_end' || !s.startNode || !s.startPt) return;
    // Rail re-plans every half cell (finer snapping onto tracks); road per cell.
    const q = s.type === CellType.Rail ? 2 : 1;
    const key = `${Math.round(goal.x * q)},${Math.round(goal.z * q)}`;
    if (!force && key === this.lastGoal) return;
    this.lastGoal = key;
    this.goalPt = { ...goal };
    if (s.type === CellType.Rail) {
      const rail = planRail(map, s.startPt, railGoal(s.startPt, goal, this.straight, s.rail));
      this.snap = { ...s, rail, blocked: rail.blocked || rail.pts.length < 4, newCells: Math.ceil(rail.length) };
    } else {
      const gc = { x: Math.round(goal.x), z: Math.round(goal.z) };
      this.snap = { ...s, ...this.planRoad(map, s.startNode, gc) };
    }
    this.emit();
  }

  /** The road from `start` to `goal` (see the top). */
  private planRoad(map: TerrainMap, start: GridCell, goal: GridCell): Pick<PathPlanSnapshot, 'previewPath' | 'blocked' | 'spans' | 'square' | 'why' | 'newCells'> {
    const n = map.size;
    const usable = (c: GridCell) => c.x >= 0 && c.z >= 0 && c.x < n && c.z < n && (this.free || (isTrackPassable(map, c.x, c.z, CellType.Road) && !map.highway?.has(c.x * n + c.z)));
    let to = goal;
    const diag = !this.free && !this.square;
    let axis: 'x' | 'z' | 'p' | 'n' | undefined;
    if (this.straight) {
      const dx = goal.x - start.x, dz = goal.z - start.z;
      axis = Math.abs(dx) >= Math.abs(dz) ? 'x' : 'z';
      to = axis === 'x' ? { x: goal.x, z: start.z } : { x: start.x, z: goal.z };
      // Nearer to a diagonal than to either axis: along that.
      const lo = Math.min(Math.abs(dx), Math.abs(dz)), hi = Math.max(Math.abs(dx), Math.abs(dz));
      if (diag && lo > hi * Math.tan(Math.PI / 8)) {
        const k = Math.round((lo + hi) / 2);
        axis = dx * dz > 0 ? 'p' : 'n';
        to = { x: start.x + Math.sign(dx) * k, z: start.z + Math.sign(dz) * k };
      }
    }
    if (!usable(to)) {
      let bd = Infinity;
      const from = to;
      for (let a = -GOAL_NEAR; a <= GOAL_NEAR; a++)
        for (let b = -GOAL_NEAR; b <= GOAL_NEAR; b++) {
          if (axis === 'x' ? b : axis === 'z' ? a : axis === 'p' ? a !== b : axis === 'n' ? a !== -b : false) continue;
          const c = { x: from.x + a, z: from.z + b };
          // (Of equally near ones the one on the start's side.)
          const d = Math.hypot(a, b) + 1e-3 * Math.hypot(c.x - start.x, c.z - start.z);
          if (d < bd && usable(c)) {
            bd = d;
            to = c;
          }
        }
    }
    const near = this.near;
    const away = diag ? TRAIL_COST_DIAG : TRAIL_COST;
    const steered = !axis && near.size > 0 && (!diag || this.bent(start, to));
    const extra = steered ? (x: number, z: number) => (near.has(x * n + z) ? 0 : away) : undefined;
    const curves = this.free && !this.square;
    const opts = { spans: !this.free, free: this.free, axis, extra };
    let r = findTrackPath(map, start, to, CellType.Road, { ...opts, diag: diag || curves, head: curves ? motorwayHead(map, start) : undefined });
    // (Too near for curves: straight and square.)
    if (curves && r.blocked) r = findTrackPath(map, start, to, CellType.Road, opts);
    const over = new Set(r.spans.flatMap((sp) => interiorOf(sp).map(([x, z]) => x * n + z)));
    const newCells = r.path.filter((c) => over.has(c.x * n + c.z) || map.cells[c.x][c.z] !== CellType.Road).length;
    let why: string | null = null;
    if (r.blocked) {
      // What is in the way: the goal itself, or (straight on) the cell after the last one reached.
      const last = r.path[r.path.length - 1] ?? start;
      const next = axis ? { x: last.x + Math.sign(to.x - last.x), z: last.z + Math.sign(to.z - last.z) } : to;
      why = !usable(next) ? roadObstacle(map, next) : axis === 'p' || axis === 'n' ? 'Átlósan itt nem fér el — sík, szabad hely kell mellette is' : 'Ide nem vezet járható út';
    }
    return { previewPath: r.path, blocked: r.blocked, spans: r.spans, square: this.square, why, newCells };
  }

  /** Does the cursor's way go clearly off the straight line from a to b? */
  private bent(a: GridCell, b: GridCell): boolean {
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
    const max = TRAIL_BEND_MIN + TRAIL_BEND * len;
    return this.way.some((p) => Math.abs((p.x - a.x) * dz - (p.z - a.z) * dx) / len > max);
  }

  /** Drawing a road: the cursor went on to cell `t` (remember its way). */
  private trail(map: TerrainMap, t: GridCell): void {
    const from = this.pen ?? t;
    const k = Math.max(Math.abs(t.x - from.x), Math.abs(t.z - from.z), 1);
    for (let i = 0; i <= k; i++) {
      const cx = Math.round(from.x + ((t.x - from.x) * i) / k), cz = Math.round(from.z + ((t.z - from.z) * i) / k);
      for (let a = Math.max(0, cx - TRAIL_NEAR); a <= Math.min(map.size - 1, cx + TRAIL_NEAR); a++)
        for (let b = Math.max(0, cz - TRAIL_NEAR); b <= Math.min(map.size - 1, cz + TRAIL_NEAR); b++) this.near.add(a * map.size + b);
    }
    this.pen = t;
    this.way.push(t);
  }

  /** Start drawing (drag) at grid point `p`. False if no track can start there. */
  drawBegin(map: TerrainMap, p: GridPoint, type: TrackType, free = false): boolean {
    this.free = free;
    this.near.clear();
    this.way = [];
    this.pen = null;
    this.lastGoal = null;
    this.goalPt = null;
    if (type === CellType.Rail) {
      if (!canStartRoute(map, p, type)) return false;
      this.snap = { ...IDLE, pathbuildingState: 'drawing', type, startPt: { ...p } };
    } else {
      const c = { x: Math.round(p.x), z: Math.round(p.z) };
      if (!isTrackPassable(map, c.x, c.z, type)) return false;
      this.snap = { ...IDLE, pathbuildingState: 'drawing', type, startNode: c, startPt: { ...p }, previewPath: [c], newCells: cellsToBuild(map, [c], type).length };
      this.trail(map, c);
    }
    this.emit();
    return true;
  }

  /** Drawing: follow the cursor at grid point `p` (lay on / take off track). */
  drawTo(map: TerrainMap, p: GridPoint): void {
    const s = this.snap;
    if (s.pathbuildingState !== 'drawing') return;
    if (s.type === CellType.Rail) {
      if (!s.startPt) return;
      this.goalPt = { ...p };
      const g = railGoal(s.startPt, p, this.straight, s.rail);
      const key = `${Math.round(g.x * 2)},${Math.round(g.z * 2)}`;
      if (key === this.lastGoal) return;
      this.lastGoal = key;
      const rail = planRail(map, s.startPt, g);
      this.snap = { ...s, rail, blocked: rail.blocked || rail.pts.length < 4, newCells: Math.ceil(rail.length) };
    } else {
      if (!s.startNode) return;
      this.goalPt = { ...p };
      const clamp = (v: number) => Math.min(map.size - 1, Math.max(0, Math.round(v)));
      const t = { x: clamp(p.x), z: clamp(p.z) };
      const key = `${t.x},${t.z}`;
      if (key === this.lastGoal) return;
      this.lastGoal = key;
      this.trail(map, t);
      this.snap = { ...s, ...this.planRoad(map, s.startNode, t) };
    }
    this.emit();
  }

  /** Shift pressed / released: straight on only (re-plans at once). */
  setStraight(map: TerrainMap, on: boolean): void {
    if (this.straight === on) return;
    this.straight = on;
    this.lastGoal = null;
    const s = this.snap;
    if (!this.goalPt) return;
    if (s.pathbuildingState === 'selecting_end') this.preview(map, this.goalPt, true);
    else if (s.pathbuildingState === 'drawing') this.drawTo(map, this.goalPt);
  }

  /** Roads: right angles only, or diagonals and curves too (re-plans at once). */
  toggleSquare(map: TerrainMap): void {
    this.square = !this.square;
    this.lastGoal = null;
    this.snap = { ...this.snap, square: this.square };
    if (this.goalPt && this.snap.pathbuildingState === 'selecting_end') this.preview(map, this.goalPt, true);
    else if (this.goalPt && this.snap.pathbuildingState === 'drawing') this.drawTo(map, this.goalPt);
    else this.emit();
  }

  /** Rail: the next piece starts at `p` (the end of the one just laid), in the same mode. */
  continueRail(map: TerrainMap, p: GridPoint): void {
    const s = this.snap;
    if (s.type !== CellType.Rail || s.pathbuildingState === 'idle') return;
    if (s.pathbuildingState === 'selecting_end') {
      this.begin(map, p, CellType.Rail);
      if (this.goalPt) this.preview(map, this.goalPt, true);
      return;
    }
    this.lastGoal = null;
    this.snap = { ...IDLE, pathbuildingState: 'drawing', type: CellType.Rail, startPt: { ...p } };
    this.emit();
  }

  /** Road (clicks): the next piece starts at `c`, the end of the one just built. */
  continueRoad(map: TerrainMap, c: GridCell): void {
    const goal = this.goalPt;
    this.begin(map, c, CellType.Road, this.free);
    if (goal) this.preview(map, goal, true);
  }

  /** The map changed under an active plan: re-route to the same goal. */
  refresh(map: TerrainMap): void {
    const s = this.snap;
    if (s.pathbuildingState === 'drawing') {
      if (s.type === CellType.Rail && s.startPt && this.goalPt) {
        const rail = planRail(map, s.startPt, railGoal(s.startPt, this.goalPt, this.straight, s.rail));
        this.snap = { ...s, rail, blocked: rail.blocked || rail.pts.length < 4, newCells: Math.ceil(rail.length) };
        this.emit();
      } else if (s.type === CellType.Road && s.startNode && this.goalPt) {
        this.lastGoal = null;
        this.drawTo(map, this.goalPt);
      }
      return;
    }
    if (s.pathbuildingState !== 'selecting_end' || !s.startPt) return;
    // The start itself may have become unusable (e.g. the city grew).
    if (!canStartRoute(map, s.startPt, s.type)) {
      this.clear();
      return;
    }
    this.preview(map, this.goalPt ?? s.startPt, true);
  }

  /** Cancel / finish: back to 'idle', hologram gone. */
  clear(): void {
    if (this.snap.pathbuildingState === 'idle') return;
    this.lastGoal = null;
    this.goalPt = null;
    this.snap = { ...IDLE, type: this.snap.type, square: this.square };
    this.emit();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }
}
