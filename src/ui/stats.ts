import { PARTS, PART_RULES, actionsOf, fitRig, powerUsed, type Fitting, type Mount } from '../config/parts';
import { RIGS, type PlayerRigId } from '../config/tuning';
import { LABELS } from './hud';

export const MOUNT_NAMES: Record<Mount, string> = { front: 'Front', left: 'Left', right: 'Right', roof: 'Roof', rear: 'Rear' };

/** Before and after, so weight and handling are never a surprise. */
export function statRows(rig: PlayerRigId, before: Fitting[], after: Fitting[]): string {
  const a = fitRig(rig, before);
  const b = fitRig(rig, after);
  const line = (label: string, x: number, y: number, digits: number, unit: string, moreIsBetter: boolean) => {
    const same = x.toFixed(digits) === y.toFixed(digits);
    const cls = same ? '' : (y > x) === moreIsBetter ? 'up' : 'down';
    return `<div><dt>${label}</dt><dd class="${cls}">${same ? '' : `${x.toFixed(digits)} → `}<b>${y.toFixed(digits)}</b>${unit}</dd></div>`;
  };
  return [
    line('Weight', a.mass, b.mass, 0, '', false),
    line('Top speed', a.maxSpeed, b.maxSpeed, 1, ' m/s', true),
    line('Turning', a.turnDeg, b.turnDeg, 0, '°/s', true),
    line('Power', powerUsed(before), powerUsed(after), 0, ` of ${PART_RULES.powerCapacity}`, false),
  ].join('');
}

/** What the thumbs will do in the next fight. */
export function controlsLine(rig: PlayerRigId, fittings: Fitting[]): string {
  const buttons = actionsOf(RIGS[rig], fittings).map((a) => LABELS[a.kind]);
  return `<b>Buttons</b> ${[...buttons, 'Boost'].join(', ')}${buttons.length ? '' : '. No weapon button'}`;
}

export const names = (fittings: Fitting[]): string => fittings.map((f) => PARTS[f.part].name.toLowerCase()).join(', ');
