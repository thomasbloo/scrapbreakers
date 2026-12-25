import { TOUCH, type PrimaryKind } from '../config/tuning';
import { clamp } from '../sim/math';

export interface Circle { x: number; y: number; r: number }

export interface TouchLayout {
  width: number;
  height: number;
  /** Usable area once cutouts are removed. */
  inset: { left: number; right: number; top: number; bottom: number };
  primary: Circle;
  boost: Circle;
}

interface Stick { id: number; baseX: number; baseY: number; x: number; y: number }
interface Press { id: number; startX: number; startY: number; x: number; y: number; at: number; dragged: boolean }

/** What the controls say right now, in screen space. Edges are read once. */
export interface TouchSample {
  /** Stick deflection with the dead zone removed, length 0..1, y down. */
  stick: { x: number; y: number };
  primaryEdge: boolean;
  primaryHeld: boolean;
  boostEdge: boolean;
  gunTap: boolean;
  /** Screen direction while the gun is held or dragged. */
  gunAim: { x: number; y: number } | null;
  gunHeld: boolean;
  gunFire: boolean;
}

/**
 * Pointer bookkeeping with no DOM in it. Every control remembers the pointer ID
 * that owns it, so lifting one thumb can never disturb the other.
 */
export class TouchController {
  layout: TouchLayout = {
    width: 0, height: 0, inset: { left: 0, right: 0, top: 0, bottom: 0 },
    primary: { x: 0, y: 0, r: 0 }, boost: { x: 0, y: 0, r: 0 },
  };
  kind: PrimaryKind = 'slash';

  stick: Stick | null = null;
  private primary: Press | null = null;
  private boostId: number | null = null;
  private primaryEdge = false;
  private boostEdge = false;
  private gunTap = false;
  private flick: { x: number; y: number } | null = null;
  /** Shift applied to the stick pointer when its base was nudged on screen. */
  private stickOffset = { x: 0, y: 0 };

  get activeCount(): number {
    return Number(!!this.stick) + Number(!!this.primary) + Number(this.boostId !== null);
  }
  get primaryDown(): boolean { return this.primary !== null; }
  get boostDown(): boolean { return this.boostId !== null; }
  /** Drag offset of the primary button, for drawing the aim nub. */
  get aimOffset(): { x: number; y: number } | null {
    const p = this.primary;
    return p?.dragged ? { x: p.x - p.startX, y: p.y - p.startY } : null;
  }

  /** Returns true when the pointer was claimed by a control. */
  down(id: number, x: number, y: number, now: number): boolean {
    this.release(id, now, true);
    const { primary, boost, width } = this.layout;
    const reach = (c: Circle, slop: number) => Math.hypot(x - c.x, y - c.y) / (c.r * slop);
    const rp = reach(primary, TOUCH.hitSlop);
    const rb = reach(boost, TOUCH.boostSlop);
    if (this.boostId === null && rb <= 1 && rp > 1) {
      this.boostId = id;
      this.boostEdge = true;
      return true;
    }
    if (!this.primary && rp <= 1) {
      this.primary = { id, startX: x, startY: y, x, y, at: now, dragged: false };
      this.primaryEdge = true;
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
    } else if (this.primary?.id === id) {
      const p = this.primary;
      p.x = x;
      p.y = y;
      if (Math.hypot(x - p.startX, y - p.startY) > TOUCH.gunDragPx) p.dragged = true;
    }
  }

  up(id: number, now: number): void {
    this.release(id, now, false);
  }

  /** The browser took the pointer away: let go without triggering anything. */
  cancel(id: number): void {
    this.release(id, 0, true);
  }

  private release(id: number, now: number, silent: boolean): void {
    if (this.stick?.id === id) this.stick = null;
    if (this.boostId === id) this.boostId = null;
    if (this.primary?.id === id) {
      const p = this.primary;
      this.primary = null;
      if (!silent && this.kind === 'gun' && (now - p.at) / 1000 < TOUCH.gunHoldDelay) {
        if (p.dragged) this.flick = { x: p.x - p.startX, y: p.y - p.startY };
        else this.gunTap = true;
      }
    }
  }

  clear(): void {
    this.stick = null;
    this.primary = null;
    this.boostId = null;
    this.primaryEdge = this.boostEdge = this.gunTap = false;
    this.flick = null;
  }

  /** Read state for one simulation step and consume the edges. */
  sample(now: number): TouchSample {
    const p = this.primary;
    const long = !!p && (now - p.at) / 1000 >= TOUCH.gunHoldDelay;
    const out: TouchSample = {
      stick: this.stickVector(),
      primaryEdge: this.primaryEdge,
      primaryHeld: !!p,
      boostEdge: this.boostEdge,
      gunTap: this.gunTap,
      gunAim: p?.dragged ? { x: p.x - p.startX, y: p.y - p.startY } : this.flick,
      gunHeld: long || !!p?.dragged,
      gunFire: long || !!this.flick,
    };
    this.primaryEdge = this.boostEdge = this.gunTap = false;
    this.flick = null;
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
