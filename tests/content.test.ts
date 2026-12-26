import { beforeAll, describe, expect, it } from 'vitest';
import { ARENAS, LOAD, OIL, TRACK, inRect, sawAt, trackRules } from '../src/config/arenas';
import { ENEMY_LOADOUTS, type Fitting } from '../src/config/parts';
import { BOSS_CHASE, CANNON, CYCLONE_AI, FLAIL, FLAME, REPAIR, RIGS, SIM, type EnemyId, type PlayerRigId } from '../src/config/tuning';
import { idleCommand } from '../src/sim/drive';
import { Duel, type DuelOptions, type EnemySpec } from '../src/sim/duel';
import { initPhysics } from '../src/sim/physics';
import { Puppet, hits, place, run, shove } from './helpers';

beforeAll(() => initPhysics());
const EAST = Math.PI / 2;
const WEST = -Math.PI / 2;
const spec = (id: EnemyId, parts: Fitting[] = [], hp = 200): EnemySpec => ({ id, parts, hp });

/** Opponents that stand still. */
function arena(rig: PlayerRigId, enemies: EnemySpec[], options: DuelOptions = {}) {
  const duel = new Duel(rig, { countdown: 0, enemies, ...options });
  const drivers = (duel as unknown as { drivers: unknown[] }).drivers;
  for (let i = 1; i < drivers.length; i++) drivers[i] = new Puppet();
  return duel;
}
const versus = (id: EnemyId, o: DuelOptions = {}) => new Duel('gladiator', { countdown: 0, enemies: [spec(id, ENEMY_LOADOUTS[id][0]!, RIGS[id].hp)], ...o });

describe('flamethrower', () => {
  const lit = (mount: 'front' | 'left', x: number, z: number, foe: EnemySpec = spec('rammer')) => {
    const duel = arena('gladiator', [foe], { playerFittings: [{ part: 'flamer', mount }] });
    place(duel, 0, 0, 0, EAST);
    place(duel, 1, x, z, WEST);
    return duel;
  };

  it('burns in steady ticks only while held, close, and in front of the nozzle', () => {
    const e = hits(run(lit('front', 4, 0), 1, { hold: true }), { weapon: 'flame' });
    expect(e.length).toBeGreaterThanOrEqual(Math.floor(1 / FLAME.interval));
    expect(e.length).toBeLessThanOrEqual(Math.ceil(1 / FLAME.interval) + 1);
    expect(e.every((h) => h.damage === FLAME.damage)).toBe(true);
    expect(hits(run(lit('front', 4, 0), 1))).toHaveLength(0);
    expect(hits(run(lit('front', 8, 0), 1, { hold: true }))).toHaveLength(0);
    expect(hits(run(lit('front', 0, 4), 1, { hold: true }))).toHaveLength(0);
    // Facing +x, the left side looks toward -z.
    expect(hits(run(lit('left', 0, -4), 1, { hold: true })).length).toBeGreaterThan(3);
  });

  it('locks when it overheats, and works again once cold', () => {
    const duel = lit('front', 4, 0);
    const jet = duel.player.find('flamer')!;
    const e = run(duel, FLAME.burn + 0.1, { hold: true });
    expect(e.some((x) => x.type === 'reload')).toBe(true);
    expect(jet.biting).toBe(false);
    expect(hits(run(duel, FLAME.cool - 0.3, { hold: true }))).toHaveLength(0);
    expect(hits(run(duel, 0.6, { hold: true })).length).toBeGreaterThan(0);
  });

  it('letting go early cools it without a lock', () => {
    const duel = lit('front', 4, 0);
    run(duel, FLAME.burn / 2, { hold: true });
    const jet = duel.player.find('flamer')!;
    const heat = jet.heat;
    run(duel, 0.4);
    expect(jet.heat).toBeLessThan(heat);
    expect(jet.reload).toBe(0);
  });

  it('goes round a shield', () => {
    const h = hits(run(lit('front', 4, 0, spec('bulwark')), 0.5, { hold: true }), { weapon: 'flame' })[0]!;
    expect(h).toMatchObject({ blocked: false, damage: FLAME.damage });
  });
});

describe('flail', () => {
  it('hits on every side, a few times each, and never through its own cooldown', () => {
    const duel = arena('gladiator', [spec('rammer'), spec('rammer')], { playerFittings: [{ part: 'flail', mount: 'rear' }] });
    place(duel, 0, 0, 0, EAST);
    place(duel, 1, 3, 0, WEST);
    place(duel, 2, -3, 0, EAST);
    const e = hits(run(duel, FLAIL.cooldown - 0.1, { attack: true }), { weapon: 'flail' });
    for (const target of [1, 2]) {
      const n = e.filter((h) => h.target === target).length;
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(Math.ceil(FLAIL.duration / FLAIL.interval));
    }
    expect(duel.player.whirl).toBeNull();
  });
});

describe('repair arm', () => {
  const hurt = () => {
    const duel = arena('gladiator', [spec('rammer')], { playerHp: 40, playerFittings: [{ part: 'repair', mount: 'roof' }] });
    place(duel, 0, -9, 0, EAST);
    place(duel, 1, 9, 0, WEST);
    return duel;
  };

  it('waits, then patches the hull up to its limit for the fight', () => {
    const duel = hurt();
    run(duel, REPAIR.wait - 0.2);
    expect(duel.player.hp).toBe(40);
    run(duel, 1.2);
    expect(duel.player.hp).toBeGreaterThan(42);
    run(duel, 20);
    expect(duel.player.hp).toBeCloseTo(40 + REPAIR.max, 0);
  });

  it('a scratch starts the wait again', () => {
    const duel = hurt();
    run(duel, REPAIR.wait - 0.5);
    place(duel, 1, -6, 0, WEST);
    shove(duel, 1, -9, 0);
    run(duel, 0.3);
    const { hp } = duel.player;
    expect(hp).toBeLessThan(40);
    place(duel, 1, 9, 0, WEST);
    run(duel, REPAIR.wait - 0.6);
    expect(duel.player.hp).toBe(hp);
  });
});

describe('new opponents', () => {
  it.each(['torch', 'cyclone'] as const)('%s announces itself and finds a target that sits still', (id) => {
    const duel = versus(id);
    const order: string[] = [];
    for (let i = 0; i < 60 * 12 && duel.phase === 'fight'; i++) {
      duel.step(idleCommand());
      if (order.at(-1) !== duel.foe.intent) order.push(duel.foe.intent);
    }
    const [warn, act] = id === 'torch' ? ['ignite', 'burn'] : ['spinwarn', 'whirl'];
    expect(order[order.indexOf(act!) - 1]).toBe(warn);
    expect(order).toContain('recover');
    expect(duel.player.hp).toBeLessThan(110);
  });

  it.each(['torch', 'cyclone', 'welder'] as const)('%s keeps moving after losing its gear', (id) => {
    const duel = versus(id);
    for (const p of duel.foe.parts) duel.breakPart(duel.foe, p);
    let travelled = 0;
    for (let i = 0; i < 60 * 8; i++) {
      const from = { ...duel.foe.pos };
      duel.step(idleCommand());
      duel.player.hp = 110;
      travelled += Math.hypot(duel.foe.pos.x - from.x, duel.foe.pos.z - from.z);
    }
    expect(travelled).toBeGreaterThan(10);
    expect(duel.foe.whirl).toBeNull();
  });

  it('a wall cuts the Cyclone short, and losing a rotor shortens its reach', () => {
    const reach = (broken: number) => {
      const duel = versus('cyclone');
      duel.foe.parts.slice(0, broken).forEach((p) => duel.breakPart(duel.foe, p));
      let widest = 0;
      let spin = 0;
      for (let i = 0; i < 60 * 8; i++) {
        duel.step(idleCommand());
        duel.player.hp = 110;
        if (duel.foe.whirl?.on) {
          spin += SIM.dt;
          if (spin > 0.5) duel.foe.wall = { x: 1, z: 0 };
        } else if (spin > 0) break;
        widest = Math.max(widest, duel.foe.whirl?.radius ?? 0);
      }
      return [widest, spin] as const;
    };
    expect(reach(0)[0]).toBe(CYCLONE_AI.radius);
    expect(reach(1)[0]).toBe(CYCLONE_AI.brokenRadius);
    expect(reach(0)[1]).toBeLessThan(1);
  });

  it.each(['harvester', 'cyclone'] as const)('the %s comes for anyone who keeps their distance', (id) => {
    const duel = versus(id);
    let first = '';
    for (let i = 0; i < 60 * (BOSS_CHASE.after + 6) && !first; i++) {
      // Always just out of reach.
      const f = duel.foe.pos;
      place(duel, 0, f.x > 0 ? f.x - 8 : f.x + 8, f.z, f.x > 0 ? EAST : WEST);
      duel.step(idleCommand());
      if (['telegraph', 'intake', 'spinwarn'].includes(duel.foe.intent)) first = duel.foe.intent;
    }
    expect(first).toBe('telegraph');
  });

  it('a boss stops most of a bullet with its nose, not with its back', () => {
    const shot = (heading: number) => {
      const duel = arena('gunner', [spec('cyclone')]);
      place(duel, 0, -5, 0, EAST);
      place(duel, 1, 1, 0, heading);
      return hits(run(duel, 0.5, { aim: EAST, fire: true }), { weapon: 'cannon' })[0]!;
    };
    expect(shot(WEST)).toMatchObject({ blocked: true });
    expect(shot(WEST).damage).toBeCloseTo(CANNON.damage * (1 - RIGS.cyclone.screen!));
    expect(shot(EAST)).toMatchObject({ blocked: false, damage: CANNON.damage });
  });

  it('surviving rotors become one flail', () => {
    const duel = versus('cyclone');
    duel.foe.hp = 0;
    run(duel, 3);
    expect(duel.result!.salvage).toEqual([{ part: 'flail', intact: true }]);
  });

  it('a Welder repairs its partner until you hit it or break its arm', () => {
    const team = () => {
      const duel = arena('gunner', [spec('mauler', [], 200), spec('welder', ENEMY_LOADOUTS.welder[0]!, 110)]);
      place(duel, 0, -9, 0, EAST);
      place(duel, 1, 4, 0, WEST);
      place(duel, 2, 7, 0, WEST);
      duel.robots[1]!.hp = 100;
      return duel;
    };
    const duel = team();
    run(duel, 3);
    expect(duel.robots[1]!.hp).toBeGreaterThan(105);
    expect(duel.robots[1]!.hp).toBeLessThanOrEqual(100 + REPAIR.allyRate * 3);
    const broken = team();
    broken.breakPart(broken.robots[2]!, broken.robots[2]!.find('repair')!);
    run(broken, 3);
    expect(broken.robots[1]!.hp).toBe(100);
  });
});

describe('refinery and sawmill', () => {
  it('oil takes away grip', () => {
    const slide = (id: 'yard' | 'refinery') => {
      const duel = arena('gladiator', [spec('rammer')], { arena: id });
      place(duel, 1, 9, 0, WEST);
      place(duel, 0, -1.5, 0, 0);
      shove(duel, 0, 6, 0);
      run(duel, 0.4);
      return duel.player.pos.x + 1.5;
    };
    expect(slide('refinery')).toBeGreaterThan(slide('yard') * 1.8);
  });

  it('lit oil warns, burns for a while, then goes out', () => {
    const duel = arena('gladiator', [spec('rammer')], { arena: 'refinery', playerFittings: [{ part: 'flamer', mount: 'front' }] });
    place(duel, 0, -4.4, 0, EAST);
    place(duel, 1, 0.5, 0, WEST);
    const lit = run(duel, 0.3, { hold: true });
    expect(lit.filter((e) => e.type === 'oilLit')).toHaveLength(1);
    expect(hits(lit, { weapon: 'oil' })).toHaveLength(0);
    expect(duel.hotFloor()).toHaveLength(1);
    // Left alone it would drive out at once.
    const burning = Array.from({ length: Math.round((OIL.catch + OIL.burn) * 10) }).flatMap(() => {
      place(duel, 1, 0.5, 0, WEST);
      return hits(run(duel, 0.1), { weapon: 'oil', target: 1 });
    });
    expect(burning.length).toBeGreaterThan(8);
    expect(burning[0]!.source).toBe(0);
    expect(hits(run(duel, 1), { weapon: 'oil' })).toHaveLength(0);
  });

  it('a floor saw cuts whoever stands on its slot, not once per step', () => {
    const duel = arena('gladiator', [spec('rammer')], { arena: 'sawmill' });
    const t = ARENAS.sawmill.tracks[0]!;
    place(duel, 1, 9, 0, WEST);
    let n = 0;
    for (let i = 0; i < 60 * TRACK.period; i++) {
      place(duel, 0, t.x, 0, EAST);
      n += hits(run(duel, SIM.dt), { weapon: 'track', target: 0 }).length;
      duel.player.hp = 110;
    }
    expect(n).toBeGreaterThanOrEqual(2);
    expect(n).toBeLessThanOrEqual(6);
  });

  it('ice takes the grip away but never burns, and a swinging container throws whoever it meets', () => {
    const slide = (id: 'harbour' | 'yard') => {
      const duel = arena('gladiator', [spec('rammer')], { arena: id });
      place(duel, 1, 9, 6, WEST);
      place(duel, 0, -1, 0, EAST);
      shove(duel, 0, 0, 5);
      run(duel, 0.35);
      return duel.player.pos.z;
    };
    expect(slide('harbour')).toBeGreaterThan(slide('yard') + 0.3);
    const duel = arena('gladiator', [spec('rammer')], { arena: 'harbour' });
    const t = ARENAS.harbour.tracks[0]!;
    place(duel, 1, 9, 0, WEST);
    place(duel, 0, t.x + 0.2, 0, EAST);
    const h = hits(run(duel, LOAD.period / 2, () => ({})), { weapon: 'load', target: 0 });
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ damage: LOAD.damage, source: null });
    expect(duel.player.pos.x).toBeGreaterThan(t.x + LOAD.radius);
  });

  it('saws stay inside the walls and starting places stay clear of every hazard', () => {
    for (const a of Object.values(ARENAS)) {
      for (const t of a.tracks) {
        for (let s = 0; s < trackRules(t).period; s += 0.1) expect(Math.abs(sawAt(t, s).z)).toBeLessThanOrEqual(7.61);
      }
      for (const x of [-7, 7, 6.5, 8.8]) {
        for (const z of [0, 4.2, -4.2]) {
          if (x < 0 && z) continue;
          expect(a.tracks.every((t) => Math.abs(t.x - x) > trackRules(t).radius + 1.5)).toBe(true);
          expect(a.ice.every((s) => !inRect(s, x, z))).toBe(true);
          expect(a.slicks.every((s) => !inRect(s, x, z))).toBe(true);
        }
      }
    }
  });

  // Committed to an attack, they may still cross a slot: that is the opening the arena offers.
  it('opponents mostly keep out of the saws and the fire', () => {
    for (const id of ['refinery', 'sawmill', 'harbour', 'grand'] as const) {
      const duel = new Duel('gladiator', { countdown: 0, enemyRig: 'sidewinder', arena: id, seed: 4 });
      for (let i = 0; i < 60 * 40 && duel.phase === 'fight'; i++) {
        duel.step(idleCommand());
        duel.player.hp = 110;
      }
      expect(duel.taken[1].track?.hits ?? 0).toBeLessThan(8);
      expect(duel.taken[1].oil?.hits ?? 0).toBeLessThan(8);
      expect(duel.taken[1].load?.hits ?? 0).toBeLessThan(8);
      expect(duel.taken[1].fire?.hits ?? 0).toBeLessThan(12);
    }
  });
});
