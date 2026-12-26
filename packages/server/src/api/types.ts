/**
 * Web API DTO contract — request/response/SSE types shared between server routes, the
 * frontend SPA, desktop, CLI, and plugins (`@prismshadow/penguin-server/api`).
 *
 * Conventions:
 *   - DTO fields use camelCase; AMSP records keep their snake_case envelope as-is.
 *   - Domain DTOs live in their owning `library/*` packages and are re-exported here as
 *     type-only (or pure browser-safe constants) so frontend/plugin callers never pull
 *     Node-only or DI-bearing server modules.
 *   - Pure wire-DTO subpaths use `export type *`; mixed subpaths list explicit type
 *     re-exports until their DTOs are separated into a pure `./types` subpath.
 *
 * Docs: packages/docs/content/server-api.{zh,en}.md (site path /docs/server-api).
 */
import type { BackgroundSettingsDto } from "@prismshadow/penguin-library-auth/account-settings";
import type { PinnedBalance } from "@prismshadow/penguin-library-auth/me-routes";
import type { StreamControlEvent } from "@prismshadow/penguin-library-http/host-ports";
import type {
  BrowserBackend,
  BuiltinBrowserServerEvent,
} from "@prismshadow/penguin-library-machine";
import type {
  MachineEvent as MachineEventEnvelope,
  MachineRelayEvent,
  MachinesChangedEvent,
} from "@prismshadow/penguin-library-machine/contract";
import type {
  CredentialsUpdatedEvent,
  ToolBindingsChangedEvent,
} from "@prismshadow/penguin-library-model";
import type { CompanyServerEvent } from "@prismshadow/penguin-library-organization/types";
import type { PluginModulesChangedEvent } from "@prismshadow/penguin-library-plugin/plugin-modules";
import type { SessionServerEvent } from "@prismshadow/penguin-library-session";
import type { ScheduleNotification } from "@prismshadow/penguin-library-session/schedules";
import type { StoredKeybindings } from "@prismshadow/penguin-library-setting/types";
import type { AppCenterLayout } from "@prismshadow/penguin-library-workbench";
import type { WorkbenchServerEvent } from "@prismshadow/penguin-library-workbench/ports";
import type { DraftShortcut } from "@prismshadow/penguin-library-workspace/drafts";

// ---------------------------------------------------------------------------
// Server-owned UI preferences, SSE union, and browser-shared helpers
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
  /** The plugin market's view: the list (the default) or the cover cards. */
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

/**
 * The background image cap, in characters of the data URL: the same number the Web App encodes
 * against, so the browser and the server cannot disagree about what "too large" means.
 */
export const BACKGROUND_IMAGE_MAX_CHARS = 1024 * 1024;

export interface PrefsResponse {
  prefs: UiPrefs;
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

/**
 * Route id for a draft chat (`/chat/new`): the Session hasn't been persisted yet — the user may
 * still want to change the model or configure a key first. The actual Session is only created
 * once **the first message is sent**. Real session ids always start with `session-`, so there's
 * no collision; nor with parked draft conversations, whose route ids start with `draft-`.
 * Shared so the desktop tray's "New Session" opens the same draft route the Web App uses.
 */
export const DRAFT_SESSION_ID = "new";

/**
 * Paths whose answer depends on the KIND of session behind the request — the desktop shell's
 * own window (`sessionVia === "desktop"`: its update, tray and privacy relays, folder access,
 * revealing a file) or a first-login link (a password change without the old password). The
 * socket's handshake does not say how the cookie behind it was minted, so these are made over
 * HTTP: the socket answers them 421 `not_on_socket` and the Web App never sends them there.
 */
export function sessionKindPath(pathname: string): boolean {
  return (
    pathname === "/api/me/password" ||
    pathname === "/api/desktop" ||
    pathname.startsWith("/api/desktop/") ||
    /^\/api\/projects\/[^/]+\/dirs\/access$/.test(pathname) ||
    (pathname.startsWith("/api/") && pathname.endsWith("/reveal"))
  );
}

/**
 * English fragments of the CLI's `penguin update` refusals (packages/cli/src/i18n.ts
 * `update.*`), one per refusal reason: a clean exit whose output carries one is "unsupported".
 * The CLI's own tests read this list, so a refusal reworded without its marker fails there.
 * `needsYes` / `cancelled` are omitted: `--yes` makes the confirmation gate proceed
 * unconditionally, so neither can occur under the server.
 */
export const UPDATE_REFUSAL_MARKERS: readonly string[] = [
  "runs from a source checkout", // sourceCheckout
  "Cannot tell how this penguin was installed", // unknownInstall
  "could not be identified", // npmUnknownManager
  "does not run on Windows", // windowsUnsupported
  "cannot run your package manager for you", // windowsGlobalInstall
];

// ---------------------------------------------------------------------------
// Domain DTO re-exports (pure wire-DTO subpaths use `export type *`)
// ---------------------------------------------------------------------------

export type { SessionSource } from "@prismshadow/amsp";
export type { HarnessHistoryEntry, IfacesSummary } from "@prismshadow/penguin-core";
export type { ElidedBody } from "@prismshadow/penguin-core/interfaces";
export type { IfaceChange, IfacesDiff, MemberChange, ModuleChange } from "@prismshadow/penguin-hmr";

export type {
  AgentApiKeyCreateRequest,
  AgentApiKeyCreateResponse,
  AgentApiResponse,
  AgentArchiveImportResponse,
  AgentArchiveQuery,
  AgentAvatarRequest,
  AgentAvatarResponse,
  AgentCompactionConfigDto,
  AgentConfigDto,
  AgentConfigResponse,
  AgentConfigUpdateRequest,
  AgentCreateResponse,
  AgentDeleteResponse,
  AgentDeletionInfo,
  AgentDeletionResponse,
  AgentHooksConfigDto,
  AgentKernelUpdateResponse,
  AgentMemoryConfigDto,
  AgentModelConfigDto,
  AgentSchedulesConfigDto,
  AgentSkillsConfigDto,
  AgentSummary,
  AgentVaultConfigDto,
  AgentsResponse,
  McpServerTestResponse,
  MemoryFileInfo,
  MemoryFileResponse,
  MemoryFilesResponse,
  MemoryFolderFile,
  MemoryImportMode,
  MemoryImportRequest,
  MemoryImportResponse,
  MemoryOverviewResponse,
  MemoryScopeExport,
  MemoryScopeInfo,
  MemoryTransferFile,
  PluginUpdateRef,
  VaultEntryInfo,
  VaultEntryUpdate,
  VaultResponse,
  VaultUpdateRequest,
} from "@prismshadow/penguin-library-agent/types";
export { AVATAR_MAX_CHARS } from "@prismshadow/penguin-library-agent/types";

export type {
  AgentApiKeyInfo,
  AgentApiSettings,
  AgentApiUpdateRequest,
  ModelRefDto,
} from "@prismshadow/penguin-library-agent-api";

export type { UserInfo } from "@prismshadow/penguin-library-auth";
export type { BackgroundSettingsDto } from "@prismshadow/penguin-library-auth/account-settings";
export type {
  AdminPasswordResetRequest,
  AdminUserCreateRequest,
  AdminUserCreateResponse,
  AdminUsersResponse,
} from "@prismshadow/penguin-library-auth/admin-routes";
export type { AuthLoginRequest, AuthResponse } from "@prismshadow/penguin-library-auth/auth-routes";
export type {
  BackgroundImagePutResponse,
  BackgroundImageRequest,
  BackgroundImageResponse,
  DraftsPatchRequest,
  DraftsResponse,
  MeResponse,
  PasswordChangeRequest,
  PinnedBalance,
  UpdateProfileRequest,
  UpdateProfileResponse,
  UploadLimits,
} from "@prismshadow/penguin-library-auth/me-routes";

export type { ErrorBody, ErrorDetails } from "@prismshadow/penguin-library-http/errors";
export type { SkippedCode, SkippedPath } from "@prismshadow/penguin-library-http/remove-tree";
export type { SkippedPaths } from "@prismshadow/penguin-library-http/skipped-paths";

export type {
  BrowserBackend,
  BrowserBackendInfo,
  BrowserBackendResponse,
  BrowserExtensionCloseCode,
  BrowserExtensionPairRequest,
  BrowserExtensionPairResponse,
  BrowserExtensionPairingResponse,
  BrowserExtensionRecord,
  BrowserExtensionsResponse,
  BrowserHello,
  BrowserLinkCapabilities,
  BrowserLinks,
  BrowserLinksResponse,
  BrowserUserInputResponse,
  BuiltinBrowserAction,
  BuiltinBrowserControl,
  BuiltinBrowserCookieSkip,
  BuiltinBrowserCookieSkipReason,
  BuiltinBrowserDialog,
  BuiltinBrowserExecResult,
  BuiltinBrowserHistoryEntry,
  BuiltinBrowserHistoryResponse,
  BuiltinBrowserImportBrowser,
  BuiltinBrowserImportNote,
  BuiltinBrowserImportRequest,
  BuiltinBrowserImportResult,
  BuiltinBrowserImportSource,
  BuiltinBrowserImportSourcesResponse,
  BuiltinBrowserLease,
  BuiltinBrowserLoadWarning,
  BuiltinBrowserMetrics,
  BuiltinBrowserPointer,
  BuiltinBrowserPointerKind,
  BuiltinBrowserScanResult,
  BuiltinBrowserScreenshot,
  BuiltinBrowserServerEvent,
  BuiltinBrowserSettings,
  BuiltinBrowserStatus,
  BuiltinBrowserTab,
  BuiltinBrowserTabMetrics,
  BuiltinBrowserTabsResponse,
  BuiltinBrowserUnavailableReason,
  BuiltinBrowserViewport,
  BuiltinBrowserViewportResult,
  BuiltinBrowserWaitResult,
  ChromeExtensionCookie,
  DesktopBrowserCommand,
  DesktopBrowserCommandMessage,
  DesktopBrowserCookie,
  DesktopBrowserEvent,
  DesktopBrowserEventMessage,
  DesktopBrowserReplyMessage,
} from "@prismshadow/penguin-library-machine";
export type {
  CommandPolicyActionDto,
  CommandPolicyRuleDto,
  DirEntryInfo,
  DirListResponse,
  DirLocation,
  DirStandardFolders,
  InstalledPlugin,
  InstalledPluginsResponse,
  MachineCheck,
  MachineConfigSync,
  MachineDiagnosis,
  MachineEnvOnly,
  MachineInfo,
  MachineJob,
  MachinePhase,
  MachineReconnect,
  MachineServerStatus,
  MachineSkippedModel,
  MachineSocketFact,
  MachineSourceReach,
  MachineSshFailure,
  MachineUninstallRequest,
  MachineUseRefusal,
  MachinesAddRequest,
  MachinesCheckoutImage,
  MachinesResponse,
  MachinesStopUsingRequest,
  MachinesUseRequest,
  MachinesUseResponse,
  PluginInstallOutcome,
  SshHostRequest,
  SshHostResponse,
  SshHostSummary,
  SshHostsResponse,
} from "@prismshadow/penguin-library-machine/contract";
export {
  API_SOCKET_PATH,
  MACHINE_PHASES,
  SESSION_COOKIE,
  apiSocketPath,
} from "@prismshadow/penguin-library-machine/contract";

export type * from "@prismshadow/penguin-library-messaging/vocabulary";

export type {
  ConnectionSourceDto,
  CredentialInfo,
  DefaultModelOffer,
  EndpointModelListRequest,
  EndpointModelListResponse,
  ModelAudioDetectRequest,
  ModelAudioDetectResponse,
  ModelBalanceAmount,
  ModelBalanceErrorCode,
  ModelBalanceFailure,
  ModelBalanceReading,
  ModelBalanceResponse,
  ModelEffectiveConnection,
  ModelInfo,
  ModelOAuthErrorCode,
  ModelOAuthMode,
  ModelPricingDto,
  ModelProtocolDetectRequest,
  ModelProtocolDetectResponse,
  ModelProtocolProbeDto,
  ModelTestRequest,
  ModelTestResponse,
  ModelThinkingDto,
  ModelUpdateEntry,
  ModelVisionDetectRequest,
  ModelVisionDetectResponse,
  ModelVisionOutcome,
  ModelsResponse,
  ModelsUpdateRequest,
  PresetSyncMode,
  PresetSyncResponse,
  ProtocolProbeOutcome,
  ProviderConnectionDto,
  ProviderConnectionResponse,
  ProviderConnectionUpdate,
} from "@prismshadow/penguin-library-model";
export type {
  ModelOAuthCodeRequest,
  ModelOAuthCodeResponse,
  ModelOAuthStartRequest,
  ModelOAuthStartResponse,
  ModelOAuthStatusResponse,
} from "@prismshadow/penguin-library-model/model-oauth-routes";
export type {
  DefaultModelResponse,
  DefaultModelUpdateRequest,
  PresetSyncRequest,
} from "@prismshadow/penguin-library-model/models-routes";
export type {
  ModelScopeAuthFlowErrorCode,
  ModelScopeAuthFlowStatusResponse,
  ModelScopeAuthStartResponse,
  PlatformAuthFlowErrorCode,
  PlatformAuthFlowStatusResponse,
  PlatformAuthStartResponse,
} from "@prismshadow/penguin-library-model/platform-auth-flow";
export type { PlatformModelSyncResponse } from "@prismshadow/penguin-library-model/platform-auth-routes";

export type {
  ErrorContext,
  UsageAgentSeries,
  UsageBucket,
  UsageEntitySeriesCounts,
  UsageErrorCount,
  UsageErrorItem,
  UsageErrors,
  UsageErrorsPage,
  UsageGranularity,
  UsageGroupBy,
  UsageGroupRow,
  UsageModelSeries,
  UsageModelTotal,
  UsageModelTotals,
  UsageResponse,
  UsageSeriesPoint,
  UsageSessionResponse,
  UsageToolRow,
} from "@prismshadow/penguin-library-observability";
export type {
  UsageErrorKind,
  UsageErrorsClearResponse,
} from "@prismshadow/penguin-library-observability/usage-routes";

export type * from "@prismshadow/penguin-library-organization/types";
export { TICKET_SLUG_PATTERN } from "@prismshadow/penguin-library-organization/types";

export type {
  PluginConfigResponse,
  PluginConfigUpdateRequest,
} from "@prismshadow/penguin-library-plugin/routes/admin-plugin-config";
export type * from "@prismshadow/penguin-library-plugin/types";

export type {
  ChatDefaultsDto,
  CommandPolicyDto,
  MemberInfo,
  ProjectRole,
  ProjectSummary,
  SessionTracesResponse,
} from "@prismshadow/penguin-library-project";
export type {
  MemberAddRequest,
  MemberAddResponse,
  MembersResponse,
} from "@prismshadow/penguin-library-project/members-routes";
export type {
  ProjectCreateRequest,
  ProjectCreateResponse,
  ProjectDeleteResponse,
  ProjectUpdateRequest,
  ProjectUpdateResponse,
  ProjectsResponse,
} from "@prismshadow/penguin-library-project/projects-routes";

export type {
  ApprovalMode,
  ApprovalReason,
  GoalServerEvent,
  PendingFollowUpInfo,
  PendingSteeringInfo,
  SessionBackgroundTasks,
  SessionInfo,
  SessionSandbox,
  SessionSandboxMode,
  SessionSandboxNetwork,
  SessionSandboxPreset,
  SessionStatus,
  SubagentRuntimeInfo,
  UnavailableSandboxBackend,
} from "@prismshadow/penguin-library-session";
export type {
  ArchivedSessionGroup,
  ArchivedSessionGroupServers,
  ArchivedSessionGroupsResponse,
  ArchivedSessionSource,
  ArchivedSessionsBatch,
  ArchivedSessionsBatchFilter,
  ArchivedSessionsBatchResponse,
  ArchivedSessionsQuery,
  ArchivedSessionsResponse,
  ArchivedSessionsRowsQuery,
} from "@prismshadow/penguin-library-session/archived-sessions-service";
export type * from "@prismshadow/penguin-library-session/contract";
export type {
  ProjectScheduleItem,
  ProjectSchedulesResponse,
  ScheduleItem,
  ScheduleStatus,
  ScheduleUpsertRequest,
  SchedulesResponse,
} from "@prismshadow/penguin-library-session/schedules";
export type { SessionResponse } from "@prismshadow/penguin-library-session/session";

export type { InstallResponse } from "@prismshadow/penguin-library-setting/install-routes";
export type {
  LanguageIndexResponse,
  LanguageSummary,
} from "@prismshadow/penguin-library-setting/languages-service";
export type {
  ContributionsResponse,
  RendererRef,
  StartMetricContribution,
  StartMetricData,
  WebContribution,
  WebPageContribution,
  WebPageData,
  WebPageRemovalContribution,
  WebPageRemovalData,
} from "@prismshadow/penguin-library-setting/start-page";
export type {
  DesktopFolderAccessMessage,
  DesktopFolderAccessResult,
  DesktopFolderAccessResultMessage,
  DesktopOpenPrivacySettingsMessage,
  DesktopOpenWindowMessage,
  DesktopPrivacyPane,
  DesktopTrayCommandMessage,
  DesktopTrayLocale,
  DesktopTrayPatch,
  DesktopTrayStatus,
  DesktopTrayStatusMessage,
  DesktopTrayStatusResponse,
  DesktopUpdateStatus,
  DesktopUpdateStatusResponse,
  DesktopUpdaterCommandMessage,
  DesktopUpdaterStatusMessage,
  DesktopWorkResponse,
  DirAccessResponse,
  HostCommand,
  HostCommandMessage,
  HostCommandNotice,
  HostCommandOffer,
  HostCommandsMessage,
  HostCommandsResponse,
  ProxyProbeDto,
  ProxyProbeOutcome,
  ProxyProbeProvider,
  ProxyProbeResponse,
  ProxyProbeTargetDto,
  ProxyProbeTargetsResponse,
  ServerSettings,
  ServerSettingsResponse,
  ServerSettingsUpdateRequest,
  StoredKeybindings,
  ThemeInvalidDetails,
  ThemePackAccentPreset,
  ThemePackBase,
  ThemePackDto,
  ThemePackErrorCode,
  ThemePackImportResponse,
  ThemePackMode,
  ThemePackSwatch,
  ThemePacksResponse,
} from "@prismshadow/penguin-library-setting/types";
export {
  DESKTOP_LINK_PATH,
  DESKTOP_LINK_REPLACED,
  HOST_COMMANDS,
  LEGACY_HOST_COMMANDS,
} from "@prismshadow/penguin-library-setting/types";
export type {
  RestartResponse,
  UpdateCheckResponse,
  UpdateJobPhase,
  UpdateJobStatus,
  UpdateRunResponse,
  VersionHistoryDiffResponse,
  VersionHistoryResponse,
  VersionResponse,
  VersionRollbackResponse,
} from "@prismshadow/penguin-library-setting/version-routes";

export type {
  AgentTraceDateGroup,
  AgentTraceFileRef,
  AgentTraceSessionEntry,
  AgentTraceSessionFile,
  AgentTraceSessionGroup,
  AgentTracesResponse,
  ContextFileShare,
  ContextToolShare,
  CostParts,
  HistoryFileFact,
  HistoryFileKey,
  HistoryHeldRange,
  HistoryHave,
  HistoryLinesEvent,
  HistoryLinesFrame,
  HistoryLinesWindow,
  HistoryMessage,
  HistoryPage,
  HistoryPartFrame,
  HistoryProgress,
  HistoryRecords,
  HistorySegment,
  HistoryStreamError,
  HistoryStreamEvent,
  HistoryStub,
  HistoryWindowPart,
  MessagesLiveTail,
  MessagesPageInfo,
  MessagesResponse,
  RequestSpan,
  SessionCategory,
  SessionCategoryCounts,
  SessionContextParts,
  ToolCallSpan,
  TraceAnalysisResponse,
  TraceEventsResponse,
  TraceFileInfo,
  TraceImportRequest,
  TraceImportResponse,
  TraceModelSegment,
  TraceOtherSpan,
  TracePosition,
  TraceTaskStats,
  TraceToolSpan,
  UsageTrendPointInTrace,
} from "@prismshadow/penguin-library-trace";

export type {
  AppCenterLayout,
  AppCenterLayoutItem,
  AppCenterShortcut,
  AppCenterUnavailable,
  WorkbenchAppCenter,
  WorkbenchInfo,
  WorkbenchRecord,
  WorkbenchRequest,
  WorkbenchResponse,
  WorkbenchVersion,
} from "@prismshadow/penguin-library-workbench";
export type * from "@prismshadow/penguin-library-workbench/api-types";

export type {
  DirectorySkillItem,
  DirectorySkillsResponse,
} from "@prismshadow/penguin-library-workspace/directory-skills-routes";
export type { DraftKind, DraftShortcut } from "@prismshadow/penguin-library-workspace/drafts";
export {
  DRAFTS_PATCH_MAX_ENTRIES,
  DRAFT_KINDS,
  DRAFT_VALUE_MAX_CHARS,
} from "@prismshadow/penguin-library-workspace/drafts";
export type {
  FilesCreateRequest,
  FilesMoveRequest,
  FilesStatRequest,
  FilesStatResponse,
  FilesWriteRequest,
  WorkspaceFileEntry,
  WorkspaceFilesResponse,
  WorkspaceSearchHit,
  WorkspaceSearchResponse,
} from "@prismshadow/penguin-library-workspace/types";
