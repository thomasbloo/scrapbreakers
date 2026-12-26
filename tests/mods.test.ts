import { beforeAll, describe, expect, it } from 'vitest';
import { MODS, MOD_RULES, type ModId } from '../src/config/mods';
import { STOCK, type Fitting } from '../src/config/parts';
import { BLADE, FLAIL, MAGNET, type EnemyId } from '../src/config/tuning';
import type { SimEvent } from '../src/sim/duel';
import { initPhysics } from '../src/sim/physics';
import { hits, place, run, setup, shove } from './helpers';

const EAST = Math.PI / 2;
const WEST = -Math.PI / 2;

beforeAll(initPhysics);

const spec = (id: EnemyId, hp = 400) => ({ id, hp, parts: [] as Fitting[] });
const shown = (e: SimEvent[], mod: ModId) => e.filter((x) => x.type === 'mod' && x.mod === mod).length;

describe('modifiers for the newer parts', () => {
  it('sticky fuel burns on after the jet stops, and jumps to one more robot', () => {
    const start = (mods: ModId[]) => {
      const { duel } = setup('gladiator', [3.2, 0, 0], { mods, playerFittings: [{ part: 'flamer', mount: 'front' }], enemies: [spec('rammer'), spec('rammer'), spec('rammer')] });
      place(duel, 0, 0, 0, EAST);
      place(duel, 2, 3.2, 8, 0);
      place(duel, 3, -10, -8, 0);
      run(duel, 0.4, { hold: true });
      return duel;
    };
    const plain = start([]);
    expect(hits(run(plain, 2), { weapon: 'flame' })).toHaveLength(0);
    const duel = start(['fuel']);
    // Two burning machines side by side, and a third touched only by the second.
    expect(duel.robots[1]!.ablaze).not.toBeNull();
    place(duel, 2, 3.2, 2.45, 0);
    shove(duel, 2, 0, -3);
    const e = run(duel, MOD_RULES.fuelTime + 0.6);
    expect(hits(e, { weapon: 'flame', target: 1 }).length).toBeGreaterThanOrEqual(5);
    expect(hits(e, { weapon: 'flame', target: 2 }).length).toBeGreaterThanOrEqual(5);
    expect(hits(e, { weapon: 'flame', target: 3 })).toHaveLength(0);
    expect(duel.robots.every((r) => !r.ablaze)).toBe(true);
  });

  it('a heavy swing pays for speed, never more than double', () => {
    const best = (mods: ModId[], speed: number) => {
      const { duel } = setup('gladiator', [2.2, 0, 0], { mods, playerFittings: [{ part: 'flail', mount: 'rear' }], enemies: [spec('mauler')] });
      place(duel, 0, 0, -4, 0);
      const e = run(duel, 0.9, (i) => {
        shove(duel, 0, 0, speed);
        return { attack: i === 0 };
      });
      return Math.max(...hits(e, { weapon: 'flail' }).map((h) => h.damage));
    };
    expect(best(['heavy'], 1)).toBe(FLAIL.damage);
    expect(best(['heavy'], 10)).toBeGreaterThan(FLAIL.damage * 1.3);
    expect(best(['heavy'], 25)).toBeLessThanOrEqual(FLAIL.damage * 2);
    expect(best([], 10)).toBe(FLAIL.damage);
  });

  it('the field weld puts the first lost part back once', () => {
    const { duel } = setup('gladiator', [10, 8, 0], { mods: ['weld'], wear: true, playerFittings: [...STOCK.gladiator, { part: 'repair', mount: 'roof' }] });
    const [arm] = duel.player.parts;
    duel.breakPart(duel.player, arm!);
    expect(duel.player.rig.spikes).toBe(true);
    expect(run(duel, MOD_RULES.weldAfter - 0.5).some((e) => e.type === 'partBack')).toBe(false);
    expect(run(duel, 1).filter((e) => e.type === 'partBack')).toHaveLength(1);
    expect(duel.player.has('swing')).toBe(true);
    expect(duel.player.rig.spikes).toBe(false);
    duel.breakPart(duel.player, arm!);
    expect(run(duel, MOD_RULES.weldAfter + 1).some((e) => e.type === 'partBack')).toBe(false);
  });

  it('reverse polarity throws what the magnet caught', () => {
    const away = (mods: ModId[]) => {
      const { duel } = setup('gladiator', [6, 0, 0], { mods, playerFittings: [{ part: 'magnet', mount: 'roof' }], enemies: [spec('rammer')] });
      place(duel, 0, 0, 0, EAST);
      const e = run(duel, MAGNET.duration + 0.25, (i) => ({ attack: i === 0 }));
      return { vx: duel.foe.vel.x, shown: shown(e, 'polarity') };
    };
    expect(away([])).toMatchObject({ shown: 0 });
    expect(away([]).vx).toBeLessThan(1);
    expect(away(['polarity']).vx).toBeGreaterThan(4);
    expect(away(['polarity']).shown).toBe(1);
  });

  it('a backstab halves the wait, and only from behind', () => {
    const wait = (heading: number) => {
      const { duel } = setup('gladiator', [2.8, 0, heading], { mods: ['backstab'], enemies: [spec('mauler')] });
      place(duel, 0, 0, 0, EAST);
      run(duel, BLADE.windup + BLADE.sweep + 0.05, (i) => ({ attack: i === 0 }));
      return duel.player.slashCooldown;
    };
    expect(wait(EAST)).toBeLessThan(wait(WEST) - 0.3);
  });

  it('explains itself in one short line', () => {
    for (const m of Object.values(MODS)) expect(m.effect.length).toBeLessThan(110);
  });
});
