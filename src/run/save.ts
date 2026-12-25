import { ARENA_IDS } from '../config/arenas';
import { MOD_IDS } from '../config/mods';
import { MOUNTS, PARTS, type PartId } from '../config/parts';
import { PLAYER_RIGS, RIGS, type PlayerRigId } from '../config/tuning';
import type { RunState } from './run';

/** The parts of browser storage this needs, so tests can hand in their own. */
export interface Store { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }

export interface Score { wins: number; elites: number; time: number; rig: PlayerRigId }
export interface Record { best: Score | null; discovered: PartId[] }

const RUN_KEY = 'scrapbreakers.run';
const RECORD_KEY = 'scrapbreakers.record';

/** Victories first, then elites, then the shorter time spent fighting. */
export const beats = (a: Score, b: Score | null): boolean =>
  !b || a.wins > b.wins || (a.wins === b.wins && (a.elites > b.elites || (a.elites === b.elites && a.time < b.time)));

const isPart = (p: unknown): p is PartId => typeof p === 'string' && p in PARTS;

/** A save from an older build, or a damaged one, must never break the menu. */
function sound(s: RunState): boolean {
  const phases = ['route', 'fight', 'salvage', 'crown', 'mods', 'shop'];
  const l = s.loadout;
  return s.version === 1 && Number.isInteger(s.seed) && Number.isInteger(s.fight) && s.fight > 0
    && PLAYER_RIGS.includes(s.rig) && phases.includes(s.phase)
    && Number.isFinite(l.hp) && l.hp > 0 && l.hp <= RIGS[s.rig].hp && Number.isFinite(l.scrap)
    && (l.broken === undefined || l.broken.every((f) => isPart(f.part) && MOUNTS.includes(f.mount)))
    && l.spares.every(isPart) && l.fittings.every((f) => isPart(f.part) && MOUNTS.includes(f.mount))
    && s.mods.every((m) => MOD_IDS.includes(m)) && s.modOffers.every((m) => MOD_IDS.includes(m))
    && !!s.options[s.picked] && s.options.every((e) => ARENA_IDS.includes(e.arena) && e.foes.length > 0 && e.foes.every((f) => f.id in RIGS && f.parts.every((p) => isPart(p.part))))
    && s.offers.every((o) => (o.kind !== 'part' && o.kind !== 'mend') || isPart(o.part))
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
    return { best: fine ? b : null, discovered: Array.isArray(r?.discovered) ? r.discovered.filter(isPart) : [] };
  }

  /** Note a finished run and what it owned. Returns whether it is a new best. */
  settle(s: RunState): boolean {
    const old = this.loadRecord();
    const score: Score = { wins: s.wins, elites: s.elites, time: s.time, rig: s.rig };
    const best = s.wins > 0 && beats(score, old.best);
    this.write(RECORD_KEY, { ...old, best: best ? score : old.best });
    return best;
  }

  discover(parts: PartId[]): void {
    const old = this.loadRecord();
    const all = [...new Set([...old.discovered, ...parts])];
    if (all.length !== old.discovered.length) this.write(RECORD_KEY, { ...old, discovered: all });
  }
}
