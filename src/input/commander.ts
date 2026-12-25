import type { PrimaryKind } from '../config/tuning';
import type { Command } from '../sim/drive';
import { headingOf } from '../sim/math';
import type { TouchSample } from './touch';

/** The camera looks down at this many degrees below horizontal, toward -z. */
export const CAMERA_PITCH = 55;
const FORESHORTEN = Math.sin((CAMERA_PITCH * Math.PI) / 180);

/** Screen direction (y down) to a world direction on the floor, keeping its length. */
export function screenToWorld(x: number, y: number): { x: number; z: number } {
  const len = Math.hypot(x, y);
  if (len < 1e-6) return { x: 0, z: 0 };
  const wz = y / FORESHORTEN;
  const w = Math.hypot(x, wz);
  return { x: (x / w) * len, z: (wz / w) * len };
}

export interface DesktopState {
  keyX: number;
  keyY: number;
  boostEdge: boolean;
  mouseEdge: boolean;
  mouseDown: boolean;
  /** World heading from the robot to the cursor. */
  aim: number | null;
}

/** Merge touch and desktop input into the single command the simulation reads. */
export function buildCommand(kind: PrimaryKind, touch: TouchSample, desk: DesktopState, turret: number): Command {
  const usingKeys = desk.keyX !== 0 || desk.keyY !== 0;
  const keyLen = Math.hypot(desk.keyX, desk.keyY) || 1;
  const move = usingKeys
    ? screenToWorld(desk.keyX / keyLen, desk.keyY / keyLen)
    : screenToWorld(touch.stick.x, touch.stick.y);

  let aim: number | null = null;
  let fire = false;
  let attack = false;
  if (kind === 'gun') {
    attack = touch.gunTap;
    if (touch.gunAim) {
      const w = screenToWorld(touch.gunAim.x, touch.gunAim.y);
      aim = headingOf(w.x, w.z);
    } else if (touch.gunHeld) {
      aim = turret;
    }
    fire = touch.gunFire;
    if (aim === null && desk.aim !== null) {
      aim = desk.aim;
      fire = desk.mouseDown || desk.mouseEdge;
    }
  } else if (kind === 'slash') {
    attack = touch.primaryEdge || desk.mouseEdge;
  }
  return {
    move, aim, fire, attack,
    boost: touch.boostEdge || desk.boostEdge,
    hold: kind === 'handbrake' && (touch.primaryHeld || desk.mouseDown),
  };
}
