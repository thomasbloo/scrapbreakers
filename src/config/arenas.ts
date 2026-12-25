// Arena layouts and hazards. Units as in tuning.ts. Every layout is mirrored, so neither start is better.

export type ArenaId = 'yard' | 'containers' | 'depot' | 'foundry' | 'furnace' | 'refinery' | 'sawmill' | 'pit';

export interface Rect { x: number; z: number; hx: number; hz: number }
/** A patch of floor that warns, then hurts, on a fixed clock. */
export interface ZoneDef extends Rect { kind: 'press' | 'vent'; offset: number }
export interface BeltDef extends Rect { vx: number; vz: number }

/** A blade that runs back and forth between two ends of a slot in the floor. */
export interface TrackDef { x: number; z0: number; z1: number; offset: number }

export interface ArenaDef {
  id: ArenaId;
  name: string;
  /** What to watch for, shown before the fight. */
  hazard: string;
  /** Size against the full arena. */
  scale: number;
  spikedWalls: boolean;
  blocks: Rect[];
  barrels: { x: number; z: number }[];
  zones: ZoneDef[];
  belts: BeltDef[];
  /** Oil: no grip, and it burns. */
  slicks: Rect[];
  tracks: TrackDef[];
}

const plain = { scale: 1, spikedWalls: false, blocks: [], barrels: [], zones: [], belts: [], slicks: [], tracks: [] };

export const ARENAS: Record<ArenaId, ArenaDef> = {
  yard: { ...plain, id: 'yard', name: 'Scrapyard', hazard: 'Open floor, no hazards' },
  containers: {
    ...plain, id: 'containers', name: 'Container yard', hazard: 'Solid blocks for cover',
    blocks: [
      { x: 0, z: 0, hx: 0.75, hz: 1.8 },
      { x: -3.2, z: 6, hx: 1.4, hz: 0.7 }, { x: 3.2, z: 6, hx: 1.4, hz: 0.7 },
      { x: -3.2, z: -6, hx: 1.4, hz: 0.7 }, { x: 3.2, z: -6, hx: 1.4, hz: 0.7 },
    ],
  },
  depot: {
    ...plain, id: 'depot', name: 'Fuel depot', hazard: 'Barrels blow up when hit',
    barrels: [{ x: 0, z: 3.2 }, { x: 0, z: -3.2 }, { x: -4, z: 7 }, { x: 4, z: 7 }, { x: -4, z: -7 }, { x: 4, z: -7 }],
  },
  foundry: {
    ...plain, id: 'foundry', name: 'Foundry', hazard: 'Presses slam down. A belt drags you toward one',
    zones: [
      { kind: 'press', x: 0, z: 5.6, hx: 2, hz: 1.9, offset: 0 },
      { kind: 'press', x: 0, z: -5.6, hx: 2, hz: 1.9, offset: 2.5 },
    ],
    belts: [{ x: 0, z: 1.85, hx: 1.7, hz: 1.85, vx: 0, vz: 2.8 }, { x: 0, z: -1.85, hx: 1.7, hz: 1.85, vx: 0, vz: -2.8 }],
  },
  furnace: {
    ...plain, id: 'furnace', name: 'Furnace hall', hazard: 'Floor vents spit fire on a rhythm',
    zones: [
      { kind: 'vent', x: -3.2, z: 0, hx: 0.65, hz: 5, offset: 0 }, { kind: 'vent', x: 3.2, z: 0, hx: 0.65, hz: 5, offset: 0 },
      { kind: 'vent', x: 0, z: 7.4, hx: 3.6, hz: 0.65, offset: 2.4 }, { kind: 'vent', x: 0, z: -7.4, hx: 3.6, hz: 0.65, offset: 2.4 },
    ],
  },
  refinery: {
    ...plain, id: 'refinery', name: 'Refinery', hazard: 'Slippery oil, burns once lit',
    slicks: [{ x: 0, z: 0, hx: 2.4, hz: 2 }, { x: -5, z: 6.6, hx: 2.6, hz: 1.7 }, { x: 5, z: 6.6, hx: 2.6, hz: 1.7 }, { x: -5, z: -6.6, hx: 2.6, hz: 1.7 }, { x: 5, z: -6.6, hx: 2.6, hz: 1.7 }],
    barrels: [{ x: 0, z: 4.6 }, { x: 0, z: -4.6 }, { x: -9.5, z: 7.2 }, { x: 9.5, z: 7.2 }, { x: -9.5, z: -7.2 }, { x: 9.5, z: -7.2 }],
  },
  sawmill: {
    ...plain, id: 'sawmill', name: 'Sawmill', hazard: 'Saws run along floor slots',
    tracks: [{ x: -3.4, z0: -7.6, z1: 7.6, offset: 0 }, { x: 3.4, z0: -7.6, z1: 7.6, offset: 0.5 }],
  },
  pit: { ...plain, id: 'pit', name: 'Spiked pit', hazard: 'Small ring. Its spiked walls hurt far more', scale: 0.7, spikedWalls: true },
};

export const ARENA_IDS = Object.keys(ARENAS) as ArenaId[];

export const PRESS = { period: 5, warn: 1.1, down: 0.45, damage: 24, stagger: 0.5 };
/** `down` is how long the fire burns, in ticks of `interval`. */
export const VENT = { period: 4.8, warn: 0.9, down: 1.3, damage: 4, interval: 0.25 };
/** Hit hard enough, a barrel hisses for `fuse` seconds before it goes. */
export const BARREL = { radius: 0.45, lightSpeed: 3, fuse: 0.55, blast: 3.1, damage: 20, push: 9, stagger: 0.35 };
/** Oil: `accel`, `brake` and `slide` scale the usual grip. Lit, it waits `catch` seconds, burns, then seeps back. */
export const OIL = { accel: 0.45, brake: 0.25, slide: 0.16, catch: 0.6, burn: 3.2, rest: 5, damage: 4, interval: 0.25 };
/** `period` is there and back. */
export const TRACK = { period: 6.4, radius: 0.72, damage: 10, push: 7, stagger: 0.22, cooldown: 0.55 };
/** Spiked walls start hurting sooner and hurt more. */
export const SPIKED_WALL = { minSpeed: 4.5, perSpeed: 2.6, max: 26 };

export type ZonePhase = 'idle' | 'warn' | 'live';

/** Where a zone is in its cycle, with 0..1 progress through that phase. The same answer drives damage, drawing and drivers. */
export function zoneState(z: ZoneDef, time: number): { phase: ZonePhase; t: number } {
  const c = z.kind === 'press' ? PRESS : VENT;
  const rest = c.period - c.warn - c.down;
  const at = (time + z.offset) % c.period;
  if (at < rest) return { phase: 'idle', t: at / rest };
  if (at < rest + c.warn) return { phase: 'warn', t: (at - rest) / c.warn };
  return { phase: 'live', t: (at - rest - c.warn) / c.down };
}

export const inRect = (r: Rect, x: number, z: number, margin = 0): boolean =>
  Math.abs(x - r.x) <= r.hx + margin && Math.abs(z - r.z) <= r.hz + margin;

/** Centre of a floor saw at a given moment. It eases round at both ends. */
export function sawAt(t: TrackDef, time: number): { x: number; z: number; vz: number } {
  const a = (time / TRACK.period + t.offset) * Math.PI * 2;
  const half = (t.z1 - t.z0) / 2;
  return { x: t.x, z: (t.z0 + t.z1) / 2 - Math.cos(a) * half, vz: Math.sin(a) * half * (Math.PI * 2) / TRACK.period };
}

/** Distance from a point to a rectangle, zero inside it. */
export const rectGap = (r: Rect, x: number, z: number): number =>
  Math.hypot(Math.max(0, Math.abs(x - r.x) - r.hx), Math.max(0, Math.abs(z - r.z) - r.hz));
