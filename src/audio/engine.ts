import { DRIVE } from '../config/tuning';
import { clamp, forward } from '../sim/math';
import type { Robot } from '../sim/robot';

/** What the driver hears of their own machine, each from 0 to 1. */
export interface Running { rev: number; load: number; squeal: number; scrape: number; /** Heavier machines sit lower. */ pitch: number }

/** No audio here, so it can be tested anywhere. */
export function listen(r: Robot): Running | null {
  if (r.dead || r.out) return null;
  const f = forward(r.heading);
  const along = Math.abs(r.vel.x * f.x + r.vel.z * f.z);
  const side = Math.abs(r.vel.x * f.z - r.vel.z * f.x);
  const top = r.rig.maxSpeed;
  return {
    rev: clamp(along / top, 0, 1) * 0.8 + (r.boosting ? 0.2 : 0),
    load: r.boosting ? 1 : r.stun > 0 ? 0 : clamp(0.25 + along / top * 0.45, 0, 1),
    squeal: r.slip ? 0 : clamp((side - DRIVE.driftAt * 0.75) / 3.5, 0, 1),
    scrape: r.scrape ? clamp(r.scrape.speed / 10, 0.3, 1) : 0,
    pitch: Math.sqrt(10 / r.rig.mass),
  };
}

/** One running engine, one set of tyres and one grinding wall, built once and then only turned up and down. */
export class EngineSound {
  private oscillators: { osc: OscillatorNode; ratio: number }[];
  private filter: BiquadFilterNode;
  private motor: GainNode;
  private tyres: GainNode;
  private whine: BiquadFilterNode;
  private wall: GainNode;

  constructor(private ctx: BaseAudioContext, out: AudioNode, noise: AudioBuffer) {
    const gain = (to: AudioNode, value = 0) => {
      const g = ctx.createGain();
      g.gain.value = value;
      g.connect(to);
      return g;
    };
    this.motor = gain(out);
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.Q.value = 1.5;
    this.filter.connect(this.motor);
    // Phone speakers drop the lowest note, so the ones above it carry the engine.
    this.oscillators = ([['sawtooth', 1, 0.5], ['sawtooth', 1.507, 0.32], ['square', 2.01, 0.2]] as const).map(([type, ratio, loud]) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.connect(gain(this.filter, loud));
      osc.start();
      return { osc, ratio };
    });
    const hiss = (type: BiquadFilterType, freq: number, q: number, to: GainNode) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      src.connect(f).connect(to);
      src.start();
      return f;
    };
    this.tyres = gain(out);
    this.whine = hiss('bandpass', 1250, 9, this.tyres);
    this.wall = gain(out);
    hiss('bandpass', 3100, 2, this.wall);
  }

  /** Null lets everything die away. */
  set(r: Running | null): void {
    const t = this.ctx.currentTime;
    const to = (p: AudioParam, v: number, ease = 0.05) => p.setTargetAtTime(v, t, ease);
    to(this.motor.gain, r ? 0.02 + 0.026 * r.load : 0, 0.08);
    to(this.tyres.gain, r ? r.squeal * 0.36 : 0, 0.03);
    to(this.wall.gain, r ? r.scrape * 0.12 : 0, 0.03);
    if (!r) return;
    const note = (46 + 92 * r.rev) * r.pitch;
    for (const { osc, ratio } of this.oscillators) to(osc.frequency, note * ratio);
    to(this.filter.frequency, 320 + 1500 * r.rev * (0.4 + 0.6 * r.load));
    to(this.whine.frequency, 1050 + 420 * r.squeal);
  }
}
