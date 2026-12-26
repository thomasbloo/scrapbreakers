import { beforeAll, describe, expect, it } from 'vitest';
import { LEVELS, TOP_LEVEL, rulesOf } from '../src/config/levels';
import { STOCK } from '../src/config/parts';
import { RUN } from '../src/config/run';
import { BOSSES, MAGNET, MATCH, MINE, RIGS } from '../src/config/tuning';
import { encountersFor } from '../src/run/encounters';
import { Run } from '../src/run/run';
import { SaveFile, beats, type Score, type Store } from '../src/run/save';
import { Duel } from '../src/sim/duel';
import { initPhysics } from '../src/sim/physics';
import { hits, place, run, setup } from './helpers';

beforeAll(initPhysics);

const memory = (): Store => {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};

describe('difficulty levels', () => {
  it('each adds one rule and keeps the ones before', () => {
    const changes = LEVELS.map((_, i) => Object.values(rulesOf(i)).filter((v) => v !== false && v !== 0 && v !== 1).length);
    expect(changes).toEqual(LEVELS.map((_, i) => i));
  });

  it('the first level is the road everybody knows, and harder ones only add to it', () => {
    for (let seed = 1; seed < 40; seed++) {
      for (const fight of [1, 2, 3, 4, 5, 6, 8]) {
        const base = encountersFor(seed, fight);
        const top = encountersFor(seed, fight, TOP_LEVEL);
        base.forEach((e, i) => {
          expect(top[i]).toMatchObject({ arena: e.arena, tier: e.tier });
          expect(top[i]!.foes.slice(0, e.foes.length).map((f) => f.id)).toEqual(e.foes.map((f) => f.id));
          const mounts = top[i]!.foes[0]!.parts.map((p) => p.mount);
          expect(new Set(mounts).size).toBe(mounts.length);
          if (e.foes.length === 1 && e.tier !== 'boss' && !e.goal) expect(mounts.length).toBe(e.foes[0]!.parts.length + 1);
        });
      }
      const [boss] = encountersFor(seed, RUN.boss, TOP_LEVEL);
      expect(BOSSES).toContain(boss!.foes[0]!.id);
      expect(boss!.foes[1]!.id).toBe('drone');
    }
  });

  it('halves the patching after a win from level 2, and pairs up attackers from level 4', () => {
    const win = (level: number) => {
      const t = Run.start('gladiator', 1, level);
      t.finishFight({ won: true, hp: 20, time: 9, parts: [] });
      return t.loadout.hp - 20;
    };
    expect(win(1)).toBeCloseTo(win(0) / 2);
    expect(Run.start('gunner', 1, 2).attackers).toBe(1);
    expect(Run.start('gunner', 1, 3).attackers).toBe(2);
  });

  it('brings the ring forward at the top level', () => {
    const d = new Duel('gunner', { hurry: rulesOf(TOP_LEVEL).hurry });
    expect(d.overtimeAt).toBe(MATCH.overtime - 20);
    d.dispose();
  });

  it('beating the boss opens one level, once, and never past the last', () => {
    const file = new SaveFile(memory());
    expect(file.loadRecord().level).toBe(0);
    expect(file.conquer(0)).toBe(1);
    expect(file.conquer(0)).toBeNull();
    for (let i = 1; i < TOP_LEVEL; i++) expect(file.conquer(i)).toBe(i + 1);
    expect(file.conquer(TOP_LEVEL)).toBeNull();
    expect(file.loadRecord().level).toBe(TOP_LEVEL);
  });

  it('credits a boss beaten before levels existed, and ranks the harder of two equal runs higher', () => {
    const store = memory();
    store.setItem('scrapbreakers.record', JSON.stringify({ best: { wins: 7, elites: 1, time: 300, rig: 'gunner' }, discovered: [] }));
    expect(new SaveFile(store).loadRecord().level).toBe(1);
    const at = (o: Partial<Score>): Score => ({ wins: 4, elites: 1, time: 200, rig: 'gunner', ...o });
    expect(beats(at({ level: 2, elites: 0 }), at({}))).toBe(true);
    expect(beats(at({ level: 5 }), at({ wins: 5 }))).toBe(false);
  });
});

describe('Magpie', () => {
  it('is light, quick and lives off its magnet and mines', () => {
    expect(STOCK.magpie.map((f) => f.part)).toEqual(['magnet', 'mines']);
    expect(RIGS.magpie.mass).toBeLessThanOrEqual(8);
  });

  it('a pull flings its mines at the target, one blast each', () => {
    const { duel } = setup('magpie', [6, 0, -Math.PI / 2]);
    place(duel, 0, 0, 0, Math.PI / 2);
    duel.mines.push(...[1, 2].map((id) => ({ id: 900 + id, owner: 0, pos: { x: 1, z: id === 1 ? 3 : -3 }, age: MINE.arm })));
    const blasts = hits(run(duel, MAGNET.duration, (i) => ({ attack: i === 0 })), { weapon: 'mine' });
    expect(blasts).toHaveLength(2);
    expect(blasts[0]!.damage).toBeCloseTo(MINE.damage * RIGS.magpie.mineScale!);
    expect(duel.mines).toHaveLength(0);
  });

  it('whoever is pulled in does not hurt it by weight alone', () => {
    const { duel } = setup('magpie', [5, 0, 0], { enemies: [{ id: 'bruiser', hp: 200, parts: [] }] });
    place(duel, 0, 0, 0, Math.PI / 2);
    run(duel, 0.7, (i) => ({ attack: i === 0, move: { x: 1, z: 0 } }));
    expect(duel.player.hp).toBe(RIGS.magpie.hp);
  });
});
