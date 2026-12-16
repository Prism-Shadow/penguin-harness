/**
 * Before a click presses anything: the element must be attached, visible, enabled, in view and
 * still, and a hit test at the landing point must reach it. The page does the checking and the
 * waiting (page-scripts/actionability.ts); this side turns its answers into input and errors.
 *
 * - Out of view: the pointer goes over the element's nearest scrolling container and the wheel
 *   scrolls it, in eased steps, as a person would — which also reaches inner scroll containers
 *   and virtualised lists. When no wheel reaches it, or a wheel moved nothing, the browser scrolls
 *   it into view itself.
 * - A failing check is retried while the page keeps changing, and answered once the page has been
 *   idle for half a second, so a missing element on a settled page fails fast. The whole wait is
 *   capped (3 s).
 * - Covered (a cookie banner, a sticky header, an overlay): `target_covered`, naming what is on top;
 *   nothing is clicked. A target that moved after the pointer set off is measured again and the
 *   pointer follows; no press is ever sent twice.
 */
import { HttpError } from "@prismshadow/penguin-server/plugin";
import type { BrowserDriver, EvaluateOutcome } from "./driver.js";
import { PageScriptError } from "./driver.js";
import {
  focusTargetScript,
  hitCheckScript,
  locateScript,
  scrollIntoViewScript,
} from "./page-scripts/actionability.js";
import { landingFractions } from "./pointer-path.js";
import type { Box, Point, Rng } from "./pointer-path.js";
import type { TabPointers } from "./pointer.js";
import { checkTarget, describeTarget, pageTargetError, targetError } from "./target.js";
import type { BrowserTarget } from "./target.js";

/** How long typing waits to reach its field with the pointer before it types without moving. */
const APPROACH_WAIT_MS = 600;

export interface ActionabilityTiming {
  /** The longest an action waits for its target to become actionable. */
  actionTimeoutMs: number;
  /** How long the page must be idle before a failing check is the answer. */
  idleMs: number;
  /** The page scripts' own evaluation timeout, beyond their wait. */
  helperTimeoutMs: number;
}

/** A target ready to be clicked: the landing point, its element's box, and what is there. */
export interface Located {
  point: Point;
  box: Box;
  viewport: { width: number; height: number };
  tag: string;
  text: string;
}

/** How many times a scroll is tried before the browser is asked to scroll the element itself. */
const WHEEL_ROUNDS = 2;
/**
 * The farthest the wheel goes, in viewports: a person wheels a screen or three, not to the far
 * end of a long page, and the browser applies a huge wheel delta only in part, so a farther
 * element is scrolled to by the browser at once rather than after rounds that cannot reach it.
 */
const WHEEL_REACH_VIEWPORTS = 3;
/** How many times the pointer follows a target that moved under it before giving up. */
const FOLLOW_ROUNDS = 2;

export interface ActionabilityDeps {
  driver: BrowserDriver;
  pointers: TabPointers;
  rng: Rng;
  now: () => number;
  timing: ActionabilityTiming;
}

type Answer = Record<string, unknown>;

export class Actionability {
  constructor(private readonly deps: ActionabilityDeps) {}

  /**
   * Waits until `target` can be clicked and answers where, scrolling it into view on the way;
   * throws the 422 that says why it cannot (see the module doc).
   */
  async locate(
    tabId: number,
    target: BrowserTarget,
    waitMs = this.deps.timing.actionTimeoutMs,
  ): Promise<Located> {
    checkTarget(target);
    const { u, v } = landingFractions(this.deps.rng);
    const deadline = this.deps.now() + waitMs;
    let wheelRounds = 0;
    let lastScrollBox: Box | null = null;
    for (;;) {
      const left = Math.max(0, deadline - this.deps.now());
      const from = this.deps.pointers.known(tabId);
      const answer = await this.run(
        tabId,
        locateScript(target, {
          u,
          v,
          timeoutMs: left,
          idleMs: this.deps.timing.idleMs,
          ...(from !== undefined ? { from } : {}),
        }),
        left,
      );
      if (answer.ok === true) return answer as unknown as Located;
      if (answer.error !== undefined) throw this.failure(target, answer);
      if (!("scroll" in answer))
        throw new HttpError(422, "script_error", "The page gave no answer.");
      if (this.deps.now() >= deadline) {
        throw targetError(
          "target_hidden",
          `${describeTarget(target)} could not be scrolled into view within ${this.seconds()}s.`,
        );
      }
      const box = answer.box as Box;
      const plan = answer.scroll as { x: number; y: number; dx: number; dy: number } | null;
      const stuck =
        lastScrollBox !== null &&
        Math.abs(lastScrollBox.x - box.x) < 1 &&
        Math.abs(lastScrollBox.y - box.y) < 1;
      const viewport = answer.viewport as { width: number; height: number };
      const reachable =
        plan !== null &&
        Math.abs(plan.dy) <= WHEEL_REACH_VIEWPORTS * viewport.height &&
        Math.abs(plan.dx) <= WHEEL_REACH_VIEWPORTS * viewport.width;
      if (plan !== null && reachable && wheelRounds < WHEEL_ROUNDS && !stuck) {
        wheelRounds += 1;
        lastScrollBox = box;
        await this.deps.pointers.moveTo(tabId, { x: plan.x, y: plan.y }, 200, viewport);
        await this.deps.pointers.wheel(tabId, plan.dx, plan.dy);
      } else {
        // No wheel reaches it, it is too far to wheel to, or wheeling moved nothing: the browser
        // scrolls it itself.
        lastScrollBox = null;
        wheelRounds = WHEEL_ROUNDS;
        const scrolled = await this.run(tabId, scrollIntoViewScript(target), 0);
        if (scrolled.error !== undefined) throw this.failure(target, scrolled);
      }
    }
  }

  /**
   * The last check before the press, with the pointer at `point`: the element the press reaches,
   * or `{ moved: true }` when the target is no longer under the point. Throws `target_covered`
   * when something else is on top of it now.
   */
  async recheck(
    tabId: number,
    target: BrowserTarget,
    point: Point,
  ): Promise<{ tag: string; text: string } | { moved: true }> {
    const answer = await this.run(tabId, hitCheckScript(target, point), 0);
    if (answer.moved === true) return { moved: true };
    if (answer.error !== undefined) throw this.failure(target, answer);
    return {
      tag: typeof answer.tag === "string" ? answer.tag : "",
      text: typeof answer.text === "string" ? answer.text : "",
    };
  }

  /**
   * Moves the pointer onto the target and clicks it, re-measuring when the target moved under
   * the pointer; answers what the press reached and where.
   */
  async click(
    tabId: number,
    target: BrowserTarget,
    located: Located,
  ): Promise<{ x: number; y: number; tag: string; text: string }> {
    let current = located;
    for (let round = 0; ; round++) {
      await this.deps.pointers.moveTo(tabId, current.point, current.box.width, current.viewport);
      const last: { reached?: { tag: string; text: string }; moved?: boolean } = {};
      try {
        await this.deps.pointers.click(tabId, async () => {
          const check = await this.recheck(tabId, target, current.point);
          if ("moved" in check) {
            last.moved = true;
            throw new TargetMoved();
          }
          last.reached = check;
        });
      } catch (err) {
        if (!(err instanceof TargetMoved)) throw err;
      }
      if (last.moved !== true && last.reached !== undefined) {
        return { x: current.point.x, y: current.point.y, ...last.reached };
      }
      if (round + 1 >= FOLLOW_ROUNDS) {
        throw targetError(
          "target_unstable",
          `${describeTarget(target)} kept moving; nothing was clicked. Wait for the page to settle (penguin browser wait), then click again.`,
        );
      }
      current = await this.locate(tabId, target);
    }
  }

  /**
   * Before typing: waits, as for a click, for the target to be attached, visible and enabled,
   * then focuses it and selects what it holds so the text replaces it, and moves the pointer onto
   * it. Answers what the field held and whether it is a password field.
   */
  async focus(tabId: number, target: BrowserTarget): Promise<{ before: string; secret: boolean }> {
    checkTarget(target);
    const wait = this.deps.timing.actionTimeoutMs;
    const answer = await this.run(
      tabId,
      focusTargetScript(target, { timeoutMs: wait, idleMs: this.deps.timing.idleMs }),
      wait,
    );
    if (answer.ok !== true) {
      if (answer.error !== undefined) throw this.failure(target, answer);
      throw new HttpError(422, "script_error", "The page gave no answer.");
    }
    await this.approach(tabId, target);
    return {
      before: typeof answer.before === "string" ? answer.before : "",
      secret: answer.secret === true,
    };
  }

  /**
   * Moves the pointer onto a field it just focused, as a hand goes to a field before typing, so
   * the window's cursor shows where the text goes. A field the pointer cannot reach within a short
   * wait (covered by a styled label, scrolled away again) is typed into all the same: only a
   * refusal of the input itself (the user took control) or a lost tab stops the typing.
   */
  private async approach(tabId: number, target: BrowserTarget): Promise<void> {
    let at: Located;
    try {
      at = await this.locate(tabId, target, APPROACH_WAIT_MS);
    } catch (err) {
      if (err instanceof HttpError && err.status === 422) return;
      throw err;
    }
    await this.deps.pointers.moveTo(tabId, at.point, at.box.width, at.viewport);
  }

  private seconds(): number {
    return Math.round(this.deps.timing.actionTimeoutMs / 100) / 10;
  }

  /** A page script's answer; a navigation under it is a script_error asking to try again. */
  private async run(tabId: number, script: string, waitMs: number): Promise<Answer> {
    let outcome: EvaluateOutcome;
    try {
      outcome = await this.deps.driver.evaluateLibrary(tabId, script, {
        timeoutMs: waitMs + this.deps.timing.helperTimeoutMs,
      });
    } catch (err) {
      if (err instanceof PageScriptError) throw new HttpError(422, "script_error", err.message);
      throw err;
    }
    if ("reloaded" in outcome) {
      throw new HttpError(
        422,
        "script_error",
        "The page navigated while the element was being found; try again.",
      );
    }
    const value = outcome.value;
    return value !== null && typeof value === "object" ? (value as Answer) : {};
  }

  /** The error a page's `{ error, … }` answer stands for, worded for the agent. */
  private failure(target: BrowserTarget, answer: Answer): HttpError {
    const what = describeTarget(target);
    const element = typeof answer.element === "string" ? answer.element : what;
    switch (answer.error) {
      case "target_missing":
        return targetError(
          "target_missing",
          `${typeof answer.message === "string" ? answer.message : `Nothing matches ${what}.`} Check it against a fresh scan, or wait for it (penguin browser wait '${what}').`,
        );
      case "target_hidden":
        return targetError(
          "target_hidden",
          `${what} matches ${element}, which is not visible (hidden, or of no size). Open what contains it first, or pick a visible element.`,
        );
      case "target_disabled":
        return targetError("target_disabled", `${what} matches ${element}, which is disabled.`);
      case "target_unstable":
        return targetError(
          "target_unstable",
          `${what} (${element}) kept moving for ${this.seconds()}s; nothing was clicked.`,
        );
      case "target_covered": {
        const point = answer.point as Point | undefined;
        const at = point !== undefined ? ` at ${point.x},${point.y}` : "";
        const covering = typeof answer.covering === "string" ? answer.covering : "another element";
        return targetError(
          "target_covered",
          `${what} is covered by ${covering}${at}; nothing was clicked. Close or scroll past what covers it, then click again.`,
        );
      }
      case "target_not_editable":
        return targetError(
          "target_not_editable",
          `${what} matches ${element}, which cannot take typing (it does not take focus).`,
        );
      default:
        return pageTargetError(answer);
    }
  }
}

/** The target was not under the pointer at the last check: the press is called off. */
class TargetMoved extends Error {}
