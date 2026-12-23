/** Sound volumes and mute — remembered per browser (Játék panel, Beállítások; 🔊 in the menu). */

import { useSyncExternalStore } from 'react';

/** Mixer groups: UI + building, vehicles, surroundings (wind, birds, industries), background music. */
export type Bus = 'effects' | 'vehicles' | 'ambience' | 'music';
export const BUSES: readonly Bus[] = ['effects', 'vehicles', 'ambience', 'music'];
export interface SoundSettings {
  muted: boolean;
  /** 0…1 each. */
  master: number;
  effects: number;
  vehicles: number;
  ambience: number;
  music: number;
}

const KEY = 'tb.sound';
const DEFAULTS: SoundSettings = { muted: false, master: 0.7, effects: 0.8, vehicles: 0.8, ambience: 0.7, music: 0.6 };

function load(): SoundSettings {
  const out = { ...DEFAULTS };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SoundSettings>;
    out.muted = v.muted === true;
    for (const k of ['master', ...BUSES] as const) {
      const n = v[k];
      if (typeof n === 'number' && n >= 0 && n <= 1) out[k] = n;
    }
  } catch {
    // Storage unavailable / broken: defaults.
  }
  return out;
}

let state = load();
const listeners = new Set<() => void>();

export const soundSettings = (): SoundSettings => state;

export function setSound(patch: Partial<SoundSettings>): void {
  state = { ...state, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Not remembered — still applied for this session.
  }
  for (const l of listeners) l();
}

export function onSoundSettings(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export const useSoundSettings = (): SoundSettings => useSyncExternalStore(onSoundSettings, soundSettings);
