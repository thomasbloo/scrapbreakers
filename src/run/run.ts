import { MODS, MOD_IDS, MOD_RULES, type ModId } from '../config/mods';
import { CHASSIS_IDS, GEAR_IDS, PARTS, PREFERENCE, STOCK, fitRig, isArmed, type Fitting, type Mount, type PartId } from '../config/parts';
import { rulesOf } from '../config/levels';
import { endsChapter, shopAfter } from '../config/chapters';
import { RUN } from '../config/run';
import { RIGS, type EnemyId, type PlayerRigId, type RigDef } from '../config/tuning';
import { encountersFor, stream, type Encounter } from './encounters';
import { UNTUNED, improve, priceOf, stepsFor, type StepId, type Tune } from '../config/upgrades';
import type { WeaponId } from '../sim/duel';
import { makeRematch, makeRival, type Rival } from './rival';
import { addUsage, championKit, type Usage } from './champion';
import { mend, place, store, type Loadout, type Plan } from './garage';

export type { Loadout } from './garage';

export type Offer =
  | { kind: 'part'; part: PartId }
  | { kind: 'scrap'; amount: number }
  | { kind: 'repair'; hp: number }
  /** One of your own broken parts, put right instead of taking something. */
  | { kind: 'mend'; part: PartId };

export type Choice =
  | { kind: 'part'; part: PartId; mount: Mount | 'store' }
  | { kind: 'scrap' }
  | { kind: 'repair' }
  | { kind: 'mend' };

/**
 * route: pick the next fight. fight: in it, or interrupted. salvage: take from the
 * wreck. crown: the boss is down, stop or go on. mods: pick a modifier. shop: service stop.
 */
export type Phase = 'route' | 'fight' | 'salvage' | 'crown' | 'mods' | 'shop' | 'banked' | 'lost';

export interface Shop { parts: (PartId | null)[]; mod: ModId | null; rerolls: number }

export interface FightReport {
  won: boolean;
  hp: number;
  time: number;
  /** Enemy equipment as it stood at the instant of the knockout. */
  parts: { part: PartId; intact: boolean }[];
  /** Your own gear that broke. */
  lost?: Fitting[];
  /** Who finished you off. */
  killer?: EnemyId | null;
  /** The Courier got away: no win, but no wreck either. */
  escaped?: boolean;
  /** What did most of the damage to the opponent, and what the one that matters learned of your dodging. */
  how?: WeaponId | null;
  /** Damage done with each of your parts. */
  used?: Usage;
  habit?: number;
}

/** Everything about a run, as plain data: this is exactly what gets saved. */
export interface RunState {
  readonly version: 1;
  readonly seed: number;
  readonly rig: PlayerRigId;
  /** The fight being chosen, fought or just finished, counted from 1. */
  readonly fight: number;
  readonly phase: Phase;
  readonly loadout: Loadout;
  readonly mods: readonly ModId[];
  readonly wins: number;
  readonly elites: number;
  /** Seconds spent fighting. */
  readonly time: number;
  readonly options: readonly Encounter[];
  readonly picked: number;
  readonly broken: readonly PartId[];
  readonly offers: readonly Offer[];
  readonly choice: Choice | null;
  readonly modOffers: readonly ModId[];
  readonly shop: Shop | null;
  /** Which way was taken at each fight so far. Missing in saves from older builds. */
  readonly trail?: readonly (number | null)[];
  /** Difficulty, counted from 0. */
  readonly level?: number;
  /** Who ended the last run. It waits somewhere on this one. */
  readonly rival?: Rival | null;
  /** One you have beaten once already, back for more. */
  readonly rematch?: Rival | null;
  /** What has been done to the rig's own weapon. */
  readonly tune?: Tune;
  /** What did the work so far, for whoever is taking notes. */
  readonly used?: Usage;
}

export const rivalsOf = (s: Pick<RunState, 'rival' | 'rematch'>): Rival[] => [s.rival, s.rematch].filter((r) => !!r);

const refuse = (reason: string): Plan => ({ ok: false, reason, remove: null });

/**
 * A run from first fight to last. Pure bookkeeping with no DOM, physics or clock.
 * Each change replaces the state whole, so saving and undoing are the same easy step.
 */
export class Run {
  private s: RunState;
  /** States since the last fight, newest last. Undo walks back through them. */
  private history: RunState[] = [];
  /** Called after every change, for saving. */
  onChange: (s: RunState) => void = () => {};

  constructor(from: RunState) {
    // Runs saved before parts could break have no such list.
    this.s = from.loadout.broken ? from : { ...from, loadout: { ...from.loadout, broken: [] } };
  }

  static start(rig: PlayerRigId, seed: number, level = 0, rival: Rival | null = null, rematch: Rival | null = null): Run {
    return new Run({
      version: 1, seed: seed >>> 0, rig, fight: 1, phase: 'fight', options: encountersFor(seed >>> 0, 1, level), picked: 0, level, rival, rematch,
      loadout: { hp: RIGS[rig].hp, fittings: STOCK[rig], spares: [], broken: [], scrap: RUN.startScrap },
      mods: [], wins: 0, elites: 0, time: 0, broken: [], offers: [], choice: null, modOffers: [], shop: null, trail: [0],
    });
  }

  get state(): RunState { return this.s; }
  get level(): number { return this.s.level ?? 0; }
  /** Two of a team may attack at once. */
  get attackers(): number { return this.s.fight >= RUN.pairsFrom || rulesOf(this.level).pairs ? 2 : 1; }
  get rig(): PlayerRigId { return this.s.rig; }
  get tune(): Tune { return this.s.tune ?? UNTUNED; }
  get phase(): Phase { return this.s.phase; }
  /** The fight at hand is against whoever ended the last run. */
  get facingRival(): boolean { return this.encounter.foes.some((f) => !!f.stolen); }
  /** After a loss: who will be waiting next time, and with what. */
  grudge(report: FightReport): Rival | null {
    if (this.s.phase !== 'lost' || !report.killer) return null;
    return makeRival(report.killer, this.s.loadout.fittings, this.s.rival ?? null, report.habit);
  }
  /** After beating the one with your parts: it limps off and comes back once more. */
  rematch(report: FightReport): Rival | null {
    const { rival } = this.s;
    return report.won && report.how && rival && this.facingRival && !this.facingRematch ? makeRematch(rival, report.how, report.habit) : null;
  }
  get facingRematch(): boolean { return this.encounter.foes.some((f) => !!f.scar); }
  get loadout(): Loadout { return this.s.loadout; }
  get encounter(): Encounter { return this.s.options[this.s.picked]!; }
  get maxHp(): number { return RIGS[this.s.rig].hp; }
  get fitted(): RigDef { return fitRig(this.s.rig, this.s.loadout.fittings); }
  get over(): boolean { return this.s.phase === 'banked' || this.s.phase === 'lost'; }
  get canUndo(): boolean { return this.history.length > 0; }
  /** Parts can be moved around whenever the rig is standing still. */
  get canEdit(): boolean { return ['route', 'salvage', 'mods', 'shop'].includes(this.s.phase); }

  /** `past` says what undo does with this step: remember it, or make everything before it final. */
  private set(next: Partial<RunState>, past: 'remember' | 'final'): true {
    if (past === 'remember') this.history.push(this.s);
    else this.history = [];
    this.s = { ...this.s, ...next };
    this.onChange(this.s);
    return true;
  }

  // Route

  pick(index: number): boolean {
    if (this.s.phase !== 'route' || !this.s.options[index]) return false;
    if (index === this.s.picked) return true;
    this.s = { ...this.s, picked: index };
    this.onChange(this.s);
    return true;
  }

  /** Commit to the chosen fight. From here until it ends, a reload comes back to this exact moment. */
  enter(): boolean {
    const { fight, picked, trail = [] } = this.s;
    const next = Array.from({ length: fight }, (_, i) => (i === fight - 1 ? picked : trail[i] ?? null));
    return this.s.phase === 'route' && this.set({ phase: 'fight', trail: next }, 'final');
  }

  // Fight

  /** Settle a fight. A second report for the same fight is ignored, so nothing pays twice. */
  finishFight(report: FightReport): boolean {
    const s = this.s;
    if (s.phase !== 'fight') return false;
    const time = s.time + report.time;
    const used = addUsage(s.used ?? {}, report.used ?? {});
    if (report.escaped) {
      this.toShop({ time, used, loadout: { ...this.damaged(s.loadout, report.lost ?? []), hp: Math.max(1, report.hp) } });
      this.history = [];
      return true;
    }
    if (!report.won) return this.set({ phase: 'lost', time, loadout: { ...s.loadout, hp: Math.max(0, report.hp) } }, 'final');
    const { tier } = this.encounter;
    const loadout: Loadout = {
      ...this.damaged(s.loadout, report.lost ?? []), scrap: s.loadout.scrap + RUN.payout[tier], hp: Math.min(this.maxHp, report.hp + this.maxHp * RUN.healOnWin * rulesOf(this.level).healShare),
    };
    const intact = report.parts.filter((p) => p.intact).map((p) => p.part);
    return this.set({
      phase: endsChapter(s.fight) ? 'crown' : 'salvage', time, used, loadout, wins: s.wins + 1, elites: s.elites + (tier === 'standard' ? 0 : 1),
      broken: report.parts.filter((p) => !p.intact).map((p) => p.part), offers: this.withMend(loadout, this.salvageOffers(loadout, intact)), choice: null,
    }, 'final');
  }

  private withMend(l: Loadout, offers: Offer[]): Offer[] {
    if (!l.broken.length) return offers;
    const part = l.broken[this.worst(l)]!.part;
    return [...offers.slice(0, -1), { kind: 'mend', part }, offers.at(-1)!];
  }

  /** What broke comes off the rig and joins the pile of things to mend. */
  private damaged(l: Loadout, lost: Fitting[]): Loadout {
    const gone = (f: Fitting) => lost.some((x) => x.mount === f.mount && x.part === f.part);
    return { ...l, fittings: l.fittings.filter((f) => !gone(f)), broken: [...l.broken, ...l.fittings.filter(gone)] };
  }

  /** The broken part most worth having back: anything to fight with first, then the dearest. */
  get worstLoss(): number { return this.worst(this.s.loadout); }

  private worst({ broken, fittings }: Loadout): number {
    const worth = (f: Fitting) => (!isArmed(fittings) && isArmed([f]) ? 1000 : 0) + PARTS[f.part].price;
    return broken.reduce((best, f, i) => (best < 0 || worth(f) > worth(broken[best]!) ? i : best), -1);
  }

  private salvageOffers(loadout: Loadout, intact: PartId[]): Offer[] {
    const offers: Offer[] = intact.map((part) => ({ kind: 'part', part }));
    // Nothing to take away: a basic repair stands in, so breaking everything is never a dead end.
    if (!intact.some((part) => this.placesFor(loadout, part).some((x) => x.plan.ok))) {
      offers.push({ kind: 'repair', hp: Math.round(this.maxHp * RUN.basicRepair) });
    }
    offers.push({ kind: 'scrap', amount: RUN.strip });
    return offers;
  }

  // The boss is down

  /** Stop here and keep the result. */
  bank(): boolean {
    return this.s.phase === 'crown' && this.set({ phase: 'banked' }, 'final');
  }

  keepFighting(): boolean {
    return this.s.phase === 'crown' && this.set({ phase: 'salvage' }, 'final');
  }

  // Salvage

  private placesFor(l: Loadout, part: PartId): { mount: Mount | 'store'; plan: Plan }[] {
    return [
      ...PARTS[part].mounts.map((mount) => ({ mount, plan: place(this.s.rig, l, part, mount) })),
      { mount: 'store' as const, plan: store(l, part) },
    ];
  }

  /** Everywhere a part could go right now, storage last, with the reason when it cannot. */
  spots(part: PartId): { mount: Mount | 'store'; plan: Plan }[] {
    return this.placesFor(this.s.loadout, part);
  }

  /** A free place that pushes nothing off, else a swap, else storage, else wherever says why not. */
  bestSpot(part: PartId): Mount | 'store' {
    const all = this.spots(part);
    return (all.find((x) => x.mount !== 'store' && x.plan.ok && !x.plan.displaced)
      ?? all.find((x) => x.mount === 'store' && x.plan.ok) ?? all.find((x) => x.plan.ok) ?? all[0]!).mount;
  }

  /** The one-tap suggestion. Never pushes anything off the rig. */
  recommend(): Choice {
    const { offers, loadout } = this.s;
    if (!isArmed(loadout.fittings) && this.plan({ kind: 'mend' }).ok) return { kind: 'mend' };
    const wanted = PREFERENCE[this.s.rig].filter((part) => offers.some((o) => o.kind === 'part' && o.part === part));
    for (const part of wanted) {
      const spot = this.spots(part).find((x) => x.mount !== 'store' && x.plan.ok && !x.plan.displaced);
      if (spot) return { kind: 'part', part, mount: spot.mount };
    }
    if (offers.some((o) => o.kind === 'repair') && loadout.hp < this.maxHp) return { kind: 'repair' };
    const owned = [...loadout.spares, ...loadout.fittings.map((f) => f.part)];
    const fresh = wanted.find((part) => !owned.includes(part));
    if (fresh && store(loadout, fresh).ok) return { kind: 'part', part: fresh, mount: 'store' };
    return { kind: 'scrap' };
  }

  /** What a reward would do to the loadout, or why it cannot be taken. */
  plan(choice: Choice): Plan {
    if (this.s.phase !== 'salvage') return refuse('Not now.');
    const l = this.s.loadout;
    if (choice.kind === 'scrap') return { ok: true, displaced: null, loadout: { ...l, scrap: l.scrap + RUN.strip } };
    const offer = this.s.offers.find((o) => o.kind === choice.kind && (o.kind !== 'part' || (choice.kind === 'part' && o.part === choice.part)));
    if (!offer) return refuse('Not on offer.');
    if (offer.kind === 'mend') return mend(this.s.rig, l, this.worstLoss);
    if (offer.kind === 'repair') return { ok: true, displaced: null, loadout: { ...l, hp: Math.min(this.maxHp, l.hp + offer.hp) } };
    if (choice.kind !== 'part') return refuse('Not on offer.');
    return this.put(l, choice.part, choice.mount);
  }

  private put(l: Loadout, part: PartId, mount: Mount | 'store'): Plan {
    return mount === 'store' ? store(l, part) : place(this.s.rig, l, part, mount);
  }

  /** Commit one reward. Choosing again without undoing is refused. */
  choose(choice: Choice): boolean {
    if (this.s.choice) return false;
    const plan = this.plan(choice);
    return plan.ok && this.set({ loadout: plan.loadout, choice }, 'remember');
  }

  /** Take a reward and drive on, as one step for undo. */
  claim(choice: Choice): boolean {
    const before = this.s;
    const steps = this.history.length;
    if (!this.choose(choice)) return false;
    this.proceed();
    this.history.length = steps;
    this.history.push(before);
    return true;
  }

  // Garage

  /** Commit a change made in the garage. */
  edit(plan: Plan): boolean {
    return this.canEdit && plan.ok && this.set({ loadout: plan.loadout }, 'remember');
  }

  /** Take back the latest step since the last fight, whichever screen it was made on. */
  undo(): boolean {
    const last = this.history.pop();
    if (!last) return false;
    this.s = last;
    this.onChange(this.s);
    return true;
  }

  // Between fights

  /** On to whatever comes after this screen. */
  proceed(): boolean {
    const s = this.s;
    if (s.phase === 'salvage') {
      if (!s.choice) return false;
      const elite = this.encounter.tier !== 'standard';
      if (elite) {
        const modOffers = this.dealMods();
        if (modOffers.length) return this.set({ phase: 'mods', modOffers }, 'remember');
        return this.toShop({ loadout: { ...s.loadout, scrap: s.loadout.scrap + RUN.noModScrap } });
      }
      return this.toShop({});
    }
    if (s.phase === 'shop') return this.toRoute({ shop: null });
    return false;
  }

  private toShop(change: Partial<RunState>): boolean {
    const { fight } = this.s;
    if (!shopAfter(fight)) return this.toRoute(change);
    const next = { ...this.s, ...change };
    return this.set({ ...change, phase: 'shop', shop: this.stock(next, 0) }, 'remember');
  }

  private toRoute(change: Partial<RunState>): boolean {
    const next = { ...this.s, ...change };
    const fight = this.s.fight + 1;
    // The Champion turns up in what has worked best for you.
    const options = encountersFor(this.s.seed, fight, this.level, rivalsOf(this.s)).map((e) => (e.foes[0]!.id !== 'champion' ? e
      : { ...e, foes: e.foes.map((f) => (f.id === 'champion' ? { ...f, parts: championKit(next.used ?? {}, next.loadout.fittings) } : f)) }));
    return this.set({
      ...change, phase: 'route', fight, options, picked: 0, choice: null, offers: [], broken: [], modOffers: [],
    }, 'remember');
  }

  // Modifiers

  private usable(mod: ModId, l: Loadout): boolean {
    const { needs } = MODS[mod];
    return !needs || l.fittings.some((f) => f.part === needs) || l.spares.includes(needs);
  }

  /** Up to three the player does not have. Two of them work right away if there are that many. */
  private dealMods(): ModId[] {
    const rng = stream(this.s.seed, this.s.fight, 2);
    const left = MOD_IDS.filter((m) => !this.s.mods.includes(m)).map((m) => ({ m, k: rng() })).sort((a, b) => a.k - b.k).map((x) => x.m);
    const now = left.filter((m) => this.usable(m, this.s.loadout)).slice(0, RUN.modChoices - 1);
    return [...now, ...left.filter((m) => !now.includes(m))].slice(0, RUN.modChoices);
  }

  /** Whether a modifier has the part it needs. */
  ready(mod: ModId): boolean { return this.usable(mod, this.s.loadout); }

  takeMod(mod: ModId): boolean {
    if (this.s.phase !== 'mods' || !this.s.modOffers.includes(mod)) return false;
    return this.toShop({ mods: [...this.s.mods, mod], modOffers: [] });
  }

  // Shop

  private stock(s: RunState, rerolls: number): Shop {
    const rng = stream(s.seed, s.fight, 10 + rerolls);
    const owned = [...s.loadout.spares, ...s.loadout.fittings.map((f) => f.part)];
    // Things you lack come up first, but a second gun is a fair buy too.
    const deal = (from: PartId[], n: number) => from.map((p) => ({ p, k: rng() + (owned.includes(p) ? 0.6 : 0) })).sort((a, b) => a.k - b.k).slice(0, n).map((x) => x.p);
    const parts = [...deal(GEAR_IDS, RUN.shopParts), ...deal(CHASSIS_IDS, RUN.shopChassis)];
    const mods = MOD_IDS.filter((m) => !s.mods.includes(m));
    return { parts, mod: mods.length ? mods[Math.floor(rng() * mods.length)]! : null, rerolls };
  }

  private short(price: number): Plan | null {
    const { scrap } = this.s.loadout;
    return scrap < price ? refuse(`Costs ${price} scrap. You have ${scrap}.`) : null;
  }

  /** What buying a part on the shelf would do. */
  planBuy(index: number, mount: Mount | 'store'): Plan {
    const part = this.s.shop?.parts[index];
    if (this.s.phase !== 'shop' || !part) return refuse('Sold.');
    const { price } = PARTS[part];
    const l = this.s.loadout;
    return this.short(price) ?? this.put({ ...l, scrap: l.scrap - price }, part, mount);
  }

  buyPart(index: number, mount: Mount | 'store'): boolean {
    const plan = this.planBuy(index, mount);
    const shop = this.s.shop!;
    return plan.ok && this.set({ loadout: plan.loadout, shop: { ...shop, parts: shop.parts.map((p, i) => (i === index ? null : p)) } }, 'remember');
  }

  planMod(): Plan {
    const l = this.s.loadout;
    if (this.s.phase !== 'shop' || !this.s.shop?.mod) return refuse('Sold.');
    return this.short(MOD_RULES.price) ?? { ok: true, displaced: null, loadout: { ...l, scrap: l.scrap - MOD_RULES.price } };
  }

  buyMod(): boolean {
    const plan = this.planMod();
    const shop = this.s.shop!;
    return plan.ok && this.set({ loadout: plan.loadout, mods: [...this.s.mods, shop.mod!], shop: { ...shop, mod: null } }, 'remember');
  }

  planTune(step: StepId): Plan {
    const l = this.s.loadout;
    if (this.s.phase !== 'shop' || !stepsFor(this.rig, this.tune).some((x) => x.id === step)) return refuse('Already done.');
    return this.short(priceOf(step)) ?? { ok: true, displaced: null, loadout: { ...l, scrap: l.scrap - priceOf(step) } };
  }

  /** Work on the rig's own weapon. It stays that way for the run. */
  buyTune(step: StepId): boolean {
    const plan = this.planTune(step);
    return plan.ok && this.set({ loadout: plan.loadout, tune: improve(this.tune, step) }, 'remember');
  }

  planRepair(): Plan {
    const l = this.s.loadout;
    if (this.s.phase !== 'shop') return refuse('Not now.');
    if (l.hp >= this.maxHp - 0.5) return refuse('Hull is already whole.');
    return this.short(RUN.repairPrice) ?? {
      ok: true, displaced: null, loadout: { ...l, scrap: l.scrap - RUN.repairPrice, hp: Math.min(this.maxHp, l.hp + this.maxHp * RUN.shopRepair) },
    };
  }

  planMend(): Plan {
    const l = this.s.loadout;
    if (this.s.phase !== 'shop') return refuse('Not now.');
    return this.short(RUN.mendPrice) ?? mend(this.s.rig, { ...l, scrap: l.scrap - RUN.mendPrice }, this.worstLoss);
  }

  mendPart(): boolean {
    const plan = this.planMend();
    return plan.ok && this.set({ loadout: plan.loadout }, 'remember');
  }

  repair(): boolean {
    const plan = this.planRepair();
    return plan.ok && this.set({ loadout: plan.loadout }, 'remember');
  }

  get rerollPrice(): number { return RUN.reroll[Math.min(this.s.shop?.rerolls ?? 0, RUN.reroll.length - 1)]!; }

  /** New stock. Having seen it, there is no going back. */
  reroll(): boolean {
    const l = this.s.loadout;
    if (this.s.phase !== 'shop' || l.scrap < this.rerollPrice) return false;
    const loadout = { ...l, scrap: l.scrap - this.rerollPrice };
    return this.set({ loadout, shop: this.stock({ ...this.s, loadout }, this.s.shop!.rerolls + 1) }, 'final');
  }
}
