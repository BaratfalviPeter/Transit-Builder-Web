/**
 * The traffic in the network view, drawn along the roads and tracks:
 *  - `TrafficLines` (Forgalom): one line per road, green → yellow → red where
 *    the vehicles stand, the colours running into each other;
 *  - `JamGlow` (Vonalak): a soft red glow under the lines where it jams.
 */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useTransport, type TerrainMap } from '../sim';
import { flowNet, flowValues, valueAt, type FlowNet, type Pt } from './trafficFlow';
import { roadRise } from './crossings';
import { groundAtGrid } from './railGeometry';

/** Colour by the share of the time the vehicles stand there. */
const FLOW: Array<[number, THREE.Color]> = [
  [0.05, new THREE.Color('#35c46a')],
  [0.18, new THREE.Color('#ffd23f')],
  [0.4, new THREE.Color('#ff3b30')],
];
function flowColor(held: number, out: THREE.Color): THREE.Color {
  if (held <= FLOW[0][0]) return out.copy(FLOW[0][1]);
  for (let i = 1; i < FLOW.length; i++) if (held <= FLOW[i][0]) return out.lerpColors(FLOW[i - 1][1], FLOW[i][1], (held - FLOW[i - 1][0]) / (FLOW[i][0] - FLOW[i - 1][0]));
  return out.copy(FLOW[FLOW.length - 1][1]);
}

/** Widths (cells): the line, its dark edge, the glow of a jam. */
const WIDTH = 0.5;
const EDGE = 0.76;
const GLOW = 2.4;
/** Share of the time standing where the glow starts / is full. */
const GLOW_FROM = 0.12;
const GLOW_FULL = 0.4;
const LIFT = 0.12;
const DISC = 14;

interface Ribbon {
  geometry: THREE.BufferGeometry;
  /** Set the colour of every vertex from the values at the net's points; `side` 0 = the middle, 1 = the edge. */
  paint(v: ArrayLike<number>, color: (value: number, side: number, out: THREE.Color) => number): void;
}

/** A flat ribbon along every chain (`across`: its vertices from side to side, −1…1), with round ends / junctions if `discs`. */
function ribbon(net: FlowNet, map: TerrainMap, cellSize: number, width: number, across: number[], discs: boolean): Ribbon {
  const half = (map.size - 1) / 2;
  const pos: number[] = [], index: number[] = [];
  const src: Array<{ chain: number; at: number; side: number }> = [];
  const vertex = (x: number, z: number, y: number, chain: number, at: number, side: number) => {
    pos.push((x - half) * cellSize, y, (z - half) * cellSize);
    src.push({ chain, at, side });
  };
  const yAt = ([x, z]: Pt) => (groundAtGrid(map, x, z) + roadRise(map, x, z) + LIFT) * cellSize;
  net.chains.forEach((c, ci) => {
    const n = c.pts.length;
    const loop = c.nodes[0] === c.nodes[c.nodes.length - 1];
    c.pts.forEach((p, i) => {
      const a = c.pts[i ? i - 1 : loop ? n - 2 : 0], b = c.pts[i < n - 1 ? i + 1 : loop ? 1 : i];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l;
      const v0 = src.length;
      for (const s of across) vertex(p[0] + (nx * s * width) / 2, p[1] + (nz * s * width) / 2, yAt(p), ci, c.at[i], Math.abs(s));
      if (i < n - 1)
        for (let k = 0; k + 1 < across.length; k++) {
          const q = v0 + k, r = q + across.length;
          index.push(q, r, q + 1, q + 1, r, r + 1);
        }
    });
    if (discs)
      for (const i of [0, n - 1]) {
        const p = c.pts[i], v0 = src.length;
        vertex(p[0], p[1], yAt(p), ci, c.at[i], 0);
        for (let k = 0; k < DISC; k++) {
          const t = (k / DISC) * Math.PI * 2;
          vertex(p[0] + (Math.cos(t) * width) / 2, p[1] + (Math.sin(t) * width) / 2, yAt(p), ci, c.at[i], 1);
          index.push(v0, v0 + 1 + k, v0 + 1 + ((k + 1) % DISC));
        }
      }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const colors = new THREE.Float32BufferAttribute(new Float32Array(src.length * 4), 4);
  geometry.setAttribute('color', colors);
  geometry.setIndex(index);
  const c = new THREE.Color();
  return {
    geometry,
    paint(v, color) {
      src.forEach((s, i) => {
        const alpha = color(valueAt(net.chains[s.chain], s.at, v), s.side, c);
        colors.setXYZW(i, c.r, c.g, c.b, alpha);
      });
      colors.needsUpdate = true;
    },
  };
}

interface Props {
  map: TerrainMap;
  cellSize: number;
  /** The way of every line (grid points). */
  routes: ReadonlyArray<ReadonlyArray<Pt>>;
}

/** Calls `f` now and then every second. */
function useEverySecond(f: () => void) {
  const since = useRef(0);
  useEffect(f, [f]);
  useFrame((_, dt) => {
    since.current += dt;
    if (since.current < 1) return;
    since.current = 0;
    f();
  });
}

export function TrafficLines({ map, cellSize, routes }: Props) {
  const sim = useTransport();
  const net = useMemo(() => flowNet(routes), [routes]);
  const line = useMemo(() => ribbon(net, map, cellSize, WIDTH, [-1, 1], true), [net, map, cellSize]);
  const edge = useMemo(() => ribbon(net, map, cellSize, EDGE, [-1, 1], true), [net, map, cellSize]);
  useEffect(() => () => line.geometry.dispose(), [line]);
  useEffect(() => () => edge.geometry.dispose(), [edge]);
  const paint = useMemo(
    () => () =>
      line.paint(flowValues(net, sim.trafficCells()), (v, _side, out) => {
        flowColor(v, out);
        return 1;
      }),
    [line, net, sim],
  );
  useEverySecond(paint);
  return (
    <group>
      <mesh geometry={edge.geometry} frustumCulled={false} renderOrder={8}>
        <meshBasicMaterial color="#12161d" transparent depthTest={false} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={line.geometry} frustumCulled={false} renderOrder={9}>
        <meshBasicMaterial vertexColors transparent depthTest={false} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

const JAM = new THREE.Color('#ff3b30');

export function JamGlow({ map, cellSize, routes }: Props) {
  const sim = useTransport();
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const net = useMemo(() => flowNet(routes), [routes]);
  const glow = useMemo(() => ribbon(net, map, cellSize, GLOW, [-1, -0.45, 0.45, 1], false), [net, map, cellSize]);
  useEffect(() => () => glow.geometry.dispose(), [glow]);
  const paint = useMemo(
    () => () =>
      glow.paint(flowValues(net, sim.trafficCells()), (v, side, out) => {
        out.copy(JAM);
        return side === 1 ? 0 : THREE.MathUtils.smoothstep(v, GLOW_FROM, GLOW_FULL);
      }),
    [glow, net, sim],
  );
  useEverySecond(paint);
  useFrame((state) => {
    if (mat.current) mat.current.opacity = 0.75 + 0.12 * Math.sin(state.clock.elapsedTime * 2.5);
  });
  return (
    <mesh geometry={glow.geometry} frustumCulled={false} renderOrder={8}>
      <meshBasicMaterial ref={mat} vertexColors transparent depthTest={false} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
    </mesh>
  );
}
