import { describe, expect, it } from 'vitest';
import { CUTS, drawPipe, GRADES, mix, openings, RefinerySim, stuffAt, yieldOf, type Placed, type RefineryHost, type Stuff } from '../src/sim/refinery';

/** A refinery with endless oil and lorries, or as given. */
function host(o: Partial<{ oil: number; room: number }> = {}): RefineryHost & { got: number; paid: number; burnt: number } {
  const h = {
    oil: o.oil ?? 1e9, room: o.room ?? 1e9, got: 0, paid: 0, burnt: 0,
    burn: (n: number) => { h.oil -= n; h.burnt += n; },
    put: (n: number, pay: number) => { h.room -= n; h.got += n; h.paid += n * pay; },
  };
  return h;
}
const run = (r: RefinerySim, h: RefineryHost, seconds: number) => {
  for (let t = 0; t < seconds; t += 0.25) r.tick(0.25, h);
};
const put = (r: RefinerySim, ...ps: Placed[]) => r.set(r.with(ps));
const draw = (r: RefinerySim, kind: Stuff, ...path: Array<[number, number]>) => r.set(r.with(drawPipe(r.parts, kind, path)));
const along = (ax: number, az: number, bx: number, bz: number): Array<[number, number]> => {
  const out: Array<[number, number]> = [[ax, az]];
  while (ax !== bx || az !== bz) {
    ax += Math.sign(bx - ax);
    if (ax === bx) az += out[out.length - 1][0] === ax ? Math.sign(bz - az) : 0;
    out.push([ax, az]);
  }
  return out;
};

describe('the inside of a refinery', () => {
  it('starts empty and gives nothing', () => {
    const r = new RefinerySim(), h = host();
    run(r, h, 30);
    expect(h.burnt).toBe(0);
    expect(r.report().step).toBe(0);
    expect(openings(r.parts).map((o) => o.stuff)).toEqual(['crude', 'petrol']);
  });

  it('works once the player has put it together, one step after the other', () => {
    const r = new RefinerySim(), h = host();
    put(r, { kind: 'furnace', x: 2, z: 3, rot: 0 });
    expect(r.report().step).toBe(0);
    draw(r, 'crude', [0, 4], [1, 4]);
    expect(r.report().step).toBe(1);
    put(r, { kind: 'tower', x: 7, z: 3, rot: 0, floors: 1, taps: [] });
    draw(r, 'hot', [5, 4], [6, 4]);
    expect(r.report().why).toContain('alacsony');
    r.set(r.withFloor());
    r.set(r.withFloor());
    expect(r.report().step).toBe(2);
    r.set(r.withTap('petrol'));
    put(r, { kind: 'tank', x: 12, z: 3, rot: 0 });
    draw(r, 'petrol', [10, 3], [11, 3]);
    expect(r.report().step).toBe(3);
    run(r, h, 20);
    expect(h.got).toBe(0);
    draw(r, 'petrol', ...along(14, 3, 17, 8));
    expect(r.report().step).toBe(4);
    expect(r.report().why).toBeNull();
    run(r, h, 200);
    expect(h.got / h.burnt).toBeCloseTo(yieldOf(3).petrol, 1);
    // What has no tank burns.
    expect(r.report().waste).toBeGreaterThan(0.4);
  });

  it('knows what a pipe would carry from where it begins', () => {
    const r = new RefinerySim();
    r.settle(1);
    r.set(r.withTap('mid'));
    expect(stuffAt(r.parts, 10, 4)).toBe('mid');
    expect(stuffAt(r.parts, 14, 1)).toBe('petrol');
    expect(stuffAt(r.parts, 9, 10)).toBeNull();
  });

  it('a pipe that only runs past a machine is not joined to it', () => {
    const r = new RefinerySim();
    r.settle(1);
    put(r, { kind: 'tank', x: 12, z: 9, rot: 0 });
    // Petrol running by the empty tank's side, and on.
    draw(r, 'petrol', ...along(11, 8, 11, 11));
    expect(r.unit(r.parts.find((p) => p.kind === 'tank' && p.z === 9)!).why).not.toBeNull();
  });

  it('the ready ones work, and the bigger is the better', () => {
    const made = ([1, 2, 3] as const).map((size) => {
      const r = new RefinerySim(), h = host();
      r.settle(size);
      expect(r.report().why, `size ${size}`).toBeNull();
      run(r, h, 600);
      expect(r.report().state).toBe('ok');
      return { month: h.got / 20, pay: h.paid / h.got, per: h.got / h.burnt, says: r.outcome() };
    });
    expect(made[1].month).toBeGreaterThan(made[0].month * 1.8);
    expect(made[2].month).toBeGreaterThan(made[1].month * 1.3);
    expect(made[2].pay).toBeGreaterThan(1.1);
    // The card's figures are what really happens.
    for (const m of made) {
      expect(Math.abs(m.says.fuel / 100 - m.per)).toBeLessThan(0.05);
      expect(Math.abs(m.says.pay - m.pay)).toBeLessThan(0.05);
    }
  });

  it('a higher tower gives more petrol of the same oil', () => {
    for (let f = 4; f <= 8; f++) {
      const y = yieldOf(f);
      expect(y.petrol).toBeGreaterThan(yieldOf(f - 1).petrol);
      expect(CUTS.reduce((a, c) => a + y[c], 0)).toBeLessThanOrEqual(1);
    }
  });

  it('the mixer keeps to the recipe, and makes plain petrol of the rest', () => {
    const m = mix({ petrol: 70, cracked: 10, mid: 20 }, 'premium');
    expect(m.best).toBeCloseTo(10 / GRADES.premium.cracked);
    expect(m.best + m.plain).toBeCloseTo(m.petrol + m.cracked + m.mid);
    expect(mix({ petrol: 70, cracked: 0, mid: 20 }, 'good').best).toBe(0);
  });

  it('nothing stops for a full tank of residue, but it holds back when the petrol has nowhere to go', () => {
    const r = new RefinerySim(), h = host();
    r.settle(2);
    run(r, h, 600);
    expect(r.report().over).toBe('heavy');
    expect(r.run()).toBeGreaterThan(0.95);
    const full = host({ room: 0 });
    run(r, full, 300);
    expect(r.run()).toBeLessThan(0.05);
    expect(r.report().state).toBe('full');
  });

  it('the burners bought make the furnaces stronger', () => {
    const r = new RefinerySim();
    r.settle(1);
    const was = r.report().cap;
    r.buyUpgrade('burners');
    expect(r.report().cap).toBeGreaterThan(was * 1.2);
  });

  it('is saved whole, and a broken save is not believed', () => {
    const r = new RefinerySim();
    r.settle(3);
    run(r, host(), 60);
    const s = JSON.parse(JSON.stringify(r.exportState()));
    const again = RefinerySim.from(s);
    expect(again.exportState()).toEqual(s);
    expect(again.report().step).toBe(4);
    const { upgrades: _, ...old } = s;
    const bad = RefinerySim.from({ ...old, level: 99, grade: 'x', stock: { petrol: -5 }, parts: [...s.parts, { kind: 'tower', x: 40, z: 1, rot: 0 }, { kind: 'zzz', x: 1, z: 1, rot: 0 }] } as never);
    // (It was on the top level: it has what that brought.)
    expect([...bad.upgrades]).toEqual(['burners']);
    expect(bad.parts.length).toBe(s.parts.length);
  });
});
