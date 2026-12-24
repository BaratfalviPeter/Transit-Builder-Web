/**
 * The traffic as lines along the roads and tracks (pure geometry; drawn by
 * TrafficLines.tsx). The routes of all the lines become one net: every stretch
 * once, however many lines use it. Its points carry how much the vehicles
 * stand there, evened out along the net, so the colour changes smoothly.
 */

export type Pt = readonly [number, number];

/** A stretch between two ends / junctions: its smoothed points and, for each, where it is among `nodes` (e.g. 2.5 = halfway from the 3rd to the 4th). */
export interface FlowChain {
  nodes: number[];
  pts: Pt[];
  at: number[];
}
export interface FlowNet {
  nodes: Pt[];
  links: number[][];
  chains: FlowChain[];
}

/** How far (cells) a cell's traffic counts for the points near it. */
const REACH = 1.3;
/** Rounds of evening out along the net: the seconds, then the shares (long, soft changes of colour). */
const EVEN_OUT = 2;
const SOFTEN = 10;
/** Vehicle-seconds of free traffic assumed everywhere: one truck that stopped once doesn't make a road red. */
const CALM = 1.5;

export function flowNet(routes: ReadonlyArray<ReadonlyArray<Pt>>): FlowNet {
  const nodes: Pt[] = [];
  const links: number[][] = [];
  const ids = new Map<string, number>();
  const node = (x: number, z: number): number => {
    const k = `${x.toFixed(2)},${z.toFixed(2)}`;
    let i = ids.get(k);
    if (i === undefined) {
      i = nodes.length;
      ids.set(k, i);
      nodes.push([x, z]);
      links.push([]);
    }
    return i;
  };
  const link = (a: number, b: number) => {
    if (a === b || links[a].includes(b)) return;
    links[a].push(b);
    links[b].push(a);
  };
  for (const r of routes)
    for (let i = 0; i + 1 < r.length; i++) {
      // In a fixed direction and at most a diagonal step long (bridges and tunnels are one jump).
      const [a, b] = r[i][0] < r[i + 1][0] || (r[i][0] === r[i + 1][0] && r[i][1] < r[i + 1][1]) ? [r[i], r[i + 1]] : [r[i + 1], r[i]];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.5));
      let last = node(a[0], a[1]);
      for (let k = 1; k <= n; k++) {
        const next = node(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n);
        link(last, next);
        last = next;
      }
    }

  const chains: FlowChain[] = [];
  const done = new Set<string>();
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  const walk = (from: number, to: number) => {
    if (done.has(key(from, to))) return;
    const c = [from];
    let a = from, b = to;
    for (;;) {
      done.add(key(a, b));
      c.push(b);
      if (links[b].length !== 2 || b === from) break;
      const next = links[b][0] === a ? links[b][1] : links[b][0];
      if (done.has(key(b, next))) break;
      a = b;
      b = next;
    }
    chains.push({ nodes: c, ...smooth(c.map((i) => nodes[i])) });
  };
  links.forEach((l, i) => l.length !== 2 && l.forEach((j) => walk(i, j)));
  // What is left: circles without a junction.
  links.forEach((l, i) => l.forEach((j) => walk(i, j)));
  return { nodes, links, chains };
}

/** Rounds the corners (the ends stay). */
function smooth(raw: Pt[]): { pts: Pt[]; at: number[] } {
  let p: Array<[number, number, number]> = [];
  raw.forEach(([x, z], i) => {
    if (i) p.push([(x + raw[i - 1][0]) / 2, (z + raw[i - 1][1]) / 2, i - 0.5]);
    p.push([x, z, i]);
  });
  for (let round = 0; round < 2; round++) {
    const q = [p[0]];
    for (let i = 0; i + 1 < p.length; i++)
      for (const f of [0.25, 0.75]) q.push([0, 1, 2].map((k) => p[i][k] + (p[i + 1][k] - p[i][k]) * f) as [number, number, number]);
    q.push(p[p.length - 1]);
    p = q;
  }
  return { pts: p.map(([x, z]) => [x, z] as const), at: p.map((v) => v[2]) };
}

export interface CellTraffic {
  x: number;
  z: number;
  /** Vehicle-seconds a month spent there, and the share of them standing (0–1). */
  secs: number;
  held: number;
}

/** For each point of the net: the share of the time standing there (0–1). */
export function flowValues(net: FlowNet, cells: readonly CellTraffic[]): Float32Array {
  const at = new Map(cells.map((c) => [`${c.x},${c.z}`, c]));
  const n = net.nodes.length;
  let busy = new Float32Array(n), stood = new Float32Array(n);
  net.nodes.forEach(([x, z], i) => {
    for (let cx = Math.ceil(x - REACH); cx <= x + REACH; cx++)
      for (let cz = Math.ceil(z - REACH); cz <= z + REACH; cz++) {
        const c = at.get(`${cx},${cz}`), w = 1 - Math.hypot(cx - x, cz - z) / REACH;
        if (!c || w <= 0) continue;
        busy[i] += w * c.secs;
        stood[i] += w * c.secs * c.held;
      }
  });
  const even = (v: Float32Array) => v.map((own, i) => {
    const l = net.links[i];
    let sum = 0;
    for (const j of l) sum += v[j];
    return l.length ? own / 2 + sum / l.length / 2 : own;
  });
  for (let k = 0; k < EVEN_OUT; k++) {
    busy = even(busy);
    stood = even(stood);
  }
  let share = stood.map((s, i) => s / (busy[i] + CALM));
  for (let k = 0; k < SOFTEN; k++) share = even(share);
  return share;
}

/** The value at place `at` of a chain (see FlowChain). */
export function valueAt(c: FlowChain, at: number, v: ArrayLike<number>): number {
  const i = Math.min(Math.floor(at), c.nodes.length - 2);
  return v[c.nodes[i]] + (v[c.nodes[i + 1]] - v[c.nodes[i]]) * (at - i);
}
