/**
 * engine — the audio context and its mixer: sound → group (effects /
 * vehicles / ambience / music) → master → limiter. The browser only lets a page
 * sound after the first click or key, so the context is made then; until
 * then everything here is a no-op.
 */

import { Music } from './music';
import { BUSES, onSoundSettings, soundSettings, type Bus } from './soundSettings';
import { SOUNDS, type SoundName } from './synth';

export interface Mixer {
  ctx: AudioContext;
  bus: Record<Bus, GainNode>;
  master: GainNode;
}

/** Makes up for the sounds being made quiet (the limiter catches the peaks). */
const MAKEUP = 2.4;

let mixer: Mixer | null = null;
let music: Music | null = null;
/** The music is written this far ahead (s), so a hiccup of the game doesn't break it. */
const AHEAD = 3;
function pumpMusic(): void {
  const m = audio();
  if (m && soundSettings().music > 0) music?.pump(m.ctx.currentTime + AHEAD);
}

/** The mixer, or null while nothing may sound (no click yet, muted, tab hidden). */
export const audio = (): Mixer | null => (mixer && mixer.ctx.state === 'running' ? mixer : null);

const silent = () => soundSettings().muted || soundSettings().master === 0 || document.hidden;

function apply(): void {
  if (!mixer) return;
  const s = soundSettings(), t = mixer.ctx.currentTime;
  // Squared: the slider feels even to the ear.
  mixer.master.gain.setTargetAtTime(MAKEUP * s.master ** 2, t, 0.03);
  for (const b of BUSES) mixer.bus[b].gain.setTargetAtTime(s[b] ** 2, t, 0.03);
  // Muted or in the background: stop the context (no CPU used).
  if (silent()) void mixer.ctx.suspend();
  else void mixer.ctx.resume();
}

function start(): void {
  if (mixer) {
    if (mixer.ctx.state !== 'running') apply();
    return;
  }
  if (silent() || typeof AudioContext === 'undefined') return;
  const ctx = new AudioContext();
  const limit = ctx.createDynamicsCompressor();
  limit.threshold.value = -10;
  limit.ratio.value = 8;
  limit.release.value = 0.2;
  limit.connect(ctx.destination);
  const master = ctx.createGain();
  master.connect(limit);
  const group = () => {
    const g = ctx.createGain();
    g.connect(master);
    return g;
  };
  mixer = { ctx, master, bus: { effects: group(), vehicles: group(), ambience: group(), music: group() } };
  music = new Music(ctx, mixer.bus.music);
  apply();
}

/** Make sound possible from the first click / key on, and follow the settings. Returns the undo. */
export function initAudio(): () => void {
  window.addEventListener('pointerdown', start, true);
  window.addEventListener('keydown', start, true);
  document.addEventListener('visibilitychange', apply);
  const timer = setInterval(pumpMusic, 500);
  const off = onSoundSettings(() => {
    start();
    apply();
  });
  return () => {
    window.removeEventListener('pointerdown', start, true);
    window.removeEventListener('keydown', start, true);
    document.removeEventListener('visibilitychange', apply);
    clearInterval(timer);
    off();
    void mixer?.ctx.close();
    mixer = null;
    music = null;
  };
}

const lastAt = new Map<SoundName, number>();

/** Play a one-shot; `gap`: at most one of its kind in that many seconds. */
export function play(name: SoundName, opts: { bus?: Bus; gain?: number; pan?: number; gap?: number } = {}): void {
  const m = audio();
  const { bus = 'effects', gain = 1, pan = 0, gap = 0.05 } = opts;
  if (!m || gain < 0.01) return;
  const t = m.ctx.currentTime;
  if (t - (lastAt.get(name) ?? -1) < gap) return;
  lastAt.set(name, t);
  const g = m.ctx.createGain();
  g.gain.value = gain;
  const p = m.ctx.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan));
  g.connect(p).connect(m.bus[bus]);
  SOUNDS[name](m.ctx, g, t + 0.005);
  // Its sources end by themselves; unhook the tail once it has surely rung out.
  setTimeout(() => p.disconnect(), 3500);
}
