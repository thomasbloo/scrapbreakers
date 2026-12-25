// Modifiers change what a part or a hit does. One line each, with their limits.
import type { PartId } from './parts';

export type ModId = 'flywheel' | 'leech' | 'rebound' | 'decoy' | 'clamp';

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
};

export const MOD_IDS = Object.keys(MODS) as ModId[];

export const MOD_RULES = {
  ramSpeed: 6, ramRefund: 0.4, leechHeal: 2, leechEvery: 1, jumpRange: 5.5,
  reboundDamage: 14, launchTime: 0.9, decoyTime: 3, decoyRange: 11, stall: 1,
  /** Longest chain of effects from one hit. */
  maxChain: 8,
  price: 65,
};
