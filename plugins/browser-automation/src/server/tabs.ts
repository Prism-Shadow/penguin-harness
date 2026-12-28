/**
 * The built-in browser's tab registry: what the shell reports (its `tab` / `tab-closed` events,
 * and the full list it answers after each handshake), which tab is active, and the tabs that
 * were asked for but do not exist yet.
 *
 * The shell is the truth about which guests exist; this is its reflection plus two facts the
 * shell does not have. The active tab is the last one the agent used or the user focused, and
 * falls back to the most recently created one. An open request is a tab the server asked the
 * Web App to create (POST /tabs, or a popup the shell turned into a request): the page creates
 * the <webview>, learns its webContents id, and claims the request with it — the first claim
 * wins, and a second window's claim is a duplicate it should remove.
 *
 * A tab's fixed page size (`viewport`, set by `resize`) is another fact the far side does not
 * report: it is kept here beside the tab and laid over what the shell or the extension says, so
 * every tab list carries it, and it goes with the tab. A popup's request carries its opener's.
 *
 * So is a user's page (`userPage`): a tab the user opened from a link in the conversation. It may
 * be the tab on screen, but it is never a Session's active tab — the one an agent's command
 * without a tab id acts on — until an agent acts on it by its id (`agentUses`).
 */
import { randomUUID } from "node:crypto";
import type { BuiltinBrowserTab, BuiltinBrowserViewport } from "@prismshadow/penguin-server/api";

/** How long an unclaimed open request stays claimable. */
const OPEN_REQUEST_TTL_MS = 60_000;

export interface OpenRequest {
  requestId: string;
  url: string;
  /** Whether the tab becomes the active one once it exists. */
  activate: boolean;
  /** The tab whose popup (or "Open link in new tab") this is. */
  openerTabId?: number;
  /** The user opened it from a link in the conversation: the tab is a user's page. */
  userPage?: true;
  sessionId?: string;
  /** The machine `sessionId` lives on, for a page a machine's Session owns (through its channel). */
  machineId?: string;
  partition?: string;
  /** The page size the tab starts with: its opener's. */
  viewport?: BuiltinBrowserViewport;
  createdAt: number;
  /** The tab that claimed it; null until then. */
  claimedTabId: number | null;
}

interface OpenState extends OpenRequest {
  waiters: Set<(tabId: number | null) => void>;
}

export type ClaimOutcome = "claimed" | "duplicate" | "unknown";

/**
 * Whether a tab is past its initial empty document: its first page committed (the shell reports
 * no address before that), or its first load ended without one.
 */
function firstPageStarted(tab: BuiltinBrowserTab): boolean {
  return tab.url !== "" || !tab.loading;
}

export class TabRegistry {
  /** In creation order: the last entry is the most recently created tab. */
  private tabs = new Map<number, BuiltinBrowserTab>();
  private active: number | null = null;
  private readonly partitions = new Map<number, string>();
  private readonly owners = new Map<number, string>();
  private readonly viewports = new Map<number, BuiltinBrowserViewport>();
  /** For a page a machine's Session owns: that machine (its Session is in `owners`). */
  private readonly machines = new Map<number, string>();
  private readonly activeBySession = new Map<string, number>();
  /** The users' pages (see the module doc). */
  private readonly userPages = new Set<number>();
  /** A tab activated before the shell reported it. */
  private pendingActive: number | null = null;
  private readonly opens = new Map<string, OpenState>();
  private readonly claimedBeforeTab = new Set<number>();
  private readonly closeWaiters = new Map<number, Set<() => void>>();
  private readonly firstPageWaiters = new Map<number, Set<(started: boolean) => void>>();
  private readonly timers = new Set<NodeJS.Timeout>();

  constructor(private readonly now: () => number = Date.now) {}

  list(sessionId?: string): BuiltinBrowserTab[] {
    return [...this.tabs.values()].filter(
      (tab) => sessionId === undefined || tab.sessionId === sessionId,
    );
  }

  /**
   * The tab `active` names: without a Session, the active tab; for a Session, the one of its
   * tabs last used or focused, else its newest, never a user's page.
   */
  activeFor(sessionId?: string): number | null {
    if (sessionId === undefined) return this.activeTabId;
    const id = this.activeBySession.get(sessionId);
    if (id !== undefined && this.tabs.get(id)?.sessionId === sessionId) return id;
    return this.list(sessionId).findLast((tab) => !this.userPages.has(tab.id))?.id ?? null;
  }

  /**
   * An agent acts on a tab by its id: a user's page stops being one, and becomes the Session's
   * active tab like any other. True when that changed the tab.
   */
  agentUses(id: number): boolean {
    if (!this.userPages.delete(id)) return false;
    const tab = this.tabs.get(id);
    if (tab !== undefined) this.tabs.set(id, this.owned(tab));
    return true;
  }

  /**
   * The Session that owns a tab from now on: one a hub names (on a machine), or a machine's
   * Session a page was opened for (on the hub; `machineId` names that machine).
   */
  own(id: number, sessionId: string, machineId?: string): void {
    this.owners.set(id, sessionId);
    if (machineId !== undefined) this.machines.set(id, machineId);
    const tab = this.tabs.get(id);
    if (tab !== undefined) this.tabs.set(id, this.owned(tab));
  }

  /**
   * Transfer existing pages and pending popups without recreating their guests. A draft that
   * became a Session on a machine names that machine: its pages are held for that machine's
   * Session from now on. Returns the pages moved.
   */
  adoptSession(fromSessionId: string, sessionId: string, machineId?: string): number[] {
    if (fromSessionId === sessionId) return [];
    const active = this.activeFor(fromSessionId);
    const targetActive = this.activeFor(sessionId);
    const moved: number[] = [];
    for (const [id, owner] of this.owners) {
      if (owner !== fromSessionId) continue;
      this.owners.set(id, sessionId);
      if (machineId !== undefined) this.machines.set(id, machineId);
      moved.push(id);
      const tab = this.tabs.get(id);
      if (tab) this.tabs.set(id, this.owned(tab));
    }
    for (const open of this.opens.values()) {
      if (open.sessionId !== fromSessionId) continue;
      open.sessionId = sessionId;
      if (machineId !== undefined) open.machineId = machineId;
    }
    this.activeBySession.delete(fromSessionId);
    if (targetActive === null && active !== null) this.activeBySession.set(sessionId, active);
    return moved;
  }

  private owned(tab: BuiltinBrowserTab): BuiltinBrowserTab {
    const sessionId = this.owners.get(tab.id);
    const machineId = this.machines.get(tab.id);
    const partition = this.partitions.get(tab.id);
    const viewport = this.viewports.get(tab.id);
    const { viewport: _reported, userPage: _flag, ...reported } = tab;
    return {
      ...reported,
      ...(sessionId === undefined ? {} : { sessionId }),
      ...(machineId === undefined ? {} : { machineId }),
      ...(partition === undefined ? {} : { partition }),
      ...(viewport === undefined ? {} : { viewport }),
      ...(this.userPages.has(tab.id) ? { userPage: true as const } : {}),
    };
  }

  /**
   * Gives an open tab a fixed page size, or none (null: it fits the panel again). True when that
   * changed the tab; a tab that is not open is left alone.
   */
  setViewport(id: number, viewport: BuiltinBrowserViewport | null): boolean {
    const tab = this.tabs.get(id);
    if (tab === undefined) return false;
    const before = JSON.stringify(this.viewports.get(id) ?? null);
    if (viewport === null) this.viewports.delete(id);
    else this.viewports.set(id, viewport);
    if (JSON.stringify(viewport) === before) return false;
    this.tabs.set(id, this.owned(tab));
    return true;
  }

  /** A Session's active tab follows its tabs brought to the front, except the users' pages. */
  private rememberActive(id: number): void {
    const owner = this.owners.get(id);
    if (owner !== undefined && !this.userPages.has(id)) this.activeBySession.set(owner, id);
  }

  ids(): number[] {
    return [...this.tabs.keys()];
  }

  get(id: number): BuiltinBrowserTab | undefined {
    return this.tabs.get(id);
  }

  has(id: number): boolean {
    return this.tabs.has(id);
  }

  /** The active tab: the last one used or focused while it is open, else the newest, else none. */
  get activeTabId(): number | null {
    if (this.active !== null && this.tabs.has(this.active)) return this.active;
    let newest: number | null = null;
    for (const id of this.tabs.keys()) newest = id;
    return newest;
  }

  /**
   * Makes a tab the active one; true when the active tab changed. A tab the shell has not
   * reported yet (a claim can overtake the tab's first event) becomes active once it is.
   */
  activate(id: number): boolean {
    if (!this.tabs.has(id)) {
      this.pendingActive = id;
      return false;
    }
    this.pendingActive = null;
    const before = this.activeTabId;
    this.active = id;
    this.rememberActive(id);
    return before !== id;
  }

  /** Applies one `tab` event; returns the tab as it was before (undefined for a new one). */
  upsert(tab: BuiltinBrowserTab): BuiltinBrowserTab | undefined {
    const previous = this.tabs.get(tab.id);
    this.claimedBeforeTab.delete(tab.id);
    this.tabs.set(tab.id, this.owned(tab));
    if (this.pendingActive === tab.id) {
      this.active = tab.id;
      this.rememberActive(tab.id);
      this.pendingActive = null;
    }
    if (firstPageStarted(tab)) this.settleFirstPage(tab.id, true);
    return previous;
  }

  /**
   * Applies a `tab-crashed` event: the tab stays, marked with why its page is gone, until the
   * shell reports it reloaded. True when that changed the tab.
   */
  markCrashed(id: number, reason: string): boolean {
    const tab = this.tabs.get(id);
    if (tab === undefined || (tab.crashed === reason && !tab.loading)) return false;
    this.tabs.set(id, { ...tab, loading: false, crashed: reason });
    this.settleFirstPage(id, true);
    return true;
  }

  /** Applies a `tab-closed` event; true when the tab was known. */
  remove(id: number): boolean {
    this.claimedBeforeTab.delete(id);
    const known = this.tabs.delete(id);
    this.forgetOwner(id);
    if (this.active === id) this.active = null;
    this.settleClose(id);
    this.settleFirstPage(id, true);
    return known;
  }

  /**
   * Replaces the registry with the shell's full list, keeping the order tabs were first seen in
   * and the active tab while it is still open. Returns whether anything changed.
   */
  replaceAll(tabs: readonly BuiltinBrowserTab[]): boolean {
    const incoming = new Map(tabs.map((tab) => [tab.id, this.owned(tab)]));
    const next = new Map<number, BuiltinBrowserTab>();
    for (const id of this.tabs.keys()) {
      const tab = incoming.get(id);
      if (tab !== undefined) next.set(id, tab);
    }
    for (const [id, tab] of incoming) if (!next.has(id)) next.set(id, tab);
    const changed =
      next.size !== this.tabs.size ||
      [...next].some(([id, tab]) => JSON.stringify(this.tabs.get(id)) !== JSON.stringify(tab));
    const gone = [...this.tabs.keys()].filter((id) => !next.has(id));
    this.tabs = next;
    for (const id of this.claimedBeforeTab) if (next.has(id)) this.claimedBeforeTab.delete(id);
    if (this.pendingActive !== null && next.has(this.pendingActive)) {
      this.active = this.pendingActive;
      this.rememberActive(this.pendingActive);
      this.pendingActive = null;
    }
    if (this.active !== null && !next.has(this.active)) this.active = null;
    for (const id of gone) {
      this.forgetOwner(id);
      this.settleClose(id);
    }
    for (const id of [...this.firstPageWaiters.keys()]) {
      const tab = next.get(id);
      if (tab === undefined ? gone.includes(id) : firstPageStarted(tab)) {
        this.settleFirstPage(id, true);
      }
    }
    return changed;
  }

  /** Resolves true once the tab is gone (at once when it already is), false after `timeoutMs`. */
  waitForClose(id: number, timeoutMs: number): Promise<boolean> {
    if (!this.tabs.has(id)) return Promise.resolve(true);
    return new Promise((resolve) => {
      const waiters = this.closeWaiters.get(id) ?? new Set<() => void>();
      this.closeWaiters.set(id, waiters);
      const timer = this.timer(() => {
        waiters.delete(done);
        resolve(false);
      }, timeoutMs);
      const done = () => {
        this.clearTimer(timer);
        resolve(true);
      };
      waiters.add(done);
    });
  }

  /**
   * Resolves true once a new tab's first page has committed, or its first load ended without
   * one; at once when that already happened; false after `timeoutMs`. Until then the tab shows
   * its initial empty document, which reads as fully loaded, so a wait for the page to load has
   * to start after this. A tab not reported yet (a claim can overtake its first event) is waited
   * for, and one that closes ends the wait.
   */
  waitForFirstPage(id: number, timeoutMs: number): Promise<boolean> {
    const tab = this.tabs.get(id);
    if (tab !== undefined && firstPageStarted(tab)) return Promise.resolve(true);
    return new Promise((resolve) => {
      const waiters = this.firstPageWaiters.get(id) ?? new Set<(started: boolean) => void>();
      this.firstPageWaiters.set(id, waiters);
      const timer = this.timer(() => {
        waiters.delete(done);
        if (waiters.size === 0) this.firstPageWaiters.delete(id);
        resolve(false);
      }, timeoutMs);
      const done = (started: boolean) => {
        this.clearTimer(timer);
        resolve(started);
      };
      waiters.add(done);
    });
  }

  // --- open requests ---------------------------------------------------------

  /** Records a tab the Web App is about to be asked to create. */
  createOpen(opts: {
    url: string;
    activate: boolean;
    userPage?: boolean;
    openerTabId?: number;
    sessionId?: string;
    machineId?: string;
    partition?: string;
    viewport?: BuiltinBrowserViewport;
  }): OpenRequest {
    this.prune();
    const state: OpenState = {
      requestId: randomUUID(),
      url: opts.url,
      activate: opts.activate,
      ...(opts.userPage === true ? { userPage: true as const } : {}),
      ...(opts.openerTabId !== undefined ? { openerTabId: opts.openerTabId } : {}),
      ...(opts.sessionId !== undefined ? { sessionId: opts.sessionId } : {}),
      ...(opts.machineId !== undefined ? { machineId: opts.machineId } : {}),
      ...(opts.partition !== undefined ? { partition: opts.partition } : {}),
      ...(opts.viewport !== undefined ? { viewport: opts.viewport } : {}),
      createdAt: this.now(),
      claimedTabId: null,
      waiters: new Set(),
    };
    this.opens.set(state.requestId, state);
    return this.snapshot(state);
  }

  /**
   * Correlates a created <webview> with the request it was created for. The first claim wins;
   * the same claim again is harmless; another tab's claim of a taken request is a duplicate,
   * and so is a claim of a request that expired or never existed.
   */
  claim(requestId: string, tabId: number): ClaimOutcome {
    this.prune();
    const state = this.opens.get(requestId);
    if (state === undefined) return "unknown";
    if (state.claimedTabId !== null) return state.claimedTabId === tabId ? "claimed" : "duplicate";
    state.claimedTabId = tabId;
    if (!this.tabs.has(tabId)) this.claimedBeforeTab.add(tabId);
    if (state.partition !== undefined) this.partitions.set(tabId, state.partition);
    if (state.viewport !== undefined) this.viewports.set(tabId, state.viewport);
    if (state.userPage === true) this.userPages.add(tabId);
    if (state.sessionId !== undefined) {
      this.owners.set(tabId, state.sessionId);
      if (state.machineId !== undefined) this.machines.set(tabId, state.machineId);
      if (state.activate) this.rememberActive(tabId);
    }
    const tab = this.tabs.get(tabId);
    if (tab !== undefined) this.tabs.set(tabId, this.owned(tab));
    for (const waiter of state.waiters) waiter(tabId);
    state.waiters.clear();
    return "claimed";
  }

  /** The claiming tab's id, or null when nobody claims the request within `timeoutMs`. */
  waitForClaim(requestId: string, timeoutMs: number): Promise<number | null> {
    const state = this.opens.get(requestId);
    if (state === undefined) return Promise.resolve(null);
    if (state.claimedTabId !== null) return Promise.resolve(state.claimedTabId);
    return new Promise((resolve) => {
      const timer = this.timer(() => {
        state.waiters.delete(done);
        resolve(null);
      }, timeoutMs);
      const done = (tabId: number | null) => {
        this.clearTimer(timer);
        resolve(tabId);
      };
      state.waiters.add(done);
    });
  }

  /** Release a failed explicit open; a late guest is rejected by the normal claim protocol. */
  cancelUnclaimed(requestId: string): void {
    const state = this.opens.get(requestId);
    if (!state || state.claimedTabId !== null) return;
    this.opens.delete(requestId);
    for (const waiter of state.waiters) waiter(null);
    state.waiters.clear();
  }

  /** Slots reserved until the native registry lists the guest or reports its closure. */
  pendingOpens(): number {
    this.prune();
    let pending = this.claimedBeforeTab.size;
    for (const state of this.opens.values()) if (state.claimedTabId === null) pending += 1;
    return pending;
  }

  /** One open request as it stands, or undefined once it expired. */
  openRequest(requestId: string): OpenRequest | undefined {
    const state = this.opens.get(requestId);
    return state === undefined ? undefined : this.snapshot(state);
  }

  /** The requests `openerTabId` made since `since` (its popups during one call). */
  opensFrom(openerTabId: number, since: number): OpenRequest[] {
    return [...this.opens.values()]
      .filter((state) => state.openerTabId === openerTabId && state.createdAt >= since)
      .map((state) => this.snapshot(state));
  }

  /** Settles every waiter (claims with null, closes with false) and stops the timers. */
  dispose(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    for (const state of this.opens.values()) {
      for (const waiter of state.waiters) waiter(null);
      state.waiters.clear();
    }
    this.closeWaiters.clear();
    for (const id of [...this.firstPageWaiters.keys()]) this.settleFirstPage(id, false);
  }

  private forgetOwner(id: number): void {
    const owner = this.owners.get(id);
    if (owner !== undefined && this.activeBySession.get(owner) === id)
      this.activeBySession.delete(owner);
    this.owners.delete(id);
    this.machines.delete(id);
    this.partitions.delete(id);
    this.viewports.delete(id);
    this.userPages.delete(id);
  }

  private settleFirstPage(id: number, started: boolean): void {
    const waiters = this.firstPageWaiters.get(id);
    if (waiters === undefined) return;
    this.firstPageWaiters.delete(id);
    for (const waiter of waiters) waiter(started);
  }

  private settleClose(id: number): void {
    const waiters = this.closeWaiters.get(id);
    if (waiters === undefined) return;
    this.closeWaiters.delete(id);
    for (const waiter of waiters) waiter();
  }

  private prune(): void {
    const cutoff = this.now() - OPEN_REQUEST_TTL_MS;
    for (const [id, state] of this.opens) {
      if (state.createdAt < cutoff && state.waiters.size === 0) {
        if (state.claimedTabId !== null) this.claimedBeforeTab.delete(state.claimedTabId);
        this.opens.delete(id);
      }
    }
  }

  private snapshot(state: OpenState): OpenRequest {
    const { waiters: _waiters, ...request } = state;
    return request;
  }

  private timer(fn: () => void, ms: number): NodeJS.Timeout {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      fn();
    }, ms);
    this.timers.add(timer);
    return timer;
  }

  private clearTimer(timer: NodeJS.Timeout): void {
    clearTimeout(timer);
    this.timers.delete(timer);
  }
}
