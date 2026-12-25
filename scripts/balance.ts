// Headless balance check: scripted drivers of varying skill against the Rammer.
// It guides tuning. It does not replace a human playtest.
import { CANNON, PLAYER_RIGS, RIGS, SIM, type PlayerRigId } from '../src/config/tuning';
import { idleCommand, type Command } from '../src/sim/drive';
import { Duel } from '../src/sim/duel';
import { forward, headingOf, makeRng, wrapAngle, type Vec2 } from '../src/sim/math';
import { initPhysics } from '../src/sim/physics';
import { clampInside, insideMargin } from '../src/sim/rules';

type Bot = (d: Duel, rng: () => number, mem: Record<string, number>) => Command;

const toward = (d: Duel, p: Vec2, power = 1): Vec2 => {
  const x = p.x - d.player.pos.x;
  const z = p.z - d.player.pos.z;
  const l = Math.hypot(x, z) || 1;
  return { x: (x / l) * power, z: (z / l) * power };
};
const range = (d: Duel) => Math.hypot(d.foe.pos.x - d.player.pos.x, d.foe.pos.z - d.player.pos.z);

function useWeapon(d: Duel, cmd: Command, skill: number, rng: () => number): void {
  const p = d.player;
  if (p.actions[0]?.kind === 'slash') {
    const b = Math.abs(Duel.bearing(p, d.foe.pos));
    if (range(d) < 3.6 && b < 1.3 && p.slashCooldown <= 0 && rng() < 0.05 + skill * 0.3) cmd.attack = true;
  } else if (p.actions[0]?.kind === 'gun') {
    if (p.find('cannon')!.cooldown <= 0 && p.find('cannon')!.reload <= 0 && range(d) < CANNON.range && rng() < 0.05 + skill * 0.25) cmd.attack = true;
  }
}

/** Drives circles round the enemy with the trigger held. Should not be a free win. */
const circler: Bot = (d, rng) => {
  const cmd = idleCommand();
  const a = headingOf(d.player.pos.x - d.foe.pos.x, d.player.pos.z - d.foe.pos.z) + 0.6;
  const f = forward(a);
  const r = d.player.actions[0]?.kind === 'gun' ? 7 : 3.2;
  cmd.move = toward(d, clampInside({ x: d.foe.pos.x + f.x * r, z: d.foe.pos.z + f.z * r }, 1.6, d.zone));
  useWeapon(d, cmd, 1, rng);
  return cmd;
};

/** Chases where the enemy was 0.35 s ago with a wandering thumb, and mistimes attacks. */
const novice: Bot = (d, rng, mem) => {
  const cmd = idleCommand();
  mem.t = (mem.t ?? 0) + 1;
  const slot = mem.t % 21;
  const seen = { x: mem[`x${slot}`] ?? d.foe.pos.x, z: mem[`z${slot}`] ?? d.foe.pos.z };
  mem[`x${slot}`] = d.foe.pos.x;
  mem[`z${slot}`] = d.foe.pos.z;
  if (mem.t % 24 === 1) mem.wander = (rng() - 0.5) * 2;
  const h = headingOf(seen.x - d.player.pos.x, seen.z - d.player.pos.z) + (mem.wander ?? 0);
  cmd.move = forward(h);
  cmd.boost = rng() < 0.008;
  const p = d.player;
  const near = Math.hypot(seen.x - p.pos.x, seen.z - p.pos.z);
  if (p.actions[0]?.kind === 'slash' && near < 4.6 && rng() < 0.03) cmd.attack = true;
  if (p.actions[0]?.kind === 'gun' && rng() < 0.035) cmd.attack = true;
  return cmd;
};

/** Reads the chevrons with human-ish delay, sidesteps, then punishes the recovery. */
const dodger = (react: number): Bot => (d, rng, mem) => {
  const cmd = idleCommand();
  const foe = d.foe;
  const p = d.player;
  const danger = foe.intent === 'telegraph' || foe.intent === 'locked' || foe.intent === 'charge';
  mem.seen = danger ? (mem.seen ?? 0) + SIM.dt : 0;
  if (danger && mem.seen > react) {
    const f = forward(foe.chargeLine?.heading ?? foe.heading);
    const side = (p.pos.x - foe.pos.x) * f.z - (p.pos.z - foe.pos.z) * f.x;
    if (!mem.side || mem.seen < react + 0.03) mem.side = side >= 0 ? 1 : -1;
    const lateral = { x: f.z * mem.side, z: -f.x * mem.side };
    const goal = { x: p.pos.x + lateral.x * 4, z: p.pos.z + lateral.z * 4 };
    if (insideMargin(goal, d.zone) < 0.5) mem.side *= -1;
    cmd.move = toward(d, goal);
    if (Math.abs(side) < 2 && Math.abs(wrapAngle(headingOf(cmd.move.x, cmd.move.z) - p.heading)) < 0.5) cmd.boost = true;
  } else {
    mem.side = 0;
    const r = range(d);
    const keep = p.actions[0]?.kind === 'gun' ? 8 : 0;
    cmd.move = r > keep ? toward(d, foe.pos) : toward(d, { x: 2 * p.pos.x - foe.pos.x, z: 2 * p.pos.z - foe.pos.z }, 0.6);
    const b = Math.abs(Duel.bearing(p, foe.pos));
    if (p.actions[0]?.kind === 'handbrake') {
      if (b > 0.7) cmd.hold = true;
      if (b < 0.2 && r > 3 && r < 6) cmd.boost = true;
    }
  }
  useWeapon(d, cmd, 0.4, rng);
  return cmd;
};

/** Gunner that aims by hand: leads the target, with a lagging, slightly shaky thumb. */
const marksman = (react: number): Bot => {
  const drive = dodger(react);
  return (d, rng, mem) => {
    const cmd = drive(d, rng, mem);
    cmd.attack = false;
    mem.n = (mem.n ?? 0) + 1;
    if (mem.n % 10 === 1) {
      const t = range(d) / CANNON.speed;
      const x = d.foe.pos.x + d.foe.vel.x * t - d.player.pos.x;
      const z = d.foe.pos.z + d.foe.vel.z * t - d.player.pos.z;
      mem.aim = headingOf(x, z) + (rng() - 0.5) * 0.3;
    }
    cmd.aim = mem.aim ?? 0;
    cmd.fire = range(d) < CANNON.range;
    return cmd;
  };
};

/** Juggernaut that steps aside, then goes round to the side instead of meeting the nose. */
const flanker = (react: number): Bot => {
  const drive = dodger(react);
  return (d, rng, mem) => {
    const cmd = drive(d, rng, mem);
    const foe = d.foe;
    if (foe.intent === 'telegraph' || foe.intent === 'locked' || foe.intent === 'charge') return cmd;
    const f = forward(foe.heading);
    const dx = d.player.pos.x - foe.pos.x;
    const dz = d.player.pos.z - foe.pos.z;
    const r = Math.hypot(dx, dz) || 1;
    if ((dx * f.x + dz * f.z) / r < 0.5) return cmd;
    // In front of the spikes: circle toward the nearer flank first.
    const side = dx * f.z - dz * f.x >= 0 ? 1 : -1;
    cmd.boost = false;
    cmd.hold = false;
    cmd.move = toward(d, clampInside({ x: foe.pos.x + f.z * side * 4.5, z: foe.pos.z - f.x * side * 4.5 }, 1.6, d.zone));
    return cmd;
  };
};

const bots: Record<string, Bot> = {
  novice, circler, 'dodger .45s': dodger(0.45), 'dodger .25s': dodger(0.25),
};
const extra: Partial<Record<PlayerRigId, Record<string, Bot>>> = {
  juggernaut: { 'flanker .45s': flanker(0.45), 'flanker .25s': flanker(0.25) },
  gunner: { 'aimed .45s': marksman(0.45), 'aimed .25s': marksman(0.25) },
};

export function run(rig: PlayerRigId, bot: Bot, seed: number) {
  const d = new Duel(rig, { seed, countdown: 0 });
  const rng = makeRng(seed * 7 + 3);
  const mem: Record<string, number> = {};
  let walls = 0;
  let charges = 0;
  let landed = 0;
  let clashes = 0;
  let flanks = 0;
  while (d.phase !== 'over') {
    d.step(bot(d, rng, mem));
    for (const e of d.drainEvents()) {
      if (e.type === 'boost' && e.robot === 1) charges++;
      if (e.type === 'hit' && e.hit.target === 1 && e.hit.weapon === 'wall') walls++;
      if (e.type === 'hit' && e.hit.target === 0 && e.hit.weapon === 'spikes') landed++;
      if (e.type === 'hit' && e.hit.target === 1 && e.hit.weapon === 'spikes') {
        if (e.hit.side === 'front') clashes++;
        else flanks++;
      }
    }
  }
  const r = d.result!;
  d.dispose();
  return { ...r, walls, charges, landed, clashes, flanks };
}

await initPhysics();
const N = 40;
const only = process.argv[2];
console.log('rig         driver        win  draw  median s  hp left  charges  landed  wall crashes  front rams  flank rams');
for (const rig of PLAYER_RIGS.filter((r) => !only || r === only)) {
  for (const [name, bot] of Object.entries({ ...bots, ...extra[rig] })) {
    const rs = Array.from({ length: N }, (_, i) => run(rig, bot, i + 1));
    const avg = (f: (r: (typeof rs)[number]) => number) => rs.reduce((s, r) => s + f(r), 0) / N;
    const times = rs.map((r) => r.time).sort((a, b) => a - b);
    console.log(
      rig.padEnd(11), name.padEnd(12),
      `${Math.round(avg((r) => (r.winner === 0 ? 100 : 0)))}%`.padStart(5),
      `${Math.round(avg((r) => (r.winner === null ? 100 : 0)))}%`.padStart(5),
      times[N >> 1]!.toFixed(1).padStart(8),
      `${((avg((r) => r.hp[0]) / RIGS[rig].hp) * 100).toFixed(0)}%`.padStart(9),
      avg((r) => r.charges).toFixed(1).padStart(8),
      avg((r) => r.landed).toFixed(1).padStart(7),
      avg((r) => r.walls).toFixed(1).padStart(8),
      avg((r) => r.clashes).toFixed(1).padStart(14), avg((r) => r.flanks).toFixed(1).padStart(11),
    );
  }
}
