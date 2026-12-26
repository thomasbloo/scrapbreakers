import { ENEMY_LOADOUTS, PARTS, isOutside, type Fitting, type Mount, type PartId } from '../config/parts';
import { RUN } from '../config/run';
import { MIND, type Temper } from '../config/tempers';
import { FIRST_BOSSES, isBoss, type EnemyId } from '../config/tuning';
import type { WeaponId } from '../sim/duel';

/** Whoever ended your last run, with what it took off your wreck. */
export interface Rival {
  id: EnemyId;
  parts: Fitting[];
  /** Which of those mounts carry something of yours. */
  stolen: Mount[];
  /** Runs of yours it has ended in a row. */
  wins: number;
  /** You beat it once, mostly with this. It comes back one last time, without your parts. */
  scar?: WeaponId;
  /** Which way it thinks you dodge, from -1 to 1. */
  habit?: number;
}

const active = (part: PartId): boolean => !!PARTS[part].action;

/** Build the grudge from the wreck. Null if nothing of yours would fit on it. */
export function makeRival(id: EnemyId, gear: readonly Fitting[], last: Rival | null, habit = 0): Rival | null {
  // The later bosses are far down the road. A grudge against one would never be settled.
  if (id === 'welder' || id === 'courier' || (isBoss(id) && !FIRST_BOSSES.includes(id))) return null;
  const boss = isBoss(id);
  // A boss keeps all it needs. Anyone else trades its second part for one of yours.
  let parts = boss ? [...ENEMY_LOADOUTS[id][0]!] : ENEMY_LOADOUTS[id][0]!.slice(0, 1);
  const stolen: Mount[] = [];
  const wanted = gear.filter(isOutside).sort((a, b) => Number(active(b.part)) - Number(active(a.part)) || PARTS[b.part].price - PARTS[a.part].price);
  for (const { part } of wanted) {
    if (stolen.length >= (boss ? 1 : RUN.rivalParts)) break;
    if (parts.some((f) => stolen.includes(f.mount) && (f.part === part || (active(f.part) && active(part))))) continue;
    const same = parts.find((f) => f.part === part);
    const mount = same?.mount ?? PARTS[part].mounts.find((m) => !parts.some((f) => f.mount === m));
    if (!mount) continue;
    if (!same) parts = [...parts, { part, mount }];
    stolen.push(mount);
  }
  return stolen.length ? { id, parts, stolen, wins: last?.id === id ? last.wins + 1 : 1, habit: habit * MIND.remembers } : null;
}

/** Beaten, stripped of what it stole, and wiser. */
export const makeRematch = (r: Rival, how: WeaponId, habit = 0): Rival =>
  ({ id: r.id, parts: [...ENEMY_LOADOUTS[r.id][0]!], stolen: [], wins: 0, scar: how, habit: habit * MIND.remembers });

const RANGED: WeaponId[] = ['cannon', 'mine', 'arc'];
const PLACE: WeaponId[] = ['wall', 'press', 'fire', 'barrel', 'oil', 'track', 'load', 'zone', 'rebound'];

/** The lesson it drew: rush a gunner, cover up against anything close, and stop rushing after a wall did it. */
export const lesson = (how: WeaponId): Temper => (RANGED.includes(how) ? 'hasty' : PLACE.includes(how) ? 'patient' : 'wary');

const LEARNED: Record<Temper, string> = {
  hasty: 'It will not give you time to aim again.', wary: 'Now it backs off and covers itself.', patient: 'It has stopped rushing in.', showoff: '',
};
const HOW: Partial<Record<WeaponId, string>> = {
  blade: 'your blade', spikes: 'your spikes', saw: 'your saw', cannon: 'your cannon', piston: 'your piston', mine: 'your mines', arc: 'your arc coil', flame: 'your flame jet', flail: 'your flail',
  body: 'plain ramming', wall: 'the wall', press: 'a press', fire: 'a fire vent', barrel: 'a barrel', oil: 'burning oil', track: 'a floor saw', load: 'a swinging container',
};
export const rematchNote = (r: Rival): string => `It remembers ${HOW[r.scar!] ?? 'losing'}. ${LEARNED[lesson(r.scar!)]}${Math.abs(r.habit ?? 0) >= MIND.sure ? ' It knows your dodge, too.' : ''}`;

/** Where on the road it waits: in the boss's place, or on the hard way at the first fork with elites. */
export const rivalFight = (r: Rival): number => (isBoss(r.id) ? RUN.boss : r.scar ? RUN.rematchFight : RUN.rivalFight);

export const stolenParts = (f: { parts: Fitting[]; stolen?: Mount[] }): PartId[] =>
  f.parts.filter((p) => f.stolen?.includes(p.mount)).map((p) => p.part);
