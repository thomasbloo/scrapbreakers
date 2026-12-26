import { beforeAll, describe, expect, it } from 'vitest';
import { ARENAS, ARENA_IDS, BARREL, PRESS, SPIKED_WALL, VENT, inRect, zoneState, type ArenaId } from '../src/config/arenas';
import { MOD_RULES, type ModId } from '../src/config/mods';
import { ENEMY_LOADOUTS, type Fitting } from '../src/config/parts';
import { ARENA, BLADE, CROWD, HARVESTER_AI, MATCH, RIGS, SIM, type EnemyId, type PlayerRigId } from '../src/config/tuning';
import { steerClear } from '../src/sim/ai';
import { idleCommand } from '../src/sim/drive';
import { Duel, type DuelOptions, type EnemySpec } from '../src/sim/duel';
import { initPhysics } from '../src/sim/physics';
import { COMMITTED } from '../src/sim/robot';
import { insideMargin } from '../src/sim/rules';
import { Puppet, hits, place, run, shove } from './helpers';

beforeAll(() => initPhysics());
const EAST = Math.PI / 2;
const WEST = -Math.PI / 2;

const spec = (id: EnemyId, parts: Fitting[] = [], hp = 100): EnemySpec => ({ id, parts, hp });
/** Several opponents that do nothing, far from the action until placed. */
function crowd(rig: PlayerRigId, enemies: EnemySpec[], options: DuelOptions = {}) {
  const duel = new Duel(rig, { countdown: 0, enemies, ...options });
  const drivers = (duel as unknown as { drivers: unknown[] }).drivers;
  const puppets = duel.robots.map(() => new Puppet());
  for (let i = 1; i < drivers.length; i++) drivers[i] = puppets[i];
  return { duel, puppets };
}

describe('several opponents', () => {
  it('one sweep cuts everyone in reach, each of them once', () => {
    const { duel } = crowd('gladiator', [spec('rammer'), spec('rammer')]);
    place(duel, 0, 0, 0, EAST);
    place(duel, 1, 2.3, 1.7, WEST);
    place(duel, 2, 2.3, -1.7, WEST);
    const e = hits(run(duel, 0.6, (i) => ({ attack: i === 0 })), { weapon: 'blade' });
    expect(e.map((h) => h.target).sort()).toEqual([1, 2]);
    expect(e.every((h) => h.damage === BLADE.damage)).toBe(true);
  });

  it('a wreck leaves the floor and the fight goes on until the last one falls', () => {
    const { duel } = crowd('gunner', [spec('rammer'), spec('sidewinder')]);
    place(duel, 0, 0, 0, EAST);
    place(duel, 1, 4, 0, WEST);
    place(duel, 2, 8, 0, WEST);
    duel.robots[1]!.hp = 1;
    const e = run(duel, 1, { aim: EAST, fire: true });
    expect(e.filter((x) => x.type === 'ko')).toHaveLength(1);
    expect(duel.phase).toBe('fight');
    expect(duel.robots[1]!.out).toBe(true);
    // Shots now pass where it stood.
    expect(hits(e, { target: 2 }).length).toBeGreaterThan(0);
    expect(duel.foe.index).toBe(2);
    duel.robots[2]!.hp = 1;
    const last = run(duel, 3, { aim: EAST, fire: true });
    expect(last.filter((x) => x.type === 'ko')).toHaveLength(1);
    expect(duel.result).toMatchObject({ winner: 0, by: 'knockout' });
  });

  it('losing to one of them ends it, and falling together with the last is a draw', () => {
    const a = crowd('gladiator', [spec('rammer'), spec('rammer')]).duel;
    a.player.hp = 0;
    run(a, 3);
    expect(a.result!.winner).toBe(1);
    const b = crowd('gladiator', [spec('rammer'), spec('rammer')]).duel;
    for (const r of b.robots) r.hp = 0;
    run(b, 3);
    expect(b.result!.winner).toBeNull();
  });

  it.each([[false, 0], [true, 2]])('free for all %s: a hard bump between opponents hurts %i of them', (freeForAll, hurt) => {
    const { duel } = crowd('gladiator', [spec('drone'), spec('drone')], { freeForAll });
    place(duel, 0, -12, 0, EAST);
    place(duel, 1, 1.5, 0, EAST);
    place(duel, 2, 5, 0, WEST);
    shove(duel, 1, 7, 0);
    shove(duel, 2, -7, 0);
    const e = hits(run(duel, 0.5, {}), { weapon: 'body' });
    expect(e).toHaveLength(hurt);
    // Nothing the player did, so nothing to boast about.
    expect(duel.taken[1]).toEqual({});
  });

  it('team mates take turns to attack', () => {
    const duel = new Duel('juggernaut', { countdown: 0, seed: 5, enemies: [spec('rammer'), spec('sidewinder', [{ part: 'saw', mount: 'right' }]), spec('drone', [{ part: 'spikes', mount: 'front' }])] });
    let most = 0;
    let any = 0;
    for (let i = 0; i < 60 * 20 && duel.phase === 'fight'; i++) {
      duel.step(idleCommand());
      const busy = duel.robots.filter((r) => r.index && !r.out && COMMITTED.has(r.intent)).length;
      most = Math.max(most, busy);
      any += busy;
      duel.player.hp = 160;
    }
    expect(any).toBeGreaterThan(100);
    expect(most).toBe(CROWD.attackers);
  });

  it('rivals in a free-for-all really do wear each other down', () => {
    const duel = new Duel('juggernaut', { countdown: 0, seed: 2, freeForAll: true, enemies: [spec('rammer'), spec('sidewinder', [{ part: 'saw', mount: 'right' }])] });
    place(duel, 0, -13.5, 0, EAST);
    run(duel, 15);
    const lost = duel.robots.slice(1).reduce((s, r) => s + 100 - r.hp, 0);
    const mine = Object.values(duel.taken[1]).reduce((s, t) => s + t.damage, 0);
    expect(lost).toBeGreaterThan(mine + 10);
  });

  it('longer fights reach overtime later and still end', () => {
    const { duel } = crowd('gladiator', [spec('drone'), spec('drone'), spec('drone')]);
    expect(duel.overtimeAt).toBe(MATCH.overtime + 2 * CROWD.extraTime);
    for (const [i, r] of duel.robots.entries()) r.hull.place(i * 3 - 4, 0, 0);
    duel.time = duel.endsAt - 0.5;
    run(duel, 1);
    expect(duel.phase).not.toBe('fight');
    expect(duel.result).toMatchObject({ by: 'decision' });
  });

  it('salvage gathers from every wreck, and two of a kind count once', () => {
    const spikes: Fitting[] = [{ part: 'spikes', mount: 'front' }];
    const { duel } = crowd('gladiator', [spec('drone', spikes), spec('drone', spikes), spec('drone', [{ part: 'saw', mount: 'right' }])]);
    duel.breakPart(duel.robots[1]!, duel.robots[1]!.parts[0]!);
    for (const r of duel.robots.slice(1)) r.hp = 0;
    run(duel, 3);
    expect(duel.result!.salvage).toEqual([{ part: 'spikes', intact: true }, { part: 'saw', intact: true }]);
  });
});

describe('arena hazards', () => {
  const lone = (arena: ArenaId, rig: PlayerRigId = 'gladiator') => {
    const { duel } = crowd(rig, [spec('rammer')], { arena });
    place(duel, 1, 9, 0, WEST);
    return duel;
  };

  it('every layout leaves both starts and the way between them clear, and treats both sides alike', () => {
    for (const id of ARENA_IDS) {
      const a = ARENAS[id];
      for (const s of [-1, 1]) {
        for (const r of [...a.blocks, ...a.zones, ...a.belts]) expect(inRect(r, s * ARENA.spawnX * a.scale, 0, 1.6)).toBe(false);
        for (const b of a.barrels) expect(Math.hypot(b.x - s * ARENA.spawnX * a.scale, b.z)).toBeGreaterThan(3);
      }
      const mirrored = (l: { x: number; z: number }[]) => l.every((p) => l.some((q) => q.x === -p.x && q.z === p.z));
      for (const list of [a.blocks, a.barrels, a.zones]) expect(mirrored(list)).toBe(true);
      const { duel } = crowd('gladiator', [spec('harvester', ENEMY_LOADOUTS.harvester[0]!), spec('drone'), spec('drone')], { arena: id });
      const start = duel.robots.map((r) => ({ ...r.pos }));
      expect(hits(run(duel, 0.2))).toHaveLength(0);
      duel.robots.forEach((r, i) => {
        expect(Math.hypot(r.pos.x - start[i]!.x, r.pos.z - start[i]!.z)).toBeLessThan(0.05);
        expect(insideMargin(r.pos, a.scale)).toBeGreaterThan(1);
      });
    }
  });

  it('a press warns, strikes once per slam, then rests', () => {
    const z = ARENAS.foundry.zones[0]!;
    const duel = lone('foundry');
    place(duel, 0, z.x, z.z, EAST);
    const e = run(duel, PRESS.period * 2);
    const h = hits(e, { weapon: 'press' });
    expect(h).toHaveLength(2);
    expect(h.every((x) => x.damage === PRESS.damage && x.source === null)).toBe(true);
    // The warning comes before it.
    expect(zoneState(z, h[0]!.time - 0.05).phase).toBe('warn');
    expect(PRESS.warn).toBeGreaterThanOrEqual(0.9);
  });

  it('a fire vent burns in fixed ticks while you stand on it', () => {
    const z = ARENAS.furnace.zones[0]!;
    const duel = lone('furnace');
    place(duel, 0, z.x, z.z, 0);
    const h = hits(run(duel, VENT.period), { weapon: 'fire' });
    expect(h.length).toBeGreaterThanOrEqual(Math.floor(VENT.down / VENT.interval));
    expect(h.length).toBeLessThanOrEqual(Math.ceil(VENT.down / VENT.interval) + 1);
    expect(h.every((x) => x.damage === VENT.damage)).toBe(true);
  });

  it('hazards hurt opponents just the same', () => {
    const duel = lone('foundry');
    place(duel, 1, 0, -5.6, 0);
    // Mid-charge, so it does not steer clear.
    duel.robots[1]!.intent = 'charge';
    expect(hits(run(duel, PRESS.period), { weapon: 'press', target: 1 })).toHaveLength(1);
  });

  it('barrels light on impact, hiss, then hurt everyone close and only once', () => {
    const [b] = ARENAS.depot.barrels;
    const duel = lone('depot');
    place(duel, 0, b!.x - 3, b!.z, EAST);
    place(duel, 1, b!.x + 2.6, b!.z, WEST);
    shove(duel, 0, 9, 0);
    const e = run(duel, 3, (i) => (i < 20 ? { move: { x: 1, z: 0 } } : {}));
    const lit = e.findIndex((x) => x.type === 'fuse');
    const bang = e.findIndex((x) => x.type === 'blast');
    expect(lit).toBeGreaterThanOrEqual(0);
    expect(bang).toBeGreaterThan(lit);
    const h = hits(e, { weapon: 'barrel' });
    expect(h.map((x) => x.target).sort()).toEqual([0, 1]);
    expect(h.every((x) => x.damage <= BARREL.damage && x.damage > 0)).toBe(true);
    expect(duel.barrels.filter((x) => x.gone)).toHaveLength(1);
  });

  it('rolling gently against a barrel leaves it alone, a shot sets it off', () => {
    const [b] = ARENAS.depot.barrels;
    const calm = lone('depot');
    place(calm, 0, b!.x - 2.2, b!.z, EAST);
    expect(run(calm, 2, { move: { x: 0.2, z: 0 } }).some((x) => x.type === 'fuse')).toBe(false);
    const shot = lone('depot', 'gunner');
    place(shot, 0, b!.x - 6, b!.z, EAST);
    expect(run(shot, 1 + BARREL.fuse, { aim: EAST, fire: true }).some((x) => x.type === 'blast')).toBe(true);
  });

  it('blocks stop robots, shots and blades', () => {
    const duel = lone('containers', 'gunner');
    place(duel, 0, -4, 0, EAST);
    place(duel, 1, 4, 0, WEST);
    const e = run(duel, 2, { move: { x: 1, z: 0 }, aim: EAST, fire: true });
    expect(hits(e, { target: 1 })).toHaveLength(0);
    expect(duel.player.pos.x).toBeLessThan(-1.7);
    expect(e.some((x) => x.type === 'denied')).toBe(false);
    // Once reloaded, a tap finds no line of sight.
    run(duel, 2);
    expect(run(duel, 0.2, (i) => ({ attack: i === 0 })).some((x) => x.type === 'denied')).toBe(true);
  });

  it('spiked walls hurt sooner and harder than plain ones', () => {
    const crash = (arena: ArenaId, speed: number) => {
      const { duel } = crowd('gladiator', [spec('rammer')], { arena });
      place(duel, 1, 0, 5, 0);
      const edge = ARENA.halfX * ARENAS[arena].scale;
      place(duel, 0, -edge + 1.35, 0, WEST);
      shove(duel, 0, -speed, 0);
      return hits(run(duel, 0.4), { weapon: 'wall' })[0]?.damage ?? 0;
    };
    expect(crash('yard', 6)).toBe(0);
    expect(crash('pit', 6)).toBeGreaterThan(0);
    expect(crash('pit', 16)).toBeGreaterThan(crash('yard', 16));
    expect(crash('pit', 40)).toBeLessThanOrEqual(SPIKED_WALL.max);
  });

  it('a belt carries whoever stands on it, and driving still beats it', () => {
    const b = ARENAS.foundry.belts[0]!;
    const duel = lone('foundry');
    place(duel, 0, b.x, b.z - 1.2, 0);
    run(duel, 0.5);
    expect(duel.player.pos.z).toBeGreaterThan(b.z - 0.3);
    expect(Math.hypot(duel.player.vel.x, duel.player.vel.z)).toBeLessThan(0.5);
    const on = lone('foundry');
    place(on, 0, b.x, b.z + 1, Math.PI);
    run(on, 0.8, { move: { x: 0, z: -1 } });
    expect(on.player.pos.z).toBeLessThan(b.z);
  });

  it('drivers keep off floor that is about to hurt, unless already committed', () => {
    const duel = lone('foundry');
    const z = ARENAS.foundry.zones[0]!;
    duel.time = PRESS.period - PRESS.down - PRESS.warn + 0.2;
    const foe = duel.robots[1]!;
    place(duel, 1, z.x + 1.2, z.z, WEST);
    const cmd = { ...idleCommand(), move: { x: -1, z: 0 } };
    steerClear(duel, foe, cmd, SIM.dt);
    expect(cmd.move).toEqual({ x: 1, z: 0 });
    foe.intent = 'charge';
    const held = { ...idleCommand(), move: { x: -1, z: 0 } };
    steerClear(duel, foe, held, SIM.dt);
    expect(held.move).toEqual({ x: -1, z: 0 });
  });
});

describe('new opponents', () => {
  const versus = (id: EnemyId, seed = 1, o: DuelOptions = {}) =>
    new Duel('gladiator', { countdown: 0, seed, enemies: [spec(id, ENEMY_LOADOUTS[id][0]!, RIGS[id].hp)], ...o });

  it.each(['marksman', 'bruiser', 'bulwark', 'harvester', 'drone'] as const)('%s announces itself and finds a target that sits still', (id) => {
    const duel = versus(id);
    const seen = new Set<string>();
    let first = '';
    for (let i = 0; i < 60 * 12 && duel.phase === 'fight'; i++) {
      duel.step(idleCommand());
      const { intent } = duel.robots[1]!;
      if (!seen.has(intent) && ['fire', 'shove', 'suck', 'charge'].includes(intent) && !first) first = [...seen].at(-1)!;
      seen.add(intent);
    }
    expect(['aimlock', 'windup', 'intake', 'locked']).toContain(first);
    expect(duel.player.hp).toBeLessThan(110);
  });

  it('the Bulwark shrugs off hits to its nose, not its back', () => {
    const cut = (heading: number) => {
      const { duel } = crowd('gladiator', [spec('bulwark')]);
      place(duel, 0, 0, 0, EAST);
      place(duel, 1, 2.6, 0, heading);
      return hits(run(duel, 0.6, (i) => ({ attack: i === 0 })), { weapon: 'blade' })[0]!;
    };
    expect(cut(WEST)).toMatchObject({ blocked: true, damage: BLADE.damage * 0.25 });
    expect(cut(EAST)).toMatchObject({ blocked: false, damage: BLADE.damage });
  });

  it('the Harvester loses half its cone with one motor and all of it with two', () => {
    const cone = (broken: number) => {
      const duel = versus('harvester');
      const boss = duel.robots[1]!;
      boss.parts.filter((p) => p.part === 'motor').slice(0, broken).forEach((p) => duel.breakPart(boss, p));
      let widest = 0;
      for (let i = 0; i < 60 * 8 && duel.phase === 'fight'; i++) {
        duel.step(idleCommand());
        widest = Math.max(widest, boss.intake?.half ?? 0);
      }
      return widest;
    };
    expect([cone(0), cone(1), cone(2)]).toEqual([HARVESTER_AI.halfDeg, HARVESTER_AI.narrowDeg, 0]);
  });

  it('a block between you and the intake gives shelter, and a boost breaks free', () => {
    const pulled = (arena: ArenaId, x: number, boost = false) => {
      const { duel } = crowd('gladiator', [spec('harvester', ENEMY_LOADOUTS.harvester[0]!)], { arena });
      place(duel, 0, x, 0, boost ? WEST : 0);
      place(duel, 1, 3, 0, WEST);
      duel.robots[1]!.intake = { on: true, half: HARVESTER_AI.halfDeg };
      run(duel, 0.2, (i) => ({ boost: boost && i === 0 }));
      return duel.player.pos.x - x;
    };
    expect(pulled('yard', -3)).toBeGreaterThan(0.2);
    expect(pulled('containers', -3)).toBeCloseTo(0, 2);
    expect(pulled('yard', -3, true)).toBeLessThan(-1);
  });

  it('surviving motors become one magnet, and the drum is nobody\'s prize', () => {
    const duel = versus('harvester');
    const boss = duel.robots[1]!;
    duel.breakPart(boss, boss.parts.find((p) => p.part === 'motor')!);
    boss.hp = 0;
    run(duel, 3);
    expect(duel.result!.salvage).toEqual([{ part: 'magnet', intact: true }]);
  });

  it.each(['marksman', 'bruiser', 'bulwark', 'harvester'] as const)('%s keeps moving after losing its gear', (id) => {
    const duel = versus(id);
    const foe = duel.robots[1]!;
    for (const p of foe.parts) if (p.part !== 'drum') duel.breakPart(foe, p);
    let travelled = 0;
    for (let i = 0; i < 60 * 8 && duel.phase === 'fight'; i++) {
      const from = { ...foe.pos };
      duel.step(idleCommand());
      duel.player.hp = 110;
      travelled += Math.hypot(foe.pos.x - from.x, foe.pos.z - from.z);
    }
    expect(travelled).toBeGreaterThan(10);
  });
});

describe('modifiers', () => {
  const PISTON: Fitting[] = [{ part: 'piston', mount: 'front' }];
  const COIL_SAW: Fitting[] = [{ part: 'saw', mount: 'left' }, { part: 'coil', mount: 'roof' }];

  it('flywheel: a hard nose-first ram gives back 40% of the boost', () => {
    const ram = (mods: ModId[]) => {
      const { duel } = crowd('juggernaut', [spec('rammer', [], 300)], { mods });
      place(duel, 0, 0, 0, EAST);
      place(duel, 1, 4.5, 0, 0);
      run(duel, 0.5, (i) => ({ move: { x: 1, z: 0 }, boost: i === 0 }));
      return duel.player.boostCooldown;
    };
    expect(ram([]) - ram(['flywheel'])).toBeCloseTo(RIGS.juggernaut.boost.cooldown * MOD_RULES.ramRefund, 5);
  });

  it('leech: an arc jumps to one more robot and repairs at most once a second', () => {
    const { duel } = crowd('gladiator', [spec('rammer', [], 900), spec('rammer', [], 900)], { mods: ['leech'], playerFittings: COIL_SAW });
    duel.player.hp = 50;
    place(duel, 0, 0, 0, 0);
    place(duel, 1, 2.45, 0, 0);
    place(duel, 2, 5.5, 0, 0);
    const e = run(duel, 2.5);
    const arcs = hits(e, { weapon: 'arc' });
    expect(arcs.filter((h) => h.target === 2).length).toBeGreaterThan(0);
    const heals = e.filter((x) => x.type === 'mod' && x.mod === 'leech').length;
    expect(heals).toBeGreaterThan(0);
    expect(heals).toBeLessThanOrEqual(3);
    expect(duel.player.hp).toBeLessThanOrEqual(50 + heals * MOD_RULES.leechHeal);
    // Arcs never set off more arcs, and every jump knows where it came from.
    for (const h of arcs) expect(h.chain.via).toEqual(h.target === 2 ? ['arc', 'jump'] : ['arc']);
  });

  it('rebound: a launched robot hurts the next one, once, and a wall refunds half the shove', () => {
    const { duel } = crowd('gladiator', [spec('drone'), spec('drone')], { mods: ['rebound'], playerFittings: PISTON });
    place(duel, 0, 0, 0, EAST);
    place(duel, 1, 2.6, 0, 0);
    place(duel, 2, 5.4, 0, 0);
    const e = hits(run(duel, 0.8, (i) => ({ attack: i === 0 })), { weapon: 'rebound' });
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ target: 2, source: 0, damage: MOD_RULES.reboundDamage });
    const shoveAt = (mods: ModId[]) => {
      const w = crowd('gladiator', [spec('drone')], { mods, playerFittings: PISTON }).duel;
      place(w, 0, 10, 0, EAST);
      place(w, 1, 12.6, 0, 0);
      run(w, 0.8, (i) => ({ attack: i === 0 }));
      return w.player.find('piston')!.cooldown;
    };
    expect(shoveAt([]) - shoveAt(['rebound'])).toBeCloseTo(1, 1);
  });

  it('decoy: enemies chase the newest mine for a while', () => {
    const chase = (mods: ModId[]) => {
      const duel = new Duel('gladiator', { countdown: 0, mods, playerFittings: [{ part: 'mines', mount: 'rear' }], enemies: [spec('rammer')] });
      place(duel, 0, 0, 0, EAST);
      place(duel, 1, 8, 6, WEST);
      let seen = Infinity;
      run(duel, 0.5, (i) => ({ boost: i === 0 }));
      const mine = duel.mines[0]!;
      const drivers = (duel as unknown as { targetOf(r: unknown, dt: number): { pos: object } });
      seen = Number(drivers.targetOf(duel.robots[1], SIM.dt).pos === mine.pos);
      return seen;
    };
    expect(chase([])).toBe(0);
    expect(chase(['decoy'])).toBe(1);
  });

  it('clamp: breaking a part stalls its owner and saves the others', () => {
    const { duel, puppets } = crowd('gladiator', [spec('rammer', ENEMY_LOADOUTS.rammer[0]!)], { mods: ['clamp'] });
    place(duel, 0, 0, 0, EAST);
    place(duel, 1, 2.8, 0, WEST);
    const foe = duel.robots[1]!;
    foe.parts[0]!.durability = 1;
    puppets[1]!.command = { move: { x: -1, z: 0 } };
    run(duel, 0.4, (i) => ({ attack: i === 0 }));
    expect(foe.parts[0]!.intact).toBe(false);
    expect(foe.stun).toBeGreaterThan(0.5);
    expect(foe.parts.slice(1).every((p) => p.durability === Infinity)).toBe(true);
  });

  it('a chain of effects stops at eight, says so, and no effect repeats in it', () => {
    const { duel } = crowd('gladiator', [spec('rammer')]);
    const extend = (duel as unknown as { extend(c: { root: number; via: string[] }, e: string): { via: string[] } | null }).extend.bind(duel);
    expect(extend({ root: 1, via: ['arc'] }, 'arc')).toBeNull();
    expect(duel.drainEvents()).toHaveLength(0);
    const long = Array.from({ length: MOD_RULES.maxChain }, (_, i) => `e${i}`);
    expect(extend({ root: 7, via: long.slice(1) }, 'x')!.via).toHaveLength(MOD_RULES.maxChain);
    expect(extend({ root: 7, via: long }, 'x')).toBeNull();
    expect(duel.drainEvents()).toEqual([{ type: 'chainCap', root: 7 }]);
  });
});
