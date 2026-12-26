import { CHAMPION_AI as CH, CRANE_AI as CR, CANNON, HARVESTER_AI as HV, TRAILER_AI as TL, TRAIN_AI as TR } from '../config/tuning';
import { BossCharge, Impatience, bearingTo, breakAway, circle, driveTo, leadHeading, turnSlowly, type Controller, type Target } from './ai';
import { idleCommand, type Command } from './drive';
import type { Duel } from './duel';
import { DEG, forward } from './math';
import type { Robot } from './robot';
import { clampInside } from './rules';
import { USE } from './thief';

const gapTo = (self: Robot, foe: Target): number => Math.hypot(foe.pos.x - self.pos.x, foe.pos.z - self.pos.z);

/**
 * Keeps its distance and drops things on you. Every drop is marked on the floor first.
 * Hug it and it swings its counterweight round. Its hoist works the magnet, its winch the pace.
 */
export class CraneAI implements Controller {
  private state: 'keep' | 'drop' | 'spinwarn' | 'spin' | 'recover' | 'charge' | 'break' = 'keep';
  private charge = new BossCharge();
  private t = 0;
  private hugged = 0;
  private salvo = 0;
  private left = 0;
  private next = 0;
  private busy = 0;

  private enter(state: CraneAI['state']): void {
    this.state = state;
    this.t = 0;
  }

  think(duel: Duel, self: Robot, foe: Target, dt: number): Command {
    this.t += dt;
    const cmd = idleCommand();
    const hoist = self.has('hoist');
    const winch = self.has('winch');
    const range = gapTo(self, foe);
    const bearing = bearingTo(self, foe.pos);
    self.chargeLine = null;
    self.whirl = this.state === 'spinwarn' || this.state === 'spin' ? { on: this.state === 'spin', radius: CR.spinRadius, damage: CR.spinDamage } : null;

    // Counted while it rests as well, so working on it in the open has to end some time.
    if (this.state === 'keep' || this.state === 'recover') this.hugged = range < CR.hug ? this.hugged + dt * (this.state === 'keep' ? 1 : 0.4) : 0;
    switch (this.state) {
      case 'keep': {
        self.intent = 'circle';
        circle(duel, self, foe, CR.range, 0.9, cmd, this.salvo % 2 ? 1 : -1);
        if (duel.time < CR.openingGrace) break;
        if (!hoist && !winch) {
          if (this.t > CR.wait && range > 3 && Math.abs(bearing) < 25 * DEG && duel.clear(self.pos, foe.pos)) {
            this.charge.begin();
            this.enter('charge');
          } else if (this.t > CR.wait) {
            if (range > 3) turnSlowly(self, bearing, cmd, 110, 0.2);
            else breakAway(duel, self, foe, cmd);
          }
          break;
        }
        if (this.hugged > CR.patience) {
          this.hugged = 0;
          this.enter('spinwarn');
        } else if (this.t > (winch ? CR.wait : CR.slowWait) && duel.mayAttack(self)) {
          this.salvo++;
          const lure = hoist && (!winch || this.salvo % 2 === 0);
          const rage = self.hp / self.rig.hp < HV.rage;
          this.left = lure ? 0 : winch ? (rage ? 3 : 2) : 1;
          this.next = 0;
          this.busy = CR.warn;
          if (lure) {
            duel.drop(self, 'magnet', this.ahead(duel, foe, 0.5), CR.magnetWarn);
            self.intent = 'lure';
            this.busy = CR.magnetWarn + CR.pull;
          }
          this.enter('drop');
        }
        break;
      }
      case 'drop':
        if (self.intent !== 'lure') self.intent = 'lift';
        turnSlowly(self, bearing, cmd, 60);
        if (this.left > 0 && this.t >= this.next) {
          this.left--;
          this.next += CR.gap;
          // Where you are, then where you are going, so standing still and driving straight on both fail.
          duel.drop(self, 'wreck', this.ahead(duel, foe, this.left % 2 ? 0.15 : 0.8), CR.warn);
          this.busy = this.t + CR.warn;
        }
        if (!this.left && this.t >= this.busy) this.enter('recover');
        break;
      case 'spinwarn':
        self.intent = 'spinwarn';
        if (this.t >= CR.spinWarn) this.enter('spin');
        break;
      case 'spin':
        self.intent = 'whirl';
        if (this.t >= CR.spin) this.enter('recover');
        break;
      case 'recover':
        self.intent = 'recover';
        if (this.t >= CR.recover) this.enter('keep');
        break;
      case 'charge':
        if (this.charge.step(duel, self, foe, cmd, dt)) this.enter('break');
        break;
      case 'break':
        breakAway(duel, self, foe, cmd);
        if (this.t >= HV.breakTime) this.enter('keep');
        break;
    }
    return cmd;
  }

  private ahead(duel: Duel, foe: Target, time: number) {
    return clampInside({ x: foe.pos.x + foe.vel.x * time, z: foe.pos.z + foe.vel.z * time }, 0.8, duel.zone);
  }
}

/** The cab. It circles, lines up and charges with everything it has in tow. The less it pulls, the quicker and barer it is. */
export class TrainAI implements Controller {
  private state: 'tour' | 'line' | 'charge' = 'tour';
  private charge = new BossCharge();
  private impatience = new Impatience();
  private t = 0;
  private side = 1;
  private trailers = -1;

  private enter(state: TrainAI['state']): void {
    this.state = state;
    this.t = 0;
  }

  think(duel: Duel, self: Robot, foe: Target, dt: number): Command {
    this.t += dt;
    const cmd = idleCommand();
    const n = duel.robots.filter((r) => r.tow && !r.dead && !r.out).length;
    if (n !== this.trailers) {
      this.trailers = n;
      const a = TR.armor[n]!;
      self.rig = { ...self.rig, maxSpeed: TR.speed[n]!, armor: { front: a, left: a, right: a, rear: a } };
    }
    self.chargeLine = null;
    const range = gapTo(self, foe);
    const bearing = bearingTo(self, foe.pos);
    switch (this.state) {
      case 'tour':
        self.intent = 'circle';
        circle(duel, self, foe, TR.range, 1, cmd, this.side);
        if (duel.time > TR.openingGrace && (this.t > TR.wait[n]! || this.impatience.kept(range, dt))) this.enter('line');
        break;
      case 'line':
        self.intent = 'approach';
        driveTo(self, clampInside(foe.pos, 1.5, duel.zone), cmd, range > 5 ? 0.9 : 0.35);
        // Right in front of its bumper there is no room to charge: drive on round and try again.
        if (this.t > 2.5 || range < 2.6) {
          this.side = -this.side;
          this.enter('tour');
        } else if (Math.abs(bearing) < 20 * DEG && duel.clear(self.pos, foe.pos) && duel.mayAttack(self)) {
          this.charge.begin();
          this.enter('charge');
        }
        break;
      case 'charge':
        if (this.charge.step(duel, self, foe, cmd, dt)) {
          this.side = -this.side;
          this.enter('tour');
        }
        break;
    }
    return cmd;
  }
}

/** A wagon steers nothing. It shoots from its roof or leaves mines behind. */
export class TrailerAI implements Controller {
  private state: 'ride' | 'aim' | 'fire' | 'reload' = 'ride';
  private t = 0;
  private wait: number = TL.first;
  private line = 0;
  private laid = 0;

  private enter(state: TrailerAI['state']): void {
    this.state = state;
    this.t = 0;
  }

  think(duel: Duel, self: Robot, foe: Target, dt: number): Command {
    this.t += dt;
    const cmd = idleCommand();
    self.intent = 'idle';
    if (self.has('mines') && duel.time > TL.first && (this.laid += dt) > TL.mineEvery) {
      this.laid = 0;
      duel.layMine(self);
    }
    const gun = self.find('cannon');
    if (!gun) return cmd;
    if (this.state === 'ride') {
      const range = gapTo(self, foe);
      cmd.aim = leadHeading(self, foe);
      if (this.t > this.wait && range > 2 && range < CANNON.range - 2 && duel.clear(self.pos, foe.pos) && duel.mayAttack(self)) this.enter('aim');
    } else if (this.state === 'aim') {
      const locked = this.t >= TL.warn - TL.lock;
      if (!locked) this.line = leadHeading(self, foe);
      cmd.aim = this.line;
      self.intent = locked ? 'aimlock' : 'aim';
      if (this.t >= TL.warn) this.enter('fire');
    } else if (this.state === 'fire') {
      self.intent = 'fire';
      cmd.aim = this.line;
      cmd.fire = CANNON.magazine - gun.ammo < TL.burst;
      if (!cmd.fire || this.t > 1.4) this.enter('reload');
    } else {
      self.intent = 'reload';
      if (this.t >= TL.reload) {
        gun.ammo = CANNON.magazine;
        this.wait = TL.wait;
        this.enter('ride');
      }
    }
    return cmd;
  }
}

/** Drives like a person: comes in to where its weapon works, gets out again, and charges when there is room. The weapons themselves are worked by `ThiefAI`. */
export class ChampionAI implements Controller {
  private state: 'stalk' | 'charge' | 'break' = 'stalk';
  private charge = new BossCharge();
  private impatience = new Impatience();
  private t = 0;
  private near = 0;
  private side = 1;

  private enter(state: ChampionAI['state']): void {
    this.state = state;
    this.t = 0;
  }

  think(duel: Duel, self: Robot, foe: Target, dt: number): Command {
    this.t += dt;
    const cmd = idleCommand();
    const range = gapTo(self, foe);
    const bearing = bearingTo(self, foe.pos);
    self.chargeLine = null;
    const reach = self.actions.filter((a) => a.part?.intact).map((a) => USE[a.part!.part]?.range ?? 3);
    const want = Math.min(...reach, 7) * 0.8;
    switch (this.state) {
      case 'stalk': {
        self.intent = 'approach';
        // Straight at you from afar, round your side up close.
        if (range > want + 1.6) driveTo(self, clampInside({ x: foe.pos.x + foe.vel.x * 0.25, z: foe.pos.z + foe.vel.z * 0.25 }, 1.2, duel.zone), cmd, 1);
        else circle(duel, self, foe, want, 0.75, cmd, this.side);
        this.near = range < 2.7 ? this.near + dt : 0;
        if (this.near > CH.patience) {
          this.near = 0;
          this.side = -this.side;
          this.enter('break');
          break;
        }
        const every = self.rig.spikes || !reach.length ? CH.chargeEvery / 2 : self.hp / self.rig.hp < HV.rage ? CH.chargeEvery * 0.65 : CH.chargeEvery;
        const due = duel.time > CH.openingGrace && (this.t > every || this.impatience.kept(range, dt));
        if (!due) break;
        if (range > 3.2 && duel.clear(self.pos, foe.pos)) {
          turnSlowly(self, bearing, cmd, 170, 0.3);
          if (Math.abs(bearing) < 20 * DEG && duel.mayAttack(self)) {
            this.charge.begin();
            this.enter('charge');
          }
        } else if (range <= 3.2) breakAway(duel, self, foe, cmd);
        break;
      }
      case 'charge':
        if (this.charge.step(duel, self, foe, cmd, dt)) this.enter('stalk');
        break;
      case 'break':
        breakAway(duel, self, foe, cmd);
        if (this.t >= CH.breakTime) this.enter('stalk');
        break;
    }
    return cmd;
  }
}

/** Where a wagon belongs this step: straight behind its hitch, wherever that has gone. */
export function follow(self: Robot, lead: { x: number; z: number; heading: number; half: number }, dt: number): { vx: number; vz: number; omega: number } {
  const f = forward(lead.heading);
  const hitch = { x: lead.x - f.x * (lead.half + TL.bar), z: lead.z - f.z * (lead.half + TL.bar) };
  const dx = hitch.x - self.pos.x;
  const dz = hitch.z - self.pos.z;
  const d = Math.hypot(dx, dz) || 1;
  const pull = d - self.rig.half.z - TL.bar;
  const speed = Math.min(Math.abs(pull) / dt, TL.catchUp) * Math.sign(pull);
  const turn = Math.max(-TL.turn, Math.min(TL.turn, bearingTo(self, hitch) / dt));
  return { vx: (dx / d) * speed, vz: (dz / d) * speed, omega: turn };
}
