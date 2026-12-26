import {
  GOALS, THIEF, type Goal,
  ARENA, BLADE, BODY, BOOST_BUFFER, CHAMPION_AI, CRANE_AI, FLAIL, FLAME, REPAIR, TORCH_AI, TRAILER_AI, YOUR_RAM, CANNON, DRIVE, COIL, CONTACT, CROWD, DRUM, HARVESTER_AI, MAGNET, MARKSMAN_AI, MATCH, MINE, PRESS_BUFFER, RIGS, SHOVE, SIM, SPIKES, WALL,
  isBoss, type PlayerRigId, type RigDef,
} from '../config/tuning';
import { ARENAS, BARREL, OIL, PRESS, SPIKED_WALL, SWITCH, VENT, inRect, rectGap, sawAt, trackRules, zoneState, type ZonePhase, type ArenaDef, type ArenaId, type Rect } from '../config/arenas';
import { MOD_RULES, type ModId } from '../config/mods';
import { ENEMY_LOADOUTS, PARTS, PART_RULES, SAW, STOCK, fitRig, hasMainWeapon, isOutside, strip, type EnemyId, type Fitting, type Mount, type PartId } from '../config/parts';
import { TUNE, TUNINGS, UNTUNED, type Tune } from '../config/upgrades';
import { makeController, steerClear, type Controller, type Target } from './ai';
import { MIND, TEMPERS, type Temper } from '../config/tempers';
import { Mind, MindAI } from './mind';
import { idleAction, idleCommand, stepDrive, type ActionInput, type Command } from './drive';
import { DEG, clamp, forward, headingOf, makeRng, wrapAngle, type Vec2 } from './math';
import { MOUNT_YAW, PhysicsWorld, mountOffset, type Contact } from './physics';
import { follow } from './bosses';
import { ThiefAI, USE } from './thief';
import { COMMITTED, Robot, type Chain, type RobotPart, type Wear } from './robot';
import {
  bodyCheckDamage, clampInside, footprintGap, hitSide, insideMargin, isFlank, spikeDamage, spikesBite, wallDamage, zoneScale, type HitSide,
} from './rules';

export type WeaponId = 'blade' | 'spikes' | 'saw' | 'cannon' | 'piston' | 'mine' | 'arc' | 'body' | 'wall' | 'zone'
  | 'drum' | 'rebound' | 'press' | 'fire' | 'barrel' | 'flame' | 'flail' | 'oil' | 'track' | 'load' | 'wreck';

/** Hits by touch, which are what charges an arc coil. The arc itself is not one, so it can never feed itself. */
const CONTACT_HITS: ReadonlySet<WeaponId> = new Set<WeaponId>(['blade', 'spikes', 'saw', 'piston', 'body', 'flail']);

/** Heat and pressure from above do not care which side is armoured. */
const THROUGH_PLATE: ReadonlySet<WeaponId> = new Set<WeaponId>(['zone', 'press', 'fire', 'oil', 'flame', 'wreck']);

/** Ramming with no weapon left, as a share of what real spikes would add. */
const BRACKETS = { front: 0.25, flank: 0.9 };

/** What wears down the player's own gear. Ramming and walls do not, or spikes would ruin themselves. */
const WEARS: ReadonlySet<WeaponId> = new Set<WeaponId>(['blade', 'spikes', 'saw', 'cannon', 'piston', 'mine', 'arc', 'drum', 'flail', 'flame', 'barrel', 'track', 'load']);

export interface HitInfo {
  /** Robot number. The player is always 0. */
  target: number;
  /** Who caused it. Null for walls, hazards and the overtime zone. */
  source: number | null;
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
  /** Mostly stopped by built-in armour. */
  blocked: boolean;
  chain: Chain;
}

export type SimEvent =
  | { type: 'count'; value: number }
  | { type: 'start' }
  | { type: 'hit'; hit: HitInfo }
  | { type: 'partBroken'; robot: number; part: PartId; mount: Mount; at: Vec2 }
  | { type: 'thud'; point: Vec2; normal: Vec2; speed: number }
  | { type: 'slash'; robot: number }
  | { type: 'shove'; robot: number; landed: boolean }
  | { type: 'pull'; robot: number }
  | { type: 'mine'; at: Vec2 }
  | { type: 'blast'; at: Vec2 }
  | { type: 'arc'; from: Vec2; to: Vec2 }
  /** `drifted`: it came out of a slide, and runs longer for it. */
  | { type: 'boost'; robot: number; drifted?: boolean }
  | { type: 'shot'; robot: number; from: Vec2; heading: number; aimed: boolean }
  | { type: 'shotEnd'; point: Vec2; wall: boolean }
  | { type: 'reload'; robot: number }
  | { type: 'denied'; robot: number; reason: 'range' | 'arc' | 'boost' }
  | { type: 'slam'; zone: number }
  | { type: 'fuse'; at: Vec2 }
  /** Something a Crane let go of: marked on the floor, then down. */
  | { type: 'hoisted'; at: Vec2; kind: Drop['kind'] }
  | { type: 'crash'; at: Vec2; kind: Drop['kind'] }
  | { type: 'mod'; mod: ModId; at: Vec2 }
  | { type: 'flame'; robot: number }
  | { type: 'whirl'; robot: number }
  | { type: 'mend'; from: Vec2; to: Vec2 }
  | { type: 'oilLit'; at: Vec2 }
  | { type: 'chainCap'; root: number }
  | { type: 'overtime' }
  /** The player has no weapon left and rams with what is there. */
  | { type: 'unarmed' }
  | { type: 'switch'; index: number; by: number }
  /** A lost part is back on. */
  | { type: 'partBack'; robot: number; part: PartId; at: Vec2 }
  /** Hurt or disarmed, an opponent changes how it drives. */
  | { type: 'mood'; robot: number; mood: 'reckless' | 'guarded' }
  | { type: 'ko'; robot: number }
  | { type: 'result'; result: DuelResult };

export interface Projectile {
  id: number; owner: number; pos: Vec2; prev: Vec2; dir: Vec2; travelled: number; aimed: boolean;
  /** Only the player's improved cannons differ from the common shot. */
  power: number; range: number;
  /** Robots it has already gone through. Null for a shot that stops at the first. */
  through: number[] | null;
}

/** `beacon` is how long it still draws enemies. */
export interface Mine { id: number; owner: number; pos: Vec2; age: number; beacon?: number }

/** Hanging over a marked spot until `warn` has passed. A magnet then pulls for a while, and a wreck lands on whoever it holds. */
export interface Drop { id: number; by: number; kind: 'wreck' | 'magnet'; pos: Vec2; age: number; warn: number; radius: number; down: boolean }

export interface Barrel { x: number; z: number; /** Seconds of fuse left, or null while quiet. */ fuse: number | null; gone: boolean; by: number | null }

/** Oil on the floor: about to burn, burning, or seeping back. */
export interface Slick { catch: number; burn: number; rest: number; by: number | null }

export interface WeaponTally { hits: number; damage: number }

export interface DuelResult {
  /** 0 is the player, 1 is everyone else, null is a draw. */
  winner: 0 | 1 | null;
  /** `endured`: held out until the clock stopped. `escaped`: the Courier got away. */
  by: 'knockout' | 'decision' | 'endured' | 'escaped';
  time: number;
  /** The player's health, and what the opponents have left between them. */
  hp: [number, number];
  /** Share of full health: the player's, and the healthiest opponent's. */
  share: [number, number];
  /** Damage to the player, and damage to opponents not caused by other opponents, keyed by weapon. */
  taken: [Partial<Record<WeaponId, WeaponTally>>, Partial<Record<WeaponId, WeaponTally>>];
  /** Hardest collision that hurt the enemy, if any. */
  bestImpact: { damage: number; speed: number } | null;
  /** The hit that ended it, for the player and for the last opponent. */
  finalHit: [HitInfo | null, HitInfo | null];
  /** Enemy equipment at the instant the fight was decided. Later debris cannot change it. */
  salvage: { part: PartId; intact: boolean }[];
  /** The player's own parts that broke. */
  lost: Fitting[];
}

export type Phase = 'countdown' | 'fight' | 'ko' | 'over';

/** One opponent as an encounter describes it. Its parts are always breakable. */
export interface EnemySpec { id: EnemyId; parts: Fitting[]; hp: number; stolen?: readonly Mount[]; temper?: Temper; /** What it knows of your dodging from before. */ habit?: number; /** The last boss: whose body it copies. */ like?: PlayerRigId }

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
  temper?: Temper;
  playerHp?: number;
  /** Everything on the player's rig. Defaults to its stock gear. */
  playerFittings?: Fitting[];
  /** The player's parts can break too. */
  wear?: boolean;
  /** Several opponents. Replaces the single-enemy options above. */
  enemies?: EnemySpec[];
  /** Every robot for itself. Otherwise opponents work together. */
  freeForAll?: boolean;
  arena?: ArenaId;
  mods?: readonly ModId[];
  /** What has been done to the rig's own weapon. */
  tune?: Tune;
  /** How many team mates may attack at once. */
  attackers?: number;
  /** Seconds to take off the time before the ring closes. */
  hurry?: number;
  /** A fight with a clock. */
  goal?: Goal;
}

/** A complete, self-contained fight. Robot 0 is the player. Restarting means building a new one. */
export class Duel {
  phase: Phase = 'countdown';
  /** Fight clock in seconds. */
  time = 0;
  countdown: number;
  robots: Robot[];
  projectiles: Projectile[] = [];
  mines: Mine[] = [];
  drops: Drop[] = [];
  result: DuelResult | null = null;
  lastHit: HitInfo | null = null;
  readonly rng: () => number;
  readonly physics: PhysicsWorld;
  readonly arena: ArenaDef;
  readonly mods: ReadonlySet<ModId>;
  readonly tune: Tune;
  private readonly own: PartId;
  readonly freeForAll: boolean;
  barrels: Barrel[];
  slicks: Slick[];
  /** When a switch last set off each zone, and who drove over it. */
  private fired: { at: number; by: number | null }[];
  /** Which robots stand on each switch, so it takes a fresh visit to press it again. */
  private standing: Set<number>[];
  /** Longer fights reach overtime later. */
  readonly extraTime: number;

  readonly goal: Goal | null;

  private events: SimEvent[] = [];
  private drivers: (Controller | null)[] = [];
  /** Who each opponent is after, and when it last looked round. */
  private focus: { on: number; age: number }[] = [];
  private attackers: number;
  /** Hull contact bookkeeping for each pair of robots. */
  private pairs = new Map<number, { armed: boolean; cooldown: number }>();
  private zoneCycle: number[];
  private leechAt = -Infinity;
  private backstabAt = -Infinity;
  /** The first part the player lost, and when. Null once the field weld has done its one job. */
  private loss: { part: RobotPart; at: number } | null | undefined;
  private readonly built: RigDef;
  private nextRoot = 1;
  private koTime = 0;
  private nextProjectile = 1;
  private zoneHit: number[] = [];
  readonly taken: DuelResult['taken'] = [{}, {}];
  private finalHit: DuelResult['finalHit'] = [null, null];
  private bestImpact: DuelResult['bestImpact'] = null;
  private overtimeAnnounced = false;
  private disposed = false;

  constructor(playerRig: PlayerRigId, options: DuelOptions = {}) {
    this.rng = makeRng(options.seed ?? 1);
    this.goal = options.goal ?? null;
    this.countdown = options.countdown ?? MATCH.countdown;
    this.arena = ARENAS[options.arena ?? 'yard'];
    this.physics = new PhysicsWorld(this.arena);
    this.mods = new Set(options.mods ?? []);
    this.tune = options.tune ?? UNTUNED;
    this.own = TUNINGS[playerRig].part;
    this.barrels = this.arena.barrels.map((b) => ({ ...b, fuse: null, gone: false, by: null }));
    this.slicks = this.arena.slicks.map(() => ({ catch: 0, burn: 0, rest: 0, by: null }));
    this.zoneCycle = this.arena.zones.map(() => -1);
    this.fired = this.arena.zones.map(() => ({ at: -Infinity, by: null }));
    this.standing = this.arena.switches.map(() => new Set());
    this.attackers = options.attackers ?? CROWD.attackers;

    const foeId = options.enemyRig ?? 'rammer';
    const specs: EnemySpec[] = options.enemies ?? [{
      id: foeId, hp: options.enemyHp ?? RIGS[foeId].hp,
      parts: options.salvage ? options.enemyParts ?? ENEMY_LOADOUTS[foeId][0]! : [], temper: options.temper,
    }];
    this.freeForAll = !!options.freeForAll && specs.length > 1;
    this.extraTime = -(options.hurry ?? 0) + CROWD.extraTime * (specs.length - 1) + (specs.some((e) => isBoss(e.id)) ? CROWD.bossTime : 0);

    const make = (rig: RigDef, index: number, at: Vec2, fittings: Fitting[], wear: Wear) => {
      const k = this.arena.scale;
      const hull = this.physics.addHull(rig, at.x * k, at.z * k, index === 0 ? Math.PI / 2 : at.z ? headingOf(-at.x, -at.z) : -Math.PI / 2);
      // An opponent's gear must be hittable wherever it hangs.
      for (const f of fittings.filter(isOutside)) this.physics.addPart(hull, rig, f, wear === 'loot' || PARTS[f.part].solid);
      return new Robot(rig, index, index === 0 ? 0 : this.freeForAll ? index : 1, hull, fittings, wear);
    };
    const gear = options.playerFittings ?? STOCK[playerRig];
    const X = ARENA.spawnX;
    // Partners start behind the containers, not in them.
    const wing = this.arena.blocks.length ? X + 2.9 : X - 0.5;
    const spread: Vec2[][] = [
      [{ x: X, z: 0 }], [{ x: wing, z: -4.2 }, { x: wing, z: 4.2 }], [{ x: wing, z: -4.8 }, { x: X + 1.8, z: 0 }, { x: wing, z: 4.8 }],
    ];
    // A road train starts in one line, cab first.
    const train = specs[0]!.id === 'roadtrain';
    const spots = train ? specs.map((_, i) => ({ x: 5.2 + i * 3.3, z: 0 })) : spread[specs.length - 1]!;
    this.robots = [
      make(fitRig(playerRig, gear), 0, { x: -X, z: 0 }, gear, options.wear ? 'own' : 'none'),
      ...specs.map((e, i) => make({
        ...RIGS[e.id], ...(e.like && { half: RIGS[e.like].half }), hp: e.hp, name: `${e.stolen ? 'Rival ' : e.temper ? `${TEMPERS[e.temper].name} ` : ''}${RIGS[e.id].name}`, spikes: RIGS[e.id].spikes || e.parts.some((f) => f.part === 'spikes'),
      }, i + 1, spots[i]!, e.parts, 'loot')),
    ];
    if (train) {
      this.robots.forEach((r, i) => { if (i > 1 && r.rig.id === 'trailer') r.tow = this.robots[i - 1]!; });
      this.physics.hitch(this.robots.slice(1).map((r) => r.hull));
    }
    if (this.tune.tough) for (const p of this.player.parts) if (p.part === this.own) p.durability = p.full *= TUNE.tougher;
    this.built = this.robots[0]!.rig;
    this.drivers = this.robots.map((r, i) => {
      if (i === 0) return null;
      const spec = specs[i - 1]!;
      // Its own dice, so a temper never changes what the rest of the fight rolls.
      r.mind = new Mind(spec.temper ?? null, makeRng((options.seed ?? 1) * 31 + i * 977));
      r.mind.habit = spec.habit ?? 0;
      if (i === 1 && options.enemy) return options.enemy;
      r.stolen = spec.stolen ?? [];
      if (r.rig.id === 'champion') {
        r.like = spec.like ?? playerRig;
        // Its weapons are yours, in your colours and as strong as anything stolen.
        r.stolen = r.parts.map((p) => p.mount);
        return new MindAI(r.actions.reduce<Controller>((c, a, slot) => (a.part && USE[a.part.part]
          ? new ThiefAI(c, slot, { first: CHAMPION_AI.first + slot * 1.7, rest: CHAMPION_AI.rest }) : c), makeController(r)));
      }
      const own = ENEMY_LOADOUTS[r.rig.id as EnemyId][0]!.map((f) => f.part);
      const slot = r.actions.findIndex((a) => a.part && r.stolen.includes(a.part.mount) && !own.includes(a.part.part));
      return new MindAI(slot < 0 ? makeController(r) : new ThiefAI(makeController(r), slot));
    });
    // Rivals start on each other, so a free-for-all is not a gang.
    this.focus = this.robots.map((_, i) => ({ on: this.freeForAll && i > 0 ? (i % specs.length) + 1 : 0, age: 0 }));
    this.zoneHit = this.robots.map(() => 0);
    if (options.playerHp !== undefined) this.player.hp = Math.min(options.playerHp, this.player.rig.hp);
    if (options.wear) this.improvise();
    if (this.countdown <= 0) this.phase = 'fight';
    else this.events.push({ type: 'count', value: Math.ceil(this.countdown) });
  }

  get player(): Robot { return this.robots[0]!; }
  /** Whether the player's own weapon went down this path. */
  private path(r: Robot, id: NonNullable<Tune['path']>): boolean { return r.index === 0 && this.tune.path === id; }
  /** Extra damage from an improved weapon. */
  private edge(r: Robot, part: PartId): number { return r.index === 0 && part === this.own && this.tune.level > 0 ? TUNE.sharper : 1; }
  /** How far this robot's blade reaches. */
  reachOf(r: Robot): number { return this.path(r, 'long') ? TUNE.longReach : BLADE.reach; }

  /** The nearest opponent still in play, or the last one standing at the end. */
  get foe(): Robot {
    return this.robots.length === 2 ? this.robots[1]! : this.hostiles(this.player)[0] ?? this.robots.find((r) => r.index > 0 && !r.out) ?? this.robots[1]!;
  }
  /** Size of the safe area against the full arena. */
  get zone(): number { return this.arena.scale * zoneScale(this.time, this.extraTime); }
  /** Seconds left on the clock of a fight that has one. */
  get timeLeft(): number { return this.goal ? Math.max(0, GOALS[this.goal].time - this.time) : Infinity; }
  get overtimeAt(): number { return MATCH.overtime + this.extraTime; }
  get endsAt(): number { return MATCH.end + this.extraTime; }

  /** Everyone this robot may hurt, nearest first. */
  hostiles(self: Robot): Robot[] {
    const d = (r: Robot) => Math.hypot(r.pos.x - self.pos.x, r.pos.z - self.pos.z);
    const list = this.robots.filter((r) => r.team !== self.team && !r.out && !r.dead);
    return list.length > 1 ? list.sort((a, b) => d(a) - d(b)) : list;
  }

  /** Ask to start an attack. Team mates take turns, so there is always a direction to dodge. */
  mayAttack(self: Robot): boolean {
    let busy = 0;
    for (const r of this.robots) {
      if (r === self || r.team !== self.team || r.out || r.dead) continue;
      // An attack granted this very step does not show in the intent yet.
      if (COMMITTED.has(r.intent) || this.time - r.attackGranted < 3 * SIM.dt) busy++;
    }
    if (busy >= this.attackers) return false;
    self.attackGranted = this.time;
    self.mind?.commit();
    return true;
  }

  announce(self: Robot, mood: 'reckless' | 'guarded'): void {
    this.events.push({ type: 'mood', robot: self.index, mood });
  }

  /** Nothing solid between two points. */
  clear(from: Vec2, to: Vec2): boolean {
    const d = Math.hypot(to.x - from.x, to.z - from.z);
    return d < 0.01 || !this.physics.rayWall(from, { x: (to.x - from.x) / d, z: (to.z - from.z) / d }, d);
  }

  private targetOf(self: Robot, dt: number): Target {
    const bait = this.mines.find((m) => (m.beacon ?? 0) > 0 && this.robots[m.owner]!.team !== self.team
      && Math.hypot(m.pos.x - self.pos.x, m.pos.z - self.pos.z) < MOD_RULES.decoyRange);
    if (bait) return { pos: bait.pos, vel: { x: 0, z: 0 } };
    const f = this.focus[self.index]!;
    f.age += dt;
    const now = this.robots[f.on]!;
    if (now.dead || now.out || (this.freeForAll && f.age > CROWD.retarget && !COMMITTED.has(self.intent))) {
      f.age = 0;
      f.on = this.hostiles(self)[0]?.index ?? 0;
    }
    return this.robots[f.on]!;
  }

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

    const playing = this.robots.filter((r) => !r.out);

    const commands: Command[] = this.robots.map((r) => {
      if (!live || r.out || r.dead) return idleCommand();
      if (r.index === 0) return { ...playerCommand };
      if (r.stun > 0) return idleCommand();
      const cmd = this.drivers[r.index]!.think(this, r, this.targetOf(r, dt), dt);
      steerClear(this, r, cmd, dt);
      return cmd;
    });

    for (const r of playing) this.tickTimers(r, dt);
    for (const r of playing) this.act(r, commands[r.index]!);

    // Contact speed is sampled here, before the solver removes it.
    const before: Vec2[] = this.robots.map(() => ({ x: 0, z: 0 }));
    for (const r of playing) {
      if (r.tow) {
        const lead = r.tow;
        const v = before[lead.index]!;
        const to = follow(r, { x: lead.pos.x + v.x * dt, z: lead.pos.z + v.z * dt, heading: lead.heading, half: lead.rig.half.z }, dt);
        r.hull.setVelocity(to.vx, to.vz, to.omega);
        before[r.index] = { x: to.vx, z: to.vz };
        continue;
      }
      const v = stepDrive({ ...r, vx: r.vel.x, vz: r.vel.z, boosting: r.boosting, slip: r.slip }, commands[r.index]!, r.rig, dt);
      r.slip = this.icy(r.pos);
      const belt = this.arena.belts.find((b) => inRect(b, r.pos.x, r.pos.z));
      r.carry = belt ? { x: belt.vx, z: belt.vz } : { x: 0, z: 0 };
      const world = { x: v.vx + r.carry.x, z: v.vz + r.carry.z };
      r.hull.setVelocity(world.x, world.z, v.omega);
      before[r.index] = world;
    }
    this.physics.step();
    for (const r of playing) {
      r.readBody();
      this.trackSlide(r, dt);
    }

    for (const [i, a] of playing.entries()) for (const b of playing.slice(i + 1)) this.resolveHullContact(a, b, before, live, dt);
    for (const r of playing) this.resolveWallContact(r, before[r.index]!, live);
    for (const r of playing) this.stepParts(r, live, dt);
    for (const r of playing) this.stepIntake(r, live, dt);
    if (live) for (const r of playing) this.stepWhirl(r);
    if (live) this.stepMods(playing, dt);
    this.stepProjectiles(live, dt);
    this.stepMines(live, dt);
    this.stepDrops(live, dt);
    this.stepBarrels(playing, before, live, dt);
    if (live) this.stepSwitches(playing);
    if (live) this.stepZones(playing);
    this.stepSlicks(playing, live, dt);
    if (live) this.stepTracks(playing);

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
    r.glide = down(r.glide);
    r.stagger = down(r.stagger);
    r.boostBuffer = down(r.boostBuffer);
    r.wallCooldown = down(r.wallCooldown);
    r.stun = down(r.stun);
    r.burn = down(r.burn);
    r.sawn = down(r.sawn);
    if (r.launched && (r.launched.left -= dt) <= 0) r.launched = null;
    for (const p of r.parts) {
      p.cooldown = down(p.cooldown);
      p.buffer = down(p.buffer);
      if (p.reload > 0) {
        p.reload = down(p.reload);
        if (p.reload === 0) p.ammo = CANNON.magazine;
      }
    }
    if (r.wasBoosting && !r.boosting) {
      this.dropMine(r);
      // Cut short by something solid, there is nothing left to run out.
      if (this.time - r.lastImpactAt > 0.1) r.glide = r.rig.boost.glide ?? 0;
    }
    r.wasBoosting = r.boosting;
  }

  private act(r: Robot, cmd: Command): void {
    if (cmd.boost) {
      r.boostBuffer = BOOST_BUFFER;
      if (r.boostCooldown > BOOST_BUFFER) this.events.push({ type: 'denied', robot: r.index, reason: 'boost' });
    }

    if (r.boostBuffer > 0 && r.boostCooldown <= 1e-6) {
      r.boostBuffer = 0;
      const drifted = r.drift > DRIVE.driftTime;
      r.boostLeft = r.rig.boost.duration * (drifted ? DRIVE.driftBoost : 1);
      r.boostCooldown = r.rig.boost.cooldown;
      // Noted at once: something solid may cut it short within this very step.
      r.wasBoosting = true;
      this.events.push({ type: 'boost', robot: r.index, ...(drifted && { drifted }) });
    }

    const inputs: ActionInput[] = [cmd, cmd.second ?? idleAction()];
    r.handbrake = r.actions.some((a, i) => a.kind === 'handbrake' && inputs[i]?.hold);
    r.actions.forEach((a, i) => {
      if (a.part?.intact && inputs[i]) this.operate(r, a.part, inputs[i]);
    });
    cmd.hold = r.handbrake;
  }

  private operate(r: Robot, p: RobotPart, input: ActionInput): void {
    if (input.attack) p.buffer = PRESS_BUFFER;
    if (p.part === 'cannon') {
      this.stepGun(r, p, input);
      return;
    }
    if (p.part === 'flamer') {
      p.held = input.hold;
      return;
    }
    if (p.buffer <= 0 || p.cooldown > 1e-6) return;
    p.buffer = 0;
    if (p.part === 'magnet' && this.gap(r) > MAGNET.range) {
      this.events.push({ type: 'denied', robot: r.index, reason: 'range' });
      return;
    }
    p.active = 0;
    p.landed = p.back = false;
    p.struck = [];
    p.cooldown = p.part === 'swing' ? BLADE.cooldown : p.part === 'piston' ? SHOVE.cooldown : p.part === 'flail' ? FLAIL.cooldown : MAGNET.cooldown;
    if (p.part === 'swing') this.events.push({ type: 'slash', robot: r.index });
    if (p.part === 'magnet') this.events.push({ type: 'pull', robot: r.index });
  }

  /** Distance to the nearest opponent. */
  private gap(r: Robot): number {
    const foe = this.hostiles(r)[0];
    return foe ? Math.hypot(foe.pos.x - r.pos.x, foe.pos.z - r.pos.z) : Infinity;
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

  /** Heading to the nearest enemy that can be hit from here, else the reason there is none. */
  private autoAim(r: Robot, p: RobotPart): number | 'range' | 'arc' {
    let why: 'range' | 'arc' = 'range';
    const from = Duel.gunBase(r, p);
    for (const foe of this.hostiles(r)) {
      if (Math.hypot(foe.pos.x - from.x, foe.pos.z - from.z) > (this.path(r, 'scatter') ? TUNE.pelletRange + foe.rig.half.z : CANNON.range) + 0.01 || !this.clear(from, foe.pos)) continue;
      const heading = headingOf(foe.pos.x - from.x, foe.pos.z - from.z);
      if (Math.abs(wrapAngle(heading - Duel.gunHeading(r, p, heading))) <= 1e-3) return heading;
      why = 'arc';
    }
    return why;
  }

  private shoot(r: Robot, p: RobotPart, aimed: boolean): void {
    const dir = forward(p.turret);
    // Start the sweep inside the hull so point-blank targets are not skipped.
    const base = Duel.gunBase(r, p);
    const scatter = this.path(r, 'scatter');
    const pierce = this.path(r, 'pierce');
    const power = this.edge(r, 'cannon') * (scatter ? TUNE.pelletDamage : pierce ? TUNE.pierceDamage : 1);
    const n = scatter ? TUNE.pellets : 1;
    for (let i = 0; i < n; i++) {
      this.projectiles.push({
        id: this.nextProjectile++, owner: r.index, pos: { ...base }, prev: { ...base }, dir: forward(p.turret + (n > 1 ? (i / (n - 1) - 0.5) * TUNE.spreadDeg * DEG : 0)),
        travelled: 0, aimed, power, range: scatter ? TUNE.pelletRange : CANNON.range, through: pierce ? [] : null,
      });
    }
    p.ammo -= 1;
    p.cooldown = CANNON.interval * (pierce ? TUNE.pierceInterval : 1);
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
    if (r.out) return;
    speed *= r.rig.drive?.push ?? 1;
    r.vel = { x: r.vel.x + dir.x * speed, z: r.vel.z + dir.z * speed };
    r.omega += spin;
    r.hull.setVelocity(r.vel.x + r.carry.x, r.vel.z + r.carry.z, r.omega);
  }

  private resolveHullContact(a: Robot, b: Robot, before: Vec2[], live: boolean, dt: number): void {
    if ((a.tow || b.tow) && a.team === b.team) return;
    const key = a.index * 8 + b.index;
    let pair = this.pairs.get(key);
    if (!pair) this.pairs.set(key, (pair = { armed: true, cooldown: 0 }));
    pair.cooldown = Math.max(0, pair.cooldown - dt);
    const far = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) > 5;
    const c = far ? null : this.physics.hullContact(a.hull, b.hull);
    if (!c) {
      pair.armed = true;
      return;
    }
    if (live && c.distance <= CONTACT.touch) for (const [x, y] of [[a, b], [b, a]] as const) this.passFire(x, y);
    if (c.distance > CONTACT.touch || !pair.armed) return;
    pair.armed = false;
    if (pair.cooldown > 0 || !live) return;

    const n = c.normal; // from a to b
    const va = before[a.index]!;
    const vb = before[b.index]!;
    const closing = (va.x - vb.x) * n.x + (va.z - vb.z) * n.z;
    if (closing < BODY.minClosing) return;
    pair.cooldown = BODY.pairCooldown;
    this.rebound(a, b, c.point, n);
    this.rebound(b, a, c.point, { x: -n.x, z: -n.z });

    const friends = a.team === b.team;
    // A running saw cuts instead of thumping: its own ticks do the damage.
    const sawing = ([[a, c.mountA], [b, c.mountB]] as const).some(([r, m]) => ['saw', 'drum'].includes(r.partAt(m)?.part ?? '') && r.sawRunning);
    if (!friends && sawing && closing < SAW.breakSpeed) return;

    const bite = [this.bites(a, b, c, 1), this.bites(b, a, c, -1)];
    for (const r of [a, b]) {
      r.lastImpactAt = this.time;
      r.boostLeft = 0;
      r.stagger = Math.max(r.stagger, BODY.stagger);
    }
    // Team mates bump, but do not hurt each other.
    if (friends) return;
    for (const [target, source, s, spiked, mount] of [[a, b, -1, bite[1], c.mountA], [b, a, 1, bite[0], c.mountB]] as const) {
      // Whoever is reeled in arrives without a run-up, so its weight does the magnet's owner no harm.
      if (this.time < target.reelUntil && !spiked) continue;
      const dir = { x: n.x * s, z: n.z * s };
      const flank = !!spiked && isFlank(target.heading, { x: -dir.x, z: -dir.z });
      const scale = flank || !this.path(source, 'drill') || !source.has('spikes') ? source.rig.spikeScale[flank ? 'flank' : 'front'] : TUNE.drillFront;
      const bonus = spiked ? Math.round(spikeDamage(closing) * scale * (source.has('spikes') ? this.edge(source, 'spikes') : 1)) : 0;
      // Driving into them on purpose is an attack, so it must not cost you as much as it costs them.
      const own = before[target.index]!;
      const led = target.index === 0 && -(own.x * dir.x + own.z * dir.z) >= YOUR_RAM.minSpeed && -(forward(target.heading).x * dir.x + forward(target.heading).z * dir.z) > 0.7;
      const share = !led ? 1 : YOUR_RAM[target.rig.spikes ? 'spiked' : 'plain'][isFlank(source.heading, dir) ? 'flank' : 'front'];
      const damage = Math.round(bodyCheckDamage(closing, target.rig.mass, source.rig.mass * (source.rig.drive?.ram ?? 1)) * share) + bonus;
      const part = target.partAt(mount);
      this.damage(target, source.index, spiked ? 'spikes' : 'body', damage, c.point, dir, closing, { flank: flank && scale > 1, part });
      if (spiked) {
        const batter = this.path(source, 'batter') && source.has('spikes');
        this.pushRobot(target, dir, SPIKES.shove * clamp(source.rig.mass / target.rig.mass, 0.6, 1.6) * (batter ? TUNE.batterShove : 1));
        if (batter) target.battered = this.time;
        target.stagger = batter ? TUNE.batterStagger : SPIKES.stagger;
      }
      const nose = forward(source.heading);
      if (source.index === 0 && this.mods.has('flywheel') && closing >= MOD_RULES.ramSpeed && nose.x * dir.x + nose.z * dir.z > 0.7) {
        source.boostCooldown = Math.max(0, source.boostCooldown - source.rig.boost.cooldown * MOD_RULES.ramRefund);
        this.events.push({ type: 'mod', mod: 'flywheel', at: { ...source.pos } });
      }
    }
  }

  /** A robot sent flying by a shove hurts the next one it meets. */
  private rebound(flying: Robot, struck: Robot, point: Vec2, dir: Vec2): void {
    const l = flying.launched;
    if (!l || l.by === struck.index || this.robots[l.by]!.team === struck.team || !this.mods.has('rebound')) return;
    const chain = this.extend(l.chain, 'rebound');
    if (!chain) return;
    flying.launched = null;
    this.events.push({ type: 'mod', mod: 'rebound', at: point });
    this.damage(struck, l.by, 'rebound', MOD_RULES.reboundDamage, point, dir, 0, { chain });
  }

  /** One more effect in a chain, or null if this effect has already had its turn. */
  private extend(chain: Chain, effect: string): Chain | null {
    if (chain.via.includes(effect)) return null;
    if (chain.via.length >= MOD_RULES.maxChain) {
      this.events.push({ type: 'chainCap', root: chain.root });
      return null;
    }
    return { root: chain.root, via: [...chain.via, effect] };
  }

  private bites(self: Robot, foe: Robot, c: Contact, sign: 1 | -1): boolean {
    return self.rig.spikes && self.team !== foe.team && !self.dead && spikesBite(
      self.heading,
      { x: foe.pos.x - self.pos.x, z: foe.pos.z - self.pos.z },
      { x: c.normal.x * sign, z: c.normal.z * sign },
    );
  }

  private trackSlide(r: Robot, dt: number): void {
    const f = forward(r.heading);
    const side = Math.abs(r.vel.x * f.z - r.vel.z * f.x);
    const sliding = side > DRIVE.driftAt && r.stagger <= 0 && !r.boosting && !!r.rig.handling;
    // A moment to hit the button after the tyres bite again.
    r.drift = sliding ? Math.min(0.5, r.drift + dt) : r.drift > DRIVE.driftTime ? Math.min(r.drift, DRIVE.driftTime + 0.12) - dt : 0;
  }

  private resolveWallContact(r: Robot, before: Vec2, live: boolean): void {
    const c = this.physics.wallContact(r.hull);
    r.scrape = null;
    if (!c) {
      r.wall = null;
      r.wallArmed = true;
      return;
    }
    r.wall = c.distance <= CONTACT.release ? { x: -c.normal.x, z: -c.normal.z } : null;
    const f = forward(r.heading);
    const along = Math.abs(r.vel.x * c.normal.z - r.vel.z * c.normal.x);
    if (r.wall && along > 3 && f.x * c.normal.x + f.z * c.normal.z > -0.1 && !r.dead) r.scrape = { speed: along, at: c.point };
    if (c.distance > CONTACT.touch || !r.wallArmed) return;
    r.wallArmed = false;
    if (r.wallCooldown > 0) return;
    const speed = before.x * c.normal.x + before.z * c.normal.z;
    if (speed < 2.5) return;
    r.wallCooldown = WALL.cooldown;
    const away = { x: -c.normal.x, z: -c.normal.z };
    this.events.push({ type: 'thud', point: c.point, normal: away, speed });
    if (r.launched && r.index !== 0 && r.launched.by === 0 && this.mods.has('rebound')) {
      r.launched = null;
      const piston = this.player.find('piston');
      if (piston) piston.cooldown = Math.max(0, piston.cooldown - SHOVE.cooldown / 2);
      this.events.push({ type: 'mod', mod: 'rebound', at: c.point });
    }
    // A wagon cutting a corner scrapes along. The cab takes the knocks.
    if (r.tow) return;
    const rule = this.arena.spikedWalls ? SPIKED_WALL : WALL;
    if (speed <= rule.minSpeed) return;
    r.lastImpactAt = this.time;
    r.boostLeft = 0;
    // A drum is no wall: it stops a charge, but the bang is punishment enough, and there has to be time to leave.
    if (this.barrels.some((b) => !b.gone && Math.hypot(b.x - c.point.x, b.z - c.point.z) < BARREL.radius + 0.2)) return;
    r.stagger = Math.max(r.stagger, WALL.stagger);
    if (live) this.damage(r, null, 'wall', wallDamage(speed, rule) * (this.time - r.battered < 1.2 ? TUNE.batterWall : 1), c.point, away, speed);
  }

  /** Blade angle within its own arc: from minus half to plus half of it. */
  static bladeAngle(slashTime: number): number {
    const half = (BLADE.arcDeg / 2) * DEG;
    return -half + 2 * half * clamp((slashTime - BLADE.windup) / BLADE.sweep, 0, 1);
  }

  /** The same angle measured from the nose. Side arms sweep nose to tail, so left and right mirror each other. */
  static swingAngle(mount: Mount, slashTime: number, back = false): number {
    const a = back ? -Duel.bladeAngle(slashTime) : Duel.bladeAngle(slashTime);
    return MOUNT_YAW[mount] + (mount === 'right' ? -a : a);
  }

  private stepParts(r: Robot, live: boolean, dt: number): void {
    for (const p of r.parts) {
      if (!p.intact) continue;
      if (p.part === 'swing') this.stepSlash(r, p, live, dt);
      else if (p.part === 'saw' || p.part === 'drum') this.stepSaw(r, p, live);
      else if (p.part === 'piston') this.stepShove(r, p, live, dt);
      else if (p.part === 'magnet') this.stepMagnet(r, p, live, dt);
      else if (p.part === 'flamer') this.stepFlame(r, p, live, dt);
      else if (p.part === 'flail') this.stepFlail(r, p, live, dt);
      else if (p.part === 'repair') this.stepRepair(r, p, live, dt);
    }
  }

  /** Where a flame leaves the nozzle, and which way it points. */
  static nozzle(r: Robot, mount: Mount): Vec2 & { heading: number } {
    const o = mountOffset(r.rig, mount);
    const f = forward(r.heading);
    const [x, z] = [o.x + o.nx * 0.4, o.z + o.nz * 0.4];
    return { x: r.pos.x + f.x * z + f.z * x, z: r.pos.z + f.z * z - f.x * x, heading: r.heading + MOUNT_YAW[mount] };
  }

  /** Burns everything in a short cone for as long as it is held, until it gets too hot. */
  private stepFlame(r: Robot, p: RobotPart, live: boolean, dt: number): void {
    p.biting = live && p.held && p.reload <= 0 && !r.dead && r.stun <= 0;
    if (!p.biting) {
      p.heat = p.reload > 0 ? p.reload / FLAME.cool : Math.max(0, p.heat - dt / FLAME.cool);
      return;
    }
    p.heat = Math.min(1, p.heat + dt / FLAME.burn);
    if (p.heat >= 1) {
      p.reload = FLAME.cool;
      this.events.push({ type: 'reload', robot: r.index });
    }
    if (p.cooldown > SIM.dt / 2) return;
    p.cooldown = FLAME.interval;
    this.events.push({ type: 'flame', robot: r.index });
    const from = Duel.nozzle(r, p.mount);
    const inCone = (at: Vec2, gap: number, size: number) => gap <= FLAME.range && (gap < 0.2
      || Math.abs(wrapAngle(headingOf(at.x - from.x, at.z - from.z) - from.heading)) <= FLAME.halfDeg * DEG + Math.atan2(size, gap + size));
    for (const foe of this.hostiles(r)) {
      if (!inCone(foe.pos, Math.max(0, footprintGap(from, foe.pos, foe.heading, foe.rig.half)), 0.8) || !this.clear(r.pos, foe.pos)) continue;
      const at = this.facingPoint(r, foe);
      const l = Math.hypot(foe.pos.x - r.pos.x, foe.pos.z - r.pos.z) || 1;
      this.damage(foe, r.index, 'flame', r.index === 0 ? FLAME.damage : TORCH_AI.damage, at,
        { x: (foe.pos.x - r.pos.x) / l, z: (foe.pos.z - r.pos.z) / l }, 0, { part: foe.partAt(hitSide(foe.pos, foe.heading, at)) });
      if (r.index === 0 && this.mods.has('fuel') && !foe.dead) this.setAlight(foe, 0, this.newChain());
    }
    this.barrels.forEach((b, i) => {
      if (inCone(b, Math.hypot(b.x - from.x, b.z - from.z) - BARREL.radius, BARREL.radius)) this.light(i, r.index);
    });
    const tip = { x: from.x + Math.sin(from.heading) * FLAME.range * 0.6, z: from.z + Math.cos(from.heading) * FLAME.range * 0.6 };
    this.arena.slicks.forEach((s, i) => {
      if (rectGap(s, from.x, from.z) === 0 || rectGap(s, tip.x, tip.z) < 0.5) this.lightOil(i, r.index);
    });
  }

  /** Modifiers that run on a clock of their own. */
  private stepMods(playing: Robot[], dt: number): void {
    for (const r of playing) {
      const f = r.ablaze;
      if (!f || r.dead) continue;
      f.left -= dt;
      if ((f.next -= dt) <= 1e-6) {
        f.next += MOD_RULES.fuelEvery;
        this.damage(r, f.by, 'flame', MOD_RULES.fuelDamage, { ...r.pos }, { x: 0, z: -1 }, 0, { chain: f.chain });
      }
      if (f.left <= 1e-6) r.ablaze = null;
    }
    const me = this.player;
    if (!this.loss || !this.mods.has('weld') || me.dead || !me.has('repair') || this.time - this.loss.at < MOD_RULES.weldAfter) return;
    const { part } = this.loss;
    this.loss = null;
    part.intact = true;
    part.durability = part.full * MOD_RULES.weldShare;
    part.active = -1;
    this.physics.addPart(me.hull, me.rig, part);
    // Back to the rig as built, less whatever is still missing.
    me.rig = me.parts.filter((p) => !p.intact).reduce((rig, p) => strip(rig, p.part), this.built);
    this.improvise();
    const at = this.partPosition(me, part);
    this.events.push({ type: 'partBack', robot: 0, part: part.part, at }, { type: 'mod', mod: 'weld', at });
  }

  private setAlight(r: Robot, by: number, chain: Chain): void {
    const fire = this.extend(chain, 'fuel');
    if (!fire) return;
    if (!r.ablaze) this.events.push({ type: 'mod', mod: 'fuel', at: { ...r.pos } });
    r.ablaze = { left: MOD_RULES.fuelTime, next: r.ablaze?.next ?? MOD_RULES.fuelEvery, by, chain: r.ablaze?.chain ?? fire };
  }

  /** Burning fuel jumps to the next robot once. What it lights cannot pass it back. */
  private passFire(from: Robot, to: Robot): void {
    const f = from.ablaze;
    if (!f || to.ablaze || to.dead || to.index === f.by || f.chain.via.includes('spread') || this.robots[f.by]!.team === to.team) return;
    const chain = this.extend(f.chain, 'spread');
    if (!chain) return;
    to.ablaze = { left: MOD_RULES.fuelTime, next: MOD_RULES.fuelEvery, by: f.by, chain };
    this.events.push({ type: 'mod', mod: 'fuel', at: { ...to.pos } });
  }

  private stepFlail(r: Robot, p: RobotPart, live: boolean, dt: number): void {
    if (p.active < 0) return;
    p.active += dt;
    const over = p.active >= FLAIL.windup + FLAIL.duration || r.dead || !live;
    r.whirl = over ? null : { on: p.active >= FLAIL.windup, radius: FLAIL.radius, damage: FLAIL.damage };
    if (over) p.active = -1;
  }

  /** Whatever stands within reach of the chains is hit once per turn of them. */
  private stepWhirl(r: Robot): void {
    if (!r.whirl?.on || r.dead) return;
    const { radius, damage } = r.whirl;
    if (this.time >= (r.whirlNext[r.index] ?? 0)) {
      r.whirlNext[r.index] = this.time + FLAIL.interval;
      this.events.push({ type: 'whirl', robot: r.index });
    }
    for (const foe of this.hostiles(r)) {
      if (this.time < (r.whirlNext[foe.index] ?? 0) || footprintGap(r.pos, foe.pos, foe.heading, foe.rig.half) > radius || !this.clear(r.pos, foe.pos)) continue;
      r.whirlNext[foe.index] = this.time + FLAIL.interval;
      const l = Math.hypot(foe.pos.x - r.pos.x, foe.pos.z - r.pos.z) || 1;
      const dir = { x: (foe.pos.x - r.pos.x) / l, z: (foe.pos.z - r.pos.z) / l };
      const at = this.facingPoint(r, foe);
      const swift = r.index === 0 && this.mods.has('heavy') ? clamp((r.speed - MOD_RULES.heavyFrom) / (MOD_RULES.heavyFull - MOD_RULES.heavyFrom), 0, 1) : 0;
      if (swift > 0.3) this.events.push({ type: 'mod', mod: 'heavy', at });
      this.damage(foe, r.index, 'flail', damage * (1 + swift), at, dir, 0, { part: foe.partAt(hitSide(foe.pos, foe.heading, at)) });
      this.pushRobot(foe, dir, FLAIL.push * clamp(10 / foe.rig.mass, 0.5, 1.3));
      foe.stagger = Math.max(foe.stagger, FLAIL.stagger);
    }
    this.barrels.forEach((b, i) => {
      if (Math.hypot(b.x - r.pos.x, b.z - r.pos.z) < radius) this.light(i, r.index);
    });
  }

  /** Who a repair arm would work on: the worst-off partner in reach, or itself when it has none. */
  patient(r: Robot): Robot | null {
    const friends = this.robots.filter((o) => o !== r && o.team === r.team && !o.dead && !o.out);
    if (!friends.length) return r;
    return friends.filter((o) => o.hp < o.rig.hp && Math.hypot(o.pos.x - r.pos.x, o.pos.z - r.pos.z) <= REPAIR.range && this.clear(r.pos, o.pos))
      .sort((a, b) => a.hp / a.rig.hp - b.hp / b.rig.hp)[0] ?? null;
  }

  private stepRepair(r: Robot, p: RobotPart, live: boolean, dt: number): void {
    p.biting = false;
    if (!live || r.dead || r.stun > 0) return;
    const who = this.patient(r);
    if (!who || who.hp >= who.rig.hp) return;
    const self = who === r;
    if (this.time - r.hurtAt < (self ? REPAIR.wait : REPAIR.allyPause) || (self && r.mended >= REPAIR.max)) return;
    p.biting = true;
    const amount = Math.min((self ? REPAIR.rate : REPAIR.allyRate) * dt, who.rig.hp - who.hp);
    who.hp += amount;
    if (self) r.mended += amount;
    if (p.cooldown > 0) return;
    p.cooldown = 0.4;
    this.events.push({ type: 'mend', from: { ...r.pos }, to: { ...who.pos } });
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
    if (p.active > BLADE.windup && live) {
      const a0 = Duel.swingAngle(p.mount, t0, p.back);
      const a1 = Duel.swingAngle(p.mount, p.active, p.back);
      const reach = this.reachOf(r);
      const power = this.edge(r, 'swing') * (p.back ? TUNE.backhand : 1);
      const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (3 * DEG)));
      const turn = (p.mount === 'right') !== p.back ? -1 : 1;
      this.barrels.forEach((b, i) => {
        const at = wrapAngle(headingOf(b.x - r.pos.x, b.z - r.pos.z) - r.heading);
        const inside = Math.min(a0, a1) - 0.05 <= at && at <= Math.max(a0, a1) + 0.05;
        if (inside && Math.hypot(b.x - r.pos.x, b.z - r.pos.z) <= reach + BARREL.radius) this.light(i, r.index);
      });
      for (const foe of this.hostiles(r)) {
        if (p.struck.includes(foe.index)) continue;
        // Sweep the wedge covered this step. First contact ends the search, and each robot is cut once per sweep.
        for (let i = 0; i <= n; i++) {
          const angle = r.heading + a0 + ((a1 - a0) * i) / n;
          const hit = this.physics.rayHull(r.pos, forward(angle), reach, foe.hull);
          if (!hit || !this.clear(r.pos, hit.point)) continue;
          p.landed = true;
          p.struck.push(foe.index);
          const tip = { x: Math.cos(angle) * turn, z: -Math.sin(angle) * turn };
          const at = foe.parts.length || foe.rig.armor ? this.facingPoint(r, foe) : hit.point;
          const part = foe.partAt(hitSide(foe.pos, foe.heading, at));
          this.damage(foe, r.index, 'blade', BLADE.damage * (r.index === 0 ? power : THIEF.blade), at, tip, 0, { part });
          this.pushRobot(foe, tip, BLADE.push * (p.back ? 0.6 : 1) * (10 / foe.rig.mass), 1.5 * turn);
          foe.stagger = Math.max(foe.stagger, BLADE.stagger);
          break;
        }
      }
    }
    if (p.active < BLADE.windup + BLADE.sweep - 1e-6) return;
    if (this.path(r, 'double') && !p.back && live) {
      // Straight back the way it came, against anyone still there.
      p.back = true;
      p.active = BLADE.windup;
      p.struck = [];
      this.events.push({ type: 'slash', robot: r.index });
    } else p.active = -1;
  }

  /** Saws and drums bite at a fixed interval while they touch, never once per rendered frame. */
  private stepSaw(r: Robot, p: RobotPart, live: boolean): void {
    const rule = p.part === 'drum' ? DRUM : SAW;
    p.biting = false;
    if (!r.sawRunning || r.dead || r.stun > 0 || !live) return;
    for (const foe of this.hostiles(r)) {
      const c = this.physics.partContact(r.hull, p.mount, foe.hull);
      if (!c || c.distance > rule.reach) continue;
      p.biting = true;
      if (p.part === 'saw') this.gripWith(r, foe, SIM.dt);
      if (p.cooldown > SIM.dt / 2) return;
      p.cooldown = rule.interval;
      this.damage(foe, r.index, p.part === 'drum' ? 'drum' : 'saw', rule.damage, c.point, c.normal, 0, { part: foe.partAt(c.mountB) });
      return;
    }
  }

  /** One launch per press, against whatever is nearest in a narrow cone ahead. */
  private stepShove(r: Robot, p: RobotPart, live: boolean, dt: number): void {
    if (p.active < 0) return;
    p.active += dt;
    if (p.active >= SHOVE.windup && !p.landed) {
      p.landed = true;
      let best: { distance: number; point: Vec2; mount: Mount | null; foe: Robot } | null = null;
      for (let i = -4; i <= 4; i++) {
        const dir = forward(r.heading + (i / 4) * SHOVE.halfArcDeg * DEG);
        for (const foe of this.hostiles(r)) {
          const hit = this.physics.rayHull(r.pos, dir, SHOVE.reach, foe.hull);
          if (hit && (!best || hit.distance < best.distance) && this.clear(r.pos, hit.point)) best = { ...hit, foe };
        }
      }
      this.barrels.forEach((b, i) => {
        const off = Math.abs(wrapAngle(headingOf(b.x - r.pos.x, b.z - r.pos.z) - r.heading));
        if (off < SHOVE.halfArcDeg * DEG && Math.hypot(b.x - r.pos.x, b.z - r.pos.z) < SHOVE.reach + BARREL.radius) this.light(i, r.index);
      });
      this.events.push({ type: 'shove', robot: r.index, landed: !!best });
      if (best && live) {
        const { foe } = best;
        const dx = foe.pos.x - r.pos.x;
        const dz = foe.pos.z - r.pos.z;
        const l = Math.hypot(dx, dz) || 1;
        const dir = { x: dx / l, z: dz / l };
        const chain = this.newChain();
        this.damage(foe, r.index, 'piston', SHOVE.damage, best.point, dir, 0, { part: foe.partAt(best.mount), chain });
        foe.launched = { by: r.index, left: MOD_RULES.launchTime, chain };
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
    if (live && !r.dead) {
      for (const foe of this.hostiles(r)) this.pullToward(foe, r.pos, MAGNET, dt);
      this.callMines(r, dt);
      r.reelUntil = this.time + MAGNET.cushion;
    }
    if (p.active < MAGNET.duration - 1e-6) return;
    p.active = -1;
    if (!live || r.dead || r.index !== 0 || !this.mods.has('polarity')) return;
    let thrown = false;
    for (const foe of this.hostiles(r)) {
      const l = Math.hypot(foe.pos.x - r.pos.x, foe.pos.z - r.pos.z) || 1;
      if (l > MOD_RULES.repelRange || !this.clear(r.pos, foe.pos)) continue;
      thrown = true;
      const dir = { x: (foe.pos.x - r.pos.x) / l, z: (foe.pos.z - r.pos.z) / l };
      foe.launched = { by: r.index, left: MOD_RULES.launchTime, chain: this.newChain() };
      foe.boostLeft = 0;
      foe.stagger = Math.max(foe.stagger, SHOVE.stagger);
      this.pushRobot(foe, dir, Math.max(0, MOD_RULES.repelSpeed * clamp(11 / foe.rig.mass, 0.65, 1.2) - (foe.vel.x * dir.x + foe.vel.z * dir.z)));
    }
    if (thrown) this.events.push({ type: 'mod', mod: 'polarity', at: { ...r.pos } });
  }

  /** A running magnet also flings that robot's own armed mines at whoever is nearest to each. */
  private callMines(r: Robot, dt: number): void {
    for (const m of this.mines) {
      if (m.owner !== r.index || m.age < MINE.arm || Math.hypot(m.pos.x - r.pos.x, m.pos.z - r.pos.z) > MAGNET.range) continue;
      const near = this.hostiles(r).map((foe) => ({ foe, d: Math.hypot(foe.pos.x - m.pos.x, foe.pos.z - m.pos.z) })).sort((a, b) => a.d - b.d)[0];
      if (!near || near.d > MAGNET.range || !this.clear(m.pos, near.foe.pos)) continue;
      const step = Math.min(near.d, MAGNET.mineSpeed * dt) / (near.d || 1);
      m.pos = { x: m.pos.x + (near.foe.pos.x - m.pos.x) * step, z: m.pos.z + (near.foe.pos.z - m.pos.z) * step };
    }
  }

  private pullToward(foe: Robot, to: Vec2, rule: { range: number; gap: number; speed: number; accel: number }, dt: number): void {
    const gap = Math.hypot(foe.pos.x - to.x, foe.pos.z - to.z);
    if (gap > rule.range || gap <= rule.gap) return;
    const dir = { x: (to.x - foe.pos.x) / gap, z: (to.z - foe.pos.z) / gap };
    const toward = foe.vel.x * dir.x + foe.vel.z * dir.z;
    this.pushRobot(foe, dir, clamp(rule.speed - toward, 0, rule.accel * dt));
    if (rule === MAGNET) foe.stagger = Math.max(foe.stagger, 0.06);
  }

  /** The Harvester's cone. Solid blocks give shelter, and a boost breaks free. */
  private stepIntake(r: Robot, live: boolean, dt: number): void {
    if (!live || r.dead || !r.intake?.on) return;
    for (const foe of this.hostiles(r)) {
      if (Math.abs(Duel.bearing(r, foe.pos)) > r.intake.half * DEG || foe.boosting || !this.clear(r.pos, foe.pos)) continue;
      // Weight digs in: a heavy build can drive out of a pull that drags a light one along.
      const speed = HARVESTER_AI.speed * clamp(Math.sqrt(10 / foe.rig.mass), 0.7, 1.05);
      this.pullToward(foe, r.pos, { range: HARVESTER_AI.range, gap: r.rig.half.z + 0.6, speed, accel: HARVESTER_AI.accel }, dt);
    }
  }

  private dropMine(r: Robot): void {
    if (!r.has('mines') || r.dead || this.phase !== 'fight') return;
    const f = forward(r.heading);
    const back = r.rig.half.z + 0.75;
    const cluster = this.path(r, 'cluster');
    const spots = (cluster ? [-0.5, 0.5] : [0]).map((s) => clampInside({
      x: r.pos.x - f.x * back + f.z * s * TUNE.clusterGap, z: r.pos.z - f.z * back - f.x * s * TUNE.clusterGap }, 0.4, this.arena.scale));
    const pos = spots[0]!;
    const own = this.mines.filter((m) => m.owner === r.index);
    // The oldest makes way, so the floor never fills up.
    const most = r.index !== 0 ? (r.tow ? TRAILER_AI.mines : MINE.enemyMax) : cluster ? TUNE.clusterMax : MINE.max;
    for (const m of own.splice(0, Math.max(0, own.length + spots.length - most))) this.mines.splice(this.mines.indexOf(m), 1);
    const lure = r.index === 0 && this.mods.has('decoy');
    // Only the newest one calls.
    if (lure) for (const m of own) m.beacon = 0;
    for (const at of spots) this.mines.push({ id: this.nextProjectile++, owner: r.index, pos: at, age: 0, beacon: lure && at === pos ? MOD_RULES.decoyTime : 0 });
    if (lure) this.events.push({ type: 'mod', mod: 'decoy', at: pos });
    this.events.push({ type: 'mine', at: pos });
  }

  /** Leave a mine right here, without the boost it usually takes. */
  layMine(r: Robot): void { this.dropMine(r); }

  /** Let something go over a spot on the floor. Whoever calls this decides where. */
  drop(by: Robot, kind: Drop['kind'], at: Vec2, warn: number, radius = kind === 'magnet' ? CRANE_AI.underMagnet : CRANE_AI.radius): void {
    this.drops.push({ id: this.nextProjectile++, by: by.index, kind, pos: { x: at.x, z: at.z }, age: 0, warn, radius, down: false });
    this.events.push({ type: 'hoisted', at: { x: at.x, z: at.z }, kind });
  }

  private stepDrops(live: boolean, dt: number): void {
    for (const d of [...this.drops]) {
      const was = d.age;
      d.age += dt;
      const by = this.robots[d.by]!;
      if (!live) continue;
      if (d.age >= d.warn && was < d.warn) {
        d.down = true;
        this.events.push({ type: 'crash', at: d.pos, kind: d.kind });
        // The magnet lets the next one down on itself.
        if (d.kind === 'magnet') this.drop(by, 'wreck', d.pos, CRANE_AI.pull, d.radius);
        else this.crash(d, by);
      }
      if (d.kind !== 'magnet' || !d.down) continue;
      for (const foe of this.hostiles(by)) {
        if (foe.boosting || !this.clear(d.pos, foe.pos)) continue;
        const speed = CRANE_AI.pullSpeed * clamp(Math.sqrt(10 / foe.rig.mass), 0.75, 1.05);
        this.pullToward(foe, d.pos, { range: CRANE_AI.pullRange, gap: 0.5, speed, accel: CRANE_AI.accel }, dt);
      }
    }
    this.drops = this.drops.filter((d) => d.age < d.warn + (d.kind === 'magnet' ? CRANE_AI.pull : 0.9));
  }

  private crash(d: Drop, by: Robot): void {
    for (const foe of this.hostiles(by)) {
      if (footprintGap(d.pos, foe.pos, foe.heading, foe.rig.half) > d.radius) continue;
      const l = Math.hypot(foe.pos.x - d.pos.x, foe.pos.z - d.pos.z);
      const dir = l > 0.05 ? { x: (foe.pos.x - d.pos.x) / l, z: (foe.pos.z - d.pos.z) / l } : forward(foe.heading);
      this.damage(foe, by.index, 'wreck', CRANE_AI.damage, { ...d.pos }, dir, 0);
      this.pushRobot(foe, dir, CRANE_AI.push * clamp(10 / foe.rig.mass, 0.6, 1.3));
      foe.boostLeft = 0;
      foe.stagger = Math.max(foe.stagger, CRANE_AI.stagger);
      foe.lastImpactAt = this.time;
    }
    this.barrels.forEach((b, i) => {
      if (!b.gone && Math.hypot(b.x - d.pos.x, b.z - d.pos.z) < d.radius) this.light(i, by.index);
    });
  }

  private stepMines(live: boolean, dt: number): void {
    this.mines = this.mines.filter((m) => {
      m.age += dt;
      if (m.age > MINE.life) return false;
      if (m.beacon) m.beacon = Math.max(0, m.beacon - dt);
      if (!live || m.age < MINE.arm) return true;
      const owner = this.robots[m.owner]!;
      const target = this.robots.find((t) => t.team !== owner.team && !t.dead && !t.out
        && footprintGap(m.pos, t.pos, t.heading, t.rig.half) <= MINE.radius);
      if (!target) return true;
      const dx = m.pos.x - target.pos.x;
      const dz = m.pos.z - target.pos.z;
      const l = Math.hypot(dx, dz) || 1;
      const dir = { x: -dx / l, z: -dz / l };
      this.events.push({ type: 'blast', at: m.pos });
      this.lightOilNear(m.pos, 1, m.owner);
      this.damage(target, m.owner, 'mine', MINE.damage * (owner.rig.mineScale ?? 1) * this.edge(owner, 'mines') * (this.path(owner, 'cluster') ? TUNE.clusterDamage : 1), m.pos, dir, 0);
      this.pushRobot(target, dir, MINE.push * clamp(10 / target.rig.mass, 0.6, 1.3));
      target.boostLeft = 0;
      target.stagger = Math.max(target.stagger, MINE.stagger);
      if (this.path(owner, 'shock')) this.stall(target, TUNE.shockStall);
      target.lastImpactAt = this.time;
      return false;
    });
  }

  /** Every fourth hit by touch jumps to the enemy once. */
  private chargeCoil(source: Robot, target: Robot, from: Chain): void {
    const coil = source.find('coil');
    if (!coil) return;
    coil.charge += 1;
    if (coil.charge < COIL.every) return;
    coil.charge = 0;
    const chain = this.extend(from, 'arc');
    if (!chain || Math.hypot(target.pos.x - source.pos.x, target.pos.z - source.pos.z) > COIL.range) return;
    this.zap(source, source, target, chain);
    if (source.index !== 0 || !this.mods.has('leech')) return;
    if (this.time - this.leechAt >= MOD_RULES.leechEvery) {
      this.leechAt = this.time;
      source.hp = Math.min(source.rig.hp, source.hp + MOD_RULES.leechHeal);
      this.events.push({ type: 'mod', mod: 'leech', at: { ...source.pos } });
    }
    const next = this.hostiles(source).find((r) => r !== target
      && Math.hypot(r.pos.x - target.pos.x, r.pos.z - target.pos.z) <= MOD_RULES.jumpRange);
    const jump = next && this.extend(chain, 'jump');
    if (next && jump) this.zap(source, target, next, jump);
  }

  private zap(source: Robot, from: Robot, to: Robot, chain: Chain): void {
    const dx = to.pos.x - from.pos.x;
    const dz = to.pos.z - from.pos.z;
    const l = Math.hypot(dx, dz) || 1;
    const at = this.facingPoint(from, to);
    this.events.push({ type: 'arc', from: { ...from.pos }, to: at });
    this.damage(to, source.index, 'arc', COIL.damage, at, { x: dx / l, z: dz / l }, 0, { chain });
  }

  /** Start a barrel's fuse. */
  light(index: number, by: number | null): void {
    const b = this.barrels[index]!;
    if (b.gone || b.fuse !== null) return;
    b.fuse = BARREL.fuse;
    b.by = by;
    this.events.push({ type: 'fuse', at: { x: b.x, z: b.z } });
  }

  private stepBarrels(playing: Robot[], before: Vec2[], live: boolean, dt: number): void {
    this.barrels.forEach((b, i) => {
      if (b.gone) return;
      if (b.fuse === null) {
        for (const r of playing) {
          const v = before[r.index]!;
          if (Math.hypot(v.x, v.z) >= BARREL.lightSpeed && footprintGap(b, r.pos, r.heading, r.rig.half) < BARREL.radius + 0.45) {
            // Only driving into it counts, not driving past.
            const toward = (b.x - r.pos.x) * v.x + (b.z - r.pos.z) * v.z;
            if (toward > 0) this.light(i, r.launched?.by ?? r.index);
          }
        }
        return;
      }
      b.fuse -= dt;
      if (b.fuse > 0) return;
      b.gone = true;
      this.physics.removeBarrel(i);
      const at = { x: b.x, z: b.z };
      this.events.push({ type: 'blast', at });
      this.lightOilNear(at, BARREL.blast, b.by);
      this.barrels.forEach((o, j) => {
        if (Math.hypot(o.x - b.x, o.z - b.z) < BARREL.blast + 0.6) this.light(j, b.by);
      });
      if (!live) return;
      for (const r of playing) {
        const gap = footprintGap(at, r.pos, r.heading, r.rig.half);
        if (r.dead || gap > BARREL.blast) continue;
        const l = Math.hypot(r.pos.x - b.x, r.pos.z - b.z) || 1;
        const dir = { x: (r.pos.x - b.x) / l, z: (r.pos.z - b.z) / l };
        const near = 1 - (1 - BARREL.edge) * (gap / BARREL.blast);
        this.damage(r, b.by === r.index ? null : b.by, 'barrel', Math.round(BARREL.damage * near), at, dir, 0);
        this.pushRobot(r, dir, BARREL.push * near * clamp(10 / r.rig.mass, 0.5, 1.3));
        r.boostLeft = 0;
        r.stagger = Math.max(r.stagger, BARREL.stagger);
        r.lastImpactAt = this.time;
      }
    });
  }

  private lightOil(index: number, by: number | null): void {
    const s = this.slicks[index]!;
    if (s.catch > 0 || s.burn > 0 || s.rest > 0) return;
    s.catch = OIL.catch;
    s.by = by;
    const { x, z } = this.arena.slicks[index]!;
    this.events.push({ type: 'oilLit', at: { x, z } });
  }

  private lightOilNear(at: Vec2, reach: number, by: number | null): void {
    this.arena.slicks.forEach((s, i) => {
      if (rectGap(s, at.x, at.z) <= reach) this.lightOil(i, by);
    });
  }

  private icy(at: Vec2): boolean {
    return this.arena.slicks.some((s) => inRect(s, at.x, at.z)) || this.arena.ice.some((s) => inRect(s, at.x, at.z));
  }

  private stepSlicks(playing: Robot[], live: boolean, dt: number): void {
    this.slicks.forEach((s, i) => {
      if (s.rest > 0) s.rest = Math.max(0, s.rest - dt);
      else if (s.catch > 0) {
        s.catch -= dt;
        if (s.catch <= 0) s.burn = OIL.burn;
      } else if (s.burn > 0) {
        s.burn -= dt;
        if (s.burn <= 0) s.rest = OIL.rest;
        if (!live) return;
        for (const r of playing) {
          if (r.dead || r.burn > SIM.dt / 2 || !inRect(this.arena.slicks[i]!, r.pos.x, r.pos.z, 0.3)) continue;
          r.burn = OIL.interval;
          this.damage(r, s.by === r.index ? null : s.by, 'oil', OIL.damage, { ...r.pos }, { x: 0, z: -1 }, 0);
        }
      }
    });
  }

  private stepTracks(playing: Robot[]): void {
    for (const t of this.arena.tracks) {
      const saw = sawAt(t, this.time);
      const rules = trackRules(t);
      for (const r of playing) {
        // Too heavy and too long to be thrown about, or the train would take itself apart.
        if (r.tow || r.rig.id === 'roadtrain') continue;
        if (r.dead || r.sawn > 0 || footprintGap(saw, r.pos, r.heading, r.rig.half) > rules.radius) continue;
        r.sawn = rules.cooldown;
        // Thrown to the side it stands on, and carried a little the way the saw runs.
        const x = Math.sign(r.pos.x - t.x) || 1;
        const l = Math.hypot(1, 0.5);
        const dir = { x: x / l, z: (Math.sign(saw.vz) * 0.5) / l };
        this.damage(r, null, t.load ? 'load' : 'track', rules.damage, { x: saw.x + x * rules.radius * 0.8, z: saw.z }, dir, 0);
        this.pushRobot(r, dir, rules.push * clamp(10 / r.rig.mass, 0.6, 1.3));
        r.boostLeft = 0;
        r.stagger = Math.max(r.stagger, rules.stagger);
        r.lastImpactAt = this.time;
      }
    }
  }

  zoneNow(i: number): { phase: ZonePhase; t: number } {
    return zoneState(this.arena.zones[i]!, this.time, this.fired[i]!.at);
  }

  /** Whether driving onto a switch would do anything now. */
  switchReady(i: number): boolean {
    const s = this.arena.switches[i]!;
    if (s.zone !== undefined) {
      const { phase, t } = this.zoneNow(s.zone);
      return phase === 'idle' && t >= 1;
    }
    const oil = this.slicks[s.slick!]!;
    return oil.catch <= 0 && oil.burn <= 0 && oil.rest <= 0;
  }

  private stepSwitches(playing: Robot[]): void {
    this.arena.switches.forEach((s, i) => {
      for (const r of playing) {
        const on = !r.dead && footprintGap(s, r.pos, r.heading, r.rig.half) < SWITCH.radius * 0.5;
        const was = this.standing[i]!.has(r.index);
        if (!on) this.standing[i]!.delete(r.index);
        if (!on || was) continue;
        this.standing[i]!.add(r.index);
        if (!this.switchReady(i)) continue;
        this.events.push({ type: 'switch', index: i, by: r.index });
        if (s.zone !== undefined) this.fired[s.zone] = { at: this.time, by: r.index };
        else this.lightOil(s.slick!, r.index);
      }
    });
  }

  /** Floor that hurts now or is about to, the same for every driver. A press on a switch takes them by surprise at first. */
  hotFloor(): Rect[] {
    return [
      ...this.arena.zones.filter((z, i) => {
        const { phase, t } = this.zoneNow(i);
        return phase === 'live' || (phase === 'warn' && (!z.manual || t > SWITCH.notice));
      }),
      ...this.arena.slicks.filter((_, i) => this.slicks[i]!.catch > 0 || this.slicks[i]!.burn > 0),
    ];
  }

  /** Presses strike once per slam. Vents burn in fixed ticks. */
  private stepZones(playing: Robot[]): void {
    this.arena.zones.forEach((z, i) => {
      if (this.zoneNow(i).phase !== 'live') return;
      const press = z.kind === 'press';
      const { at, by } = this.fired[i]!;
      const cycle = z.manual ? at : Math.floor((this.time + z.offset) / (press ? PRESS : VENT).period);
      const first = this.zoneCycle[i] !== cycle;
      this.zoneCycle[i] = cycle;
      if (first && press) this.events.push({ type: 'slam', zone: i });
      if (press && !first) return;
      for (const r of playing) {
        if (r.dead || !inRect(z, r.pos.x, r.pos.z, press ? 0.35 : 0.45)) continue;
        const f = forward(r.heading);
        if (press) {
          this.damage(r, by === r.index ? null : by, 'press', PRESS.damage, { x: r.pos.x + f.x * 0.2, z: r.pos.z + f.z * 0.2 }, { x: 0, z: 1 }, 0);
          r.boostLeft = 0;
          r.stagger = Math.max(r.stagger, PRESS.stagger);
          r.lastImpactAt = this.time;
          r.vel = { x: r.vel.x * 0.2, z: r.vel.z * 0.2 };
          this.pushRobot(r, f, 0);
        } else if (r.burn <= SIM.dt / 2) {
          r.burn = VENT.interval;
          this.damage(r, null, 'fire', VENT.damage, { ...r.pos }, { x: 0, z: -1 }, 0);
        }
      }
    });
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
      const step = Math.min(CANNON.speed * dt, p.range - p.travelled);
      const owner = this.robots[p.owner]!;
      const wall = this.physics.rayWall(p.pos, p.dir, step);
      let hull: { distance: number; point: Vec2; mount: Mount | null; target: Robot } | null = null;
      for (const target of this.robots) {
        if (target.team === owner.team || target.out || p.through?.includes(target.index)) continue;
        const hit = this.physics.rayHull(p.pos, p.dir, step, target.hull);
        if (hit && (!hull || hit.distance < hull.distance)) hull = { ...hit, target };
      }
      if (hull && (!wall || hull.distance <= wall.distance)) {
        const { target } = hull;
        if (live) {
          const amount = p.owner !== 0 ? MARKSMAN_AI.shotDamage : (p.aimed ? CANNON.damage : CANNON.tapDamage) * p.power;
          this.damage(target, p.owner, 'cannon', amount, hull.point, p.dir, 0, { part: target.partAt(hull.mount), pierce: !!p.through });
          this.pushRobot(target, p.dir, CANNON.push * p.power);
        }
        this.events.push({ type: 'shotEnd', point: hull.point, wall: false });
        if (!p.through) return false;
        p.through.push(target.index);
        p.pos = { ...hull.point };
        p.travelled += hull.distance;
        return p.travelled < p.range - 1e-6;
      }
      if (wall) {
        this.barrels.forEach((b, i) => {
          if (Math.hypot(b.x - wall.point.x, b.z - wall.point.z) < BARREL.radius + 0.12) this.light(i, p.owner);
        });
        this.events.push({ type: 'shotEnd', point: wall.point, wall: true });
        return false;
      }
      p.pos = { x: p.pos.x + p.dir.x * step, z: p.pos.z + p.dir.z * step };
      p.travelled += step;
      return p.travelled < p.range - 1e-6;
    });
  }

  private stepOvertime(dt: number): void {
    if (this.time < this.overtimeAt) return;
    if (!this.overtimeAnnounced) {
      this.overtimeAnnounced = true;
      this.events.push({ type: 'overtime' });
    }
    const scale = this.zone;
    for (const r of this.robots) {
      if (r.out || r.dead) continue;
      r.outside = scale < this.arena.scale - 1e-9 && insideMargin(r.pos, scale) < 0;
      if (!r.outside) continue;
      const amount = MATCH.zoneDps * dt;
      this.zoneHit[r.index] += amount;
      const len = Math.hypot(r.pos.x, r.pos.z) || 1;
      const hit = this.applyDamage(r, null, 'zone', amount, r.pos, { x: -r.pos.x / len, z: -r.pos.z / len }, 0);
      // Report in whole-HP ticks so feedback stays readable.
      if (this.zoneHit[r.index]! >= 4) {
        this.events.push({ type: 'hit', hit: { ...hit, damage: this.zoneHit[r.index]! } });
        this.zoneHit[r.index] = 0;
      }
    }
  }

  private damage(
    target: Robot, source: number | null, weapon: WeaponId, amount: number, point: Vec2, dir: Vec2, speed: number,
    extra: { flank?: boolean; part?: RobotPart | null; chain?: Chain; pierce?: boolean } = {},
  ): void {
    if (amount <= 0 || target.out) return;
    const chain = extra.chain ?? this.newChain();
    const hit = this.applyDamage(target, source, weapon, amount, point, dir, speed, extra.flank, extra.part, chain, extra.pierce);
    if (target.index > 0 && speed > 0 && (!this.bestImpact || hit.damage > this.bestImpact.damage)) {
      if (source === 0) this.bestImpact = { damage: hit.damage, speed };
    }
    this.events.push({ type: 'hit', hit });
    const by = source !== null && target.index === 0 ? this.robots[source]!.mind : null;
    if (by && hit.damage >= MIND.gloatFor) by.pleased = this.time;
    if (extra.part) this.checkPart(target, extra.part, source);
    else if (target.index > 0 && WEARS.has(weapon)) {
      // Nothing can reach a roof squarely, so what hits the bare hull shakes loose what sits on top.
      const roof = target.partAt('roof');
      if (roof) {
        roof.durability -= hit.damage * PART_RULES.roofShare;
        this.checkPart(target, roof, source);
      }
    }
    if (target.index === 0) for (const p of target.parts) this.checkPart(target, p, source);
    if (weapon === 'wall' && target.index > 0 && target.dead && this.mods.has('flywheel') && !target.fallen) {
      this.player.boostCooldown = 0;
      this.events.push({ type: 'mod', mod: 'flywheel', at: { ...this.player.pos } });
    }
    // Judged by where the player stands, not by which corner the blade met first.
    if (source === 0 && target.index > 0 && hitSide(target.pos, target.heading, this.player.pos) === 'rear') this.backstab(weapon, point);
    if (source !== null && CONTACT_HITS.has(weapon)) this.chargeCoil(this.robots[source]!, target, chain);
  }

  private backstab(weapon: WeaponId, at: Vec2): void {
    const part = ({ blade: 'swing', cannon: 'cannon', piston: 'piston', flail: 'flail' } as Partial<Record<WeaponId, PartId>>)[weapon];
    if (!part || !this.mods.has('backstab') || this.time - this.backstabAt < MOD_RULES.backstabEvery) return;
    this.backstabAt = this.time;
    for (const p of this.player.parts) {
      if (p.part !== part || !p.intact) continue;
      p.cooldown /= 2;
      p.reload /= 2;
      if (part === 'cannon' && p.reload <= 0) p.ammo = Math.min(CANNON.magazine, p.ammo + 2);
    }
    this.events.push({ type: 'mod', mod: 'backstab', at });
  }

  private newChain(): Chain {
    return { root: this.nextRoot++, via: [] };
  }

  private checkPart(target: Robot, part: RobotPart, source: number | null): void {
    if (part.durability > 1e-6 || !part.intact) return;
    this.breakPart(target, part);
    if (source !== 0 || !this.mods.has('clamp')) return;
    this.stall(target, MOD_RULES.stall);
    for (const p of target.parts) if (p.intact) p.durability = Infinity;
    this.events.push({ type: 'mod', mod: 'clamp', at: { ...target.pos } });
  }

  /** Power out: it stands there and drops whatever it was about to do. */
  private stall(target: Robot, time: number): void {
    target.stun = Math.max(target.stun, time);
    target.boostLeft = 0;
    target.intent = 'recover';
    target.chargeLine = target.intake = target.whirl = null;
    target.lastImpactAt = this.time;
  }

  breakPart(target: Robot, part: RobotPart): void {
    if (!part.intact) return;
    part.intact = false;
    part.biting = false;
    const at = this.partPosition(target, part);
    this.physics.removePart(target.hull, part.mount);
    target.rig = strip(target.rig, part.part);
    if (part.part === 'flail') target.whirl = null;
    this.events.push({ type: 'partBroken', robot: target.index, part: part.part, mount: part.mount, at });
    if (target.index !== 0) return;
    if (this.loss === undefined && part.part !== 'repair') this.loss = { part, at: this.time };
    this.improvise();
  }

  /** With no weapon left to aim or swing, bent brackets have to do: they bite like spikes when you ram. */
  private improvise(): void {
    const me = this.player;
    if (me.rig.spikes || hasMainWeapon(me.parts.filter((p) => p.intact))) return;
    me.rig = { ...me.rig, spikes: true, spikeScale: BRACKETS };
    this.events.push({ type: 'unarmed' });
  }

  partPosition(r: Robot, f: Fitting): Vec2 {
    const o = mountOffset(r.rig, f.mount);
    const n = forward(r.heading);
    const x = o.x + o.nx * 0.3;
    const z = o.z + o.nz * 0.3;
    return { x: r.pos.x + n.x * z + n.z * x, z: r.pos.z + n.z * z - n.x * x };
  }

  private applyDamage(
    target: Robot, source: number | null, weapon: WeaponId, amount: number, point: Vec2, dir: Vec2, speed: number, flank = false,
    part: RobotPart | null = null, chain: Chain = { root: 0, via: [] }, pierce = false,
  ): HitInfo {
    const side = hitSide(target.pos, target.heading, point);
    if (target.index === 0) part = this.wearDown(target, side, weapon, amount);
    const struck = part && Number.isFinite(part.durability) ? { id: part.part, damage: amount } : null;
    if (part && struck && target.index !== 0) {
      part.durability -= amount;
      amount *= PART_RULES.passThrough;
    }
    const everywhere = pierce || THROUGH_PLATE.has(weapon);
    const plating = everywhere ? 0 : weapon === 'cannon' && side === 'front' ? target.rig.screen ?? target.rig.armor?.front ?? 0 : target.rig.armor?.[side] ?? 0;
    amount *= 1 - plating;
    if (!everywhere && target.partAt(side)?.part === 'plate') amount *= 1 - PART_RULES.plateReduction;

    const hit: HitInfo = {
      target: target.index, source, weapon, damage: amount, point, dir, speed, flank, time: this.time,
      side, part: struck, blocked: plating > 0.5, chain,
    };
    const who = target.index === 0 ? 0 : 1;
    // What rivals do to each other is not the player's doing.
    if (who === 0 || !source) {
      const tally = (this.taken[who][weapon] ??= { hits: 0, damage: 0 });
      tally.hits += 1;
      tally.damage += amount;
    }
    if (target.hp > 0 && target.hp - amount <= 1e-6) this.finalHit[who] = hit;
    target.hp = target.hp - amount <= 1e-6 ? 0 : target.hp - amount;
    target.hurtAt = this.time;
    this.lastHit = hit;
    return hit;
  }

  /** The player's own gear takes the hit along with the hull. Returns the part that was struck squarely. */
  private wearDown(me: Robot, side: HitSide, weapon: WeaponId, amount: number): RobotPart | null {
    const roof = me.partAt('roof');
    if (weapon === 'press' || weapon === 'wreck') {
      if (roof) roof.durability -= amount;
      return roof;
    }
    if (!WEARS.has(weapon)) return null;
    const part = me.partAt(side);
    if (part) part.durability -= amount;
    else if (roof) roof.durability -= amount * PART_RULES.roofShare;
    return part;
  }

  /** Runs once per step after all damage, so mutual destruction is a draw. */
  private checkFinish(): void {
    const me = this.player;
    const others = this.robots.slice(1);
    for (const r of others) {
      if (!r.tow) continue;
      // Lose the wagon in front and it hooks on to the next one up. Lose the cab and the lot is scrap.
      while (r.tow.out && r.tow.tow) r.tow = r.tow.tow;
      let cab = r.tow;
      while (cab.tow) cab = cab.tow;
      if (cab.dead) r.hp = 0;
    }
    const fallen = this.robots.filter((r) => r.dead && !r.fallen);
    const left = others.some((r) => !r.dead);
    if (me.dead || !left) {
      this.conclude(me.dead && !left ? null : me.dead ? 1 : 0, 'knockout');
    } else if (this.goal && this.timeLeft <= 1e-6) {
      this.conclude(this.goal === 'survive' ? 0 : 1, this.goal === 'survive' ? 'endured' : 'escaped');
    } else if (this.time >= this.endsAt - 1e-6) {
      const diff = me.hp / me.rig.hp - this.bestShare();
      this.conclude(Math.abs(diff) < 1e-4 ? null : diff > 0 ? 0 : 1, 'decision');
    }
    for (const r of fallen) {
      r.fallen = true;
      this.events.push({ type: 'ko', robot: r.index });
      if (this.phase !== 'fight') continue;
      // The fight goes on, so the wreck leaves the floor.
      r.out = true;
      r.intent = 'idle';
      r.chargeLine = r.intake = r.whirl = null;
      this.physics.retire(r.hull);
    }
  }

  private bestShare(): number {
    return Math.max(...this.robots.slice(1).map((r) => r.hp / r.rig.hp));
  }

  private conclude(winner: 0 | 1 | null, by: DuelResult['by']): void {
    this.phase = 'ko';
    this.koTime = 0;
    for (const r of this.robots) {
      r.chargeLine = r.intake = r.whirl = null;
      r.intent = 'idle';
      for (const p of r.parts) p.aiming = false;
    }
    const others = this.robots.slice(1);
    this.result = {
      winner, by, time: this.time, hp: [this.player.hp, others.reduce((s, r) => s + r.hp, 0)],
      share: [this.player.hp / this.player.rig.hp, this.bestShare()],
      taken: this.taken, bestImpact: this.bestImpact, finalHit: this.finalHit,
      // Whoever still runs when the clock stops leaves with all it has.
      salvage: this.wreckage(by === 'endured' || by === 'escaped' ? others.filter((r) => r.dead) : others),
      lost: this.player.parts.filter((p) => !p.intact).map(({ part, mount }) => ({ part, mount })),
    };
  }

  /** What is left to take. Two of the same thing count once. */
  private wreckage(from: Robot[]): DuelResult['salvage'] {
    const found = new Map<PartId, boolean>();
    for (const p of from.flatMap((r) => r.parts)) {
      const loot = PARTS[p.part].loot === undefined ? p.part : PARTS[p.part].loot;
      if (loot) found.set(loot, found.get(loot) || p.intact);
    }
    return [...found].map(([part, intact]) => ({ part, intact }));
  }

  /** Relative bearing from one robot to another, 0 means dead ahead. */
  static bearing(from: { pos: Vec2; heading: number }, to: Vec2): number {
    return wrapAngle(headingOf(to.x - from.pos.x, to.z - from.pos.z) - from.heading);
  }
}
