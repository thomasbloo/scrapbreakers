import { ENEMY_LOADOUTS, PARTS, isOutside, type Fitting, type Mount, type PartId } from '../config/parts';
import { RUN } from '../config/run';
import { BOSSES, type EnemyId } from '../config/tuning';

/** Whoever ended your last run, with what it took off your wreck. */
export interface Rival {
  id: EnemyId;
  parts: Fitting[];
  /** Which of those mounts carry something of yours. */
  stolen: Mount[];
  /** Runs of yours it has ended in a row. */
  wins: number;
}

const active = (part: PartId): boolean => !!PARTS[part].action;

/** Build the grudge from the wreck. Null if nothing of yours would fit on it. */
export function makeRival(id: EnemyId, gear: readonly Fitting[], last: Rival | null): Rival | null {
  if (id === 'welder' || id === 'courier') return null;
  const boss = BOSSES.includes(id);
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
  return stolen.length ? { id, parts, stolen, wins: last?.id === id ? last.wins + 1 : 1 } : null;
}

/** Where on the road it waits: in the boss's place, or on the hard way at the first fork with elites. */
export const rivalFight = (r: Rival): number => (BOSSES.includes(r.id) ? RUN.boss : RUN.rivalFight);

export const stolenParts = (f: { parts: Fitting[]; stolen?: Mount[] }): PartId[] =>
  f.parts.filter((p) => f.stolen?.includes(p.mount)).map((p) => p.part);
