/**
 * The builtin browser's event vocabulary: the tab list, activity, metrics and extension
 * state the browser pushes to its watchers, and the desktop Chrome bridge's shapes. Declared
 * apart from what implements them — the server's browser machinery implements the pushes
 * these name. One package, no server dependencies.
 */
import type { SessionSource } from "@prismshadow/amsp";

/** The browser an agent drives: the desktop's built-in one, or the user's own Chrome. */
export type BrowserBackend = "builtin" | "chrome";

/**
 * Where a plain click on a web link in a conversation opens, as the user chose it
 * (`ui_prefs.browserLinks`): a new tab of the built-in browser (the default), or the system's
 * default browser. It applies only in a desktop window that shows the built-in browser.
 */
export type BrowserLinks = "builtin" | "system";

/** One Chrome paired to the caller's account (a row of `browser_extensions`). */
export interface BrowserExtensionRecord {
  id: string;
  /** As the extension names itself, e.g. "Chrome 130 on macOS". */
  name: string;
  version: string;
  createdAt: string;
  lastSeenAt: string | null;
  /** Whether this one holds the caller's connection now (one at a time per user). */
  connected: boolean;
}

/**
 * The `hello` reply. Built-in: `{ version: 1, partition }` (an older shell sends no `backend`).
 * Chrome: `{ version: 1, backend: "chrome", extension }`; any other version is closed 4005.
 * Hub (the server that added this machine, over its channel): `{ version: 1, backend, hub: true }`,
 * `backend` the one its admin's agents drive there now.
 */
export interface BrowserHello {
  version: 1;
  backend?: BrowserBackend;
  partition?: string;
  extension?: { version: string; chrome: string; name: string };
  hub?: true;
}

export type BuiltinBrowserAction =
  "navigate" | "scan" | "exec" | "click" | "type" | "wait" | "screenshot" | "cdp" | "resize";

/** What a pointer gesture (`BuiltinBrowserPointer`) is: the pointer moving, a click where it is, a wheel scroll there. */
export type BuiltinBrowserPointerKind = "move" | "click" | "wheel";

/** Who operates a leased tab's page now: the Agent driving it, or the user who took control. */
export type BuiltinBrowserControl = "agent" | "user";

/**
 * An agent's hold on the browser for one turn of its Session: started by the turn's first browser
 * action, renewed by each one, ended at the turn's end, when the Session stops, or after about
 * 30 s without an action (never while the user holds control). It covers every tab the Session
 * acted in during the turn.
 */
export interface BuiltinBrowserLease {
  sessionId: string;
  tabIds: number[];
  control: BuiltinBrowserControl;
  /**
   * The driving user's "Let me use the browser while the Agent drives": on, nothing blocks the
   * user and there is no taking control; off, the user's input is blocked while the Agent holds
   * control, and they take it with "Take control".
   */
  allowWhileDriving: boolean;
}

/**
 * An agent's pointer gesture in a tab, told just before its input is sent, for a window to draw
 * the agent's cursor along: `points` in the page's viewport CSS pixels, each `at` ms after the
 * first (a move's first point is where the pointer was). Display only.
 */
export interface BuiltinBrowserPointer {
  kind: BuiltinBrowserPointerKind;
  points: { x: number; y: number; at: number }[];
}

/**
 * A tab's fixed page size, set by `resize` (the user's or an agent's); a tab without one fits the
 * Browser panel. Held per tab in the server's registry, in memory only. Built-in: the page's
 * `<webview>` box is laid out at `width` × `height` and scaled down to fit the panel. Chrome: the
 * tab sits alone in a window the extension sized so its content area is that size.
 */
export interface BuiltinBrowserViewport {
  /** CSS px. */
  width: number;
  height: number;
  /** The device pixel ratio the page renders at; absent for the screen's own. */
  scale?: number;
  /**
   * Chrome only: its window could not be given this size (beyond the screen, under Chrome's
   * smallest window, an extension too old to size windows), so the size is emulated over the
   * debugger while the agent acts, and the tab shows at its window's size otherwise.
   */
  emulated?: true;
}

/**
 * The built-in browser's load: GET /status's `metrics`, and the `builtin_browser_metrics` event
 * after each of the shell's measurements (every ~10 s while tabs are open, and soon after one
 * closes). The thresholds are the server's; the UI and the CLI only word what it concluded.
 */
/** One tab's share of the built-in browser's load, as the shell last measured it. */
export interface BuiltinBrowserTabMetrics {
  tabId: number;
  /** The memory held by the processes behind the page (its own and its cross-site frames'), KB. */
  memoryKB: number;
  /** Their CPU use since the previous measurement, in percent of one core. */
  cpuPercent: number;
}

/** Why the built-in browser should be lighter. */
export type BuiltinBrowserLoadWarning =
  /** Its pages together hold more memory than they should. */
  | "memory"
  /** This computer is running out of memory. */
  | "low_system_memory"
  /** More tabs are open than the browser should hold. */
  | "many_tabs";

export interface BuiltinBrowserMetrics {
  /** When the server received the measurement (epoch ms). */
  at: number;
  tabs: BuiltinBrowserTabMetrics[];
  /** All the pages' memory, a process two tabs share counted once, KB. */
  totalKB: number;
  /**
   * This computer's memory, KB. Absent on macOS, whose free count leaves out the memory it would
   * readily hand back, so that "free" there reads as nearly none on a healthy machine.
   */
  system?: { freeKB: number; totalKB: number };
  /** What to warn about now; empty when all is well. */
  warnings: BuiltinBrowserLoadWarning[];
  /** While a memory warning stands: the tabs holding the most memory, heaviest first. */
  heavyTabIds: number[];
}

/**
 * One tab of the agent browser. Built-in: a guest page, `id` its webContents id. Chrome: a tab
 * the extension drives (one it created in the Penguin tab group, or one the user added), `id`
 * Chrome's tab id; `canGoBack`/`canGoForward` are always false there (the tabs API cannot read
 * them).
 */
export interface BuiltinBrowserTab {
  id: number;
  /** The built-in tab belongs to this conversation; absent for pages opened outside a conversation. */
  sessionId?: string;
  /**
   * The machine that conversation runs on, for a page this server opened for a machine's Session
   * (relayed over that machine's channel); absent for this server's own conversations.
   */
  machineId?: string;
  /** Electron storage partition, shared only within this tab's Project. */
  partition?: string;
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  favicon?: string;
  /** The tab's fixed page size; absent while it fits the Browser panel. */
  viewport?: BuiltinBrowserViewport;
  /**
   * A page the user opened for themself from a link in the conversation: it is never the tab an
   * agent's command without a tab id acts on, until an agent acts on it by its id.
   */
  userPage?: true;
  /**
   * Present while the page's renderer is gone, with Electron's reason (`crashed`, `oom`,
   * `killed`, …): the panel shows the crash until the page is reloaded, and an agent action on
   * the tab answers 409 `tab_crashed`.
   */
  crashed?: string;
}

/**
 * Server → browser link: what the shell (built-in) or the extension (chrome) does with its tabs.
 * Mechanism only — the product logic stays on the server. The names are historical: the same
 * envelopes travel the extension's WebSocket as JSON text frames.
 */
export type DesktopBrowserCommand =
  /** Reply: a BrowserHello. An older shell never answers. */
  | { op: "hello" }
  /** Reply: `{ tabs: BuiltinBrowserTab[] }`. */
  | { op: "tabs" }
  /**
   * Reply: the CDP method's result object. `events` names the tab's CDP events the shell relays
   * from then on, as `cdp-event`s: it replaces the list before (empty relays none), and is set
   * before the command runs, so an event the command itself causes is not missed. Without it
   * the list stays as it is.
   */
  | {
      op: "cdp";
      tabId: number;
      method: string;
      params?: Record<string, unknown>;
      events?: string[];
    }
  /** Reply: `{ set: number; failed: number; errors: string[] }` (at most 10 errors). */
  | { op: "set-cookies"; cookies: DesktopBrowserCookie[]; partition?: string }
  /** Reply: `{}`. */
  | { op: "clear-data"; storages: ("cookies" | "cache" | "storage")[]; partition?: string }
  /**
   * Reply: `{}`. The tabs whose pages may be throttled while out of sight (Electron's background
   * throttling, applied at once); every other tab runs at full speed. It replaces the list
   * before. A tab is unthrottled until a command lists it, so a server that never sends one
   * changes nothing. A shell older than this command answers `unknown_op`.
   */
  | { op: "throttle"; tabIds: number[] }
  /**
   * Chrome and hub (the shell answers `unknown_op`). Reply: `{ tab: BuiltinBrowserTab }`. A tab
   * at `url` (http(s) or about:blank, checked by the server) in the extension's Penguin tab group;
   * `activate` asks for it to be the selected tab of its window. To a hub, `sessionId` names the
   * machine's Session the tab belongs to and `projectId` its Project (the tab's partition); the
   * extension ignores both.
   */
  | { op: "open-tab"; url: string; activate: boolean; sessionId?: string; projectId?: string }
  /** Chrome only. Reply: `{}`. Closes a tab the extension drives. */
  | { op: "close-tab"; tabId: number }
  /** Chrome only. Reply: `{}`. Shows the tab in the user's Chrome (selects it, focuses its window). */
  | { op: "activate-tab"; tabId: number }
  /**
   * Chrome only. Reply: `{ width: number; height: number }`, the tab's content area as Chrome then
   * reports it (`tab.width` / `tab.height`). Moves the tab into a window of its own that the
   * extension made for it — unless it already is the only tab of such a window — and sizes that
   * window so the content area is `width` × `height`; the tab's Penguin group is made again there,
   * and the move is not a release. The user's own windows are never moved or resized. Chrome keeps a
   * window above its smallest size (500 px wide) and refuses one mostly off the screen, which
   * leaves the window as it was, so the answer may differ from the request. `width` and `height`
   * are whole pixels.
   */
  | { op: "set-window-size"; tabId: number; width: number; height: number }
  /** Chrome and hub. Reply: `{}`. Sent every 20 s; the traffic keeps the MV3 service worker alive. */
  | { op: "ping" }
  /**
   * Hub only. Reply: `{}`. An agent on the machine started (`busy`) or finished an action in the
   * tab: the hub shows the agent at work in its window and keeps the page at full speed meanwhile.
   */
  | {
      op: "activity";
      tabId: number;
      busy: boolean;
      action: BuiltinBrowserAction;
      sessionId?: string;
      /** With `busy`: a pointer gesture of the action, for the hub's window to draw. */
      pointer?: BuiltinBrowserPointer;
      /**
       * `end`: the Session's turn lease on the machine ended (sent with `busy: false` for each
       * tab it covered), so the hub ends its own. A busy activity starts or renews it; an older
       * machine never ends one, and the hub's lease then runs out after its idle time.
       */
      lease?: "end";
    }
  /**
   * Chrome only. Reply: `{}`. A driven tab's turn lease (BuiltinBrowserLease) as it changes:
   * `none` once it ended. While a tab is leased the extension keeps its debugger attached (no
   * idle detach), and while `control` is `agent` without `allowWhileDriving` its popup offers
   * "Take control"; under `user`, "Hand back to Agent". An older extension answers `unknown_op`.
   */
  | {
      op: "control";
      tabId: number;
      control: BuiltinBrowserControl | "none";
      allowWhileDriving: boolean;
    }
  /**
   * Chrome only, for the built-in browser's import. Reply: `{ cookies: ChromeExtensionCookie[] }`,
   * the cookies of the Chrome profile the extension runs in, read only after the user allows it
   * on the extension's consent page. Refused `import_declined` when they do not: Deny, the page
   * closed, or no answer within two minutes.
   */
  | { op: "read-cookies" };

export interface DesktopBrowserCommandMessage {
  type: "desktop-browser-command";
  id: string;
  command: DesktopBrowserCommand;
}

export interface DesktopBrowserReplyMessage {
  type: "desktop-browser-reply";
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

/** A cookie as the shell writes it (Electron's CookiesSetDetails). */
export interface DesktopBrowserCookie {
  url: string;
  name: string;
  value: string;
  domain?: string;
  path?: string;
  secure?: boolean;
  httpOnly?: boolean;
  /** Unix seconds; absent = session cookie. */
  expirationDate?: number;
  sameSite?: "unspecified" | "no_restriction" | "lax" | "strict";
}

/**
 * A cookie as the extension reads it from Chrome (`chrome.cookies.Cookie`, the fields an import
 * uses). `domain` is as Chrome gives it and `hostOnly` is false for a domain cookie;
 * `expirationDate` is Unix seconds, absent for a session cookie; `partitioned` marks a cookie
 * kept for one top-level site.
 */
export interface ChromeExtensionCookie {
  domain: string;
  hostOnly: boolean;
  name: string;
  value: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: "unspecified" | "no_restriction" | "lax" | "strict";
  expirationDate?: number;
  partitioned?: boolean;
}

/**
 * User-channel events of the agent browser. The built-in backend's go to every admin; a chrome
 * backend's go to the user whose Chrome it is, as do `builtin_browser_backend` and
 * `builtin_browser_extension`.
 */
export type BuiltinBrowserServerEvent =
  /**
   * A backend's whole tab list. `backend` names whose: a desktop admin hears both the built-in
   * browser's and their own Chrome's, and the two lists must not overwrite each other.
   */
  | {
      type: "builtin_browser_tabs";
      tabs: BuiltinBrowserTab[];
      activeTabId: number | null;
      backend: BrowserBackend;
    }
  /** Create a guest for `url`, then POST /tabs/claim with `requestId` once it has a webContents id. */
  | {
      type: "builtin_browser_open";
      partition?: string;
      requestId: string;
      url: string;
      activate: boolean;
      openerTabId?: number;
      sessionId?: string;
    }
  | { type: "builtin_browser_close"; tabId: number }
  /** A draft or healed conversation acquired its permanent id. */
  | { type: "builtin_browser_session"; fromSessionId: string; sessionId: string }
  | {
      type: "builtin_browser_activity";
      tabId: number;
      busy: boolean;
      action: BuiltinBrowserAction;
      sessionId?: string;
      /**
       * A pointer gesture of the busy action (a window draws the agent's cursor along it); sent
       * as often as the agent moves, so it changes nothing else the event says.
       */
      pointer?: BuiltinBrowserPointer;
    }
  /** The shell measured the browser's load (see BuiltinBrowserMetrics). */
  | { type: "builtin_browser_metrics"; metrics: BuiltinBrowserMetrics }
  /**
   * A Session's turn lease started, changed (a tab added, control taken or handed back, the
   * setting switched) or ended (`lease: null`). `backend` names whose browser it holds.
   */
  | {
      type: "builtin_browser_control";
      backend: BrowserBackend;
      sessionId: string;
      lease: BuiltinBrowserLease | null;
    }
  /** The user switched backend (PUT /backend); every window of theirs follows. */
  | { type: "builtin_browser_backend"; backend: BrowserBackend }
  /** The user's Chrome connected, went away, was replaced by another Chrome of theirs, or was revoked. */
  | {
      type: "builtin_browser_extension";
      state: "connected" | "disconnected" | "replaced" | "revoked";
      extension?: BrowserExtensionRecord;
    };

// ---------------------------------------------------------------------------
// The browser routes' wire shapes (GET|PUT /api/builtin-browser/* and the
// extension pairing surface). Moved from the server's api/types.ts — the same
// vocabulary package that owns BrowserBackend and the tab shapes above owns
// their DTOs; the server's api contract re-exports them unchanged.
// ---------------------------------------------------------------------------

/**
 * What a backend's link can do. The shell cannot create tabs (the Web App's <webview> does) and
 * throttles and measures its guests; the extension creates, closes and focuses tabs itself and
 * has no cookie store the server may touch. A machine's hub link (the server that added it) is
 * the extension's kind, but its tabs belong to Sessions and it hears the agents' activity.
 */
export interface BrowserLinkCapabilities {
  /** `open-tab`, `close-tab` and `activate-tab` are answered (chrome, hub). */
  createsTabs: boolean;
  /** `throttle` and the `metrics` events (builtin). */
  throttles: boolean;
  /** `set-cookies` and `clear-data` (builtin). */
  cookieStore: boolean;
  /** Each tab belongs to a Session, and an action sees only its own Session's (builtin, hub). */
  sessionScoped: boolean;
  /** `activity` is answered: the far side shows the agents at work itself (hub). */
  hearsActivity: boolean;
}

/**
 * Why the agent browser cannot be driven. Built-in: not under the desktop shell, a shell too old
 * to host it, or no app window to host a new tab. Chrome: this user has no paired extension, it
 * is paired but not connected now, or an admin switched Chrome connections off server-wide. On a
 * machine (a server another one started as its machine): the browser is the person's own on the
 * server that added it, and that server is not connected to this machine now
 * (`hub_disconnected`).
 */
export type BuiltinBrowserUnavailableReason =
  | "not_desktop"
  | "shell_unsupported"
  | "no_window"
  | "extension_not_paired"
  | "extension_disconnected"
  | "extension_disabled"
  | "hub_disconnected";

/** One backend as GET /status lists it for the caller. */
export interface BrowserBackendInfo {
  backend: BrowserBackend;
  available: boolean;
  reason?: BuiltinBrowserUnavailableReason;
  /** chrome: the caller's connected extension, else the one seen most recently; absent when none is paired. */
  extension?: {
    id: string;
    name: string;
    version: string;
    connected: boolean;
    lastSeenAt: string | null;
  };
}

/**
 * GET /api/builtin-browser/status: the caller's effective backend (`backend`) — whether it can
 * be driven now, its tabs — and every backend this server offers the caller (`backends`).
 */
export interface BuiltinBrowserStatus {
  /** Whether the effective backend can be driven now. */
  available: boolean;
  reason?: BuiltinBrowserUnavailableReason;
  backend: BrowserBackend;
  backends: BrowserBackendInfo[];
  tabs: BuiltinBrowserTab[];
  activeTabId: number | null;
  /** The shell's latest measurement of the built-in browser's load; absent before its first one, and on chrome. */
  metrics?: BuiltinBrowserMetrics;
  /**
   * The backend's turn leases: with a `sessionId`, that Session's alone (its `control` says
   * whether the user holds the browser now). Absent from an older server.
   */
  leases?: BuiltinBrowserLease[];
  /** Where this user's link clicks open (`ui_prefs.browserLinks`, built-in when unset). */
  links?: BrowserLinks;
}

/** GET / PUT /api/builtin-browser/user-input: the caller's "Let me use the browser while the Agent drives". */
export interface BrowserUserInputResponse {
  allowWhileDriving: boolean;
}

/** GET / PUT /api/builtin-browser/backend: the caller's backend and the ones they may choose. */
export interface BrowserBackendResponse {
  backend: BrowserBackend;
  choices: BrowserBackend[];
}

/** PUT /api/builtin-browser/links: where this user's link clicks open from now on. */
export interface BrowserLinksResponse {
  links: BrowserLinks;
}

/** GET /api/builtin-browser/extension. */
export interface BrowserExtensionsResponse {
  paired: BrowserExtensionRecord[];
  /** The id of the connected one, when one is. */
  connected?: string;
  /** The admin's server-wide switch (`ServerSettings.browserExtensionsEnabled`). */
  enabled: boolean;
}

/**
 * POST /api/builtin-browser/extension/pairings: a one-time code for the signed-in user, valid
 * for ten minutes, used once; the dialog shows it beside the server address.
 */
export interface BrowserExtensionPairingResponse {
  /** 43 base64url characters. */
  code: string;
  /** ISO time the code stops working. */
  expiresAt: string;
  /**
   * The address the browser reaches this server at, which the extension pairs with: the public
   * origin (scheme, host and port; from the forwarded headers when the server trusts a proxy).
   * Null only from an older server, which echoed the request's `Origin` and had none to echo for
   * a call that carried no `Origin`.
   */
  origin: string | null;
}

/** GET /api/builtin-browser/extension/download: the extension's zip on the release mirror. */
export interface BrowserExtensionDownloadResponse {
  /** Null while the mirror is unreachable or its newest release carries no zip. */
  mirror: string | null;
}

/** POST /api/builtin-browser/extension/pair (no cookie: the extension's own request). */
export interface BrowserExtensionPairRequest {
  code: string;
  /** How the extension names this Chrome, e.g. "Chrome 130 on macOS" (1–80 characters). */
  name: string;
  /** The extension's own version (manifest.version). */
  version: string;
}

/** What /extension/pair answers: the long-lived token, shown once and stored only hashed here. */
export interface BrowserExtensionPairResponse {
  extensionId: string;
  /** Rides the WebSocket's subprotocol list as `token.<token>`; never a URL. */
  token: string;
  /** This server's install id (a stable name for the data root); null when it is unknown. */
  installId: string | null;
  user: { userId: string; displayName: string | null };
  serverVersion: string;
}

/**
 * The extension WebSocket's close codes (`/api/builtin-browser/extension/ws`). Besides these the
 * server closes with 1012 when it restarts or hot-swaps (reconnect with the usual backoff).
 *
 * - 4001 replaced: another extension of the same user connected (last connected wins); do not
 *   auto-retry.
 * - 4003 revoked: the pairing was revoked (or the token was); forget this server.
 * - 4005 protocol_mismatch: no `penguin-browser.1` subprotocol, or a hello the server does not
 *   speak; the extension needs updating.
 * - 4008 ping_timeout: two pings (or the hello) went unanswered.
 * - 4009 disabled: an admin switched Chrome connections off; retry hourly.
 */
export type BrowserExtensionCloseCode = 4001 | 4003 | 4005 | 4008 | 4009;

/** GET /api/builtin-browser/tabs. */
export interface BuiltinBrowserTabsResponse {
  tabs: BuiltinBrowserTab[];
  activeTabId: number | null;
}

/**
 * POST /api/builtin-browser/tabs/:tab/scan — GenericAgent's web_scan, with element refs (`[@12]`):
 * the viewport by default, the whole page with `full`, one element's subtree with `within`.
 */
export interface BuiltinBrowserScanResult {
  tab: BuiltinBrowserTab;
  tabs: BuiltinBrowserTab[];
  activeTabId: number | null;
  /** Simplified HTML, or plain text with `textOnly`. */
  content?: string;
  truncated?: boolean;
  /** The viewport scan only: how many interactive elements lie above and below the viewport. */
  offscreen?: { above: number; below: number };
}

/** POST /api/builtin-browser/tabs/:tab/exec (and click / type) — GenericAgent's web_execute_js. */
export interface BuiltinBrowserExecResult {
  status: "success" | "failed";
  tabId: number;
  /** The script's JSON-safe return value. */
  value?: unknown;
  error?: string;
  /** The page navigated or reloaded while the script ran. */
  reloaded?: boolean;
  /** Tabs opened while the call ran (popups, target=_blank). */
  newTabs?: { id: number; url: string }[];
  /** Text that appeared during the call and may be gone again (toasts, flashes). */
  transients?: string[];
  diff?: { changed: number; topChange?: string };
  suggestion?: string;
  /**
   * click only: where the trusted click landed and the element the hit test found there — the
   * target itself, or the label or control it sits in.
   */
  clicked?: { x: number; y: number; tag?: string; text?: string };
  /**
   * type only: what the field held once the text was typed. `match`: `exact` (it holds the text,
   * or ends with it when typing went where focus was), `changed` (the page reformatted or cut it),
   * `unchanged` (it did not take the text; the call failed). `value` is absent for a password
   * field, and cut at 200 characters.
   */
  typed?: { match: "exact" | "changed" | "unchanged"; value?: string };
  /** The page's dialogs the call answered, in order (see BuiltinBrowserDialog). */
  dialogs?: BuiltinBrowserDialog[];
}

/**
 * POST /api/builtin-browser/tabs/:tab/wait: whether what the call waited for came about — an
 * element visible, a text shown, an element gone — and when. A wait that ran out is `failed` with
 * an `error`, not an HTTP error.
 */
export interface BuiltinBrowserWaitResult {
  status: "success" | "failed";
  tabId: number;
  /** How long the call waited, ms. */
  waitedMs: number;
  /** The element that appeared (a wait for an element). */
  matched?: { tag: string; text: string };
  error?: string;
  /** The page navigated while the call waited. */
  reloaded?: boolean;
}

/**
 * A dialog the page opened during an exec, click or type, which the call answered so the page
 * would not block: an alert is accepted, and a confirm, prompt or leave-page dialog dismissed
 * unless the request said `acceptDialogs`.
 */
export interface BuiltinBrowserDialog {
  type: "alert" | "confirm" | "prompt" | "beforeunload";
  message: string;
  accepted: boolean;
}

/**
 * POST /api/builtin-browser/tabs/:tab/viewport: the tab as it stands (its `viewport` absent while
 * it fits the panel), and the page's viewport as the page itself reports it once the change took.
 */
export interface BuiltinBrowserViewportResult {
  tab: BuiltinBrowserTab;
  /** `innerWidth` × `innerHeight`, CSS px. */
  width: number;
  height: number;
  /** `devicePixelRatio`: a screenshot is `width × scale` pixels wide. */
  scale: number;
}

/** POST /api/builtin-browser/tabs/:tab/screenshot. */
export interface BuiltinBrowserScreenshot {
  mime: "image/png";
  /** Base64. */
  data: string;
}

export type BuiltinBrowserImportBrowser =
  "chrome" | "edge" | "brave" | "chromium" | "vivaldi" | "opera" | "arc" | "firefox";

/** One profile of a system browser that can be imported from. */
export interface BuiltinBrowserImportSource {
  /** `<browser>:<profile dir>`, e.g. `chrome:Default`. */
  id: string;
  browser: BuiltinBrowserImportBrowser;
  browserName: string;
  /** The profile's directory name. */
  profile: string;
  /** The profile's display name. */
  profileName: string;
  hasCookies: boolean;
  hasHistory: boolean;
  /**
   * How the source is read. Absent: the profile's own files on this computer. `extension`: the
   * user's connected Chrome extension (id `chrome-extension`), which hands over the cookies of
   * the Chrome profile it runs in once the user allows it in Chrome; cookies only, and
   * `profile` / `profileName` name the extension's Chrome.
   */
  via?: "extension";
}

export interface BuiltinBrowserImportSourcesResponse {
  sources: BuiltinBrowserImportSource[];
  /**
   * Why the user's Chrome extension is not among `sources`: none is paired, the paired one is not
   * connected now, or an admin switched Chrome connections off. Absent when it is listed, and on
   * a server that offers no Chrome backend at all.
   */
  extension?: "extension_not_paired" | "extension_disconnected" | "extension_disabled";
}

/** POST /api/builtin-browser/import. */
export interface BuiltinBrowserImportRequest {
  sessionId?: string;
  projectId?: string;
  sourceId: string;
  cookies?: boolean;
  history?: boolean;
  /** Only cookies of these sites (a domain matches itself and its subdomains). */
  domains?: string[];
}

/**
 * Why a cookie the import found stayed behind. `app_bound`: Chrome's app-bound encryption
 * (Chrome 127+ on Windows), which only Chrome itself can undo. `dpapi`, `keychain`, `keyring`:
 * the platform would not give up the browser's cookie key (Windows DPAPI, the macOS Keychain,
 * the Linux desktop keyring). `undecryptable`: no key at hand fits the value. `partitioned`: it
 * belongs to one context only — a partitioned (CHIPS) cookie kept for one top-level site, or a
 * Firefox container's. `expired`: past its expiry.
 */
export type BuiltinBrowserCookieSkipReason =
  "app_bound" | "dpapi" | "keychain" | "keyring" | "undecryptable" | "partitioned" | "expired";

export interface BuiltinBrowserCookieSkip {
  reason: BuiltinBrowserCookieSkipReason;
  count: number;
}

/**
 * What else an import reports, as a code (and counts) the Web App and the CLI word in the
 * reader's language; the server sends no prose. `store`: which of the profile's stores.
 */
export type BuiltinBrowserImportNote =
  /** The profile holds no cookie store. */
  | { code: "no_cookie_store" }
  /** The profile holds no history (an extension source never does). */
  | { code: "no_history" }
  /** The browser holds the store open (Windows): closing it lets the import read it. */
  | { code: "store_busy"; store: "cookies" | "history" }
  /** The store could not be copied or opened. */
  | { code: "store_unreadable"; store: "cookies" | "history" }
  /** The built-in browser refused `count` cookies; `errors` holds up to three of its messages, verbatim. */
  | { code: "cookies_not_set"; count: number; errors: string[] };

export interface BuiltinBrowserImportResult {
  sourceId: string;
  /** The browser imported from, as the source names it ("Chrome", "Firefox"). */
  browserName: string;
  cookies?: {
    found: number;
    imported: number;
    skipped: number;
    failed: number;
    /** Why the skipped cookies stayed behind: one entry per reason that occurred; the counts add up to `skipped`. */
    skips: BuiltinBrowserCookieSkip[];
  };
  history?: { found: number; imported: number };
  notes: BuiltinBrowserImportNote[];
}

export interface BuiltinBrowserHistoryEntry {
  url: string;
  title: string;
  visitCount: number;
  /** Epoch ms. */
  lastVisitAt: number;
  /** `builtin` for pages visited in the built-in browser, else the browser it was imported from. */
  source: string;
}

export interface BuiltinBrowserHistoryResponse {
  entries: BuiltinBrowserHistoryEntry[];
}

/**
 * GET / PUT /api/builtin-browser/settings: the browser's own settings, a file of the server's
 * that is read and written without the desktop shell. PUT takes the whole object.
 */
export interface BuiltinBrowserSettings {
  /**
   * The page a new tab opens when it is given no address — the panel's "+", an agent's new tab
   * — and the toolbar's Home button goes to: an http(s) address, or null for none (a new tab is
   * then blank). PUT takes a bare host too and answers the address as stored.
   */
  homepage: string | null;
}

export type DesktopBrowserEvent =
  | { kind: "tab"; tab: BuiltinBrowserTab }
  | { kind: "tab-closed"; tabId: number }
  /**
   * window.open / target=_blank inside a guest (the shell denied it and asks for a tab instead),
   * or the context menu's "Open link in new tab". `background`: the tab should open behind the
   * current one, as a middle-click or that menu entry does in Chrome.
   */
  | { kind: "open-request"; url: string; openerTabId: number; background?: boolean }
  /** One of the tab's CDP events a `cdp` command's `events` asked for. */
  | { kind: "cdp-event"; tabId: number; method: string; params: Record<string, unknown> }
  /**
   * The tab's renderer went away (Electron's render-process-gone reason and exit code). The tab
   * stays; its `tab` events carry `crashed` until the page is reloaded, and the shell refuses
   * CDP commands for it meanwhile (`tab_crashed`).
   */
  | { kind: "tab-crashed"; tabId: number; reason: string; exitCode: number }
  /**
   * The shell's measurement of its guests (every ~10 s while there are any, and once more
   * shortly after one closes, empty after the last): each tab's memory and CPU, and the pages'
   * memory together, a process shared by two tabs counted once.
   */
  | { kind: "metrics"; tabs: BuiltinBrowserTabMetrics[]; totalKB: number }
  /**
   * Chrome only: the tab still exists in Chrome but the agent may no longer drive it — the user
   * pressed Cancel on Chrome's debugging bar (`user`), the debugger went away otherwise
   * (`detached`), or the page is one Chrome lets no extension attach to (`restricted`). The
   * extension fails that tab's pending commands with the error `tab_released`.
   */
  | { kind: "tab-released"; tabId: number; reason: "user" | "detached" | "restricted" }
  /**
   * The user took control of a leased tab, or handed it back to the Agent: from the extension's
   * popup (chrome), or — on a machine — told by the hub, whose window the user did it in.
   */
  | { kind: "control"; tabId: number; to: BuiltinBrowserControl };

export interface DesktopBrowserEventMessage {
  type: "desktop-browser-event";
  event: DesktopBrowserEvent;
}
