// Every sound in the game, made on the spot from oscillators and noise. No files.

/** Where and how loud. `size` runs from 0 for a tap to 1 for the biggest hit there is. */
export interface Cue { size: number; pan: number }

type Recipe = (s: Synth, c: Cue) => void;

interface Shape { at?: number; dur: number; gain: number; pan: number; attack?: number }
interface Tone extends Shape { type?: OscillatorType; from: number; to?: number }
interface Hiss extends Shape { filter?: BiquadFilterType; from: number; to?: number; q?: number }

export class Synth {
  readonly out: AudioNode;
  readonly hissing: AudioBuffer;

  constructor(readonly ctx: BaseAudioContext, volume = 1.9) {
    const squash = ctx.createDynamicsCompressor();
    squash.threshold.value = -16;
    squash.ratio.value = 8;
    squash.attack.value = 0.002;
    squash.release.value = 0.16;
    const master = ctx.createGain();
    master.gain.value = volume;
    // Rounds off whatever still gets through, so a pile-up is loud and never crackles.
    const round = ctx.createWaveShaper();
    round.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 1.2) * 0.95);
    master.connect(squash).connect(round).connect(ctx.destination);
    this.out = master;
    this.hissing = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.hissing.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  /** Fade in, die away, and end up on the right side. */
  private envelope(o: Shape): { start: number; end: number; gain: GainNode } {
    const start = this.ctx.currentTime + (o.at ?? 0);
    const end = start + o.dur;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, o.gain), start + (o.attack ?? 0.003));
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = Math.max(-0.8, Math.min(0.8, o.pan));
    gain.connect(pan).connect(this.out);
    return { start, end, gain };
  }

  tone(o: Tone): void {
    const { start, end, gain } = this.envelope(o);
    const osc = this.ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.from, start);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, end);
    osc.connect(gain);
    osc.start(start);
    osc.stop(end + 0.02);
  }

  hiss(o: Hiss): void {
    const { start, end, gain } = this.envelope(o);
    const src = this.ctx.createBufferSource();
    src.buffer = this.hissing;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = o.filter ?? 'bandpass';
    filter.Q.value = o.q ?? 1;
    filter.frequency.setValueAtTime(o.from, start);
    if (o.to) filter.frequency.exponentialRampToValueAtTime(o.to, end);
    src.connect(filter).connect(gain);
    src.start(start, Math.random() * 0.9);
    src.stop(end + 0.02);
  }

  /** Struck metal: partials that share no common pitch. */
  metal(base: number, dur: number, gain: number, pan: number, at = 0): void {
    for (const [ratio, loud, long] of [[1, 1, 1], [2.32, 0.6, 0.7], [4.25, 0.35, 0.45], [6.63, 0.2, 0.3]] as const) {
      this.tone({ type: 'triangle', from: base * ratio, to: base * ratio * 0.985, dur: dur * long, gain: gain * loud, pan, at });
    }
  }
}

const wobble = (x: number, by = 0.08): number => x * (1 - by + Math.random() * by * 2);

export const SOUNDS = {
  click: (s, c) => s.tone({ type: 'triangle', from: 620, to: 420, dur: 0.05, gain: 0.26, pan: c.pan }),
  tick: (s, c) => s.tone({ type: 'square', from: 440, dur: 0.12, gain: 0.31, pan: c.pan }),
  go: (s, c) => {
    s.tone({ type: 'square', from: 880, dur: 0.34, gain: 0.26, pan: c.pan });
    s.tone({ type: 'sawtooth', from: 110, to: 220, dur: 0.34, gain: 0.32, pan: c.pan });
  },

  clang: (s, c) => {
    s.metal(wobble(330 - 130 * c.size), 0.18 + 0.4 * c.size, 0.16 + 0.22 * c.size, c.pan);
    s.hiss({ filter: 'highpass', from: 2400, dur: 0.07, gain: 0.3 * (0.4 + c.size), pan: c.pan });
    s.tone({ from: 150, to: 48, dur: 0.16 + 0.1 * c.size, gain: 0.3 + 0.4 * c.size, pan: c.pan });
  },
  thump: (s, c) => {
    s.tone({ from: 130, to: 42, dur: 0.2, gain: 0.35 + 0.45 * c.size, pan: c.pan });
    s.hiss({ filter: 'lowpass', from: 900, to: 200, dur: 0.14, gain: 0.35, pan: c.pan });
    // Phone speakers drop the bass, so the body of the knock sits higher up.
    s.tone({ type: 'triangle', from: 260, to: 120, dur: 0.12, gain: 0.2 + 0.2 * c.size, pan: c.pan });
    s.metal(wobble(190), 0.16, 0.08, c.pan);
  },
  ping: (s, c) => {
    s.metal(wobble(720), 0.14, 0.16, c.pan);
    s.hiss({ filter: 'highpass', from: 3600, dur: 0.04, gain: 0.27, pan: c.pan });
  },
  grind: (s, c) => {
    s.tone({ type: 'sawtooth', from: wobble(310), to: 250, dur: 0.17, gain: 0.14, pan: c.pan, attack: 0.02 });
    s.hiss({ from: wobble(3000), q: 3, dur: 0.17, gain: 0.45, pan: c.pan, attack: 0.02 });
  },
  shielded: (s, c) => s.metal(wobble(520), 0.3, 0.2, c.pan),

  slash: (s, c) => s.hiss({ from: 500, to: 2600, q: 1.4, dur: 0.26, gain: 0.48, pan: c.pan, attack: 0.09 }),
  shot: (s, c) => {
    s.tone({ type: 'square', from: 240, to: 60, dur: 0.09, gain: 0.2 + 0.12 * c.size, pan: c.pan });
    s.hiss({ filter: 'lowpass', from: 5200, to: 700, dur: 0.1, gain: 0.42 + 0.2 * c.size, pan: c.pan });
  },
  reload: (s, c) => {
    s.metal(900, 0.05, 0.08, c.pan);
    s.metal(620, 0.07, 0.1, c.pan, 0.13);
  },
  boost: (s, c) => {
    s.hiss({ filter: 'lowpass', from: 420, to: 2600, dur: 0.34, gain: 0.65, pan: c.pan, attack: 0.02 });
    s.tone({ type: 'sawtooth', from: 70, to: 150, dur: 0.3, gain: 0.26, pan: c.pan });
  },
  shove: (s, c) => {
    s.hiss({ filter: 'highpass', from: 1300, dur: 0.12, gain: 0.3, pan: c.pan });
    s.tone({ from: 190, to: 50, dur: 0.2, gain: 0.5, pan: c.pan });
  },
  pull: (s, c) => {
    s.tone({ type: 'sawtooth', from: 60, to: 130, dur: 0.6, gain: 0.16, pan: c.pan, attack: 0.1 });
    s.tone({ from: 240, to: 480, dur: 0.6, gain: 0.12, pan: c.pan, attack: 0.1 });
  },
  drop: (s, c) => {
    s.metal(420, 0.08, 0.1, c.pan);
    s.tone({ type: 'square', from: 1250, dur: 0.05, gain: 0.08, pan: c.pan, at: 0.5 });
  },
  fuse: (s, c) => {
    for (const at of [0, 0.16, 0.32]) s.tone({ type: 'square', from: 1100, dur: 0.07, gain: 0.15, pan: c.pan, at });
  },
  blast: (s, c) => {
    s.hiss({ filter: 'lowpass', from: 2600, to: 110, dur: 0.65, gain: 0.85, pan: c.pan });
    s.tone({ from: 120, to: 30, dur: 0.5, gain: 0.8, pan: c.pan });
  },
  arc: (s, c) => {
    for (const at of [0, 0.04, 0.09]) s.hiss({ filter: 'highpass', from: wobble(4200, 0.3), dur: 0.05, gain: 0.26, pan: c.pan, at });
    s.tone({ type: 'sawtooth', from: 1700, to: 240, dur: 0.14, gain: 0.08, pan: c.pan });
  },
  slam: (s, c) => {
    s.tone({ from: 90, to: 32, dur: 0.4, gain: 0.7, pan: c.pan });
    s.metal(110, 0.5, 0.16, c.pan);
    s.hiss({ filter: 'lowpass', from: 1500, to: 160, dur: 0.3, gain: 0.45, pan: c.pan });
  },
  burn: (s, c) => s.hiss({ from: wobble(900, 0.2), to: 420, q: 0.7, dur: 0.24, gain: 0.42, pan: c.pan, attack: 0.04 }),

  whirr: (s, c) => {
    s.hiss({ from: 380, to: 900, q: 2, dur: 0.3, gain: 0.5, pan: c.pan, attack: 0.12 });
    s.metal(wobble(240), 0.12, 0.1, c.pan, 0.1);
  },
  mend: (s, c) => {
    s.tone({ type: 'triangle', from: 540, to: 720, dur: 0.16, gain: 0.14, pan: c.pan, attack: 0.03 });
    s.hiss({ filter: 'highpass', from: 5200, dur: 0.12, gain: 0.12, pan: c.pan });
  },

  /** A part gives way. Bright and falling, so it never sounds like a plain hit. */
  snap: (s, c) => {
    s.metal(540, 0.5, 0.2, c.pan);
    s.metal(410, 0.45, 0.16, c.pan, 0.09);
    s.metal(290, 0.4, 0.14, c.pan, 0.2);
    s.hiss({ filter: 'highpass', from: 1800, dur: 0.16, gain: 0.4, pan: c.pan });
  },
  mod: (s, c) => {
    s.tone({ type: 'triangle', from: 660, dur: 0.12, gain: 0.16, pan: c.pan });
    s.tone({ type: 'triangle', from: 990, dur: 0.2, gain: 0.16, pan: c.pan, at: 0.07 });
  },
  denied: (s, c) => s.tone({ type: 'square', from: 150, to: 120, dur: 0.09, gain: 0.22, pan: c.pan }),

  /** Something is coming: rising while it can still change its mind. */
  warn: (s, c) => s.tone({ type: 'triangle', from: 380, to: 620, dur: 0.24, gain: 0.34, pan: c.pan, attack: 0.03 }),
  /** Committed: two sharp notes that mean move now. */
  danger: (s, c) => {
    s.tone({ type: 'square', from: 780, dur: 0.07, gain: 0.29, pan: c.pan });
    s.tone({ type: 'square', from: 1040, dur: 0.1, gain: 0.29, pan: c.pan, at: 0.085 });
  },
  overtime: (s, c) => {
    for (const at of [0, 0.36, 0.72]) s.tone({ type: 'sawtooth', from: 340, to: 500, dur: 0.3, gain: 0.14, pan: c.pan, at, attack: 0.04 });
  },
  wreck: (s, c) => {
    s.hiss({ filter: 'lowpass', from: 3200, to: 90, dur: 1, gain: 0.9, pan: c.pan });
    s.tone({ from: 110, to: 26, dur: 0.8, gain: 0.8, pan: c.pan });
    [360, 250, 470, 210].forEach((f, i) => s.metal(wobble(f), 0.35, 0.12, c.pan, 0.12 + i * 0.11));
  },
  win: (s, c) => {
    [392, 523, 659, 784].forEach((f, i) => s.tone({ type: 'triangle', from: f, dur: i === 3 ? 0.55 : 0.16, gain: 0.2, pan: c.pan, at: i * 0.12 }));
  },
  lose: (s, c) => {
    [330, 277, 208].forEach((f, i) => s.tone({ type: 'triangle', from: f, to: f * 0.96, dur: i === 2 ? 0.7 : 0.24, gain: 0.2, pan: c.pan, at: i * 0.2 }));
  },
  take: (s, c) => {
    s.metal(480, 0.16, 0.12, c.pan);
    s.metal(720, 0.24, 0.12, c.pan, 0.1);
  },
} satisfies Record<string, Recipe>;

export type SoundId = keyof typeof SOUNDS;
