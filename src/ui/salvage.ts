import { INTRO, PARTS, rigOf, type Mount } from '../config/parts';
import type { Choice, Offer, Trial } from '../run/trial';
import { $ } from './hud';
import { MOUNT_NAMES, controlsLine, names, statRows } from './stats';

export interface SalvageHooks {
  /** Something changed: redraw the rig with this selection. */
  show(selection: Choice, fitted: boolean): void;
  garage(): void;
  go(): void;
}

/** Pick one reward, see it on the rig, fit it, change your mind, drive on. */
export class SalvageScreen {
  private trial: Trial | null = null;
  private selection: Choice = { kind: 'scrap' };

  constructor(private hooks: SalvageHooks) {
    $('salvage-go').addEventListener('click', () => this.primary());
    $('salvage-garage').addEventListener('click', () => hooks.garage());
    $('salvage-undo').addEventListener('click', () => {
      if (this.trial?.undo()) this.render();
    });
  }

  open(trial: Trial): void {
    this.trial = trial;
    this.selection = trial.choice ?? trial.recommend();
    this.render();
  }

  private primary(): void {
    const t = this.trial;
    if (!t) return;
    if (t.choice) this.hooks.go();
    else if (t.choose(this.selection)) this.render();
  }

  private select(choice: Choice): void {
    if (!this.trial || this.trial.choice) return;
    this.selection = choice;
    this.render();
  }

  private render(): void {
    const t = this.trial!;
    const done = t.choice !== null;
    const best = done ? null : t.recommend();
    const hull = Math.round((t.loadout.hp / t.maxHp) * 100);
    $('salvage-title').textContent = `${rigOf(t.enemy).name} down`;
    $('salvage-sub').textContent = `Hull patched up to ${hull}%. ${done ? 'Ready for the next fight.' : 'Take one thing from the wreck.'}`;

    const list = $('offers');
    list.innerHTML = '';
    for (const o of t.offers) list.append(this.row(o, best, done));
    if (t.broken.length) {
      const p = document.createElement('p');
      p.className = 'gone';
      p.textContent = `Destroyed in the fight: ${t.broken.map((id) => PARTS[id].name.toLowerCase()).join(', ')}`;
      list.append(p);
    }

    const s = this.selection;
    const plan = done ? null : t.plan(s);
    const after = plan?.ok ? plan.loadout.fittings : t.loadout.fittings;
    $('stats').innerHTML = statRows(t.rig, t.loadout.fittings, after);
    this.spots(t, done);

    let note = '';
    if (done) note = t.loadout.spares.length ? `In storage: ${t.loadout.spares.map((p) => PARTS[p].name.toLowerCase()).join(', ')}.` : '';
    else if (plan && !plan.ok) note = plan.reason;
    else if (plan?.ok && plan.displaced) note = `Your ${PARTS[plan.displaced].name.toLowerCase()} goes to storage.`;
    else if (s.kind === 'part') note = s.mount === 'store' ? 'Kept for later. Fit it in the garage.' : controlsLine(t.rig, after);
    $('salvage-note').innerHTML = note;
    $('salvage-note').classList.toggle('bad', !!plan && !plan.ok);

    const next = t.next!;
    $('salvage-next').innerHTML = `<b>Next: ${rigOf(next).name}</b> ${done ? `Carries ${names(t.enemyParts[t.index + 1]!)}.` : INTRO[next]}`;
    const go = $<HTMLButtonElement>('salvage-go');
    const part = s.kind === 'part' ? PARTS[s.part].name.toLowerCase() : '';
    go.textContent = done ? `Fight ${t.index + 2} of 3`
      : s.kind === 'part' ? `${s.mount === 'store' ? 'Store' : 'Fit'} ${part}` : s.kind === 'repair' ? 'Repair' : 'Take scrap';
    go.disabled = !!plan && !plan.ok;
    $('salvage-undo').hidden = !t.canUndo;
    this.hooks.show(s, done);
  }

  private row(o: Offer, best: Choice | null, done: boolean): HTMLElement {
    const b = document.createElement('button');
    b.className = 'offer';
    b.setAttribute('role', 'radio');
    const same = (c: Choice | null) => c?.kind === o.kind && (o.kind !== 'part' || (c.kind === 'part' && c.part === o.part));
    const mine = same(this.selection);
    b.setAttribute('aria-checked', String(mine));
    const [name, line] = this.describe(o);
    b.dataset.offer = o.kind === 'part' ? o.part : o.kind;
    b.innerHTML = `<b>${name}${same(best) ? '<em>Suggested</em>' : ''}</b><span>${line}</span>`;
    b.disabled = done && !mine;
    b.addEventListener('click', () => {
      if (o.kind !== 'part') this.select({ kind: o.kind });
      else if (!mine) this.select({ kind: 'part', part: o.part, mount: this.defaultSpot(o.part) });
    });
    return b;
  }

  /** Prefer a mount that pushes nothing off, then a swap, then storage. */
  private defaultSpot(part: Extract<Offer, { kind: 'part' }>['part']): Mount | 'store' {
    const spots = this.trial!.spots(part);
    const free = spots.find((s) => s.mount !== 'store' && s.plan.ok && !s.plan.displaced);
    return (free ?? spots.find((s) => s.plan.ok) ?? spots[0]!).mount;
  }

  private describe(o: Offer): [string, string] {
    if (o.kind === 'scrap') return [`Strip it for ${o.amount} scrap`, 'Counts toward your trial. There is no shop yet.'];
    if (o.kind === 'repair') return ['Basic repair', `Restores up to ${o.hp} health.`];
    return [PARTS[o.part].name, PARTS[o.part].effect];
  }

  /** Where the selected part could go. Blocked places can still be tapped, to read why. */
  private spots(t: Trial, done: boolean): void {
    const s = this.selection;
    const holder = $('mounts');
    holder.innerHTML = '';
    if (s.kind !== 'part' || done) return;
    for (const spot of t.spots(s.part)) {
      const b = document.createElement('button');
      const swap = spot.plan.ok && spot.plan.displaced;
      b.innerHTML = spot.mount === 'store' ? 'Store' : `${MOUNT_NAMES[spot.mount]}${swap ? '<small>swap</small>' : ''}`;
      b.dataset.mount = spot.mount;
      b.classList.toggle('no', !spot.plan.ok);
      b.setAttribute('aria-pressed', String(spot.mount === s.mount));
      b.addEventListener('click', () => this.select({ ...s, mount: spot.mount }));
      holder.append(b);
    }
  }
}
