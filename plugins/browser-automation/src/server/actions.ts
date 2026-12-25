/**
 * What the agent does with a tab, each over the driver: GenericAgent's web_scan and
 * web_execute_js, plus the trusted input, screenshots and raw CDP its SOP reaches for its CDP
 * bridge to do.
 *
 * exec, click and type share execute_js_rich's shape: take a baseline and start the transient
 * monitor, act, wait for the page to go quiet (or wait out a reload, quiet-wait.ts), then report
 * the new tabs the action opened, the transient texts, and the change against the baseline — with
 * a note when nothing visible happened. `noMonitor` skips the measuring for a read that changes
 * nothing. Meanwhile the page's dialogs are answered and reported, since one would block it (see
 * `watchPage`); and a tab runs one of them at a time.
 *
 * Input is a person's: a click finds its target (target.ts), waits for it to be actionable
 * (actionability.ts) and moves the pointer there along a curved, eased path before pressing
 * (pointer.ts); short plain text is typed key by key (keyboard.ts) and read back (fill-check.ts).
 */
import type {
  BuiltinBrowserDialog,
  BuiltinBrowserExecResult,
  BuiltinBrowserScreenshot,
  BuiltinBrowserWaitResult,
} from "@prismshadow/penguin-server/api";
import { HttpError } from "@prismshadow/penguin-server/plugin";
import { Actionability } from "./actionability.js";
import { PageScriptError } from "./driver.js";
import type { BrowserDriver, EvaluateOutcome } from "./driver.js";
import { checkFill, reportedValue } from "./fill-check.js";
import { keyEventsFor, typesByKeys } from "./keyboard.js";
import { sendPaced } from "./paced.js";
import type { PaceClock } from "./paced.js";
import type { TabRegistry } from "./tabs.js";
import { execExpression, parseExecOutcome } from "./page-scripts/exec.js";
import { fieldValueScript, pointScript } from "./page-scripts/actionability.js";
import { DISPATCH_INPUT_EVENTS_SCRIPT } from "./page-scripts/input.js";
import type { Rng } from "./pointer-path.js";
import { TabPointers } from "./pointer.js";
import type { PointerGesture } from "./pointer.js";
import { NAVIGATION_EVENTS, NavigationWatch, waitQuiet } from "./quiet-wait.js";
import { pageTargetError } from "./target.js";
import type { BrowserTarget } from "./target.js";
import { waitFor } from "./wait.js";
import type { WaitCondition } from "./wait.js";
import {
  MONITOR_BEGIN_SCRIPT,
  MONITOR_END_SCRIPT,
  MONITOR_STOP_SCRIPT,
} from "./page-scripts/monitor.js";
import { scanScript } from "./page-scripts/simplify.js";

/**
 * web_scan's content budget for the whole page (`full`) or a subtree (`within`). The text form
 * gets a third of it, as GenericAgent's does.
 */
export const DEFAULT_SCAN_MAX_CHARS = 35_000;
/** The budget of the default scan, the viewport: a viewport's worth rarely comes near it. */
export const DEFAULT_VIEWPORT_SCAN_MAX_CHARS = 12_000;
export const DEFAULT_EXEC_TIMEOUT_MS = 15_000;

export interface ActionTiming {
  /** After an action, how long the page must go without a DOM change before it is measured. */
  quietMs: number;
  /** The longest that wait lasts. */
  quietCapMs: number;
  /** The longest a click or type waits for its target to become actionable. */
  actionTimeoutMs: number;
  /** How long the page must be idle before a target that is not there (yet) fails. */
  idleMs: number;
  /**
   * The pace of the pointer and the keyboard, as a factor of a person's: 1 always in the product;
   * tests that do not measure input pass 0 so the pauses take no time.
   */
  inputPace: number;
  /** How long a reload an action caused is waited out. */
  reloadWaitMs: number;
  /** How long navigate waits for the page to load. */
  loadWaitMs: number;
  /** How long a popup's tab gets to be claimed before a call reports its new tabs without it. */
  popupClaimMs: number;
  /** The monitor scripts and the element lookups. */
  helperTimeoutMs: number;
  scanTimeoutMs: number;
  screenshotTimeoutMs: number;
}

export const DEFAULT_ACTION_TIMING: ActionTiming = {
  quietMs: 250,
  quietCapMs: 3_000,
  actionTimeoutMs: 3_000,
  idleMs: 500,
  inputPace: 1,
  reloadWaitMs: 10_000,
  loadWaitMs: 15_000,
  popupClaimMs: 3_000,
  helperTimeoutMs: 10_000,
  scanTimeoutMs: 30_000,
  screenshotTimeoutMs: 20_000,
};

/** The tallest full-page screenshot taken, in CSS pixels (Chromium's texture limit). */
const MAX_FULL_PAGE_HEIGHT = 16_384;

const NEW_TABS_NOTE = "New tabs opened while this ran; address one by its id to work in it.";
const NO_CHANGE_NOTE =
  "No visible change on the page. If it is still loading something, wait for it (penguin browser wait) before acting again.";
const UNCHANGED_FIELD = "The field did not take the text: it holds what it held before.";

/** The CDP event of a page's dialog opening, and the dialogs it names. */
const DIALOG_EVENT = "Page.javascriptDialogOpening";
const DIALOG_TYPES: readonly BuiltinBrowserDialog["type"][] = [
  "alert",
  "confirm",
  "prompt",
  "beforeunload",
];
/** Turning a tab's Page events on or off: a page that is not blocked answers at once. */
const PAGE_EVENTS_TIMEOUT_MS = 3_000;

/** What an action did before it is measured. */
interface ActOutcome {
  ok: boolean;
  value?: unknown;
  error?: string;
  reloaded?: boolean;
  /** What the action reports besides (click's `clicked`, type's `typed`). */
  report?: Pick<BuiltinBrowserExecResult, "clicked" | "typed">;
}

interface MonitorEnd {
  lost?: boolean;
  transients?: string[];
  changed?: number;
  topChange?: string;
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The tab closed, or its page crashed, under the action: the action ends with that error. */
function tabGone(err: unknown): boolean {
  return err instanceof HttpError && (err.code === "no_such_tab" || err.code === "tab_crashed");
}

/**
 * The user took control of the tab while the action was under way: its next input event was
 * refused (input-gate.ts), and the call fails with `user_in_control` like any later command.
 */
function userTookControl(err: unknown): boolean {
  return err instanceof HttpError && err.code === "user_in_control";
}

/** A target that cannot be acted on (target.ts): the call fails with it, before or instead of input. */
function targetFailure(err: unknown): boolean {
  return err instanceof HttpError && err.status === 422;
}

/** A page script of ours that threw is the caller's `script_error`, with the page's message. */
function scriptError(err: unknown): Error {
  return err instanceof PageScriptError
    ? new HttpError(422, "script_error", err.message)
    : (err as Error);
}

export interface ScanOptions {
  textOnly?: boolean;
  maxChars?: number;
  instruction?: string;
  /** The whole page instead of the viewport. */
  full?: boolean;
  /** Only this element's subtree, whole. */
  within?: BrowserTarget;
}

export interface ScanOutcome {
  content: string;
  truncated: boolean;
  /** The viewport scan's count of the interactive elements it left out above and below. */
  offscreen?: { above: number; below: number };
}

export interface ActionDeps {
  driver: BrowserDriver;
  tabs: TabRegistry;
  timing?: Partial<ActionTiming>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** The randomness of the pointer and the keyboard; Math.random by default. */
  rng?: Rng;
  /** Told each pointer gesture just before its input is sent (the agent's cursor). */
  onPointer?: (tabId: number, gesture: PointerGesture) => void;
}

export class BrowserActions {
  private readonly driver: BrowserDriver;
  private readonly tabs: TabRegistry;
  private readonly timing: ActionTiming;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  /** Per tab, the exec, click or type under way; the next one starts when it has ended. */
  private readonly lanes = new Map<number, Promise<void>>();
  private readonly rng: Rng;
  /** The pointer and keyboard's clock: the action's, its pauses scaled by `inputPace`. */
  private readonly inputClock: PaceClock;
  private readonly pointers: TabPointers;
  private readonly actionability: Actionability;
  /**
   * The highest element ref any scan has given: the next scan's refs continue above it, so a ref
   * from a page that has since been replaced (its registry gone with its world) never names an
   * element of the new one — in this tab or another (refs.ts).
   */
  private refFloor = 0;

  constructor(deps: ActionDeps) {
    this.driver = deps.driver;
    this.tabs = deps.tabs;
    this.timing = { ...DEFAULT_ACTION_TIMING, ...deps.timing };
    this.sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.now = deps.now ?? Date.now;
    this.rng = deps.rng ?? Math.random;
    const pace = this.timing.inputPace;
    this.inputClock = {
      now: () => new Date(this.now()),
      sleep: (ms) => (pace > 0 && ms > 0 ? this.sleep(ms * pace) : Promise.resolve()),
    };
    this.pointers = new TabPointers({
      driver: this.driver,
      clock: this.inputClock,
      rng: this.rng,
      ...(deps.onPointer !== undefined ? { onGesture: deps.onPointer } : {}),
    });
    this.actionability = new Actionability({
      driver: this.driver,
      pointers: this.pointers,
      rng: this.rng,
      now: this.now,
      timing: {
        actionTimeoutMs: this.timing.actionTimeoutMs,
        idleMs: this.timing.idleMs,
        helperTimeoutMs: this.timing.helperTimeoutMs,
      },
    });
  }

  /**
   * web_scan: the simplified page (HTML, or text with `textOnly`), its interactive and landmark
   * elements marked with refs. The viewport by default, with a count of the interactive elements
   * above and below it (`offscreen`); the whole page with `full`; one element's subtree with
   * `within` (whose target failing is the 422 it names, as for a click).
   */
  async scan(tabId: number, opts: ScanOptions): Promise<ScanOutcome> {
    const textOnly = opts.textOnly === true;
    const viewport = opts.within === undefined && opts.full !== true;
    // GenericAgent's web_scan gives the text form a third of the budget, whichever it is.
    const budget =
      opts.maxChars ?? (viewport ? DEFAULT_VIEWPORT_SCAN_MAX_CHARS : DEFAULT_SCAN_MAX_CHARS);
    const maxChars = textOnly ? Math.floor(budget / 3) : budget;
    const script = scanScript({
      textOnly,
      maxChars,
      ...(opts.instruction !== undefined ? { instruction: opts.instruction } : {}),
      ...(opts.full === true ? { full: true } : {}),
      ...(opts.within !== undefined ? { within: opts.within } : {}),
      refFloor: this.refFloor,
    });
    // A page caught between documents is scanned again once it has loaded.
    for (let attempt = 0; ; attempt++) {
      let outcome: EvaluateOutcome;
      try {
        outcome = await this.driver.evaluateLibrary(tabId, script, {
          timeoutMs: this.timing.scanTimeoutMs,
        });
      } catch (err) {
        throw scriptError(err);
      }
      if ("value" in outcome) {
        const value = (outcome.value ?? {}) as Record<string, unknown>;
        if (value.error !== undefined) throw pageTargetError(value);
        if (typeof value.lastRef === "number" && value.lastRef > this.refFloor) {
          this.refFloor = value.lastRef;
        }
        const offscreen = value.offscreen as { above?: unknown; below?: unknown } | undefined;
        return {
          content: typeof value.content === "string" ? value.content : "",
          truncated: value.truncated === true,
          ...(offscreen !== undefined
            ? {
                offscreen: {
                  above: typeof offscreen.above === "number" ? offscreen.above : 0,
                  below: typeof offscreen.below === "number" ? offscreen.below : 0,
                },
              }
            : {}),
        };
      }
      if (attempt > 0) {
        throw new HttpError(
          422,
          "script_error",
          "The page kept navigating; scan it again once it settles.",
        );
      }
      await this.driver.waitForLoad(tabId, this.timing.reloadWaitMs);
    }
  }

  /**
   * web_execute_js. With `acceptDialogs`, every dialog the page opens meanwhile is accepted;
   * without, only alerts are (see `watchPage`). The same goes for click and type.
   */
  exec(
    tabId: number,
    script: string,
    opts: { noMonitor?: boolean; timeoutMs?: number; acceptDialogs?: boolean } = {},
  ): Promise<BuiltinBrowserExecResult> {
    return this.serial(tabId, () => this.execNow(tabId, script, opts));
  }

  /** A trusted click (see `clickNow`). */
  click(
    tabId: number,
    target: BrowserTarget,
    opts: { acceptDialogs?: boolean } = {},
  ): Promise<BuiltinBrowserExecResult> {
    return this.serial(tabId, () => this.clickNow(tabId, target, opts.acceptDialogs === true));
  }

  /** Typing (see `typeNow`). */
  type(
    tabId: number,
    opts: { text: string; target?: BrowserTarget; submit?: boolean; acceptDialogs?: boolean },
  ): Promise<BuiltinBrowserExecResult> {
    return this.serial(tabId, () => this.typeNow(tabId, opts));
  }

  /** `penguin browser wait` (wait.ts): reads only, so it does not queue behind the tab's actions. */
  wait(
    tabId: number,
    condition: WaitCondition,
    timeoutMs?: number,
  ): Promise<BuiltinBrowserWaitResult> {
    return waitFor({ driver: this.driver, now: this.now }, tabId, condition, timeoutMs);
  }

  /**
   * Runs one exec, click or type on a tab once the one before it has ended. Their measuring
   * keeps its state in the tab's isolated world (the transient monitor, the diff's baseline), so two
   * at once on one tab would overwrite each other's; and a type must not lose its focus to a
   * click in between.
   */
  private serial<T>(tabId: number, run: () => Promise<T>): Promise<T> {
    const before = this.lanes.get(tabId) ?? Promise.resolve();
    const result = before.then(run);
    const done = result.then(
      () => undefined,
      () => undefined,
    );
    this.lanes.set(tabId, done);
    void done.then(() => {
      if (this.lanes.get(tabId) === done) this.lanes.delete(tabId);
    });
    return result;
  }

  private async execNow(
    tabId: number,
    script: string,
    opts: { noMonitor?: boolean; timeoutMs?: number; acceptDialogs?: boolean },
  ): Promise<BuiltinBrowserExecResult> {
    const timeoutMs = opts.timeoutMs ?? DEFAULT_EXEC_TIMEOUT_MS;
    const observe = {
      noMonitor: opts.noMonitor === true,
      acceptDialogs: opts.acceptDialogs === true,
    };
    return this.observed(tabId, observe, async () => {
      let outcome: EvaluateOutcome;
      try {
        outcome = await this.driver.evaluateMain(tabId, `return ${execExpression(script)};`, {
          timeoutMs,
        });
      } catch (err) {
        if (err instanceof HttpError && err.code === "timeout") {
          return {
            ok: false,
            error: `No result within ${Math.round(timeoutMs / 1000)}s; the script may still be running.`,
          };
        }
        if (err instanceof PageScriptError) return { ok: false, error: err.message };
        throw err;
      }
      if ("reloaded" in outcome) return { ok: true, reloaded: true };
      const result = parseExecOutcome(outcome.value);
      if (!result.ok) {
        return { ok: false, error: `${result.error.name}: ${result.error.message}` };
      }
      return { ok: true, ...(result.data !== undefined ? { value: result.data } : {}) };
    });
  }

  /**
   * A trusted click. On an element: once it is actionable (actionability.ts), the pointer moves
   * to a point inside it along a curved, eased path, the hit test is repeated, and the button is
   * pressed and released; what the press reached is reported. At a viewport point: the same
   * motion and press, reporting what is there.
   */
  private async clickNow(
    tabId: number,
    target: BrowserTarget,
    acceptDialogs: boolean,
  ): Promise<BuiltinBrowserExecResult> {
    let act: () => Promise<NonNullable<ActOutcome["report"]>["clicked"]>;
    if ("x" in target) {
      const at = (await this.helper(tabId, pointScript(target))) as {
        tag?: string;
        text?: string;
        viewport?: { width: number; height: number };
      };
      const point = { x: Math.round(target.x), y: Math.round(target.y) };
      act = async () => {
        await this.pointers.moveTo(tabId, point, 40, at.viewport ?? { width: 0, height: 0 });
        await this.pointers.click(tabId);
        return {
          ...point,
          ...(at.tag !== undefined ? { tag: at.tag } : {}),
          ...(at.text !== undefined ? { text: at.text } : {}),
        };
      };
    } else {
      const located = await this.actionability.locate(tabId, target);
      act = () => this.actionability.click(tabId, target, located);
    }
    return this.observed(tabId, { noMonitor: false, acceptDialogs }, async () => {
      try {
        const clicked = await act();
        return { ok: true, ...(clicked !== undefined ? { report: { clicked } } : {}) };
      } catch (err) {
        if (tabGone(err) || targetFailure(err) || userTookControl(err)) throw err;
        return { ok: false, error: messageOf(err) };
      }
    });
  }

  /**
   * Typing: into the field the target names (once it is visible and enabled, focused, its
   * content selected so the text replaces it) or wherever focus already is. Short plain text is
   * typed key by key (keyboard.ts); other text goes in with CDP insertText, followed by input and
   * change events for controlled components. The field is then read back (fill-check.ts): a field
   * that did not take the text fails the call, one the page reformatted is reported. Enter
   * (keyDown / keyUp) with `submit`.
   */
  private async typeNow(
    tabId: number,
    opts: { text: string; target?: BrowserTarget; submit?: boolean; acceptDialogs?: boolean },
  ): Promise<BuiltinBrowserExecResult> {
    const target = opts.target;
    let field: { before: string; secret: boolean } | undefined;
    if (target !== undefined) field = await this.actionability.focus(tabId, target);
    else if (opts.text !== "") field = await this.readField(tabId, undefined);
    const observe = { noMonitor: false, acceptDialogs: opts.acceptDialogs === true };
    return this.observed(tabId, observe, async () => {
      let report: ActOutcome["report"];
      try {
        if (opts.text !== "" && typesByKeys(opts.text)) {
          await sendPaced(
            keyEventsFor(opts.text, this.rng),
            (event) => this.driver.cdp(tabId, "Input.dispatchKeyEvent", event.params),
            this.inputClock,
          );
        } else {
          if (opts.text !== "") {
            await this.driver.cdp(tabId, "Input.insertText", { text: opts.text });
          }
          await this.driver.evaluateLibrary(tabId, DISPATCH_INPUT_EVENTS_SCRIPT, {
            timeoutMs: this.timing.helperTimeoutMs,
          });
        }
        if (opts.text !== "" && field !== undefined) {
          const after = await this.readField(tabId, target);
          if (after !== undefined) {
            const match = checkFill({
              text: opts.text,
              before: field.before,
              after: after.before,
              replaced: target !== undefined,
            });
            const typed = {
              match,
              ...(after.secret || field.secret ? {} : { value: reportedValue(after.before) }),
            };
            if (match === "unchanged")
              return { ok: false, error: UNCHANGED_FIELD, report: { typed } };
            report = { typed };
          }
        }
        if (opts.submit === true) {
          const enter = {
            key: "Enter",
            code: "Enter",
            windowsVirtualKeyCode: 13,
            nativeVirtualKeyCode: 13,
          };
          await this.driver.cdp(tabId, "Input.dispatchKeyEvent", {
            type: "keyDown",
            ...enter,
            text: "\r",
            unmodifiedText: "\r",
          });
          // The keyDown is the submit; a page that navigates on it may not take the keyUp.
          await this.driver
            .cdp(tabId, "Input.dispatchKeyEvent", { type: "keyUp", ...enter })
            .catch(() => undefined);
        }
      } catch (err) {
        if (tabGone(err) || userTookControl(err)) throw err;
        return { ok: false, error: messageOf(err), ...(report !== undefined ? { report } : {}) };
      }
      return { ok: true, ...(report !== undefined ? { report } : {}) };
    });
  }

  /**
   * What a field holds (the target's, else the focused element's), as `before` and whether it is
   * a password field; undefined when there is no field to read or the page will not answer.
   */
  private async readField(
    tabId: number,
    target: BrowserTarget | undefined,
  ): Promise<{ before: string; secret: boolean } | undefined> {
    try {
      const outcome = await this.driver.evaluateLibrary(tabId, fieldValueScript(target), {
        timeoutMs: this.timing.helperTimeoutMs,
      });
      if (!("value" in outcome)) return undefined;
      const value = (outcome.value ?? {}) as { value?: unknown; secret?: unknown };
      if (typeof value.value !== "string") return undefined;
      return { before: value.value, secret: value.secret === true };
    } catch (err) {
      if (tabGone(err)) throw err;
      return undefined;
    }
  }

  /** A PNG of the viewport, or of the whole page (up to Chromium's texture height). */
  async screenshot(
    tabId: number,
    opts: { fullPage?: boolean } = {},
  ): Promise<BuiltinBrowserScreenshot> {
    const params: Record<string, unknown> = { format: "png" };
    if (opts.fullPage === true) {
      const metrics = (await this.driver.cdp(tabId, "Page.getLayoutMetrics")) as {
        cssContentSize?: { width: number; height: number };
        contentSize?: { width: number; height: number };
      };
      const size = metrics.cssContentSize ?? metrics.contentSize;
      if (size !== undefined) {
        params.captureBeyondViewport = true;
        params.clip = {
          x: 0,
          y: 0,
          width: Math.max(1, Math.ceil(size.width)),
          height: Math.max(1, Math.min(MAX_FULL_PAGE_HEIGHT, Math.ceil(size.height))),
          scale: 1,
        };
      }
    }
    const shot = (await this.driver.cdp(
      tabId,
      "Page.captureScreenshot",
      params,
      this.timing.screenshotTimeoutMs,
    )) as { data?: unknown };
    if (typeof shot.data !== "string") {
      throw new HttpError(502, "cdp_error", "The page returned no screenshot.");
    }
    return { mime: "image/png", data: shot.data };
  }

  /**
   * Raw CDP, GenericAgent's bridge: trusted input, file inputs, cross-origin frames, … Mouse input
   * sent this way moves the agent's pointer too, and the window draws it (pointer.ts `noteRaw`).
   */
  cdp(tabId: number, method: string, params?: Record<string, unknown>): Promise<unknown> {
    this.pointers.noteRaw(tabId, method, params);
    return this.driver.cdp(tabId, method, params);
  }

  /**
   * Loads a URL in the tab and waits (up to the load budget) for it; a slow page is not an
   * error, the tab is simply still loading. A page that cannot be reached is.
   */
  async navigate(tabId: number, url: string): Promise<void> {
    this.pointers.forget(tabId);
    const deadline = this.now() + this.timing.loadWaitMs;
    let answer: { errorText?: unknown };
    try {
      answer = (await this.driver.cdp(tabId, "Page.navigate", { url }, this.timing.loadWaitMs)) as {
        errorText?: unknown;
      };
    } catch (err) {
      if (err instanceof HttpError && err.code === "timeout") return;
      throw err;
    }
    // A download aborts the navigation and leaves the page where it was; that is not a failure.
    if (
      typeof answer.errorText === "string" &&
      answer.errorText !== "" &&
      answer.errorText !== "net::ERR_ABORTED"
    ) {
      throw new HttpError(
        502,
        "navigation_failed",
        `${url} could not be opened: ${answer.errorText}.`,
      );
    }
    await this.driver.waitForLoad(tabId, Math.max(0, deadline - this.now()));
  }

  /** Runs one of our lookup scripts; its throw is the caller's script_error. */
  private async helper(tabId: number, script: string): Promise<unknown> {
    let outcome: EvaluateOutcome;
    try {
      outcome = await this.driver.evaluateLibrary(tabId, script, {
        timeoutMs: this.timing.helperTimeoutMs,
      });
    } catch (err) {
      throw scriptError(err);
    }
    if ("reloaded" in outcome) {
      throw new HttpError(
        422,
        "script_error",
        "The page navigated while the element was being found; try again.",
      );
    }
    return outcome.value;
  }

  /** execute_js_rich: measure around `act` (see the module doc), answering the page's dialogs. */
  private async observed(
    tabId: number,
    opts: { noMonitor: boolean; acceptDialogs: boolean },
    act: () => Promise<ActOutcome>,
  ): Promise<BuiltinBrowserExecResult> {
    const dialogs: BuiltinBrowserDialog[] = [];
    const watch = await this.watchPage(tabId, opts.acceptDialogs, dialogs);
    try {
      const result = await this.measured(tabId, opts.noMonitor, watch.navigation, act);
      if (dialogs.length > 0) result.dialogs = dialogs;
      return result;
    } finally {
      await watch.stop();
    }
  }

  /**
   * Answers the page's dialogs while an action runs, and watches its navigations. An alert,
   * confirm, prompt or leave-page dialog blocks the page until someone answers it, and nobody is
   * there to: so the tab's Page events are on for the span of the action (the shell relays the
   * dialog's, and the frames' loading for the quiet wait), an alert is accepted and the others
   * dismissed unless `accept`, and each is recorded. They go off again after, and the user's own
   * dialogs show as the browser's. A tab that cannot turn them on (its page is blocked already)
   * goes unwatched. Returns the navigation watch (null when unwatched) and what turns them off.
   */
  private async watchPage(
    tabId: number,
    accept: boolean,
    into: BuiltinBrowserDialog[],
  ): Promise<{ navigation: NavigationWatch | null; stop: () => Promise<void> }> {
    const navigation = new NavigationWatch(this.driver, tabId);
    const unsubscribe = this.driver.onCdpEvent(tabId, (method, params) => {
      if (method !== DIALOG_EVENT) {
        navigation.onEvent(method, params);
        return;
      }
      const type = DIALOG_TYPES.find((t) => t === params.type) ?? "alert";
      const accepted = type === "alert" || accept;
      const message = typeof params.message === "string" ? params.message : "";
      into.push({ type, message, accepted });
      const answer: Record<string, unknown> = { accept: accepted };
      if (accepted && type === "prompt" && typeof params.defaultPrompt === "string") {
        answer.promptText = params.defaultPrompt;
      }
      void this.driver.cdp(tabId, "Page.handleJavaScriptDialog", answer).catch(() => undefined);
    });
    const off = () =>
      this.driver.cdp(tabId, "Page.disable", {}, PAGE_EVENTS_TIMEOUT_MS, []).then(
        () => undefined,
        () => undefined,
      );
    try {
      await this.driver.cdp(tabId, "Page.enable", {}, PAGE_EVENTS_TIMEOUT_MS, [
        DIALOG_EVENT,
        ...NAVIGATION_EVENTS,
      ]);
    } catch (err) {
      unsubscribe();
      // A blocked page takes the enable once it is free: the disable queues behind it.
      void off();
      if (tabGone(err)) throw err;
      return { navigation: null, stop: async () => {} };
    }
    return {
      navigation,
      stop: async () => {
        await off();
        unsubscribe();
      },
    };
  }

  /** execute_js_rich's measuring around `act`. */
  private async measured(
    tabId: number,
    noMonitor: boolean,
    navigation: NavigationWatch | null,
    act: () => Promise<ActOutcome>,
  ): Promise<BuiltinBrowserExecResult> {
    const before = new Set(this.tabs.ids());
    const since = this.now();
    // Whether the monitor runs in the page the action starts on. Without it the result goes
    // unmeasured, as GenericAgent's goes without a diff when it has no baseline.
    let monitoring = false;
    if (!noMonitor) {
      try {
        const begin = await this.driver.evaluateLibrary(tabId, MONITOR_BEGIN_SCRIPT, {
          timeoutMs: this.timing.helperTimeoutMs,
        });
        monitoring = "value" in begin;
      } catch {
        // A page too busy to answer may still have started it; it is stopped below.
      }
      if (!monitoring) this.stopMonitor(tabId);
    }
    let outcome: ActOutcome;
    try {
      outcome = await act();
    } catch (err) {
      if (monitoring) this.stopMonitor(tabId);
      throw err;
    }
    let reloaded = outcome.reloaded === true;
    if (reloaded) await this.driver.waitForLoad(tabId, this.timing.reloadWaitMs);
    else {
      const quiet = await waitQuiet(this.driver, tabId, navigation, {
        quietMs: this.timing.quietMs,
        capMs: this.timing.quietCapMs,
        reloadWaitMs: this.timing.reloadWaitMs,
      });
      reloaded = quiet.reloaded;
    }

    const newTabs = await this.newTabs(tabId, before, since);
    const result: BuiltinBrowserExecResult = {
      status: outcome.ok ? "success" : "failed",
      tabId,
      ...(outcome.value !== undefined ? { value: outcome.value } : {}),
      ...(outcome.error !== undefined ? { error: outcome.error } : {}),
      ...outcome.report,
    };
    if (newTabs.length > 0) {
      result.newTabs = newTabs;
      result.suggestion = NEW_TABS_NOTE;
    }
    if (monitoring && !reloaded) {
      let end: EvaluateOutcome | null = null;
      try {
        end = await this.driver.evaluateLibrary(tabId, MONITOR_END_SCRIPT, {
          timeoutMs: this.timing.helperTimeoutMs,
        });
      } catch {
        // Unmeasurable (the page is busy or gone): the result simply carries no measurements.
      }
      const measured = end !== null && "value" in end ? ((end.value ?? {}) as MonitorEnd) : null;
      if ((end !== null && "reloaded" in end) || measured?.lost === true) {
        // The document the monitor started in is gone: the action navigated after all.
        reloaded = true;
        await this.driver.waitForLoad(tabId, this.timing.reloadWaitMs);
      } else if (measured !== null) {
        result.transients = Array.isArray(measured.transients) ? measured.transients : [];
        if (newTabs.length === 0 && typeof measured.changed === "number") {
          result.diff = {
            changed: measured.changed,
            ...(typeof measured.topChange === "string" ? { topChange: measured.topChange } : {}),
          };
          if (measured.changed === 0 && result.transients.length === 0) {
            result.suggestion = NO_CHANGE_NOTE;
          }
        }
      }
    }
    if (reloaded) result.reloaded = true;
    return result;
  }

  /** Stops a monitor that will not be read (best effort: the page may be gone). */
  private stopMonitor(tabId: number): void {
    void this.driver
      .evaluateLibrary(tabId, MONITOR_STOP_SCRIPT, { timeoutMs: this.timing.helperTimeoutMs })
      .catch(() => undefined);
  }

  /**
   * The tabs an action opened: the popups its tab asked for since it started (each given a
   * moment to be claimed, so it has an id), plus any tab that appeared meanwhile.
   */
  private async newTabs(
    tabId: number,
    before: ReadonlySet<number>,
    since: number,
  ): Promise<{ id: number; url: string }[]> {
    const found = new Map<number, string>();
    for (const request of this.tabs.opensFrom(tabId, since)) {
      const id =
        request.claimedTabId ??
        (await this.tabs.waitForClaim(request.requestId, this.timing.popupClaimMs));
      if (id !== null) found.set(id, this.tabs.get(id)?.url || request.url);
    }
    for (const tab of this.tabs.list()) {
      if (tab.sessionId !== this.tabs.get(tabId)?.sessionId) continue;
      if (!before.has(tab.id) && !found.has(tab.id)) found.set(tab.id, tab.url);
    }
    return [...found].map(([id, url]) => ({ id, url }));
  }
}
