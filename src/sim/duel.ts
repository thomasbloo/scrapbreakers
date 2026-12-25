import {
  ARENA, BLADE, BODY, BOOST_BUFFER, CANNON, COIL, CONTACT, MAGNET, MATCH, MINE, PRESS_BUFFER, RIGS, SHOVE, SIM, SPIKES, WALL,
  type PlayerRigId, type RigDef,
} from '../config/tuning';
import { ENEMY_LOADOUTS, PART_RULES, SAW, STOCK, fitRig, strip, type EnemyId, type Fitting, type Mount, type PartId } from '../config/parts';
import { RammerAI, SidewinderAI, type Controller } from './ai';
import { idleAction, idleCommand, stepDrive, type ActionInput, type Command } from './drive';
import { DEG, clamp, forward, headingOf, makeRng, wrapAngle, type Vec2 } from './math';
import { MOUNT_YAW, PhysicsWorld, mountOffset, type Contact } from './physics';
import { Robot, type RobotPart } from './robot';
import {
  bodyCheckDamage, clampInside, hitSide, insideMargin, isFlank, spikeDamage, spikesBite, wallDamage, zoneScale, type HitSide,
} from './rules';

export type WeaponId = 'blade' | 'spikes' | 'saw' | 'cannon' | 'piston' | 'mine' | 'arc' | 'body' | 'wall' | 'zone';

/** Hits by touch, which are what charges an arc coil. The arc itself is not one, so it can never feed itself. */
const CONTACT_HITS: ReadonlySet<WeaponId> = new Set<WeaponId>(['blade', 'spikes', 'saw', 'piston', 'body']);

export interface HitInfo {
  target: 0 | 1;
  /** Who caused it. Null for walls and the overtime zone. */
  source: 0 | 1 | null;
  weapon: WeaponId;
  damage: number;
  point: Vec2;
  /** Direction the force travels through the target. */
  dir: Vec2;
  side: HitSide;
  /** Spikes that landed on a side or the rear for extra damage. */
  flank: boolean;
  /** Equipment that took the hit, with the full damage it absorbed. */
  part: { id: PartId; damage: number } | null;
  /** Closing speed for collisions. */
  speed: number;
  time: number;
}

export type SimEvent =
  | { type: 'count'; value: number }
  | { type: 'start' }
  | { type: 'hit'; hit: HitInfo }
  | { type: 'partBroken'; robot: 0 | 1; part: PartId; mount: Mount; at: Vec2 }
  | { type: 'thud'; point: Vec2; normal: Vec2; speed: number }
  | { type: 'slash'; robot: 0 | 1 }
  | { type: 'shove'; robot: 0 | 1; landed: boolean }
  | { type: 'pull'; robot: 0 | 1 }
  | { type: 'mine'; at: Vec2 }
  | { type: 'blast'; at: Vec2 }
  | { type: 'arc'; from: Vec2; to: Vec2 }
  | { type: 'boost'; robot: 0 | 1 }
  | { type: 'shot'; robot: 0 | 1; from: Vec2; heading: number; aimed: boolean }
  | { type: 'shotEnd'; point: Vec2; wall: boolean }
  | { type: 'reload'; robot: 0 | 1 }
  | { type: 'denied'; robot: 0 | 1; reason: 'range' | 'arc' | 'boost' }
  | { type: 'overtime' }
  | { type: 'ko'; robot: 0 | 1 }
  | { type: 'result'; result: DuelResult };

export interface Projectile { id: number; owner: 0 | 1; pos: Vec2; prev: Vec2; dir: Vec2; travelled: number; aimed: boolean }

export interface Mine { id: number; owner: 0 | 1; pos: Vec2; age: number }

export interface WeaponTally { hits: number; damage: number }

export interface DuelResult {
  winner: 0 | 1 | null;
  by: 'knockout' | 'decision';
  time: number;
  hp: [number, number];
  /** Damage received by each robot, keyed by weapon. */
  taken: [Partial<Record<WeaponId, WeaponTally>>, Partial<Record<WeaponId, WeaponTally>>];
  /** Hardest collision that hurt the enemy, if any. */
  bestImpact: { damage: number; speed: number } | null;
  /** The hit that ended it, for each destroyed robot. */
  finalHit: [HitInfo | null, HitInfo | null];
  /** Enemy equipment at the instant the fight was decided. Later debris cannot change it. */
  salvage: { part: PartId; intact: boolean }[];
}

export type Phase = 'countdown' | 'fight' | 'ko' | 'over';

export interface DuelOptions {
  seed?: number;
  countdown?: number;
  enemy?: Controller;
  enemyRig?: EnemyId;
  /** Give the enemy breakable, targetable equipment. Off for the single duel. */
  salvage?: boolean;
  /** Which gear the enemy brings. Defaults to its first loadout. */
  enemyParts?: Fitting[];
  enemyHp?: number;
  playerHp?: number;
  /** Everything on the player's rig. Defaults to its stock gear. */
  playerFittings?: Fitting[];
}

/** A complete, self-contained 1v1. Restarting means building a new one. */
export class Duel {
  phase: Phase = 'countdown';
  /** Fight clock in seconds. */
  time = 0;
  countdown: number;
  robots: [Robot, Robot];
  projectiles: Projectile[] = [];
  mines: Mine[] = [];
  result: DuelResult | null = null;
  lastHit: HitInfo | null = null;
  readonly rng: () => number;
  readonly physics = new PhysicsWorld();

  private events: SimEvent[] = [];
  private enemy: Controller;
  private pairArmed = true;
  private pairCooldown = 0;
  private koTime = 0;
  private nextProjectile = 1;
  private zoneHit: [number, number] = [0, 0];
  private taken: DuelResult['taken'] = [{}, {}];
  private finalHit: DuelResult['finalHit'] = [null, null];
  private bestImpact: DuelResult['bestImpact'] = null;
  private overtimeAnnounced = false;
  private disposed = false;

  constructor(playerRig: PlayerRigId, options: DuelOptions = {}) {
    this.rng = makeRng(options.seed ?? 1);
    this.countdown = options.countdown ?? MATCH.countdown;
    const foeId = options.enemyRig ?? 'rammer';
    this.enemy = options.enemy ?? (foeId === 'sidewinder' ? new SidewinderAI() : new RammerAI());
    const make = (rig: RigDef, index: 0 | 1, fittings: Fitting[], breakable: boolean) => {
      const s = index === 0 ? -1 : 1;
      const hull = this.physics.addHull(rig, s * ARENA.spawnX, 0, -s * Math.PI / 2);
      for (const f of fittings) this.physics.addPart(hull, rig, f);
      return new Robot(rig, index, hull, fittings, breakable);
    };
    const gear = options.playerFittings ?? STOCK[playerRig];
    const foeRig = { ...RIGS[foeId], hp: options.enemyHp ?? RIGS[foeId].hp };
    this.robots = [
      make(fitRig(playerRig, gear), 0, gear, false),
      make(foeRig, 1, options.salvage ? options.enemyParts ?? ENEMY_LOADOUTS[foeId][0]! : [], true),
    ];
    if (options.playerHp !== undefined) this.robots[0].hp = Math.min(options.playerHp, this.robots[0].rig.hp);
    if (this.countdown <= 0) this.phase = 'fight';
    else this.events.push({ type: 'count', value: Math.ceil(this.countdown) });
  }

  get player(): Robot { return this.robots[0]; }
  get foe(): Robot { return this.robots[1]; }
  get zone(): number { return zoneScale(this.time); }

  drainEvents(): SimEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.physics.dispose();
  }

  /** Advance exactly one fixed step. */
  step(playerCommand: Command): void {
    for (const r of this.robots) r.prev = { ...r.pos, heading: r.heading };
    if (this.phase === 'over') return;
    if (this.phase === 'countdown') {
      this.stepCountdown();
      return;
    }
    const dt = SIM.dt;
    const live = this.phase === 'fight';
    if (live) this.time += dt;

    const commands: [Command, Command] = live
      ? [{ ...playerCommand }, this.enemy.think(this, this.robots[1], this.robots[0], dt)]
      : [idleCommand(), idleCommand()];

    for (const r of this.robots) this.tickTimers(r, dt);
    for (const r of this.robots) this.act(r, commands[r.index]);

    // Contact speed is sampled here, before the solver removes it.
    const before = this.robots.map((r) => {
      const v = stepDrive({ ...r, vx: r.vel.x, vz: r.vel.z, boosting: r.boosting }, commands[r.index], r.rig, dt);
      r.hull.setVelocity(v.vx, v.vz, v.omega);
      return { x: v.vx, z: v.vz };
    }) as [Vec2, Vec2];
    this.physics.step();
    for (const r of this.robots) r.readBody();

    this.resolveHullContact(before, live, dt);
    for (const r of this.robots) this.resolveWallContact(r, before[r.index], live);
    for (const r of this.robots) this.stepParts(r, live, dt);
    this.stepProjectiles(live, dt);
    this.stepMines(live, dt);

    if (live) {
      this.stepOvertime(dt);
      this.checkFinish();
    } else {
      this.koTime += dt;
      if (this.koTime >= MATCH.koLinger) this.finish();
    }
  }

  /** Skip the rest of the knockout animation. Ignores taps left over from the fight. */
  skipKnockout(): void {
    if (this.phase === 'ko' && this.koTime > 0.45) this.finish();
  }

  private finish(): void {
    this.phase = 'over';
    if (this.result) this.events.push({ type: 'result', result: this.result });
  }

  private stepCountdown(): void {
    const was = Math.ceil(this.countdown - 1e-6);
    this.countdown -= SIM.dt;
    const now = Math.ceil(this.countdown - 1e-6);
    if (this.countdown <= 1e-6) {
      this.countdown = 0;
      this.phase = 'fight';
      this.events.push({ type: 'start' });
    } else if (now !== was) {
      this.events.push({ type: 'count', value: now });
    }
  }

  private tickTimers(r: Robot, dt: number): void {
    const down = (v: number) => Math.max(0, v - dt);
    r.boostLeft = down(r.boostLeft);
    r.boostCooldown = down(r.boostCooldown);
    r.stagger = down(r.stagger);
    r.boostBuffer = down(r.boostBuffer);
    r.wallCooldown = down(r.wallCooldown);
    for (const p of r.parts) {
      p.cooldown = down(p.cooldown);
      p.buffer = down(p.buffer);
      if (p.reload > 0) {
        p.reload = down(p.reload);
        if (p.reload === 0) p.ammo = CANNON.magazine;
      }
    }
    if (r.wasBoosting && !r.boosting) this.dropMine(r);
    r.wasBoosting = r.boosting;
  }

  private act(r: Robot, cmd: Command): void {
    if (cmd.boost) {
      r.boostBuffer = BOOST_BUFFER;
      if (r.boostCooldown > BOOST_BUFFER) this.events.push({ type: 'denied', robot: r.index, reason: 'boost' });
    }

    if (r.boostBuffer > 0 && r.boostCooldown <= 1e-6) {
      r.boostBuffer = 0;
      r.boostLeft = r.rig.boost.duration;
      r.boostCooldown = r.rig.boost.cooldown;
      this.events.push({ type: 'boost', robot: r.index });
    }

    const inputs: ActionInput[] = [cmd, cmd.second ?? idleAction()];
    r.handbrake = r.actions.some((a, i) => a.kind === 'handbrake' && inputs[i]?.hold);
    r.actions.forEach((a, i) => {
      if (a.part && inputs[i]) this.operate(r, a.part, inputs[i]);
    });
    cmd.hold = r.handbrake;
  }

  private operate(r: Robot, p: RobotPart, input: ActionInput): void {
    if (input.attack) p.buffer = PRESS_BUFFER;
    if (p.part === 'cannon') {
      this.stepGun(r, p, input);
      return;
    }
    if (p.buffer <= 0 || p.cooldown > 1e-6) return;
    p.buffer = 0;
    if (p.part === 'magnet' && this.gap(r) > MAGNET.range) {
      this.events.push({ type: 'denied', robot: r.index, reason: 'range' });
      return;
    }
    p.active = 0;
    p.landed = false;
    p.cooldown = p.part === 'swing' ? BLADE.cooldown : p.part === 'piston' ? SHOVE.cooldown : MAGNET.cooldown;
    if (p.part === 'swing') this.events.push({ type: 'slash', robot: r.index });
    if (p.part === 'magnet') this.events.push({ type: 'pull', robot: r.index });
  }

  private gap(r: Robot): number {
    const foe = this.robots[1 - r.index];
    return Math.hypot(foe.pos.x - r.pos.x, foe.pos.z - r.pos.z);
  }

  /** Closest heading a gun can actually point to. A side mount cannot fire through its own hull. */
  static gunHeading(r: Robot, p: Fitting, wanted: number): number {
    if (p.mount === 'roof') return wanted;
    const centre = r.heading + MOUNT_YAW[p.mount];
    const half = (CANNON.sideArcDeg / 2) * DEG;
    return centre + clamp(wrapAngle(wanted - centre), -half, half);
  }

  /** Where shots leave from: the turret centre, or just inside the hull on a side mount. */
  static gunBase(r: Robot, p: Fitting): Vec2 {
    if (p.mount === 'roof') return { ...r.pos };
    const n = forward(r.heading + MOUNT_YAW[p.mount]);
    return { x: r.pos.x + n.x * r.rig.half.x * 0.8, z: r.pos.z + n.z * r.rig.half.x * 0.8 };
  }

  private stepGun(r: Robot, p: RobotPart, input: ActionInput): void {
    p.aiming = input.aim !== null;
    p.turret = Duel.gunHeading(r, p, input.aim ?? p.turret);
    // Half a step of slack rounds the 0.32 s interval to the nearest tick.
    if (p.cooldown > SIM.dt / 2 || p.reload > 0 || p.ammo <= 0) return;

    if (p.buffer > 0) {
      p.buffer = 0;
      const heading = this.autoAim(r, p);
      if (typeof heading === 'string') {
        this.events.push({ type: 'denied', robot: r.index, reason: heading });
        return;
      }
      p.turret = heading;
      this.shoot(r, p, false);
    } else if (input.fire && input.aim !== null) {
      this.shoot(r, p, true);
    }
  }

  /** Heading to the enemy if it can be hit from here, else the reason it cannot. */
  private autoAim(r: Robot, p: RobotPart): number | 'range' | 'arc' {
    const foe = this.robots[1 - r.index];
    const from = Duel.gunBase(r, p);
    const dx = foe.pos.x - from.x;
    const dz = foe.pos.z - from.z;
    const dist = Math.hypot(dx, dz);
    if (foe.dead || dist > CANNON.range + 0.01) return 'range';
    if (dist > 1e-3 && this.physics.rayWall(from, { x: dx / dist, z: dz / dist }, dist)) return 'range';
    const heading = headingOf(dx, dz);
    return Math.abs(wrapAngle(heading - Duel.gunHeading(r, p, heading))) > 1e-3 ? 'arc' : heading;
  }

  private shoot(r: Robot, p: RobotPart, aimed: boolean): void {
    const dir = forward(p.turret);
    // Start the sweep inside the hull so point-blank targets are not skipped.
    const base = Duel.gunBase(r, p);
    this.projectiles.push({
      id: this.nextProjectile++, owner: r.index, pos: { ...base }, prev: { ...base }, dir, travelled: 0, aimed,
    });
    p.ammo -= 1;
    p.cooldown = CANNON.interval;
    this.pushRobot(r, { x: -dir.x, z: -dir.z }, CANNON.recoil);
    this.events.push({
      type: 'shot', robot: r.index, heading: p.turret, aimed,
      from: { x: base.x + dir.x * CANNON.muzzle, z: base.z + dir.z * CANNON.muzzle },
    });
    if (p.ammo === 0) {
      p.reload = CANNON.reload;
      this.events.push({ type: 'reload', robot: r.index });
    }
  }

  private pushRobot(r: Robot, dir: Vec2, speed: number, spin = 0): void {
    r.vel = { x: r.vel.x + dir.x * speed, z: r.vel.z + dir.z * speed };
    r.omega += spin;
    r.hull.setVelocity(r.vel.x, r.vel.z, r.omega);
  }

  private resolveHullContact(before: [Vec2, Vec2], live: boolean, dt: number): void {
    this.pairCooldown = Math.max(0, this.pairCooldown - dt);
    const [a, b] = this.robots;
    const c = this.physics.hullContact(a.hull, b.hull);
    if (!c) {
      this.pairArmed = true;
      return;
    }
    if (c.distance > CONTACT.touch || !this.pairArmed) return;
    this.pairArmed = false;
    if (this.pairCooldown > 0 || !live) return;

    const n = c.normal; // from a to b
    const closing = (before[0].x - before[1].x) * n.x + (before[0].z - before[1].z) * n.z;
    if (closing < BODY.minClosing) return;
    this.pairCooldown = BODY.pairCooldown;

    // A running saw cuts instead of thumping: its own ticks do the damage.
    const sawing = [a.partAt(c.mountA), b.partAt(c.mountB)].some((p, i) => p?.part === 'saw' && this.robots[i]!.sawRunning);
    if (sawing && closing < SAW.breakSpeed) return;

    const bite: [boolean, boolean] = [this.bites(a, b, c, 1), this.bites(b, a, c, -1)];
    for (const r of this.robots) {
      r.lastImpactAt = this.time;
      r.boostLeft = 0;
      r.stagger = Math.max(r.stagger, BODY.stagger);
    }
    for (const target of this.robots) {
      const source = this.robots[1 - target.index];
      const s = target.index === 1 ? 1 : -1;
      const dir = { x: n.x * s, z: n.z * s };
      const spiked = bite[source.index];
      const flank = spiked && isFlank(target.heading, { x: -dir.x, z: -dir.z });
      const scale = source.rig.spikeScale[flank ? 'flank' : 'front'];
      const bonus = spiked ? Math.round(spikeDamage(closing) * scale) : 0;
      const damage = bodyCheckDamage(closing, target.rig.mass, source.rig.mass) + bonus;
      const part = target.partAt(target.index === 0 ? c.mountA : c.mountB);
      this.damage(target, source.index, spiked ? 'spikes' : 'body', damage, c.point, dir, closing, { flank: flank && scale > 1, part });
      if (spiked) {
        this.pushRobot(target, dir, SPIKES.shove * clamp(source.rig.mass / target.rig.mass, 0.6, 1.6));
        target.stagger = SPIKES.stagger;
      }
    }
  }

  private bites(self: Robot, foe: Robot, c: Contact, sign: 1 | -1): boolean {
    return self.rig.spikes && !self.dead && spikesBite(
      self.heading,
      { x: foe.pos.x - self.pos.x, z: foe.pos.z - self.pos.z },
      { x: c.normal.x * sign, z: c.normal.z * sign },
    );
  }

  private resolveWallContact(r: Robot, before: Vec2, live: boolean): void {
    const c = this.physics.wallContact(r.hull);
    if (!c) {
      r.wall = null;
      r.wallArmed = true;
      return;
    }
    r.wall = c.distance <= CONTACT.release ? { x: -c.normal.x, z: -c.normal.z } : null;
    if (c.distance > CONTACT.touch || !r.wallArmed) return;
    r.wallArmed = false;
    if (r.wallCooldown > 0) return;
    const speed = before.x * c.normal.x + before.z * c.normal.z;
    if (speed < 2.5) return;
    r.wallCooldown = WALL.cooldown;
    const away = { x: -c.normal.x, z: -c.normal.z };
    this.events.push({ type: 'thud', point: c.point, normal: away, speed });
    if (speed <= WALL.minSpeed) return;
    r.lastImpactAt = this.time;
    r.boostLeft = 0;
    r.stagger = Math.max(r.stagger, WALL.stagger);
    if (live) this.damage(r, null, 'wall', wallDamage(speed), c.point, away, speed);
  }

  /** Blade angle within its own arc: from minus half to plus half of it. */
  static bladeAngle(slashTime: number): number {
    const half = (BLADE.arcDeg / 2) * DEG;
    return -half + 2 * half * clamp((slashTime - BLADE.windup) / BLADE.sweep, 0, 1);
  }

  /** The same angle measured from the nose. Side arms sweep nose to tail, so left and right mirror each other. */
  static swingAngle(mount: Mount, slashTime: number): number {
    const a = Duel.bladeAngle(slashTime);
    return MOUNT_YAW[mount] + (mount === 'right' ? -a : a);
  }

  private stepParts(r: Robot, live: boolean, dt: number): void {
    for (const p of r.parts) {
      if (!p.intact) continue;
      if (p.part === 'swing') this.stepSlash(r, p, live, dt);
      else if (p.part === 'saw') this.stepSaw(r, p, live);
      else if (p.part === 'piston') this.stepShove(r, p, live, dt);
      else if (p.part === 'magnet') this.stepMagnet(r, p, live, dt);
    }
  }

  /**
   * Where the line between two robots meets the target. The sweep always comes
   * from the same hand, so its first touch would clip a corner part even from a
   * clean flank. Cutting the side that faces you makes position decide instead.
   */
  private facingPoint(from: Robot, to: Robot): Vec2 {
    const d = { x: to.pos.x - from.pos.x, z: to.pos.z - from.pos.z };
    const l = Math.hypot(d.x, d.z) || 1;
    const ray = this.physics.rayHull(from.pos, { x: d.x / l, z: d.z / l }, l, to.hull);
    return ray?.point ?? to.pos;
  }

  private stepSlash(r: Robot, p: RobotPart, live: boolean, dt: number): void {
    if (p.active < 0) return;
    const t0 = p.active;
    p.active += dt;
    if (p.active > BLADE.windup && !p.landed && live) {
      const foe = this.robots[1 - r.index];
      const a0 = Duel.swingAngle(p.mount, t0);
      const a1 = Duel.swingAngle(p.mount, p.active);
      const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (3 * DEG)));
      const turn = p.mount === 'right' ? -1 : 1;
      // Sweep the wedge covered this step. First contact ends the search.
      for (let i = 0; i <= n; i++) {
        const angle = r.heading + a0 + ((a1 - a0) * i) / n;
        const hit = this.physics.rayHull(r.pos, forward(angle), BLADE.reach, foe.hull);
        if (!hit) continue;
        p.landed = true;
        const tip = { x: Math.cos(angle) * turn, z: -Math.sin(angle) * turn };
        const at = foe.parts.length ? this.facingPoint(r, foe) : hit.point;
        const part = foe.partAt(hitSide(foe.pos, foe.heading, at));
        this.damage(foe, r.index, 'blade', BLADE.damage, at, tip, 0, { part });
        this.pushRobot(foe, tip, BLADE.push * (10 / foe.rig.mass), 1.5 * turn);
        foe.stagger = Math.max(foe.stagger, BLADE.stagger);
        break;
      }
    }
    if (p.active >= BLADE.windup + BLADE.sweep - 1e-6) p.active = -1;
  }

  /** Saws bite at a fixed interval while they touch, never once per rendered frame. */
  private stepSaw(r: Robot, p: RobotPart, live: boolean): void {
    const foe = this.robots[1 - r.index];
    const c = r.sawRunning && !r.dead && live ? this.physics.partContact(r.hull, p.mount, foe.hull) : null;
    p.biting = !!c && c.distance <= SAW.reach;
    if (!c || !p.biting) return;
    this.gripWith(r, foe, SIM.dt);
    if (p.cooldown > SIM.dt / 2) return;
    p.cooldown = SAW.interval;
    this.damage(foe, r.index, 'saw', SAW.damage, c.point, c.normal, 0, { part: foe.partAt(c.mountB) });
  }

  /** One launch per press, against whatever is nearest in a narrow cone ahead. */
  private stepShove(r: Robot, p: RobotPart, live: boolean, dt: number): void {
    if (p.active < 0) return;
    p.active += dt;
    if (p.active >= SHOVE.windup && !p.landed) {
      p.landed = true;
      const foe = this.robots[1 - r.index];
      let best: { distance: number; point: Vec2; mount: Mount | null } | null = null;
      for (let i = -4; i <= 4; i++) {
        const hit = this.physics.rayHull(r.pos, forward(r.heading + (i / 4) * SHOVE.halfArcDeg * DEG), SHOVE.reach, foe.hull);
        if (hit && (!best || hit.distance < best.distance)) best = hit;
      }
      this.events.push({ type: 'shove', robot: r.index, landed: !!best });
      if (best && live) {
        const dx = foe.pos.x - r.pos.x;
        const dz = foe.pos.z - r.pos.z;
        const l = Math.hypot(dx, dz) || 1;
        const dir = { x: dx / l, z: dz / l };
        this.damage(foe, r.index, 'piston', SHOVE.damage, best.point, dir, 0, { part: foe.partAt(best.mount) });
        // Set the speed rather than add to it, so a charge is turned round instead of merely slowed.
        const speed = SHOVE.speed * clamp(11 / foe.rig.mass, 0.6, 1.25);
        this.pushRobot(foe, dir, Math.max(0, speed - (foe.vel.x * dir.x + foe.vel.z * dir.z)));
        this.pushRobot(r, { x: -dir.x, z: -dir.z }, SHOVE.recoil);
        foe.boostLeft = 0;
        foe.stagger = Math.max(foe.stagger, SHOVE.stagger);
        foe.lastImpactAt = this.time;
      }
    }
    if (p.active >= SHOVE.extended) p.active = -1;
  }

  private stepMagnet(r: Robot, p: RobotPart, live: boolean, dt: number): void {
    if (p.active < 0) return;
    p.active += dt;
    const foe = this.robots[1 - r.index];
    const gap = this.gap(r);
    if (live && !r.dead && gap <= MAGNET.range && gap > MAGNET.gap) {
      const dir = { x: (r.pos.x - foe.pos.x) / gap, z: (r.pos.z - foe.pos.z) / gap };
      const toward = foe.vel.x * dir.x + foe.vel.z * dir.z;
      this.pushRobot(foe, dir, clamp(MAGNET.speed - toward, 0, MAGNET.accel * dt));
      foe.stagger = Math.max(foe.stagger, 0.06);
    }
    if (p.active >= MAGNET.duration - 1e-6) p.active = -1;
  }

  private dropMine(r: Robot): void {
    if (!r.has('mines') || r.dead || this.phase !== 'fight') return;
    const f = forward(r.heading);
    const back = r.rig.half.z + 0.75;
    const pos = clampInside({ x: r.pos.x - f.x * back, z: r.pos.z - f.z * back }, 0.4);
    const own = this.mines.filter((m) => m.owner === r.index);
    // The oldest makes way, so the floor never fills up.
    if (own.length >= (r.index === 0 ? MINE.max : MINE.enemyMax)) this.mines.splice(this.mines.indexOf(own[0]!), 1);
    this.mines.push({ id: this.nextProjectile++, owner: r.index, pos, age: 0 });
    this.events.push({ type: 'mine', at: pos });
  }

  private stepMines(live: boolean, dt: number): void {
    this.mines = this.mines.filter((m) => {
      m.age += dt;
      if (m.age > MINE.life) return false;
      const target = this.robots[1 - m.owner]!;
      if (!live || m.age < MINE.arm || target.dead) return true;
      // Distance from the mine to the hull's footprint.
      const f = forward(target.heading);
      const dx = m.pos.x - target.pos.x;
      const dz = m.pos.z - target.pos.z;
      const along = Math.max(0, Math.abs(dx * f.x + dz * f.z) - target.rig.half.z);
      const across = Math.max(0, Math.abs(dx * f.z - dz * f.x) - target.rig.half.x);
      if (Math.hypot(along, across) > MINE.radius) return true;
      const l = Math.hypot(dx, dz) || 1;
      const dir = { x: -dx / l, z: -dz / l };
      this.events.push({ type: 'blast', at: m.pos });
      this.damage(target, m.owner, 'mine', MINE.damage, m.pos, dir, 0);
      this.pushRobot(target, dir, MINE.push * clamp(10 / target.rig.mass, 0.6, 1.3));
      target.boostLeft = 0;
      target.stagger = Math.max(target.stagger, MINE.stagger);
      target.lastImpactAt = this.time;
      return false;
    });
  }

  /** Every fourth hit by touch jumps to the enemy once. */
  private chargeCoil(source: Robot, target: Robot): void {
    const coil = source.find('coil');
    if (!coil) return;
    coil.charge += 1;
    if (coil.charge < COIL.every) return;
    coil.charge = 0;
    const dx = target.pos.x - source.pos.x;
    const dz = target.pos.z - source.pos.z;
    const l = Math.hypot(dx, dz) || 1;
    if (l > COIL.range) return;
    const to = this.facingPoint(source, target);
    this.events.push({ type: 'arc', from: { ...source.pos }, to });
    this.damage(target, source.index, 'arc', COIL.damage, to, { x: dx / l, z: dz / l }, 0);
  }

  /** Teeth drag both robots toward a shared velocity, unless one of them is boosting. */
  private gripWith(a: Robot, b: Robot, dt: number): void {
    const dx = b.vel.x - a.vel.x;
    const dz = b.vel.z - a.vel.z;
    if (a.boosting || b.boosting || Math.hypot(dx, dz) > SAW.breakSpeed) return;
    const k = 1 - Math.exp(-SAW.grip * dt);
    const share = b.rig.mass / (a.rig.mass + b.rig.mass);
    this.pushRobot(a, { x: dx, z: dz }, k * share);
    this.pushRobot(b, { x: -dx, z: -dz }, k * (1 - share));
  }

  private stepProjectiles(live: boolean, dt: number): void {
    this.projectiles = this.projectiles.filter((p) => {
      p.prev = { ...p.pos };
      const step = Math.min(CANNON.speed * dt, CANNON.range - p.travelled);
      const target = this.robots[1 - p.owner];
      const wall = this.physics.rayWall(p.pos, p.dir, step);
      const hull = this.physics.rayHull(p.pos, p.dir, step, target.hull);
      if (hull && (!wall || hull.distance <= wall.distance)) {
        if (live) {
          this.damage(target, p.owner, 'cannon', p.aimed ? CANNON.damage : CANNON.tapDamage, hull.point, p.dir, 0, { part: target.partAt(hull.mount) });
          this.pushRobot(target, p.dir, CANNON.push);
        }
        this.events.push({ type: 'shotEnd', point: hull.point, wall: false });
        return false;
      }
      if (wall) {
        this.events.push({ type: 'shotEnd', point: wall.point, wall: true });
        return false;
      }
      p.pos = { x: p.pos.x + p.dir.x * step, z: p.pos.z + p.dir.z * step };
      p.travelled += step;
      return p.travelled < CANNON.range - 1e-6;
    });
  }

  private stepOvertime(dt: number): void {
    if (this.time < MATCH.overtime) return;
    if (!this.overtimeAnnounced) {
      this.overtimeAnnounced = true;
      this.events.push({ type: 'overtime' });
    }
    const scale = this.zone;
    for (const r of this.robots) {
      r.outside = scale < 1 && insideMargin(r.pos, scale) < 0;
      if (!r.outside) continue;
      const amount = MATCH.zoneDps * dt;
      this.zoneHit[r.index] += amount;
      const len = Math.hypot(r.pos.x, r.pos.z) || 1;
      const hit = this.applyDamage(r, null, 'zone', amount, r.pos, { x: -r.pos.x / len, z: -r.pos.z / len }, 0);
      // Report in whole-HP ticks so feedback stays readable.
      if (this.zoneHit[r.index] >= 4) {
        this.events.push({ type: 'hit', hit: { ...hit, damage: this.zoneHit[r.index] } });
        this.zoneHit[r.index] = 0;
      }
    }
  }

  private damage(
    target: Robot, source: 0 | 1 | null, weapon: WeaponId, amount: number, point: Vec2, dir: Vec2, speed: number,
    extra: { flank?: boolean; part?: RobotPart | null } = {},
  ): void {
    if (amount <= 0) return;
    const hit = this.applyDamage(target, source, weapon, amount, point, dir, speed, extra.flank, extra.part);
    if (target.index === 1 && speed > 0 && (!this.bestImpact || hit.damage > this.bestImpact.damage)) {
      if (source === 0) this.bestImpact = { damage: hit.damage, speed };
    }
    this.events.push({ type: 'hit', hit });
    if (extra.part) this.checkPart(target, extra.part);
    if (source !== null && CONTACT_HITS.has(weapon)) this.chargeCoil(this.robots[source]!, target);
  }

  private checkPart(target: Robot, part: RobotPart): void {
    if (part.durability <= 1e-6) this.breakPart(target, part);
  }

  breakPart(target: Robot, part: RobotPart): void {
    if (!part.intact) return;
    part.intact = false;
    part.biting = false;
    const at = this.partPosition(target, part);
    this.physics.removePart(target.hull, part.mount);
    target.rig = strip(target.rig, part.part);
    this.events.push({ type: 'partBroken', robot: target.index, part: part.part, mount: part.mount, at });
  }

  partPosition(r: Robot, f: Fitting): Vec2 {
    const o = mountOffset(r.rig, f.mount);
    const n = forward(r.heading);
    const x = o.x + o.nx * 0.3;
    const z = o.z + o.nz * 0.3;
    return { x: r.pos.x + n.x * z + n.z * x, z: r.pos.z + n.z * z - n.x * x };
  }

  private applyDamage(
    target: Robot, source: 0 | 1 | null, weapon: WeaponId, amount: number, point: Vec2, dir: Vec2, speed: number, flank = false,
    part: RobotPart | null = null,
  ): HitInfo {
    const side = hitSide(target.pos, target.heading, point);
    const struck = part && Number.isFinite(part.durability) ? { id: part.part, damage: amount } : null;
    if (part && struck) {
      part.durability -= amount;
      amount *= PART_RULES.passThrough;
    }
    if (weapon !== 'zone' && target.partAt(side)?.part === 'plate') amount *= 1 - PART_RULES.plateReduction;

    const hit: HitInfo = {
      target: target.index, source, weapon, damage: amount, point, dir, speed, flank, time: this.time,
      side, part: struck,
    };
    const tally = (this.taken[target.index][weapon] ??= { hits: 0, damage: 0 });
    tally.hits += 1;
    tally.damage += amount;
    if (target.hp > 0 && target.hp - amount <= 1e-6) this.finalHit[target.index] = hit;
    target.hp = target.hp - amount <= 1e-6 ? 0 : target.hp - amount;
    this.lastHit = hit;
    return hit;
  }

  /** Runs once per step after all damage, so mutual destruction is a draw. */
  private checkFinish(): void {
    const [a, b] = this.robots;
    if (a.dead || b.dead) {
      this.conclude(a.dead && b.dead ? null : a.dead ? 1 : 0, 'knockout');
      for (const r of this.robots) if (r.dead) this.events.push({ type: 'ko', robot: r.index });
    } else if (this.time >= MATCH.end - 1e-6) {
      const diff = a.hp / a.rig.hp - b.hp / b.rig.hp;
      this.conclude(Math.abs(diff) < 1e-4 ? null : diff > 0 ? 0 : 1, 'decision');
    }
  }

  private conclude(winner: 0 | 1 | null, by: DuelResult['by']): void {
    this.phase = 'ko';
    this.koTime = 0;
    for (const r of this.robots) {
      r.chargeLine = null;
      r.intent = 'idle';
      for (const p of r.parts) p.aiming = false;
    }
    this.result = {
      winner, by, time: this.time, hp: [this.robots[0].hp, this.robots[1].hp],
      taken: this.taken, bestImpact: this.bestImpact, finalHit: this.finalHit,
      salvage: this.robots[1].parts.map((p) => ({ part: p.part, intact: p.intact })),
    };
  }

  /** Relative bearing from one robot to another, 0 means dead ahead. */
  static bearing(from: Robot, to: Vec2): number {
    return wrapAngle(headingOf(to.x - from.pos.x, to.z - from.pos.z) - from.heading);
  }
}
