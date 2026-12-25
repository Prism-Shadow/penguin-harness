/**
 * Web API DTO contract — request/response types shared between server routes and the
 * frontend SPA (single source of truth).
 *
 * These field definitions are authoritative for the Web API contract. Conventions:
 *   - DTO fields use camelCase; an AMSP record keeps its own shape as-is (snake_case envelope),
 *     no conversion;
 *   - This file holds only types, no implementation; exposed to the frontend via package
 *     exports `"./api"` for type-only import;
 *   - Types are taken only from `@prismshadow/amsp` and core's pure `interfaces` subpath, so the
 *     frontend can safely reference them.
 *
 * Docs: packages/docs/content/server-api.{zh,en}.md (site path /docs/server-api) is the
 * public route/SSE reference for this contract — keep it in sync when changing DTOs.
 */
import type { StreamControlEvent } from "@prismshadow/penguin-library-http/host-ports";
import type { PluginModulesChangedEvent } from "@prismshadow/penguin-library-plugin/plugin-modules";
import type { WorkbenchServerEvent } from "@prismshadow/penguin-library-workbench/ports";

// The machines domain's vocabulary moved to the machines package
// (@prismshadow/penguin-library-machine/contract, machines restack S16); these re-exports keep
// the server's own import paths and every reader of this file unchanged.
import type {
  CommandPolicyActionDto,
  CommandPolicyRuleDto,
  DirEntryInfo,
  DirListResponse,
  MachineCheck,
  MachineConfigSync,
  MachineDiagnosis,
  MachineEnvOnly,
  MachineEvent as MachineEventEnvelope,
  MachinesChangedEvent,
  MachineRelayEvent,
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
  InstalledPlugin,
  InstalledPluginsResponse,
  MachinesUseRequest,
  MachinesUseResponse,
  PluginInstallOutcome,
  SshHostRequest,
  SshHostResponse,
  SshHostSummary,
  SshHostsResponse,
} from "@prismshadow/penguin-library-machine/contract";
import {
  API_SOCKET_PATH,
  MACHINE_PHASES,
  SESSION_COOKIE,
  apiSocketPath,
} from "@prismshadow/penguin-library-machine/contract";
export type {
  CommandPolicyActionDto,
  CommandPolicyRuleDto,
  DirEntryInfo,
  DirLocation,
  DirStandardFolders,
  DirListResponse,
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
  InstalledPlugin,
  InstalledPluginsResponse,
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
import type {
  ChatDefaultsDto,
  MemberInfo,
  ProjectSummary,
  CommandPolicyDto,
  ProjectRole,
  SessionTracesResponse,
} from "@prismshadow/penguin-library-project";
import type { CompactionMode, AmspRecord, SessionSource, ToolCallPayload } from "@prismshadow/amsp";
import type {
  ElidedBody,
  MCPServerConfig,
  ThinkingLevelName,
  ToolDefinitionConfig,
} from "@prismshadow/penguin-core/interfaces";
// Build/harness identity is not an interface contract — it ships from the barrel (core's version-info.ts).
import type { HarnessInfo, VersionReport, HarnessHistory } from "@prismshadow/penguin-core";
import type { IfacesDiff } from "@prismshadow/penguin-hmr";
import type {
  AppCenterLayout,
  AppCenterLayoutItem,
  AppCenterShortcut,
  AppCenterUnavailable,
  WorkbenchInfo,
} from "@prismshadow/penguin-library-workbench";
import type { IconRef } from "@prismshadow/penguin-library-http/icon-response";
// Vocabulary this file's own DTOs reference and the setting domain library owns (re-exported below).
import type { StoredKeybindings } from "@prismshadow/penguin-library-setting/types";
// Vocabulary the retained UI-preference DTOs reference; each lives with its owning library now.
import type {
  BackgroundSettingsDto,
  OwnFontsDto,
  OwnThemeDto,
} from "@prismshadow/penguin-library-auth/account-settings";
import type { PinnedBalance } from "@prismshadow/penguin-library-auth/me-routes";
import type { DraftAt, DraftShortcut } from "@prismshadow/penguin-library-workspace/drafts";
// The vocabulary whose ownership moved to the domain libraries (the contracts name it):
// the server's own API DTOs reference these, and the Web App reads them through this
// module's exports, so each is imported and re-exported — the server→library direction
// is the allowed one (restack3 rule 4).
import type {
  AgentApiKeyInfo,
  AgentApiSettings,
  AgentApiUpdateRequest,
  ModelRefDto,
} from "@prismshadow/penguin-library-agent-api";
import type {
  DefaultModelOffer,
  EndpointModelListRequest,
  EndpointModelListResponse,
  ModelBalanceAmount,
  ModelBalanceErrorCode,
  ModelInfo,
  ModelProtocolDetectRequest,
  ModelProtocolDetectResponse,
  ModelProtocolProbeDto,
  ModelPricingDto,
  ModelTestRequest,
  ModelTestResponse,
  ModelUpdateEntry,
  ModelVisionDetectRequest,
  ModelVisionDetectResponse,
  ModelAudioDetectRequest,
  ModelAudioDetectResponse,
  ModelVisionOutcome,
  ModelsResponse,
  ModelsUpdateRequest,
  PresetSyncMode,
  PresetSyncResponse,
  ProtocolProbeOutcome,
  ProviderConnectionDto,
  ProviderConnectionResponse,
  ProviderConnectionUpdate,
  ModelEffectiveConnection,
  ModelThinkingDto,
  CredentialInfo,
  CredentialsUpdatedEvent,
  ToolBindingsChangedEvent,
} from "@prismshadow/penguin-library-model";
import type {
  ContextToolShare,
  AgentTraceFileRef,
  AgentTraceSessionGroup,
  AgentTraceDateGroup,
  AgentTraceSessionFile,
  AgentTraceSessionEntry,
  AgentTracesResponse,
  ContextFileShare,
  CostParts,
  HistoryFileFact,
  HistoryFileKey,
  HistoryHeldRange,
  HistoryHave,
  HistoryLinesEvent,
  HistoryLinesFrame,
  HistoryLinesWindow,
  HistoryMessage,
  HistoryNamedFiles,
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
  TraceImportResponse,
  TraceModelSegment,
  TraceOtherSpan,
  TracePosition,
  TraceTaskStats,
  TraceToolSpan,
  UsageTrendPointInTrace,
} from "@prismshadow/penguin-library-trace";
import type {
  UsageAgentSeries,
  UsageBucket,
  UsageErrors,
  UsageErrorsPage,
  UsageGranularity,
  UsageGroupRow,
  UsageModelSeries,
  UsageModelTotals,
  UsageModelTotal,
  UsageSessionResponse,
  UsageResponse,
  UsageSeriesPoint,
  UsageToolRow,
  UsageEntitySeriesCounts,
  UsageErrorCount,
  ErrorContext,
  UsageErrorItem,
  UsageGroupBy,
} from "@prismshadow/penguin-library-observability";
import type {
  SessionStatus,
  PendingSteeringInfo,
  PendingFollowUpInfo,
  SubagentRuntimeInfo,
  SessionSandbox,
  SessionSandboxMode,
  SessionSandboxNetwork,
  SessionSandboxPreset,
  ShownPermission,
  UnavailableSandboxBackend,
  ApprovalReason,
  ApprovalMode,
  SessionBackgroundTasks,
  SessionUnsaved,
  GoalServerEvent,
  SessionServerEvent,
} from "@prismshadow/penguin-library-session";
import type { MessagingChannel } from "@prismshadow/penguin-library-messaging/vocabulary";
import type {
  CompanyServerEvent,
  Employment,
  UnreadableChart,
  OrgCalendarOutcome,
  OrgChannelMessage,
  OrgChannelNotice,
  OrgChannelNoticeKind,
  OrgTicketChange,
  OrgTriggerKind,
} from "@prismshadow/penguin-library-organization/types";
import type {
  AgentAuthor,
  AgentMcpServerItem,
  HookItem,
  PluginConfigEntry,
  PluginModuleStatus,
  SkillMetadataItem,
  UnsatisfiedPlugin,
} from "@prismshadow/penguin-library-plugin/types";

// Company mode and the Agent deletions: the DTOs moved to their domain packages, re-exported
// so every import path here keeps resolving (services+routes restack S20).
/**
 * The plugin domain's DTO contract moved to the plugin library package; these are the
 * same names, re-exported from there (the server→library direction is the allowed one).
 */
export type {
  AgentMcpServerItem,
  McpTransport,
  HookItem,
  IconRef,
  MarketPopularity,
  PluginArt,
  MarketImage,
  MarketShot,
  PluginCliCommandOutputFile,
  PluginCliCommandRunRequest,
  PluginCliCommandInputFile,
  PluginCliCommandRunResponse,
  PluginCliCommandsResponse,
  PluginCliCommandInfo,
  PluginConfigBackend,
  PluginIndexEntry,
  PluginIndexChannel,
  PluginConfigEntry,
  PluginConfiguration,
  PluginConfigField,
  PluginConfigOption,
  PluginConfigTableColumn,
  PluginConfigTableRow,
  PluginConfigRowChoice,
  PluginConfigNewRow,
  PluginConfigColumnGroup,
  PluginConfigPinColumn,
  PluginConfigNotice,
  PluginConfigActionDecl,
  PluginConfigUnavailableDecl,
  PluginStatusReport,
  PluginStatusSummary,
  PluginStatusVersion,
  PluginStatusCheck,
  PluginDataFolder,
  PluginDataResponse,
  PluginHolder,
  PluginHoldersResponse,
  PluginItem,
  SkillMetadataItem,
  QuickStartItem,
  TaskCreateRequest,
  TaskInputPart,
  AgentCreateRequest,
  AgentAuthor,
  PluginMcpServerItem,
  PluginSetupKeyItem,
  PluginMarketResponse,
  PluginModuleAction,
  PluginModuleRequest,
  PluginModuleState,
  PluginModuleRequestsResponse,
  PluginModuleStatus,
  PluginModuleRequestView,
  PluginServerUninstallResponse,
  PluginUninstallResponse,
  UnsatisfiedPlugin,
  PluginLibraryResponse,
  PluginGroupItem,
  PluginFilesResponse,
  PluginInstallRequest,
  AgentPluginsInstallResponse,
  PluginModuleAskRequest,
  PluginModuleAskResponse,
  PluginModuleDecideRequest,
  PluginIndexResponse,
  PluginReadmeResponse,
  PluginConfigActionResponse,
} from "@prismshadow/penguin-library-plugin/types";

export type {
  OrgApprovalMode,
  OrgBudgetAlert,
  OrgCalendarItem,
  OrgCalendarResponse,
  OrgCalendarUpsertRequest,
  OrgCalendarWriteResponse,
  OrgChannelCreateRequest,
  OrgChannelDetail,
  OrgChannelItem,
  OrgChannelMember,
  OrgChannelMemberRequest,
  OrgChannelMessageSendRequest,
  OrgChannelMessagesResponse,
  OrgChannelPatchRequest,
  OrgChannelReadRequest,
  OrgChannelsResponse,
  OrgChartResponse,
  OrgDeskItem,
  OrgDeskResponse,
  OrgEmployeeItem,
  OrgEmployeePatchRequest,
  OrgEmployeeState,
  OrgFinanceEmployee,
  OrgFinanceResponse,
  OrgFinanceTicket,
  OrgHandbookFile,
  OrgHandbookFileResponse,
  OrgHandbookFileWriteRequest,
  OrgHandbookFilesResponse,
  OrgHandbookResponse,
  OrgHireRequest,
  OrgInbox,
  OrgLanguage,
  OrgSessionsResponse,
  OrgSpendSummary,
  OrgStatus,
  OrgTicketAttachRequest,
  OrgTicketBlockRequest,
  OrgTicketCreateRequest,
  OrgTicketDetail,
  OrgTicketHistoryAction,
  OrgTicketHistoryEntry,
  OrgTicketItem,
  OrgTicketMoveRequest,
  OrgTicketPriority,
  OrgTicketProgressRequest,
  OrgTicketSessionItem,
  OrgTicketStartRequest,
  OrgTicketStartResponse,
  OrgTicketStatus,
  OrgTicketUpdateRequest,
  OrgTicketsResponse,
  OrganizationCreateRequest,
  OrganizationDeleteResponse,
  OrganizationDetail,
  OrganizationPatchRequest,
  OrganizationSettings,
  OrganizationSummary,
  OrganizationsResponse,
  SemanticIdKind,
  SemanticIdSuggestReason,
  SemanticIdSuggestRequest,
  SemanticIdSuggestResponse,
  Employment,
  UnreadableChart,
} from "@prismshadow/penguin-library-organization/types";
export { TICKET_SLUG_PATTERN } from "@prismshadow/penguin-library-organization/types";
import type { PluginUpdateRef } from "@prismshadow/penguin-library-agent/types";
export type {
  AgentDeleteResponse,
  AgentDeletionInfo,
  AgentDeletionResponse,
  PluginUpdateRef,
} from "@prismshadow/penguin-library-agent/types";
import type { UserInfo } from "@prismshadow/penguin-library-auth";
import type {
  BrowserBackend,
  BrowserExtensionRecord,
  BrowserHello,
  BuiltinBrowserAction,
  BuiltinBrowserLoadWarning,
  BuiltinBrowserMetrics,
  BuiltinBrowserPointer,
  BuiltinBrowserPointerKind,
  BuiltinBrowserServerEvent,
  BuiltinBrowserTab,
  BuiltinBrowserTabMetrics,
  BuiltinBrowserViewport,
  ChromeExtensionCookie,
  DesktopBrowserCommand,
  DesktopBrowserCommandMessage,
  DesktopBrowserCookie,
  DesktopBrowserReplyMessage,
} from "@prismshadow/penguin-library-machine";

// ---------------------------------------------------------------------------
// General
// ---------------------------------------------------------------------------

/**
 * Unified error response body and its detail record — the shape lives in the http
 * vocabulary package (services+http+cli restack T0); re-exported here so the API
 * contract keeps spelling it.
 */
export type { ErrorBody, ErrorDetails } from "@prismshadow/penguin-library-http/errors";
import type { ErrorDetails } from "@prismshadow/penguin-library-http/errors";

/**
 * What kind of conversation a Session is (`user` / `api` / `schedule` / `subagent` / `cli` / `company` / `workbench`):
 * core's type, the one definition, re-exported for the DTOs below.
 */
export type { SessionSource };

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
   * Unsent drafts of this user changed on the account: the state each is in now, by its key. A page
   * that shows one and knows of another state reads it (`GET /api/me/drafts?browser=&key=`). On
   * that user's channel alone.
   */
  | { type: "drafts_changed"; drafts: Record<string, DraftAt> }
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
type ScheduleServerEvent = ScheduleNotification | WorkbenchServerEvent;

// Only the API boundary knows every domain carried by the stream.
type ServerEvent =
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
type MachineServerEvent = MachinesChangedEvent | MachineRelayEvent<ServerEvent>;
export type MachineEvent = MachineEventEnvelope<ServerEvent>;

// ---------------------------------------------------------------------------
// Penguin Go key authorization (/api/projects/:p/platform-auth, owner)
// ---------------------------------------------------------------------------
//
// The flow wire shapes moved to the model domain package
// (@prismshadow/penguin-library-model/platform-auth-flow, services+http+cli restack S1),
// ModelScope's aliases with them; re-exported here so the API contract keeps spelling them.
export type {
  PlatformAuthStartResponse,
  PlatformAuthFlowErrorCode,
  PlatformAuthFlowStatusResponse,
  ModelScopeAuthStartResponse,
  ModelScopeAuthFlowErrorCode,
  ModelScopeAuthFlowStatusResponse,
} from "@prismshadow/penguin-library-model/platform-auth-flow";
import type { PlatformAuthFlowStatusResponse } from "@prismshadow/penguin-library-model/platform-auth-flow";

/**
 * ModelScope key authorization (/api/projects/:p/modelscope-auth, owner): its wire shapes are
 * Penguin Go's, deliberately — both flows create a request, poll it, and report the same six
 * states and the same seven failure codes, so the App drives both with one dialog. They moved
 * beside Penguin Go's to the model domain package (platform-auth-flow), aliases included.
 */

// ---------------------------------------------------------------------------
// Vault environment variables (Agent-level: agent_state/.vault.toml)
// ---------------------------------------------------------------------------

// The vault, agent-config and memory vocabulary moved to the agent domain library
// (services+http+cli restack S3); these re-exports keep the API's export surface whole.
export type {
  StoredKeybindings,
  ThemePackMode,
  ThemePackBase,
  ThemePackSwatch,
  ThemePackAccentPreset,
  ThemePackDto,
  ThemePacksResponse,
  ThemePackImportResponse,
  ThemePackErrorCode,
  ThemeInvalidDetails,
  DesktopUpdateStatus,
  DesktopUpdateStatusResponse,
  DesktopWorkResponse,
  DesktopUpdaterStatusMessage,
  DesktopUpdaterCommandMessage,
  DesktopTrayLocale,
  DesktopTrayStatus,
  DesktopTrayPatch,
  DesktopTrayStatusResponse,
  DesktopTrayStatusMessage,
  DesktopTrayCommandMessage,
  DesktopFolderAccessResult,
  DesktopFolderAccessMessage,
  DesktopFolderAccessResultMessage,
  DirAccessResponse,
  DesktopPrivacyPane,
  DesktopOpenPrivacySettingsMessage,
  DesktopOpenWindowMessage,
  HostCommand,
  HostCommandNotice,
  HostCommandOffer,
  HostCommandsMessage,
  HostCommandsResponse,
  HostCommandMessage,
} from "@prismshadow/penguin-library-setting/types";
export {
  DESKTOP_LINK_PATH,
  DESKTOP_LINK_REPLACED,
  HOST_COMMANDS,
  LEGACY_HOST_COMMANDS,
} from "@prismshadow/penguin-library-setting/types";
export type {
  AgentArchiveQuery,
  AgentCompactionConfigDto,
  AgentConfigDto,
  AgentConfigResponse,
  AgentConfigUpdateRequest,
  AgentHooksConfigDto,
  AgentKernelUpdateResponse,
  AgentMemoryConfigDto,
  AgentModelConfigDto,
  AgentSchedulesConfigDto,
  AgentSkillsConfigDto,
  AgentVaultConfigDto,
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
  ScheduleServerEvent,
  ServerEvent,
  CommandPolicyDto,
  GoalServerEvent,
  MachineServerEvent,
  ChatDefaultsDto,
  ProjectRole,
  ProjectSummary,
  MemberInfo,
  AgentTraceSessionEntry,
  AgentTracesResponse,
  ContextToolShare,
  AgentTraceFileRef,
  AgentTraceSessionGroup,
  AgentTraceDateGroup,
  AgentTraceSessionFile,
  ContextFileShare,
  CostParts,
  HistoryFileFact,
  HistoryFileKey,
  HistoryHeldRange,
  HistoryHave,
  HistoryLinesEvent,
  HistoryLinesFrame,
  HistoryLinesWindow,
  HistoryMessage,
  HistoryNamedFiles,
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
  SessionTracesResponse,
  ToolCallSpan,
  TraceAnalysisResponse,
  TraceEventsResponse,
  TraceFileInfo,
  TraceImportResponse,
  TraceModelSegment,
  TraceOtherSpan,
  TracePosition,
  TraceTaskStats,
  TraceToolSpan,
  UsageErrorItem,
  UsageGroupBy,
  UsageTrendPointInTrace,
  UsageAgentSeries,
  UsageBucket,
  UsageErrors,
  UsageErrorsPage,
  UsageGranularity,
  UsageGroupRow,
  UsageModelSeries,
  UsageModelTotals,
  UsageModelTotal,
  UsageSessionResponse,
  UsageResponse,
  UsageSeriesPoint,
  UsageToolRow,
  OrgChannelMessage,
  OrgChannelNotice,
  OrgChannelNoticeKind,
  OrgTriggerKind,
  CompanyServerEvent,
  BrowserBackend,
  BrowserExtensionRecord,
  BrowserHello,
  BuiltinBrowserAction,
  BuiltinBrowserLoadWarning,
  BuiltinBrowserMetrics,
  BuiltinBrowserPointer,
  BuiltinBrowserPointerKind,
  BuiltinBrowserServerEvent,
  BuiltinBrowserTab,
  BuiltinBrowserTabMetrics,
  BuiltinBrowserViewport,
  ChromeExtensionCookie,
  DesktopBrowserCommand,
  DesktopBrowserCommandMessage,
  DesktopBrowserCookie,
  DesktopBrowserReplyMessage,
  UsageEntitySeriesCounts,
  UsageErrorCount,
  ErrorContext,
  UserInfo,
  ApprovalMode,
  SessionStatus,
  PendingSteeringInfo,
  PendingFollowUpInfo,
  SubagentRuntimeInfo,
  SessionSandbox,
  SessionSandboxMode,
  SessionSandboxNetwork,
  SessionSandboxPreset,
  ShownPermission,
  UnavailableSandboxBackend,
  ApprovalReason,
  OrgCalendarOutcome,
  OrgTicketChange,
  DefaultModelOffer,
  EndpointModelListRequest,
  EndpointModelListResponse,
  ModelBalanceAmount,
  ModelBalanceErrorCode,
  ModelInfo,
  ModelProtocolDetectRequest,
  ModelProtocolDetectResponse,
  ModelProtocolProbeDto,
  ModelPricingDto,
  ModelTestRequest,
  ModelTestResponse,
  ModelUpdateEntry,
  ModelVisionDetectRequest,
  ModelVisionDetectResponse,
  ModelAudioDetectRequest,
  ModelAudioDetectResponse,
  ModelVisionOutcome,
  ModelsResponse,
  ModelsUpdateRequest,
  PresetSyncMode,
  PresetSyncResponse,
  ProtocolProbeOutcome,
  ProviderConnectionDto,
  ProviderConnectionResponse,
  ProviderConnectionUpdate,
  ModelEffectiveConnection,
  ModelThinkingDto,
  CredentialInfo,
};

/** The background-task counts moved to @prismshadow/penguin-library-session (the AgentState
 * closed shape reaches them); re-exported here for the `@prismshadow/penguin-server/api` path. */
export type { SessionBackgroundTasks, SessionUnsaved };

/**
 * History-only transport metadata; neither field is ever persisted into Trace JSONL.
 * `elided` names the bulky values the `history` stream sent as a preview (core's
 * history-elision.ts); `GET …/trace-body?ref=` returns each one whole.
 */
export type { ElidedBody };

// ---------------------------------------------------------------------------
// Messaging bindings (/api/sessions/:sessionId/messaging/*) and enabled bot accounts
// ---------------------------------------------------------------------------

/**
 * The messaging vocabulary moved to the messaging domain package
 * (@prismshadow/penguin-library-messaging/vocabulary, services+http+cli restack S8) — the
 * routes read and write it; re-exported here so the API contract keeps spelling it.
 */
export type {
  MessagingChannel,
  MessagingRuntimeState,
  MessagingDeliveryError,
  MessagingRuntimeStatus,
  MessagingBindingCommon,
  FeishuBindingInfo,
  TelegramBindingInfo,
  QQBindingInfo,
  WeChatBindingInfo,
  MessagingBindingInfo,
  MessagingChannelState,
  MessagingBindingsResponse,
  FeishuBindingResponse,
  TelegramBindingResponse,
  QQBindingResponse,
  WeChatBindingResponse,
  MessagingDeliveryPatch,
  FeishuBindingPutRequest,
  TelegramBindingPutRequest,
  QQBindingPutRequest,
  WeChatBindingPutRequest,
  MessagingBindingStateRequest,
  FeishuTestRequest,
  FeishuTestResponse,
  TelegramTestRequest,
  TelegramTestResponse,
  QQTestRequest,
  QQTestResponse,
  QQScanStartResponse,
  QQScanPollResponse,
  WeChatTestResponse,
  WeChatScanStartResponse,
  WeChatScanStatus,
  WeChatScanPollResponse,
  WeChatScanVerifyRequest,
  MessagingTestMessageResponse,
  MessagingAccount,
  MessagingAccountsResponse,
  MessagingAccountHolder,
  MessagingUnreachableReason,
  MessagingUnreachableMachine,
  MessagingAccountHoldersResponse,
} from "@prismshadow/penguin-library-messaging/vocabulary";

// The workspace files vocabulary moved to the workspace domain library
// (services+http+cli restack S4); these re-exports keep the API's export surface whole.
export type {
  FilesCreateRequest,
  FilesMoveRequest,
  FilesStatRequest,
  FilesStatResponse,
  WorkspaceTrouble,
  FilesWriteRequest,
  WorkspaceFileEntry,
  WorkspaceFilesResponse,
  WorkspaceSearchHit,
  WorkspaceSearchResponse,
} from "@prismshadow/penguin-library-workspace/types";

// ---------------------------------------------------------------------------
// Schedule
// ---------------------------------------------------------------------------

/**
 * The schedule vocabulary moved to the session domain package
 * (@prismshadow/penguin-library-session/schedules, services+http+cli restack S7) — the
 * routes read and write it; re-exported here so the API contract keeps spelling it.
 */
export type {
  ScheduleStatus,
  ScheduleItem,
  SchedulesResponse,
  ProjectScheduleItem,
  ProjectSchedulesResponse,
  ScheduleUpsertRequest,
} from "@prismshadow/penguin-library-session/schedules";
import type {
  ScheduleNotification,
  ScheduleStatus,
} from "@prismshadow/penguin-library-session/schedules";

export type { HarnessHistoryEntry, IfacesSummary } from "@prismshadow/penguin-core";
export type {
  AppCenterLayout,
  AppCenterLayoutItem,
  AppCenterShortcut,
  AppCenterUnavailable,
  WorkbenchAppCenter,
  WorkbenchInfo,
  WorkbenchVersion,
  WorkbenchRequest,
  WorkbenchResponse,
  WorkbenchRecord,
} from "@prismshadow/penguin-library-workbench";
export type { IfaceChange, IfacesDiff, MemberChange, ModuleChange } from "@prismshadow/penguin-hmr";

// ---------------------------------------------------------------------------

/**
 * Route id for a draft chat (`/chat/new`): the Session hasn't been persisted yet — the user may
 * still want to change the model or configure a key first. The actual Session is only created
 * once **the first message is sent**. Real session ids always start with `session-`, so there's
 * no collision; nor with parked draft conversations, whose route ids start with `draft-`.
 * Shared so the desktop tray's "New Session" opens the same draft route the Web App uses.
 */
export const DRAFT_SESSION_ID = "new";

// ---------------------------------------------------------------------------
// Domain DTOs drained to their owning libraries: every name below is the
// same wire shape, now owned by the library whose routes serve it. Type-only
// re-exports keep the `@prismshadow/penguin-server/api` import surface whole;
// the runtime constants re-exported from the workspace drafts module are pure,
// so the Web App keeps importing them from here at runtime.
// ---------------------------------------------------------------------------
export type {
  AgentApiKeyCreateRequest,
  AgentApiKeyCreateResponse,
  AgentApiResponse,
  AgentArchiveImportResponse,
  AgentAvatarRequest,
  AgentAvatarResponse,
  AgentCreateResponse,
  AgentSummary,
  AgentsResponse,
  McpServerTestResponse,
} from "@prismshadow/penguin-library-agent/types";

export type { StoredFont } from "@prismshadow/penguin-library-auth/account-data";

export type {
  BackgroundSettingsDto,
  OwnFontDto,
  OwnFontsDto,
  OwnThemeDto,
} from "@prismshadow/penguin-library-auth/account-settings";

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
  MeResponse,
  PasswordChangeRequest,
  PinnedBalance,
  UpdateProfileRequest,
  UpdateProfileResponse,
  UploadLimits,
  UserFontResponse,
  UserFontsResponse,
} from "@prismshadow/penguin-library-auth/me-routes";

export type {
  BrowserBackendInfo,
  BrowserBackendResponse,
  BrowserExtensionCloseCode,
  BrowserExtensionPairRequest,
  BrowserExtensionPairResponse,
  BrowserExtensionPairingResponse,
  BrowserExtensionsResponse,
  BrowserLinkCapabilities,
  BrowserLinks,
  BrowserLinksResponse,
  BrowserUserInputResponse,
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
  BuiltinBrowserScanResult,
  BuiltinBrowserScreenshot,
  BuiltinBrowserSettings,
  BuiltinBrowserStatus,
  BuiltinBrowserTabsResponse,
  BuiltinBrowserUnavailableReason,
  BuiltinBrowserViewportResult,
  BuiltinBrowserWaitResult,
  DesktopBrowserEvent,
  DesktopBrowserEventMessage,
} from "@prismshadow/penguin-library-machine";

export type {
  ConnectionSourceDto,
  ModelBalanceFailure,
  ModelBalanceReading,
  ModelBalanceResponse,
  ModelOAuthErrorCode,
  ModelOAuthMode,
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

export type { PlatformModelSyncResponse } from "@prismshadow/penguin-library-model/platform-auth-routes";

export type {
  UsageErrorKind,
  UsageErrorsClearResponse,
} from "@prismshadow/penguin-library-observability/usage-routes";

export type {
  ApprovalDecisionRequest,
  GoalResponse,
  GoalStateView,
  InterruptRequest,
  RecalledMessageResponse,
  RetryNowResponse,
  SentMessageResponse,
  SessionBatchPageRequest,
  SessionBatchResult,
  SessionContextResponse,
  SessionCreateRequest,
  SessionCreateResponse,
  SessionDeleteResponse,
  SessionForkRequest,
  SessionForkResponse,
  SessionPatchRequest,
  SessionProcessInfo,
  SessionProcessesResponse,
  SessionSwitchModelRequest,
  SessionsArchiveCount,
  SessionsArchiveRequest,
  SessionsArchiveResponse,
  SessionsBatchRequest,
  SessionsBatchResponse,
  SessionsResponse,
  SteerRequest,
  SubagentMessageResponse,
  TaskCreateResponse,
} from "@prismshadow/penguin-library-session/contract";

export type {
  PluginConfigResponse,
  PluginConfigUpdateRequest,
} from "@prismshadow/penguin-library-plugin/routes/admin-plugin-config";

export type {
  AgentHooksResponse,
  AgentMcpServersResponse,
  AgentSkillsResponse,
  HookArchiveInstallRequest,
  PluginArchiveImportRequest,
  PluginInstallCancelResponse,
  SkillArchiveInstallRequest,
} from "@prismshadow/penguin-library-plugin/types";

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

export type { SessionInfo } from "@prismshadow/penguin-library-session";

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

export type { SessionResponse } from "@prismshadow/penguin-library-session/session";

export type { SkippedCode, SkippedPath } from "@prismshadow/penguin-library-http/remove-tree";
export type { SkippedPaths } from "@prismshadow/penguin-library-http/skipped-paths";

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
  ProxyProbeDto,
  ProxyProbeOutcome,
  ProxyProbeProvider,
  ProxyProbeResponse,
  ProxyProbeTargetDto,
  ProxyProbeTargetsResponse,
  ServerSettings,
  ServerSettingsResponse,
  ServerSettingsUpdateRequest,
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

export type { TraceImportRequest } from "@prismshadow/penguin-library-trace";

export type {
  AppCenterLayoutRequest,
  AppCenterLayoutResponse,
  AppCenterResponse,
  WorkbenchAppCenterRequest,
  WorkbenchAppCenterResponse,
  WorkbenchArchiveInstallRequest,
  WorkbenchArchiveInstallResponse,
  WorkbenchEnabledRequest,
  WorkbenchSidebarRequest,
  WorkbenchSidebarResponse,
  WorkbenchSidebarSetResponse,
  WorkbenchesResponse,
} from "@prismshadow/penguin-library-workbench/api-types";

export type {
  DirectorySkillItem,
  DirectorySkillsResponse,
} from "@prismshadow/penguin-library-workspace/directory-skills-routes";

export type {
  DraftAt,
  DraftKind,
  DraftSave,
  DraftSaved,
  DraftSend,
  DraftShortcut,
  DraftState,
  DraftsPatchRequest,
  DraftsPatchResponse,
  DraftsResponse,
} from "@prismshadow/penguin-library-workspace/drafts";
export {
  behindMessage,
  joinText,
  joinUnknown,
} from "@prismshadow/penguin-library-workspace/join-text";
export type { JoinedText, Place } from "@prismshadow/penguin-library-workspace/join-text";
export {
  DRAFTS_PATCH_MAX_ENTRIES,
  DRAFT_KINDS,
  DRAFT_VALUE_MAX_CHARS,
} from "@prismshadow/penguin-library-workspace/drafts";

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
