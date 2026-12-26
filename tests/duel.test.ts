import { beforeAll, describe, expect, it } from 'vitest';
import { BLADE, CANNON, PLAYER_RIGS, RIGS, SIM } from '../src/config/tuning';
import { idleCommand } from '../src/sim/drive';
import { Duel } from '../src/sim/duel';
import { initPhysics } from '../src/sim/physics';
import { bodyCheckDamage, spikeDamage } from '../src/sim/rules';
import { hits, place, run, setup, shove } from './helpers';

const EAST = Math.PI / 2;
const WEST = -Math.PI / 2;

beforeAll(initPhysics);

describe('driving', () => {
  it.each(PLAYER_RIGS)('%s takes its own time to reach cruise and to coast to rest', (rig) => {
    const { cruise, coast } = RIGS[rig].handling!;
    const { duel } = setup(rig, [7, 9, 0]);
    place(duel, 0, -10, 0, EAST);
    run(duel, cruise * 0.7, { move: { x: 1, z: 0 } });
    expect(duel.player.speed).toBeLessThan(RIGS[rig].maxSpeed * 0.8);
    run(duel, cruise * 0.3 + 0.03, { move: { x: 1, z: 0 } });
    expect(duel.player.speed).toBeCloseTo(RIGS[rig].maxSpeed, 0);
    run(duel, coast + 0.03);
    expect(duel.player.speed).toBeLessThan(0.3);
  });

  it('turns from rest along the shortest path and turns before driving on a reversal', () => {
    const { duel } = setup('gladiator', [7, 9, 0]);
    place(duel, 0, 0, 0, EAST);
    run(duel, 0.12, { move: { x: -1, z: -0.05 } });
    expect(duel.player.speed).toBeLessThan(1);
    run(duel, 0.9, { move: { x: -1, z: -0.05 } });
    expect(duel.player.vel.x).toBeLessThan(-5);
  });

  it('the Juggernaut is slow off the line and rolls on, the Gunner darts', () => {
    const [heavy, light] = [RIGS.juggernaut.handling!, RIGS.gunner.handling!];
    expect(heavy.cruise).toBeGreaterThan(light.cruise * 1.25);
    expect(heavy.coast).toBeGreaterThan(light.coast * 1.4);
  });

  it('a hard turn at speed steps out and then bites, and less so with extra grip', () => {
    const slide = (loose: number) => {
      const { duel } = setup('gladiator', [13, 9, 0]);
      duel.player.loose = loose;
      place(duel, 0, -9, 4, EAST);
      run(duel, 0.8, { move: { x: 1, z: 0 } });
      let drifted = 0;
      run(duel, 1, () => {
        if (duel.player.drift > 0) drifted++;
        return { move: { x: 0, z: -1 } };
      });
      return { drifted, sideways: Math.abs(duel.player.vel.x), wide: duel.player.pos.x };
    };
    const [free, grippy] = [slide(1), slide(0)];
    expect(free.drifted).toBeGreaterThan(grippy.drifted);
    expect(free.wide).toBeGreaterThan(grippy.wide + 0.2);
    expect(free.sideways).toBeLessThan(0.5);
  });

  it('a boost out of a slide runs longer', () => {
    const { duel } = setup('gladiator', [13, 9, 0]);
    place(duel, 0, -9, 4, EAST);
    run(duel, 0.8, { move: { x: 1, z: 0 } });
    run(duel, 0.32, { move: { x: 0, z: -1 } });
    const [e] = run(duel, 0.05, { move: { x: 0, z: -1 }, boost: true }).filter((x) => x.type === 'boost');
    expect(e).toMatchObject({ drifted: true });
    expect(duel.player.boostLeft).toBeGreaterThan(RIGS.gladiator.boost.duration - 0.04);
  });

  it.each(PLAYER_RIGS)('%s runs along a wall it meets at a shallow angle and stops at one it meets square', (rig) => {
    const against = (deg: number) => {
      const { duel } = setup(rig, [-12, -9, 0]);
      const h = Math.PI / 2 - (deg * Math.PI) / 180;
      place(duel, 0, -9, 8, h);
      run(duel, 1.1, { move: { x: Math.sin(h), z: Math.cos(h) } });
      return duel.player;
    };
    expect(against(35).speed).toBeGreaterThan(RIGS[rig].maxSpeed * 0.85);
    expect(against(35).hp).toBe(RIGS[rig].hp);
    expect(against(80).speed).toBeLessThan(1);
  });

  it('a boost with the nose already on a wall still counts as one, and leaves its mine', () => {
    const { duel } = setup('magpie', [-12, -9, 0]);
    place(duel, 0, 14.9 - RIGS.magpie.half.z, 0, EAST);
    run(duel, 0.3, { boost: true, move: { x: 1, z: 0 } });
    expect(duel.mines).toHaveLength(1);
  });

  it('boost lunges at 1.8x cruise, then waits out its cooldown', () => {
    const { duel } = setup('gladiator', [7, 9, 0]);
    place(duel, 0, -12, 0, EAST);
    const first = run(duel, 0.1, { boost: true });
    expect(first.filter((e) => e.type === 'boost' && e.robot === 0)).toHaveLength(1);
    expect(duel.player.speed).toBeGreaterThan(18);
    expect(duel.player.speed).toBeLessThan(18 * 1.13);
    const mash = run(duel, RIGS.gladiator.boost.cooldown - 0.2, { boost: true });
    expect(mash.filter((e) => e.type === 'boost' && e.robot === 0)).toHaveLength(0);
    expect(duel.player.pos.x).toBeGreaterThan(-12 + 18 * RIGS.gladiator.boost.duration - 0.3);
    const later = run(duel, 0.3, { boost: true });
    expect(later.filter((e) => e.type === 'boost' && e.robot === 0)).toHaveLength(1);
  });

  it.each(PLAYER_RIGS)('%s can boost out of the way: the lunge follows the stick', (rig) => {
    const sideways = (boost: boolean) => {
      const { duel } = setup(rig, [13, 9, 0]);
      place(duel, 0, -6, 0, EAST);
      run(duel, 0.7, { move: { x: 1, z: 0 } });
      run(duel, 0.25, (i) => ({ move: { x: 0, z: -1 }, boost: boost && i === 0 }));
      return -duel.player.pos.z;
    };
    // Clear of a charging hull's half width, and far better than steering alone.
    expect(sideways(true)).toBeGreaterThan(1.7);
    expect(sideways(true)).toBeGreaterThan(sideways(false) * 4);
  });

  it('remembers a boost pressed just before it is ready, and reports one pressed too early', () => {
    const { duel } = setup('gladiator', [7, 9, 0]);
    place(duel, 0, -12, 0, EAST);
    run(duel, 1, (i) => ({ boost: i === 0 }));
    const early = run(duel, 0.5, (i) => ({ boost: i === 0 }));
    expect(early.filter((e) => e.type === 'denied')).toHaveLength(1);
    expect(early.filter((e) => e.type === 'boost')).toHaveLength(0);
    run(duel, 0.65);
    const close = run(duel, 0.35, (i) => ({ boost: i === 0 }));
    expect(close.filter((e) => e.type === 'denied')).toHaveLength(0);
    expect(close.filter((e) => e.type === 'boost')).toHaveLength(1);
  });

  it('handbrake stops forward travel and doubles the turn rate', () => {
    const turned = (hold: boolean) => {
      const { duel } = setup('juggernaut', [7, 9, 0]);
      place(duel, 0, -5, 0, EAST);
      run(duel, 0.7, { move: { x: 1, z: 0 } });
      run(duel, 0.25, { move: { x: -1, z: -0.3 }, hold });
      return { angle: Math.abs(duel.player.heading - EAST), speed: duel.player.speed };
    };
    const free = turned(false);
    const braked = turned(true);
    expect(braked.angle / free.angle).toBeGreaterThan(1.6);
    expect(braked.speed).toBeLessThan(free.speed);
  });

  it.each(PLAYER_RIGS)('%s can hold into a wall and still leave cleanly in any direction', (rig) => {
    for (const escape of [{ x: -1, z: 0 }, { x: 0, z: 1 }, { x: -0.7, z: -0.7 }]) {
      const { duel } = setup(rig, [-12, 0, 0]);
      place(duel, 0, 8, 0, EAST);
      const e = run(duel, 3, { move: { x: 1, z: 0 } });
      expect(hits(e, { weapon: 'wall' }).length).toBeLessThanOrEqual(1);
      const from = { ...duel.player.pos };
      run(duel, 1.3, { move: escape });
      const moved = (duel.player.pos.x - from.x) * escape.x + (duel.player.pos.z - from.z) * escape.z;
      expect(moved).toBeGreaterThan(3);
    }
  });

  it('never leaves the arena, even boosting into corners', () => {
    const { duel } = setup('gunner', [0, 0, 0]);
    place(duel, 0, 10, 7, EAST / 2);
    run(duel, 5, (i) => ({ move: { x: 0.8, z: 0.6 }, boost: i % 10 === 0 }));
    expect(Math.abs(duel.player.pos.x)).toBeLessThan(15);
    expect(Math.abs(duel.player.pos.z)).toBeLessThan(11);
  });
});

describe('collisions', () => {
  it.each([4, 6, 8, 10])('uses the speed before the solver acts, at %i m/s', (v) => {
    const { duel } = setup('gladiator', [2.6, 0, 0]);
    place(duel, 0, 0, 0, EAST);
    shove(duel, 0, v, 0);
    const e = run(duel, 0.5, { move: { x: v / 10, z: 0 } });
    const [hit] = hits(e, { target: 1, weapon: 'body' });
    expect(hit).toBeDefined();
    expect(hit!.speed).toBeGreaterThan(v * 0.85);
    expect(hit!.speed).toBeLessThan(v * 1.35);
    expect(hit!.damage).toBe(bodyCheckDamage(hit!.speed, 11, 10));
    // The reported contact lies on the enemy's near face.
    expect(hit!.point.x).toBeGreaterThan(1);
    expect(hit!.point.x).toBeLessThan(2);
  });

  it('sustained contact stops dealing damage after the impact', () => {
    const pinned = setup('gladiator', [13.9, 0, 0]);
    place(pinned.duel, 0, 9, 0, EAST);
    const p = run(pinned.duel, 4, { move: { x: 1, z: 0 } });
    expect(hits(p, { target: 1, source: 0 }).length).toBeLessThanOrEqual(2);
    const late = run(pinned.duel, 3, { move: { x: 1, z: 0 } });
    expect(hits(late, { source: 0 })).toHaveLength(0);
  });

  it.each([
    ['side', 0, true], ['rear', EAST, true], ['nose', WEST, false],
  ] as const)('Juggernaut spikes on the %s: flank bonus %#', (_where, foeHeading, flank) => {
    const { duel } = setup('juggernaut', [3, 0, foeHeading]);
    place(duel, 0, -1, 0, EAST);
    const e = run(duel, 0.5, { boost: true });
    const [hit] = hits(e, { target: 1 });
    expect(hit).toMatchObject({ weapon: 'spikes', flank });
    const scale = RIGS.juggernaut.spikeScale[flank ? 'flank' : 'front'];
    expect(hit!.damage).toBe(bodyCheckDamage(hit!.speed, 11, 16) + Math.round(spikeDamage(hit!.speed) * scale));
    // Only a nose-to-nose ram meets the Rammer's own spikes.
    expect(hits(e, { target: 0, weapon: 'spikes' })).toHaveLength(flank ? 0 : 1);
  });

  it("the Rammer's spikes keep the standard bonus wherever they land", () => {
    for (const heading of [0, EAST]) {
      const { duel, puppet } = setup('gladiator', [3, 0, WEST]);
      place(duel, 0, -1, 0, heading);
      puppet.command = { boost: true };
      const [hit] = hits(run(duel, 0.5), { target: 0 });
      expect(hit!.damage).toBe(bodyCheckDamage(hit!.speed, 10, 11) + spikeDamage(hit!.speed));
      expect(hit!.flank).toBe(false);
    }
  });

  it('gives no spike bonus when reversing or being hit from behind', () => {
    // Rear end of the Juggernaut slides into the enemy.
    const { duel } = setup('juggernaut', [3, 0, 0]);
    place(duel, 0, 0, 0, WEST);
    shove(duel, 0, 12, 0);
    const e = run(duel, 0.5);
    expect(hits(e, { target: 1 })).not.toHaveLength(0);
    expect(hits(e, { weapon: 'spikes' })).toHaveLength(0);
  });

  it('a boost into the wall hurts once and capped', () => {
    const { duel } = setup('gladiator', [-10, 0, 0]);
    place(duel, 0, 10, 0, EAST);
    const e = run(duel, 2, (i) => ({ move: { x: 1, z: 0 }, boost: i === 0 }));
    const w = hits(e, { weapon: 'wall' });
    expect(w).toHaveLength(1);
    expect(w[0]!.damage).toBe(14);
  });
});

describe('blade', () => {
  it('hits once per slash and respects its cooldown under mashing', () => {
    const { duel } = setup('gladiator', [2.6, 0, 0]);
    place(duel, 0, 0, 0, EAST);
    const e = run(duel, 0.5, { attack: true });
    expect(hits(e, { weapon: 'blade' })).toHaveLength(1);
    expect(hits(e, { weapon: 'blade' })[0]!.damage).toBe(BLADE.damage);
    const all = [...e, ...run(duel, 3.3, { attack: true })];
    // 3.8 s of mashing: starts at 0, 1.25, 2.5 and 3.75.
    expect(all.filter((x) => x.type === 'slash')).toHaveLength(4);
  });

  it('winds up first, and cannot reach behind or beyond 3.2 m', () => {
    const { duel } = setup('gladiator', [2.6, 0, 0]);
    place(duel, 0, 0, 0, EAST);
    expect(hits(run(duel, 0.09, { attack: true }))).toHaveLength(0);
    for (const at of [[-2.6, 0, 0], [4.6, 0, 0]] as [number, number, number][]) {
      const s = setup('gladiator', at);
      place(s.duel, 0, 0, 0, EAST);
      expect(hits(run(s.duel, 0.5, { attack: true }))).toHaveLength(0);
    }
  });
});

describe('cannon', () => {
  const firing = { aim: EAST, fire: true };

  it('empties eight shots, reloads for 1.5 s by itself, then fires again', () => {
    const { duel } = setup('gunner', [7, 0, 0]);
    place(duel, 0, -4, 0, EAST);
    const spend = run(duel, 0.32 * 7 + 0.1, firing);
    expect(spend.filter((e) => e.type === 'shot')).toHaveLength(8);
    expect(spend.filter((e) => e.type === 'reload')).toHaveLength(1);
    expect(duel.player.ammo).toBe(0);
    expect(run(duel, 1.35, firing).filter((e) => e.type === 'shot')).toHaveLength(0);
    expect(run(duel, 0.2, firing).filter((e) => e.type === 'shot').length).toBeGreaterThan(0);
  });

  it('each shot damages once and never tunnels, even at point-blank range', () => {
    for (const x of [2.2, 6, 11]) {
      const { duel } = setup('gunner', [x, 0, 0]);
      place(duel, 0, 0, 0, EAST);
      const e = run(duel, 1, (i) => (i === 0 ? firing : {}));
      expect(hits(e, { weapon: 'cannon' })).toHaveLength(1);
      expect(hits(e)[0]!.damage).toBe(CANNON.damage);
    }
  });

  it('a tap fires one auto-aimed shot, or explains why not', () => {
    const near = setup('gunner', [5, 5, 0]);
    place(near.duel, 0, 0, 0, WEST);
    const e = run(near.duel, 1, (i) => ({ attack: i === 0 }));
    expect(e.filter((x) => x.type === 'shot')).toHaveLength(1);
    expect(hits(e, { weapon: 'cannon' })).toHaveLength(1);
    // The tap aimed itself, so it hits softer than a shot aimed by hand.
    expect(hits(e, { weapon: 'cannon' })[0]!.damage).toBe(CANNON.tapDamage);
    expect(CANNON.tapDamage).toBeLessThan(CANNON.damage);
    const far = setup('gunner', [12, 0, 0]);
    place(far.duel, 0, -12, 0, EAST);
    const f = run(far.duel, 0.5, (i) => ({ attack: i === 0 }));
    expect(f.filter((x) => x.type === 'shot')).toHaveLength(0);
    expect(f.filter((x) => x.type === 'denied')).toHaveLength(1);
  });

  it('shots expire at 14 m', () => {
    const { duel } = setup('gunner', [12, 0, 0]);
    place(duel, 0, -12, 0, EAST);
    expect(hits(run(duel, 1.5, (i) => (i === 0 ? firing : {})))).toHaveLength(0);
    expect(duel.projectiles).toHaveLength(0);
  });
});

describe('match flow', () => {
  it('counts down with frozen robots and starts at full health and charge', () => {
    const duel = new Duel('gladiator', { seed: 3 });
    const e = run(duel, 2.9, { move: { x: 1, z: 0 }, boost: true, attack: true });
    expect(e.filter((x) => x.type === 'count').map((x) => (x as { value: number }).value)).toEqual([3, 2, 1]);
    expect(duel.phase).toBe('countdown');
    expect(duel.player.pos.x).toBeCloseTo(-7);
    run(duel, 0.2);
    expect(duel.phase).toBe('fight');
    expect(duel.player.hp).toBe(110);
    expect(duel.player.boostCooldown).toBe(0);
    expect(duel.player.slashCooldown).toBe(0);
  });

  it('simultaneous destruction is a draw', () => {
    const { duel } = setup('gladiator', [3, 0, WEST]);
    place(duel, 0, 0, 0, EAST);
    duel.player.hp = 1;
    duel.foe.hp = 1;
    const e = run(duel, 0.5, { boost: true });
    expect(e.filter((x) => x.type === 'ko')).toHaveLength(2);
    expect(duel.result?.winner).toBeNull();
    expect(duel.result?.finalHit[0]).not.toBeNull();
    expect(duel.result?.finalHit[1]).not.toBeNull();
  });

  it('ends at zero health, freezes the result and reports it once', () => {
    const { duel } = setup('gladiator', [2.6, 0, 0]);
    place(duel, 0, 0, 0, EAST);
    duel.foe.hp = 20;
    const e = run(duel, 4, (i) => ({ attack: i % 5 === 0 }));
    expect(e.filter((x) => x.type === 'result')).toHaveLength(1);
    expect(duel.phase).toBe('over');
    expect(duel.result).toMatchObject({ winner: 0, by: 'knockout' });
    expect(duel.result!.taken[1].blade).toEqual({ hits: 1, damage: BLADE.damage });
    expect(duel.result!.time).toBeLessThan(0.5);
  });

  it('overtime warns at 60 s, burns 8 HP/s outside and decides by 90 s', () => {
    const { duel } = setup('gladiator', [2, 0, 0]);
    place(duel, 0, -2, 0, EAST);
    const early = run(duel, 59.9);
    expect(early.filter((e) => e.type === 'overtime')).toHaveLength(0);
    expect(run(duel, 0.2).filter((e) => e.type === 'overtime')).toHaveLength(1);
    run(duel, 27.5);
    place(duel, 0, -9, 0, EAST);
    const hp = duel.player.hp;
    run(duel, 1);
    expect(hp - duel.player.hp).toBeCloseTo(8, 0);
    run(duel, 4);
    expect(duel.result).toMatchObject({ winner: 1, by: 'decision' });
    expect(duel.result!.time).toBeCloseTo(90, 1);
  });

  it('equal health percentage at time is a draw', () => {
    const { duel } = setup('gladiator', [1.5, 0, 0]);
    place(duel, 0, -1.5, 0, EAST);
    run(duel, 92);
    expect(duel.result).toMatchObject({ winner: null, by: 'decision' });
  });

  it('a rematch shares nothing with the previous fight', () => {
    const first = new Duel('gunner', { seed: 9, countdown: 0 });
    run(first, 6, { aim: EAST, fire: true, move: { x: 1, z: 0 } });
    expect(first.player.ammo).toBeLessThan(CANNON.magazine);
    first.dispose();
    const second = new Duel('gunner', { seed: 9, countdown: 0 });
    expect(second.time).toBe(0);
    expect(second.player.hp).toBe(RIGS.gunner.hp);
    expect(second.foe.hp).toBe(RIGS.rammer.hp);
    expect(second.player.ammo).toBe(CANNON.magazine);
    expect(second.projectiles).toHaveLength(0);
    expect(second.result).toBeNull();
    second.dispose();
    for (let i = 0; i < 10; i++) {
      const d = new Duel('gladiator', { seed: i });
      run(d, 0.5);
      d.dispose();
      d.dispose();
    }
  });
});

describe('the Rammer', () => {
  it('warns for 0.65 s, never steers a committed charge, then leaves an opening', () => {
    const duel = new Duel('gladiator', { seed: 4, countdown: 0 });
    let warned = 0;
    let recovering = 0;
    let charges = 0;
    let lastHeading: number | null = null;
    for (let i = 0; i < 60 * 20 && charges < 3; i++) {
      // Keep the player moving but out of reach so the charge plays out.
      const a = i / 50;
      duel.step({ ...idleCommand(), move: { x: Math.cos(a), z: Math.sin(a) } });
      duel.player.hp = 110;
      const foe = duel.foe;
      const started = duel.drainEvents().some((e) => e.type === 'boost' && e.robot === 1);
      if (started) {
        charges++;
        expect(warned).toBeGreaterThanOrEqual(0.65 - 2 * SIM.dt);
        expect(foe.chargeLine === null || foe.intent === 'charge').toBe(true);
        lastHeading = null;
      }
      if (foe.intent === 'telegraph' || foe.intent === 'locked') {
        warned += SIM.dt;
        expect(foe.chargeLine).not.toBeNull();
      } else if (!started) warned = 0;
      if ((foe.intent === 'locked' || foe.boosting) && foe.stagger <= 0) {
        if (lastHeading !== null) expect(Math.abs(foe.heading - lastHeading)).toBeLessThan(0.05);
        lastHeading = foe.heading;
      } else lastHeading = null;
      if (foe.intent === 'recover') recovering += SIM.dt;
    }
    expect(charges).toBe(3);
    expect(recovering).toBeGreaterThan(1);
  });

  it.each(PLAYER_RIGS)('always reaches a verdict against an idle %s', (rig) => {
    for (let seed = 1; seed <= 3; seed++) {
      const duel = new Duel(rig, { seed, countdown: 0 });
      run(duel, 92);
      expect(duel.phase).toBe('over');
      expect(duel.result!.winner).toBe(1);
      duel.dispose();
    }
  });
});
