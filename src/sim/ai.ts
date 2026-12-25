import { RAMMER_AI as AI, SIDEWINDER_AI as SW } from '../config/tuning';
import { idleCommand, type Command } from './drive';
import type { Duel } from './duel';
import { DEG, clamp, forward, headingOf, wrapAngle, type Vec2 } from './math';
import type { Robot } from './robot';
import { clampInside, insideMargin } from './rules';

export interface Controller {
  think(duel: Duel, self: Robot, foe: Robot, dt: number): Command;
}

type State = 'lineup' | 'telegraph' | 'charge' | 'recover' | 'reposition';

const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * Line up, warn, commit, recover. It only ever issues the same commands a
 * player could, and never corrects its aim once the chevrons turn red.
 */
export class RammerAI implements Controller {
  private state: State = 'lineup';
  private t = 0;
  private goal: Vec2 = { x: 0, z: 0 };
  private telegraphStart = 0;
  private chargeStart = 0;
  private anchor: Vec2 | null = null;
  private anchorAge = 0;
  /** Set after a failed attempt to make room: the next charge comes at any range. */
  private cornered = false;

  private enter(state: State): void {
    this.state = state;
    this.t = 0;
    this.anchor = null;
    this.anchorAge = 0;
  }

  think(duel: Duel, self: Robot, foe: Robot, dt: number): Command {
    this.t += dt;
    const cmd = idleCommand();
    const range = dist(self.pos, foe.pos);
    const zone = duel.zone;

    switch (this.state) {
      case 'lineup': {
        // Ring starting to bite: getting back inside comes first.
        if (insideMargin(self.pos, zone) < 0.3) {
          self.intent = 'approach';
          this.driveTo(self, { x: 0, z: 0 }, cmd, 1);
          break;
        }
        const target = this.leadPoint(self, foe, zone);
        const bearing = wrapAngle(headingOf(target.x - self.pos.x, target.z - self.pos.z) - self.heading);
        const tight = zone < 0.55;
        if (range > AI.lineUpMax) {
          self.intent = 'approach';
          this.driveTo(self, target, cmd, 1);
          if (this.isStuck(self, dt)) this.beginReposition(duel, self, foe);
        } else if (range < AI.lineUpMin && !tight && !this.cornered) {
          this.beginReposition(duel, self, foe);
        } else {
          self.intent = 'lineup';
          // Turn on the spot, creeping forward only while far out.
          this.driveTo(self, target, cmd, range > AI.idealRange + 0.8 ? 0.55 : 0.001);
          if (duel.time > AI.openingGrace && Math.abs(bearing) < AI.aimToleranceDeg * DEG && self.stagger <= 0 && self.boostCooldown <= 0) {
            this.enter('telegraph');
            this.telegraphStart = duel.time;
            this.cornered = false;
          } else if (this.t > 2.5) {
            this.beginReposition(duel, self, foe);
          }
        }
        break;
      }

      case 'telegraph': {
        const lockAt = AI.telegraph - AI.locked;
        if (this.t < lockAt) {
          self.intent = 'telegraph';
          const target = this.leadPoint(self, foe, zone);
          const err = wrapAngle(headingOf(target.x - self.pos.x, target.z - self.pos.z) - self.heading);
          this.turnSlowly(self, err, cmd);
        } else {
          self.intent = 'locked';
        }
        const boost = self.rig.boost;
        // Drawn from the real nose, so a blade that knocks the hull round is shown honestly.
        self.chargeLine = {
          heading: self.heading,
          length: self.rig.maxSpeed * boost.mult * boost.duration,
        };
        // Only a hard collision cancels the warning. Slashes merely knock it off line.
        if (self.lastImpactAt > this.telegraphStart) {
          self.chargeLine = null;
          this.beginReposition(duel, self, foe);
        } else if (this.t >= AI.telegraph) {
          cmd.boost = true;
          this.chargeStart = duel.time;
          this.enter('charge');
          self.intent = 'charge';
        }
        break;
      }

      case 'charge': {
        self.intent = 'charge';
        self.chargeLine = null;
        const ended = this.t > dt * 1.5 && !self.boosting;
        if (ended || self.lastImpactAt >= this.chargeStart) this.enter('recover');
        break;
      }

      case 'recover': {
        // Engine flooded: no drive at all. This is the player's window.
        self.intent = 'recover';
        if (this.t >= AI.recover) {
          if (range < AI.lineUpMin + 0.8 || insideMargin(self.pos, 1) < 2) this.beginReposition(duel, self, foe);
          else this.enter('lineup');
        }
        break;
      }

      case 'reposition': {
        self.intent = 'reposition';
        this.goal = clampInside(this.goal, 2, zone);
        this.driveTo(self, this.goal, cmd, 1, true);
        const arrived = dist(self.pos, this.goal) < 1.1;
        if (arrived || this.t > AI.repositionTimeout) {
          this.cornered = range < AI.lineUpMin;
          this.enter('lineup');
        }
        else if (this.isStuck(self, dt)) this.beginReposition(duel, self, foe);
        break;
      }
    }
    return cmd;
  }

  /** Where the foe will roughly be when the charge lands. The chevrons show it honestly. */
  private leadPoint(self: Robot, foe: Robot, zone: number): Vec2 {
    const speed = self.rig.maxSpeed * self.rig.boost.mult;
    const remaining = this.state === 'telegraph' ? Math.max(AI.locked, AI.telegraph - this.t) : AI.telegraph;
    const t = (remaining + dist(self.pos, foe.pos) / speed) * AI.lead;
    return clampInside({ x: foe.pos.x + foe.vel.x * t, z: foe.pos.z + foe.vel.z * t }, 1, zone);
  }

  private beginReposition(duel: Duel, self: Robot, foe: Robot): void {
    const away = headingOf(self.pos.x - foe.pos.x, self.pos.z - foe.pos.z);
    const offset = (35 + duel.rng() * 45) * DEG;
    // Try both sides and prefer the one that leaves more room.
    const options = [away + offset, away - offset, away + offset * 2.4, away - offset * 2.4].map((h) => {
      const f = forward(h);
      const raw = { x: foe.pos.x + f.x * AI.idealRange, z: foe.pos.z + f.z * AI.idealRange };
      const p = clampInside(raw, 2, duel.zone);
      return { p, score: Math.abs(dist(p, foe.pos) - AI.idealRange) + dist(p, self.pos) * 0.35 + duel.rng() };
    });
    options.sort((a, b) => a.score - b.score);
    this.goal = options[0]!.p;
    this.enter('reposition');
  }

  private driveTo(self: Robot, to: Vec2, cmd: Command, power: number, mayReverse = false): void {
    const dx = to.x - self.pos.x;
    const dz = to.z - self.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    cmd.move = { x: (dx / d) * power, z: (dz / d) * power };
    if (mayReverse) cmd.reverse = Math.abs(wrapAngle(headingOf(dx, dz) - self.heading)) > 100 * DEG;
  }

  private turnSlowly(self: Robot, err: number, cmd: Command): void {
    // The drive turns proportionally to the error, so a capped error caps the rate.
    const cap = (AI.trackDegPerSec / 11) * DEG;
    const f = forward(self.heading + clamp(err, -cap, cap));
    cmd.move = { x: f.x * 0.001, z: f.z * 0.001 };
  }

  private isStuck(self: Robot, dt: number): boolean {
    if (!this.anchor || dist(self.pos, this.anchor) > 0.6) {
      this.anchor = { ...self.pos };
      this.anchorAge = 0;
      return false;
    }
    this.anchorAge += dt;
    return this.anchorAge > AI.stuckTime;
  }
}

/**
 * Circles with its saw side toward the player, spins the saw up, leans in to
 * cut, then jams. It has nothing on its left, so turning inside it is safe.
 */
export class SidewinderAI implements Controller {
  private state: 'orbit' | 'telegraph' | 'press' | 'recover' = 'orbit';
  private t = 0;
  private wait = 1;

  private enter(state: SidewinderAI['state']): void {
    this.state = state;
    this.t = 0;
  }

  think(duel: Duel, self: Robot, foe: Robot, dt: number): Command {
    this.t += dt;
    const cmd = idleCommand();
    const range = dist(self.pos, foe.pos);
    const armed = self.has('saw');
    self.sawRunning = this.state !== 'recover';

    switch (this.state) {
      case 'orbit':
        self.intent = range > SW.orbit + 3 ? 'approach' : 'circle';
        this.circle(duel, self, foe, SW.orbit, 0.95, cmd);
        if (range > SW.orbit + 5) cmd.boost = self.boostCooldown <= 0;
        if (duel.time > SW.openingGrace && this.t > this.wait && range < SW.orbit + 2.2) this.enter('telegraph');
        break;
      case 'telegraph':
        self.intent = 'spinup';
        this.circle(duel, self, foe, SW.orbit - 1, 0.55, cmd);
        if (this.t >= SW.telegraph) this.enter('press');
        break;
      case 'press':
        self.intent = 'press';
        // Without the saw it can only barge past.
        // Ease off once touching so the teeth stay in.
        this.circle(duel, self, foe, armed ? 1.6 : 0.6, range < 3 ? 0.75 : 1, cmd);
        if (range > 4 && this.t < 0.6) cmd.boost = self.boostCooldown <= 0;
        if (this.t >= SW.press) this.enter('recover');
        break;
      case 'recover':
        self.intent = 'recover';
        if (this.t >= SW.recover) {
          this.wait = SW.orbitTime[0] + duel.rng() * (SW.orbitTime[1] - SW.orbitTime[0]);
          this.enter('orbit');
        }
        break;
    }
    return cmd;
  }

  /** Drive a circle of the given radius with the player on the right-hand side. */
  private circle(duel: Duel, self: Robot, foe: Robot, radius: number, power: number, cmd: Command): void {
    const zone = duel.zone;
    const dx = foe.pos.x - self.pos.x;
    const dz = foe.pos.z - self.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const u = { x: dx / d, z: dz / d };
    // Heading that puts the player exactly on the right.
    const tangent = { x: u.z, z: -u.x };
    const lean = clamp((d - radius) / 2.2, -1.2, 1.4);
    let x = tangent.x + u.x * lean + foe.vel.x * 0.05;
    let z = tangent.z + u.z * lean + foe.vel.z * 0.05;
    // Near the fence or the closing ring, bend back toward the middle.
    const margin = insideMargin({ x: self.pos.x + tangent.x * 1.6, z: self.pos.z + tangent.z * 1.6 }, zone);
    if (margin < 1.6) {
      const c = Math.hypot(self.pos.x, self.pos.z) || 1;
      const pull = clamp((1.6 - margin) * 0.9, 0, 2.2);
      x -= (self.pos.x / c) * pull;
      z -= (self.pos.z / c) * pull;
    }
    const l = Math.hypot(x, z) || 1;
    cmd.move = { x: (x / l) * power, z: (z / l) * power };
  }
}
