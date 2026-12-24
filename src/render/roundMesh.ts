/**
 * The road surface of a large roundabout (sim/rounds.ts): the ring, a mouth at
 * every arm that has a road, kerbs, edge lines, give-way triangles and arrows.
 * (The island's planting: RoundIslands.tsx.) Coordinates: cells from its centre.
 */

import { ROUND_IN, ROUND_OUT, ROUND_R } from '../sim';
import { curb, ROAD_HALF, strip, Y_GROUND, Y_MARK, Y_TOP, Y_WALK, type ColorName, type Drape, type RoadSheets } from './roadMesh';

type P2 = [number, number];
const DIR: P2[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
/** The lot's edge: there the road of an arm takes over. */
const EDGE = 2.5;
/** Rounding between the ring and an arm: it ends on the arm's side line right at the lot's edge. */
const rounding = () => (EDGE * EDGE - ROUND_OUT * ROUND_OUT + ROAD_HALF * ROAD_HALF) / (2 * (ROUND_OUT - ROAD_HALF)); // (OUT + f)² − (HALF + f)² = EDGE²
const onRing = (a: number, r: number): P2 => [Math.cos(a) * r, Math.sin(a) * r];

export function roundabout(S: RoadSheets, D: Drape, arms: readonly boolean[], town: boolean): void {
  const F = rounding();
  /** Half the angle an arm's mouth takes of the ring's outer edge. */
  const MOUTH = Math.atan2(ROAD_HALF + F, EDGE);
  const color: ColorName = town ? 'town' : 'asphalt';
  const gy = town ? Y_WALK : Y_GROUND, gc: ColorName = town ? 'walk' : 'shoulder';
  const d3 = (p: P2, y: number) => D(p[0], p[1], y);
  const N = 72;
  // The ring and the light apron round the island (long trailers may cut over it).
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, b = ((i + 1) / N) * Math.PI * 2;
    S.top.quad(d3(onRing(a, ROUND_IN), Y_TOP), d3(onRing(b, ROUND_IN), Y_TOP), d3(onRing(b, ROUND_OUT), Y_TOP), d3(onRing(a, ROUND_OUT), Y_TOP), color);
    S.ground.quad(d3(onRing(a, ROUND_IN - 0.2), Y_WALK), d3(onRing(b, ROUND_IN - 0.2), Y_WALK), d3(onRing(b, ROUND_IN), Y_WALK), d3(onRing(a, ROUND_IN), Y_WALK), 'walk');
    curb(S.ground, D, onRing(a, ROUND_IN), onRing(b, ROUND_IN), onRing(a, ROUND_IN - 0.2), onRing(b, ROUND_IN - 0.2));
  }
  strip(S.marks, D, Array.from({ length: N + 1 }, (_, i) => onRing((i / N) * Math.PI * 2, ROUND_IN + 0.045)), 0.009, Y_MARK, 'line');

  // The outer edge: along the ring, round the corners at the arms.
  const edge = (inner: P2[], outer: P2[], line: P2[]) => {
    for (let i = 1; i < inner.length; i++) {
      S.ground.quad(d3(inner[i - 1], gy), d3(inner[i], gy), d3(outer[i], gy), d3(outer[i - 1], gy), gc);
      if (town) curb(S.ground, D, inner[i - 1], inner[i], outer[i - 1], outer[i]);
    }
    if (!town) strip(S.marks, D, line, 0.009, Y_MARK, 'line');
  };
  for (let d = 0; d < 4; d++) {
    const mid = (d * Math.PI) / 2, next = mid + Math.PI / 2;
    const a0 = mid + (arms[d] ? MOUTH : 0), a1 = next - (arms[(d + 1) % 4] ? MOUTH : 0);
    const K = 24;
    const arc = (r: number) => Array.from({ length: K + 1 }, (_, i) => onRing(a0 + ((a1 - a0) * i) / K, r));
    edge(arc(ROUND_OUT), arc(ROUND_OUT + 0.1), arc(ROUND_OUT - 0.04));
    if (!arms[d]) continue;
    const [ux, uz] = DIR[d];
    const P = (along: number, w: number): P2 => [ux * along - uz * w, uz * along + ux * w];
    for (const g of [1, -1]) {
      // From the ring's edge round to the arm's side line, about a centre outside both.
      const side = (r: number): P2[] => Array.from({ length: 9 }, (_, i) => {
        const f = ((Math.PI / 2 - MOUTH) * i) / 8; // 0 at the arm's edge
        return P(EDGE - r * Math.sin(f), g * (ROAD_HALF + F - r * Math.cos(f)));
      });
      const s = side(F);
      edge(s, side(F - 0.1), side(F + 0.035));
      for (let i = 1; i < s.length; i++) {
        const [p, q] = [s[i - 1], s[i]];
        const along = (v: P2) => v[0] * ux + v[1] * uz;
        S.top.quad(d3(p, Y_TOP), d3(q, Y_TOP), d3(P(along(q), 0), Y_TOP), d3(P(along(p), 0), Y_TOP), color);
      }
    }
    // Between the mouth's corner points and the ring.
    const inAt = EDGE - F * Math.sin(Math.PI / 2 - MOUTH);
    for (let i = 0; i < 12; i++) {
      const b0 = -MOUTH + (MOUTH * i) / 6, b1 = -MOUTH + (MOUTH * (i + 1)) / 6;
      const q = (b: number): P2 => P(Math.cos(b) * ROUND_OUT, Math.sin(b) * ROUND_OUT);
      const e = (b: number): P2 => P(inAt, inAt * Math.tan(b));
      S.top.quad(d3(q(b0), Y_TOP), d3(q(b1), Y_TOP), d3(e(b1), Y_TOP), d3(e(b0), Y_TOP), color);
    }
    // In on the right-hand side (w < 0, looking out): give way; a line between in and out.
    for (let i = 0; i < 4; i++) {
      const w = -0.07 - i * 0.085;
      S.marks.quad(d3(P(2.47, w), Y_MARK), d3(P(2.38, w - 0.032), Y_MARK), d3(P(2.38, w + 0.032), Y_MARK), d3(P(2.38, w + 0.032), Y_MARK), 'stop');
    }
  }
  // Arrows on the ring, the way the traffic goes (by decreasing angle).
  for (let d = 0; d < 4; d++) {
    const a = (d * Math.PI) / 2 + Math.PI / 4, tip = 0.09, w = 0.055;
    strip(S.marks, D, [0.11, 0.05, 0, -0.03].map((o) => onRing(a + o, ROUND_R)), 0.016, Y_MARK, 'line');
    const t = onRing(a - 0.03 - tip, ROUND_R), l = onRing(a - 0.03, ROUND_R - w), r = onRing(a - 0.03, ROUND_R + w);
    S.marks.quad(d3(t, Y_MARK), d3(l, Y_MARK), d3(r, Y_MARK), d3(r, Y_MARK), 'line');
  }
}
