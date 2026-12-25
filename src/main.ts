import './ui/style.css';
import { FixedLoop } from './app/loop';
import { loadSettings, saveSettings } from './app/settings';
import { ENEMY_LOADOUTS, STOCK, TRIAL, type Fitting, type Mount } from './config/parts';
import type { PlayerRigId } from './config/tuning';
import { InputBinder } from './input/bind';
import { buildCommand } from './input/commander';
import { View } from './render/view';
import { Trial } from './run/trial';
import { Duel, type DuelOptions, type DuelResult, type SimEvent } from './sim/duel';
import { initPhysics } from './sim/physics';
import { $, Hud, WEAPON_NAMES } from './ui/hud';
import { GarageScreen } from './ui/garage';
import { SalvageScreen } from './ui/salvage';
import { buildRigList, fillResult, showScreen } from './ui/screens';

type Mode = 'menu' | 'salvage' | 'garage' | 'fight' | 'paused' | 'result';

function fail(title: string, detail: unknown): void {
  console.error(detail);
  $('boot').hidden = false;
  $('boot').classList.add('failed');
  $('boot-text').textContent = `${title} (${detail instanceof Error ? detail.message : String(detail)}) Build ${__BUILD_ID__}`;
}

class App {
  private mode: Mode = 'menu';
  private rig: PlayerRigId = 'gladiator';
  private duel: Duel | null = null;
  /** The run in progress, or null during a single duel. */
  private trial: Trial | null = null;
  private salvage: SalvageScreen;
  private garage: GarageScreen;
  /** Test builds from the menu garage, kept while the page is open. */
  private builds: Partial<Record<PlayerRigId, Fitting[]>> = {};
  /** The duel in progress uses a test build. */
  private testing = false;
  private pending: DuelResult | null = null;
  private loop = new FixedLoop();
  private settings = loadSettings();
  private hud = new Hud();
  private input: InputBinder;
  private markRig: (id: PlayerRigId) => void;
  private size = { w: 1, h: 1 };
  private portrait = false;
  private lastFrame = 0;
  private fps = 60;
  private fpsShown = 0;
  private fights = 0;

  constructor(private view: View) {
    this.input = new InputBinder($('surface'), {
      active: () => this.mode === 'fight' && !this.portrait,
      interrupt: (reason) => this.pause(reason),
      togglePause: () => (this.mode === 'fight' ? this.pause('') : this.mode === 'paused' ? this.resume() : undefined),
      skip: () => this.duel?.skipKnockout(),
    });

    this.markRig = buildRigList((id) => this.pick(id));
    this.salvage = new SalvageScreen({
      show: (s) => {
        const t = this.trial!;
        const plan = t.choice ? null : t.plan(s);
        const light = s.kind === 'part' && s.mount !== 'store' ? s.mount : null;
        this.view.showRig(this.rig, plan?.ok ? plan.loadout.fittings : t.loadout.fittings, light);
      },
      garage: () => {
        this.openScreen('garage');
        this.garage.openTrial(this.trial!);
      },
      go: () => this.nextFight(),
    });
    this.garage = new GarageScreen({
      show: (fittings: Fitting[], light: Mount | null) => this.view.showRig(this.rig, fittings, light),
      back: () => {
        if (!this.trial) {
          this.builds[this.rig] = this.garage.fittings;
          this.menu();
          return;
        }
        this.openScreen('salvage');
        this.salvage.open(this.trial);
      },
      go: () => {
        if (this.trial) this.nextFight();
        else {
          this.builds[this.rig] = this.garage.fittings;
          this.startDuel(true);
        }
      },
    });
    $('open-garage').addEventListener('click', () => this.testGarage());
    $('fight').addEventListener('click', () => this.startTrial());
    $('duel').addEventListener('click', () => this.startDuel(false));
    $('rematch').addEventListener('click', () => (this.trial ? this.startTrial() : this.startDuel(this.testing)));
    for (const id of ['change', 'quit']) $(id).addEventListener('click', () => (this.testing ? this.testGarage() : this.menu()));
    $('pause').addEventListener('click', () => this.pause(''));
    $('resume').addEventListener('click', () => this.resume());
    $('open-settings').addEventListener('click', () => showScreen('settings'));
    $('close-settings').addEventListener('click', () => showScreen('menu'));
    $('build').textContent = `Build ${__BUILD_ID__}`;
    this.bindOptions();

    for (const type of ['resize', 'orientationchange']) window.addEventListener(type, () => this.layout());
    window.visualViewport?.addEventListener('resize', () => this.layout());
    document.addEventListener('fullscreenchange', () => this.layout());

    const canvas = this.view.renderer.domElement;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.pause('The graphics driver was reset. Resume when the picture returns.');
    });

    this.applySettings();
    this.menu();
    this.layout();
    requestAnimationFrame(this.frame);
  }

  private bindOptions(): void {
    const s = this.settings;
    const bind = (id: string, key: keyof typeof s) => {
      const el = $<HTMLInputElement>(id);
      el.checked = s[key];
      el.addEventListener('change', () => {
        s[key] = el.checked;
        saveSettings(s);
        this.applySettings();
      });
    };
    bind('opt-low', 'low');
    bind('opt-motion', 'calm');
    bind('opt-diag', 'diagnostics');

    const goFull = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else {
          await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
          const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
          await o.lock?.('landscape');
        }
      } catch {
        // Neither is required. The page simply stays as it is.
        $('rotate-note').textContent = 'This browser will not turn the page for you. Switch off rotation lock, then turn the phone.';
      }
    };
    $('fullscreen').addEventListener('click', goFull);
    $('force-landscape').addEventListener('click', goFull);
    const supported = !!document.documentElement.requestFullscreen;
    $('fullscreen').hidden = $('force-landscape').hidden = !supported;
  }

  private applySettings(): void {
    this.view.setLowQuality(this.settings.low);
    this.view.reducedMotion = this.settings.calm;
    document.body.classList.toggle('calm', this.settings.calm);
    $('diag').hidden = !this.settings.diagnostics;
  }

  /** Measure the real viewport and hand button positions to the touch controller. */
  private layout(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.size = { w, h };
    this.view.resize(w, h);
    const portrait = h > w;
    if (portrait !== this.portrait) {
      this.portrait = portrait;
      this.input.clear();
      if (portrait) this.pause('You turned the phone.');
    }
    $('rotate').hidden = !portrait;
    this.measureControls();
  }

  private measureControls(): void {
    const css = getComputedStyle(document.documentElement);
    const probe = (name: string) => {
      // env() only resolves inside a real property.
      const el = $('rotate');
      el.style.setProperty('scroll-margin-top', css.getPropertyValue(name) || '0px');
      const v = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
      el.style.removeProperty('scroll-margin-top');
      return v;
    };
    const circle = (id: string) => {
      // A hidden button measures zero, which also switches off its touch area.
      const r = $(id).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 };
    };
    this.input.touch.layout = {
      width: this.size.w, height: this.size.h,
      inset: { left: probe('--sl'), right: probe('--sr'), top: probe('--st'), bottom: probe('--sb') },
      primary: circle('primary'), second: circle('second'), boost: circle('boost'),
    };
  }

  private pick(id: PlayerRigId): void {
    this.rig = id;
    this.markRig(id);
    this.view.showRig(id);
  }

  private menu(): void {
    this.mode = 'menu';
    this.testing = false;
    this.trial = null;
    this.endDuel();
    this.hud.hide();
    showScreen('menu');
    this.pick(this.rig);
  }

  private endDuel(): void {
    this.pending = null;
    this.duel?.dispose();
    this.duel = null;
    this.input.clear();
  }

  private openScreen(id: 'salvage' | 'garage'): void {
    this.mode = id;
    showScreen(id);
  }

  /** The menu garage: every part free, and a duel to try the result in. */
  private testGarage(): void {
    this.trial = null;
    this.testing = false;
    this.endDuel();
    this.hud.hide();
    this.openScreen('garage');
    this.garage.openBench(this.rig, this.builds[this.rig] ?? STOCK[this.rig]);
  }

  private nextFight(): void {
    if (this.trial?.advance()) this.fight();
  }

  private startDuel(testing: boolean): void {
    this.trial = null;
    this.testing = testing;
    this.fight();
  }

  private startTrial(): void {
    this.testing = false;
    this.trial = new Trial(this.rig, this.debugSeed ?? (Date.now() + this.fights * 104729) >>> 0);
    this.fight();
  }

  private fight(): void {
    this.endDuel();
    this.fights += 1;
    const t = this.trial;
    const options: DuelOptions = { seed: (Date.now() + this.fights * 7919) >>> 0 };
    if (t) {
      Object.assign(options, {
        enemyRig: t.enemy, enemyHp: TRIAL.hp[t.enemy], salvage: true,
        enemyParts: t.enemyParts[t.index] ?? ENEMY_LOADOUTS[t.enemy][0],
        playerHp: t.loadout.hp, playerFittings: t.loadout.fittings,
      } satisfies DuelOptions);
    } else if (this.testing) options.playerFittings = this.builds[this.rig];
    this.duel = new Duel(this.rig, options);
    this.view.startDuel(this.duel);
    const round = t ? `Fight ${t.index + 1} of ${TRIAL.fights.length}` : '';
    const tip = !t ? '' : t.next ? 'Outlined parts can break. Any you spare are yours to take.' : `Last fight. Beat the ${this.duel.foe.rig.name}.`;
    this.hud.start(this.duel, round, tip);
    const [first, second] = this.duel.player.actions;
    this.input.touch.setKinds(first?.kind ?? 'none', second?.kind ?? 'none');
    $('change').textContent = $('quit').textContent = this.testing ? 'Garage' : 'Change rig';
    showScreen(null);
    this.mode = 'fight';
    this.loop.resume();
    this.measureControls();
    if (this.portrait) this.pause('Turn the phone sideways to fight.');
  }

  private pause(reason: string): void {
    if (this.mode !== 'fight') return;
    this.mode = 'paused';
    this.loop.pause();
    this.input.clear();
    $('pause-why').textContent = reason;
    showScreen('paused');
  }

  private resume(): void {
    if (this.mode !== 'paused' || this.portrait) return;
    this.input.clear();
    this.mode = 'fight';
    this.loop.resume();
    showScreen(null);
  }

  private step = (): void => {
    const duel = this.duel!;
    const [first, second] = duel.player.actions;
    const cmd = buildCommand(
      [first?.kind ?? 'none', second?.kind ?? 'none'], this.input.touch.sample(performance.now()),
      this.input.desktop(duel.player.pos, (x, y) => this.view.floorPoint(x, y)),
      [first?.part?.turret ?? 0, second?.part?.turret ?? 0],
    );
    duel.step(cmd);
    this.react(duel.drainEvents());
  };

  private react(events: SimEvent[]): void {
    if (!events.length) return;
    const duel = this.duel!;
    this.view.handle(events, duel);
    this.hud.handle(events, duel, this.view);
    for (const e of events) {
      if (e.type === 'hit' && !this.settings.calm && e.hit.damage >= 20) this.loop.hitStop(0.05);
      if (e.type === 'result') {
        // Settled after the frame: the loop may still be stepping this duel.
        this.pending = e.result;
      }
    }
  }

  /** Straight from a knockout to salvage. Only the end of a run stops for a summary. */
  private settle(r: DuelResult): void {
    this.input.clear();
    const t = this.trial;
    t?.finishFight({ won: r.winner === 0, hp: r.hp[0], time: r.time, parts: r.salvage });
    if (t?.phase === 'salvage') {
      this.endDuel();
      this.hud.hide();
      this.openScreen('salvage');
      this.salvage.open(t);
    } else {
      this.mode = 'result';
      fillResult(r, this.duel!, t);
      showScreen('result');
    }
  }

  private frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const real = this.lastFrame ? (now - this.lastFrame) / 1000 : 0;
    this.lastFrame = now;
    const dt = Math.min(real, 0.1);
    if (real > 0) this.fps += (1 / real - this.fps) * 0.08;
    if (this.portrait) return;

    const duel = this.duel;
    if (!duel) {
      this.view.renderShowcase(dt);
    } else {
      const running = this.mode === 'fight';
      const alpha = running ? this.loop.advance(real, this.step) : 1;
      // Skipping the knockout queues its result outside a step.
      if (running) this.react(duel.drainEvents());
      if (this.pending) {
        const r = this.pending;
        this.pending = null;
        this.settle(r);
        if (!this.duel) return;
      }
      const visual = this.mode === 'paused' ? 0 : dt;
      this.view.render(duel, alpha, visual);
      this.hud.update(duel, this.view, this.input.touch, this.size, visual);
    }
    if (this.settings.diagnostics && now - this.fpsShown > 250) {
      this.fpsShown = now;
      this.diagnose();
    }
  };

  /** Read-only summary for the smoke test and for debugging from a console. */
  snapshot() {
    const d = this.duel;
    return {
      mode: this.mode, rig: this.rig, fights: this.fights, touches: this.input.touch.activeCount,
      held: { stick: !!this.input.touch.stick, primary: !!this.input.touch.buttons[0].press, second: !!this.input.touch.buttons[1].press, boost: this.input.touch.boostDown },
      trial: this.trial && { phase: this.trial.phase, index: this.trial.index, ...this.trial.loadout, offers: this.trial.offers },
      enemy: d?.foe.rig.id ?? null, parts: d?.foe.parts.map((p) => ({ part: p.part, intact: p.intact, left: p.durability })) ?? [],
      phase: d?.phase ?? null, time: d?.time ?? 0, intent: d?.foe.intent ?? null, fps: this.fps,
      robots: d?.robots.map((r) => ({ hp: r.hp, x: r.pos.x, z: r.pos.z, speed: r.speed, ammo: r.ammo, boost: r.boostCooldown, parts: r.parts.map((p) => `${p.mount}:${p.part}`) })) ?? [],
      mines: d?.mines.length ?? 0,
    };
  }

  /** Fixes what the trial deals out. Set only with ?debug&seed=N in the address. */
  debugSeed: number | null = null;

  /** Only reachable with ?debug in the address. Lets the smoke test skip to a verdict. */
  debugFinish(winner: 0 | 1, breakFirst = 0): void {
    const d = this.duel;
    if (this.mode !== 'fight' || d?.phase !== 'fight') return;
    d.foe.parts.slice(0, breakFirst).forEach((p) => d.breakPart(d.foe, p));
    d.robots[1 - winner]!.hp = 0;
  }

  private diagnose(): void {
    const d = this.duel;
    const h = d?.lastHit;
    $('diag').textContent = [
      `${this.fps.toFixed(0)} FPS  ${this.view.renderer.info.render.calls} draws`,
      `touches ${this.input.touch.activeCount}`,
      `speed ${(d?.player.speed ?? 0).toFixed(1)} m/s`,
      `last hit ${h ? `${WEAPON_NAMES[h.weapon]} ${h.damage.toFixed(0)} to ${h.target ? 'enemy' : 'you'} (${h.side})` : 'none'}`,
      __BUILD_ID__,
    ].join('\n');
  }
}

async function boot(): Promise<void> {
  let view: View;
  try {
    view = new View($<HTMLCanvasElement>('stage'));
  } catch (e) {
    fail('This browser could not start 3D graphics. Try Chrome, or close other tabs and reload.', e);
    return;
  }
  try {
    await initPhysics();
  } catch (e) {
    fail('The physics engine did not load. Reload the page to try again.', e);
    return;
  }
  try {
    const app = new App(view);
    Object.assign(window, { scrapbreakers: () => app.snapshot() });
    const query = new URLSearchParams(location.search);
    if (query.has('debug')) {
      if (query.has('seed')) app.debugSeed = Number(query.get('seed'));
      Object.assign(window, { finishFight: (w: 0 | 1, broken?: number) => app.debugFinish(w, broken) });
    }
    $('boot').hidden = true;
  } catch (e) {
    fail('The game could not start.', e);
  }
}

void boot();
