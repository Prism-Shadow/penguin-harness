/**
 * `penguin browser wait`: waits in the page until an element is visible, a text is shown, or an
 * element is gone — instead of a polling loop written into exec, or a fixed sleep. The page
 * checks on every DOM change (page-scripts/wait.ts); a navigation meanwhile is waited out and the
 * check goes on in the new page, so a wait spans a form submit. Running out of time is a failed
 * result, not an error: the page is simply not there yet.
 */
import type { BuiltinBrowserWaitResult } from "@prismshadow/penguin-server/api";
import { HttpError } from "@prismshadow/penguin-server/plugin";
import type { BrowserDriver, EvaluateOutcome } from "./driver.js";
import { PageScriptError } from "./driver.js";
import { waitScript } from "./page-scripts/wait.js";
import type { WaitCondition } from "./page-scripts/wait.js";
import { checkTarget, describeTarget, pageTargetError } from "./target.js";

export type { WaitCondition };

export const DEFAULT_WAIT_TIMEOUT_MS = 10_000;
/** One evaluation's share of a long wait: the page is asked again after it, so a navigation costs little. */
const SLICE_MS = 10_000;
const LINK_MARGIN_MS = 2_000;

export interface WaitDeps {
  driver: BrowserDriver;
  now: () => number;
}

/** What the condition is, for the messages. */
function describeCondition(condition: WaitCondition): string {
  if (condition.kind === "text") return `the text ${JSON.stringify(condition.text)}`;
  return describeTarget(condition.target);
}

export async function waitFor(
  deps: WaitDeps,
  tabId: number,
  condition: WaitCondition,
  timeoutMs: number = DEFAULT_WAIT_TIMEOUT_MS,
): Promise<BuiltinBrowserWaitResult> {
  if (condition.kind !== "text") checkTarget(condition.target);
  const start = deps.now();
  const deadline = start + timeoutMs;
  let reloaded = false;
  for (;;) {
    const left = Math.max(0, deadline - deps.now());
    let outcome: EvaluateOutcome;
    try {
      outcome = await deps.driver.evaluateLibrary(
        tabId,
        waitScript(condition, Math.min(left, SLICE_MS)),
        {
          timeoutMs: Math.min(left, SLICE_MS) + LINK_MARGIN_MS,
        },
      );
    } catch (err) {
      if (err instanceof PageScriptError) throw new HttpError(422, "script_error", err.message);
      if (!(err instanceof HttpError && err.code === "timeout")) throw err;
      outcome = { value: { met: false } };
    }
    if ("reloaded" in outcome) {
      reloaded = true;
      await deps.driver.waitForLoad(tabId, Math.max(0, deadline - deps.now()));
    } else {
      const value = (outcome.value ?? {}) as Record<string, unknown>;
      if (value.error !== undefined) throw pageTargetError(value);
      if (value.met === true) {
        return {
          status: "success",
          tabId,
          waitedMs: deps.now() - start,
          ...(typeof value.tag === "string"
            ? {
                matched: { tag: value.tag, text: typeof value.text === "string" ? value.text : "" },
              }
            : {}),
          ...(reloaded ? { reloaded } : {}),
        };
      }
    }
    if (deps.now() >= deadline) {
      const seconds = Math.round(timeoutMs / 100) / 10;
      const what = describeCondition(condition);
      return {
        status: "failed",
        tabId,
        waitedMs: deps.now() - start,
        error:
          condition.kind === "gone"
            ? `${what} was still there after ${seconds}s.`
            : `${what} did not appear within ${seconds}s.`,
        ...(reloaded ? { reloaded } : {}),
      };
    }
  }
}
