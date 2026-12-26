import type { ArenaId } from '../config/arenas';
import { CHAPTERS, LAST, chapterOf, endsChapter } from '../config/chapters';
import { CARGO, ENEMY_LOADOUTS, PARTS, type Fitting, type Mount } from '../config/parts';
import { RUN, THREAT, type Tier } from '../config/run';
import { FIRST_BOSSES, RIGS, isBoss, type EnemyId, type Goal } from '../config/tuning';
import { rulesOf } from '../config/levels';
import { TEMPER_IDS, hasTemper, type Temper } from '../config/tempers';
import { lesson, rivalFight, type Rival } from './rival';
import type { EnemySpec } from '../sim/duel';
import { makeRng } from '../sim/math';

export interface Encounter {
  foes: { id: EnemyId; parts: Fitting[]; /** Mounts with your parts on them: this one beat you before. */ stolen?: Mount[]; temper?: Temper; /** What a rival knows of your dodging. */ habit?: number; /** You beat it before, with this. */ scar?: Rival['scar'] }[];
  /** Everyone fights everyone. */
  freeForAll: boolean;
  arena: ArenaId;
  tier: Tier;
  /** A fight with a clock instead of a plain one. */
  goal?: Goal;
}

type Rng = () => number;
const pick = <T>(rng: Rng, list: readonly T[]): T => list[Math.floor(rng() * list.length)]!;

/** A separate stream for each decision, so one choice never disturbs another. */
export const stream = (seed: number, fight: number, topic: number): Rng =>
  makeRng((seed ^ Math.imul(fight, 0x9e3779b1) ^ Math.imul(topic, 0x85ebca6b)) >>> 0);

/** What may be bolted on as well at higher levels. All of it works without a driver's help. */
const SPARE_GEAR: Fitting[] = [
  { part: 'saw', mount: 'left' }, { part: 'saw', mount: 'right' }, { part: 'plate', mount: 'left' }, { part: 'plate', mount: 'right' }, { part: 'coil', mount: 'roof' },
];

function addGear(rng: Rng, kit: Fitting[]): Fitting[] {
  const free = SPARE_GEAR.filter((x) => !kit.some((f) => f.mount === x.mount || f.part === x.part));
  return free.length ? [...kit, pick(rng, free)] : kit;
}

function meet(rng: Rng, ids: EnemyId[], tier: Tier, arena: ArenaId, freeForAll = false): Encounter {
  // A train is one opponent in three pieces, each with its own gear.
  if (ids[0] === 'roadtrain') return { tier, arena, freeForAll, foes: [{ id: 'roadtrain', parts: ENEMY_LOADOUTS.roadtrain[0]! }, ...ENEMY_LOADOUTS.trailer.map((parts) => ({ id: 'trailer' as const, parts }))] };
  const alone = ids.length === 1;
  return {
    tier, arena, freeForAll,
    foes: ids.map((id, i) => {
      // Two drones should not be twins.
      const options = ENEMY_LOADOUTS[id];
      const twin = ids.slice(0, i).filter((x) => x === id).length;
      const kit = id === 'drone' ? options[twin % options.length]! : pick(rng, options);
      // In a group each machine shows one target, so the floor stays readable.
      return { id, parts: alone || isBoss(id) ? kit : kit.slice(0, 1) };
    }),
  };
}

/** Everyone meets one of two bosses first. */
const bossOf = (seed: number, fight: number, from: EnemyId[] = FIRST_BOSSES): EnemyId => pick(stream(seed, fight, 3), from);

/** The choices on the road to a given fight. The same seed always deals the same ones. */
export function encountersFor(seed: number, fight: number, level = 0, rivals: readonly Rival[] = []): Encounter[] {
  const plain = deal(seed, fight);
  // Two may be waiting in the same place. The one with your parts comes first.
  for (const r of [...rivals].reverse()) {
    if (rivalFight(r) !== fight) continue;
    const at = plain.length - 1;
    const { id, parts, stolen, habit, scar } = r;
    plain[at] = { ...plain[at]!, foes: [{ id, parts, stolen, ...(habit && { habit }), ...(scar && { scar, ...(hasTemper(id) && { temper: lesson(scar) }) }) }], freeForAll: false };
  }
  const rules = rulesOf(level);
  // Its own stream, so the road itself is the same at every level.
  const rng = stream(seed, fight, 4);
  const moods = stream(seed, fight, 7);
  return plain.map((e) => {
    // The first fight is for learning the dodge, against one that plays it straight.
    const foes = e.foes.map((f) => (fight > 1 && hasTemper(f.id) && !f.temper ? { ...f, temper: pick(moods, TEMPER_IDS) } : f));
    return { ...e, foes };
  }).map((e) => {
    if (e.tier === 'boss') {
      const room = e.foes.length < RUN.maxFoes && endsChapter(fight);
      return rules.escort && room ? { ...e, foes: [...e.foes, { id: 'drone' as const, parts: ENEMY_LOADOUTS.drone[0]! }] } : e;
    }
    return rules.extraPart && e.foes.length === 1 && !e.foes[0]!.stolen && !e.goal ? { ...e, foes: [{ ...e.foes[0]!, parts: addGear(rng, e.foes[0]!.parts) }] } : e;
  });
}

/** Where a fight may be held. Beyond the last chapter that is anywhere with something in it. */
const arenasFor = (fight: number): ArenaId[] => {
  const c = chapterOf(fight);
  return c !== null ? CHAPTERS[c]!.arenas : [...new Set(CHAPTERS.flatMap((x) => x.arenas))];
};

/** Hold out against a gang, or run down a Courier with something dear on its tail. */
function special(seed: number, fight: number): Encounter {
  const rng = stream(seed, fight, 5);
  const arena = pick(rng, arenasFor(fight));
  if (rng() < 0.5) return { ...meet(rng, ['courier'], 'standard', arena), foes: [{ id: 'courier', parts: [{ part: pick(rng, CARGO), mount: 'rear' }] }], goal: 'heist' };
  const gang = pick(rng, [['rammer', 'drone'], ['sidewinder', 'drone'], ['bruiser', 'drone'], ['drone', 'drone', 'drone']] as EnemyId[][]);
  return { ...meet(rng, gang, 'standard', arena), goal: 'survive' };
}

function deal(seed: number, fight: number): Encounter[] {
  const rng = stream(seed, fight, 1);
  const arenas = [...arenasFor(fight)].sort(() => rng() - 0.5);
  const [a, b] = arenas as [ArenaId, ArenaId];
  switch (fight) {
    case 1: return [meet(rng, ['rammer'], 'standard', 'yard')];
    case 2: {
      const met = (['sidewinder', 'marksman', 'torch'] as EnemyId[]).map((id) => ({ id, k: rng() })).sort((x, y) => x.k - y.k).slice(0, 2).map((x) => x.id);
      // Someone to hide from needs something to hide behind.
      const free = arenas.filter((x) => x !== 'containers');
      return met.map((id) => meet(rng, [id], 'standard', id === 'marksman' ? 'containers' : free.shift()!));
    }
    case 3: return [meet(rng, ['drone', 'drone'], 'standard', a), rng() < 0.5 ? meet(rng, ['mauler'], 'elite', b) : meet(rng, ['rammer', 'welder'], 'elite', b)];
    case 4: return [meet(rng, ['bruiser'], 'standard', 'pit'), special(seed, fight)];
    case 5: return [
      meet(rng, pick(rng, [['rammer', 'sidewinder'], ['rammer', 'marksman'], ['sidewinder', 'bruiser'], ['torch', 'rammer'], ['torch', 'sidewinder']] as EnemyId[][]), 'standard', a, true),
      rng() < 0.6 ? meet(rng, ['bulwark'], 'elite', b) : meet(rng, ['bruiser', 'welder'], 'elite', b),
    ];
    case RUN.boss: return [meet(rng, [bossOf(seed, fight)], 'boss', 'containers')];
    // The Foundry
    case 7: return [meet(rng, ['torch', 'drone'], 'standard', a), meet(rng, ['mauler'], 'elite', b)];
    case 8: return [meet(rng, pick(rng, [['bruiser', 'drone'], ['marksman', 'drone'], ['sidewinder', 'drone']] as EnemyId[][]), 'standard', a), special(seed, fight)];
    case 9: return [meet(rng, pick(rng, [['torch', 'mauler'], ['bruiser', 'sidewinder'], ['torch', 'bruiser']] as EnemyId[][]), 'standard', a, true), meet(rng, ['mauler', 'welder'], 'elite', b)];
    case 10: return [meet(rng, ['bruiser', 'rammer'], 'standard', 'pit'), meet(rng, ['bulwark'], 'elite', b)];
    case 11: return [meet(rng, ['drone', 'drone', 'drone'], 'standard', a), meet(rng, pick(rng, [['bulwark', 'marksman'], ['bulwark', 'torch']] as EnemyId[][]), 'elite', b)];
    case 12: return [meet(rng, ['crane'], 'boss', 'foundry')];
    // The Harbour
    case 13: return [meet(rng, ['sidewinder', 'marksman'], 'standard', 'harbour'), meet(rng, ['mauler', 'drone'], 'elite', b === 'harbour' ? a : b)];
    case 14: return [meet(rng, pick(rng, [['mauler', 'torch'], ['bulwark', 'sidewinder'], ['bruiser', 'marksman']] as EnemyId[][]), 'standard', a, true), special(seed, fight)];
    case 15: return [meet(rng, ['roadtrain'], 'boss', 'switchyard')];
    case 16: return [meet(rng, ['bruiser', 'torch'], 'standard', 'pit'), meet(rng, ['mauler', 'marksman'], 'elite', b)];
    case 17: return [
      meet(rng, pick(rng, [['rammer', 'sidewinder', 'torch'], ['bruiser', 'marksman', 'drone']] as EnemyId[][]), 'standard', a, true),
      meet(rng, pick(rng, [['bulwark', 'welder'], ['mauler', 'bruiser']] as EnemyId[][]), 'elite', b),
    ];
    case LAST: return [meet(rng, ['champion'], 'boss', 'grand')];
    default: return endless(rng, seed, fight, [a, b]);
  }
}

function endless(rng: Rng, seed: number, fight: number, [a, b]: [ArenaId, ArenaId]): Encounter[] {
  const past = fight - LAST;
  if (fight % RUN.championEvery === 0) {
    const guard: EnemyId[] = past < 6 ? ['drone'] : past < 12 ? [pick(rng, ['marksman', 'sidewinder'])] : ['marksman', 'drone'];
    const boss = bossOf(seed, fight, [...FIRST_BOSSES, 'crane', 'roadtrain']);
    return [meet(rng, [boss, ...(boss === 'roadtrain' ? [] : guard)], 'boss', boss === 'roadtrain' ? 'switchyard' : boss === 'crane' ? 'foundry' : pick(rng, ['containers', 'depot']))];
  }
  const budget = Math.min(10, 6 + Math.floor(past / 3));
  const team = (rivals = false): EnemyId[] => {
    const out: EnemyId[] = [];
    let left = budget;
    while (out.length < RUN.maxFoes && left > 0) {
      // One of each heavy at most, and never more than two of a kind.
      const pool = (Object.keys(THREAT) as EnemyId[]).filter((id) => !isBoss(id) && id !== 'courier' && THREAT[id] <= left
        // A Welder needs someone to look after.
        && (id !== 'welder' || (!rivals && out.length > 0 && !out.includes('welder')))
        && out.filter((x) => x === id).length < (THREAT[id] > 2 ? 1 : 2));
      if (!pool.length) break;
      const id = pick(rng, pool);
      out.push(id);
      left -= THREAT[id];
    }
    return out;
  };
  const gang = team();
  const rivals = team(true);
  while (rivals.length < 2) rivals.push('drone');
  const worth = (ids: EnemyId[]) => ids.reduce((s, id) => s + THREAT[id], 0);
  const tier = (ids: EnemyId[]): Tier => (worth(ids) >= 7 || ids.some((id) => THREAT[id] >= 4) ? 'elite' : 'standard');
  const pit = rng() < 0.3 && gang.length < 3;
  const plain = [meet(rng, gang, tier(gang), pit ? 'pit' : a), meet(rng, rivals, 'standard', b, true)];
  if (stream(seed, fight, 6)() < RUN.goalChance) plain[1] = special(seed, fight);
  return plain;
}

/** The opponents as the duel wants them. */
export function specsFor(e: Encounter, fight: number): EnemySpec[] {
  const climb = 1 + Math.max(0, fight - RUN.hpFrom) * RUN.hpStep;
  const group = e.foes.length > 1;
  return e.foes.map((f) => ({
    id: f.id, parts: f.parts, ...(f.stolen && { stolen: f.stolen }), ...(f.temper && { temper: f.temper }), ...(f.habit && { habit: f.habit }),
    hp: f.stolen ? Math.round(Math.max(RUN.rivalMinHp, RUN.hp[f.id] * RUN.rivalHp)) : Math.round(RUN.hp[f.id] * climb * (group && f.id !== 'drone' && !isBoss(f.id) ? RUN.groupHp : 1) * (e.goal === 'survive' ? RUN.surviveHp : 1)),
  }));
}

/** "Rammer and Marksman", "Two drones", "Three-way: ...". */
export function encounterName(e: Encounter): string {
  const count = new Map<EnemyId, number>();
  for (const f of e.foes) count.set(f.id, (count.get(f.id) ?? 0) + 1);
  if (e.goal === 'survive') return 'Hold out';
  if (e.foes[0]!.stolen) return `Rival ${RIGS[e.foes[0]!.id].name}`;
  if (e.foes[0]!.id === 'roadtrain') return RIGS.roadtrain.name;
  const words = [...count].map(([id, n]) => (n === 1 ? RIGS[id].name : `${n === 2 ? 'Two' : 'Three'} ${id === 'marksman' ? 'marksmen' : `${RIGS[id].name.toLowerCase()}s`}`));
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0]!;
}

/** Equipment worth looking at before a fight, without repeats. */
export function gearOf(e: Encounter): string {
  const parts = new Set(e.foes.flatMap((f) => f.parts.map((p) => p.part)).filter((p) => p !== 'drum'));
  return [...parts].map((p) => PARTS[p].name.toLowerCase()).join(', ');
}
