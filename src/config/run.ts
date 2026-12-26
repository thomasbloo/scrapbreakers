// The run: fights, payouts and prices. Units as in tuning.ts.
import type { ArenaId } from './arenas';
import type { EnemyId } from './tuning';

export type Tier = 'standard' | 'elite' | 'boss';

export const RUN = {
  startScrap: 10,
  payout: { standard: 20, elite: 35, boss: 50 } as Record<Tier, number>,
  /** Stripping a wreck instead of taking a part from it. */
  strip: 12,
  healOnWin: 0.15,
  /** Free repair when a wreck leaves nothing to take. */
  basicRepair: 0.25,
  shopRepair: 0.25,
  repairPrice: 15,
  /** Your own parts can break from this fight on. The first one is for learning to drive. */
  wearFrom: 2,
  /** Putting one broken part back in order. */
  mendPrice: 10,
  reroll: [5, 10, 15],
  /** On the shelf at a service stop: things to bolt on, then wheels or an engine. */
  shopParts: 3, shopChassis: 1,
  modChoices: 3,
  /** Paid instead of a modifier once every one is owned. */
  noModScrap: 25,
  boss: 6,
  /** Service stops follow these fights, then every third win. */
  shops: [2, 4], shopEvery: 3,
  /** Every fifth fight past the boss is a champion. */
  championEvery: 5,
  maxFoes: 3,
  /** A rival from your last run waits at this fork unless it is a boss. It keeps this many of your parts. */
  rivalFight: 3, rematchFight: 5, rivalParts: 2, rivalHp: 1.1, rivalMinHp: 190,
  /** Endless: how often the second road is a fight with a clock. */
  goalChance: 0.35,
  /** Those you must hold out against are built to outlast the clock. */
  surviveHp: 1.4,
  /** Opponents come softer than in a single duel: many fights share one hull. */
  hp: {
    rammer: 190, sidewinder: 170, mauler: 290, marksman: 130, torch: 145, welder: 120, drone: 72, bruiser: 210, bulwark: 245, harvester: 330, cyclone: 320, courier: 130,
  } as Record<EnemyId, number>,
  /** Each machine in a group is this much of its usual self. Drones are always in groups. */
  groupHp: 0.65,
  /** Endless: health only starts to climb after this fight, by this share per fight. */
  hpFrom: 12, hpStep: 0.06,
  /** From this fight on, two of a team may attack at once. */
  pairsFrom: 10,
};

/** What each machine is worth when endless fights are put together. */
export const THREAT: Record<EnemyId, number> = {
  drone: 1, rammer: 2, sidewinder: 2, marksman: 2, torch: 2, welder: 2, bruiser: 3, mauler: 3, bulwark: 4, harvester: 6, cyclone: 6, courier: 0,
};

/** Arenas with something in them, for any fight that does not call for its own. */
export const HAZARD_ARENAS: ArenaId[] = ['containers', 'depot', 'foundry', 'furnace', 'refinery', 'sawmill', 'switchyard'];
