import { OIL } from '../config/arenas';
import { DRIVE, PLAIN_DRIVE, type RigDef } from '../config/tuning';
import { DEG, clamp, forward, headingOf, moveToward, wrapAngle, type Vec2 } from './math';

/** What a driver asks of one action button. */
export interface ActionInput {
  /** Edge: slash, shove, pull, or one auto-aimed shot. */
  attack: boolean;
  /** Level: handbrake. */
  hold: boolean;
  /** World heading for the gun, or null to leave it alone. */
  aim: number | null;
  /** Level: keep firing along `aim`. */
  fire: boolean;
}

/** The only thing a driver, human or AI, can say to a robot for one step. The base fields are the big button. */
export interface Command extends ActionInput {
  /** Desired world direction, length 0..1. Dead zones are applied by the input layer. */
  move: Vec2;
  /** Drive tail-first along `move`. Used by the AI to back off. */
  reverse?: boolean;
  /** AI only: the place `move` is heading for, so that blocks in between can be driven round. */
  goal?: Vec2;
  /** Edge: start a boost. */
  boost: boolean;
  /** The smaller action button, when the rig has a second one. */
  second?: ActionInput;
}

export const idleAction = (): ActionInput => ({ attack: false, hold: false, aim: null, fire: false });

export const idleCommand = (): Command => ({
  move: { x: 0, z: 0 }, boost: false, attack: false, hold: false, aim: null, fire: false,
});

export interface DriveState {
  heading: number;
  vx: number;
  vz: number;
  omega: number;
  /** Seconds of reduced control left after an impact. */
  stagger: number;
  boosting: boolean;
  /** Normal pointing away from the wall it is touching, otherwise null. */
  wall: Vec2 | null;
  /** On oil. */
  slip?: boolean;
  /** Seconds left of the current boost, and of its run-out. */
  boostLeft?: number;
  glide?: number;
  /** How loose the tyres may get: 1 is the full amount, 0 never. */
  loose?: number;
}

/** Arcade vehicle model. Returns the velocities to hand to the physics step. */
export function stepDrive(s: DriveState, cmd: Command, rig: RigDef, dt: number): { vx: number; vz: number; omega: number } {
  const mag = Math.min(1, Math.hypot(cmd.move.x, cmd.move.z));
  const kit = rig.drive ?? PLAIN_DRIVE;
  const h = rig.handling;
  const slip = s.slip && !kit.sure;
  const f = forward(s.heading);
  const side = { x: f.z, z: -f.x };
  let along = s.vx * f.x + s.vz * f.z;
  let lateral = s.vx * side.x + s.vz * side.z;

  // A shallow meeting with a wall runs along it. Square on, it stops.
  const into = h && s.wall ? -(f.x * s.wall.x + f.z * s.wall.z) : 0;
  const scraping = s.wall && into > 0.02 && into < DRIVE.scrape && along > 0;
  if (scraping) [along, lateral] = [Math.hypot(s.vx, s.vz), 0];

  const staggered = s.stagger > 0;
  const steering = mag > 0;
  let err = 0;
  if (steering) {
    const want = headingOf(cmd.move.x, cmd.move.z) + (cmd.reverse ? Math.PI : 0);
    err = wrapAngle(want - s.heading);
  }

  let maxTurn = rig.turnDeg * DEG;
  if (cmd.hold && !s.boosting) maxTurn *= DRIVE.handbrakeTurn;
  if (s.boosting) maxTurn *= rig.boost.steer;
  if (staggered) maxTurn *= DRIVE.staggerSteer;
  const wantOmega = clamp(err * DRIVE.steerGain, -maxTurn, maxTurn);
  // A knock may spin the hull for a moment, then the driver wins it back.
  const omega = s.omega + (wantOmega - s.omega) * (1 - Math.exp(-(staggered ? 7 : h?.nimble ?? DRIVE.nimble) * dt));

  if (s.boosting) {
    // Strongest at the start. The average is the boost's nominal speed.
    const through = clamp((s.boostLeft ?? 0) / rig.boost.duration, 0, 1);
    along = rig.maxSpeed * rig.boost.mult * (1 + (s.boostLeft === undefined ? 0 : rig.boost.punch ?? 0) * (2 * through - 1));
    lateral *= Math.exp(-rig.boost.grip * Math.min(1, kit.grip * 2) * (slip ? 0.3 : 1) * dt);
  } else {
    const accel = (rig.maxSpeed / (h?.cruise ?? DRIVE.timeToCruise)) * kit.accel * (slip ? OIL.accel : 1);
    const brake = (rig.maxSpeed / (h?.coast ?? DRIVE.timeToCoast)) * kit.brake * (slip ? OIL.brake : 1);
    // Power fades in as the nose comes round, so a reversal turns before it drives.
    const align = clamp((Math.cos(err) - 0.1) / 0.75, 0, 1);
    let target = steering ? rig.maxSpeed * mag * align : 0;
    if (cmd.reverse) target *= -DRIVE.reverseSpeed;
    // Nose against a wall and the stick pointing elsewhere: ease back to make room.
    if (steering && s.wall && Math.abs(err) > 0.7 && f.x * s.wall.x + f.z * s.wall.z < -0.3) {
      target = -0.4 * rig.maxSpeed;
    }
    let rate = Math.abs(target) > Math.abs(along) && target * along >= 0 ? accel : brake;
    if (cmd.hold) {
      target = 0;
      rate = (rig.maxSpeed / DRIVE.handbrakeStopTime) * (slip ? OIL.brake : 1);
    }
    if (staggered) rate *= DRIVE.staggerAccel;
    if ((s.glide ?? 0) > 0 && !cmd.hold && along > rig.maxSpeed) rate *= DRIVE.glideBrake;
    along = moveToward(along, target, rate * dt);
    // Tyres that are already sliding hold less, so a hard turn at speed steps out and then bites.
    const slide = clamp((Math.abs(lateral) / rig.maxSpeed - DRIVE.slideFrom) / (DRIVE.slideFull - DRIVE.slideFrom), 0, 1);
    const hold = h ? h.grip * (1 - h.drift * (s.loose ?? 1) * slide) : DRIVE.lateralDamp;
    const was = Math.abs(lateral);
    lateral *= Math.exp(-(staggered ? DRIVE.staggerLateralDamp : hold * kit.grip) * (slip ? OIL.slide : 1) * dt);
    // What the tyres scrub off sideways partly goes the way the nose points, so a corner keeps its pace.
    if (h && !staggered && !cmd.hold && !slip && along >= 0 && along < target) along = Math.min(target, along + (was - Math.abs(lateral)) * DRIVE.carry);
  }

  if (scraping && s.wall) {
    const t = { x: f.x + into * s.wall.x, z: f.z + into * s.wall.z };
    const l = Math.hypot(t.x, t.z);
    const pace = along * Math.exp(-into * DRIVE.scrapeLoss * dt);
    // The hull is levered round with it, unless the driver is steering into the wall harder than that.
    const lever = clamp(wrapAngle(headingOf(t.x, t.z) - s.heading) * 3, -2.5, 2.5);
    return { vx: (t.x / l) * pace, vz: (t.z / l) * pace, omega: omega + lever };
  }

  return { vx: f.x * along + side.x * lateral, vz: f.z * along + side.z * lateral, omega };
}
