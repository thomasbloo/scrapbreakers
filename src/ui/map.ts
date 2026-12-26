import { CHAPTERS, LAST, LENGTH, chapterOf, shopAfter, stepOf } from '../config/chapters';
import { encountersFor, type Encounter } from '../run/encounters';
import { rivalsOf, type RunState } from '../run/run';

const SHOWN = 6;
const STEP = 47;
const TOP = 26;
const GAP = 34;
const H = 78;

/** One pip per opponent, a spiked frame for elites, a skull for bosses. */
function stop(e: Encounter, x: number, y: number, cls: string): string {
  if (e.tier === 'boss') {
    return `<g class="${cls} boss" transform="translate(${x} ${y})"><circle r="15"/><path d="M-7-3a7 7 0 0 1 14 0c0 3-1.5 4-2.5 5v4h-9V2C-6 1-7 0-7-3z"/><circle class="eye" cx="-2.8" cy="-2.5" r="1.9"/><circle class="eye" cx="2.8" cy="-2.5" r="1.9"/></g>`;
  }
  if (e.goal === 'survive') return `<g class="${cls}" transform="translate(${x} ${y})"><circle r="10.5"/><path class="mark" d="M-4-5.5h8L-4 5.5h8z"/></g>`;
  if (e.goal === 'heist') return `<g class="${cls}" transform="translate(${x} ${y})"><circle r="10.5"/><path class="mark" d="M-5-3 0-5.5 5-3V3L0 5.5-5 3zM-5-3 0-.5 5-3M0-.5V5.5"/></g>`;
  if (e.foes[0]!.stolen) cls += ' rival';
  const n = e.foes.length;
  const pips = e.foes.map((_, i) => `<circle class="pip" cx="${(i - (n - 1) / 2) * 5.5}" r="2.3"/>`).join('');
  const frame = e.tier === 'elite' ? '<path d="M0-14 4.5-9.5 10.5-10.5 9.5-4.5 14 0 9.5 4.5 10.5 10.5 4.5 9.5 0 14-4.5 9.5-10.5 10.5-9.5 4.5-14 0-9.5-4.5-10.5-10.5-4.5-9.5z"/>' : '<circle r="10.5"/>';
  return `<g class="${cls}" transform="translate(${x} ${y})">${frame}${pips}</g>`;
}

/**
 * The road as a drawing: every fork, the way you took, where the shops are and how far
 * the boss is. What lies ahead is already fixed by the seed, so it can all be shown.
 */
export function drawMap(s: RunState): string {
  const chapter = chapterOf(s.fight);
  const from = chapter !== null ? chapter * LENGTH + 1 : Math.max(LAST + 1, s.fight - 2);
  const columns = Array.from({ length: SHOWN }, (_, i) => {
    const fight = from + i;
    const options = fight === s.fight ? s.options : encountersFor(s.seed, fight, s.level, rivalsOf(s));
    const taken = fight === s.fight ? s.picked : fight < s.fight ? s.trail?.[fight - 1] ?? null : null;
    return { fight, taken, options, x: 22 + i * STEP, y: options.map((_, k) => TOP + (options.length > 1 ? (k - 0.5) * GAP : 0) + 8) };
  });
  let roads = '';
  let shops = '';
  let stops = '';
  columns.forEach((c, i) => {
    const next = columns[i + 1];
    if (next) {
      c.y.forEach((y, a) => next.y.forEach((to, b) => {
        const mid = (c.x + next.x) / 2;
        const walked = next.fight <= s.fight && c.taken === a && next.taken === b;
        roads += `<path class="${walked ? 'walked' : ''}" d="M${c.x} ${y}C${mid} ${y} ${mid} ${to} ${next.x} ${to}"/>`;
      }));
      if (shopAfter(c.fight)) shops += `<g class="shop" transform="translate(${(c.x + next.x) / 2} ${TOP + 8})"><rect x="-7" y="-7" width="14" height="14" rx="3"/><path d="M-3.5 3.5 1 -1m0 0a2.6 2.6 0 1 0 2.5-2.5"/></g>`;
    }
    c.options.forEach((e, k) => {
      const cls = c.fight === s.fight ? (k === s.picked ? 'here' : 'other') : c.fight < s.fight ? (c.taken === k ? 'done' : 'missed') : 'ahead';
      stops += stop(e, c.x, c.y[k]!, cls);
    });
    stops += `<text x="${c.x}" y="${H - 3}" class="${c.fight === s.fight ? 'now' : ''}">${chapter === null ? c.fight : stepOf(c.fight)}</text>`;
  });
  const w = 44 + (SHOWN - 1) * STEP;
  return `<svg viewBox="0 0 ${w} ${H}" width="${w}" height="${H}" role="img" aria-label="Route: ${chapter === null ? `fight ${s.fight}, endless circuit` : `${CHAPTERS[chapter]!.name}, fight ${stepOf(s.fight)} of ${LENGTH}`}">${roads}${shops}${stops}</svg>`;
}
