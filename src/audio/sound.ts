import type { Report } from './cues';
import { EngineSound, type Running } from './engine';
import { SOUNDS, Synth, type SoundId } from './synth';

/** The same sound again within this many seconds is dropped, or a crowd turns to mush. */
const APART = 0.045;
const PER_FRAME = 7;

/** Plays cues and shakes the phone. Stays silent, never broken, where a browser lacks either. */
export class Sound {
  on = true;
  shake = true;
  private synth: Synth | null = null;
  private context: AudioContext | null = null;
  private motor: EngineSound | null = null;
  private last = new Map<SoundId, number>();

  constructor() {
    // Browsers only allow sound after a tap, and may stop it again in the background.
    for (const type of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(type, this.wake, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.context?.suspend().catch(() => {});
      else this.wake();
    });
  }

  static get canShake(): boolean { return typeof navigator.vibrate === 'function'; }
  get state(): string { return this.context?.state ?? 'none'; }

  private wake = (): void => {
    if (!this.on || document.hidden) return;
    try {
      if (!this.context) {
        this.context = new AudioContext({ latencyHint: 'interactive' });
        this.synth = new Synth(this.context);
        this.motor = new EngineSound(this.context, this.synth.out, this.synth.hissing);
      }
      if (this.context.state !== 'running') void this.context.resume().catch(() => {});
    } catch {
      this.synth = null;
      this.motor = null;
    }
  };

  play(id: SoundId, size = 0.5, pan = 0): void {
    const { synth, context } = this;
    if (!this.on || !synth || context?.state !== 'running') return;
    const now = context.currentTime;
    if (now - (this.last.get(id) ?? -1) < APART) return;
    this.last.set(id, now);
    SOUNDS[id](synth, { size, pan });
  }

  /** The player's own machine, every frame. Null when nothing is running. */
  engine(r: Running | null): void {
    if (this.context?.state === 'running') this.motor?.set(this.on ? r : null);
  }

  report(r: Report): void {
    for (const s of r.sounds.slice(0, PER_FRAME)) this.play(s.sound, s.size, s.pan);
    if (this.shake && r.buzz.length && Sound.canShake) navigator.vibrate(r.buzz);
  }

  hush(): void {
    if (Sound.canShake) navigator.vibrate(0);
  }
}
