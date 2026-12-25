import { beforeAll, describe, expect, it } from 'vitest';
import { FixedLoop } from '../src/app/loop';
import { SIM } from '../src/config/tuning';
import { idleCommand } from '../src/sim/drive';
import { Duel } from '../src/sim/duel';
import { initPhysics } from '../src/sim/physics';

beforeAll(initPhysics);

const simulate = (fps: number, seconds: number) => {
  const loop = new FixedLoop();
  const duel = new Duel('gladiator', { seed: 2, countdown: 0 });
  let first = true;
  let slashes = 0;
  for (let i = 0; i < Math.round(fps * seconds); i++) {
    loop.advance(1 / fps, () => {
      duel.step({ ...idleCommand(), boost: first, attack: true });
      first = false;
      slashes += duel.drainEvents().filter((e) => e.type === 'slash').length;
    });
  }
  return { cooldown: duel.player.boostCooldown, slashes, time: duel.time };
};

describe('fixed loop', () => {
  it('cooldowns do not depend on frame rate', () => {
    const base = simulate(60, 1.5);
    for (const fps of [24, 30, 90, 120, 144]) {
      const r = simulate(fps, 1.5);
      expect(Math.abs(r.time - base.time)).toBeLessThanOrEqual(SIM.dt * 1.01);
      expect(Math.abs(r.cooldown - base.cooldown)).toBeLessThanOrEqual(SIM.dt * 1.01);
      expect(r.slashes).toBe(2);
    }
  });

  it('pause freezes the fight and resume does not jump', () => {
    const loop = new FixedLoop();
    const duel = new Duel('gunner', { seed: 2, countdown: 0 });
    const step = () => duel.step({ ...idleCommand(), move: { x: 1, z: 0 } });
    for (let i = 0; i < 30; i++) loop.advance(1 / 60, step);
    const before = { t: duel.time, x: duel.player.pos.x, foe: duel.foe.pos.x };
    loop.pause();
    for (let i = 0; i < 100; i++) loop.advance(0.5, step);
    expect({ t: duel.time, x: duel.player.pos.x, foe: duel.foe.pos.x }).toEqual(before);
    loop.resume();
    loop.advance(1 / 60, step);
    expect(duel.time - before.t).toBeLessThanOrEqual(SIM.dt * 1.01);
  });

  it('bounds catch-up after a stall', () => {
    const loop = new FixedLoop();
    let steps = 0;
    loop.advance(30, () => steps++);
    expect(steps).toBe(SIM.maxCatchUpSteps);
  });
});
