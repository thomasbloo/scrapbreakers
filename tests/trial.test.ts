import { describe, expect, it } from 'vitest';
import { ENEMY_LOADOUTS, PARTS, PART_IDS, PART_RULES, STOCK, TRIAL, actionsOf, powerUsed, type PartId } from '../src/config/parts';
import { PLAYER_RIGS, RIGS } from '../src/config/tuning';
import { fitSpare, move, place, sellFitted, sellSpare, store, takeOff, type Loadout, type Plan } from '../src/run/garage';
import { Trial, type FightReport } from '../src/run/trial';
import { makeRng } from '../src/sim/math';

const report = (o: Partial<FightReport> = {}): FightReport => ({
  won: true, hp: 50, time: 20,
  parts: [{ part: 'spikes', intact: true }, { part: 'afterburner', intact: true }], ...o,
});
const kinds = (t: Trial) => t.offers.map((o) => (o.kind === 'part' ? o.part : o.kind));
const good = (p: Plan): Loadout => {
  if (!p.ok) throw new Error(p.reason);
  return p.loadout;
};
const count = (l: Loadout): Record<string, number> => {
  const n: Record<string, number> = {};
  for (const p of [...l.spares, ...l.fittings.map((f) => f.part)]) n[p] = (n[p] ?? 0) + 1;
  return n;
};

describe('three-fight trial', () => {
  it('runs Rammer, Sidewinder, heavier Rammer, and ends on the third win', () => {
    const t = new Trial('gladiator');
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      seen.push(t.enemy);
      t.finishFight(report());
      if (t.phase === 'salvage') {
        t.choose({ kind: 'scrap' });
        t.advance();
      }
    }
    expect(seen).toEqual(['rammer', 'sidewinder', 'mauler']);
    expect(t.phase).toBe('won');
    expect(t).toMatchObject({ victories: 3, totalTime: 60 });
    expect(t.loadout.scrap).toBe(24);
  });

  it('ends at once on a defeat', () => {
    const t = new Trial('gunner');
    t.finishFight(report({ won: false, hp: 0 }));
    expect(t.phase).toBe('lost');
    expect(t.choose({ kind: 'scrap' })).toBe(false);
    expect(t.edit(sellFitted(t.loadout, 'roof'))).toBe(false);
    expect(t.advance()).toBe(false);
  });

  it('keeps hull damage, heals 15% of maximum and never overfills', () => {
    const t = new Trial('gladiator');
    t.finishFight(report({ hp: 40 }));
    expect(t.loadout.hp).toBeCloseTo(40 + 110 * 0.15);
    const u = new Trial('gladiator');
    u.finishFight(report({ hp: 108 }));
    expect(u.loadout.hp).toBe(110);
  });

  it('pays one fight only once', () => {
    const t = new Trial('gladiator');
    expect(t.finishFight(report())).toBe(true);
    const hp = t.loadout.hp;
    expect(t.finishFight(report())).toBe(false);
    expect(t).toMatchObject({ victories: 1 });
    expect(t.loadout.hp).toBe(hp);
    expect(t.choose({ kind: 'scrap' })).toBe(true);
    expect(t.choose({ kind: 'scrap' })).toBe(false);
    expect(t.choose({ kind: 'part', part: 'afterburner', mount: 'rear' })).toBe(false);
    expect(t.loadout).toMatchObject({ scrap: TRIAL.scrap, fittings: STOCK.gladiator });
  });

  it('starts on stock gear with one spare the rig does not already have', () => {
    const seen = new Set<PartId>();
    for (const rig of PLAYER_RIGS) {
      for (let seed = 0; seed < 40; seed++) {
        const t = new Trial(rig, seed);
        expect(t.loadout.fittings).toEqual(STOCK[rig]);
        expect(t.loadout.spares).toHaveLength(1);
        expect(STOCK[rig].map((f) => f.part)).not.toContain(t.loadout.spares[0]);
        seen.add(t.loadout.spares[0]!);
        t.enemyParts.forEach((p, i) => expect(ENEMY_LOADOUTS[TRIAL.fights[i]!]).toContain(p));
        expect(new Trial(rig, seed).loadout).toEqual(t.loadout);
      }
    }
    expect([...seen].sort()).toEqual([...TRIAL.crate].sort());
  });
});

describe('salvage choices', () => {
  it('offers only parts that survived, and always scrap', () => {
    const t = new Trial('gladiator');
    t.finishFight(report({ parts: [{ part: 'spikes', intact: false }, { part: 'afterburner', intact: true }] }));
    expect(kinds(t)).toEqual(['afterburner', 'scrap']);
    expect(t.broken).toEqual(['spikes']);
    expect(t.choose({ kind: 'part', part: 'spikes', mount: 'store' })).toBe(false);
    expect(t.choose({ kind: 'repair' })).toBe(false);
  });

  it('offers a repair when everything broke', () => {
    const t = new Trial('gladiator');
    t.finishFight(report({ hp: 20, parts: [{ part: 'spikes', intact: false }, { part: 'afterburner', intact: false }] }));
    expect(kinds(t)).toEqual(['repair', 'scrap']);
    const hp = t.loadout.hp;
    t.choose({ kind: 'repair' });
    expect(t.loadout.hp).toBeCloseTo(hp + 28);
  });

  it('planning commits nothing, and undo restores everything until the next fight', () => {
    const t = new Trial('gladiator');
    t.finishFight(report());
    const before = t.loadout;
    const choice = { kind: 'part', part: 'afterburner', mount: 'rear' } as const;
    expect(good(t.plan(choice)).fittings).toHaveLength(2);
    expect(t.loadout).toBe(before);
    expect(t.advance()).toBe(false);
    t.choose(choice);
    expect(t.fitted.mass).toBe(11);
    expect(t.undo()).toBe(true);
    expect(t.loadout).toBe(before);
    expect(t.undo()).toBe(false);
    t.choose({ kind: 'scrap' });
    t.advance();
    expect(t.undo()).toBe(false);
  });

  it('undo steps back through garage changes one at a time, then the reward', () => {
    const t = new Trial('gladiator');
    t.finishFight(report());
    const start = t.loadout;
    t.choose({ kind: 'part', part: 'afterburner', mount: 'rear' });
    const chosen = t.loadout;
    expect(t.edit(takeOff(t.loadout, 'rear'))).toBe(true);
    expect(t.edit(sellSpare(t.loadout, 0))).toBe(true);
    expect(t.choice).not.toBeNull();
    t.undo();
    t.undo();
    expect(t.loadout).toBe(chosen);
    expect(t.choice).not.toBeNull();
    t.undo();
    expect(t.loadout).toBe(start);
    expect(t.choice).toBeNull();
    expect(t.advance()).toBe(false);
  });

  it('fitting over a part sends the old one to storage', () => {
    const t = new Trial('gladiator');
    t.finishFight(report());
    const [spare] = t.loadout.spares;
    t.choose({ kind: 'part', part: 'spikes', mount: 'front' });
    expect(t.loadout.fittings).toEqual([{ part: 'spikes', mount: 'front' }]);
    expect(t.loadout.spares).toEqual([spare, 'swing']);
  });

  it.each(PLAYER_RIGS)('%s: the suggestion is always valid, within budget, and never pushes gear off', (rig) => {
    const sets: PartId[][] = [['spikes', 'mines'], ['saw', 'plate']];
    for (let mask = 0; mask < 16; mask++) {
      const t = new Trial(rig, mask);
      sets.forEach((ids, i) => {
        t.finishFight(report({ parts: ids.map((part, j) => ({ part, intact: !!(mask & (1 << (i * 2 + j))) })) }));
        const plan = t.plan(t.recommend());
        expect(plan).toMatchObject({ ok: true, displaced: null });
        expect(t.choose(t.recommend())).toBe(true);
        t.advance();
      });
      expect(powerUsed(t.loadout.fittings)).toBeLessThanOrEqual(PART_RULES.powerCapacity);
    }
  });
});

describe('garage', () => {
  const kit = (fittings: Loadout['fittings'], spares: PartId[] = []): Loadout => ({ hp: 50, fittings, spares, scrap: 0 });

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
