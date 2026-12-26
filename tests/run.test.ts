import { drawMap } from '../src/ui/map';
import { describe, expect, it } from 'vitest';
import { ARENAS } from '../src/config/arenas';
import { MODS, MOD_IDS, MOD_RULES } from '../src/config/mods';
import { CHASSIS_IDS, PARTS, PART_IDS, PART_RULES, STOCK, powerUsed, type PartId } from '../src/config/parts';
import { RUN, THREAT } from '../src/config/run';
import { CHAPTERS, LAST, chapterOf, endsChapter } from '../src/config/chapters';
import { BOSSES, FIRST_BOSSES, PLAYER_RIGS, RIGS } from '../src/config/tuning';
import { encountersFor, specsFor } from '../src/run/encounters';
import { sellFitted, sellSpare, takeOff } from '../src/run/garage';
import { Run, type FightReport } from '../src/run/run';
import { SaveFile, beats, type Store } from '../src/run/save';

const report = (o: Partial<FightReport> = {}): FightReport => ({
  won: true, hp: 50, time: 20, parts: [{ part: 'spikes', intact: true }, { part: 'afterburner', intact: true }], ...o,
});
const kinds = (t: Run) => t.state.offers.map((o) => (o.kind === 'part' ? o.part : o.kind));
const fresh = (rig: (typeof PLAYER_RIGS)[number] = 'gladiator', seed = 1) => Run.start(rig, seed);

/** Win fights, taking scrap and the first modifier, until the run stands at `phase` of `fight`. */
function reach(run: Run, fight: number, phase: string): Run {
  for (let i = 0; i < 400; i++) {
    const s = run.state;
    if (s.fight === fight && s.phase === phase) return run;
    if (s.phase === 'fight') run.finishFight(report({ hp: run.maxHp }));
    else if (s.phase === 'crown') run.keepFighting();
    else if (s.phase === 'mods') run.takeMod(s.modOffers[0]!);
    else if (s.phase === 'route') run.enter();
    else {
      if (s.phase === 'salvage') run.choose({ kind: 'scrap' });
      run.proceed();
    }
  }
  throw new Error(`never reached ${phase} of fight ${fight}`);
}

function memory(): Store & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

describe('route', () => {
  it('follows the six-fight plan of the first chapter', () => {
    for (let seed = 0; seed < 30; seed++) {
      const ids = (n: number) => encountersFor(seed, n).map((e) => e.foes.map((f) => f.id));
      expect(ids(1)).toEqual([['rammer']]);
      expect(ids(2)).toHaveLength(2);
      expect(new Set(ids(2).flat()).size).toBe(2);
      for (const [id] of ids(2)) expect(['sidewinder', 'marksman', 'torch']).toContain(id);
      expect(ids(3)[0]).toEqual(['drone', 'drone']);
      expect([['mauler'], ['rammer', 'welder']]).toContainEqual(ids(3)[1]);
      expect(encountersFor(seed, 4)).toMatchObject([{ arena: 'pit', foes: [{ id: 'bruiser' }] }, { goal: expect.stringMatching(/survive|heist/) }]);
      expect(encountersFor(seed, 5)).toMatchObject([{ freeForAll: true, tier: 'standard' }, { tier: 'elite' }]);
      expect([['bulwark'], ['bruiser', 'welder']]).toContainEqual(ids(5)[1]);
      expect([['harvester'], ['cyclone']]).toContainEqual(ids(6)[0]);
      expect(encountersFor(seed, 5)[0]!.foes).toHaveLength(2);
    }
  });

  it('everything new turns up, and a Welder always has a partner', () => {
    const met = new Set<string>();
    for (let seed = 0; seed < 40; seed++) {
      for (let n = 1; n < 20; n++) {
        for (const e of encountersFor(seed, n)) {
          e.foes.forEach((f) => met.add(f.id));
          met.add(e.arena);
          const welders = e.foes.filter((f) => f.id === 'welder').length;
          expect(welders).toBeLessThanOrEqual(1);
          if (welders) expect(e.foes.length > 1 && !e.freeForAll).toBe(true);
        }
      }
    }
    for (const x of ['torch', 'welder', 'harvester', 'cyclone', 'refinery', 'sawmill']) expect(met).toContain(x);
  });

  it('three chapters of six, each with its own places and its own boss at the end', () => {
    for (let seed = 0; seed < 30; seed++) {
      for (let n = 1; n <= LAST; n++) {
        const options = encountersFor(seed, n);
        const chapter = CHAPTERS[chapterOf(n)!]!;
        const ends = endsChapter(n);
        expect(options.length).toBe(ends || n === 1 || n === 15 ? 1 : 2);
        for (const e of options) {
          expect(e.foes.length).toBeLessThanOrEqual(RUN.maxFoes);
          if (e.tier !== 'boss' && !['pit', 'yard'].includes(e.arena)) expect(chapter.arenas).toContain(e.arena);
          expect(e.tier === 'boss').toBe(ends || n === 15);
        }
      }
      const boss = (n: number) => encountersFor(seed, n)[0]!.foes.map((f) => f.id);
      expect(FIRST_BOSSES).toContain(boss(6)[0]);
      expect([boss(12), boss(15), boss(18)]).toEqual([['crane'], ['roadtrain', 'trailer', 'trailer'], ['champion']]);
      expect(encountersFor(seed, 13)[0]!.arena).toBe('harbour');
    }
  });

  it('no road leads nowhere', () => {
    for (let seed = 0; seed < 400; seed++) for (let n = 1; n < 26; n++) for (const e of encountersFor(seed, n)) expect(ARENAS[e.arena], `seed ${seed} fight ${n}`).toBeDefined();
  });

  it('every chapter boss asks whether to stop, and the car carries over', () => {
    const t = reach(fresh(), 12, 'crown');
    expect(t.state.wins).toBe(12);
    const gear = t.loadout.fittings;
    t.keepFighting();
    expect(t.loadout.fittings).toEqual(gear);
    expect(reach(fresh(), 18, 'crown').bank()).toBe(true);
    expect(reach(fresh(), 19, 'fight').state.fight).toBe(19);
  });

  it('the Champion arrives in what did the most damage', () => {
    const t = fresh();
    const s = reach(t, 17, 'fight').state;
    const later = new Run({ ...s, used: { flail: 900, saw: 500, swing: 100, mines: 5 } });
    reach(later, 18, 'route');
    expect(later.encounter.foes[0]!.id).toBe('champion');
    expect(later.encounter.foes[0]!.parts.slice(0, 2).map((f) => f.part)).toEqual(['flail', 'saw']);
  });

  it('endless: champions every fifth, never more than three opponents, tougher line-ups before more health', () => {
    for (let seed = 0; seed < 20; seed++) {
      for (let n = LAST + 1; n < 50; n++) {
        const options = encountersFor(seed, n);
        const champion = n % RUN.championEvery === 0;
        for (const e of options) {
          expect(e.foes.length).toBeLessThanOrEqual(RUN.maxFoes);
          expect(e.foes.some((f) => BOSSES.includes(f.id))).toBe(champion);
          expect(e.tier === 'boss').toBe(champion);
          expect(ARENAS[e.arena]).toBeDefined();
          if (e.freeForAll) expect(e.foes.length).toBeGreaterThan(1);
          if (n <= RUN.hpFrom && e.goal !== 'survive') for (const s of specsFor(e, n)) expect(s.hp).toBeLessThanOrEqual(RUN.hp[s.id]);
        }
      }
    }
    const worth = (n: number) => encountersFor(3, n)[0]!.foes.reduce((s, f) => s + THREAT[f.id], 0);
    expect(worth(34)).toBeGreaterThan(worth(19));
    expect(specsFor(encountersFor(3, 32)[0]!, 32)[0]!.hp).toBeGreaterThan(specsFor(encountersFor(3, 32)[0]!, 7)[0]!.hp);
  });

  it('the same seed deals the same road, whatever was picked before', () => {
    const a = reach(fresh('gladiator', 5), 5, 'route');
    expect(a.state.options).toEqual(encountersFor(5, 5));
    expect(new Set(Array.from({ length: 12 }, (_, s) => JSON.stringify(encountersFor(s, 9)))).size).toBeGreaterThan(8);
  });

  it('only real choices can be picked, and only before the fight', () => {
    const t = reach(fresh(), 2, 'route');
    expect(t.pick(1)).toBe(true);
    expect(t.pick(2)).toBe(false);
    expect(t.encounter).toEqual(t.state.options[1]);
    t.enter();
    expect(t.pick(0)).toBe(false);
    expect(t.canEdit).toBe(false);
  });
});

describe('payouts', () => {
  it('starts on stock gear with ten scrap', () => {
    for (const rig of PLAYER_RIGS) expect(fresh(rig).loadout).toEqual({ hp: RIGS[rig].hp, fittings: STOCK[rig], spares: [], broken: [], scrap: 10 });
  });

  it('pays standard, elite and boss fights 20, 35 and 50, each exactly once', () => {
    const paid = (fight: number, option: number) => {
      const t = reach(fresh(), fight, fight === 1 ? 'fight' : 'route');
      if (fight > 1) {
        t.pick(option);
        t.enter();
      }
      const before = t.loadout.scrap;
      expect(t.finishFight(report())).toBe(true);
      const after = t.state;
      expect(t.finishFight(report())).toBe(false);
      expect(t.state).toBe(after);
      return t.loadout.scrap - before;
    };
    expect([paid(1, 0), paid(3, 1), paid(6, 0)]).toEqual([20, 35, 50]);
  });

  it('heals 15% on a win, never past full, and ends at once on a defeat', () => {
    const t = fresh();
    t.finishFight(report({ hp: 40 }));
    expect(t.loadout.hp).toBeCloseTo(40 + 110 * 0.15);
    const u = fresh();
    u.finishFight(report({ hp: 108 }));
    expect(u.loadout.hp).toBe(110);
    const v = fresh();
    v.finishFight(report({ won: false, hp: 0 }));
    expect(v).toMatchObject({ phase: 'lost', over: true });
    expect(v.choose({ kind: 'scrap' }) || v.proceed() || v.edit(sellFitted(v.loadout, 'front'))).toBe(false);
  });

  it('after the boss: bank it, or fight on', () => {
    const t = reach(fresh(), 6, 'crown');
    expect(t.state).toMatchObject({ wins: 6, elites: 1, time: 120 });
    const again = new Run(t.state);
    expect(t.bank()).toBe(true);
    expect(t.over).toBe(true);
    expect(t.proceed()).toBe(false);
    expect(again.keepFighting()).toBe(true);
    expect(again.phase).toBe('salvage');
    expect(reach(again, 11, 'route').state.wins).toBe(10);
  });
});

describe('salvage', () => {
  it('offers only parts that survived, and always scrap', () => {
    const t = fresh();
    t.finishFight(report({ parts: [{ part: 'spikes', intact: false }, { part: 'afterburner', intact: true }] }));
    expect(kinds(t)).toEqual(['afterburner', 'scrap']);
    expect(t.state.broken).toEqual(['spikes']);
    expect(t.choose({ kind: 'part', part: 'spikes', mount: 'store' })).toBe(false);
    expect(t.choose({ kind: 'repair' })).toBe(false);
    expect(t.proceed()).toBe(false);
    expect(t.choose({ kind: 'scrap' })).toBe(true);
    expect(t.choose({ kind: 'scrap' })).toBe(false);
    expect(t.loadout.scrap).toBe(10 + 20 + RUN.strip);
  });

  it('offers a repair when everything broke', () => {
    const t = fresh();
    t.finishFight(report({ hp: 20, parts: [{ part: 'spikes', intact: false }] }));
    expect(kinds(t)).toEqual(['repair', 'scrap']);
    const { hp } = t.loadout;
    t.choose({ kind: 'repair' });
    expect(t.loadout.hp).toBeCloseTo(hp + 28);
  });

  it('undo walks back through garage, reward and even the road ahead, but not past a fight', () => {
    const t = fresh();
    t.finishFight(report());
    const start = t.state;
    t.choose({ kind: 'part', part: 'afterburner', mount: 'rear' });
    const chosen = t.state;
    t.edit(takeOff(t.loadout, 'rear'));
    t.edit(sellSpare(t.loadout, 0));
    t.proceed();
    expect(t.state).toMatchObject({ phase: 'route', fight: 2 });
    for (let i = 0; i < 3; i++) t.undo();
    expect(t.state).toBe(chosen);
    t.undo();
    expect(t.state).toBe(start);
    expect(t.undo()).toBe(false);
    t.choose({ kind: 'scrap' });
    t.proceed();
    t.enter();
    expect(t.canUndo).toBe(false);
  });

  it('the suggestion is always valid, within budget, and never pushes gear off', () => {
    for (const rig of PLAYER_RIGS) {
      for (let i = 0; i < PART_IDS.length ** 2; i++) {
        const pair = [PART_IDS[i % 10]!, PART_IDS[Math.floor(i / 10)]!] as PartId[];
        const t = fresh(rig);
        t.finishFight(report({ parts: pair.map((part) => ({ part, intact: true })) }));
        expect(t.plan(t.recommend())).toMatchObject({ ok: true, displaced: null });
        expect(t.choose(t.recommend())).toBe(true);
        expect(powerUsed(t.loadout.fittings)).toBeLessThanOrEqual(PART_RULES.powerCapacity);
      }
    }
  });
});

describe('modifiers', () => {
  it('come after an elite: three different ones, one of them useful right away', () => {
    for (let seed = 0; seed < 40; seed++) {
      const t = reach(fresh('gunner', seed), 3, 'route');
      t.pick(1);
      reach(t, 3, 'mods');
      const { modOffers } = t.state;
      expect(new Set(modOffers).size).toBe(3);
      expect(modOffers.some((m) => t.ready(m))).toBe(true);
      expect(t.takeMod(MOD_IDS.find((m) => !modOffers.includes(m))!)).toBe(false);
      expect(t.takeMod(modOffers[2]!)).toBe(true);
      expect(t.state).toMatchObject({ phase: 'route', fight: 4, mods: [modOffers[2]] });
    }
  });

  it('standard fights give none, and owning them all pays scrap instead', () => {
    expect(reach(fresh(), 2, 'route').state.mods).toEqual([]);
    const t = reach(fresh(), 6, 'salvage');
    const full = new Run({ ...t.state, mods: MOD_IDS });
    full.choose({ kind: 'scrap' });
    const { scrap } = full.loadout;
    full.proceed();
    expect(full.phase).toBe('shop');
    expect(full.loadout.scrap).toBe(scrap + RUN.noModScrap);
  });

  it('every modifier that needs a part names one a player can own', () => {
    for (const m of MOD_IDS) expect(MODS[m].needs === null || PART_IDS.includes(MODS[m].needs)).toBe(true);
  });
});

describe('shop', () => {
  const rich = (scrap = 200, seed = 1) => {
    const t = reach(fresh('gladiator', seed), 2, 'shop');
    return new Run({ ...t.state, loadout: { ...t.loadout, scrap } });
  };

  it('opens after fights 2 and 4 and after the boss of every chapter, then every third win', () => {
    const t = fresh();
    const open: number[] = [];
    for (let i = 0; i < 900 && t.state.wins < 25; i++) {
      const s = t.state;
      if (s.phase === 'shop') open.push(s.fight);
      if (s.phase === 'fight') t.finishFight(report({ hp: 110 }));
      else if (s.phase === 'crown') t.keepFighting();
      else if (s.phase === 'mods') t.takeMod(s.modOffers[0]!);
      else if (s.phase === 'route') t.enter();
      else {
        t.choose({ kind: 'scrap' });
        t.proceed();
      }
    }
    expect(open).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 21, 24]);
  });

  it('stocks three different parts, one for the chassis, and one modifier not yet owned', () => {
    for (let seed = 0; seed < 40; seed++) {
      const { shop, mods } = rich(200, seed).state;
      expect(new Set(shop!.parts).size).toBe(RUN.shopParts + RUN.shopChassis);
      expect(shop!.parts.filter((p) => CHASSIS_IDS.includes(p!))).toHaveLength(RUN.shopChassis);
      expect(mods).not.toContain(shop!.mod);
    }
  });

  it('charges the listed price once, fits the part, and can be undone', () => {
    const t = rich();
    const part = t.state.shop!.parts[0]!;
    const before = t.state;
    expect(t.buyPart(0, 'store')).toBe(true);
    expect(t.loadout).toMatchObject({ scrap: 200 - PARTS[part].price, spares: [part] });
    expect(t.buyPart(0, 'store')).toBe(false);
    t.undo();
    expect(t.state).toBe(before);
    expect(t.buyMod()).toBe(true);
    expect(t.loadout.scrap).toBe(200 - MOD_RULES.price);
    expect(t.buyMod()).toBe(false);
  });

  it('refuses what you cannot afford, with the numbers', () => {
    const t = rich(3);
    expect(t.planBuy(0, 'store')).toMatchObject({ ok: false, reason: expect.stringMatching(/Costs \d+ scrap\. You have 3\./) });
    expect(t.buyPart(0, 'store') || t.buyMod() || t.repair() || t.reroll()).toBe(false);
    expect(t.loadout.scrap).toBe(3);
  });

  it('repairs a quarter of the hull for 15 and refuses a whole one', () => {
    const t = rich();
    expect(t.planRepair().ok).toBe(false);
    const u = new Run({ ...t.state, loadout: { ...t.loadout, hp: 20 } });
    u.repair();
    expect(u.loadout).toMatchObject({ hp: 47.5, scrap: 185 });
  });

  it('rerolls for 5, 10, then 15 each, with no way back', () => {
    const t = rich(100);
    const seen = new Set<string>();
    const left: number[] = [];
    t.repair();
    for (let i = 0; i < 4; i++) {
      seen.add(JSON.stringify(t.state.shop!.parts));
      t.reroll();
      left.push(t.loadout.scrap);
      expect(t.canUndo).toBe(false);
    }
    expect(left).toEqual([95, 85, 70, 55]);
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe('saving', () => {
  it('survives a reload at every stage with the same choices, and plays on identically', () => {
    const store = memory();
    const files = new SaveFile(store);
    const t = fresh('juggernaut', 77);
    t.onChange = (s) => files.saveRun(s);
    const phases = new Set<string>();
    for (let i = 0; i < 300 && t.state.wins < 10; i++) {
      const s = t.state;
      phases.add(s.phase);
      if (s.phase === 'route') t.pick(s.options.length - 1);
      const back = new SaveFile(store).loadRun();
      if (i > 0) expect(back).toEqual(t.state);
      const twin = new Run(back ?? t.state);
      for (const r of [t, twin]) {
        if (s.phase === 'fight') r.finishFight(report({ hp: 60 }));
        else if (s.phase === 'crown') r.keepFighting();
        else if (s.phase === 'mods') r.takeMod(s.modOffers[1] ?? s.modOffers[0]!);
        else if (s.phase === 'route') r.enter();
        else {
          if (s.phase === 'shop') r.reroll();
          r.choose(r.recommend());
          r.proceed();
        }
      }
      expect(twin.state).toEqual(t.state);
    }
    expect([...phases].sort()).toEqual(['crown', 'fight', 'mods', 'route', 'salvage', 'shop']);
  });

  it('an interrupted fight comes back at its entry state, unpaid', () => {
    const store = memory();
    const files = new SaveFile(store);
    const t = reach(fresh(), 2, 'route');
    t.onChange = (s) => files.saveRun(s);
    t.pick(1);
    t.enter();
    const back = new Run(files.loadRun()!);
    expect(back).toMatchObject({ phase: 'fight', loadout: t.loadout });
    expect(back.encounter).toEqual(t.encounter);
    expect(back.state.wins).toBe(1);
  });

  it('a finished run is gone from the save', () => {
    const store = memory();
    const files = new SaveFile(store);
    for (const won of [false, true]) {
      const t = reach(fresh(), 6, won ? 'crown' : 'route');
      t.onChange = (s) => files.saveRun(s);
      if (won) t.bank();
      else {
        t.enter();
        expect(files.loadRun()).not.toBeNull();
        t.finishFight(report({ won: false, hp: 0 }));
      }
      expect(files.loadRun()).toBeNull();
    }
  });

  it('ignores damaged or foreign saves, and blocked storage', () => {
    const store = memory();
    const files = new SaveFile(store);
    const s = reach(fresh(), 2, 'shop').state;
    const bad: unknown[] = ['{', { ...s, version: 0 }, { ...s, rig: 'rammer' }, { ...s, loadout: { ...s.loadout, hp: 9999 } }, { ...s, loadout: null },
      { ...s, options: [] }, { ...s, mods: ['x'] }, { ...s, shop: null }, { ...s, loadout: { ...s.loadout, spares: ['laser'] } }, 7, {}];
    for (const b of bad) {
      store.data.set('scrapbreakers.run', typeof b === 'string' ? b : JSON.stringify(b));
      expect(files.loadRun()).toBeNull();
    }
    files.saveRun(s);
    expect(files.loadRun()).toEqual(s);
    const blocked: Store = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); }, removeItem: () => { throw new Error('no'); } };
    const none = new SaveFile(blocked);
    none.saveRun(s);
    expect(none.loadRun()).toBeNull();
    expect(none.loadRecord()).toEqual({ best: null, discovered: [], level: 0, rival: null, rematch: null });
    expect(new SaveFile(null).settle(s)).toBe(true);
  });

  it('keeps the best score by wins, then elites, then time, and every part seen', () => {
    const at = (wins: number, elites: number, time: number) => ({ wins, elites, time, rig: 'gunner' as const });
    expect(beats(at(7, 0, 900), at(6, 3, 100))).toBe(true);
    expect(beats(at(6, 2, 900), at(6, 1, 100))).toBe(true);
    expect(beats(at(6, 2, 90), at(6, 2, 100))).toBe(true);
    expect(beats(at(6, 2, 100), at(6, 2, 100))).toBe(false);
    const files = new SaveFile(memory());
    const s = fresh().state;
    expect(files.settle({ ...s, wins: 0 })).toBe(false);
    expect(files.settle({ ...s, wins: 3 })).toBe(true);
    expect(files.settle({ ...s, wins: 2 })).toBe(false);
    files.discover(['saw', 'coil']);
    files.discover(['saw', 'magnet']);
    expect(files.loadRecord()).toMatchObject({ best: { wins: 3 }, discovered: ['saw', 'coil', 'magnet'] });
  });
});

describe('the road so far', () => {
  it('remembers every turning, and draws a map even for a save that has none', () => {
    const run = Run.start('gladiator', 5);
    for (const turn of [0, 1, 1, 0]) {
      if (run.phase === 'route') {
        run.pick(turn);
        run.enter();
      }
      run.finishFight({ won: true, hp: 100, time: 10, parts: [] });
      run.choose({ kind: 'scrap' });
      while (run.phase !== 'route') {
        if (run.phase === 'mods') run.takeMod(run.state.modOffers[0]!);
        else run.proceed();
      }
    }
    expect(run.state.trail).toEqual([0, 1, 1, 0]);
    expect(drawMap(run.state).match(/class="walked"/g)).toHaveLength(4);
    const { trail, ...old } = run.state;
    expect(trail).toBeDefined();
    expect(drawMap(old)).toContain('<svg');
    const later = new Run(old);
    later.enter();
    expect(later.state.trail).toEqual([null, null, null, null, 0]);
  });
});
