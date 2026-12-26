import { ARENAS } from '../config/arenas';
import { MODS, MOD_RULES, type ModId } from '../config/mods';
import { INTRO, PARTS, isOutside, type Fitting, type Mount } from '../config/parts';
import { RUN } from '../config/run';
import { CHAPTERS, chapterOf, fightName } from '../config/chapters';
import { GOALS, isBoss } from '../config/tuning';
import { TUNINGS, priceOf, stepsFor, improve, type StepId, type Tune } from '../config/upgrades';
import { encounterName, gearOf, type Encounter } from '../run/encounters';
import type { Plan } from '../run/garage';
import type { Run } from '../run/run';
import { $ } from './hud';
import { TEMPERS } from '../config/tempers';
import { rematchNote, stolenParts } from '../run/rival';
import { drawMap } from './map';
import { MOUNT_NAMES, controlsLine, mountChips, statRows } from './stats';

export interface StopHooks {
  /** Redraw the rig, with one mount lit. */
  show(fittings: Fitting[], light: Mount | null, tune?: Tune): void;
  garage(): void;
  /** The run moved to another phase. */
  moved(): void;
}

type Pick = { kind: 'part'; index: number; mount: Mount | 'store' } | { kind: 'mod' } | { kind: 'tune'; step: StepId } | { kind: 'repair' } | { kind: 'mend' } | { kind: 'reroll' };

const lower = (s: string): string => s[0]!.toLowerCase() + s.slice(1);

const TIER = { standard: '', elite: 'Elite', boss: 'Boss' } as const;

/** Everything between two fights except salvage: modifiers, the shop and the road ahead. One frame, three contents. */
export class StopScreen {
  private run: Run | null = null;
  private mod: ModId | null = null;
  private pick: Pick | null = null;

  constructor(private hooks: StopHooks) {
    $('stop-go').addEventListener('click', () => this.go());
    $('stop-garage').addEventListener('click', () => hooks.garage());
    $('stop-undo').addEventListener('click', () => {
      if (this.run?.undo()) hooks.moved();
    });
  }

  open(run: Run): void {
    this.run = run;
    this.mod = run.state.modOffers.find((m) => run.ready(m)) ?? run.state.modOffers[0] ?? null;
    this.pick = null;
    this.render();
  }

  private go(): void {
    const r = this.run!;
    const done = r.phase === 'route' ? r.enter() : r.phase === 'mods' ? !!this.mod && r.takeMod(this.mod) : r.proceed();
    if (done) this.hooks.moved();
  }

  private render(): void {
    const r = this.run!;
    const l = r.loadout;
    $('stop').dataset.phase = r.phase;
    $('stop-list').innerHTML = $('stop-acts').innerHTML = $('stop-mounts').innerHTML = '';
    $('stop-stats').innerHTML = statRows(r.rig, l.fittings, l.fittings);
    $('stop-note').innerHTML = '';
    $('stop-map').innerHTML = r.phase === 'route' ? drawMap(r.state) : '';
    $('stop-note').classList.remove('bad');
    $('stop-undo').hidden = !r.canUndo;
    $('stop-reroll').hidden = r.phase !== 'shop';
    $('stop-hull').innerHTML = `<b>${l.scrap} scrap</b> Hull ${Math.round((l.hp / r.maxHp) * 100)}%`;
    if (r.phase === 'route') this.route(r);
    else if (r.phase === 'mods') this.mods(r);
    else this.shop(r);
  }

  private card(id: string, title: string, tag: string, lines: string[], on: boolean, act: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = 'offer';
    b.dataset.id = id;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(on));
    b.innerHTML = `<b>${title}${tag ? `<em>${tag}</em>` : ''}</b>${lines.map((x) => `<span>${x}</span>`).join('')}`;
    b.addEventListener('click', act);
    $('stop-list').append(b);
    return b;
  }

  // Route

  private route(r: Run): void {
    const { options, fight, picked } = r.state;
    const forks = options.length > 1;
    const chapter = chapterOf(fight);
    const place = chapter === null ? 'Endless circuit' : CHAPTERS[chapter]!.name;
    $('stop-title').textContent = fightName(fight);
    $('stop-sub').textContent = `${place}. ${forks ? 'Pick your next fight.' : options[0]!.tier === 'boss' ? 'This is what you built it for.' : 'Only one way on.'}`;
    options.forEach((e, i) => {
      this.card(String(i), encounterName(e), [TIER[e.tier], e.foes[0]!.scar ? 'Last round' : e.foes[0]!.stolen ? 'Settle it' : '', e.foes.length === 1 && !e.foes[0]!.stolen && e.foes[0]!.temper ? TEMPERS[e.foes[0]!.temper].name : '', e.freeForAll ? 'Three-way' : '', e.goal ? `${GOALS[e.goal].time} seconds` : ''].filter(Boolean).join(', '),
        this.briefing(e), i === picked, () => {
          r.pick(i);
          this.render();
        });
    });
    const e = r.encounter;
    const mine = stolenParts(e.foes[0]!).map((p) => PARTS[p].name.toLowerCase());
    const { temper, scar, habit } = e.foes[0]!;
    $('stop-note').textContent = scar ? rematchNote({ ...e.foes[0]!, stolen: [], wins: 0, scar, habit })
      : mine.length ? `It ended your last run and wears your ${mine.join(' and ')}. Win to take ${mine.length > 1 ? 'one' : 'it'} back.`
      : e.goal === 'survive' ? 'You win if you are still driving when the clock stops. Only what you wreck can be taken.'
      : e.goal === 'heist' ? `${INTRO.courier} If it gets away, you drive on with nothing.`
      : e.freeForAll ? 'They fight each other as well as you.'
      : e.foes.some((f) => f.id === 'welder') ? INTRO.welder
      : e.foes[0]!.id === 'roadtrain' ? INTRO.roadtrain
      : e.foes.length === 1 || isBoss(e.foes[0]!.id) ? `${INTRO[e.foes[0]!.id]}${temper ? ` ${TEMPERS[temper].name}: ${lower(TEMPERS[temper].note)}` : ''}`
      : fight >= RUN.pairsFrom ? 'They work together, two attacking at once.' : 'They work together, but attack one at a time while the other comes round your side.';
    $('stop-go').textContent = 'Fight';
    this.hooks.show(r.loadout.fittings, null);
  }

  private briefing(e: Encounter): string[] {
    const a = ARENAS[e.arena];
    const extra = e.tier === 'standard' ? '' : ' and a modifier';
    const who = e.goal === 'survive' ? `${encounterName({ ...e, goal: undefined })}.` : `Carries ${gearOf(e)}.`;
    return [who, `${a.name}. ${a.hazard}.`, `Pays ${RUN.payout[e.tier]} scrap${extra}.`];
  }

  // Modifiers

  private needs(m: ModId): string {
    const { needs } = MODS[m];
    return !needs || this.run!.ready(m) ? 'Works now' : `Needs ${PARTS[needs].name.toLowerCase()}`;
  }

  private mods(r: Run): void {
    $('stop-title').textContent = 'Pick a modifier';
    $('stop-sub').textContent = 'It stays for the rest of the run.';
    for (const m of r.state.modOffers) {
      this.card(m, MODS[m].name, this.needs(m), [MODS[m].effect], m === this.mod, () => {
        this.mod = m;
        this.render();
      }).classList.toggle('dear', !r.ready(m));
    }
    $('stop-note').textContent = r.state.mods.length ? `You have: ${r.state.mods.map((m) => MODS[m].name.toLowerCase()).join(', ')}.` : '';
    $('stop-go').textContent = 'Take it';
    this.hooks.show(r.loadout.fittings, null);
  }

  // Shop

  private planFor(r: Run, p: Pick): Plan | null {
    if (p.kind === 'part') return r.planBuy(p.index, p.mount);
    if (p.kind === 'mod') return r.planMod();
    if (p.kind === 'tune') return r.planTune(p.step);
    if (p.kind === 'repair') return r.planRepair();
    if (p.kind === 'mend') return r.planMend();
    return null;
  }

  private buy(r: Run, p: Pick): void {
    const done = p.kind === 'part' ? r.buyPart(p.index, p.mount) : p.kind === 'mod' ? r.buyMod() : p.kind === 'tune' ? r.buyTune(p.step) : p.kind === 'repair' ? r.repair() : p.kind === 'mend' ? r.mendPart() : r.reroll();
    if (done && p.kind !== 'repair') this.pick = null;
    this.render();
  }

  private shop(r: Run): void {
    const shop = r.state.shop!;
    const p = this.pick;
    const { scrap, fittings } = r.loadout;
    $('stop-title').textContent = 'Service stop';
    $('stop-sub').textContent = `${scrap} scrap to spend`;
    const cell = (id: string, name: string, line: string, price: number | null, next: Pick) => {
      const on = JSON.stringify([p?.kind, p?.kind === 'part' && p.index]) === JSON.stringify([next.kind, next.kind === 'part' && next.index]);
      const b = this.card(id, name, price === null ? '' : String(price), [line], on, () => {
        this.pick = next;
        this.render();
      });
      b.classList.toggle('dear', price !== null && price > scrap);
      b.disabled = price === null;
    };
    shop.parts.forEach((part, index) => {
      if (part) cell(part, PARTS[part].name, `${isOutside({ mount: PARTS[part].mounts[0]! }) ? `${PARTS[part].power} power` : MOUNT_NAMES[PARTS[part].mounts[0]!]}, ${PARTS[part].mass} weight`, PARTS[part].price, { kind: 'part', index, mount: r.bestSpot(part) });
      else cell(`sold${index}`, 'Sold', 'Shelf is empty', null, { kind: 'part', index, mount: 'store' });
    });
    if (shop.mod) cell('mod', MODS[shop.mod].name, 'Modifier', MOD_RULES.price, { kind: 'mod' });
    else cell('mod', 'Sold', 'No modifier left', null, { kind: 'mod' });
    const tuning = TUNINGS[r.rig];
    const steps = stepsFor(r.rig, r.tune);
    const own = PARTS[tuning.part].name;
    if (steps[0]) cell('tune', 'Upgrade', `Your ${own.toLowerCase()}`, priceOf(steps[0].id), { kind: 'tune', step: steps[0].id });
    else cell('tune', 'Upgrade', 'Nothing left to do', null, { kind: 'tune', step: 'tough' });
    const hurt = r.loadout.broken[r.worstLoss];
    if (hurt) cell('mend', `Mend ${PARTS[hurt.part].name.toLowerCase()}`, 'Broken off in a fight', RUN.mendPrice, { kind: 'mend' });
    cell('repair', 'Repair hull', `Up to ${Math.round(r.maxHp * RUN.shopRepair)} health`, RUN.repairPrice, { kind: 'repair' });
    const swap = $('stop-reroll');
    swap.innerHTML = `New stock<small>${r.rerollPrice} scrap</small>`;
    swap.classList.toggle('dear', r.rerollPrice > scrap);
    swap.setAttribute('aria-pressed', String(p?.kind === 'reroll'));
    swap.onclick = () => {
      this.pick = { kind: 'reroll' };
      this.render();
    };

    let after = fittings;
    let light: Mount | null = null;
    let note = 'Tap something to see what it does.';
    if (p) {
      const plan = this.planFor(r, p);
      const part = p.kind === 'part' ? shop.parts[p.index]! : null;
      if (plan?.ok) after = plan.loadout.fittings;
      if (p.kind === 'part' && p.mount !== 'store') light = p.mount;
      const step = p.kind === 'tune' ? steps.find((x) => x.id === p.step) : null;
      if (step) light = fittings.find((f) => f.part === tuning.part)?.mount ?? null;
      note = part ? PARTS[part].effect : step ? `${step.effect}${light ? '' : ` Yours is ${r.loadout.broken.some((f) => f.part === tuning.part) ? 'broken off' : 'not fitted'}.`}` : p.kind === 'mod' ? `${MODS[shop.mod!].effect} ${this.needs(shop.mod!)}.` : p.kind === 'repair' ? 'Patches the hull now.' : p.kind === 'mend' ? 'Goes back where it was, or to storage if that place is taken.' : 'Replaces everything on the shelf. This cannot be undone.';
      if (plan && !plan.ok) note = plan.reason;
      else if (plan?.ok && plan.displaced) note += ` Your ${PARTS[plan.displaced].name.toLowerCase()} goes to storage.`;
      const short = p.kind === 'reroll' && scrap < r.rerollPrice;
      if (short) note = `Costs ${r.rerollPrice} scrap. You have ${scrap}.`;
      const blocked = short || (!!plan && !plan.ok);
      $('stop-note').classList.toggle('bad', blocked);
      if (part && p.kind === 'part') {
        const spots = [...PARTS[part].mounts, 'store' as const].map((mount) => ({ mount, plan: r.planBuy(p.index, mount) }));
        mountChips($('stop-mounts'), spots, p.mount, (mount) => {
          this.pick = { ...p, mount };
          this.render();
        });
      }
      if (step && steps.length > 1) {
        for (const x of steps) {
          const c = document.createElement('button');
          c.innerHTML = `${x.name}<small>${priceOf(x.id)}</small>`;
          c.dataset.step = x.id;
          c.setAttribute('aria-pressed', String(x === step));
          c.addEventListener('click', () => {
            this.pick = { kind: 'tune', step: x.id };
            this.render();
          });
          $('stop-mounts').append(c);
        }
      }
      const b = document.createElement('button');
      const price = part ? PARTS[part].price : step ? priceOf(step.id) : p.kind === 'mod' ? MOD_RULES.price : p.kind === 'repair' ? RUN.repairPrice : p.kind === 'mend' ? RUN.mendPrice : r.rerollPrice;
      b.id = 'buy';
      b.className = 'strong';
      b.textContent = `${p.kind === 'repair' ? 'Repair' : p.kind === 'mend' ? 'Mend' : p.kind === 'reroll' ? 'Swap stock' : 'Buy'} for ${price}`;
      b.disabled = blocked;
      b.addEventListener('click', () => this.buy(r, p));
      $('stop-acts').append(b);
    }
    $('stop-note').textContent = note;
    $('stop-stats').innerHTML = statRows(r.rig, fittings, after);
    if (after !== fittings) $('stop-hull').innerHTML = controlsLine(r.rig, after);
    $('stop-go').textContent = 'Drive on';
    this.hooks.show(after, light, p?.kind === 'tune' && steps.length ? improve(r.tune, p.step) : undefined);
  }
}
