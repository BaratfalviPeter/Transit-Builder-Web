import { describe, expect, it } from 'vitest';
import { BAY, CellType, FactoryFloor, INTAKE, PIECES, STARTER, costOf, pieceProblem, portOf, sizeOf, type FloorHost, type Piece, type PieceKind, type Rot } from '../src/sim';
import { ProductionSim } from '../src/sim/production';
import { flatWorld, stop } from './helpers/world';

/** A factory's side of the hall: `n` planks, room for `space` goods. */
function host(n: number, space = Infinity) {
  const h = { planks: n, goods: 0, took: 0 };
  const io: FloorHost = {
    plank: () => (h.planks >= 1 ? (h.planks--, h.took++, true) : false),
    room: () => space - h.goods,
    goods: (k) => void (h.goods += k),
  };
  return { h, io };
}
const run = (f: FactoryFloor, io: FloorHost, s: number, level = 2, dt = 0.1) => {
  for (let i = 0; i < s / dt; i++) f.tick(dt, io, level);
};
const starter = () => {
  const f = new FactoryFloor();
  f.set(f.with(STARTER));
  return f;
};
const put = (f: FactoryFloor, kind: PieceKind, x: number, z: number, rot: Rot = 0) => {
  const p = { kind, x, z, rot };
  expect(pieceProblem(f.pieces, p, 5)).toBeNull();
  return f.set(f.with([p]));
};

describe('a gyár belseje', () => {
  it('a mintasor lerakható, és 1 deszkából 1,5 árut ad', () => {
    let ps: Piece[] = [];
    for (const [i, p] of STARTER.entries()) {
      expect(pieceProblem(ps, p, 1)).toBeNull();
      ps = [...ps, { ...p, id: i + 1 }];
    }
    const f = starter(), { h, io } = host(20);
    run(f, io, 200);
    expect(h.goods).toBe(30);
    expect(f.report(0).state).toBe('noplank');
  });

  it('a festett szék 2 árut ér; a gépet a szalagra is rá lehet tenni', () => {
    const f = starter();
    put(f, 'paint', 11, 5, 1);
    const { h, io } = host(20);
    run(f, io, 200);
    expect(h.goods).toBe(40);
  });

  it('nagy lépésekkel (gyors játék) is ugyanannyi készül', () => {
    const a = host(200), b = host(200);
    const f = starter(), g = starter();
    run(f, a.io, 600, 2, 0.1);
    run(g, b.io, 600, 2, 0.3);
    expect(Math.abs(a.h.goods - b.h.goods)).toBeLessThan(a.h.goods * 0.06);
  });

  it('a szintekkel gyorsul, a pihenősarok is segít', () => {
    const made = (level: number, sofa = false) => {
      const f = starter();
      if (sofa) put(f, 'sofa', 15, 9);
      const { h, io } = host(1e6);
      run(f, io, 600, level);
      return h.goods;
    };
    expect(made(2, true)).toBeGreaterThan(made(2) * 1.05);
    expect(made(4)).toBeGreaterThan(made(2) * 1.3);
    expect(made(5)).toBeGreaterThan(made(4) * 1.1);
  });

  it('elosztóval két fűrész és két összeszerelő is dolgozik, a találkozó sorok felváltva mennek', () => {
    const f = new FactoryFloor();
    put(f, 'split', 2, 3);
    // Straight on, and a second lane below.
    for (const [z, zz] of [[3, 2], [6, 5]] as const) {
      put(f, 'saw', 4, zz);
      put(f, 'belt', 3, z);
      put(f, 'belt', 6, z);
      put(f, 'assembler', 7, zz);
      put(f, 'belt', 9, z);
    }
    put(f, 'belt', 2, 4, 1);
    put(f, 'belt', 2, 5, 1);
    put(f, 'belt', 2, 6, 0);
    for (const z of [3, 4, 5, 6, 7, 8]) put(f, 'belt', 10, z, 1);
    put(f, 'belt', 10, 9, 2);
    put(f, 'packer', 8, 8, 2);
    for (const x of [7, 6, 5, 4]) put(f, 'belt', x, 9, 2);
    put(f, 'belt', 4, 9, 3);
    put(f, 'belt', 4, 8, 2);
    const { h, io } = host(1e6);
    run(f, io, 600);
    const r = f.report(1000);
    expect(r.spot).toBeNull();
    // Two assemblers: 16 a month; one alone 8.
    expect(h.goods / 1.5 / 20).toBeGreaterThan(14.5);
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
    expect(h.planks + wip() + h.goods / 1.5).toBe(60);
    // Taking the whole line away: what was on it goes back to the beginning.
    f.set([]);
    expect(h.planks + wip() + h.goods / 1.5).toBe(60);
  });

  it('megmondja, hol szakad meg a sor és mi hiányzik', () => {
    const f = new FactoryFloor();
    expect(f.report(50).state).toBe('empty');
    expect(f.reserve()).toBe(0);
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
    const why = (kind: PieceKind, x: number, z: number, level = 5) => pieceProblem(f.pieces, { kind, x, z, rot: 0 }, level);
    expect(why('saw', 17, 5)).toContain('Kilóg');
    expect(why('plant', INTAKE[0], INTAKE[1])).toBeTruthy();
    expect(why('plant', BAY[0], BAY[1])).toBeTruthy();
    expect(why('belt', 3, 3)).toContain('áll');
    expect(why('paint', 14, 5, 2)).toContain('3. szint');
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

  it('a gyárban: a sor többet ad, amit nem bír, azt a gyár dolgozza fel, mint eddig', () => {
    const { prod, s, store } = factory();
    const f = prod.floor([20, 20]);
    f.set(f.with(STARTER));
    let planks = 0, goods = 0;
    for (let m = 0; m < 12; m++)
      for (let i = 0; i < 300; i++) {
        if (i % 150 === 0) planks += prod.deliver(s.id, 'plank', 15); // 30 a month: far more than the line takes
        prod.tick(0.1, store.getMap());
        if (i % 50 === 0) goods += prod.take(s.id, 'goods', 100);
      }
    const waiting = prod.planksAt(store.getMap(), [20, 20]) + (prod.exportState().floors?.['20,20'].wip ?? 0);
    // 12 months × 8 planks × 0.5 more each.
    expect(goods + (prod.stationStock(s.id).goods ?? 0) - (planks - waiting)).toBeGreaterThan(35);
    expect(f.report(50).extra).toBeGreaterThan(3);
    expect(f.report(50).planksIn).toBeGreaterThan(7);
    expect(prod.planksAt(store.getMap(), [20, 20])).toBeLessThan(40);
  });

  it('a hibás sor nem tartja vissza a deszkát a gyártól', () => {
    const { prod, s, store } = factory();
    const f = prod.floor([20, 20]);
    f.set(f.with(STARTER.slice(0, 4)));
    prod.deliver(s.id, 'plank', 60);
    for (let i = 0; i < 4000; i++) prod.tick(0.1, store.getMap());
    expect(prod.planksAt(store.getMap(), [20, 20])).toBe(0);
    expect(prod.stationStock(s.id).goods).toBeGreaterThan(45);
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

  it('mentés: az elrendezés és a soron lévő deszka megmarad, régi mentésből üres csarnok lesz', () => {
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
    delete saved.floors;
    next.importState(saved);
    expect(next.floor([20, 20]).pieces).toEqual([]);
  });
});
