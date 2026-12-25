import {
  PARTS, PART_RULES, actionsOf, powerLimit, powerUsed, resale, type Fitting, type Mount, type PartId,
} from '../config/parts';
import { RIGS, type PlayerRigId } from '../config/tuning';

export interface Loadout {
  hp: number;
  fittings: Fitting[];
  /** Parts in storage. */
  spares: PartId[];
  /** Parts knocked off in a fight, with the place they came from. Useless until mended, and in nobody's way. */
  broken: Fitting[];
  scrap: number;
}

export type Plan =
  | { ok: true; loadout: Loadout; /** Part that made room and went to storage. */ displaced: PartId | null }
  | { ok: false; reason: string; /** Taking this off would make it fit. */ remove: Mount | null };

const no = (reason: string, remove: Mount | null = null): Plan => ({ ok: false, reason, remove });
const lower = (part: PartId): string => PARTS[part].name.toLowerCase();
const FULL = 'Storage is full. Sell a spare first.';

/** Does this set of parts respect the power budget and the two action buttons? */
function budget(rig: PlayerRigId, next: Fitting[], added: Fitting): Plan | null {
  const others = next.filter((f) => f !== added);
  const def = PARTS[added.part];

  const limit = powerLimit(next);
  const over = powerUsed(next) - limit;
  if (over > 0) {
    // The least costly part that frees enough.
    const drop = others.filter((f) => PARTS[f.part].power >= over).sort((a, b) => PARTS[a.part].power - PARTS[b.part].power)[0];
    const free = limit - powerUsed(others);
    if (!def.power) return no(`Leaves only ${limit} power for parts that need ${powerUsed(next)}. ${drop ? `Take off the ${lower(drop.part)} first.` : 'Take off two parts first.'}`, drop?.mount ?? null);
    return no(`Needs ${def.power} power, only ${free} free. ${drop ? `Take off the ${lower(drop.part)} first.` : 'Take off two parts first.'}`,
      drop?.mount ?? null);
  }
  if (actionsOf(RIGS[rig], next).length > PART_RULES.maxActions) {
    const drop = others.find((f) => PARTS[f.part].action)!;
    return no(`Both action buttons are taken. Take off the ${lower(drop.part)} first.`, drop.mount);
  }
  return null;
}

/** Fit a part that is not on the rig yet. Whatever was there goes to storage. */
export function place(rig: PlayerRigId, from: Loadout, part: PartId, mount: Mount): Plan {
  if (!PARTS[part].mounts.includes(mount)) return no(`Does not fit on the ${mount}.`);
  const added: Fitting = { part, mount };
  const old = from.fittings.find((f) => f.mount === mount) ?? null;
  // Replace in place, so a swap keeps its action button.
  const fittings = old ? from.fittings.map((f) => (f === old ? added : f)) : [...from.fittings, added];
  const refused = budget(rig, fittings, added);
  if (refused) return refused;
  const spares = old ? [...from.spares, old.part] : from.spares;
  if (spares.length > PART_RULES.maxSpares) return no(FULL);
  return { ok: true, loadout: { ...from, fittings, spares }, displaced: old?.part ?? null };
}

export function fitSpare(rig: PlayerRigId, from: Loadout, index: number, mount: Mount): Plan {
  const part = from.spares[index];
  if (!part) return no('That spare is gone.');
  return place(rig, { ...from, spares: from.spares.filter((_, i) => i !== index) }, part, mount);
}

/** Move a fitted part to another mount, trading places when both parts allow it. */
export function move(rig: PlayerRigId, from: Loadout, at: Mount, to: Mount): Plan {
  const moving = from.fittings.find((f) => f.mount === at);
  if (!moving || at === to) return no('Nothing to move.');
  if (!PARTS[moving.part].mounts.includes(to)) return no(`Does not fit on the ${to}.`);
  const other = from.fittings.find((f) => f.mount === to);
  if (other && PARTS[other.part].mounts.includes(at)) {
    const fittings = from.fittings.map((f) => (f === moving ? { ...f, mount: to } : f === other ? { ...f, mount: at } : f));
    return { ok: true, loadout: { ...from, fittings }, displaced: null };
  }
  return place(rig, { ...from, fittings: from.fittings.filter((f) => f !== moving) }, moving.part, to);
}

export function store(from: Loadout, part: PartId): Plan {
  if (from.spares.length >= PART_RULES.maxSpares) return no(FULL);
  return { ok: true, loadout: { ...from, spares: [...from.spares, part] }, displaced: null };
}

/** Put a broken part back in order: where it was if that still works, else into storage. */
export function mend(rig: PlayerRigId, from: Loadout, index: number): Plan {
  const f = from.broken[index];
  if (!f) return no('Nothing is broken.');
  const rest = { ...from, broken: from.broken.filter((_, i) => i !== index) };
  const taken = from.fittings.some((x) => x.mount === f.mount);
  const back = taken ? null : place(rig, rest, f.part, f.mount);
  return back?.ok ? back : store(rest, f.part);
}

/** The rig without one part, unless the rest lives off its power. */
export function without(from: Loadout, mount: Mount): Plan {
  if (!from.fittings.some((x) => x.mount === mount)) return no('Nothing fitted there.');
  const fittings = from.fittings.filter((x) => x.mount !== mount);
  const [need, limit] = [powerUsed(fittings), powerLimit(fittings)];
  if (need > limit) return no(`Your other parts need ${need} power, and without this there is only ${limit}.`);
  return { ok: true, loadout: { ...from, fittings }, displaced: null };
}

export function takeOff(from: Loadout, mount: Mount): Plan {
  const rest = without(from, mount);
  return rest.ok ? store(rest.loadout, from.fittings.find((x) => x.mount === mount)!.part) : rest;
}

export function sellSpare(from: Loadout, index: number): Plan {
  const part = from.spares[index];
  if (!part) return no('That spare is gone.');
  return {
    ok: true, displaced: null,
    loadout: { ...from, spares: from.spares.filter((_, i) => i !== index), scrap: from.scrap + resale(part) },
  };
}

export function sellFitted(from: Loadout, mount: Mount): Plan {
  const rest = without(from, mount);
  if (!rest.ok) return rest;
  const { part } = from.fittings.find((x) => x.mount === mount)!;
  return { ...rest, loadout: { ...rest.loadout, scrap: from.scrap + resale(part) } };
}
