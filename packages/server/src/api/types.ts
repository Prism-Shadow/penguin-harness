/**
 * Web API DTO contract — browser-safe facade (`@prismshadow/penguin-server/api`) aggregating
 * every domain library's pure wire-DTO subpath plus the two cross-domain aggregations that
 * only the API boundary sees whole (`UiPrefs` and `ServerEvent`).
 *
 * Docs: packages/docs/content/server-api.{zh,en}.md (site path /docs/server-api).
 */
import type {
  BackgroundSettingsDto,
  OwnFontsDto,
  OwnThemeDto,
  PinnedBalance,
} from "@prismshadow/penguin-library-auth/types";
import type { StreamControlEvent } from "@prismshadow/penguin-library-http/types";
import type { UserInfo } from "@prismshadow/penguin-library-principal/types";
import type {
  BrowserBackend,
  BuiltinBrowserServerEvent,
  MachineEvent as MachineEventEnvelope,
  MachineRelayEvent,
  MachinesChangedEvent,
} from "@prismshadow/penguin-library-machine/types";
import type {
  CredentialsUpdatedEvent,
  ToolBindingsChangedEvent,
} from "@prismshadow/penguin-library-model/types";
import type { CompanyServerEvent } from "@prismshadow/penguin-library-organization/types";
import type { PluginModulesChangedEvent } from "@prismshadow/penguin-library-plugin/types";
import type {
  ScheduleNotification,
  SessionServerEvent,
} from "@prismshadow/penguin-library-session/contract";
import type { StoredKeybindings } from "@prismshadow/penguin-library-setting/types";
import type {
  AppCenterLayout,
  WorkbenchServerEvent,
} from "@prismshadow/penguin-library-workbench/api-types";
import type { DraftShortcut } from "@prismshadow/penguin-library-workspace/drafts";

// ---------------------------------------------------------------------------
// Cross-domain API aggregations (UiPrefs and ServerEvent)
// ---------------------------------------------------------------------------

/** User UI preferences (SQLite ui_prefs, free-form JSON; known keys declared here). */
export interface UiPrefs {
  theme?: "light" | "dark";
  lastProjectId?: string;
  /** Whether the "no API key configured" guide has already been shown: once ever (on first visit to the chat page). */
  credentialGuideSeen?: boolean;
  /** The initial-password notice banner (app layout) was permanently dismissed by the user. */
  initialPasswordBannerDismissed?: boolean;
  /**
   * "I have dealt with this" markers for the dismissible to-do badges, per Project id and then
   * per trail (`skills` / `models` / `errors`). Each value is the SIGNATURE of what was waved
   * away rather than a hidden flag, so anything new raises the dot again (web's
   * `lib/todo-badges.ts`). Replaced whole on every write, like `draftShortcuts`: the merge is
   * shallow, so this whole map is one field.
   */
  todoDismissed?: Record<string, Record<string, string>>;
  /**
   * Notices the user closed, by notice id (a machine's model keys only this server's environment
   * holds: `machine-env-only:<machine id>`), each the SIGNATURE of what it named when closed — its
   * items sorted, one per line — so it comes back when a new item appears (web's
   * `lib/notice-dismissals.ts`). Replaced whole on every write, like `todoDismissed`.
   */
  noticesDismissed?: Record<string, string>;
  /**
   * The version this account last ran, which the Web App's one-time "updated to" notice compares
   * the running version against. Absent = no record (nothing is announced; the version is recorded).
   */
  lastSeenVersion?: string;
  /**
   * The draft screen's user-defined shortcuts, in display order. Replaced whole on every write
   * (the merge is shallow, so the array is one field like any other) and bounded on write by
   * services/draft-shortcuts.ts — count, title length and prompt length — because this is the one
   * known key holding user-authored text rather than a flag or an id.
   */
  draftShortcuts?: DraftShortcut[];
  /** Keyboard shortcut overrides, replaced whole on every write and validated by the keybindings validator (the setting domain library). */
  keybindings?: StoredKeybindings;
  /** Personal company-mode switch (default on): off only hides this user's mode switch; organizations keep running. */
  companyMode?: boolean;
  /** The work mode the user last chose in the shell: development (default) or company. */
  workMode?: "dev" | "company";
  /** The organization last opened in company mode, as `<projectId>/<orgId>`. */
  lastOrgKey?: string;
  /** The one group balance shown beside the user name (pinned on the models page); null when unpinned. */
  pinnedBalance?: PinnedBalance | null;
  /**
   * The apps the user muted, by Project id: each an app key as the sidebar's app rows name it
   * (`<agentId>/<workbenchId>`, a machine's prefixed `<machineId>:`, a system app's
   * `system_agent/<page key>`). Replaced whole on every write; an unmuted app leaves the list.
   */
  mutedApps?: Record<string, string[]>;
  /**
   * The browser this user's agents drive. Written only through PUT /api/builtin-browser/backend
   * (PUT /api/me/prefs refuses it): absent means built-in for an admin on the desktop, chrome
   * everywhere else.
   */
  browserBackend?: BrowserBackend;
  /**
   * "Let me use the browser while the Agent drives" (default off). Written only through PUT
   * /api/builtin-browser/user-input, a person's own gesture (PUT /api/me/prefs refuses it), so an
   * agent's token cannot lift the block on the user's input or take it away.
   */
  browserAllowWhileDriving?: boolean;
  /**
   * Where a plain click on a web link in a conversation opens in the desktop app: the built-in
   * browser (absent, the default) or the system's default browser. Written only through PUT
   * /api/builtin-browser/links (PUT /api/me/prefs refuses it).
   */
  browserLinks?: "builtin" | "system";
  // ----- The Settings pages' preferences, which follow the account to every browser. Each is
  // the value the Web App keeps in that browser's cache (see its lib/account-sync), validated on
  // write by services/account-settings.ts for shape only: the Web App decides what a value
  // means and reads anything it does not know as its default. `null` reads as unset.
  /** Light / dark / follow the system. */
  themeMode?: string | null;
  /** Which theme renders the app (a theme id). */
  themeId?: string | null;
  /** The accent preset, or "neutral" for the theme's own. */
  accent?: string | null;
  /** The root text size step. */
  textSize?: string | null;
  /** The Latin face paired over the theme's own ("theme" = keep the theme's). */
  fontLatin?: string | null;
  /** The CJK face paired over the theme's own ("theme" = keep the theme's). */
  fontCjk?: string | null;
  /** The code's font: the theme's, or "own". */
  fontMono?: string | null;
  /** The user's own fonts, which show where the choice of that kind is "own". */
  ownFonts?: OwnFontsDto | null;
  /** The user's own themes, each a base theme and the values that differ from it. */
  ownThemes?: OwnThemeDto[] | null;
  /** The id of the own theme that shows; none when absent. */
  ownTheme?: string | null;
  /** Interface language: zh / en / system. */
  lang?: string | null;
  /** Display currency for prices. */
  currency?: string | null;
  /** The terminal's appearance: light / dark / follow the app. */
  terminalTheme?: string | null;
  /** Whether tool cards name the built-in tools by their short alias. */
  toolAliases?: boolean | null;
  /** How the conversation shows thinking and tool steps (the Web App's "standard", "expanded", "compact"). */
  activityDisplayMode?: string | null;
  /** Whether task-completion notifications were asked for (each browser still needs its own OS permission). */
  notifications?: boolean | null;
  /** Whether the floating dock launcher was put away. */
  launcherHidden?: boolean | null;
  /** Mid-run send mode: steer or queue as a follow-up. */
  steerMode?: string | null;
  /** The send key in chats and channels: Enter or the platform modifier plus Enter. */
  sendShortcut?: string | null;
  /** Whether the composer sends picked images at original quality rather than normalized. */
  uploadOriginalImages?: boolean | null;
  /** The plugin market's view, list or cards, in older clients: the market has one view now. */
  pluginsLayout?: string | null;
  /** The custom background's display settings; the image itself is GET|PUT /api/me/background-image. */
  background?: BackgroundSettingsDto | null;
  /**
   * Which background image the account holds, as an opaque id that changes whenever the image
   * does; absent or null when it holds none. Written only by PUT /api/me/background-image (PUT
   * /api/me/prefs refuses it): a browser compares it with the image it has cached and fetches the
   * image only when they differ.
   */
  backgroundImageId?: string | null;
  /**
   * The account's own arrangement of each Project's App Center, by Project id. Replaced only by
   * PUT /api/projects/:projectId/app-center/layout (PUT /api/me/prefs refuses it), which checks
   * the arrangement and lets go of those of Projects that no longer exist.
   */
  appCenterLayouts?: Record<string, AppCenterLayout>;
  [key: string]: unknown;
}

export interface PrefsResponse {
  prefs: UiPrefs;
}

/** GET /api/admin/users. */
export interface AdminUsersResponse {
  users: UserInfo[];
}

export interface AdminUserCreateRequest {
  /** Username, i.e. user_id: `^[a-z][a-z0-9_]{1,31}$`. */
  userId: string;
  /** Initial password (at least 8 characters), flagged as an initial password. */
  password: string;
}

/** POST /api/admin/users. */
export interface AdminUserCreateResponse {
  user: UserInfo;
}

export interface AdminPasswordResetRequest {
  /** New password (at least 8 characters); flagged as initial except on admin self-reset, and invalidates all of the user's sessions. */
  password: string;
}

// Server event stream
type HostServerEvent =
  /** The served web assets were hot-swapped by a platform upgrade: clients reload to pick them up. */
  | { type: "web_updated"; rev: string }
  /**
   * The server's imported theme packs changed (one was imported, replaced or removed): every
   * signed-in tab re-reads `GET /api/themes`. No payload; on the user channel of everyone online.
   */
  | { type: "themes_changed" }
  /**
   * What an Agent has installed changed through this server: a plugin, a Skill, a hook package or
   * an MCP server was installed, imported, updated or uninstalled. A tab that shows the Agent's
   * lists reads `GET …/agents/:agentId/plugins` again. On the user channel of everyone who can
   * see the Project. A file edited by hand raises no event.
   */
  | { type: "agent_installs_changed"; projectId: string; agentId: string }
  /**
   * The App re-assembled itself (a plugin was installed, removed, enabled or disabled), so what
   * `GET /api/contributions` answers may have changed — the plugin server modules it lists in
   * `modules` among it, which decide whether a plugin's web half is drawn. Every signed-in tab
   * re-reads it. Published once the new App answers. No payload; on the user channel of
   * everyone online.
   */
  | { type: "contributions_changed" };

// Keep the historical public alias, including workbench notifications.
export type ScheduleServerEvent = ScheduleNotification | WorkbenchServerEvent;

// Only the API boundary knows every domain carried by the stream.
export type ServerEvent =
  | StreamControlEvent
  | HostServerEvent
  | SessionServerEvent
  | ScheduleServerEvent
  | CredentialsUpdatedEvent
  | ToolBindingsChangedEvent
  | PluginModulesChangedEvent
  | CompanyServerEvent
  | BuiltinBrowserServerEvent
  | MachineServerEvent;
export type MachineServerEvent = MachinesChangedEvent | MachineRelayEvent<ServerEvent>;
export type MachineEvent = MachineEventEnvelope<ServerEvent>;

// ---------------------------------------------------------------------------
// Domain library pure wire-DTO re-exports
// ---------------------------------------------------------------------------

export type { SessionSource } from "@prismshadow/amsp";
export type { HarnessHistoryEntry, IfacesSummary } from "@prismshadow/penguin-core";
export type { ElidedBody } from "@prismshadow/penguin-core/interfaces";
export type { IfaceChange, IfacesDiff, MemberChange, ModuleChange } from "@prismshadow/penguin-hmr";

export type * from "@prismshadow/penguin-library-agent/types";
export { AVATAR_MAX_CHARS } from "@prismshadow/penguin-library-agent/types";

export type * from "@prismshadow/penguin-library-agent-api/types";

export type * from "@prismshadow/penguin-library-auth/types";
export { BACKGROUND_IMAGE_MAX_CHARS } from "@prismshadow/penguin-library-auth/types";

export type * from "@prismshadow/penguin-library-http/types";
export { sessionKindPath } from "@prismshadow/penguin-library-http/types";

export type * from "@prismshadow/penguin-library-machine/types";
export {
  API_SOCKET_PATH,
  MACHINE_PHASES,
  SESSION_COOKIE,
  apiSocketPath,
} from "@prismshadow/penguin-library-machine/types";

export type * from "@prismshadow/penguin-library-messaging/vocabulary";
export type { MessagingChannel } from "@prismshadow/penguin-library-messaging/vocabulary";
export type * from "@prismshadow/penguin-library-model/types";
export type * from "@prismshadow/penguin-library-observability/types";

export type * from "@prismshadow/penguin-library-organization/types";
export type {
  Employment,
  OrgStatus,
  UnreadableChart,
} from "@prismshadow/penguin-library-organization/types";
export { TICKET_SLUG_PATTERN } from "@prismshadow/penguin-library-organization/types";

export type * from "@prismshadow/penguin-library-plugin/types";
export type {
  AgentAuthor,
  PluginModuleRequestView,
  PluginModuleState,
  PluginModuleStatus,
  UnsatisfiedPlugin,
} from "@prismshadow/penguin-library-plugin/types";
export type { UserInfo } from "@prismshadow/penguin-library-principal/types";
export type * from "@prismshadow/penguin-library-project/types";
export type * from "@prismshadow/penguin-library-session/contract";

export type * from "@prismshadow/penguin-library-setting/types";
export type { ServerSettingsResponse } from "@prismshadow/penguin-library-setting/types";
export {
  DESKTOP_LINK_PATH,
  DESKTOP_LINK_REPLACED,
  HOST_COMMANDS,
  LEGACY_HOST_COMMANDS,
  UPDATE_REFUSAL_MARKERS,
} from "@prismshadow/penguin-library-setting/types";

export type * from "@prismshadow/penguin-library-trace/types";
export type * from "@prismshadow/penguin-library-workbench/api-types";

export type * from "@prismshadow/penguin-library-workspace/drafts";
export {
  DRAFTS_PATCH_MAX_ENTRIES,
  DRAFT_KINDS,
  DRAFT_OVER_MAX_MARKS,
  DRAFT_SESSION_ID,
  DRAFT_VALUE_MAX_CHARS,
  draftMark,
} from "@prismshadow/penguin-library-workspace/drafts";
export type * from "@prismshadow/penguin-library-workspace/types";
