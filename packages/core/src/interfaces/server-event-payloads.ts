/**
 * Shared user-channel SSE event wire vocabulary referenced by `ServerEvent` across domain
 * packages (`@prismshadow/penguin-library-project`, `@prismshadow/penguin-library-machine`,
 * and `@prismshadow/penguin-library-organization`).
 *
 * Keeping only the wire payloads that cross domain boundaries in this neutral, browser-safe
 * leaf lets domain-specific contracts stay with their owning packages without introducing
 * reverse dependencies into the projects domain.
 */

// ---------------------------------------------------------------------------
// Organization channel wire vocabulary (carried by CompanyServerEvent)
// ---------------------------------------------------------------------------

export type OrgChannelNoticeKind =
  | "employee_joined"
  | "employee_left"
  | "channel_created"
  | "channel_archived"
  | "channel_unarchived"
  | "channel_joined"
  | "channel_invited"
  | "channel_left"
  | "channel_removed"
  | "budget_warned"
  | "budget_paused"
  /**
   * Legacy, read-only: ticket changes no longer write into a channel — the board is read from
   * the board and the overview's inbox. These three kinds stay so the lines already in an
   * organization's message files keep rendering; nothing writes them any more.
   */
  | "ticket_blocked"
  | "ticket_done"
  | "ticket_rejected";

export interface OrgChannelNotice {
  kind: OrgChannelNoticeKind;
  params: Record<string, string>;
}

export interface OrgChannelMessage {
  id: string;
  /** ISO 8601 UTC. */
  time: string;
  /** `agent:<id>` / `user:<id>` / `system`. */
  sender: string;
  hop: number;
  text: string;
  /** Principals mentioned, `all` included. */
  mentions: string[];
  refs?: { ticket?: string; session?: string; replyTo?: string };
  /** Present on `system` lines the server wrote with a structured notice; absent on lines from before the field existed. */
  notice?: OrgChannelNotice;
}

// ---------------------------------------------------------------------------
// Builtin-browser user-channel event wire vocabulary (carried by ServerEvent)
// ---------------------------------------------------------------------------

/** The browser an agent drives: the desktop's built-in one, or the user's own Chrome. */
export type BrowserBackend = "builtin" | "chrome";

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
