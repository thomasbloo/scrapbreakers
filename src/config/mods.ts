// Modifiers change what a part or a hit does. One line each, with their limits.
import type { PartId } from './parts';

export type ModId = 'flywheel' | 'leech' | 'rebound' | 'decoy' | 'clamp'
  | 'fuel' | 'heavy' | 'weld' | 'polarity' | 'backstab';

export interface ModDef {
  id: ModId;
  name: string;
  effect: string;
  /** Does nothing without this part. */
  needs: PartId | null;
}

export const MODS: Record<ModId, ModDef> = {
  flywheel: { id: 'flywheel', name: 'Kinetic flywheel', needs: null, effect: 'A hard ram gives back 40% of your boost. Knock one out against a wall and boost is ready at once.' },
  leech: { id: 'leech', name: 'Leech coil', needs: 'coil', effect: 'Arcs jump on to a second robot and repair 2 health, once a second.' },
  rebound: { id: 'rebound', name: 'Rebound plate', needs: 'piston', effect: 'A robot you launch hurts the next one it hits. If it hits a wall, half the shove recharges.' },
  decoy: { id: 'decoy', name: 'Decoy beacon', needs: 'mines', effect: 'For 3 seconds, enemies chase your newest mine instead of you.' },
  clamp: { id: 'clamp', name: 'Recovery clamp', needs: null, effect: 'Breaking a part stalls that robot for a second and saves its other parts.' },
  fuel: { id: 'fuel', name: 'Sticky fuel', needs: 'flamer', effect: 'What you burn keeps burning for 3 seconds, and sets fire to the next robot it touches.' },
  heavy: { id: 'heavy', name: 'Heavy swing', needs: 'flail', effect: 'Your flail hits harder the faster you drive, up to double. Boost through them mid-spin.' },
  weld: { id: 'weld', name: 'Field weld', needs: 'repair', effect: 'Once a fight, the repair arm puts the first part you lose back on after 5 seconds.' },
  polarity: { id: 'polarity', name: 'Reverse polarity', needs: 'magnet', effect: 'When a pull ends, everything close is thrown away from you. Aim them at a wall.' },
  backstab: { id: 'backstab', name: 'Backstab', needs: null, effect: 'Hit a robot from behind and the weapon you used recharges twice as fast, once a second.' },
};

export const MOD_IDS = Object.keys(MODS) as ModId[];

export const MOD_RULES = {
  ramSpeed: 6, ramRefund: 0.4, leechHeal: 2, leechEvery: 1, jumpRange: 5.5,
  reboundDamage: 14, launchTime: 0.9, decoyTime: 3, decoyRange: 11, stall: 1,
  /** Sticky fuel: how long it burns, and what each tick does. */
  fuelTime: 3, fuelDamage: 3, fuelEvery: 0.5,
  /** Heavy swing: no bonus below the first speed, all of it at the second. */
  heavyFrom: 6, heavyFull: 15,
  weldAfter: 5, weldShare: 0.6,
  repelRange: 4.5, repelSpeed: 14,
  backstabEvery: 1,
  /** Longest chain of effects from one hit. */
  maxChain: 8,
  price: 65,
};
