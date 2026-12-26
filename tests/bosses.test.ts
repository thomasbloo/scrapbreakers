import { beforeAll, describe, expect, it } from 'vitest';
import { ENEMY_LOADOUTS, type Fitting } from '../src/config/parts';
import { CRANE_AI, PLAYER_RIGS, RIGS, TRAIN_AI, type EnemyId } from '../src/config/tuning';
import { championKit } from '../src/run/champion';
import { idleCommand, type Command } from '../src/sim/drive';
import { Duel, type DuelOptions, type SimEvent } from '../src/sim/duel';
import { initPhysics } from '../src/sim/physics';
import type { Intent } from '../src/sim/robot';

beforeAll(initPhysics);

const spec = (id: EnemyId, kit = 0, hp = RIGS[id].hp) => ({ id, parts: ENEMY_LOADOUTS[id][kit]!, hp });
const TRAIN = () => [spec('roadtrain'), spec('trailer', 0), spec('trailer', 1)];
const fight = (enemies: DuelOptions['enemies'], more: DuelOptions = {}) => new Duel('gladiator', { countdown: 0, seed: 3, enemies, ...more });

function run(duel: Duel, seconds: number, drive: (d: Duel) => Command = () => idleCommand(), each: (d: Duel, e: SimEvent[]) => void = () => {}): void {
  for (let i = 0; i < seconds * 60 && duel.phase === 'fight'; i++) {
    duel.step(drive(duel));
    each(duel, duel.drainEvents());
  }
}
const go = (x: number, z: number): Command => ({ ...idleCommand(), move: { x, z } });

describe('crane', () => {
  it('marks every spot for over a second before anything lands, and hits whoever stays', () => {
    const duel = fight([spec('crane')]);
    const marked = { wreck: [] as number[], magnet: [] as number[] };
    let hits = 0;
    run(duel, 14, () => idleCommand(), (d, events) => {
      for (const e of events) {
        if (e.type === 'hoisted') marked[e.kind].push(d.time);
        // First marked, first down.
        if (e.type === 'crash') expect(d.time - marked[e.kind].shift()!).toBeGreaterThan(0.95);
        if (e.type === 'hit' && e.hit.weapon === 'wreck') hits++;
      }
    });
    expect(hits).toBeGreaterThan(1);
  });

  it('misses a driver who keeps moving and turning', () => {
    const duel = fight([spec('crane')]);
    // Round and round the far end, boosting out of the magnet.
    run(duel, 12, (d) => {
      const a = d.time * 1.6;
      return { ...go(Math.sin(a), Math.cos(a)), boost: d.drops.some((x) => x.kind === 'magnet' && x.down) };
    });
    expect(duel.taken[0].wreck?.hits ?? 0).toBeLessThanOrEqual(2);
  });

  it('a boost breaks out of the magnet, plain driving does not', () => {
    const away = (boost: boolean) => {
      const duel = fight([spec('crane')], { enemy: { think: () => idleCommand() } });
      const me = duel.player;
      duel.drop(duel.robots[1]!, 'magnet', { x: me.pos.x + 1.2, z: 0 }, CRANE_AI.magnetWarn);
      run(duel, CRANE_AI.magnetWarn + CRANE_AI.pull + 0.1, (d) => ({ ...(d.time > CRANE_AI.magnetWarn + 0.2 ? go(0, 1) : idleCommand()), boost: boost && d.time > CRANE_AI.magnetWarn + 0.5 }));
      return duel.taken[0].wreck?.hits ?? 0;
    };
    expect(away(false)).toBe(1);
    expect(away(true)).toBe(0);
  });

  it('swings its counterweight round, announced, at anyone who hugs it, and loses attacks with its machines', () => {
    const duel = fight([spec('crane')]);
    const seen: Intent[] = [];
    run(duel, 9, (d) => {
      const [me, foe] = [d.player.pos, d.foe.pos];
      const l = Math.hypot(foe.x - me.x, foe.z - me.z);
      return go((foe.x - me.x) / l, (foe.z - me.z) / l);
    }, (d) => { if (seen.at(-1) !== d.foe.intent) seen.push(d.foe.intent); });
    expect(seen[seen.indexOf('whirl') - 1]).toBe('spinwarn');

    const bare = fight([spec('crane')]);
    for (const p of [...bare.foe.parts]) bare.breakPart(bare.foe, p);
    let drops = 0;
    let charged = false;
    run(bare, 12, () => idleCommand(), (d, events) => {
      drops += events.filter((e) => e.type === 'hoisted').length;
      charged ||= d.foe.intent === 'charge';
    });
    expect(drops).toBe(0);
    expect(charged).toBe(true);
  });
});

describe('road train', () => {
  it('stays in one piece through corners and charges, at a sensible distance', () => {
    const duel = fight(TRAIN(), { arena: 'harbour' });
    let worst = 0;
    run(duel, 25, (d) => { d.player.hp = 110; return go(Math.sin(d.time), Math.cos(d.time * 0.7)); }, (d) => {
      for (const r of d.robots) if (r.tow && !r.dead) worst = Math.max(worst, Math.hypot(r.pos.x - r.tow.pos.x, r.pos.z - r.tow.pos.z));
      for (const r of d.robots) expect(Number.isFinite(r.pos.x) && Math.abs(r.pos.x) < 15.5 && Math.abs(r.pos.z) < 11.5).toBe(true);
    });
    expect(worst).toBeGreaterThan(2);
    expect(worst).toBeLessThan(4.6);
    // Its own wagons never hurt each other.
    expect(duel.robots.slice(1).every((r) => r.hp > r.rig.hp * 0.5)).toBe(true);
  });

  it('sheds armour and gains speed with every trailer lost, and the last one hooks on', () => {
    const duel = fight(TRAIN());
    const [, cab, one, two] = duel.robots;
    run(duel, 0.2);
    expect(cab!.rig.armor!.left).toBe(TRAIN_AI.armor[2]);
    const slow = cab!.rig.maxSpeed;
    one!.hp = 0;
    run(duel, 1.5);
    expect(one!.out).toBe(true);
    expect(two!.tow).toBe(cab);
    expect(Math.hypot(two!.pos.x - cab!.pos.x, two!.pos.z - cab!.pos.z)).toBeLessThan(4.6);
    expect(cab!.rig.armor!.left).toBe(TRAIN_AI.armor[1]);
    expect(cab!.rig.maxSpeed).toBeGreaterThan(slow);
    two!.hp = 0;
    run(duel, 0.2);
    expect(cab!.rig.armor!.left).toBe(0);
    expect(duel.phase).toBe('fight');
  });

  it('losing the cab ends it for the whole train', () => {
    const duel = fight(TRAIN());
    run(duel, 0.5);
    duel.robots[1]!.hp = 0;
    duel.step(idleCommand());
    expect(duel.result?.winner).toBe(0);
  });

  it('announces its charges and its shots', () => {
    const duel = fight(TRAIN());
    const seen: Intent[][] = [[], [], []];
    run(duel, 20, (d) => { d.player.hp = 110; return idleCommand(); }, (d) => {
      d.robots.slice(1).forEach((r, i) => { if (seen[i]!.at(-1) !== r.intent) seen[i]!.push(r.intent); });
    });
    expect(seen[0]![seen[0]!.indexOf('charge') - 1]).toBe('locked');
    expect(seen[1]![seen[1]!.indexOf('fire') - 1]).toBe('aimlock');
  });
});

describe('champion', () => {
  const swing: Fitting = { part: 'swing', mount: 'front' };
  it('wears what you used most, two buttons at most, one thing per mount', () => {
    const kit = championKit({ cannon: 300, saw: 120, swing: 400, flail: 50 }, [swing, { part: 'saw', mount: 'right' }, { part: 'plate', mount: 'rear' }]);
    expect(kit.map((f) => f.part)).toEqual(['swing', 'cannon', 'saw']);
    expect(kit.find((f) => f.part === 'saw')!.mount).toBe('right');
    expect(new Set(kit.map((f) => f.mount)).size).toBe(kit.length);
    expect(championKit({}, [])).toHaveLength(1);
  });

  it.each(PLAYER_RIGS)('fights a %s with its own weapons, after a warning', (id) => {
    const parts = championKit({}, new Duel(id, { countdown: 0 }).player.fittings);
    const duel = new Duel(id, { countdown: 0, seed: 5, enemies: [{ id: 'champion', parts, hp: 300 }] });
    expect(duel.foe.like).toBe(id);
    let warned = false;
    run(duel, 25, () => idleCommand(), (d) => { warned ||= ['telegraph', 'swingwarn', 'aim', 'pullwarn'].includes(d.foe.intent); });
    expect(warned).toBe(true);
    expect(Object.keys(duel.taken[0]).length).toBeGreaterThan(0);
  });
});
