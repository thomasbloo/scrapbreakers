import { SIM } from '../config/tuning';

/** Fixed-step accumulator. Knows nothing about rendering or physics. */
export class FixedLoop {
  private acc = 0;
  private hold = 0;
  paused = false;

  /** Runs due steps and returns the 0..1 blend between the last two states. */
  advance(realSeconds: number, step: () => void): number {
    if (this.paused) return this.alpha;
    let dt = Math.max(0, realSeconds);
    if (this.hold > 0) {
      const used = Math.min(this.hold, dt);
      this.hold -= used;
      dt -= used;
    }
    this.acc += dt;
    // After a stall, drop the backlog instead of fast-forwarding through it.
    this.acc = Math.min(this.acc, SIM.dt * SIM.maxCatchUpSteps);
    while (this.acc >= SIM.dt - 1e-9) {
      this.acc = Math.max(0, this.acc - SIM.dt);
      step();
    }
    return this.alpha;
  }

  get alpha(): number {
    return this.acc / SIM.dt;
  }

  /** Freeze the picture for a few milliseconds on a heavy hit. */
  hitStop(seconds: number): void {
    this.hold = Math.max(this.hold, seconds);
  }

  pause(): void {
    this.paused = true;
    this.acc = 0;
    this.hold = 0;
  }

  resume(): void {
    this.paused = false;
    this.acc = 0;
  }
}
