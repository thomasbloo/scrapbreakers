import './ui/style.css';
import { FixedLoop } from './app/loop';
import { listen } from './audio/engine';
import { TEMPER_IDS, hasTemper } from './config/tempers';
import { loadSettings, saveSettings } from './app/settings';
import { STOCK, type Fitting, type Mount } from './config/parts';
import { rulesOf } from './config/levels';
import { chapterOf, stepOf } from './config/chapters';
import { RUN } from './config/run';
import type { EnemyId, PlayerRigId } from './config/tuning';
import { UNTUNED, type Tune } from './config/upgrades';
import type { Rival } from './run/rival';
import { InputBinder } from './input/bind';
import { buildCommand } from './input/commander';
import { View } from './render/view';
import { specsFor } from './run/encounters';
import { Run } from './run/run';
import { SaveFile, type Store } from './run/save';
import { Duel, type DuelOptions, type DuelResult, type SimEvent, type WeaponId } from './sim/duel';
import { initPhysics } from './sim/physics';
import { $, Hud, WEAPON_NAMES } from './ui/hud';
import { GarageScreen } from './ui/garage';
import { SalvageScreen } from './ui/salvage';
import { buildRigList, fillCrown, fillMenu, fillResult, isLocked, markLocked, showScreen } from './ui/screens';
import { championKit, usageOf } from './run/champion';
import { SetupScreen } from './ui/setup';
import { StopScreen } from './ui/stops';
import { Cues } from './audio/cues';
import { Sound } from './audio/sound';

type Mode = 'menu' | 'setup' | 'salvage' | 'stop' | 'garage' | 'crown' | 'fight' | 'paused' | 'result';

/** Private windows, strict settings and some ways of opening a downloaded file refuse storage. Then a run lasts as long as the page. */
function browserStore(): { store: Store; lasting: boolean } {
  try {
    const probe = 'scrapbreakers.probe';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return { store: window.localStorage, lasting: true };
  } catch {
    const kept = new Map<string, string>();
    return { lasting: false, store: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) } };
  }
}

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
  /** The run in progress, or null during a single fight. */
  private run: Run | null = null;
  private storage = browserStore();
  private files = new SaveFile(this.storage.store);
  private salvage: SalvageScreen;
  private stop: StopScreen;
  private setup: SetupScreen;
  private garage: GarageScreen;
  /** Test builds from the menu garage, kept while the page is open. */
  private builds: Partial<Record<PlayerRigId, { fittings: Fitting[]; tune: Tune }>> = {};
  /** The single fight uses a test build from the menu garage. */
  private testing = false;
  private pending: DuelResult | null = null;
  private loop = new FixedLoop();
  private settings = loadSettings();
  private hud = new Hud();
  private sound = new Sound();
  private cues = new Cues();
  private input: InputBinder;
  private markRig: (id: PlayerRigId) => void;
  private size = { w: 1, h: 1 };
  private portrait = false;
  private lastFrame = 0;
  private fps = 60;
  private fpsShown = 0;
  private fights = 0;
  private capped = 0;
  /** This run already set the record, possibly before it ended. */
  private runBest = false;
  /** Highest level open, and the one picked for the next run. The first look at a new one is a suggestion. */
  private unlocked = 0;
  private level: number | null = null;
  /** What this run's boss opened, so the screen can say it again after a trip away. */
  private opened: number | null = null;

  constructor(private view: View) {
    this.input = new InputBinder($('surface'), {
      active: () => this.mode === 'fight' && !this.portrait,
      interrupt: (reason) => this.pause(reason),
      togglePause: () => (this.mode === 'fight' ? this.pause('') : this.mode === 'paused' ? this.resume() : undefined),
      skip: () => this.duel?.skipKnockout(),
    });

    this.markRig = buildRigList((id) => this.pick(id));
    const show = (fittings: Fitting[], light: Mount | null, tune = this.run?.tune) => {
      this.view.tune = tune ?? UNTUNED;
      this.view.showRig(this.rig, fittings, light);
    };
    const garage = () => {
      this.openScreen('garage');
      this.garage.openRun(this.run!);
    };
    const moved = () => this.showPhase();
    this.salvage = new SalvageScreen({
      show, garage,
      moved: () => {
        this.sound.play('take');
        moved();
      },
    });
    this.stop = new StopScreen({ show, garage, moved });
    this.setup = new SetupScreen({
      back: () => (this.testing ? this.testGarage() : this.menu()),
      go: () => this.fight(),
    });
    this.garage = new GarageScreen({
      show,
      back: () => {
        if (this.run) this.showPhase();
        else {
          this.builds[this.rig] = { fittings: this.garage.fittings, tune: this.garage.tune };
          this.menu();
        }
      },
      go: () => {
        this.builds[this.rig] = { fittings: this.garage.fittings, tune: this.garage.tune };
        this.testing = true;
        this.openScreen('setup');
      },
    });
    $('open-garage').addEventListener('click', () => this.testGarage());
    $('fight').addEventListener('click', () => this.playRun());
    $('new-run').addEventListener('click', () => {
      const b = $('new-run');
      // A saved run is easy to lose with one stray tap, so ask on the button itself.
      if (b.textContent === 'New run') b.textContent = 'Drop old run?';
      else this.newRun();
    });
    $('level').addEventListener('click', () => {
      this.level = ((this.level ?? 0) + 1) % (this.unlocked + 1);
      fillMenu(this.files.loadRun(), this.files.loadRecord(), this.storage.lasting, this.level);
    });
    $('duel').addEventListener('click', () => this.openScreen('setup'));
    $('rematch').addEventListener('click', () => (this.run ? this.newRun() : this.fight()));
    $('change').addEventListener('click', () => (this.run ? this.menu() : this.openScreen('setup')));
    $('quit').addEventListener('click', () => (this.run ? this.menu() : this.openScreen('setup')));
    $('keep-fighting').addEventListener('click', () => {
      if (this.run?.keepFighting()) this.showPhase();
    });
    $('bank').addEventListener('click', () => {
      if (this.run?.bank()) this.showPhase();
    });
    $('pause').addEventListener('click', () => this.pause(''));
    $('resume').addEventListener('click', () => this.resume());
    $('open-settings').addEventListener('click', () => showScreen('settings'));
    $('close-settings').addEventListener('click', () => showScreen('menu'));
    $('build').textContent = `Build ${__BUILD_ID__}`;
    this.bindOptions();

    // One click sound for every button on every screen.
    document.addEventListener('click', (e) => {
      if ((e.target as Element).closest?.('button, input')) this.sound.play('click');
    });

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
    bind('opt-sound', 'sound');
    bind('opt-shake', 'shake');
    bind('opt-grip', 'grip');
    $('opt-shake').closest('label')!.hidden = !Sound.canShake;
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
    $('force-landscape').hidden = !supported;
    // The installed app already opens full screen.
    $('fullscreen').hidden = !supported || window.matchMedia('(display-mode: fullscreen)').matches;
  }

  private applySettings(): void {
    this.view.setLowQuality(this.settings.low);
    this.view.reducedMotion = this.settings.calm;
    this.sound.on = this.settings.sound;
    this.sound.shake = this.settings.shake;
    if (this.duel) this.duel.player.loose = this.settings.grip ? 0 : 1;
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
    // A locked rig can be tried, but a run needs one that is yours.
    const locked = isLocked(id, this.unlocked);
    $<HTMLButtonElement>('fight').disabled = locked && !this.files.loadRun();
    $<HTMLButtonElement>('new-run').disabled = locked;
    this.markRig(id);
    this.view.tune = UNTUNED;
    this.view.showRig(id);
  }

  private menu(): void {
    this.mode = 'menu';
    this.testing = false;
    this.run = null;
    this.endDuel();
    this.hud.hide();
    const saved = this.files.loadRun();
    const record = this.files.loadRecord();
    this.unlocked = record.level;
    this.level = Math.min(this.level ?? record.level, record.level);
    fillMenu(saved, record, this.storage.lasting, this.level);
    markLocked(isLocked('magpie', record.level));
    showScreen('menu');
    this.pick(saved?.rig ?? this.rig);
  }

  private endDuel(): void {
    this.pending = null;
    this.duel?.dispose();
    this.duel = null;
    this.input.clear();
  }

  private openScreen(id: 'salvage' | 'garage' | 'stop' | 'crown' | 'setup'): void {
    if (this.duel) this.endDuel();
    this.hud.hide();
    if (id === 'setup') {
      this.view.tune = (this.testing && this.builds[this.rig]?.tune) || UNTUNED;
      this.view.showRig(this.rig, this.testing ? this.builds[this.rig]?.fittings : undefined);
    }
    this.mode = id;
    showScreen(id);
  }

  /** The menu garage: every part free, and a duel to try the result in. */
  private testGarage(): void {
    this.run = null;
    this.testing = false;
    this.openScreen('garage');
    this.garage.openBench(this.rig, this.builds[this.rig]?.fittings ?? STOCK[this.rig], this.builds[this.rig]?.tune ?? UNTUNED);
  }

  /** Carry on with the saved run, or start one with the chosen rig. */
  private playRun(): void {
    const saved = this.files.loadRun();
    if (saved) this.follow(new Run(saved));
    else this.newRun();
  }

  private newRun(): void {
    const old = this.files.loadRun();
    if (old) this.files.settle(old);
    const run = Run.start(this.rig, this.debugSeed ?? (Date.now() + this.fights * 104729) >>> 0, this.level ?? 0, ...this.waiting());
    this.files.saveRun(run.state);
    this.follow(run);
  }

  private isBest(run: Run): boolean {
    this.runBest = this.files.settle(run.state) || this.runBest;
    return this.runBest;
  }

  private follow(run: Run): void {
    this.testing = false;
    this.runBest = false;
    this.opened = null;
    this.run = run;
    this.rig = run.rig;
    run.onChange = (s) => {
      this.files.saveRun(s);
      this.files.discover([...s.loadout.spares, ...s.loadout.fittings.map((f) => f.part)]);
    };
    this.showPhase();
  }

  /** Put up whatever the run is waiting for. A reload lands here too. */
  private showPhase(): void {
    const run = this.run!;
    switch (run.phase) {
      case 'fight':
        this.fight();
        break;
      case 'salvage':
        // Taking the reward and moving on are one step, so this only follows an odd interruption.
        if (run.state.choice) {
          run.proceed();
          this.showPhase();
          break;
        }
        this.openScreen('salvage');
        this.salvage.open(run);
        break;
      case 'crown': {
        this.openScreen('crown');
        this.view.tune = run.tune;
        this.view.showRig(this.rig, run.loadout.fittings);
        const opened = this.files.conquer(run.level);
        // Suggest the new level next time.
        if (opened !== null) this.level = opened;
        this.opened = opened ?? this.opened;
        fillCrown(run.state, this.isBest(run), this.opened);
        break;
      }
      case 'banked':
        this.endDuel();
        this.hud.hide();
        this.mode = 'result';
        this.showEnd();
        fillResult(null, null, { state: run.state, best: this.isBest(run) });
        showScreen('result');
        break;
      case 'lost':
        break;
      default:
        this.openScreen('stop');
        this.stop.open(run);
    }
  }

  private showEnd(): void {
    $('change').textContent = this.run ? 'Menu' : 'Change fight';
  }

  private fight(): void {
    this.endDuel();
    this.fights += 1;
    const run = this.run;
    const options: DuelOptions = { seed: (Date.now() + this.fights * 7919) >>> 0 };
    if (run) {
      const { fight, mods } = run.state;
      const e = run.encounter;
      Object.assign(options, {
        enemies: specsFor(e, fight), freeForAll: e.freeForAll, arena: e.arena, mods, tune: run.tune, attackers: run.attackers, hurry: rulesOf(run.level).hurry, goal: e.goal,
        playerHp: run.loadout.hp, playerFittings: run.loadout.fittings, wear: fight >= RUN.wearFrom,
      } satisfies DuelOptions);
    } else {
      Object.assign(options, this.setup.options);
      // Another character each time, so a rematch is not a replay.
      options.temper = TEMPER_IDS[Math.floor(Math.random() * TEMPER_IDS.length)];
      options.enemies = options.enemies?.map((e) => (hasTemper(e.id) ? { ...e, temper: TEMPER_IDS[Math.floor(Math.random() * TEMPER_IDS.length)] } : e));
      options.wear = !!options.enemies;
      const mine = (this.testing && this.builds[this.rig]?.fittings) || STOCK[this.rig];
      options.enemies = options.enemies?.map((e) => (e.id === 'champion' ? { ...e, parts: championKit({}, mine) } : e));
      if (this.testing) Object.assign(options, { playerFittings: this.builds[this.rig]?.fittings, tune: this.builds[this.rig]?.tune });
    }
    this.duel = new Duel(this.rig, options);
    this.duel.player.loose = this.settings.grip ? 0 : 1;
    this.view.startDuel(this.duel);
    this.cues.reset();
    const { arena } = this.duel;
    const round = !run ? '' : run.encounter.tier === 'boss' ? 'Boss' : `Fight ${chapterOf(run.state.fight) === null ? run.state.fight : stepOf(run.state.fight)}`;
    const tip = arena.id !== 'yard' ? `${arena.name}. ${arena.hazard}.` : run ? 'Outlined parts can break. Any you spare are yours to take.' : '';
    const { goal } = this.duel;
    const task = goal === 'survive' ? 'Hold out until the clock stops.' : goal === 'heist' ? 'Wreck it before the clock stops. Spare the part on its tail.' : null;
    const warned = task ? `${task} ${arena.hazard}.` : run?.state.fight === RUN.wearFrom ? `From here on your own parts can be knocked off too. ${arena.hazard}.` : tip;
    this.hud.start(this.duel, round, warned);
    const [first, second] = this.duel.player.actions;
    this.input.touch.setKinds(first?.kind ?? 'none', second?.kind ?? 'none');
    $('quit').textContent = run ? (this.storage.lasting ? 'Save and quit' : 'Back to menu') : 'Change fight';
    this.showEnd();
    showScreen(null);
    this.mode = 'fight';
    this.loop.resume();
    this.measureControls();
    if (this.portrait) this.pause('Turn the phone sideways to fight.');
  }

  private pause(reason: string): void {
    if (this.mode !== 'fight') return;
    this.mode = 'paused';
    this.sound.hush();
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
    const duel = this.duel!;
    this.sound.report(this.cues.read(events, duel));
    if (!events.length) return;
    this.view.handle(events, duel);
    this.hud.handle(events, duel, this.view);
    for (const e of events) {
      if (e.type === 'chainCap') this.capped += 1;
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
    const run = this.run;
    let rival: Rival | null = null;
    if (run) {
      const met = run.facingRematch ? 'rematch' : run.facingRival ? 'rival' : null;
      const report = { won: r.winner === 0, hp: r.hp[0], time: r.time, parts: r.salvage, lost: r.lost, killer: this.killer(r), escaped: r.by === 'escaped', used: usageOf(r.taken[1]), ...this.lessons(r) };
      const again = run.rematch(report);
      run.finishFight(report);
      rival = run.grudge(report);
      if (rival || (met === 'rival' && report.won)) this.files.setRival(rival);
      // It had its second chance, whichever way that went.
      if (again || met === 'rematch') this.files.setRematch(again);
      if (run.phase !== 'lost') {
        this.showPhase();
        return;
      }
    }
    this.mode = 'result';
    fillResult(r, this.duel!, run && { state: run.state, best: this.isBest(run), rival });
    showScreen('result');
  }

  /** Everyone with a score to settle, for a new run. */
  private waiting(): [Rival | null, Rival | null] {
    const { rival, rematch } = this.files.loadRecord();
    return [rival, rematch];
  }

  /** What hurt the opponent most, and what whoever matters next picked up about the player. */
  private lessons(r: DuelResult): { how: WeaponId; habit: number } {
    const { robots } = this.duel!;
    const by = Object.entries(r.taken[1]).sort((a, b) => b[1].damage - a[1].damage)[0];
    const who = r.winner === 0 ? robots[1] : robots.find((x) => x.rig.id === this.killer(r) && x.index > 0);
    return { how: (by?.[0] as WeaponId | undefined) ?? 'body', habit: who?.mind?.habit ?? 0 };
  }

  /** Who gets the credit for wrecking the player: the last to hit, else whoever is still standing. */
  private killer(r: DuelResult): EnemyId | null {
    if (r.winner === 0) return null;
    const { robots } = this.duel!;
    const by = robots[r.finalHit[0]?.source ?? 0];
    const it = by && by.index > 0 && by.rig.id !== 'welder' ? by : robots.find((x) => x.index > 0 && !x.dead && x.rig.id !== 'welder');
    return (it?.rig.id as EnemyId | undefined) ?? null;
  }

  private frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const real = this.lastFrame ? (now - this.lastFrame) / 1000 : 0;
    this.lastFrame = now;
    const dt = Math.min(real, 0.1);
    if (real > 0) this.fps += (1 / real - this.fps) * 0.08;
    if (this.portrait) {
      this.sound.engine(null);
      return;
    }

    const duel = this.duel;
    this.sound.engine(duel && this.mode === 'fight' ? listen(duel.player) : null);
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
      mode: this.mode, rig: this.rig, sound: this.sound.state, fights: this.fights, touches: this.input.touch.activeCount,
      held: { stick: !!this.input.touch.stick, primary: !!this.input.touch.buttons[0].press, second: !!this.input.touch.buttons[1].press, boost: this.input.touch.boostDown },
      run: this.run && { phase: this.run.phase, fight: this.run.state.fight, wins: this.run.state.wins, mods: this.run.state.mods, tune: this.run.tune, ...this.run.loadout, offers: this.run.state.offers, encounter: this.run.encounter },
      intents: d?.robots.map((r) => r.intent) ?? [], saved: this.files.loadRun()?.phase ?? null, arena: d?.arena.id ?? null, out: d?.robots.map((r) => r.out) ?? [],
      enemy: d?.foe.rig.id ?? null, parts: d?.foe.parts.map((p) => ({ part: p.part, intact: p.intact, left: p.durability })) ?? [],
      phase: d?.phase ?? null, time: d?.time ?? 0, intent: d?.foe.intent ?? null, fps: this.fps,
      robots: d?.robots.map((r) => ({ hp: r.hp, x: r.pos.x, z: r.pos.z, speed: r.speed, ammo: r.ammo, boost: r.boostCooldown, parts: r.parts.map((p) => `${p.mount}:${p.part}`) })) ?? [],
      mines: d?.mines.length ?? 0,
    };
  }

  /** Fixes what the run deals out. Set only with ?debug&seed=N in the address. */
  debugSeed: number | null = null;

  /** Only reachable with ?debug in the address. Lets the smoke test skip to a verdict. */
  debugFinish(winner: 0 | 1, breakFirst = 0): void {
    const d = this.duel;
    if (this.mode !== 'fight' || d?.phase !== 'fight') return;
    d.foe.parts.slice(0, breakFirst).forEach((p) => d.breakPart(d.foe, p));
    for (const r of d.robots) if (winner === 0 ? r.index > 0 : r.index === 0) r.hp = 0;
  }

  private diagnose(): void {
    const d = this.duel;
    const h = d?.lastHit;
    $('diag').textContent = [
      `${this.fps.toFixed(0)} FPS  ${this.view.renderer.info.render.calls} draws`,
      `touches ${this.input.touch.activeCount}`,
      `speed ${(d?.player.speed ?? 0).toFixed(1)} m/s`,
      `last hit ${h ? `${WEAPON_NAMES[h.weapon]} ${h.damage.toFixed(0)} to ${h.target ? 'enemy' : 'you'} (${h.side})` : 'none'}`,
      // Effects set off by one hit. The cap is a safety net, so reaching it is worth seeing.
      `chain ${h?.chain.via.join(' > ') || 'none'}${this.capped ? `, capped ${this.capped}x` : ''}`,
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
