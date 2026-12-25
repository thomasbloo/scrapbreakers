import {
  ENEMY_LOADOUTS, PARTS, PREFERENCE, STOCK, TRIAL, fitRig, type EnemyId, type Fitting, type Mount, type PartId,
} from '../config/parts';
import { RIGS, type PlayerRigId, type RigDef } from '../config/tuning';
import { makeRng } from '../sim/math';
import { place, store, type Loadout, type Plan } from './garage';

export type { Loadout } from './garage';

export type Offer =
  | { kind: 'part'; part: PartId }
  | { kind: 'scrap'; amount: number }
  | { kind: 'repair'; hp: number };

export type Choice =
  | { kind: 'part'; part: PartId; mount: Mount | 'store' }
  | { kind: 'scrap' }
  | { kind: 'repair' };

export type TrialPhase = 'fight' | 'salvage' | 'won' | 'lost';

export interface FightReport {
  won: boolean;
  hp: number;
  time: number;
  /** Enemy equipment as it stood at the instant of the knockout. */
  parts: { part: PartId; intact: boolean }[];
}

/**
 * Three fights on one hull. Pure bookkeeping with no DOM, physics or clock, so
 * every reward rule can be tested directly.
 */
export class Trial {
  index = 0;
  phase: TrialPhase = 'fight';
  loadout: Loadout;
  totalTime = 0;
  victories = 0;
  /** Parts broken in the last fight, shown so the player learns what it cost. */
  broken: PartId[] = [];
  offers: Offer[] = [];
  choice: Choice | null = null;
  /** What each enemy will turn up with, settled at the start. */
  readonly enemyParts: Fitting[][];
  /** Every state since the last fight, newest last. Undo walks back through it. */
  private history: { loadout: Loadout; choice: Choice | null }[] = [];

  constructor(readonly rig: PlayerRigId, seed = 1) {
    const rng = makeRng(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)]!;
    this.enemyParts = TRIAL.fights.map((id) => pick(ENEMY_LOADOUTS[id]));
    const own = STOCK[rig].map((f) => f.part);
    const spares = [pick(TRIAL.crate.filter((p) => !own.includes(p)))];
    this.loadout = { hp: RIGS[rig].hp, fittings: STOCK[rig], spares, scrap: 0 };
  }

  get enemy(): EnemyId { return TRIAL.fights[this.index]!; }
  get next(): EnemyId | null { return TRIAL.fights[this.index + 1] ?? null; }
  get maxHp(): number { return RIGS[this.rig].hp; }
  get fitted(): RigDef { return fitRig(this.rig, this.loadout.fittings); }
  get canUndo(): boolean { return this.phase === 'salvage' && this.history.length > 0; }

  /** Settle a fight. A second report for the same fight is ignored, so nothing pays twice. */
  finishFight(report: FightReport): boolean {
    if (this.phase !== 'fight') return false;
    this.totalTime += report.time;
    if (!report.won) {
      this.phase = 'lost';
      this.loadout = { ...this.loadout, hp: report.hp };
      return true;
    }
    this.victories += 1;
    const healed = Math.min(this.maxHp, report.hp + this.maxHp * TRIAL.healOnWin);
    this.loadout = { ...this.loadout, hp: healed };
    this.broken = report.parts.filter((p) => !p.intact).map((p) => p.part);
    this.choice = null;
    this.history = [];
    if (!this.next) {
      this.phase = 'won';
      return true;
    }
    this.phase = 'salvage';
    this.offers = this.makeOffers(report.parts.filter((p) => p.intact).map((p) => p.part));
    return true;
  }

  private makeOffers(intact: PartId[]): Offer[] {
    const offers: Offer[] = intact.map((part) => ({ kind: 'part', part }));
    // Nothing to take away: a basic repair stands in, so breaking everything is never a dead end.
    if (!intact.some((part) => this.spots(part).some((s) => s.plan.ok))) {
      offers.push({ kind: 'repair', hp: Math.round(this.maxHp * TRIAL.repair) });
    }
    offers.push({ kind: 'scrap', amount: TRIAL.scrap });
    return offers;
  }

  /** Everywhere a part could go right now, storage last, with the reason when it cannot. */
  spots(part: PartId): { mount: Mount | 'store'; plan: Plan }[] {
    return [
      ...PARTS[part].mounts.map((mount) => ({ mount, plan: place(this.rig, this.loadout, part, mount) })),
      { mount: 'store' as const, plan: store(this.loadout, part) },
    ];
  }

  /** The one-tap suggestion. Never pushes anything off the rig. */
  recommend(): Choice {
    const has = (kind: Offer['kind'], part?: PartId) => this.offers.some((o) => o.kind === kind && (o.kind !== 'part' || o.part === part));
    const wanted = PREFERENCE[this.rig].filter((part) => has('part', part));
    for (const part of wanted) {
      const spot = this.spots(part).find((s) => s.mount !== 'store' && s.plan.ok && !s.plan.displaced);
      if (spot) return { kind: 'part', part, mount: spot.mount };
    }
    if (has('repair') && this.loadout.hp < this.maxHp) return { kind: 'repair' };
    const owned = [...this.loadout.spares, ...this.loadout.fittings.map((f) => f.part)];
    const fresh = wanted.find((part) => !owned.includes(part));
    if (fresh && store(this.loadout, fresh).ok) return { kind: 'part', part: fresh, mount: 'store' };
    return { kind: 'scrap' };
  }

  /** What a reward would do to the loadout, or why it cannot be taken. */
  plan(choice: Choice): Plan {
    const refuse = (reason: string): Plan => ({ ok: false, reason, remove: null });
    if (this.phase !== 'salvage') return refuse('Not now.');
    const l = this.loadout;
    if (choice.kind === 'scrap') return { ok: true, displaced: null, loadout: { ...l, scrap: l.scrap + TRIAL.scrap } };
    const offer = this.offers.find((o) => o.kind === choice.kind && (o.kind !== 'part' || (choice.kind === 'part' && o.part === choice.part)));
    if (!offer) return refuse('Not on offer.');
    if (offer.kind === 'repair') return { ok: true, displaced: null, loadout: { ...l, hp: Math.min(this.maxHp, l.hp + offer.hp) } };
    if (choice.kind !== 'part') return refuse('Not on offer.');
    return choice.mount === 'store' ? store(l, choice.part) : place(this.rig, l, choice.part, choice.mount);
  }

  /** Commit one reward. Choosing again without undoing is refused. */
  choose(choice: Choice): boolean {
    if (this.choice) return false;
    return this.commit(this.plan(choice), choice);
  }

  /** Commit a change made in the garage. */
  edit(plan: Plan): boolean {
    return this.phase === 'salvage' && this.commit(plan, this.choice);
  }

  private commit(plan: Plan, choice: Choice | null): boolean {
    if (!plan.ok) return false;
    this.history.push({ loadout: this.loadout, choice: this.choice });
    this.loadout = plan.loadout;
    this.choice = choice;
    return true;
  }

  /** Take back the latest step, whether that was the reward or a garage change. */
  undo(): boolean {
    if (!this.canUndo) return false;
    const last = this.history.pop()!;
    this.loadout = last.loadout;
    this.choice = last.choice;
    return true;
  }

  /** Start line of the next bout. Needs a settled choice. */
  advance(): boolean {
    if (this.phase !== 'salvage' || !this.choice) return false;
    this.index += 1;
    this.phase = 'fight';
    this.history = [];
    this.choice = null;
    this.offers = [];
    return true;
  }
}
