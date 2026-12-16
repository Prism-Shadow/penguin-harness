/**
 * What an action names on the page, and the one place it is resolved. A target is a CSS selector
 * (with the index of the match, from 0), an element ref from the scan (`@12`), or a viewport
 * point. `resolveTarget` is the server's entry: it rejects what cannot be resolved here, runs the
 * page's resolution (page-scripts/target.ts) and maps its failures to the errors the routes speak.
 * The actions' finer checks (actionability.ts, the wait command) run the same page library, so a
 * target means the same element in every command.
 */
import { HttpError } from "@prismshadow/penguin-server/plugin";
import type { BrowserDriver, EvaluateOutcome } from "./driver.js";
import { PageScriptError } from "./driver.js";
import { targetLibrary, targetLiteral } from "./page-scripts/target.js";
import type { PageTarget } from "./page-scripts/target.js";

/** A selector and its match index, a scan's element ref (without the `@`), or a viewport point. */
export type BrowserTarget = PageTarget;

/** The codes a target that cannot be acted on fails with (HTTP 422). */
export type TargetErrorCode =
  | "target_missing"
  | "target_hidden"
  | "target_disabled"
  | "target_covered"
  | "target_unstable"
  | "target_not_editable"
  | "invalid_selector"
  | "ref_unsupported"
  | "ref_stale";

const TARGET_CODES: ReadonlySet<string> = new Set<TargetErrorCode>([
  "target_missing",
  "target_hidden",
  "target_disabled",
  "target_covered",
  "target_unstable",
  "target_not_editable",
  "invalid_selector",
  "ref_unsupported",
  "ref_stale",
]);

/** An action's target could not be acted on: `code` says why, the message what to do. */
export function targetError(code: TargetErrorCode, message: string): HttpError {
  return new HttpError(422, code, message);
}

/** A page script's `{ error, message }` as the route's error; an unknown code is a script_error. */
export function pageTargetError(answer: { error?: unknown; message?: unknown }): HttpError {
  const message = typeof answer.message === "string" ? answer.message : "The target failed.";
  const code = typeof answer.error === "string" ? answer.error : "";
  return TARGET_CODES.has(code)
    ? targetError(code as TargetErrorCode, message)
    : new HttpError(422, "script_error", message);
}

/** `@12` → ref `12`; anything else is a selector. */
const REF = /^@(\d{1,9})$/;

/**
 * The target a request names: `ref`, or `selector` (+ `index`; a selector written `@12` is that
 * ref), or `x` and `y`. Undefined when it names none.
 */
export function targetFrom(input: {
  selector?: string | undefined;
  index?: number | undefined;
  ref?: string | undefined;
  x?: number | undefined;
  y?: number | undefined;
}): BrowserTarget | undefined {
  const ref = input.ref?.trim().replace(/^@/, "");
  if (ref !== undefined && ref !== "") return { ref };
  const selector = input.selector?.trim();
  if (selector !== undefined && selector !== "") {
    const asRef = REF.exec(selector);
    if (asRef !== null) return { ref: asRef[1]! };
    return { selector, ...(input.index !== undefined ? { index: input.index } : {}) };
  }
  if (input.x !== undefined && input.y !== undefined) return { x: input.x, y: input.y };
  return undefined;
}

/** How messages name a target: `#go`, `#go (match 2)`, `@12`, `the point 10,20`. */
export function describeTarget(target: BrowserTarget): string {
  if ("ref" in target) return `@${target.ref}`;
  if ("selector" in target) {
    return target.index !== undefined && target.index > 0
      ? `${target.selector} (match ${target.index})`
      : target.selector;
  }
  return `the point ${Math.round(target.x)},${Math.round(target.y)}`;
}

/**
 * Refuses a target this server cannot resolve before anything reaches the page: element refs
 * arrive with the scan's ref registry.
 */
export function checkTarget(target: BrowserTarget): void {
  if ("ref" in target) {
    throw targetError(
      "ref_unsupported",
      `Element refs (@${target.ref}) are not available in this version; use a CSS selector or --at x,y.`,
    );
  }
}

/** The element a target names, as the page reports it. */
export interface ResolvedTarget {
  tag: string;
  /** What a person reads on it, at most 80 characters. */
  text: string;
  /** Its border box in top-level viewport CSS pixels. */
  box: { x: number; y: number; width: number; height: number };
  connected: boolean;
}

/** The page script `resolveTarget` runs: the element's description, or the resolution's error. */
export function resolveTargetScript(target: BrowserTarget): string {
  return `${targetLibrary()}
const found = __penguinResolveTarget(${targetLiteral(target)});
if (found.error) return found;
const el = found.el;
const rect = el.getBoundingClientRect();
const offset = __penguinFrameOffset(found.doc);
return { tag: el.tagName.toLowerCase(), text: __penguinLabelOf(el), connected: el.isConnected,
  box: { x: rect.left + offset.x, y: rect.top + offset.y, width: rect.width, height: rect.height } };`;
}

/**
 * Resolves a target once, now: the element it names, or the 422 error saying why there is none
 * (`target_missing`, `invalid_selector`, `ref_unsupported`, `ref_stale`). A page that navigated
 * meanwhile is a `script_error` asking to try again.
 */
export async function resolveTarget(
  driver: BrowserDriver,
  tabId: number,
  target: BrowserTarget,
  opts: { timeoutMs?: number } = {},
): Promise<ResolvedTarget> {
  checkTarget(target);
  let outcome: EvaluateOutcome;
  try {
    outcome = await driver.evaluateLibrary(tabId, resolveTargetScript(target), {
      ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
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
  const value = (outcome.value ?? {}) as Record<string, unknown>;
  if (value.error !== undefined) throw pageTargetError(value);
  return value as unknown as ResolvedTarget;
}
