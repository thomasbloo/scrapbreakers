import { PARTS, PART_RULES, actionsOf, isOutside, ownDurability, type Fitting, type Mount, type PartId } from '../config/parts';
import { CANNON, type PlayerRigId, type PrimaryKind, type RigDef } from '../config/tuning';
import type { Vec2 } from './math';
import type { Mind } from './mind';
import type { HullBody } from './physics';

export type Intent = 'idle' | 'approach' | 'lineup' | 'telegraph' | 'locked' | 'charge' | 'recover' | 'reposition'
  | 'circle' | 'spinup' | 'press' | 'aim' | 'aimlock' | 'fire' | 'reload' | 'windup' | 'shove' | 'intake' | 'suck'
  | 'ignite' | 'burn' | 'spinwarn' | 'whirl' | 'mend' | 'swingwarn' | 'pullwarn' | 'flee' | 'lift' | 'lure'
  | 'wait' | 'doubt' | 'guard' | 'gloat' | 'flank' | 'overrun';

/** Attacks in progress. Team mates wait their turn, and nothing steers mid-attack. */
export const COMMITTED: ReadonlySet<Intent> = new Set<Intent>([
  'telegraph', 'locked', 'charge', 'spinup', 'press', 'aim', 'aimlock', 'fire', 'windup', 'shove', 'intake', 'suck', 'ignite', 'burn', 'spinwarn', 'whirl', 'swingwarn', 'pullwarn', 'lift', 'lure',
]);

export interface RobotPart extends Fitting {
  /** Remaining durability, and what it started with. Infinite for gear that cannot break. */
  durability: number;
  full: number;
  intact: boolean;
  /** Seconds until it can act again: a saw's next bite, a blade's next sweep, a gun's next shot. */
  cooldown: number;
  /** Cutting, burning or repairing right now. */
  biting: boolean;
  /** Remembers a press made just before the cooldown ended. */
  buffer: number;
  /** Seconds into the current sweep, shove or pull, or -1 when idle. */
  active: number;
  /** This sweep or shove has already landed. */
  landed: boolean;
  /** Blades only: on the way back of a double swing. */
  back: boolean;
  /** Robots this sweep has already cut. */
  struck: number[];
  /** Guns only: world heading of the barrel, and its magazine. */
  turret: number;
  ammo: number;
  reload: number;
  aiming: boolean;
  /** Coils only: touches counted toward the next arc. */
  charge: number;
  /** Flamethrowers only: the trigger, and heat from 0 to 1. */
  held: boolean;
  heat: number;
}

/** Where a hit came from: the first hit in the chain and every effect it has already passed through. */
export interface Chain { root: number; via: string[] }

/** One action button. The brake has no part behind it. */
export interface Action { kind: PrimaryKind; part: RobotPart | null }

/** Whose rules a robot's gear follows: never breaks, yours, or an opponent's. */
export type Wear = 'none' | 'own' | 'loot';

const toughness = (part: PartId, wear: Wear): number =>
  (wear === 'none' ? Infinity : wear === 'own' ? ownDurability(part) : PARTS[part].durability ?? PART_RULES.durability);

export class Robot {
  /** Everything on the outside. Wheels and engines only show in `rig`. */
  readonly parts: RobotPart[];
  /** Buttons in order, at most two. */
  readonly actions: Action[];
  /** False while a saw is jammed. */
  sawRunning = true;
  hp: number;
  pos: Vec2;
  heading: number;
  vel: Vec2 = { x: 0, z: 0 };
  omega = 0;
  /** Transform one step ago, for interpolated rendering. */
  prev: { x: number; z: number; heading: number };

  boostLeft = 0;
  /** Set while a boost runs, so its end can be noticed whatever cut it short. */
  wasBoosting = false;
  boostCooldown = 0;
  /** Time left in which speed above cruise runs out softly. */
  glide = 0;
  /** How long the tyres have been sliding, and how loose they are allowed to get. */
  drift = 0;
  loose = 1;
  /** Speed along a wall it is grinding against, and where. */
  scrape: { speed: number; at: Vec2 } | null = null;
  stagger = 0;
  handbrake = false;
  wall: Vec2 | null = null;
  /** Computer drivers: the corner it is driving round, how long it has been pressed against something, and which way it is backing out. */
  via: Vec2 | null = null;
  wedged = 0;
  backOut: { dir: Vec2; left: number } | null = null;

  boostBuffer = 0;

  /** Wall contact bookkeeping, mirrors the hull pair rules. */
  wallArmed = true;
  wallCooldown = 0;

  /** Fight time of the most recent hard impact of any kind. */
  lastImpactAt = -Infinity;
  /** When a battering ram last sent it flying. */
  battered = -Infinity;
  outside = false;
  /** Destruction has been announced. */
  fallen = false;
  /** Destroyed while the fight goes on: off the floor and out of play. */
  out = false;
  /** Seconds left without power. */
  stun = 0;
  /** Sliding from a shove: by whom, and for how long it still counts. */
  launched: { by: number; left: number; chain: Chain } | null = null;
  /** Velocity a conveyor is adding this step. */
  carry: Vec2 = { x: 0, z: 0 };
  /** When it was last allowed to start an attack. */
  attackGranted = -Infinity;
  /** Next burn from a vent or from oil, and next cut from a floor saw. */
  burn = 0;
  sawn = 0;
  slip = false;
  /** Burning fuel stuck to it: seconds left, time to the next tick, and whose it is. */
  ablaze: { left: number; next: number; by: number; chain: Chain } | null = null;
  /** Safe until then from the weight of whatever its magnet is pulling in. */
  reelUntil = -1;
  /** Fight time of the last damage of any kind, and health its repair arm has given back. */
  hurtAt = 0;
  mended = 0;
  /** Everything within reach on all sides, announced and then hitting. */
  whirl: { on: boolean; radius: number; damage: number } | null = null;
  /** When the whirl may next hit each robot. */
  whirlNext: number[] = [];

  /** What it is hitched to. */
  tow: Robot | null = null;
  /** The last boss is built like the player's own rig. */
  like: PlayerRigId | null = null;

  /** Mounts carrying something taken from the player in an earlier run. */
  stolen: readonly Mount[] = [];

  /** Opponents only: temperament, mood and what it has learned. */
  mind: Mind | null = null;
  intent: Intent = 'idle';
  /** Announced attack line, drawn on the floor. */
  chargeLine: { heading: number; length: number } | null = null;
  /** Pull cone, announced and then running. */
  intake: { on: boolean; half: number } | null = null;

  constructor(
    public rig: RigDef, readonly index: number, readonly team: number, readonly hull: HullBody, readonly fittings: Fitting[] = [], wear: Wear = 'none',
  ) {
    this.parts = fittings.filter(isOutside).map((f) => ({
      part: f.part, mount: f.mount, durability: toughness(f.part, wear), full: toughness(f.part, wear), intact: true,
      cooldown: 0, biting: false, buffer: 0, active: -1, landed: false, back: false, struck: [],
      turret: hull.heading, ammo: CANNON.magazine, reload: 0, aiming: false, charge: 0, held: false, heat: 0,
    }));
    this.actions = actionsOf(rig, this.parts).map((a) => ({
      kind: a.kind, part: this.parts.find((p) => p.mount === a.fitting?.mount) ?? null,
    }));
    this.hp = rig.hp;
    this.pos = hull.pos;
    this.heading = hull.heading;
    this.prev = { ...this.pos, heading: this.heading };
  }

  get speed(): number {
    return Math.hypot(this.vel.x, this.vel.z);
  }
  get boosting(): boolean {
    return this.boostLeft > 0;
  }
  partAt(mount: Mount | null): RobotPart | null {
    return mount ? this.parts.find((p) => p.mount === mount && p.intact) ?? null : null;
  }
  has(part: PartId): boolean {
    return this.parts.some((p) => p.part === part && p.intact);
  }
  /** First fitted part of a kind, for the display and for tests. */
  find(part: PartId): RobotPart | null {
    return this.parts.find((p) => p.part === part && p.intact) ?? null;
  }
  get ammo(): number { return this.find('cannon')?.ammo ?? 0; }
  get slashCooldown(): number { return this.find('swing')?.cooldown ?? 0; }
  get dead(): boolean {
    return this.hp <= 0;
  }

  readBody(): void {
    this.pos = this.hull.pos;
    this.heading = this.hull.heading;
    const v = this.hull.vel;
    this.vel = { x: v.x - this.carry.x, z: v.z - this.carry.z };
    this.omega = this.hull.omega;
  }
}
