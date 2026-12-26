import { describe, expect, it } from 'vitest';
import { buildCommand, screenToWorld, type DesktopState } from '../src/input/commander';
import { TouchController, applyDeadZone } from '../src/input/touch';

const desk: DesktopState = { keyX: 0, keyY: 0, boostEdge: false, main: { edge: false, down: false }, other: { edge: false, down: false }, aim: null };
type Kind = 'slash' | 'handbrake' | 'gun' | 'shove' | 'none';

function pad(kind: Kind = 'slash', other: Kind = 'none') {
  const t = new TouchController();
  t.setKinds(kind, other);
  t.layout = {
    width: 800, height: 360, inset: { left: 20, right: 20, top: 0, bottom: 0 },
    primary: { x: 720, y: 290, r: 38 }, second: { x: 668, y: 230, r: 32 }, boost: { x: 625, y: 315, r: 30 },
  };
  return t;
}

describe('multi-pointer ownership', () => {
  it('lifting the attack thumb never releases the stick, and vice versa', () => {
    const t = pad();
    t.down(1, 150, 200, 0);
    t.move(1, 206, 200);
    t.down(2, 720, 290, 10);
    expect(t.sample(20)).toMatchObject({ primary: { edge: true, held: true } });
    t.up(2);
    let s = t.sample(40);
    expect(s.stick.x).toBeCloseTo(1);
    expect(s.primary.held).toBe(false);
    t.down(3, 720, 290, 50);
    t.up(1);
    s = t.sample(70);
    expect(s.stick).toEqual({ x: 0, y: 0 });
    expect(s.primary.held).toBe(true);
  });

  it('boost works while steering and holding the primary', () => {
    const t = pad('handbrake');
    t.down(1, 150, 200, 0);
    t.move(1, 150, 140);
    t.down(2, 720, 290, 1);
    t.down(3, 625, 315, 2);
    expect(t.activeCount).toBe(3);
    const cmd = buildCommand(['handbrake', 'none'], t.sample(3), desk, [0, 0]);
    expect(cmd).toMatchObject({ boost: true, hold: true });
    expect(cmd.move.z).toBeLessThan(-0.9);
    t.up(3);
    expect(buildCommand(['handbrake', 'none'], t.sample(5), desk, [0, 0])).toMatchObject({ boost: false, hold: true });
  });

  it('edges are delivered to exactly one step', () => {
    const t = pad();
    t.down(2, 720, 290, 0);
    t.up(2);
    expect(t.sample(6).primary.edge).toBe(true);
    expect(t.sample(7).primary.edge).toBe(false);
  });

  it('a second finger on the left cannot steal the stick', () => {
    const t = pad();
    t.down(1, 150, 200, 0);
    expect(t.down(2, 100, 100, 1)).toBe(false);
    t.up(2);
    expect(t.stick?.id).toBe(1);
  });

  it('a tap that outlasts the hold delay between two frames still fires, and a real hold adds no extra shot', () => {
    const t = pad('gun');
    t.down(2, 720, 290, 0);
    t.sample(170);
    t.up(2);
    expect(t.sample(220).primary.gunTap).toBe(true);
    t.down(2, 720, 290, 300);
    expect(t.sample(500).primary.gunFire).toBe(true);
    t.up(2);
    expect(t.sample(520).primary.gunTap).toBe(false);
  });

  it('cancel and clear release everything without firing', () => {
    const t = pad('gun');
    t.down(1, 150, 200, 0);
    t.down(2, 720, 290, 0);
    t.cancel(2);
    expect(t.sample(1).primary.gunTap).toBe(false);
    t.down(3, 625, 315, 2);
    t.clear();
    expect(t.activeCount).toBe(0);
    expect(t.sample(3)).toMatchObject({ boostEdge: false, primary: { edge: false, held: false } });
    // Late events from forgotten pointers are harmless.
    t.move(1, 0, 0);
    t.up(1);
    expect(t.sample(5).stick).toEqual({ x: 0, y: 0 });
  });
});

describe('two action buttons', () => {
  it('each keeps its own finger, and lifting one leaves the other alone', () => {
    const t = pad('gun', 'shove');
    t.down(1, 150, 200, 0);
    t.move(1, 206, 200);
    t.down(2, 720, 290, 0);
    t.move(2, 760, 290);
    t.down(3, 668, 230, 0);
    expect(t.activeCount).toBe(3);
    const cmd = buildCommand(['gun', 'shove'], t.sample(300), desk, [0, 0]);
    expect(cmd).toMatchObject({ fire: true, attack: false, second: { attack: true, fire: false } });
    expect(cmd.aim).toBeCloseTo(Math.PI / 2);
    t.up(3);
    expect(buildCommand(['gun', 'shove'], t.sample(320), desk, [0, 0])).toMatchObject({ fire: true, second: { attack: false } });
    t.up(2);
    expect(t.sample(340).stick.x).toBeCloseTo(1);
  });

  it('two guns aim separately', () => {
    const t = pad('gun', 'gun');
    t.down(2, 720, 290, 0);
    t.move(2, 760, 290);
    t.down(3, 668, 230, 0);
    t.move(3, 628, 230);
    const cmd = buildCommand(['gun', 'gun'], t.sample(300), desk, [0, 0]);
    expect(cmd.aim).toBeCloseTo(Math.PI / 2);
    expect(cmd.second!.aim).toBeCloseTo(-Math.PI / 2);
  });

  it('a rig without a second action ignores that spot', () => {
    const t = pad('slash');
    expect(t.down(3, 668, 230, 0)).toBe(false);
  });

  it('the real layout gives every button its own centre', () => {
    const t = pad('slash', 'gun');
    t.layout = {
      ...t.layout, width: 640,
      primary: { x: 576, y: 298, r: 38 }, second: { x: 508, y: 230, r: 32 }, boost: { x: 490, y: 312, r: 30 },
    };
    t.down(1, 576, 298, 0);
    t.down(2, 508, 230, 0);
    t.down(3, 490, 312, 0);
    expect(t.buttons[0].press?.id).toBe(1);
    expect(t.buttons[1].press?.id).toBe(2);
    expect(t.boostDown).toBe(true);
  });
});

describe('boost touch area', () => {
  it('accepts a near miss but never takes touches from the primary button', () => {
    // Real spacing from the stylesheet at 640 x 360.
    const real = { primary: { x: 576, y: 298, r: 38 }, boost: { x: 490, y: 312, r: 30 } };
    const press = (x: number, y: number) => {
      const t = pad();
      t.layout = { ...t.layout, width: 640, ...real };
      t.down(1, x, y, 0);
      return t.boostDown ? 'boost' : t.buttons[0].press ? 'primary' : 'none';
    };
    expect(press(490, 312 - 48)).toBe('boost');
    expect(press(490 - 48, 312)).toBe('boost');
    for (let a = 0; a < 360; a += 10) {
      const r = 38 * 1.27;
      expect(press(576 + Math.cos(a) * r, 298 + Math.sin(a) * r)).toBe('primary');
    }
  });
});

describe('stick', () => {
  it('has a 12% dead zone and reaches full power', () => {
    expect(applyDeadZone(0.11, 0)).toEqual({ x: 0, y: 0 });
    expect(applyDeadZone(1, 0).x).toBeCloseTo(1);
    expect(applyDeadZone(3, 4)).toEqual({ x: 0.6, y: 0.8 });
  });
  it('keeps its base on screen and starts neutral near an edge', () => {
    const t = pad();
    t.down(1, 2, 358, 0);
    expect(t.stick!.baseX).toBeGreaterThanOrEqual(76);
    expect(t.stick!.baseY).toBeLessThanOrEqual(304);
    expect(t.sample(1).stick).toEqual({ x: 0, y: 0 });
  });
  it('maps screen directions onto the floor', () => {
    expect(screenToWorld(1, 0)).toEqual({ x: 1, z: 0 });
    expect(screenToWorld(0, -1).z).toBeCloseTo(-1);
    const d = screenToWorld(Math.SQRT1_2, -Math.SQRT1_2);
    expect(Math.hypot(d.x, d.z)).toBeCloseTo(1);
    expect(Math.abs(d.z)).toBeGreaterThan(Math.abs(d.x));
  });
});

describe('gun gestures', () => {
  it('a quick tap requests one auto-aimed shot', () => {
    const t = pad('gun');
    t.down(2, 720, 290, 0);
    expect(buildCommand(['gun', 'none'], t.sample(50), desk, [0, 0])).toMatchObject({ attack: false, fire: false });
    t.up(2);
    expect(buildCommand(['gun', 'none'], t.sample(100), desk, [0, 0])).toMatchObject({ attack: true, fire: false });
    expect(buildCommand(['gun', 'none'], t.sample(110), desk, [0, 0]).attack).toBe(false);
  });
  it('a drag shows aim at once and fires after a short hold', () => {
    const t = pad('gun');
    t.down(2, 720, 290, 0);
    t.move(2, 760, 290);
    const early = buildCommand(['gun', 'none'], t.sample(60), desk, [0, 0]);
    expect(early.aim).toBeCloseTo(Math.PI / 2);
    expect(early.fire).toBe(false);
    expect(buildCommand(['gun', 'none'], t.sample(200), desk, [0, 0]).fire).toBe(true);
    t.up(2);
    expect(buildCommand(['gun', 'none'], t.sample(301), desk, [0, 0])).toMatchObject({ aim: null, fire: false, attack: false });
  });
});
