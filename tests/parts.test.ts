import { beforeAll, describe, expect, it } from 'vitest';
import { ENEMY_PARTS, PARTS, PART_RULES, SAW, fitRig, freeMounts, powerUsed, type EnemyId } from '../src/config/parts';
import { BLADE, CANNON, PLAYER_RIGS, RIGS } from '../src/config/tuning';
import { idleCommand } from '../src/sim/drive';
import { Duel } from '../src/sim/duel';
import { initPhysics } from '../src/sim/physics';
import { hits, place, run, setup } from './helpers';

const EAST = Math.PI / 2;
const WEST = -Math.PI / 2;
const trial = { salvage: true } as const;

beforeAll(initPhysics);

describe('component damage', () => {
  it('a component takes the full hit and passes half to the hull', () => {
    const { duel } = setup('gunner', [6, 0, WEST], trial);
    place(duel, 0, 0, 0, EAST);
    const hp = duel.foe.hp;
    const e = run(duel, 0.5, (i) => (i === 0 ? { aim: EAST, fire: true } : {}));
    expect(hits(e)[0]).toMatchObject({ part: { id: 'spikes', damage: CANNON.damage }, damage: CANNON.damage / 2 });
    expect(duel.foe.parts[0]!.durability).toBe(PART_RULES.durability - CANNON.damage);
    expect(hp - duel.foe.hp).toBe(CANNON.damage / 2);
  });

  it('a chassis hit does full hull damage and leaves the parts alone', () => {
    const { duel } = setup('gunner', [6, 0, 0], trial);
    place(duel, 0, 0, 0, EAST);
    const e = run(duel, 0.5, (i) => (i === 0 ? { aim: EAST, fire: true } : {}));
    expect(hits(e)[0]).toMatchObject({ part: null, damage: CANNON.damage });
    expect(duel.foe.parts.every((p) => p.durability === PART_RULES.durability)).toBe(true);
  });

  it('one slash resolves against one surface only', () => {
    const { duel } = setup('gladiator', [2.9, 0, WEST], trial);
    place(duel, 0, 0, 0, EAST);
    const e = hits(run(duel, 0.6, (i) => ({ attack: i === 0 })), { weapon: 'blade' });
    expect(e).toHaveLength(1);
    const lost = duel.foe.parts.reduce((s, p) => s + PART_RULES.durability - p.durability, 0);
    expect(lost).toBe(e[0]!.part ? BLADE.damage : 0);
  });

  it.each([
    ['ahead', 0, 'spikes'], ['its left', 90, null], ['its right', 270, null], ['behind', 180, 'afterburner'],
  ] as const)('the blade cuts what faces you: from %s', (_name, degrees, part) => {
    const { duel } = setup('gladiator', [0, 0, 0], trial);
    const a = (degrees * Math.PI) / 180;
    place(duel, 0, Math.sin(a) * 2.8, Math.cos(a) * 2.8, a + Math.PI);
    const [h] = hits(run(duel, 0.5, (i) => ({ attack: i === 0 })), { weapon: 'blade' });
    expect(h!.part?.id ?? null).toBe(part);
  });

  it('a broken part comes off once, frees its space and loses its effect', () => {
    const { duel, puppet } = setup('gunner', [6, 0, WEST], trial);
    place(duel, 0, 0, 0, EAST);
    const e = run(duel, 2.4, { aim: EAST, fire: true });
    expect(e.filter((x) => x.type === 'partBroken')).toHaveLength(1);
    expect(duel.foe.has('spikes')).toBe(false);
    expect(duel.foe.rig.spikes).toBe(false);
    // Shots now reach the chassis.
    const late = hits(run(duel, 2.2, { aim: EAST, fire: true }));
    expect(late.length).toBeGreaterThan(0);
    expect(late.every((h) => h.part === null)).toBe(true);
    // And a ram from that nose is only a body check.
    place(duel, 0, 0, 0, EAST);
    place(duel, 1, 4, 0, WEST);
    puppet.command = { boost: true };
    const ram = hits(run(duel, 0.6), { target: 0 });
    expect(ram[0]!.weapon).toBe('body');
  });

  it('losing the afterburner shortens the charge', () => {
    const { duel } = setup('gunner', [6, 0, EAST], trial);
    place(duel, 0, 0, 0, EAST);
    const full = duel.foe.rig.boost.duration;
    run(duel, 2.4, { aim: EAST, fire: true });
    expect(duel.foe.has('afterburner')).toBe(false);
    expect(duel.foe.rig.boost.duration).toBeCloseTo(full - PART_RULES.afterburnerBoost);
  });

  it('freezes salvage at the knockout', () => {
    const { duel } = setup('gunner', [6, 0, WEST], trial);
    place(duel, 0, 0, 0, EAST);
    duel.foe.hp = 1;
    run(duel, 3, { aim: EAST, fire: true });
    expect(duel.result!.salvage).toEqual([{ part: 'spikes', intact: true }, { part: 'afterburner', intact: true }]);
    expect(duel.foe.parts[0]!.durability).toBe(PART_RULES.durability - CANNON.damage);
  });

  it('the single duel keeps its simple rules: no breakable parts', () => {
    const { duel } = setup('gunner');
    expect(duel.foe.parts).toHaveLength(0);
  });

  it('no enemy shows more than two targets', () => {
    for (const id of Object.keys(ENEMY_PARTS) as EnemyId[]) expect(ENEMY_PARTS[id].length).toBeLessThanOrEqual(2);
  });
});

describe('fitted equipment', () => {
  it.each(['left', 'right'] as const)('a salvaged saw on the %s bites every 0.2 s while held against an enemy', (mount) => {
    const s = mount === 'left' ? 1 : -1;
    // Player faces +z, so its left is +x.
    const { duel } = setup('gladiator', [s * 2.45, 0, 0], { playerFittings: [{ part: 'saw', mount }] });
    place(duel, 0, 0, 0, 0);
    const e = hits(run(duel, 1), { weapon: 'saw' });
    expect(e.length).toBeGreaterThanOrEqual(4);
    expect(e.length).toBeLessThanOrEqual(6);
    expect(e.every((h) => h.damage === SAW.damage)).toBe(true);
    // The other side is harmless.
    const other = setup('gladiator', [-s * 2.45, 0, 0], { playerFittings: [{ part: 'saw', mount }] });
    place(other.duel, 0, 0, 0, 0);
    expect(hits(run(other.duel, 1), { weapon: 'saw' })).toHaveLength(0);
  });

  it('heavy plate takes 35% off that side only', () => {
    const shot = (heading: number) => {
      const { duel } = setup('gladiator', [6, 0, WEST], { playerFittings: [{ part: 'plate', mount: 'front' }] });
      place(duel, 0, 0, 0, heading);
      place(duel, 1, 4, 0, WEST);
      duel.foe.hull.setVelocity(-9, 0, 0);
      duel.foe.readBody();
      const [h] = hits(run(duel, 0.5), { target: 0 });
      return h!;
    };
    const guarded = shot(EAST);
    const bare = shot(WEST);
    expect(guarded.side).toBe('front');
    expect(bare.side).toBe('rear');
    expect(guarded.damage / bare.damage).toBeLessThan(0.75);
  });

  it('spikes and afterburner change ramming and boosting', () => {
    const { duel } = setup('gladiator', [3.4, 0, 0], { playerFittings: [{ part: 'spikes', mount: 'front' }] });
    place(duel, 0, -1, 0, EAST);
    expect(hits(run(duel, 0.5, { boost: true }), { target: 1 })[0]!.weapon).toBe('spikes');
    const far = (fit: boolean) => {
      const d = setup('gunner', [12, 9, 0], fit ? { playerFittings: [{ part: 'afterburner', mount: 'rear' }] } : {}).duel;
      place(d, 0, -10, 0, EAST);
      run(d, 1.4, (i) => ({ boost: i === 0 })); // long enough to coast to rest
      return d.player.pos.x;
    };
    expect(far(true) - far(false)).toBeGreaterThan(1);
  });

  it('weight slows a rig by the brief\'s formula, within limits', () => {
    const base = RIGS.gladiator;
    const fitted = fitRig(base, [{ part: 'saw', mount: 'left' }]);
    expect(fitted.mass).toBe(12);
    expect(fitted.maxSpeed).toBeCloseTo(10 * Math.sqrt(10 / 12));
    expect(fitted.turnDeg).toBeCloseTo(260 * Math.sqrt(10 / 12));
    expect(fitRig(base, [])).toBe(base);
    const heavy = fitRig(base, (['front', 'left', 'right', 'rear'] as const).map((mount) => ({ part: 'plate' as const, mount })));
    expect(heavy.maxSpeed).toBeCloseTo(7.5);
  });

  it('mounts hold one item and stock gear counts', () => {
    expect(freeMounts('juggernaut', [], 'spikes')).toEqual([]);
    expect(freeMounts('gladiator', [{ part: 'saw', mount: 'left' }], 'saw')).toEqual(['right']);
    for (const rig of PLAYER_RIGS) expect(powerUsed(rig, [])).toBeLessThanOrEqual(PART_RULES.powerCapacity);
    expect(PARTS.saw.mounts).toEqual(['left', 'right']);
  });

  it('enters a fight with carried damage, full ammunition and ready abilities', () => {
    const d = new Duel('gunner', { ...trial, enemyRig: 'sidewinder', playerHp: 31.5, countdown: 0 });
    expect(d.player.hp).toBe(31.5);
    expect(d.player.ammo).toBe(CANNON.magazine);
    expect(d.player.boostCooldown).toBe(0);
  });
});

describe('the Sidewinder', () => {
  it('works its right side toward the player, cuts, then jams', () => {
    const duel = new Duel('juggernaut', { ...trial, enemyRig: 'sidewinder', seed: 5, countdown: 0 });
    let good = 0;
    let total = 0;
    let cuts = 0;
    let jammedCuts = 0;
    let recovered = false;
    for (let i = 0; i < 60 * 15 && duel.phase === 'fight'; i++) {
      duel.step(idleCommand());
      duel.player.hp = 160;
      const saws = hits(duel.drainEvents(), { weapon: 'saw', target: 0 }).length;
      cuts += saws;
      if (duel.foe.intent === 'recover') {
        recovered = true;
        jammedCuts += saws;
      }
      if (duel.time > 2 && duel.foe.intent !== 'recover') {
        total++;
        if (Duel.bearing(duel.foe, duel.player.pos) < 0) good++;
      }
    }
    expect(good / total).toBeGreaterThan(0.85);
    expect(cuts).toBeGreaterThan(5);
    expect(recovered).toBe(true);
    expect(jammedCuts).toBeLessThanOrEqual(1);
  });

  it('cannot hurt a robot sitting on its left', () => {
    const { duel } = setup('gladiator', [0, 0, 0], { ...trial, enemyRig: 'sidewinder' });
    place(duel, 0, 1.9, 0, 0);
    expect(hits(run(duel, 1.5), { target: 0 })).toHaveLength(0);
  });

  it.each(['sidewinder', 'mauler'] as const)('%s always reaches a verdict', (enemyRig) => {
    for (const rig of PLAYER_RIGS) {
      const d = new Duel(rig, { ...trial, enemyRig, seed: 2, countdown: 0 });
      run(d, 92);
      expect(d.phase).toBe('over');
      d.dispose();
    }
  });
});
