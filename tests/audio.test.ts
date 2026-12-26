import { beforeAll, describe, expect, it } from 'vitest';
import { Cues } from '../src/audio/cues';
import { listen } from '../src/audio/engine';
import { SOUNDS } from '../src/audio/synth';
import { Duel, type SimEvent } from '../src/sim/duel';
import { initPhysics } from '../src/sim/physics';
import { place, run, setup, shove } from './helpers';

beforeAll(() => initPhysics());

describe('the running engine', () => {
  it('rises with speed and with a boost, squeals in a slide and stops with the wreck', () => {
    const { duel } = setup('magpie', [13, 9, 0]);
    place(duel, 0, -9, 4, Math.PI / 2);
    const still = listen(duel.player)!;
    run(duel, 0.8, { move: { x: 1, z: 0 } });
    const rolling = listen(duel.player)!;
    expect(rolling.rev).toBeGreaterThan(still.rev + 0.5);
    expect(rolling.squeal).toBe(0);
    run(duel, 0.3, { move: { x: 0, z: -1 } });
    expect(listen(duel.player)!.squeal).toBeGreaterThan(0.2);
    run(duel, 0.05, { move: { x: 0, z: -1 }, boost: true });
    expect(listen(duel.player)!.load).toBe(1);
    duel.player.hp = 0;
    expect(listen(duel.player)).toBeNull();
  });

  it('a wall scrape is heard, and heavier rigs sound lower', () => {
    const { duel } = setup('gladiator', [-12, -9, 0]);
    place(duel, 0, -9, 9, Math.PI / 2 - 0.4);
    let loudest = 0;
    run(duel, 0.9, () => {
      loudest = Math.max(loudest, listen(duel.player)!.scrape);
      return { move: { x: Math.cos(0.4), z: Math.sin(0.4) } };
    });
    expect(loudest).toBeGreaterThan(0.5);
    expect(listen(setup('juggernaut').duel.player)!.pitch).toBeLessThan(listen(setup('gunner').duel.player)!.pitch);
  });
});

describe('sound and vibration cues', () => {
  it('a hit you take is heard from its own side and felt, harder for a harder hit', () => {
    const buzz = [6, 14].map((speed) => {
      const { duel } = setup('gladiator', [2.8, 0, -Math.PI / 2]);
      place(duel, 0, 0, 0, Math.PI);
      shove(duel, 1, -speed, 0);
      let mine: SimEvent[] = [];
      for (let i = 0; i < 40 && !mine.length; i++) mine = run(duel, 1 / 60).filter((e) => e.type === 'hit' && e.hit.target === 0);
      const r = new Cues().read(mine, duel);
      expect(r.sounds.some((s) => ['thump', 'clang'].includes(s.sound) && s.pan > 0)).toBe(true);
      return r.buzz.reduce((a, b) => a + b, 0);
    });
    expect(buzz[0]).toBeGreaterThan(0);
    expect(buzz[1]).toBeGreaterThan(buzz[0]!);
  });

  it('an opponent sounds each stage of its attack once', () => {
    const duel = new Duel('gladiator', { countdown: 0 });
    const cues = new Cues();
    const heard: string[] = [];
    let charges = 0;
    let was = '';
    for (let i = 0; i < 60 * 12; i++) {
      const events = run(duel, 1 / 60);
      if (duel.foe.intent === 'locked' && was !== 'locked') charges++;
      was = duel.foe.intent;
      heard.push(...cues.read(events, duel).sounds.map((s) => s.sound));
    }
    expect(charges).toBeGreaterThan(1);
    expect(heard.filter((s) => s === 'danger')).toHaveLength(charges);
    expect(heard.every((s) => s in SOUNDS)).toBe(true);
    duel.dispose();
  });

  it('the closing ring is heard without shaking the phone for its whole length', () => {
    const { duel } = setup('gladiator');
    const zone = { type: 'hit', hit: { target: 0, source: null, weapon: 'zone', damage: 4, point: { x: 0, z: 0 } } } as never;
    expect(new Cues().read([zone], duel).buzz).toEqual([]);
  });
});
