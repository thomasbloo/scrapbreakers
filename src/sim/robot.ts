import { CANNON, type RigDef } from '../config/tuning';
import type { Vec2 } from './math';
import type { HullBody } from './physics';

export type Intent = 'idle' | 'approach' | 'lineup' | 'telegraph' | 'locked' | 'charge' | 'recover' | 'reposition';

export class Robot {
  hp: number;
  pos: Vec2;
  heading: number;
  vel: Vec2 = { x: 0, z: 0 };
  omega = 0;
  /** Transform one step ago, for interpolated rendering. */
  prev: { x: number; z: number; heading: number };

  boostLeft = 0;
  boostCooldown = 0;
  stagger = 0;
  handbrake = false;
  wall: Vec2 | null = null;

  /** Seconds since the slash began, or -1 when idle. */
  slashTime = -1;
  slashHit = false;
  slashCooldown = 0;

  /** World heading of the turret. */
  turret: number;
  ammo = CANNON.magazine;
  shotCooldown = 0;
  reload = 0;
  aiming = false;

  attackBuffer = 0;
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

  constructor(readonly rig: RigDef, readonly index: 0 | 1, readonly hull: HullBody) {
    this.hp = rig.hp;
    this.pos = hull.pos;
    this.heading = hull.heading;
    this.turret = this.heading;
    this.prev = { ...this.pos, heading: this.heading };
  }

  get speed(): number {
    return Math.hypot(this.vel.x, this.vel.z);
  }
  get boosting(): boolean {
    return this.boostLeft > 0;
  }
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
