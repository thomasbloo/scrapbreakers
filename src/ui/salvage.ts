import { PARTS, type Fitting, type Mount } from '../config/parts';
import { RUN } from '../config/run';
import { encounterName } from '../run/encounters';
import type { Choice, Offer, Run } from '../run/run';
import { $ } from './hud';
import { controlsLine, mountChips, statRows } from './stats';

export interface SalvageHooks {
  show(fittings: Fitting[], light: Mount | null): void;
  garage(): void;
  /** The reward is taken and the run moved on. */
  moved(): void;
}

/** Pick one reward, see it on the rig, take it. Undo waits on the next screen. */
export class SalvageScreen {
  private run: Run | null = null;
  private selection: Choice = { kind: 'scrap' };

  constructor(private hooks: SalvageHooks) {
    $('salvage-go').addEventListener('click', () => {
      if (this.run?.claim(this.selection)) hooks.moved();
    });
    $('salvage-garage').addEventListener('click', () => hooks.garage());
  }

  open(run: Run): void {
    this.run = run;
    this.selection = run.recommend();
    this.render();
  }

  private select(choice: Choice): void {
    this.selection = choice;
    this.render();
  }

  private render(): void {
    const r = this.run!;
    const { state, loadout } = r;
    const best = r.recommend();
    $('salvage-title').textContent = r.encounter.goal === 'survive' ? 'You held out' : r.encounter.foes.length === 1 ? `${encounterName(r.encounter)} down` : r.encounter.foes.length === 2 ? 'Both down' : 'All three down';
    $('salvage-sub').textContent = `Earned ${RUN.payout[r.encounter.tier]} scrap. Take one thing too.`;

    const list = $('offers');
    list.innerHTML = '';
    for (const o of state.offers) list.append(this.row(o, best));
    if (state.broken.length) {
      const p = document.createElement('p');
      p.className = 'gone';
      p.textContent = `Destroyed in the fight: ${state.broken.map((id) => PARTS[id].name.toLowerCase()).join(', ')}`;
      list.append(p);
    }

    const s = this.selection;
    const plan = r.plan(s);
    const after = plan.ok ? plan.loadout.fittings : loadout.fittings;
    $('stats').innerHTML = statRows(r.rig, loadout.fittings, after);
    $('mounts').innerHTML = '';
    if (s.kind === 'part') mountChips($('mounts'), r.spots(s.part), s.mount, (mount) => this.select({ ...s, mount }));

    let note = '';
    if (!plan.ok) note = plan.reason;
    else if (plan.displaced) note = `Your ${PARTS[plan.displaced].name.toLowerCase()} goes to storage.`;
    else if (s.kind === 'part') note = s.mount === 'store' ? 'Kept for later. Fit it in the garage.' : controlsLine(r.rig, after);
    $('salvage-note').innerHTML = note;
    $('salvage-note').classList.toggle('bad', !plan.ok);

    $('salvage-next').innerHTML = `<b>${loadout.scrap} scrap</b> Hull patched up to ${Math.round((loadout.hp / r.maxHp) * 100)}%`;
    const go = $<HTMLButtonElement>('salvage-go');
    const part = s.kind === 'part' ? PARTS[s.part].name.toLowerCase() : '';
    go.textContent = s.kind === 'part' ? `${s.mount === 'store' ? 'Store' : 'Fit'} ${part}` : s.kind === 'repair' ? 'Repair' : s.kind === 'mend' ? 'Mend it' : 'Take scrap';
    go.disabled = !plan.ok;
    this.hooks.show(after, plan.ok && s.kind === 'part' && s.mount !== 'store' ? s.mount : null);
  }

  private row(o: Offer, best: Choice): HTMLElement {
    const b = document.createElement('button');
    b.className = 'offer';
    b.setAttribute('role', 'radio');
    const same = (c: Choice) => c.kind === o.kind && (o.kind !== 'part' || (c.kind === 'part' && c.part === o.part));
    const mine = same(this.selection);
    b.setAttribute('aria-checked', String(mine));
    const [name, line] = o.kind === 'scrap' ? [`Strip it for ${o.amount} scrap`, 'Spend it at the next service stop.']
      : o.kind === 'mend' ? [`Mend your ${PARTS[o.part].name.toLowerCase()}`, 'It broke in a fight. Put it back in working order.']
      : o.kind === 'repair' ? ['Basic repair', `Restores up to ${o.hp} health.`] : [PARTS[o.part].name, PARTS[o.part].effect];
    b.dataset.offer = o.kind === 'part' ? o.part : o.kind;
    b.innerHTML = `<b>${name}${same(best) ? '<em>Suggested</em>' : ''}</b><span>${line}</span>`;
    b.addEventListener('click', () => {
      if (o.kind !== 'part') this.select({ kind: o.kind });
      else if (!mine) this.select({ kind: 'part', part: o.part, mount: this.run!.bestSpot(o.part) });
    });
    return b;
  }
}
