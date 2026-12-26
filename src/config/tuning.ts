// Every gameplay number lives here. Units: metres, seconds, degrees, HP.

export type PlayerRigId = 'gladiator' | 'juggernaut' | 'gunner' | 'magpie';
export type EnemyId = 'rammer' | 'sidewinder' | 'mauler' | 'marksman' | 'torch' | 'welder' | 'drone' | 'bruiser' | 'bulwark' | 'harvester' | 'cyclone' | 'courier' | 'crane' | 'roadtrain' | 'trailer' | 'champion';
export type RigId = PlayerRigId | EnemyId;
/** What an action button does. The brake belongs to a chassis, the rest to equipment. */
export type PrimaryKind = 'slash' | 'handbrake' | 'gun' | 'shove' | 'magnet' | 'flame' | 'spin' | 'none';

export interface RigDef {
  id: RigId;
  name: string;
  hp: number;
  mass: number;
  maxSpeed: number;
  turnDeg: number;
  /** Hull half extents. x is half the width, z is half the length. */
  half: { x: number; z: number };
  /**
   * `steer` scales turn speed during the lunge. `grip` is how fast travel swings
   * round to follow the nose (per second).
   * `punch` puts more of the speed at the start and `glide` lets it run out softly, for a
   * boost of the same length.
   */
  boost: { mult: number; duration: number; cooldown: number; steer: number; grip: number; punch?: number; glide?: number };
  /** How the chassis carries its weight. The common one if missing. */
  handling?: Handling;
  /** Chassis has a handbrake, which takes one of the two action buttons. */
  brake: boolean;
  spikes: boolean;
  /** Scales the spike bonus by where it lands: on the target's nose, or its side and rear. */
  spikeScale: { front: number; flank: number };
  /** Built-in plating: share of damage stopped, by side. */
  armor?: Partial<Record<'front' | 'left' | 'right' | 'rear', number>>;
  /** Share of cannon damage a bullet screen on the nose stops. */
  screen?: number;
  /** Mines this rig lays hit this much harder. */
  mineScale?: number;
  /** What fitted wheels and engine do. Missing on a plain chassis. */
  drive?: DriveKit;
  signature: string;
  hint: string;
}

export interface Handling {
  /** Seconds from rest to top speed, and from top speed to rest. */
  cruise: number;
  coast: number;
  /** How fast a sideways slide dies, per second. */
  grip: number;
  /** Share of that grip the tyres lose in a full slide. */
  drift: number;
  /** How quickly the hull starts and stops turning. */
  nimble: number;
}

/** Multipliers on ordinary driving. */
export interface DriveKit {
  accel: number;
  brake: number;
  /** How fast a sideways slide dies. */
  grip: number;
  /** How far shoves and pulls move it. */
  push: number;
  /** How heavy it feels to whoever it rams. */
  ram: number;
  /** Oil makes no difference. */
  sure: boolean;
}

export const PLAIN_DRIVE: DriveKit = { accel: 1, brake: 1, grip: 1, push: 1, ram: 1, sure: false };

export const RIGS: Record<RigId, RigDef> = {
  gladiator: {
    id: 'gladiator', name: 'Gladiator', hp: 110, mass: 10, maxSpeed: 10, turnDeg: 285,
    half: { x: 0.9, z: 1.2 },
    boost: { mult: 1.8, duration: 0.24, cooldown: 2, steer: 2.4, grip: 30, punch: 0.12, glide: 0.25 },
    handling: { cruise: 0.46, coast: 0.4, grip: 8.5, drift: 0.65, nimble: 34 },
    brake: false, spikes: false, spikeScale: { front: 0.25, flank: 1.25 },
    signature: 'Sweeping blade',
    hint: 'Dodge the charge, then SLASH while its nose points away from you.',
  },
  juggernaut: {
    id: 'juggernaut', name: 'Juggernaut', hp: 160, mass: 16, maxSpeed: 8, turnDeg: 235,
    half: { x: 1.0, z: 1.25 },
    boost: { mult: 1.8, duration: 0.24, cooldown: 2.1, steer: 2.4, grip: 30, punch: 0.08, glide: 0.4 },
    handling: { cruise: 0.56, coast: 0.55, grip: 8, drift: 0.45, nimble: 32 },
    brake: true, spikes: true, spikeScale: { front: 0.25, flank: 1.7 }, armor: { front: 0.25 },
    signature: 'Front spikes',
    hint: 'Ram its side or rear with BOOST. Nose to nose hurts you more. BRAKE turns fast.',
  },
  gunner: {
    id: 'gunner', name: 'Gunner', hp: 85, mass: 8, maxSpeed: 11, turnDeg: 300,
    half: { x: 0.85, z: 1.15 },
    boost: { mult: 1.8, duration: 0.24, cooldown: 1.9, steer: 2.4, grip: 30, punch: 0.16, glide: 0.18 },
    handling: { cruise: 0.42, coast: 0.36, grip: 12, drift: 0.45, nimble: 40 },
    brake: false, spikes: false, spikeScale: { front: 0.25, flank: 1.25 },
    signature: 'Roof cannon',
    hint: 'Hold and drag GUN to aim: full damage. A quick tap aims itself but hits softer.',
  },
  magpie: {
    id: 'magpie', name: 'Magpie', hp: 120, mass: 8, maxSpeed: 12, turnDeg: 300,
    half: { x: 0.8, z: 1.05 },
    boost: { mult: 1.5, duration: 0.26, cooldown: 1.6, steer: 2.4, grip: 30, punch: 0.12, glide: 0.15 },
    handling: { cruise: 0.46, coast: 0.45, grip: 9, drift: 0.42, nimble: 34 },
    brake: false, spikes: false, spikeScale: { front: 0.25, flank: 1.25 }, mineScale: 2.1,
    signature: 'Magnet and mines',
    hint: 'Every BOOST drops a mine. Lay two or three, then PULL to slam them into your target.',
  },
  rammer: {
    id: 'rammer', name: 'Rammer', hp: 220, mass: 11, maxSpeed: 7, turnDeg: 190,
    half: { x: 0.95, z: 1.2 },
    // The charge is an ordinary boost with a locked heading: 14 m/s for 0.65 s.
    boost: { mult: 2, duration: 0.65, cooldown: 1.1, steer: 0, grip: 9 },
    brake: false, spikes: true, spikeScale: { front: 1, flank: 1 },
    signature: 'Charging spikes', hint: '',
  },
  sidewinder: {
    id: 'sidewinder', name: 'Sidewinder', hp: 170, mass: 9, maxSpeed: 9, turnDeg: 240,
    half: { x: 0.85, z: 1.25 },
    boost: { mult: 1.5, duration: 0.3, cooldown: 2, steer: 1, grip: 20 },
    brake: false, spikes: false, spikeScale: { front: 1, flank: 1 },
    signature: 'Side saw', hint: '',
  },
  mauler: {
    id: 'mauler', name: 'Mauler', hp: 260, mass: 16, maxSpeed: 6.5, turnDeg: 150,
    half: { x: 1.1, z: 1.35 },
    boost: { mult: 2.15, duration: 0.65, cooldown: 1.1, steer: 0, grip: 9 },
    brake: false, spikes: true, spikeScale: { front: 1, flank: 1 },
    signature: 'Heavy spikes', hint: '',
  },
  marksman: {
    id: 'marksman', name: 'Marksman', hp: 120, mass: 8, maxSpeed: 8, turnDeg: 230,
    half: { x: 0.85, z: 1.2 },
    boost: { mult: 1.6, duration: 0.3, cooldown: 3.5, steer: 1.5, grip: 24 },
    brake: false, spikes: false, spikeScale: { front: 1, flank: 1 },
    signature: 'Side cannon', hint: '',
  },
  torch: {
    id: 'torch', name: 'Torch', hp: 145, mass: 10, maxSpeed: 7.5, turnDeg: 210,
    half: { x: 0.9, z: 1.2 },
    boost: { mult: 1.6, duration: 0.3, cooldown: 3, steer: 1, grip: 20 },
    brake: false, spikes: false, spikeScale: { front: 1, flank: 1 },
    signature: 'Flame jet', hint: '',
  },
  welder: {
    id: 'welder', name: 'Welder', hp: 110, mass: 8, maxSpeed: 8, turnDeg: 230,
    half: { x: 0.8, z: 1.1 },
    boost: { mult: 1.7, duration: 0.4, cooldown: 3, steer: 0, grip: 9 },
    brake: false, spikes: false, spikeScale: { front: 1, flank: 1 },
    signature: 'Repairs others', hint: '',
  },
  courier: {
    id: 'courier', name: 'Courier', hp: 120, mass: 8, maxSpeed: 7.2, turnDeg: 250,
    half: { x: 0.78, z: 1.15 },
    boost: { mult: 1.75, duration: 0.4, cooldown: 3.6, steer: 1, grip: 20 },
    brake: false, spikes: false, spikeScale: { front: 1, flank: 1 },
    signature: 'Runs away', hint: '',
  },
  drone: {
    id: 'drone', name: 'Drone', hp: 65, mass: 5, maxSpeed: 8, turnDeg: 270,
    half: { x: 0.62, z: 0.85 },
    boost: { mult: 1.7, duration: 0.55, cooldown: 1.4, steer: 0, grip: 9 },
    brake: false, spikes: false, spikeScale: { front: 0.6, flank: 0.6 },
    signature: 'Swarms', hint: '',
  },
  bruiser: {
    id: 'bruiser', name: 'Bruiser', hp: 190, mass: 14, maxSpeed: 7.5, turnDeg: 200,
    half: { x: 1.0, z: 1.2 },
    boost: { mult: 1.5, duration: 0.3, cooldown: 3, steer: 1, grip: 20 },
    brake: false, spikes: false, spikeScale: { front: 1, flank: 1 },
    signature: 'Shove piston', hint: '',
  },
  bulwark: {
    id: 'bulwark', name: 'Bulwark', hp: 230, mass: 17, maxSpeed: 5.5, turnDeg: 95,
    half: { x: 1.1, z: 1.3 },
    boost: { mult: 1.5, duration: 0.3, cooldown: 4, steer: 1, grip: 20 },
    brake: false, spikes: false, spikeScale: { front: 1, flank: 1 }, armor: { front: 0.75 },
    signature: 'Shielded nose', hint: '',
  },
  harvester: {
    id: 'harvester', name: 'Harvester', hp: 260, mass: 16, maxSpeed: 4.6, turnDeg: 120,
    half: { x: 1.3, z: 1.5 },
    boost: { mult: 2.5, duration: 0.7, cooldown: 1.4, steer: 0, grip: 9 },
    brake: false, spikes: false, spikeScale: { front: 1, flank: 1 },
    screen: 0.6,
    signature: 'Crushing drum', hint: '',
  },
  cyclone: {
    id: 'cyclone', name: 'Cyclone', hp: 260, mass: 15, maxSpeed: 6.4, turnDeg: 170,
    half: { x: 1.2, z: 1.3 },
    boost: { mult: 2, duration: 0.6, cooldown: 1.4, steer: 0, grip: 9 },
    brake: false, spikes: false, spikeScale: { front: 1, flank: 1 },
    screen: 0.6,
    signature: 'Whirling flails', hint: '',
  },
  crane: {
    id: 'crane', name: 'Crane', hp: 290, mass: 18, maxSpeed: 4.4, turnDeg: 130,
    half: { x: 1.2, z: 1.45 },
    boost: { mult: 2.6, duration: 0.6, cooldown: 1.4, steer: 0, grip: 9 },
    brake: false, spikes: false, spikeScale: { front: 1, flank: 1 },
    signature: 'Drops wrecks', hint: '',
  },
  roadtrain: {
    id: 'roadtrain', name: 'Road Train', hp: 220, mass: 17, maxSpeed: 5.6, turnDeg: 135,
    half: { x: 1.05, z: 1.4 },
    boost: { mult: 2.2, duration: 0.75, cooldown: 1.6, steer: 0, grip: 9 },
    brake: false, spikes: false, spikeScale: { front: 1, flank: 1 },
    signature: 'Armoured cab', hint: '',
  },
  trailer: {
    id: 'trailer', name: 'Trailer', hp: 95, mass: 12, maxSpeed: 8, turnDeg: 200,
    half: { x: 0.95, z: 1.2 },
    boost: { mult: 1, duration: 0.1, cooldown: 9, steer: 0, grip: 9 },
    brake: false, spikes: false, spikeScale: { front: 1, flank: 1 },
    signature: 'In tow', hint: '',
  },
  champion: {
    id: 'champion', name: 'Champion', hp: 270, mass: 13, maxSpeed: 8.4, turnDeg: 230,
    half: { x: 0.9, z: 1.2 },
    boost: { mult: 1.75, duration: 0.55, cooldown: 1.6, steer: 0, grip: 9 },
    brake: false, spikes: false, spikeScale: { front: 1, flank: 1 },
    signature: 'Your own weapons', hint: '',
  },
};

/** One of these ends the first chapter. The later chapters have their own. */
export const FIRST_BOSSES: EnemyId[] = ['harvester', 'cyclone'];
export const BOSSES: EnemyId[] = [...FIRST_BOSSES, 'crane', 'roadtrain', 'champion'];
/** Bosses and whatever is part of one. */
export const isBoss = (id: RigId): boolean => id === 'trailer' || BOSSES.includes(id as EnemyId);

export const PLAYER_RIGS: PlayerRigId[] = ['gladiator', 'juggernaut', 'gunner', 'magpie'];
/** Has to be earned: beat a boss with any other rig. */
export const SECRET_RIG: PlayerRigId = 'magpie';

export const SIM = { dt: 1 / 60, maxCatchUpSteps: 5 };

export const ARENA = { halfX: 15, halfZ: 11, chamfer: 3, wallHeight: 0.95, wallThickness: 1, spawnX: 7 };

export const DRIVE = {
  timeToCruise: 0.65,
  timeToCoast: 0.45,
  /** Exponential rate at which sideways drift dies. */
  lateralDamp: 9,
  nimble: 32,
  /** Sideways speed as a share of top speed: where tyres begin to let go, and where they are fully loose. */
  slideFrom: 0.18, slideFull: 0.55,
  /** Share of the sideways speed a slide scrubs off that comes back as forward speed. */
  carry: 0.45,
  /** Sideways speed, in m/s, that counts as drifting for marks, noise and the longer boost. */
  driftAt: 2.4,
  /** Held this long, a drift makes the next boost this much longer. */
  driftTime: 0.16, driftBoost: 1.2,
  /** How slowly speed above cruise bleeds off while a boost runs out. */
  glideBrake: 0.4,
  /** Nose into a wall by less than this (0 along it, 1 square on) and it slides along instead of stopping. */
  scrape: 0.77, scrapeLoss: 1.6,
  staggerLateralDamp: 2.5,
  staggerAccel: 0.25,
  staggerSteer: 0.35,
  steerGain: 11,
  handbrakeTurn: 2,
  handbrakeStopTime: 0.22,
  reverseSpeed: 0.75,
};

export const BLADE = {
  windup: 0.1, sweep: 0.22, arcDeg: 160, reach: 3.2, damage: 25, cooldown: 1.25,
  push: 6, stagger: 0.28,
};

export const SPIKES = { coneDeg: 45, minClosing: 3, base: 8, perSpeed: 0.8, max: 24, shove: 4.5, stagger: 0.32 };

export const CANNON = {
  /** Full damage is for shots the player aims. Auto-aimed taps trade power for ease. */
  damage: 8, tapDamage: 5, interval: 0.32, speed: 24, range: 14, magazine: 8, reload: 1.5,
  muzzle: 1.35, recoil: 0.45, push: 0.7,
  /** A side mount only covers this much, centred straight out from the hull. */
  sideArcDeg: 120,
};

/** Launches whatever is right in front of the nose. The wall does the real damage. */
export const SHOVE = {
  windup: 0.07, extended: 0.3, halfArcDeg: 32, reach: 2.95, damage: 6, speed: 13, stagger: 0.5, recoil: 2.5, cooldown: 2,
};

export const MAGNET = { duration: 0.6, range: 8, accel: 62, speed: 9, gap: 2.4, cooldown: 5, mineSpeed: 15, cushion: 0.4 };

/** Hold it on something close. Burning too long locks it until it is cold again. */
export const FLAME = { range: 3.9, halfDeg: 20, damage: 4, interval: 0.15, burn: 1.8, cool: 2 };

/** A chain that clears the space all round. Reach is from the centre of the robot. */
export const FLAIL = { windup: 0.12, duration: 1.05, radius: 3, damage: 8, interval: 0.32, push: 4.5, stagger: 0.16, cooldown: 3.4 };

/** Runs for it. Boosts when you are this close, and looks this far ahead for a way out. */
export const COURIER_AI = { scare: 4.2, look: 4.5 };

/** Fights with a clock. Hold out until it stops, or wreck the Courier before it does. */
export const GOALS = { survive: { time: 45 }, heist: { time: 40 } };
export type Goal = keyof typeof GOALS;

/** A rival with your weapon: seconds of warning, seconds between uses, and what it hits for against your own. */
export const THIEF = { first: 5, warn: 0.75, rest: 5, turnDeg: 150, aimDeg: 75, blade: 0.6, shots: 3 };

/** Works only while nobody touches you. `max` is per fight. */
export const REPAIR = { wait: 4, rate: 4, max: 24, range: 8, allyRate: 6, allyPause: 1.2 };

/** Dropped as a boost ends. Only the other robot can set one off. */
export const MINE = { arm: 0.5, life: 14, radius: 0.3, damage: 16, push: 6, stagger: 0.3, max: 3, enemyMax: 1 };

export const COIL = { every: 4, damage: 8, range: 4.5 };

/**
 * Your own share of a body check when you drive into them nose first, by where you hit them.
 * Lowest when the ram is your weapon: with spikes, or once the main weapon is gone.
 */
export const YOUR_RAM = { spiked: { flank: 0.2, front: 0.6 }, plain: { flank: 0.45, front: 1 }, minSpeed: 3 };

export const BODY = { minClosing: 3, perSpeed: 1.4, max: 25, pairCooldown: 0.35, stagger: 0.18 };

export const WALL = { minSpeed: 7, perSpeed: 2, max: 14, cooldown: 0.35, stagger: 0.25 };

/** Bodies closer than `touch` are in contact and must part by `release` to re-arm. */
export const CONTACT = { touch: 0.05, release: 0.18 };

export const MATCH = {
  countdown: 3, overtime: 60, shrinkStart: 63, shrinkEnd: 87, end: 90,
  minZoneScale: 0.16, zoneDps: 8, koLinger: 1.5,
};

/** A press this close to ready is remembered, so a slightly early tap still counts. */
export const PRESS_BUFFER = 0.16;
/** Boost waits longer for its cooldown: a press just before ready should still go. */
export const BOOST_BUFFER = 0.3;

export const RAMMER_AI = {
  /** No charge is announced this early, so the player can get moving. */
  openingGrace: 1.4,
  lineUpMin: 3.6, lineUpMax: 9.6, idealRange: 7, aimToleranceDeg: 9,
  telegraph: 0.65,
  /** Final part of the telegraph with a frozen heading and red chevrons. */
  locked: 0.3,
  trackDegPerSec: 95,
  recover: 1.1,
  lead: 0.75,
  repositionTimeout: 1.3,
  stuckTime: 0.7,
};

export const SIDEWINDER_AI = {
  /** Distance it circles at while waiting for an opening. */
  orbit: 5.2,
  orbitTime: [1.1, 1.9] as [number, number],
  /** Saw spins up, with a red arc on that side. */
  telegraph: 0.6,
  press: 2.1,
  /** Saw jammed, no drive: the moment to hit back. */
  recover: 1.3,
  openingGrace: 1.2,
};

/** Keeps its left side, and the cannon on it, toward you from as far as it can. */
export const MARKSMAN_AI = {
  range: 8.5, wait: [0.5, 1.1] as [number, number], openingGrace: 1.4,
  /** Aim line shown, then frozen for the last part, then three shots along it. */
  telegraph: 0.8, locked: 0.3, burst: 3, bursts: 2, reload: 1.9, shotDamage: 6,
};

/** Walks up, winds up, shoves. A miss leaves it open. */
export const BRUISER_AI = {
  openingGrace: 1.2, windup: 0.55, reach: 2.9, whiff: 1.5, landed: 0.7,
  /** The Bulwark waits longer and stays stuck longer. */
  heavyWindup: 0.7, heavyWhiff: 2.1,
  /** Pressed this long without a clean shove, it backs off for `breakTime`. */
  patience: 0.6, breakTime: 0.8,
};

/** Keep this far from a boss for `after` seconds and it charges, whatever its health. */
export const BOSS_CHASE = { beyond: 5.5, after: 1.6, reach: 12 };

export const HARVESTER_AI = {
  openingGrace: 1.6, warn: 1, pull: 1.5, recover: 2.4, wait: 1, startRange: 7.5,
  range: 9, halfDeg: 34, narrowDeg: 16,
  /** Below this share of its health it mixes in charges. */
  rage: 0.5, chargeWarn: 0.85, chargeLock: 0.35, stall: 2.1,
  /** Strong enough to beat plain driving, not a boost. */
  speed: 6.5, accel: 24,
  /** Circled this long, it drives clear for `breakTime`. */
  patience: 1.6, breakTime: 0.9,
};

/** Walks up, lights up, burns until it overheats. Its sides and back are cold. */
export const TORCH_AI = { openingGrace: 1.2, range: 4.4, ignite: 0.65, damage: 3, turnDeg: 95, creep: 0.75, patience: 0.8, breakTime: 0.8 };

/** Stays behind whoever it repairs, and alone it can only ram. */
export const WELDER_AI = { behind: 3.8, fear: 4.6 };

/** Spins across the floor after you, then has to stand still. A wall stops it early and for longer. */
export const CYCLONE_AI = {
  openingGrace: 1.6, wait: 0.9, startRange: 8, warn: 0.95, whirl: 2.7, creep: 0.85, turnDeg: 100,
  radius: 3.1, brokenRadius: 2.4, damage: 6,
  dizzy: 2, crashed: 3, lungeAt: 1.3,
};

/** Drops wrecks where you are and where you are going. The magnet holds you under the next one: a boost gets you out. */
export const CRANE_AI = {
  openingGrace: 1.5, range: 7, wait: 1.1, slowWait: 2, recover: 2,
  warn: 1.15, gap: 0.5, radius: 1.55, damage: 18, push: 7, stagger: 0.35,
  magnetWarn: 1, pull: 1.5, pullRange: 5, pullSpeed: 6, accel: 42, underMagnet: 1.75,
  /** Stay this close for `patience` seconds and the counterweight comes round. */
  hug: 3.9, patience: 1, spinWarn: 0.95, spin: 1, spinRadius: 3.3, spinDamage: 7,
};

/** The cab's plating and speed by how many trailers it still has: none, one, two. */
export const TRAIN_AI = {
  openingGrace: 1.6, range: 6.5, armor: [0, 0.35, 0.6], speed: [7.4, 6.4, 5.6], wait: [1.2, 2.2, 2.8],
};

export const TRAILER_AI = {
  /** Length of half a tow bar, and how fast a wagon may catch up after the one in front of it is gone. */
  bar: 0.32, catchUp: 13, turn: 5,
  first: 2.4, wait: 2.6, warn: 0.85, lock: 0.3, burst: 3, reload: 1.6, mineEvery: 3.6, mines: 2,
};

/** The last one drives what you drive and fights with what you used most. */
export const CHAMPION_AI = {
  openingGrace: 1.6, chargeEvery: 6, patience: 1.4, breakTime: 0.7,
  /** Its weapons wait this long before the first go and between goes. */
  first: 2.2, rest: 2.6,
};

/** The Harvester's nose. Bites like a slow, heavy saw while it runs. */
export const DRUM = { damage: 6, interval: 0.35, reach: 0.2 };

/** Fights with several robots. */
export const CROWD = {
  /** How many of one team may be attacking at a time, so there is always a way out. */
  attackers: 1,
  /** Extra seconds before overtime for each opponent after the first, and for a boss. */
  extraTime: 20, bossTime: 30,
  retarget: 1.6,
};

export const TOUCH = {
  deadZone: 0.12, stickRadius: 56, stickTrail: 1.5, primarySize: 76, boostSize: 60,
  hitSlop: 1.28,
  /** Boost is the smaller target, so it forgives more. The primary button wins any overlap. */
  boostSlop: 1.75, gunHoldDelay: 0.18, gunDragPx: 14,
};
