import { describe, expect, it } from 'vitest';
import { BAY, CityDevelopment, TransportSim, CellType, DOUBLE, FactoryFloor, INTAKE, LINE_STEPS, PIECES, PLANKS_PER_LOAD, STARTER, findProblems, costOf, pieceProblem, portOf, sizeOf, type FloorHost, type Piece, type PieceKind, type Rot } from '../src/sim';
import { ProductionSim } from '../src/sim/production';
import { flatWorld, stop } from './helpers/world';

/** A factory's side of the hall: `n` planks, room for `space` goods. */
function host(n: number, space = Infinity) {
  const h = { planks: n, goods: 0 };
  const io: FloorHost = {
    load: () => (h.planks >= PLANKS_PER_LOAD ? ((h.planks -= PLANKS_PER_LOAD), true) : false),
    room: () => space - h.goods,
    goods: (k) => void (h.goods += k),
  };
  return { h, io };
}
const run = (f: FactoryFloor, io: FloorHost, s: number, dt = 0.1) => {
  for (let i = 0; i < s / dt; i++) f.tick(dt, io);
};
const starter = () => {
  const f = new FactoryFloor();
  f.set(f.with(STARTER));
  return f;
};
const put = (f: FactoryFloor, kind: PieceKind, x: number, z: number, rot: Rot = 0) => {
  const p = { kind, x, z, rot };
  expect(pieceProblem(f.pieces, p)).toBeNull();
  return f.set(f.with([p]));
};

describe('a gyár belseje', () => {
  it('a két mintasor lerakható, és 2 deszkából 3 árut ad', () => {
    for (const plan of [STARTER, DOUBLE]) {
      let ps: Piece[] = [];
      for (const [i, p] of plan.entries()) {
        expect(pieceProblem(ps, p)).toBeNull();
        ps = [...ps, { ...p, id: i + 1 }];
      }
      const f = new FactoryFloor(), { h, io } = host(41);
      f.set(ps);
      expect(f.report(41)).toMatchObject({ step: LINE_STEPS, spot: null });
      run(f, io, 300);
      // (One plank is no load.)
      expect(h).toEqual({ planks: 1, goods: 60 });
      expect(f.report(1).state).toBe('noplank');
    }
  });

  it('a festett székből 2 deszkánként 4 áru lesz; a gépet a szalagra is rá lehet tenni', () => {
    const f = starter();
    put(f, 'paint', 11, 5, 1);
    const { h, io } = host(20);
    run(f, io, 200);
    expect(h.goods).toBe(40);
  });

  it('nagy lépésekkel (gyors játék) is ugyanannyi készül', () => {
    const a = host(200), b = host(200);
    const f = starter(), g = starter();
    run(f, a.io, 600, 0.1);
    run(g, b.io, 600, 0.3);
    expect(Math.abs(a.h.goods - b.h.goods)).toBeLessThan(a.h.goods * 0.06);
  });

  it('a megvett fejlesztésekkel gyorsul, a pihenősarok is segít', () => {
    const made = (ups: Array<'robots' | 'forklift'>, sofa = false) => {
      const f = starter();
      ups.forEach((k) => f.buyUpgrade(k));
      if (sofa) put(f, 'sofa', 15, 9);
      const { h, io } = host(1e6);
      run(f, io, 600);
      return h.goods;
    };
    expect(made([], true)).toBeGreaterThan(made([]) * 1.05);
    expect(made(['robots'])).toBeGreaterThan(made([]) * 1.3);
    expect(made(['robots', 'forklift'])).toBeGreaterThan(made(['robots']) * 1.1);
  });

  it('elosztóval két fűrész és két összeszerelő is dolgozik, a találkozó sorok felváltva mennek', () => {
    const f = new FactoryFloor();
    f.set(f.with(DOUBLE));
    const { h, io } = host(1e6);
    run(f, io, 600);
    const r = f.report(1000);
    expect(r.spot).toBeNull();
    // Two assemblers: 32 planks a month; one alone 16.
    expect(h.goods / 1.5 / 20).toBeGreaterThan(29);
    const [a, b] = f.pieces.filter((p) => p.kind === 'assembler').map((p) => f.machine(p.id).busy);
    expect(Math.min(a, b)).toBeGreaterThan(0.85);
    expect(r.slow).toBe('assembler');
  });

  it('teli rakodónál megáll, és semmi nem vész el', () => {
    const f = starter(), { h, io } = host(60, 15);
    run(f, io, 300);
    expect(h.goods).toBe(15);
    expect(f.report(h.planks).state).toBe('full');
    const wip = () => f.exportState().wip;
    expect(h.planks + (wip() + h.goods / 3) * PLANKS_PER_LOAD).toBe(60);
    // Taking the whole line away: what was on it goes back to the beginning.
    f.set([]);
    expect(h.planks + (wip() + h.goods / 3) * PLANKS_PER_LOAD).toBe(60);
  });

  it('megmondja, hol szakad meg a sor és mi hiányzik', () => {
    const f = new FactoryFloor();
    expect(f.report(50).state).toBe('empty');
    put(f, 'belt', 2, 3);
    expect(f.report(50)).toMatchObject({ state: 'missing', slow: 'saw' });
    const g = starter();
    g.set(g.pieces.filter((p) => !(p.x === 12 && p.z === 5)));
    expect(g.report(50)).toMatchObject({ state: 'broken', spot: [12.5, 4.5] });
    const w = starter();
    w.set(w.with([{ kind: 'packer', x: 7, z: 2, rot: 0 }, { kind: 'assembler', x: 8, z: 7, rot: 2 }]));
    expect(w.report(50).why).toContain('szék kell bele, nem alkatrész');
  });

  it('nem enged rossz helyre', () => {
    const f = starter();
    const why = (kind: PieceKind, x: number, z: number) => pieceProblem(f.pieces, { kind, x, z, rot: 0 });
    expect(why('saw', 17, 5)).toContain('Kilóg');
    expect(why('plant', INTAKE[0], INTAKE[1])).toBeTruthy();
    expect(why('plant', BAY[0], BAY[1])).toBeTruthy();
    expect(why('belt', 3, 3)).toContain('áll');
    expect(why('paint', 14, 5)).toBeNull();
    expect(why('saw', 9, 2)).toBeNull();
  });

  it('visszavonás: a régi elrendezés jön vissza, a teljes árával', () => {
    const f = new FactoryFloor();
    expect(f.set(f.with(STARTER))).toBe(costOf(f.pieces));
    const cost = put(f, 'saw', 14, 5);
    expect(cost).toBe(PIECES.saw.cost);
    expect(f.undoCost()).toBe(-PIECES.saw.cost);
    f.undo();
    expect(f.pieces.length).toBe(STARTER.length);
  });

  it('a gépek be- és kimenete elfordítva is a középső sávban van', () => {
    for (const rot of [0, 1, 2, 3] as Rot[]) {
      const p = { kind: 'saw' as const, x: 5, z: 5, rot }, [w, d] = sizeOf('saw', rot);
      const [ax, az] = portOf(p, -1), [bx, bz] = portOf(p, 1);
      expect(Math.abs(ax - bx) + Math.abs(az - bz)).toBe(3);
      expect(ax < 5 || az < 5 || ax >= 5 + w || az >= 5 + d).toBe(true);
    }
  });

  const factory = () => {
    const store = flatWorld(60, [{ at: [20, 20], type: CellType.Factory }]);
    return { map: store.getMap(), prod: new ProductionSim(), s: stop(store, [20, 20], 'S', 'truck'), store };
  };

  const month = (prod: ProductionSim, map: ReturnType<ReturnType<typeof factory>['store']['getMap']>) => {
    for (let i = 0; i < 300; i++) prod.tick(0.1, map);
  };

  it('üres gyár vagy hiányos sor nem termel: a deszka megmarad, és jelzés jön', () => {
    const { prod, s, store } = factory();
    const f = prod.floor([20, 20]);
    const line = () =>
      findProblems({ map: store.getMap(), transport: new TransportSim(), production: prod, city: new CityDevelopment(store.getMap()).getSnapshot(), history: [] }).filter((p) => p.key.startsWith('line'));
    prod.deliver(s.id, 'plank', 60);
    for (let m = 0; m < 6; m++) month(prod, store.getMap());
    expect(prod.planksAt(store.getMap(), [20, 20])).toBe(60);
    expect(prod.stationStock(s.id).goods ?? 0).toBe(0);
    expect(line()).toMatchObject([{ text: 'A gyár üres: még nem termel' }]);
    f.set(f.with(STARTER.slice(0, 4)));
    for (let m = 0; m < 6; m++) month(prod, store.getMap());
    expect(prod.stationStock(s.id).goods ?? 0).toBe(0);
    expect(line()).toMatchObject([{ text: 'A gyár nem termel: nincs kész a gyártósor' }]);
    f.set(f.with(STARTER));
    for (let m = 0; m < 6; m++) month(prod, store.getMap());
    expect(prod.stationStock(s.id).goods).toBe(90);
    expect(line()).toEqual([]);
  });

  it('lépésről lépésre: melyik géphez jut már el a deszka', () => {
    const f = new FactoryFloor();
    const step = () => f.report(20).step;
    expect(step()).toBe(0);
    put(f, 'saw', 3, 2);
    expect(step()).toBe(0); // no belt to it yet
    put(f, 'belt', 2, 3);
    expect(step()).toBe(1);
    put(f, 'packer', 6, 2);
    put(f, 'belt', 5, 3);
    expect(step()).toBe(1); // parts are nothing for a packer
    for (const [i, want] of [[5, 2], [17, 3], [STARTER.length, LINE_STEPS]] as const) {
      f.set([]);
      f.set(f.with(STARTER.slice(0, i)));
      expect(step()).toBe(want);
    }
  });

  it('látszik, mennyit visznek el abból, amennyit adni tudna', () => {
    for (const taken of [true, false]) {
      const { prod, s, store } = factory();
      const f = prod.floor([20, 20]);
      f.set(f.with(STARTER));
      for (let m = 0; m < 14; m++) {
        prod.deliver(s.id, 'plank', 16);
        month(prod, store.getMap());
        if (taken) prod.take(s.id, 'goods', 100);
        prod.closeMonth();
      }
      if (taken) expect(prod.industry([20, 20]).served).toBeGreaterThan(0.8);
      else expect(prod.industry([20, 20]).served).toBe(0);
    }
  });

  it('forgatás: a gép a helyén marad, csak elfordul; ha nincs hely, nem fordul', () => {
    const f = new FactoryFloor();
    put(f, 'assembler', 6, 5);
    put(f, 'sofa', 11, 5);
    for (let i = 0; i < 4; i++) {
      for (const kind of ['assembler', 'sofa'] as const) {
        const next = f.turned(f.pieces.find((p) => p.kind === kind) as Piece);
        expect(next).toHaveLength(2);
        expect(f.set(next as Piece[])).toBe(0);
      }
    }
    expect(f.pieces.map(({ kind, x, z, rot }) => ({ kind, x, z, rot }))).toEqual([{ kind: 'assembler', x: 6, z: 5, rot: 0 }, { kind: 'sofa', x: 11, z: 5, rot: 0 }]);
    put(f, 'packer', 6, 8);
    expect(f.turned(f.pieces[0])).not.toBeNull();
    put(f, 'saw', 8, 5);
    expect(f.turned(f.pieces[0])).toBeNull();
  });

  it('mentés: az elrendezés és a soron lévő deszka megmarad', () => {
    const { prod, s, store } = factory();
    const f = prod.floor([20, 20]);
    f.set(f.with(STARTER));
    prod.deliver(s.id, 'plank', 20);
    for (let i = 0; i < 100; i++) prod.tick(0.1, store.getMap());
    const saved = JSON.parse(JSON.stringify(prod.exportState()));
    const next = new ProductionSim();
    next.importState(saved);
    expect(next.floor([20, 20]).pieces.length).toBe(STARTER.length);
    expect(next.exportState().floors).toEqual(saved.floors);
  });

  it('régi mentés: a használt gyár kész sort kap, a játékosé marad, az új játék üres', () => {
    const { prod, s, store } = factory();
    prod.deliver(s.id, 'plank', 20);
    const old = JSON.parse(JSON.stringify(prod.exportState()));
    delete old.handmade;
    const next = new ProductionSim();
    next.importState(old);
    next.tick(0.1, store.getMap());
    expect(next.floor([20, 20]).report(0).step).toBe(LINE_STEPS);
    expect(next.exportState().handmade).toBe(true);
    // Taken down since: it doesn't come back.
    next.floor([20, 20]).set([]);
    const again = new ProductionSim();
    again.importState(JSON.parse(JSON.stringify(next.exportState())));
    again.tick(0.1, store.getMap());
    expect(again.floor([20, 20]).pieces).toEqual([]);
    // The player's own line of before stays as it is.
    prod.floor([20, 20]).set(prod.floor([20, 20]).with(STARTER));
    const own = JSON.parse(JSON.stringify(prod.exportState()));
    delete own.handmade;
    next.importState(own);
    next.tick(0.1, store.getMap());
    expect(next.floor([20, 20]).pieces.length).toBe(STARTER.length);
    // An unused factory gets nothing.
    next.importState(old);
    next.tick(0.1, { ...store.getMap(), stations: [] });
    expect(next.floor([20, 20]).pieces).toEqual([]);
  });
});
