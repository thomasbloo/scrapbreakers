import { ARENAS, ARENA_IDS, type ArenaId } from '../config/arenas';
import { INTRO } from '../config/parts';
import { RUN } from '../config/run';
import { BOSSES, RIGS, isBoss, type EnemyId, type Goal } from '../config/tuning';
import { ENEMY_LOADOUTS } from '../config/parts';
import type { DuelOptions } from '../sim/duel';
import { $ } from './hud';

interface Line { id: string; name: string; foes: EnemyId[]; freeForAll?: boolean; note?: string; goal?: Goal }

const solo = (id: EnemyId): Line => ({ id, name: RIGS[id].name, foes: [id] });
const LINES: Line[] = [
  ...(['rammer', 'sidewinder', 'marksman', 'torch', 'mauler', 'bruiser', 'bulwark'] as const).map(solo),
  { id: 'drones', name: 'Three drones', foes: ['drone', 'drone', 'drone'], note: 'A swarm. They attack one at a time.' },
  { id: 'welded', name: 'Mauler + Welder', foes: ['mauler', 'welder'], note: 'The Welder keeps repairing its partner. Take it out first.' },
  { id: 'pair', name: 'Rammer + Marksman', foes: ['rammer', 'marksman'], note: 'They work together, but attack one at a time.' },
  { id: 'threeway', name: 'Three-way', foes: ['rammer', 'sidewinder'], freeForAll: true, note: 'Rammer and Sidewinder. They fight each other as well as you.' },
  ...BOSSES.filter((id) => id !== 'roadtrain').map(solo),
  { ...solo('roadtrain'), foes: ['roadtrain', 'trailer', 'trailer'] },
  { ...solo('courier'), goal: 'heist' },
];

/** Pick any opponents and any arena for a one-off fight. */
export class SetupScreen {
  private line: Line = LINES[0]!;
  private arena: ArenaId = 'yard';

  constructor(hooks: { back(): void; go(): void }) {
    const grid = (holder: string, ids: { id: string; name: string }[], pick: (id: string) => void) => {
      for (const { id, name } of ids) {
        const b = document.createElement('button');
        b.className = 'choice';
        b.dataset.id = id;
        b.setAttribute('role', 'radio');
        b.innerHTML = `<b>${name}</b>`;
        b.addEventListener('click', () => {
          pick(id);
          this.render();
        });
        $(holder).append(b);
      }
    };
    grid('setup-foes', LINES, (id) => { this.line = LINES.find((l) => l.id === id)!; });
    grid('setup-arenas', ARENA_IDS.map((id) => ARENAS[id]), (id) => { this.arena = id as ArenaId; });
    $('setup-back').addEventListener('click', hooks.back);
    $('setup-go').addEventListener('click', hooks.go);
    this.render();
  }

  private render(): void {
    for (const [holder, id] of [['setup-foes', this.line.id], ['setup-arenas', this.arena]] as const) {
      for (const el of $(holder).children) el.setAttribute('aria-checked', String((el as HTMLElement).dataset.id === id));
    }
    $('setup-note').innerHTML = `${this.line.note ?? INTRO[this.line.foes[0]!]} <b>${ARENAS[this.arena].hazard}.</b>`;
  }

  /** The plain Rammer keeps the simple rules it has had from the start: nothing on it can break. */
  get options(): DuelOptions {
    const { foes, freeForAll, goal } = this.line;
    if (this.line.id === 'rammer') return { arena: this.arena };
    const group = foes.length > 1;
    return {
      arena: this.arena, freeForAll: !!freeForAll, ...(goal && { goal }),
      enemies: foes.map((id, i) => {
        const kit = ENEMY_LOADOUTS[id][(id === 'trailer' ? i - 1 : i) % ENEMY_LOADOUTS[id].length]!;
        return { id, parts: group ? kit.slice(0, 1) : kit, hp: Math.round(RIGS[id].hp * (group && id !== 'drone' && !isBoss(id) ? RUN.groupHp : 1)) };
      }),
    };
  }
}
