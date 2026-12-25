import { ARENA, BODY, MATCH, SPIKES, WALL } from '../config/tuning';
import { DEG, clamp, forward, lerp, type Vec2 } from './math';

/** Body check damage to one hull. `closing` is positive when approaching. */
export function bodyCheckDamage(closing: number, ownMass: number, otherMass: number): number {
  if (closing < BODY.minClosing) return 0;
  return Math.round(clamp((closing - BODY.minClosing) * BODY.perSpeed * (otherMass / ownMass), 0, BODY.max));
}

export function spikeDamage(closing: number): number {
  if (closing <= SPIKES.minClosing) return 0;
  return Math.round(Math.min(SPIKES.base + SPIKES.perSpeed * closing, SPIKES.max));
}

export function wallDamage(normalSpeed: number, wall: { minSpeed: number; perSpeed: number; max: number } = WALL): number {
  if (normalSpeed <= wall.minSpeed) return 0;
  return Math.round(Math.min((normalSpeed - wall.minSpeed) * wall.perSpeed, wall.max));
}

/**
 * Spikes bite only when the nose points at the target AND the contact itself is
 * on the front of the hull. A sideswipe or a reverse bump earns nothing.
 */
export function spikesBite(heading: number, toTarget: Vec2, contactNormal: Vec2): boolean {
  const f = forward(heading);
  const len = Math.hypot(toTarget.x, toTarget.z) || 1;
  const cone = Math.cos(SPIKES.coneDeg * DEG);
  return (f.x * toTarget.x + f.z * toTarget.z) / len >= cone
    && f.x * contactNormal.x + f.z * contactNormal.z >= cone;
}

/** True when a contact lands on the target's side or rear rather than its nose. */
export function isFlank(targetHeading: number, outwardNormal: Vec2): boolean {
  const f = forward(targetHeading);
  return f.x * outwardNormal.x + f.z * outwardNormal.z < Math.cos(45 * DEG);
}

export type HitSide = 'front' | 'left' | 'right' | 'rear';

/** Which side of the victim a world point lies on. */
export function hitSide(pos: Vec2, heading: number, point: Vec2): HitSide {
  const dx = point.x - pos.x;
  const dz = point.z - pos.z;
  const f = forward(heading);
  const along = dx * f.x + dz * f.z;
  // Left of a robot facing +z is +x, because the camera looks from above.
  const left = dx * f.z - dz * f.x;
  if (Math.abs(along) * 0.75 >= Math.abs(left)) return along >= 0 ? 'front' : 'rear';
  return left > 0 ? 'left' : 'right';
}

/** Scale of the safe area at a given fight time: 1 is the whole arena. A long fight passes its extra seconds in. */
export function zoneScale(fightTime: number, extra = 0): number {
  const time = fightTime - extra;
  const t = clamp((time - MATCH.shrinkStart) / (MATCH.shrinkEnd - MATCH.shrinkStart), 0, 1);
  return lerp(1, MATCH.minZoneScale, t);
}

/** Distance from a point to a hull's footprint, zero inside it. */
export function footprintGap(p: Vec2, pos: Vec2, heading: number, half: { x: number; z: number }): number {
  const f = forward(heading);
  const dx = p.x - pos.x;
  const dz = p.z - pos.z;
  const along = Math.max(0, Math.abs(dx * f.x + dz * f.z) - half.z);
  const across = Math.max(0, Math.abs(dx * f.z - dz * f.x) - half.x);
  return Math.hypot(along, across);
}

/** Positive inside a chamfered rectangle: distance-like margin to its edge. */
export function insideMargin(p: Vec2, scale = 1): number {
  const hx = ARENA.halfX * scale;
  const hz = ARENA.halfZ * scale;
  const ax = Math.abs(p.x);
  const az = Math.abs(p.z);
  return Math.min(hx - ax, hz - az, (hx + hz - ARENA.chamfer * scale - ax - az) * Math.SQRT1_2);
}

/** Nearest reasonable point with at least `margin` metres to the edge. */
export function clampInside(p: Vec2, margin: number, scale = 1): Vec2 {
  const hx = Math.max(ARENA.halfX * scale - margin, 0);
  const hz = Math.max(ARENA.halfZ * scale - margin, 0);
  let x = clamp(p.x, -hx, hx);
  let z = clamp(p.z, -hz, hz);
  const over = Math.abs(x) + Math.abs(z) - Math.max(hx + hz - ARENA.chamfer * scale, 0);
  if (over > 0) {
    x -= Math.sign(x) * Math.min(over / 2, Math.abs(x));
    z -= Math.sign(z) * Math.min(over / 2, Math.abs(z));
  }
  return { x, z };
}
