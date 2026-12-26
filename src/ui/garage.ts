import {
  PARTS, PART_IDS, PART_RULES, SLOTS, STOCK, isOutside, powerLimit, powerUsed, resale, type Fitting, type Mount, type PartId,
} from '../config/parts';
import { RIGS, type PlayerRigId } from '../config/tuning';
import { TUNINGS, UNTUNED, type Tune } from '../config/upgrades';
import { fitSpare, move, place, sellFitted, sellSpare, takeOff, without, type Loadout, type Plan } from '../run/garage';
import type { Run } from '../run/run';
import { $ } from './hud';
import { MOUNT_NAMES, controlsLine, statRows } from './stats';

type Slot = Mount | 'storage';
/** Something that could be fitted or sold: on the rig, in storage, or free in the test garage. */
type Item = { from: 'rig'; mount: Mount } | { from: 'spare'; index: number } | { from: 'shelf'; part: PartId };

export interface GarageHooks {
  show(fittings: Fitting[], highlight: Mount | null, tune?: Tune): void;
  /** Back to where the run was, or to the menu from the test garage. */
  back(): void;
  go(): void;
}

/**
 * Sockets on the left, the rig on the right. In a run it works on what you
 * own. From the menu it is a test garage with every part free to try.
 */
export class GarageScreen {
  private run: Run | null = null;
  private rig: PlayerRigId = 'gladiator';
  private bench: Loadout = { hp: 1, fittings: [], spares: [], broken: [], scrap: 0 };
  private undoStack: Loadout[] = [];
  /** Test garage only: try the weapon upgrades without earning them. */
  private trial: Tune = UNTUNED;
  /** Changes made to a run since coming in. Undo here goes back no further. */
  private edits = 0;
  private slot: Slot = 'front';
  private item: Item | null = null;

  constructor(private hooks: GarageHooks) {
    $('garage-go').addEventListener('click', () => (this.run ? hooks.back() : hooks.go()));
    $('garage-back').addEventListener('click', () => hooks.back());
    $('garage-undo').addEventListener('click', () => this.undo());
    $('garage-stock').addEventListener('click', () => this.commit({ ok: true, displaced: null, loadout: { ...this.bench, fittings: STOCK[this.rig] } }));
  }

  openRun(run: Run): void {
    this.run = run;
    this.edits = 0;
    this.rig = run.rig;
    // Start on whatever is waiting in storage, since that is why people come here.
    this.pick(run.loadout.spares.length ? 'storage' : 'front');
  }

  openBench(rig: PlayerRigId, fittings: Fitting[], tune: Tune): void {
    this.trial = tune;
    this.run = null;
    this.rig = rig;
    this.bench = { hp: RIGS[rig].hp, fittings, spares: [], broken: [], scrap: 0 };
    this.undoStack = [];
    this.pick(STOCK[rig][0]!.mount);
  }

  get fittings(): Fitting[] { return this.loadout.fittings; }
  get tune(): Tune { return this.trial; }
  private get loadout(): Loadout { return this.run?.loadout ?? this.bench; }

  private pick(slot: Slot): void {
    this.slot = slot;
    const on = this.loadout.fittings.find((f) => f.mount === slot);
    this.item = slot === 'storage' ? (this.loadout.spares.length ? { from: 'spare', index: 0 } : null) : on ? { from: 'rig', mount: on.mount } : null;
    this.render();
  }

  private choose(item: Item): void {
    this.item = item;
    this.render();
  }

  private commit(plan: Plan): void {
    if (!plan.ok) return;
    if (this.run) this.edits += Number(this.run.edit(plan));
    else {
      this.undoStack.push(this.bench);
      // The test garage has every part on the shelf, so it needs no storage.
      this.bench = { ...plan.loadout, spares: [] };
    }
    this.pick(this.slot);
  }

  private undo(): void {
    if (this.run) {
      if (this.edits > 0 && this.run.undo()) this.edits -= 1;
    }
    else if (this.undoStack.length) this.bench = this.undoStack.pop()!;
    this.pick(this.slot);
  }

  private partOf(item: Item): PartId {
    if (item.from === 'shelf') return item.part;
    if (item.from === 'spare') return this.loadout.spares[item.index]!;
    return this.loadout.fittings.find((f) => f.mount === item.mount)!.part;
  }

  /** What fitting an item to a mount would do. Null when it is already there. */
  private planFor(item: Item, mount: Mount): Plan | null {
    const l = this.loadout;
    if (item.from === 'spare') return fitSpare(this.rig, l, item.index, mount);
    if (item.from === 'shelf') return place(this.rig, l, item.part, mount);
    return item.mount === mount ? null : move(this.rig, l, item.mount, mount);
  }

  /** Everything that belongs in the list for the current socket. */
  private items(): Item[] {
    const { slot } = this;
    const l = this.loadout;
    const spares = l.spares.map((_, index): Item => ({ from: 'spare', index }));
    if (slot === 'storage') return spares;
    const fits = (i: Item) => PARTS[this.partOf(i)].mounts.includes(slot);
    const here = l.fittings.find((f) => f.mount === slot);
    if (!this.run) {
      return PART_IDS.filter((p) => PARTS[p].mounts.includes(slot))
        .map((part): Item => (here?.part === part ? { from: 'rig', mount: slot } : { from: 'shelf', part }));
    }
    const fitted = l.fittings.map((f): Item => ({ from: 'rig', mount: f.mount })).filter(fits);
    // The one already here comes first.
    fitted.sort((a, b) => Number(b.from === 'rig' && b.mount === slot) - Number(a.from === 'rig' && a.mount === slot));
    return [...fitted, ...spares.filter(fits)];
  }

  private render(): void {
    const l = this.loadout;
    const t = this.run;
    $('garage-title').textContent = t ? 'Garage' : `${RIGS[this.rig].name} garage`;
    $('garage-sub').textContent = t ? `${l.scrap} scrap` : 'All parts are free';

    const sockets = $('sockets');
    sockets.innerHTML = '';
    const cell = (slot: Slot, label: string, value: string, empty: boolean) => {
      const b = document.createElement('button');
      b.className = 'socket';
      b.dataset.slot = slot;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(this.slot === slot));
      b.classList.toggle('empty', empty);
      b.innerHTML = `<small>${label}</small><b>${value}</b>`;
      b.addEventListener('click', () => this.pick(slot));
      sockets.append(b);
    };
    for (const m of SLOTS) {
      const f = l.fittings.find((x) => x.mount === m);
      const gone = !f && l.broken.some((x) => x.mount === m);
      cell(m, MOUNT_NAMES[m], f ? PARTS[f.part].name.replace('Burst cannon', 'Cannon') : gone ? 'Broken off' : isOutside({ mount: m }) ? 'Empty' : 'Standard', !f);
    }
    if (t) cell('storage', 'Storage', `${l.spares.length} of ${PART_RULES.maxSpares}`, !l.spares.length);
    {
      const p = document.createElement('div');
      p.className = 'socket meter';
      p.innerHTML = `<small>Power</small><b>${powerUsed(l.fittings)} of ${powerLimit(l.fittings)}</b>`;
      sockets.append(p);
    }

    const same = (a: Item | null, b: Item) => JSON.stringify(a) === JSON.stringify(b);
    const list = $('choices');
    list.innerHTML = '';
    const items = this.items();
    const many = items.length > 4;
    list.classList.toggle('many', many);
    for (const i of items) {
      const part = this.partOf(i);
      const b = document.createElement('button');
      b.className = 'choice';
      b.dataset.part = part;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(same(this.item, i)));
      const plan = this.slot === 'storage' ? null : this.planFor(i, this.slot);
      b.classList.toggle('no', !!plan && !plan.ok);
      const where = i.from !== 'rig' ? '' : i.mount === this.slot ? 'Fitted' : `From ${MOUNT_NAMES[i.mount].toLowerCase()}`;
      b.innerHTML = `<b>${PARTS[part].name}</b><span>${where || (many ? `${PARTS[part].power} power` : `${PARTS[part].power} power, ${PARTS[part].mass} weight`)}</span>`;
      b.addEventListener('click', () => this.choose(i));
      list.append(b);
    }
    if (this.slot === 'storage') {
      for (const f of l.broken) {
        const b = document.createElement('button');
        b.className = 'choice no';
        b.disabled = true;
        b.innerHTML = `<b>${PARTS[f.part].name}</b><span>Broken. Mend at a stop</span>`;
        list.append(b);
      }
    }
    if (!items.length && !list.childElementCount) {
      const p = document.createElement('p');
      p.textContent = this.slot === 'storage' ? 'Nothing in storage.' : `You have nothing that fits the ${this.slot}.`;
      list.append(p);
    }

    this.details();
    const undo = t ? this.edits > 0 : this.undoStack.length > 0;
    $('garage-undo').hidden = !undo;
    $('garage-stock').hidden = !!t;
    $('garage-go').textContent = t ? 'Done' : 'Test fight';
    $('garage-back').hidden = !!t;
  }

  private details(): void {
    const l = this.loadout;
    const { item, slot } = this;
    const bar = $('garage-acts');
    bar.innerHTML = '';
    const act = (id: string, label: string, plan: Plan | null, strong = false) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.dataset.act = id;
      b.classList.toggle('strong', strong);
      b.disabled = !!plan && !plan.ok;
      if (plan) b.addEventListener('click', () => this.commit(plan));
      bar.append(b);
    };

    let note = '';
    let bad = false;
    let after = l.fittings;
    let light: Mount | null = slot === 'storage' ? null : slot;
    if (item) {
      const part = this.partOf(item);
      note = PARTS[part].effect;
      let mount = slot === 'storage' ? null : slot;
      if (!mount) {
        // From storage, offer the best place that works.
        const all = PARTS[part].mounts.map((m) => ({ m, plan: this.planFor(item, m)! }));
        const best = all.find((x) => x.plan.ok && !x.plan.displaced) ?? all.find((x) => x.plan.ok) ?? all[0]!;
        mount = best.m;
        light = best.m;
      }
      const plan = this.planFor(item, mount);
      if (plan) {
        const where = MOUNT_NAMES[mount].toLowerCase();
        if (plan.ok) {
          after = plan.loadout.fittings;
          if (plan.displaced && this.run) note += ` Your ${PARTS[plan.displaced].name.toLowerCase()} goes to storage.`;
        } else {
          note = plan.reason;
          bad = true;
        }
        const taken = l.fittings.some((f) => f.mount === mount);
        act('fit', `${item.from === 'rig' ? 'Move' : taken ? 'Swap' : 'Fit'} to ${where}`, plan, true);
      } else if (item.from === 'rig') {
        const off = this.run ? takeOff(l, item.mount) : without(l, item.mount);
        act('off', this.run ? 'Store' : 'Take off', off);
        if (!off.ok) note = off.reason;
        const { part: own, first, paths } = TUNINGS[this.rig];
        if (!this.run && part === own) {
          const looks: { tune: Tune; name: string; effect: string }[] = [{ tune: UNTUNED, name: 'As built', effect: PARTS[own].effect },
            { tune: { level: 1, path: null, tough: false }, ...first }, ...paths.map((x) => ({ tune: { level: 2, path: x.id, tough: false } as Tune, name: x.name, effect: x.effect }))];
          const at = looks.findIndex((x) => x.tune.level === this.trial.level && x.tune.path === this.trial.path);
          const b = document.createElement('button');
          b.innerHTML = `${looks[at]!.name}<small>Tap to change upgrade</small>`;
          b.dataset.act = 'tune';
          b.addEventListener('click', () => {
            this.trial = looks[(at + 1) % looks.length]!.tune;
            this.render();
          });
          bar.append(b);
          note = looks[at]!.effect;
        }
      }
      if (this.run && item.from !== 'shelf' && !(item.from === 'rig' && item.mount !== slot)) {
        act('sell', `Sell for ${resale(part)}`, item.from === 'spare' ? sellSpare(l, item.index) : sellFitted(l, item.mount));
      }
    } else if (slot !== 'storage') note = l.broken.some((f) => f.mount === slot) ? 'This one broke off. Mend it at a service stop, or fit something else.' : isOutside({ mount: slot }) ? 'Empty socket.' : `Standard ${slot}. Service stops sell others.`;
    else if (l.broken.length) note = 'Broken parts take no space. A service stop mends them.';
    $('garage-note').textContent = note;
    $('garage-note').classList.toggle('bad', bad);
    $('garage-stats').innerHTML = statRows(this.rig, l.fittings, after);
    $('garage-controls').innerHTML = controlsLine(this.rig, after);
    this.hooks.show(after, light, this.run ? undefined : this.trial);
  }
}
