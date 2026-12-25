import { actionsOf, fitRig, powerLimit, powerUsed, type Fitting, type Mount } from '../config/parts';
import { RIGS, type PlayerRigId } from '../config/tuning';
import type { Plan } from '../run/garage';
import { LABELS } from './hud';

export const MOUNT_NAMES: Record<Mount, string> = { front: 'Front', left: 'Left', right: 'Right', roof: 'Roof', rear: 'Rear', wheels: 'Wheels', engine: 'Engine' };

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
    line('Power', powerUsed(before), powerUsed(after), 0, ` of ${powerLimit(after)}`, false),
  ].join('');
}

/** What the thumbs will do in the next fight. */
export function controlsLine(rig: PlayerRigId, fittings: Fitting[]): string {
  const buttons = actionsOf(RIGS[rig], fittings).map((a) => LABELS[a.kind]);
  return `<b>Buttons</b> ${[...buttons, 'Boost'].join(', ')}${buttons.length ? '' : '. No weapon button'}`;
}

/** Where a part could go. Blocked places can still be tapped, to read why. */
export function mountChips(holder: HTMLElement, spots: { mount: Mount | 'store'; plan: Plan }[], on: Mount | 'store', pick: (m: Mount | 'store') => void): void {
  holder.innerHTML = '';
  for (const spot of spots) {
    const b = document.createElement('button');
    const swap = spot.plan.ok && spot.plan.displaced;
    b.innerHTML = spot.mount === 'store' ? 'Store' : `${MOUNT_NAMES[spot.mount]}${swap ? '<small>swap</small>' : ''}`;
    b.dataset.mount = spot.mount;
    b.classList.toggle('no', !spot.plan.ok);
    b.setAttribute('aria-pressed', String(spot.mount === on));
    b.addEventListener('click', () => pick(spot.mount));
    holder.append(b);
  }
}
