import { describe, expect, it } from 'vitest';
import { PART_RULES, TRIAL, powerUsed, type PartId } from '../src/config/parts';
import { PLAYER_RIGS } from '../src/config/tuning';
import { Trial, type FightReport } from '../src/run/trial';

const report = (o: Partial<FightReport> = {}): FightReport => ({
  won: true, hp: 50, time: 20,
  parts: [{ part: 'spikes', intact: true }, { part: 'afterburner', intact: true }], ...o,
});
const kinds = (t: Trial) => t.offers.map((o) => (o.kind === 'part' ? o.part : o.kind));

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
    expect(t.choose({ kind: 'part', part: 'spikes', mount: 'front' })).toBe(false);
    expect(t.loadout).toMatchObject({ scrap: TRIAL.scrap, fittings: [] });
  });
});

describe('salvage choices', () => {
  it('offers only parts that survived, and always scrap', () => {
    const t = new Trial('gladiator');
    t.finishFight(report({ parts: [{ part: 'spikes', intact: false }, { part: 'afterburner', intact: true }] }));
    expect(kinds(t)).toEqual(['afterburner', 'scrap']);
    expect(t.broken).toEqual(['spikes']);
    expect(t.choose({ kind: 'part', part: 'spikes', mount: 'front' })).toBe(false);
    expect(t.choose({ kind: 'repair' })).toBe(false);
  });

  it('offers a repair when everything broke, or when nothing left can be fitted', () => {
    const t = new Trial('gladiator');
    t.finishFight(report({ hp: 20, parts: [{ part: 'spikes', intact: false }, { part: 'afterburner', intact: false }] }));
    expect(kinds(t)).toEqual(['repair', 'scrap']);
    const hp = t.loadout.hp;
    t.choose({ kind: 'repair' });
    expect(t.loadout.hp).toBeCloseTo(hp + 28);
    const j = new Trial('juggernaut');
    j.finishFight(report({ parts: [{ part: 'spikes', intact: true }, { part: 'afterburner', intact: false }] }));
    expect(j.offers[0]).toMatchObject({ kind: 'part', part: 'spikes', blocked: 'Your front mount is taken' });
    expect(kinds(j)).toContain('repair');
    expect(j.choose({ kind: 'part', part: 'spikes', mount: 'front' })).toBe(false);
  });

  it('previews without committing, and undo restores everything until the next fight', () => {
    const t = new Trial('gladiator');
    t.finishFight(report());
    const before = t.loadout;
    const choice = { kind: 'part', part: 'spikes', mount: 'front' } as const;
    expect(t.preview(choice)!.fittings).toEqual([{ part: 'spikes', mount: 'front' }]);
    expect(t.loadout).toBe(before);
    expect(t.advance()).toBe(false);
    t.choose(choice);
    expect(t.fitted.mass).toBe(12);
    expect(t.undo()).toBe(true);
    expect(t.loadout).toBe(before);
    expect(t.undo()).toBe(false);
    t.choose({ kind: 'scrap' });
    t.advance();
    expect(t.undo()).toBe(false);
    expect(t.loadout).toMatchObject({ scrap: 12, fittings: [] });
  });

  it('rejects mounts the part does not fit', () => {
    const t = new Trial('gladiator');
    t.finishFight(report({ parts: [{ part: 'saw', intact: true }] }));
    expect(t.choose({ kind: 'part', part: 'saw', mount: 'front' })).toBe(false);
    expect(t.choose({ kind: 'part', part: 'saw', mount: 'right' })).toBe(true);
  });

  it.each(PLAYER_RIGS)('%s: the suggestion is always valid and stays within power', (rig) => {
    const sets: PartId[][] = [['spikes', 'afterburner'], ['saw', 'plate']];
    for (let mask = 0; mask < 16; mask++) {
      const t = new Trial(rig);
      sets.forEach((ids, i) => {
        t.finishFight(report({ parts: ids.map((part, j) => ({ part, intact: !!(mask & (1 << (i * 2 + j))) })) }));
        expect(t.choose(t.recommend())).toBe(true);
        t.advance();
      });
      expect(powerUsed(rig, t.loadout.fittings)).toBeLessThanOrEqual(PART_RULES.powerCapacity);
      expect(new Set(t.loadout.fittings.map((f) => f.mount)).size).toBe(t.loadout.fittings.length);
    }
  });
});
