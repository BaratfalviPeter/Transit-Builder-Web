/**
 * The green islands of the large roundabouts (sim/rounds.ts): a low mound with
 * a ring of flowers, a few trees and a stone, and signs facing every arm.
 */

import { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { ROUND_IN, type TerrainMap } from '../sim';
import { Kit, Parts, rnd, type Geoms } from './modelKit';
import { tree } from './modelParts';
import { groundAtGrid } from './railGeometry';

const R = ROUND_IN - 0.2;

let cache: Geoms | null = null;
function island(): Geoms {
  if (cache) return cache;
  const k = new Kit();
  // The mound: three soft steps.
  const mound = new THREE.LatheGeometry([[R, 0], [R - 0.02, 0.05], [R * 0.78, 0.1], [R * 0.45, 0.17], [0.001, 0.2]].map(([x, y]) => new THREE.Vector2(x, y)), 28);
  k.add(mound, '#7d9845');
  const top = (r: number) => (r > R * 0.78 ? 0.05 + ((R - r) / (R * 0.22)) * 0.05 : r > R * 0.45 ? 0.1 + ((R * 0.78 - r) / (R * 0.33)) * 0.07 : 0.17 + ((R * 0.45 - r) / (R * 0.45)) * 0.03);
  // Flowers, in patches of a colour.
  const colors = ['#d9594c', '#f0c04a', '#ece6d6', '#c86f9d'];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2, r = R * 0.86 + (rnd(i) - 0.5) * 0.07;
    k.add(new THREE.IcosahedronGeometry(0.03 + rnd(i + 60) * 0.014, 0).rotateY(i).translate(Math.cos(a) * r, top(r) + 0.012, Math.sin(a) * r), colors[Math.floor(i / 6) % 4]);
  }
  // Round the middle: trees and bushes; a boulder.
  tree(k, 0.12, 0.17, -0.1, 0.82, false, 3);
  tree(k, -0.42, 0.13, 0.2, 0.62, true, 5);
  tree(k, 0.3, 0.13, 0.42, 0.5, true, 8);
  tree(k, -0.2, 0.13, -0.48, 0.52, false, 11);
  for (let i = 0; i < 9; i++) {
    const a = i * 0.7 + 0.3, r = 0.5 + rnd(i + 20) * 0.2;
    k.add(new THREE.IcosahedronGeometry(0.06 + rnd(i) * 0.03, 0).rotateY(i).translate(Math.cos(a) * r, top(r) + 0.03, Math.sin(a) * r), i % 2 ? '#5f7d3a' : '#4d6d34');
  }
  k.add(new THREE.DodecahedronGeometry(0.1, 0).scale(1.2, 0.7, 0.9).translate(0.46, 0.15, -0.36), '#a29d92');
  // Chevron boards, facing the traffic coming in on each arm.
  for (let d = 0; d < 4; d++) {
    const a = (d * Math.PI) / 2 - 0.12, r = R * 0.95;
    const box = (w: number, h: number, t: number, out: number, side: number, y: number, col: string) =>
      k.add(new THREE.BoxGeometry(t, h, w).translate(r + out, y, side).rotateY(-a), col);
    for (const q of [-0.1, 0.1]) box(0.012, 0.14, 0.012, 0, q, 0.12, '#6d7278');
    box(0.3, 0.085, 0.014, 0.004, 0, 0.2, '#2f5f9e');
    for (const q of [-0.09, 0, 0.09])
      for (const e of [-1, 1]) k.add(new THREE.BoxGeometry(0.006, 0.042, 0.014).rotateX(e * 0.7).translate(r + 0.013, 0.2 + e * 0.014, q).rotateY(-a), '#f2efe6');
  }
  return (cache = k.build());
}

export function RoundIslands({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const gl = useThree((s) => s.gl);
  const rounds = map.rounds;
  const g = useMemo(() => (rounds?.length ? island() : null), [rounds]);
  // (The shadows are baked.)
  useEffect(() => {
    gl.shadowMap.needsUpdate = true;
  }, [rounds, gl]);
  if (!g || !rounds) return null;
  const half = (map.size - 1) / 2;
  return (
    <>
      {rounds.map((r) => (
        <group key={`${r.x},${r.z}`} position={[(r.x - half) * cellSize, groundAtGrid(map, r.x, r.z) * cellSize, (r.z - half) * cellSize]} scale={cellSize}>
          <Parts g={g} />
        </group>
      ))}
    </>
  );
}
