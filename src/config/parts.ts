// Equipment and mounts. Units as in tuning.ts.
import { PLAIN_DRIVE, RIGS, type DriveKit, type EnemyId, type PlayerRigId, type PrimaryKind, type RigDef } from './tuning';

export type Mount = 'front' | 'left' | 'right' | 'roof' | 'rear'
  /** Part of the chassis: nothing can hit them. */
  | 'wheels' | 'engine';
/** Places on the outside of the hull. */
export const MOUNTS: Mount[] = ['front', 'left', 'right', 'roof', 'rear'];
export const CHASSIS: Mount[] = ['wheels', 'engine'];
export const SLOTS: Mount[] = [...MOUNTS, ...CHASSIS];
export const isOutside = (f: { mount: Mount }): boolean => !CHASSIS.includes(f.mount);
export type PartId = 'spikes' | 'swing' | 'saw' | 'cannon' | 'piston' | 'magnet' | 'mines' | 'plate' | 'coil' | 'afterburner'
  | 'flamer' | 'flail' | 'repair'
  | 'grips' | 'drifters' | 'tracks' | 'generator' | 'turbo' | 'torque'
  /** Boss machinery. Never on a player's rig. */
  | 'motor' | 'drum' | 'rotor' | 'hoist' | 'winch';

export interface PartDef {
  id: PartId;
  name: string;
  mounts: Mount[];
  mass: number;
  power: number;
  /** Takes an action button. Null means it works by itself. */
  action: Exclude<PrimaryKind, 'handbrake' | 'none'> | null;
  /** Base price in scrap. Selling returns a share of it. */
  price: number;
  /** What it does for the player, in one line. */
  effect: string;
  /** Hit box: half width along the hull, depth outward from it. */
  size: { half: number; depth: number };
  /** Sticks out far enough to collide. Roof parts and the folded arm do not. */
  solid: boolean;
  /** What a surviving one is worth as salvage, when that is not simply itself. */
  loot?: PartId | null;
  /** Overrides the usual durability. */
  durability?: number;
  /** Wheels and engines: what they do to driving. */
  drive?: Partial<DriveKit> & { speed?: number; turn?: number; recharge?: number };
}

const SIDES: Mount[] = ['left', 'right'];
const BASIC = 25;
const ADVANCED = 45;
const RARE = 65;

export const PARTS: Record<PartId, PartDef> = {
  spikes: {
    id: 'spikes', name: 'Spike rack', mounts: ['front'], mass: 2, power: 0, action: null, price: BASIC,
    effect: 'Automatic. Ram a side or the rear nose-first for extra damage.',
    size: { half: 0.82, depth: 0.32 }, solid: true,
  },
  swing: {
    id: 'swing', name: 'Swing arm', mounts: ['front', ...SIDES], mass: 3, power: 2, action: 'slash', price: ADVANCED,
    effect: 'Button. A wide sweep centred on the side it is fitted to.',
    size: { half: 0.4, depth: 0.7 }, solid: false,
  },
  saw: {
    id: 'saw', name: 'Rotary saw', mounts: SIDES, mass: 2, power: 2, action: null, price: ADVANCED,
    effect: 'Automatic. Hold that side against an enemy to keep cutting.',
    size: { half: 0.5, depth: 0.62 }, solid: true,
  },
  cannon: {
    id: 'cannon', name: 'Burst cannon', mounts: ['roof', ...SIDES], mass: 2, power: 3, action: 'gun', price: ADVANCED,
    effect: 'Button. Aims all round from the roof, or 120° from a side.',
    size: { half: 0.4, depth: 0.5 }, solid: true,
  },
  piston: {
    id: 'piston', name: 'Shove piston', mounts: ['front'], mass: 3, power: 2, action: 'shove', price: ADVANCED,
    effect: 'Button. Launches an enemy right in front of you. Aim it at a wall.',
    size: { half: 0.5, depth: 0.34 }, solid: true,
  },
  magnet: {
    id: 'magnet', name: 'Magnet', mounts: ['roof'], mass: 2, power: 3, action: 'magnet', price: RARE,
    effect: 'Button. Drags enemies within 8 m toward you, and flings your mines at them.',
    size: { half: 0.45, depth: 0.7 }, solid: false,
  },
  mines: {
    id: 'mines', name: 'Mine rack', mounts: ['rear'], mass: 2, power: 2, action: null, price: ADVANCED,
    effect: 'Automatic. Every boost leaves a mine behind you.',
    size: { half: 0.52, depth: 0.38 }, solid: true,
  },
  plate: {
    id: 'plate', name: 'Heavy plate', mounts: ['front', 'left', 'right', 'rear'], mass: 3, power: 0, action: null, price: BASIC,
    effect: 'Always on. Takes 35% off hits from that side.',
    size: { half: 0.8, depth: 0.16 }, solid: true,
  },
  coil: {
    id: 'coil', name: 'Arc coil', mounts: ['roof'], mass: 2, power: 3, action: null, price: RARE,
    effect: 'Automatic. Every fourth hit by touch adds an electric arc.',
    size: { half: 0.4, depth: 0.7 }, solid: false,
  },
  afterburner: {
    id: 'afterburner', name: 'Afterburner', mounts: ['rear'], mass: 1, power: 2, action: null, price: BASIC,
    effect: 'Always on. Every boost lasts half as long again.',
    size: { half: 0.42, depth: 0.36 }, solid: true,
  },
  flamer: {
    id: 'flamer', name: 'Flame jet', mounts: ['front', ...SIDES], mass: 2, power: 3, action: 'flame', price: RARE,
    effect: 'Button. Hold to burn whatever is close. Shields and plates do not stop it.',
    size: { half: 0.36, depth: 0.6 }, solid: true,
  },
  flail: {
    id: 'flail', name: 'Flail', mounts: ['rear'], mass: 3, power: 2, action: 'spin', price: ADVANCED,
    effect: 'Button. Swings a chain all round you, so drive into the middle of them.',
    size: { half: 0.4, depth: 0.5 }, solid: false,
  },
  repair: {
    id: 'repair', name: 'Repair arm', mounts: ['roof', 'rear'], mass: 2, power: 2, action: null, price: ADVANCED,
    effect: 'Automatic. After 4 seconds unhurt it mends the hull, up to 24 a fight.',
    size: { half: 0.45, depth: 0.5 }, solid: true,
  },
  grips: {
    id: 'grips', name: 'Grip tyres', mounts: ['wheels'], mass: 1, power: 0, action: null, price: BASIC,
    effect: 'Stops short, corners tight and ignores oil. Slightly slower.',
    size: { half: 0, depth: 0 }, solid: false, drive: { grip: 2.2, brake: 1.6, accel: 1.2, sure: true, speed: 0.95 },
  },
  drifters: {
    id: 'drifters', name: 'Drift tyres', mounts: ['wheels'], mass: 0, power: 0, action: null, price: BASIC,
    effect: 'Faster, but it slides. Swing the nose round while you keep going sideways.',
    size: { half: 0, depth: 0 }, solid: false, drive: { grip: 0.18, brake: 0.7, speed: 1.1, turn: 1.15 },
  },
  tracks: {
    id: 'tracks', name: 'Tracks', mounts: ['wheels'], mass: 4, power: 0, action: null, price: ADVANCED,
    effect: 'Shoves and magnets barely move you, and oil is no trouble. Heavy.',
    size: { half: 0, depth: 0 }, solid: false, drive: { push: 0.35, grip: 1.6, sure: true, turn: 1.1 },
  },
  generator: {
    id: 'generator', name: 'Generator', mounts: ['engine'], mass: 2, power: 0, action: null, price: ADVANCED,
    effect: 'Raises your power limit from 8 to 11.',
    size: { half: 0.4, depth: 0.5 }, solid: false,
  },
  turbo: {
    id: 'turbo', name: 'Turbo', mounts: ['engine'], mass: 1, power: 0, action: null, price: ADVANCED,
    effect: 'Boost is ready again a third sooner. Pulls away more slowly.',
    size: { half: 0.4, depth: 0.5 }, solid: false, drive: { recharge: 0.67, accel: 0.75 },
  },
  torque: {
    id: 'torque', name: 'Tug motor', mounts: ['engine'], mass: 2, power: 0, action: null, price: BASIC,
    effect: 'Full speed in half the time, and your rams land as if you were heavier.',
    size: { half: 0.4, depth: 0.5 }, solid: false, drive: { accel: 2, ram: 1.4 },
  },
  motor: {
    id: 'motor', name: 'Intake motor', mounts: [], mass: 0, power: 0, action: null, price: 0,
    effect: 'Drives the Harvester. A surviving one makes a magnet.',
    size: { half: 0.6, depth: 0.42 }, solid: true, loot: 'magnet', durability: 70,
  },
  drum: {
    id: 'drum', name: 'Crushing drum', mounts: [], mass: 0, power: 0, action: null, price: 0,
    effect: '', size: { half: 1.1, depth: 0.5 }, solid: true, loot: null, durability: Infinity,
  },
  rotor: {
    id: 'rotor', name: 'Rotor', mounts: [], mass: 0, power: 0, action: null, price: 0,
    effect: 'Swings one of the Cyclone\'s chains. A surviving one makes a flail.',
    size: { half: 0.55, depth: 0.42 }, solid: true, loot: 'flail', durability: 70,
  },
  hoist: {
    id: 'hoist', name: 'Hoist', mounts: [], mass: 0, power: 0, action: null, price: 0,
    effect: 'Works the Crane\'s magnet. A surviving one makes a magnet for you.',
    size: { half: 0.6, depth: 0.42 }, solid: true, loot: 'magnet', durability: 80,
  },
  winch: {
    id: 'winch', name: 'Winch', mounts: [], mass: 0, power: 0, action: null, price: 0,
    effect: 'Keeps the Crane\'s wrecks coming. A surviving one makes a shove piston.',
    size: { half: 0.6, depth: 0.42 }, solid: true, loot: 'piston', durability: 80,
  },
};
/** Everything a player can own. */
export const PART_IDS = (Object.keys(PARTS) as PartId[]).filter((p) => PARTS[p].mounts.length > 0);
/** What bolts to the outside, and what changes the chassis itself. */
export const GEAR_IDS = PART_IDS.filter((p) => MOUNTS.includes(PARTS[p].mounts[0]!));
export const CHASSIS_IDS = PART_IDS.filter((p) => CHASSIS.includes(PARTS[p].mounts[0]!));

export const PART_RULES = {
  durability: 75,
  /** Share of a component hit that still reaches the hull. */
  passThrough: 0.5,
  /** Your own gear. It shelters nothing: the hull takes the full hit as well. */
  ownDurability: 32,
  /** With nothing bolted to the side that was hit, this much of it shakes the roof. */
  roofShare: 0.75,
  powerCapacity: 8,
  generatorPower: 3,
  maxActions: 2,
  maxSpares: 3,
  resale: 0.4,
  plateReduction: 0.35,
  afterburnerBoost: 0.12,
};

/**
 * `grip` is how firmly the teeth hold on: relative speed fades at this rate per
 * second while cutting. Boosting or simply driving off tears free.
 */
export const SAW = { damage: 4, interval: 0.2, reach: 0.17, grip: 9, breakSpeed: 7 };

/** How much a part on the player's rig can take in one fight. Plates and spikes are there to be hit. */
export const ownDurability = (part: PartId): number => PART_RULES.ownDurability * (part === 'plate' ? 2.5 : part === 'spikes' ? 1.4 : 1);

/** A piece of equipment on a mount. */
export interface Fitting { part: PartId; mount: Mount }

/** What each rig leaves the factory with. Its listed mass includes these. */
export const STOCK: Record<PlayerRigId, Fitting[]> = {
  gladiator: [{ part: 'swing', mount: 'front' }],
  juggernaut: [{ part: 'spikes', mount: 'front' }],
  gunner: [{ part: 'cannon', mount: 'roof' }],
  magpie: [{ part: 'magnet', mount: 'roof' }, { part: 'mines', mount: 'rear' }],
};

const massOf = (fittings: Fitting[]): number => fittings.reduce((s, f) => s + PARTS[f.part].mass, 0);

export const bareMass = (rig: PlayerRigId): number => RIGS[rig].mass - massOf(STOCK[rig]);

/** A chassis with exactly these parts on it. Weight changes speed and turning. */
export function fitRig(id: PlayerRigId, fittings: Fitting[]): RigDef {
  const rig = RIGS[id];
  const mass = bareMass(id) + massOf(fittings);
  const scale = Math.min(1.15, Math.max(0.75, Math.sqrt(rig.mass / mass)));
  const burners = fittings.filter((f) => f.part === 'afterburner').length;
  const kits = fittings.flatMap((f) => PARTS[f.part].drive ?? []);
  const all = (key: 'accel' | 'brake' | 'grip' | 'push' | 'ram' | 'speed' | 'turn' | 'recharge') => kits.reduce((k, d) => k * (d[key] ?? 1), 1);
  const drive: DriveKit | undefined = kits.length ? {
    ...PLAIN_DRIVE, accel: all('accel'), brake: all('brake'), grip: all('grip'), push: all('push'), ram: all('ram'), sure: kits.some((d) => d.sure),
  } : undefined;
  // Weight is felt off the line and under braking too.
  const h = rig.handling;
  return {
    ...rig, ...(drive && { drive }), ...(h && { handling: { ...h, cruise: h.cruise / scale, coast: h.coast / scale } }), mass, maxSpeed: rig.maxSpeed * scale * all('speed'), turnDeg: rig.turnDeg * scale * all('turn'),
    spikes: fittings.some((f) => f.part === 'spikes'),
    boost: { ...rig.boost, duration: rig.boost.duration + burners * PART_RULES.afterburnerBoost, cooldown: rig.boost.cooldown * all('recharge') },
  };
}

export const powerUsed = (fittings: Fitting[]): number => fittings.reduce((s, f) => s + PARTS[f.part].power, 0);

export const powerLimit = (fittings: Fitting[]): number =>
  PART_RULES.powerCapacity + (fittings.some((f) => f.part === 'generator') ? PART_RULES.generatorPower : 0);

/** What the action buttons do, in button order: the big one first. */
export function actionsOf(rig: RigDef, fittings: Fitting[]): { kind: PrimaryKind; fitting: Fitting | null }[] {
  const out: { kind: PrimaryKind; fitting: Fitting | null }[] = rig.brake ? [{ kind: 'handbrake', fitting: null }] : [];
  for (const f of fittings) {
    const kind = PARTS[f.part].action;
    if (kind) out.push({ kind, fitting: f });
  }
  return out;
}

/** Whether anything on board can hurt an opponent. */
export const isArmed = (fittings: Fitting[]): boolean =>
  fittings.some((f) => f.part !== 'magnet' && (!!PARTS[f.part].action || ['spikes', 'saw', 'mines'].includes(f.part)));

/** Something with a button that hurts. A magnet counts while there are mines to drag in. A saw or mines alone do not. */
export const hasMainWeapon = (fittings: Fitting[]): boolean =>
  fittings.some((f) => (f.part === 'magnet' ? fittings.some((o) => o.part === 'mines') : !!PARTS[f.part].action || f.part === 'spikes'));

export const resale = (part: PartId): number => Math.floor(PARTS[part].price * PART_RULES.resale);

export type { EnemyId };

/** Breakable gear each enemy may turn up with. Two at most, so targets stay readable. */
export const ENEMY_LOADOUTS: Record<EnemyId, Fitting[][]> = {
  rammer: [
    [{ part: 'spikes', mount: 'front' }, { part: 'afterburner', mount: 'rear' }],
    [{ part: 'spikes', mount: 'front' }, { part: 'mines', mount: 'rear' }],
  ],
  sidewinder: [
    [{ part: 'saw', mount: 'right' }, { part: 'plate', mount: 'front' }],
    [{ part: 'saw', mount: 'right' }, { part: 'mines', mount: 'rear' }],
  ],
  mauler: [
    [{ part: 'spikes', mount: 'front' }, { part: 'afterburner', mount: 'rear' }],
  ],
  marksman: [
    [{ part: 'cannon', mount: 'left' }, { part: 'plate', mount: 'front' }],
    [{ part: 'cannon', mount: 'left' }, { part: 'mines', mount: 'rear' }],
  ],
  torch: [
    [{ part: 'flamer', mount: 'front' }, { part: 'plate', mount: 'rear' }],
    [{ part: 'flamer', mount: 'front' }, { part: 'afterburner', mount: 'rear' }],
  ],
  welder: [
    [{ part: 'repair', mount: 'rear' }, { part: 'plate', mount: 'front' }],
  ],
  // The cargo it carries on a run is drawn from CARGO.
  courier: [
    [{ part: 'cannon', mount: 'rear' }],
  ],
  drone: [
    [{ part: 'spikes', mount: 'front' }],
    [{ part: 'saw', mount: 'right' }],
  ],
  bruiser: [
    [{ part: 'piston', mount: 'front' }, { part: 'plate', mount: 'rear' }],
    [{ part: 'piston', mount: 'front' }, { part: 'mines', mount: 'rear' }],
  ],
  bulwark: [
    [{ part: 'piston', mount: 'front' }, { part: 'afterburner', mount: 'rear' }],
  ],
  harvester: [
    [{ part: 'motor', mount: 'left' }, { part: 'motor', mount: 'right' }, { part: 'drum', mount: 'front' }],
  ],
  cyclone: [
    [{ part: 'rotor', mount: 'left' }, { part: 'rotor', mount: 'right' }],
  ],
  crane: [
    [{ part: 'hoist', mount: 'left' }, { part: 'winch', mount: 'right' }],
  ],
  // The cab's own plating is its trailers' doing.
  roadtrain: [
    [{ part: 'plate', mount: 'front' }],
  ],
  trailer: [
    [{ part: 'cannon', mount: 'roof' }],
    [{ part: 'mines', mount: 'rear' }],
  ],
  // Replaced by whatever the player used most.
  champion: [
    [{ part: 'swing', mount: 'front' }, { part: 'saw', mount: 'left' }],
  ],
};

/** Enemy stats already include their gear. Losing a part takes its effect away. */
export function strip(rig: RigDef, part: PartId): RigDef {
  if (part === 'spikes') return { ...rig, spikes: false };
  if (part === 'afterburner') {
    return { ...rig, boost: { ...rig.boost, duration: rig.boost.duration - PART_RULES.afterburnerBoost } };
  }
  return rig;
}

/** Which salvage to suggest first, by rig. */
export const PREFERENCE: Record<PlayerRigId, PartId[]> = {
  gladiator: ['saw', 'cannon', 'flail', 'flamer', 'piston', 'spikes', 'repair', 'magnet', 'afterburner', 'mines', 'coil', 'plate', 'swing'],
  juggernaut: ['saw', 'cannon', 'swing', 'flamer', 'afterburner', 'flail', 'repair', 'mines', 'magnet', 'coil', 'plate', 'spikes', 'piston'],
  gunner: ['cannon', 'afterburner', 'piston', 'repair', 'mines', 'coil', 'saw', 'flamer', 'magnet', 'flail', 'spikes', 'swing', 'plate'],
  magpie: ['saw', 'spikes', 'swing', 'piston', 'flamer', 'plate', 'cannon', 'coil', 'afterburner', 'repair', 'flail', 'magnet', 'mines'],
};

/** What a Courier may be carrying: the dear things. */
export const CARGO: PartId[] = ['coil', 'magnet', 'flamer', 'cannon', 'flail'];

export const INTRO: Record<EnemyId, string> = {
  rammer: 'Charges in a straight line. Its rear is exposed.',
  sidewinder: 'Circles to keep the saw on you. Its left side is harmless.',
  mauler: 'A heavier Rammer. Slower to turn, much harder to shift.',
  marksman: 'Shoots from its left side. Rush it while it reloads.',
  torch: 'Breathes fire ahead of it until it overheats. Get behind it.',
  welder: 'Repairs its partner and runs from you. Take it out first.',
  courier: 'Runs with a rare part on its tail. Wreck it from the front or side and the part is yours.',
  drone: 'Light and quick. One solid hit sends it flying.',
  bruiser: 'Shoves you into walls. Dodge the shove, then hit back.',
  bulwark: 'Its nose is shielded. Bait the shove and get behind it.',
  harvester: 'Pulls you into its drum. Its nose stops bullets. Break both side motors.',
  cyclone: 'Spins after you with two flails. Lead it into something solid. Its nose stops bullets.',
  crane: 'Drops wrecks on marked spots. Its magnet holds you under the next one, so save a boost.',
  roadtrain: 'The trailers armour the cab. Take them off one by one, or go straight for the driver.',
  trailer: 'Towed by the Road Train.',
  champion: 'Built like yours, with the parts you used most.',
};

export const rigOf = (id: EnemyId): RigDef => RIGS[id];
