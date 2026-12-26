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
  /** Into-the-wall normal while touching one, otherwise null. */
  wall: Vec2 | null;
  /** On oil. */
  slip?: boolean;
}

/** Arcade vehicle model. Returns the velocities to hand to the physics step. */
export function stepDrive(s: DriveState, cmd: Command, rig: RigDef, dt: number): { vx: number; vz: number; omega: number } {
  const mag = Math.min(1, Math.hypot(cmd.move.x, cmd.move.z));
  const kit = rig.drive ?? PLAIN_DRIVE;
  const slip = s.slip && !kit.sure;
  const f = forward(s.heading);
  const side = { x: f.z, z: -f.x };
  let along = s.vx * f.x + s.vz * f.z;
  let lateral = s.vx * side.x + s.vz * side.z;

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
  const omega = s.omega + (wantOmega - s.omega) * (1 - Math.exp(-(staggered ? 7 : 32) * dt));

  if (s.boosting) {
    along = rig.maxSpeed * rig.boost.mult;
    lateral *= Math.exp(-rig.boost.grip * Math.min(1, kit.grip * 2) * (slip ? 0.3 : 1) * dt);
  } else {
    const accel = (rig.maxSpeed / DRIVE.timeToCruise) * kit.accel * (slip ? OIL.accel : 1);
    const brake = (rig.maxSpeed / DRIVE.timeToCoast) * kit.brake * (slip ? OIL.brake : 1);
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
    along = moveToward(along, target, rate * dt);
    lateral *= Math.exp(-(staggered ? DRIVE.staggerLateralDamp : DRIVE.lateralDamp * kit.grip) * (slip ? OIL.slide : 1) * dt);
  }

  return { vx: f.x * along + side.x * lateral, vz: f.z * along + side.z * lateral, omega };
}
