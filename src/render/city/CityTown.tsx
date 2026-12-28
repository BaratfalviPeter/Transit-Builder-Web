/**
 * CityTown — the city on the big map: streets, the square with the town hall
 * of its level, and the houses, each on its own plot (plan.ts, houses.ts).
 *
 * It shows how the city is: after a level its houses go up one by one
 * (`built`), the windows go dark when power is short, buses and trams run once
 * there are lines inside, and a holiday is a holiday here too.
 *
 * DRAWN AS: one geometry for the town, one for its window panes, put together
 * anew only when a house more stands. The small things (people, lamps, cars)
 * are one more and a few instanced vehicles, all of them only from near.
 */

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CellType, cityBounds, useCity, useCitySnapshot, useGame, type TerrainMap } from '../../sim';
import { hallAt } from '../../town/halls';
import { patchCloudShadows } from '../cloudShadows';
import { registerNightGlow } from '../dayNight';
import { MATS, rnd } from '../modelKit';
import { useQuality } from '../quality';
import { CELL_STYLE } from '../terrainStyle';
import { fromKit, lotModel, placed, siteModel, together, type Model } from './houses';
import { STREET, cityPlan, type Lot } from './plan';
import { LAPS, driveRound, type Driver } from './traffic';
import { CARS, busGeo, carGeo, cityFeast, cityGround, cityLife, tramGeo } from './scenery';

/** From nearer than this (cells) the people and the cars are drawn. */
const LIFE_FROM = 42;
/** At most so many plots are building sites at a time. */
const SITES = 5;

/** The panes: dark once the power is less than their `lamp`; at night most of the others shine. */
const POWER = { value: 1 };
const PANES = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, emissive: '#ffc061', emissiveIntensity: 0 });
PANES.onBeforeCompile = (s) => {
  s.uniforms.uPower = POWER;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float lamp; varying float vLamp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLamp = lamp;');
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uPower; varying float vLamp;')
    .replace('#include <color_fragment>', '#include <color_fragment>\nfloat on = step(vLamp + .001, uPower);\ndiffuseColor.rgb = mix(vec3(.06, .09, .115), diffuseColor.rgb, on);')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= on * step(fract(vLamp * 7.3), .7);');
};
PANES.customProgramCacheKey = () => 'city-panes';
patchCloudShadows(PANES);
registerNightGlow(PANES, 0, 1.7);

/** The finished models of the plan's plots, made as they are needed. */
const MADE = new WeakMap<Lot, { site?: Model; done?: Model }>();
function modelOf(l: Lot, stage: 'site' | 'done'): Model {
  let m = MADE.get(l);
  if (!m) MADE.set(l, (m = {}));
  return (m[stage] ??= placed(stage === 'site' ? siteModel(l) : lotModel(l), [l.x, 0.05, l.z], (l.turn * Math.PI) / 2));
}

export function CityTown({ map, cellSize }: { map: TerrainMap; cellSize: number }) {
  const { level } = useCitySnapshot();
  const box = useMemo(() => cityBounds(map), [map]);
  if (!box || !level) return null;
  const half = (map.size - 1) / 2, s = (cellSize * (box.x1 - box.x0 + 1)) / 11;
  const at: [number, number, number] = [((box.x0 + box.x1) / 2 - half) * cellSize, (CELL_STYLE[CellType.CityCenter].scaleY + 0.03) * cellSize, ((box.z0 + box.z1) / 2 - half) * cellSize];
  return (
    <group position={at} scale={s}>
      <Town level={level} seed={map.seed} at={at} />
    </group>
  );
}

function Town({ level, seed, at }: { level: number; seed: number; at: [number, number, number] }) {
  const { built, holiday, power, lit } = useCitySnapshot();
  const { lines } = useCity().town.transit;
  const bus = lines.some((l) => l.kind === 'bus'), tram = lines.some((l) => l.kind === 'tram');
  const { detail } = useQuality();
  const gl = useThree((s) => s.gl);

  const plan = useMemo(() => cityPlan(level, seed), [level, seed]);
  const done = Math.round(built * plan.lots.length);
  const base = useMemo(() => together([cityGround(plan, tram), placed(fromKit(hallAt(level)), [0, 0.03, 0], 0, level === 1 ? 0.8 : 0.98)]), [plan, tram, level]);
  const town = useMemo(() => together([base, ...plan.lots.slice(0, done + SITES).map((l, i) => modelOf(l, i < done ? 'done' : 'site'))]), [base, plan, done]);
  const life = useMemo(() => cityLife(plan), [plan]);
  const feast = useMemo(() => (holiday === null ? null : cityFeast()), [holiday === null]);
  useDisposed(town.body);
  useDisposed(town.panes);
  useDisposed(life);
  useDisposed(feast);
  // (The shadow map is baked: ShadowController.)
  useLayoutEffect(() => {
    gl.shadowMap.needsUpdate = true;
  }, [gl, town]);

  const near = useRef<THREE.Group>(null);
  const share = !lit ? 0 : power.demand > 0 ? Math.min(1, power.supply / power.demand) : 1;
  useFrame(({ camera }, dt) => {
    POWER.value += (share - POWER.value) * Math.min(1, dt * 2);
    if (Math.abs(share - POWER.value) < 0.004) POWER.value = share;
    if (near.current) near.current.visible = Math.hypot(camera.position.x - at[0], camera.position.y - at[1], camera.position.z - at[2]) < LIFE_FROM * detail;
  });
  return (
    <>
      <mesh geometry={town.body} material={MATS.matte} castShadow receiveShadow />
      {town.panes && <mesh geometry={town.panes} material={PANES} />}
      <group ref={near}>
        <mesh geometry={life} material={MATS.matte} receiveShadow />
        {feast ? <mesh geometry={feast} material={MATS.matte} receiveShadow /> : <Round level={level} bus={bus} tram={tram} />}
      </group>
    </>
  );
}
function useDisposed(g: THREE.BufferGeometry | null): void {
  useEffect(() => () => g?.dispose(), [g]);
}

const PAINT = CARS.map((c) => new THREE.Color(c));
const tmp = new THREE.Object3D();

/** The traffic round the square, in both directions; it stands while the game is paused. */
function Round({ level, bus, tram }: { level: number; bus: boolean; tram: boolean }) {
  const game = useGame();
  const drivers = useMemo(() => driveRound(level, bus, tram), [level, bus, tram]);
  const kinds = useMemo(() => (['car', 'bus', 'tram'] as const).map((kind) => ({ kind, of: drivers.filter((d) => d.kind === kind) })).filter((k) => k.of.length), [drivers]);
  const meshes = useRef<Partial<Record<Driver['kind'], THREE.InstancedMesh | null>>>({});
  const way = useRef(0);
  const put = () => {
    for (const { kind, of } of kinds) {
      const m = meshes.current[kind];
      if (!m) continue;
      of.forEach((d, i) => {
        const p = LAPS[d.lap].at(d.s + way.current);
        tmp.position.set(p.x, 0.04, p.z);
        tmp.rotation.y = p.yaw;
        tmp.updateMatrix();
        m.setMatrixAt(i, tmp.matrix);
      });
      m.instanceMatrix.needsUpdate = true;
    }
  };
  useLayoutEffect(() => {
    const cars = meshes.current.car;
    kinds.find((k) => k.kind === 'car')?.of.forEach((_, i) => cars?.setColorAt(i, PAINT[Math.floor(rnd(i * 3 + level) * PAINT.length)]));
    if (cars?.instanceColor) cars.instanceColor.needsUpdate = true;
    put();
  });
  useFrame((_, dt) => {
    const speed = game.getSpeed();
    if (!speed) return;
    way.current += Math.min(dt, 0.1) * 0.55 * Math.min(speed, 2);
    put();
  });
  const geo = { car: carGeo, bus: busGeo, tram: tramGeo };
  return (
    <>
      {kinds.map(({ kind, of }) => (
        <instancedMesh
          key={`${kind}${of.length}`}
          ref={(m) => {
            meshes.current[kind] = m;
          }}
          args={[geo[kind](), MATS.matte, of.length]}
          boundingSphere={ROUND}
        />
      ))}
    </>
  );
}
/** (All of them drive in here: no need to measure it again and again.) */
const ROUND = new THREE.Sphere(new THREE.Vector3(), STREET * 2);
