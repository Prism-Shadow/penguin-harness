/**
 * A finger dragging in a terminal that a full-screen program is drawing.
 *
 * xterm scrolls its own scrollback when a finger drags — but only while nothing has asked
 * for the mouse, and that is exactly the case this does not cover. A program on the
 * ALTERNATE SCREEN (Claude Code, and every TUI like it) has no scrollback in the terminal at
 * all: the transcript above the fold is the program's, it scrolls it itself, and the only
 * thing that ever asks it to is a wheel. So a phone, which has no wheel, could reach none of
 * it — the surface opened at the newest line and stayed there.
 *
 * The drag therefore becomes wheel reports at the finger's position (`scrollByTouch` dispatches
 * them through xterm, so they are encoded in whatever mouse protocol the program actually turned
 * on). `TouchScroll` is the part with no DOM in it: how far a finger has travelled, whether that
 * is a scroll or a tap yet, and how many lines the travel is worth.
 *
 * ONE LINE PER LINE OF TRAVEL, which is what makes it feel like the transcript is stuck to
 * the finger rather than flung by it: the cell height is the unit, the remainder is carried
 * to the next move, and the direction is the one every touch surface uses — a finger moving
 * up pulls later content into view, the same as a wheel rolled down.
 */
import type { Terminal } from "@xterm/xterm";

/**
 * How far a finger may travel before the gesture stops being a tap. Small enough that a
 * deliberate drag is never mistaken for a press, large enough that the jitter of a finger
 * leaving the glass is: below it nothing scrolls, and the browser's tap-to-click reaches the
 * program untouched.
 */
export const TOUCH_SLOP_PX = 8;

/**
 * One finger's travel, converted to wheel lines. Fed the raw touch coordinates by the view;
 * `start` / `end` bracket a gesture, and `move` answers with the lines that gesture has
 * earned since the last one.
 */
export class TouchScroll {
  /** Where the last move left the finger; null between gestures. */
  private lastY: number | null = null;
  /** Travel not yet paid out as whole lines, in pixels (positive = the finger moved up). */
  private pending = 0;
  private scrolling = false;

  /** Whether a gesture is being followed at all. */
  get started(): boolean {
    return this.lastY !== null;
  }

  /** Whether the travel has passed the slop, i.e. this is a scroll and no longer a tap. */
  get engaged(): boolean {
    return this.scrolling;
  }

  start(y: number): void {
    this.lastY = y;
    this.pending = 0;
    this.scrolling = false;
  }

  /**
   * The finger moved to `y`; answers the wheel lines it earned — positive for content
   * later in the transcript (a wheel rolled down), negative for earlier.
   *
   * Zero until the slop is passed, and zero for a cell height that is not yet measurable
   * (a terminal mid-attach): the travel is kept, so nothing is lost by asking early.
   */
  move(y: number, cellHeight: number): number {
    if (this.lastY === null) return 0;
    this.pending += this.lastY - y;
    this.lastY = y;
    if (!this.scrolling) {
      if (Math.abs(this.pending) < TOUCH_SLOP_PX) return 0;
      this.scrolling = true;
    }
    if (!(cellHeight > 0)) return 0;
    const lines = Math.trunc(this.pending / cellHeight);
    this.pending -= lines * cellHeight;
    return lines;
  }

  end(): void {
    this.lastY = null;
    this.pending = 0;
    this.scrolling = false;
  }
}

/**
 * A finger dragging while a program owns the mouse: the wheel it does not have.
 *
 * xterm turns its own touch scrolling off for exactly these programs, and they are the
 * ones that need it most — a TUI on the alternate screen (Claude Code) leaves the
 * terminal no scrollback to scroll, draws its transcript itself, and pages it only when
 * a wheel reports. So the travel becomes wheel events (terminal-touch.ts for the
 * arithmetic), dispatched at xterm's own element so IT encodes them in whatever
 * protocol the program asked for — hand-rolled SGR here would be a second encoder to
 * keep in step with the first.
 *
 * A tap is left alone: nothing scrolls until the travel passes the slop, so the
 * browser's tap-to-click still reaches a program that answers clicks. Where the mouse
 * is free, xterm's own touch handling runs first (on its element, below this one) and
 * this stays out of the way entirely.
 */
export function scrollByTouch(
  term: Terminal,
  container: HTMLElement,
  ownsMouse: () => boolean,
  signal: AbortSignal,
): void {
  const touchScroll = new TouchScroll();
  /** The height of one row, in pixels: the screen element is exactly rows cells tall. */
  const cellHeight = (): number => {
    const screen = term.element?.querySelector(".xterm-screen");
    if (!screen || term.rows <= 0) return 0;
    return screen.getBoundingClientRect().height / term.rows;
  };
  const wheelLine = (x: number, y: number, down: boolean): void => {
    term.element?.dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: down ? 1 : -1,
        // Lines, not pixels: one event is one line, whatever this device's cells measure.
        deltaMode: 1,
        clientX: x,
        clientY: y,
        bubbles: true,
        cancelable: true,
      }),
    );
  };
  container.addEventListener(
    "touchstart",
    (event) => {
      if (!ownsMouse() || event.touches.length !== 1) {
        touchScroll.end(); // a second finger (pinch) is not a scroll
        return;
      }
      touchScroll.start(event.touches[0]!.clientY);
    },
    { signal, passive: true },
  );
  container.addEventListener(
    "touchmove",
    (event) => {
      const touch = event.touches[0];
      if (!touchScroll.started || event.touches.length !== 1 || touch === undefined) return;
      const lines = touchScroll.move(touch.clientY, cellHeight());
      if (!touchScroll.engaged) return;
      // The host carries `touch-none` on a touch device, so there is normally nothing
      // left to cancel; this is for the device that reports a fine pointer and is one
      // anyway, where the page would otherwise scroll out from under the gesture.
      if (event.cancelable) event.preventDefault();
      for (let i = Math.abs(lines); i > 0; i--) {
        wheelLine(touch.clientX, touch.clientY, lines > 0);
      }
    },
    { signal, passive: false },
  );
  container.addEventListener("touchend", () => touchScroll.end(), { signal, passive: true });
  container.addEventListener("touchcancel", () => touchScroll.end(), { signal, passive: true });
}
