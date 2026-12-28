/**
 * Graphics quality — how hard the game works the GPU (laptops: heat,
 * battery). Three presets, remembered per browser:
 *
 *   - eco:      30 fps, 1× pixel ratio, 2048 shadow map
 *   - balanced: 60 fps, ≤ 1.5× pixel ratio, 2048 shadow map (default)
 *   - max:      no fps cap (the display's rate, e.g. 120 Hz), native pixel
 *               ratio, 4096 shadow map
 *
 * "Automatic" (what a new player has) starts balanced, watches how fast the
 * frames come (speedWatch.ts), and goes down to eco if the computer can't keep
 * up; <SlowNotice> says so. It never picks "max": nothing tells how hot the
 * computer gets, so that is the player's choice.
 *
 * The fps cap: the Canvas renders on demand and <FrameLimiter> asks for a
 * frame at most `fps` times a second (animations still advance by real
 * time, just in fewer, larger steps).
 */

import { useEffect, useSyncExternalStore } from 'react';
import { addAfterEffect, useThree } from '@react-three/fiber';
import { SpeedWatch } from './speedWatch';
import './slowNote.css';

export type QualityPreset = 'eco' | 'balanced' | 'max';

export interface Quality {
  preset: QualityPreset;
  /** Frames per second cap (0 = none). */
  fps: number;
  /** Device-pixel-ratio range for the Canvas. */
  dpr: [number, number];
  shadowMap: number;
  /** How far the detailed trees, the grass and the flowers are drawn (1 = normal). */
  detail: number;
}

const native = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

export const QUALITY: Record<QualityPreset, Quality> = {
  eco: { preset: 'eco', fps: 30, dpr: [1, 1], shadowMap: 2048, detail: 0.6 },
  balanced: { preset: 'balanced', fps: 60, dpr: [1, Math.min(native, 1.5)], shadowMap: 2048, detail: 1 },
  max: { preset: 'max', fps: 0, dpr: [1, native], shadowMap: 4096, detail: 1.4 },
};

export const QUALITY_LABEL: Record<QualityPreset, string> = {
  eco: 'Energiatakarékos',
  balanced: 'Kiegyensúlyozott',
  max: 'Maximum',
};

/** What the player set: one of the presets, or leave it to the game. */
export type QualityChoice = QualityPreset | 'auto';
export const QUALITY_CHOICES: readonly QualityChoice[] = ['auto', 'eco', 'balanced', 'max'];
export const choiceLabel = (c: QualityChoice): string => (c === 'auto' ? 'Automatikus' : QUALITY_LABEL[c]);

const KEY = 'tb.quality';
/** When the automatic one found the computer slow (real ms): believed for a week, then it tries again. */
const SLOW_KEY = 'tb.quality.slow';
const BELIEVE_MS = 7 * 864e5;

function load(): QualityChoice {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'eco' || v === 'balanced' || v === 'max') return v;
  } catch {
    // Storage unavailable: default.
  }
  return 'auto';
}
function wasSlow(): boolean {
  try {
    return Date.now() - Number(localStorage.getItem(SLOW_KEY) ?? 0) < BELIEVE_MS;
  } catch {
    return false;
  }
}
/** Not remembered if the storage is blocked: still applied for this session. */
function keep(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* see above */
  }
}

let choice: QualityChoice = load();
let current: Quality = QUALITY[choice !== 'auto' ? choice : wasSlow() ? 'eco' : 'balanced'];
/** The automatic one has just gone down: tell the player. */
let notice = false;
const listeners = new Set<() => void>();
const tell = () => {
  for (const l of listeners) l();
};

/** (Choosing "automatic" again measures again.) */
export function setQuality(c: QualityChoice): void {
  choice = c;
  current = QUALITY[c === 'auto' ? 'balanced' : c];
  notice = false;
  keep(KEY, c);
  if (c === 'auto') keep(SLOW_KEY, '0');
  watch.restart();
  tell();
}

// Every frame of every view (the map, the insides) goes by here.
const watch = new SpeedWatch();
addAfterEffect((t) => {
  if (choice !== 'auto' || current.preset === 'eco' || !watch.frame(t)) return;
  current = QUALITY.eco;
  notice = true;
  keep(SLOW_KEY, String(Date.now()));
  tell();
});
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => watch.restart());

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useQualityChoice = (): QualityChoice => useSyncExternalStore(subscribe, () => choice);

export function useQuality(): Quality {
  return useSyncExternalStore(subscribe, () => current);
}

/** "It was slow, so the graphics are lighter now", over every view. */
export function SlowNotice() {
  const on = useSyncExternalStore(subscribe, () => notice);
  const close = () => {
    notice = false;
    tell();
  };
  if (!on) return null;
  return (
    <div className="ui slow-note" role="status">
      <p>
        <b>🍃 Könnyebb grafikára váltottam</b>, mert akadozott a kép. A Játék panelen (M) bármikor átállíthatod.
      </p>
      <button type="button" onClick={close}>
        Rendben
      </button>
      <button type="button" onClick={() => setQuality('balanced')}>
        Legyen a régi
      </button>
    </div>
  );
}

/**
 * Requests frames at most `fps` times a second (for a Canvas with
 * frameloop="demand"); `fps` 0 = every display frame.
 */
export function FrameLimiter({ fps }: { fps: number }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const step = fps > 0 ? 1000 / fps : 0;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      // A little slack, so a 60 fps cap on a 60 Hz display never skips.
      if (t - last >= step - 2) {
        last = t;
        invalidate();
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [fps, invalidate]);
  return null;
}
