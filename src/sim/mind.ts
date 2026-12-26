import { MIND, PLAIN_TEMPER, TEMPERS, type Temper, type TemperRules } from '../config/tempers';
import { BOSSES, SIM, type EnemyId } from '../config/tuning';
import { DEG, clamp, forward, headingOf, wrapAngle, type Vec2 } from './math';
import { bearingTo, breakAway, driveTo, turnSlowly, type Controller, type Target } from './ai';
import { idleCommand, type Command } from './drive';
import type { Duel } from './duel';
import { COMMITTED, type Intent, type Robot } from './robot';
import { clampInside } from './rules';

export type Mood = 'steady' | 'reckless' | 'guarded';

/**
 * What one opponent is like, how it feels and what it has noticed about you. The
 * drivers ask it for timing and aim. It never touches damage or the length of a warning.
 */
export class Mind {
  mood: Mood = 'steady';
  /** Which way you dodge its lines: -1 for its right, 1 for its left, 0 for no idea. */
  habit = 0;
  /** The side it is betting on right now. */
  reads: -1 | 0 | 1 = 0;
  /** Radians its next attack is off by. */
  slip = 0;
  /** When it last landed a hit worth celebrating. */
  pleased = -Infinity;
  private base: TemperRules;
  private waited = 0;
  /** Seconds left to hesitate, or null if this attack has not been thought about yet. */
  private doubt: number | null = null;

  constructor(readonly temper: Temper | null, private rng: () => number) {
    this.base = temper ? TEMPERS[temper] : PLAIN_TEMPER;
  }

  private get wild(): boolean { return this.mood === 'reckless'; }
  get wait(): number { return this.base.wait * (this.wild ? MIND.reckless.wait : 1); }
  get rest(): number { return this.base.rest * (this.wild ? MIND.reckless.rest : 1); }
  get eager(): boolean { return this.wild || this.temper === 'hasty'; }
  get guards(): boolean { return !this.wild && (this.base.guards || this.mood === 'guarded'); }
  get gloats(): boolean { return this.base.gloats; }

  /** Lined up and allowed to go. Is now the moment? */
  ready(self: Robot, foe: Target): boolean {
    const boost = 'boostCooldown' in foe ? foe as Robot : null;
    if (this.doubt === null) {
      const jumped = !!boost && boost.boostCooldown > boost.rig.boost.cooldown - 0.45;
      const chance = this.temper && !this.wild ? this.base.doubt + (jumped ? MIND.surprise : 0) : 0;
      const [a, b] = MIND.doubtTime;
      this.doubt = chance > 0 && this.rng() < chance ? a + this.rng() * (b - a) : 0;
    }
    if (this.doubt > 0) {
      this.doubt -= SIM.dt;
      self.intent = 'doubt';
      return false;
    }
    if (!this.wild && boost && boost.boostCooldown <= 0 && this.waited < this.base.patience) {
      this.waited += SIM.dt;
      self.intent = 'wait';
      return false;
    }
    return true;
  }

  /** An attack has begun. The next one is a fresh decision. */
  commit(): void {
    this.waited = 0;
    this.doubt = null;
    const most = this.base.sloppy + (this.wild ? MIND.reckless.sloppy : 0);
    this.slip = most ? (this.rng() * 2 - 1) * most * DEG : 0;
  }

  /** Aim where you are expected to go. What it decides is what the floor shows. */
  expect(from: Vec2, to: Vec2): Vec2 {
    this.reads = Math.abs(this.habit) >= MIND.sure ? (Math.sign(this.habit) as -1 | 1) : 0;
    const d = Math.hypot(to.x - from.x, to.z - from.z);
    if (d < 0.5) return to;
    const h = headingOf(to.x - from.x, to.z - from.z) + this.slip;
    const f = forward(h);
    const s = this.reads * MIND.lean;
    return { x: from.x + f.x * d + f.z * s, z: from.z + f.z * d - f.x * s };
  }

  /** After an attack along a line: where did you end up? */
  learn(from: Vec2, heading: number, at: Vec2): void {
    const f = forward(heading);
    const off = (at.x - from.x) * f.z - (at.z - from.z) * f.x;
    this.reads = 0;
    const saw = Math.abs(off) < MIND.missed ? 0 : Math.sign(off);
    this.habit = clamp(this.habit * (1 - MIND.learn) + saw * MIND.learn, -1, 1);
  }

  overruns(): boolean {
    const chance = Math.max(this.base.overrun, this.wild ? MIND.reckless.overrun : 0);
    return chance > 0 && this.rng() < chance;
  }

  /** Returns the new mood on the step it changes. */
  feel(self: Robot): Mood | null {
    if (this.mood !== 'steady' || BOSSES.includes(self.rig.id as EnemyId)) return null;
    const main = self.parts[0];
    if (self.hp / self.rig.hp >= MIND.hurtAt && (!main || main.intact)) return null;
    this.mood = this.base.hurt;
    return this.mood;
  }
}

/** States that belong to an attack or are already an opening. Nothing may cut them short. */
const BUSY: ReadonlySet<Intent> = new Set<Intent>(['recover', 'reload', 'overrun', 'doubt', 'mend', 'flee']);
/** Those that work better from the side than from wherever they happen to be. */
const FLANKERS: readonly string[] = ['rammer', 'mauler', 'drone', 'sidewinder', 'bruiser', 'torch'];

/** Wraps a driver with what it does between attacks: cover itself, celebrate, or circle round while a partner has your attention. */
export class MindAI implements Controller {
  private act: 'guard' | 'gloat' | 'flank' | null = null;
  private left = 0;
  private guarded = -Infinity;
  private flanked = -Infinity;

  constructor(private inner: Controller) {}

  think(duel: Duel, self: Robot, foe: Target, dt: number): Command {
    const mind = self.mind!;
    const mood = mind.feel(self);
    if (mood && mood !== 'steady') duel.announce(self, mood);
    if (this.act && (this.left -= dt) <= 0) this.act = null;
    if (!this.act && !COMMITTED.has(self.intent) && !BUSY.has(self.intent) && !self.boosting) this.choose(duel, self, foe);
    if (!this.act) return this.inner.think(duel, self, foe, dt);

    const cmd = idleCommand();
    self.chargeLine = null;
    if (this.act === 'gloat') {
      // A slow pirouette, going nowhere.
      self.intent = 'gloat';
      turnSlowly(self, 2, cmd, 230);
    } else if (this.act === 'guard') {
      // Away from you in reverse, so the strong end stays in front.
      breakAway(duel, self, foe, cmd);
      cmd.reverse = true;
      self.intent = 'guard';
    } else {
      self.intent = 'flank';
      const spot = this.flank(duel, self, foe);
      if (!spot || Math.hypot(spot.x - self.pos.x, spot.z - self.pos.z) < 1.3) {
        this.act = null;
        turnSlowly(self, bearingTo(self, foe.pos), cmd, 200);
      } else driveTo(self, spot, cmd, 1);
    }
    return cmd;
  }

  private choose(duel: Duel, self: Robot, foe: Target): void {
    const mind = self.mind!;
    const begin = (act: 'guard' | 'gloat' | 'flank', time: number) => {
      this.act = act;
      this.left = time;
    };
    const range = Math.hypot(foe.pos.x - self.pos.x, foe.pos.z - self.pos.z);
    if (mind.gloats && duel.time - mind.pleased < 3) {
      mind.pleased = -Infinity;
      begin('gloat', MIND.gloatTime);
    } else if (mind.guards && duel.time - self.hurtAt < 0.1 && self.hurtAt > 0 && range < MIND.guardRange && duel.time - this.guarded > MIND.guardEvery) {
      this.guarded = duel.time;
      begin('guard', MIND.guardTime);
    } else if (duel.time - this.flanked > MIND.flankTime && this.flank(duel, self, foe)) {
      this.flanked = duel.time;
      begin('flank', MIND.flankTime);
    }
  }

  /** While a partner is attacking, a place round to the side of you. Null if there is nobody to play off, or it is there already. */
  private flank(duel: Duel, self: Robot, foe: Target): Vec2 | null {
    if (duel.freeForAll || !FLANKERS.includes(self.rig.id) || !self.mind!.temper) return null;
    const lead = duel.robots.find((r) => r !== self && r.team === self.team && !r.dead && !r.out && COMMITTED.has(r.intent));
    if (!lead) return null;
    const front = headingOf(lead.pos.x - foe.pos.x, lead.pos.z - foe.pos.z);
    const mine = wrapAngle(headingOf(self.pos.x - foe.pos.x, self.pos.z - foe.pos.z) - front);
    if (this.act !== 'flank' && Math.abs(mine) > 70 * DEG) return null;
    const side = mine >= 0 ? 1 : -1;
    // Either side will do if the near one is against the wall.
    const spots = [side, -side].map((s) => {
      const f = forward(front + s * MIND.flankDeg * DEG);
      const raw = { x: foe.pos.x + f.x * MIND.flankRange, z: foe.pos.z + f.z * MIND.flankRange };
      const at = clampInside(raw, 1.6, duel.zone);
      return { at, lost: Math.hypot(at.x - raw.x, at.z - raw.z) };
    });
    return (spots[0]!.lost > 2 && spots[1]!.lost < spots[0]!.lost ? spots[1]! : spots[0]!).at;
  }
}
