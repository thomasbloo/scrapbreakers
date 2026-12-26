// The road in three chapters of six fights, and the endless circuit behind them.
import type { ArenaId } from './arenas';

export interface Chapter {
  name: string;
  /** Said as you roll in. */
  intro: string;
  /** Said on the way out. */
  cleared: string;
  /** For any fight in it that does not call for its own. */
  arenas: ArenaId[];
}

export const CHAPTERS: Chapter[] = [
  { name: 'The Scrapyard', intro: '', cleared: 'The scrapyard is yours.', arenas: ['containers', 'depot', 'sawmill', 'switchyard'] },
  { name: 'The Foundry', intro: 'Hotter floors and heavier machines. Something drops wrecks at the end of it.', cleared: 'The foundry has gone quiet.', arenas: ['foundry', 'furnace', 'refinery'] },
  { name: 'The Harbour', intro: 'Ice underneath, containers overhead. The Champion waits at the end, and it has been watching what you use.', cleared: 'Nobody is left to beat.', arenas: ['harbour', 'switchyard', 'sawmill', 'depot'] },
];

/** Fights in a chapter. The last one is its boss. */
export const LENGTH = 6;
export const LAST = CHAPTERS.length * LENGTH;

/** Counted from 0. Past the last chapter it is the endless circuit, and null. */
export const chapterOf = (fight: number): number | null => (fight <= LAST ? Math.floor((fight - 1) / LENGTH) : null);
export const stepOf = (fight: number): number => ((fight - 1) % LENGTH) + 1;
/** Beating this one ends a chapter: stop there, or drive on. */
export const endsChapter = (fight: number): boolean => fight <= LAST && stepOf(fight) === LENGTH;

/** Service stops: twice on the way, once after the boss, then every third win for good. */
export const shopAfter = (fight: number): boolean => (fight <= LAST ? [2, 4, LENGTH].includes(stepOf(fight)) : fight % 3 === 0);

/** "Fight 2 of 6" on the road, plain numbers beyond it. */
export const fightName = (fight: number): string => (fight > LAST ? `Fight ${fight}` : endsChapter(fight) ? 'Boss fight' : `Fight ${stepOf(fight)} of ${LENGTH}`);
