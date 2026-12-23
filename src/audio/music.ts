/**
 * music — calm background music, composed on the fly (no sound files).
 *
 * Endless short pieces with a breath of silence between them. Each picks its
 * own key, tempo, chord progressions, lead instrument and two little motifs,
 * laid out as intro – A – B – A – outro: a warm pad and soft bass, broken
 * chords on an electric piano, a sparse pentatonic melody and (in some
 * pieces) a very light beat. `pump(until)` writes the bars ahead of time;
 * works in any BaseAudioContext, so it can be rendered offline too.
 */

import { burst, tone } from './synth';

type Lead = 'keys' | 'kalimba' | 'bells';
/** Root (semitones above the key) and the notes over it: the bass has the root. */
interface Chord {
  root: number;
  notes: number[];
}
const MAJ = [4, 7, 11, 14], MIN = [3, 5, 7, 10], SUS = [5, 7, 10, 14];
const I: Chord = { root: 0, notes: MAJ }, ii: Chord = { root: 2, notes: MIN }, iii: Chord = { root: 4, notes: MIN };
const IV: Chord = { root: 5, notes: MAJ }, V: Chord = { root: 7, notes: SUS }, vi: Chord = { root: 9, notes: MIN };
const PROGRESSIONS: Chord[][] = [
  [I, vi, IV, V],
  [IV, I, ii, vi],
  [ii, V, I, vi],
  [I, iii, IV, V],
  [IV, iii, ii, I],
  [vi, IV, I, V],
  [IV, V, iii, vi],
];
/** Melody rhythms over two bars: [beat, length]. */
const RHYTHMS: Array<Array<[number, number]>> = [
  [[0, 1.5], [1.5, 0.5], [2, 2], [5, 1], [6, 2]],
  [[0.5, 0.5], [1, 1], [2, 1.5], [3.5, 2.5]],
  [[0, 1], [1, 1], [2.5, 1.5], [4, 1], [5.5, 2]],
  [[1, 0.5], [1.5, 0.5], [2, 2], [4.5, 0.5], [5, 3]],
  [[0, 3], [3, 0.5], [3.5, 0.5], [4, 3]],
];
/** Broken-chord patterns: which chord note on each eighth (−1: rest). */
const ARPS = [
  [0, 2, 1, 3, 2, 1, 3, -1],
  [0, -1, 1, 2, -1, 3, 2, -1],
  [0, 1, 2, 3, -1, 2, 1, -1],
  [-1, 0, 2, -1, 3, -1, 1, 2],
];
/** Major pentatonic: fits every chord above. */
const SCALE = [0, 2, 4, 7, 9];

interface Motif {
  rhythm: Array<[number, number]>;
  /** Steps of the scale, one per note. */
  steps: number[];
}
interface Bar {
  chord: Chord;
  motif: Motif | null;
  /** Which bar of the two-bar motif. */
  half: 0 | 1;
  arp: boolean;
  beat: boolean;
  last: boolean;
}
interface Piece {
  key: number;
  /** Seconds per beat. */
  beat: number;
  lead: Lead;
  arp: number[];
  bars: Bar[];
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
/** The octave of a pitch that lies in [low, low + 12). */
const fold = (midi: number, low: number) => low + ((((midi - low) % 12) + 12) % 12);

export class Music {
  private readonly dry: GainNode;
  private readonly echo: GainNode;
  private readonly hall: GainNode;
  private piece: Piece;
  private bar = 0;
  /** When the next bar starts. */
  private next: number;

  constructor(
    private readonly ctx: BaseAudioContext,
    out: AudioNode,
    private readonly random: () => number = Math.random,
  ) {
    const gain = (g: number, to: AudioNode) => {
      const n = ctx.createGain();
      n.gain.value = g;
      n.connect(to);
      return n;
    };
    // Everything a little muffled, like an old radio in a warm room.
    const warm = ctx.createBiquadFilter();
    warm.type = 'lowpass';
    warm.frequency.value = 4200;
    warm.Q.value = 0.3;
    warm.connect(out);
    this.dry = gain(1, warm);
    const conv = ctx.createConvolver();
    conv.buffer = this.room(2.4);
    conv.connect(gain(0.5, warm));
    this.hall = gain(1, conv);
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.56;
    const damp = ctx.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 1700;
    delay.connect(damp);
    damp.connect(gain(0.34, delay));
    damp.connect(gain(0.6, this.dry));
    this.echo = gain(1, delay);
    this.piece = this.compose();
    this.next = ctx.currentTime + 1.5;
  }

  /** Write every bar that starts before `until` (context time). */
  pump(until: number): void {
    // Fallen behind (it was turned off): go on from now.
    if (this.next < this.ctx.currentTime) this.next = this.ctx.currentTime + 0.3;
    while (this.next < until) {
      this.play(this.piece, this.piece.bars[this.bar], this.next);
      this.next += this.piece.beat * 4;
      if (++this.bar === this.piece.bars.length) {
        this.piece = this.compose();
        this.bar = 0;
        this.next += 6 + this.random() * 10;
      }
    }
  }

  private pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.random() * list.length)];
  }

  /** A room's reverb tail: fading noise. */
  private room(seconds: number): AudioBuffer {
    const n = Math.floor(this.ctx.sampleRate * seconds);
    const b = this.ctx.createBuffer(2, n, this.ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
    }
    return b;
  }

  private motif(): Motif {
    const rhythm = this.pick(RHYTHMS);
    // A gentle walk along the scale, staying within a singable range.
    let s = 2 + Math.floor(this.random() * 4);
    const steps = rhythm.map(() => {
      const at = s;
      s = Math.min(8, Math.max(0, s + this.pick([-2, -1, -1, 1, 1, 2])));
      return at;
    });
    return { rhythm, steps };
  }

  private compose(): Piece {
    const a = this.pick(PROGRESSIONS);
    const b = this.pick(PROGRESSIONS.filter((p) => p !== a));
    const ma = this.motif(), mb = this.motif();
    // The answer: the same rhythm, ending elsewhere.
    const answer: Motif = { rhythm: ma.rhythm, steps: ma.steps.map((s, i) => (i < ma.steps.length - 2 ? s : Math.max(0, s - 1))) };
    const beat = this.random() < 0.6;
    const bars: Bar[] = [];
    const part = (prog: Chord[], motifs: Array<Motif | null>, arp: boolean, drums: boolean) =>
      motifs.forEach((motif, i) => {
        for (const half of [0, 1] as const) bars.push({ chord: prog[(i * 2 + half) % 4], motif, half, arp, beat: drums && beat, last: false });
      });
    part(a, [null, null], true, false);
    part(a, [ma, answer, ma, null], true, true);
    part(b, [mb, null, mb, answer], this.random() < 0.6, true);
    part(a, [ma, answer, null, null], true, false);
    bars.push({ chord: I, motif: null, half: 0, arp: false, beat: false, last: true });
    return {
      key: 57 + Math.floor(this.random() * 8),
      beat: 60 / (66 + this.random() * 14),
      lead: this.pick(['keys', 'kalimba', 'bells'] as const),
      arp: this.pick(ARPS),
      bars,
    };
  }

  private play(p: Piece, bar: Bar, t: number): void {
    const B = p.beat, len = 4 * B;
    const root = p.key + bar.chord.root;
    const chord = bar.chord.notes.map((n) => fold(root + n, 53)).sort((x, y) => x - y);
    /** Beat → time: off-beats a touch late, nothing quite on the grid. */
    const at = (b: number) => t + b * B + (b % 1 === 0.5 ? 0.05 * B : 0) + this.random() * 0.012;

    for (const n of chord) this.pad(n, t, bar.last ? len * 1.3 : len);
    const low = fold(root, 36);
    this.bass(low, at(0), 1.9 * B);
    if (!bar.last && this.random() < 0.7) this.bass(low, at(2.5), 1.2 * B);

    if (bar.last) chord.forEach((n, i) => this.keys(n + 12, t + i * 0.09, 0.05, 3));
    else if (bar.arp)
      p.arp.forEach((k, i) => {
        if (k >= 0 && this.random() < 0.9) this.keys(chord[k] + 12, at(i / 2), 0.026 + this.random() * 0.012, 1.4);
      });
    else chord.forEach((n) => this.keys(n, at(0), 0.035, 2.4));

    if (bar.motif)
      bar.motif.rhythm.forEach(([b, d], i) => {
        const inBar = b - bar.half * 4;
        if (inBar < 0 || inBar >= 4) return;
        let step = bar.motif!.steps[i];
        // On the beat and held: lean on a note of the chord.
        if (d >= 1) step = this.nearest(step, bar.chord);
        this.lead(p.lead, this.pitch(p.key, step), at(inBar), d * B);
      });

    if (bar.beat) {
      for (const b of [0, 2.5]) tone(this.ctx, this.dry, at(b), { f: 95, to: 46, g: 0.12, d: 0.2 });
      for (const b of [1, 3]) burst(this.ctx, this.dry, at(b), { f: 1500, q: 0.8, g: 0.035, a: 0.006, d: 0.09 });
      for (let i = 0; i < 8; i++) burst(this.ctx, this.dry, at(i / 2), { type: 'highpass', f: 3000, g: i % 2 ? 0.014 : 0.008, a: 0.012, d: 0.05 });
    }
  }

  /** Scale step → pitch, from the key note in the octave above middle C. */
  private pitch(key: number, step: number): number {
    return fold(key, 60) + SCALE[step % 5] + 12 * Math.floor(step / 5);
  }

  /** The closest scale step that is a note of the chord. */
  private nearest(step: number, c: Chord): number {
    const inside = (s: number) => s >= 0 && [0, ...c.notes].some((n) => (c.root + n) % 12 === SCALE[s % 5]);
    for (const d of [0, -1, 1, -2, 2]) if (inside(step + d)) return step + d;
    return step;
  }

  // ---------------------------------------------------------------- instruments

  private lead(kind: Lead, midi: number, t: number, d: number): void {
    if (kind === 'keys') this.keys(midi, t, 0.085, Math.max(1.2, d * 1.4));
    else {
      const bells = kind === 'bells';
      for (const to of [this.dry, this.echo, this.hall]) {
        const g = to === this.dry ? 0.085 : 0.035, f = hz(midi + (bells ? 12 : 0));
        tone(this.ctx, to, t, { f, g: bells ? g * 0.6 : g, d: bells ? 1.8 : 1.1 });
        tone(this.ctx, to, t, { f: f * (bells ? 2.76 : 3.01), g: g * 0.16, d: bells ? 0.5 : 0.12 });
      }
    }
  }

  /** An electric piano: a sine bent by another one that dies away quickly. */
  private keys(midi: number, t: number, g: number, d: number): void {
    const f = hz(midi), end = t + d + 0.05;
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(g, t + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + d);
    amp.connect(this.dry);
    amp.connect(this.hall);
    const car = this.ctx.createOscillator(), mod = this.ctx.createOscillator(), depth = this.ctx.createGain();
    car.frequency.value = f;
    mod.frequency.value = f * 2;
    depth.gain.setValueAtTime(f * 1.1, t);
    depth.gain.exponentialRampToValueAtTime(f * 0.08, t + 0.35);
    mod.connect(depth).connect(car.frequency);
    car.connect(amp);
    for (const o of [car, mod]) {
      o.start(t);
      o.stop(end);
    }
  }

  /** A soft, slowly opening chord note; overlaps into the next bar. */
  private pad(midi: number, t: number, d: number): void {
    const end = t + d + 1.2;
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(0.02, t + 1.1);
    amp.gain.setValueAtTime(0.02, t + d - 0.1);
    amp.gain.linearRampToValueAtTime(0, end);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, t);
    lp.frequency.linearRampToValueAtTime(900, t + d * 0.6);
    lp.frequency.linearRampToValueAtTime(420, end);
    lp.connect(amp);
    amp.connect(this.dry);
    amp.connect(this.hall);
    for (const cents of [-6, 5]) {
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz(midi);
      o.detune.value = cents;
      o.connect(lp);
      o.start(t);
      o.stop(end);
    }
  }

  private bass(midi: number, t: number, d: number): void {
    tone(this.ctx, this.dry, t, { f: hz(midi), g: 0.1, a: 0.02, d });
    tone(this.ctx, this.dry, t, { f: hz(midi + 12), type: 'triangle', lp: 500, g: 0.035, a: 0.02, d: d * 0.7 });
  }
}
