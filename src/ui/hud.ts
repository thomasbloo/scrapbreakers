import { MODS } from '../config/mods';
import { PARTS } from '../config/parts';
import { RUN } from '../config/run';
import { BLADE, CANNON, COIL, FLAIL, MAGNET, REPAIR, SHOVE, type RigDef } from '../config/tuning';
import type { TouchController } from '../input/touch';
import type { View } from '../render/view';
import type { Duel, HitInfo, SimEvent, WeaponId } from '../sim/duel';
import { clamp } from '../sim/math';
import type { Action, Intent, Robot, RobotPart } from '../sim/robot';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const WEAPON_NAMES: Record<WeaponId, string> = {
  blade: 'Blade', spikes: 'Front spikes', saw: 'Saw', cannon: 'Cannon', piston: 'Shove piston', mine: 'Mine', arc: 'Electric arc', body: 'Body check', wall: 'Wall crash', zone: 'Closing ring',
  drum: 'Crushing drum', rebound: 'Rebound', press: 'Press', fire: 'Fire vent', barrel: 'Barrel blast', flame: 'Flame jet', flail: 'Flail', oil: 'Burning oil', track: 'Floor saw', load: 'Swinging container', wreck: 'Falling wreck',
};

const ICONS: Record<string, string> = {
  slash: '<path d="M8 40c-3-14 6-31 32-34-9 5-19 13-24 24l8 3z"/>',
  handbrake: '<path fill-rule="evenodd" d="M24 5a19 19 0 1 0 0 38 19 19 0 0 0 0-38m0 6a13 13 0 1 1 0 26 13 13 0 0 1 0-26"/><path d="M21 15h6v12h-6zm0 14h6v5h-6z"/>',
  gun: '<path d="M21 3h6v11h-6zm0 31h6v11h-6zM3 21h11v6H3zm31 0h11v6H34z"/><circle cx="24" cy="24" r="4" style="fill:inherit;stroke:none"/>',
  shove: '<path d="M4 18h17v12H4zM24 8h6v32h-6zM33 14l12 10-12 10z"/>',
  flame: '<path fill-rule="evenodd" d="M25 3c2 9 13 14 13 27a14 14 0 0 1-28 0c0-7 4-10 5-16 3 2 5 5 5 9 4-5 6-11 5-20m-1 26c-4 4-6 6-6 9a6 6 0 0 0 12 0c0-4-4-5-6-9"/>',
  spin: '<path d="M24 9a15 15 0 1 0 15 15h-6a9 9 0 1 1-9-9z"/><circle cx="35" cy="12" r="7" style="fill:inherit;stroke:none"/>',
  magnet: '<path fill-rule="evenodd" d="M8 6h10v18a6 6 0 0 0 12 0V6h10v18a16 16 0 0 1-32 0zm0 8h10v-3H8zm22 0h10v-3H30z"/>',
};
export const LABELS: Record<string, string> = { slash: 'Slash', handbrake: 'Brake', gun: 'Gun', shove: 'Shove', magnet: 'Pull', flame: 'Burn', spin: 'Spin' };

const INTENTS: Record<Intent, [text: string, cls: string]> = {
  idle: ['', ''], approach: ['Closing in', ''], lineup: ['Lining up', ''], reposition: ['Backing off', ''],
  telegraph: ['Aiming a charge', 'warn'], locked: ['Locked on, move!', 'danger'], charge: ['Charging', 'danger'],
  recover: ['Stalled, hit it!', 'open'],
  circle: ['Circling', ''], spinup: ['Saw spinning up', 'warn'], press: ['Cutting in, boost clear!', 'danger'],
  aim: ['Taking aim', 'warn'], aimlock: ['Aim locked, move!', 'danger'], fire: ['Firing', 'danger'], reload: ['Reloading, rush it!', 'open'],
  windup: ['Winding up a shove', 'warn'], shove: ['Shoving', 'danger'],
  ignite: ['Lighting up, get clear!', 'warn'], burn: ['Breathing fire, get behind!', 'danger'],
  swingwarn: ['Swinging your arm, dodge!', 'warn'], pullwarn: ['Pull coming, get away!', 'warn'],
  flee: ['Getting away', ''], wait: ['Waiting for your boost', ''], doubt: ['Hesitating, hit it!', 'open'], guard: ['Covering itself', ''],
  gloat: ['Showing off, hit it!', 'open'], flank: ['Flanking you', ''], overrun: ['Overshot, chase it!', 'open'],
  spinwarn: ['Spinning up, back off!', 'warn'], whirl: ['Lead it into a wall!', 'danger'], mend: ['Repairing its partner', 'warn'],
  lift: ['Dropping wrecks, move!', 'warn'], lure: ['Magnet coming down, boost!', 'warn'],
  intake: ['Intake starting, get out!', 'warn'], suck: ['Pulling you in, boost!', 'danger'],
};

/** Write to the DOM only when something changed. */
class Cached {
  private seen = new Map<string, string>();
  set(key: string, value: string, apply: (v: string) => void): void {
    if (this.seen.get(key) === value) return;
    this.seen.set(key, value);
    apply(value);
  }
  forget(key: string): void { this.seen.delete(key); }
  reset(): void { this.seen.clear(); }
}

export class Hud {
  private root = $('hud');
  /** Big action button, then the smaller one. */
  private buttons = [$('primary'), $('second')];
  private boost = $('boost');
  private stick = $('stick');
  private knob = $('knob');
  private foes = $('foes');
  /** One per opponent. */
  private arrows: HTMLElement[] = [];
  private banner = $('banner');
  private passive = $('passive');
  private cache = new Cached();
  private floats: HTMLElement[] = [];
  private nextFloat = 0;
  private noteLeft = 0;
  private noteDamage = 0;
  private bannerLeft = 0;

  constructor() {
    const holder = $('floats');
    for (let i = 0; i < 14; i++) {
      const el = document.createElement('div');
      el.className = 'float';
      holder.append(el);
      this.floats.push(el);
    }
    const arrow = $('arrows').firstElementChild!;
    this.arrows = [arrow, ...Array.from({ length: RUN.maxFoes - 1 }, () => arrow.cloneNode(true))] as HTMLElement[];
    $('arrows').append(...this.arrows);
    for (const b of this.buttons) b.querySelector('.pips')!.innerHTML = '<i></i>'.repeat(CANNON.magazine);
  }

  start(duel: Duel, round = '', tip = ''): void {
    this.tip = tip;
    this.cache.reset();
    const rig: RigDef = duel.player.rig;
    $('me-name').textContent = rig.name;
    this.listFoes(duel);
    $('me-parts').innerHTML = this.chips(duel.player.parts.filter((p) => Number.isFinite(p.full)));
    const actions = duel.player.actions;
    this.buttons.forEach((el, i) => {
      const kind = actions[i]?.kind;
      el.hidden = !kind;
      el.classList.remove('gone');
      el.querySelector('.icon')!.innerHTML = kind ? ICONS[kind]! : '';
      el.querySelector('label')!.textContent = kind ? LABELS[kind]! : '';
      el.querySelector<HTMLElement>('.pips')!.hidden = kind !== 'gun';
    });
    this.listLamps(duel.player);
    this.passive.classList.toggle('high', actions[0]?.kind === 'gun');
    this.passive.classList.toggle('top', actions.length > 1);
    $('round').textContent = round;
    $('me-note').textContent = '';
    this.noteLeft = this.noteDamage = this.bannerLeft = 0;
    this.banner.innerHTML = '';
    for (const f of this.floats) f.classList.remove('pop');
    this.root.hidden = false;
  }

  /** One opponent gets a full panel. Several get a slim row each, and their parts are marked in the arena. */
  private listFoes(duel: Duel): void {
    const list = duel.robots.slice(1);
    const several = list.length > 1;
    this.foes.classList.toggle('several', several);
    this.foes.innerHTML = list.map((r) => `<div class="foe-row" data-index="${r.index}">
      <div class="who"><b class="foe-name">${r.rig.name}</b><span></span></div>
      <div class="hp"><i class="lag"></i><i class="fill"></i></div>
      <div class="foe-parts">${several ? '' : this.chips(r.parts.filter((p) => p.part !== 'drum'))}</div>
      <div class="note intent"></div></div>`).join('');
  }

  private chips(parts: RobotPart[]): string {
    return parts.map((p) => `<div data-mount="${p.mount}">${PARTS[p.part].name}<i></i></div>`).join('');
  }

  /** How much each part has left. */
  private wear(r: Robot, holder: HTMLElement): void {
    for (const part of r.parts) {
      const el = holder.querySelector<HTMLElement>(`[data-mount=${part.mount}]`);
      if (!el) continue;
      const left = part.intact ? clamp(part.durability / part.full, 0, 1) : 0;
      this.cache.set(`part${r.index}-${part.mount}`, left.toFixed(2), () => {
        el.className = !part.intact ? 'lost' : left < 0.6 ? 'worn' : '';
        el.querySelector('i')!.style.transform = `scaleX(${left})`;
      });
    }
  }

  private updateFoe(duel: Duel, r: Robot): void {
    const c = this.cache;
    const row = this.foes.children[r.index - 1] as HTMLElement;
    const f = clamp(r.hp / r.rig.hp, 0, 1);
    c.set(`foe${r.index}`, f.toFixed(3), (v) => {
      for (const bar of row.querySelectorAll<HTMLElement>('.hp i')) bar.style.transform = `scaleX(${v})`;
      row.querySelector('.who span')!.textContent = `${Math.ceil(r.hp)}`;
      row.classList.toggle('down', r.dead);
    });
    const intent = duel.phase === 'fight' && !r.dead ? (r.stun > 0 ? 'recover' : r.intent) : 'idle';
    // It has seen you dodge that way before. The arrows on the floor show the side it bets on.
    const guess = !!r.mind?.reads && (intent === 'telegraph' || intent === 'aim');
    c.set(`intent${r.index}`, `${intent}|${guess}`, () => {
      const several = duel.robots.length > 2;
      const [text, cls] = guess ? [several ? 'Guessing' : 'Guessing your dodge', 'warn'] : several && intent === 'wait' ? ['Waiting', ''] : INTENTS[intent];
      row.querySelector('.intent')!.innerHTML = text ? `<span class="${cls}"><b>${text}</b></span>` : '';
    });
    this.wear(r, row);
  }

  hide(): void { this.root.hidden = true; }

  handle(events: SimEvent[], duel: Duel, view: View): void {
    for (const e of events) {
      if (e.type === 'count') this.say(String(e.value), this.tip, 1.1);
      else if (e.type === 'start') this.say('Fight!', '', 0.7);
      else if (e.type === 'overtime') this.say('Overtime', 'Get to the middle. The ring is closing.', 2.8);
      else if (e.type === 'ko') {
        const r = duel.robots[e.robot]!;
        if (r.out) this.float(view, r.pos.x, r.pos.z, `${r.rig.name} down`, 'info', 24);
        else this.say('Knockout', '', 2);
      } else if (e.type === 'mod') this.float(view, e.at.x, e.at.z, MODS[e.mod].name, 'mod', 18);
      else if (e.type === 'result' && e.result.by !== 'knockout') {
        this.say(e.result.by === 'endured' ? 'You held out' : e.result.by === 'escaped' ? 'It got away' : 'Time', '', 1.6);
      }
      else if (e.type === 'partBroken') {
        this.float(view, e.at.x, e.at.z, `${PARTS[e.part].name} ${e.robot ? 'destroyed' : 'lost'}`, e.robot ? 'part' : 'hurt', 22);
        if (e.robot === 0) this.loseControl(duel);
      } else if (e.type === 'partBack') this.regain(duel);
      else if (e.type === 'unarmed') this.say('Main weapon gone', 'Ram its sides. It hardly hurts you, and your bent brackets cut like spikes.', 3);
      else if (e.type === 'mood') {
        const r = duel.robots[e.robot]!;
        this.float(view, r.pos.x, r.pos.z, e.mood === 'reckless' ? 'Reckless!' : 'On its guard', 'info', 20);
      }
      else if (e.type === 'denied' && e.reason === 'boost') this.refuse(this.boost);
      else if (e.type === 'denied') this.float(view, duel.player.pos.x, duel.player.pos.z, e.reason === 'arc' ? 'Turn the gun side to it' : 'Out of range', 'info', 17);
      else if (e.type === 'hit') this.hit(e.hit, view);
    }
  }

  /** A button or lamp whose part has gone says so and goes dark. */
  private loseControl(duel: Duel): void {
    const p = duel.player;
    p.actions.forEach((a, i) => {
      if (!a.part || a.part.intact) return;
      this.buttons[i]!.classList.add('gone');
      this.buttons[i]!.querySelector('label')!.textContent = 'Lost';
    });
    this.listLamps(p);
  }

  /** The field weld put something back. */
  private regain(duel: Duel): void {
    duel.player.actions.forEach((a, i) => {
      if (!a.part?.intact) return;
      this.buttons[i]!.classList.remove('gone');
      this.buttons[i]!.querySelector('label')!.textContent = LABELS[a.kind]!;
    });
    this.listLamps(duel.player);
  }

  private listLamps(p: Robot): void {
    const automatic = [p.rig.spikes && ['spikes', 'Spikes'], p.has('saw') && ['saw', 'Saw'],
      p.has('coil') && ['coil', 'Coil'], p.has('mines') && ['mines', 'Mines'], p.has('repair') && ['repair', 'Repair']].filter(Boolean) as [string, string][];
    this.passive.innerHTML = automatic.map(([id, name]) => `<div data-id="${id}">${name}<em>auto</em></div>`).join('');
    for (const [id] of automatic) this.cache.forget(id);
  }

  /** Shake a button that was pressed while recharging, so the press is not a mystery. */
  private refuse(el: HTMLElement): void {
    el.classList.remove('refused');
    void el.offsetWidth;
    el.classList.add('refused');
  }

  private hit(h: HitInfo, view: View): void {
    const size = clamp(17 + h.damage * 0.45, 17, 34);
    // Rivals trading blows is their business. Showing every number would bury yours.
    if (h.target !== 0 && h.source) return;
    const on = h.blocked ? ' shielded' : h.part ? ` ${PARTS[h.part.id].name.toLowerCase()}` : h.flank ? ' flank!' : '';
    this.float(view, h.point.x, h.point.z, `${Math.round(h.damage)}${on}`, h.target === 0 ? 'hurt' : h.part ? 'part' : 'mine', size);
    // A scrape right after a big hit must not hide what really hurt.
    if (h.target === 0 && (h.damage >= this.noteDamage || this.noteLeft < 0.9)) {
      this.noteDamage = h.damage;
      const where = ['zone', 'press', 'fire', 'barrel', 'oil', 'track', 'load', 'wreck'].includes(h.weapon) ? '' : h.side === 'front' ? ', head-on' : h.side === 'rear' ? ', from behind' : `, on your ${h.side}`;
      $('me-note').textContent = `−${Math.round(h.damage)} ${WEAPON_NAMES[h.weapon]}${where}`;
      this.noteLeft = 1.8;
    }
  }

  private float(view: View, x: number, z: number, text: string, cls: string, size: number): void {
    const el = this.floats[this.nextFloat]!;
    this.nextFloat = (this.nextFloat + 1) % this.floats.length;
    const p = view.project(x, 1.8, z);
    el.className = `float ${cls}`;
    el.textContent = text;
    el.style.fontSize = `${size}px`;
    el.style.transform = `translate(${p.x + (Math.random() - 0.5) * 24}px, ${p.y}px) translate(-50%, -100%)`;
    void el.offsetWidth; // restart the animation
    el.classList.add('pop');
  }

  private say(text: string, sub: string, seconds: number): void {
    this.banner.innerHTML = `<span class="beat">${text}</span>${sub ? `<small>${sub}</small>` : ''}`;
    this.bannerLeft = seconds;
  }

  update(duel: Duel, view: View, touch: TouchController, size: { w: number; h: number }, dt: number): void {
    const c = this.cache;
    const p = duel.player;

    if (this.noteLeft > 0 && (this.noteLeft -= dt) <= 0) {
      this.noteDamage = 0;
      $('me-note').textContent = '';
    }
    if (this.bannerLeft > 0 && (this.bannerLeft -= dt) <= 0) this.banner.innerHTML = '';

    c.set('me', clamp(p.hp / p.rig.hp, 0, 1).toFixed(3), (v) => {
      $('me-fill').style.transform = $('me-lag').style.transform = `scaleX(${v})`;
      $('me-hp').textContent = `${Math.ceil(p.hp)}`;
    });
    this.wear(p, $('me-parts'));
    for (const r of duel.robots) if (r.index > 0) this.updateFoe(duel, r);
    c.set('low', String(p.hp / p.rig.hp < 0.3), (v) => this.root.classList.toggle('low', v === 'true'));

    // Fights with a clock count down, the rest count up.
    const t = duel.goal ? Math.ceil(duel.timeLeft - 1e-6) : Math.floor(duel.time + 1e-6);
    c.set('clock', `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, (v) => {
      $('time').textContent = v;
      $('clock').classList.toggle('over', duel.goal ? duel.timeLeft < 10 : duel.time >= duel.overtimeAt);
    });

    this.control(this.boost, 'boost', 1 - p.boostCooldown / p.rig.boost.cooldown, p.boostCooldown <= 0, touch.boostDown);
    p.actions.forEach((a, i) => this.action(a, i, p, !!touch.buttons[i]!.press));
    const coil = p.find('coil');
    if (coil) {
      c.set('coil', String(coil.charge), (v) => {
        this.lamp('coil', coil.charge === COIL.every - 1);
        this.passive.querySelector('[data-id=coil] em')!.textContent = `${v}/${COIL.every}`;
      });
    }
    if (p.has('saw')) {
      c.set('saw', String(p.parts.some((x) => x.part === 'saw' && x.biting)), (v) => this.lamp('saw', v === 'true'));
    }
    const arm = p.find('repair');
    if (arm) {
      c.set('repair', `${arm.biting}|${Math.ceil(REPAIR.max - p.mended)}`, () => {
        this.lamp('repair', arm.biting);
        this.passive.querySelector('[data-id=repair] em')!.textContent = `${Math.ceil(REPAIR.max - p.mended)} left`;
      });
    }
    if (p.rig.spikes) {
      const f = { x: Math.sin(p.heading), z: Math.cos(p.heading) };
      const live = p.vel.x * f.x + p.vel.z * f.z > 3.5;
      c.set('spikes', String(live), (v) => this.lamp('spikes', v === 'true'));
    }

    this.placeStick(touch, size);
    this.placeAim(touch);
    this.arrows.forEach((el, i) => this.placeArrow(el, i, duel, view, size));
  }

  /** One line shown under the countdown. */
  private tip = '';

  private lamp(id: string, on: boolean): void {
    this.passive.querySelector(`[data-id=${id}]`)?.classList.toggle('live', on);
  }

  private action(a: Action, i: number, p: Robot, held: boolean): void {
    const part = a.part;
    let fill = 1;
    if (part?.part === 'swing') fill = 1 - part.cooldown / BLADE.cooldown;
    else if (part?.part === 'piston') fill = 1 - part.cooldown / SHOVE.cooldown;
    else if (part?.part === 'magnet') fill = 1 - part.cooldown / MAGNET.cooldown;
    else if (part?.part === 'cannon') fill = part.reload > 0 ? 1 - part.reload / CANNON.reload : 1;
    else if (part?.part === 'flail') fill = 1 - part.cooldown / FLAIL.cooldown;
    else if (part?.part === 'flamer') fill = 1 - part.heat;
    const el = this.buttons[i]!;
    const ready = part?.part === 'flamer' ? part.reload <= 0 : fill >= 1;
    this.control(el, `action${i}`, fill, ready, (a.kind === 'handbrake' && p.handbrake) || held);
    if (part?.part !== 'cannon') return;
    this.cache.set(`ammo${i}`, String(part.ammo), () => {
      [...el.querySelector('.pips')!.children].forEach((pip, n) => pip.classList.toggle('out', n >= part.ammo));
    });
  }

  private control(el: HTMLElement, key: string, fill: number, ready: boolean, down: boolean): void {
    this.cache.set(key, `${clamp(fill, 0, 1).toFixed(2)}|${ready}|${down}`, () => {
      el.classList.toggle('ready', ready);
      el.classList.toggle('wait', !ready);
      el.classList.toggle('down', down);
      (el.querySelector('.fill') as SVGCircleElement).style.strokeDashoffset = String(100 - clamp(fill, 0, 1) * 100);
    });
  }

  private placeStick(touch: TouchController, size: { w: number; h: number }): void {
    const s = touch.stick;
    const inset = touch.layout.inset;
    const x = s ? s.baseX : inset.left + 92;
    const y = s ? s.baseY : size.h - inset.bottom - 84;
    let kx = 0;
    let ky = 0;
    if (s) {
      const dx = s.x - s.baseX;
      const dy = s.y - s.baseY;
      const k = Math.min(1, 50 / (Math.hypot(dx, dy) || 1));
      kx = dx * k;
      ky = dy * k;
    }
    this.cache.set('stick', `${x | 0},${y | 0},${kx | 0},${ky | 0},${!!s}`, () => {
      this.stick.style.transform = `translate(${x}px, ${y}px)`;
      this.knob.style.transform = `translate(${kx}px, ${ky}px)`;
      this.stick.classList.toggle('idle', !s);
    });
  }

  private placeAim(touch: TouchController): void {
    touch.buttons.forEach((b, i) => {
      const a = b.kind === 'gun' ? b.offset : null;
      this.cache.set(`aim${i}`, a ? `${a.x | 0},${a.y | 0}` : '', () => {
        const el = this.buttons[i]!.querySelector<HTMLElement>('.aim')!;
        el.style.opacity = a ? '0.9' : '0';
        if (!a) return;
        const k = Math.min(1, 46 / (Math.hypot(a.x, a.y) || 1));
        el.style.transform = `translate(${a.x * k}px, ${a.y * k}px)`;
      });
    });
  }

  private placeArrow(el: HTMLElement, i: number, duel: Duel, view: View, size: { w: number; h: number }): void {
    const foe = duel.robots[i + 1];
    const at = foe ? view.project(foe.pos.x, 0.6, foe.pos.z) : null;
    const margin = 14;
    const off = !!foe && !!at && !foe.dead && (at.x < margin || at.x > size.w - margin || at.y < margin || at.y > size.h - margin);
    this.cache.set(`arrowOn${i}`, String(off), (v) => { el.style.display = v === 'true' ? 'block' : 'none'; });
    if (!off || !foe || !at) return;
    // Slide along the screen edge, clear of the bars above and buttons below.
    const cx = size.w / 2;
    const cy = size.h / 2;
    const angle = Math.atan2(at.y - cy, at.x - cx);
    const x = clamp(at.x, 34, size.w - 34);
    const y = clamp(at.y, 92, size.h - 130);
    const gap = Math.hypot(foe.pos.x - duel.player.pos.x, foe.pos.z - duel.player.pos.z);
    el.style.transform = `translate(${x}px, ${y}px)`;
    (el.firstElementChild as SVGElement).style.transform = `rotate(${angle}rad)`;
    this.cache.set(`arrowGap${i}`, `${Math.round(gap)}m`, (v) => { el.lastElementChild!.textContent = v; });
  }
}
