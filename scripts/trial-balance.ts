// Headless three-fight trials with scripted drivers. Guides tuning only.
import { TRIAL, type EnemyId } from '../src/config/parts';
import { BLADE, CANNON, PLAYER_RIGS, SIM, type PlayerRigId } from '../src/config/tuning';
import { Trial, type Choice, type TrialPhase } from '../src/run/trial';
import { idleCommand, type Command } from '../src/sim/drive';
import { Duel } from '../src/sim/duel';
import { forward, headingOf, makeRng, wrapAngle, type Vec2 } from '../src/sim/math';
import { initPhysics } from '../src/sim/physics';
import { clampInside, insideMargin } from '../src/sim/rules';

/** `keep` holds fire unless the part it wants is safe. */
interface Skill { react: number; aimError: number; dodge: boolean; press: number; keep?: boolean }
const DRIVERS: Record<string, Skill> = {
  clumsy: { react: 0.6, aimError: 0.9, dodge: false, press: 0.04 },
  learner: { react: 0.5, aimError: 0.45, dodge: true, press: 0.1 },
  practised: { react: 0.3, aimError: 0.2, dodge: true, press: 0.25 },
  keeper: { react: 0.3, aimError: 0.2, dodge: true, press: 0.25, keep: true },
};

/** Drives from what it saw `react` seconds ago, with a wandering thumb. */
function makeDriver(skill: Skill, rng: () => number) {
  const seen: { pos: Vec2; heading: number; intent: string }[] = [];
  let wander = 0;
  let side = 0;
  let n = 0;
  return (d: Duel): Command => {
    const cmd = idleCommand();
    const p = d.player;
    seen.push({ pos: { ...d.foe.pos }, heading: d.foe.heading, intent: d.foe.intent });
    if (seen.length > skill.react / SIM.dt) seen.shift();
    const foe = seen[0]!;
    if (n++ % 25 === 0) wander = (rng() - 0.5) * 2 * skill.aimError;
    const f = forward(foe.heading);
    const dx = p.pos.x - foe.pos.x;
    const dz = p.pos.z - foe.pos.z;
    const r = Math.hypot(dx, dz) || 1;
    const lateral = dx * f.z - dz * f.x; // positive on the enemy's left
    const lane = ['telegraph', 'locked', 'charge'].includes(foe.intent);
    const cutting = ['spinup', 'press'].includes(foe.intent);
    let goal: Vec2 = foe.pos;
    let urgent = false;
    if (skill.dodge && lane) {
      side ||= lateral >= 0 ? 1 : -1;
      goal = { x: p.pos.x + f.z * side * 4, z: p.pos.z - f.x * side * 4 };
      if (insideMargin(goal, d.zone) < 0.5) side *= -1;
      urgent = Math.abs(lateral) < 1.8 && r < 9;
    } else {
      side = 0;
      const gun = p.actions[0]?.kind === 'gun';
      if (skill.dodge && cutting) goal = gun ? { x: p.pos.x + dx, z: p.pos.z + dz } : { x: foe.pos.x + f.z * 2.4 - f.x, z: foe.pos.z - f.x * 2.4 - f.z };
      else if (gun && r < 7) goal = { x: p.pos.x + dx, z: p.pos.z + dz };
    }
    // With a salvaged saw: once close to a target that is not charging, keep that side on it.
    const saw = p.parts.find((x) => x.part === 'saw');
    if (saw && !lane && !cutting && r < 4.5 && p.actions[0]?.kind !== 'gun') {
      const s = saw.mount === 'left' ? -1 : 1;
      const u = { x: -dx / r, z: -dz / r };
      const lean = Math.max(-1, Math.min(1.2, (r - 1.9) / 1.6));
      goal = { x: p.pos.x + (u.z * s + u.x * lean) * 4, z: p.pos.z + (-u.x * s + u.z * lean) * 4 };
    }
    goal = clampInside(goal, 1.4, d.zone);
    const h = headingOf(goal.x - p.pos.x, goal.z - p.pos.z) + wander;
    cmd.move = forward(h);
    const bearing = Math.abs(wrapAngle(headingOf(-dx, -dz) - p.heading));
    cmd.boost = p.boostCooldown <= 0 && (urgent ? rng() < 0.3 : p.rig.spikes && bearing < 0.35 && r > 3 && r < 6.5 && rng() < skill.press);
    if (p.actions[0]?.kind === 'slash') cmd.attack = r < BLADE.reach + 0.8 && bearing < 1.3 && rng() < skill.press;
    if (p.actions[0]?.kind === 'gun' && r < CANNON.range) {
      cmd.aim = headingOf(-dx, -dz) + wander * 0.35;
      cmd.fire = true;
    }
    if (p.actions[0]?.kind === 'handbrake') cmd.hold = !lane && bearing > 1.2;
    if (skill.keep) {
      // Wanted: the Sidewinder's saw, or the back half of a Rammer.
      const [ux, uz] = [dx * f.z - dz * f.x, dx * f.x + dz * f.z];
      const danger = d.foe.rig.id === 'sidewinder' ? ux < 0 && Math.abs(uz) < -ux * 1.6 : uz < 0 && Math.abs(ux) < -uz * 0.9;
      if (danger) {
        cmd.attack = false;
        cmd.fire = false;
      }
    }
    return cmd;
  };
}

await initPhysics();
const N = 40;
const only = process.argv[2];
console.log('rig         driver      trial won   reach 2  reach 3   fight seconds        hull % after     parts saved  part to fit  saw dealt/taken');
for (const rig of PLAYER_RIGS.filter((x) => !only || x === only)) {
  for (const [name, skill] of Object.entries(DRIVERS)) {
    const won = [0, 0, 0];
    const secs: number[][] = [[], [], []];
    const hull: number[][] = [[], [], []];
    let saved = 0;
    let stops = 0;
    let useful = 0;
    let wins = 0;
    let sawOut = 0;
    let sawIn = 0;
    for (let seed = 1; seed <= N; seed++) {
      const rng = makeRng(seed * 13 + 5);
      const t = new Trial(rig, seed);
      while (t.phase === 'fight') {
        const id: EnemyId = t.enemy;
        const d = new Duel(rig as PlayerRigId, {
          seed: seed * 31 + t.index, countdown: 0, enemyRig: id, enemyHp: TRIAL.hp[id], salvage: true,
          enemyParts: t.enemyParts[t.index], playerHp: t.loadout.hp, playerFittings: t.loadout.fittings,
        });
        const drive = makeDriver(skill, rng);
        while (d.phase !== 'over') {
          d.step(drive(d));
          d.drainEvents();
        }
        const res = d.result!;
        const i = t.index;
        secs[i]!.push(res.time);
        sawOut += res.taken[1].saw?.damage ?? 0;
        sawIn += res.taken[0].saw?.damage ?? 0;
        if (res.winner === 0) {
          won[i]!++;
          wins++;
          saved += res.salvage.filter((s) => s.intact).length / res.salvage.length;
          hull[i]!.push((res.hp[0] / d.player.rig.hp) * 100);
        }
        t.finishFight({ won: res.winner === 0, hp: res.hp[0], time: res.time, parts: res.salvage });
        d.dispose();
        if ((t.phase as TrialPhase) === 'salvage') {
          stops++;
          if (t.offers.some((o) => o.kind === 'part')) useful++;
          const c: Choice = t.recommend();
          t.choose(c);
          t.advance();
        }
      }
    }
    const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1]!.toFixed(0) : '-');
    console.log(
      rig.padEnd(11), name.padEnd(11), `${Math.round((won[2]! / N) * 100)}%`.padStart(8),
      `${Math.round((won[0]! / N) * 100)}%`.padStart(9), `${Math.round((won[1]! / N) * 100)}%`.padStart(8),
      `   ${secs.map(med).join(' / ')}`.padEnd(22), hull.map(med).join(' / ').padEnd(18),
      `${Math.round((saved / Math.max(1, wins)) * 100)}%`.padStart(6),
      `${Math.round((useful / Math.max(1, stops)) * 100)}%`.padStart(11),
      `   ${(sawOut / N).toFixed(0)} / ${(sawIn / N).toFixed(0)}`,
    );
  }
}
