import { PARTS, isOutside, type Fitting, type PartId } from '../config/parts';
import type { DuelResult, WeaponId } from '../sim/duel';

/** Damage done with each part over a run. */
export type Usage = Partial<Record<PartId, number>>;

const OWNER: Partial<Record<WeaponId, PartId>> = {
  blade: 'swing', spikes: 'spikes', saw: 'saw', cannon: 'cannon', piston: 'piston', mine: 'mines', arc: 'coil', flame: 'flamer', flail: 'flail',
};

/** Which parts did the work in one fight. */
export function usageOf(taken: DuelResult['taken'][1]): Usage {
  const out: Usage = {};
  for (const [weapon, tally] of Object.entries(taken) as [WeaponId, { damage: number }][]) {
    const part = OWNER[weapon];
    if (part) out[part] = Math.round(tally.damage);
  }
  return out;
}

export const addUsage = (a: Usage, b: Usage): Usage => {
  const out = { ...a };
  for (const [part, n] of Object.entries(b) as [PartId, number][]) out[part] = (out[part] ?? 0) + n;
  return out;
};

/** What the last boss wears: your most used parts first, then whatever else is on you now. Two buttons at most, like you. */
export function championKit(used: Usage, fittings: readonly Fitting[]): Fitting[] {
  const now = fittings.filter(isOutside);
  const wanted = (Object.entries(used) as [PartId, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([part]) => part);
  // A repairing boss would only take longer, and plates are no fun to copy.
  const all = [...new Set([...wanted, ...now.map((f) => f.part)])].filter((p) => p !== 'repair' && p !== 'plate');
  const kit: Fitting[] = [];
  let buttons = 0;
  for (const part of all) {
    if (kit.length >= 4) break;
    const active = !!PARTS[part].action;
    if (active && buttons >= 2) continue;
    const free = PARTS[part].mounts.filter((m) => !kit.some((f) => f.mount === m));
    const mount = free.find((m) => now.some((f) => f.part === part && f.mount === m)) ?? free[0];
    if (!mount) continue;
    kit.push({ part, mount });
    if (active) buttons++;
  }
  return kit.length ? kit : [{ part: 'spikes', mount: 'front' }];
}
