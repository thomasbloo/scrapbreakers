// Headless runs with scripted drivers. Guides tuning only.
//   run-balance.ts <rig> [runs] [level] [driver]    whole runs, up to the end of the last chapter
//   run-balance.ts <rig> each [fights] [n,n]     every encounter on its own, at full health: stock gear in the first chapter, an improved weapon and one more part after it
import { rulesOf } from '../src/config/levels';
import { CHAPTERS, LAST } from '../src/config/chapters';
import { STOCK, type Fitting } from '../src/config/parts';
import { stepsFor } from '../src/config/upgrades';
import { championKit, usageOf } from '../src/run/champion';
import { RUN } from '../src/config/run';
import { BLADE, CANNON, CRANE_AI, SIM, type PlayerRigId } from '../src/config/tuning';
import { encounterName, specsFor, type Encounter } from '../src/run/encounters';
import { Run } from '../src/run/run';
import { steerClear } from '../src/sim/ai';
import { idleCommand, type Command } from '../src/sim/drive';
import { Duel, type DuelOptions } from '../src/sim/duel';
import { forward, headingOf, makeRng, wrapAngle, type Vec2 } from '../src/sim/math';
import { initPhysics } from '../src/sim/physics';
import { clampInside, insideMargin } from '../src/sim/rules';

/** `keep` holds fire unless the part it wants is safe. */
interface Skill { react: number; aimError: number; dodge: boolean; press: number; keep?: boolean; /** Works round shielded and dangerous noses. */ flank?: boolean }
const DRIVERS: Record<string, Skill> = {
  clumsy: { react: 0.6, aimError: 0.9, dodge: false, press: 0.04 },
  learner: { react: 0.5, aimError: 0.45, dodge: true, press: 0.1 },
  practised: { react: 0.3, aimError: 0.2, dodge: true, press: 0.25 },
  flanker: { react: 0.3, aimError: 0.2, dodge: true, press: 0.25, flank: true },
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
    let goal: Vec2 = foe.intent === 'flee' ? { x: foe.pos.x + f.x * r * 0.5, z: foe.pos.z + f.z * r * 0.5 } : foe.pos;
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
      else if (gun && r < 7 && foe.intent !== 'flee') goal = { x: p.pos.x + dx, z: p.pos.z + dz };
    }
    // Fire and chains: back off until it is over, sideways out of a flame.
    if (skill.dodge && ['spinwarn', 'whirl'].includes(foe.intent) && r < 6.5) {
      goal = { x: p.pos.x + dx + f.z * 0.6 * r, z: p.pos.z + dz - f.x * 0.6 * r };
      urgent = r < 3.8;
    } else if (skill.dodge && ['ignite', 'burn'].includes(foe.intent) && r < 6 && dx * f.x + dz * f.z > 0) {
      const s = lateral >= 0 ? 1 : -1;
      goal = { x: p.pos.x + f.z * s * 4 + dx * 0.5, z: p.pos.z - f.x * s * 4 + dz * 0.5 };
      urgent = r < 4;
    }
    // Shoves, aim lines and the intake: step across, or run from the pull.
    const f0 = foe.intent;
    if (skill.dodge && (f0 === 'windup' || f0 === 'aimlock' || f0 === 'fire' || f0 === 'intake' || f0 === 'suck')) {
      const s = lateral >= 0 ? 1 : -1;
      goal = { x: p.pos.x + f.z * s * 4 + dx * 0.4, z: p.pos.z - f.x * s * 4 + dz * 0.4 };
      urgent = f0 === 'suck' && r < 5;
    }
    // Marked spots: out of the circle, and a boost against the pull once the magnet is down.
    const over = skill.dodge ? d.drops.find((x) => !(x.down && x.kind === 'wreck') && x.age > skill.react
      && Math.hypot(p.pos.x - x.pos.x, p.pos.z - x.pos.z) < (x.kind === 'magnet' ? CRANE_AI.pullRange + 0.6 : x.radius + 1.8)) : undefined;
    if (over) {
      const [ox, oz] = [p.pos.x - over.pos.x, p.pos.z - over.pos.z];
      const l = Math.hypot(ox, oz) || 1;
      goal = l > 0.3 ? { x: p.pos.x + (ox / l) * 5, z: p.pos.z + (oz / l) * 5 } : { x: p.pos.x + forward(p.heading).x * 5, z: p.pos.z + forward(p.heading).z * 5 };
      if (insideMargin(goal, d.zone) < 0.5) goal = { x: p.pos.x - (oz / l) * 5, z: p.pos.z + (ox / l) * 5 };
      urgent = over.kind === 'magnet' && over.down;
    }
    const nose = ['harvester', 'bulwark', 'torch'].includes(d.foe.rig.id);
    const melee = p.actions[0]?.kind !== 'gun';
    if (skill.flank && nose && melee && !lane) {
      // Work round to a side, just outside its hull, then turn in on it.
      const s = lateral >= 0 ? 1 : -1;
      const beside = Math.abs(lateral) > d.foe.rig.half.x + 0.9 && Math.abs(dx * f.x + dz * f.z) < 2;
      const reach = p.rig.spikes ? 5.5 : 3;
      if (!beside || r < (p.rig.spikes ? 3 : 1.5)) goal = { x: foe.pos.x + f.z * s * reach - f.x, z: foe.pos.z - f.x * s * reach - f.z };
      const inCone = (f0 === 'intake' || f0 === 'suck') && dx * f.x + dz * f.z > 0 && Math.abs(lateral) < r * 0.6;
      if (inCone) {
        goal = { x: p.pos.x + f.z * s * 5, z: p.pos.z - f.x * s * 5 };
        urgent = true;
      }
    }
    // With a salvaged saw: once close to a target that is not charging, keep that side on it.
    const saw = p.parts.find((x) => x.part === 'saw');
    if (saw && !lane && !cutting && r < 4.5 && p.actions[0]?.kind !== 'gun') {
      const s = saw.mount === 'left' ? -1 : 1;
      const u = { x: -dx / r, z: -dz / r };
      const lean = Math.max(-1, Math.min(1.2, (r - 1.9) / 1.6));
      goal = { x: p.pos.x + (u.z * s + u.x * lean) * 4, z: p.pos.z + (-u.x * s + u.z * lean) * 4 };
    }
    const layer = p.actions[0]?.kind === 'magnet';
    let turnAway = false;
    if (layer && !lane && !cutting && !urgent && foe.intent !== 'flee') {
      // Close in, turn tail, boost, and pull whoever follows over what was left behind.
      turnAway = r < 6.5;
      const s = lateral >= 0 ? 1 : -1;
      const swing = (r - 4.6) * 0.8;
      goal = { x: p.pos.x + (dz * s - dx * swing) / r * 4, z: p.pos.z + (-dx * s - dz * swing) / r * 4 };
    }
    goal = clampInside(goal, 1.4, d.zone);
    const h = headingOf(goal.x - p.pos.x, goal.z - p.pos.z) + wander;
    cmd.move = forward(h);
    const bearing = Math.abs(wrapAngle(headingOf(-dx, -dz) - p.heading));
    cmd.boost = p.boostCooldown <= 0 && (urgent ? rng() < 0.3 : (p.rig.spikes || foe.intent === 'flee') && bearing < 0.35 && r > 3 && r < 6.5 && rng() < skill.press);
    if (p.actions[0]?.kind === 'slash') cmd.attack = r < BLADE.reach + 0.8 && bearing < 1.3 && rng() < skill.press;
    if (p.actions[0]?.kind === 'gun' && r < CANNON.range) {
      const lead = foe.intent === 'flee' ? r / CANNON.speed : 0;
      cmd.aim = headingOf(-dx + d.foe.vel.x * lead, -dz + d.foe.vel.z * lead) + wander * 0.35;
      cmd.fire = true;
    }
    if (layer) {
      const n = forward(p.heading);
      if (turnAway && p.boostCooldown <= 0 && (n.x * dx + n.z * dz) / r > -0.4 && insideMargin({ x: p.pos.x + n.x * 7.5, z: p.pos.z + n.z * 7.5 }, d.zone) > 0) cmd.boost = true;
      cmd.attack = r < 7.5 && rng() < skill.press
        && d.mines.filter((m) => m.owner === 0 && m.age > 0.5 && Math.hypot(m.pos.x - p.pos.x, m.pos.z - p.pos.z) < 8).length >= 2;
    }
    if (p.actions[0]?.kind === 'handbrake') cmd.hold = !lane && bearing > 1.2 && !(skill.dodge && ['spinwarn', 'whirl', 'intake', 'suck', 'ignite', 'burn', 'windup', 'spinup', 'press'].includes(foe.intent));
    if (skill.keep) {
      // Wanted: the Sidewinder's saw, or the back half of a Rammer.
      const [ux, uz] = [dx * f.z - dz * f.x, dx * f.x + dz * f.z];
      const danger = d.foe.rig.id === 'sidewinder' ? ux < 0 && Math.abs(uz) < -ux * 1.6 : uz < 0 && Math.abs(ux) < -uz * 0.9;
      if (danger) {
        cmd.attack = false;
        cmd.fire = false;
      }
    }
    if (skill.dodge) steerClear(d, p, cmd, SIM.dt);
    return cmd;
  };
}

await initPhysics();
const rig = (process.argv[2] ?? 'gladiator') as PlayerRigId;
const each = process.argv[3] === 'each';
const N = Number(process.argv[each ? 4 : 3] ?? (each ? 16 : 24));
/** Whole runs only: difficulty from 0. */
const level = each ? 0 : Number(process.argv[4] ?? 0);
const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1]!.toFixed(0) : '-');

function fight(e: Encounter, n: number, seed: number, skill: Skill, extra: Partial<DuelOptions> = {}) {
  const d = new Duel(rig, {
    seed, countdown: 0, enemies: specsFor(e, n), freeForAll: e.freeForAll, arena: e.arena, attackers: n >= RUN.pairsFrom ? 2 : 1, goal: e.goal, ...extra,
  });
  const drive = makeDriver(skill, makeRng(seed * 13 + 5));
  while (d.phase !== 'over') {
    d.step(drive(d));
    d.drainEvents();
  }
  const r = d.result!;
  d.dispose();
  return r;
}

if (each) {
  const extra: Partial<DuelOptions> = { tune: { level: 1, path: null, tough: false }, playerFittings: [...STOCK[rig], ...([{ part: 'saw', mount: 'left' }, { part: 'afterburner', mount: 'rear' }] as Fitting[]).filter((f) => !STOCK[rig].some((s) => s.mount === f.mount))] };
  const { encountersFor } = await import('../src/run/encounters');
  const only = process.argv[5] ? process.argv[5].split(',').map(Number) : Array.from({ length: LAST }, (_, i) => i + 1);
  for (const n of only) {
    // Line-ups differ by seed, so results are gathered per line-up.
    const met = new Map<string, Encounter[]>();
    for (let s = 1; s < 400; s++) {
      for (const e of encountersFor(s, n)) {
        const key = `${e.freeForAll ? '3-way' : encounterName(e)}`;
        const list = met.get(key) ?? [];
        if (list.length < N) met.set(key, [...list, e]);
      }
    }
    if (n === RUN.rivalFight || n === RUN.boss) {
      const { makeRival } = await import('../src/run/rival');
      const ids = n === RUN.boss ? ['harvester', 'cyclone'] as const : ['rammer', 'sidewinder', 'marksman', 'torch', 'bruiser', 'drone'] as const;
      for (const id of ids) {
        const rival = makeRival(id, STOCK[rig], null);
        if (rival) met.set(`Rival ${id}`, Array.from({ length: N }, (_, s) => encountersFor(s + 1, n, 0, [rival]).at(-1)!));
      }
    }
    for (const [key, list] of met) {
      for (const who of ['learner', 'practised', 'flanker']) {
        const secs: number[] = [];
        let wins = 0;
        const hurt: Record<string, number> = {};
        list.forEach((e, i) => {
          const kit = extra.playerFittings!;
          const now = e.foes[0]!.id === 'champion' ? { ...e, foes: e.foes.map((f) => ({ ...f, parts: championKit({}, kit) })) } : e;
          const r = fight(now, n, i * 31 + 31, DRIVERS[who]!, n > RUN.boss ? extra : {});
          secs.push(r.time);
          if (r.winner === 0) wins++;
          for (const [w, t] of Object.entries(r.taken[0])) hurt[w] = (hurt[w] ?? 0) + t.damage / list.length;
        });
        const by = Object.entries(hurt).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([w, x]) => `${w} ${x.toFixed(0)}`).join(', ');
        console.log(rig.padEnd(11), String(n), key.padEnd(24), who.padEnd(10), `${Math.round((wins / list.length) * 100)}%`.padStart(5), `${med(secs)} s`.padStart(6), ' hurt by', by);
      }
    }
  }
} else {
  for (const [name, skill] of Object.entries(DRIVERS).filter(([id]) => !process.argv[5] || id === process.argv[5])) {
    const reached: number[] = [];
    const scrap: number[] = [];
    const secs: number[] = [];
    let fought = 0;
    let lostParts = 0;
    const bosses = CHAPTERS.map(() => 0);
    for (let seed = 1; seed <= N; seed++) {
      const run = Run.start(rig, seed * 977, level);
      for (let guard = 0; guard < 400 && !run.over && run.state.fight <= LAST; guard++) {
        const s = run.state;
        if (s.phase === 'fight') {
          const r = fight(run.encounter, s.fight, seed * 31 + s.fight, skill, { playerHp: s.loadout.hp, playerFittings: s.loadout.fittings, mods: s.mods, tune: run.tune, wear: s.fight >= RUN.wearFrom, attackers: run.attackers, hurry: rulesOf(level).hurry });
          fought += 1;
          lostParts += r.lost.length;
          run.finishFight({ won: r.winner === 0, hp: r.hp[0], time: r.time, parts: r.salvage, lost: r.lost, escaped: r.by === 'escaped', used: usageOf(r.taken[1]) });
          if (run.state.phase === 'crown') bosses[s.fight / RUN.boss - 1]! += 1;
        } else if (s.phase === 'salvage') {
          run.choose(run.recommend());
          run.proceed();
        } else if (s.phase === 'crown') run.keepFighting();
        else if (s.phase === 'mods') run.takeMod(s.modOffers.find((m) => run.ready(m)) ?? s.modOffers[0]!);
        else if (s.phase === 'shop') {
          scrap.push(s.loadout.scrap);
          while (run.mendPart());
          while (run.loadout.hp < run.maxHp * 0.8 && run.repair());
          for (const step of stepsFor(rig, run.tune)) if (run.buyTune(step.id)) break;
          for (let i = 0; i < 3; i++) if (run.state.shop!.parts[i]) run.buyPart(i, run.bestSpot(run.state.shop!.parts[i]!));
          run.proceed();
        } else if (s.phase === 'route') {
          run.pick(seed % s.options.length);
          run.enter();
        }
      }
      reached.push(run.state.wins);
      secs.push(run.state.time);
    }
    const past = (n: number) => `${Math.round((reached.filter((w) => w >= n).length / N) * 100)}%`.padStart(5);
    console.log(rig.padEnd(11), name.padEnd(10), 'won at least', [1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16, 18].map((n) => `${n}:${past(n)}`).join(' '), `bosses ${bosses.map((b) => `${Math.round((b / N) * 100)}%`).join(' ')}`, ` fighting ${med(secs)} s`, ` scrap at shops ${med(scrap)}`, ` own parts lost per fight ${(lostParts / fought).toFixed(2)}`);
  }
}
