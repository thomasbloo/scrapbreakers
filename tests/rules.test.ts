import { describe, expect, it } from 'vitest';
import { bodyCheckDamage, clampInside, hitSide, insideMargin, spikeDamage, spikesBite, wallDamage, zoneScale } from '../src/sim/rules';

describe('damage formulas from the brief', () => {
  it('body checks ignore slow contact, scale with mass and cap at 25', () => {
    expect(bodyCheckDamage(2.99, 10, 16)).toBe(0);
    expect(bodyCheckDamage(-9, 10, 16)).toBe(0);
    expect(bodyCheckDamage(10, 10, 11)).toBe(Math.round(7 * 1.4 * 1.1));
    expect(bodyCheckDamage(10, 16, 11)).toBeLessThan(bodyCheckDamage(10, 11, 16));
    expect(bodyCheckDamage(40, 8, 16)).toBe(25);
  });
  it('spike bonus starts above 3 m/s and caps at 24', () => {
    expect(spikeDamage(3)).toBe(0);
    expect(spikeDamage(10)).toBe(16);
    expect(spikeDamage(30)).toBe(24);
  });
  it('wall crashes start above 7 m/s and cap at 14', () => {
    expect(wallDamage(7)).toBe(0);
    expect(wallDamage(10)).toBe(6);
    expect(wallDamage(30)).toBe(14);
  });
  it('spikes need the nose within 45 degrees and contact on the front face', () => {
    const ahead = { x: 0, z: 1 };
    expect(spikesBite(0, ahead, ahead)).toBe(true);
    expect(spikesBite(Math.PI, ahead, ahead)).toBe(false);
    expect(spikesBite(0.9, ahead, ahead)).toBe(false);
    expect(spikesBite(0, ahead, { x: 1, z: 0 })).toBe(false);
  });
  it('names the side that was hit', () => {
    const o = { x: 0, z: 0 };
    expect(hitSide(o, 0, { x: 0, z: 1.2 })).toBe('front');
    expect(hitSide(o, 0, { x: 0, z: -1.2 })).toBe('rear');
    expect(hitSide(o, 0, { x: 0.9, z: 0 })).toBe('left');
    expect(hitSide(o, 0, { x: -0.9, z: 0 })).toBe('right');
  });
});

describe('safe area', () => {
  it('is full until overtime begins to shrink, then never grows', () => {
    expect(zoneScale(0)).toBe(1);
    expect(zoneScale(60)).toBe(1);
    let last = 1;
    for (let t = 60; t <= 90; t += 0.5) {
      expect(zoneScale(t)).toBeLessThanOrEqual(last);
      last = zoneScale(t);
    }
    expect(last).toBeLessThan(0.2);
  });
  it('clampInside always lands inside, including the chamfered corners', () => {
    for (const scale of [1, 0.5, 0.2]) {
      for (const p of [{ x: 40, z: 40 }, { x: -15, z: 11 }, { x: 3, z: -50 }]) {
        expect(insideMargin(clampInside(p, 0.3, scale), scale)).toBeGreaterThanOrEqual(-1e-9);
      }
    }
  });
});
