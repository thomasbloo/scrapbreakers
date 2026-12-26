// Your rig's own weapon can be improved at a service stop. It stays improved for the run, even broken or in storage.
import type { PartId } from './parts';
import type { PlayerRigId } from './tuning';

/** The last step is a choice between two ways to fight. */
export type PathId = 'long' | 'double' | 'batter' | 'drill' | 'scatter' | 'pierce' | 'cluster' | 'shock';

export interface PathDef { id: PathId; name: string; effect: string }

/** Which weapon it is, what the first step is called, and the two ways to finish. */
export interface Tuning { part: PartId; first: { name: string; effect: string }; paths: [PathDef, PathDef] }

export interface Tune { level: 0 | 1 | 2; path: PathId | null; tough: boolean }
export const UNTUNED: Tune = { level: 0, path: null, tough: false };

export type StepId = 'first' | 'tough' | PathId;

export const TUNE = {
  price: { first: 30, path: 50, tough: 25 },
  /** Extra damage from the first step on. */
  sharper: 1.2,
  /** How much more it takes to break it. */
  tougher: 1.8,
  longReach: 4.1,
  /** The way back of a double swing, as a share of a full cut. */
  backhand: 0.6,
  /** Battering ram: how much further they fly, and what that wall then costs them. */
  batterShove: 2.4, batterStagger: 0.5, batterWall: 1.6,
  /** Drill tips: the share of the spike bonus that gets through a nose. */
  drillFront: 1.1,
  pellets: 5, pelletDamage: 0.42, pelletRange: 8, spreadDeg: 26,
  /** Piercing bolts are slower to fire. */
  pierceDamage: 1.45, pierceInterval: 1.25,
  /** Mines per boost, the most there can be, and how far apart they land. */
  cluster: 2, clusterMax: 6, clusterGap: 1.5, clusterDamage: 0.75,
  shockStall: 1,
};

export const TUNINGS: Record<PlayerRigId, Tuning> = {
  gladiator: {
    part: 'swing', first: { name: 'Sharpen', effect: 'Every cut does a fifth more damage.' },
    paths: [
      { id: 'long', name: 'Long blade', effect: 'Reaches almost a metre further. Cut and stay out of their reach.' },
      { id: 'double', name: 'Double swing', effect: 'The blade swings back for a second, weaker cut. Stay close for both.' },
    ],
  },
  juggernaut: {
    part: 'spikes', first: { name: 'Sharpen', effect: 'Your spikes do a fifth more damage.' },
    paths: [
      { id: 'batter', name: 'Battering ram', effect: 'Throws them twice as far, and walls hurt them more. Aim them at one.' },
      { id: 'drill', name: 'Drill tips', effect: 'Bites through noses too, so you can meet a charge head-on.' },
    ],
  },
  gunner: {
    part: 'cannon', first: { name: 'Bore out', effect: 'Every shot does a fifth more damage.' },
    paths: [
      { id: 'scatter', name: 'Scattershot', effect: 'Five pellets in a fan, short range. Drive right up to them.' },
      { id: 'pierce', name: 'Piercing bolt', effect: 'Goes through shields, plates and robots. Line two of them up.' },
    ],
  },
  magpie: {
    part: 'mines', first: { name: 'Pack tighter', effect: 'Your mines do a fifth more damage.' },
    paths: [
      { id: 'cluster', name: 'Cluster rack', effect: 'Each boost leaves two weaker mines, side by side. Up to six on the floor.' },
      { id: 'shock', name: 'Shock mines', effect: 'Whoever hits one stands still for a second. Turn round and use it.' },
    ],
  },
};

export const priceOf = (step: StepId): number => (step === 'first' ? TUNE.price.first : step === 'tough' ? TUNE.price.tough : TUNE.price.path);

/** What can be bought next. */
export function stepsFor(rig: PlayerRigId, t: Tune): { id: StepId; name: string; effect: string }[] {
  const { first, paths } = TUNINGS[rig];
  return [
    ...(t.level === 0 ? [{ id: 'first' as const, ...first }] : t.level === 1 ? paths : []),
    ...(t.tough ? [] : [{ id: 'tough' as const, name: 'Reinforce', effect: 'Takes almost twice as much to break off.' }]),
  ];
}

export const improve = (t: Tune, step: StepId): Tune =>
  (step === 'tough' ? { ...t, tough: true } : step === 'first' ? { ...t, level: 1 } : { ...t, level: 2, path: step });

export const soundTune = (t: Tune, rig: PlayerRigId): boolean =>
  [0, 1, 2].includes(t.level) && typeof t.tough === 'boolean' && (t.level === 2) === (t.path !== null) && (t.path === null || TUNINGS[rig].paths.some((p) => p.id === t.path));
