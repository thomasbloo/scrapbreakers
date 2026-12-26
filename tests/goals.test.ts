import { beforeAll, describe, expect, it } from 'vitest';
import { CARGO, PARTS } from '../src/config/parts';
import { RUN } from '../src/config/run';
import { GOALS } from '../src/config/tuning';
import { encountersFor, specsFor, type Encounter } from '../src/run/encounters';
import { Run } from '../src/run/run';
import { idleCommand } from '../src/sim/drive';
import { Duel } from '../src/sim/duel';
import { initPhysics } from '../src/sim/physics';
import { run } from './helpers';

beforeAll(initPhysics);

const dealt = (goal: 'survive' | 'heist'): Encounter => {
  for (let seed = 1; ; seed++) {
    const e = encountersFor(seed, 4)[1]!;
    if (e.goal === goal) return e;
  }
};
const start = (goal: 'survive' | 'heist') => {
  const e = dealt(goal);
  return new Duel('gunner', { countdown: 0, enemies: specsFor(e, 4), goal, seed: 3 });
};
/** A run standing at fight 4 with the timed fight picked. */
const at4 = (goal: 'survive' | 'heist') => {
  for (let seed = 1; ; seed++) {
    if (encountersFor(seed, 4)[1]!.goal !== goal) continue;
    const r = Run.start('gladiator', seed);
    while (r.state.fight < 4) {
      if (r.phase === 'fight') r.finishFight({ won: true, hp: 100, time: 10, parts: [] });
      else if (r.phase === 'route') r.enter();
      else {
        r.choose({ kind: 'scrap' });
        r.proceed();
      }
    }
    r.pick(1);
    r.enter();
    return r;
  }
};

describe('fights with a clock', () => {
  it('wait at fight 4 as the second road, and turn up later on', () => {
    const seen = new Set<string>();
    let later = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const [first, second] = encountersFor(seed, 4);
      expect(first!.goal).toBeUndefined();
      seen.add(second!.goal!);
      expect(second!.foes.length).toBeLessThanOrEqual(RUN.maxFoes);
      if (second!.goal === 'heist') expect(CARGO).toContain(second!.foes[0]!.parts[0]!.part);
      later += Number(!!encountersFor(seed, 22)[1]?.goal);
    }
    expect(seen).toEqual(new Set(['survive', 'heist']));
    expect(later).toBeGreaterThan(8);
    expect(later).toBeLessThan(40);
    for (const p of CARGO) expect(PARTS[p].price).toBeGreaterThanOrEqual(45);
  });

  it('holding out wins when the clock stops, and only wrecks can be stripped', () => {
    const duel = start('survive');
    for (const p of duel.robots[1]!.parts) expect(p.intact).toBe(true);
    duel.robots[2]!.hp = 0;
    while (!duel.result) {
      duel.step(idleCommand());
      duel.player.hp = duel.player.rig.hp;
    }
    expect(duel.result).toMatchObject({ winner: 0, by: 'endured' });
    expect(duel.result.time).toBeCloseTo(GOALS.survive.time, 1);
    expect(duel.result.salvage.map((p) => p.part)).toEqual(duel.robots[2]!.parts.map((p) => p.part));
  });

  it('being wrecked before then still loses, and wrecking them all wins early', () => {
    const lost = start('survive');
    run(lost, 1);
    lost.player.hp = 0;
    run(lost, 0.1);
    expect(lost.result).toMatchObject({ winner: 1, by: 'knockout' });
    const won = start('survive');
    run(won, 1);
    for (const r of won.robots.slice(1)) r.hp = 0;
    run(won, 0.1);
    expect(won.result).toMatchObject({ winner: 0, by: 'knockout' });
  });

  it('the Courier runs, never attacks and does not trap itself', () => {
    const duel = start('heist');
    let still = 0;
    let gap = 0;
    let n = 0;
    while (!duel.result) {
      const p = duel.player.pos;
      const f = duel.foe.pos;
      const l = Math.hypot(f.x - p.x, f.z - p.z) || 1;
      duel.step({ ...idleCommand(), move: { x: (f.x - p.x) / l, z: (f.z - p.z) / l } });
      duel.player.hp = duel.player.rig.hp;
      duel.foe.hp = duel.foe.rig.hp;
      if (duel.foe.speed < 1) still++;
      gap += l;
      n++;
    }
    expect(duel.result).toMatchObject({ winner: 1, by: 'escaped', salvage: [] });
    expect(still / n).toBeLessThan(0.12);
    expect(gap / n).toBeGreaterThan(2.5);
    expect(gap / n).toBeLessThan(9);
  });

  it('letting it go costs the win, not the run, and pays nothing twice', () => {
    const r = at4('heist');
    const { scrap } = r.loadout;
    const { wins } = r.state;
    const report = { won: false, escaped: true, hp: 60, time: 40, parts: [] };
    expect(r.finishFight(report)).toBe(true);
    expect(r.state).toMatchObject({ phase: 'shop', wins });
    expect(r.loadout).toMatchObject({ hp: 60, scrap });
    expect(r.canUndo).toBe(false);
    expect(r.finishFight(report)).toBe(false);
    r.proceed();
    expect(r.state.fight).toBe(5);
  });

  it('holding out pays like any other win', () => {
    const r = at4('survive');
    const { scrap } = r.loadout;
    r.finishFight({ won: true, hp: 60, time: 45, parts: [] });
    expect(r.phase).toBe('salvage');
    expect(r.loadout.scrap).toBe(scrap + RUN.payout.standard);
  });
});
