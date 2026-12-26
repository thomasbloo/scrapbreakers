import { beforeAll, describe, expect, it } from 'vitest';
import { STOCK, type Fitting, type Mount } from '../src/config/parts';
import { RUN } from '../src/config/run';
import { BOSSES, PLAYER_RIGS, RIGS, THIEF, type EnemyId } from '../src/config/tuning';
import { encounterName, encountersFor, specsFor } from '../src/run/encounters';
import { lesson, makeRival, rematchNote, rivalFight } from '../src/run/rival';
import { Run } from '../src/run/run';
import { SaveFile, type Store } from '../src/run/save';
import { Duel } from '../src/sim/duel';
import { initPhysics } from '../src/sim/physics';
import { hits, run } from './helpers';

beforeAll(initPhysics);

const ids = Object.keys(RUN.hp) as EnemyId[];
const FULL: Fitting[] = [{ part: 'swing', mount: 'left' }, { part: 'cannon', mount: 'roof' }, { part: 'saw', mount: 'right' }, { part: 'tracks', mount: 'wheels' }];
const store = (): Store => {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};

describe('rivals who come back', () => {
  it('wear your parts on free mounts, one weapon with a button at most', () => {
    for (const id of ids) {
      for (const gear of [FULL, ...PLAYER_RIGS.map((r) => STOCK[r])]) {
        const r = makeRival(id, gear, null);
        if (!r) continue;
        const mounts = r.parts.map((p) => p.mount);
        expect(new Set(mounts).size).toBe(mounts.length);
        expect(r.stolen.length).toBeLessThanOrEqual(BOSSES.includes(id) ? 1 : RUN.rivalParts);
        for (const m of r.stolen) expect(gear.map((f) => f.part)).toContain(r.parts.find((p) => p.mount === m)!.part);
        if (!BOSSES.includes(id)) expect(r.parts.length).toBeLessThanOrEqual(3);
      }
    }
    expect(makeRival('rammer', FULL, null)).toMatchObject({ id: 'rammer', wins: 1 });
    expect(makeRival('welder', FULL, null)).toBeNull();
    const first = makeRival('rammer', FULL, null);
    expect(makeRival('rammer', FULL, first)!.wins).toBe(2);
  });

  it('wait at the elite fork, or in place of the boss, and nothing else on the road moves', () => {
    for (const id of ['rammer', 'harvester'] as const) {
      const rival = makeRival(id, FULL, null)!;
      for (let fight = 1; fight <= 9; fight++) {
        const base = encountersFor(5, fight);
        const now = encountersFor(5, fight, 0, [rival]);
        if (fight !== rivalFight(rival)) expect(now).toEqual(base);
        else {
          expect(now.at(-1)!.foes).toMatchObject([{ id, parts: rival.parts, stolen: rival.stolen }]);
          expect(now.at(-1)!.foes).toHaveLength(1);
          expect(now.at(-1)!.tier).toBe(base.at(-1)!.tier);
          expect(encounterName(now.at(-1)!)).toBe(`Rival ${RIGS[id].name}`);
          expect(now.slice(0, -1)).toEqual(base.slice(0, -1));
        }
      }
    }
  });

  it('are made by losing a run, survive a reload, and go once beaten', () => {
    const file = new SaveFile(store());
    const lost = Run.start('gladiator', 3);
    const report = { won: false, hp: 0, time: 20, parts: [], killer: 'rammer' as const };
    expect(lost.grudge(report)).toBeNull();
    lost.finishFight(report);
    file.setRival(lost.grudge(report));
    const { rival } = file.loadRecord();
    expect(rival).toMatchObject({ id: 'rammer', wins: 1 });
    expect(rival!.parts.some((p) => p.part === 'swing')).toBe(true);
    const next = Run.start('gladiator', 4, 0, rival);
    file.saveRun(next.state);
    expect(file.loadRun()).toEqual(next.state);
    file.setRival(null);
    expect(file.loadRecord().rival).toBeNull();
  });

  it('beaten once, they come back a last time without your parts and wiser', () => {
    const file = new SaveFile(store());
    const rival = makeRival('rammer', FULL, null)!;
    let r = Run.start('gladiator', 4, 0, rival);
    r = new Run({ ...r.state, fight: 3, options: encountersFor(4, 3, 0, [rival]), picked: 1 });
    expect(r.facingRival && !r.facingRematch).toBe(true);
    const again = r.rematch({ won: true, hp: 50, time: 20, parts: [], how: 'blade', habit: 0.8 })!;
    expect(again).toMatchObject({ id: 'rammer', stolen: [], scar: 'blade' });
    expect(r.rematch({ won: false, hp: 0, time: 20, parts: [], how: 'blade' })).toBeNull();
    file.setRematch(again);
    expect(file.loadRecord().rematch).toEqual(again);
    expect(rematchNote(again)).toMatch(/your blade.*knows your dodge/);

    // It waits further on, so a fresh rival can still have the first fork.
    const both = [makeRival('mauler', FULL, null)!, again];
    expect(encountersFor(4, RUN.rivalFight, 0, both).at(-1)!.foes[0]!.id).toBe('mauler');
    const last = encountersFor(4, RUN.rematchFight, 0, both).at(-1)!;
    expect(last.foes).toMatchObject([{ id: 'rammer', temper: 'wary', scar: 'blade' }]);
    const next = new Run({ ...r.state, fight: 5, options: encountersFor(4, 5, 0, both), picked: 1, rival: both[0], rematch: again });
    expect(next.facingRematch).toBe(true);
    expect(next.rematch({ won: true, hp: 50, time: 20, parts: [], how: 'saw' })).toBeNull();
    file.saveRun(next.state);
    expect(file.loadRun()).toEqual(next.state);
    const duel = new Duel('gladiator', { countdown: 0, enemies: specsFor(last, 5) });
    expect(duel.foe.mind!.habit).toBeCloseTo(0.68);
  });

  it('draw a different lesson from a gun, a blade and a wall', () => {
    expect([lesson('cannon'), lesson('blade'), lesson('wall')]).toEqual(['hasty', 'wary', 'patient']);
  });

  const arena = (gear: Fitting, from: EnemyId = 'rammer') => {
    const rival = makeRival(from, [gear], null)!;
    const [e] = [{ foes: [{ id: rival.id, parts: rival.parts, stolen: rival.stolen }], freeForAll: false, arena: 'yard' as const, tier: 'elite' as const }];
    return new Duel('juggernaut', { countdown: 0, enemies: specsFor(e, 3), seed: 2 });
  };

  it('uses each stolen weapon, and always warns first', () => {
    const gear: [Fitting['part'], Mount, string, string][] = [
      ['swing', 'left', 'swingwarn', 'blade'], ['cannon', 'roof', 'aim', 'cannon'], ['flamer', 'left', 'ignite', 'flame'],
      ['flail', 'rear', 'spinwarn', 'flail'], ['magnet', 'roof', 'pullwarn', ''],
    ];
    for (const [part, mount, warn, weapon] of gear) {
      const duel = arena({ part, mount });
      let warned = -1;
      let hit = 0;
      let pulled = false;
      for (let i = 0; i < 60 * 55 && duel.phase === 'fight'; i++) {
        const e = run(duel, 1 / 60);
        duel.player.hp = duel.player.rig.hp;
        if (duel.foe.intent === warn && warned < 0) warned = duel.time;
        if (warned >= 0 && !hit) {
          if (e.some((x) => x.type === 'pull') || hits(e, { weapon: weapon as 'blade' }).length) {
            expect(duel.time - warned).toBeGreaterThanOrEqual(THIEF.warn - 0.02);
            pulled = true;
            hit++;
          }
        }
      }
      expect(warned, part).toBeGreaterThanOrEqual(THIEF.first - 0.1);
      expect(pulled, `${part} was used`).toBe(true);
      duel.dispose();
    }
  });

  it('losing the stolen part ends the trick and hands it back to nobody', () => {
    const duel = arena({ part: 'swing', mount: 'left' });
    duel.breakPart(duel.foe, duel.foe.find('swing')!);
    const seen = new Set<string>();
    for (let i = 0; i < 60 * 25 && duel.phase === 'fight'; i++) {
      run(duel, 1 / 60);
      duel.player.hp = duel.player.rig.hp;
      seen.add(duel.foe.intent);
    }
    expect(seen.has('swingwarn')).toBe(false);
    expect(seen.has('charge')).toBe(true);
  });
});
