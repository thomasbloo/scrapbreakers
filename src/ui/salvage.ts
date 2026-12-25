import { INTRO, PARTS, PART_RULES, powerUsed, rigOf, type Mount, type PartId } from '../config/parts';
import type { Choice, Offer, Trial } from '../run/trial';
import { fitRig } from '../config/parts';
import { RIGS } from '../config/tuning';
import { $ } from './hud';

const MOUNT_NAMES: Record<Mount, string> = { front: 'Front', left: 'Left', right: 'Right', rear: 'Rear' };

export interface SalvageHooks {
  /** Something changed: redraw the rig with this selection. */
  show(selection: Choice, fitted: boolean): void;
  go(): void;
}

/** Pick one reward, see it on the rig, fit it, change your mind, drive on. */
export class SalvageScreen {
  private trial: Trial | null = null;
  private selection: Choice = { kind: 'scrap' };

  constructor(private hooks: SalvageHooks) {
    $('salvage-go').addEventListener('click', () => this.primary());
    $('salvage-undo').addEventListener('click', () => {
      if (this.trial?.undo()) this.render();
    });
  }

  open(trial: Trial): void {
    this.trial = trial;
    this.selection = trial.recommend();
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
    const best = t.recommend();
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
    this.details(t, done);

    const next = t.next!;
    $('salvage-next').innerHTML = `<b>Next: ${rigOf(next).name}</b> ${INTRO[next]}`;
    const s = this.selection;
    $('salvage-go').textContent = done ? `Fight ${t.index + 2} of 3`
      : s.kind === 'part' ? `Fit ${PARTS[s.part].name.toLowerCase()}` : s.kind === 'repair' ? 'Repair' : 'Take scrap';
    $('salvage-undo').hidden = !done;
    this.hooks.show(s, done);
  }

  private row(o: Offer, best: Choice, done: boolean): HTMLElement {
    const b = document.createElement('button');
    b.className = 'offer';
    b.setAttribute('role', 'radio');
    const s = this.selection;
    const mine = o.kind === s.kind && (o.kind !== 'part' || (s.kind === 'part' && s.part === o.part));
    b.setAttribute('aria-checked', String(mine));
    const suggested = o.kind === best.kind && (o.kind !== 'part' || (best.kind === 'part' && best.part === o.part));
    const [name, line] = this.describe(o);
    b.dataset.offer = o.kind === 'part' ? o.part : o.kind;
    b.innerHTML = `<b>${name}${suggested && !done ? '<em>Suggested</em>' : ''}</b><span>${line}</span>`;
    b.disabled = (o.kind === 'part' && o.blocked !== null) || (done && !mine);
    b.addEventListener('click', () => {
      if (o.kind === 'part') {
        const keep = s.kind === 'part' && s.part === o.part ? s.mount : o.mounts[0]!;
        this.select({ kind: 'part', part: o.part, mount: keep });
      } else this.select({ kind: o.kind });
    });
    return b;
  }

  private describe(o: Offer): [string, string] {
    if (o.kind === 'scrap') return [`Strip it for ${o.amount} scrap`, 'Adds to your trial record. There is no shop yet.'];
    if (o.kind === 'repair') return ['Basic repair', `Restores up to ${o.hp} health.`];
    return [PARTS[o.part].name, o.blocked ?? PARTS[o.part].effect];
  }

  /** Before and after, so weight and handling are never a surprise. */
  private details(t: Trial, done: boolean): void {
    const s = this.selection;
    const mounts = $('mounts');
    mounts.innerHTML = '';
    const before = done && s.kind === 'part' ? t.loadout.fittings.slice(0, -1) : t.loadout.fittings;
    const after = s.kind === 'part' ? [...before, { part: s.part as PartId, mount: s.mount }] : before;
    if (s.kind === 'part') {
      const offer = t.offers.find((o) => o.kind === 'part' && o.part === s.part);
      const options = offer?.kind === 'part' ? offer.mounts : [];
      for (const m of options) {
        const b = document.createElement('button');
        b.textContent = MOUNT_NAMES[m];
        b.dataset.mount = m;
        b.setAttribute('aria-pressed', String(m === s.mount));
        b.disabled = done && m !== s.mount;
        b.addEventListener('click', () => this.select({ ...s, mount: m }));
        mounts.append(b);
      }
    }
    const a = fitRig(RIGS[t.rig], before);
    const b = fitRig(RIGS[t.rig], after);
    const line = (label: string, x: number, y: number, digits: number, unit: string, lowerIsWorse: boolean) => {
      const same = x.toFixed(digits) === y.toFixed(digits);
      const cls = same ? '' : (y > x) === lowerIsWorse ? 'up' : 'down';
      return `<div><dt>${label}</dt><dd class="${cls}">${same ? '' : `${x.toFixed(digits)} → `}<b>${y.toFixed(digits)}</b>${unit}</dd></div>`;
    };
    $('stats').innerHTML = [
      line('Weight', a.mass, b.mass, 0, '', false),
      line('Top speed', a.maxSpeed, b.maxSpeed, 1, ' m/s', true),
      line('Turning', a.turnDeg, b.turnDeg, 0, '°/s', true),
      line('Power', powerUsed(t.rig, before), powerUsed(t.rig, after), 0, ` of ${PART_RULES.powerCapacity}`, false),
    ].join('');
  }
}
