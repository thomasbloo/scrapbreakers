import { describe, expect, it } from 'vitest';
import { PARTS, PART_IDS, PART_RULES, STOCK, actionsOf, powerUsed, type PartId } from '../src/config/parts';
import { PLAYER_RIGS, RIGS } from '../src/config/tuning';
import { fitSpare, move, place, sellFitted, sellSpare, store, takeOff, type Loadout, type Plan } from '../src/run/garage';
import { makeRng } from '../src/sim/math';

const good = (p: Plan): Loadout => {
  if (!p.ok) throw new Error(p.reason);
  return p.loadout;
};
const count = (l: Loadout): Record<string, number> => {
  const n: Record<string, number> = {};
  for (const p of [...l.spares, ...l.fittings.map((f) => f.part)]) n[p] = (n[p] ?? 0) + 1;
  return n;
};

describe('garage', () => {
  const kit = (fittings: Loadout['fittings'], spares: PartId[] = []): Loadout => ({ hp: 50, fittings, spares, broken: [], scrap: 0 });

  it('refuses a build over 8 power and names a part whose removal is enough', () => {
    const full = kit([{ part: 'cannon', mount: 'roof' }, { part: 'saw', mount: 'left' }, { part: 'afterburner', mount: 'rear' }], ['saw']);
    const plan = fitSpare('gunner', full, 0, 'right');
    expect(plan).toMatchObject({ ok: false, remove: 'left' });
    if (plan.ok) return;
    expect(plan.reason).toBe('Needs 2 power, only 1 free. Take off the rotary saw first.');
    const lighter = good(takeOff(full, plan.remove!));
    expect(fitSpare('gunner', lighter, 0, 'right').ok).toBe(true);
  });

  it('allows two manual weapons, and one beside the Juggernaut brake', () => {
    const two = kit([{ part: 'swing', mount: 'front' }, { part: 'swing', mount: 'left' }]);
    expect(place('gladiator', two, 'swing', 'right')).toMatchObject({ ok: false, remove: 'front', reason: expect.stringContaining('Both action buttons') });
    // Replacing one of them keeps the count, so it is fine.
    expect(place('gladiator', two, 'piston', 'front')).toMatchObject({ ok: true, displaced: 'swing' });
    const jug = good(place('juggernaut', kit(STOCK.juggernaut), 'cannon', 'roof'));
    expect(place('juggernaut', jug, 'swing', 'left').ok).toBe(false);
  });

  it('holds three spares and never loses a part to make room', () => {
    const packed = kit(STOCK.gladiator, ['saw', 'plate', 'coil']);
    expect(store(packed, 'mines').ok).toBe(false);
    expect(takeOff(packed, 'front').ok).toBe(false);
    expect(place('gladiator', packed, 'spikes', 'front').ok).toBe(false);
    // Swapping a spare in frees its own space.
    expect(good(fitSpare('gladiator', packed, 1, 'front')).spares).toEqual(['saw', 'coil', 'swing']);
  });

  it('sells for 40% of the base price, rounded down', () => {
    const l = kit(STOCK.gladiator, ['plate', 'coil']);
    expect(good(sellSpare(l, 0))).toMatchObject({ scrap: 10, spares: ['coil'] });
    expect(good(sellSpare(l, 1)).scrap).toBe(26);
    expect(good(sellFitted(l, 'front'))).toMatchObject({ scrap: 18, fittings: [] });
  });

  it('moves parts between sides, trading places when both fit', () => {
    const l = kit([{ part: 'saw', mount: 'left' }, { part: 'plate', mount: 'right' }]);
    expect(good(move('gladiator', l, 'left', 'right')).fittings).toEqual([{ part: 'saw', mount: 'right' }, { part: 'plate', mount: 'left' }]);
    expect(move('gladiator', l, 'left', 'front').ok).toBe(false);
    const front = kit([{ part: 'plate', mount: 'left' }, { part: 'spikes', mount: 'front' }]);
    expect(good(move('gladiator', front, 'left', 'front'))).toMatchObject({ fittings: [{ part: 'plate', mount: 'front' }], spares: ['spikes'] });
  });

  it('rejects mounts a part does not fit', () => {
    for (const id of PART_IDS) {
      for (const m of ['front', 'left', 'right', 'roof', 'rear'] as const) {
        expect(place('gladiator', kit([]), id, m).ok).toBe(PARTS[id].mounts.includes(m));
      }
    }
  });

  it('two thousand random changes never break the budget, lose a part or share a mount', () => {
    const rng = makeRng(9);
    const int = (n: number) => Math.floor(rng() * n);
    for (const rig of PLAYER_RIGS) {
      let l = kit(STOCK[rig], ['saw', 'magnet']);
      for (let i = 0; i < 700; i++) {
        const mounts = ['front', 'left', 'right', 'roof', 'rear'] as const;
        const before = count(l);
        const op = int(5);
        const plan = op === 0 ? fitSpare(rig, l, int(3), mounts[int(5)]!) : op === 1 ? move(rig, l, mounts[int(5)]!, mounts[int(5)]!)
          : op === 2 ? takeOff(l, mounts[int(5)]!) : op === 3 ? place(rig, l, PART_IDS[int(10)]!, mounts[int(5)]!) : sellSpare(l, int(3));
        if (!plan.ok) continue;
        const parts = (n: Record<string, number>) => Object.values(n).reduce((a, b) => a + b, 0);
        expect(parts(count(plan.loadout)) - parts(before)).toBe(op === 3 ? 1 : op === 4 ? -1 : 0);
        l = plan.loadout;
        expect(powerUsed(l.fittings)).toBeLessThanOrEqual(PART_RULES.powerCapacity);
        expect(actionsOf(RIGS[rig], l.fittings).length).toBeLessThanOrEqual(PART_RULES.maxActions);
        expect(l.spares.length).toBeLessThanOrEqual(PART_RULES.maxSpares);
        expect(new Set(l.fittings.map((f) => f.mount)).size).toBe(l.fittings.length);
      }
    }
  });
});
