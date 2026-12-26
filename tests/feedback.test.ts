import { beforeAll, describe, expect, it } from 'vitest';
import { ARENAS } from '../src/config/arenas';
import { ENEMY_LOADOUTS, STOCK, type EnemyId } from '../src/config/parts';
import { PLAYER_RIGS, RIGS } from '../src/config/tuning';
import { girth } from '../src/sim/ai';
import { Duel } from '../src/sim/duel';
import { initPhysics } from '../src/sim/physics';
import { wayTo } from '../src/sim/route';
import { hits, place, run, setup, shove } from './helpers';

beforeAll(initPhysics);
const EAST = Math.PI / 2;

describe('ramming', () => {
  /** What a boosted ram costs each side, by the way the target faces. */
  const ram = (rig: (typeof PLAYER_RIGS)[number], facing: number, disarmed = false) => {
    const { duel } = setup(rig, [0, 0, facing]);
    if (disarmed) for (const p of duel.player.parts) duel.breakPart(duel.player, p);
    place(duel, 0, -4.4, 0, EAST);
    run(duel, 0.2, { move: { x: 1, z: 0 } });
    const [me, it] = [duel.player.hp, duel.foe.hp];
    const e = run(duel, 0.5, { move: { x: 1, z: 0 }, boost: true });
    expect(hits(e, { target: 1 }).length).toBeGreaterThan(0);
    return { paid: me - duel.player.hp, dealt: it - duel.foe.hp };
  };

  it.each(PLAYER_RIGS)('%s with nothing but its ram pays far less than it deals on a side, and more on the nose', (rig) => {
    const side = ram(rig, 0, true);
    expect(side.paid).toBeLessThanOrEqual(5);
    expect(side.dealt).toBeGreaterThan(side.paid * 5);
    expect(ram(rig, -EAST, true).paid).toBeGreaterThan(side.paid * 2);
  });

  it.each(PLAYER_RIGS)('%s in one piece still comes out ahead on a side', (rig) => {
    const side = ram(rig, 0);
    expect(side.dealt).toBeGreaterThan(side.paid);
    expect(side.paid).toBeLessThan(13);
  });

  it('being rammed while standing still is not softened', () => {
    const { duel } = setup('gladiator', [3, 0, -EAST]);
    place(duel, 0, 0, 0, EAST);
    shove(duel, 1, -12, 0);
    const [hit] = hits(run(duel, 0.3), { target: 0 });
    expect(hit!.damage).toBeGreaterThan(20);
  });

  it('losing the main weapon arms the ram, even with a saw still turning', () => {
    const { duel } = setup('gladiator', [7, 0, 0], { playerFittings: [...STOCK.gladiator, { part: 'saw', mount: 'left' }] });
    expect(duel.player.rig.spikes).toBe(false);
    duel.breakPart(duel.player, duel.player.find('swing')!);
    expect(duel.player.rig.spikes).toBe(true);
  });
});

describe('getting round the containers', () => {
  it.each(['harvester', 'cyclone', 'bulwark', 'mauler'] as EnemyId[])('a %s reaches you wherever you hide', (id) => {
    for (const [px, pz] of [[-6.3, 8], [-6.3, 3.2], [-2, 0], [6.3, -8]] as const) {
      const duel = new Duel('gladiator', { countdown: 0, arena: 'containers', seed: 3, enemies: [{ id, parts: ENEMY_LOADOUTS[id][0]!, hp: RIGS[id].hp }] });
      place(duel, 1, 9.5, 0, -EAST);
      let still = 0;
      let last = { ...duel.foe.pos };
      let attacked = false;
      for (let i = 0; i < 60 * 12 && !attacked; i++) {
        place(duel, 0, px, pz, 0);
        run(duel, 1 / 60);
        still = Math.hypot(duel.foe.pos.x - last.x, duel.foe.pos.z - last.z) > 0.5 ? 0 : still + 1;
        if (!still) last = { ...duel.foe.pos };
        attacked = ['intake', 'spinwarn', 'telegraph', 'windup'].includes(duel.foe.intent);
        expect(still).toBeLessThan(60 * 2.5);
      }
      expect(attacked).toBe(true);
    }
  });

  it('there is a lane wide enough for the widest boss, and open floor needs no detour', () => {
    const duel = new Duel('gladiator', { countdown: 0, arena: 'containers', enemies: [{ id: 'harvester', parts: ENEMY_LOADOUTS.harvester[0]!, hp: 100 }] });
    const wide = girth(duel.foe);
    expect(wide).toBeGreaterThan(RIGS.harvester.half.x + 0.3);
    const to = { x: -7, z: 0 };
    const via = wayTo(ARENAS.containers, { x: 7, z: 0 }, to, wide);
    expect(Math.abs(via.z)).toBeLessThan(5);
    expect(via).not.toBe(to);
    expect(wayTo(ARENAS.yard, { x: 7, z: 0 }, to, wide)).toBe(to);
  });
});

describe('barrels', () => {
  it.each(PLAYER_RIGS)('%s can hit one, take a moment to react, and still drive clear unhurt', (rig) => {
    const [b] = ARENAS.depot.barrels;
    const { duel } = setup(rig, [13, -9, 0], { arena: 'depot' });
    place(duel, 0, b!.x - 6, b!.z, EAST);
    let lit = -1;
    for (let i = 0; i < 240 && !duel.barrels[0]!.gone; i++) {
      if (lit < 0 && duel.barrels[0]!.fuse !== null) lit = duel.time;
      run(duel, 1 / 60, { move: { x: lit >= 0 && duel.time > lit + 0.3 ? -1 : 1, z: 0 } });
    }
    expect(duel.barrels[0]!.gone).toBe(true);
    expect(duel.player.hp).toBe(RIGS[rig].hp);
  });
});
