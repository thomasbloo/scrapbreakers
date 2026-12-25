import type { PrimaryKind } from '../config/tuning';
import type { ActionInput, Command } from '../sim/drive';
import { headingOf } from '../sim/math';
import type { ButtonSample, TouchSample } from './touch';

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
  /** Left mouse button drives the first action, right button or E the second. */
  main: { edge: boolean; down: boolean };
  other: { edge: boolean; down: boolean };
  /** World heading from the robot to the cursor. */
  aim: number | null;
}

function readAction(kind: PrimaryKind, touch: ButtonSample, desk: { edge: boolean; down: boolean }, deskAim: number | null, turret: number): ActionInput {
  if (kind !== 'gun') {
    const brake = kind === 'handbrake' || kind === 'flame';
    return { attack: !brake && kind !== 'none' && (touch.edge || desk.edge), hold: brake && (touch.held || desk.down), aim: null, fire: false };
  }
  if (touch.gunAim) {
    const w = screenToWorld(touch.gunAim.x, touch.gunAim.y);
    return { attack: touch.gunTap, hold: false, aim: headingOf(w.x, w.z), fire: touch.gunFire };
  }
  if (touch.gunHeld) return { attack: touch.gunTap, hold: false, aim: turret, fire: touch.gunFire };
  return { attack: touch.gunTap, hold: false, aim: deskAim, fire: deskAim !== null && (desk.down || desk.edge) };
}

/** Merge touch and desktop input into the single command the simulation reads. */
export function buildCommand(
  kinds: readonly [PrimaryKind, PrimaryKind], touch: TouchSample, desk: DesktopState, turrets: readonly [number, number],
): Command {
  const usingKeys = desk.keyX !== 0 || desk.keyY !== 0;
  const keyLen = Math.hypot(desk.keyX, desk.keyY) || 1;
  const move = usingKeys
    ? screenToWorld(desk.keyX / keyLen, desk.keyY / keyLen)
    : screenToWorld(touch.stick.x, touch.stick.y);
  return {
    ...readAction(kinds[0], touch.primary, desk.main, desk.aim, turrets[0]),
    second: readAction(kinds[1], touch.second, desk.other, desk.aim, turrets[1]),
    move, boost: touch.boostEdge || desk.boostEdge,
  };
}
