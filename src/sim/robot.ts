import { PART_RULES, actionsOf, type Fitting, type Mount, type PartId } from '../config/parts';
import { CANNON, type PrimaryKind, type RigDef } from '../config/tuning';
import type { Vec2 } from './math';
import type { HullBody } from './physics';

export type Intent = 'idle' | 'approach' | 'lineup' | 'telegraph' | 'locked' | 'charge' | 'recover' | 'reposition'
  | 'circle' | 'spinup' | 'press';

export interface RobotPart extends Fitting {
  /** Remaining durability. Infinite for player gear, which cannot break yet. */
  durability: number;
  intact: boolean;
  /** Seconds until it can act again: a saw's next bite, a blade's next sweep, a gun's next shot. */
  cooldown: number;
  /** Saws only: cutting right now. */
  biting: boolean;
  /** Remembers a press made just before the cooldown ended. */
  buffer: number;
  /** Seconds into the current sweep, shove or pull, or -1 when idle. */
  active: number;
  /** This sweep or shove has already landed. */
  landed: boolean;
  /** Guns only: world heading of the barrel, and its magazine. */
  turret: number;
  ammo: number;
  reload: number;
  aiming: boolean;
  /** Coils only: touches counted toward the next arc. */
  charge: number;
}

/** One action button. The brake has no part behind it. */
export interface Action { kind: PrimaryKind; part: RobotPart | null }

export class Robot {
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
  stagger = 0;
  handbrake = false;
  wall: Vec2 | null = null;

  boostBuffer = 0;

  /** Wall contact bookkeeping, mirrors the hull pair rules. */
  wallArmed = true;
  wallCooldown = 0;

  /** Fight time of the most recent hard impact of any kind. */
  lastImpactAt = -Infinity;
  outside = false;

  intent: Intent = 'idle';
  /** Announced attack line, drawn on the floor. */
  chargeLine: { heading: number; length: number } | null = null;

  constructor(public rig: RigDef, readonly index: 0 | 1, readonly hull: HullBody, fittings: Fitting[] = [], breakable = false) {
    this.parts = fittings.map((f) => ({
      part: f.part, mount: f.mount, durability: breakable ? PART_RULES.durability : Infinity, intact: true,
      cooldown: 0, biting: false, buffer: 0, active: -1, landed: false,
      turret: hull.heading, ammo: CANNON.magazine, reload: 0, aiming: false, charge: 0,
    }));
    // Enemies work their gear through their own driver, so only players get buttons.
    this.actions = breakable ? [] : actionsOf(rig, this.parts).map((a) => ({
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
    this.vel = this.hull.vel;
    this.omega = this.hull.omega;
  }
}
