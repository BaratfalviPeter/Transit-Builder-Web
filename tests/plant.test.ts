import { describe, expect, it } from 'vitest';
import { CellType, findProblems, type TerrainStore } from '../src/sim';
import { BOILER_RATE, INTAKE, PARTS, PIPE_CAP, PLANT_STEPS, PlantSim, TANK_HOLDS, WINTER, YIELD, partProblem, partsCost, portShut, portsOf, winterOf, drawPipe, pipeEnds, type LineKind, type PartKind, type Placed } from '../src/sim/plant';
import { ProductionSim } from '../src/sim/production';
import type { Rot } from '../src/sim/interior';
import { flatWorld, stop } from './helpers/world';

const put = (p: PlantSim, ...ps: Placed[]) => p.set(p.with(ps));
const at = (kind: PartKind, x: number, z: number, rot: Rot = 0): Placed => ({ kind, x, z, rot });
const pipe = (kind: LineKind, ...tiles: Array<[number, number]>) => tiles.map(([x, z]) => at(kind, x, z));
/** The way a player builds it, step by step. */
const BUILD: Placed[][] = [
  [at('boiler', 4, 1)],
  [at('engine', 8, 1), ...pipe('steam', [6, 2], [7, 2])],
  [at('generator', 10, 1)],
  pipe('water', [8, 4], [7, 4], [6, 4], [5, 4], [4, 4], [3, 4], [3, 3], [3, 2]),
];
const built = () => {
  const p = new PlantSim();
  for (const s of BUILD) put(p, ...s);
  p.hire(3);
  return p;
};
/** Run it with coal in plenty (or `coal` of it); coal burned. */
const run = (p: PlantSim, seconds: number, need: number | null, o: { coal?: number; winter?: number } = {}) => {
  let left = o.coal ?? 1e6, burned = 0;
  for (let i = 0; i < seconds * 10; i++)
    p.tick(0.1, { coal: left, need, winter: o.winter ?? 1, burn: (n) => ((left -= n), (burned += n)) });
  return burned;
};

describe('az erőmű összerakása', () => {
  it('üresen nem ad áramot, és lépésről lépésre lesz kész', () => {
    const p = new PlantSim();
    expect(p.empty).toBe(true);
    const steps = [p.report().step];
    for (const s of BUILD) {
      put(p, ...s);
      steps.push(p.report().step);
    }
    run(p, 20, null);
    expect(p.power()).toBe(0);
    p.hire(1);
    steps.push(p.report().step);
    expect(steps).toEqual([0, 1, 2, 3, 4, PLANT_STEPS]);
    run(p, 30, null);
    expect(p.power()).toBeGreaterThan(100);
  });

  it('a cső csak oda kapcsolódik, ahová húzták', () => {
    const p = new PlantSim();
    const draw = (kind: LineKind, ...tiles: Array<[number, number]>) => put(p, ...drawPipe(p.parts, kind, tiles));
    const ends = (x: number, z: number) => pipeEnds(p.parts, p.at(x, z, 'water')!);
    // Two side by side stay two.
    draw('water', [3, 5], [4, 5], [5, 5], [6, 5]);
    draw('water', [3, 6], [4, 6], [5, 6], [6, 6], [7, 6]);
    expect([ends(4, 5), ends(5, 6)]).toEqual([5, 5]);
    // Run into the middle of one: joined there, and only there.
    draw('water', [5, 9], [5, 8], [5, 7]);
    expect([ends(5, 7), ends(5, 6), ends(5, 5)]).toEqual([10, 7, 5]);
    // On from an open end, whether started on it or beside it.
    draw('water', [7, 6], [8, 6]);
    draw('water', [9, 6], [10, 6]);
    expect([ends(7, 6), ends(8, 6), ends(9, 6)]).toEqual([5, 5, 5]);
    // A tile taken out and put back closes the gap.
    p.set(p.parts.filter((q) => !(q.x === 4 && q.z === 6)));
    expect(ends(5, 6)).toBe(3);
    draw('water', [4, 6]);
    expect([ends(3, 6), ends(4, 6), ends(5, 6)]).toEqual([1, 5, 7]);
    // Dragged from one to the other: joined.
    draw('water', [4, 5], [4, 6]);
    expect([ends(4, 5), ends(4, 6)]).toEqual([7, 13]);
    const q = PlantSim.from(JSON.parse(JSON.stringify(p.exportState())));
    expect(q.parts.map((t) => t.ends)).toEqual(p.parts.map((t) => t.ends));
  });

  it('a mellette elmenő gőzcsőből nem lesz rövidzár', () => {
    const p = new PlantSim();
    for (const s of BUILD.map((b) => b.filter((q) => q.kind !== 'steam' && q.kind !== 'water'))) put(p, ...s);
    put(p, ...drawPipe(p.parts, 'steam', [[6, 2], [7, 2]]));
    put(p, ...drawPipe(p.parts, 'water', [[8, 4], [7, 4], [6, 4], [5, 4], [4, 4], [3, 4], [3, 3], [3, 2]]));
    p.hire(3);
    expect(p.report().step).toBe(PLANT_STEPS);
    // The steam pipe drawn past its end doesn't take steam to a pipe beside it.
    put(p, ...drawPipe(p.parts, 'steam', [[5, 6], [6, 6], [7, 6]]));
    put(p, ...drawPipe(p.parts, 'steam', [[4, 7], [5, 7], [6, 7], [7, 7], [8, 7]]));
    expect(pipeEnds(p.parts, p.at(6, 6, 'steam')!)).toBe(5);
  });

  it('megmondja, mi hiányzik, és hol', () => {
    const p = new PlantSim();
    put(p, ...BUILD[0]);
    expect(p.report().why).toMatch(/gép/);
    put(p, ...BUILD[1]);
    expect(p.unit(p.at(8, 1)!).why).toMatch(/generátor/i);
    put(p, ...BUILD[2]);
    expect(p.unit(p.at(8, 1)!).why).toMatch(/víz/);
    put(p, ...BUILD[3]);
    expect(p.report().why).toBeNull();
    // A gap in the pipe, and it stops again.
    p.set(p.parts.filter((q) => !(q.kind === 'water' && q.x === 5)));
    expect(p.report().step).toBe(3);
    p.undo();
    expect(p.report().step).toBe(4);
  });

  it('elforgatva is ugyanaz', () => {
    // The same plant turned a quarter: (x, z) → (11 − z, x) from the hall's middle on.
    for (const rot of [0, 1, 2, 3] as Rot[]) {
      const ports = portsOf(at('boiler', 8, 5, rot)), e = portsOf(at('turbine', 8, 5, rot));
      for (const q of [...ports, ...e]) {
        const own = PARTS[ports.includes(q) ? 'boiler' : 'turbine'].size, [w, d] = rot % 2 ? [own[1], own[0]] : own;
        const dx = Math.max(8 - q.at[0], q.at[0] - (8 + w - 1), 0), dz = Math.max(5 - q.at[1], q.at[1] - (5 + d - 1), 0);
        expect(dx + dz).toBe(1);
      }
    }
    const p = new PlantSim();
    put(p, at('boiler', 13, 7, 2), at('engine', 9, 7, 2), at('generator', 7, 7, 2), ...pipe('steam', [12, 8], [11, 8]));
    expect(p.report().step).toBe(3);
    // (Its right-hand side is towards the back wall now.)
    put(p, ...pipe('water', [10, 6], [11, 6], [12, 6], [13, 6], [14, 6], [15, 6], [15, 7], [15, 8]));
    expect(p.report().step).toBe(4);
  });

  it('a csövek keresztezhetik egymást, de gépre nem mehetnek', () => {
    const p = built(), n = p.parts.length;
    put(p, ...pipe('water', [6, 2]));
    expect(p.parts.length).toBe(n + 1);
    expect(p.report().step).toBe(PLANT_STEPS);
    expect(partProblem(p.parts, at('steam', 5, 2))).toMatch(/áll/);
    expect(partProblem(p.parts, at('boiler', 1, 1))).toMatch(/szén/);
    expect(partProblem(p.parts, at('boiler', 17, 1))).toMatch(/csarnok/);
    expect(portShut(p.parts, at('boiler', 3, 6))).toBeNull();
    expect(portShut([], at('boiler', 3, 1))).toMatch(/vízcs/);
    // (No machine has to be waited for, only paid.)
    expect(partProblem(p.parts, at('turbine', 13, 7))).toBeNull();
  });

  it('bontáskor és visszavonáskor minden pénz visszajár', () => {
    const p = new PlantSim();
    const cost = BUILD.reduce((a, s) => a + put(p, ...s), 0);
    expect(cost).toBe(partsCost(BUILD.flat()));
    // A machine over a pipe takes its place.
    const over = put(p, at('tank', 6, 4));
    expect(over).toBe(PARTS.tank.cost - 2 * PARTS.water.cost);
    p.undo();
    expect(p.set([])).toBe(-cost);
  });

  it('a gépet át lehet tenni és el lehet forgatni', () => {
    const p = built(), b = p.at(4, 1)!;
    const next = p.moved(b, 14, 8, 0)!;
    expect(partsCost(next)).toBe(partsCost(p.parts));
    p.set(next);
    expect(p.at(4, 1)).toBeNull();
    expect(p.at(14, 8)?.kind).toBe('boiler');
    expect(p.moved(p.at(14, 8)!, 9, 2, 0)).toBeNull();
    expect(p.turned(p.at(14, 8)!)).not.toBeNull();
  });
});

describe('az erőmű működése', () => {
  it('annyit éget, amennyit a város kér', () => {
    const p = built();
    const little = run(p, 100, 100);
    expect(p.power()).toBeCloseTo(102, 0);
    const much = run(p, 100, 300);
    expect(p.power()).toBeCloseTo(306, 0);
    expect(much / little).toBeGreaterThan(2.5);
    expect(p.report().state).toBe('ok');
    run(p, 60, 900);
    const r = p.report();
    expect(r.state).toBe('short');
    expect(r.mw).toBeCloseTo(p.capacity(), 0);
    expect(r.pressure).toBeLessThan(0.4);
  });

  it('szén nélkül leáll', () => {
    const p = built();
    expect(run(p, 200, 300, { coal: 10 })).toBeCloseTo(10, 1);
    expect(p.power()).toBeLessThan(5);
    expect(p.report()).toMatchObject({ state: 'nocoal', slow: 'coal' });
  });

  it('kevés fűtővel, vagy messze a széntől kevesebb a gőz', () => {
    const p = built(), full = p.capacity();
    p.hire(-2);
    expect(p.capacity()).toBeLessThan(full * 0.7);
    expect(run(p, 30, 400) > 0 && p.report().slow).toBe('stoker');
    const near = p.capacity();
    p.set(p.with([at('sofa', 14, 9)]));
    expect(p.capacity()).toBeGreaterThan(near * 1.05);
  });

  it('a hosszú gőzcső kihűl, a vastag kevésbé', () => {
    const long = (kind: LineKind) => {
      const p = new PlantSim();
      put(p, at('boiler', 4, 1), at('engine', 12, 1), at('generator', 14, 1), ...pipe(kind, ...([6, 7, 8, 9, 10, 11] as const).map((x): [number, number] => [x, 2])), ...pipe('water', ...[12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map((x): [number, number] => [x, 4]), [3, 3], [3, 2]));
      p.hire(5);
      return p.capacity();
    };
    expect(long('steam')).toBeLessThan(built().capacity());
    expect(long('thick')).toBeGreaterThan(long('steam'));
  });

  it('egy vékony cső egy kazán gőzét viszi el: kettőhöz vastag kell', () => {
    const two = (kind: LineKind) => {
      const p = new PlantSim();
      put(p, at('boiler', 4, 1), at('boiler', 4, 5), at('turbine', 9, 3), at('generator', 12, 3));
      put(p, ...pipe(kind, [6, 2], [7, 2], [7, 3], [7, 4], [7, 5], [7, 6], [6, 6], [8, 4]));
      put(p, ...pipe('water', [10, 6], [10, 7], ...[10, 9, 8, 7, 6, 5, 4, 3].map((x): [number, number] => [x, 8]), ...[7, 6, 5, 4, 3, 2].map((z): [number, number] => [3, z])));
      p.hire(9);
      run(p, 60, 2000);
      return p;
    };
    const thin = two('steam'), thick = two('thick');
    expect(thin.report().slow).toBe('pipe');
    expect(thin.report().pressure).toBeGreaterThan(0.75);
    expect(thin.capacity()).toBeLessThanOrEqual(PIPE_CAP.steam * YIELD.turbine);
    expect(thick.capacity()).toBeGreaterThan(thin.capacity() * 1.7);
    expect(thick.capacity()).toBeLessThanOrEqual(Math.min(2 * BOILER_RATE, INTAKE.turbine) * YIELD.turbine);
    // Twice the power from a piece of coal.
    expect(thick.report().perCoal / built().report().perCoal).toBeGreaterThan(1.8);
  });

  it('a tartály nyáron megtelik, télen kisegít', () => {
    const p = built();
    put(p, at('tank', 6, 0));
    expect(p.report().tank).toBe(0);
    p.setFire('full');
    run(p, 300, 200);
    expect(p.report().tank).toBeCloseTo(1, 1);
    const cap = p.capacity();
    // The engine can't take more than its own steam: with one stoker less the tank fills the gap.
    p.hire(-2);
    expect(p.capacity()).toBeLessThan(cap);
    run(p, 20, 350);
    expect(p.power()).toBeGreaterThan(340);
    expect(p.report().tank!).toBeLessThan(1);
    run(p, 400, 350);
    expect(p.power()).toBeLessThan(330);
    expect(p.report().tank).toBeLessThan(0.01);
    expect(TANK_HOLDS).toBeGreaterThan(0);
  });

  it('a szénszalag mellett nem kell fűtő', () => {
    const p = built();
    p.hire(-3);
    expect(p.report().step).toBe(4);
    put(p, ...pipe('belt', [3, 1]));
    expect(p.report().step).toBe(PLANT_STEPS);
    expect(p.belts().length).toBe(1);
    expect(p.wages()).toBe(0);
  });

  it('a kész erőművek (régi mentés, bot) működnek, szintenként nagyobbak', () => {
    const caps = [400, 1200, 2300].map((mw) => {
      const p = new PlantSim();
      const price = p.settlePrice(mw);
      p.settle(mw);
      expect(price).toBeGreaterThan(0);
      expect(p.settlePrice(mw * 0.9)).toBe(0);
      const r = p.report();
      expect(r).toMatchObject({ step: PLANT_STEPS, why: null });
      // Every part can really stand where it is.
      const all = p.parts;
      for (const q of all) expect(partProblem(all.filter((o) => o !== q), q)).toBeNull();
      return p.capacity();
    });
    expect(caps[0]).toBeGreaterThan(380);
    expect(caps[1]).toBeGreaterThan(1200);
    expect(caps[2]).toBeGreaterThan(2300);
  });

  it('mentés és betöltés után ugyanott folytatja', () => {
    const p = built();
    put(p, at('tank', 6, 0));
    p.setFire('full');
    run(p, 60, 200);
    p.closeMonth();
    const s = JSON.parse(JSON.stringify(p.exportState())), q = PlantSim.from(s);
    expect(q.exportState()).toEqual(p.exportState());
    expect(q.capacity()).toBeCloseTo(p.capacity(), 6);
  });

  it('télen harmadával több áram kell', () => {
    expect(winterOf(Date.UTC(1950, 0, 15))).toBeCloseTo(WINTER, 2);
    expect(winterOf(Date.UTC(1950, 6, 10))).toBe(1);
  });
});

describe('az erőmű a játékban', () => {
  const world = (): { store: TerrainStore; prod: ProductionSim; id: number } => {
    const store = flatWorld(60, [{ at: [20, 20], type: CellType.PowerPlant }]);
    return { store, prod: new ProductionSim(), id: stop(store, [20, 20], 'S', 'truck').id };
  };
  const days = (w: ReturnType<typeof world>, n: number, need: number) => {
    for (let i = 0; i < n * 10; i++) {
      w.prod.setNeed(need, 1, Date.UTC(1950, 5, 1));
      w.prod.tick(0.1, w.store.getMap());
    }
  };
  const alerts = (w: ReturnType<typeof world>) =>
    findProblems({
      map: w.store.getMap(),
      production: w.prod,
      transport: { getSnapshot: () => ({ lines: [], noRoute: [], stalled: [] }), hotspots: () => [], fullMarks: () => [] } as never,
      city: { growth: 'free' } as never,
      history: [],
    }).map((p) => p.key.split(' ').slice(0, 2).join(' '));

  it('üresen nem ég a szén, kiépítve igen; csak a kérésnyi', () => {
    const w = world();
    w.prod.deliver(w.id, 'ore', 100);
    days(w, 30, 300);
    expect(w.prod.powerSupply()).toBe(0);
    expect(w.prod.inboundStock(w.id).ore).toBe(100);
    expect(alerts(w)).toContain('plant setup');
    w.prod.plant([20, 20]).settle(400);
    days(w, 60, 300);
    expect(w.prod.powerSupply()).toBeCloseTo(306, 0);
    expect(w.prod.inboundStock(w.id).ore).toBeLessThan(80);
    expect(alerts(w)).not.toContain('plant setup');
    days(w, 60, 800);
    expect(alerts(w)).toContain('plant short');
  });

  it('betöltés után nem nulláról indul: ugyanannyi áramot ad, mint mentéskor', () => {
    const w = world();
    w.prod.deliver(w.id, 'ore', 200);
    w.prod.plant([20, 20]).settle(400);
    days(w, 40, 300);
    const save = JSON.parse(JSON.stringify(w.prod.exportState())), prod = new ProductionSim();
    prod.importState(save);
    days({ ...w, prod }, 1, 300);
    expect(prod.powerSupply()).toBeCloseTo(w.prod.powerSupply(), 0);
  });

  it('a megvett égőkkel a kazán többet bír, és ez megmarad a mentésben', () => {
    const p = new PlantSim();
    p.settle(2300);
    const was = p.capacity();
    p.buyUpgrade('burners');
    expect(p.capacity()).toBeGreaterThan(was * 1.1);
    expect(PlantSim.from(JSON.parse(JSON.stringify(p.exportState()))).capacity()).toBeCloseTo(p.capacity());
  });

  it('a régi mentés erőműve kész berendezést kap', () => {
    const w = world();
    w.prod.deliver(w.id, 'ore', 100);
    const { plants: _, ...old } = w.prod.exportState();
    w.prod.importState({ ...old, power: { '20,20': 900 } });
    days(w, 20, 900);
    expect(w.prod.powerSupply()).toBeGreaterThan(850);
  });
});
