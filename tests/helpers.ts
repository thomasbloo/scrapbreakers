import { SIM, type PlayerRigId } from '../src/config/tuning';
import type { Controller } from '../src/sim/ai';
import { idleCommand, type Command } from '../src/sim/drive';
import { Duel, type DuelOptions, type HitInfo, type SimEvent } from '../src/sim/duel';

/** An enemy that does nothing unless told to. */
export class Puppet implements Controller {
  command: Partial<Command> = {};
  think(): Command {
    return { ...idleCommand(), ...this.command };
  }
}

export function setup(rig: PlayerRigId, foeAt: [x: number, z: number, heading: number] = [7, 0, -Math.PI / 2],
  options: DuelOptions = {}) {
  const puppet = new Puppet();
  const duel = new Duel(rig, { countdown: 0, enemy: puppet, ...options });
  place(duel, 1, ...foeAt);
  return { duel, puppet };
}

export function place(duel: Duel, index: number, x: number, z: number, heading: number): void {
  const r = duel.robots[index]!;
  r.hull.place(x, z, heading);
  r.readBody();
}

/** Give a robot a velocity as if it had already been travelling. */
export function shove(duel: Duel, index: number, vx: number, vz: number): void {
  const r = duel.robots[index]!;
  r.hull.setVelocity(vx, vz, 0);
  r.readBody();
}

export function run(duel: Duel, seconds: number, cmd: Partial<Command> | ((step: number) => Partial<Command>) = {}): SimEvent[] {
  const events: SimEvent[] = [];
  const steps = Math.round(seconds / SIM.dt);
  for (let i = 0; i < steps; i++) {
    duel.step({ ...idleCommand(), ...(typeof cmd === 'function' ? cmd(i) : cmd) });
    events.push(...duel.drainEvents());
  }
  return events;
}

export const hits = (events: SimEvent[], filter: Partial<HitInfo> = {}): HitInfo[] =>
  events.flatMap((e) => (e.type === 'hit' ? [e.hit] : []))
    .filter((h) => Object.entries(filter).every(([k, v]) => h[k as keyof HitInfo] === v));
