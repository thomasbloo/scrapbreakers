import { MODS } from '../config/mods';
import { PART_IDS } from '../config/parts';
import { PARTS } from '../config/parts';
import { stolenParts, type Rival } from '../run/rival';
import { CHAPTERS, LENGTH, chapterOf, stepOf } from '../config/chapters';
import { LEVELS } from '../config/levels';
import { PLAYER_RIGS, RIGS, SECRET_RIG, type PlayerRigId } from '../config/tuning';
import type { RunState } from '../run/run';
import type { Record as Best, Score } from '../run/save';
import type { Duel, DuelResult, WeaponId, WeaponTally } from '../sim/duel';
import { $, WEAPON_NAMES } from './hud';

const SCREENS = ['menu', 'setup', 'salvage', 'stop', 'garage', 'crown', 'result', 'paused', 'settings'] as const;
export type ScreenId = (typeof SCREENS)[number];

export function showScreen(id: ScreenId | null): void {
  for (const s of SCREENS) $(s).hidden = s !== id;
  // One set of option controls, moved to whichever sheet is open.
  if (id === 'paused' || id === 'settings') $(id).querySelector('.slot')!.append($('options'));
}

/** The bonus rig says how to earn it until it is earned. */
export function markLocked(locked: boolean): void {
  const card = $('rigs').querySelector<HTMLElement>(`[data-rig=${SECRET_RIG}]`)!;
  card.classList.toggle('locked', locked);
  card.querySelector('span')!.textContent = locked ? 'Beat a boss first' : RIGS[SECRET_RIG].signature;
}

export const isLocked = (id: PlayerRigId, level: number): boolean => id === SECRET_RIG && level < 1;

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
      <dl>${stat('Health', r.hp, 160)}${stat('Speed', r.maxSpeed, 12)}${stat('Mass', r.mass, 16)}</dl>`;
    b.addEventListener('click', () => onPick(id));
    list.append(b);
  }
  return (id) => {
    for (const el of list.children) el.setAttribute('aria-checked', String((el as HTMLElement).dataset.rig === id));
    $('hint').textContent = $('rigs').querySelector(`[data-rig=${id}]`)!.classList.contains('locked')
      ? 'Beat a boss to take the Magpie on a run. Try it now in a single fight.' : RIGS[id].hint;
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

const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const figure = (k: string, v: string): string => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
const scoreLine = (s: Pick<Score, 'wins' | 'elites' | 'time' | 'level'>): string => `${s.level ? `level ${s.level + 1}, ` : ''}${plural(s.wins, 'win')}, ${plural(s.elites, 'elite')}, ${clock(s.time)}`;

/** Menu state that depends on what is saved. */
export function fillMenu(saved: RunState | null, record: Best, lasting: boolean, level: number): void {
  $('level').hidden = record.level < 1;
  $('level').innerHTML = `${LEVELS[level]!.name}, tap to change<small>${LEVELS[level]!.rule}</small>`;
  $('tagline').textContent = !lasting ? 'This browser blocks saving. Keep the page open.' : record.best ? `Best: ${scoreLine(record.best)}. Parts found: ${record.discovered.length}/${PART_IDS.length}`
    : `${CHAPTERS.length} chapters of six fights, on one hull.`;
  const c = saved && chapterOf(saved.fight);
  const place = !saved ? '' : c === null ? `fight ${saved.fight}` : `${CHAPTERS[c]!.name.replace('The ', '')} ${stepOf(saved.fight)}/${LENGTH}`;
  $('fight').innerHTML = saved ? `Continue run<small>${RIGS[saved.rig].name}, ${saved.level ? `L${saved.level + 1}, ` : ''}${place}</small>` : 'Start run';
  $('new-run').hidden = !saved;
  $('new-run').textContent = 'New run';
}

/** The boss is down. Stop here, or see how far it goes. */
export function fillCrown(s: RunState, best: boolean, opened: number | null): void {
  const done = chapterOf(s.fight)!;
  const next = CHAPTERS[done + 1];
  $('crown-open').hidden = opened === null || done > 0;
  if (opened !== null) $('crown-open').textContent = `${opened === 1 ? 'Magpie unlocked. ' : ''}${LEVELS[opened]!.name} unlocked: ${LEVELS[opened]!.rule[0]!.toLowerCase()}${LEVELS[opened]!.rule.slice(1)}`;
  $('crown-title').textContent = `${RIGS[s.options[s.picked]!.foes[0]!.id].name} down`;
  $('crown-line').textContent = `${best ? 'Your best run yet. ' : ''}${CHAPTERS[done]!.cleared} ${next ? `Next: ${next.name}. ${next.intro}` : 'You have beaten the whole road. What follows never ends.'}`;
  $('crown-figures').innerHTML = figure('Fights won', String(s.wins)) + figure('Elites', String(s.elites)) + figure('Fighting time', clock(s.time));
}

/** What the player faced, as one name. */
const facing = (duel: Duel): string => (duel.robots.length > 2 ? 'opponents' : duel.foe.rig.name);

/** One sheet for a single fight and for the end of a run. A banked run has no fight to describe. */
export function fillResult(r: DuelResult | null, duel: Duel | null, run: { state: RunState; best: boolean; rival?: Rival | null } | null): void {
  const s = run?.state;
  $('rematch').textContent = run ? 'New run' : 'Rematch';
  $('figures').innerHTML = '';
  if (s) {
    $('figures').innerHTML = figure('Fights won', String(s.wins)) + figure('Elites', String(s.elites)) + figure('Fighting time', clock(s.time))
      + (s.mods.length ? figure('Modifiers', s.mods.map((m) => MODS[m].name).join(', ')) : '');
  }
  $('dealt').innerHTML = $('taken').innerHTML = '';
  $('new-best').hidden = !run?.best;
  if (!r || !duel) {
    $('result').querySelector('.card')!.className = 'card won';
    $('verdict').textContent = 'Run banked';
    $('reason').textContent = s ? `${scoreLine(s)}.` : '';
    return;
  }
  const foe = facing(duel);
  const theirs = duel.robots.length > 2 ? 'their' : 'its';
  const card = $('result').querySelector('.card')!;
  card.className = `card ${r.winner === 0 ? 'won' : r.winner === 1 ? 'lost' : 'drew'}`;
  $('verdict').textContent = run ? 'Wrecked' : r.by === 'escaped' ? 'It got away' : r.winner === 0 ? 'You win' : r.winner === 1 ? 'Wrecked' : 'Draw';

  const pct = (i: 0 | 1) => Math.round(r.share[i] * 100);
  let why: string;
  const last = r.finalHit[r.winner === 0 ? 1 : 0];
  if (r.by === 'escaped') {
    why = 'The Courier got away with its cargo. Cut its corners instead of chasing its tail.';
  } else if (r.by === 'endured') {
    why = 'You were still driving when the clock stopped.';
  } else if (r.by === 'decision') {
    why = `Time ran out. You had ${pct(0)}% health left, the ${duel.robots.length > 2 ? 'healthiest opponent' : foe} ${pct(1)}%.`;
  } else if (r.winner === null) {
    why = 'Both machines broke in the same instant.';
  } else if (last) {
    const amount = Math.max(1, Math.round(last.damage));
    const side = last.side === 'front' ? 'head-on' : last.side === 'rear' ? 'from behind' : `on ${r.winner === 0 ? theirs : 'your'} ${last.side} side`;
    const weapon = WEAPON_NAMES[last.weapon].toLowerCase();
    const loser = r.winner === 0 ? `the ${duel.robots[last.target]!.rig.name}` : 'you';
    const killer = last.source === null ? '' : last.source === 0 ? 'your' : `the ${duel.robots[last.source]!.rig.name}'s`;
    if (last.weapon === 'zone') why = `The closing ring finished ${loser} off.`;
    else if (last.weapon === 'press' || last.weapon === 'fire' || last.weapon === 'barrel' || last.weapon === 'track' || last.weapon === 'load' || last.weapon === 'wreck') why = `A ${weapon} finished ${loser} off for ${amount}.`;
    else if (last.weapon === 'wall') why = `${loser[0]!.toUpperCase()}${loser.slice(1)} hit the wall for the last ${amount} damage.`;
    else why = `Final hit: ${killer} ${weapon}, ${side}, for ${amount}.`;
  } else why = '';
  if (run?.rival) {
    const took = stolenParts(run.rival).map((p) => PARTS[p].name.toLowerCase()).join(' and ');
    why += ` The ${RIGS[run.rival.id].name} took your ${took}. It will be waiting on your next run.`;
  }
  $('reason').textContent = why;

  const best = r.bestImpact ? `${Math.round(r.bestImpact.damage)} at ${r.bestImpact.speed.toFixed(1)} m/s` : 'None';
  if (!run) $('figures').innerHTML = figure('Time', `${r.time.toFixed(1)} s`) + figure('Best impact', best);
  $('dealt').innerHTML = table(`Damage to the ${foe}`, r.taken[1], ` (${theirs} own)`);
  $('taken').innerHTML = table('Damage to you', r.taken[0], '');
}
