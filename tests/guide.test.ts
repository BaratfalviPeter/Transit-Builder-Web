import { beforeEach, describe, expect, it } from 'vitest';
import {
  CellType, CHAPTERS, cityAnchor, CityDevelopment, GameState, geomOf, Guide, PathPlan, START_MONEY, stationGeom, stationProblem, TerrainStore, TOOLS, toSave, TransportSim, yardEnds,
  type GuideWorld, type Side, type Station, type ToolId,
} from '../src/sim';
import { ProductionSim } from '../src/sim/production';
import { line } from './helpers/world';

const SIDES: Side[] = ['N', 'S', 'W', 'E'];
const TICK = 0.05;

/** A real map, played as the tasks say. */
class Newcomer {
  readonly terrain: TerrainStore;
  readonly transport = new TransportSim();
  readonly production = new ProductionSim();
  readonly city: CityDevelopment;
  readonly guide = new Guide();
  constructor(seed: number) {
    this.terrain = new TerrainStore({ seed });
    this.city = new CityDevelopment(this.terrain.getMap());
    this.transport.onDeliver = (item, n, to) => {
      const [x, z] = to.anchor;
      if (this.terrain.getMap().cells[x][z] === CellType.CityCenter) this.guide.delivered(item, n);
    };
    this.look();
  }
  get world(): GuideWorld {
    return { map: this.terrain.getMap(), transport: this.transport, production: this.production, city: this.city.getSnapshot(), town: this.city.town };
  }
  look(): string | undefined {
    this.guide.update(this.world);
    return CHAPTERS[this.guide.getSnapshot().chapter]?.tasks[this.guide.getSnapshot().now]?.id;
  }
  days(n: number): void {
    let date = Date.UTC(1970, 0, 1);
    for (let d = 0; d < n; d++) {
      for (let i = 0; i < 1 / TICK; i++) {
        this.production.tick(TICK, this.terrain.getMap());
        this.transport.tick(TICK, this.terrain.getMap(), this.production, () => {}, this.city);
      }
      this.city.advance(1, (date += 864e5));
    }
  }
  /** A stop at the place of the task, on the side nearest to `to`. */
  stop(at: readonly [number, number], to: readonly [number, number]): Station {
    const map = this.terrain.getMap(), spots: Array<{ a: [number, number]; s: Side; d: number }> = [];
    const town = map.cells[Math.round(at[0])][Math.round(at[1])] === CellType.CityCenter;
    for (const s of SIDES)
      for (let k = 0; k < (town ? map.size : 1); k++) {
        const a = town ? cityAnchor(map, s, k) : (at as [number, number]);
        if (!a || stationProblem(map, a, s, 0, true)) continue;
        const p = stationGeom(a, s, 0, true).track[2];
        spots.push({ a: [a[0], a[1]], s, d: Math.hypot(p[0] - to[0], p[1] - to[1]) });
      }
    const { a, s } = spots.sort((p, q) => p.d - q.d)[0];
    expect(this.terrain.buildStation(a, s, 'truck', 0)).toBeTruthy();
    return this.terrain.getMap().stations!.at(-1)!;
  }
  join(a: Station, b: Station, times = 2): void {
    for (const [i, j] of [[5, 0], [0, 5]].slice(0, times)) {
      const [p, q] = [geomOf(a).track[i], geomOf(b).track[j]], plan = new PathPlan();
      plan.drawBegin(this.terrain.getMap(), { x: p[0], z: p[1] }, CellType.Road);
      plan.drawTo(this.terrain.getMap(), { x: q[0], z: q[1] });
      const r = plan.getSnapshot();
      expect(r.blocked).toBe(false);
      this.terrain.buildPath(r.previewPath, 'main', r.spans);
    }
  }
}

describe('fejezetek', () => {
  let n: Newcomer;
  beforeEach(() => {
    n = new Newcomer(5);
  });

  it('az első fejezet a feladatok sorrendjében végigjátszható, a jutalom egyszer jár, és nyílik a gyár', () => {
    const { guide, terrain } = n;
    expect(guide.lockOf(CellType.Factory)).toBe(1);
    expect(n.look()).toBe('mill stop');
    const at = guide.getSnapshot().at!, city = guide.placeOf(terrain.getMap(), 'city')!;
    const mill = n.stop(at, city);
    expect(n.look()).toBe('city stop');
    const gate = n.stop(city, at);
    expect(n.look()).toBe('mill road');
    n.join(mill, gate);
    expect(n.look()).toBe('mill in');
    n.production.mill(terrain.getMap(), mill.anchor).settle(16);
    expect(n.look()).toBe('mill line');
    line(n.transport, 'truck', [mill, gate], 1, true);
    n.days(1);
    expect(n.look()).toBe('planks');
    expect(guide.claim()).toBe(0);
    n.days(90);
    n.look();
    expect(guide.getSnapshot().won).toBe(true);
    expect(guide.claim()).toBe(CHAPTERS[0].reward);
    expect(guide.claim()).toBe(0);
    expect(guide.lockOf(CellType.Factory)).toBeNull();
    expect(guide.lockOf(CellType.Mine)).toBe(3);
    expect(n.look()).toBe('factory stop');
  });

  it('a megállót elbontva a feladat visszajön, ami bent készült, kész marad', () => {
    const { guide, terrain } = n, at = guide.getSnapshot().at!;
    const mill = n.stop(at, guide.placeOf(terrain.getMap(), 'city')!);
    n.production.mill(terrain.getMap(), at).settle(16);
    expect(n.look()).toBe('city stop');
    expect(guide.getSnapshot().done[3]).toBe(true);
    const [x, z] = geomOf(mill).platform[0];
    terrain.bulldoze(x, z);
    expect(n.look()).toBe('mill stop');
    expect(guide.getSnapshot().done[3]).toBe(true);
  });

  it('a várost a harmadik fejezetben alapítja meg a játékos, és csak utána jön az áram', () => {
    expect(CHAPTERS.map((c) => c.tasks.map((t) => t.id)).findIndex((t) => t.includes('found'))).toBe(2);
    expect(CHAPTERS.findIndex((c) => c.tasks.some((t) => t.id === 'power'))).toBe(3);
    n.days(200);
    expect(n.city.getSnapshot()).toMatchObject({ level: 0, population: 0, powerSat: null });
    expect(n.city.powerDemand()).toBe(0);
  });

  it('minden eszköz és ipar kinyílik, a kihagyás ugyanannyi pénzt ad, mint a végigjátszás', () => {
    const { guide } = n, tools = Object.keys(TOOLS) as ToolId[];
    expect(tools.filter((t) => guide.allows(t)).sort()).toEqual(['bulldoze', 'dirtroad', 'road', 'select', 'truckstop']);
    const all = CHAPTERS.reduce((a, c) => a + c.reward, 0);
    expect(START_MONEY + all).toBe(50_000);
    expect(guide.skip()).toBe(all);
    expect(guide.skip()).toBe(0);
    expect(tools.every((t) => guide.allows(t))).toBe(true);
    expect(guide.lockOf(CellType.OilRig)).toBeNull();
  });

  it('egy fejezet átugorható: csak az marad ki, jön a következő, és a mentés is tudja', () => {
    const { guide } = n;
    guide.pass();
    expect(guide.getSnapshot()).toMatchObject({ chapter: 0, won: true, passed: true });
    const next = new Guide();
    next.importState(JSON.parse(JSON.stringify(guide.exportState())));
    for (const g of [guide, next]) {
      expect(g.claim()).toBe(CHAPTERS[0].reward);
      expect(g.getSnapshot()).toMatchObject({ chapter: 1, won: false, passed: false });
      expect(g.over).toBe(false);
      expect([g.lockOf(CellType.Factory), g.lockOf(CellType.Mine)]).toEqual([null, 3]);
    }
    // What the first chapter would have built is asked for when it is needed.
    n.stop(guide.placeOf(n.terrain.getMap(), 'factory')!, guide.placeOf(n.terrain.getMap(), 'city')!);
    expect(n.look()).toBe('factory road');
    expect(guide.getSnapshot().hint).toMatch(/előbb rakodó kell ide is: a fatelep\./);
    for (const c of CHAPTERS.slice(1)) {
      guide.pass();
      expect(guide.claim()).toBe(c.reward);
    }
    expect(guide.over).toBe(true);
    guide.pass();
    expect(guide.claim()).toBe(0);
  });

  it('a gyár egy másik fatelephez is köthető; hogy a városig is kell út, azt külön feladat mondja meg', () => {
    n = new Newcomer(3);
    const { guide, terrain, transport, production } = n, map = () => terrain.getMap();
    const first = guide.placeOf(map(), 'mill')!, city = guide.placeOf(map(), 'city')!;
    const mill = n.stop(first, city), gate = n.stop(city, first);
    n.join(mill, gate);
    production.mill(map(), mill.anchor).settle(16);
    line(transport, 'truck', [mill, gate], 1, true);
    guide.pass();
    guide.claim();
    // Another mill, never started, and the factory: a network of their own.
    const mills = map().cells.flatMap((r, x) => r.flatMap((c, z) => (c === CellType.LumberMill && String([x, z]) !== String(first) ? [[x, z] as const] : [])));
    const at = guide.placeOf(map(), 'factory')!, far = (a: readonly number[]) => Math.hypot(a[0] - at[0], a[1] - at[1]);
    const other = mills.sort((a, b) => far(a) - far(b))[0];
    const works = n.stop(at, other), second = n.stop(other, at);
    expect(n.look()).toBe('factory road');
    n.join(second, works);
    expect(n.look()).toBe('factory line');
    line(transport, 'truck', [second, works], 1, true);
    n.days(1);
    expect(n.look()).toBe('factory in');
    production.floor(works.anchor).settle(16);
    expect(n.look()).toBe('goods road');
    expect(guide.getSnapshot().count).toEqual([4, 4, 'vég bekötve']);
    expect(guide.getSnapshot().hint).toMatch(/a gyár és a város útjai még nem érnek össze/);
    n.join(works, gate);
    expect(n.look()).toBe('goods line');
    line(transport, 'truck', [works, gate], 1, true);
    n.days(1);
    expect(n.look()).toBe('goods');
    expect(guide.getSnapshot().hint).toMatch(/ahonnan a gyár a deszkát kapja, még nem termel/);
    production.mill(map(), second.anchor).settle(16);
    n.look();
    expect(guide.getSnapshot().hint).toMatch(/^Amíg vársz/);
  });

  it('az úthoz a rakodó mindkét vége kell: a feladat megmondja, melyik hiányzik', () => {
    const { guide, terrain } = n, at = guide.getSnapshot().at!, city = guide.placeOf(terrain.getMap(), 'city')!;
    const mill = n.stop(at, city), gate = n.stop(city, at), ends = () => [mill, gate].map((s) => yardEnds(terrain.getMap(), s).map((e) => [e.way, e.joined]));
    expect(n.look()).toBe('mill road');
    expect(guide.getSnapshot()).toMatchObject({ count: [0, 4, 'vég bekötve'] });
    expect(ends()).toEqual([[['in', false], ['out', false]], [['in', false], ['out', false]]]);
    n.join(mill, gate, 1);
    expect(n.look()).toBe('mill road');
    expect(guide.getSnapshot().count![0]).toBe(2);
    expect(guide.getSnapshot().hint).toMatch(/egyirányú.*a fatelepi rakodó (be|ki)hajtójához és a városi rakodó (be|ki)hajtójához/);
    n.join(mill, gate);
    expect(ends().flat().every(([, ok]) => ok)).toBe(true);
    expect(n.look()).toBe('mill in');
  });

  it('a mentés megőrzi; a fejezetek előtti mentésben minden nyitva', () => {
    const { guide } = n;
    guide.begin();
    guide.delivered('plank', 12);
    const s = JSON.parse(JSON.stringify(toSave({ ...n.world, lines: [], game: new GameState().exportState(), city: n.city.exportState(), production: n.production.exportState(), guide: guide.exportState() })));
    const next = new Guide();
    next.importState(s.guide);
    expect(next.exportState()).toEqual(guide.exportState());
    expect(next.over).toBe(false);
    next.importState(undefined);
    expect(next.over).toBe(true);
    next.reset();
    expect(next.getSnapshot()).toMatchObject({ chapter: 0, begun: false });
  });

  it('a fejezetek alatt nincs csőd, a jutalom a bevételben látszik', () => {
    const g = new GameState(100), costs = { upkeep: 500, running: 0, lineCost: {} };
    for (let i = 0; i < 9; i++) g.closeMonth({ ...costs, learning: true });
    expect(g.isBankrupt()).toBe(false);
    g.reward(5000);
    expect(g.getSnapshot().month).toMatchObject({ rewards: 5000, cat: { income: 5000 } });
    for (let i = 0; i < 9; i++) g.closeMonth(costs);
    expect(g.isBankrupt()).toBe(true);
  });

  it.each([3, 4, 5, 7, 9, 11])('a(z) %i. térképen minden ajánlott helyre fér rakodó', (seed) => {
    const map = new TerrainStore({ seed }).getMap(), g = new Guide();
    for (const p of ['mill', 'factory', 'mine', 'plant'] as const) {
      const at = g.placeOf(map, p)!;
      expect(SIDES.some((s) => !stationProblem(map, at, s, 0, true)), p).toBe(true);
    }
    expect(map.cells[Math.round(g.placeOf(map, 'city')![0])][Math.round(g.placeOf(map, 'city')![1])]).toBe(CellType.CityCenter);
  });
});
