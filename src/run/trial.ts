import {
  PARTS, PART_RULES, PREFERENCE, TRIAL, fitRig, freeMounts, powerUsed,
  type EnemyId, type Fitting, type Mount, type PartId,
} from '../config/parts';
import { RIGS, type PlayerRigId, type RigDef } from '../config/tuning';

export type Offer =
  | { kind: 'part'; part: PartId; mounts: Mount[]; blocked: string | null }
  | { kind: 'scrap'; amount: number }
  | { kind: 'repair'; hp: number };

export type Choice =
  | { kind: 'part'; part: PartId; mount: Mount }
  | { kind: 'scrap' }
  | { kind: 'repair' };

export interface Loadout { hp: number; fittings: Fitting[]; scrap: number }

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
  /** State before the current choice, which is what Undo restores. */
  private before: Loadout | null = null;

  constructor(readonly rig: PlayerRigId) {
    this.loadout = { hp: RIGS[rig].hp, fittings: [], scrap: 0 };
  }

  get enemy(): EnemyId { return TRIAL.fights[this.index]!; }
  get next(): EnemyId | null { return TRIAL.fights[this.index + 1] ?? null; }
  get maxHp(): number { return RIGS[this.rig].hp; }
  get fitted(): RigDef { return fitRig(RIGS[this.rig], this.loadout.fittings); }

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
    this.before = null;
    if (!this.next) {
      this.phase = 'won';
      return true;
    }
    this.offers = this.makeOffers(report.parts.filter((p) => p.intact).map((p) => p.part));
    this.phase = 'salvage';
    return true;
  }

  private makeOffers(intact: PartId[]): Offer[] {
    const parts = intact.map((part): Offer => {
      const mounts = freeMounts(this.rig, this.loadout.fittings, part);
      let blocked: string | null = null;
      if (!mounts.length) blocked = `Your ${PARTS[part].mounts[0]} mount is taken`;
      else if (!this.affordsPower(part)) blocked = 'Not enough power';
      return { kind: 'part', part, mounts, blocked };
    });
    const offers: Offer[] = [...parts];
    // Nothing left to fit: a basic repair stands in, so breaking everything is never a dead end.
    if (!parts.some((o) => o.kind === 'part' && !o.blocked)) {
      offers.push({ kind: 'repair', hp: Math.round(this.maxHp * TRIAL.repair) });
    }
    offers.push({ kind: 'scrap', amount: TRIAL.scrap });
    return offers;
  }

  private affordsPower(part: PartId): boolean {
    return powerUsed(this.rig, [...this.loadout.fittings, { part, mount: 'front' }]) <= PART_RULES.powerCapacity;
  }

  /** The one-tap suggestion. */
  recommend(): Choice {
    for (const id of PREFERENCE[this.rig]) {
      const o = this.offers.find((x) => x.kind === 'part' && x.part === id && !x.blocked);
      if (o?.kind === 'part') return { kind: 'part', part: id, mount: o.mounts[0]! };
    }
    const canRepair = this.offers.some((o) => o.kind === 'repair');
    return canRepair && this.loadout.hp < this.maxHp ? { kind: 'repair' } : { kind: 'scrap' };
  }

  /** What the loadout would become. Null when the choice is not allowed. */
  preview(choice: Choice): Loadout | null {
    const from = this.before ?? this.loadout;
    if (this.phase !== 'salvage') return null;
    if (choice.kind === 'scrap') return { ...from, scrap: from.scrap + TRIAL.scrap };
    if (choice.kind === 'repair') {
      const offer = this.offers.find((o) => o.kind === 'repair');
      return offer?.kind === 'repair' ? { ...from, hp: Math.min(this.maxHp, from.hp + offer.hp) } : null;
    }
    const offer = this.offers.find((o) => o.kind === 'part' && o.part === choice.part);
    if (offer?.kind !== 'part' || offer.blocked || !offer.mounts.includes(choice.mount)) return null;
    return { ...from, fittings: [...from.fittings, { part: choice.part, mount: choice.mount }] };
  }

  /** Commit one reward. Choosing again without undoing is refused. */
  choose(choice: Choice): boolean {
    if (this.choice) return false;
    const after = this.preview(choice);
    if (!after) return false;
    this.before = this.loadout;
    this.loadout = after;
    this.choice = choice;
    return true;
  }

  undo(): boolean {
    if (this.phase !== 'salvage' || !this.before) return false;
    this.loadout = this.before;
    this.before = null;
    this.choice = null;
    return true;
  }

  /** Start line of the next bout. Needs a settled choice. */
  advance(): boolean {
    if (this.phase !== 'salvage' || !this.choice) return false;
    this.index += 1;
    this.phase = 'fight';
    this.before = null;
    this.choice = null;
    this.offers = [];
    return true;
  }
}
