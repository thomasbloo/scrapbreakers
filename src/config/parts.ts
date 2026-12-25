// Salvageable equipment. Units as in tuning.ts.
import { RIGS, type PlayerRigId, type RigDef } from './tuning';

export type Mount = 'front' | 'left' | 'right' | 'rear';
export type PartId = 'spikes' | 'saw' | 'plate' | 'afterburner';

export interface PartDef {
  id: PartId;
  name: string;
  mounts: Mount[];
  mass: number;
  power: number;
  /** What it does for the player, in one line. */
  effect: string;
  /** Collision and hit box: half width along the hull, depth outward from it. */
  size: { half: number; depth: number };
}

export const PARTS: Record<PartId, PartDef> = {
  spikes: {
    id: 'spikes', name: 'Spike rack', mounts: ['front'], mass: 2, power: 0,
    effect: 'Automatic. Ram a side or the rear nose-first for extra damage.',
    size: { half: 0.82, depth: 0.32 },
  },
  saw: {
    id: 'saw', name: 'Rotary saw', mounts: ['left', 'right'], mass: 2, power: 2,
    effect: 'Automatic. Hold that side against an enemy to keep cutting.',
    size: { half: 0.5, depth: 0.62 },
  },
  plate: {
    id: 'plate', name: 'Heavy plate', mounts: ['front', 'left', 'right', 'rear'], mass: 3, power: 0,
    effect: 'Always on. Takes 35% off hits from that side.',
    size: { half: 0.8, depth: 0.16 },
  },
  afterburner: {
    id: 'afterburner', name: 'Afterburner', mounts: ['rear'], mass: 1, power: 2,
    effect: 'Always on. Every boost lasts half as long again.',
    size: { half: 0.42, depth: 0.36 },
  },
};

export const PART_RULES = {
  durability: 30,
  /** Share of a component hit that still reaches the hull. */
  passThrough: 0.5,
  powerCapacity: 8,
  plateReduction: 0.35,
  afterburnerBoost: 0.12,
};

/**
 * `grip` is how firmly the teeth hold on: relative speed fades at this rate per
 * second while cutting. Boosting or simply driving off tears free.
 */
export const SAW = { damage: 4, interval: 0.2, reach: 0.17, grip: 9, breakSpeed: 7 };

/** A piece of equipment on a mount. */
export interface Fitting { part: PartId; mount: Mount }

/** Mounts and power each player rig's own gear already uses. */
export const STOCK_GEAR: Record<PlayerRigId, { mounts: Mount[]; power: number }> = {
  gladiator: { mounts: [], power: 2 },
  juggernaut: { mounts: ['front'], power: 0 },
  gunner: { mounts: [], power: 3 },
};

/** Handling after adding weight, as set out for the garage in the brief. */
export function fitRig(rig: RigDef, fittings: Fitting[]): RigDef {
  if (!fittings.length) return rig;
  const mass = rig.mass + fittings.reduce((s, f) => s + PARTS[f.part].mass, 0);
  const scale = Math.min(1.15, Math.max(0.75, Math.sqrt(rig.mass / mass)));
  const burners = fittings.filter((f) => f.part === 'afterburner').length;
  return {
    ...rig, mass, maxSpeed: rig.maxSpeed * scale, turnDeg: rig.turnDeg * scale,
    spikes: rig.spikes || fittings.some((f) => f.part === 'spikes'),
    boost: { ...rig.boost, duration: rig.boost.duration + burners * PART_RULES.afterburnerBoost },
  };
}

export function powerUsed(rig: PlayerRigId, fittings: Fitting[]): number {
  return STOCK_GEAR[rig].power + fittings.reduce((s, f) => s + PARTS[f.part].power, 0);
}

export function freeMounts(rig: PlayerRigId, fittings: Fitting[], part: PartId): Mount[] {
  const taken = new Set<Mount>([...STOCK_GEAR[rig].mounts, ...fittings.map((f) => f.mount)]);
  return PARTS[part].mounts.filter((m) => !taken.has(m));
}

export type EnemyId = 'rammer' | 'sidewinder' | 'mauler';

/** Breakable gear on each enemy. Two at most, so targets stay readable. */
export const ENEMY_PARTS: Record<EnemyId, Fitting[]> = {
  rammer: [{ part: 'spikes', mount: 'front' }, { part: 'afterburner', mount: 'rear' }],
  sidewinder: [{ part: 'saw', mount: 'right' }, { part: 'plate', mount: 'front' }],
  mauler: [{ part: 'spikes', mount: 'front' }, { part: 'afterburner', mount: 'rear' }],
};

/** Enemy stats already include their gear. Losing a part takes its effect away. */
export function strip(rig: RigDef, part: PartId): RigDef {
  if (part === 'spikes') return { ...rig, spikes: false };
  if (part === 'afterburner') {
    return { ...rig, boost: { ...rig.boost, duration: rig.boost.duration - PART_RULES.afterburnerBoost } };
  }
  return rig;
}

export const TRIAL = {
  fights: ['rammer', 'sidewinder', 'mauler'] as EnemyId[],
  /** The trial opener is softer than the single-duel Rammer: three fights share one hull. */
  hp: { rammer: 180, sidewinder: 170, mauler: 260 } as Record<EnemyId, number>,
  healOnWin: 0.15,
  repair: 0.25,
  scrap: 12,
};

/** Which salvage to suggest first, by rig. */
export const PREFERENCE: Record<PlayerRigId, PartId[]> = {
  gladiator: ['saw', 'spikes', 'afterburner', 'plate'],
  juggernaut: ['saw', 'afterburner', 'plate', 'spikes'],
  gunner: ['afterburner', 'saw', 'spikes', 'plate'],
};

export const INTRO: Record<EnemyId, string> = {
  rammer: 'Charges in a straight line. Its rear is exposed.',
  sidewinder: 'Circles to keep the saw on you. Its left side is harmless.',
  mauler: 'A heavier Rammer. Slower to turn, much harder to shift.',
};

export const rigOf = (id: EnemyId): RigDef => RIGS[id];
