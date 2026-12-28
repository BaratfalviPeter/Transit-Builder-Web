/**
 * synth — every sound of the game, made in code (Web Audio; no sound files).
 *
 * One-shots: `SOUNDS[name](ctx, out, t)` schedules a short sound at time t
 * into `out`. Loops: classes with a `gain` that the SoundDriver steers. Both
 * take any BaseAudioContext, so they can be rendered offline too.
 */

type Ctx = BaseAudioContext;

const noiseOf = new WeakMap<Ctx, AudioBuffer>();
/** Two seconds of white noise (one buffer per context). */
function noise(ctx: Ctx): AudioBuffer {
  let b = noiseOf.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseOf.set(ctx, b);
  }
  return b;
}

/** Gain envelope: up to g in `a` s, then an exponential fall over `d` s. */
function env(ctx: Ctx, out: AudioNode, t: number, g: number, a: number, d: number, hold = 0): GainNode {
  const n = ctx.createGain();
  n.gain.setValueAtTime(0.0001, t);
  n.gain.linearRampToValueAtTime(g, t + a);
  if (hold) n.gain.setValueAtTime(g, t + a + hold);
  n.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + d);
  n.connect(out);
  return n;
}

export interface Tone {
  f: number;
  /** Glides to this frequency by the end. */
  to?: number;
  g: number;
  d: number;
  a?: number;
  hold?: number;
  type?: OscillatorType;
  /** Low-pass cutoff. */
  lp?: number;
}
export function tone(ctx: Ctx, out: AudioNode, t: number, p: Tone): void {
  const a = p.a ?? 0.004, end = t + a + (p.hold ?? 0) + p.d;
  let dst: AudioNode = env(ctx, out, t, p.g, a, p.d, p.hold);
  if (p.lp) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = p.lp;
    f.connect(dst);
    dst = f;
  }
  const o = ctx.createOscillator();
  o.type = p.type ?? 'sine';
  o.frequency.setValueAtTime(p.f, t);
  if (p.to) o.frequency.exponentialRampToValueAtTime(p.to, end);
  o.connect(dst);
  o.start(t);
  o.stop(end + 0.02);
}

export interface Burst {
  f: number;
  to?: number;
  q?: number;
  type?: BiquadFilterType;
  g: number;
  d: number;
  a?: number;
  hold?: number;
}
/** Filtered noise. */
export function burst(ctx: Ctx, out: AudioNode, t: number, p: Burst): void {
  const a = p.a ?? 0.002, end = t + a + (p.hold ?? 0) + p.d;
  const f = ctx.createBiquadFilter();
  f.type = p.type ?? 'bandpass';
  f.frequency.setValueAtTime(p.f, t);
  if (p.to) f.frequency.exponentialRampToValueAtTime(p.to, end);
  f.Q.value = p.q ?? 1;
  f.connect(env(ctx, out, t, p.g, a, p.d, p.hold));
  const s = ctx.createBufferSource();
  s.buffer = noise(ctx);
  s.loop = true;
  s.connect(f);
  s.start(t, Math.random() * 1.9);
  s.stop(end + 0.02);
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** A struck piece of metal (inharmonic partials). */
function clank(ctx: Ctx, out: AudioNode, t: number, f: number, g: number, d: number): void {
  for (const [k, w] of [[1, 1], [1.67, 0.7], [2.71, 0.5], [3.93, 0.3]]) tone(ctx, out, t, { f: f * k, g: g * w * 0.4, d: d / Math.sqrt(k) });
  burst(ctx, out, t, { f: 3200, g: g * 0.5, d: 0.02 });
}
/** A hammer on wood. */
function knock(ctx: Ctx, out: AudioNode, t: number, f: number, g: number): void {
  tone(ctx, out, t, { f, to: f * 0.5, g, d: 0.08 });
  burst(ctx, out, t, { f: 1100, q: 1.4, g: g * 0.9, d: 0.035 });
}
/** A diesel's air horn: a chord of buzzy tones. */
function horn(ctx: Ctx, out: AudioNode, t: number, chord: number[], hold: number, g: number, lp: number): void {
  for (const f of chord)
    for (const det of [0.997, 1.003]) tone(ctx, out, t, { f: f * det, to: f * det * 0.985, type: 'sawtooth', g: g / chord.length, a: 0.05, hold, d: 0.22, lp });
}
const TRAIN_CHORD = [311, 370, 415, 494];

type Play = (ctx: Ctx, out: AudioNode, t: number) => void;

export const SOUNDS = {
  // -------------------------------------------------------------- UI
  click: (c, o, t) => {
    burst(c, o, t, { f: 2400, q: 1.5, g: 0.22, d: 0.018 });
    tone(c, o, t, { f: 900, to: 600, g: 0.09, d: 0.03 });
  },
  coin: (c, o, t) => {
    const k = rand(0.98, 1.02);
    for (const [f, dt] of [[988, 0], [1319, 0.075]]) {
      tone(c, o, t + dt, { f: f * k, type: 'triangle', g: 0.17, d: 0.32 });
      tone(c, o, t + dt, { f: f * k * 2.76, g: 0.04, d: 0.12 });
    }
  },
  levelUp: (c, o, t) => [523, 659, 784, 1047].forEach((f, i) => tone(c, o, t + i * 0.09, { f, type: 'triangle', g: 0.17, d: 0.4 })),
  warn: (c, o, t) => [330, 247, 196].forEach((f, i) => tone(c, o, t + i * 0.22, { f, type: 'sawtooth', lp: 900, g: 0.17, hold: 0.08, d: 0.3 })),
  goal: (c, o, t) =>
    [[523, 0], [523, 0.15], [523, 0.3], [698, 0.45], [880, 0.65], [1047, 0.85]].forEach(([f, dt], i) => {
      const last = i === 5;
      for (const k of last ? [1, 1.26, 1.5] : [1]) tone(c, o, t + dt, { f: f * k, type: 'sawtooth', lp: 2200, g: last ? 0.09 : 0.15, a: 0.015, hold: last ? 0.5 : 0.06, d: last ? 0.9 : 0.15 });
    }),
  /** Fireworks: a thump far away, then the crackle. */
  firework: (c, o, t) => {
    burst(c, o, t, { f: 160, to: 60, q: 0.7, g: 0.4, a: 0.004, hold: 0.03, d: 0.35 });
    for (let i = 0; i < 9; i++) burst(c, o, t + 0.14 + i * 0.07 + (i % 3) * 0.02, { f: 3200 + (i % 4) * 700, to: 2400, q: 2, g: 0.05, a: 0.002, hold: 0.008, d: 0.05 });
  },
  /** A tram's bell: two quick strokes. */
  tramBell: (c, o, t) => {
    for (const dt of [0, 0.16]) for (const [k, g] of [[1, 0.13], [2.7, 0.05], [5.1, 0.02]]) tone(c, o, t + dt, { f: 1180 * k, g, d: 0.5 / k });
  },
  // -------------------------------------------------------------- building
  build: (c, o, t) => [0, 0.13, 0.27].forEach((dt, i) => knock(c, o, t + dt, 260 - i * 22, 0.32)),
  road: (c, o, t) => {
    burst(c, o, t, { f: 500, to: 900, q: 0.7, g: 0.3, a: 0.05, hold: 0.12, d: 0.2 });
    tone(c, o, t + 0.24, { f: 95, to: 45, g: 0.5, d: 0.16 });
    burst(c, o, t + 0.24, { f: 380, g: 0.25, d: 0.08 });
  },
  rail: (c, o, t) => {
    clank(c, o, t, 830, 0.3, 0.35);
    clank(c, o, t + 0.15, 760, 0.24, 0.4);
    tone(c, o, t, { f: 110, to: 55, g: 0.35, d: 0.12 });
  },
  dig: (c, o, t) => {
    for (let i = 0; i < 7; i++) burst(c, o, t + i * 0.035 + rand(0, 0.02), { f: rand(350, 1100), q: 0.8, g: rand(0.14, 0.3), d: rand(0.03, 0.07) });
    tone(c, o, t + 0.05, { f: 80, to: 42, g: 0.45, d: 0.2 });
  },
  demolish: (c, o, t) => {
    tone(c, o, t, { f: 85, to: 35, g: 0.6, d: 0.3 });
    burst(c, o, t, { type: 'lowpass', f: 900, to: 150, g: 0.5, d: 0.45 });
    for (let i = 0; i < 9; i++) burst(c, o, t + 0.05 + Math.random() * 0.4, { f: rand(500, 2200), q: 2, g: rand(0.08, 0.2), d: rand(0.02, 0.06) });
  },
  // -------------------------------------------------------------- vehicles
  truckHorn: (c, o, t) => [0, 0.24].forEach((dt, i) => horn(c, o, t + dt, [349, 440], i ? 0.22 : 0.06, 0.4, 1500)),
  trainHorn: (c, o, t) => {
    horn(c, o, t, TRAIN_CHORD, 0.7, 0.6, 1700);
    horn(c, o, t + 1.15, TRAIN_CHORD, 0.18, 0.6, 1700);
  },
  trainToot: (c, o, t) => [0, 0.38].forEach((dt) => horn(c, o, t + dt, TRAIN_CHORD, 0.1, 0.5, 1700)),
  airBrake: (c, o, t) => {
    burst(c, o, t, { type: 'highpass', f: 2600, g: 0.16, d: 0.4, a: 0.01 });
    burst(c, o, t + 0.02, { f: 1400, q: 2, g: 0.12, d: 0.12 });
  },
  reverseBeep: (c, o, t) => tone(c, o, t, { f: 1180, type: 'square', lp: 2600, g: 0.1, a: 0.005, hold: 0.17, d: 0.03 }),
  /** Wheels over a rail joint: both axles of a bogie. */
  clack: (c, o, t) =>
    [0, 0.085].forEach((dt, i) => {
      tone(c, o, t + dt, { f: 150 - i * 15, to: 70, g: 0.34, d: 0.05 });
      burst(c, o, t + dt, { f: 1500, q: 2, g: 0.24, d: 0.025 });
    }),
  crossingBell: (c, o, t) => {
    for (const [f, g] of [[1245, 0.16], [2530, 0.09], [3790, 0.05]]) tone(c, o, t, { f, g, d: 0.26, a: 0.002 });
  },
  // -------------------------------------------------------------- surroundings
  bird: (c, o, t) => {
    const f = rand(2600, 4300), kind = Math.floor(Math.random() * 3), n = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      if (kind === 0) tone(c, o, t + i * 0.13, { f, to: f * 1.35, g: 0.07, a: 0.015, d: 0.07 });
      else if (kind === 1) tone(c, o, t + i * 0.09, { f: f * (i % 2 ? 1.18 : 1), to: f * 0.9, g: 0.06, a: 0.01, d: 0.06 });
      else tone(c, o, t + i * 0.24, { f: f * 1.2, to: f * 0.75, g: 0.06, a: 0.03, d: 0.15 });
    }
  },
  /** Mine: rocks tumbling down a chute. */
  rocks: (c, o, t) => {
    for (let i = 0; i < 14; i++) burst(c, o, t + i * 0.055 + rand(0, 0.05), { f: rand(300, 1300), q: 2.5, g: rand(0.08, 0.26) * (1 - i / 18), d: rand(0.03, 0.08) });
  },
  /** Lumber mill: the saw bites through a log. */
  saw: (c, o, t) => {
    tone(c, o, t, { f: 420, to: 330, type: 'sawtooth', lp: 2400, g: 0.05, a: 0.12, hold: 0.7, d: 0.35 });
    burst(c, o, t, { f: 3000, to: 2300, q: 3, g: 0.16, a: 0.12, hold: 0.7, d: 0.35 });
  },
  /** Factory: a press, then a part dropping. */
  press: (c, o, t) => {
    burst(c, o, t, { type: 'highpass', f: 3000, g: 0.07, a: 0.05, d: 0.2 });
    tone(c, o, t + 0.25, { f: 100, to: 48, g: 0.4, d: 0.14 });
    clank(c, o, t + 0.26, 520, 0.12, 0.22);
  },
  /** Oil rig / depot: a pump stroke. */
  pump: (c, o, t) => {
    tone(c, o, t, { f: 70, to: 50, g: 0.3, a: 0.05, d: 0.25 });
    burst(c, o, t + 0.3, { f: 700, q: 1.5, g: 0.08, a: 0.06, d: 0.2 });
  },
  /** Refinery: the flare's soft roar swelling up, a hiss of steam after it. */
  refinery: (c, o, t) => {
    burst(c, o, t, { f: 240, q: 0.7, g: 0.3, a: 0.5, d: 1.3 });
    burst(c, o, t + 0.7, { f: 2600, q: 0.9, g: 0.045, a: 0.15, d: 0.7 });
  },
} satisfies Record<string, Play>;

export type SoundName = keyof typeof SOUNDS;

// ---------------------------------------------------------------- loops

/** Something that keeps sounding: steered by `set`, placed left / right by `pan`. */
class Loop {
  protected readonly gain: GainNode;
  private readonly panner: StereoPannerNode;
  protected readonly started: AudioScheduledSourceNode[] = [];
  constructor(protected readonly ctx: Ctx, out: AudioNode) {
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.panner = ctx.createStereoPanner();
    this.gain.connect(this.panner).connect(out);
  }
  protected osc(type: OscillatorType, f: number, to: AudioNode | AudioParam): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.connect(to as AudioNode);
    o.start();
    this.started.push(o);
    return o;
  }
  protected noise(to: AudioNode): void {
    const s = this.ctx.createBufferSource();
    s.buffer = noise(this.ctx);
    s.loop = true;
    s.connect(to);
    s.start(0, Math.random() * 1.9);
    this.started.push(s);
  }
  protected filter(type: BiquadFilterType, f: number, q = 0.7): BiquadFilterNode {
    const n = this.ctx.createBiquadFilter();
    n.type = type;
    n.frequency.value = f;
    n.Q.value = q;
    return n;
  }
  protected amp(g: number, to: AudioNode): GainNode {
    const n = this.ctx.createGain();
    n.gain.value = g;
    n.connect(to);
    return n;
  }
  protected to(p: AudioParam, v: number, tau = 0.12): void {
    p.setTargetAtTime(v, this.ctx.currentTime, tau);
  }
  place(gain: number, pan = 0, tau = 0.12): void {
    this.to(this.gain.gain, gain, tau);
    this.to(this.panner.pan, pan, tau);
  }
  stop(): void {
    const t = this.ctx.currentTime;
    this.gain.gain.setTargetAtTime(0, t, 0.08);
    for (const s of this.started) s.stop(t + 0.5);
    this.started[0].onended = () => this.panner.disconnect();
  }
}

/** Steady filtered noise that slowly swells (wind, water, a city's murmur). */
export class NoiseLoop extends Loop {
  constructor(ctx: Ctx, out: AudioNode, type: BiquadFilterType, f: number, q: number, swell: number, rate: number) {
    super(ctx, out);
    const flt = this.filter(type, f, q);
    const a = this.amp(1 - swell / 2, this.gain);
    flt.connect(a);
    this.noise(flt);
    this.osc('sine', rate, this.lfo(swell / 2, a.gain));
    this.osc('sine', rate * 0.37, this.lfo(f * 0.25, flt.frequency));
  }
  private lfo(depth: number, p: AudioParam): GainNode {
    const n = this.ctx.createGain();
    n.gain.value = depth;
    n.connect(p);
    return n;
  }
}

/** Machinery: a mains hum with some air noise. */
export class HumLoop extends Loop {
  constructor(ctx: Ctx, out: AudioNode) {
    super(ctx, out);
    const lp = this.filter('lowpass', 420);
    lp.connect(this.gain);
    this.osc('sawtooth', 50, this.amp(0.22, lp));
    this.osc('sine', 100.4, this.amp(0.3, lp));
    const bp = this.filter('bandpass', 320, 0.8);
    bp.connect(this.amp(0.5, this.gain));
    this.noise(bp);
  }
}

/** A truck's diesel: revs climb and drop through the gears; tyre noise with the speed. */
export class TruckLoop extends Loop {
  private readonly a: OscillatorNode;
  private readonly b: OscillatorNode;
  private readonly lp: BiquadFilterNode;
  private readonly eng: GainNode;
  private readonly tyres: GainNode;
  constructor(ctx: Ctx, out: AudioNode) {
    super(ctx, out);
    this.eng = this.amp(0.3, this.gain);
    this.lp = this.filter('lowpass', 300);
    this.lp.connect(this.eng);
    this.a = this.osc('sawtooth', 40, this.amp(0.6, this.lp));
    this.b = this.osc('square', 20, this.amp(0.4, this.lp));
    this.tyres = this.amp(0, this.gain);
    const bp = this.filter('bandpass', 850, 0.6);
    bp.connect(this.tyres);
    this.noise(bp);
  }
  /** v: speed (cells/s). */
  drive(v: number): void {
    const s = Math.abs(v), GEAR = 1.1;
    const rpm = s < 0.05 ? 0 : 0.25 + 0.75 * ((s % GEAR) / GEAR);
    const f = 38 + 44 * rpm;
    this.to(this.a.frequency, f, 0.1);
    this.to(this.b.frequency, f / 2, 0.1);
    this.to(this.lp.frequency, 380 + 650 * rpm);
    this.to(this.eng.gain, s < 0.05 ? 0.16 : 0.3 + 0.12 * rpm);
    this.to(this.tyres.gain, 0.05 * Math.min(1.6, s / 3));
  }
}

/** A locomotive: a slow, chugging diesel and the rolling of the wheels. */
export class TrainLoop extends Loop {
  private readonly a: OscillatorNode;
  private readonly b: OscillatorNode;
  private readonly chug: OscillatorNode;
  private readonly eng: GainNode;
  private readonly roll: GainNode;
  private last = 0;
  private load = 0;
  constructor(ctx: Ctx, out: AudioNode) {
    super(ctx, out);
    this.eng = this.amp(0.4, this.gain);
    const beat = this.amp(0.7, this.eng);
    const lp = this.filter('lowpass', 560);
    lp.connect(beat);
    this.a = this.osc('sawtooth', 52, this.amp(0.6, lp));
    this.b = this.osc('sawtooth', 78, this.amp(0.35, lp));
    this.noise(this.amp(0.25, lp));
    const depth = ctx.createGain();
    depth.gain.value = 0.3;
    depth.connect(beat.gain);
    this.chug = this.osc('sine', 6, depth);
    this.roll = this.amp(0, this.gain);
    const bp = this.filter('bandpass', 600, 0.5);
    bp.connect(this.roll);
    this.noise(bp);
  }
  drive(v: number): void {
    // Under load while it pulls away; idling back once up to speed.
    this.load += ((v > this.last + 0.005 ? 1 : v > 0.1 ? 0.35 : 0) - this.load) * 0.25;
    this.last = v;
    const r = this.load;
    this.to(this.a.frequency, 46 + 26 * r, 0.3);
    this.to(this.b.frequency, 69.5 + 39 * r, 0.3);
    this.to(this.chug.frequency, 5 + 7 * r, 0.3);
    this.to(this.eng.gain, 0.24 + 0.26 * r, 0.2);
    this.to(this.roll.gain, 0.13 * Math.min(1, v / 4));
  }
}
