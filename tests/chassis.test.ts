import { beforeAll, describe, expect, it } from 'vitest';
import { CHASSIS_IDS, PART_RULES, STOCK, fitRig, powerLimit, type Fitting, type PartId } from '../src/config/parts';
import { RIGS } from '../src/config/tuning';
import { place as fit, sellFitted, takeOff, type Loadout } from '../src/run/garage';
import { idleCommand, stepDrive, type DriveState } from '../src/sim/drive';
import { initPhysics } from '../src/sim/physics';
import { place, run, setup } from './helpers';

beforeAll(initPhysics);

const on = (part: PartId, mount: Fitting['mount']): Fitting => ({ part, mount });
const rolling = (o: Partial<DriveState> = {}): DriveState => ({ heading: 0, vx: 0, vz: 0, omega: 0, stagger: 0, boosting: false, wall: null, ...o });

/** Drive one chassis for a while and report where its speed ends up. */
function drive(fittings: Fitting[], from: DriveState, seconds: number, move = { x: 0, z: 0 }): DriveState {
  const rig = fitRig('gladiator', [...STOCK.gladiator, ...fittings]);
  let s = from;
  for (let i = 0; i < seconds * 60; i++) s = { ...s, ...stepDrive(s, { ...idleCommand(), move }, rig, 1 / 60) };
  return s;
}

describe('wheels and engines', () => {
  it('drift tyres keep sliding where grip tyres hold, and grip tyres ignore oil', () => {
    const slide = rolling({ vx: 8 });
    const left = (f: Fitting[], slip = false) => Math.abs(drive(f, { ...slide, slip }, 0.2).vx);
    expect(left([on('drifters', 'wheels')])).toBeGreaterThan(left([]) * 1.4);
    expect(left([on('grips', 'wheels')])).toBeLessThan(left([]) * 0.5);
    expect(left([], true)).toBeGreaterThan(left([]) * 1.25);
    expect(left([on('grips', 'wheels')], true)).toBe(left([on('grips', 'wheels')]));
  });

  it('the tug motor picks up faster, the turbo slower but recharges boost sooner', () => {
    const north = { x: 0, z: 1 };
    const after = (f: Fitting[]) => drive(f, rolling(), 0.25, north).vz;
    expect(after([on('torque', 'engine')])).toBeGreaterThan(after([]) * 1.5);
    expect(after([on('turbo', 'engine')])).toBeLessThan(after([]));
    expect(fitRig('gladiator', [on('turbo', 'engine')]).boost.cooldown).toBeCloseTo(RIGS.gladiator.boost.cooldown * 0.67, 2);
  });

  it('tracks barely move when shoved', () => {
    const shoved = (extra: Fitting[]) => {
      const { duel, puppet } = setup('gladiator', [2.4, 0, -Math.PI / 2], {
        playerFittings: [...STOCK.gladiator, ...extra], enemies: [{ id: 'bruiser', hp: 100, parts: [on('piston', 'front')] }],
      });
      place(duel, 0, 0, 0, Math.PI / 2);
      puppet.command = { attack: true };
      let far = 0;
      run(duel, 0.6, () => {
        far = Math.min(far, duel.player.pos.x);
        return {};
      });
      return -far;
    };
    expect(shoved([])).toBeGreaterThan(1);
    expect(shoved([on('tracks', 'wheels')])).toBeLessThan(shoved([]) * 0.6);
  });

  it('a generator lifts the power limit, and cannot be pulled out from under what it feeds', () => {
    const heavy: Loadout = {
      hp: 50, spares: [], broken: [], scrap: 0,
      fittings: [on('cannon', 'roof'), on('saw', 'left'), on('saw', 'right'), on('mines', 'rear'), on('generator', 'engine')],
    };
    expect(powerLimit(heavy.fittings)).toBe(PART_RULES.powerCapacity + PART_RULES.generatorPower);
    for (const plan of [takeOff(heavy, 'engine'), sellFitted(heavy, 'engine'), fit('gladiator', heavy, 'turbo', 'engine')]) {
      expect(plan.ok).toBe(false);
    }
    expect(takeOff(heavy, 'left').ok).toBe(true);
  });

  it('nothing can hit them, and a plain chassis is exactly the listed rig', () => {
    const { duel } = setup('gladiator', undefined, { playerFittings: [...STOCK.gladiator, ...CHASSIS_IDS.slice(0, 1).map((p) => on(p, 'wheels'))], wear: true });
    expect(duel.player.parts.map((p) => p.part)).toEqual(['swing']);
    expect(fitRig('gladiator', STOCK.gladiator)).toEqual(RIGS.gladiator);
  });
});
