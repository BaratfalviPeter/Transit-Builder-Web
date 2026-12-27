/**
 * Visual settings — a tiny global store for every tunable light / colour value
 * of the scene, driven by the in-game "Látvány" tuner panel.
 *
 * - Values persist in localStorage, so a look survives a reload.
 * - The panel can copy all values as JSON (to send back and bake in as the
 *   new defaults).
 * - Renderers read values via `useVisual()` (re-render on change) or
 *   `getVisual()` + `subscribeVisual()` (imperative, no React re-render).
 */

import { useSyncExternalStore } from 'react';

export const VISUAL_DEFAULTS = {
  // --- Lights ---
  ambientIntensity: 0.12,
  ambientColor: '#fff4ee',
  hemiIntensity: 1.2,
  hemiSky: '#fff1dc',
  hemiGround: '#a98a62',
  sunIntensity: 2.75,
  sunColor: '#ffd9a0',
  /** Sun direction: compass angle (deg) and height above the horizon (deg). */
  sunAzimuth: 100,
  sunElevation: 40,
  shadowBias: -0.0004,
  shadowNormalBias: 0.04,
  /**
   * Live shadow-map updates every frame. OFF = the shadow map is computed once
   * (huge FPS win with ~1700 trees); clouds still cast cheap shader-projected
   * shadows and birds cast none. ON = clouds/birds cast real shadow-map
   * shadows at a 60 fps re-render cost.
   */
  liveShadows: false,

  // --- Day / night ---
  /** Run the day/night cycle. Off = fixed time of day (`timeOfDay`). Off by default (the user asked). */
  dayCycle: false,
  /** Real seconds for one full day. */
  dayLength: 480,
  /** Time of day when the cycle is off (and the cycle's start): 0.5 = noon. */
  timeOfDay: 0.5,

  // --- Life ---
  /** Sailboats on the lakes. */
  lifeVisible: true,
  /** Tone-mapping exposure (overall brightness). */
  exposure: 0.92,
  /** The sky, from the top of the picture down (the middle one is the haze in the distance too). */
  skyTop: '#bcd9da',
  background: '#f3dfc0',
  skyLow: '#ecc9a0',

  // --- Building ---
  /** The grid round the cursor while a building tool is in hand. */
  gridVisible: true,

  // --- Clouds ---
  cloudsVisible: true,
  cloudColor: '#f4eef2',
  cloudGlow: 0.2,
  cloudCount: 8,
  cloudSpeed: 0.5,
  cloudShadows: true,
  /** Darkness of the (shader-projected) cloud shadows, 0..1. */
  cloudShadowStrength: 0.45,

  // --- Birds ---
  birdsVisible: true,
  /** Number of flocks circling over forests. */
  birdFlocks: 5,
  birdColor: '#2e2b29',
  birdSpeed: 1,
};

export type VisualSettings = typeof VISUAL_DEFAULTS;
export type VisualKey = keyof VisualSettings;

const STORAGE_KEY = 'tb.visual.v2';

function load(): VisualSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...VISUAL_DEFAULTS, ...JSON.parse(raw) } as VisualSettings;
  } catch {
    /* ignore */
  }
  return { ...VISUAL_DEFAULTS };
}

let state: VisualSettings = load();
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function emit() {
  listeners.forEach((l) => l());
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* ignore */
    }
  }, 250);
}

export function getVisual(): VisualSettings {
  return state;
}

export function setVisual<K extends VisualKey>(key: K, value: VisualSettings[K]): void {
  if (state[key] === value) return;
  state = { ...state, [key]: value };
  emit();
}

export function setVisualAll(next: Partial<VisualSettings>): void {
  state = { ...VISUAL_DEFAULTS, ...next };
  emit();
}

export function resetVisual(): void {
  state = { ...VISUAL_DEFAULTS };
  emit();
}

export function subscribeVisual(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Whole settings object (re-renders on any change). */
export function useVisual(): VisualSettings {
  return useSyncExternalStore(subscribeVisual, getVisual, getVisual);
}

/** Only the values a component cares about — re-renders when they change. */
export function useVisualKeys<K extends VisualKey>(keys: readonly K[]): Pick<VisualSettings, K> {
  // Build a stable string signature so useSyncExternalStore compares cheaply.
  const sig = useSyncExternalStore(
    subscribeVisual,
    () => keys.map((k) => String(state[k])).join('|'),
    () => keys.map((k) => String(state[k])).join('|'),
  );
  void sig;
  const out = {} as Pick<VisualSettings, K>;
  for (const k of keys) out[k] = state[k];
  return out;
}

/** Sun position from azimuth/elevation at a given distance from the origin. */
export function sunPosition(
  azimuthDeg: number,
  elevationDeg: number,
  dist = 131,
): [number, number, number] {
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (elevationDeg * Math.PI) / 180;
  const h = Math.cos(el) * dist;
  return [Math.cos(az) * h, Math.sin(el) * dist, Math.sin(az) * h];
}
