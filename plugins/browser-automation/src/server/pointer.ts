/**
 * The agent's pointer in each tab: where it last was, and the trusted CDP mouse input that moves
 * it along the paths pointer-path.ts plans, presses and scrolls. A tab whose pointer has not moved
 * yet (or whose page navigated since) starts at the middle of its viewport. Every gesture is told
 * to `onGesture` before it is sent, with its points and their times, so a window can draw the
 * agent's cursor along it.
 */
import type {
  BuiltinBrowserPointer,
  BuiltinBrowserPointerKind,
} from "@prismshadow/penguin-server/api";
import type { BrowserDriver } from "./driver.js";
import { sendPipelined } from "./paced.js";
import type { PaceClock } from "./paced.js";
import { pointerPath, pressTiming, wheelSteps } from "./pointer-path.js";
import type { Point, Rng } from "./pointer-path.js";

/** One gesture as a window draws it: its points, each `at` ms after the first is sent. */
export type PointerGesture = BuiltinBrowserPointer;

export interface PointerDeps {
  driver: BrowserDriver;
  clock: PaceClock;
  rng: Rng;
  onGesture?: (tabId: number, gesture: PointerGesture) => void;
}

const mouse = (params: Record<string, unknown>) => ({ ...params, pointerType: "mouse" });

export class TabPointers {
  private readonly last = new Map<number, Point>();

  constructor(private readonly deps: PointerDeps) {}

  /** Where the tab's pointer is: the last point it went to, else the middle of `viewport`. */
  position(tabId: number, viewport: { width: number; height: number }): Point {
    return (
      this.last.get(tabId) ?? {
        x: Math.round(viewport.width / 2),
        y: Math.round(viewport.height / 2),
      }
    );
  }

  /** Where the tab's pointer last went, or undefined when it has not moved on this page yet. */
  known(tabId: number): Point | undefined {
    return this.last.get(tabId);
  }

  /** The tab's page changed under the pointer (navigation, closed): it starts in the middle again. */
  forget(tabId: number): void {
    this.last.delete(tabId);
  }

  /** Moves the pointer to `to` along a curved, eased path; `targetWidth` sets its pace. */
  async moveTo(
    tabId: number,
    to: Point,
    targetWidth: number,
    viewport: { width: number; height: number },
  ): Promise<void> {
    const from = this.position(tabId, viewport);
    const end = { x: Math.round(to.x), y: Math.round(to.y) };
    const steps = pointerPath(from, end, targetWidth, this.deps.rng).map((step) => ({
      ...step,
      x: Math.round(step.x),
      y: Math.round(step.y),
    }));
    let at = 0;
    this.tell(tabId, "move", [
      { x: from.x, y: from.y, at: 0 },
      ...steps.map((step) => ({ x: step.x, y: step.y, at: (at += step.delayMs) })),
    ]);
    await sendPipelined(
      steps,
      (step) => {
        this.last.set(tabId, { x: step.x, y: step.y });
        return this.deps.driver.cdp(
          tabId,
          "Input.dispatchMouseEvent",
          mouse({ type: "mouseMoved", x: step.x, y: step.y, button: "none", buttons: 0 }),
        );
      },
      this.deps.clock,
    );
  }

  /**
   * A left click where the pointer is: a short pause after arriving, the press, a hold, the
   * release. `beforePress` runs in the pause — the last check before the button goes down; when
   * it throws, nothing is pressed.
   */
  async click(tabId: number, beforePress?: () => Promise<void>): Promise<void> {
    const at = this.last.get(tabId);
    if (at === undefined) throw new Error("The pointer has not been moved to a target.");
    const { beforePressMs, holdMs } = pressTiming(this.deps.rng);
    const started = this.deps.clock.now().getTime();
    if (beforePress !== undefined) await beforePress();
    const left = beforePressMs - (this.deps.clock.now().getTime() - started);
    if (left > 0) await this.deps.clock.sleep(left);
    this.tell(tabId, "click", [{ x: at.x, y: at.y, at: 0 }]);
    const button = { x: at.x, y: at.y, button: "left", clickCount: 1 };
    await this.deps.driver.cdp(
      tabId,
      "Input.dispatchMouseEvent",
      mouse({ type: "mousePressed", ...button, buttons: 1 }),
    );
    await this.deps.clock.sleep(holdMs);
    await this.deps.driver.cdp(
      tabId,
      "Input.dispatchMouseEvent",
      mouse({ type: "mouseReleased", ...button, buttons: 0 }),
    );
  }

  /** Scrolls with the wheel where the pointer is, by (`deltaX`, `deltaY`) px, in eased steps. */
  async wheel(tabId: number, deltaX: number, deltaY: number): Promise<void> {
    const at = this.last.get(tabId);
    if (at === undefined) throw new Error("The pointer has not been moved over the page.");
    const steps = wheelSteps(deltaX, deltaY, this.deps.rng);
    if (steps.length === 0) return;
    this.tell(tabId, "wheel", [{ x: at.x, y: at.y, at: 0 }]);
    await sendPipelined(
      steps,
      (step) =>
        this.deps.driver.cdp(
          tabId,
          "Input.dispatchMouseEvent",
          mouse({
            type: "mouseWheel",
            x: at.x,
            y: at.y,
            deltaX: step.deltaX,
            deltaY: step.deltaY,
            button: "none",
            buttons: 0,
          }),
        ),
      this.deps.clock,
    );
  }

  /**
   * Mouse input the agent sent itself (`penguin browser cdp Input.dispatchMouseEvent`), told to
   * the window like the pointer's own: the pointer is now at the event's point, and the cursor
   * glides there along a hand's path at a hand's pace (shown only, the input is the agent's), then
   * marks a press or a wheel there. A release, or an event with no point, only moves the pointer.
   */
  noteRaw(tabId: number, method: string, params: Record<string, unknown> | undefined): void {
    if (method !== "Input.dispatchMouseEvent" || params === undefined) return;
    const { type, x, y } = params;
    if (typeof x !== "number" || typeof y !== "number") return;
    const to = { x: Math.round(x), y: Math.round(y) };
    const from = this.last.get(tabId) ?? to;
    this.last.set(tabId, to);
    const kind: BuiltinBrowserPointerKind | null =
      type === "mouseMoved"
        ? "move"
        : type === "mousePressed"
          ? "click"
          : type === "mouseWheel"
            ? "wheel"
            : null;
    if (kind === null) return;
    const points: PointerGesture["points"] = [{ x: from.x, y: from.y, at: 0 }];
    if (from.x !== to.x || from.y !== to.y) {
      let at = 0;
      for (const step of pointerPath(from, to, 40, this.deps.rng)) {
        points.push({ x: Math.round(step.x), y: Math.round(step.y), at: (at += step.delayMs) });
      }
    }
    this.tell(tabId, kind, points);
  }

  private tell(tabId: number, kind: BuiltinBrowserPointerKind, points: PointerGesture["points"]) {
    try {
      this.deps.onGesture?.(tabId, {
        kind,
        points: points.map((p) => ({ x: p.x, y: p.y, at: Math.round(p.at) })),
      });
    } catch {
      // Display only: a listener that fails never stops the input.
    }
  }
}
