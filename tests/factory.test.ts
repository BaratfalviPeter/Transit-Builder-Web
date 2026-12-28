import { describe, expect, it } from 'vitest';
import { BAY, CityDevelopment, TransportSim, CellType, DOUBLE, FactoryFloor, INTAKE, LINE_STEPS, PIECES, PLANKS_PER_LOAD, STARTER, findProblems, costOf, pieceProblem, portOf, sizeOf, type FloorHost, type Piece, type PieceKind, type Rot } from '../src/sim';
import { ROT_DIR } from '../src/sim/interior';
import { EXIT, MACHINES, exitTaken, isMachine, tilesOf, workAt, type Stage } from '../src/sim/factory';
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

  it('az áruk nem csúsznak egymásra: se a szalagon, se az elosztónál, se a gépek előtt', () => {
    // Half the length and width of goods.
    const SIZE: Record<Stage, [number, number]> = { plank: [0.3, 0.2], parts: [0.25, 0.23], chair: [0.17, 0.17], painted: [0.17, 0.17], box: [0.22, 0.22], finebox: [0.22, 0.22] };
    type Lies = { stage: Stage; x: number; z: number; a: number };
    /** How deep two of them lie in each other (separating axes). */
    const deep = (p: Lies, q: Lies) => {
      let least = Infinity;
      for (const a of [p.a, p.a + Math.PI / 2, q.a, q.a + Math.PI / 2]) {
        const ux = Math.cos(a), uz = -Math.sin(a);
        const half = (r: Lies) => SIZE[r.stage][0] * Math.abs(Math.cos(r.a) * ux - Math.sin(r.a) * uz) + SIZE[r.stage][1] * Math.abs(Math.sin(r.a) * ux + Math.cos(r.a) * uz);
        least = Math.min(least, half(p) + half(q) - Math.abs((p.x - q.x) * ux + (p.z - q.z) * uz));
      }
      return least;
    };
    const lying = (f: FactoryFloor): Lies[] => {
      const all: Lies[] = [...f.drawn()].map(({ stage, b }) => ({ stage, x: b[0], z: b[1], a: b[2] }));
      for (const p of f.pieces) {
        if (!isMachine(p.kind)) continue;
        const m = f.machine(p.id), t = tilesOf(p), [dx, dz] = ROT_DIR[p.rot];
        const mx = t.reduce((s, [x]) => s + x + 0.5, 0) / t.length, mz = t.reduce((s, [, z]) => s + z + 0.5, 0) / t.length;
        const add = (stage: Stage, k: number) => all.push({ stage, x: mx + dx * k, z: mz + dz * k, a: Math.atan2(-dz, dx) });
        if (m.out) add(m.out.stage, EXIT);
        if (m.work) add(m.work.stage, workAt(p.kind, m.t / MACHINES[p.kind].seconds, exitTaken(m)));
      }
      return all;
    };
    // (The last one: a player's own line, from their report.)
    const own = 'belt,8,8,2 belt,7,8,2 belt,6,8,2 belt,5,8,2 belt,4,8,2 split,3,3,0 saw,4,3,0 saw,4,0,0 belt,3,4,0 belt,3,2,3 belt,3,1,0 belt,6,1,0 belt,6,4,0 assembler,7,0,0 assembler,7,3,0 paint,9,3,0 paint,9,0,0 belt,11,4,0 belt,12,4,0 belt,11,1,0 belt,12,1,0 belt,13,1,0 belt,14,1,1 belt,14,2,1 belt,13,4,0 belt,14,3,1 belt,14,4,1 packer,9,7,2 belt,14,5,1 belt,14,6,1 belt,14,7,1 belt,14,8,2 belt,13,8,2 belt,12,8,2 belt,11,8,2 belt,2,3,0'.split(' ').map((s) => {
      const [kind, x, z, rot] = s.split(',');
      return { kind: kind as PieceKind, x: Number(x), z: Number(z), rot: Number(rot) as Rot };
    });
    for (const [name, plan] of [['kis sor', STARTER], ['dupla sor', DOUBLE], ['játékosé', own]] as const) {
      const f = new FactoryFloor();
      f.set(f.with(plan));
      let bad = 0, seen = 0;
      // It runs, then it jams as the bay is full, then it runs again.
      for (const space of [Infinity, 0, Infinity]) {
        const { h, io } = host(1e6, space);
        for (let i = 0; i < 2400; i++) {
          f.tick(0.05, io);
          if (i % 4) continue;
          const all = lying(f);
          seen++;
          let d = 0;
          for (let j = 0; j < all.length; j++) for (let k = 0; k < j; k++) d = Math.max(d, deep(all[j], all[k]));
          if (d > 0.1) bad++;
        }
        if (space) expect(h.goods).toBeGreaterThan(30);
      }
      expect(bad / seen, name).toBeLessThan(0.02);
    }
  });
});
