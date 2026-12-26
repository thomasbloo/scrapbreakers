import { ARENA_IDS } from '../config/arenas';
import { TOP_LEVEL } from '../config/levels';
import { MOD_IDS } from '../config/mods';
import { PARTS, SLOTS, type PartId } from '../config/parts';
import { RUN } from '../config/run';
import { GOALS, PLAYER_RIGS, RIGS, type PlayerRigId } from '../config/tuning';
import { TEMPERS } from '../config/tempers';
import type { Rival } from './rival';
import { soundTune } from '../config/upgrades';
import type { RunState } from './run';

/** The parts of browser storage this needs, so tests can hand in their own. */
export interface Store { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }

export interface Score { wins: number; elites: number; time: number; rig: PlayerRigId; /** Counted from 0. */ level?: number }
export interface Record {
  best: Score | null;
  discovered: PartId[];
  /** Bosses beaten that count: each one opens the next level. */
  level: number;
  /** Whoever ended the last run, until it is beaten. */
  rival: Rival | null;
  /** Beaten once, and back for a last try. */
  rematch: Rival | null;
}

const RUN_KEY = 'scrapbreakers.run';
const RECORD_KEY = 'scrapbreakers.record';

/** Victories first, then the harder level, then elites, then the shorter time spent fighting. */
export const beats = (a: Score, b: Score | null): boolean => {
  if (!b) return true;
  const by = [a.wins - b.wins, (a.level ?? 0) - (b.level ?? 0), a.elites - b.elites, b.time - a.time];
  return (by.find((d) => d !== 0) ?? 0) > 0;
};

const isPart = (p: unknown): p is PartId => typeof p === 'string' && p in PARTS;

const soundRival = (r: Rival | null | undefined): r is Rival => !!r && r.id in RIGS && Array.isArray(r.stolen) && r.stolen.every((m) => SLOTS.includes(m))
  && Array.isArray(r.parts) && r.parts.every((f) => isPart(f.part) && SLOTS.includes(f.mount)) && Number.isInteger(r.wins)
  && (r.scar === undefined || typeof r.scar === 'string') && (r.habit === undefined || (Number.isFinite(r.habit) && Math.abs(r.habit) <= 1));

/** A save from an older build, or a damaged one, must never break the menu. */
function sound(s: RunState): boolean {
  const phases = ['route', 'fight', 'salvage', 'crown', 'mods', 'shop'];
  const l = s.loadout;
  return s.version === 1 && Number.isInteger(s.seed) && Number.isInteger(s.fight) && s.fight > 0
    && PLAYER_RIGS.includes(s.rig) && phases.includes(s.phase)
    && Number.isFinite(l.hp) && l.hp > 0 && l.hp <= RIGS[s.rig].hp && Number.isFinite(l.scrap)
    && (l.broken === undefined || l.broken.every((f) => isPart(f.part) && SLOTS.includes(f.mount)))
    && l.spares.every(isPart) && l.fittings.every((f) => isPart(f.part) && SLOTS.includes(f.mount))
    && s.mods.every((m) => MOD_IDS.includes(m)) && s.modOffers.every((m) => MOD_IDS.includes(m))
    && !!s.options[s.picked] && s.options.every((e) => ARENA_IDS.includes(e.arena) && (!e.goal || e.goal in GOALS) && e.foes.length > 0 && e.foes.every((f) => f.id in RIGS && f.parts.every((p) => isPart(p.part)) && (!f.temper || f.temper in TEMPERS)))
    && s.offers.every((o) => (o.kind !== 'part' && o.kind !== 'mend') || isPart(o.part))
    && (s.level === undefined || (Number.isInteger(s.level) && s.level >= 0 && s.level <= TOP_LEVEL))
    && (!s.rival || soundRival(s.rival)) && (!s.rematch || soundRival(s.rematch))
    && (s.tune === undefined || soundTune(s.tune, s.rig))
    && (s.used === undefined || Object.entries(s.used).every(([p, n]) => isPart(p) && Number.isFinite(n)))
    && (s.trail === undefined || Array.isArray(s.trail))
    && (s.phase !== 'shop' || (!!s.shop && s.shop.parts.every((p) => p === null || isPart(p))));
}

/** One saved run, the best score and the parts seen so far. Storage may be blocked, and then nothing is kept. */
export class SaveFile {
  constructor(private store: Store | null) {}

  private read<T>(key: string): T | null {
    try {
      const raw = this.store?.getItem(key);
      return raw ? JSON.parse(raw) as T : null;
    } catch {
      return null;
    }
  }

  private write(key: string, value: unknown): void {
    try {
      if (value === null) this.store?.removeItem(key);
      else this.store?.setItem(key, JSON.stringify(value));
    } catch {
      // Full or blocked. The run in memory carries on.
    }
  }

  loadRun(): RunState | null {
    const s = this.read<RunState>(RUN_KEY);
    try {
      return s && sound(s) ? s : null;
    } catch {
      return null;
    }
  }

  saveRun(s: RunState): void {
    this.write(RUN_KEY, s.phase === 'lost' || s.phase === 'banked' ? null : s);
  }

  dropRun(): void { this.write(RUN_KEY, null); }

  loadRecord(): Record {
    const r = this.read<Partial<Record>>(RECORD_KEY);
    const b = r?.best;
    const fine = b && [b.wins, b.elites, b.time].every(Number.isFinite) && PLAYER_RIGS.includes(b.rig);
    const best = fine ? b : null;
    // A record from before levels existed still shows that the boss fell.
    const level = Number.isInteger(r?.level) ? Math.min(TOP_LEVEL, Math.max(0, r!.level!)) : best && best.wins >= RUN.boss ? 1 : 0;
    return { best, discovered: Array.isArray(r?.discovered) ? r.discovered.filter(isPart) : [], level, rival: soundRival(r?.rival) ? r.rival : null, rematch: soundRival(r?.rematch) ? r.rematch : null };
  }

  /** Note a finished run and what it owned. Returns whether it is a new best. */
  settle(s: RunState): boolean {
    const old = this.loadRecord();
    const score: Score = { wins: s.wins, elites: s.elites, time: s.time, rig: s.rig, level: s.level ?? 0 };
    const best = s.wins > 0 && beats(score, old.best);
    this.write(RECORD_KEY, { ...old, best: best ? score : old.best });
    return best;
  }

  /** The boss of this level is down. Returns the level that opens, or null if nothing new does. */
  conquer(level: number): number | null {
    const old = this.loadRecord();
    if (level < old.level || old.level >= TOP_LEVEL) return null;
    this.write(RECORD_KEY, { ...old, level: level + 1 });
    return level + 1;
  }

  /** Remember who won, or forget them once beaten. */
  setRival(rival: Rival | null): void { this.keep('rival', rival); }

  setRematch(rematch: Rival | null): void { this.keep('rematch', rematch); }

  private keep(key: 'rival' | 'rematch', who: Rival | null): void {
    const old = this.loadRecord();
    if (who || old[key]) this.write(RECORD_KEY, { ...old, [key]: who });
  }

  discover(parts: PartId[]): void {
    const old = this.loadRecord();
    const all = [...new Set([...old.discovered, ...parts])];
    if (all.length !== old.discovered.length) this.write(RECORD_KEY, { ...old, discovered: all });
  }
}
