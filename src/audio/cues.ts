import type { Duel, HitInfo, SimEvent, WeaponId } from '../sim/duel';
import { clamp, type Vec2 } from '../sim/math';
import type { Intent } from '../sim/robot';
import type { Cue, SoundId } from './synth';

export interface Heard extends Cue { sound: SoundId }
export interface Report { sounds: Heard[]; /** Milliseconds on, off, on... Empty for nothing. */ buzz: number[] }

const HIT: Partial<Record<WeaponId, SoundId>> = {
  blade: 'clang', spikes: 'clang', saw: 'grind', drum: 'grind', cannon: 'ping', body: 'thump', wall: 'thump', rebound: 'clang', press: 'clang', fire: 'burn', oil: 'burn', flail: 'clang', track: 'grind', load: 'slam', wreck: 'slam',
};

/** Said the moment an opponent starts to mean it, whether or not it is on screen. */
const ALERT: Partial<Record<Intent, SoundId>> = {
  telegraph: 'warn', locked: 'danger', spinup: 'warn', press: 'danger', aim: 'warn', aimlock: 'danger', windup: 'warn', intake: 'warn', suck: 'danger',
  ignite: 'warn', burn: 'danger', swingwarn: 'warn', pullwarn: 'warn', spinwarn: 'warn', whirl: 'danger', lift: 'warn', lure: 'warn',
};

/** Turns what happened into what is heard and felt. No audio here, so it can be tested anywhere. */
export class Cues {
  private intents: Intent[] = [];

  reset(): void { this.intents = []; }

  read(events: SimEvent[], duel: Duel): Report {
    const me = duel.player.pos;
    const sounds: Heard[] = [];
    let buzz: number[] = [];
    // The strongest reason to buzz wins, so a busy moment is one clear pulse.
    const feel = (...next: number[]) => {
      const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
      if (sum(next) > sum(buzz)) buzz = next;
    };
    const say = (sound: SoundId, at: Vec2 = me, size = 0.5) => sounds.push({ sound, size: clamp(size, 0, 1), pan: clamp((at.x - me.x) / 11, -1, 1) });
    const of = (i: number) => duel.robots[i]!.pos;

    for (const e of events) {
      switch (e.type) {
        case 'count': say('tick'); break;
        case 'start': say('go'); break;
        case 'overtime': say('overtime'); feel(60, 60, 60); break;
        case 'hit': this.hit(e.hit, say, feel); break;
        case 'partBroken':
          say('snap', e.at);
          if (e.robot === 0) say('wreck', e.at, 0.3);
          feel(35, 30, e.robot === 0 ? 90 : 35);
          break;
        case 'thud': if (e.speed > 3) say('thump', e.point, e.speed / 16); break;
        case 'slash': say('slash', of(e.robot)); break;
        case 'shot': say('shot', e.from, e.aimed ? 0.6 : 0.2); break;
        case 'reload': if (e.robot === 0) say('reload'); break;
        case 'boost': say('boost', of(e.robot)); if (e.robot === 0) feel(14); break;
        case 'shove': say('shove', of(e.robot)); break;
        case 'pull': say('pull', of(e.robot)); break;
        case 'mine': say('drop', e.at); break;
        case 'hoisted': say('fuse', e.at, 0.4); break;
        case 'crash': say(e.kind === 'magnet' ? 'pull' : 'slam', e.at, 0.8); break;
        case 'fuse': say('fuse', e.at); break;
        case 'blast': say('blast', e.at); break;
        case 'arc': say('arc', e.to); break;
        case 'slam': {
          const z = duel.arena.zones[e.zone]!;
          say('slam', z, 1 - Math.hypot(z.x - me.x, z.z - me.z) / 20);
          break;
        }
        case 'flame': say('burn', of(e.robot)); break;
        case 'whirl': say('whirr', of(e.robot)); break;
        case 'mend': say('mend', e.from); break;
        case 'switch': say('drop', duel.arena.switches[e.index]!, 1); if (e.by === 0) feel(18); break;
        case 'oilLit': say('burn', e.at); break;
        case 'mod': say('mod', e.at); break;
        case 'partBack': say('mend', e.at, 1); feel(25, 40, 25); break;
        case 'denied': if (e.robot === 0) say('denied'); break;
        case 'ko': say('wreck', of(e.robot)); feel(70, 40, 120); break;
        case 'result': say(e.result.winner === 0 ? 'win' : e.result.winner === 1 ? 'lose' : 'tick'); break;
        default: break;
      }
    }
    duel.robots.forEach((r, i) => {
      if (i === 0 || r.dead || r.intent === this.intents[i]) return;
      this.intents[i] = r.intent;
      const alert = ALERT[r.intent];
      if (alert && duel.phase === 'fight') say(alert, r.pos);
    });
    return { sounds, buzz };
  }

  private hit(h: HitInfo, say: (s: SoundId, at: Vec2, size: number) => void, feel: (...ms: number[]) => void): void {
    const sound = h.blocked ? 'shielded' : HIT[h.weapon];
    if (sound) say(sound, h.point, h.damage / 32);
    // The closing ring ticks for as long as you stay outside: heard, not felt.
    if (h.target === 0 && h.weapon !== 'zone' && h.damage >= 2) feel(clamp(12 + h.damage * 3, 18, 95));
    else if (h.source === 0 && h.damage >= 15) feel(16);
  }
}
