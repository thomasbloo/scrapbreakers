import { TRIAL } from '../config/parts';
import { PLAYER_RIGS, RIGS, type PlayerRigId } from '../config/tuning';
import type { Trial } from '../run/trial';
import type { Duel, DuelResult, WeaponId, WeaponTally } from '../sim/duel';
import { $, WEAPON_NAMES } from './hud';

export type ScreenId = 'menu' | 'salvage' | 'garage' | 'result' | 'paused' | 'settings';
const SCREENS: ScreenId[] = ['menu', 'salvage', 'garage', 'result', 'paused', 'settings'];

export function showScreen(id: ScreenId | null): void {
  for (const s of SCREENS) $(s).hidden = s !== id;
  // One set of option controls, moved to whichever sheet is open.
  if (id === 'paused' || id === 'settings') $(id).querySelector('.slot')!.append($('options'));
}

export function buildRigList(onPick: (id: PlayerRigId) => void): (id: PlayerRigId) => void {
  const list = $('rigs');
  const stat = (label: string, value: number, max: number) =>
    `<dt>${label}</dt><dd><i style="width:${(value / max) * 100}%"></i></dd><span>${value}</span>`;
  for (const id of PLAYER_RIGS) {
    const r = RIGS[id];
    const b = document.createElement('button');
    b.className = 'rig';
    b.dataset.rig = id;
    b.setAttribute('role', 'radio');
    b.innerHTML = `<div><b>${r.name}</b><span>${r.signature}</span></div>
      <dl>${stat('Health', r.hp, 160)}${stat('Speed', r.maxSpeed, 11)}${stat('Mass', r.mass, 16)}</dl>`;
    b.addEventListener('click', () => onPick(id));
    list.append(b);
  }
  return (id) => {
    for (const el of list.children) el.setAttribute('aria-checked', String((el as HTMLElement).dataset.rig === id));
    $('hint').textContent = RIGS[id].hint;
  };
}

function table(title: string, tally: Partial<Record<WeaponId, WeaponTally>>, selfLabel: string): string {
  const rows = (Object.entries(tally) as [WeaponId, WeaponTally][])
    .sort((a, b) => b[1].damage - a[1].damage)
    .map(([w, t]) => {
      const name = w === 'wall' ? `${WEAPON_NAMES.wall}${selfLabel}` : WEAPON_NAMES[w];
      // The ring burns continuously, so a hit count would be meaningless.
      const count = w === 'zone' ? '' : `${t.hits} ${t.hits === 1 ? 'hit' : 'hits'}`;
      return `<tr><td>${name}</td><td>${count}</td><td><b>${Math.round(t.damage)}</b></td></tr>`;
    });
  return `<table><caption>${title}</caption>${rows.join('') || '<tr><td>No damage</td></tr>'}</table>`;
}

/** One sheet for a single duel and for the end of a trial. */
export function fillResult(r: DuelResult, duel: Duel, trial: Trial | null): void {
  const foe = duel.foe.rig.name;
  const card = $('result').querySelector('.card')!;
  card.className = `card ${r.winner === 0 ? 'won' : r.winner === 1 ? 'lost' : 'drew'}`;
  $('verdict').textContent = trial?.phase === 'won' ? 'Trial won' : r.winner === 0 ? 'You win' : r.winner === 1 ? 'Wrecked' : 'Draw';
  $('rematch').textContent = trial ? 'New trial' : 'Rematch';

  const pct = (i: 0 | 1) => Math.round((r.hp[i] / duel.robots[i].rig.hp) * 100);
  let why: string;
  const last = r.finalHit[r.winner === 0 ? 1 : 0];
  if (r.by === 'decision') {
    why = `Time ran out. You had ${pct(0)}% health left, the ${foe} ${pct(1)}%.`;
  } else if (r.winner === null) {
    why = 'Both machines broke in the same instant.';
  } else if (last) {
    const amount = Math.max(1, Math.round(last.damage));
    const side = last.side === 'front' ? 'head-on' : last.side === 'rear' ? 'from behind' : `on ${r.winner === 0 ? 'its' : 'your'} ${last.side} side`;
    const weapon = WEAPON_NAMES[last.weapon].toLowerCase();
    if (last.weapon === 'zone') why = `The closing ring finished ${r.winner === 0 ? `the ${foe}` : 'you'} off.`;
    else if (last.weapon === 'wall') why = `${r.winner === 0 ? `The ${foe}` : 'You'} hit the wall for the last ${amount} damage.`;
    else why = `Final hit: ${r.winner === 0 ? 'your' : `the ${foe}'s`} ${weapon}, ${side}, for ${amount}.`;
  } else why = '';
  $('reason').textContent = why;

  const best = r.bestImpact ? `${Math.round(r.bestImpact.damage)} at ${r.bestImpact.speed.toFixed(1)} m/s` : 'None';
  const figure = (k: string, v: string) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  if (trial) {
    $('figures').innerHTML = figure('Fights won', `${trial.victories} of ${TRIAL.fights.length}`)
      + figure('Total time', `${trial.totalTime.toFixed(1)} s`) + figure('Scrap', String(trial.loadout.scrap)) + figure('Best impact', best);
  } else $('figures').innerHTML =
    `<div><dt>Time</dt><dd>${r.time.toFixed(1)} s</dd></div><div><dt>Best impact</dt><dd>${best}</dd></div>`;
  $('dealt').innerHTML = table(`Damage to the ${foe}`, r.taken[1], ' (its own)');
  $('taken').innerHTML = table('Damage to you', r.taken[0], '');
}
