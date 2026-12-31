/**
 * One backend of the agent browser as the facade (service.ts) drives it: a link, the tab
 * registry it reflects, the driver and actions over them, and the state that belongs to that
 * link — actions in flight, popups, the load measurements and the throttling (built-in only).
 * The desktop's built-in browser has one runtime; each user with a paired Chrome has their own.
 *
 * What a backend can do is its link's `capabilities`:
 *
 * - Built-in (`createsTabs: false`): tabs are created by the Web App — a <webview> is an element
 *   of its page — so opening one is a request published to the admins' windows, answered by a
 *   claim; closing one is the same. The shell measures its guests every ~10 s and throttles the
 *   ones nobody looks at or drives.
 * - Chrome (`createsTabs: true`): the extension opens, closes and focuses tabs itself, in its
 *   Penguin tab group. A tab the user takes back from the agent (Chrome's debugging bar Cancel,
 *   a restricted page) is `tab-released`: it leaves the registry, and an action on it answers
 *   409 `tab_released`. The registry outlives a disconnect and is replaced by the extension's
 *   tab list when it reconnects.
 * - Hub (a machine's link to the server that added it, hub-link.ts): the extension's kind, but each
 *   tab belongs to the Session that opened it (`open-tab` names it and its Project), and every
 *   action is told to the hub (`activity`), whose window shows the agent at work.
 *
 * Every agent action names a tab (`active` included), makes it the active one, and is
 * bracketed by `builtin_browser_activity` events so the window can show the agent at work.
 *
 * An agent's actions also hold its Session's turn lease (lease.ts): the windows show the agent at
 * work for the whole turn, its `active` tab stays put while the user looks at another one, and —
 * unless the driving user's "Let me use the browser while the Agent drives" is on — the user's
 * input to its tabs is blocked (input-gate.ts) until they take control, after which the Session's
 * browser commands answer 409 `user_in_control` until they hand it back. The built-in browser
 * and the user's Chrome block here; a machine leaves that to the hub, which holds the real tab,
 * and tells it when its lease ends.
 */
import { DEFAULT_BROWSER_LIMIT } from "@prismshadow/penguin-library-setting/resource-limits";
import os from "node:os";
import type {
  BrowserBackend,
  BuiltinBrowserAction,
  BuiltinBrowserExecResult,
  BuiltinBrowserLease,
  BuiltinBrowserMetrics,
  BuiltinBrowserPointer,
  BuiltinBrowserScanResult,
  BuiltinBrowserScreenshot,
  BuiltinBrowserServerEvent,
  BuiltinBrowserTab,
  BuiltinBrowserTabsResponse,
  BuiltinBrowserUnavailableReason,
  BuiltinBrowserWaitResult,
  DesktopBrowserCommand,
  DesktopBrowserEvent,
} from "@prismshadow/penguin-server/api";
import { HttpError } from "@prismshadow/penguin-server/plugin";
import { BrowserActions, DEFAULT_ACTION_TIMING } from "./actions.js";
import type { ActionTiming, ScanOptions } from "./actions.js";
import { BrowserDriver, mapLinkError, tabCrashedError } from "./driver.js";
import { isWebUrl } from "./history.js";
import type { HistoryStore } from "./history.js";
import {
  BrowserLinkError,
  BrowserUnavailableError,
  browserLabel,
  tabReleasedError,
} from "./link.js";
import type { BrowserLink } from "./link.js";
import { refusedOutsideOwnStore } from "./cdp-policy.js";
import { InputGate, gatedLink, reservedCdpMethod } from "./input-gate.js";
import { TurnLeases, userInControlError } from "./lease.js";
import { assessLoad, systemMemory } from "./load.js";
import { parseTab } from "./shell-link.js";
import type { ShellLinkTiming } from "./shell-link.js";
import { TabRegistry } from "./tabs.js";
import type { OpenRequest } from "./tabs.js";
import type { BrowserTarget } from "./target.js";
import type { WaitCondition } from "./wait.js";
import { ViewportSizer } from "./viewport.js";
import type { MeasuredViewport, ViewportRequest } from "./viewport.js";

export interface BrowserTiming extends ShellLinkTiming, ActionTiming {
  /** How long an opened tab has to be claimed by a window (built-in), or created by the extension (chrome). */
  openClaimMs: number;
  /** How long a closed tab has to disappear. */
  closeWaitMs: number;
  /** The far side's tab list after a handshake. */
  tabsTimeoutMs: number;
  /** Tab events within this window reach the windows as one `builtin_browser_tabs`. */
  publishDelayMs: number;
  /** After an agent's action in a tab (or a new tab opening), how long it runs unthrottled. */
  throttleGraceMs: number;
  /** How long a resized page gets to report its new size before the answer gives what it reports. */
  viewportSettleMs: number;
  /** Without an action for this long, a turn lease the agent holds ends (lease.ts). */
  leaseIdleMs: number;
  /** How often the turn leases are checked. */
  leasePollMs: number;
  /** After an agent's last input event, how long the user's input stays let through (input-gate.ts). */
  inputRestoreMs: number;
}

/**
 * The most tabs the browser holds; an agent's new tab beyond them is refused. Twenty busy
 * shopping and news sites held 3.3 GB between them (measured on Linux), which is already more
 * than an 8 GB laptop can spare; the load warning speaks up well before this.
 */
export const MAX_TABS = DEFAULT_BROWSER_LIMIT;
/** A page may open this many tabs (popups, target=_blank) in any POPUP_WINDOW_MS; more are dropped. */
const POPUP_LIMIT = 3;
const POPUP_WINDOW_MS = 5_000;
/** The released tabs remembered, so an action on one says why rather than "no such tab". */
const RELEASED_KEPT = 100;

export const DEFAULT_RUNTIME_TIMING: Pick<
  BrowserTiming,
  | "openClaimMs"
  | "closeWaitMs"
  | "tabsTimeoutMs"
  | "publishDelayMs"
  | "throttleGraceMs"
  | "viewportSettleMs"
  | "leaseIdleMs"
  | "leasePollMs"
  | "inputRestoreMs"
> = {
  openClaimMs: 15_000,
  closeWaitMs: 5_000,
  tabsTimeoutMs: 5_000,
  // A page announces itself in bursts (start, navigate, title, icon, stop), and a busy one never
  // stops (a ticking title); the windows get the tab list at most five times a second.
  publishDelayMs: 200,
  throttleGraceMs: 30_000,
  viewportSettleMs: 3_000,
  leaseIdleMs: 30_000,
  leasePollMs: 1_000,
  inputRestoreMs: 150,
};
/** How long the shell gets to apply a throttling change. */
const THROTTLE_TIMEOUT_MS = 5_000;

/** The page a tab opens or navigates to; see service.ts's browserUrl. */
export type UrlCheck = (raw: unknown, blankWhenEmpty: boolean) => string;

export interface BackendRuntimeDeps {
  maxOpen?: () => number;
  link: BrowserLink;
  /** The events this backend's windows hear: every admin's (built-in), or its user's (chrome). */
  publish(event: BuiltinBrowserServerEvent): void;
  log(line: string): void;
  /** The homepage a new tab with no address opens; null for none (blank). */
  homepage(): Promise<string | null>;
  /** The Project a Session belongs to: what a hub opens a Session's tab in. */
  projectOf?(sessionId: string): string | null;
  partition?(sessionId?: string, projectId?: string): string;
  /** The address check the routes' URLs go through (service.ts's browserUrl). */
  url: UrlCheck;
  /** Built-in only: the history the browser's tab events feed. */
  history?: HistoryStore;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  timing?: Partial<BrowserTiming>;
  /** This computer's memory, for the load warning (os.freemem / os.totalmem by default). */
  systemMemory?: () => { freeBytes: number; totalBytes: number };
  /** process.platform by default. */
  platform?: string;
  /**
   * The setting of the user a Session acts for: "Let me use the browser while the Agent drives".
   * Off (the default, and without this) blocks the user's input while the agent holds control.
   */
  allowWhileDriving?(sessionId: string): boolean;
  /**
   * Whether a Session's turn is still running on this server; false ends its lease. Absent, or
   * undefined for a Session this server does not run, leaves the lease to its idle time.
   */
  sessionRunning?(sessionId: string): boolean | undefined;
}

export class BrowserBackendRuntime {
  readonly tabs: TabRegistry;
  readonly link: BrowserLink;
  private readonly driver: BrowserDriver;
  private readonly actions: BrowserActions;
  private readonly viewports: ViewportSizer;
  private readonly timing: typeof DEFAULT_RUNTIME_TIMING;
  /** How long an opened web page gets to load before POST /tabs answers. */
  private readonly loadWaitMs: number;
  /** Agent actions in flight per tab, and the latest one's action and session. */
  private readonly inflight = new Map<
    number,
    { count: number; action?: BuiltinBrowserAction; sessionId?: string }
  >();
  /** Per opener tab, when its recent popups were let through (see `openFromPage`). */
  private readonly popups = new Map<number, number[]>();
  /** Chrome: the tabs the user took back from the agent, with why, newest last. */
  private readonly released = new Map<number, string>();
  private readonly now: () => number;
  private publishTimer: NodeJS.Timeout | null = null;
  /** The last tab list the windows were sent, to skip sending the same one again. */
  private published: string | null = null;
  /** The shell's latest measurement with its verdict; null before the first. */
  private measured: BuiltinBrowserMetrics | null = null;
  /** Per tab, when an agent last acted in it (or it opened): it runs unthrottled for a while after. */
  private readonly actedAt = new Map<number, number>();
  /** The throttled tabs the shell was last told of, as a key; null when it must be told again. */
  private throttleSent: string | null = null;
  /** An older shell does not throttle: every tab runs at full speed, as it always did. */
  private throttleUnsupported = false;
  /** The tab a window shows on screen (POST /tabs/on-screen); never throttled while it is there. */
  private onScreen: number | null = null;
  private throttleTimer: NodeJS.Timeout | null = null;
  /** For the machine relay: told when a page becomes a machine Session's. */
  private readonly machineTabListeners = new Set<(tab: BuiltinBrowserTab) => void>();
  /** The Sessions' turn leases (lease.ts). */
  private readonly leases: TurnLeases;
  /**
   * Blocks the user's input to the leased tabs (input-gate.ts); null on a machine, whose hub
   * holds the real tabs and blocks there.
   */
  private readonly gate: InputGate | null;
  /** The link as the driver and the machine relay use it: agent input through the gate. */
  private readonly driverLink: BrowserLink;
  /** For the machine relay: told each lease change (the lease, or null and the tabs it covered). */
  private readonly controlListeners = new Set<
    (sessionId: string, lease: BuiltinBrowserLease | null, before: readonly number[]) => void
  >();
  /** Per tab, the action an agent last started there (a machine's lease end names one). */
  private readonly lastAction = new Map<number, BuiltinBrowserAction>();
  private disposed = false;

  constructor(private readonly deps: BackendRuntimeDeps) {
    const now = deps.now ?? Date.now;
    this.now = now;
    this.link = deps.link;
    this.timing = { ...DEFAULT_RUNTIME_TIMING, ...deps.timing };
    this.loadWaitMs = deps.timing?.loadWaitMs ?? DEFAULT_ACTION_TIMING.loadWaitMs;
    this.tabs = new TabRegistry(now);
    const timing = this.timing;
    this.gate = this.link.capabilities.hearsActivity
      ? null
      : new InputGate({
          send: async (tabId, ignore) => {
            await this.link.request({
              op: "cdp",
              tabId,
              method: "Input.setIgnoreInputEvents",
              params: { ignore },
            });
          },
          log: (line) => deps.log(line),
          restoreMs: timing.inputRestoreMs,
        });
    // An action under way when the user takes control stops at its next input event.
    this.driverLink =
      this.gate === null
        ? this.link
        : gatedLink(this.link, this.gate, (tabId) => this.userHolds(tabId));
    this.leases = new TurnLeases({
      now,
      idleMs: timing.leaseIdleMs,
      pollMs: timing.leasePollMs,
      allowWhileDriving: (sessionId) => deps.allowWhileDriving?.(sessionId) ?? false,
      ...(deps.sessionRunning
        ? { running: (sessionId: string) => deps.sessionRunning?.(sessionId) }
        : {}),
      changed: (sessionId, lease, before) => this.leaseChanged(sessionId, lease, before),
    });
    this.driver = new BrowserDriver(this.driverLink, {
      now,
      ...(deps.sleep ? { sleep: deps.sleep } : {}),
    });
    this.actions = new BrowserActions({
      driver: this.driver,
      tabs: this.tabs,
      now,
      ...(deps.sleep ? { sleep: deps.sleep } : {}),
      ...(deps.timing ? { timing: deps.timing } : {}),
      // The agent's pointer, for a window to draw its cursor: told with the action's activity.
      onPointer: (tabId, gesture) => this.pointer(tabId, gesture),
    });
    this.viewports = new ViewportSizer({
      backend: this.backend,
      driver: this.driver,
      tabs: this.tabs,
      command: (command, tabId) => this.command(command, tabId),
      changed: () => this.schedulePublish(),
      now,
      settleMs: this.timing.viewportSettleMs,
      ...(deps.sleep ? { sleep: deps.sleep } : {}),
    });
    this.link.onEvent((event) => this.onLinkEvent(event));
    this.link.onConnect(() => this.refreshTabs());
  }

  /** The browser this runtime drives: its link's (a hub's follows the hub's latest hello). */
  get backend(): BrowserBackend {
    return this.link.backend;
  }

  /** The latest load measurement (built-in), for the status. */
  get metrics(): BuiltinBrowserMetrics | null {
    return this.measured;
  }

  /** Whether an agent action is running in any of this backend's tabs (a backend switch waits for it). */
  get busy(): boolean {
    return this.inflight.size > 0;
  }

  /** Why this backend cannot be driven now, or null. `force` retries a failed handshake. */
  async unavailability(force: boolean): Promise<BuiltinBrowserUnavailableReason | null> {
    if (await this.link.handshake(force)) return null;
    return this.link.downReason;
  }

  // --- tabs ----------------------------------------------------------------------

  /** GET /tabs. */
  async listTabs(sessionId?: string): Promise<BuiltinBrowserTabsResponse> {
    await this.ready();
    return {
      tabs: this.tabs.list(this.scope(sessionId)),
      activeTabId: this.tabs.activeFor(this.scope(sessionId)),
    };
  }

  /**
   * POST /tabs: a tab at the address given, else at the homepage, else blank — asked of the
   * admins' windows (built-in) or of the extension (chrome) — and, for a web page, loaded.
   */
  async openTab(opts: {
    url?: unknown;
    sessionId?: string;
    projectId?: string;
    /** The machine `sessionId` runs on: a page this server holds for that machine's Session. */
    machineId?: string;
    activate?: boolean;
    /** The Session's agent asks (its lease is checked and renewed), not a person's panel. */
    agent?: boolean;
    /**
     * The user opened it from a link in the conversation: a user's page (tabs.ts), which an
     * agent's command without a tab id never lands in. Only pages the Web App creates keep it.
     */
    userPage?: boolean;
  }): Promise<BuiltinBrowserTab> {
    await this.ready();
    const agentSession = opts.agent === true ? opts.sessionId : undefined;
    if (agentSession !== undefined) this.refuseWhileUserHolds(agentSession);
    const url = await this.newTabUrl(opts.url);
    const limit = this.deps.maxOpen?.() ?? MAX_TABS;
    if (this.tabsHeld() >= limit) {
      throw new HttpError(
        409,
        "too_many_tabs",
        `${capitalized(browserLabel(this.backend))} holds ${limit} tabs, the most it keeps; close some first (penguin browser close <tab-id>).`,
      );
    }
    const activate = opts.activate !== false;
    const tabId = this.link.capabilities.createsTabs
      ? await this.createTab(url, activate, opts.sessionId, opts.projectId)
      : await this.requestTab(
          url,
          activate,
          opts.sessionId,
          opts.projectId,
          opts.machineId,
          opts.userPage === true,
        );
    // A machine's Session owns its page whichever browser holds it (the user's Chrome shares one
    // group, so ownership is the registry's to keep).
    if (opts.machineId !== undefined && opts.sessionId !== undefined) {
      this.tabs.own(tabId, opts.sessionId, opts.machineId);
      this.tellMachineTab(tabId);
    }
    // The agent's (or the panel's) new tab: its grace runs from now, as after an action.
    this.actedAt.set(tabId, this.now());
    if (agentSession !== undefined && activate) this.leases.touch(agentSession, tabId);
    this.syncThrottle();
    if (isWebUrl(url)) {
      // A tab exists from its initial empty document, which reads as loaded: the page asked for
      // is waited for once it has committed.
      const deadline = this.now() + this.loadWaitMs;
      await this.tabs.waitForFirstPage(tabId, this.loadWaitMs);
      await this.driver.waitForLoad(tabId, Math.max(0, deadline - this.now()));
    }
    return this.tabOrThrow(tabId);
  }

  /** POST /tabs/claim (built-in): the window that created a requested tab names it. */
  async claim(requestId: string, tabId: number): Promise<void> {
    await this.ready();
    const outcome = this.tabs.claim(requestId, tabId);
    if (outcome === "duplicate") {
      throw new HttpError(
        409,
        "already_claimed",
        "Another window already created this tab; remove the duplicate.",
      );
    }
    if (outcome === "unknown") {
      throw new HttpError(
        409,
        "unknown_request",
        "No tab is waiting for this request any more; remove the tab.",
      );
    }
    const request = this.tabs.openRequest(requestId);
    if (request?.activate === true) this.tabs.activate(tabId);
    // Ownership changes even when the claimed page was already globally active.
    this.schedulePublish();
    if (request?.machineId !== undefined) this.tellMachineTab(tabId);
  }

  /**
   * For the machine relay: runs `listener` with a page as it becomes a machine Session's (its
   * claim, or its open for the machine) — which no event of the shell says. Returns the unsubscribe.
   */
  onMachineTab(listener: (tab: BuiltinBrowserTab) => void): () => void {
    this.machineTabListeners.add(listener);
    return () => this.machineTabListeners.delete(listener);
  }

  private tellMachineTab(tabId: number): void {
    const tab = this.tabs.get(tabId);
    if (tab?.machineId === undefined) return;
    for (const listener of this.machineTabListeners) {
      try {
        listener(tab);
      } catch (err) {
        this.deps.log(`builtin browser: a machine's tab listener failed: ${messageOf(err)}`);
      }
    }
  }

  /**
   * POST /tabs/:tab/activate: the user focused a tab, or the agent switched to one. On chrome
   * the tab is also shown in the user's Chrome, since that is where they look at it.
   */
  async activate(tab: string, sessionId?: string, agent = false): Promise<BuiltinBrowserTab> {
    await this.ready();
    if (agent && sessionId !== undefined) this.refuseWhileUserHolds(sessionId);
    const tabId = this.resolve(tab, sessionId);
    // An agent switching to a user's page takes it up (tabs.ts `agentUses`); the user's click does not.
    if (agent && this.tabs.agentUses(tabId)) this.schedulePublish();
    if (this.tabs.activate(tabId)) this.schedulePublish();
    if (agent && sessionId !== undefined) this.leases.touch(sessionId, tabId);
    if (this.link.capabilities.createsTabs) {
      await this.command({ op: "activate-tab", tabId }, tabId);
    }
    return this.tabOrThrow(tabId);
  }

  /**
   * POST /tabs/on-screen: the tab a window shows now, or none (its panel closed, the window
   * hidden). That tab is left at full speed; the one it replaces may be throttled.
   */
  setOnScreen(tabId: number | null): void {
    this.onScreen = tabId;
    this.syncThrottle();
  }

  /** DELETE /tabs/:tab: closed by the extension (chrome), or by the window holding it (built-in). */
  async close(tab: string, sessionId?: string, agent = false): Promise<void> {
    await this.ready();
    if (agent && sessionId !== undefined) this.refuseWhileUserHolds(sessionId);
    const tabId = this.resolve(tab, sessionId);
    if (this.link.capabilities.createsTabs) {
      await this.command({ op: "close-tab", tabId }, tabId, this.timing.closeWaitMs);
      // The extension reports it closed as well; the registry need not wait for that.
      if (this.tabs.remove(tabId)) this.schedulePublish();
      this.forget(tabId);
      return;
    }
    this.deps.publish({ type: "builtin_browser_close", tabId });
    if (!(await this.tabs.waitForClose(tabId, this.timing.closeWaitMs))) {
      throw new BrowserUnavailableError("no_window");
    }
  }

  // --- agent actions ----------------------------------------------------------

  /** POST /tabs/:tab/navigate. `active` with no tab open opens one. */
  async navigate(tab: string, rawUrl: unknown, sessionId?: string): Promise<BuiltinBrowserTab> {
    const url = this.deps.url(rawUrl, false);
    await this.ready();
    if (tab === "active" && this.tabs.activeFor(this.scope(sessionId)) === null) {
      return this.openTab({
        url,
        activate: true,
        ...(sessionId !== undefined ? { sessionId, agent: true } : {}),
      });
    }
    return this.act(tab, "navigate", sessionId, async (tabId, actions) => {
      await actions.navigate(tabId, url);
      return this.tabOrThrow(tabId);
    });
  }

  scan(tab: string, opts: ScanOptions, sessionId?: string): Promise<BuiltinBrowserScanResult> {
    return this.act(tab, "scan", sessionId, async (tabId, actions) => {
      const { content, truncated, offscreen } = await actions.scan(tabId, opts);
      return {
        tab: this.tabOrThrow(tabId),
        tabs: this.tabs.list(this.scope(sessionId)),
        activeTabId: this.tabs.activeFor(this.scope(sessionId)),
        content,
        ...(truncated ? { truncated } : {}),
        ...(offscreen !== undefined ? { offscreen } : {}),
      };
    });
  }

  exec(
    tab: string,
    script: string,
    opts: { noMonitor?: boolean; timeoutMs?: number; acceptDialogs?: boolean },
    sessionId?: string,
  ): Promise<BuiltinBrowserExecResult> {
    return this.act(tab, "exec", sessionId, (tabId, actions) => actions.exec(tabId, script, opts));
  }

  click(
    tab: string,
    target: BrowserTarget,
    opts: { acceptDialogs?: boolean },
    sessionId?: string,
  ): Promise<BuiltinBrowserExecResult> {
    return this.act(tab, "click", sessionId, (tabId, actions) =>
      actions.click(tabId, target, opts),
    );
  }

  type(
    tab: string,
    opts: { text: string; target?: BrowserTarget; submit?: boolean; acceptDialogs?: boolean },
    sessionId?: string,
  ): Promise<BuiltinBrowserExecResult> {
    return this.act(tab, "type", sessionId, (tabId, actions) => actions.type(tabId, opts));
  }

  wait(
    tab: string,
    condition: WaitCondition,
    timeoutMs: number | undefined,
    sessionId?: string,
  ): Promise<BuiltinBrowserWaitResult> {
    return this.act(tab, "wait", sessionId, (tabId, actions) =>
      actions.wait(tabId, condition, timeoutMs),
    );
  }

  screenshot(
    tab: string,
    opts: { fullPage?: boolean },
    sessionId?: string,
  ): Promise<BuiltinBrowserScreenshot> {
    return this.act(tab, "screenshot", sessionId, (tabId, actions) =>
      actions.screenshot(tabId, opts),
    );
  }

  cdp(
    tab: string,
    method: string,
    params: Record<string, unknown> | undefined,
    sessionId?: string,
  ): Promise<unknown> {
    this.checkRawCdp(method, params);
    return this.act(tab, "cdp", sessionId, (tabId, actions) => actions.cdp(tabId, method, params));
  }

  /**
   * POST /tabs/:tab/viewport (viewport.ts). An agent's resize (it names its session) is an
   * action like the others, announced while it runs; the user's own, from the panel, is not.
   */
  async resize(
    tab: string,
    request: ViewportRequest,
    sessionId?: string,
  ): Promise<{ tab: BuiltinBrowserTab; viewport: MeasuredViewport }> {
    const run = async (tabId: number) => {
      const viewport = await this.viewports.resize(tabId, request);
      return { tab: this.tabOrThrow(tabId), viewport };
    };
    if (sessionId !== undefined) return this.act(tab, "resize", sessionId, run);
    await this.ready();
    const tabId = this.resolve(tab);
    const crashed = this.tabs.get(tabId)?.crashed;
    if (crashed !== undefined) throw tabCrashedError(tabId, crashed);
    return run(tabId);
  }

  /**
   * For the machine relay (machine-relay.ts): one command of a machine's driver about a page held
   * for it, sent to the far side as it is, its refusal or failure the link's own. The relay has
   * already checked what the machine may ask.
   */
  async relay(command: DesktopBrowserCommand, timeoutMs?: number): Promise<unknown> {
    await this.ready();
    return this.driverLink.request(command, timeoutMs);
  }

  /** Whether the user holds control of the lease covering a tab (the machine relay refuses then). */
  userHolds(tabId: number): boolean {
    return this.leases.ofTab(tabId)?.control === "user";
  }

  /**
   * For the machine relay: an agent on a machine started or finished an action in a page held for
   * it. The windows show it at work, and the page runs unthrottled meanwhile, as for an agent here.
   */
  machineActivity(
    tabId: number,
    action: BuiltinBrowserAction,
    sessionId: string | undefined,
    busy: boolean,
  ): void {
    // The machine's action holds its Session's lease here as well, while it runs and after.
    if (sessionId !== undefined) {
      if (busy) this.leases.begin(sessionId, tabId, true);
      else this.leases.finish(sessionId);
    }
    this.activity(tabId, action, sessionId, busy ? 1 : -1);
  }

  /** For the machine relay: the machine's Session's turn lease ended there, so it ends here. */
  machineLeaseEnd(sessionId: string): void {
    this.leases.end(sessionId);
  }

  // --- take control ------------------------------------------------------------

  /** The turn leases, or the Session's alone (GET /status). */
  leaseList(sessionId?: string): BuiltinBrowserLease[] {
    return this.leases.list(sessionId);
  }

  /**
   * POST /tabs/:tab/control, a person's own: the user takes control of the lease covering the tab
   * (`user`) or hands it back to the agent. 409 `not_driven` when no agent holds the tab, and for
   * taking control while the user's setting lets them use the browser anyway.
   */
  async control(tab: string, to: "user" | "agent"): Promise<BuiltinBrowserLease> {
    await this.ready();
    const tabId = this.resolve(tab);
    const lease = this.leases.ofTab(tabId);
    if (lease === undefined) {
      throw new HttpError(409, "not_driven", `No agent is driving tab ${tabId} now.`);
    }
    if (to === "user" && lease.allowWhileDriving && lease.control === "agent") {
      throw new HttpError(
        409,
        "not_driven",
        "Your setting already lets you use the browser while the agent drives; there is no control to take.",
      );
    }
    return this.leases.setControl(lease.sessionId, to) ?? lease;
  }

  /** The users' "Let me use the browser while the Agent drives" may have changed: the leases follow. */
  refreshUserInput(): void {
    this.leases.refreshSettings();
  }

  /** For the machine relay: runs `listener` with each lease change. Returns the unsubscribe. */
  onControl(
    listener: (
      sessionId: string,
      lease: BuiltinBrowserLease | null,
      before: readonly number[],
    ) => void,
  ): () => void {
    this.controlListeners.add(listener);
    return () => this.controlListeners.delete(listener);
  }

  /** An agent's command for the Session while the user holds its lease: refused, the turn goes on. */
  private refuseWhileUserHolds(sessionId: string): void {
    if (this.leases.get(sessionId)?.control === "user") throw userInControlError();
  }

  /**
   * What a lease change does: the input gate blocks or lets through each tab it covers or
   * covered, the windows hear it, the extension keeps those tabs attached and offers taking
   * control in its popup, a machine tells the hub its lease ended, and the relay is told.
   */
  private leaseChanged(
    sessionId: string,
    lease: BuiltinBrowserLease | null,
    before: readonly number[],
  ): void {
    const tabs = new Set([...before, ...(lease?.tabIds ?? [])]);
    if (this.gate !== null) {
      for (const tabId of tabs) {
        if (this.leases.blocks(tabId)) this.gate.block(tabId);
        else this.gate.unblock(tabId);
      }
    }
    this.deps.publish({ type: "builtin_browser_control", backend: this.backend, sessionId, lease });
    const link = this.link;
    if (link.capabilities.createsTabs && !link.capabilities.hearsActivity) {
      for (const tabId of tabs) {
        const covering = this.leases.ofTab(tabId);
        link
          .request({
            op: "control",
            tabId,
            control: covering?.control ?? "none",
            allowWhileDriving: covering?.allowWhileDriving ?? false,
          })
          .catch(() => undefined);
      }
    }
    if (link.capabilities.hearsActivity && lease === null) {
      for (const tabId of before) {
        link
          .request({
            op: "activity",
            tabId,
            busy: false,
            action: this.lastAction.get(tabId) ?? "navigate",
            sessionId,
            lease: "end",
          })
          .catch(() => undefined);
      }
    }
    if (lease !== null || before.length > 0) this.syncThrottle();
    for (const listener of this.controlListeners) {
      try {
        listener(sessionId, lease, before);
      } catch (err) {
        this.deps.log(`browser: a control listener failed: ${messageOf(err)}`);
      }
    }
  }

  /**
   * The user took control of a tab's lease or handed it back somewhere else: in the extension's
   * popup (chrome), or in the hub's window (a machine, told by the hub).
   */
  private userControl(tabId: number, to: "user" | "agent"): void {
    const lease = this.leases.ofTab(tabId);
    if (lease === undefined) return;
    if (to === "user" && lease.allowWhileDriving && !this.link.capabilities.hearsActivity) return;
    this.leases.setControl(lease.sessionId, to);
  }

  /**
   * A pointer gesture of an action in flight in the tab (this server's agents' or, from the
   * machine relay, a machine's): told to the windows with the activity, and to a hub's.
   */
  pointer(tabId: number, pointer: BuiltinBrowserPointer): void {
    const entry = this.inflight.get(tabId);
    if (entry === undefined || entry.action === undefined) return;
    const { action, sessionId } = entry;
    this.deps.publish({
      type: "builtin_browser_activity",
      tabId,
      busy: true,
      action,
      ...(sessionId !== undefined ? { sessionId } : {}),
      pointer,
    });
    if (this.link.capabilities.hearsActivity) {
      this.link
        .request({
          op: "activity",
          tabId,
          busy: true,
          action,
          ...(sessionId !== undefined ? { sessionId } : {}),
          pointer,
        })
        .catch(() => undefined);
    }
  }

  /** A command for the link itself (the built-in browser's cookies and data), past the availability check. */
  async request(command: DesktopBrowserCommand, timeoutMs: number): Promise<unknown> {
    await this.ready();
    try {
      return await this.link.request(command, timeoutMs);
    } catch (err) {
      throw mapLinkError(err, -1, this.backend, this.link.downReason);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.publishTimer !== null) clearTimeout(this.publishTimer);
    this.publishTimer = null;
    if (this.throttleTimer !== null) clearTimeout(this.throttleTimer);
    this.throttleTimer = null;
    this.leases.dispose();
    this.gate?.dispose();
    this.link.dispose();
    this.tabs.dispose();
  }

  // --- internals ---------------------------------------------------------------

  /** Throws `browser_unavailable` with the reason unless this backend can be driven now. */
  async ready(): Promise<void> {
    const reason = await this.unavailability(false);
    if (reason !== null) throw new BrowserUnavailableError(reason);
  }

  /**
   * What raw CDP may not do. Every backend: leave a trace the page can see (TELLTALE_METHODS), or
   * flip the page's input switch, which is the user's (reservedCdpMethod). Both backends: reach
   * other targets (`Target.*`: open, attach to or
   * close pages the browser does not know), or navigate where the address bar would not go
   * (`Page.navigate` gets its rule: a web page or about:blank). Chrome also refuses the browser,
   * its cookies and stores and request interception: those are the user's real ones.
   */
  private checkRawCdp(method: string, params: Record<string, unknown> | undefined): void {
    if (telltaleCdpMethod(method)) {
      throw new HttpError(
        403,
        "cdp_refused",
        `${method} is not available: while it is on, the page can tell it is being automated. Read the page with penguin browser scan or exec instead.`,
      );
    }
    if (reservedCdpMethod(method)) {
      throw new HttpError(
        403,
        "cdp_refused",
        `${method} is not available: whether the user's input reaches the page is the user's to decide (they take and hand back control in the Browser panel).`,
      );
    }
    // A browser whose cookie store this server may not touch (the user's Chrome, or the person's
    // browser a hub relays) is held to the stricter list.
    if (!this.link.capabilities.cookieStore) {
      if (refusedOutsideOwnStore(method, params)) {
        throw new HttpError(
          403,
          "cdp_refused",
          this.link.capabilities.hearsActivity
            ? `${method} is not available to a session on a machine: the browser's cookies, stores and other tabs stay on the computer it runs on. Open, switch and close tabs with penguin browser open, switch and close.`
            : `${method} is not available on your own Chrome: its cookies, stores and other tabs stay in Chrome. Open, switch and close tabs with penguin browser open, switch and close.`,
        );
      }
    } else if (["Target.", "Browser.", "Storage."].some((domain) => method.startsWith(domain))) {
      throw new HttpError(
        403,
        "cdp_refused",
        `${method} is not available through the built-in browser; open, switch and close tabs with penguin browser open, switch and close.`,
      );
    }
    if (method === "Page.navigate") this.deps.url(params?.url, false);
  }

  /** A command about one tab, its failure mapped to what the route answers. */
  private async command(
    command: DesktopBrowserCommand,
    tabId: number,
    timeoutMs?: number,
  ): Promise<unknown> {
    try {
      return await this.link.request(command, timeoutMs);
    } catch (err) {
      throw mapLinkError(err, tabId, this.backend, this.link.downReason);
    }
  }

  /**
   * Chrome: the extension creates the tab in its group and answers with it. Hub: the hub opens it
   * for the Session, in the Session's Project, and answers it with the Session on it.
   */
  private async createTab(
    url: string,
    activate: boolean,
    sessionId: string | undefined,
    projectId: string | undefined,
  ): Promise<number> {
    const project =
      sessionId === undefined ? projectId : (this.deps.projectOf?.(sessionId) ?? projectId);
    const owner =
      this.link.capabilities.sessionScoped && sessionId !== undefined
        ? { sessionId, ...(project !== undefined ? { projectId: project } : {}) }
        : {};
    const answer = (await this.command(
      { op: "open-tab", url, activate, ...owner },
      -1,
      this.timing.openClaimMs,
    )) as { tab?: unknown } | null;
    const parsed = parseTab(answer?.tab);
    if (parsed === null) {
      throw new HttpError(502, "bad_reply", "The far side answered open-tab without a tab.");
    }
    // Its `tab` event may come after the reply: the registry learns it from the answer.
    const tab = this.fromFarSide(parsed);
    const previous = this.tabs.upsert(tab);
    this.released.delete(tab.id);
    if (previous === undefined) this.schedulePublish();
    if (activate && this.tabs.activate(tab.id)) this.schedulePublish();
    return tab.id;
  }

  /** Built-in: a window creates the <webview> and claims the request. */
  private async requestTab(
    url: string,
    activate: boolean,
    sessionId: string | undefined,
    projectId?: string,
    machineId?: string,
    userPage = false,
  ): Promise<number> {
    const request = this.requestOpen({
      partition: this.deps.partition?.(sessionId, projectId),
      url,
      activate,
      ...(userPage ? { userPage } : {}),
      ...(sessionId !== undefined ? { sessionId } : {}),
      ...(machineId !== undefined ? { machineId } : {}),
    });
    const tabId = await this.tabs.waitForClaim(request.requestId, this.timing.openClaimMs);
    if (tabId === null) {
      this.tabs.cancelUnclaimed(request.requestId);
      throw new BrowserUnavailableError("no_window");
    }
    if (!this.tabs.has(tabId)) await this.refreshTabs().catch(() => undefined);
    if (!this.tabs.has(tabId)) {
      // The renderer can claim before the desktop reports the guest, even for a blank page.
      await this.tabs.waitForFirstPage(tabId, this.timing.openClaimMs);
      if (!this.tabs.has(tabId)) {
        this.deps.publish({ type: "builtin_browser_close", tabId });
        this.tabs.remove(tabId);
        throw new BrowserUnavailableError("no_window");
      }
    }
    return tabId;
  }

  /** Chrome keeps its own shared tab group; the desktop's and a hub's tabs belong to Sessions. */
  private scope(sessionId?: string): string | undefined {
    return this.link.capabilities.sessionScoped ? sessionId : undefined;
  }

  /** A draft's pages, handed to the Session it became — on a machine, `machineId`'s. */
  adoptSession(fromSessionId: string, sessionId: string, machineId?: string): void {
    const moved = this.tabs.adoptSession(fromSessionId, sessionId, machineId);
    this.deps.publish({ type: "builtin_browser_session", fromSessionId, sessionId });
    this.schedulePublish();
    // The machine's agents can drive them now: its channel tells the machine they are its.
    for (const tabId of moved) this.tellMachineTab(tabId);
  }

  private resolve(tab: string, sessionId?: string): number {
    const scope = this.scope(sessionId);
    if (tab === "active") {
      // A turn's own tab, whichever one the user brought to the front since.
      const pinned = sessionId === undefined ? null : this.leases.pinned(sessionId);
      if (
        pinned !== null &&
        this.tabs.has(pinned) &&
        (scope === undefined || this.tabs.get(pinned)?.sessionId === scope)
      ) {
        return pinned;
      }
      const id = this.tabs.activeFor(scope);
      if (id === null) {
        throw new HttpError(404, "no_tab", `No tab is open in ${browserLabel(this.backend)}.`);
      }
      return id;
    }
    const id = /^\d{1,15}$/.test(tab) ? Number(tab) : Number.NaN;
    if (!this.tabs.has(id) || (scope !== undefined && this.tabs.get(id)?.sessionId !== scope)) {
      if (this.released.has(id)) throw tabReleasedError(id);
      throw new HttpError(
        404,
        "no_such_tab",
        `Tab ${tab} is not open in ${browserLabel(this.backend)}.`,
      );
    }
    return id;
  }

  private tabOrThrow(tabId: number): BuiltinBrowserTab {
    const tab = this.tabs.get(tabId);
    if (tab === undefined) {
      if (this.released.has(tabId)) throw tabReleasedError(tabId);
      throw new HttpError(
        404,
        "no_such_tab",
        `Tab ${tabId} is not open in ${browserLabel(this.backend)}.`,
      );
    }
    return tab;
  }

  /** The page a new tab opens: the address it was given, else the homepage, else the blank page. */
  private async newTabUrl(raw: unknown): Promise<string> {
    if (raw !== undefined && raw !== null && raw !== "") return this.deps.url(raw, false);
    return (await this.deps.homepage()) ?? "about:blank";
  }

  /**
   * One agent action on one tab: made active, running unthrottled and announced busy while it
   * runs. A tab whose page crashed answers `tab_crashed` at once, and so does an action whose
   * page crashed under it, whatever error that left behind; one the user took back while it ran
   * answers `tab_released`.
   */
  private async act<T>(
    tab: string,
    action: BuiltinBrowserAction,
    sessionId: string | undefined,
    run: (tabId: number, actions: BrowserActions) => Promise<T>,
  ): Promise<T> {
    await this.ready();
    if (sessionId !== undefined) this.refuseWhileUserHolds(sessionId);
    const tabId = this.resolve(tab, sessionId);
    const crashed = this.tabs.get(tabId)?.crashed;
    if (crashed !== undefined) throw tabCrashedError(tabId, crashed);
    // An agent named a user's page by its id: from now on it is the agents' tab like any other.
    // A Session names the agent; the user's own changes (the page size) name none.
    if (sessionId !== undefined && this.tabs.agentUses(tabId)) this.schedulePublish();
    if (this.tabs.activate(tabId)) this.schedulePublish();
    // An agent's action (it names its Session) holds the Session's turn lease.
    if (sessionId !== undefined) this.leases.begin(sessionId, tabId);
    this.activity(tabId, action, sessionId, 1);
    try {
      if (action !== "resize") await this.viewports.reassert(tabId);
      // A debugger attached again since (the user's Chrome) lost the block with its session. The
      // shell's debugger stays attached to its pages, so the built-in browser's block stands.
      if (this.link.capabilities.createsTabs) await this.gate?.reassert(tabId);
      return await run(tabId, this.actions);
    } catch (err) {
      if (this.released.has(tabId)) throw tabReleasedError(tabId);
      // The far side no longer has it: the registry catches up rather than waiting for the event.
      if (err instanceof HttpError && err.code === "no_such_tab" && this.tabs.remove(tabId)) {
        this.schedulePublish();
      }
      const crashedNow = this.tabs.get(tabId)?.crashed;
      if (crashedNow !== undefined) throw tabCrashedError(tabId, crashedNow);
      throw err;
    } finally {
      this.activity(tabId, action, sessionId, -1);
      if (sessionId !== undefined) this.leases.finish(sessionId);
      this.gate?.settle(tabId);
    }
  }

  private activity(
    tabId: number,
    action: BuiltinBrowserAction,
    sessionId: string | undefined,
    delta: 1 | -1,
  ): void {
    if (delta > 0) this.lastAction.set(tabId, action);
    const entry = this.inflight.get(tabId) ?? { count: 0 };
    entry.count += delta;
    if (delta > 0) entry.action = action;
    if (delta > 0 && sessionId !== undefined) entry.sessionId = sessionId;
    if (entry.count > 0) this.inflight.set(tabId, entry);
    else this.inflight.delete(tabId);
    if (delta < 0) this.actedAt.set(tabId, this.now());
    // Before the action's first command: the port keeps order, so the page is at full speed
    // by the time the action reaches it.
    this.syncThrottle();
    this.deps.publish({
      type: "builtin_browser_activity",
      tabId,
      busy: entry.count > 0,
      action,
      ...(sessionId !== undefined ? { sessionId } : {}),
    });
    // A hub shows the agent at work in its own window, and keeps the page at full speed meanwhile.
    // Sent before the action's first command: the socket keeps order.
    if (this.link.capabilities.hearsActivity && (delta > 0 || entry.count === 0)) {
      this.link
        .request({
          op: "activity",
          tabId,
          busy: entry.count > 0,
          action,
          ...(sessionId !== undefined ? { sessionId } : {}),
        })
        .catch(() => undefined);
    }
  }

  private requestOpen(opts: {
    url: string;
    activate: boolean;
    userPage?: boolean;
    openerTabId?: number;
    sessionId?: string;
    machineId?: string;
    partition?: string | undefined;
  }): OpenRequest {
    // A popup starts at its opener's page size.
    const viewport =
      opts.openerTabId !== undefined ? this.tabs.get(opts.openerTabId)?.viewport : undefined;
    const request = this.tabs.createOpen({
      url: opts.url,
      partition: opts.partition ?? "persist:penguin-browser",
      activate: opts.activate,
      ...(opts.userPage === true ? { userPage: true } : {}),
      ...(opts.sessionId !== undefined ? { sessionId: opts.sessionId } : {}),
      ...(opts.machineId !== undefined ? { machineId: opts.machineId } : {}),
      ...(opts.openerTabId !== undefined ? { openerTabId: opts.openerTabId } : {}),
      ...(viewport !== undefined ? { viewport } : {}),
    });
    this.deps.publish({
      type: "builtin_browser_open",
      partition: opts.partition ?? "persist:penguin-browser",
      requestId: request.requestId,
      url: opts.url,
      activate: opts.activate,
      ...(opts.openerTabId !== undefined ? { openerTabId: opts.openerTabId } : {}),
      ...(opts.sessionId !== undefined ? { sessionId: opts.sessionId } : {}),
    });
    return request;
  }

  /**
   * A popup, or "Open link in new tab" (built-in: the extension adopts a driven tab's popups
   * itself and announces them as tabs). Ownership and storage come from the opener even when
   * no agent action is running. A page gets at most POPUP_LIMIT tabs in any POPUP_WINDOW_MS, and none
   * while the browser holds MAX_TABS: one looping on window.open would otherwise open tabs
   * without end. What goes over is dropped, with a log line.
   */
  private openFromPage(event: { url: string; openerTabId: number; background?: boolean }): void {
    const now = this.now();
    const recent = (this.popups.get(event.openerTabId) ?? []).filter(
      (at) => now - at < POPUP_WINDOW_MS,
    );
    const limit = this.deps.maxOpen?.() ?? MAX_TABS;
    const full = this.tabsHeld() >= limit;
    if (full || recent.length >= POPUP_LIMIT) {
      this.popups.set(event.openerTabId, recent);
      this.deps.log(
        `builtin browser: dropped a popup of tab ${event.openerTabId}: ${
          full ? `the browser holds ${limit} tabs` : `more than ${POPUP_LIMIT} in 5 s`
        }`,
      );
      return;
    }
    this.popups.set(event.openerTabId, [...recent, now]);
    const opener = this.tabs.get(event.openerTabId);
    const sessionId = opener?.sessionId;
    // A machine's page opens its popups for the same machine's Session.
    const machineId = opener?.machineId;
    this.requestOpen({
      url: event.url,
      partition: opener?.partition,
      activate: event.background !== true,
      openerTabId: event.openerTabId,
      ...(sessionId !== undefined ? { sessionId } : {}),
      ...(sessionId !== undefined && machineId !== undefined ? { machineId } : {}),
    });
  }

  /**
   * A tab as the far side reported it. Only a hub names the Session a tab belongs to, and the
   * registry takes that as its owner; from the shell or an extension the field is not theirs to set.
   */
  private fromFarSide(tab: BuiltinBrowserTab): BuiltinBrowserTab {
    const hub = this.link.capabilities.createsTabs && this.link.capabilities.sessionScoped;
    const { sessionId, ...rest } = tab;
    if (!hub || sessionId === undefined) return rest;
    this.tabs.own(tab.id, sessionId);
    return tab;
  }

  /** The tabs open, and those on their way (asked of a window, not yet claimed). */
  private tabsHeld(): number {
    return this.tabs.list().length + this.tabs.pendingOpens();
  }

  /** The per-tab state of a tab that is gone. */
  private forget(tabId: number): void {
    this.inflight.delete(tabId);
    this.popups.delete(tabId);
    this.actedAt.delete(tabId);
    this.lastAction.delete(tabId);
    this.gate?.forget(tabId);
    this.leases.dropTab(tabId);
  }

  /** One link event. Never throws: a failure is logged, and the next event starts clean. */
  private onLinkEvent(event: DesktopBrowserEvent): void {
    try {
      this.applyLinkEvent(event);
    } catch (err) {
      const side = !this.link.capabilities.createsTabs
        ? "builtin browser: the shell's"
        : this.link.capabilities.hearsActivity
          ? "hub browser: the hub's"
          : "chrome browser: the extension's";
      this.deps.log(`${side} '${event.kind}' event failed: ${messageOf(err)}`);
    }
  }

  private applyLinkEvent(event: DesktopBrowserEvent): void {
    switch (event.kind) {
      case "tab": {
        const previous = this.tabs.upsert(this.fromFarSide(event.tab));
        this.released.delete(event.tab.id);
        if (previous === undefined) {
          // A new tab loads at full speed for the grace period, whoever opened it.
          if (!this.actedAt.has(event.tab.id)) this.actedAt.set(event.tab.id, this.now());
          this.syncThrottle();
        }
        this.deps.history?.observe(previous, event.tab);
        this.schedulePublish();
        break;
      }
      case "tab-closed":
        if (this.tabs.remove(event.tabId)) this.schedulePublish();
        this.released.delete(event.tabId);
        this.forget(event.tabId);
        this.driver.forgetTab(event.tabId);
        this.syncThrottle();
        break;
      case "tab-released":
        this.deps.log(`chrome browser: tab ${event.tabId} was released (${event.reason})`);
        this.released.delete(event.tabId);
        this.released.set(event.tabId, event.reason);
        for (const id of this.released.keys()) {
          if (this.released.size <= RELEASED_KEPT) break;
          this.released.delete(id);
        }
        if (this.tabs.remove(event.tabId)) this.schedulePublish();
        this.popups.delete(event.tabId);
        this.actedAt.delete(event.tabId);
        this.gate?.forget(event.tabId);
        this.leases.dropTab(event.tabId);
        break;
      case "tab-crashed":
        this.deps.log(
          `builtin browser: tab ${event.tabId}'s page crashed (${event.reason}, exit code ${event.exitCode})`,
        );
        if (this.tabs.markCrashed(event.tabId, event.reason)) this.schedulePublish();
        break;
      case "metrics":
        if (this.link.capabilities.throttles) this.measure(event.tabs, event.totalKB);
        break;
      case "open-request":
        if (!this.link.capabilities.createsTabs && isWebUrl(event.url)) this.openFromPage(event);
        break;
      case "cdp-event":
        // An action's own subscription (driver.onCdpEvent); nothing for the registry.
        break;
      case "control":
        // The shell's guests are taken over in this server's windows, never by the shell.
        if (this.link.capabilities.createsTabs) this.userControl(event.tabId, event.to);
        break;
    }
    // An event proves the shell speaks the protocol. A link that has not shaken hands yet (a
    // server that started under a running window) does it now, and learns the other tabs.
    if (!this.link.capabilities.createsTabs && !this.link.connected) void this.link.handshake(true);
  }

  private async refreshTabs(): Promise<void> {
    const answer = (await this.link.request({ op: "tabs" }, this.timing.tabsTimeoutMs)) as {
      tabs?: unknown;
    } | null;
    const tabs = Array.isArray(answer?.tabs)
      ? answer.tabs
          .map(parseTab)
          .filter((tab): tab is BuiltinBrowserTab => tab !== null)
          .map((tab) => this.fromFarSide(tab))
      : [];
    if (this.tabs.replaceAll(tabs)) this.schedulePublish();
    // A shell met again (a new generation, a restarted server) is told afresh which tabs to throttle.
    this.throttleSent = null;
    this.syncThrottle();
  }

  /** A measurement from the shell: judged (load.ts), kept for the status, and sent to the windows. */
  private measure(
    measured: { tabId: number; memoryKB: number; cpuPercent: number }[],
    totalKB: number,
  ) {
    const open = new Set(this.tabs.ids());
    const read =
      this.deps.systemMemory ?? (() => ({ freeBytes: os.freemem(), totalBytes: os.totalmem() }));
    const { freeBytes, totalBytes } = read();
    const system = systemMemory(this.deps.platform ?? process.platform, freeBytes, totalBytes);
    this.measured = assessLoad(
      {
        at: this.now(),
        tabs: measured.filter((tab) => open.has(tab.tabId)),
        totalKB,
        ...(system !== undefined ? { system } : {}),
        tabCount: open.size,
      },
      this.measured?.warnings ?? [],
    );
    this.deps.publish({ type: "builtin_browser_metrics", metrics: this.measured });
  }

  /**
   * Tells the shell which tabs may be throttled while out of sight: every open tab but the one on
   * screen and those an agent is acting in or acted in within the grace period (new tabs
   * included). Sent only when the list changes, and re-checked when the earliest grace runs out.
   * A shell too old for the command leaves every tab at full speed, as before; a link that does
   * not throttle (chrome) is never told.
   */
  private syncThrottle(): void {
    const link = this.link;
    if (!link.capabilities.throttles) return;
    if (!link.connected || this.throttleUnsupported || this.disposed) return;
    const now = this.now();
    const grace = this.timing.throttleGraceMs;
    let recheckAt = Number.POSITIVE_INFINITY;
    const throttled: number[] = [];
    for (const id of this.tabs.ids()) {
      if (id === this.onScreen || this.inflight.has(id) || this.leases.ofTab(id)) continue;
      const acted = this.actedAt.get(id);
      if (acted !== undefined && now - acted < grace) {
        recheckAt = Math.min(recheckAt, acted + grace);
        continue;
      }
      throttled.push(id);
    }
    if (this.throttleTimer !== null) clearTimeout(this.throttleTimer);
    this.throttleTimer = null;
    if (recheckAt !== Number.POSITIVE_INFINITY) {
      this.throttleTimer = setTimeout(() => {
        this.throttleTimer = null;
        this.syncThrottle();
      }, recheckAt - now);
      this.throttleTimer.unref?.();
    }
    throttled.sort((a, b) => a - b);
    const key = throttled.join(",");
    if (key === this.throttleSent) return;
    this.throttleSent = key;
    link
      .request({ op: "throttle", tabIds: throttled }, THROTTLE_TIMEOUT_MS)
      .catch((err: unknown) => {
        if (
          err instanceof BrowserLinkError &&
          err.kind === "refused" &&
          err.message === "unknown_op"
        ) {
          this.throttleUnsupported = true;
          return;
        }
        // Told again with the next change.
        if (this.throttleSent === key) this.throttleSent = null;
      });
  }

  /** The tab list to the windows, once per burst of changes, and only when it differs from the last one sent. */
  private schedulePublish(): void {
    if (this.publishTimer !== null || this.disposed) return;
    this.publishTimer = setTimeout(() => {
      this.publishTimer = null;
      if (this.disposed) return;
      const tabs = this.tabs.list();
      const activeTabId = this.tabs.activeTabId;
      const snapshot = JSON.stringify({ tabs, activeTabId });
      if (snapshot === this.published) return;
      this.published = snapshot;
      try {
        this.deps.publish({
          type: "builtin_browser_tabs",
          tabs,
          activeTabId,
          backend: this.backend,
        });
      } catch (err) {
        this.published = null;
        this.deps.log(`${this.backend} browser: the tab list could not be sent: ${messageOf(err)}`);
      }
    }, this.timing.publishDelayMs);
  }
}

/**
 * Raw CDP methods every backend refuses, because the page could tell from them that it is being
 * driven: with the Runtime, Console or Log domain on, the browser serializes the page's console
 * messages, which a page can detect; a binding is a function on the page's window; and with the
 * Debugger on, a page's `debugger` statement stops it with nobody to resume it. Raw CDP has no
 * use for them: their events never reach the agent.
 */
const TELLTALE_METHODS = new Set([
  "Runtime.enable",
  "Runtime.addBinding",
  "Console.enable",
  "Log.enable",
  "Debugger.enable",
]);

/** Whether a raw CDP method would leave a trace the page can see (TELLTALE_METHODS). */
export function telltaleCdpMethod(method: string): boolean {
  return TELLTALE_METHODS.has(method);
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
