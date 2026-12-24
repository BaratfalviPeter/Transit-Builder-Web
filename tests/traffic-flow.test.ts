import { describe, expect, it } from 'vitest';
import { flowNet, flowValues, valueAt, type Pt } from '../src/render/trafficFlow';

const row = (x0: number, x1: number, z: number): Pt[] => Array.from({ length: x1 - x0 + 1 }, (_, i) => [x0 + i, z] as const);

describe('forgalmi vonalak', () => {
  it('a közös szakasz egyszer szerepel, a vonalak az elágazásnál válnak szét', () => {
    const a = row(0, 10, 0);
    const b = [...row(0, 5, 0), [5, 1], [5, 2], [5, 3]] as Pt[];
    const net = flowNet([a, [...a].reverse(), b]);
    expect(net.nodes.length).toBe(14);
    expect(net.chains.length).toBe(3);
    for (const c of net.chains) expect(c.pts.length).toBe(c.at.length);
  });

  it('a hosszú ugrást (híd) felosztja, a kört is végigjárja', () => {
    expect(flowNet([[[0, 0], [9, 0]]]).nodes.length).toBe(7);
    const ring = flowNet([[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]);
    expect(ring.chains.length).toBe(1);
    expect(ring.chains[0].nodes.length).toBe(5);
  });

  it('a dugó piros, a távoli út zöld, köztük nincs ugrás', () => {
    const net = flowNet([row(0, 20, 0)]);
    const cells = row(0, 20, 0).map(([x, z]) => ({ x, z, secs: 40, held: x >= 9 && x <= 11 ? 0.9 : 0 }));
    const share = flowValues(net, cells);
    const c = net.chains[0];
    const along = c.at.map((t) => valueAt(c, t, share));
    expect(Math.max(...along)).toBeGreaterThan(0.3);
    expect(along[0]).toBeLessThan(0.01);
    for (let i = 1; i < along.length; i++) expect(Math.abs(along[i] - along[i - 1])).toBeLessThan(0.1);
  });
});
