import { beforeAll, describe, expect, it } from 'vitest';
import { MIND, TEMPERS, TEMPER_IDS, type Temper } from '../src/config/tempers';
import { ENEMY_LOADOUTS } from '../src/config/parts';
import { RAMMER_AI, RIGS, SIM, type EnemyId } from '../src/config/tuning';
import { encountersFor } from '../src/run/encounters';
import { Duel, type EnemySpec, type SimEvent } from '../src/sim/duel';
import { wrapAngle } from '../src/sim/math';
import { Mind } from '../src/sim/mind';
import { initPhysics } from '../src/sim/physics';
import type { Intent } from '../src/sim/robot';
import { place, run } from './helpers';

beforeAll(initPhysics);

const spec = (id: EnemyId, temper?: Temper, over: Partial<EnemySpec> = {}): EnemySpec => ({ id, parts: ENEMY_LOADOUTS[id][0]!, hp: RIGS[id].hp, temper, ...over });
const meet = (enemies: EnemySpec[], seed = 3) => new Duel('gunner', { countdown: 0, enemies, seed });

/** Watch a fight against a player that cannot die, and note every stretch of the same intent. */
function watch(duel: Duel, seconds: number, act: (d: Duel) => Parameters<typeof run>[2] = () => ({})) {
  const spells: { intent: Intent; from: number; to: number; robot: number }[] = [];
  const events: SimEvent[] = [];
  for (let i = 0; i < seconds * 60 && duel.phase === 'fight'; i++) {
    events.push(...run(duel, SIM.dt, act(duel)));
    duel.player.hp = duel.player.rig.hp;
    for (const r of duel.robots.slice(1)) {
      const last = spells.filter((s) => s.robot === r.index).at(-1);
      if (last?.intent === r.intent) last.to = duel.time;
      else spells.push({ intent: r.intent, from: duel.time, to: duel.time, robot: r.index });
    }
  }
  return { spells, events, of: (...i: Intent[]) => spells.filter((s) => i.includes(s.intent)) };
}

describe('tempers', () => {
  it('never shorten a warning or cut the stall that follows a miss', () => {
    for (const temper of TEMPER_IDS) {
      expect(TEMPERS[temper].rest).toBeGreaterThanOrEqual(1);
      const { spells } = watch(meet([spec('rammer', temper)]), 40);
      for (const [i, s] of spells.entries()) {
        if (s.intent !== 'locked' || spells[i + 1]?.intent !== 'charge') continue;
        expect(s.to - spells[i - 1]!.from).toBeGreaterThan(RAMMER_AI.telegraph - 0.06);
        const rest = spells.slice(i + 2).find((x) => x.intent === 'recover');
        if (rest && rest.to < 39) expect(rest.to - rest.from).toBeGreaterThan(RAMMER_AI.recover - 0.06);
      }
    }
  });

  it('the patient one waits for a boost to be spent, but not for ever', () => {
    const first = (boost: boolean) => watch(meet([spec('rammer', 'patient')], 5), 12, (d) => {
      // A spent boost, without the lunge that comes with it.
      if (boost) d.player.boostCooldown = 1;
      return {};
    }).of('telegraph')[0]!.from;
    expect(first(false)).toBeGreaterThan(first(true) + 0.8);
    expect(first(false)).toBeLessThan(6);
  });

  it('the hothead attacks more often than the plain one', () => {
    const count = (t?: Temper) => [1, 2, 3].reduce((n, seed) => n + watch(meet([spec('sidewinder', t)], seed), 40).of('press').length, 0);
    expect(count('hasty')).toBeGreaterThan(count());
  });

  it('the show-off celebrates a good hit, and the careful one backs off nose first when hurt', () => {
    expect(watch(meet([spec('rammer', 'showoff')]), 40).of('gloat').length).toBeGreaterThan(0);
    const duel = meet([spec('rammer', 'wary')]);
    place(duel, 0, 0, 0, Math.PI / 2);
    place(duel, 1, 4, 0, -Math.PI / 2);
    run(duel, 0.5, { fire: true, aim: Math.PI / 2 });
    const before = duel.foe.pos.x;
    expect(duel.foe.intent).toBe('guard');
    run(duel, 0.5);
    expect(duel.foe.pos.x).toBeGreaterThan(before + 1);
    expect(Math.abs(wrapAngle(duel.foe.heading + Math.PI / 2))).toBeLessThan(0.6);
  });

  it('are dealt from the second fight on, the same for the same seed, and never to bosses', () => {
    expect(encountersFor(8, 1)[0]!.foes[0]!.temper).toBeUndefined();
    expect(encountersFor(8, 2)).toEqual(encountersFor(8, 2));
    const seen = new Set(Array.from({ length: 30 }, (_, s) => encountersFor(s, 2)[0]!.foes[0]!.temper));
    expect(seen.size).toBe(TEMPER_IDS.length);
    expect(encountersFor(8, 6)[0]!.foes[0]!.temper).toBeUndefined();
  });
});

describe('noticing things', () => {
  it('learns which way you dodge, bets on it, and is fooled when you change', () => {
    const mind = new Mind(null, () => 0.5);
    const from = { x: 0, z: 0 };
    const ahead = { x: 0, z: 8 };
    const dodge = (x: number) => mind.learn(from, 0, { x, z: 8 });
    dodge(3);
    expect(mind.expect(from, ahead)).toEqual(ahead);
    dodge(3);
    expect(mind.expect(from, ahead).x).toBeCloseTo(MIND.lean);
    expect(mind.reads).toBe(1);
    dodge(-3);
    expect(mind.expect(from, ahead).x).toBeCloseTo(0);
    for (let i = 0; i < 3; i++) dodge(-3);
    expect(mind.expect(from, ahead).x).toBeCloseTo(-MIND.lean);
    for (let i = 0; i < 3; i++) dodge(0);
    expect(mind.reads).toBe(0);
  });

  it('picks the habit up in a real fight, and the arrows show the bet', () => {
    // Always out to the same side of the line, seen from the Rammer.
    const duel = new Duel('gladiator', { countdown: 0, seed: 4 });
    let bet = 0;
    watch(duel, 45, (d) => {
      const foe = d.foe;
      if (foe.mind!.reads && foe.intent === 'telegraph') bet++;
      const s = { x: Math.cos(foe.heading), z: -Math.sin(foe.heading) };
      return ['locked', 'charge'].includes(foe.intent) ? { move: s, boost: foe.intent === 'locked' } : {};
    });
    expect(bet).toBeGreaterThan(10);
  });

  it('a machine that loses its weapon changes how it fights, once', () => {
    for (const [temper, mood] of [['hasty', 'reckless'], ['patient', 'guarded']] as const) {
      const duel = meet([spec('sidewinder', temper)]);
      run(duel, 1);
      duel.breakPart(duel.foe, duel.foe.find('saw')!);
      const { events, of } = watch(duel, 25);
      expect(events.filter((e) => e.type === 'mood')).toEqual([{ type: 'mood', robot: 1, mood }]);
      // Nothing left to cut with, so it rams, and says so first.
      expect(of('press').filter((s) => s.from > 3.5)).toHaveLength(0);
      expect(of('charge').length).toBeGreaterThan(0);
      expect(of('telegraph').length).toBeGreaterThanOrEqual(of('charge').length);
    }
  });
});

describe('working together', () => {
  it('one comes round your side while the other has your attention, and still only one attacks', () => {
    const duel = meet([spec('rammer', 'hasty'), spec('mauler', 'hasty')], 6);
    let both = 0;
    const { of } = watch(duel, 40, (d) => {
      if (d.robots.slice(1).every((r) => ['telegraph', 'locked', 'charge'].includes(r.intent))) both++;
      return {};
    });
    expect(of('flank').length).toBeGreaterThan(0);
    expect(both).toBe(0);
  });

  it('nobody plays along in a free-for-all', () => {
    const duel = new Duel('gunner', { countdown: 0, enemies: [spec('rammer', 'hasty'), spec('mauler', 'patient')], freeForAll: true, seed: 6 });
    expect(watch(duel, 25).of('flank')).toHaveLength(0);
  });
});
