/**
 * The agent browser as the routes drive it: one object per platform generation that owns the
 * backends — the desktop's built-in browser (a runtime over the shell link, when this server is
 * the shell's child) and the users' own Chromes (the extension hub) — plus the built-in
 * browser's history, settings and import.
 *
 * Every call names an actor, and the actor's backend decides which runtime answers it: the
 * backend the user chose (`ui_prefs.browserBackend`, through PUT /backend), else built-in for an
 * admin on the desktop and chrome everywhere else. A server with no shell offers only chrome. No
 * call ever falls back from one backend to the other: an unavailable backend says why.
 *
 * - Built-in: admins only (the desktop window and the agents' admin token). Availability comes
 *   first: no port means this server is not the shell's child (`not_desktop`), an unanswered
 *   hello a shell too old to host the browser (`shell_unsupported`), and an open nobody claims
 *   no window to put the tab in (`no_window`).
 * - Chrome: any signed-in user, their own Chrome only, unless the admin switched it off
 *   (`extension_disabled`). No paired extension is `extension_not_paired`, a paired one not
 *   connected now `extension_disconnected`.
 *
 * Import, history and clearing data belong to the built-in browser: on chrome they answer 405
 * `not_supported` (Chrome keeps its own). The import may read through the user's connected
 * extension, though: it hands over its Chrome's cookies once the user allows it in Chrome.
 *
 * A machine (a server another one started as its machine, `machine`) has no browser of its own
 * and offers no Chrome pairing: a Session there uses the person's own browser on the server that
 * added it (the hub), which that server relays over the channel it opens to this one
 * (hub-link.ts, hub-ws.ts). An admin's calls go to that relay; while no hub is connected they
 * answer `hub_disconnected`. A server without a shell that was not started as a machine becomes
 * one when a hub connects, for its admins: its members keep their own Chrome.
 */
import { createHash } from "node:crypto";
import type {
  BrowserBackend,
  BrowserBackendInfo,
  BrowserBackendResponse,
  BrowserLinks,
  BrowserLinksResponse,
  BrowserUserInputResponse,
  BuiltinBrowserExecResult,
  BuiltinBrowserHistoryEntry,
  BuiltinBrowserImportNote,
  BuiltinBrowserImportRequest,
  BuiltinBrowserImportResult,
  BuiltinBrowserImportSource,
  BuiltinBrowserImportSourcesResponse,
  BuiltinBrowserLease,
  BuiltinBrowserScanResult,
  BuiltinBrowserScreenshot,
  BuiltinBrowserServerEvent,
  BuiltinBrowserSettings,
  BuiltinBrowserStatus,
  BuiltinBrowserTab,
  BuiltinBrowserTabsResponse,
  BuiltinBrowserViewportResult,
  BuiltinBrowserWaitResult,
} from "@prismshadow/penguin-server/api";
import type { BrowserExtensionStore } from "@prismshadow/penguin-library-machine/browser-extensions";
import { HttpError } from "@prismshadow/penguin-server/plugin";
import { BrowserBackendRuntime } from "./backend-runtime.js";
import type { ScanOptions } from "./actions.js";
import type { ViewportRequest } from "./viewport.js";
import type { BrowserTiming } from "./backend-runtime.js";
import { ExtensionHub } from "./extension-hub.js";
import { HubLink } from "./hub-link.js";
import type { BrowserExtensionAdmission } from "./extension-hub.js";
import type { ExtensionLinkTiming, ExtensionSocket } from "./extension-link.js";
import { HistoryStore, historyFile, isWebUrl } from "./history.js";
import {
  EXTENSION_SOURCE_ID,
  parseExtensionCookies,
  readExtensionCookies,
} from "./import/extension-cookies.js";
import { normalizeDomains } from "./import/cookie-rules.js";
import { listImportSources, readCookies, readHistory } from "./import/index.js";
import type { CookieReadResult } from "./import/index.js";
import { skippedCount } from "./import/skips.js";
import { BrowserUnavailableError } from "./link.js";
import {
  SettingsStore,
  legacySettingsFile,
  memoryBrowserSettingsPort,
  type BuiltinBrowserSettingsPort,
} from "./settings.js";
import { SiteIconStore, siteIconDir } from "./site-icons.js";
import type { SiteIcon, SiteIconStoreOptions } from "./site-icons.js";
import { START_PAGE_SITE_URLS } from "../start-sites.js";
import type { StartPageSite } from "../start-sites.js";
import { ShellLink } from "./shell-link.js";
import type { BrowserShellPort } from "./shell-link.js";
import { TabRegistry } from "./tabs.js";
import type { BrowserTarget } from "./target.js";
import type { WaitCondition } from "./wait.js";

export { BrowserUnavailableError } from "./link.js";
export { MAX_TABS } from "./backend-runtime.js";
export type { BrowserTiming } from "./backend-runtime.js";

/** The system-browser importer (./import), injectable for tests. */
export interface Importer {
  listImportSources: typeof listImportSources;
  readCookies: typeof readCookies;
  readHistory: typeof readHistory;
}

/** Who a call acts for: the signed-in user, or the human an agent's call is attributed to. */
export interface Actor {
  userId: string;
  isAdmin: boolean;
  /**
   * The call is an agent's (the API token naming its Session), not the person's: what it opens,
   * switches to or closes holds the Session's turn lease, and is refused while the user holds it.
   */
  agent?: boolean;
}

/** The users' "Let me use the browser while the Agent drives" (ui_prefs.browserAllowWhileDriving). */
export interface UserInputPrefs {
  get(userId: string): boolean;
  set(userId: string, allow: boolean): void;
}

/** The users' backend choice (ui_prefs.browserBackend). */
export interface BackendPrefs {
  get(userId: string): BrowserBackend | null;
  set(userId: string, backend: BrowserBackend): void;
}

/** Where the users' link clicks open (ui_prefs.browserLinks). */
export interface LinkPrefs {
  get(userId: string): BrowserLinks | null;
  set(userId: string, links: BrowserLinks): void;
}

/** No such profile on this machine, as the import routes answer it. */
function sourceNotFound(sourceId: string): HttpError {
  return new HttpError(
    404,
    "source_not_found",
    `No browser profile '${sourceId}' was found on this machine.`,
  );
}

/**
 * Why an import could not read a store: the profile gone since it was listed (the importer's
 * ImportSourceNotFoundError) is the same 404 as one never listed; anything else is 422.
 */
function importError(err: unknown, sourceId: string, what: "cookies" | "history"): HttpError {
  if ((err as { code?: unknown } | null)?.code === "source_not_found") {
    return sourceNotFound(sourceId);
  }
  return new HttpError(422, "import_failed", `The ${what} could not be read: ${messageOf(err)}`);
}

/**
 * How long a `read-cookies` may wait: the extension asks the user in Chrome and gives up after two
 * minutes, then reads and sends the cookies.
 */
const EXTENSION_COOKIES_TIMEOUT_MS = 150_000;

function invalidUrl(url: unknown): HttpError {
  return new HttpError(
    400,
    "invalid_url",
    `${JSON.stringify(url)} is not a web address the browser can open (http, https, or about:blank).`,
  );
}

const adminRequired = () =>
  new HttpError(403, "admin_required", "The built-in browser is for admins only.");

/**
 * The page a tab opens or navigates to: a web URL or about:blank. A bare host gets a scheme —
 * https, or http for this machine's own servers — as an address bar would give it.
 */
export function browserUrl(raw: unknown, blankWhenEmpty: boolean): string {
  if (raw === undefined || raw === null || raw === "") {
    if (blankWhenEmpty) return "about:blank";
    throw invalidUrl(raw);
  }
  if (typeof raw !== "string") throw invalidUrl(raw);
  const text = raw.trim();
  if (text.toLowerCase() === "about:blank") return "about:blank";
  // `name:` followed by a digit is a host and port (`localhost:5173`), anything else a scheme.
  const scheme = /^([a-z][a-z0-9+.-]*):(?!\d)/i.exec(text)?.[1]?.toLowerCase();
  if (scheme !== undefined && scheme !== "http" && scheme !== "https") throw invalidUrl(raw);
  const withScheme =
    scheme !== undefined
      ? text
      : /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(text)
        ? `http://${text}`
        : `https://${text}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw invalidUrl(raw);
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.hostname === "") {
    throw invalidUrl(raw);
  }
  return url.toString();
}

/**
 * A homepage as PUT /settings takes it: null for none, else a web page read by the rule above,
 * a bare host given its scheme. Never the blank page: that is what no homepage already opens.
 */
export function homepageUrl(raw: unknown): string | null {
  if (raw === null) return null;
  let url: string | null;
  try {
    url = browserUrl(raw, false);
  } catch {
    url = null;
  }
  if (url === null || !isWebUrl(url)) {
    throw new HttpError(
      400,
      "invalid_url",
      `${JSON.stringify(raw)} is not a web address a homepage can be (http or https).`,
    );
  }
  return url;
}

export interface BuiltinBrowserDeps {
  maxOpen?: () => number;
  /** The shell's message port; null when this server is not the desktop shell's child. */
  port: BrowserShellPort | null;
  projectOf?(sessionId: string): string | null;
  /** The data root; the history and the settings live under it. */
  root: string;
  /** Sends one built-in browser event to every admin's user channel. */
  publish(event: BuiltinBrowserServerEvent): void;
  log(line: string): void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  importer?: Importer;
  timing?: Partial<BrowserTiming>;
  /** This computer's memory, for the load warning (os.freemem / os.totalmem by default). */
  systemMemory?: () => { freeBytes: number; totalBytes: number };
  /** process.platform by default. */
  platform?: string;
  /** The chrome backend; absent, this server offers only the built-in browser. */
  chrome?: {
    store: BrowserExtensionStore;
    /** The admin's switch. */
    enabled(): boolean;
    /** Sends one event to one user's channel. */
    publishTo(userId: string, event: BuiltinBrowserServerEvent): void;
    linkTiming?: Partial<ExtensionLinkTiming>;
  };
  /** The users' backend choice; absent, nobody can switch. */
  prefs?: BackendPrefs;
  /** The users' "Let me use the browser while the Agent drives"; absent, it is off for everyone. */
  userInput?: UserInputPrefs;
  /** The human a Session acts for (runtime/session-drivers.ts): whose setting its lease follows. */
  driverOf?(sessionId: string): string | null;
  /** Whether a Session's turn is still running on this server (its lease ends when not). */
  sessionRunning?(sessionId: string): boolean | undefined;
  /** Where the users' link clicks open; absent, they open in the built-in browser. */
  linkPrefs?: LinkPrefs;
  /**
   * This server runs as another server's machine (it was started with PENGUIN_MACHINE=1). It
   * counts only without a shell: a desktop app is never anyone's machine.
   */
  machine?: boolean;
  /** Host SQLite settings store holding browser settings (`builtinBrowser.homepage`). */
  settings?: BuiltinBrowserSettingsPort;
  /** The hub link's timing (tests). */
  hubLinkTiming?: Partial<ExtensionLinkTiming>;
  /** The start page's sites, whose icons `siteIcon` answers (tests); START_PAGE_SITE_URLS by default. */
  startSites?: readonly StartPageSite[];
  /** How the site icon store asks sites (tests). */
  siteIconOptions?: Pick<SiteIconStoreOptions, "fetch" | "requestTimeoutMs">;
}

export class BuiltinBrowser {
  readonly history: HistoryStore;
  readonly settings: SettingsStore;
  /** The start page's site icons, kept under the data root. */
  readonly siteIcons: SiteIconStore;
  /** The chrome backend: every user's extension; null on a server that offers none. */
  readonly extensions: ExtensionHub | null;
  /**
   * The built-in browser's runtime; null when this server has no way to reach a desktop app. Whether
   * it can be offered right now is {@link live}: a desktop app links to any server, and may come and go.
   */
  private readonly builtin: BrowserBackendRuntime | null;
  /** What `tabs` answers on a server without the built-in browser. */
  private readonly noTabs: TabRegistry;
  /** This server was started as another one's machine. */
  private readonly machine: boolean;
  /**
   * The person's browser as a hub relays it here, used while no desktop app is linked. Its link
   * outlives the hub's sockets, and its registry the time between them.
   */
  private readonly hub: BrowserBackendRuntime | null;
  private readonly hubLink: HubLink | null;
  /** A hub has connected since this server started: it is a machine even without the flag. */
  private hubSeen = false;
  private readonly backendListeners = new Set<(userId: string, backend: BrowserBackend) => void>();
  private readonly importer: Importer;
  private disposed = false;

  constructor(private readonly deps: BuiltinBrowserDeps) {
    const now = deps.now ?? Date.now;
    this.importer = deps.importer ?? { listImportSources, readCookies, readHistory };
    this.machine = deps.machine === true;
    this.noTabs = new TabRegistry(now);
    this.history = new HistoryStore(historyFile(deps.root), { now, log: deps.log });
    this.settings = new SettingsStore(
      deps.settings ?? memoryBrowserSettingsPort(),
      legacySettingsFile(deps.root),
      deps.log,
    );
    this.siteIcons = new SiteIconStore(siteIconDir(deps.root), {
      now,
      log: deps.log,
      ...deps.siteIconOptions,
    });
    const shared = {
      log: deps.log,
      homepage: async () => (await this.settings.read()).homepage,
      url: browserUrl,
      now,
      ...(deps.sessionRunning ? { sessionRunning: deps.sessionRunning } : {}),
      ...(deps.sleep ? { sleep: deps.sleep } : {}),
      ...(deps.timing ? { timing: deps.timing } : {}),
    };
    this.builtin =
      deps.port === null
        ? null
        : new BrowserBackendRuntime({
            ...shared,
            link: new ShellLink(deps.port, deps.timing, now, deps.log),
            publish: deps.publish,
            history: this.history,
            ...(deps.maxOpen ? { maxOpen: deps.maxOpen } : {}),
            partition: (sessionId, projectId) => this.partition(sessionId, projectId),
            // The built-in browser is the admins': a Session's lease follows the admin it acts for
            // (a machine's Session, unknown here, the built-in admin's).
            allowWhileDriving: (sessionId) =>
              deps.userInput?.get(deps.driverOf?.(sessionId) ?? "admin") ?? false,
            ...(deps.systemMemory ? { systemMemory: deps.systemMemory } : {}),
            ...(deps.platform !== undefined ? { platform: deps.platform } : {}),
          });
    this.hubLink = new HubLink(deps.hubLinkTiming, deps.log);
    this.hub =
      this.hubLink === null
        ? null
        : new BrowserBackendRuntime({
            ...shared,
            link: this.hubLink,
            // The hub's own windows show these pages and the agents at work; this server's show none.
            publish: () => undefined,
            ...(deps.maxOpen ? { maxOpen: deps.maxOpen } : {}),
            ...(deps.projectOf ? { projectOf: deps.projectOf } : {}),
          });
    const chrome = deps.chrome;
    this.extensions =
      chrome === undefined
        ? null
        : new ExtensionHub({
            store: chrome.store,
            enabled: () => chrome.enabled(),
            publish: (userId, event) => chrome.publishTo(userId, event),
            runtime: shared,
            allowWhileDriving: (userId) => deps.userInput?.get(userId) ?? false,
            ...(chrome.linkTiming ? { linkTiming: chrome.linkTiming } : {}),
            log: deps.log,
            now,
          });
  }

  /** The built-in browser's tab registry (an empty one on a server without it). */
  get tabs(): TabRegistry {
    return this.live()?.tabs ?? this.noTabs;
  }

  /** The built-in browser while a desktop app is linked to this server; null otherwise. */
  private live(): BrowserBackendRuntime | null {
    if (this.builtin === null) return null;
    return (this.deps.port?.connected?.() ?? true) ? this.builtin : null;
  }

  // --- the hub (on a machine) ----------------------------------------------------

  /** Whether this server is another one's machine: started as one, or reached by a hub since. */
  private get isMachine(): boolean {
    return (this.machine || this.hubSeen) && this.live() === null;
  }

  /** An admin's calls on a machine go to the person's browser the hub relays. */
  private viaHub(actor: Actor): BrowserBackendRuntime | null {
    return this.hub !== null && this.isMachine && actor.isAdmin ? this.hub : null;
  }

  /** A member on a machine that offers no Chrome of its own: the browser here is the admins'. */
  private refusedOnMachine(actor: Actor): boolean {
    return this.isMachine && !actor.isAdmin && this.extensions === null;
  }

  /** Whether a hub may connect: any server no desktop app is linked to. */
  acceptsHub(): boolean {
    return this.hubLink !== null && this.live() === null && !this.disposed;
  }

  /** The hub's socket, admitted by hub-ws.ts: it takes over the link (a socket before it is replaced). */
  connectHub(socket: ExtensionSocket): void {
    if (this.hubLink === null || this.disposed) {
      socket.close(1012, "server_restart");
      return;
    }
    this.hubSeen = true;
    this.hubLink.attach(socket);
  }

  // --- backends ------------------------------------------------------------------

  /** The backends the actor may choose: built-in for an admin on the desktop, chrome where offered. */
  choices(actor: Actor): BrowserBackend[] {
    const choices: BrowserBackend[] = [];
    // The person chooses on the server that added this machine; there is nothing to pick here.
    if (this.viaHub(actor) !== null) return choices;
    if (this.live() !== null && actor.isAdmin) choices.push("builtin");
    if (this.extensions !== null) choices.push("chrome");
    return choices;
  }

  /** The backend the actor's calls go to; see the module doc. */
  backendOf(actor: Actor): BrowserBackend {
    const relayed = this.viaHub(actor);
    if (relayed !== null) return relayed.backend;
    if (this.live() === null) return this.extensions !== null ? "chrome" : "builtin";
    if (this.extensions === null) return "builtin";
    const chosen = this.deps.prefs?.get(actor.userId) ?? null;
    if (chosen !== null) return chosen;
    return actor.isAdmin ? "builtin" : "chrome";
  }

  /** GET /backend. */
  backendChoice(actor: Actor): BrowserBackendResponse {
    return { backend: this.backendOf(actor), choices: this.choices(actor) };
  }

  /**
   * PUT /backend: the user's choice, stored and announced to their windows. Refused while an
   * agent acts in the backend being left, and for a backend the actor may not choose.
   */
  setBackend(actor: Actor, backend: BrowserBackend): BrowserBackendResponse {
    if (!this.choices(actor).includes(backend) || this.deps.prefs === undefined) {
      if (backend === "builtin" && this.live() !== null && !actor.isAdmin) throw adminRequired();
      throw new HttpError(
        405,
        "not_supported",
        backend === "builtin"
          ? "This server has no built-in browser; it runs outside the PenguinHarness desktop app."
          : "This server does not offer driving your own Chrome.",
      );
    }
    const current = this.backendOf(actor);
    if (backend !== current) {
      if (this.runtimeOf(actor.userId, current)?.busy === true) {
        throw new HttpError(
          409,
          "action_in_flight",
          "An agent is acting in the browser right now; switch once it is done.",
        );
      }
      this.deps.prefs.set(actor.userId, backend);
      this.deps.chrome?.publishTo(actor.userId, { type: "builtin_browser_backend", backend });
      for (const listener of this.backendListeners) {
        try {
          listener(actor.userId, backend);
        } catch (err) {
          this.deps.log(`builtin browser: a backend listener failed: ${messageOf(err)}`);
        }
      }
    }
    return this.backendChoice(actor);
  }

  /** Where the actor's link clicks open: their choice, else the built-in browser. */
  linksOf(actor: Actor): BrowserLinks {
    return this.deps.linkPrefs?.get(actor.userId) ?? "builtin";
  }

  /** PUT /links: the actor's choice, stored; their windows read it with the status. */
  setLinks(actor: Actor, links: BrowserLinks): BrowserLinksResponse {
    if (this.deps.linkPrefs === undefined) {
      throw new HttpError(405, "not_supported", "This server keeps no link preference.");
    }
    this.deps.linkPrefs.set(actor.userId, links);
    return { links: this.linksOf(actor) };
  }

  /** GET /status: never 503 — an unavailable backend says why. Retries a failed shell handshake. */
  async status(actor: Actor, sessionId?: string): Promise<BuiltinBrowserStatus> {
    const relayed = this.viaHub(actor);
    if (relayed !== null) return this.hubStatus(relayed, sessionId);
    if (this.refusedOnMachine(actor)) throw adminRequired();
    const backend = this.backendOf(actor);
    if (backend === "builtin" && this.live() !== null && !actor.isAdmin) throw adminRequired();
    const backends: BrowserBackendInfo[] = [];
    const builtin = this.live();
    if (builtin === null && this.extensions === null) {
      backends.push({ backend: "builtin", available: false, reason: "not_desktop" });
    }
    if (builtin !== null && actor.isAdmin) {
      const reason = await builtin.unavailability(true);
      backends.push({
        backend: "builtin",
        available: reason === null,
        ...(reason ? { reason } : {}),
      });
    }
    if (this.extensions !== null) backends.push(this.extensions.info(actor.userId));
    const current = backends.find((info) => info.backend === backend);
    const runtime = this.runtimeOf(actor.userId, backend);
    const metrics = runtime?.metrics ?? null;
    return {
      available: current?.available === true,
      ...(current?.reason !== undefined ? { reason: current.reason } : {}),
      backend,
      backends,
      tabs: runtime?.tabs.list(backend === "builtin" ? sessionId : undefined) ?? [],
      activeTabId: runtime?.tabs.activeFor(backend === "builtin" ? sessionId : undefined) ?? null,
      ...(metrics !== null ? { metrics } : {}),
      // The turn leases of a browser there is: who operates its pages now.
      ...(runtime !== null && runtime !== undefined
        ? { leases: runtime.leaseList(sessionId) }
        : {}),
      // Reported only where it is kept (every server the app runs; a test may mount none).
      ...(this.deps.linkPrefs === undefined ? {} : { links: this.linksOf(actor) }),
    };
  }

  /**
   * GET /status on a machine: the one backend there is, the person's browser the hub relays — the
   * one its admin drives now — with the Session's tabs, or why it is out of reach.
   */
  private async hubStatus(
    hub: BrowserBackendRuntime,
    sessionId?: string,
  ): Promise<BuiltinBrowserStatus> {
    const reason = await hub.unavailability(false);
    const backend = hub.backend;
    const info = { backend, available: reason === null, ...(reason !== null ? { reason } : {}) };
    return {
      ...info,
      backends: [info],
      tabs: hub.tabs.list(sessionId),
      activeTabId: hub.tabs.activeFor(sessionId),
      leases: hub.leaseList(sessionId),
    };
  }

  // --- tabs and the agent's actions, on the actor's backend -----------------------

  /** The Project manager only operates on the built-in guests, regardless of the selected backend. */
  managedTabs(actor: Actor): BuiltinBrowserTab[] {
    return this.builtinRuntime(actor).tabs.list();
  }

  /** A standalone server has no built-in guests to include in the Project resource directory. */
  managedTabInventory(actor: Actor): BuiltinBrowserTab[] {
    // On a machine, the Sessions' pages are those the hub opened for them in the person's browser.
    const relayed = this.viaHub(actor);
    if (relayed !== null) return relayed.tabs.list();
    return this.live() === null ? [] : this.managedTabs(actor);
  }

  openManagedTab(actor: Actor, sessionId: string, url?: string): Promise<BuiltinBrowserTab> {
    return this.builtinRuntime(actor).openTab({
      sessionId,
      ...(url === undefined ? {} : { url }),
      activate: true,
    });
  }

  activateManagedTab(actor: Actor, id: number, sessionId: string): Promise<BuiltinBrowserTab> {
    return this.builtinRuntime(actor).activate(String(id), sessionId);
  }

  closeManagedTab(actor: Actor, tabId: number, sessionId: string): Promise<void> {
    return this.builtinRuntime(actor).close(String(tabId), sessionId);
  }

  /** GET /tabs. */
  listTabs(actor: Actor, sessionId?: string): Promise<BuiltinBrowserTabsResponse> {
    return this.runtime(actor).listTabs(sessionId);
  }

  /** POST /tabs. */
  openTab(
    actor: Actor,
    opts: {
      url?: unknown;
      sessionId?: string;
      projectId?: string;
      /** The machine `sessionId` runs on (the panel of a machine's conversation, or its relay). */
      machineId?: string;
      activate?: boolean;
      /** A link the user opened from the conversation (backend-runtime.ts `openTab`). */
      userPage?: boolean;
    },
  ): Promise<BuiltinBrowserTab> {
    return this.runtime(actor).openTab({
      ...opts,
      ...(actor.agent === true ? { agent: true } : {}),
    });
  }

  /**
   * For the machine relay (machine-relay.ts): the browser the actor drives now — the built-in one
   * or their Chrome — or why it cannot be driven (503 with the reason).
   */
  relayRuntime(actor: Actor): BrowserBackendRuntime {
    return this.runtime(actor);
  }

  /** Runs `listener` after a user switched backend (PUT /backend). Returns the unsubscribe. */
  onBackendChange(listener: (userId: string, backend: BrowserBackend) => void): () => void {
    this.backendListeners.add(listener);
    return () => this.backendListeners.delete(listener);
  }

  /** POST /tabs/claim: a built-in browser window names the <webview> it created. */
  claim(actor: Actor, requestId: string, tabId: number): Promise<void> {
    return this.builtinRuntime(actor).claim(requestId, tabId);
  }

  /** POST /tabs/:tab/activate. */
  activate(actor: Actor, tab: string, sessionId?: string): Promise<BuiltinBrowserTab> {
    return this.runtime(actor).activate(tab, sessionId, actor.agent === true);
  }

  adoptSession(actor: Actor, fromSessionId: string, sessionId: string, machineId?: string): void {
    this.builtinRuntime(actor).adoptSession(fromSessionId, sessionId, machineId);
  }

  /** POST /tabs/on-screen: the built-in browser's tab a window shows; nothing to do elsewhere. */
  setOnScreen(actor: Actor, tabId: number | null): void {
    if (actor.isAdmin) this.live()?.setOnScreen(tabId);
  }

  /** DELETE /tabs/:tab. */
  close(actor: Actor, tab: string, sessionId?: string): Promise<void> {
    return this.runtime(actor).close(tab, sessionId, actor.agent === true);
  }

  // --- take control --------------------------------------------------------------

  /** GET /user-input: the actor's "Let me use the browser while the Agent drives" (off by default). */
  userInput(actor: Actor): BrowserUserInputResponse {
    return { allowWhileDriving: this.deps.userInput?.get(actor.userId) ?? false };
  }

  /**
   * PUT /user-input, the person's own gesture (the route refuses the API token): stored, and the
   * leases of the browsers the user's agents drive follow at once.
   */
  setUserInput(actor: Actor, allow: boolean): BrowserUserInputResponse {
    if (this.deps.userInput === undefined) {
      throw new HttpError(405, "not_supported", "This server keeps no browser settings per user.");
    }
    this.deps.userInput.set(actor.userId, allow);
    if (actor.isAdmin) this.builtin?.refreshUserInput();
    this.extensions?.runtimeFor(actor.userId)?.refreshUserInput();
    return this.userInput(actor);
  }

  /** POST /tabs/:tab/control, the person's own: take control of a leased tab, or hand it back. */
  control(actor: Actor, tab: string, to: "user" | "agent"): Promise<BuiltinBrowserLease> {
    return this.runtime(actor).control(tab, to);
  }

  navigate(
    actor: Actor,
    tab: string,
    url: unknown,
    sessionId?: string,
  ): Promise<BuiltinBrowserTab> {
    return this.runtime(actor).navigate(tab, url, sessionId);
  }

  scan(
    actor: Actor,
    tab: string,
    opts: ScanOptions,
    sessionId?: string,
  ): Promise<BuiltinBrowserScanResult> {
    return this.runtime(actor).scan(tab, opts, sessionId);
  }

  exec(
    actor: Actor,
    tab: string,
    script: string,
    opts: { noMonitor?: boolean; timeoutMs?: number; acceptDialogs?: boolean },
    sessionId?: string,
  ): Promise<BuiltinBrowserExecResult> {
    return this.runtime(actor).exec(tab, script, opts, sessionId);
  }

  click(
    actor: Actor,
    tab: string,
    target: BrowserTarget,
    opts: { acceptDialogs?: boolean },
    sessionId?: string,
  ): Promise<BuiltinBrowserExecResult> {
    return this.runtime(actor).click(tab, target, opts, sessionId);
  }

  type(
    actor: Actor,
    tab: string,
    opts: { text: string; target?: BrowserTarget; submit?: boolean; acceptDialogs?: boolean },
    sessionId?: string,
  ): Promise<BuiltinBrowserExecResult> {
    return this.runtime(actor).type(tab, opts, sessionId);
  }

  wait(
    actor: Actor,
    tab: string,
    condition: WaitCondition,
    timeoutMs: number | undefined,
    sessionId?: string,
  ): Promise<BuiltinBrowserWaitResult> {
    return this.runtime(actor).wait(tab, condition, timeoutMs, sessionId);
  }

  screenshot(
    actor: Actor,
    tab: string,
    opts: { fullPage?: boolean },
    sessionId?: string,
  ): Promise<BuiltinBrowserScreenshot> {
    return this.runtime(actor).screenshot(tab, opts, sessionId);
  }

  cdp(
    actor: Actor,
    tab: string,
    method: string,
    params: Record<string, unknown> | undefined,
    sessionId?: string,
  ): Promise<unknown> {
    return this.runtime(actor).cdp(tab, method, params, sessionId);
  }

  /** POST /tabs/:tab/viewport: a fixed page size, the panel's again, or what the page reports. */
  async resize(
    actor: Actor,
    tab: string,
    request: ViewportRequest,
    sessionId?: string,
  ): Promise<BuiltinBrowserViewportResult> {
    const { tab: resized, viewport } = await this.runtime(actor).resize(tab, request, sessionId);
    return { tab: resized, ...viewport };
  }

  // --- the extension socket (extension-ws.ts) ------------------------------------

  /** What a presented extension token may do; `unknown` on a server that offers no chrome. */
  admit(token: string): BrowserExtensionAdmission {
    return this.extensions?.admit(token) ?? "unknown";
  }

  connect(token: string, socket: ExtensionSocket): void {
    if (this.extensions !== null) this.extensions.connect(token, socket);
    else socket.close(4009, "disabled");
  }

  // --- settings ----------------------------------------------------------------

  /** GET /settings: the server's own file, so it needs no shell. */
  getSettings(): Promise<BuiltinBrowserSettings> {
    return this.settings.read();
  }

  /** PUT /settings: the homepage as a web address (a bare host gets a scheme), or null for none. */
  async updateSettings(update: { homepage: unknown }): Promise<BuiltinBrowserSettings> {
    return this.settings.write({ homepage: homepageUrl(update.homepage) });
  }

  // --- the built-in browser's import, history, data -------------------------------

  /**
   * GET /import/sources: this computer's browser profiles, then the user's Chrome extension while
   * it is connected — or why it is not listed.
   */
  async listImportSources(actor: Actor): Promise<BuiltinBrowserImportSourcesResponse> {
    this.builtinOnly(actor, "Importing from another browser");
    const sources = await this.importer.listImportSources();
    const extension = this.extensionSource(actor);
    if (extension === null) return { sources };
    return "source" in extension
      ? { sources: [...sources, extension.source] }
      : { sources, extension: extension.reason };
  }

  /**
   * POST /import: cookies go into the browser's session through the shell, history into the
   * history file. With neither flag both are imported. `sourceId` may also name just a
   * browser (`chrome`), meaning its first profile on this computer.
   */
  async importFrom(
    actor: Actor,
    req: BuiltinBrowserImportRequest,
  ): Promise<BuiltinBrowserImportResult> {
    this.builtinOnly(actor, "Importing from another browser");
    const extension = req.sourceId === EXTENSION_SOURCE_ID ? this.extensionSource(actor) : null;
    let source: BuiltinBrowserImportSource | undefined;
    if (extension !== null) {
      if (!("source" in extension)) throw new BrowserUnavailableError(extension.reason);
      source = extension.source;
    } else {
      const sources = await this.importer.listImportSources();
      source =
        sources.find((s) => s.id === req.sourceId) ??
        sources.find((s) => s.browser === req.sourceId);
    }
    if (source === undefined) throw sourceNotFound(req.sourceId);
    const both = req.cookies === undefined && req.history === undefined;
    const result: BuiltinBrowserImportResult = {
      sourceId: source.id,
      browserName: source.browserName,
      notes: [],
    };
    if (both || req.cookies === true) {
      const runtime = this.shellRuntime();
      await runtime.ready();
      const read =
        source.via === "extension"
          ? await this.readExtensionCookies(actor, req.domains)
          : await this.readProfileCookies(source, req.domains);
      let written = { set: 0, failed: 0, errors: [] as string[] };
      if (read.cookies.length > 0) {
        written = (await runtime.request(
          {
            op: "set-cookies",
            cookies: read.cookies,
            partition: this.partition(req.sessionId, req.projectId),
          },
          30_000 + read.cookies.length * 20,
        )) as typeof written;
      }
      result.cookies = {
        found: read.found,
        imported: written.set,
        skipped: skippedCount(read.skips),
        failed: written.failed,
        skips: read.skips,
      };
      result.notes.push(...read.notes);
      if (written.failed > 0) {
        result.notes.push({
          code: "cookies_not_set",
          count: written.failed,
          errors: written.errors.slice(0, 3),
        });
      }
    }
    if (both || req.history === true) {
      result.notes.push(...(await this.importHistory(source, result)));
    }
    return result;
  }

  /** A profile's cookies, read from its files on this computer. */
  private async readProfileCookies(
    source: BuiltinBrowserImportSource,
    domains: string[] | undefined,
  ): Promise<CookieReadResult> {
    try {
      return await this.importer.readCookies(source, {
        ...(domains !== undefined ? { domains } : {}),
      });
    } catch (err) {
      throw importError(err, source.id, "cookies");
    }
  }

  /**
   * The cookies of the user's Chrome, through its extension: it asks the user in Chrome first, and
   * a refusal there answers 403 `import_declined`.
   */
  private async readExtensionCookies(
    actor: Actor,
    domains: string[] | undefined,
  ): Promise<CookieReadResult> {
    const runtime = this.extensions?.runtimeFor(actor.userId) ?? null;
    if (runtime === null) throw new BrowserUnavailableError("extension_disconnected");
    const reply = await runtime.request({ op: "read-cookies" }, EXTENSION_COOKIES_TIMEOUT_MS);
    const cookies = parseExtensionCookies(reply);
    if (cookies === null) {
      throw new HttpError(
        422,
        "import_failed",
        "The cookies could not be read: Chrome's extension answered with something other than a list of cookies.",
      );
    }
    return readExtensionCookies(cookies, normalizeDomains(domains));
  }

  /** Merges the source's history into the store; what it reports, as notes. */
  private async importHistory(
    source: BuiltinBrowserImportSource,
    result: BuiltinBrowserImportResult,
  ): Promise<BuiltinBrowserImportNote[]> {
    // The extension hands over cookies only.
    if (source.via === "extension") return [{ code: "no_history" }];
    let read: Awaited<ReturnType<Importer["readHistory"]>>;
    try {
      read = await this.importer.readHistory(source);
    } catch (err) {
      throw importError(err, source.id, "history");
    }
    result.history = { found: read.entries.length, imported: this.history.merge(read.entries) };
    return read.notes;
  }

  /**
   * The user's connected Chrome extension as an import source, or why it is not one now; null on
   * a server that offers no Chrome backend.
   */
  private extensionSource(
    actor: Actor,
  ):
    | { source: BuiltinBrowserImportSource }
    | { reason: NonNullable<BuiltinBrowserImportSourcesResponse["extension"]> }
    | null {
    const hub = this.extensions;
    if (hub === null) return null;
    const reason = hub.unavailability(actor.userId);
    if (reason === "extension_not_paired" || reason === "extension_disabled") return { reason };
    if (reason !== null || hub.runtimeFor(actor.userId) === null) {
      return { reason: "extension_disconnected" };
    }
    const name = hub.info(actor.userId).extension?.name ?? "Chrome";
    return {
      source: {
        id: EXTENSION_SOURCE_ID,
        browser: "chrome",
        browserName: "Chrome",
        profile: name,
        profileName: name,
        hasCookies: true,
        hasHistory: false,
        via: "extension",
      },
    };
  }

  searchHistory(actor: Actor, query: string, limit: number): BuiltinBrowserHistoryEntry[] {
    this.builtinOnly(actor, "The browsing history");
    return this.history.search(query, limit);
  }

  clearHistory(actor: Actor): void {
    this.builtinOnly(actor, "The browsing history");
    this.history.clear();
  }

  /**
   * GET /site-icons/:site: the start page site's own icon, or null when none can be had. Only the
   * start page's sites: any other id is 404, so nothing but those sites is ever asked.
   */
  async siteIcon(siteId: string): Promise<SiteIcon | null> {
    const site = (this.deps.startSites ?? START_PAGE_SITE_URLS).find((s) => s.id === siteId);
    if (site === undefined) {
      throw new HttpError(404, "not_found", `${JSON.stringify(siteId)} is not a start page site.`);
    }
    return this.siteIcons.icon(site.url);
  }

  /** POST /clear-data: the browser's cookies, cache or site storage. */
  async clearData(
    actor: Actor,
    storages: ("cookies" | "cache" | "storage")[],
    sessionId?: string,
    projectId?: string,
  ): Promise<void> {
    this.builtinOnly(actor, "Clearing the browser's data");
    await this.shellRuntime().request(
      { op: "clear-data", storages, partition: this.partition(sessionId, projectId) },
      60_000,
    );
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.builtin?.dispose();
    this.hub?.dispose();
    this.extensions?.dispose();
    this.noTabs.dispose();
    void this.history.dispose();
  }

  private partition(sessionId?: string, projectId?: string): string {
    const project =
      (sessionId === undefined ? null : this.deps.projectOf?.(sessionId)) ?? projectId;
    return project === undefined || project === null
      ? "persist:penguin-browser"
      : `persist:penguin-browser-project-${createHash("sha256").update(project).digest("hex")}`;
  }

  // --- internals ---------------------------------------------------------------

  /** The runtime of `backend` for `userId`, when there is one (no checks). */
  private runtimeOf(userId: string, backend: BrowserBackend): BrowserBackendRuntime | null {
    return backend === "builtin" ? this.live() : (this.extensions?.runtimeFor(userId) ?? null);
  }

  /** The actor's backend's runtime, or why it cannot be driven (503 with the reason, 403). */
  private runtime(actor: Actor): BrowserBackendRuntime {
    const relayed = this.viaHub(actor);
    if (relayed !== null) return relayed;
    if (this.refusedOnMachine(actor)) throw adminRequired();
    const backend = this.backendOf(actor);
    if (backend === "builtin") return this.builtinRuntime(actor);
    const hub = this.extensions;
    if (hub === null) throw new BrowserUnavailableError("not_desktop");
    const reason = hub.unavailability(actor.userId);
    if (reason === "extension_disabled" || reason === "extension_not_paired") {
      throw new BrowserUnavailableError(reason);
    }
    const runtime = hub.runtimeFor(actor.userId);
    if (runtime === null) throw new BrowserUnavailableError("extension_disconnected");
    return runtime;
  }

  /** The built-in browser, for an admin; on a machine, the person's the hub relays. */
  private builtinRuntime(actor: Actor): BrowserBackendRuntime {
    const relayed = this.viaHub(actor);
    if (relayed !== null) return relayed;
    if (this.refusedOnMachine(actor)) throw adminRequired();
    const builtin = this.live();
    if (builtin === null) throw new BrowserUnavailableError("not_desktop");
    if (!actor.isAdmin) throw adminRequired();
    return builtin;
  }

  /** The built-in browser's shell, for what only it holds (the cookie store). */
  private shellRuntime(): BrowserBackendRuntime {
    const builtin = this.live();
    if (builtin === null) throw new BrowserUnavailableError("not_desktop");
    return builtin;
  }

  /** What only the built-in browser has: refused on chrome (405), and to a non-admin (403). */
  private builtinOnly(actor: Actor, what: string): void {
    if (this.viaHub(actor) !== null || this.refusedOnMachine(actor)) {
      throw new HttpError(
        405,
        "not_supported",
        `${what} belongs to the browser on the server this machine was added from; do it there.`,
      );
    }
    if (this.backendOf(actor) === "chrome") {
      throw new HttpError(
        405,
        "not_supported",
        `${what} belongs to the built-in browser; your agents drive your own Chrome here, which keeps its own.`,
      );
    }
    if (!actor.isAdmin) throw adminRequired();
  }
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));
