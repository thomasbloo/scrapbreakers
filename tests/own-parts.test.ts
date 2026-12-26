import { beforeAll, describe, expect, it } from 'vitest';
import { STOCK, isArmed, ownDurability, type Fitting } from '../src/config/parts';
import { RUN } from '../src/config/run';
import { PLAYER_RIGS } from '../src/config/tuning';
import { mend } from '../src/run/garage';
import { Run } from '../src/run/run';
import { SaveFile } from '../src/run/save';
import { initPhysics } from '../src/sim/physics';
import { hits, place, run, setup } from './helpers';

const EAST = Math.PI / 2;
const WEST = -Math.PI / 2;

beforeAll(initPhysics);

/** A Marksman standing off to the player's front, shooting it. */
function shotAt(playerFittings: Fitting[], heading = EAST, wear = true) {
  const s = setup('gladiator', [6, 0, 0], { wear, playerFittings, enemies: [{ id: 'marksman', hp: 500, parts: [{ part: 'cannon', mount: 'roof' }] }] });
  place(s.duel, 0, 0, 0, heading);
  s.duel.player.hp = 100;
  s.puppet.command = { aim: WEST, fire: true };
  return s;
}

describe('your own parts', () => {
  it('take the hit together with the hull, then come off once', () => {
    const { duel } = shotAt(STOCK.gladiator);
    const e = run(duel, 4);
    const taken = hits(e, { target: 0 });
    expect(taken[0]!.part).toMatchObject({ id: 'swing' });
    expect(taken[0]!.part!.damage).toBe(taken[0]!.damage);
    run(duel, 4);
    expect(duel.player.has('swing')).toBe(false);
  });

  it('do not break in the plain single fight', () => {
    const { duel } = shotAt(STOCK.gladiator, EAST, false);
    run(duel, 5);
    expect(duel.player.has('swing')).toBe(true);
    expect(duel.player.hp).toBeLessThan(100);
  });

  it('wear by side: turning away saves them, and a bare side shakes the roof instead', () => {
    const { duel } = shotAt([{ part: 'swing', mount: 'front' }, { part: 'coil', mount: 'roof' }], WEST);
    run(duel, 1.5);
    const [arm, coil] = duel.player.parts;
    expect(arm!.durability).toBe(arm!.full);
    expect(coil!.durability).toBeLessThan(coil!.full);
  });

  it('stop answering their button once gone, and the last weapon leaves something to ram with', () => {
    const { duel } = setup('gladiator', [2.6, 0, WEST], { wear: true });
    place(duel, 0, 0, 0, EAST);
    duel.breakPart(duel.player, duel.player.parts[0]!);
    const e = run(duel, 0.6, (i) => ({ attack: i === 0 }));
    expect(e.filter((x) => x.type === 'slash')).toHaveLength(0);
    expect(e.filter((x) => x.type === 'unarmed')).toHaveLength(1);
    expect(duel.player.rig.spikes).toBe(true);
  });

  it('every rig leaves the factory armed, and a plate lasts longest', () => {
    for (const rig of PLAYER_RIGS) expect(isArmed(STOCK[rig])).toBe(true);
    expect(isArmed([{ part: 'plate', mount: 'left' }, { part: 'magnet', mount: 'roof' }])).toBe(false);
    expect(ownDurability('plate')).toBeGreaterThan(ownDurability('saw'));
  });
});

describe('mending', () => {
  const lost: Fitting[] = [{ part: 'swing', mount: 'front' }];
  const won = (fight = 1) => {
    const t = Run.start('gladiator', 5);
    for (let i = 1; i <= fight; i++) {
      t.finishFight({ won: true, hp: 90, time: 20, parts: [{ part: 'spikes', intact: true }], lost: i === fight ? lost : [] });
      if (i < fight) {
        t.choose({ kind: 'scrap' });
        for (let k = 0; k < 4 && t.phase !== 'fight'; k++) if (!t.enter()) t.proceed();
      }
    }
    return t;
  };

  it('a broken part leaves the rig without vanishing, and can be the reward', () => {
    const t = won();
    expect(t.loadout).toMatchObject({ fittings: [], spares: [], broken: lost });
    expect(t.state.offers.map((o) => o.kind)).toEqual(['part', 'mend', 'scrap']);
    expect(t.recommend()).toEqual({ kind: 'mend' });
    expect(t.choose({ kind: 'mend' })).toBe(true);
    expect(t.loadout).toMatchObject({ fittings: lost, broken: [] });
    t.undo();
    expect(t.loadout.broken).toEqual(lost);
  });

  it('a service stop mends it for scrap', () => {
    const t = won(2);
    t.choose({ kind: 'scrap' });
    t.proceed();
    expect(t.phase).toBe('shop');
    const { scrap } = t.loadout;
    expect(t.mendPart()).toBe(true);
    expect(t.loadout).toMatchObject({ scrap: scrap - RUN.mendPrice, fittings: lost, broken: [] });
    expect(t.mendPart()).toBe(false);
  });

  it('goes to storage when its place is taken, and waits when storage is full', () => {
    const base = { hp: 50, scrap: 0, broken: lost, fittings: [{ part: 'spikes', mount: 'front' }] as Fitting[] };
    const kept = mend('gladiator', { ...base, spares: [] }, 0);
    expect(kept.ok && kept.loadout).toMatchObject({ spares: ['swing'], broken: [], fittings: base.fittings });
    expect(mend('gladiator', { ...base, spares: ['saw', 'saw', 'saw'] }, 0).ok).toBe(false);
  });

  it('loads a run saved before parts could break', () => {
    const data = new Map<string, string>();
    const file = new SaveFile({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) });
    const old = JSON.parse(JSON.stringify(Run.start('gunner', 3).state));
    delete old.loadout.broken;
    file.saveRun(old);
    expect(new Run(file.loadRun()!).loadout.broken).toEqual([]);
  });

});
