/**
 * The agent browser's driver: GenericAgent's TMWebDriver, over raw per-tab CDP. Every call is a
 * CDP command the link relays — the shell to one guest's `webContents.debugger`, the extension
 * to one tab's `chrome.debugger` — and what this adds is the JavaScript evaluation contract the
 * actions are written against, and the mapping from the ways a page can fail to the errors the
 * routes speak. It never assumes the debugger stays attached: the extension detaches after a
 * minute of quiet and re-attaches on the next command, which re-sends the `events` it relays.
 *
 * - A script is wrapped as `(async () => { <code> })()` and evaluated with the promise awaited
 *   and the value returned by value. It returns what it `return`s.
 * - Two worlds. Our own page scripts (the scan, the change monitor, the input helpers) run in an
 *   isolated world of the tab's main frame (`evaluateLibrary`): they share the page's DOM but
 *   not its JavaScript globals, so nothing they define or keep between calls is visible to the
 *   page, and they run without a user gesture. The agent's own script runs in the page's main
 *   world (`evaluateMain`), where it sees the page's state, as a user gesture (so it may open a
 *   popup or write the clipboard). No `Runtime` / `Console` domain is ever enabled for either:
 *   a page can tell an enabled one from how its console messages get serialized.
 * - A page that navigated or reloaded under the script ("Execution context was destroyed", …)
 *   is not an error: the call reports `{ reloaded: true }`, as TMWebDriver's `closed` does.
 * - A script that throws is a PageScriptError carrying the page's own message.
 */
import { randomBytes } from "node:crypto";
import type {
  BrowserBackend,
  BuiltinBrowserUnavailableReason,
} from "@prismshadow/penguin-server/api";
import { HttpError } from "@prismshadow/penguin-server/plugin";
import {
  isUnavailableReason,
  BrowserLinkError,
  BrowserUnavailableError,
  browserLabel,
  tabReleasedError,
} from "./link.js";
import type { BrowserLink } from "./link.js";
import { userInControlError } from "./lease.js";

/** How long a raw CDP command may take when its caller names no timeout. */
export const CDP_TIMEOUT_MS = 30_000;
/** Beyond the in-page evaluation timeout, how long the link waits for the answer to travel back. */
const EVALUATE_LINK_MARGIN_MS = 2_000;
const LOAD_POLL_MS = 250;
/** After `readyState` reaches complete: a beat for the scripts a page starts on load. */
const LOAD_SETTLE_MS = 300;

/** The texts CDP answers with when the page's context went away under a call. */
const CONTEXT_LOST =
  /Execution context was destroyed|Inspected target navigated or closed|Cannot find context/i;
/** CDP's answer to an evaluation in a context that no longer exists (its document is gone). */
const NO_SUCH_CONTEXT = /Cannot find context/i;
/** The name the isolated world goes by in DevTools; pages never see it. */
const LIBRARY_WORLD_NAME = "penguin";

/** A script the page threw from; the message is the page's own. */
export class PageScriptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PageScriptError";
  }
}

export type EvaluateOutcome = { value: unknown } | { reloaded: true };

interface RemoteObject {
  type?: string;
  value?: unknown;
  unserializableValue?: string;
  description?: string;
}

interface ExceptionDetails {
  text?: string;
  exception?: RemoteObject;
}

/** The page's message for a thrown exception: the first line of its description (`Error: …`), else what CDP says. */
export function exceptionMessage(details: ExceptionDetails): string {
  const description = details.exception?.description;
  if (typeof description === "string" && description !== "") return description.split("\n")[0]!;
  const value = details.exception?.value;
  if (value !== undefined)
    return `Uncaught ${typeof value === "string" ? value : JSON.stringify(value)}`;
  return details.text ?? "The page script failed.";
}

/**
 * 409 `tab_crashed`: the tab's page has no renderer (it crashed, or the system took its memory
 * back) until someone reloads it, so nothing can run in it. `reason` is Electron's word for it.
 */
export function tabCrashedError(tabId: number, reason?: string): HttpError {
  return new HttpError(
    409,
    "tab_crashed",
    `Tab ${tabId}'s page crashed${reason !== undefined && reason !== "crashed" ? ` (${reason})` : ""}. ` +
      `Reload it in the Browser panel, or close it (penguin browser close ${tabId}) and open the page in a new tab.`,
  );
}

/**
 * 409 `keyboard_focus_failed`: the built-in browser could not give the tab the app window's
 * keyboard focus, so the shell typed nothing. Typed without it, the text would have landed in
 * the app's own UI (the composer, the address bar) instead of the page.
 */
export function keyboardFocusError(tabId: number): HttpError {
  return new HttpError(
    409,
    "keyboard_focus_failed",
    `Tab ${tabId} could not take keyboard focus in the app window, so nothing was typed. ` +
      "Retry once; if it fails again, tell the user.",
  );
}

/**
 * What a failed link request means to the route that asked. `downReason` is the link's own
 * (BrowserLink): a hub's socket that closed mid-request reads as the hub being gone, and a hub
 * whose browser cannot be driven over there says why with `unavailable:<reason>`.
 */
export function mapLinkError(
  err: unknown,
  tabId: number,
  backend: BrowserBackend = "builtin",
  downReason?: BuiltinBrowserUnavailableReason,
): Error {
  if (!(err instanceof BrowserLinkError)) {
    return err instanceof Error ? err : new Error(String(err));
  }
  switch (err.kind) {
    case "timeout":
      return new HttpError(504, "timeout", err.message);
    case "closed":
      // Chrome's (or a hub's) socket closed mid-request: the far side reconnects on its own, so
      // the agent's answer is the same as for a call made while it is away.
      if (downReason === "hub_disconnected") return new BrowserUnavailableError(downReason);
      if (backend === "chrome") return new BrowserUnavailableError("extension_disconnected");
      if (backend === "hosted") {
        // Chrome exited under the request; the next command launches it again.
        return new HttpError(
          503,
          "browser_unavailable",
          "The Chrome on this machine exited; retry (it starts again with the next command).",
        );
      }
      return new HttpError(
        503,
        "browser_unavailable",
        "The built-in browser's link closed; retry.",
      );
    case "refused": {
      const unavailable = /^unavailable:([a-z_]+)$/.exec(err.message)?.[1];
      if (unavailable !== undefined && isUnavailableReason(unavailable)) {
        return new BrowserUnavailableError(unavailable);
      }
      if (err.message === "no_such_tab") {
        return new HttpError(
          404,
          "no_such_tab",
          `Tab ${tabId} is not open in ${browserLabel(backend)}.`,
        );
      }
      if (err.message === "tab_crashed") return tabCrashedError(tabId);
      if (err.message === "keyboard_focus_failed") return keyboardFocusError(tabId);
      if (err.message === "tab_released") return tabReleasedError(tabId);
      // A machine's command for a page whose person took control on the hub (machine-relay.ts).
      if (err.message === "user_in_control") return userInControlError();
      if (err.message === "cdp_refused") {
        return new HttpError(
          403,
          "cdp_refused",
          "Chrome's extension refused the command: it reaches outside the tabs the agent drives.",
        );
      }
      if (err.message === "bad_url") {
        return new HttpError(
          400,
          "invalid_url",
          "Chrome's extension opens only web addresses (http, https) and about:blank.",
        );
      }
      if (err.message === "extension_paused") {
        return new HttpError(
          503,
          "browser_unavailable",
          "The user paused the PenguinHarness Browser extension in Chrome; ask them to resume it.",
        );
      }
      if (err.message === "import_declined") {
        return new HttpError(
          403,
          "import_declined",
          "The user did not allow, in Chrome, handing its cookies over to this import.",
        );
      }
      if (err.message === "unknown_op" && backend === "chrome") {
        return new HttpError(
          409,
          "extension_outdated",
          "The PenguinHarness Browser extension in Chrome is too old for this; update it and try again.",
        );
      }
      return new HttpError(422, "cdp_error", err.message);
    }
  }
}

/** A tab's isolated world: its context, and whether a script has marked it ours yet. */
interface LibraryWorld {
  contextId: number;
  marked: boolean;
}

/** A world being made (`ready`), and the world once it is. */
interface WorldEntry {
  ready: Promise<LibraryWorld>;
  world?: LibraryWorld;
}

export interface DriverOptions {
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export class BrowserDriver {
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  /** Per tab, the isolated world our page scripts run in (see `evaluateLibrary`). */
  private readonly worlds = new Map<number, WorldEntry>();
  /** The global a world of ours is marked with (see `guarded`): random, so no page knows it. */
  private readonly worldMark = `__${randomBytes(8).toString("hex")}`;
  /** What a guarded script answers from a world that is not ours. */
  private readonly foreignWorld = `penguin:foreign-world:${randomBytes(8).toString("hex")}`;

  constructor(
    private readonly link: BrowserLink,
    opts: DriverOptions = {},
  ) {
    this.sleep = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.now = opts.now ?? Date.now;
  }

  /**
   * One raw CDP command on a tab; resolves with CDP's result object. `events`, when given, is
   * the list of the tab's CDP events the shell relays from then on (`onCdpEvent` hears them).
   */
  async cdp(
    tabId: number,
    method: string,
    params?: Record<string, unknown>,
    timeoutMs = CDP_TIMEOUT_MS,
    events?: string[],
  ): Promise<unknown> {
    try {
      return await this.link.request(
        {
          op: "cdp",
          tabId,
          method,
          ...(params !== undefined ? { params } : {}),
          ...(events !== undefined ? { events } : {}),
        },
        timeoutMs,
      );
    } catch (err) {
      throw mapLinkError(err, tabId, this.link.backend, this.link.downReason);
    }
  }

  /** The CDP events the link relays for one tab. Returns the unsubscribe. */
  onCdpEvent(
    tabId: number,
    listener: (method: string, params: Record<string, unknown>) => void,
  ): () => void {
    return this.link.onEvent((event) => {
      if (event.kind === "cdp-event" && event.tabId === tabId) listener(event.method, event.params);
    });
  }

  /**
   * Evaluates `code` as the body of an async function in the tab's isolated world (see the
   * module doc): our own page scripts. What it keeps on `globalThis` stays there for the next
   * call until the document changes, out of the page's sight.
   */
  async evaluateLibrary(
    tabId: number,
    code: string,
    opts: { timeoutMs?: number } = {},
  ): Promise<EvaluateOutcome> {
    const timeoutMs = opts.timeoutMs ?? CDP_TIMEOUT_MS;
    // A world that is gone (its document changed) is made again once for the new document.
    for (let attempt = 0; ; attempt++) {
      const world = await this.libraryWorld(tabId, timeoutMs);
      const outcome = await this.run(
        tabId,
        this.guarded(code, world.marked),
        { contextId: world.contextId, userGesture: false },
        timeoutMs,
      );
      if ("value" in outcome && outcome.value !== this.foreignWorld) {
        world.marked = true;
        return outcome;
      }
      this.forgetWorld(tabId, world);
      if ("reloaded" in outcome) return outcome;
      if (attempt > 0) return { reloaded: true };
    }
  }

  /**
   * Evaluates `code` as the body of an async function in the page's own (main) world: the
   * agent's script, which has to see the page's state, or a plain read of it. As a user gesture
   * unless `userGesture` is false. It must leave no global behind.
   */
  async evaluateMain(
    tabId: number,
    code: string,
    opts: { timeoutMs?: number; userGesture?: boolean } = {},
  ): Promise<EvaluateOutcome> {
    const outcome = await this.run(
      tabId,
      // The newlines keep a trailing `// comment` in the code from swallowing the close.
      `(async () => {\n${code}\n})()`,
      { userGesture: opts.userGesture ?? true },
      opts.timeoutMs ?? CDP_TIMEOUT_MS,
    );
    return "missing" in outcome ? { reloaded: true } : outcome;
  }

  /** Drops what the driver keeps for a tab that closed. */
  forgetTab(tabId: number): void {
    this.worlds.delete(tabId);
  }

  /**
   * One Runtime.evaluate. `{ missing: true }` is a `contextId` that names no context any more;
   * a context destroyed under the call (a navigation) is `{ reloaded: true }`.
   */
  private async run(
    tabId: number,
    expression: string,
    extra: { contextId?: number; userGesture: boolean },
    timeoutMs: number,
  ): Promise<EvaluateOutcome | { missing: true }> {
    let raw: unknown;
    try {
      raw = await this.link.request(
        {
          op: "cdp",
          tabId,
          method: "Runtime.evaluate",
          params: {
            expression,
            ...(extra.contextId !== undefined ? { contextId: extra.contextId } : {}),
            awaitPromise: true,
            returnByValue: true,
            ...(extra.userGesture ? { userGesture: true } : {}),
            timeout: timeoutMs,
          },
        },
        timeoutMs + EVALUATE_LINK_MARGIN_MS,
      );
    } catch (err) {
      if (err instanceof BrowserLinkError && err.kind === "refused") {
        if (extra.contextId !== undefined && NO_SUCH_CONTEXT.test(err.message)) {
          return { missing: true };
        }
        if (CONTEXT_LOST.test(err.message)) return { reloaded: true };
      }
      const mapped = mapLinkError(err, tabId, this.link.backend, this.link.downReason);
      if (
        mapped instanceof HttpError &&
        (mapped.code === "no_such_tab" || mapped.code === "tab_crashed")
      ) {
        this.worlds.delete(tabId);
      }
      throw mapped;
    }
    const res = (raw ?? {}) as { result?: RemoteObject; exceptionDetails?: ExceptionDetails };
    if (res.exceptionDetails !== undefined) {
      const message = exceptionMessage(res.exceptionDetails);
      if (CONTEXT_LOST.test(message)) return { reloaded: true };
      throw new PageScriptError(message);
    }
    const result = res.result;
    if (result === undefined) return { value: undefined };
    if ("value" in result) return { value: result.value };
    if (result.unserializableValue !== undefined) return { value: result.unserializableValue };
    return { value: undefined };
  }

  /**
   * `code` as the isolated world runs it. Context ids are not unique across a tab's renderer
   * processes: after a navigation that changed process, a remembered id can name some other
   * world of the new page — even its main world. So the first script in a new world marks it,
   * under a name random to this driver, and every later one runs only where it finds the mark;
   * anywhere else it touches nothing and answers `foreignWorld`, and the world is made again.
   */
  private guarded(code: string, marked: boolean): string {
    const mark = JSON.stringify(this.worldMark);
    const check = marked
      ? `if (globalThis[${mark}] !== true) return ${JSON.stringify(this.foreignWorld)};`
      : `Object.defineProperty(globalThis, ${mark}, { value: true });`;
    return `(async () => {\n${check}\nreturn await (async () => {\n${code}\n})();\n})()`;
  }

  /** The tab's isolated world, made on first use (one at a time per tab, however many ask). */
  private libraryWorld(tabId: number, timeoutMs: number): Promise<LibraryWorld> {
    const known = this.worlds.get(tabId);
    if (known !== undefined) return known.ready;
    const entry: WorldEntry = {
      ready: this.makeWorld(tabId, timeoutMs).then(
        (world) => {
          entry.world = world;
          return world;
        },
        (err: unknown) => {
          if (this.worlds.get(tabId) === entry) this.worlds.delete(tabId);
          throw err;
        },
      ),
    };
    this.worlds.set(tabId, entry);
    return entry.ready;
  }

  private async makeWorld(tabId: number, timeoutMs: number): Promise<LibraryWorld> {
    const tree = (await this.cdp(tabId, "Page.getFrameTree", {}, timeoutMs)) as {
      frameTree?: { frame?: { id?: unknown } };
    };
    const frameId = tree.frameTree?.frame?.id;
    if (typeof frameId !== "string") {
      throw new HttpError(502, "cdp_error", "The page reported no main frame to run in.");
    }
    const created = (await this.cdp(
      tabId,
      "Page.createIsolatedWorld",
      { frameId, worldName: LIBRARY_WORLD_NAME },
      timeoutMs,
    )) as { executionContextId?: unknown };
    if (typeof created.executionContextId !== "number") {
      throw new HttpError(502, "cdp_error", "The page did not make a world to run in.");
    }
    return { contextId: created.executionContextId, marked: false };
  }

  /** Forgets `world` unless another call already replaced it. */
  private forgetWorld(tabId: number, world: LibraryWorld): void {
    if (this.worlds.get(tabId)?.world === world) this.worlds.delete(tabId);
  }

  /**
   * Waits until the tab's document is complete (plus a short settle), or `timeoutMs` passes.
   * A page between documents answers nothing useful, so failures other than a closed tab only
   * mean "not yet". Resolves whether the load finished in time.
   */
  async waitForLoad(tabId: number, timeoutMs: number): Promise<boolean> {
    const deadline = this.now() + timeoutMs;
    for (;;) {
      const left = deadline - this.now();
      if (left <= 0) return false;
      try {
        const outcome = await this.evaluateMain(tabId, "return document.readyState;", {
          timeoutMs: Math.max(100, Math.min(5_000, left)),
          userGesture: false,
        });
        if ("value" in outcome && outcome.value === "complete") {
          await this.sleep(LOAD_SETTLE_MS);
          return true;
        }
      } catch (err) {
        // Gone, crashed or taken back by the user: no amount of waiting loads it.
        if (
          err instanceof HttpError &&
          (err.code === "no_such_tab" || err.code === "tab_crashed" || err.code === "tab_released")
        ) {
          throw err;
        }
      }
      await this.sleep(Math.max(0, Math.min(LOAD_POLL_MS, deadline - this.now())));
    }
  }
}
