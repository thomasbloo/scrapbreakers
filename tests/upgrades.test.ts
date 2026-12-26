import { beforeAll, describe, expect, it } from 'vitest';
import { ENEMY_LOADOUTS, PART_RULES, ownDurability } from '../src/config/parts';
import { BLADE, CANNON, MINE, PLAYER_RIGS, SPIKES, type PlayerRigId } from '../src/config/tuning';
import { TUNE, TUNINGS, UNTUNED, improve, priceOf, soundTune, stepsFor, type PathId, type Tune } from '../src/config/upgrades';
import { Run } from '../src/run/run';
import { SaveFile, type Store } from '../src/run/save';
import type { DuelOptions } from '../src/sim/duel';
import { initPhysics } from '../src/sim/physics';
import { hits, place, run, setup, shove } from './helpers';

beforeAll(initPhysics);

const EAST = Math.PI / 2;
const WEST = -Math.PI / 2;
const best = (path: PathId): Tune => ({ level: 2, path, tough: false });
const sharp: Tune = { level: 1, path: null, tough: false };

const memory = (): Store => {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};

/** A run standing at its first service stop with money to spend. */
function shop(rig: PlayerRigId, scrap = 300): Run {
  const t = Run.start(rig, 4);
  for (let i = 0; i < 30 && t.phase !== 'shop'; i++) {
    if (t.phase === 'fight') t.finishFight({ won: true, hp: 60, time: 20, parts: [] });
    else if (t.phase === 'route') t.enter();
    else if (t.phase === 'mods') t.takeMod(t.state.modOffers[0]!);
    else {
      t.choose({ kind: 'scrap' });
      t.proceed();
    }
  }
  return new Run({ ...t.state, loadout: { ...t.loadout, scrap } });
}

describe('buying upgrades', () => {
  it('goes one step, then a choice, then nothing, and reinforcing is on its own', () => {
    for (const rig of PLAYER_RIGS) {
      const [a, b] = TUNINGS[rig].paths;
      const t = shop(rig);
      expect(stepsFor(rig, t.tune).map((s) => s.id)).toEqual(['first', 'tough']);
      expect(t.buyTune(a.id)).toBe(false);
      expect(t.buyTune('first')).toBe(true);
      expect(stepsFor(rig, t.tune).map((s) => s.id)).toEqual([a.id, b.id, 'tough']);
      expect(t.buyTune('first')).toBe(false);
      expect(t.buyTune(b.id)).toBe(true);
      expect(t.buyTune(a.id)).toBe(false);
      expect(t.buyTune('tough')).toBe(true);
      expect(stepsFor(rig, t.tune)).toEqual([]);
      expect(t.tune).toEqual({ level: 2, path: b.id, tough: true });
      expect(t.loadout.scrap).toBe(300 - priceOf('first') - priceOf(b.id) - priceOf('tough'));
    }
  });

  it('needs the money, happens only at a stop, and can be undone', () => {
    expect(shop('gunner', 10).buyTune('first')).toBe(false);
    expect(Run.start('gunner', 1).buyTune('first')).toBe(false);
    const t = shop('gunner');
    t.buyTune('first');
    expect(t.undo()).toBe(true);
    expect(t.tune).toEqual(UNTUNED);
    expect(t.loadout.scrap).toBe(300);
  });

  it('survives a reload, an old save has none, and a made-up one is refused', () => {
    const file = new SaveFile(memory());
    const t = shop('magpie');
    t.buyTune('first');
    t.buyTune('shock');
    file.saveRun(t.state);
    expect(new Run(file.loadRun()!).tune).toEqual(best('shock'));
    const { tune: _, ...old } = t.state;
    file.saveRun(old);
    expect(new Run(file.loadRun()!).tune).toEqual(UNTUNED);
    file.saveRun({ ...t.state, tune: best('long') });
    expect(file.loadRun()).toBeNull();
    expect(soundTune({ level: 2, path: null, tough: false }, 'gunner')).toBe(false);
  });

  it('improve never skips the choice', () => {
    expect(improve(UNTUNED, 'first')).toEqual(sharp);
    expect(improve(sharp, 'pierce')).toEqual(best('pierce'));
  });
});

const duel = (rig: PlayerRigId, tune: Tune, at: [number, number, number], more: DuelOptions = {}) => {
  const { duel: d, puppet } = setup(rig, at, { tune, enemies: undefined, ...more });
  place(d, 0, 0, 0, EAST);
  return { d, puppet };
};

describe('blade', () => {
  it('sharpened, cuts a fifth harder, once a swing', () => {
    const cut = (tune: Tune) => hits(run(duel('gladiator', tune, [2.6, 0, 0]).d, 0.8, { attack: true }), { weapon: 'blade' }).map((h) => h.damage);
    expect(cut(UNTUNED)).toEqual([BLADE.damage]);
    expect(cut(sharp)).toEqual([BLADE.damage * TUNE.sharper]);
  });

  it('long blade reaches what the normal one misses', () => {
    const at: [number, number, number] = [4.6, 0, 0];
    const cut = (tune: Tune) => hits(run(duel('gladiator', tune, at).d, 0.8, (i) => ({ attack: i === 0 })), { weapon: 'blade' }).length;
    expect(cut(sharp)).toBe(0);
    expect(cut(best('long'))).toBe(1);
  });

  it('double swing cuts at most twice, the second time weaker, on the same cooldown', () => {
    const { d } = duel('gladiator', best('double'), [2.4, 0, 0], { wear: false });
    const h = hits(run(d, 1.2, () => {
      place(d, 1, 2.4, 0, 0);
      return { attack: true };
    }), { weapon: 'blade' });
    expect(h).toHaveLength(2);
    expect(h[1]!.damage).toBeCloseTo(h[0]!.damage * TUNE.backhand);
  });
});

describe('spikes', () => {
  const ram = (tune: Tune, heading: number) => {
    const { d } = duel('juggernaut', tune, [4, 0, heading]);
    shove(d, 0, 8, 0);
    const e = run(d, 0.6, { move: { x: 1, z: 0 } });
    return { d, spikes: hits(e, { weapon: 'spikes', source: 0 })[0]?.damage ?? 0, wall: hits(e, { weapon: 'wall', target: 1 })[0]?.damage ?? 0, away: d.robots[1]!.pos.x };
  };

  it('sharpened, bite harder from the side', () => {
    expect(ram(sharp, 0).spikes).toBeGreaterThan(ram(UNTUNED, 0).spikes);
    expect(ram(sharp, 0).spikes).toBeLessThanOrEqual(Math.round(SPIKES.max * 1.7 * TUNE.sharper) + 1);
  });

  it('battering ram throws them further', () => {
    expect(ram(best('batter'), 0).away).toBeGreaterThan(ram(sharp, 0).away + 0.8);
  });

  it('drill tips get through a nose', () => {
    expect(ram(best('drill'), WEST).spikes).toBeGreaterThan(ram(sharp, WEST).spikes + 4);
  });
});

describe('cannon', () => {
  const fire = (tune: Tune, at: [number, number, number], more: DuelOptions = {}) => {
    const { d } = duel('gunner', tune, at, more);
    return hits(run(d, 1, (i) => ({ attack: i === 0 })), { weapon: 'cannon', source: 0 });
  };

  it('scattershot hurts more up close than a normal shot, and nothing past its range', () => {
    const near = fire(best('scatter'), [2.6, 0, 0]);
    expect(near.length).toBeGreaterThanOrEqual(4);
    expect(near.reduce((s, h) => s + h.damage, 0)).toBeGreaterThan(CANNON.tapDamage * 1.7);
    expect(fire(best('scatter'), [11, 0, 0])).toHaveLength(0);
    expect(fire(best('scatter'), [6.5, 0, 0]).length).toBeLessThan(near.length);
  });

  it('a piercing bolt goes through a shield and hits each robot once', () => {
    const enemies = [{ id: 'bulwark' as const, hp: 200, parts: ENEMY_LOADOUTS.bulwark[0]! }, { id: 'rammer' as const, hp: 200, parts: [] }];
    const { d } = duel('gunner', best('pierce'), [4, 0, WEST], { enemies });
    place(d, 2, 8, 0, 0);
    const h = hits(run(d, 1, (i) => ({ attack: i === 0 })), { weapon: 'cannon', source: 0 });
    expect(h.map((x) => x.target)).toEqual([1, 2]);
    expect(h.every((x) => !x.blocked)).toBe(true);
    const { d: plain } = duel('gunner', sharp, [4, 0, WEST], { enemies });
    place(plain, 2, 8, 0, 0);
    expect(hits(run(plain, 1, (i) => ({ attack: i === 0 })), { weapon: 'cannon', source: 0 }).map((x) => x.target)).toEqual([1]);
  });
});

describe('mines', () => {
  it('a cluster rack leaves two side by side and never more than six', () => {
    const { d } = duel('magpie', best('cluster'), [0, 9, 0]);
    run(d, 0.4, (i) => ({ boost: i === 0 }));
    expect(d.mines).toHaveLength(2);
    expect(Math.hypot(d.mines[0]!.pos.x - d.mines[1]!.pos.x, d.mines[0]!.pos.z - d.mines[1]!.pos.z)).toBeCloseTo(TUNE.clusterGap, 1);
    let most = 0;
    run(d, 14, () => {
      most = Math.max(most, d.mines.length);
      return { boost: true, move: { x: Math.sin(d.time), z: Math.cos(d.time) } };
    });
    expect(most).toBe(TUNE.clusterMax);
  });

  it('a shock mine leaves them standing for a second', () => {
    const { d } = duel('magpie', best('shock'), [0, 9, 0]);
    run(d, 0.4, (i) => ({ boost: i === 0 }));
    run(d, MINE.arm + 0.4);
    const m = d.mines[0]!.pos;
    place(d, 1, m.x, m.z, 0);
    expect(hits(run(d, 0.05), { weapon: 'mine' })).toHaveLength(1);
    expect(d.robots[1]!.stun).toBeGreaterThan(0.8);
  });
});

it('a reinforced weapon takes more to break, and nothing else on the rig does', () => {
  const { d } = duel('gladiator', { ...UNTUNED, tough: true }, [7, 0, 0], {
    enemies: [{ id: 'rammer', hp: 200, parts: [] }], wear: true, playerFittings: [{ part: 'swing', mount: 'front' }, { part: 'saw', mount: 'left' }] });
  expect(d.player.find('swing')!.full).toBeCloseTo(ownDurability('swing') * TUNE.tougher);
  expect(d.player.find('saw')!.full).toBe(ownDurability('saw'));
  expect(ownDurability('swing')).toBeLessThan(PART_RULES.durability);
});
