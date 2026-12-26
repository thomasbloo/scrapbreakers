import { CANNON, FLAIL, FLAME, MAGNET, THIEF } from '../config/tuning';
import { bearingTo, turnSlowly, type Controller, type Target } from './ai';
import { idleAction, idleCommand, type ActionInput, type Command } from './drive';
import type { Duel } from './duel';
import { DEG, headingOf, wrapAngle } from './math';
import { MOUNT_YAW } from './physics';
import { COMMITTED, type Intent, type Robot, type RobotPart } from './robot';
import type { PartId } from '../config/parts';

/** How far away each stolen weapon is worth using, and what the warning and the attack are called. */
export const USE: Partial<Record<PartId, { range: number; warn: Intent; act: Intent; time: number }>> = {
  swing: { range: 3.6, warn: 'swingwarn', act: 'press', time: 0.34 },
  piston: { range: 2.9, warn: 'windup', act: 'shove', time: 0.3 },
  cannon: { range: 10, warn: 'aim', act: 'fire', time: 1.2 },
  flamer: { range: FLAME.range, warn: 'ignite', act: 'burn', time: 1.3 },
  flail: { range: 3.4, warn: 'spinwarn', act: 'whirl', time: FLAIL.duration },
  magnet: { range: MAGNET.range - 0.6, warn: 'pullwarn', act: 'approach', time: MAGNET.duration },
};

/**
 * A rival drives as it always did, and now and then stops to use what it took:
 * a clear warning, then one go with the stolen weapon. Its own attacks wait meanwhile.
 */
export class ThiefAI implements Controller {
  private state: 'own' | 'warn' | 'act' = 'own';
  private t = 0;
  private rest: number;

  constructor(private inner: Controller, private slot: number, private pace: { first: number; rest: number } = THIEF) {
    this.rest = pace.first;
  }

  private stop(self: Robot, rest: number): void {
    this.state = 'own';
    this.rest = rest;
    self.whirl = null;
    const p = self.actions[this.slot]!.part;
    if (p) p.held = false;
  }

  think(duel: Duel, self: Robot, foe: Target, dt: number): Command {
    const part = self.actions[this.slot]?.part;
    const use = part && USE[part.part];
    if (!part?.intact || !use) {
      if (this.state !== 'own') this.stop(self, Infinity);
      return this.inner.think(duel, self, foe, dt);
    }
    if (this.state === 'own') {
      this.rest -= dt;
      const cmd = this.inner.think(duel, self, foe, dt);
      const range = Math.hypot(foe.pos.x - self.pos.x, foe.pos.z - self.pos.z);
      const ready = this.rest <= 0 && part.cooldown <= 0 && part.reload <= 0 && self.stagger <= 0 && !self.boosting && !COMMITTED.has(self.intent);
      if (!ready || range > use.range || Math.abs(this.off(self, part, foe)) > THIEF.aimDeg * DEG || !duel.clear(self.pos, foe.pos) || !duel.mayAttack(self)) return cmd;
      this.state = 'warn';
      this.t = 0;
      self.chargeLine = null;
    }
    this.t += dt;
    const cmd = idleCommand();
    const act: ActionInput = idleAction();
    turnSlowly(self, this.off(self, part, foe), cmd, this.state === 'warn' ? THIEF.turnDeg : THIEF.turnDeg / 3, 0.2);
    if (part.part === 'cannon') act.aim = this.state === 'act' ? part.turret : headingOf(foe.pos.x - self.pos.x, foe.pos.z - self.pos.z);
    if (this.state === 'warn') {
      self.intent = use.warn;
      if (part.part === 'flail') self.whirl = { on: false, radius: FLAIL.radius, damage: 0 };
      if (part.part === 'magnet') self.whirl = { on: false, radius: MAGNET.range, damage: 0 };
      // A solid hit knocks it out of the wind-up.
      if (self.stagger > 0) this.stop(self, this.pace.rest / 2);
      else if (this.t >= THIEF.warn) {
        this.state = 'act';
        this.t = 0;
        self.whirl = null;
        act.attack = part.part !== 'cannon';
      }
    } else {
      self.intent = use.act;
      act.hold = part.part === 'flamer';
      act.fire = part.part === 'cannon' && part.ammo > CANNON.magazine - THIEF.shots;
      if (this.t >= use.time) {
        this.stop(self, this.pace.rest);
        if (part.part === 'cannon') part.reload = CANNON.reload;
      }
    }
    return this.slot === 0 ? Object.assign(cmd, act) : { ...cmd, second: act };
  }

  /** How far the weapon points away from the target. A gun and anything all round points itself. */
  private off(self: Robot, part: RobotPart, foe: Target): number {
    const yaw = part.part === 'swing' || part.part === 'flamer' ? MOUNT_YAW[part.mount] : 0;
    if (part.part === 'flail' || part.part === 'magnet' || (part.part === 'cannon' && part.mount === 'roof')) return 0;
    const side = part.part === 'cannon' ? MOUNT_YAW[part.mount] : yaw;
    return wrapAngle(bearingTo(self, foe.pos) - side);
  }
}
