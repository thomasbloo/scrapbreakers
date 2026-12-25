// Every gameplay number lives here. Units: metres, seconds, degrees, HP.

export type PlayerRigId = 'gladiator' | 'juggernaut' | 'gunner';
export type RigId = PlayerRigId | 'rammer' | 'sidewinder' | 'mauler';
export type PrimaryKind = 'slash' | 'handbrake' | 'gun' | 'none';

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
   */
  boost: { mult: number; duration: number; cooldown: number; steer: number; grip: number };
  primary: PrimaryKind;
  spikes: boolean;
  /** Scales the spike bonus by where it lands: on the target's nose, or its side and rear. */
  spikeScale: { front: number; flank: number };
  signature: string;
  hint: string;
}

export const RIGS: Record<RigId, RigDef> = {
  gladiator: {
    id: 'gladiator', name: 'Gladiator', hp: 110, mass: 10, maxSpeed: 10, turnDeg: 260,
    half: { x: 0.9, z: 1.2 },
    boost: { mult: 1.8, duration: 0.24, cooldown: 2.4, steer: 2.4, grip: 30 },
    primary: 'slash', spikes: false, spikeScale: { front: 0.25, flank: 1.25 },
    signature: 'Sweeping blade',
    hint: 'Dodge the charge, then SLASH while its nose points away from you.',
  },
  juggernaut: {
    id: 'juggernaut', name: 'Juggernaut', hp: 160, mass: 16, maxSpeed: 8, turnDeg: 205,
    half: { x: 1.0, z: 1.25 },
    boost: { mult: 1.8, duration: 0.24, cooldown: 2.4, steer: 2.4, grip: 30 },
    primary: 'handbrake', spikes: true, spikeScale: { front: 0.25, flank: 1.25 },
    signature: 'Front spikes',
    hint: 'Ram its side or rear with BOOST. Nose to nose hurts you more. BRAKE turns fast.',
  },
  gunner: {
    id: 'gunner', name: 'Gunner', hp: 85, mass: 8, maxSpeed: 11, turnDeg: 285,
    half: { x: 0.85, z: 1.15 },
    boost: { mult: 1.8, duration: 0.24, cooldown: 2.4, steer: 2.4, grip: 30 },
    primary: 'gun', spikes: false, spikeScale: { front: 0.25, flank: 1.25 },
    signature: 'Roof cannon',
    hint: 'Hold and drag GUN to aim: full damage. A quick tap aims itself but hits softer.',
  },
  rammer: {
    id: 'rammer', name: 'Rammer', hp: 220, mass: 11, maxSpeed: 7, turnDeg: 190,
    half: { x: 0.95, z: 1.2 },
    // The charge is an ordinary boost with a locked heading: 14 m/s for 0.65 s.
    boost: { mult: 2, duration: 0.65, cooldown: 1.1, steer: 0, grip: 9 },
    primary: 'none', spikes: true, spikeScale: { front: 1, flank: 1 },
    signature: 'Charging spikes', hint: '',
  },
  sidewinder: {
    id: 'sidewinder', name: 'Sidewinder', hp: 170, mass: 9, maxSpeed: 9, turnDeg: 240,
    half: { x: 0.85, z: 1.25 },
    boost: { mult: 1.5, duration: 0.3, cooldown: 2, steer: 1, grip: 20 },
    primary: 'none', spikes: false, spikeScale: { front: 1, flank: 1 },
    signature: 'Side saw', hint: '',
  },
  mauler: {
    id: 'mauler', name: 'Mauler', hp: 260, mass: 16, maxSpeed: 6.5, turnDeg: 150,
    half: { x: 1.1, z: 1.35 },
    boost: { mult: 2.15, duration: 0.65, cooldown: 1.1, steer: 0, grip: 9 },
    primary: 'none', spikes: true, spikeScale: { front: 1, flank: 1 },
    signature: 'Heavy spikes', hint: '',
  },
};

export const PLAYER_RIGS: PlayerRigId[] = ['gladiator', 'juggernaut', 'gunner'];

export const SIM = { dt: 1 / 60, maxCatchUpSteps: 5 };

export const ARENA = { halfX: 15, halfZ: 11, chamfer: 3, wallHeight: 0.95, wallThickness: 1, spawnX: 7 };

export const DRIVE = {
  timeToCruise: 0.65,
  timeToCoast: 0.45,
  /** Exponential rate at which sideways drift dies. */
  lateralDamp: 9,
  staggerLateralDamp: 2.5,
  staggerAccel: 0.25,
  staggerSteer: 0.35,
  steerGain: 11,
  handbrakeTurn: 2,
  handbrakeStopTime: 0.22,
  reverseSpeed: 0.75,
};

export const BLADE = {
  windup: 0.1, sweep: 0.22, arcDeg: 160, reach: 3.2, damage: 26, cooldown: 1.25,
  push: 6, stagger: 0.28,
};

export const SPIKES = { coneDeg: 45, minClosing: 3, base: 8, perSpeed: 0.8, max: 24, shove: 4.5, stagger: 0.32 };

export const CANNON = {
  /** Full damage is for shots the player aims. Auto-aimed taps trade power for ease. */
  damage: 8, tapDamage: 5, interval: 0.32, speed: 24, range: 14, magazine: 8, reload: 1.5,
  muzzle: 1.35, recoil: 0.45, push: 0.7,
};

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

export const TOUCH = {
  deadZone: 0.12, stickRadius: 56, stickTrail: 1.5, primarySize: 76, boostSize: 60,
  hitSlop: 1.28,
  /** Boost is the smaller target, so it forgives more. The primary button wins any overlap. */
  boostSlop: 1.75, gunHoldDelay: 0.18, gunDragPx: 14,
};
