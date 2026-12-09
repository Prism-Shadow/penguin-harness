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
import type { BackgroundSettingsDto } from "@prismshadow/penguin-library-auth/account-settings";
import type { PinnedBalance } from "@prismshadow/penguin-library-auth/me-routes";
import type { DraftShortcut } from "@prismshadow/penguin-library-workspace/drafts";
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
  CredentialInfo,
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
  UnavailableSandboxBackend,
  ApprovalReason,
  ApprovalMode,
  SessionBackgroundTasks,
  SessionCreatedEvent,
  SessionArchivedEvent,
  SessionDeletedEvent,
  SessionTitleEvent,
  SessionStateEvent,
  SessionBackgroundEvent,
  SessionApprovalsEvent,
} from "@prismshadow/penguin-library-session";
import type { MessagingChannel } from "@prismshadow/penguin-library-messaging/vocabulary";
import type {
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
   * The browser this user's agents drive. Written only through PUT /api/builtin-browser/backend
   * (PUT /api/me/prefs refuses it): absent means built-in for an admin on the desktop, chrome
   * everywhere else.
   */
  browserBackend?: BrowserBackend;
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
  HostCommandOffer,
  HostCommandsMessage,
  HostCommandsResponse,
  HostCommandMessage,
} from "@prismshadow/penguin-library-setting/types";
export { HOST_COMMANDS, LEGACY_HOST_COMMANDS } from "@prismshadow/penguin-library-setting/types";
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
  CommandPolicyDto,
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
  UsageResponse,
  UsageSeriesPoint,
  UsageToolRow,
  OrgChannelMessage,
  OrgChannelNotice,
  OrgChannelNoticeKind,
  OrgTriggerKind,
  BrowserBackend,
  BrowserExtensionRecord,
  BrowserHello,
  BuiltinBrowserAction,
  BuiltinBrowserLoadWarning,
  BuiltinBrowserMetrics,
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
  CredentialInfo,
};

/** The background-task counts moved to @prismshadow/penguin-library-session (the AgentState
 * closed shape reaches them); re-exported here for the `@prismshadow/penguin-server/api` path. */
export type { SessionBackgroundTasks };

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
import type { ScheduleStatus } from "@prismshadow/penguin-library-session/schedules";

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

export type {
  BrowserBackendInfo,
  BrowserBackendResponse,
  BrowserExtensionCloseCode,
  BrowserExtensionPairRequest,
  BrowserExtensionPairResponse,
  BrowserExtensionPairingResponse,
  BrowserExtensionsResponse,
  BrowserLinkCapabilities,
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
  BuiltinBrowserScanResult,
  BuiltinBrowserScreenshot,
  BuiltinBrowserSettings,
  BuiltinBrowserStatus,
  BuiltinBrowserTabsResponse,
  BuiltinBrowserUnavailableReason,
  BuiltinBrowserViewportResult,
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
  SessionBatchPageRequest,
  SessionBatchResult,
  SessionContextResponse,
  SessionCreateRequest,
  SessionCreateResponse,
  SessionForkRequest,
  SessionForkResponse,
  SessionPatchRequest,
  SessionProcessInfo,
  SessionProcessesResponse,
  SessionSwitchModelRequest,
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

export type { DraftKind, DraftShortcut } from "@prismshadow/penguin-library-workspace/drafts";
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

export type MachineEvent = MachineEventEnvelope<ServerEvent>;

export type ServerEvent =
  /**
   * Approval request escalated to a human: every call under always-ask, plus rw/unknown-permission
   * calls under read-only, plus — under every mode but deny-all — a call a command-policy `ask`
   * rule matched, which carries `reason` (see runtime/approvals.ts); pending approvals are
   * resent on reconnect.
   */
  | {
      type: "approval_request";
      toolCall: AmspRecord<ToolCallPayload>;
      origin?: string[];
      reason?: ApprovalReason;
    }
  /** Session run status flip (for toggling the input area and list); `queued` = queued follow-up count (see TaskCreateRequest.queueIfBusy). */
  | {
      type: "task_state";
      state: SessionStatus;
      /** The active context's configured model window when known to this runtime. */
      contextWindow?: number | string;
      queued?: number;
      /** Steering messages queued but not yet delivered (absent = none): lets the composer's hint and its content survive reloads. */
      pendingSteering?: PendingSteeringInfo[];
      /**
       * Steering the run ended without delivering (absent = none) — an interrupt while a tool
       * was running is the ordinary way to produce one. Handed back rather than discarded: the
       * composer recalls each by the same handle and restores it into the draft, so the typed
       * message returns to the input box instead of being lost.
       */
      returnedSteering?: PendingSteeringInfo[];
      /** Queued follow-up tasks awaiting auto-start (absent = none): per-entry content + recall handle, alongside the `queued` count. */
      pendingFollowUps?: PendingFollowUpInfo[];
      /**
       * Live subagent children of this session's runtime (absent = none): the panel renders
       * child running marks from this structural liveness instead of parsing tool-output
       * text. Refreshed on every child run start/settle.
       */
      subagents?: SubagentRuntimeInfo[];
    }
  /** The Session lifecycle events — declared with the session domain, which owns them (see SessionServiceEvent). */
  | SessionCreatedEvent
  | SessionArchivedEvent
  | SessionDeletedEvent
  | SessionTitleEvent
  | SessionStateEvent
  | SessionBackgroundEvent
  | SessionApprovalsEvent
  /** Last-Event-ID has been evicted from the buffer: the frontend should re-fetch the history endpoint before continuing to consume this connection. */
  | { type: "resync_required" }
  /**
   * The Project's model credentials changed (PUT /models): cached runtimes have been
   * invalidated server-side, so an auth-dead Session can continue — the frontend clears
   * its auth-dead composer state immediately. Published to every existing Session channel
   * of the Project; tabs without a live channel learn the same fact from the models
   * response's `updatedAt` on their next load.
   */
  | { type: "credentials_updated" }
  /** Placeholder handshake on the user channel (reserved for automated task notifications). */
  | { type: "hello" }
  /**
   * The stream's own beat, written by the endpoint's SSE writer every 20 seconds (http/sse.ts)
   * on `/api/events`, and by the hub on a machine's aggregate stream. The socket's ping and the
   * `: ping` comment line are invisible to a stream's consumer, so without this a stream that
   * stopped while its socket stayed healthy would look alive forever: the hub
   * (machines/event-hub.ts) and the browser (web api/socket.ts) each end a stream that misses
   * two beats and re-issue it with its last event id.
   */
  | { type: "heartbeat" }
  /** The served web assets were hot-swapped by a platform upgrade: clients reload to pick them up. */
  | { type: "web_updated"; rev: string }
  /**
   * The server's imported theme packs changed (one was imported, replaced or removed): every
   * signed-in tab re-reads `GET /api/themes`. No payload; on the user channel of everyone online.
   */
  | { type: "themes_changed" }
  /**
   * A Project's tool-model bindings changed (`PATCH …/models/tool-bindings`): tabs that show
   * them, or offer a tool that needs one, read `GET …/models/tool-bindings` again. On the user
   * channel of everyone who can see the Project.
   */
  | { type: "tool_bindings_changed"; projectId: string }
  /**
   * A library plugin's server module changed on this server, through an Agent install or the
   * administrator's decision (PRFC-0031): it was enabled, asked for, declined or stopped. No
   * payload: a page re-reads what it shows (an Agent's plugins, the Plugins page, the
   * administrator's request list). To the administrator, and to the users of the Project the
   * row belongs to; never a toast.
   */
  | { type: "plugin_modules_changed" }
  /**
   * The App re-assembled itself (a plugin was installed, removed, enabled or disabled), so what
   * `GET /api/contributions` answers may have changed — the plugin server modules it lists in
   * `modules` among it, which decide whether a plugin's web half is drawn. Every signed-in tab
   * re-reads it. Published once the new App answers. No payload; on the user channel of
   * everyone online.
   */
  | { type: "contributions_changed" }
  | ScheduleServerEvent
  | GoalServerEvent
  | CompanyServerEvent
  | BuiltinBrowserServerEvent
  | MachineServerEvent;

/**
 * The machines' events on the user channel, published to admins only — the Machines page,
 * and the `/server/<id>` proxy everything else about a machine goes through, are admin-only.
 */
export type MachineServerEvent =
  /**
   * Something the machines list reports changed — a job queued, started, moved to its next
   * step, logged a line or ended; a connection was held or dropped; a reconnect began, failed
   * or succeeded; a machine joined or left a Project; a checkout's install image started or
   * finished building. No payload: a page re-reads `GET …/machines`, which is its one account
   * of every machine. Coalesced, so a burst of log lines costs a few reads, not one per line.
   */
  | { type: "machines_changed" }
  /**
   * One of a connected machine's own user-channel events, tagged with the machine it came
   * from. They ride the machines aggregate (event-hub.ts, `GET …/machines/events`) — ONE
   * stream for every connected machine, whose per-machine frames have this same shape; the
   * page that re-publishes them on its own channel wraps them this way too. One stream, not
   * a stream per machine: five of those once took the browser's whole HTTP/1.1 allowance of
   * six connections to one origin, and every other request of the page then waited behind
   * them for good.
   */
  | { type: "machine_event"; machineId: string; event: ServerEvent };

/** Goal-mode progress on the session channel (the chat page drives its goal banner from these). */
export type GoalServerEvent =
  /** A goal run began (published before the first round). */
  | { type: "goal_started"; sessionId: string; objective: string; budget: number }
  /** A round is starting; `used` is the runner's accounting up to this point. */
  | { type: "goal_round"; sessionId: string; round: number; used: number; budget: number }
  /** The goal reached a terminal state. */
  | {
      type: "goal_finished";
      sessionId: string;
      outcome: "complete" | "blocked" | "budget_limited" | "aborted";
      rounds: number;
      used: number;
    };

/** Schedule notification (user-level event stream; firing and delivery are notified via /api/events). */
export type ScheduleServerEvent =
  /** Fired and sent (sessionId is the session that received the Prompt; a new session under new-Session mode). */
  | { type: "schedule_fired"; projectId: string; agentId: string; name: string; sessionId: string }
  /** Target Session is running; this firing is queued and will be sent once it's idle. */
  | {
      type: "schedule_queued";
      projectId: string;
      agentId: string;
      name: string;
      sessionId: string;
    }
  /**
   * A workbench of the Agent was (re)loaded — its folder changed, a reload was requested, or a
   * version was restored — or switched on or off, by its own switch or the Agent's.
   */
  | { type: "workbench_updated"; projectId: string; agentId: string; workbench: WorkbenchInfo }
  /** A load of a workbench's files has started (the watcher saw an edit, or a list or reload asked for it). */
  | { type: "workbench_building"; projectId: string; agentId: string; workbenchId: string }
  /** A workbench's folder is gone — removed from the Web App or deleted on disk. */
  | { type: "workbench_removed"; projectId: string; agentId: string; workbenchId: string };

export type CompanyServerEvent =
  /** A work run (desk session) or ticket session was started by the organization scheduler or a ticket start. */
  | {
      type: "org_run";
      projectId: string;
      orgId: string;
      agentId: string;
      sessionId: string;
      kind: OrgTriggerKind;
    }
  /** A new channel message (mentions included, so the client can tell whether it is addressed). */
  | {
      type: "org_channel";
      projectId: string;
      orgId: string;
      channelId: string;
      message: OrgChannelMessage;
    }
  /** A ticket's status, owner, blocked state or contributing sessions changed. */
  | { type: "org_ticket"; projectId: string; orgId: string; ticketId: string; change: string }
  /** Budget warning, pause or resume for an employee. */
  | {
      type: "org_budget";
      projectId: string;
      orgId: string;
      agentId: string;
      state: "warned" | "paused" | "resumed";
      ratio: number;
    };
