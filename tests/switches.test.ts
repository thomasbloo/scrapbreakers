import { beforeAll, describe, expect, it } from 'vitest';
import { ARENAS, PRESS, SWITCH } from '../src/config/arenas';
import { idleCommand } from '../src/sim/drive';
import { Duel } from '../src/sim/duel';
import { initPhysics } from '../src/sim/physics';
import { hits, place, run, setup } from './helpers';

beforeAll(initPhysics);

const EAST = Math.PI / 2;
const yard = () => setup('gladiator', [10, 0, 0], { arena: 'switchyard', enemies: [{ id: 'rammer', hp: 300, parts: [] }] }).duel;
const [press] = ARENAS.switchyard.zones;
const pressed = (e: ReturnType<typeof run>) => e.filter((x) => x.type === 'switch').length;

describe('floor switches', () => {
  it('nothing moves until somebody drives over one', () => {
    const duel = yard();
    const e = run(duel, PRESS.period * 2);
    expect(e.some((x) => x.type === 'slam')).toBe(false);
  });

  it('drops the press on whoever is under it, after a fair warning, and credits the driver', () => {
    const duel = yard();
    place(duel, 1, press!.x, press!.z, 0);
    place(duel, 0, -3.9, press!.z, EAST);
    const warned = run(duel, SWITCH.warn - 0.05);
    expect(pressed(warned)).toBe(1);
    expect(duel.zoneNow(0).phase).toBe('warn');
    expect(hits(warned, { weapon: 'press' })).toHaveLength(0);
    const slam = hits(run(duel, PRESS.down), { weapon: 'press' });
    expect(slam).toHaveLength(1);
    expect(slam[0]).toMatchObject({ target: 1, source: 0, damage: PRESS.damage });
    expect(duel.zoneNow(1).phase).toBe('idle');
  });

  it('needs to be left and to recharge before it works again', () => {
    const duel = yard();
    place(duel, 0, -3.9, press!.z, EAST);
    expect(pressed(run(duel, 12))).toBe(1);
    place(duel, 0, -8, press!.z, EAST);
    run(duel, 0.1);
    place(duel, 0, -3.9, press!.z, EAST);
    expect(pressed(run(duel, 0.1))).toBe(1);
    place(duel, 0, 3.9, press!.z, EAST);
    expect(pressed(run(duel, 0.1))).toBe(0);
  });

  it('lights the oil, and the one who lit it is credited for the burn', () => {
    const duel = yard();
    place(duel, 1, 0, 0, 0);
    place(duel, 0, 0, 3.5, EAST);
    const e = run(duel, 1.2);
    expect(e.filter((x) => x.type === 'oilLit')).toHaveLength(1);
    expect(hits(e, { weapon: 'oil', target: 1 })[0]).toMatchObject({ source: 0 });
  });

  it('catches a pursuer now and then: that is the point of the arena', () => {
    let caught = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const duel = new Duel('gladiator', { countdown: 0, enemyRig: 'sidewinder', arena: 'switchyard', seed });
      // Lap through both presses, always moving.
      const lap = [{ x: -5, z: 5.7 }, { x: 5, z: 5.7 }, { x: 6.5, z: 0 }, { x: 5, z: -5.7 }, { x: -5, z: -5.7 }, { x: -6.5, z: 0 }];
      let i = 0;
      for (let t = 0; t < 60 * 30 && duel.phase === 'fight'; t++) {
        const p = duel.player.pos;
        const to = lap[i % lap.length]!;
        if (Math.hypot(to.x - p.x, to.z - p.z) < 1.5) i++;
        const l = Math.hypot(to.x - p.x, to.z - p.z) || 1;
        duel.step({ ...idleCommand(), move: { x: (to.x - p.x) / l, z: (to.z - p.z) / l } });
        duel.player.hp = 110;
      }
      caught += duel.taken[1].press?.hits ?? 0;
    }
    expect(caught).toBeGreaterThanOrEqual(3);
  });
});
