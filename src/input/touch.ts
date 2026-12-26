import { TOUCH, type PrimaryKind } from '../config/tuning';
import { clamp } from '../sim/math';

export interface Circle { x: number; y: number; r: number }

export interface TouchLayout {
  width: number;
  height: number;
  /** Usable area once cutouts are removed. */
  inset: { left: number; right: number; top: number; bottom: number };
  primary: Circle;
  /** The smaller action button. Zero radius while the rig has no second action. */
  second: Circle;
  boost: Circle;
}

interface Stick { id: number; baseX: number; baseY: number; x: number; y: number }
interface Press { id: number; startX: number; startY: number; x: number; y: number; at: number; dragged: boolean; held: boolean }

export interface ButtonSample {
  edge: boolean;
  held: boolean;
  gunTap: boolean;
  /** Screen direction while a gun button is held or dragged. */
  gunAim: { x: number; y: number } | null;
  gunHeld: boolean;
  gunFire: boolean;
}

/** What the controls say right now, in screen space. Edges are read once. */
export interface TouchSample {
  /** Stick deflection with the dead zone removed, length 0..1, y down. */
  stick: { x: number; y: number };
  primary: ButtonSample;
  second: ButtonSample;
  boostEdge: boolean;
}

/** One action button and the pointer that owns it. */
class ActionButton {
  kind: PrimaryKind = 'none';
  press: Press | null = null;
  private edge = false;
  private tap = false;
  private flick: { x: number; y: number } | null = null;

  start(id: number, x: number, y: number, now: number): void {
    this.press = { id, startX: x, startY: y, x, y, at: now, dragged: false, held: false };
    this.edge = true;
  }

  drag(x: number, y: number): void {
    const p = this.press!;
    p.x = x;
    p.y = y;
    if (Math.hypot(x - p.startX, y - p.startY) > TOUCH.gunDragPx) p.dragged = true;
  }

  end(silent: boolean): void {
    const p = this.press!;
    this.press = null;
    // Judged by what the game has seen, not the clock: a hold that ended between two frames never fired.
    if (silent || this.kind !== 'gun' || p.held) return;
    if (p.dragged) this.flick = { x: p.x - p.startX, y: p.y - p.startY };
    else this.tap = true;
  }

  clear(): void {
    this.press = this.flick = null;
    this.edge = this.tap = false;
  }

  /** Drag offset, for drawing the aim nub. */
  get offset(): { x: number; y: number } | null {
    const p = this.press;
    return p?.dragged ? { x: p.x - p.startX, y: p.y - p.startY } : null;
  }

  sample(now: number): ButtonSample {
    const p = this.press;
    const long = !!p && (now - p.at) / 1000 >= TOUCH.gunHoldDelay;
    if (long) p.held = true;
    const out: ButtonSample = {
      edge: this.edge, held: !!p, gunTap: this.tap, gunAim: this.offset ?? this.flick,
      gunHeld: long || !!p?.dragged, gunFire: long || !!this.flick,
    };
    this.edge = this.tap = false;
    this.flick = null;
    return out;
  }
}

/**
 * Pointer bookkeeping with no DOM in it. Every control remembers the pointer ID
 * that owns it, so lifting one thumb can never disturb the other.
 */
export class TouchController {
  layout: TouchLayout = {
    width: 0, height: 0, inset: { left: 0, right: 0, top: 0, bottom: 0 },
    primary: { x: 0, y: 0, r: 0 }, second: { x: 0, y: 0, r: 0 }, boost: { x: 0, y: 0, r: 0 },
  };
  /** Big button first. */
  readonly buttons = [new ActionButton(), new ActionButton()] as const;

  stick: Stick | null = null;
  private boostId: number | null = null;
  private boostEdge = false;
  /** Shift applied to the stick pointer when its base was nudged on screen. */
  private stickOffset = { x: 0, y: 0 };

  get activeCount(): number {
    return Number(!!this.stick) + this.buttons.filter((b) => b.press).length + Number(this.boostId !== null);
  }
  setKinds(first: PrimaryKind, second: PrimaryKind): void {
    this.buttons[0].kind = first;
    this.buttons[1].kind = second;
  }
  get boostDown(): boolean { return this.boostId !== null; }
  /** Returns true when the pointer was claimed by a control. */
  down(id: number, x: number, y: number, now: number): boolean {
    this.release(id, true);
    const { primary, second, boost, width } = this.layout;
    const reach = (c: Circle, slop: number) => (c.r > 0 ? Math.hypot(x - c.x, y - c.y) / (c.r * slop) : Infinity);
    const reaches = [
      this.buttons[0].kind === 'none' ? Infinity : reach(primary, TOUCH.hitSlop),
      this.buttons[1].kind === 'none' ? Infinity : reach(second, TOUCH.hitSlop),
    ];
    // Action buttons win any overlap with boost, and the nearer one wins between themselves.
    const nearest = reaches[1]! < reaches[0]! ? 1 : 0;
    if (reaches[nearest]! <= 1) {
      const b = this.buttons[nearest];
      if (!b.press) {
        b.start(id, x, y, now);
        return true;
      }
    } else if (this.boostId === null && reach(boost, TOUCH.boostSlop) <= 1) {
      this.boostId = id;
      this.boostEdge = true;
      return true;
    }
    if (!this.stick && x < width / 2) {
      const { inset, height } = this.layout;
      const r = TOUCH.stickRadius;
      this.stick = {
        id, x: 0, y: 0,
        baseX: clamp(x, inset.left + r, Math.max(inset.left + r, width / 2 - r * 0.5)),
        baseY: clamp(y, inset.top + r, Math.max(inset.top + r, height - inset.bottom - r)),
      };
      // Start neutral even where the base had to be nudged on screen.
      this.stick.x = this.stick.baseX;
      this.stick.y = this.stick.baseY;
      this.stickOffset = { x: this.stick.baseX - x, y: this.stick.baseY - y };
      return true;
    }
    return false;
  }

  move(id: number, x: number, y: number): void {
    if (this.stick?.id === id) {
      const s = this.stick;
      s.x = x + this.stickOffset.x;
      s.y = y + this.stickOffset.y;
      // A thumb that wanders far drags the base along, so reversing stays quick.
      const dx = s.x - s.baseX;
      const dy = s.y - s.baseY;
      const d = Math.hypot(dx, dy);
      const max = TOUCH.stickRadius * TOUCH.stickTrail;
      if (d > max) {
        s.baseX += dx * (1 - max / d);
        s.baseY += dy * (1 - max / d);
      }
    } else this.buttons.find((b) => b.press?.id === id)?.drag(x, y);
  }

  up(id: number): void {
    this.release(id, false);
  }

  /** The browser took the pointer away: let go without triggering anything. */
  cancel(id: number): void {
    this.release(id, true);
  }

  private release(id: number, silent: boolean): void {
    if (this.stick?.id === id) this.stick = null;
    if (this.boostId === id) this.boostId = null;
    this.buttons.find((b) => b.press?.id === id)?.end(silent);
  }

  clear(): void {
    this.stick = null;
    this.boostId = null;
    this.boostEdge = false;
    for (const b of this.buttons) b.clear();
  }

  /** Read state for one simulation step and consume the edges. */
  sample(now: number): TouchSample {
    const out: TouchSample = {
      stick: this.stickVector(), boostEdge: this.boostEdge,
      primary: this.buttons[0].sample(now), second: this.buttons[1].sample(now),
    };
    this.boostEdge = false;
    return out;
  }

  stickVector(): { x: number; y: number } {
    if (!this.stick) return { x: 0, y: 0 };
    return applyDeadZone(
      (this.stick.x - this.stick.baseX) / TOUCH.stickRadius,
      (this.stick.y - this.stick.baseY) / TOUCH.stickRadius,
    );
  }
}

export function applyDeadZone(x: number, y: number): { x: number; y: number } {
  const m = Math.hypot(x, y);
  if (m <= TOUCH.deadZone) return { x: 0, y: 0 };
  const scaled = Math.min(1, (m - TOUCH.deadZone) / (1 - TOUCH.deadZone));
  return { x: (x / m) * scaled, y: (y / m) * scaled };
}
