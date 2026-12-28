/**
 * Runs the simulation and watches its vehicles: do any run into each other,
 * jump, stand for long, carry more than they can?
 */

import { CellType, isRefinery, laneAt, TransportSim, WAGON_CAPACITY, type Item, type TerrainStore, type TruckPose } from '../../src/sim';
import { inBoxes } from '../../src/sim/structures';
import { pathValid } from '../../src/sim/rail';
import { ProductionSim } from '../../src/sim/production';

export const STEP = 0.05;
const TRUCK_CAPACITY = 20;
/** Closer than this two trucks' centre lines touch (cells): they are ~0.2 wide. */
const TRUCK_GAP = 0.18;
/** The same for trains. */
const TRAIN_GAP = 0.45;
/** Farther than this in one step (0.05 s) isn't driving. */
const JUMP = 0.35;

export interface Report {
  /** Moments at which two trucks / two trains overlapped, a train hit a truck. */
  collisions: string[];
  /** Vehicles that moved farther in a step than they can drive. */
  jumps: string[];
  /** Vehicles off the road / with too much cargo. */
  faults: string[];
  /** Payments and income per line id. */
  payments: Record<number, number>;
  income: Record<number, number>;
  /** The longest a vehicle stood waiting (s). */
  worstWait: number;
}

type Pt = readonly [number, number];
const toSegment = (a: Pt, b: Pt, p: Pt): number => {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]);
};
/** Distance of two articulated trucks (tractor and trailer: two segments each). */
function truckGap(a: TruckPose, b: TruckPose): number {
  const parts = (p: TruckPose): Array<[Pt, Pt]> => [
    [p.front, [p.x, p.z]],
    [[p.x, p.z], p.rear],
  ];
  let d = Infinity;
  for (const [s, e] of parts(a)) for (const [u, v] of parts(b)) d = Math.min(d, toSegment(s, e, u), toSegment(s, e, v), toSegment(u, v, s), toSegment(u, v, e));
  return d;
}

export class World {
  readonly sim = new TransportSim();
  readonly prod = new ProductionSim();
  readonly report: Report = { collisions: [], jumps: [], faults: [], payments: {}, income: {}, worstWait: 0 };
  /** Game seconds run so far. */
  time = 0;
  private step = 0;
  private last = new Map<string, Pt>();

  /** (Its factories, mills, power plants and refineries are set up inside, so that there is something to carry.) */
  constructor(readonly store: TerrainStore) {
    store.getMap().cells.forEach((r, x) => r.forEach((c, z) => {
      if (c === CellType.Factory) this.prod.floor([x, z]).settle(32);
      if (c === CellType.LumberMill) this.prod.mill(store.getMap(), [x, z]).settle(18, true);
      if (c === CellType.PowerPlant) this.prod.plant([x, z]).settle(400);
    }));
    for (const st of store.getMap().stations ?? []) if (isRefinery(st)) this.prod.refine(st.id).settle(2);
  }

  /** Everything the industries' stops and the vehicles hold of `item`. */
  total(item: Item): number {
    let n = 0;
    for (const s of this.store.getMap().stations ?? []) n += (this.prod.stationStock(s.id)[item] ?? 0) + (this.prod.inboundStock(s.id)[item] ?? 0);
    for (const t of [...this.sim.allTrucks(), ...this.sim.allTrains()]) n += t.cargo[item] ?? 0;
    return n;
  }

  /** Run `seconds` of game time; `each` is called before every step. */
  run(seconds: number, each?: (time: number, step: number) => void): this {
    const n = Math.round(seconds / STEP);
    for (let i = 0; i < n; i++, this.step++) {
      this.time = this.step * STEP;
      each?.(this.time, this.step);
      const map = this.store.getMap();
      this.prod.tick(STEP, map);
      this.sim.tick(
        STEP,
        map,
        this.prod,
        (amount, id) => {
          this.report.payments[id] = (this.report.payments[id] ?? 0) + 1;
          this.report.income[id] = (this.report.income[id] ?? 0) + amount;
        },
        { deliver: (_item: Item, k: number) => k },
      );
      this.watch();
    }
    return this;
  }

  private moved(key: string, what: string, p: Pt): void {
    const l = this.last.get(key);
    if (l && Math.hypot(p[0] - l[0], p[1] - l[1]) > JUMP) this.report.jumps.push(`${this.time.toFixed(1)}s ${what} ${l.map((v) => v.toFixed(1))} -> ${p.map((v) => v.toFixed(1))}`);
    this.last.set(key, p);
  }

  private watch(): void {
    const { report: r, sim } = this;
    const map = this.store.getMap();
    const at = this.time.toFixed(1);
    const trucks = sim.allTrucks().map((t) => ({ t, p: sim.pose(t) }));
    for (const { t, p } of trucks) {
      r.worstWait = Math.max(r.worstWait, t.blocked);
      const load = Object.values(t.cargo).reduce((a, n) => a + (n ?? 0), 0);
      if (load > TRUCK_CAPACITY || Object.values(t.cargo).some((n) => (n ?? 0) < 0)) r.faults.push(`${at}s truck ${t.id} carries ${JSON.stringify(t.cargo)}`);
      if (!p) continue;
      this.moved(`k${t.id}`, `truck ${t.id} (${t.state})`, [p.x, p.z]);
      const cell = map.cells[Math.round(p.front[0])]?.[Math.round(p.front[1])];
      const ok = cell === CellType.Road || cell === CellType.Verge || cell === CellType.Station;
      if (t.state === 'drive' && !ok) r.faults.push(`${at}s truck ${t.id} off the road at ${p.front}`);
    }
    const trains = sim.allTrains().filter((t) => t.path);
    const tracks = trains.map((t) => {
      const pts: Pt[] = [];
      for (let d = 0; d <= Math.min(t.len, t.s); d += 0.4) pts.push(laneAt(t.path!, t.s - d));
      return pts;
    });
    trains.forEach((t, i) => {
      r.worstWait = Math.max(r.worstWait, t.blocked);
      if (Object.values(t.cargo).reduce((a, n) => a + (n ?? 0), 0) > t.wagons * WAGON_CAPACITY) r.faults.push(`${at}s train ${t.id} overloaded`);
      if (map.railNet && !pathValid(map.railNet, t.path!)) r.faults.push(`${at}s train ${t.id} runs on track that is gone`);
      this.moved(`r${t.id}`, `train ${t.id}`, tracks[i][0]);
    });
    if (this.step % 3) return;
    for (let i = 0; i < trucks.length; i++)
      for (let j = i + 1; j < trucks.length; j++) {
        const a = trucks[i].p, b = trucks[j].p;
        if (!a || !b || Math.hypot(a.x - b.x, a.z - b.z) > 2) continue;
        // One in an underpass / on a bridge, the other over / under it.
        if (inBoxes(a.boxes, a.x, a.z) !== inBoxes(b.boxes, b.x, b.z)) continue;
        if (truckGap(a, b) < TRUCK_GAP) r.collisions.push(`${at}s trucks ${trucks[i].t.id} and ${trucks[j].t.id} at ${a.x.toFixed(1)},${a.z.toFixed(1)}`);
      }
    tracks.forEach((a, i) => {
      for (let j = i + 1; j < tracks.length; j++)
        if (a.some((p) => tracks[j].some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < TRAIN_GAP))) r.collisions.push(`${at}s trains ${trains[i].id} and ${trains[j].id}`);
      for (const { t, p } of trucks)
        if (p && a.some((q) => ([p.front, [p.x, p.z], p.rear] as Pt[]).some((v) => Math.hypot(v[0] - q[0], v[1] - q[1]) < 0.26))) r.collisions.push(`${at}s train ${trains[i].id} and truck ${t.id}`);
    });
  }
}
