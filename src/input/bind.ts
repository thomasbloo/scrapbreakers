import { headingOf, type Vec2 } from '../sim/math';
import type { DesktopState } from './commander';
import { TouchController } from './touch';

const KEYS: Record<string, [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

export interface InputHooks {
  /** True while the fight accepts input. */
  active(): boolean;
  /** Something took focus away: pause with a reason for the player. */
  interrupt(reason: string): void;
  togglePause(): void;
  /** Tap or key during the knockout animation. */
  skip(): void;
}

/** Connects browser events to the DOM-free controllers. Installed once per page. */
export class InputBinder {
  readonly touch = new TouchController();
  private keys = new Set<string>();
  private mouse: { x: number; y: number } | null = null;
  private mouseDown = false;
  private mouseEdge = false;
  private boostEdge = false;

  constructor(private surface: HTMLElement, private hooks: InputHooks) {
    surface.addEventListener('pointerdown', this.onDown);
    surface.addEventListener('pointermove', this.onMove);
    surface.addEventListener('pointerup', this.onUp);
    surface.addEventListener('pointercancel', this.onCancel);
    surface.addEventListener('lostpointercapture', this.onCancel);
    // Belt and braces against scrolling, pinch zoom and long-press menus.
    for (const type of ['touchstart', 'touchmove', 'gesturestart']) {
      surface.addEventListener(type, (e) => e.preventDefault(), { passive: false });
    }
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.lose('The game lost focus.'));
    window.addEventListener('pagehide', () => this.lose('You left the page.'));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.lose('You switched away.');
    });
  }

  private lose(reason: string): void {
    this.clear();
    this.hooks.interrupt(reason);
  }

  private onDown = (e: PointerEvent): void => {
    e.preventDefault();
    this.hooks.skip();
    if (!this.hooks.active()) return;
    if (e.pointerType === 'mouse') {
      this.mouse = { x: e.clientX, y: e.clientY };
      if (e.button === 0) this.mouseDown = this.mouseEdge = true;
      return;
    }
    this.mouse = null;
    if (this.touch.down(e.pointerId, e.clientX, e.clientY, performance.now())) {
      try {
        this.surface.setPointerCapture(e.pointerId);
      } catch {
        // The pointer already ended. Its up or cancel event will clean up.
      }
    }
  };

  private onMove = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') this.mouse = { x: e.clientX, y: e.clientY };
    else this.touch.move(e.pointerId, e.clientX, e.clientY);
  };

  private onUp = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') this.mouseDown = false;
    else this.touch.up(e.pointerId, performance.now());
  };

  private onCancel = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') this.mouseDown = false;
    else this.touch.cancel(e.pointerId);
  };

  private onKey = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' && !e.repeat) {
      this.hooks.togglePause();
      return;
    }
    if (!this.hooks.active()) return;
    if (KEYS[e.code]) {
      this.keys.add(e.code);
      e.preventDefault();
    } else if (e.code === 'Space') {
      if (!e.repeat) this.boostEdge = true;
      e.preventDefault();
    }
  };

  clear(): void {
    this.touch.clear();
    this.keys.clear();
    this.mouseDown = this.mouseEdge = this.boostEdge = false;
  }

  /** Read and consume desktop state for one simulation step. */
  desktop(from: Vec2, floorPoint: (x: number, y: number) => Vec2 | null): DesktopState {
    let keyX = 0;
    let keyY = 0;
    for (const k of this.keys) {
      keyX += KEYS[k]![0];
      keyY += KEYS[k]![1];
    }
    let aim: number | null = null;
    if (this.mouse) {
      const p = floorPoint(this.mouse.x, this.mouse.y);
      if (p) aim = headingOf(p.x - from.x, p.z - from.z);
    }
    const out: DesktopState = {
      keyX: Math.sign(keyX), keyY: Math.sign(keyY), aim,
      boostEdge: this.boostEdge, mouseEdge: this.mouseEdge, mouseDown: this.mouseDown,
    };
    this.boostEdge = this.mouseEdge = false;
    return out;
  }
}
