import { inRect, sawAt, trackRules } from '../config/arenas';
import { PARTS } from '../config/parts';
import { MIND } from '../config/tempers';
import {
  BOSS_CHASE, BRUISER_AI as BR, COURIER_AI as CO, CANNON, CYCLONE_AI as CY, HARVESTER_AI as HV, MARKSMAN_AI as MM, RAMMER_AI as AI, SIDEWINDER_AI as SW, TORCH_AI as TO, WELDER_AI as WE,
} from '../config/tuning';
import { ChampionAI, CraneAI, TrailerAI, TrainAI } from './bosses';
import { idleCommand, type Command } from './drive';
import type { Duel } from './duel';
import { DEG, clamp, forward, headingOf, wrapAngle, type Vec2 } from './math';
import { COMMITTED, type Robot } from './robot';
import { gearScale } from './physics';
import { wayTo } from './route';
import { clampInside, insideMargin } from './rules';

/** Whatever a driver is after: a robot, or a decoy pretending to be one. */
export interface Target { pos: Vec2; vel: Vec2 }

export interface Controller {
  think(duel: Duel, self: Robot, foe: Target, dt: number): Command;
}

export function makeController(self: Robot): Controller {
  switch (self.rig.id) {
    case 'sidewinder': return new SidewinderAI();
    case 'drone': return self.has('saw') ? new SidewinderAI() : new RammerAI();
    case 'marksman': return new MarksmanAI();
    case 'bruiser': return new BruiserAI(BR.windup, BR.whiff);
    case 'bulwark': return new BruiserAI(BR.heavyWindup, BR.heavyWhiff);
    case 'torch': return new TorchAI();
    case 'welder': return new WelderAI();
    case 'courier': return new CourierAI();
    case 'harvester': return new HarvesterAI();
    case 'cyclone': return new CycloneAI();
    case 'crane': return new CraneAI();
    case 'roadtrain': return new TrainAI();
    case 'trailer': return new TrailerAI();
    case 'champion': return new ChampionAI();
    default: return new RammerAI();
  }
}

/** Pressed against something for `after` seconds without getting anywhere, a driver backs out for `back` seconds. */
const WEDGED = { after: 0.45, back: 0.45 };

/** Half its width, side equipment included. A boss is a good deal wider than its hull. */
export function girth(self: Robot): number {
  const out = self.parts.filter((p) => p.intact && (p.mount === 'left' || p.mount === 'right'));
  return self.rig.half.x + Math.max(0, ...out.map((p) => PARTS[p.part].size.depth * gearScale(self.rig)));
}

/**
 * Keeps ordinary driving off blocks, barrels, team mates and floor that is about
 * to hurt. A committed attack ignores all of it, which is how it gets baited.
 */
export function steerClear(duel: Duel, self: Robot, cmd: Command, dt: number): void {
  if (COMMITTED.has(self.intent) || self.boosting) {
    self.wedged = 0;
    self.backOut = null;
    return;
  }
  const { pos } = self;
  const leave = (out: Vec2) => {
    const f = forward(self.heading);
    cmd.move = out;
    cmd.reverse = f.x * out.x + f.z * out.z < 0;
  };
  for (const t of duel.arena.tracks) {
    // Step off the line before the saw arrives, to whichever side is nearer.
    const near = [0.15, 0.45, 0.75].some((s) => Math.hypot(sawAt(t, duel.time + s).x - pos.x, sawAt(t, duel.time + s).z - pos.z) < trackRules(t).radius + self.rig.half.z + 0.15);
    if (near) {
      leave({ x: Math.sign(pos.x - t.x) || 1, z: 0 });
      return;
    }
  }
  const hot = duel.hotFloor();
  for (const z of hot) {
    if (inRect(z, pos.x, pos.z, 0.8)) {
      // Out by the nearest edge.
      const dx = pos.x - z.x;
      const dz = pos.z - z.z;
      const out = z.hx - Math.abs(dx) < z.hz - Math.abs(dz) ? { x: Math.sign(dx) || 1, z: 0 } : { x: 0, z: Math.sign(dz) || 1 };
      leave(out);
      return;
    }
  }
  // Caught on a corner: pull straight off it for a moment, then try again.
  if (self.backOut) {
    self.backOut.left -= dt;
    leave(self.backOut.dir);
    if (self.backOut.left <= 0) self.backOut = null;
    return;
  }
  let mag = Math.hypot(cmd.move.x, cmd.move.z);
  const pressed = self.wall && mag > 0.2 && self.stagger <= 0 && Math.hypot(self.vel.x, self.vel.z) < 0.6;
  self.wedged = pressed ? self.wedged + dt : Math.max(0, self.wedged - dt);
  if (self.wall && self.wedged > WEDGED.after) {
    self.wedged = 0;
    self.backOut = { dir: self.wall, left: WEDGED.back };
  }
  if (mag < 0.05) return;
  let routed = false;
  if (cmd.goal && duel.arena.blocks.length) {
    const next = wayTo(duel.arena, pos, cmd.goal, girth(self), self.via);
    self.via = next === cmd.goal ? null : next;
    if (next !== cmd.goal) {
      // No creeping up on something that is still behind a container.
      mag = Math.max(mag, 0.8);
      driveTo(self, next, cmd, mag, true);
      routed = true;
    }
  }
  const dir = { x: cmd.move.x / mag, z: cmd.move.z / mag };
  for (const z of hot) {
    if (inRect(z, pos.x + dir.x * 1.8, pos.z + dir.z * 1.8, 0.7)) {
      // Wait for it, still facing the way it wants to go.
      cmd.move = { x: dir.x * 0.001, z: dir.z * 0.001 };
      return;
    }
  }
  let x = dir.x;
  let z = dir.z;
  const dodge = (at: Vec2, radius: number) => {
    const dx = at.x - pos.x;
    const dz = at.z - pos.z;
    const along = dx * dir.x + dz * dir.z;
    const across = dx * dir.z - dz * dir.x;
    const look = radius + 2.6;
    if (along < -0.3 || along > look || Math.abs(across) > radius) return;
    const push = (1 - Math.abs(across) / radius) * (1 - along / look) * 2.6;
    const s = across > 0 ? -1 : 1;
    x += dir.z * s * push;
    z -= dir.x * s * push;
  };
  const wide = self.rig.half.x + 0.5;
  if (!routed && !cmd.goal) for (const b of duel.arena.blocks) dodge(b, Math.max(b.hx, b.hz) + wide);
  for (const b of duel.barrels) if (!b.gone) dodge(b, 0.45 + wide);
  for (const t of duel.arena.tracks) dodge(sawAt(t, duel.time + 0.35), trackRules(t).radius + wide + 0.2);
  for (const r of duel.robots) if (r !== self && r.team === self.team && !r.out && !r.dead) dodge(r.pos, 2.3);
  const l = Math.hypot(x, z) || 1;
  cmd.move = { x: (x / l) * mag, z: (z / l) * mag };
}

export function driveTo(self: Robot, to: Vec2, cmd: Command, power: number, mayReverse = false): void {
  const dx = to.x - self.pos.x;
  const dz = to.z - self.pos.z;
  const d = Math.hypot(dx, dz) || 1;
  cmd.move = { x: (dx / d) * power, z: (dz / d) * power };
  cmd.goal = to;
  if (mayReverse) cmd.reverse = Math.abs(wrapAngle(headingOf(dx, dz) - self.heading)) > 100 * DEG;
}

/** Turn toward an error at a limited rate, with an optional creep forward. */
export function turnSlowly(self: Robot, err: number, cmd: Command, degPerSec: number, creep = 0.001): void {
  // The drive turns proportionally to the error, so a capped error caps the rate.
  const cap = (degPerSec / 11) * DEG;
  const f = forward(self.heading + clamp(err, -cap, cap));
  cmd.move = { x: f.x * creep, z: f.z * creep };
}

export const bearingTo = (self: Robot, to: Vec2) => wrapAngle(headingOf(to.x - self.pos.x, to.z - self.pos.z) - self.heading);

/** Pull clear of a clinch: whichever way is open, in reverse if that is quicker. */
export function breakAway(duel: Duel, self: Robot, foe: Target, cmd: Command): void {
  self.intent = 'reposition';
  const away = headingOf(self.pos.x - foe.pos.x, self.pos.z - foe.pos.z);
  let best = -Infinity;
  let goal: Vec2 = self.pos;
  for (const turn of [0, 0.7, -0.7, 1.4, -1.4]) {
    const f = forward(away + turn);
    const to = { x: self.pos.x + f.x * 5, z: self.pos.z + f.z * 5 };
    const room = Math.min(insideMargin(to, duel.zone), 2) - Math.abs(turn) * 0.4;
    if (room > best) [best, goal] = [room, to];
  }
  driveTo(self, goal, cmd, 1, true);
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
  private from = { x: 0, z: 0, heading: 0 };
  private anchor: Vec2 | null = null;
  private anchorAge = 0;
  /** Set after a failed attempt to make room: the next charge comes at any range. */
  private cornered = false;
  /** Seconds left of running on after a miss. */
  private over = 0;

  private enter(state: State): void {
    this.state = state;
    this.t = 0;
    this.anchor = null;
    this.anchorAge = 0;
  }

  think(duel: Duel, self: Robot, foe: Target, dt: number): Command {
    this.t += dt;
    const cmd = idleCommand();
    const range = dist(self.pos, foe.pos);
    const zone = duel.zone;

    switch (this.state) {
      case 'lineup': {
        // Ring starting to bite: getting back inside comes first.
        if (insideMargin(self.pos, zone) < 0.3) {
          self.intent = 'approach';
          driveTo(self, { x: 0, z: 0 }, cmd, 1);
          break;
        }
        const target = this.leadPoint(self, foe, zone);
        const bearing = wrapAngle(headingOf(target.x - self.pos.x, target.z - self.pos.z) - self.heading);
        const tight = zone < 0.55;
        const sight = duel.clear(self.pos, target);
        if (range > AI.lineUpMax || !sight) {
          self.intent = 'approach';
          driveTo(self, target, cmd, 1);
          if (this.isStuck(self, dt)) this.beginReposition(duel, self, foe);
        } else if (range < AI.lineUpMin && !tight && !this.cornered && !(self.mind!.eager && range > 2.7)) {
          this.beginReposition(duel, self, foe);
        } else {
          self.intent = 'lineup';
          // Turn on the spot, creeping forward only while far out.
          driveTo(self, target, cmd, range > AI.idealRange + 0.8 ? 0.55 : 0.001);
          if (duel.time > AI.openingGrace && Math.abs(bearing) < (AI.aimToleranceDeg + (self.mind!.eager ? 5 : 0)) * DEG && self.stagger <= 0 && self.boostCooldown <= 0
            && self.mind!.ready(self, foe) && duel.mayAttack(self)) {
            this.enter('telegraph');
            this.telegraphStart = duel.time;
            this.cornered = false;
          } else if (this.t > 2.5 && self.intent === 'lineup') {
            this.beginReposition(duel, self, foe);
          }
        }
        break;
      }

      case 'telegraph': {
        const lockAt = AI.telegraph - AI.locked;
        if (this.t < lockAt) {
          self.intent = 'telegraph';
          const target = self.mind!.expect(self.pos, this.leadPoint(self, foe, zone));
          const err = wrapAngle(headingOf(target.x - self.pos.x, target.z - self.pos.z) - self.heading);
          turnSlowly(self, err, cmd, AI.trackDegPerSec);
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
          this.from = { ...self.pos, heading: self.heading };
          this.enter('charge');
          self.intent = 'charge';
        }
        break;
      }

      case 'charge': {
        self.intent = 'charge';
        self.chargeLine = null;
        const ended = this.t > dt * 1.5 && !self.boosting;
        if (ended || self.lastImpactAt >= this.chargeStart) {
          self.mind!.learn(this.from, this.from.heading, foe.pos);
          // Dodged clean, it may be going too fast to stop. Never with you still ahead of it.
          this.over = self.lastImpactAt < this.chargeStart && Math.abs(bearingTo(self, foe.pos)) > 50 * DEG && self.mind!.overruns() ? MIND.overrunTime : 0;
          this.enter('recover');
        }
        break;
      }

      case 'recover': {
        // Engine flooded: no drive at all. This is the player's window.
        self.intent = 'recover';
        if (this.over > 0) {
          this.over -= dt;
          this.t = 0;
          self.intent = 'overrun';
          cmd.move = forward(self.heading);
          if (self.wall) this.over = 0;
        }
        if (this.t >= AI.recover * self.mind!.rest) {
          if (range < AI.lineUpMin + 0.8 || insideMargin(self.pos, duel.arena.scale) < 2) this.beginReposition(duel, self, foe);
          else this.enter('lineup');
        }
        break;
      }

      case 'reposition': {
        self.intent = 'reposition';
        this.goal = clampInside(this.goal, 2, zone);
        driveTo(self, this.goal, cmd, 1, true);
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
  private leadPoint(self: Robot, foe: Target, zone: number): Vec2 {
    const speed = self.rig.maxSpeed * self.rig.boost.mult;
    const remaining = this.state === 'telegraph' ? Math.max(AI.locked, AI.telegraph - this.t) : AI.telegraph;
    const t = (remaining + dist(self.pos, foe.pos) / speed) * AI.lead;
    return clampInside({ x: foe.pos.x + foe.vel.x * t, z: foe.pos.z + foe.vel.z * t }, 1, zone);
  }

  private beginReposition(duel: Duel, self: Robot, foe: Target): void {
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
 * cut, then jams. It has nothing on its left, so turning inside it is safe. Once the
 * saw is gone it stops pretending and rams.
 */
export class SidewinderAI implements Controller {
  private state: 'orbit' | 'telegraph' | 'press' | 'recover' = 'orbit';
  private t = 0;
  private wait = 1;
  private disarmed = new RammerAI();

  private enter(state: SidewinderAI['state']): void {
    this.state = state;
    this.t = 0;
  }

  think(duel: Duel, self: Robot, foe: Target, dt: number): Command {
    this.t += dt;
    const cmd = idleCommand();
    const range = dist(self.pos, foe.pos);
    if (!self.has('saw') && this.state !== 'recover' && self.parts.length) return this.disarmed.think(duel, self, foe, dt);
    self.sawRunning = this.state !== 'recover';

    switch (this.state) {
      case 'orbit':
        self.intent = range > SW.orbit + 3 ? 'approach' : 'circle';
        circle(duel, self, foe, SW.orbit, 0.95, cmd);
        if (range > SW.orbit + 5) cmd.boost = self.boostCooldown <= 0;
        if (duel.time > SW.openingGrace && this.t > this.wait * self.mind!.wait && range < SW.orbit + 2.2 && self.mind!.ready(self, foe) && duel.mayAttack(self)) this.enter('telegraph');
        break;
      case 'telegraph':
        self.intent = 'spinup';
        circle(duel, self, foe, SW.orbit - 1, 0.55, cmd);
        if (this.t >= SW.telegraph) this.enter('press');
        break;
      case 'press':
        self.intent = 'press';
        // Ease off once touching so the teeth stay in.
        circle(duel, self, foe, 1.6, range < 3 ? 0.75 : 1, cmd);
        if (range > 4 && this.t < 0.6) cmd.boost = self.boostCooldown <= 0;
        if (this.t >= SW.press) this.enter('recover');
        break;
      case 'recover':
        self.intent = 'recover';
        if (this.t >= SW.recover * self.mind!.rest) {
          this.wait = SW.orbitTime[0] + duel.rng() * (SW.orbitTime[1] - SW.orbitTime[0]);
          this.enter('orbit');
        }
        break;
    }
    return cmd;
  }
}

/** Drive a circle of the given radius with the target on one side: 1 for the right, -1 for the left. */
export function circle(duel: Duel, self: Robot, foe: Target, radius: number, power: number, cmd: Command, side = 1): void {
  const zone = duel.zone;
  const dx = foe.pos.x - self.pos.x;
  const dz = foe.pos.z - self.pos.z;
  const d = Math.hypot(dx, dz) || 1;
  const u = { x: dx / d, z: dz / d };
  // Heading that puts the target exactly on that side.
  const tangent = { x: u.z * side, z: -u.x * side };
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

/** Which way a gun would have to point to meet a moving target, and whether its mount allows it. */
export function leadHeading(self: Robot, foe: Target): number {
  const t = (dist(self.pos, foe.pos) / CANNON.speed) * 0.8;
  return headingOf(foe.pos.x + foe.vel.x * t - self.pos.x, foe.pos.z + foe.vel.z * t - self.pos.z);
}

/** Circles wide with its gun side toward you, draws a line, fires three along it, and stops dead to reload. */
export class MarksmanAI implements Controller {
  /** Without its weapon it can still ram, and announces it like a Rammer. */
  private disarmed = new RammerAI();
  private state: 'keep' | 'aim' | 'fire' | 'reload' = 'keep';
  private t = 0;
  private wait = 0.6;
  private bursts = 0;
  private line = 0;
  private ammoBefore = 0;
  private from: Vec2 = { x: 0, z: 0 };

  private enter(state: MarksmanAI['state']): void {
    this.state = state;
    this.t = 0;
  }

  think(duel: Duel, self: Robot, foe: Target, dt: number): Command {
    this.t += dt;
    const cmd = idleCommand();
    const gun = self.find('cannon');
    if (!gun) {
      return this.disarmed.think(duel, self, foe, dt);
    }
    const range = dist(self.pos, foe.pos);
    switch (this.state) {
      case 'keep': {
        self.intent = 'circle';
        circle(duel, self, foe, MM.range * Math.min(1, duel.zone + 0.1), 1, cmd, -1);
        // Too close for comfort: lunge along the circle, leaving a mine if it has any.
        if (range < 4 && self.boostCooldown <= 0) cmd.boost = true;
        const lined = Math.abs(wrapAngle(leadHeading(self, foe) - self.heading - Math.PI / 2)) < (CANNON.sideArcDeg / 2 - 12) * DEG;
        if (duel.time > MM.openingGrace && this.t > this.wait * self.mind!.wait && lined && range < CANNON.range - 1.5
          && duel.clear(self.pos, foe.pos) && self.mind!.ready(self, foe) && duel.mayAttack(self)) this.enter('aim');
        break;
      }
      case 'aim':
        if (this.t < MM.telegraph - MM.locked) {
          const h = leadHeading(self, foe);
          const f = forward(h);
          const at = self.mind!.expect(self.pos, { x: self.pos.x + f.x * range, z: self.pos.z + f.z * range });
          this.line = headingOf(at.x - self.pos.x, at.z - self.pos.z);
          this.from = { ...self.pos };
        }
        self.intent = this.t < MM.telegraph - MM.locked ? 'aim' : 'aimlock';
        cmd.aim = this.line;
        if (self.stagger > 0.2) this.enter('keep');
        else if (this.t >= MM.telegraph) {
          this.ammoBefore = gun.ammo;
          this.enter('fire');
        }
        break;
      case 'fire':
        self.intent = 'fire';
        cmd.aim = this.line;
        cmd.fire = this.ammoBefore - gun.ammo < MM.burst;
        if (!cmd.fire || this.t > 1.4) {
          this.bursts += 1;
          self.mind!.learn(this.from, this.line, foe.pos);
          this.wait = MM.wait[0] + duel.rng() * (MM.wait[1] - MM.wait[0]);
          this.enter(this.bursts % MM.bursts === 0 ? 'reload' : 'keep');
        }
        break;
      case 'reload':
        self.intent = 'reload';
        if (this.t >= MM.reload * self.mind!.rest) {
          gun.ammo = CANNON.magazine;
          this.enter('keep');
        }
        break;
    }
    return cmd;
  }
}

/** Walks up, plants itself, shoves. Whoever dodges the shove gets a free hit. */
export class BruiserAI implements Controller {
  private disarmed = new RammerAI();
  private state: 'approach' | 'windup' | 'shove' | 'recover' | 'break' = 'approach';
  private pinned = 0;
  private t = 0;
  private rest = 0;

  constructor(private windup: number, private whiff: number) {}

  private enter(state: BruiserAI['state']): void {
    this.state = state;
    this.t = 0;
  }

  think(duel: Duel, self: Robot, foe: Target, dt: number): Command {
    this.t += dt;
    const cmd = idleCommand();
    const piston = self.find('piston');
    if (!piston) {
      return this.disarmed.think(duel, self, foe, dt);
    }
    const range = dist(self.pos, foe.pos);
    const bearing = bearingTo(self, foe.pos);
    switch (this.state) {
      case 'approach': {
        self.intent = 'approach';
        // Nose to nose with no room to line up: back off and come again.
        this.pinned = range < BR.reach + 0.6 && piston.cooldown <= 0 ? this.pinned + dt : 0;
        if (this.pinned > BR.patience) {
          this.pinned = 0;
          this.enter('break');
          break;
        }
        const goal = clampInside({ x: foe.pos.x + foe.vel.x * 0.25, z: foe.pos.z + foe.vel.z * 0.25 }, 1, duel.zone);
        driveTo(self, goal, cmd, range < 2.6 ? 0.2 : 1);
        if (duel.time < BR.openingGrace) break;
        if (range < BR.reach + 0.7 && Math.abs(bearing) < 28 * DEG && self.stagger <= 0 && piston.cooldown <= 0 && self.mind!.ready(self, foe) && duel.mayAttack(self)) this.enter('windup');
        else if (range > 5 && range < 8 && Math.abs(bearing) < 0.15 && self.boostCooldown <= 0 && duel.clear(self.pos, foe.pos)) cmd.boost = true;
        break;
      }
      case 'break':
        breakAway(duel, self, foe, cmd);
        if (this.t >= BR.breakTime) this.enter('approach');
        break;
      case 'windup':
        self.intent = 'windup';
        turnSlowly(self, bearing, cmd, 55, 0.35);
        if (this.t >= this.windup) {
          cmd.attack = true;
          this.enter('shove');
        }
        break;
      case 'shove':
        self.intent = 'shove';
        if (this.t > 0.3) {
          this.rest = piston.landed ? BR.landed : this.whiff;
          this.enter('recover');
        }
        break;
      case 'recover':
        self.intent = 'recover';
        if (this.t >= this.rest * self.mind!.rest) this.enter('approach');
        break;
    }
    return cmd;
  }
}

/** Aim, lock, charge, stall. All bosses fall back on it. */
export class BossCharge {
  private state: 'aim' | 'charge' | 'stall' = 'aim';
  private t = 0;
  private started = 0;
  private from = { x: 0, z: 0, heading: 0 };

  begin(): void {
    this.state = 'aim';
    this.t = 0;
  }

  /** Returns true once it is over. */
  step(duel: Duel, self: Robot, foe: Target, cmd: Command, dt: number): boolean {
    this.t += dt;
    if (this.state === 'aim') {
      const locked = this.t >= HV.chargeWarn - HV.chargeLock;
      self.intent = locked ? 'locked' : 'telegraph';
      if (!locked) turnSlowly(self, bearingTo(self, self.mind!.expect(self.pos, foe.pos)), cmd, 80);
      self.chargeLine = { heading: self.heading, length: self.rig.maxSpeed * self.rig.boost.mult * self.rig.boost.duration };
      if (this.t < HV.chargeWarn || self.boostCooldown > 0) return false;
      cmd.boost = true;
      this.started = duel.time;
      this.from = { ...self.pos, heading: self.heading };
      self.chargeLine = null;
      self.intent = 'charge';
      this.state = 'charge';
      this.t = 0;
    } else if (this.state === 'charge') {
      self.intent = 'charge';
      if ((this.t > dt * 1.5 && !self.boosting) || self.lastImpactAt >= this.started) {
        self.mind!.learn(this.from, this.from.heading, foe.pos);
        this.state = 'stall';
        this.t = 0;
      }
    } else {
      self.intent = 'recover';
      return this.t >= HV.stall;
    }
    return false;
  }
}

/** Counts how long you have stayed out of a boss's reach. Then it comes to you. */
export class Impatience {
  private t = 0;

  kept(range: number, dt: number): boolean {
    this.t = range > BOSS_CHASE.beyond ? this.t + dt : 0;
    return this.t > BOSS_CHASE.after && range < BOSS_CHASE.reach;
  }
}

/** Pulls you into its drum. Losing motors narrows the pull, and near the end it starts to charge. */
export class HarvesterAI implements Controller {
  private state: 'stalk' | 'warn' | 'suck' | 'recover' | 'charge' | 'break' = 'stalk';
  private charge = new BossCharge();
  private impatience = new Impatience();
  private crowded = 0;
  private t = 0;
  private charged = false;

  private enter(state: HarvesterAI['state']): void {
    this.state = state;
    this.t = 0;
  }

  think(duel: Duel, self: Robot, foe: Target, dt: number): Command {
    this.t += dt;
    const cmd = idleCommand();
    const motors = self.parts.filter((p) => p.part === 'motor' && p.intact).length;
    const range = dist(self.pos, foe.pos);
    const bearing = bearingTo(self, foe.pos);
    // The drum only turns during an announced attack, so its nose is safe to work on in between.
    self.sawRunning = this.state === 'suck' || this.state === 'charge';
    self.chargeLine = null;
    // A motor can go in the middle of a pull.
    const half = motors === 2 ? HV.halfDeg : HV.narrowDeg;
    self.intake = motors > 0 && (this.state === 'warn' || this.state === 'suck') ? { on: this.state === 'suck', half } : null;

    switch (this.state) {
      case 'stalk': {
        self.intent = 'approach';
        driveTo(self, clampInside(foe.pos, 1.6, duel.zone), cmd, range > 4 ? 1 : 0.25);
        this.crowded = range < 3.8 && Math.abs(bearing) > 35 * DEG ? this.crowded + dt : 0;
        if (this.crowded > HV.patience) {
          this.crowded = 0;
          this.enter('break');
          break;
        }
        const chase = this.impatience.kept(range, dt);
        const ready = duel.time > HV.openingGrace && this.t > HV.wait && (chase || range < HV.startRange) && Math.abs(bearing) < 18 * DEG
          && duel.clear(self.pos, foe.pos) && duel.mayAttack(self);
        if (!ready) break;
        const rage = self.hp / self.rig.hp < HV.rage;
        this.charged = motors === 0 || chase || (rage && !this.charged);
        this.charge.begin();
        this.enter(this.charged ? 'charge' : 'warn');
        break;
      }
      case 'break':
        breakAway(duel, self, foe, cmd);
        if (this.t >= HV.breakTime) this.enter('stalk');
        break;
      case 'warn':
        self.intent = 'intake';
        turnSlowly(self, bearing, cmd, 45);
        if (!motors) this.enter('recover');
        else if (this.t >= HV.warn) this.enter('suck');
        break;
      case 'suck':
        self.intent = 'suck';
        turnSlowly(self, bearing, cmd, 35, 0.2);
        if (!motors || this.t >= HV.pull) this.enter('recover');
        break;
      case 'recover':
        self.intent = 'recover';
        if (this.t >= HV.recover) this.enter('stalk');
        break;
      case 'charge':
        if (this.charge.step(duel, self, foe, cmd, dt)) this.enter('stalk');
        break;
    }
    return cmd;
  }
}

/** Comes close, lights up, and burns until it is too hot to go on. */
export class TorchAI implements Controller {
  private disarmed = new RammerAI();
  private state: 'approach' | 'ignite' | 'burn' | 'recover' | 'break' = 'approach';
  private t = 0;
  private pinned = 0;

  private enter(state: TorchAI['state']): void {
    this.state = state;
    this.t = 0;
  }

  think(duel: Duel, self: Robot, foe: Target, dt: number): Command {
    this.t += dt;
    const cmd = idleCommand();
    const nozzle = self.find('flamer');
    if (!nozzle) return this.disarmed.think(duel, self, foe, dt);
    const range = dist(self.pos, foe.pos);
    const bearing = bearingTo(self, foe.pos);
    switch (this.state) {
      case 'approach':
        self.intent = 'approach';
        // Someone at its side or on its nose: make room before trying again.
        this.pinned = range < 3.2 && Math.abs(bearing) > 40 * DEG ? this.pinned + dt : 0;
        if (this.pinned > TO.patience) {
          this.pinned = 0;
          this.enter('break');
          break;
        }
        driveTo(self, clampInside({ x: foe.pos.x + foe.vel.x * 0.3, z: foe.pos.z + foe.vel.z * 0.3 }, 1, duel.zone), cmd, range < 2.8 ? 0.15 : 1);
        if (duel.time < TO.openingGrace) break;
        if (range < TO.range && Math.abs(bearing) < 24 * DEG && self.stagger <= 0 && nozzle.reload <= 0 && duel.clear(self.pos, foe.pos) && self.mind!.ready(self, foe) && duel.mayAttack(self)) this.enter('ignite');
        else if (range > 6 && Math.abs(bearing) < 0.15 && self.boostCooldown <= 0 && duel.clear(self.pos, foe.pos)) cmd.boost = true;
        break;
      case 'break':
        breakAway(duel, self, foe, cmd);
        if (this.t >= TO.breakTime) this.enter('approach');
        break;
      case 'ignite':
        self.intent = 'ignite';
        turnSlowly(self, bearing, cmd, TO.turnDeg, 0.2);
        if (this.t >= TO.ignite) this.enter('burn');
        break;
      case 'burn':
        self.intent = 'burn';
        cmd.hold = true;
        turnSlowly(self, bearing, cmd, TO.turnDeg, range > 2.6 ? TO.creep : 0.2);
        if (nozzle.reload > 0) this.enter('recover');
        break;
      case 'recover':
        self.intent = 'recover';
        if (nozzle.reload <= 0) this.enter('approach');
        break;
    }
    return cmd;
  }
}

/** Keeps its partner between itself and you, and patches it up. On its own, it rams. */
export class WelderAI implements Controller {
  private alone = new RammerAI();

  think(duel: Duel, self: Robot, foe: Target, dt: number): Command {
    const arm = self.find('repair');
    const partner = duel.robots.filter((r) => r !== self && r.team === self.team && !r.dead && !r.out)
      .sort((a, b) => dist(a.pos, self.pos) - dist(b.pos, self.pos))[0];
    if (!arm || !partner) return this.alone.think(duel, self, foe, dt);
    const cmd = idleCommand();
    if (dist(self.pos, foe.pos) < WE.fear) {
      breakAway(duel, self, foe, cmd);
      if (self.boostCooldown <= 0 && !cmd.reverse) cmd.boost = true;
    } else {
      const l = dist(partner.pos, foe.pos) || 1;
      const goal = clampInside({
        x: partner.pos.x + ((partner.pos.x - foe.pos.x) / l) * WE.behind, z: partner.pos.z + ((partner.pos.z - foe.pos.z) / l) * WE.behind,
      }, 1.6, duel.zone);
      const far = dist(self.pos, goal);
      driveTo(self, goal, cmd, far < 0.8 ? 0.001 : Math.min(1, 0.3 + far / 4), true);
    }
    self.intent = arm.biting ? 'mend' : 'reposition';
    return cmd;
  }
}

/** Never fights. Keeps running to wherever there is most room, and boosts when you get close. */
export class CourierAI implements Controller {
  private way = 0;
  private age = Infinity;

  think(duel: Duel, self: Robot, foe: Target, dt: number): Command {
    const cmd = idleCommand();
    self.intent = 'flee';
    this.age += dt;
    const near = dist(self.pos, foe.pos);
    if (this.age > 0.2) {
      this.age = 0;
      let best = -Infinity;
      const was = this.way;
      for (let i = 0; i < 16; i++) {
        const way = (i / 16) * Math.PI * 2;
        const f = forward(way);
        const to = { x: self.pos.x + f.x * CO.look, z: self.pos.z + f.z * CO.look };
        const half = { x: self.pos.x + f.x * 1.8, z: self.pos.z + f.z * 1.8 };
        const ahead = { x: foe.pos.x + foe.vel.x * 0.35, z: foe.pos.z + foe.vel.z * 0.35 };
        // Room to the walls, distance from the hunter now and on the way, and no needless turning.
        const score = Math.min(insideMargin(to, duel.zone), 2.2) * 1.5 + Math.min(dist(to, ahead), 9) + Math.min(dist(half, ahead), 4) * 1.3
          - Math.abs(wrapAngle(way - self.heading)) * 1.1 - Math.abs(wrapAngle(way - was)) * 0.3 - (duel.clear(self.pos, to) ? 0 : 6);
        if (score > best) [best, this.way] = [score, way];
      }
    }
    const f = forward(this.way);
    cmd.move = { x: f.x, z: f.z };
    const n = forward(self.heading);
    const lane = { x: self.pos.x + n.x * 5, z: self.pos.z + n.z * 5 };
    if (near < CO.scare && self.boostCooldown <= 0 && self.stagger <= 0 && insideMargin(lane, duel.zone) > 0.5 && duel.clear(self.pos, lane)) cmd.boost = true;
    return cmd;
  }
}

/** Spins itself up and drifts after you. Something solid in the way ends that early. */
export class CycloneAI implements Controller {
  private state: 'stalk' | 'warn' | 'whirl' | 'dizzy' | 'charge' | 'break' = 'stalk';
  private charge = new BossCharge();
  private impatience = new Impatience();
  private t = 0;
  private rest = 0;
  private crowded = 0;
  private charged = false;
  private lunged = false;

  private enter(state: CycloneAI['state']): void {
    this.state = state;
    this.t = 0;
  }

  private stop(rest: number): void {
    this.rest = rest;
    this.enter('dizzy');
  }

  think(duel: Duel, self: Robot, foe: Target, dt: number): Command {
    this.t += dt;
    const cmd = idleCommand();
    const rotors = self.parts.filter((p) => p.part === 'rotor' && p.intact).length;
    const range = dist(self.pos, foe.pos);
    const bearing = bearingTo(self, foe.pos);
    const enraged = self.hp / self.rig.hp < HV.rage;
    const spinning = rotors > 0 && (this.state === 'warn' || this.state === 'whirl');
    self.chargeLine = null;
    self.whirl = spinning ? { on: this.state === 'whirl', radius: rotors === 2 ? CY.radius : CY.brokenRadius, damage: CY.damage } : null;

    switch (this.state) {
      case 'stalk': {
        self.intent = 'approach';
        driveTo(self, clampInside(foe.pos, 1.6, duel.zone), cmd, range > 4.5 ? 1 : 0.3);
        // Without its chains it has to make room for a run-up.
        this.crowded = !rotors && range < 3.8 ? this.crowded + dt : 0;
        if (this.crowded > HV.patience) {
          this.crowded = 0;
          this.enter('break');
          break;
        }
        const aimed = Math.abs(bearing) < 18 * DEG && duel.clear(self.pos, foe.pos);
        const chase = this.impatience.kept(range, dt);
        const next = !rotors || chase || (enraged && !this.charged) ? 'charge' : 'warn';
        if (duel.time < CY.openingGrace || this.t < CY.wait || (!chase && range > CY.startRange) || (next === 'charge' && !aimed) || !duel.mayAttack(self)) break;
        this.charged = next === 'charge';
        this.charge.begin();
        this.enter(next);
        break;
      }
      case 'break':
        breakAway(duel, self, foe, cmd);
        if (this.t >= HV.breakTime) this.enter('stalk');
        break;
      case 'warn':
        self.intent = 'spinwarn';
        this.lunged = false;
        turnSlowly(self, bearing, cmd, 120);
        if (!rotors) this.stop(CY.dizzy);
        else if (this.t >= CY.warn) this.enter('whirl');
        break;
      case 'whirl':
        self.intent = 'whirl';
        turnSlowly(self, bearing, cmd, CY.turnDeg, CY.creep);
        if (enraged && !this.lunged && this.t > CY.lungeAt && self.boostCooldown <= 0 && Math.abs(bearing) < 0.5) {
          this.lunged = true;
          cmd.boost = true;
        }
        if (self.wall && this.t > 0.35) this.stop(CY.crashed);
        else if (!rotors || this.t >= CY.whirl) this.stop(CY.dizzy);
        break;
      case 'dizzy':
        self.intent = 'recover';
        if (this.t >= this.rest) this.enter('stalk');
        break;
      case 'charge':
        if (this.charge.step(duel, self, foe, cmd, dt)) this.enter('stalk');
        break;
    }
    return cmd;
  }
}
