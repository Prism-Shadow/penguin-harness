import type { SessionMemoryScope } from "@prismshadow/penguin-library-agent/types";
import type {
  AdminPasswordResetRequest,
  AdminUserCreateRequest,
  AdminUserCreateResponse,
  AdminUsersResponse,
  AgentApiKeyCreateRequest,
  AgentApiKeyCreateResponse,
  AgentApiResponse,
  AgentApiUpdateRequest,
  AgentAvatarRequest,
  AgentAvatarResponse,
  AgentConfigResponse,
  AgentConfigUpdateRequest,
  AgentCreateRequest,
  AgentCreateResponse,
  AgentDeleteResponse,
  AgentDeletionResponse,
  AgentHooksResponse,
  AgentMcpServersResponse,
  AgentArchiveImportResponse,
  AgentKernelUpdateResponse,
  AgentPluginsInstallResponse,
  AgentSchedulesConfigDto,
  AgentSkillsConfigDto,
  AgentSkillsResponse,
  AgentsResponse,
  AgentVaultConfigDto,
  AppCenterLayout,
  AppCenterLayoutResponse,
  AppCenterResponse,
  AppCenterShortcut,
  BackgroundImagePutResponse,
  BackgroundImageRequest,
  BackgroundImageResponse,
  DraftsPatchRequest,
  DraftsPatchResponse,
  DraftsResponse,
  ApprovalDecisionRequest,
  AuthLoginRequest,
  AuthResponse,
  ChatDefaultsDto,
  CommandPolicyDto,
  CommandPolicyRuleDto,
  DefaultModelResponse,
  DefaultModelUpdateRequest,
  DesktopPrivacyPane,
  DesktopUpdateStatusResponse,
  DirAccessResponse,
  DirectorySkillsResponse,
  DirListResponse,
  EndpointModelListRequest,
  EndpointModelListResponse,
  FeishuBindingPutRequest,
  FeishuBindingResponse,
  FeishuTestRequest,
  FeishuTestResponse,
  FilesCreateRequest,
  FilesMoveRequest,
  FilesStatRequest,
  FilesStatResponse,
  FilesWriteRequest,
  GoalResponse,
  InstallResponse,
  MachinesResponse,
  McpServerTestResponse,
  MemberAddRequest,
  MemberAddResponse,
  MembersResponse,
  MemoryFileResponse,
  MemoryFilesResponse,
  MemoryImportRequest,
  MemoryImportResponse,
  MemoryOverviewResponse,
  MeResponse,
  MessagesResponse,
  MessagingAccountHoldersResponse,
  MessagingBindingsResponse,
  MessagingChannel,
  MessagingTestMessageResponse,
  ModelBalanceResponse,
  ModelOAuthCodeResponse,
  ModelOAuthStartRequest,
  ModelOAuthStartResponse,
  ModelOAuthStatusResponse,
  PlatformAuthFlowStatusResponse,
  PlatformAuthStartResponse,
  PlatformModelSyncResponse,
  ModelProtocolDetectRequest,
  ModelProtocolDetectResponse,
  MachinesUseResponse,
  SshHostRequest,
  SshHostResponse,
  SshHostsResponse,
  ModelRefDto,
  ModelsResponse,
  ModelsUpdateRequest,
  PresetSyncRequest,
  PresetSyncResponse,
  ProviderConnectionResponse,
  ProviderConnectionUpdate,
  ModelTestRequest,
  ModelTestResponse,
  ModelVisionDetectRequest,
  ModelVisionDetectResponse,
  ModelAudioDetectRequest,
  ModelAudioDetectResponse,
  OrganizationCreateRequest,
  OrganizationDeleteResponse,
  OrganizationDetail,
  OrganizationPatchRequest,
  OrganizationSettings,
  OrganizationsResponse,
  OrgCalendarResponse,
  OrgCalendarUpsertRequest,
  OrgCalendarWriteResponse,
  OrgChannelCreateRequest,
  OrgChannelDetail,
  OrgChannelItem,
  OrgChannelMemberRequest,
  OrgChannelMessage,
  OrgChannelMessageSendRequest,
  OrgChannelMessagesResponse,
  OrgChannelPatchRequest,
  OrgChannelReadRequest,
  OrgChannelsResponse,
  OrgChartResponse,
  OrgDeskResponse,
  OrgEmployeeItem,
  OrgEmployeePatchRequest,
  OrgFinanceResponse,
  OrgHandbookFileResponse,
  OrgHandbookFilesResponse,
  OrgHandbookResponse,
  OrgHireRequest,
  OrgSessionsResponse,
  OrgTicketAttachRequest,
  OrgTicketBlockRequest,
  OrgTicketCreateRequest,
  OrgTicketDetail,
  OrgTicketMoveRequest,
  OrgTicketMoveUndoRequest,
  OrgTicketMoveUndone,
  OrgTicketProgressRequest,
  OrgTicketsResponse,
  OrgTicketStartRequest,
  OrgTicketStartResponse,
  OrgTicketUpdateRequest,
  PasswordChangeRequest,
  PluginFilesResponse,
  PluginInstallRequest,
  PluginModuleAskRequest,
  PluginModuleAskResponse,
  PluginHoldersResponse,
  PluginServerUninstallResponse,
  PluginModuleDecideRequest,
  PluginModuleRequestsResponse,
  PluginLibraryResponse,
  PluginUninstallResponse,
  PluginDataResponse,
  PrefsResponse,
  ProjectCreateRequest,
  ProjectCreateResponse,
  ProjectSchedulesResponse,
  ProjectsResponse,
  ProjectUpdateRequest,
  ProjectUpdateResponse,
  ProjectDeleteResponse,
  QQBindingPutRequest,
  QQBindingResponse,
  QQScanPollResponse,
  QQScanStartResponse,
  QQTestRequest,
  QQTestResponse,
  InterruptRequest,
  RecalledMessageResponse,
  RestartResponse,
  RetryNowResponse,
  ScheduleItem,
  SchedulesResponse,
  ScheduleUpsertRequest,
  SemanticIdSuggestRequest,
  SemanticIdSuggestResponse,
  ProxyProbeProvider,
  ProxyProbeResponse,
  ProxyProbeTargetsResponse,
  ServerSettingsResponse,
  ServerSettingsUpdateRequest,
  SessionCategory,
  SessionContextResponse,
  ArchivedSessionGroupServers,
  ArchivedSessionGroupsResponse,
  ArchivedSessionsBatch,
  ArchivedSessionsBatchResponse,
  ArchivedSessionsQuery,
  ArchivedSessionsResponse,
  SessionCreateRequest,
  SessionCreateResponse,
  SessionForkRequest,
  SessionForkResponse,
  SessionDeleteResponse,
  SessionPatchRequest,
  SessionProcessesResponse,
  SessionResponse,
  PluginIndexResponse,
  PluginMarketResponse,
  PluginConfigResponse,
  PluginConfigActionResponse,
  PluginConfigUpdateRequest,
  LanguageIndexResponse,
  PluginReadmeResponse,
  SessionsResponse,
  SessionSwitchModelRequest,
  SessionBatchPageRequest,
  SessionsArchiveCount,
  SessionsArchiveRequest,
  SessionsArchiveResponse,
  SessionsBatchRequest,
  SessionsBatchResponse,
  SessionTracesResponse,
  SentMessageResponse,
  ShownPermission,
  SkillArchiveInstallRequest,
  SteerRequest,
  SubagentMessageResponse,
  TaskCreateRequest,
  TaskCreateResponse,
  TelegramBindingPutRequest,
  TelegramBindingResponse,
  TelegramTestRequest,
  TelegramTestResponse,
  ThemeInvalidDetails,
  ThemePackDto,
  ThemePackImportResponse,
  ThemePacksResponse,
  UserFontResponse,
  UserFontsResponse,
  TraceAnalysisResponse,
  TraceEventsResponse,
  TraceImportRequest,
  TraceImportResponse,
  UiPrefs,
  UpdateCheckResponse,
  UpdateJobStatus,
  UpdateProfileRequest,
  UpdateProfileResponse,
  DesktopTrayPatch,
  DesktopTrayStatusResponse,
  HostCommand,
  HostCommandsResponse,
  HookArchiveInstallRequest,
  UsageErrorKind,
  UsageErrorsClearResponse,
  UsageErrorsPage,
  UsageGranularity,
  UsageGroupBy,
  UsageModelTotals,
  UsageSessionResponse,
  UsageResponse,
  VaultResponse,
  VaultUpdateRequest,
  InstalledPluginsResponse,
  PluginArchiveImportRequest,
  PluginInstallCancelResponse,
  VersionHistoryDiffResponse,
  VersionHistoryResponse,
  WorkbenchAppCenterRequest,
  WorkbenchAppCenterResponse,
  WorkbenchArchiveInstallRequest,
  WorkbenchArchiveInstallResponse,
  WorkbenchEnabledRequest,
  WorkbenchInfo,
  WorkbenchesResponse,
  WorkbenchSidebarRequest,
  WorkbenchSidebarResponse,
  WorkbenchSidebarSetResponse,
  WorkbenchVersion,
  VersionRollbackResponse,
  VersionResponse,
  WeChatBindingPutRequest,
  WeChatBindingResponse,
  WeChatScanPollResponse,
  WeChatScanStartResponse,
  WeChatTestResponse,
  WorkspaceFilesResponse,
  WorkspaceSearchResponse,
  ContributionsResponse,
  HookItem,
  SkillMetadataItem,
} from "@prismshadow/penguin-server/api";
import type { MCPServerConfig } from "@prismshadow/penguin-core/interfaces";
import { iconsOn } from "./machine-icons";
import { ApiError, apiFetch, apiFetchStream, apiFetchWithMeta, apiUpload } from "./client";
import { machineForSession, rememberSessionMachine } from "../lib/session-machines";
import { askedBy, question } from "../lib/session-news";
import { apiUrl } from "../lib/server-context";
import { randomHex } from "../lib/random-id";
import { activityCursorParam, type ActivityKey } from "../lib/session-grouping";
import type {
  SpokenReply,
  ToolBindingUpdate,
  ToolBindingsResponse,
  ToolRun,
  ToolRunRequest,
  VoicePolishSettings,
  VoicePolishUpdate,
} from "./tool-types";

// Auth & user -----------------------------------------------------------------

export const login = (body: AuthLoginRequest) =>
  apiFetch<AuthResponse>("/api/auth/login", { method: "POST", body });

export const logout = () => apiFetch<void>("/api/auth/logout", { method: "POST", body: {} });

/**
 * The data root's install identity (public — no session needed, which is the point: the web
 * app asks before it knows whether anyone is signed in). See lib/install-scope.ts.
 */
export const getInstall = () => apiFetch<InstallResponse>("/api/install");

export const getMe = () => apiFetch<MeResponse>("/api/me");

export const changePassword = (body: PasswordChangeRequest) =>
  apiFetch<void>("/api/me/password", { method: "PUT", body });

/**
 * Nickname and avatar, as a patch: an absent field keeps what is stored, `null` clears it.
 * The response carries the updated user, which the caller feeds straight back into the auth
 * state so the sidebar's avatar and name change without a second round trip.
 */
export const updateProfile = (body: UpdateProfileRequest) =>
  apiFetch<UpdateProfileResponse>("/api/me/profile", { method: "PUT", body });

export const getPrefs = () => apiFetch<PrefsResponse>("/api/me/prefs");

export const putPrefs = (prefs: UiPrefs) =>
  apiFetch<PrefsResponse>("/api/me/prefs", { method: "PUT", body: prefs });

/** Every unsent draft the account keeps (lib/account-sync caches them in the browser). */
export const getDrafts = () => apiFetch<DraftsResponse>("/api/me/drafts");

/** Writes drafts by key; `null` removes one. */
export const patchDrafts = (body: DraftsPatchRequest) =>
  apiFetch<DraftsPatchResponse | undefined>("/api/me/drafts", { method: "PATCH", body });

/** The account's background image; its id also rides on the prefs, so a browser asks only when it changed. */
export const getBackgroundImage = () =>
  apiFetch<BackgroundImageResponse>("/api/me/background-image");

export const putBackgroundImage = (body: BackgroundImageRequest) =>
  apiFetch<BackgroundImagePutResponse>("/api/me/background-image", { method: "PUT", body });

// Admin user management (admin only) -----------------------------------------------------

export const adminListUsers = () => apiFetch<AdminUsersResponse>("/api/admin/users");

export const adminCreateUser = (body: AdminUserCreateRequest) =>
  apiFetch<AdminUserCreateResponse>("/api/admin/users", { method: "POST", body });

export const adminResetPassword = (userId: string, body: AdminPasswordResetRequest) =>
  apiFetch<void>(`/api/admin/users/${encodeURIComponent(userId)}/password`, {
    method: "POST",
    body,
  });

export const adminDeleteUser = (userId: string) =>
  apiFetch<void>(`/api/admin/users/${encodeURIComponent(userId)}`, { method: "DELETE" });

/** Server-global settings (admin only): currently the "use system HTTP proxy" switch. */
export const adminGetSettings = () => apiFetch<ServerSettingsResponse>("/api/admin/settings");

/*
 * Plugin configuration is kept by each server in its own database, so `server` names the
 * machine whose settings are read or written — through this server's tunnel to it — and null
 * is this server's own. Nothing copies these values between machines.
 */

/** Every loaded plugin that declares a configuration, with its schema and masked values (admin). */
export const adminGetPluginConfig = (server: string | null) =>
  apiFetch<PluginConfigResponse>("/api/admin/plugin-config", { server });

/** One package's update (admin): omitted fields keep their value, a masked secret sent back keeps the stored one. */
export const adminPutPluginConfig = (body: PluginConfigUpdateRequest, server: string | null) =>
  apiFetch<PluginConfigResponse>("/api/admin/plugin-config", { method: "PUT", body, server });

/** Runs one settings group's action (admin): what a deployment must DO on the machine, once. */
export const adminRunPluginConfigAction = (
  body: { name: string; action: string },
  server: string | null,
) =>
  apiFetch<PluginConfigActionResponse>("/api/admin/plugin-config/action", {
    method: "POST",
    body,
    server,
  });

/**
 * Every request to run a library plugin's server module on a server, and the administrator's
 * decisions, with each module's state there (admin). `server` names the machine through this
 * server's tunnel; null is this server. Requests are per server: nothing is merged across.
 */
export const adminGetPluginModuleRequests = (server: string | null) =>
  apiFetch<PluginModuleRequestsResponse>("/api/admin/plugin-modules", { server });

/**
 * Enables one package's server module, or declines it — which stops an enabled one on that
 * server (admin). Answers the list. 404 `unknown_request`, 409 `project_gone`.
 */
export const adminDecidePluginModule = (body: PluginModuleDecideRequest, server: string | null) =>
  apiFetch<PluginModuleRequestsResponse>("/api/admin/plugin-modules/decide", {
    method: "POST",
    body,
    server,
  });

/** Omitted fields keep their current value; applies immediately (no restart). */
export const adminPutSettings = (body: ServerSettingsUpdateRequest) =>
  apiFetch<ServerSettingsResponse>("/api/admin/settings", { method: "PUT", body });

/**
 * What the reachability probe would request — name and exact URL per provider — without
 * requesting it. Served rather than held as a frontend constant so the listed URLs cannot
 * drift from the ones actually fetched.
 */
export const adminGetProxyProbeTargets = () =>
  apiFetch<ProxyProbeTargetsResponse>("/api/admin/settings/proxy-probe");

/**
 * Measures the server's own outbound path to ONE of those targets, unauthenticated. One
 * request per provider so each row can be filled the moment its own answer arrives; the
 * provider id is the only thing sent, and the server matches it against the same fixed list.
 */
export const adminProbeProxy = (provider: ProxyProbeProvider) =>
  apiFetch<ProxyProbeResponse>(`/api/admin/settings/proxy-probe/${provider}`, { method: "POST" });

// Project & members --------------------------------------------------------------

export const listProjects = () => apiFetch<ProjectsResponse>("/api/projects");

export const createProject = (body: ProjectCreateRequest) =>
  apiFetch<ProjectCreateResponse>("/api/projects", { method: "POST", body });

/** Rename a Project's display name (owner); the id is immutable. */
export const updateProject = (projectId: string, body: ProjectUpdateRequest) =>
  apiFetch<ProjectUpdateResponse>(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: "PATCH",
    body,
  });

/**
 * Deletes a Project. A 204 (read as undefined) left nothing behind; a 200 names the files of its
 * folder the server was not allowed to remove — the Project is deleted either way.
 */
export const deleteProject = (projectId: string) =>
  apiFetch<ProjectDeleteResponse | undefined>(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: "DELETE",
  });

export const listMembers = (projectId: string) =>
  apiFetch<MembersResponse>(`/api/projects/${encodeURIComponent(projectId)}/members`);

export const addMember = (projectId: string, body: MemberAddRequest) =>
  apiFetch<MemberAddResponse>(`/api/projects/${encodeURIComponent(projectId)}/members`, {
    method: "POST",
    body,
  });

export const removeMember = (projectId: string, username: string) =>
  apiFetch<void>(
    `/api/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(username)}`,
    { method: "DELETE" },
  );

/** New-chat defaults ([default_chat]): member-readable prefill for the draft page. */
export const getChatDefaults = (projectId: string, machineId: string | null) =>
  apiFetch<ChatDefaultsDto>(`/api/projects/${encodeURIComponent(projectId)}/chat-defaults`, {
    server: machineId,
  });

/** Whole-block replace (owner): an omitted key clears it; returns the stored block. */
export const putChatDefaults = (projectId: string, body: ChatDefaultsDto) =>
  apiFetch<ChatDefaultsDto>(`/api/projects/${encodeURIComponent(projectId)}/chat-defaults`, {
    method: "PUT",
    body,
  });

/** Sandbox command policy ([command_policy]): member-readable; carries the factory set for "restore defaults". */
export const getCommandPolicy = (projectId: string) =>
  apiFetch<CommandPolicyDto>(`/api/projects/${encodeURIComponent(projectId)}/command-policy`);

/**
 * Whole-block replace (owner): the full rule list is required and gets materialized into the config.
 * `revision` is the one the list was read with: 409 `command_policy_changed` when it is another by now.
 */
export const putCommandPolicy = (
  projectId: string,
  body: { enabled: boolean; rules: CommandPolicyRuleDto[]; revision: string },
) =>
  apiFetch<CommandPolicyDto>(`/api/projects/${encodeURIComponent(projectId)}/command-policy`, {
    method: "PUT",
    body,
  });

// Model configuration -------------------------------------------------------------------

export const getModels = (projectId: string, machineId: string | null) =>
  apiFetch<ModelsResponse>(`/api/projects/${encodeURIComponent(projectId)}/models`, {
    server: machineId,
  });

export const putModels = (projectId: string, body: ModelsUpdateRequest) =>
  apiFetch<ModelsResponse>(`/api/projects/${encodeURIComponent(projectId)}/models`, {
    method: "PUT",
    body,
  });

/**
 * One group's connection (`[providers.<id>]`, owner): only the fields the update names change;
 * the models that store none of their own follow it. Answers with the whole table, re-read, and
 * the default model the group's first key offers, if any.
 */
export const putProviderConnection = (
  projectId: string,
  provider: string,
  body: ProviderConnectionUpdate,
) =>
  apiFetch<ProviderConnectionResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/models/providers/${encodeURIComponent(provider)}`,
    { method: "PUT", body },
  );

/**
 * The built-in catalog against the table (owner): `add` adds the presets it lacks and touches
 * nothing else; `restore` puts every built-in model back to the catalog, keeping keys and the
 * user's own models. Answers with the table and the two counts.
 */
export const syncPresets = (projectId: string, body: PresetSyncRequest) =>
  apiFetch<PresetSyncResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/models/sync-presets`,
    { method: "POST", body },
  );

/** Narrow default-model switch (owner): flips the same default_model the models page maintains, without resending the table. */
export const putDefaultModel = (projectId: string, body: DefaultModelUpdateRequest) =>
  apiFetch<DefaultModelResponse>(`/api/projects/${encodeURIComponent(projectId)}/models/default`, {
    method: "PUT",
    body,
  });

// Model tools: the platform's bindings and the multimodal tools plugin's routes ----------------

const toolBindingsPath = (projectId: string) =>
  `/api/projects/${encodeURIComponent(projectId)}/models/tool-bindings`;
const multimodalPath = (projectId: string, rest: string) =>
  `/api/projects/${encodeURIComponent(projectId)}/multimodal-tools${rest}`;

/** A JSON answer read through the abortable fetch path. */
async function abortableJson<T>(
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown; server: string | null; signal?: AbortSignal },
): Promise<T> {
  return (await (await apiFetchStream(path, options)).json()) as T;
}

/**
 * Every tool-model binding the Project's enabled plugins declare, each with its model and the
 * configured models it accepts (any member). `server` names the machine whose copy is read.
 */
export const getToolBindings = (projectId: string, server: string | null, signal?: AbortSignal) =>
  abortableJson<ToolBindingsResponse>(toolBindingsPath(projectId), {
    server,
    ...(signal !== undefined ? { signal } : {}),
  });

/** Binds one key, or with `model: null` unbinds it (owner); answers the whole list. */
export const patchToolBinding = (projectId: string, body: ToolBindingUpdate) =>
  apiFetch<ToolBindingsResponse>(toolBindingsPath(projectId), { method: "PATCH", body });

/** Transcribes a recording with the Project's speech-recognition model (any member). */
export const transcribeRecording = (
  projectId: string,
  server: string | null,
  body: ToolRunRequest,
  signal?: AbortSignal,
) =>
  abortableJson<ToolRun>(multimodalPath(projectId, "/s2t/run"), {
    method: "POST",
    body,
    server,
    ...(signal !== undefined ? { signal } : {}),
  });

/** Transcript editing in the Project: the switch, the instructions and the model it runs on. */
export const getVoicePolish = (projectId: string, server: string | null, signal?: AbortSignal) =>
  abortableJson<VoicePolishSettings>(multimodalPath(projectId, "/voice-polish/settings"), {
    server,
    ...(signal !== undefined ? { signal } : {}),
  });

/** Changes what the update names (owner); answers the settings as stored. */
export const patchVoicePolish = (projectId: string, body: VoicePolishUpdate) =>
  apiFetch<VoicePolishSettings>(multimodalPath(projectId, "/voice-polish/settings"), {
    method: "PATCH",
    body,
  });

/** Edits one dictated transcript with the Project's text-generation model. */
export const polishTranscript = (
  projectId: string,
  server: string | null,
  body: { text: string; sessionId?: string },
  signal?: AbortSignal,
) =>
  abortableJson<{ text: string; model: ModelRefDto }>(multimodalPath(projectId, "/voice-polish"), {
    method: "POST",
    body,
    server,
    ...(signal !== undefined ? { signal } : {}),
  });

/**
 * A reply's audio in its Session: the stored one when this reply was read with this voice model
 * before, else spoken now. Answers where to play it.
 */
export const readReplyAloud = (
  projectId: string,
  server: string | null,
  body: { text: string; sessionId: string },
  signal?: AbortSignal,
) =>
  abortableJson<SpokenReply>(multimodalPath(projectId, "/read-aloud"), {
    method: "POST",
    body,
    server,
    ...(signal !== undefined ? { signal } : {}),
  });

/**
 * A group's account balance, read by the server with the group's stored key (the key never
 * comes back). `force` skips the server's 60 s cache — the page's refresh click.
 */
export const getModelBalance = (projectId: string, provider: string, force = false) =>
  apiFetch<ModelBalanceResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/models/balance?provider=${encodeURIComponent(provider)}${force ? "&force=1" : ""}`,
  );

/** Connectivity test: model reference (provider, modelId) is passed in the request body (may include an unsaved apiKey / baseUrl). */
export const testModel = (projectId: string, body: ModelTestRequest) =>
  apiFetch<ModelTestResponse>(`/api/projects/${encodeURIComponent(projectId)}/models/test`, {
    method: "POST",
    body,
  });

/** Protocol auto-detection for a custom base URL: probes openai-responses → ant-messages → openai-chat and returns the first protocol the endpoint serves. */
export const detectProtocol = (projectId: string, body: ModelProtocolDetectRequest) =>
  apiFetch<ModelProtocolDetectResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/models/detect`,
    { method: "POST", body },
  );

/** Endpoint model listing: given a base URL plus the protocol /detect reported, returns every model id the endpoint serves (the add-group import). */
export const listEndpointModels = (projectId: string, body: EndpointModelListRequest) =>
  apiFetch<EndpointModelListResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/models/list`,
    { method: "POST", body },
  );

/** Vision probe: sends one 1x1 image on this model's credential and reports whether it was accepted (a real, billed completion — unlike the protocol probes). */
export const detectVision = (projectId: string, body: ModelVisionDetectRequest) =>
  apiFetch<ModelVisionDetectResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/models/detect-vision`,
    { method: "POST", body },
  );

/** Manual audio probe. Sends a short WAV in one billed completion on the draft credential. */
export const detectAudio = (projectId: string, body: ModelAudioDetectRequest) =>
  apiFetch<ModelAudioDetectResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/models/detect-audio`,
    { method: "POST", body },
  );

// Provider key minting (owner) ----------------------------------------------------------

/**
 * Opens an authorization flow for a provider group that publishes one, and returns the page
 * to send the user to. The PKCE verifier and the key it eventually mints stay on the server;
 * this side only ever holds the flow id.
 */
export const startModelOAuth = (projectId: string, body: ModelOAuthStartRequest) =>
  apiFetch<ModelOAuthStartResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/model-oauth/start`,
    { method: "POST", body },
  );

/** Where a flow stands; 404 once it has expired. */
export const getModelOAuthStatus = (projectId: string, flowId: string) =>
  apiFetch<ModelOAuthStatusResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/model-oauth/${encodeURIComponent(flowId)}`,
  );

/** Redeems a code the user pasted, for when the provider's redirect cannot reach the harness. */
export const submitModelOAuthCode = (projectId: string, flowId: string, code: string) =>
  apiFetch<ModelOAuthCodeResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/model-oauth/${encodeURIComponent(flowId)}/code`,
    { method: "POST", body: { code } },
  );

// Bridge-authorized groups (owner) -----------------------------------------------
//
// Penguin Go and ModelScope both hand a group an API key by creating a server-side flow,
// polling it, and reporting the same six states and seven failure codes; only the route and
// the name of the "this flow is gone" code differ. Each group therefore gets one descriptor
// here rather than four loose exports, and the dialog they share takes one as a prop — a
// third such group is an entry in this section, not a third copy of the dialog.

export interface KeyAuthEndpoints {
  /**
   * The code the server answers with once a flow no longer exists (expired or unknown). The
   * dialog drops its handle on it and offers a fresh start instead of a retry.
   */
  flowNotFoundCode: string;
  start: (projectId: string) => Promise<PlatformAuthStartResponse>;
  status: (projectId: string, flowId: string) => Promise<PlatformAuthFlowStatusResponse>;
  retryApply: (projectId: string, flowId: string) => Promise<PlatformAuthFlowStatusResponse>;
  cancel: (projectId: string, flowId: string) => Promise<{ ok: boolean }>;
}

function keyAuth(route: string, flowNotFoundCode: string): KeyAuthEndpoints {
  const prefix = (projectId: string): string =>
    `/api/projects/${encodeURIComponent(projectId)}/${route}`;
  const flow = (projectId: string, flowId: string): string =>
    `${prefix(projectId)}/${encodeURIComponent(flowId)}`;
  return {
    flowNotFoundCode,
    start: (projectId) =>
      apiFetch<PlatformAuthStartResponse>(`${prefix(projectId)}/start`, {
        method: "POST",
        body: {},
      }),
    status: (projectId, flowId) =>
      apiFetch<PlatformAuthFlowStatusResponse>(`${flow(projectId, flowId)}/status`),
    retryApply: (projectId, flowId) =>
      apiFetch<PlatformAuthFlowStatusResponse>(`${flow(projectId, flowId)}/retry`, {
        method: "POST",
        body: {},
      }),
    cancel: (projectId, flowId) =>
      apiFetch<{ ok: boolean }>(`${flow(projectId, flowId)}/cancel`, { method: "POST", body: {} }),
  };
}

/** Penguin Go's relay authorization. */
export const platformAuthEndpoints = keyAuth("platform-auth", "platform_auth_flow_not_found");

/** ModelScope's, run through the harness's own authorization bridge. */
export const modelScopeAuthEndpoints = keyAuth("modelscope-auth", "modelscope_auth_flow_not_found");

export const syncPlatformModels = (projectId: string) =>
  apiFetch<PlatformModelSyncResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/platform-auth/sync`,
    { method: "POST", body: {} },
  );

// Vault environment variables (Agent-level) -------------------------------------------------------

export const getVault = (projectId: string, agentId: string, machineId: string | null) =>
  apiFetch<VaultResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/vault`,
    { server: machineId },
  );

export const putVault = (
  projectId: string,
  agentId: string,
  body: VaultUpdateRequest,
  machineId: string | null,
) =>
  apiFetch<VaultResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/vault`,
    { method: "PUT", body, server: machineId },
  );

/** Inserts the {{VAULT}} placeholder into the agent's prompt template — migrating a legacy hardcoded # Vault section verbatim when one is present (idempotent, owner-only). */
export const insertVaultPlaceholder = (
  projectId: string,
  agentId: string,
  machineId: string | null,
) =>
  apiFetch<AgentVaultConfigDto>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/vault/template-placeholder`,
    { method: "POST", body: {}, server: machineId },
  );

/** Inserts the {{SKILLS}} placeholder into the agent's prompt template — migrating a legacy hardcoded # Skills section verbatim when one is present (idempotent). */
export const insertSkillsPlaceholder = (
  projectId: string,
  agentId: string,
  machineId: string | null,
) =>
  apiFetch<AgentSkillsConfigDto>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/skills/template-placeholder`,
    { method: "POST", body: {}, server: machineId },
  );

/** Inserts the {{SCHEDULES}} placeholder into the agent's prompt template (idempotent, owner-only; Schedules has no legacy section to migrate). */
export const insertSchedulesPlaceholder = (
  projectId: string,
  agentId: string,
  machineId: string | null,
) =>
  apiFetch<AgentSchedulesConfigDto>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/schedules/template-placeholder`,
    { method: "POST", body: {}, server: machineId },
  );

// Memory (Agent-level, agent_state/memory/) -------------------------------------------------

/** Base path of an Agent's Memory API; the scope key and a topic's file name are single path segments (never a path). */
const memoryBase = (projectId: string, agentId: string) =>
  `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/memory`;

const memoryFilesBase = (projectId: string, agentId: string, scopeKey: string) =>
  `${memoryBase(projectId, agentId)}/scopes/${encodeURIComponent(scopeKey)}/files`;

export function getSessionMemory(
  projectId: string,
  agentId: string,
  sessionId: string,
  machineId: string | null,
  changed: Set<string>,
) {
  const query = new URLSearchParams();
  for (const key of changed) query.append("scope", key);
  return apiFetch<SessionMemoryScope[]>(
    `${memoryBase(projectId, agentId)}/sessions/${encodeURIComponent(sessionId)}${query.size ? `?${query}` : ""}`,
    { server: machineId },
  );
}

export const getMemoryOverview = (projectId: string, agentId: string, machineId: string | null) =>
  apiFetch<MemoryOverviewResponse>(memoryBase(projectId, agentId), { server: machineId });

/** Inserts the {{MEMORY}} placeholder into the agent's prompt template (idempotent) — the explicit adoption path for an agent created before Memory. */
export const insertMemoryPlaceholder = (
  projectId: string,
  agentId: string,
  machineId: string | null,
) =>
  apiFetch<MemoryOverviewResponse>(`${memoryBase(projectId, agentId)}/template-placeholder`, {
    method: "POST",
    body: {},
    server: machineId,
  });

export const getMemoryFiles = (
  projectId: string,
  agentId: string,
  scopeKey: string,
  machineId: string | null,
) =>
  apiFetch<MemoryFilesResponse>(memoryFilesBase(projectId, agentId, scopeKey), {
    server: machineId,
  });

/**
 * One memory file's URL. `filePath` is its place in the scope: a topic's name (`MemoryFileInfo.name`)
 * or a kept file's path (`MemoryFolderFile.path`, `<folder>/<path>`), each segment encoded on its
 * own and the `/` between them kept.
 */
const memoryFileUrl = (projectId: string, agentId: string, scopeKey: string, filePath: string) =>
  `${memoryFilesBase(projectId, agentId, scopeKey)}/${filePath.split("/").map(encodeURIComponent).join("/")}`;

/** A topic with the files it keeps, or a kept file's text (up to 512 KB of UTF-8). */
export const getMemoryFile = (
  projectId: string,
  agentId: string,
  scopeKey: string,
  filePath: string,
  machineId: string | null,
) =>
  apiFetch<MemoryFileResponse>(memoryFileUrl(projectId, agentId, scopeKey, filePath), {
    server: machineId,
  });

/** Deletes a topic with its folder (and its index lines), or one kept file. */
export const deleteMemoryFile = (
  projectId: string,
  agentId: string,
  scopeKey: string,
  filePath: string,
  machineId: string | null,
) =>
  apiFetch<void>(memoryFileUrl(projectId, agentId, scopeKey, filePath), {
    method: "DELETE",
    server: machineId,
  });

const memoryScopeBase = (projectId: string, agentId: string, scopeKey: string) =>
  `${memoryBase(projectId, agentId)}/scopes/${encodeURIComponent(scopeKey)}`;

/** Zip download URL for one scope's folder (server sets Content-Disposition attachment); the export round-trips through importMemoryScope. */
export const memoryScopeArchiveUrl = (
  projectId: string,
  agentId: string,
  scopeKey: string,
  machineId: string | null,
): string => apiUrl(`${memoryScopeBase(projectId, agentId, scopeKey)}/export`, machineId);

/** Writes a scope zip (or a version 1 JSON document) into one scope (owner only); `confirm` is required by the modes that would destroy something. */
export const importMemoryScope = (
  projectId: string,
  agentId: string,
  scopeKey: string,
  body: MemoryImportRequest,
  machineId: string | null,
) =>
  apiFetch<MemoryImportResponse>(`${memoryScopeBase(projectId, agentId, scopeKey)}/import`, {
    method: "POST",
    body,
    server: machineId,
  });

// Agent & its configuration ----------------------------------------------------------------

/**
 * A project's Agents on one server: a machine's (`machineId`) or this server's (null). Agents
 * are per-server, so a Session created on one can only name an Agent that exists there.
 */
export const listAgents = (projectId: string, machineId: string | null) =>
  apiFetch<AgentsResponse>(`/api/projects/${encodeURIComponent(projectId)}/agents`, {
    server: machineId,
  });

/** Creates an Agent on this server, or with `machineId` on that machine — where it then lives. */
export const createAgent = (
  projectId: string,
  body: AgentCreateRequest,
  machineId: string | null,
) =>
  apiFetch<AgentCreateResponse>(`/api/projects/${encodeURIComponent(projectId)}/agents`, {
    method: "POST",
    body,
    server: machineId,
  });

export const getAgentConfig = (projectId: string, agentId: string, machineId: string | null) =>
  apiFetch<AgentConfigResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/config`,
    { server: machineId },
  );

export const putAgentConfig = (
  projectId: string,
  agentId: string,
  body: AgentConfigUpdateRequest,
  machineId: string | null,
) =>
  apiFetch<AgentConfigResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/config`,
    { method: "PUT", body, server: machineId },
  );

/** Probes one MCP Server entry's reachability (server-side connect + tool discovery; nothing is saved). */
export const testAgentMcpServer = (
  projectId: string,
  agentId: string,
  body: MCPServerConfig,
  machineId: string | null,
) =>
  apiFetch<McpServerTestResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/config/mcp-test`,
    { method: "POST", body, server: machineId },
  );

/** Overwrite system_config.yaml with the current defaults (keeps only name/description/version). */
export const resetAgentConfig = (projectId: string, agentId: string, machineId: string | null) =>
  apiFetch<AgentConfigResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/config/reset`,
    { method: "POST", server: machineId },
  );

/** Smart-merge the config up to the current defaults generation (customizations kept and reported); non-destructive sibling of resetAgentConfig. */
export const kernelUpdateAgentConfig = (
  projectId: string,
  agentId: string,
  machineId: string | null,
) =>
  apiFetch<AgentKernelUpdateResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/config/kernel-update`,
    { method: "POST", server: machineId },
  );

// An Agent's public API (the stream itself is AMSP under /api/amsp/v1; these are its settings) ---

const agentApiBase = (projectId: string, agentId: string) =>
  `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/api`;

/** The Agent's API switch, keyless switch, approval mode and keys (any member may read them). */
export const getAgentApi = (projectId: string, agentId: string, machineId: string | null) =>
  apiFetch<AgentApiResponse>(agentApiBase(projectId, agentId), { server: machineId });

/** Changes the given settings and keeps the rest (owner only). */
export const putAgentApi = (
  projectId: string,
  agentId: string,
  body: AgentApiUpdateRequest,
  machineId: string | null,
) =>
  apiFetch<AgentApiResponse>(agentApiBase(projectId, agentId), {
    method: "PUT",
    body,
    server: machineId,
  });

/** Mints a key (owner only): the answer is the one place the secret is ever shown. */
export const createAgentApiKey = (
  projectId: string,
  agentId: string,
  body: AgentApiKeyCreateRequest,
  machineId: string | null,
) =>
  apiFetch<AgentApiKeyCreateResponse>(`${agentApiBase(projectId, agentId)}/keys`, {
    method: "POST",
    body,
    server: machineId,
  });

/** Deletes a key for good (owner only): a program presenting it is refused from the next request on. */
export const deleteAgentApiKey = (
  projectId: string,
  agentId: string,
  keyId: string,
  machineId: string | null,
) =>
  apiFetch<void>(`${agentApiBase(projectId, agentId)}/keys/${encodeURIComponent(keyId)}`, {
    method: "DELETE",
    server: machineId,
  });

// Session ---------------------------------------------------------------------

/** Paging and filters of {@link listSessions}. */
export interface ListSessionsOptions {
  search?: string;
  /** Rows to skip, in creation order. Exclusive with `before`. */
  offset?: number;
  limit: number;
  /** `activity`: last activity first, ties by id descending (code-point order) — the sidebar's order. Omitted: creation order. */
  order?: "created" | "activity";
  /** Activity order only: rows strictly below this key — the last row of the previous page. */
  before?: ActivityKey;
  category?: SessionCategory;
  /** One Workspace group's rows only: its path, or the merged temporary group's sentinel (session-grouping.ts). */
  workspaceGroup?: string;
  withCounts?: boolean;
  /** The user's own rows only: an organization's desk, ticket and sub-sessions leave the page and the totals together (the development list's contract). */
  excludeOrg?: boolean;
}

/**
 * Optional paging (absent = full unfiltered list): the store requests `limit+1` per page to
 * detect "has more". `category` filters server-side (paging applies within the category);
 * `workspaceGroup` narrows the same way to one Workspace group, so a group can page its own
 * stream; `withCounts` asks for per-category totals over the whole list alongside the page.
 *
 * The sidebar pages in activity order with a cursor (`order: "activity"` + `before`), never by
 * offset: activity reorders the list while it is being read, and an offset page would skip a row
 * that moved above it. A server that predates `order` ignores both parameters and answers in
 * creation order — the next page then repeats rows the pool already holds, deduplicated by id.
 */
export const listSessions = (
  projectId: string,
  agentId: string,
  opts: ListSessionsOptions | undefined,
  /**
   * Which machine to ask. This path is NOT session-scoped, so nothing about it can be routed
   * from an id — it asks a server which Sessions IT has, and only the caller knows which
   * servers are worth asking. null means this server.
   */
  machineId: string | null,
) => {
  const qs = opts
    ? `?limit=${opts.limit}` +
      (opts.search ? `&search=${encodeURIComponent(opts.search)}` : "") +
      (opts.offset !== undefined ? `&offset=${opts.offset}` : "") +
      (opts.order ? `&order=${opts.order}` : "") +
      (opts.before ? `&before=${encodeURIComponent(activityCursorParam(opts.before))}` : "") +
      (opts.category ? `&category=${opts.category}` : "") +
      (opts.workspaceGroup ? `&workspaceGroup=${encodeURIComponent(opts.workspaceGroup)}` : "") +
      (opts.withCounts ? "&counts=1" : "") +
      (opts.excludeOrg ? "&excludeOrg=1" : "")
    : "";
  return apiFetch<SessionsResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/sessions${qs}`,
    { server: machineId },
  );
};

/**
 * A whole sidebar reload in one round trip: every (Agent, page) pair the sidebar wants,
 * asked in a single POST instead of one GET each.
 *
 * The split matters on a Project with several Agents (and several machines): as individual
 * requests they were fired all at once and serialised by the browser's six-connections-per-host
 * limit, so the conversation pane's own message read queued behind dozens of list calls.
 * One request keeps every answer separate — `results` lines up with `requests`, and an Agent
 * this server does not host comes back as `ok: false, reason: "absent"` rather than failing
 * the batch.
 */
export const batchSessions = (
  projectId: string,
  requests: SessionBatchPageRequest[],
  machineId: string | null,
  /**
   * Aborts the request (the search palette's superseded query). An abortable call goes over
   * HTTP: the socket has no way to take a request back.
   */
  signal?: AbortSignal,
) => {
  const path = `/api/projects/${encodeURIComponent(projectId)}/sessions/batch`;
  const body = { requests } satisfies SessionsBatchRequest;
  return signal === undefined
    ? apiFetch<SessionsBatchResponse>(path, { method: "POST", body, server: machineId })
    : abortableJson<SessionsBatchResponse>(path, {
        method: "POST",
        body,
        server: machineId,
        signal,
      });
};

/**
 * What `archiveWorkspaceSessions` would archive now, as the server that holds the group counts it:
 * for the question that asks first.
 */
export const countWorkspaceSessions = (
  projectId: string,
  workspaceGroup: string,
  machineId: string | null,
) =>
  apiFetch<SessionsArchiveCount>(
    `/api/projects/${encodeURIComponent(projectId)}/sessions/archive`,
    { query: { workspaceGroup }, server: machineId },
  );

/**
 * Archives every active conversation of one Workspace group (its path, or `temp`) on the server
 * that holds it — the sidebar's "delete workspace", loaded rows or not, in one request. With
 * `until`, the count's `asOf`, one that came in since stays and is named in the answer's `kept`.
 */
export const archiveWorkspaceSessions = (
  projectId: string,
  workspaceGroup: string,
  machineId: string | null,
  until?: string,
) =>
  apiFetch<SessionsArchiveResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/sessions/archive`,
    {
      method: "POST",
      body: {
        workspaceGroup,
        ...(until !== undefined ? { until } : {}),
      } satisfies SessionsArchiveRequest,
      server: machineId,
    },
  );

/** Server directory browsing: `path` is an absolute path; empty means start from the server's home directory. */
/**
 * Browses directories. With a null machine, this server's own filesystem; with one, THAT
 * machine's — listed by this server over ssh, so picking a workspace on another machine
 * needs no second login to that machine's own server.
 *
 * `places` asks a home request (empty `path`) for the machine's standard folders and its
 * locations (drives, volumes, mounts) as well. Only this server discovers them, so the flag
 * goes on the local route alone; a machine reached over ssh answers with its folders only.
 */
export const listDirs = (
  projectId: string,
  path: string,
  machineId: string | null,
  opts?: { places?: boolean },
) => {
  const places = opts?.places === true ? "&places=1" : "";
  return machineId === null
    ? apiFetch<DirListResponse>(
        `/api/projects/${encodeURIComponent(projectId)}/dirs?path=${encodeURIComponent(path)}${places}`,
      )
    : apiFetch<DirListResponse>(
        `/api/projects/${encodeURIComponent(projectId)}/machines/${encodeURIComponent(machineId)}/dirs?path=${encodeURIComponent(path)}`,
      );
};

/**
 * Asks the desktop shell to read a folder macOS refused, in the app's own name — what makes
 * macOS ask the user. Always this server: only the shell that started it can be asked. The
 * answer waits on the user's reply to that prompt.
 */
export const requestDirAccess = (projectId: string, path: string) =>
  apiFetch<DirAccessResponse>(`/api/projects/${encodeURIComponent(projectId)}/dirs/access`, {
    method: "POST",
    body: { path },
    server: null,
  });

/**
 * Skills a directory carries under `.agents/skills` / `.claude/skills`: what picking it at Agent
 * creation would offer to install. `path` must be absolute.
 */
export const listDirectorySkills = (projectId: string, path: string, machineId: string | null) =>
  apiFetch<DirectorySkillsResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/dir-skills?path=${encodeURIComponent(path)}`,
    { server: machineId },
  ).then((r) => ({ ...r, skills: iconsOn(r.skills, machineId) }));

/**
 * Creates a Session on the machine that owns its workspace.
 *
 * The Session is created THERE because that is where its workspace is: that server runs the
 * agent, holds the messages, writes the trace. The id it hands back is recorded against that
 * machine, so every later call about the Session routes itself without any call site knowing
 * (see lib/session-machines.ts).
 *
 * `machineId` is the workspace's, not a preference — a path names a different directory on
 * every machine, so creating a Session for `/srv/app` on the wrong one is not a degraded
 * result, it is a different request.
 */
export const createSession = async (
  projectId: string,
  agentId: string,
  body: SessionCreateRequest,
  machineId: string | null,
) => {
  const created = await apiFetch<SessionCreateResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/sessions`,
    { method: "POST", body, server: machineId },
  );
  rememberSessionMachine(created.session.sessionId, machineId);
  return created;
};

export const forkSession = (sessionId: string, body: SessionForkRequest) =>
  apiFetch<SessionForkResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/fork`, {
    method: "POST",
    body,
  });

/**
 * One Session's row. `machineId` names the server to ask when the caller knows and the id map
 * does not yet — a Session the list has never fetched, announced by a machine's own event
 * stream. Omitted, the id routes itself (lib/session-machines.ts).
 */
export const getSession = (sessionId: string, machineId?: string | null) =>
  askedBy(
    question(),
    apiFetch<SessionResponse>(
      `/api/sessions/${encodeURIComponent(sessionId)}`,
      machineId === undefined ? {} : { server: machineId },
    ),
  );

export const patchSession = (
  sessionId: string,
  body: SessionPatchRequest,
  machineId?: string | null,
) =>
  askedBy(
    question(Object.keys(body)),
    apiFetch<SessionResponse>(`/api/sessions/${encodeURIComponent(sessionId)}`, {
      method: "PATCH",
      body,
      ...(machineId !== undefined && { server: machineId }),
    }),
  );

/**
 * Deletes a Session and its subagent children. A 204 (read as undefined) left nothing behind; a
 * 200 names the scratchpad and Trace files the server was not allowed to remove — the Session is
 * deleted either way.
 */
export const deleteSession = (sessionId: string) =>
  apiFetch<SessionDeleteResponse | undefined>(`/api/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
  });

// The archive page (Settings › Archived chats) -------------------------------------------

/**
 * The archive page's groups — one Workspace of one Project each — with their counts, newest
 * first: this server's and the machines' (`servers` narrows it to one side).
 */
export const listArchivedSessionGroups = (
  query: ArchivedSessionsQuery = {},
  servers?: ArchivedSessionGroupServers,
) =>
  apiFetch<ArchivedSessionGroupsResponse>("/api/me/archived-sessions/groups", {
    query: { q: query.q, source: query.source, projectId: query.projectId, servers },
  });

/**
 * One group's archived Sessions, newest activity first, continuing below `before` (the last row
 * held). A machine's group names its `machineId`: this server reads the page from that machine.
 */
export const listArchivedSessions = (
  query: ArchivedSessionsQuery & {
    projectId: string;
    workspace: string;
    limit: number;
    before?: ActivityKey;
    machineId?: string;
  },
) =>
  apiFetch<ArchivedSessionsResponse>("/api/me/archived-sessions", {
    query: {
      q: query.q,
      source: query.source,
      projectId: query.projectId,
      workspace: query.workspace,
      limit: query.limit,
      before: query.before ? activityCursorParam(query.before) : undefined,
      machineId: query.machineId,
    },
  });

/**
 * How long a batch over Sessions may take to answer. It goes through them one by one, and a whole
 * group holds any number, so the usual limit would report a failure while the server goes on.
 */
const SESSIONS_BATCH_ANSWER_MS = 30 * 60_000;

/** Unarchives the named Sessions, or every archived one a filter matches: they return to the sidebar for good. */
export const unarchiveSessions = (target: ArchivedSessionsBatch) =>
  apiFetch<ArchivedSessionsBatchResponse>("/api/me/archived-sessions/unarchive", {
    method: "POST",
    body: target,
    answerTimeoutMs: SESSIONS_BATCH_ANSWER_MS,
  });

/** Deletes the named Sessions, or every archived one a filter matches, with their subagent children. */
export const deleteSessions = (target: ArchivedSessionsBatch) =>
  apiFetch<ArchivedSessionsBatchResponse>("/api/me/archived-sessions/delete", {
    method: "POST",
    body: target,
    answerTimeoutMs: SESSIONS_BATCH_ANSWER_MS,
  });

// Messaging bindings ----------------------------------------------------------

/** The channel-agnostic read: every saved channel config + status (the channel-aware editor's load + poll). */
export const getMessagingBinding = (sessionId: string) =>
  apiFetch<MessagingBindingsResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/messaging`);

/** Saves Feishu credentials only — the connection toggle is setMessagingBindingState (an enabled binding restarts on save so config and connection never diverge). */
export const putFeishuBinding = (sessionId: string, body: FeishuBindingPutRequest) =>
  apiFetch<FeishuBindingResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/messaging/feishu`,
    { method: "PUT", body },
  );

/** Saves the Telegram token only — the same save/enable split as the Feishu PUT. */
export const putTelegramBinding = (sessionId: string, body: TelegramBindingPutRequest) =>
  apiFetch<TelegramBindingResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/messaging/telegram`,
    { method: "PUT", body },
  );

/** Saves the QQ App ID / App Secret pair only — the same save/enable split as the Feishu PUT. */
export const putQQBinding = (sessionId: string, body: QQBindingPutRequest) =>
  apiFetch<QQBindingResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/messaging/qq`, {
    method: "PUT",
    body,
  });

/**
 * Saves the WeChat delivery preferences. No credential rides along: this channel's token
 * comes only from a scan, so a PUT before one answers 400 `wechat_token_required`.
 */
export const putWeChatBinding = (sessionId: string, body: WeChatBindingPutRequest) =>
  apiFetch<WeChatBindingResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/messaging/wechat`,
    { method: "PUT", body },
  );

/** The connection toggle, which is also the bind/unbind: enable connects with the STORED credentials (409 `another_channel_enabled` while the other channel is enabled, 409 `account_enabled_elsewhere` while another conversation has this bot enabled), disable releases the account. */
export const setMessagingBindingState = (
  sessionId: string,
  channel: MessagingChannel,
  enabled: boolean,
) =>
  apiFetch<FeishuBindingResponse | TelegramBindingResponse | QQBindingResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/messaging/${channel}/state`,
    { method: "POST", body: { enabled } },
  );

/** Feishu credential probe with the form's draft values; omitted fields fall back to the stored binding. */
export const testFeishuBinding = (sessionId: string, body: FeishuTestRequest) =>
  apiFetch<FeishuTestResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/messaging/feishu/test`,
    { method: "POST", body },
  );

/** Telegram credential probe (`getMe`); success additionally names the bot's @username. */
export const testTelegramBinding = (sessionId: string, body: TelegramTestRequest) =>
  apiFetch<TelegramTestResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/messaging/telegram/test`,
    { method: "POST", body },
  );

/**
 * Starts a QQ scan-to-connect flow. The response carries the URL to render as a QR code and
 * a task handle — never the AES key that decrypts the App Secret, which stays on the server.
 */
export const startQQScan = (sessionId: string) =>
  apiFetch<QQScanStartResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/messaging/qq/scan`,
    {
      method: "POST",
      body: {},
    },
  );

/** One poll of a scan. `completed` means the server already decrypted and SAVED the credentials. */
export const pollQQScan = (sessionId: string, taskId: string) =>
  apiFetch<QQScanPollResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/messaging/qq/scan/poll`,
    { method: "POST", body: { taskId } },
  );

/** Drops a scan the user walked away from, so its key is forgotten rather than left to expire. */
export const cancelQQScan = (sessionId: string, taskId: string) =>
  apiFetch<void>(`/api/sessions/${encodeURIComponent(sessionId)}/messaging/qq/scan/cancel`, {
    method: "POST",
    body: { taskId },
  });

/**
 * Starts a WeChat scan-to-connect flow — the ONLY way to bind this channel. The response
 * carries the URL to render as a QR code and a task handle; the platform's own poll handle,
 * which is what collects the bot token, stays on the server.
 */
export const startWeChatScan = (sessionId: string) =>
  apiFetch<WeChatScanStartResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/messaging/wechat/scan`,
    { method: "POST", body: {} },
  );

/** One poll of a scan. `completed` means the server has already SAVED the credential. */
export const pollWeChatScan = (sessionId: string, taskId: string) =>
  apiFetch<WeChatScanPollResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/messaging/wechat/scan/poll`,
    { method: "POST", body: { taskId } },
  );

/**
 * Submits the pairing code WeChat showed on the phone. It rides the NEXT poll rather than a
 * request of its own, so this only records it — a wrong code surfaces as the poll asking again.
 */
export const verifyWeChatScan = (sessionId: string, taskId: string, verifyCode: string) =>
  apiFetch<void>(`/api/sessions/${encodeURIComponent(sessionId)}/messaging/wechat/scan/verify`, {
    method: "POST",
    body: { taskId, verifyCode },
  });

/** Drops a scan the user walked away from, so its handle is forgotten rather than left to expire. */
export const cancelWeChatScan = (sessionId: string, taskId: string) =>
  apiFetch<void>(`/api/sessions/${encodeURIComponent(sessionId)}/messaging/wechat/scan/cancel`, {
    method: "POST",
    body: { taskId },
  });

/** WeChat credential probe of the STORED binding; there is no draft to send and no account label back. */
export const testWeChatBinding = (sessionId: string) =>
  apiFetch<WeChatTestResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/messaging/wechat/test`,
    { method: "POST", body: {} },
  );

/** QQ credential probe (the access-token exchange); the platform names no account, so success carries no label. */
export const testQQBinding = (sessionId: string, body: QQTestRequest) =>
  apiFetch<QQTestResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/messaging/qq/test`, {
    method: "POST",
    body,
  });

/** Short fixed text to the binding's last known chat (409 `feishu_no_chat` / `telegram_no_chat` / `qq_no_chat` / `wechat_no_chat` before one exists; on QQ the send can still fail with 502 when no recent QQ message can be replied to, and on WeChat it answers 409 `wechat_needs_recent_message` when the platform will not take a bot message until the user messages the bot again). */
export const sendMessagingTestMessage = (sessionId: string, channel: MessagingChannel) =>
  apiFetch<MessagingTestMessageResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/messaging/${channel}/test-message`,
    { method: "POST", body: {} },
  );

/**
 * Which servers this one can see have a bot's connection enabled — this server and the
 * Project's machines, each asked by this server — and which machines could not be asked. Asked
 * before turning a bot on, so it is never connected in two places; it names servers, never a
 * conversation. Always this server's own answer: the path names no Session to route by.
 */
export const getMessagingAccountHolders = (
  projectId: string,
  channel: MessagingChannel,
  accountId: string,
) =>
  apiFetch<MessagingAccountHoldersResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/messaging/account-holders`,
    { query: { channel, accountId }, server: null },
  );

/** Windowed history request: the newest N units (tail), or the N units before a cursor. */
export type MessagesPageQuery =
  { kind: "tail"; limit: number } | { kind: "before"; cursor: string; limit: number };

/**
 * History rebuild. Carries the server's clock at read time (see ApiFetchMeta.serverNowMs)
 * alongside the messages: a Task still running has no Trace entry for the event currently in
 * flight, so its elapsed can only be measured by differencing this against the Task's first
 * message timestamp — both server-side values, so no client clock offset enters the result
 * (see pushMessages).
 *
 * With `page`, requests a WINDOW instead of the full transcript (tail-first loading /
 * scroll-up backfill — see stream-controller): the response then carries
 * `MessagesResponse.page`. Omitted = the legacy full read (the resync fallback path).
 */
export const getMessages = (
  sessionId: string,
  page?: MessagesPageQuery,
  machineId?: string | null,
) => {
  const qs =
    page === undefined
      ? ""
      : page.kind === "tail"
        ? `?tailLimit=${page.limit}`
        : `?before=${encodeURIComponent(page.cursor)}&limit=${page.limit}`;
  return apiFetchWithMeta<MessagesResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/messages${qs}`,
    machineId === undefined ? {} : { server: machineId },
  ).then(({ data, serverNowMs }) => ({ ...data, serverNowMs }));
};

// Task execution, approval, abort, compaction ------------------------------------------------------

export const postTask = (sessionId: string, body: TaskCreateRequest) =>
  apiFetch<TaskCreateResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/tasks`, {
    method: "POST",
    body,
  });

/** Whether a message whose answer never came was taken, by the key it was sent under (TaskCreateRequest.messageKey). */
export const getSentMessage = (sessionId: string, messageKey: string, machineId?: string | null) =>
  apiFetch<SentMessageResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/sent/${encodeURIComponent(messageKey)}`,
    machineId === undefined ? {} : { server: machineId },
  );

export const getGoal = (sessionId: string) =>
  apiFetch<GoalResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/goal`);

/** `machineId` names the Session's machine where the id map may not know it (an API try run); omitted, the path routes itself. */
export const postApproval = (
  sessionId: string,
  toolCallId: string,
  body: ApprovalDecisionRequest,
  machineId?: string | null,
) =>
  apiFetch<void>(
    `/api/sessions/${encodeURIComponent(sessionId)}/approvals/${encodeURIComponent(toolCallId)}`,
    { method: "POST", body, ...(machineId !== undefined ? { server: machineId } : {}) },
  );

/**
 * Hands one EXECUTING tool call back as a background task, so the turn closes and the
 * conversation carries on (404 tool_call_not_found when the call already finished — a benign
 * race the caller just ignores; 409 tool_not_detachable when the tool has no background form).
 */
export const postToolCallBackground = (sessionId: string, toolCallId: string) =>
  apiFetch<void>(
    `/api/sessions/${encodeURIComponent(sessionId)}/tool-calls/${encodeURIComponent(toolCallId)}/background`,
    { method: "POST", body: {} },
  );

/** `machineId` as on {@link postApproval}. */
export const postAbort = (sessionId: string, machineId?: string | null) =>
  apiFetch<void>(`/api/sessions/${encodeURIComponent(sessionId)}/abort`, {
    method: "POST",
    body: {},
    ...(machineId !== undefined ? { server: machineId } : {}),
  });

/** "Retry now" on the reconnect countdown: skips the remaining backoff wait server-side (skipped:false is the benign "no wait in progress" case — e.g. the timer elapsed in a race — never an error). */
export const postRetryNow = (sessionId: string) =>
  apiFetch<RetryNowResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/retry-now`, {
    method: "POST",
    body: {},
  });

/** "Retry" after a run ended on a failure or a stop: runs the Session once with no new input, so the unfinished turn's held input is sent on its own (409 nothing_to_retry when nothing is held, 409 while a Task runs). Same response shape as tasks. */
export const postRetry = (sessionId: string) =>
  apiFetch<TaskCreateResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/retry`, {
    method: "POST",
    body: {},
  });

/** Background processes the conversation started (details popover list); an evicted/never-loaded runtime reports an empty list. */
export const getSessionProcesses = (sessionId: string) =>
  apiFetch<SessionProcessesResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/processes`);

/** Stops one background process (404 process_not_found when it already exited or the runtime is gone — callers just refresh). */
export const killSessionProcess = (sessionId: string, processId: string) =>
  apiFetch<void>(
    `/api/sessions/${encodeURIComponent(sessionId)}/processes/${encodeURIComponent(processId)}/kill`,
    { method: "POST", body: {} },
  );

/** Removes one EXITED background process entry from the list (409 process_running while it still runs — stopping is the kill route's job; 404 when it is already gone — callers just refresh). */
export const removeSessionProcess = (sessionId: string, processId: string) =>
  apiFetch<void>(
    `/api/sessions/${encodeURIComponent(sessionId)}/processes/${encodeURIComponent(processId)}`,
    { method: "DELETE" },
  );

/** Mid-run steering: queues a message for the running Task (delivered between turns as a standalone `[user_steering]` user message); 409 not_running when no Task is in progress. */
export const postSteer = (sessionId: string, body: SteerRequest) =>
  apiFetch<void>(`/api/sessions/${encodeURIComponent(sessionId)}/steer`, {
    method: "POST",
    body,
  });

export interface ChildSessionEntry {
  sessionId: string;
  agentId: string | null;
  spawnedAt: string;
  turnKey: string;
  title: string | null;
  /** The exact `subagent_id` the parent's model was handed for this child; absent when it was never handed one (or from a server that predates it). */
  subagentId?: string;
  /** The child's last Task is open in its own Trace (amsp taskRunState); absent from a server that predates it, read as not running. */
  running?: boolean;
  /** When the child's last Task began. */
  taskBeganAt?: string;
  /** When the child's last Task closed; absent while it is open. */
  lastTaskEnd?: string;
}

export const getChildSessions = (sessionId: string, before?: string, machineId?: string | null) =>
  apiFetch<{ items: ChildSessionEntry[]; nextCursor: string | null }>(
    `/api/sessions/${encodeURIComponent(sessionId)}/subagents`,
    { query: { before, limit: 32 }, ...(machineId !== undefined && { server: machineId }) },
  );

/** Panel message to one subagent child (#272) — a user input on the child, whatever its state: steered mid-run, started on an idle child, resumed when the released session was revived (the child runs at its own Session's thinking level; pin it with patchSession). 404 subagent_gone when nothing can be revived, 409 subagent_busy when the child cannot take it right now. */
export const messageSubagent = (
  sessionId: string,
  childSessionId: string,
  body: { text: string; noLooserThan?: ShownPermission; messageKey?: string },
) =>
  apiFetch<SubagentMessageResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/subagents/${encodeURIComponent(childSessionId)}/message`,
    { method: "POST", body },
  );

/** Panel stop for one subagent child (#272): aborts only its CURRENT run — the session survives for follow-ups (202 aborted; 204 when already idle/unknown). */
export const abortSubagent = (sessionId: string, childSessionId: string) =>
  apiFetch<void>(
    `/api/sessions/${encodeURIComponent(sessionId)}/subagents/${encodeURIComponent(childSessionId)}/abort`,
    { method: "POST", body: {} },
  );

/** Recall an undelivered steering message back to the composer (#287): returns its original content; 409 not_pending once it was delivered to the model. */
export const recallSteer = (sessionId: string, steerId: string) =>
  apiFetch<RecalledMessageResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/steer/${encodeURIComponent(steerId)}`,
    { method: "DELETE" },
  );

/** What a message handed back to the composer says (an id from `returnedSteering`), left where it is for `page` to take; 409 not_pending when it is gone or another person's, being_taken while another page is at it. */
export const readReturned = (sessionId: string, steerId: string, page: string) =>
  apiFetch<RecalledMessageResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/steer/${encodeURIComponent(steerId)}?page=${encodeURIComponent(page)}`,
  );

/** The composer has that message: the server lets it go (204). */
export const dropReturned = (sessionId: string, steerId: string) =>
  apiFetch<void>(
    `/api/sessions/${encodeURIComponent(sessionId)}/steer/${encodeURIComponent(steerId)}?read=1`,
    { method: "DELETE" },
  );

/** Recall a queued follow-up task back to the composer (#287): returns its original content (+ queued thinking level); 409 follow_up_started once it already auto-started. */
export const recallFollowUp = (sessionId: string, followUpId: string) =>
  apiFetch<RecalledMessageResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/follow-ups/${encodeURIComponent(followUpId)}`,
    { method: "DELETE" },
  );

/** Send one waiting message now — the follow-up `followUpId` names or the steering `steerId` names: the run stops and it goes out first (202; 409 follow_up_started / not_pending once it is no longer waiting). */
export const postInterrupt = (sessionId: string, body: InterruptRequest) =>
  apiFetch<void>(`/api/sessions/${encodeURIComponent(sessionId)}/interrupt`, {
    method: "POST",
    body,
  });

export const postCompact = (sessionId: string) =>
  // Same shape as tasks: the response carries the actual current session_id (a new id after self-healing; the frontend updates its route accordingly).
  apiFetch<TaskCreateResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/compact`, {
    method: "POST",
    body: {},
  });

/**
 * Switch this Session to another model in place. Two success shapes: **202** with a
 * {@link TaskCreateResponse} — the switch compacts on the current model first and streams like
 * `/compact`; the new context's `session_meta` follows a completed compaction, and it is what
 * says the Session switched — or **200** with a {@link SessionResponse} when the Session never
 * ran and switched inside the request. Only the latter carries `session`.
 */
export const switchSessionModel = (sessionId: string, body: SessionSwitchModelRequest) =>
  apiFetch<TaskCreateResponse | SessionResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/switch-model`,
    { method: "POST", body },
  );

/**
 * Composition of the Session's current model context (the chat page's context-ring detail panel).
 * A snapshot read from the newest Trace shard on each call, not a live counter: the figures are
 * estimates whose value is the *shares* they give the measured occupancy.
 */
export const getSessionContext = (sessionId: string) =>
  apiFetch<SessionContextResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/context`);

// Trace browsing & performance analysis -----------------------------------------------------------

export const getSessionTraces = (sessionId: string) =>
  apiFetch<SessionTracesResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/traces`);

export const getTraceEvents = (sessionId: string, index: number, offset: number, limit: number) =>
  apiFetch<TraceEventsResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/traces/${index}`, {
    query: { offset, limit },
  });

export const getTraceAnalysis = (sessionId: string, index: number) =>
  apiFetch<TraceAnalysisResponse>(
    `/api/sessions/${encodeURIComponent(sessionId)}/traces/${index}/analysis`,
  );

// Agent-level Trace details (read-only, independent of sessions-table registration): the Trace
// page's directory tree comes from an Agent-level scan (including subagent child Sessions and
// Sessions created by the CLI); details go through the Agent-level endpoint to avoid 404s for
// unregistered sessions.

export const getAgentTraceEvents = (
  projectId: string,
  agentId: string,
  sessionId: string,
  index: number,
  offset: number,
  limit: number,
) =>
  // These name a Session without SAYING so in a way the routing rule can read: the rule is
  // over the path, and only `/api/sessions/<id>/…` declares its Session. So each of the three
  // Trace calls passes the owner explicitly — sent to this server instead, they asked about a
  // Session that lives on a machine, which truthfully has no such Trace file here, and the
  // panel reported the Trace as gone while it sat on the machine intact.
  apiFetch<TraceEventsResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}` +
      `/traces/${encodeURIComponent(sessionId)}/${index}`,
    { query: { offset, limit }, server: machineForSession(sessionId) },
  );

export const getAgentTraceAnalysis = (
  projectId: string,
  agentId: string,
  sessionId: string,
  index: number,
) =>
  apiFetch<TraceAnalysisResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}` +
      `/traces/${encodeURIComponent(sessionId)}/${index}/analysis`,
    { server: machineForSession(sessionId) },
  );

/** Trace file download URL: the server sets Content-Disposition attachment, usable directly in <a download>. */
export const agentTraceDownloadUrl = (
  projectId: string,
  agentId: string,
  sessionId: string,
  index: number,
): string =>
  // A browser-followed URL, so the proxy prefix has to be IN it — there is no request here
  // for the routing rule to act on.
  apiUrl(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}` +
      `/traces/${encodeURIComponent(sessionId)}/${index}/download`,
    machineForSession(sessionId),
  );

/** Imports a Trace JSONL file (owner only); the response says where the file landed (sessionId / index / date). */
export const importAgentTrace = (projectId: string, agentId: string, body: TraceImportRequest) =>
  apiFetch<TraceImportResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/traces/import`,
    { method: "POST", body },
  );

// Usage statistics ----------------------------------------------------------------------

/**
 * The browser's own offset east of UTC, in minutes. The error table folds a day's repeats into
 * one row, and the day it folds by is the reader's rather than the server's.
 */
const viewerUtcOffsetMinutes = (): string => String(-new Date().getTimezoneOffset());

/**
 * One page of the cost center's error table (newest first). The dashboard response already
 * carries the first page; this is for paging back to earlier ones without refetching the
 * whole aggregate. Takes the dashboard's date/agent filter (and its trailing window, when one
 * is on) only — the model filter never applied to errors.
 */
export const getUsageErrors = (
  projectId: string,
  params: {
    offset: number;
    limit: number;
    from?: string;
    to?: string;
    /** The trailing window narrowing those dates; both or neither. */
    fromTs?: string;
    toTs?: string;
    agentId?: string;
    /** Narrow to one category; the cost-center badge asks for `unexpected` with `limit: 1`. */
    kind?: UsageErrorKind;
  },
) =>
  apiFetch<UsageErrorsPage>(`/api/projects/${encodeURIComponent(projectId)}/usage/errors`, {
    query: {
      offset: String(params.offset),
      limit: String(params.limit),
      from: params.from,
      to: params.to,
      fromTs: params.fromTs,
      toTs: params.toTs,
      agentId: params.agentId,
      kind: params.kind,
      utcOffsetMinutes: viewerUtcOffsetMinutes(),
    },
  });

/**
 * Empties the cost center's error table for the filter the panel is showing — the same dates,
 * trailing window and Agent the reads take, so what goes is what was on screen (for an admin,
 * the unattributed rows an admin's panel shows included). Owner only. Answers how many rows
 * were deleted.
 */
export const clearUsageErrors = (
  projectId: string,
  params: { from?: string; to?: string; fromTs?: string; toTs?: string; agentId?: string },
) =>
  apiFetch<UsageErrorsClearResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/usage/errors`,
    {
      method: "DELETE",
      query: {
        from: params.from,
        to: params.to,
        fromTs: params.fromTs,
        toTs: params.toTs,
        agentId: params.agentId,
      },
    },
  );

/**
 * Lifetime Token total per Model, unfiltered. The models page shows each card what it has
 * spent; it is a separate request from the model list so a stats failure costs the figure and
 * not the page.
 */
export const getUsageModelTotals = (projectId: string) =>
  apiFetch<UsageModelTotals>(`/api/projects/${encodeURIComponent(projectId)}/usage/model-totals`);

/**
 * One Session's lifetime usage row, priced by the server per tier (null before its first
 * request): the chat header's cost and its details popover. `server` is the server that records
 * the Session's usage — omitted or null for this one, a machine's id for a Session on it.
 */
export const getSessionUsage = (
  projectId: string,
  sessionId: string,
  server: string | null = null,
) =>
  apiFetch<UsageSessionResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/usage/sessions/${encodeURIComponent(sessionId)}`,
    { server },
  );

/**
 * Usage rows of the Project, priced by the server per tier. `server` is the server whose records
 * to read: omitted or null for this one, a machine's id for that machine's — a Session on a
 * machine records its usage there, so its row is the machine's to answer.
 */
export const getUsage = (
  projectId: string,
  params: {
    from?: string;
    to?: string;
    /** Trailing-window bounds (ISO timestamps, together or not at all): refine the range down to instants; required for minute granularity. */
    fromTs?: string;
    toTs?: string;
    groupBy: UsageGroupBy;
    /** Time-series precision for the response's `series`; the server defaults to day. */
    granularity?: UsageGranularity;
    agentId?: string;
    /** Model filter is always a whole pair — both fields or neither; a model is never referenced by id alone. */
    provider?: string;
    modelId?: string;
  },
  server: string | null = null,
) =>
  apiFetch<UsageResponse>(`/api/projects/${encodeURIComponent(projectId)}/usage`, {
    server,
    query: {
      from: params.from,
      to: params.to,
      fromTs: params.fromTs,
      toTs: params.toTs,
      groupBy: params.groupBy,
      granularity: params.granularity,
      agentId: params.agentId,
      provider: params.provider,
      modelId: params.modelId,
      utcOffsetMinutes: viewerUtcOffsetMinutes(),
    },
  });

// Agent deletion & Workspace files --------------------------------------------------

/**
 * Deletes an Agent. The answer carries the background removal of its files to follow; a server
 * from before that removal moved to the background answers 204 once everything is gone, which
 * reads as undefined here.
 */
export const deleteAgent = (projectId: string, agentId: string, machineId: string | null) =>
  apiFetch<AgentDeleteResponse | undefined>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}`,
    { method: "DELETE", server: machineId },
  );

/** Where a delete's background removal stands (404 `agent_deletion_not_found` once it is unknown). */
export const getAgentDeletion = (projectId: string, deletionId: string, machineId: string | null) =>
  apiFetch<AgentDeletionResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agent-deletions/${encodeURIComponent(deletionId)}`,
    { server: machineId },
  );

export const listWorkspaceFiles = (
  sessionId: string,
  path: string,
  machineId: string | null = machineForSession(sessionId),
) =>
  apiFetch<WorkspaceFilesResponse>(`/api/sessions/${sessionId}/files`, {
    server: machineId,
    query: { path },
  });

/** File content URL (inline preview / download=1 triggers download; usable directly in <a>/<img>/fetch). */
/**
 * File content URL (inline preview / download=1 triggers download; usable directly in
 * <a>/<img>/<iframe>/fetch).
 *
 * Routed like every other Session call, by hand: this is a URL, not a call, so it never
 * passes through the fetch wrapper that applies the rule (lib/session-machines.ts). Left
 * bare, every preview, image, PDF and download of a Session that lives on a machine asked
 * THIS server for a Session it does not have — and the workspace browser reports the
 * resulting failure as "preview not supported for this type", since a file it cannot read
 * is indistinguishable from one it cannot render.
 */
export const workspaceFileUrl = (
  sessionId: string,
  path: string,
  download = false,
  machineId: string | null = machineForSession(sessionId),
): string =>
  apiUrl(
    `/api/sessions/${sessionId}/files/content?path=${encodeURIComponent(path)}${download ? "&download=1" : ""}`,
    machineId,
  );

/**
 * "Open in a new tab" for a Workspace html file: an App-origin link that mints a signed
 * token and 302s to the separate preview origin, where the page gets a real origin with
 * working storage, cookies and third-party embeds.
 *
 * A link (not a fetch + `window.open`) on purpose — opening a tab after an await trips
 * popup blockers, and a script-opened window keeps an `opener` handle back to the App,
 * which is precisely the reference the separate origin exists to deny. Use it with
 * `rel="noopener noreferrer"`.
 *
 * Falls back server-side to the sandboxed same-origin preview when the deployment has no
 * usable preview origin; `previewIsolated` from /api/me says so in advance.
 */
export const workspaceFilePreviewUrl = (
  sessionId: string,
  path: string,
  machineId: string | null = machineForSession(sessionId),
): string =>
  machineId === null
    ? `/api/sessions/${sessionId}/files/preview-redirect?path=${encodeURIComponent(path)}`
    : apiUrl(
        `/api/sessions/${sessionId}/files/content?path=${encodeURIComponent(path)}&preview=1`,
        machineId,
      );

/**
 * Opens the file's directory in the machine's own file manager, selecting the file where the
 * platform allows. Only the desktop shell's own window may ask: the server answers 404 when it
 * was not spawned by a shell and 403 `desktop_shell_only` for a browser session beside one,
 * since it cannot tell that browser from a remote one (see lib/account-menu.ts).
 */
export const revealWorkspaceFile = (
  sessionId: string,
  path: string,
  machineId: string | null = machineForSession(sessionId),
) =>
  apiFetch<void>(`/api/sessions/${sessionId}/files/reveal`, {
    server: machineId,
    method: "POST",
    query: { path },
  });

/**
 * Writes a Workspace file whole. `ifVersion` is the marker a previous read returned in its
 * `ETag`: pass it and the write is refused with 409 `file_changed` unless the file is still
 * the one that was read (the editor's save); leave it out and the write creates or replaces
 * unconditionally (uploads, which read no version).
 *
 * Resolves to the version the write produced — the marker the next save of the same file
 * carries — or null from a server that does not say.
 */
export const uploadWorkspaceFile = (
  sessionId: string,
  path: string,
  dataBase64: string,
  ifVersion?: string,
  machineId: string | null = machineForSession(sessionId),
): Promise<string | null> =>
  apiFetchWithMeta<void>(`/api/sessions/${sessionId}/files/content`, {
    server: machineId,
    method: "PUT",
    body: { dataBase64, ifVersion } satisfies FilesWriteRequest,
    query: { path },
  }).then((res) => res.etag);

/**
 * Creates one empty text file or one folder. Missing parent directories are made; anything
 * already at the path is refused with 409 `target_exists` and nothing is written.
 */
export const createWorkspaceEntry = (
  sessionId: string,
  body: FilesCreateRequest,
  machineId: string | null = machineForSession(sessionId),
) =>
  apiFetch<void>(`/api/sessions/${sessionId}/files/create`, {
    server: machineId,
    method: "POST",
    body,
  });

/**
 * Moves or renames a Workspace file or folder. `ifVersion` (see {@link uploadWorkspaceFile})
 * guards a file SOURCE: pass it and the move is refused with 409 `file_changed` unless the file
 * is still the one that was read. A folder moves whole and takes none. The destination has no
 * such marker — nothing read it — so an occupied destination is 409 `target_exists` rather than
 * an overwrite, and a folder cannot move into itself. `to`'s parent directory is created when it
 * is missing.
 */
export const moveWorkspaceFile = (
  sessionId: string,
  body: FilesMoveRequest,
  machineId: string | null = machineForSession(sessionId),
) =>
  apiFetch<void>(`/api/sessions/${sessionId}/files/move`, {
    server: machineId,
    method: "POST",
    body,
  });

/**
 * Deletes a Workspace file. `ifVersion` is the same marker a write carries: with it, a file
 * the Agent rewrote since the panel read it is refused with 409 `file_changed` instead of
 * being removed. Files only — a directory is a 400.
 */
export const deleteWorkspaceFile = (
  sessionId: string,
  path: string,
  ifVersion?: string,
  machineId: string | null = machineForSession(sessionId),
) =>
  apiFetch<void>(`/api/sessions/${sessionId}/files/content`, {
    server: machineId,
    method: "DELETE",
    query: { path, ifVersion },
  });

/**
 * Searches the whole Workspace by entry name (case-insensitive substring), breadth-first from
 * the root so the shallowest matches come first. `truncated` says a cap stopped the walk: the
 * hits are then the most relevant ones rather than all of them. An empty query is a 400 — the
 * caller decides what an empty search box shows, and it is never "every file".
 */
export const searchWorkspaceFiles = (
  sessionId: string,
  q: string,
  machineId: string | null = machineForSession(sessionId),
) =>
  apiFetch<WorkspaceSearchResponse>(`/api/sessions/${sessionId}/files/search`, {
    server: machineId,
    query: { q },
  });

// Workspace files by directory ----------------------------------------------------------------

/**
 * A directory the Files panel addresses by its absolute path rather than through a Session: the
 * new-chat draft's chosen folder and a sidebar Workspace group, where no Session exists yet.
 * Access is the Project's; the directory must exist. `machineId` is the machine it is on (null:
 * this server) — a path names a directory only together with it.
 */
export interface WorkspaceDir {
  projectId: string;
  workspace: string;
  machineId: string | null;
}

const workspaceDirBase = (dir: WorkspaceDir): string =>
  `/api/projects/${encodeURIComponent(dir.projectId)}/workspace-files`;

export const listWorkspaceDirFiles = (dir: WorkspaceDir, path: string) =>
  apiFetch<WorkspaceFilesResponse>(workspaceDirBase(dir), {
    query: { workspace: dir.workspace, path },
    server: dir.machineId,
  });

/** File content URL, as {@link workspaceFileUrl}; the machine's proxy prefix rides in the URL itself. */
export const workspaceDirFileUrl = (dir: WorkspaceDir, path: string, download = false): string =>
  apiUrl(
    `${workspaceDirBase(dir)}/content?workspace=${encodeURIComponent(dir.workspace)}&path=${encodeURIComponent(path)}${download ? "&download=1" : ""}`,
    dir.machineId,
  );

/**
 * "Open in a new tab" for an HTML file of a directory: the same-origin sandboxed preview, since
 * the separate preview origin's tokens name a Session.
 */
export const workspaceDirPreviewUrl = (dir: WorkspaceDir, path: string): string =>
  apiUrl(
    `${workspaceDirBase(dir)}/content?workspace=${encodeURIComponent(dir.workspace)}&path=${encodeURIComponent(path)}&preview=1`,
    dir.machineId,
  );

/** As {@link uploadWorkspaceFile}: resolves to the version written, or null when the server does not say. */
export const writeWorkspaceDirFile = (
  dir: WorkspaceDir,
  path: string,
  dataBase64: string,
  ifVersion?: string,
): Promise<string | null> =>
  apiFetchWithMeta<void>(`${workspaceDirBase(dir)}/content`, {
    method: "PUT",
    body: { dataBase64, ifVersion } satisfies FilesWriteRequest,
    query: { workspace: dir.workspace, path },
    server: dir.machineId,
  }).then((res) => res.etag);

export const createWorkspaceDirEntry = (dir: WorkspaceDir, body: FilesCreateRequest) =>
  apiFetch<void>(`${workspaceDirBase(dir)}/create`, {
    method: "POST",
    body,
    query: { workspace: dir.workspace },
    server: dir.machineId,
  });

export const moveWorkspaceDirFile = (dir: WorkspaceDir, body: FilesMoveRequest) =>
  apiFetch<void>(`${workspaceDirBase(dir)}/move`, {
    method: "POST",
    body,
    query: { workspace: dir.workspace },
    server: dir.machineId,
  });

export const deleteWorkspaceDirFile = (dir: WorkspaceDir, path: string, ifVersion?: string) =>
  apiFetch<void>(`${workspaceDirBase(dir)}/content`, {
    method: "DELETE",
    query: { workspace: dir.workspace, path, ifVersion },
    server: dir.machineId,
  });

/** `signal` aborts it (over HTTP, as {@link batchSessions} says). */
export const searchWorkspaceDirFiles = (dir: WorkspaceDir, q: string, signal?: AbortSignal) =>
  signal === undefined
    ? apiFetch<WorkspaceSearchResponse>(`${workspaceDirBase(dir)}/search`, {
        query: { workspace: dir.workspace, q },
        server: dir.machineId,
      })
    : abortableJson<WorkspaceSearchResponse>(
        `${workspaceDirBase(dir)}/search?${new URLSearchParams({ workspace: dir.workspace, q })}`,
        { server: dir.machineId, signal },
      );

export const revealWorkspaceDirFile = (dir: WorkspaceDir, path: string) =>
  apiFetch<void>(`${workspaceDirBase(dir)}/reveal`, {
    method: "POST",
    query: { workspace: dir.workspace, path },
    server: dir.machineId,
  });

/** Batch file-existence check (message file cards): both out-of-bounds and missing paths simply don't appear in `existing`; always returns 200. */
export const statSessionFiles = (sessionId: string, paths: string[]) =>
  apiFetch<FilesStatResponse>(`/api/sessions/${sessionId}/files/stat`, {
    method: "POST",
    body: { paths } satisfies FilesStatRequest,
  });

// Scheduled tasks ----------------------------------------------------------------------

export const listSchedules = (projectId: string, agentId: string, machineId: string | null) =>
  apiFetch<SchedulesResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/schedules`,
    { server: machineId },
  );

/** Every agent's scheduled tasks in the Project, each stamped with its agent: what the session list's marks read. */
export const listProjectSchedules = (projectId: string, machineId: string | null) =>
  apiFetch<ProjectSchedulesResponse>(`/api/projects/${encodeURIComponent(projectId)}/schedules`, {
    server: machineId,
  });

export const createSchedule = (
  projectId: string,
  agentId: string,
  body: ScheduleUpsertRequest & { name: string },
  machineId: string | null,
) =>
  apiFetch<ScheduleItem>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/schedules`,
    { method: "POST", body, server: machineId },
  );

export const updateSchedule = (
  projectId: string,
  agentId: string,
  name: string,
  body: ScheduleUpsertRequest,
  machineId: string | null,
) =>
  apiFetch<ScheduleItem>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}` +
      `/schedules/${encodeURIComponent(name)}`,
    { method: "PUT", body, server: machineId },
  );

export const deleteSchedule = (
  projectId: string,
  agentId: string,
  name: string,
  machineId: string | null,
) =>
  apiFetch<void>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}` +
      `/schedules/${encodeURIComponent(name)}`,
    { method: "DELETE", server: machineId },
  );

// Plugin library, and an Agent's installed skills and hook packages ----------------------------

/** Plugin library (available to any logged-in user): groups, each plugin's manifest and the metadata of its skills — never SKILL.md bodies or hook scripts. */
export const getPluginLibrary = (machineId: string | null) =>
  apiFetch<PluginLibraryResponse>("/api/plugins", { server: machineId }).then((r) => ({
    ...r,
    groups: r.groups.map((g) => ({ ...g, plugins: iconsOn(g.plugins, machineId) })),
  }));

/** An Agent's installed lists from `machineId`, their icons re-rooted onto it (api/machine-icons.ts). */
const installedOn = <T extends { skills: SkillMetadataItem[]; hooks: HookItem[] }>(
  r: T,
  machineId: string | null,
): T => ({ ...r, skills: iconsOn(r.skills, machineId), hooks: iconsOn(r.hooks, machineId) });

/**
 * Everything one library plugin ships as text keyed by path (skills' files, hook scripts), for the
 * plugin detail view's file browser; with `machineId`, from THAT machine's library.
 */
export const getPluginFiles = (plugin: string, machineId: string | null = null) =>
  apiFetch<PluginFilesResponse>(`/api/plugins/${encodeURIComponent(plugin)}/files`, {
    server: machineId,
  });

/**
 * A library plugin's README.md, from its package root, for the detail dialog; 404 when the
 * package ships none. With `machineId`, from THAT machine's library.
 */
export const getLibraryPluginReadme = (plugin: string, machineId: string | null = null) =>
  apiFetch<PluginReadmeResponse>(`/api/plugins/${encodeURIComponent(plugin)}/readme`, {
    server: machineId,
  });

/**
 * Installs whole library plugins — each one's skills and hook package; an already-installed
 * plugin is overwritten with the library content (i.e. updated). 201 returns the Agent's
 * refreshed installed lists.
 */
export const getAgentPlugins = (projectId: string, agentId: string, machineId: string | null) =>
  apiFetch<AgentPluginsInstallResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/plugins`,
    { server: machineId },
  ).then((r) => installedOn(r, machineId));

/**
 * With `machineId`, installs from THAT machine's library onto its Agent. A plugin that also ships
 * server modules brings them along on that server (`moduleActions` says how), unless
 * `skipModules` — what a machine's Agent is sent, since the hub keeps that machine's plugin list.
 */
export const installAgentPlugins = (
  projectId: string,
  agentId: string,
  names: string[],
  machineId: string | null,
  { skipModules = false }: { skipModules?: boolean } = {},
) =>
  apiFetch<AgentPluginsInstallResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/plugins`,
    {
      method: "POST",
      body: (skipModules ? { names, skipModules } : { names }) satisfies PluginInstallRequest,
      server: machineId,
    },
  ).then((r) => installedOn(r, machineId));

/**
 * A library plugin's server module, asked for by hand (any member): the server enables it, or
 * asks the administrator to, by the rule an install applies. 404 `unknown_plugin`, 400
 * `no_server_module`.
 */
export const askPluginModule = (projectId: string, plugin: string) =>
  apiFetch<PluginModuleAskResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/plugins/modules`,
    { method: "POST", body: { plugin } satisfies PluginModuleAskRequest },
  );

/**
 * A member's 「安装到 Agent」 of a plugin that is not on the server yet: a request for the
 * administrator, who installs it on the server. 409 `plugin_on_server` when it is there already.
 */
export const askPluginPackage = (projectId: string, pkg: string, agentId: string | null) =>
  apiFetch<PluginModuleAskResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/plugins/modules`,
    {
      method: "POST",
      body: (agentId !== null
        ? { package: pkg, agentId }
        : { package: pkg }) satisfies PluginModuleAskRequest,
    },
  );

/**
 * Uninstalls a whole plugin from the Agent on its server, in one request (Project owner): its
 * workbenches, its MCP server entries, its hook package and its Skills. The workbenches' data
 * folders stay (`keptData`) unless `deleteData`. The answer lists what was removed, and `failed`
 * what could not be (the rest is removed regardless). 404 `plugin_not_installed` when the Agent
 * carries nothing of it; any other 404 is a server older than the route.
 */
export const uninstallAgentPlugin = (
  projectId: string,
  agentId: string,
  name: string,
  machineId: string | null,
  deleteData = false,
) =>
  apiFetch<PluginUninstallResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}` +
      `/plugins/${encodeURIComponent(name)}`,
    { method: "DELETE", server: machineId, query: { deleteData: deleteData ? "1" : undefined } },
  );

/**
 * The data folders the plugin's workbenches keep on the Agent, measured, for the uninstall
 * confirm (Project members). A 404 `not_found` is a server older than the rule that an uninstall
 * keeps them: its uninstall deletes them.
 */
export const getAgentPluginData = (
  projectId: string,
  agentId: string,
  name: string,
  machineId: string | null,
) =>
  apiFetch<PluginDataResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}` +
      `/plugins/${encodeURIComponent(name)}/data`,
    { server: machineId },
  );

/**
 * Plugin index (available to any logged-in user): the merged index of every configured registry;
 * with `machineId`, THAT machine's (its own sources), its icons re-rooted onto it.
 */
/** `retry`: ask the sources that failed again now, not when their rest is over. */
export const getPluginIndex = (machineId: string | null = null, retry = false) =>
  apiFetch<PluginIndexResponse>(`/api/plugins/registry${retry ? "?retry=1" : ""}`, {
    server: machineId,
  }).then((r) => ({
    ...r,
    plugins: iconsOn(r.plugins, machineId),
  }));

/** The market's curation (any logged-in user): the selected plugins, which may lead, and the art. */
export const getPluginMarket = () => apiFetch<PluginMarketResponse>("/api/plugins/market");

/** Languages plugins contributed; the grammars themselves are fetched by the highlighter. */
export const getLanguages = () => apiFetch<LanguageIndexResponse>("/api/languages");

// Theme packs (this server's; never a machine's) ---------------------------------------

/**
 * The theme packs an admin imported on this server, in install order. The built-in packs are
 * not listed: the app ships them. Re-read on `themes_changed`.
 */
export const listThemePacks = () => apiFetch<ThemePacksResponse>("/api/themes", { server: null });

/**
 * Imports a pack's zip as it is (admins only). An id already installed is 409 `theme_exists`
 * (`details.themeId`) unless `replace`; a pack the validator refuses is 400 `theme_invalid`
 * with {@link ThemeInvalidDetails} in `details`.
 */
export const importThemePack = (file: Blob, replace = false) =>
  apiUpload<ThemePackImportResponse>(`/api/themes${replace ? "?replace=1" : ""}`, file, null);

/** Removes an imported pack (admins only); a built-in pack is 400 `theme_builtin`. */
export const deleteThemePack = (id: string) =>
  apiFetch<void>(`/api/themes/${encodeURIComponent(id)}`, { method: "DELETE", server: null });

/** Where any pack, built-in or imported, downloads as a zip: an attachment, for a plain link. */
export const themePackExportUrl = (id: string): string =>
  `/api/themes/${encodeURIComponent(id)}/export`;

/**
 * One file an imported pack serves at version `v` (a {@link ThemePackDto}'s `v`): its
 * `index.css`, which the DTO's `href` already names, or a font or drawing that stylesheet uses.
 */
export const themePackFileUrl = (id: string, file: string, v: string): string =>
  `/api/themes/${encodeURIComponent(id)}/files/${file
    .split("/")
    .map(encodeURIComponent)
    .join("/")}?v=${encodeURIComponent(v)}`;

/** The font files this account keeps, the oldest first. The server's own, never a machine's. */
export const listUserFonts = () => apiFetch<UserFontsResponse>("/api/me/fonts", { server: null });

/**
 * Keeps a font file in the account. 400: not a font; 403 `font_restricted`: its maker does not
 * allow the file to be passed on; 413: too large, or no room left. The same file again is the
 * font already kept.
 */
export const uploadUserFont = (file: Blob, name: string) =>
  apiUpload<UserFontResponse>(`/api/me/fonts?name=${encodeURIComponent(name)}`, file, null);

export const deleteUserFont = (id: string) =>
  apiFetch<void>(`/api/me/fonts/${encodeURIComponent(id)}`, { method: "DELETE", server: null });

/** An index entry's README.md, read from the package on this server (or on `machineId`); `readme` is null when the package is not there or has none. */
export const getPluginReadme = (name: string, machineId: string | null = null) =>
  apiFetch<PluginReadmeResponse>(`/api/plugins/registry/readme?name=${encodeURIComponent(name)}`, {
    server: machineId,
  });

export const getAgentSkills = (projectId: string, agentId: string, machineId: string | null) =>
  apiFetch<AgentSkillsResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/skills`,
    { server: machineId },
  ).then((r) => ({ ...r, skills: iconsOn(r.skills, machineId) }));

export const getAgentHooks = (projectId: string, agentId: string, machineId: string | null) =>
  apiFetch<AgentHooksResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/hooks`,
    { server: machineId },
  ).then((r) => ({ ...r, hooks: iconsOn(r.hooks, machineId) }));

/** The Agent's MCP servers in config order: target, the plugin that installed each, the vault keys still missing and whether a sign-in is needed (never a value). */
export const getAgentMcpServers = (projectId: string, agentId: string, machineId: string | null) =>
  apiFetch<AgentMcpServersResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/mcp-servers`,
    { server: machineId },
  );

/** Removes one MCP server entry from the Agent, whoever added it; 204, 404 unknown_mcp_server when it is not there. */
export const uninstallAgentMcpServer = (
  projectId: string,
  agentId: string,
  name: string,
  machineId: string | null,
) =>
  apiFetch<void>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}` +
      `/mcp-servers/${encodeURIComponent(name)}`,
    { method: "DELETE", server: machineId },
  );

/** Uninstalls one hook package (deletes agent_state/hooks/<name>/ whole); 204, 404 not_found when it is not installed. */
export const uninstallAgentHook = (
  projectId: string,
  agentId: string,
  name: string,
  machineId: string | null,
) =>
  apiFetch<void>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}` +
      `/hooks/${encodeURIComponent(name)}`,
    { method: "DELETE", server: machineId },
  );

/** Installs one hook package from an uploaded zip (base64); 409 hook_exists unless overwrite; 201 returns the latest installed list. */
export const installAgentHookArchive = (
  projectId: string,
  agentId: string,
  body: HookArchiveInstallRequest,
  machineId: string | null,
) =>
  apiFetch<AgentHooksResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}` +
      `/hooks/archive`,
    { method: "POST", body, server: machineId },
  ).then((r) => ({ ...r, hooks: iconsOn(r.hooks, machineId) }));

/** Zip download URL for one installed hook package (server sets Content-Disposition attachment); the export round-trips through installAgentHookArchive. */
export const agentHookArchiveUrl = (
  projectId: string,
  agentId: string,
  name: string,
  machineId: string | null,
): string =>
  apiUrl(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}` +
      `/hooks/${encodeURIComponent(name)}/archive`,
    machineId,
  );

/** Installs one skill from an uploaded zip (base64); 409 skill_exists unless overwrite; 201 returns the latest installed list. */
export const installAgentSkillArchive = (
  projectId: string,
  agentId: string,
  body: SkillArchiveInstallRequest,
  machineId: string | null,
) =>
  apiFetch<AgentSkillsResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}` +
      `/skills/archive`,
    { method: "POST", body, server: machineId },
  ).then((r) => ({ ...r, skills: iconsOn(r.skills, machineId) }));

/** Zip download URL for one installed skill (server sets Content-Disposition attachment); the export round-trips through installAgentSkillArchive. */
export const agentSkillArchiveUrl = (
  projectId: string,
  agentId: string,
  name: string,
  machineId: string | null,
): string =>
  apiUrl(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}` +
      `/skills/${encodeURIComponent(name)}/archive`,
    machineId,
  );

export const removeAgentSkill = (
  projectId: string,
  agentId: string,
  name: string,
  machineId: string | null,
) =>
  apiFetch<void>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}` +
      `/skills/${encodeURIComponent(name)}`,
    { method: "DELETE", server: machineId },
  );

// An Agent's own avatar (agent_state/avatar.<ext>) ---------------------------------------------

const agentAvatarPath = (projectId: string, agentId: string) =>
  `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/avatar`;

/**
 * Where an Agent's own picture is served from — through its machine for a machine's Agent. `rev`
 * (the list's `avatarRev`) makes the URL the image's own, so it is cached for good.
 */
export const agentAvatarUrl = (
  projectId: string,
  agentId: string,
  rev: string,
  machineId: string | null,
): string =>
  `${apiUrl(agentAvatarPath(projectId, agentId), machineId)}?rev=${encodeURIComponent(rev)}`;

/** Sets the Agent's own picture from a data URL (png, jpeg or webp); `null` removes it. */
export const putAgentAvatar = (
  projectId: string,
  agentId: string,
  avatar: string | null,
  machineId: string | null,
) =>
  apiFetch<AgentAvatarResponse>(agentAvatarPath(projectId, agentId), {
    method: "PUT",
    body: { avatar } satisfies AgentAvatarRequest,
    server: machineId,
  });

// Agent zip export / import ----------------------------------------------------------------

/** The zip export with its parts query; a browser-followed URL, so the proxy prefix is in it (downloadArchive fetches it). */
export const agentArchiveUrl = (
  projectId: string,
  agentId: string,
  parts: Record<string, string>,
  machineId: string | null,
): string =>
  apiUrl(
    `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}` +
      `/archive?${new URLSearchParams(parts).toString()}`,
    machineId,
  );

/**
 * Uploads an Agent zip (or an older `.tar.gz`) as it is: a new Agent `agentId`, or with
 * `overwrite` (owners only) the State of the existing one. A taken id without it is 409
 * `agent_exists`, the id in `details.agentId`.
 */
export const importAgentArchive = (
  projectId: string,
  file: Blob,
  target: { agentId: string; overwrite: boolean },
  machineId: string | null,
) =>
  apiUpload<AgentArchiveImportResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/agents/import?agentId=` +
      `${encodeURIComponent(target.agentId)}${target.overwrite ? "&overwrite=1" : ""}`,
    file,
    machineId,
  );

// Machines (admin only) ----------------------------------------------------------------

/**
 * The server's ssh hosts, the version it would install, and every machine's job. Read again
 * whenever the server says the list changed (`machines_changed` on the user event stream, see
 * state/machines.tsx): the one account of every machine the page and the composer share.
 */
export const getMachines = (projectId: string) =>
  apiFetch<MachinesResponse>(`/api/projects/${encodeURIComponent(projectId)}/machines`);

/**
 * Re-probes the installed machines' servers (one ssh round trip each, server-side) and
 * answers the refreshed list. A POST because it spends those round trips — a GET that
 * spawns processes is one a prefetch or a proxy may fire on its own.
 */
export const probeMachines = (projectId: string) =>
  apiFetch<MachinesResponse>(`/api/projects/${encodeURIComponent(projectId)}/machines/probe`, {
    method: "POST",
    body: {},
  });

/**
 * Starts an install on a machine and gives it to this Project; answers the list with the
 * running job. `replaceProgram` answers a job that came back asking for it — installing the
 * program over there even though its version already matches, and restarting it.
 */
/**
 * Brings machines into use — install or update if needed, start, connect, sync — as one
 * queued batch (202). `refused` names the ones that could be turned down without any ssh.
 * `replaceProgram` answers a job that came back asking for it.
 */
export const useMachines = (projectId: string, machineIds: string[], replaceProgram = false) =>
  apiFetch<MachinesUseResponse>(`/api/projects/${encodeURIComponent(projectId)}/machines/use`, {
    method: "POST",
    body: replaceProgram
      ? { machines: machineIds, replaceProgram: true }
      : { machines: machineIds },
  });

/**
 * Puts machines in this Project's list without installing anything there; each gets a card whose
 * one thing to do is enabling it. `refused` names the ones turned down (not in the ssh config, or
 * this server's own machine).
 */
export const addMachines = (projectId: string, machineIds: string[]) =>
  apiFetch<MachinesUseResponse>(`/api/projects/${encodeURIComponent(projectId)}/machines/add`, {
    method: "POST",
    body: { machines: machineIds },
  });

/** Every host in this server's ssh config with what its own block says: the add dialog's rows. */
export const getSshHosts = (projectId: string) =>
  apiFetch<SshHostsResponse>(`/api/projects/${encodeURIComponent(projectId)}/machines/ssh-hosts`);

/** Appends a host block to this server's ~/.ssh/config; answers the machines list, which now names it (201). */
export const addSshHost = (projectId: string, host: SshHostRequest) =>
  apiFetch<MachinesResponse>(`/api/projects/${encodeURIComponent(projectId)}/machines/ssh-hosts`, {
    method: "POST",
    body: host,
  });

/** A host's ssh block read back, and whether this app wrote it (only then may it be rewritten). */
export const getSshHost = (projectId: string, alias: string) =>
  apiFetch<SshHostResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/machines/ssh-hosts/${encodeURIComponent(alias)}`,
  );

/** Rewrites a block this app wrote; answers the machines list. */
export const updateSshHost = (
  projectId: string,
  alias: string,
  host: Omit<SshHostRequest, "alias">,
) =>
  apiFetch<MachinesResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/machines/ssh-hosts/${encodeURIComponent(alias)}`,
    { method: "PUT", body: host },
  );

/**
 * Deletes machines from this Project: connections dropped, Project membership released. The
 * program and its data stay on each machine, and its host stays in the ssh config.
 */
export const stopUsingMachines = (projectId: string, machineIds: string[]) =>
  apiFetch<MachinesResponse>(`/api/projects/${encodeURIComponent(projectId)}/machines/stop-using`, {
    method: "POST",
    body: { machines: machineIds },
  });

export const installOnMachine = (projectId: string, machineId: string, replaceProgram = false) =>
  apiFetch<MachinesResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/machines/${encodeURIComponent(machineId)}/install`,
    { method: "POST", body: replaceProgram ? { replaceProgram: true } : {} },
  );

/**
 * Starts that machine's server and connects to it — the page's Start service — and keeps it
 * connected from then on (202, a job).
 */
export const connectMachine = (projectId: string, machineId: string) =>
  apiFetch<MachinesResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/machines/${encodeURIComponent(machineId)}/connect`,
    { method: "POST", body: {} },
  );

/**
 * Retry while the server brings a machine back: its next attempt now, or a new streak after the
 * automatic attempts stopped (200, the list — not a job).
 */
export const reconnectMachine = (projectId: string, machineId: string) =>
  apiFetch<MachinesResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/machines/${encodeURIComponent(machineId)}/reconnect`,
    { method: "POST", body: {} },
  );

/** Stop retrying: the server stops bringing that machine back until a Retry (200, the list). */
export const stopReconnectingMachine = (projectId: string, machineId: string) =>
  apiFetch<MachinesResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/machines/${encodeURIComponent(machineId)}/stop-reconnecting`,
    { method: "POST", body: {} },
  );

/** Restarts that machine's server so what runs there matches what is on its disk (202, a job). */
export const restartMachine = (projectId: string, machineId: string) =>
  apiFetch<MachinesResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/machines/${encodeURIComponent(machineId)}/restart`,
    { method: "POST", body: {} },
  );

/**
 * Stops that machine's server and stops keeping it connected; the install stays. It stays
 * stopped until it is started again (`connectMachine`). 202, a job.
 */
export const stopMachine = (projectId: string, machineId: string) =>
  apiFetch<MachinesResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/machines/${encodeURIComponent(machineId)}/stop`,
    { method: "POST", body: {} },
  );

/**
 * Hands that connected machine the config of every Project using it now — models, command policy,
 * new-chat defaults, plugin list (202, a job). Its `configSync` says what the sync came to.
 */
export const syncMachineConfig = (projectId: string, machineId: string) =>
  apiFetch<MachinesResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/machines/${encodeURIComponent(machineId)}/sync`,
    { method: "POST", body: {} },
  );

/**
 * Removes the program from that machine, its server stopped first; `removeData` takes its data
 * directory too. The machine stays in the list as not installed. 202, a job.
 */
export const uninstallMachine = (projectId: string, machineId: string, removeData: boolean) =>
  apiFetch<MachinesResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/machines/${encodeURIComponent(machineId)}/uninstall`,
    { method: "POST", body: { removeData } },
  );

// Version & self-update ----------------------------------------------------------------

/** This server's version report, or, given a machine's id, that machine's (its OS for a report). */
export const getVersion = (machine?: string) =>
  apiFetch<VersionResponse>("/api/version", machine === undefined ? {} : { server: machine });
/** The harness versions this data root has committed, newest first, and the current one. */
export const getVersionHistory = () => apiFetch<VersionHistoryResponse>("/api/version/history");
/** Push a kept version back (admin); the swap follows the 202. */
export const rollbackVersion = (id: string) =>
  apiFetch<VersionRollbackResponse>("/api/version/history/rollback", {
    method: "POST",
    body: { id },
  });
/** A recorded interface table by hash — the module tree a version was built from. */
export const getVersionIfacesTable = (hash: string) =>
  apiFetch<unknown>(`/api/version/history/ifaces/${encodeURIComponent(hash)}`);
/** What changed between two stored interface tables; either hash may be "none". */
export const getVersionHistoryDiff = (from: string, to: string) =>
  apiFetch<VersionHistoryDiffResponse>(
    `/api/version/history/diff?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );

/** `force` (the manual "check for updates" action) bypasses the server's TTL cache. */
export const checkUpdate = (force = false) =>
  apiFetch<UpdateCheckResponse>(`/api/version/update-check${force ? "?force=1" : ""}`);

/** Admin only: the self-update job's status — polled while it runs. */
export const getUpdateJob = () => apiFetch<UpdateJobStatus>("/api/version/update");

/** Admin only: starts the self-update job (`penguin update` on the server host, in the background) and answers with its status. */
export const startUpdateJob = () =>
  apiFetch<UpdateJobStatus>("/api/version/update", { method: "POST", body: {} });

/** Admin only: asks the supervised server process to restart into the installed release. */
export const restartServer = () =>
  apiFetch<RestartResponse>("/api/version/restart", { method: "POST", body: {} });

// Desktop client update (desktop-shell sessions only) ----------------------------------

export const getDesktopUpdate = () => apiFetch<DesktopUpdateStatusResponse>("/api/desktop/update");

/** The host commands this server's process offers the command palette; empty under a plain server. Admin only. */
export const getHostCommands = () => apiFetch<HostCommandsResponse>("/api/command");

/** Runs one host command; the host answers with its own UI (a dialog, the updater). The id is the host's word — this build need not know it. */
export const runHostCommand = (command: string) =>
  apiFetch<void>(`/api/command/${encodeURIComponent(command)}`, { method: "POST", body: {} });

export const desktopUpdateCheck = () =>
  apiFetch<void>("/api/desktop/update/check", { method: "POST", body: {} });

export const desktopUpdateDownload = () =>
  apiFetch<void>("/api/desktop/update/download", { method: "POST", body: {} });

export const desktopUpdateInstall = () =>
  apiFetch<void>("/api/desktop/update/install", { method: "POST", body: {} });

// ---------------------------------------------------------------------------
// Company mode: organizations (one wrapper per route of routes/organizations.ts)
// ---------------------------------------------------------------------------

/** Base path of one Project's organizations, or of one organization when `orgId` is given. */
const orgBase = (projectId: string, orgId?: string) =>
  `/api/projects/${encodeURIComponent(projectId)}/organizations${
    orgId === undefined ? "" : `/${encodeURIComponent(orgId)}`
  }`;

export const listOrganizations = (projectId: string) =>
  apiFetch<OrganizationsResponse>(orgBase(projectId));

export const createOrganization = (projectId: string, body: OrganizationCreateRequest) =>
  apiFetch<OrganizationDetail>(orgBase(projectId), { method: "POST", body });

/**
 * A semantic id for a display name — a Project's, an Agent's, an organization's or a channel's,
 * by `kind` — from the default model of the Project in the path, with an ASCII fallback and a
 * dated placeholder behind it.
 */
export const suggestSemanticId = (projectId: string, body: SemanticIdSuggestRequest) =>
  apiFetch<SemanticIdSuggestResponse>(`/api/projects/${encodeURIComponent(projectId)}/suggest-id`, {
    method: "POST",
    body,
  });

export const getOrganization = (projectId: string, orgId: string) =>
  apiFetch<OrganizationDetail>(orgBase(projectId, orgId));

export const patchOrganization = (
  projectId: string,
  orgId: string,
  body: OrganizationPatchRequest,
) => apiFetch<OrganizationSettings>(orgBase(projectId, orgId), { method: "PATCH", body });

/**
 * Owner only. The organization goes to the Project's trash, restorable by hand. With `agentIds`
 * — the employees' Agents the confirmation listed for deletion — those are deleted for good as
 * well, as far as they still qualify (not built in, employed nowhere else), and the answer
 * reports every employee; without it the Agents and their Sessions are left as they are.
 */
export const deleteOrganization = (
  projectId: string,
  orgId: string,
  opts: { agentIds?: readonly string[] } = {},
) =>
  apiFetch<OrganizationDeleteResponse>(
    `${orgBase(projectId, orgId)}${
      opts.agentIds === undefined
        ? ""
        : `?${new URLSearchParams({ deleteAgents: "1", agentIds: opts.agentIds.join(",") })}`
    }`,
    { method: "DELETE" },
  );

export const getOrgChart = (projectId: string, orgId: string) =>
  apiFetch<OrgChartResponse>(`${orgBase(projectId, orgId)}/chart`);

export const hireOrgEmployee = (projectId: string, orgId: string, body: OrgHireRequest) =>
  apiFetch<OrgEmployeeItem>(`${orgBase(projectId, orgId)}/employees`, { method: "POST", body });

/** Where an employee's avatar is served from; `rev` (its `avatarRev`) makes the URL the image's own, so it is cached for good. */
export const orgEmployeeAvatarUrl = (
  projectId: string,
  orgId: string,
  agentId: string,
  rev: string,
): string =>
  `${orgBase(projectId, orgId)}/employees/${encodeURIComponent(agentId)}/avatar?rev=${encodeURIComponent(rev)}`;

/** Sets the employee's avatar from a data URL (png, jpeg or webp); `null` removes it. */
export const putOrgEmployeeAvatar = (
  projectId: string,
  orgId: string,
  agentId: string,
  avatar: string | null,
) =>
  apiFetch<OrgEmployeeItem>(
    `${orgBase(projectId, orgId)}/employees/${encodeURIComponent(agentId)}/avatar`,
    { method: "PUT", body: { avatar } },
  );

export const patchOrgEmployee = (
  projectId: string,
  orgId: string,
  agentId: string,
  body: OrgEmployeePatchRequest,
) =>
  apiFetch<OrgEmployeeItem>(
    `${orgBase(projectId, orgId)}/employees/${encodeURIComponent(agentId)}`,
    { method: "PATCH", body },
  );

export const leaveOrganization = (projectId: string, orgId: string, agentId: string) =>
  apiFetch<void>(`${orgBase(projectId, orgId)}/employees/${encodeURIComponent(agentId)}`, {
    method: "DELETE",
  });

/** The employee's desk session, opened on demand (GET creates it when there is none). */
export const getOrgDesk = (projectId: string, orgId: string, agentId: string) =>
  apiFetch<OrgDeskResponse>(
    `${orgBase(projectId, orgId)}/employees/${encodeURIComponent(agentId)}/desk`,
  );

/** A fresh desk session for the employee (the old one stays as an ordinary Session). */
export const renewOrgDesk = (projectId: string, orgId: string, agentId: string) =>
  apiFetch<OrgDeskResponse>(
    `${orgBase(projectId, orgId)}/employees/${encodeURIComponent(agentId)}/desk`,
    { method: "POST", body: {} },
  );

export const getOrgHandbook = (projectId: string, orgId: string) =>
  apiFetch<OrgHandbookResponse>(`${orgBase(projectId, orgId)}/handbook`);

export const putOrgHandbook = (projectId: string, orgId: string, content: string) =>
  apiFetch<OrgHandbookResponse>(`${orgBase(projectId, orgId)}/handbook`, {
    method: "PUT",
    body: { content },
  });

/** A handbook file's URL: the path is relative to `handbook/`, so each segment is encoded and the `/` between them kept. */
const handbookFileUrl = (projectId: string, orgId: string, path: string) =>
  `${orgBase(projectId, orgId)}/handbook/files/${path.split("/").map(encodeURIComponent).join("/")}`;

/**
 * A file cited in the organization's messages, by the path as written: the server serves it only
 * from the organization's handbook and workspaces. An `<img>`, a PDF frame and a fetch can use it.
 */
export const orgCitedFileUrl = (
  projectId: string,
  orgId: string,
  path: string,
  download = false,
): string =>
  `${orgBase(projectId, orgId)}/file?path=${encodeURIComponent(path)}${download ? "&download=1" : ""}`;

export const listOrgHandbookFiles = (projectId: string, orgId: string) =>
  apiFetch<OrgHandbookFilesResponse>(`${orgBase(projectId, orgId)}/handbook/files`);

export const getOrgHandbookFile = (projectId: string, orgId: string, path: string) =>
  apiFetch<OrgHandbookFileResponse>(handbookFileUrl(projectId, orgId, path));

export const putOrgHandbookFile = (
  projectId: string,
  orgId: string,
  path: string,
  content: string,
) =>
  apiFetch<OrgHandbookFileResponse>(handbookFileUrl(projectId, orgId, path), {
    method: "PUT",
    body: { content },
  });

export const deleteOrgHandbookFile = (projectId: string, orgId: string, path: string) =>
  apiFetch<void>(handbookFileUrl(projectId, orgId, path), { method: "DELETE" });

export const listOrgCalendar = (projectId: string, orgId: string) =>
  apiFetch<OrgCalendarResponse>(`${orgBase(projectId, orgId)}/calendar`);

export const createOrgCalendarEvent = (
  projectId: string,
  orgId: string,
  body: OrgCalendarUpsertRequest & { agentId: string; name: string },
) =>
  apiFetch<OrgCalendarWriteResponse>(`${orgBase(projectId, orgId)}/calendar`, {
    method: "POST",
    body,
  });

export const updateOrgCalendarEvent = (
  projectId: string,
  orgId: string,
  agentId: string,
  name: string,
  body: OrgCalendarUpsertRequest,
) =>
  apiFetch<OrgCalendarWriteResponse>(
    `${orgBase(projectId, orgId)}/calendar/${encodeURIComponent(agentId)}/${encodeURIComponent(name)}`,
    { method: "PUT", body },
  );

export const deleteOrgCalendarEvent = (
  projectId: string,
  orgId: string,
  agentId: string,
  name: string,
) =>
  apiFetch<void>(
    `${orgBase(projectId, orgId)}/calendar/${encodeURIComponent(agentId)}/${encodeURIComponent(name)}`,
    { method: "DELETE" },
  );

export const listOrgTickets = (projectId: string, orgId: string) =>
  apiFetch<OrgTicketsResponse>(`${orgBase(projectId, orgId)}/tickets`);

export const getOrgTicket = (projectId: string, orgId: string, ticketId: string) =>
  apiFetch<OrgTicketDetail>(`${orgBase(projectId, orgId)}/tickets/${encodeURIComponent(ticketId)}`);

export const createOrgTicket = (projectId: string, orgId: string, body: OrgTicketCreateRequest) =>
  apiFetch<OrgTicketDetail>(`${orgBase(projectId, orgId)}/tickets`, { method: "POST", body });

export const updateOrgTicket = (
  projectId: string,
  orgId: string,
  ticketId: string,
  body: OrgTicketUpdateRequest,
) =>
  apiFetch<OrgTicketDetail>(
    `${orgBase(projectId, orgId)}/tickets/${encodeURIComponent(ticketId)}`,
    { method: "PUT", body },
  );

/** `…/tickets/:ticketId/<action>` POST helper shared by the six ticket actions. */
const ticketAction = <T>(
  projectId: string,
  orgId: string,
  ticketId: string,
  action: string,
  body: unknown,
) =>
  apiFetch<T>(`${orgBase(projectId, orgId)}/tickets/${encodeURIComponent(ticketId)}/${action}`, {
    method: "POST",
    body,
  });

export const moveOrgTicket = (
  projectId: string,
  orgId: string,
  ticketId: string,
  body: OrgTicketMoveRequest,
) => ticketAction<OrgTicketDetail>(projectId, orgId, ticketId, "move", body);

export const undoOrgTicketMove = (
  projectId: string,
  orgId: string,
  ticketId: string,
  body: OrgTicketMoveUndoRequest,
) => ticketAction<OrgTicketMoveUndone>(projectId, orgId, ticketId, "undo-move", body);

export const blockOrgTicket = (
  projectId: string,
  orgId: string,
  ticketId: string,
  body: OrgTicketBlockRequest,
) => ticketAction<OrgTicketDetail>(projectId, orgId, ticketId, "block", body);

export const unblockOrgTicket = (projectId: string, orgId: string, ticketId: string) =>
  ticketAction<OrgTicketDetail>(projectId, orgId, ticketId, "unblock", {});

export const progressOrgTicket = (
  projectId: string,
  orgId: string,
  ticketId: string,
  body: OrgTicketProgressRequest,
) => ticketAction<OrgTicketDetail>(projectId, orgId, ticketId, "progress", body);

export const startOrgTicket = (
  projectId: string,
  orgId: string,
  ticketId: string,
  body: OrgTicketStartRequest = {},
) => ticketAction<OrgTicketStartResponse>(projectId, orgId, ticketId, "start", body);

export const attachOrgTicket = (
  projectId: string,
  orgId: string,
  ticketId: string,
  body: OrgTicketAttachRequest,
) => ticketAction<OrgTicketDetail>(projectId, orgId, ticketId, "attach", body);

const channelBase = (projectId: string, orgId: string, channelId: string) =>
  `${orgBase(projectId, orgId)}/channels/${encodeURIComponent(channelId)}`;

/** The organization's channels: the all-hands one first, then by name. */
export const listOrgChannels = (projectId: string, orgId: string) =>
  apiFetch<OrgChannelsResponse>(`${orgBase(projectId, orgId)}/channels`);

export const createOrgChannel = (projectId: string, orgId: string, body: OrgChannelCreateRequest) =>
  apiFetch<OrgChannelItem>(`${orgBase(projectId, orgId)}/channels`, { method: "POST", body });

export const getOrgChannel = (projectId: string, orgId: string, channelId: string) =>
  apiFetch<OrgChannelDetail>(channelBase(projectId, orgId, channelId));

export const patchOrgChannel = (
  projectId: string,
  orgId: string,
  channelId: string,
  body: OrgChannelPatchRequest,
) => apiFetch<OrgChannelItem>(channelBase(projectId, orgId, channelId), { method: "PATCH", body });

export const addOrgChannelMember = (
  projectId: string,
  orgId: string,
  channelId: string,
  body: OrgChannelMemberRequest,
) =>
  apiFetch<OrgChannelDetail>(`${channelBase(projectId, orgId, channelId)}/members`, {
    method: "POST",
    body,
  });

/** Removes a member; `principal` is the literal `agent:<id>` / `user:<id>`, encoded into the path. */
export const removeOrgChannelMember = (
  projectId: string,
  orgId: string,
  channelId: string,
  principal: string,
) =>
  apiFetch<void>(
    `${channelBase(projectId, orgId, channelId)}/members/${encodeURIComponent(principal)}`,
    { method: "DELETE" },
  );

/** One day of a channel (today in the organization's timezone when `date` is omitted). */
export const getOrgChannelMessages = (
  projectId: string,
  orgId: string,
  channelId: string,
  date?: string,
) =>
  apiFetch<OrgChannelMessagesResponse>(`${channelBase(projectId, orgId, channelId)}/messages`, {
    query: { date },
  });

export const sendOrgChannelMessage = (
  projectId: string,
  orgId: string,
  channelId: string,
  body: OrgChannelMessageSendRequest,
) =>
  apiFetch<OrgChannelMessage>(`${channelBase(projectId, orgId, channelId)}/messages`, {
    method: "POST",
    body,
  });

export const readOrgChannel = (
  projectId: string,
  orgId: string,
  channelId: string,
  body: OrgChannelReadRequest,
) => apiFetch<void>(`${channelBase(projectId, orgId, channelId)}/read`, { method: "POST", body });

/** Budget and spend for one `yyyy-mm` period (the current one when omitted). */
export const getOrgFinance = (projectId: string, orgId: string, period?: string) =>
  apiFetch<OrgFinanceResponse>(`${orgBase(projectId, orgId)}/finance`, {
    query: { period },
  });

export const getOrgSessions = (projectId: string, orgId: string) =>
  apiFetch<OrgSessionsResponse>(`${orgBase(projectId, orgId)}/sessions`);
// Desktop tray icon (desktop-shell sessions only) --------------------------------------

/** What the shell last pushed; `status` is null until that first push, which reads as on. */
export const getDesktopTray = () => apiFetch<DesktopTrayStatusResponse>("/api/desktop/tray");

/**
 * Relays a tray change to the shell, which applies it and pushes the new state back.
 *
 * A patch rather than a snapshot: Settings › Appearance writes the switch, and the locale
 * provider writes the UI language whenever it changes, and neither knows the other's value.
 */
export const setDesktopTray = (patch: DesktopTrayPatch) =>
  apiFetch<void>("/api/desktop/tray", { method: "PUT", body: patch });

/** Has the desktop shell open System Settings at a Privacy & Security pane (macOS). */
export const openPrivacySettings = (pane: DesktopPrivacyPane) =>
  apiFetch<void>("/api/desktop/privacy-settings", {
    method: "POST",
    body: { pane },
    server: null,
  });

/** Has the desktop shell open another window of the app (the command palette's New Window). */
export const openDesktopWindow = () =>
  apiFetch<void>("/api/desktop/window", { method: "POST", body: {}, server: null });

// ---- Workbenches (an Agent's own extension packages, opened as its apps) ----
const workbenchesBase = (projectId: string, agentId: string) =>
  `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/workbenches`;
/**
 * `machineId` on each of these: an Agent's workbenches live where its state directory does, so
 * the workbenches of an Agent that only a machine has are asked of THAT machine's server, and the
 * list's icons are re-rooted onto it (api/machine-icons.ts).
 */
export const getWorkbenches = (projectId: string, agentId: string, machineId: string | null) =>
  apiFetch<WorkbenchesResponse>(workbenchesBase(projectId, agentId), {
    server: machineId,
  }).then((r) => ({ ...r, workbenches: iconsOn(r.workbenches, machineId) }));
/**
 * One workbench in the list's shape, loading that one alone: a page opened on its own (the App
 * Center's window, the full page) waits for its own compile, not for every workbench of the
 * Agent. A server older than `id` ignores it and answers the full list, so callers still pick
 * the workbench out by id.
 */
export const getWorkbench = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  machineId: string | null,
) =>
  apiFetch<WorkbenchesResponse>(
    `${workbenchesBase(projectId, agentId)}?${new URLSearchParams({ id: workbenchId })}`,
    { server: machineId },
  ).then((r) => ({ ...r, workbenches: iconsOn(r.workbenches, machineId) }));
/**
 * The rows of the Agent's sidebar list: a shortcut for each workbench that runs, has a tab and is
 * not hidden from the sidebar, read from the files without compiling anything. A server older
 * than the setting ignores `view` and answers the full list (`workbenches`): everything it lists
 * that runs and has a page is shown there.
 */
export const getSidebarApps = (
  projectId: string,
  agentId: string,
  machineId: string | null,
): Promise<{ apps: AppCenterShortcut[] } | { workbenches: WorkbenchesResponse }> =>
  apiFetch<WorkbenchSidebarResponse | WorkbenchesResponse>(
    `${workbenchesBase(projectId, agentId)}?view=sidebar`,
    { server: machineId },
  ).then((r) =>
    "apps" in r
      ? { apps: iconsOn(r.apps, machineId) }
      : { workbenches: { ...r, workbenches: iconsOn(r.workbenches, machineId) } },
  );
/** The Agent-wide switch (Project owner): off, none of the Agent's workbenches runs. */
export const setWorkbenchesEnabled = (
  projectId: string,
  agentId: string,
  enabled: boolean,
  machineId: string | null,
) =>
  apiFetch<WorkbenchesResponse>(`${workbenchesBase(projectId, agentId)}/enabled`, {
    method: "PUT",
    body: { enabled } satisfies WorkbenchEnabledRequest,
    server: machineId,
  });
/** One workbench's own switch (Project owner): off, it is unloaded and serves nothing. */
export const setWorkbenchEnabled = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  enabled: boolean,
  machineId: string | null,
) =>
  apiFetch<{ workbench: WorkbenchInfo }>(
    `${workbenchesBase(projectId, agentId)}/${encodeURIComponent(workbenchId)}/enabled`,
    { method: "PUT", body: { enabled } satisfies WorkbenchEnabledRequest, server: machineId },
  );
/** Re-import the folder now (the server also does this whenever a file changes). */
export const reloadWorkbench = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  machineId: string | null,
) =>
  apiFetch<{ workbench: WorkbenchInfo }>(
    `${workbenchesBase(projectId, agentId)}/${encodeURIComponent(workbenchId)}/reload`,
    { method: "POST", body: {}, server: machineId },
  );
export const getWorkbenchHistory = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  machineId: string | null,
) =>
  apiFetch<{ versions: WorkbenchVersion[] }>(
    `${workbenchesBase(projectId, agentId)}/${encodeURIComponent(workbenchId)}/history`,
    { server: machineId },
  );
/** Restore a recorded version's files (state.json is kept) and reload. */
export const rollbackWorkbench = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  revision: string,
  machineId: string | null,
) =>
  apiFetch<{ workbench: WorkbenchInfo }>(
    `${workbenchesBase(projectId, agentId)}/${encodeURIComponent(workbenchId)}/rollback`,
    { method: "POST", body: { revision }, server: machineId },
  );
/** Imports one workbench's source from an uploaded zip (base64) and loads it; 409 `workbench_exists` on a taken id unless overwrite; 201 returns the workbench as its load left it. */
export const installWorkbenchArchive = (
  projectId: string,
  agentId: string,
  body: WorkbenchArchiveInstallRequest,
  machineId: string | null,
) =>
  apiFetch<WorkbenchArchiveInstallResponse>(`${workbenchesBase(projectId, agentId)}/archive`, {
    method: "POST",
    body,
    server: machineId,
  });
/** Zip download URL for one workbench's source (server sets Content-Disposition attachment); the export round-trips through installWorkbenchArchive. */
export const workbenchArchiveUrl = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  machineId: string | null,
): string =>
  apiUrl(
    `${workbenchesBase(projectId, agentId)}/${encodeURIComponent(workbenchId)}/archive`,
    machineId,
  );
/** Delete the folder and the versions recorded for it; nothing of the workbench is kept. */
export const removeWorkbench = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  machineId: string | null,
) =>
  apiFetch<void>(`${workbenchesBase(projectId, agentId)}/${encodeURIComponent(workbenchId)}`, {
    method: "DELETE",
    server: machineId,
  });
/**
 * The legacy installation setting (any member): `false` writes its `.hidden-from-sidebar`
 * marker, `true` removes it. Nothing reloads and no version is recorded.
 */
export const setWorkbenchSidebar = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  show: boolean,
  machineId: string | null,
) =>
  apiFetch<WorkbenchSidebarSetResponse>(
    `${workbenchesBase(projectId, agentId)}/${encodeURIComponent(workbenchId)}/sidebar`,
    { method: "PATCH", body: { show } satisfies WorkbenchSidebarRequest, server: machineId },
  );
/** The App Center switch: sets `penguin.appCenter.show` in the workbench's package.json and reloads it. */
export const setWorkbenchAppCenter = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  show: boolean,
  machineId: string | null,
) =>
  apiFetch<WorkbenchAppCenterResponse>(
    `${workbenchesBase(projectId, agentId)}/${encodeURIComponent(workbenchId)}/app-center`,
    { method: "PATCH", body: { show } satisfies WorkbenchAppCenterRequest, server: machineId },
  );
/**
 * The Project's App Center on one server: the shown workbenches of its Agents there, each with
 * its build state, and the viewer's own arrangement (null: the server's order). With `machineId`
 * it is THAT machine's list, read through this server's proxy, its icons re-rooted onto it; the
 * arrangement that counts is always this server's.
 */
export const getAppCenter = (
  projectId: string,
  machineId: string | null = null,
  hidden = false,
  /** The viewer has the apps before them: the server gets ready to open one. */
  opening = false,
) =>
  apiFetch<AppCenterResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/app-center${hidden ? "/hidden" : ""}${opening ? "?opening" : ""}`,
    {
      server: machineId,
    },
  ).then((r) => ({ ...r, shortcuts: iconsOn(r.shortcuts, machineId) }));
/** Stores the viewer's arrangement of the Project's App Center; null restores the server's order. */
export const putAppCenterLayout = (projectId: string, layout: AppCenterLayout | null) =>
  apiFetch<AppCenterLayoutResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/app-center/layout`,
    { method: "PUT", body: { layout } },
  );

// ---- The plugins a Project asks for, and the confinement agent commands run under ----
/**
 * A Project's plugin list. Project-scoped because machines are lent to Projects, so this is
 * what says which machines a plugin has to reach; what the process RUNS is the union over
 * the Projects, since loading is per process (see the server's plugin/loader.ts).
 */
const pluginsPath = (projectId: string) =>
  `/api/projects/${encodeURIComponent(projectId)}/plugins/installed`;
/**
 * `server` reads a machine's own list through this server's tunnel — what it actually runs —
 * and null reads this server's, which holds the Project's tables for the whole fleet.
 */
export const getInstalledPlugins = (projectId: string, server: string | null) =>
  apiFetch<InstalledPluginsResponse>(pluginsPath(projectId), { server });
/** Admin only; applied without a restart where the runtime can re-assemble the App. */
export const putInstalledPlugins = (projectId: string, plugins: readonly string[]) =>
  apiFetch<InstalledPluginsResponse>(pluginsPath(projectId), {
    method: "PUT",
    body: { plugins },
  });
/**
 * Admin only: lists the package in the shared table, or with `machineId` in that machine's
 * own table. The machines that will run it install it — this server npm-installs it into its
 * data root unless the build ships it, and only when it runs it itself — then the App is
 * re-assembled. Slow for a cold registry fetch.
 *
 * `server` is the server that installs: null for this one, or a machine's id to send the request
 * through that machine's tunnel, so the package lands in that machine's own library. A link is
 * installed only by the server it is sent to, which is why the import dialog sends it there
 * rather than naming the machine in `machineId`.
 */
export const installPlugin = (
  projectId: string,
  specifier: string,
  machineId: string | null = null,
  server: string | null = null,
) =>
  apiFetch<InstalledPluginsResponse>(pluginsPath(projectId), {
    method: "POST",
    body: machineId === null ? { specifier } : { specifier, machineId },
    ...(server !== null ? { server } : {}),
  });

/** How a channel install reports its download as it arrives: bytes so far, the total when known. */
export type InstallProgressListener = (received: number, total: number | null) => void;

/**
 * A step of a server install as its stream reports it: the registry asked about a name before it
 * installs, a source being tried, or the App re-assembling.
 */
export type InstallStage =
  | { stage: "checking" }
  | { stage: "installing"; source: "registry" | "link" | "channel" | "offline" }
  | { stage: "loading" };

/**
 * The same install as {@link installPlugin}, read as it arrives: the server answers a
 * `text/event-stream` that opens with `npm`, says the registry check, each source it tries and the
 * App's re-assembly as `stage` events, carries a channel's bytes on their way in as `download` events, says
 * what it does in the server's own words as `log` events (one `{ line }` each), and ends with
 * `result`, the finished list (a `ping` keeps a long install's stream alive). An `error` event
 * carries the status the JSON answer would have had, and is raised as an {@link ApiError} — a
 * stream that ends with no `result` is a lost connection.
 */
export const installPluginStream = async (
  projectId: string,
  specifier: string,
  machineId: string | null,
  onProgress: InstallProgressListener,
  onStage?: (stage: InstallStage) => void,
  onLog?: (line: string) => void,
  cancel?: {
    /** The run's id, minted here, so {@link cancelPluginInstall} can name it. */
    run: string;
    /** The server can (still) cancel it, or no longer can: past its commit point. */
    onRun?: (run: InstallRunState) => void;
    /**
     * Aborting it asks the server to cancel the run — again while the server has not registered
     * it yet — and the stream then ends as the server says: 409 `install_cancelled` once rolled
     * back, or the install's result when it was past its commit point.
     */
    signal?: AbortSignal;
  },
): Promise<InstalledPluginsResponse> => {
  const settled = cancelOnAbort(cancel?.signal, () => cancelPluginInstall(projectId, cancel!.run));
  try {
    return await readInstallStream(
      projectId,
      specifier,
      machineId,
      onProgress,
      onStage,
      onLog,
      cancel,
    );
  } finally {
    settled();
  }
};

/** How often a cancel that found no run yet (the server has not registered it) is asked again. */
const CANCEL_RETRY_MS = 500;

/**
 * Asks `cancel` once `signal` aborts, again on 404 `install_not_found` until the install has
 * settled — what the returned function says, and stops listening.
 */
function cancelOnAbort(signal: AbortSignal | undefined, cancel: () => Promise<unknown>) {
  if (signal === undefined) return () => {};
  let settled = false;
  const ask = async () => {
    while (!settled) {
      try {
        await cancel();
        return;
      } catch (e) {
        if (!(e instanceof ApiError && e.code === "install_not_found")) return;
        await new Promise((resolve) => setTimeout(resolve, CANCEL_RETRY_MS));
      }
    }
  };
  const onAbort = () => void ask();
  if (signal.aborted) onAbort();
  else signal.addEventListener("abort", onAbort, { once: true });
  return () => {
    settled = true;
    signal.removeEventListener("abort", onAbort);
  };
}

const readInstallStream = async (
  projectId: string,
  specifier: string,
  machineId: string | null,
  onProgress: InstallProgressListener,
  onStage: ((stage: InstallStage) => void) | undefined,
  onLog: ((line: string) => void) | undefined,
  cancel: { run: string; onRun?: (run: InstallRunState) => void } | undefined,
): Promise<InstalledPluginsResponse> => {
  const response = await apiFetchStream(pluginsPath(projectId), {
    method: "POST",
    body: {
      specifier,
      ...(machineId === null ? {} : { machineId }),
      ...(cancel !== undefined ? { run: cancel.run } : {}),
    },
    headers: { accept: "text/event-stream" },
  });
  for await (const { event, data } of sseEvents(response)) {
    if (event === "result") return JSON.parse(data) as InstalledPluginsResponse;
    if (event === "run") {
      // A server older than cancelling never says it: the page offers no cancel for its part.
      const said = JSON.parse(data) as Partial<InstallRunState>;
      if (typeof said.id === "string" && typeof said.cancellable === "boolean") {
        cancel?.onRun?.({ id: said.id, cancellable: said.cancellable });
      }
    } else if (event === "download") {
      const progress = JSON.parse(data) as { received: number; total: number | null };
      onProgress(progress.received, progress.total);
    } else if (event === "stage") {
      onStage?.(JSON.parse(data) as InstallStage);
    } else if (event === "log") {
      const said = JSON.parse(data) as { line?: unknown };
      if (typeof said.line === "string") onLog?.(said.line);
    } else if (event === "error") {
      const failure = JSON.parse(data) as { status: number; code: string; message: string };
      throw new ApiError(failure.status, failure.code, failure.message);
    }
    // `npm` marks the hand-off and carries nothing to read; anything unknown is skipped so a
    // newer server can add events this page has not heard of.
  }
  throw new ApiError(0, "network_error", "the stream ended with no result.");
};

/** An install run as its stream says it (05 「中途取消」): whether it can still be cancelled. */
export interface InstallRunState {
  id: string;
  cancellable: boolean;
}

/** A fresh id for an install run, for {@link installPluginStream} and {@link cancelPluginInstall}. */
export const newInstallRun = (): string => randomHex(32);

/**
 * Cancels an install run (admin; 05 「中途取消」): 202 while it can still stop — it is rolled back,
 * and its own answer then fails with 409 `install_cancelled` — 409 `install_committing` past its
 * commit point, 404 `install_not_found` when none is under way. `server` is the server the
 * install was sent to: null for this one.
 */
export const cancelPluginInstall = (projectId: string, run: string, server: string | null = null) =>
  apiFetch<PluginInstallCancelResponse>(
    `${pluginsPath(projectId)}/runs/${encodeURIComponent(run)}`,
    { method: "DELETE", server },
  );

/** Whether an install's failure is its cancellation: rolled back, not failed. */
export const isInstallCancelled = (err: unknown): boolean =>
  err instanceof ApiError && err.code === "install_cancelled";

/**
 * Reads a `text/event-stream` answer one event at a time: a blank line ends an event, whose
 * `event:` names it and whose `data:` lines join with newlines into its payload. Text decodes
 * incrementally, so a chunk split inside a multi-byte character still lands whole.
 */
async function* sseEvents(response: Response): AsyncGenerator<{ event: string; data: string }> {
  const body = response.body;
  if (!body) throw new ApiError(0, "network_error", "the answer carried no stream.");
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        if (buffer.trim() !== "")
          throw new ApiError(0, "network_error", "the stream ended mid-event.");
        return;
      }
      buffer += decoder.decode(value, { stream: true });
      // The next event's end is looked for again after each one is taken: the buffer has moved.
      for (let cut = buffer.indexOf("\n\n"); cut !== -1; cut = buffer.indexOf("\n\n")) {
        const lines = buffer.slice(0, cut).split("\n");
        buffer = buffer.slice(cut + 2);
        const event = lines
          .find((line) => line.startsWith("event:"))
          ?.slice("event:".length)
          .trim();
        if (event === undefined) continue; // a comment or a keep-alive with no event name
        const data = lines
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice("data:".length).trim())
          .join("\n");
        yield { event, data };
      }
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

/**
 * Who would lose a plugin if it were uninstalled from the server (admin): every Agent of every
 * Project there that carries it, and whether the uninstall can run (`shipped`, `shared`).
 * `server` names a machine through this server's tunnel; null is this server.
 */
export const getPluginHolders = (pkg: string, server: string | null) =>
  apiFetch<PluginHoldersResponse>(`/api/admin/plugins/holders?package=${encodeURIComponent(pkg)}`, {
    server,
  });

/**
 * Uninstalls a plugin from the server (admin): from every Agent there first — their copies, local
 * edits included; the workbenches' data stays unless `deleteData` — then from the server itself.
 * 409 `plugin_shipped`, `plugin_shared` or `module_failed`, 404 `plugin_not_installed`.
 */
export const uninstallPluginFromServer = (pkg: string, server: string | null, deleteData = false) =>
  apiFetch<PluginServerUninstallResponse>("/api/admin/plugins", {
    method: "DELETE",
    server,
    query: { package: pkg, deleteData: deleteData ? "1" : undefined },
  });

/**
 * Admin only: drops it from every table of this Project, or with `machineId` from that
 * machine's own table; the package leaves this server's disk once nothing asks it to run here.
 */
export const uninstallPlugin = (
  projectId: string,
  specifier: string,
  machineId: string | null = null,
) =>
  apiFetch<InstalledPluginsResponse>(
    `${pluginsPath(projectId)}?specifier=${encodeURIComponent(specifier)}${
      machineId === null ? "" : `&machineId=${encodeURIComponent(machineId)}`
    }`,
    { method: "DELETE" },
  );

/**
 * Admin only: installs a plugin package from an uploaded zip, or a `.tgz` as npm packs it — 409
 * plugin_exists while another version is installed, unless `overwrite`. A package of server
 * modules is listed for the installing machine and applied; a package of Skills or hooks joins
 * the library. `installed` says which. `server` is the server that installs it: null for this
 * one, or a machine's id to upload through that machine's tunnel into its own library.
 */
export const importPluginArchive = (
  projectId: string,
  body: PluginArchiveImportRequest,
  server: string | null = null,
) =>
  apiFetch<InstalledPluginsResponse>(`${pluginsPath(projectId)}/archive`, {
    method: "POST",
    body,
    ...(server !== null ? { server } : {}),
  });

/** Zip download URL of a library plugin's package (any member; the server names the file, `<name>-v<version>.zip`). */
export const libraryPluginArchiveUrl = (plugin: string): string =>
  `/api/plugins/${encodeURIComponent(plugin)}/archive`;

/** Zip download URL of a listed server module's package on this server (any member). */
export const registryPluginArchiveUrl = (name: string): string =>
  `/api/plugins/registry/archive?name=${encodeURIComponent(name)}`;

/** The existing server contributions route, read by the single frame provider. */
export const getContributions = () => apiFetch<ContributionsResponse>("/api/contributions");
