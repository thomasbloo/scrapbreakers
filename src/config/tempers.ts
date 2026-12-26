import { BOSSES, type EnemyId } from './tuning';

/** How a machine is driven. It changes choices and mistakes, never damage or how long a warning lasts. */
export type Temper = 'hasty' | 'patient' | 'wary' | 'showoff';

export interface TemperRules {
  /** Multiplies the pause between attacks, and the stall after a miss. */
  wait: number;
  rest: number;
  /** Degrees its aim may be off. The floor always shows the line it will really take. */
  sloppy: number;
  /** Chance that it hesitates before an attack. */
  doubt: number;
  /** Seconds it will wait for you to spend your boost. */
  patience: number;
  /** Chance of running on after you have dodged a charge. */
  overrun: number;
  /** Backs off nose first when hit, even while healthy. */
  guards: boolean;
  /** Stops to celebrate a good hit. */
  gloats: boolean;
  /** What it becomes once it is badly hurt or has lost its main weapon. */
  hurt: 'reckless' | 'guarded';
}

const PLAIN: TemperRules = { wait: 1, rest: 1, sloppy: 0, doubt: 0, patience: 0, overrun: 0, guards: false, gloats: false, hurt: 'reckless' };

export const TEMPERS: Record<Temper, TemperRules & { name: string; note: string }> = {
  hasty: { ...PLAIN, name: 'Hothead', note: 'Attacks early, aims badly and overruns when it misses.', wait: 0.6, rest: 1.3, sloppy: 7, doubt: 0.04, overrun: 0.8 },
  patient: { ...PLAIN, name: 'Patient', note: 'Waits for you to use your boost, then strikes. A wasted boost is bait.', sloppy: 2, doubt: 0.08, patience: 2.2, overrun: 0.15, hurt: 'guarded' },
  wary: { ...PLAIN, name: 'Careful', note: 'Backs off nose first when hit, and often hesitates.', wait: 1.15, sloppy: 3, doubt: 0.32, overrun: 0.15, guards: true, hurt: 'guarded' },
  showoff: { ...PLAIN, name: 'Show-off', note: 'Stops to celebrate when it lands a good hit. Punish that.', wait: 0.9, sloppy: 4, doubt: 0.08, overrun: 0.35, gloats: true },
};

export const TEMPER_IDS = Object.keys(TEMPERS) as Temper[];
export const PLAIN_TEMPER = PLAIN;

/** Bosses follow their own pattern, a Courier only runs and a Welder only helps. */
export const hasTemper = (id: EnemyId): boolean => !BOSSES.includes(id) && id !== 'courier' && id !== 'welder';

export const MIND = {
  /** Below this share of its health a machine changes how it drives. */
  hurtAt: 0.35,
  reckless: { wait: 0.5, rest: 1.25, sloppy: 5, overrun: 0.9 },
  /** Seconds of hesitation, and how much likelier it is right after you surprise it. */
  doubtTime: [0.35, 0.7] as [number, number], surprise: 0.25,
  /** Weight of the latest dodge against everything before it, and how sure it must be to act on it. */
  learn: 0.45, sure: 0.6,
  /** Metres to one side it aims when it thinks it knows your dodge. Closer to the line than `missed` teaches nothing. */
  lean: 1.7, missed: 1,
  guardTime: 0.8, guardEvery: 2.8, guardRange: 5.5,
  gloatTime: 0.95, gloatFor: 7,
  overrunTime: 0.35,
  /** Where a partner waits: this far from you, and this many degrees round from the one that has your attention. */
  flankRange: 5.6, flankDeg: 105, flankTime: 2.4,
  /** Share of a rival's read on you that lasts until the next run. */
  remembers: 0.85,
};
