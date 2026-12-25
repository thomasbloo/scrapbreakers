// Difficulty. Beating the boss opens the next level, and each one keeps every rule before it.

export interface LevelDef { name: string; rule: string }

export const LEVELS: LevelDef[] = [
  { name: 'Level 1', rule: 'The normal game.' },
  { name: 'Level 2', rule: 'Wins patch up only half as much of your hull.' },
  { name: 'Level 3', rule: 'Lone opponents carry one more part. You can take it.' },
  { name: 'Level 4', rule: 'Teams attack two at a time from the start.' },
  { name: 'Level 5', rule: 'Bosses bring a drone along.' },
  { name: 'Level 6', rule: 'The ring starts closing 20 seconds sooner.' },
];

/** Highest level, counted from 0 like the list. */
export const TOP_LEVEL = LEVELS.length - 1;

/** What a level changes, in one place. `level` counts from 0. */
export const rulesOf = (level: number) => ({
  healShare: level >= 1 ? 0.5 : 1,
  extraPart: level >= 2,
  pairs: level >= 3,
  escort: level >= 4,
  hurry: level >= 5 ? 20 : 0,
});
