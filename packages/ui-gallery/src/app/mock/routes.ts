/**
 * Every endpoint the Web App calls (`packages/web/src/api/endpoints.ts`, the wrappers its
 * features keep beside them, and those a plugin web half exports, such as the agent browser's
 * `plugins/browser-automation/src/web/api.ts`), and those a workbench page calls on its handler
 * (the Self-Evolution Workbench's, benchmark-workbench.ts), answered from the demo store. Reads answer the
 * fixtures; writes mutate them where the app shows the result
 * (a renamed Session, a saved model table, a new schedule) and answer `demo_read_only` where
 * the operation would need a machine, a registry or a provider behind it. Each handler's
 * return is annotated with the contract type it stands for, so a DTO change fails here
 * before it fails in the app.
 *
 * Grouped as endpoints.ts groups them, in its order.
 */
// A theme link bypasses the fetch shim. Serve the same CSS through both paths.
import THEME_PACK_CSS from "../../../public/api/themes/paper/files/index.css?raw";
import type {
  AdminUserCreateResponse,
  AdminUsersResponse,
  AgentApiKeyCreateResponse,
  AgentApiKeyInfo,
  AgentApiResponse,
  AgentApiSettings,
  AgentCreateResponse,
  AgentHooksResponse,
  AgentMcpServersResponse,
  AgentSkillsResponse,
  AgentsResponse,
  AppCenterLayoutResponse,
  AppCenterResponse,
  ApprovalMode,
  ArchivedSessionGroup,
  ArchivedSessionGroupsResponse,
  ArchivedSessionsBatchResponse,
  ArchivedSessionsResponse,
  AuthResponse,
  BrowserBackendResponse,
  BrowserExtensionPairingResponse,
  BrowserExtensionsResponse,
  BrowserUserInputResponse,
  BuiltinBrowserHistoryResponse,
  BuiltinBrowserImportSourcesResponse,
  BuiltinBrowserSettings,
  BuiltinBrowserStatus,
  ChatDefaultsDto,
  ContributionsResponse,
  CommandPolicyDto,
  DefaultModelResponse,
  DirectorySkillsResponse,
  EndpointModelListResponse,
  GoalResponse,
  InstallResponse,
  McpServerTestResponse,
  MemberAddResponse,
  MembersResponse,
  MeResponse,
  LanguageIndexResponse,
  MessagesResponse,
  ModelAudioDetectResponse,
  ModelBalanceResponse,
  ModelProtocolDetectResponse,
  ModelsResponse,
  PresetSyncResponse,
  ProviderConnectionDto,
  ProviderConnectionUpdate,
  ModelTestResponse,
  ModelVisionDetectResponse,
  PluginConfigResponse,
  PrefsResponse,
  UserFontsResponse,
  BackgroundImagePutResponse,
  BackgroundImageResponse,
  DraftsPatchResponse,
  DraftsResponse,
  ProjectsResponse,
  ProjectUpdateResponse,
  ProxyProbeResponse,
  ProxyProbeTargetsResponse,
  RestartResponse,
  RetryNowResponse,
  SentMessageResponse,
  ServerSettingsResponse,
  SessionBatchResult,
  SessionCategory,
  SessionCategoryCounts,
  SessionContextResponse,
  SessionCreateResponse,
  SessionForkResponse,
  SessionInfo,
  SessionProcessesResponse,
  SessionResponse,
  SessionsArchiveCount,
  SessionsArchiveResponse,
  SessionsBatchResponse,
  SessionsResponse,
  SessionTracesResponse,
  SubagentMessageResponse,
  TaskCreateResponse,
  TraceAnalysisResponse,
  TraceEventsResponse,
  TraceImportResponse,
  UpdateCheckResponse,
  UpdateJobStatus,
  UpdateProfileResponse,
  UsageErrorItem,
  UsageErrorsClearResponse,
  UsageErrorsPage,
  UsageGranularity,
  UsageGroupBy,
  UsageModelTotals,
  UsageSessionResponse,
  UsageResponse,
  UserInfo,
  VersionHistoryResponse,
  VersionResponse,
  WorkbenchesResponse,
  WorkbenchSidebarResponse,
} from "@prismshadow/penguin-server/api";
import type {
  AgentConfigResponse,
  AgentDeleteResponse,
  AgentDeletionInfo,
  AgentKernelUpdateResponse,
  AgentSchedulesConfigDto,
  AgentSkillsConfigDto,
  AgentVaultConfigDto,
  MemoryFileResponse,
  MemoryFilesResponse,
  MemoryImportResponse,
  MemoryOverviewResponse,
  VaultResponse,
} from "@prismshadow/penguin-library-agent/types";
import type {
  DirListResponse,
  InstalledPluginsResponse,
  MachinesResponse,
  MachinesUseResponse,
  SshHostResponse,
  SshHostsResponse,
} from "@prismshadow/penguin-library-machine/contract";
import type {
  MessagingAccountHoldersResponse,
  MessagingBindingsResponse,
} from "@prismshadow/penguin-library-messaging/vocabulary";
import type {
  OrganizationDetail,
  OrganizationsResponse,
  OrgCalendarResponse,
  OrgChannelDetail,
  OrgChannelMessage,
  OrgChannelMessagesResponse,
  OrgChannelsResponse,
  OrgChartResponse,
  OrgDeskResponse,
  OrgFinanceResponse,
  OrgHandbookFileResponse,
  OrgHandbookFilesResponse,
  OrgHandbookResponse,
  OrgSessionsResponse,
  OrgTicketDetail,
  OrgTicketsResponse,
  SemanticIdSuggestResponse,
} from "@prismshadow/penguin-library-organization/types";
import type {
  AgentMcpServerItem,
  AgentPluginsInstallResponse,
  PluginUninstallResponse,
  PluginDataResponse,
  PluginModuleAskResponse,
  PluginModuleRequestsResponse,
  PluginHoldersResponse,
  PluginConfigActionResponse,
  PluginFilesResponse,
  PluginIndexResponse,
  PluginLibraryResponse,
  PluginMarketResponse,
  PluginReadmeResponse,
} from "@prismshadow/penguin-library-plugin/types";
import type {
  ProjectSchedulesResponse,
  ScheduleItem,
  SchedulesResponse,
} from "@prismshadow/penguin-library-session/schedules";
import type {
  DesktopTrayStatusResponse,
  DesktopUpdateStatusResponse,
  HostCommandsResponse,
  ThemePackDto,
  ThemePacksResponse,
} from "@prismshadow/penguin-library-setting/types";
import type { AppCenterLayout, AppCenterShortcut } from "@prismshadow/penguin-library-workbench";
import type {
  FilesStatResponse,
  WorkspaceFilesResponse,
  WorkspaceSearchResponse,
} from "@prismshadow/penguin-library-workspace/types";
import { isThemeId } from "@prismshadow/penguin-ui";
import { taskRunState } from "@prismshadow/amsp/records";
// The catalog decides which groups publish a balance, as it does on the server.
import { catalogEntryFor, providerInfo } from "../../../../server/dist/model-catalog.js";
import { agentPluginGroups } from "@prismshadow/penguin-library-plugin/web/agent-plugin-groups";
import { declaredServerModules } from "../../../../web/src/lib/module-gate";
// The server's own round label (pure: it reads the marker spellings from amsp).
import { distinctPromptLabels } from "../../../../../library/trace/src/trace-prompt-label";
import { benchmarkWorkbenchRoutes } from "./benchmark-workbench";
import { MESSAGING_CHANNELS } from "@prismshadow/penguin-library-messaging/web/channels/channel-ids";
import { READ_ONLY } from "./errors";
import {
  amspTryStream,
  dayKey,
  effectiveOf,
  type UsageDay,
  type UsageErrorFixture,
} from "./fixtures";
// The AMSP wire types, by path: the gallery reads them as types only and takes no dependency.
import type { ApprovalsResponse } from "../../../../amsp/src/types";
import { IDS } from "./ids";
import { landInstall } from "./install-stream";
import { empty, fail, json, raw, Router } from "./router";
import type { RequestContext } from "./router";
import type { DemoStore } from "./store";
import {
  channelDetail,
  channelMessages,
  DEMO_ORG,
  ticketBoard,
  ticketDetail,
  type DemoCompany,
} from "./company-demo";
import { registerDemoTerminals } from "./terminal";
import { workbenchVersions } from "./workbench-revisions";
import {
  cleanupReview,
  forgetStorageSession,
  refreshStorage,
  runCleanup,
  storageFreeable,
  storageSessions,
  storageUsage,
} from "./storage-demo";
import type {
  ToolBindingUpdate,
  ToolBindingsResponse,
  VoicePolishSettings,
  VoicePolishUpdate,
} from "../../../../web/src/api/tool-types";
import { payloadOf } from "./types";
import { taskTree } from "./tasks-demo";
import type { TaskTreeResponse } from "@penguinharness/task-manager/types";
import { restorePlan, restoredAgent, restoredProject, restoredTraces } from "./backup-demo";
import type {
  StorageCleanupResult,
  StorageCleanupReview,
  StorageFreeable,
  StorageSessionsResponse,
  StorageUsage,
} from "@penguinharness/storage/types";
import type { AmspRecord } from "./types";

type Ctx = RequestContext;

const record = (body: unknown): Record<string, unknown> =>
  typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};

const str = (value: unknown, fallback = ""): string =>
  typeof value === "string" ? value : fallback;

/** Function declarations rather than arrows: only those narrow control flow as `never` calls. */
function readOnly(what: string): never {
  return fail(409, READ_ONLY, `The gallery's demo cannot ${what}; it has no server behind it.`);
}

function notFound(what: string): never {
  return fail(404, "not_found", `${what} not found.`);
}

/** The cost of a Token bucket at the demo's default rates (USD per million). */
function costOf(day: Pick<UsageDay, "cacheRead" | "cacheWrite" | "output" | "provider">): number {
  const rate =
    day.provider === "anthropic"
      ? { cacheRead: 0.2, cacheWrite: 2.5, output: 10 }
      : day.provider === "openai"
        ? { cacheRead: 1.25, cacheWrite: 5, output: 30 }
        : { cacheRead: 0.0057, cacheWrite: 0.2857, output: 1.1429 };
  return (
    (day.cacheRead * rate.cacheRead + day.cacheWrite * rate.cacheWrite + day.output * rate.output) /
    1_000_000
  );
}

/**
 * The usage of a conversation that is not among the thirty days: the requests of its own records,
 * as a server has it. Without it the header's cost is only the page's own estimate, which is there
 * or not by whether a frame is drawn before the page hears that the conversation is idle.
 */
function requestsOf(store: DemoStore, sessionId: string) {
  const provider = store.session(sessionId)?.provider ?? "";
  return (store.transcript(sessionId)?.history ?? []).flatMap((record) => {
    const payload = payloadOf(record);
    if (payload?.type !== "token_usage") return [];
    const { cache_read: cacheRead, cache_write: cacheWrite, output } = payload.request;
    return [{ provider, cacheRead, cacheWrite, output, requests: 1 }];
  });
}

export const router = new Router();

// The demo boots its own page table and has no server-side plugin contributions: no pages and
// nothing removed. It stands in for every plugin's server half, so it answers as running every
// server module a booted web module declared: a plugin's web half is drawn in the gallery as it
// is on a server that runs its module.
router.get("/api/contributions", (): ContributionsResponse => ({
  pages: [],
  pageRemovals: [],
  agentTabs: [],
  sessionTabs: [],
  modules: declaredServerModules(),
}));

// ---------------------------------------------------------------------------------------------
// Auth & user
// ---------------------------------------------------------------------------------------------

router
  .public("/api/auth/login", "/api/auth/logout", "/api/install", "/api/version")
  .post("/api/auth/login", ({ store, body }): AuthResponse => {
    const { userId, password } = record(body);
    if (str(password).length === 0) fail(401, "invalid_credentials", "Wrong user id or password.");
    if (userId !== undefined && userId !== store.f.user.userId) {
      fail(401, "invalid_credentials", "Wrong user id or password.");
    }
    store.signedIn = true;
    return { user: store.f.user };
  })
  .post("/api/auth/logout", ({ store }) => {
    store.signedIn = false;
    return empty();
  })
  .get("/api/install", (): InstallResponse => ({ installId: "gallery-demo" }))
  .get("/api/me", ({ store }): MeResponse => ({ user: store.f.user, ...store.f.me }))
  .put("/api/me/password", () => empty())
  .put("/api/me/profile", ({ store, body }): UpdateProfileResponse => {
    const patch = record(body);
    const user: UserInfo = { ...store.f.user };
    if (patch.displayName === null) delete user.displayName;
    else if (typeof patch.displayName === "string") user.displayName = patch.displayName;
    if (patch.avatar === null) delete user.avatar;
    else if (typeof patch.avatar === "string") user.avatar = patch.avatar;
    store.f.user = user;
    return { user };
  })
  .get("/api/me/prefs", ({ store }): PrefsResponse => ({ prefs: store.f.prefs }))
  .put("/api/me/prefs", ({ store, body }): PrefsResponse => {
    store.f.prefs = { ...store.f.prefs, ...record(body) };
    return { prefs: store.f.prefs };
  })
  // The demo account holds no drafts and no background image: a frame keeps what it writes in
  // its own storage, which is all a demo needs, so the writes are accepted and not kept.
  .get("/api/me/drafts", (): DraftsResponse => ({ drafts: {}, states: {} }))
  .patch("/api/me/drafts", (): DraftsPatchResponse => ({ saved: {} }))
  .get("/api/me/background-image", (): BackgroundImageResponse => ({ image: null, imageId: null }))
  .put("/api/me/background-image", (): BackgroundImagePutResponse => ({ imageId: null }))
  // Nor does it hold fonts. A font could not be shown without its file, so adding one is refused.
  .get("/api/me/fonts", (): UserFontsResponse => ({ fonts: [] }))
  .post("/api/me/fonts", () => readOnly("add a font"))
  .get("/api/me/fonts/:id", () => notFound("Font"))
  .delete("/api/me/fonts/:id", () => empty());

// ---------------------------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------------------------

router
  .get("/api/admin/users", ({ store }): AdminUsersResponse => ({ users: store.f.users }))
  .post("/api/admin/users", ({ store, body }): unknown => {
    const userId = str(record(body).userId, "new-user");
    const user: UserInfo = {
      userId,
      isAdmin: false,
      passwordIsInitial: true,
      createdAt: new Date().toISOString(),
    };
    store.f.users.push(user);
    return json({ user } satisfies AdminUserCreateResponse, 201);
  })
  .post("/api/admin/users/:userId/password", () => empty())
  .delete("/api/admin/users/:userId", ({ store, params }) => {
    store.f.users = store.f.users.filter((u) => u.userId !== params.userId);
    return empty();
  })
  .get("/api/admin/settings", ({ store }): ServerSettingsResponse => ({
    settings: store.f.serverSettings,
  }))
  .put("/api/admin/settings", ({ store, body }): ServerSettingsResponse => {
    store.f.serverSettings = { ...store.f.serverSettings, ...record(body) };
    return { settings: store.f.serverSettings };
  })
  .get("/api/admin/plugin-modules", ({ store }): PluginModuleRequestsResponse =>
    moduleLedger(store),
  )
  // Who would lose a plugin uninstalled from the server: the demo's Agents that carry its Skills.
  .get("/api/admin/plugins/holders", ({ store, query }): PluginHoldersResponse => {
    const pkg = query.get("package") ?? "";
    const plugin = libraryPlugins(store).find((p) => p.package === pkg) ?? null;
    const skills = new Set((plugin?.skills ?? []).map((s) => s.name));
    const agents = store.f.agents
      .filter((a) => (store.f.installed[a.agentId]?.skills ?? []).some((s) => skills.has(s.name)))
      .map((a) => ({
        projectId: IDS.project,
        projectName: store.f.project.name ?? IDS.project,
        agentId: a.agentId,
        agentName: a.name ?? a.agentId,
        // The demo's plugins keep no workbench data.
        data: [],
      }));
    return {
      package: pkg,
      plugin: plugin?.name ?? null,
      onServer: plugin?.source === "installed",
      shipped: plugin !== null && plugin.source !== "installed",
      shared: [],
      agents,
    };
  })
  .delete("/api/admin/plugins", () => readOnly("uninstall a plugin from the server"))
  // A decision as the server takes it: enabling lists the module (it runs), declining stops it; a
  // waiting request whose Project is gone can only be declined.
  .post("/api/admin/plugin-modules/decide", ({ store, body }): PluginModuleRequestsResponse => {
    const pkg = str(record(body).package);
    const decision = str(record(body).decision);
    if (decision !== "enable" && decision !== "decline") {
      fail(400, "invalid_request", "decision must be enable or decline.");
    }
    const row = store.f.pluginModuleRequests.find((r) => r.package === pkg);
    if (row === undefined) fail(404, "unknown_request", `No request for ${pkg}.`);
    if (decision === "enable" && row.projectId === null) {
      fail(409, "project_gone", "The Project that asked for it is gone.");
    }
    const enable = decision === "enable";
    row.decision = enable ? "enabled" : "declined";
    row.decidedBy = store.f.user.userId;
    row.decidedAt = new Date(store.f.now).toISOString();
    if (enable) row.via = row.requestedBy !== store.f.user.userId ? "approval" : "admin";
    row.state = enable ? "running" : "off";
    return moduleLedger(store);
  })
  .get("/api/admin/plugin-config", ({ store }): PluginConfigResponse => ({
    plugins: store.f.pluginConfig,
  }))
  .put("/api/admin/plugin-config", ({ store, body }): PluginConfigResponse => {
    const { name, values } = record(body);
    const entry = store.f.pluginConfig.find((p) => p.name === name);
    if (entry) entry.values = { ...entry.values, ...record(values) };
    return { plugins: store.f.pluginConfig };
  })
  .post("/api/admin/plugin-config/action", ({ store }): PluginConfigActionResponse => ({
    ok: true,
    message: "The sandbox confined the command as configured.",
    messageZh: "沙箱按配置隔离了命令。",
    plugins: store.f.pluginConfig,
  }))
  .get(
    "/api/admin/settings/proxy-probe",
    ({ store }): ProxyProbeTargetsResponse => store.f.probeTargets,
  )
  .post("/api/admin/settings/proxy-probe/:provider", ({ store, params }): ProxyProbeResponse => {
    const target = store.f.probeTargets.targets.find((t) => t.provider === params.provider);
    if (!target) notFound("Probe target");
    return { probe: { ...target, outcome: "reachable", ms: 180 + target.url.length, status: 401 } };
  });

// ---------------------------------------------------------------------------------------------
// Projects & members
// ---------------------------------------------------------------------------------------------

router
  .get("/api/projects", ({ store }): ProjectsResponse => ({ projects: [store.f.project] }))
  .post("/api/projects", (): unknown => readOnly("create a Project"))
  .patch("/api/projects/:projectId", ({ store, body }): ProjectUpdateResponse => {
    store.f.project.name = str(record(body).name, store.f.project.name);
    return { project: store.f.project };
  })
  .delete("/api/projects/:projectId", () => readOnly("delete the Project"))
  .get("/api/projects/:projectId/members", ({ store }): MembersResponse => ({
    members: store.f.members,
  }))
  .post("/api/projects/:projectId/members", ({ store, body }): unknown => {
    const member = {
      userId: str(record(body).userId, "guest"),
      role: "member" as const,
      createdAt: new Date().toISOString(),
    };
    store.f.members.push(member);
    return json({ member } satisfies MemberAddResponse, 201);
  })
  .delete("/api/projects/:projectId/members/:userId", ({ store, params }) => {
    store.f.members = store.f.members.filter((m) => m.userId !== params.userId);
    return empty();
  })
  .get(
    "/api/projects/:projectId/chat-defaults",
    ({ store }): ChatDefaultsDto => store.f.chatDefaults,
  )
  .put("/api/projects/:projectId/chat-defaults", ({ store, body }): ChatDefaultsDto => {
    const { sandbox } = store.f.chatDefaults;
    store.f.chatDefaults = {
      ...(record(body) as ChatDefaultsDto),
      ...(sandbox ? { sandbox } : {}),
    };
    return store.f.chatDefaults;
  })
  .get(
    "/api/projects/:projectId/command-policy",
    ({ store }): CommandPolicyDto => store.f.commandPolicy,
  )
  .put("/api/projects/:projectId/command-policy", ({ store, body }): CommandPolicyDto => {
    const { enabled, rules } = record(body);
    store.f.commandPolicy = {
      ...store.f.commandPolicy,
      enabled: typeof enabled === "boolean" ? enabled : store.f.commandPolicy.enabled,
      rules: Array.isArray(rules)
        ? (rules as CommandPolicyDto["rules"]).map((r) => ({ ...r, enabled: r.enabled !== false }))
        : store.f.commandPolicy.rules,
    };
    return store.f.commandPolicy;
  });

// ---------------------------------------------------------------------------------------------
// Models and provider keys
// ---------------------------------------------------------------------------------------------

/** A key as GET /models shows it. */
const maskKey = (key: string) => `${key.slice(0, 4)}…${key.slice(-4)}`;

/** One group's connection after an update, as the server stores it (omitted fields kept); any group takes a protocol. */
function updatedConnection(
  current: ProviderConnectionDto | undefined,
  update: ProviderConnectionUpdate,
): ProviderConnectionDto {
  const next: ProviderConnectionDto = { ...(current ?? {}) };
  if (update.baseUrl === null || update.baseUrl === "") delete next.baseUrl;
  else if (typeof update.baseUrl === "string") next.baseUrl = update.baseUrl;
  if (update.clientType === null || update.clientType === "") delete next.clientType;
  else if (typeof update.clientType === "string") next.clientType = update.clientType;
  if (update.clearApiKey === true) {
    delete next.apiKeyMasked;
    delete next.createdAt;
  }
  if (typeof update.apiKey === "string" && update.apiKey !== "") {
    next.apiKeyMasked = maskKey(update.apiKey);
    next.createdAt = new Date().toISOString();
  }
  return next;
}

/** Writes group connections, then re-resolves every model's effective connection. */
function writeProviders(store: DemoStore, updates: Record<string, ProviderConnectionUpdate>): void {
  const providers = { ...store.f.models.providers };
  for (const [id, update] of Object.entries(updates)) {
    const next = updatedConnection(providers[id], update);
    if (Object.keys(next).length > 0) providers[id] = next;
    else delete providers[id];
  }
  store.f.models.providers = providers;
  refreshEffective(store);
}

function refreshEffective(store: DemoStore): void {
  const { providers } = store.f.models;
  store.f.models.models = store.f.models.models.map((m) => ({
    ...m,
    effective: effectiveOf(m, providers),
  }));
}

/**
 * The model tools, as the Web App reads them: the platform's tool-model bindings and the
 * multimodal tools plugin's routes. Of its bindings only image generation is declared, for Image
 * Studio's example, so the chat shows no voice controls; binding a model, running a tool or
 * reading a reply aloud is refused. Transcript editing's settings are kept in the store, as the
 * plugin keeps them per Project.
 */
router
  .get("/api/projects/:projectId/models/tool-bindings", ({ store }): ToolBindingsResponse => {
    const candidates = store.f.models.models
      .filter((m) => m.provider === "openai" && m.modelId === "gpt-image-2.5-flare")
      .map(({ provider, modelId }) => ({ provider, modelId }));
    return {
      bindings: [
        {
          key: "t2i",
          title: { en: "Image generation", zh: "图像生成" },
          package: "@penguinharness/multimodal-tools",
          ...(candidates[0] && { model: candidates[0] }),
          candidates,
        },
      ],
    };
  })
  .patch("/api/projects/:projectId/models/tool-bindings", ({ body }) => {
    const { key } = record(body) as Partial<ToolBindingUpdate>;
    if (key === "t2i") return readOnly("choose the model of a tool");
    return fail(
      404,
      "unknown_binding",
      `No enabled plugin declares the tool-model binding '${String(key)}'.`,
    );
  })
  .post("/api/projects/:projectId/multimodal-tools/:operation/run", () =>
    readOnly("run a multimodal tool"),
  )
  .get(
    "/api/projects/:projectId/multimodal-tools/voice-polish/settings",
    ({ store }): VoicePolishSettings => store.voicePolish,
  )
  .patch(
    "/api/projects/:projectId/multimodal-tools/voice-polish/settings",
    ({ store, body }): VoicePolishSettings => {
      const { enabled, prompt } = record(body) as VoicePolishUpdate;
      if (enabled === true) return readOnly("turn transcript editing on without a text model");
      store.voicePolish = {
        ...store.voicePolish,
        ...(enabled !== undefined ? { enabled } : {}),
        ...(prompt !== undefined ? { prompt: prompt ?? store.voicePolish.defaultPrompt } : {}),
      };
      return store.voicePolish;
    },
  )
  .post("/api/projects/:projectId/multimodal-tools/voice-polish", () =>
    readOnly("polish a transcript"),
  )
  .post("/api/projects/:projectId/multimodal-tools/read-aloud", () =>
    readOnly("read a reply aloud"),
  );

router
  .get("/api/projects/:projectId/models", ({ store }): ModelsResponse => store.f.models)
  .put("/api/projects/:projectId/models", ({ store, body }): ModelsResponse => {
    const { defaultModel, visionModel, models, providers } = record(body) as Partial<{
      defaultModel: ModelsResponse["defaultModel"];
      visionModel: ModelsResponse["visionModel"];
      models: Array<Record<string, unknown>>;
      providers: Record<string, ProviderConnectionUpdate>;
    }>;
    if (Array.isArray(models)) {
      store.f.models.models = models.map((entry) => {
        const existing = store.f.models.models.find(
          (m) => m.provider === entry.provider && m.modelId === entry.modelId,
        );
        const { apiKey, clearApiKey, baseUrl, renamedFrom, discount, ...rest } = entry;
        const credential = { ...(existing?.credential ?? {}) };
        if (typeof apiKey === "string" && apiKey !== "") {
          credential.apiKeyMasked = maskKey(apiKey);
          credential.createdAt = new Date().toISOString();
        }
        if (clearApiKey === true) delete credential.apiKeyMasked;
        if (typeof baseUrl === "string") credential.baseUrl = baseUrl;
        if (baseUrl === null) delete credential.baseUrl;
        void renamedFrom;
        const next = {
          ...(existing ?? {}),
          ...(rest as Partial<ModelsResponse["models"][number]>),
          provider: str(entry.provider),
          modelId: str(entry.modelId),
          isDefault:
            defaultModel?.provider === entry.provider && defaultModel?.modelId === entry.modelId,
        } as ModelsResponse["models"][number];
        if (Object.keys(credential).length > 0) next.credential = credential;
        else delete next.credential;
        if (typeof discount === "number") next.discount = discount;
        else if (discount === null) delete next.discount;
        return next;
      });
    }
    if (defaultModel) store.f.models.defaultModel = defaultModel;
    if (visionModel) store.f.models.visionModel = visionModel;
    writeProviders(store, providers ?? {});
    store.f.models.updatedAt = new Date().toISOString();
    return store.f.models;
  })
  .put(
    "/api/projects/:projectId/models/providers/:provider",
    ({ store, params, body }): ModelsResponse => {
      writeProviders(store, { [str(params.provider)]: record(body) as ProviderConnectionUpdate });
      store.f.models.updatedAt = new Date().toISOString();
      return store.f.models;
    },
  )
  // The demo table already holds every preset: an add finds nothing, and a restore resets
  // the built-in models where they stand (the demo's own edits are not tracked, so nothing
  // visible moves).
  .post("/api/projects/:projectId/models/sync-presets", ({ store, body }): PresetSyncResponse => {
    const restore = record(body).mode === "restore";
    const builtIn = store.f.models.models.filter(
      (m) => catalogEntryFor(m.provider, m.modelId) !== undefined,
    ).length;
    return { ...store.f.models, added: 0, restored: restore ? builtIn : 0 };
  })
  .put("/api/projects/:projectId/models/default", ({ store, body }): DefaultModelResponse => {
    const { provider, modelId } = record(body);
    const ref = { provider: str(provider), modelId: str(modelId) };
    store.f.models.defaultModel = ref;
    for (const m of store.f.models.models) {
      m.isDefault = m.provider === ref.provider && m.modelId === ref.modelId;
    }
    return { defaultModel: ref };
  })
  .get("/api/projects/:projectId/models/balance", ({ store, query }): ModelBalanceResponse => {
    const provider = query.get("provider") ?? "";
    const fetchedAt = new Date().toISOString();
    const info = providerInfo(provider);
    if (info?.balance === undefined) {
      const message = `The ${provider} group publishes no balance.`;
      return { ok: false, provider, error: "unsupported", message, fetchedAt };
    }
    // The group's own key, as the server reads it; a key set on one model does not count.
    const keyed = store.f.models.providers[provider]?.apiKeyMasked !== undefined;
    if (!keyed) {
      const message = `The ${info.label} group stores no API key.`;
      return { ok: false, provider, error: "no_key", message, fetchedAt };
    }
    return { ok: true, provider, amount: "110.00", currency: "CNY", fetchedAt };
  })
  .post("/api/projects/:projectId/models/test", (): ModelTestResponse => ({
    ok: true,
    latencyMs: 640,
    ttftMs: 410,
    tps: 62.5,
  }))
  .post("/api/projects/:projectId/models/detect", ({ body }): ModelProtocolDetectResponse => {
    const baseUrl = str(record(body).baseUrl, "https://example.invalid");
    return {
      detected: "openai-chat",
      baseUrl: baseUrl.replace(/\/+$/, ""),
      probes: [
        {
          clientType: "openai-responses",
          url: `${baseUrl}/responses`,
          outcome: "route_missing",
          status: 404,
        },
        {
          clientType: "ant-messages",
          url: `${baseUrl}/messages`,
          outcome: "route_missing",
          status: 404,
        },
        {
          clientType: "openai-chat",
          url: `${baseUrl}/chat/completions`,
          outcome: "served",
          status: 401,
        },
      ],
    };
  })
  .post("/api/projects/:projectId/models/list", (): EndpointModelListResponse => ({
    ok: true,
    models: ["qwen3.8-27b-local", "qwen3.6-35b-a3b"],
  }))
  .post("/api/projects/:projectId/models/detect-vision", (): ModelVisionDetectResponse => ({
    outcome: "unsupported",
  }))
  .post("/api/projects/:projectId/models/detect-audio", (): ModelAudioDetectResponse => ({
    outcome: "unsupported",
  }))
  .post("/api/projects/:projectId/model-oauth/start", () =>
    readOnly("open a provider authorization flow"),
  )
  .get("/api/projects/:projectId/model-oauth/:flowId", () => notFound("Authorization flow"))
  .post("/api/projects/:projectId/model-oauth/:flowId/code", () => notFound("Authorization flow"));

for (const route of ["platform-auth", "modelscope-auth"]) {
  router
    .post(`/api/projects/:projectId/${route}/start`, () => readOnly("start a key authorization"))
    .get(`/api/projects/:projectId/${route}/:flowId/status`, () =>
      fail(404, `${route.replace("-", "_")}_flow_not_found`, "No such flow."),
    )
    .post(`/api/projects/:projectId/${route}/:flowId/retry`, () =>
      fail(404, `${route.replace("-", "_")}_flow_not_found`, "No such flow."),
    )
    .post(`/api/projects/:projectId/${route}/:flowId/cancel`, () => ({ ok: true }));
}
router.post("/api/projects/:projectId/platform-auth/sync", ({ store }): unknown => ({
  ...store.f.models,
  added: 0,
  updated: 0,
}));

// ---------------------------------------------------------------------------------------------
// Vault, template placeholders, memory
// ---------------------------------------------------------------------------------------------

const agentOf = ({ store, params }: Ctx) => {
  const agent = store.f.agents.find((a) => a.agentId === params.agentId);
  if (!agent) notFound("Agent");
  return agent;
};
const configOf = (ctx: Ctx): AgentConfigResponse => {
  const config = ctx.store.f.agentConfigs[agentOf(ctx).agentId];
  if (!config) notFound("Agent config");
  return config;
};

/**
 * An Agent's MCP servers as the server lists them, read off its config: transport and target,
 * the plugin that installed each. The demo's vault is taken to hold every key a server
 * references, so none waits for setup.
 */
const mcpServerItems = (ctx: Ctx): AgentMcpServerItem[] =>
  configOf(ctx).config.mcpServers.map((entry) => {
    const c = entry.config;
    const named = c["transport"];
    const transport: AgentMcpServerItem["transport"] =
      named === "http" || named === "sse" || named === "stdio"
        ? named
        : typeof c["command"] === "string"
          ? "stdio"
          : "http";
    const args = Array.isArray(c["args"]) ? c["args"].map(String) : [];
    return {
      name: entry.name,
      transport,
      target:
        transport === "stdio"
          ? [String(c["command"] ?? ""), ...args].join(" ")
          : String(c["url"] ?? ""),
      ...(entry.plugin !== undefined ? { plugin: entry.plugin } : {}),
      missingKeys: [],
      signIn: false,
    };
  });

router
  .get(
    "/api/projects/:projectId/agents/:agentId/vault",
    (ctx): VaultResponse => ctx.store.f.vault[agentOf(ctx).agentId] ?? { entries: [] },
  )
  .put("/api/projects/:projectId/agents/:agentId/vault", (ctx): VaultResponse => {
    const agentId = agentOf(ctx).agentId;
    const entries = record(ctx.body).entries;
    const previous = ctx.store.f.vault[agentId]?.entries ?? [];
    const next: VaultResponse = {
      entries: Array.isArray(entries)
        ? (entries as Array<{ key: string; value?: string }>).map((e) => ({
            key: e.key,
            valueMasked:
              typeof e.value === "string"
                ? `${e.value.slice(0, 3)}…${e.value.slice(-3)}`
                : (previous.find((p) => p.key === e.key)?.valueMasked ?? "***"),
          }))
        : previous,
    };
    ctx.store.f.vault[agentId] = next;
    return next;
  })
  .post(
    "/api/projects/:projectId/agents/:agentId/vault/template-placeholder",
    (ctx): AgentVaultConfigDto => {
      const config = configOf(ctx);
      config.config.vault = {
        ...config.config.vault,
        templateHasPlaceholder: true,
        legacySectionPresent: false,
      };
      return config.config.vault;
    },
  )
  .post(
    "/api/projects/:projectId/agents/:agentId/skills/template-placeholder",
    (ctx): AgentSkillsConfigDto => {
      const config = configOf(ctx);
      config.config.skills = {
        ...config.config.skills,
        templateHasPlaceholder: true,
        legacySectionPresent: false,
      };
      return config.config.skills;
    },
  )
  .post(
    "/api/projects/:projectId/agents/:agentId/schedules/template-placeholder",
    (ctx): AgentSchedulesConfigDto => {
      const config = configOf(ctx);
      config.config.schedules = { ...config.config.schedules, templateHasPlaceholder: true };
      return config.config.schedules;
    },
  );

const memoryOf = (ctx: Ctx) => {
  const memory = ctx.store.f.memory[agentOf(ctx).agentId];
  if (!memory) notFound("Memory");
  return memory;
};

const memoryFiles = (ctx: Ctx, scopeKey: string): MemoryFilesResponse => ({
  scopeKey,
  files: memoryOf(ctx)
    .files.filter((f) => f.scopeKey === scopeKey)
    .map((f) => f.file),
  orphanFiles: [],
});

router
  .get(
    "/api/projects/:projectId/agents/:agentId/memory",
    (ctx): MemoryOverviewResponse => memoryOf(ctx).overview,
  )
  .post(
    "/api/projects/:projectId/agents/:agentId/memory/template-placeholder",
    (ctx): MemoryOverviewResponse => {
      const memory = memoryOf(ctx);
      memory.overview.templateHasMemory = true;
      return memory.overview;
    },
  )
  .get("/api/projects/:projectId/agents/:agentId/memory/sessions/:sessionId", (ctx) => {
    const session = ctx.store.session(ctx.params.sessionId!);
    if (!session || session.agentId !== ctx.params.agentId) notFound("Session");
    const changed = ctx.query.getAll("scope");
    return memoryOf(ctx)
      .overview.scopes.filter(
        (info) =>
          info.kind === "user" ||
          info.workspacePath === session.workspace ||
          changed.includes(info.scopeKey),
      )
      .map((info) => ({ info, ...memoryFiles(ctx, info.scopeKey) }));
  })
  .get("/api/projects/:projectId/agents/:agentId/memory/scopes/:scopeKey/files", (ctx) =>
    memoryFiles(ctx, ctx.params.scopeKey!),
  )
  .get(
    "/api/projects/:projectId/agents/:agentId/memory/scopes/:scopeKey/files/:name",
    (ctx): MemoryFileResponse => {
      const found = memoryOf(ctx).files.find(
        (f) => f.scopeKey === ctx.params.scopeKey && f.file.name === ctx.params.name,
      );
      if (!found) notFound("Memory file");
      return found;
    },
  )
  // Two segments or more: a file a topic keeps, by its `<folder>/<path>`, read through the same
  // route as a topic and answered in the same shape.
  .get(
    "/api/projects/:projectId/agents/:agentId/memory/scopes/:scopeKey/files/*",
    (ctx): MemoryFileResponse => {
      const found = memoryOf(ctx).folderFiles.find(
        (f) => f.scopeKey === ctx.params.scopeKey && f.file.path === ctx.params["*"],
      );
      if (!found) notFound("Memory file");
      const { path, size, modifiedAt } = found.file;
      return {
        scopeKey: found.scopeKey,
        file: { name: path, title: path, description: "", size, modifiedAt, files: [] },
        content: found.content,
      };
    },
  )
  .delete("/api/projects/:projectId/agents/:agentId/memory/scopes/:scopeKey/files/:name", (ctx) => {
    const memory = memoryOf(ctx);
    const folder = `${ctx.params.name!.replace(/\.md$/i, "")}/`;
    memory.files = memory.files.filter(
      (f) => !(f.scopeKey === ctx.params.scopeKey && f.file.name === ctx.params.name),
    );
    // The topic's folder goes with it.
    memory.folderFiles = memory.folderFiles.filter(
      (f) => !(f.scopeKey === ctx.params.scopeKey && f.file.path.startsWith(folder)),
    );
    const scope = memory.overview.scopes.find((s) => s.scopeKey === ctx.params.scopeKey);
    if (scope) scope.fileCount = memory.files.filter((f) => f.scopeKey === scope.scopeKey).length;
    return empty();
  })
  .delete("/api/projects/:projectId/agents/:agentId/memory/scopes/:scopeKey/files/*", (ctx) => {
    const memory = memoryOf(ctx);
    const filePath = ctx.params["*"]!;
    memory.folderFiles = memory.folderFiles.filter(
      (f) => !(f.scopeKey === ctx.params.scopeKey && f.file.path === filePath),
    );
    for (const topic of memory.files) {
      if (topic.scopeKey !== ctx.params.scopeKey) continue;
      topic.file = { ...topic.file, files: topic.file.files.filter((k) => k.path !== filePath) };
    }
    return empty();
  })
  .get("/api/projects/:projectId/agents/:agentId/memory/scopes/:scopeKey/export", (ctx) => {
    const scope = memoryOf(ctx).overview.scopes.find((s) => s.scopeKey === ctx.params.scopeKey);
    if (!scope) notFound("Memory scope");
    return raw("PK\u0003\u0004 demo archive", {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${ctx.params.agentId}-${scope.scopeKey}-memory.zip"`,
    });
  })
  .post(
    "/api/projects/:projectId/agents/:agentId/memory/scopes/:scopeKey/import",
    (ctx): MemoryImportResponse => ({
      scopeKey: ctx.params.scopeKey!,
      mode: "skip",
      added: [],
      overwritten: [],
      skipped: memoryOf(ctx)
        .files.filter((f) => f.scopeKey === ctx.params.scopeKey)
        .map((f) => f.file.name),
      removed: [],
      indexWritten: false,
    }),
  );

// ---------------------------------------------------------------------------------------------
// Agents and their config
// ---------------------------------------------------------------------------------------------

router
  .get("/api/projects/:projectId/agents", (ctx): AgentsResponse => ({
    agents: ctx.store.f.agents.map((agent) => {
      const installed = ctx.store.f.installed[agent.agentId];
      const groups = agentPluginGroups(
        ctx.store.f.library.groups,
        {
          skills: installed?.skills ?? [],
          hooks: installed?.hooks ?? [],
          mcpServers: ctx.store.f.agentConfigs[agent.agentId]
            ? mcpServerItems({ ...ctx, params: { ...ctx.params, agentId: agent.agentId } })
            : [],
          workbenches: installed?.pluginWorkbenches ?? [],
          modules: [],
        },
        installed?.workbenches ?? [],
        [],
      );
      return { ...agent, pluginCount: groups.groups.length };
    }),
  }))
  .post("/api/projects/:projectId/agents", ({ store, body }): unknown => {
    const { agentId, name, description } = record(body);
    const id = str(agentId, `agent-${store.f.agents.length + 1}`);
    if (store.f.agents.some((a) => a.agentId === id))
      fail(409, "agent_exists", "An Agent with that id exists.");
    const agent: AgentsResponse["agents"][number] = {
      agentId: id,
      name: str(name, id),
      ...(typeof description === "string" ? { description } : {}),
      createdAt: new Date().toISOString(),
      activeSessionCount: 0,
      sessionCount: 0,
      sessionActivity: Array.from({ length: 30 }, () => 0),
      toolCount: 4,
      version: 1,
      kernelOutdated: false,
      vaultKeyCount: 0,
      scheduleCount: 0,
      workbenchCount: 0,
      pluginCount: 0,
      skillCount: 0,
      hookCount: 0,
      pluginUpdates: [],
      memoryCount: 0,
      apiEnabled: false,
    };
    store.f.agents.push(agent);
    const template = store.f.agentConfigs[IDS.agents.notes]!;
    store.f.agentConfigs[id] = {
      ...template,
      config: { ...template.config, name: agent.name, description: agent.description, version: 1 },
      stateDir: template.stateDir.replace(IDS.agents.notes, id),
      activeSessionCount: 0,
    };
    store.f.installed[id] = { skills: [], hooks: [] };
    store.f.vault[id] = { entries: [] };
    store.f.memory[id] = {
      overview: { ...store.f.memory[IDS.agents.notes]!.overview, scopes: [] },
      files: [],
      folderFiles: [],
    };
    return json({ agent } satisfies AgentCreateResponse, 201);
  })
  .get("/api/projects/:projectId/agents/:agentId/config", (ctx): AgentConfigResponse =>
    configOf(ctx),
  )
  .put("/api/projects/:projectId/agents/:agentId/config", (ctx): AgentConfigResponse => {
    const current = configOf(ctx);
    const { agentsMd, config } = record(ctx.body) as {
      agentsMd?: string;
      config?: Record<string, unknown>;
    };
    if (typeof agentsMd === "string") current.agentsMd = agentsMd;
    if (config) {
      const next = { ...current.config } as Record<string, unknown>;
      for (const [key, value] of Object.entries(config)) {
        const previous = next[key];
        next[key] =
          typeof value === "object" &&
          value !== null &&
          !Array.isArray(value) &&
          typeof previous === "object" &&
          previous !== null
            ? { ...(previous as Record<string, unknown>), ...(value as Record<string, unknown>) }
            : value;
      }
      current.config = next as unknown as AgentConfigResponse["config"];
      const agent = agentOf(ctx);
      if (typeof config.name === "string") agent.name = config.name;
      if (typeof config.description === "string") agent.description = config.description;
      agent.updatedAt = new Date().toISOString();
    }
    return current;
  })
  .post(
    "/api/projects/:projectId/agents/:agentId/config/mcp-test",
    ({ body }): McpServerTestResponse => ({
      ok: true,
      tools: [
        `mcp__${str(record(body).name, "server")}__read_file`,
        `mcp__${str(record(body).name, "server")}__list_directory`,
      ],
      latencyMs: 820,
    }),
  )
  .post("/api/projects/:projectId/agents/:agentId/config/reset", (ctx): AgentConfigResponse =>
    configOf(ctx),
  )
  .post(
    "/api/projects/:projectId/agents/:agentId/config/kernel-update",
    (ctx): AgentKernelUpdateResponse => {
      const config = configOf(ctx);
      config.config.kernelOutdated = false;
      config.config.kernelVersion = config.config.kernelLatest;
      agentOf(ctx).kernelOutdated = false;
      return {
        advanced: ["runtime", "tools"],
        kept: ["prompt"],
        kernelVersion: config.config.kernelLatest,
      };
    },
  )
  .delete("/api/projects/:projectId/agents/:agentId", (ctx) => {
    const agent = agentOf(ctx);
    if (agent.agentId === IDS.agents.docs)
      fail(409, "agent_builtin", "The docs Agent is the demo's; it stays.");
    ctx.store.f.agents = ctx.store.f.agents.filter((a) => a.agentId !== agent.agentId);
    // The demo has no files to remove: the deletion is over as it answers.
    const deletion: AgentDeletionInfo = {
      deletionId: `${agent.agentId}-0`,
      agentId: agent.agentId,
      phase: "done",
      total: 0,
      removed: 0,
    };
    return json({ deletion } satisfies AgentDeleteResponse, 202);
  })
  // No removal ever runs in the background here, so no deletion is known.
  .get("/api/projects/:projectId/agent-deletions/:deletionId", () =>
    fail(404, "agent_deletion_not_found", "No such deletion is in progress."),
  );

// ---------------------------------------------------------------------------------------------
// An Agent's public API: its switches, approval mode and keys (the stream itself is not mocked)
// ---------------------------------------------------------------------------------------------

const API_APPROVAL_MODES: readonly ApprovalMode[] = [
  "allow-all",
  "deny-all",
  "read-only",
  "always-ask",
];

/** `n` random bytes as base64url, the alphabet the server's keys and key ids are written in. */
function base64url(n: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * The Agent's settings, as the server reads an Agent never configured: off, keyed, allow-all.
 * The store's own object: answers hand out a copy, as a server's JSON would, since the app keeps
 * what it is given and a later write here must not reach into its state.
 */
const apiOf = (ctx: Ctx): AgentApiSettings => {
  const agentId = agentOf(ctx).agentId;
  ctx.store.f.agentApi[agentId] ??= {
    enabled: false,
    open: false,
    approvalMode: "allow-all",
    model: null,
    thinkingLevel: null,
    maxConcurrentRuns: 4,
    workspace: null,
    keys: [],
  };
  return ctx.store.f.agentApi[agentId];
};

router
  .get("/api/projects/:projectId/agents/:agentId/api", (ctx): AgentApiResponse => ({
    api: structuredClone(apiOf(ctx)),
    serverEnabled: ctx.store.f.serverSettings.agentApiEnabled,
  }))
  .put("/api/projects/:projectId/agents/:agentId/api", (ctx): AgentApiResponse => {
    const settings = apiOf(ctx);
    const { enabled, open, approvalMode } = record(ctx.body);
    if (typeof enabled === "boolean") {
      settings.enabled = enabled;
      agentOf(ctx).apiEnabled = enabled;
    }
    if (typeof open === "boolean") settings.open = open;
    const patch = ctx.body as Partial<AgentApiSettings>;
    if (patch.model !== undefined) settings.model = patch.model;
    if (patch.thinkingLevel !== undefined) settings.thinkingLevel = patch.thinkingLevel;
    if (patch.workspace !== undefined) settings.workspace = patch.workspace;
    if (patch.maxConcurrentRuns !== undefined) settings.maxConcurrentRuns = patch.maxConcurrentRuns;
    const mode = API_APPROVAL_MODES.find((m) => m === approvalMode);
    if (mode !== undefined) settings.approvalMode = mode;
    return {
      api: structuredClone(settings),
      serverEnabled: ctx.store.f.serverSettings.agentApiEnabled,
    };
  })
  .post("/api/projects/:projectId/agents/:agentId/api/keys", (ctx): unknown => {
    const settings = apiOf(ctx);
    const name = str(record(ctx.body).name).trim();
    if (name.length < 1 || name.length > 64) {
      fail(400, "bad_request", "A key's name is 1 to 64 characters.");
    }
    const secret = `penguin_${base64url(32)}`;
    const key: AgentApiKeyInfo = {
      keyId: base64url(12),
      name,
      prefix: secret.slice(0, 16),
      createdBy: ctx.store.f.user.userId,
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
    };
    settings.keys.push(key);
    return json({ key: { ...key }, secret } satisfies AgentApiKeyCreateResponse, 201);
  })
  .delete("/api/projects/:projectId/agents/:agentId/api/keys/:keyId", (ctx) => {
    const settings = apiOf(ctx);
    const kept = settings.keys.filter((k) => k.keyId !== ctx.params.keyId);
    if (kept.length === settings.keys.length) fail(404, "key_not_found", "No such key.");
    settings.keys = kept;
    return empty();
  })
  // Try it: the stream a real run sends, scripted (fixtures.ts), whole in one body.
  .post("/api/projects/:projectId/agents/:agentId/api/try", (ctx) =>
    raw(amspTryStream(ctx.body, { lang: ctx.store.lang, now: Date.now() }), {
      "content-type": "text/event-stream; charset=utf-8",
    }),
  );

// ---------------------------------------------------------------------------------------------
// Sessions: the list, directories, creation, the row
// ---------------------------------------------------------------------------------------------

const TEMP_WORKSPACE = /[/\\]workspaces[/\\][^/\\]+$/;
const isTemp = (workspace: string) => workspace === "" || TEMP_WORKSPACE.test(workspace);

/**
 * The server's listing rule: a subagent or company Session is in no category; otherwise the
 * row's `archived` — already the rule's answer, as the server serves it — decides.
 */
function categoryOf(row: SessionInfo): SessionCategory | null {
  if (row.source === "company" || row.source === "subagent") return null;
  return row.archived ? "archived" : "active";
}

/** An organization's desk or ticket Session, by its owner, the durable `org` stamp or its source. */
const isOrgRow = (row: SessionInfo) =>
  (row.orgId ?? "") !== "" || row.client === "org" || row.source === "company";

function countsOf(rows: readonly SessionInfo[]): SessionCategoryCounts {
  const counts: SessionCategoryCounts = { active: 0, archived: 0 };
  for (const row of rows) {
    const category = categoryOf(row);
    if (category !== null) counts[category] += 1;
  }
  return counts;
}

/** Newest creation first: the list's default order. */
const byCreated = (a: SessionInfo, b: SessionInfo) =>
  a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;

/** `order=activity`: last activity first, ties by id — both by code point, as the server compares. */
function byActivity(
  a: Pick<SessionInfo, "lastActiveAt" | "sessionId">,
  b: Pick<SessionInfo, "lastActiveAt" | "sessionId">,
): number {
  if (a.lastActiveAt !== b.lastActiveAt) return a.lastActiveAt > b.lastActiveAt ? -1 : 1;
  return a.sessionId > b.sessionId ? -1 : a.sessionId < b.sessionId ? 1 : 0;
}

/** One page of an Agent's list, as the GET route's query and the batch route's entries both ask. */
interface ListAsk {
  ownOnly: boolean;
  activity: boolean;
  category: SessionCategory | null;
  group: string | null;
  counts: boolean;
  /** Activity order only: the rows strictly below the last one the sidebar holds. */
  before: { lastActiveAt: string; sessionId: string } | null;
  /** Absent (or not positive): the whole list. */
  limit: number;
  offset: number;
}

/** One Agent's list page from the fixtures, under the server's rules. */
function listPage(store: DemoStore, agentId: string, ask: ListAsk): SessionsResponse {
  // `ownOnly` (excludeOrg) asks for the user's own rows: an organization's Sessions leave the
  // page and the totals alike. A request for a category, a Workspace group or counts leaves
  // the company Sessions out too, which no category holds.
  const { ownOnly, activity, category, group, before, limit, offset } = ask;
  const classified = category !== null || group !== null || ask.counts;
  const all = store.f.sessions
    .filter(
      (s) =>
        s.agentId === agentId &&
        !(ownOnly && isOrgRow(s)) &&
        !(classified && categoryOf(s) === null),
    )
    .sort(activity ? byActivity : byCreated);
  let rows = category ? all.filter((s) => categoryOf(s) === category) : all;
  if (group !== null) {
    rows = rows.filter((s) => (group === "temp" ? isTemp(s.workspace) : s.workspace === group));
  }
  if (before !== null) {
    if (!activity) fail(400, "bad_request", "before requires order=activity.");
    if (!Number.isFinite(Date.parse(before.lastActiveAt)) || !before.sessionId)
      fail(400, "bad_request", "before must be <lastActiveAt>,<sessionId>.");
    rows = rows.filter((s) => byActivity(s, before) > 0);
  }
  const page = Number.isFinite(limit) && limit > 0 ? rows.slice(offset, offset + limit) : rows;
  const response: SessionsResponse = { sessions: page };
  if (ask.counts) {
    response.counts = countsOf(all);
    const byWorkspace: Record<string, SessionInfo[]> = {};
    for (const row of all) (byWorkspace[row.workspace] ??= []).push(row);
    response.workspaceCounts = Object.fromEntries(
      Object.entries(byWorkspace).map(([path, list]) => [path, countsOf(list)]),
    );
    // Per path, whatever order the page is in: the newest creation over every row (the Workspace
    // picker's "recently used"), and the last activity of the active ones (the sidebar's order).
    const newest = (list: readonly SessionInfo[], stamp: "createdAt" | "lastActiveAt") =>
      list.reduce((latest, row) => (row[stamp] > latest ? row[stamp] : latest), "");
    response.workspaceLatest = Object.fromEntries(
      Object.entries(byWorkspace).map(([path, list]) => [path, newest(list, "createdAt")]),
    );
    response.workspaceLatestActive = Object.fromEntries(
      Object.entries(byWorkspace).flatMap(([path, list]) => {
        const active = list.filter((row) => categoryOf(row) === "active");
        return active.length > 0 ? [[path, newest(active, "lastActiveAt")] as const] : [];
      }),
    );
  }
  return response;
}

router
  .get("/api/projects/:projectId/agents/:agentId/sessions", (ctx): SessionsResponse => {
    const { store, params, query } = ctx;
    // `before=<lastActiveAt>,<sessionId>`: split at the first comma.
    const rawBefore = query.get("before");
    const comma = rawBefore?.indexOf(",") ?? -1;
    if (rawBefore !== null && comma < 0)
      fail(400, "bad_request", "before must be <lastActiveAt>,<sessionId>.");
    return listPage(store, str(params.agentId), {
      ownOnly: query.get("excludeOrg") === "1",
      activity: query.get("order") === "activity",
      category: query.get("category") as SessionCategory | null,
      group: query.get("workspaceGroup"),
      counts: query.get("counts") === "1",
      before:
        rawBefore === null
          ? null
          : { lastActiveAt: rawBefore.slice(0, comma), sessionId: rawBefore.slice(comma + 1) },
      limit: Number(query.get("limit")),
      offset: Number(query.get("offset")) || 0,
    });
  })
  // The sidebar's whole reload in one request: each entry answered as the GET route would,
  // and an Agent the demo does not have is an answer about that Agent (`absent`), never a
  // failure of the batch.
  .post("/api/projects/:projectId/sessions/batch", ({ store, body }): SessionsBatchResponse => {
    const requests = record(body).requests;
    if (!Array.isArray(requests)) fail(400, "bad_request", "requests must be an array.");
    const results = requests.map((entry): SessionBatchResult => {
      const ask = record(entry);
      const agentId = str(ask.agentId);
      if (!store.f.agents.some((a) => a.agentId === agentId)) {
        return { agentId, ok: false, reason: "absent" };
      }
      const before = record(ask.before);
      const page = listPage(store, agentId, {
        ownOnly: ask.excludeOrg === true,
        activity: ask.order === "activity",
        category: (ask.category as SessionCategory | undefined) ?? null,
        group: typeof ask.workspaceGroup === "string" ? ask.workspaceGroup : null,
        counts: ask.withCounts === true,
        before:
          ask.before === undefined
            ? null
            : { lastActiveAt: str(before.lastActiveAt), sessionId: str(before.sessionId) },
        limit: Number(ask.limit),
        offset: Number(ask.offset) || 0,
      });
      return { agentId, ok: true, ...page };
    });
    return { results };
  })
  // The sidebar's "delete workspace": every active, own row of one Workspace group is archived.
  .get("/api/projects/:projectId/sessions/archive", ({ store, query }): SessionsArchiveCount => {
    const group = query.get("workspaceGroup") ?? "";
    const rows = store.f.sessions.filter(
      (row) =>
        categoryOf(row) === "active" &&
        !isOrgRow(row) &&
        (group === "temp" ? isTemp(row.workspace) : row.workspace === group),
    );
    const waiting = rows.filter((row) => row.pendingApprovalCount > 0);
    const running = rows.filter((row) => row.status !== "idle" && !waiting.includes(row));
    return {
      count: rows.length,
      running: running.length,
      waiting: waiting.length,
      asOf: new Date().toISOString(),
    };
  })
  .post("/api/projects/:projectId/sessions/archive", ({ store, body }): SessionsArchiveResponse => {
    const group = record(body).workspaceGroup;
    if (typeof group !== "string" || group.trim() === "") {
      fail(400, "bad_request", "workspaceGroup must be a non-empty string.");
    }
    let done = 0;
    for (const row of store.f.sessions) {
      if (categoryOf(row) !== "active" || isOrgRow(row)) continue;
      if (group === "temp" ? !isTemp(row.workspace) : row.workspace !== group) continue;
      store.patchSession(row.sessionId, { archived: true });
      done += 1;
    }
    return { done };
  })
  .get("/api/projects/:projectId/dirs", ({ store, query }): DirListResponse => {
    const path = query.get("path") || "/home/demo";
    const listing = store.f.dirs[path] ?? { path, parent: "/home/demo", entries: [] };
    // The home request that builds the finder's sidebar also carries the machine's own places,
    // as the server's does: a Linux machine's root and one mounted disk.
    if (query.get("path") || query.get("places") !== "1") return listing;
    return {
      ...listing,
      platform: "linux",
      standardFolders: {},
      locations: [
        { path: "/", kind: "root" },
        { path: "/mnt/data", kind: "volume", label: "data" },
      ],
    };
  })
  .get(
    "/api/projects/:projectId/machines/:machineId/dirs",
    ({ store, params, query }): DirListResponse => {
      // Listed over ssh, as the server does: a machine ssh cannot reach answers as its route does.
      if (store.sshDown(params.machineId!)) {
        fail(
          404,
          "dir_not_found",
          "That machine could not be reached, or that directory does not exist on it.",
        );
      }
      const path = query.get("path") || "/home/demo";
      return store.f.dirs[path] ?? { path, parent: "/home/demo", entries: [] };
    },
  )
  // Only the desktop app's own window may ask macOS for a folder, and the gallery is not one.
  .post("/api/projects/:projectId/dirs/access", () =>
    fail(
      403,
      "desktop_shell_only",
      "Asking macOS for a folder is available from the desktop app's own window.",
    ),
  )
  .get("/api/projects/:projectId/dir-skills", ({ query }): DirectorySkillsResponse => ({
    path: query.get("path") ?? "",
    skills: [],
  }))
  .post("/api/projects/:projectId/agents/:agentId/sessions", (ctx): unknown => {
    const agent = agentOf(ctx);
    const body = record(ctx.body) as Partial<SessionInfo>;
    const session = ctx.store.createSession(agent.agentId, body);
    return json({ session } satisfies SessionCreateResponse, 201);
  })
  .post("/api/sessions/:sessionId/fork", ({ store, params }): unknown => {
    const source = store.session(params.sessionId!);
    if (!source) notFound("Session");
    const session = store.createSession(source.agentId, {
      ...(source.title ? { title: `${source.title} (fork)` } : {}),
      workspace: source.workspace,
    });
    return json({ session } satisfies SessionForkResponse, 201);
  })
  .get("/api/sessions/:sessionId", ({ store, params }): SessionResponse => {
    const session = store.session(params.sessionId!);
    if (!session) notFound("Session");
    return {
      session: {
        ...session,
        tracePath: `/home/demo/.penguin/data/traces/${session.sessionId}/001.jsonl`,
      },
    };
  })
  .patch("/api/sessions/:sessionId", ({ store, params, body }): SessionResponse => {
    const session = store.patchSession(params.sessionId!, record(body) as Partial<SessionInfo>);
    if (!session) notFound("Session");
    return { session };
  })
  .delete("/api/sessions/:sessionId", ({ store, params }) => {
    if (!store.deleteSession(params.sessionId!)) notFound("Session");
    return empty();
  });

// ---------------------------------------------------------------------------------------------
// The archive page: the demo's archived rows, grouped by Workspace under the one Project
// ---------------------------------------------------------------------------------------------

/** The archived rows a query matches, as the server lists them: the user's own, newest activity first. */
function archivedRows(store: DemoStore, query: URLSearchParams): SessionInfo[] {
  const q = (query.get("q") ?? "").trim().toLowerCase();
  const source = query.get("source");
  const projectId = query.get("projectId");
  const workspace = query.get("workspace");
  return store.f.sessions
    .filter(
      (s) =>
        categoryOf(s) === "archived" &&
        !isOrgRow(s) &&
        (projectId === null || s.projectId === projectId) &&
        (source === null ||
          (source === "user"
            ? s.source === undefined || s.source === "user"
            : s.source === source)) &&
        (q === "" || (s.title ?? "").toLowerCase().includes(q)) &&
        (workspace === null ||
          (workspace === "temp" ? isTemp(s.workspace) : s.workspace === workspace)),
    )
    .sort(byActivity);
}

/** The ids a batch names, or every archived row its filter matches but the ones it excludes. */
function batchIds(store: DemoStore, body: unknown): string[] {
  const b = record(body);
  if (Array.isArray(b.sessionIds)) return b.sessionIds.filter((id) => typeof id === "string");
  const filter = record(b.filter);
  const params = new URLSearchParams();
  for (const key of ["q", "source", "projectId", "workspace"]) {
    if (typeof filter[key] === "string") params.set(key, filter[key] as string);
  }
  const excluded = new Set(Array.isArray(filter.exclude) ? filter.exclude : []);
  return archivedRows(store, params)
    .map((s) => s.sessionId)
    .filter((id) => !excluded.has(id));
}

router
  .get("/api/me/archived-sessions/groups", ({ store, query }): ArchivedSessionGroupsResponse => {
    // The demo runs on no machine: the machines' side of the archive holds nothing.
    if (query.get("servers") === "machines") {
      return { groups: [], total: 0, asOf: new Date().toISOString() };
    }
    const groups = new Map<string, ArchivedSessionGroup>();
    const rows = archivedRows(store, query);
    for (const row of rows) {
      const workspace = isTemp(row.workspace) ? "temp" : row.workspace;
      const key = `${row.projectId}\0${workspace}`;
      const group = groups.get(key);
      if (group !== undefined) group.count += 1;
      else {
        groups.set(key, {
          projectId: row.projectId,
          projectName: store.f.project.name ?? row.projectId,
          workspace,
          count: 1,
          latest: row.lastActiveAt,
        });
      }
    }
    return { groups: [...groups.values()], total: rows.length, asOf: new Date().toISOString() };
  })
  .get("/api/me/archived-sessions", ({ store, query }): ArchivedSessionsResponse => {
    const rows = archivedRows(store, query);
    const before = query.get("before");
    const comma = before?.indexOf(",") ?? -1;
    const below =
      before === null || comma < 0
        ? rows
        : rows.filter(
            (s) =>
              byActivity(s, {
                lastActiveAt: before.slice(0, comma),
                sessionId: before.slice(comma + 1),
              }) > 0,
          );
    const limit = Number(query.get("limit")) || 10;
    return { sessions: below.slice(0, limit), hasMore: below.length > limit };
  })
  .post("/api/me/archived-sessions/unarchive", ({ store, body }): ArchivedSessionsBatchResponse => {
    let done = 0;
    for (const id of batchIds(store, body)) {
      const row = store.session(id);
      if (row === undefined || categoryOf(row) !== "archived") continue;
      store.patchSession(id, { archived: false });
      done += 1;
    }
    return { done, missing: [] };
  })
  .post("/api/me/archived-sessions/delete", ({ store, body }): ArchivedSessionsBatchResponse => {
    let done = 0;
    for (const id of batchIds(store, body)) {
      // The Storage page lists conversations of Projects the demo store does not hold.
      if (store.deleteSession(id) || forgetStorageSession(store, id)) done += 1;
    }
    return { done, missing: [] };
  });

// ---------------------------------------------------------------------------------------------
// Storage (Settings › Storage): the demo's data root, its cleanup and its conversations by size
// ---------------------------------------------------------------------------------------------

router
  .get("/api/me/storage", ({ store }): StorageUsage => storageUsage(store))
  .post("/api/me/storage/refresh", ({ store }): StorageUsage => refreshStorage(store))
  .get("/api/me/storage/freeable", ({ store }): StorageFreeable => storageFreeable(store))
  .get("/api/me/storage/cleanup", ({ store, query }): StorageCleanupReview => {
    const days = Number(query.get("olderThanDays") ?? 7);
    return cleanupReview(store, Number.isInteger(days) && days >= 1 && days <= 3650 ? days : 7);
  })
  .post("/api/me/storage/cleanup", ({ store, body }): StorageCleanupResult => {
    const items = record(body).items;
    return runCleanup(
      store,
      Array.isArray(items) ? items.filter((id) => typeof id === "string") : [],
    );
  })
  .get("/api/me/storage/sessions", ({ store, query }): StorageSessionsResponse =>
    storageSessions(store, query),
  )
  // The demo is not the desktop shell: there is no file manager to show a folder in.
  .post("/api/me/storage/reveal", () =>
    fail(404, "not_desktop", "Only the desktop shell can show a folder."),
  );

// ---------------------------------------------------------------------------------------------
// Backup & move (Settings › Server): a restore's plan and calls against the demo's store, all
// under the backup plugin's `/api/admin/backup` (backup-demo.ts); a backup's download needs a data
// root, which the demo does not have
// ---------------------------------------------------------------------------------------------

router
  .get("/api/admin/backup/:part", () => notFound("Backup file"))
  .post("/api/admin/backup/restore/plan", ({ store, body }) => restorePlan(store, record(body)))
  .post("/api/admin/backup/restore/projects", ({ body }) => restoredProject(record(body)))
  .post("/api/admin/backup/restore/agent-state", ({ body }) => restoredAgent(record(body)))
  .post("/api/admin/backup/restore/traces", ({ body }) => restoredTraces(record(body)));

// ---------------------------------------------------------------------------------------------
// Task Manager (a plugin's page, `GET /api/me/tasks`): the tree of what runs right now, as the
// demo's demonstration of it (tasks-demo.ts) — the demo store records no page sources
// ---------------------------------------------------------------------------------------------

router
  .get("/api/me/tasks", ({ store }): TaskTreeResponse => taskTree(store))
  .post("/api/me/tasks/sessions/:sessionId/kill", () => empty())
  .post("/api/me/tasks/sessions/:sessionId/processes/:processId/signal", () => empty());

// ---------------------------------------------------------------------------------------------
// Messaging bindings: nothing bound in the demo; every write needs a platform behind it
// ---------------------------------------------------------------------------------------------

router.get("/api/sessions/:sessionId/messaging", (): MessagingBindingsResponse => ({
  bindings: [],
}));
for (const channel of MESSAGING_CHANNELS) {
  router
    .put(`/api/sessions/:sessionId/messaging/${channel}`, () =>
      readOnly("save a messaging binding"),
    )
    .post(`/api/sessions/:sessionId/messaging/${channel}/test`, () =>
      readOnly("test a messaging binding"),
    );
}
router
  .post("/api/sessions/:sessionId/messaging/:channel/state", () =>
    readOnly("connect a messaging channel"),
  )
  .post("/api/sessions/:sessionId/messaging/:channel/test-message", () =>
    readOnly("send a test message"),
  )
  .post("/api/sessions/:sessionId/messaging/qq/scan", () => readOnly("start a QQ scan"))
  .post("/api/sessions/:sessionId/messaging/qq/scan/poll", () => readOnly("poll a QQ scan"))
  .post("/api/sessions/:sessionId/messaging/qq/scan/cancel", () => empty())
  .post("/api/sessions/:sessionId/messaging/wechat/scan", () => readOnly("start a WeChat scan"))
  .post("/api/sessions/:sessionId/messaging/wechat/scan/poll", () => readOnly("poll a WeChat scan"))
  .post("/api/sessions/:sessionId/messaging/wechat/scan/verify", () => empty())
  .post("/api/sessions/:sessionId/messaging/wechat/scan/cancel", () => empty());
// Nothing in the demo holds a bot, and the demo's machines have nothing to be asked.
router.get(
  "/api/projects/:projectId/messaging/account-holders",
  (): MessagingAccountHoldersResponse => ({ holders: [], unreachable: [] }),
);

// ---------------------------------------------------------------------------------------------
// Messages, tasks, approvals, the run
// ---------------------------------------------------------------------------------------------

const transcriptOf = ({ store, params }: Ctx) => {
  const transcript = store.transcript(params.sessionId!);
  if (!transcript) notFound("Session");
  return transcript;
};

router
  .get("/api/sessions/:sessionId/messages", (ctx): MessagesResponse => {
    const transcript = transcriptOf(ctx);
    const live = ctx.store.liveTail(ctx.params.sessionId!);
    const windowed = ctx.query.has("tailLimit") || ctx.query.has("before");
    const before = ctx.query.get("before");
    const messages = before === null ? transcript.history : [];
    return {
      messages,
      ...(live && before === null ? { live } : {}),
      ...(windowed
        ? {
            page: {
              earlierTurns: 0,
              // The mock's transcripts are plain prompt-and-answer Tasks: one per user prompt.
              units: messages.filter(
                (m) =>
                  m.type === "model_msg" &&
                  (m.payload as { type?: string; role?: string }).type === "text" &&
                  (m.payload as { role?: string }).role === "user",
              ).length,
              prior: {
                subagentTokens: 0,
                elapsedMs: 0,
                apiMs: 0,
                toolMs: 0,
                sessionTokens: 0,
                contextTokens: 0,
              },
            },
          }
        : {}),
    };
  })
  // The demo answers every message at once, so none is ever asked after: it has kept no keys.
  .get("/api/sessions/:sessionId/sent/:messageKey", ({ store, params }): SentMessageResponse => {
    if (!store.session(params.sessionId!)) notFound("Session");
    return { keptMs: 0 };
  })
  .post("/api/sessions/:sessionId/tasks", ({ store, params, body }): unknown => {
    const sessionId = params.sessionId!;
    const row = store.session(sessionId);
    if (!row) notFound("Session");
    const input = record(body).input;
    const text = Array.isArray(input)
      ? input
          .map((part) =>
            typeof part === "object" && part !== null && "text" in part
              ? str((part as { text: unknown }).text)
              : "",
          )
          .filter((t) => t !== "")
          .join("\n")
      : "";
    // Interrupt, then send: the demo run stops the way Stop stops it, and the task starts.
    if (row.status !== "idle" && record(body).interrupt === true) store.abort(sessionId);
    if (row.status !== "idle") {
      if (record(body).queueIfBusy === true) {
        row.pendingFollowUpCount += 1;
        return json({ sessionId, queued: true } satisfies TaskCreateResponse, 202);
      }
      fail(409, "session_busy", "A Task is already running.");
    }
    store.startTask(sessionId, text || "…");
    return json({ sessionId } satisfies TaskCreateResponse, 202);
  })
  .get("/api/sessions/:sessionId/goal", (): GoalResponse => ({ goal: null }))
  // The Agent API's approvals resource on the cookie door, which the API tab's Try it reads
  // through the SDK: the demo's runs decide their calls themselves, so a look with `wait` holds a
  // moment, as the server's would, and finds nothing.
  .get("/api/sessions/:sessionId/approvals", async ({ query }): Promise<ApprovalsResponse> => {
    if (query.get("wait") !== null) await new Promise((resolve) => setTimeout(resolve, 1000));
    return { approvals: [] };
  })
  .post("/api/sessions/:sessionId/approvals/:toolCallId", ({ store, params, body }) => {
    const decision = record(body).decision === "deny" ? "deny" : "allow";
    if (!store.decide(params.sessionId!, params.toolCallId!, decision)) {
      fail(404, "approval_not_found", "No approval is pending for that call.");
    }
    return empty();
  })
  .post("/api/sessions/:sessionId/tool-calls/:toolCallId/background", ({ store, params }) => {
    if (!store.detachToolCall(params.sessionId!, params.toolCallId!)) {
      fail(404, "tool_call_not_found", "That call is not executing.");
    }
    return empty();
  })
  .post("/api/sessions/:sessionId/abort", ({ store, params }) => {
    store.abort(params.sessionId!);
    return empty();
  })
  .post("/api/sessions/:sessionId/retry-now", (): RetryNowResponse => ({ skipped: false }))
  // No scripted run ever fails here: a Retry resends the turn a stop left held, or is refused.
  .post("/api/sessions/:sessionId/retry", ({ store, params }): unknown => {
    const sessionId = params.sessionId!;
    if (!store.session(sessionId)) notFound("Session");
    if (!store.retryTask(sessionId)) fail(409, "nothing_to_retry", "There is nothing to retry.");
    return json({ sessionId, queued: false } satisfies TaskCreateResponse, 202);
  })
  .get("/api/sessions/:sessionId/processes", ({ store, params }): SessionProcessesResponse => {
    const row = store.session(params.sessionId!);
    return {
      processes: row?.backgroundTasks?.processes
        ? [
            {
              processId: "proc-links",
              pid: 48_112,
              cmd: "node scripts/check-links.mjs --all",
              cwd: IDS.workspace,
              startedAt: row.lastActiveAt,
              running: true,
            },
          ]
        : [],
    };
  })
  .post("/api/sessions/:sessionId/processes/:processId/kill", ({ store, params }) => {
    const row = store.session(params.sessionId!);
    if (row) delete row.backgroundTasks;
    return empty();
  })
  .delete("/api/sessions/:sessionId/processes/:processId", () => empty())
  .post("/api/sessions/:sessionId/steer", ({ store, params }) => {
    const row = store.session(params.sessionId!);
    if (!row || row.status === "idle") fail(409, "not_running", "No Task is running.");
    return empty(202);
  })
  .get("/api/sessions/:sessionId/subagents", (ctx) => {
    const history = transcriptOf(ctx).history;
    const children = new Map<
      string,
      {
        sessionId: string;
        agentId: string | null;
        spawnedAt: string;
        title: string | null;
        turnKey: string;
        position: string;
      }
    >();
    let turn: string | undefined;
    history.forEach((entry, i) => {
      if (!entry.origin?.length && payloadOf(entry)?.type === "task_begin") turn = String(i);
      if (entry.type !== "session_meta" || entry.origin?.length !== 1) return;
      const id = entry.origin[0]!;
      if (children.has(id)) return;
      const row = ctx.store.session(id);
      turn ??= String(i);
      children.set(id, {
        sessionId: id,
        agentId: row?.agentId ?? null,
        title: row?.title ?? null,
        spawnedAt: entry.timestamp,
        turnKey: turn,
        position: String(i),
      });
    });
    const ordered = [...children.values()].reverse();
    const before = ctx.query.get("before");
    const start = before === null ? 0 : ordered.findIndex((child) => child.position === before) + 1;
    if (before !== null && start === 0) fail(400, "bad_request", "Unknown cursor");
    const limit = Math.max(1, Number(ctx.query.get("limit")) || 32);
    const page = ordered.slice(start, start + limit);
    return {
      // Each child's running state from its own records, as the server derives it.
      items: page.map(({ position: _, ...item }) => ({
        ...item,
        ...taskRunState(
          history
            .filter((entry) => entry.origin?.length === 1 && entry.origin[0] === item.sessionId)
            .map(({ origin: _origin, ...entry }) => entry),
        ),
      })),
      nextCursor: start + page.length < ordered.length ? page.at(-1)!.position : null,
    };
  })
  .post(
    "/api/sessions/:sessionId/subagents/:childSessionId/message",
    (): SubagentMessageResponse => ({
      outcome: "steered",
    }),
  )
  .post("/api/sessions/:sessionId/subagents/:childSessionId/abort", () => empty())
  // Each message to the demo is answered at once, so nobody has to ask what became of one.
  .get("/api/sessions/:sessionId/sent/:messageKey", () => ({ keptMs: 0 }))
  // No demo run hands a message back, so there is none to read.
  .get("/api/sessions/:sessionId/steer/:steerId", () =>
    fail(409, "not_pending", "This message is no longer waiting for the composer."),
  )
  .delete("/api/sessions/:sessionId/steer/:steerId", () =>
    fail(409, "not_pending", "Already delivered."),
  )
  // Every answer of the demo arrives, so no message is ever asked after.
  .get("/api/sessions/:sessionId/sent/:messageKey", () => ({ keptMs: 0 }))
  .delete("/api/sessions/:sessionId/follow-ups/:followUpId", () =>
    fail(409, "follow_up_started", "Already started."),
  )
  // The demo never holds a queued message, so there is nothing to interrupt with.
  .post("/api/sessions/:sessionId/interrupt", () =>
    fail(409, "not_pending", "This steering message was already delivered to the model."),
  )
  .post("/api/sessions/:sessionId/compact", ({ store, params }): unknown => {
    const sessionId = params.sessionId!;
    if (!store.session(sessionId)) notFound("Session");
    return json({ sessionId } satisfies TaskCreateResponse, 202);
  })
  // In-session model switch. The demo answers the way the server does for a Session that
  // never ran: the row moves inside the request (200 with the Session), so the picker works
  // without a compaction to stream.
  .post("/api/sessions/:sessionId/switch-model", ({ store, params, body }): SessionResponse => {
    const to = record(body);
    const session = store.patchSession(params.sessionId!, {
      ...(typeof to.provider === "string" ? { provider: to.provider } : {}),
      ...(typeof to.modelId === "string" ? { modelId: to.modelId } : {}),
    });
    if (!session) notFound("Session");
    return { session };
  })
  .get("/api/sessions/:sessionId/context", ({ store }): SessionContextResponse => store.f.context);

// ---------------------------------------------------------------------------------------------
// Traces
// ---------------------------------------------------------------------------------------------

/** What the server derives from a Trace file, derived here from the transcript the same way. */
function analyze(history: readonly AmspRecord[]): TraceAnalysisResponse {
  const ms = (m: AmspRecord) => Date.parse(m.timestamp);
  const requests: TraceAnalysisResponse["requests"] = [];
  const tasks: TraceAnalysisResponse["tasks"] = [];
  const toolCalls: TraceAnalysisResponse["toolCalls"] = [];
  const modelSegments: TraceAnalysisResponse["modelSegments"] = [];
  const toolSpans: TraceAnalysisResponse["toolSpans"] = [];
  const usageTrend: TraceAnalysisResponse["usageTrend"] = [];
  let taskIndex = -1;
  let openRequest: (typeof requests)[number] | null = null;
  let previous: AmspRecord | null = null;
  /** A `task_begin` waiting for the turn its input opens: it heads that turn's rows. */
  let heldTaskBegin: number | null = null;
  /** Each round's starting user text, labelled once all are known (distinctPromptLabels). */
  const promptTexts: string[] = [];
  const calls = new Map<string, { index: number; span: (typeof toolSpans)[number] }>();
  history.forEach((message, i) => {
    const p = payloadOf(message);
    if (p === null) {
      // The session_meta record opens the file: it belongs to no turn and times nothing.
      previous = message;
      return;
    }
    // Task records time nothing, as on the server: a task_begin heads the turn its input opens,
    // a task_end closes the rows of the turn it ends.
    if (p.type === "task_begin") {
      heldTaskBegin ??= i;
      return;
    }
    if (p.type === "task_end") {
      const last = tasks[tasks.length - 1];
      if (last) last.messageTo = i;
      return;
    }
    if (p.type === "text" && p.role === "user") {
      taskIndex += 1;
      // A round's navigator label comes from this text, as the server derives it (marker blocks,
      // attachment lines and a subagent prompt's caller line skipped, inline Markdown read as
      // text, equal labels told apart), once every round's text is in.
      promptTexts.push(p.text);
      tasks.push({
        taskIndex,
        messageFrom: heldTaskBegin ?? i,
        messageTo: i,
        startTs: "",
        endTs: message.timestamp,
        tokens: { cacheRead: 0, cacheWrite: 0, output: 0 },
        llmMs: 0,
        toolMs: 0,
      });
      heldTaskBegin = null;
    }
    const task = tasks[tasks.length - 1];
    if (task) {
      task.messageTo = i;
      task.endTs = message.timestamp;
    }
    if (p.type === "request_begin") {
      openRequest = {
        beginTs: message.timestamp,
        taskIndex: Math.max(taskIndex, 0),
        ...(p.thinking_level !== undefined ? { thinkingLevel: p.thinking_level } : {}),
      };
      requests.push(openRequest);
      if (task && task.startTs === "") task.startTs = message.timestamp;
    } else if (p.type === "request_end" && openRequest) {
      const duration = ms(message) - Date.parse(openRequest.beginTs);
      openRequest.endTs = message.timestamp;
      openRequest.durationMs = duration;
      openRequest.activeMs = duration;
      openRequest.status = p.status;
      if (task) task.llmMs += duration;
      openRequest = null;
    } else if (
      p.type === "thinking" ||
      (p.type === "text" && p.role === "assistant") ||
      p.type === "tool_call"
    ) {
      const kind = p.type === "thinking" ? "thinking" : p.type === "text" ? "text" : "tool_call";
      modelSegments.push({
        kind,
        startTs: previous ? previous.timestamp : message.timestamp,
        endTs: message.timestamp,
        taskIndex: Math.max(taskIndex, 0),
        ...(p.type === "tool_call" ? { toolCallId: p.tool_call_id, name: p.name } : {}),
      });
      if (p.type === "tool_call") {
        const span = {
          toolCallId: p.tool_call_id,
          name: p.name,
          callTs: message.timestamp,
          taskIndex: Math.max(taskIndex, 0),
        };
        toolSpans.push(span);
        calls.set(p.tool_call_id, { index: toolCalls.length, span });
        toolCalls.push({ toolCallId: p.tool_call_id, name: p.name, startTs: message.timestamp });
      }
    } else if (p.type === "tool_call_output") {
      const call = calls.get(p.tool_call_id);
      if (call) {
        const started = Date.parse(call.span.callTs);
        call.span.outputTs = message.timestamp;
        call.span.status = p.status ?? "completed";
        const entry = toolCalls[call.index]!;
        entry.endTs = message.timestamp;
        entry.durationMs = ms(message) - started;
        entry.status = p.status ?? "completed";
        if (task) task.toolMs += ms(message) - started;
      }
    } else if (p.type === "approval_decision") {
      const call = calls.get(p.tool_call_id);
      if (call) {
        call.span.approvalTs = message.timestamp;
        call.span.decision = p.decision;
      }
    } else if (p.type === "token_usage") {
      usageTrend.push({
        ts: message.timestamp,
        requestTotal: p.request.total,
        sessionTotal: p.session.total,
      });
      if (task) {
        task.tokens = {
          cacheRead: p.request.cache_read,
          cacheWrite: p.request.cache_write,
          output: p.request.output,
        };
        task.context = { ...task.tokens };
        task.cost = costOf({ ...task.tokens, provider: "deepseek" });
      }
    }
    previous = message;
  });
  distinctPromptLabels(promptTexts).forEach((label, i) => {
    if (label !== null) tasks[i]!.prompt = label;
  });
  const elapsedMs = tasks.reduce(
    (sum, t) => sum + (t.startTs ? Math.max(0, Date.parse(t.endTs) - Date.parse(t.startTs)) : 0),
    0,
  );
  // The context ring's bound, read off the file's head session_meta as the server does.
  const head = history.find((m) => m.type === "session_meta")?.payload;
  const contextWindow =
    head !== undefined && "model_context_window" in head ? head.model_context_window : undefined;
  return {
    elapsedMs,
    ...(contextWindow !== undefined ? { modelContextWindow: contextWindow } : {}),
    apiMs: tasks.reduce((sum, t) => sum + t.llmMs, 0),
    toolMs: tasks.reduce((sum, t) => sum + t.toolMs, 0),
    cost: tasks.reduce((sum, t) => sum + (t.cost ?? 0), 0),
    requests,
    tasks,
    toolCalls,
    modelSegments,
    toolSpans,
    otherSpans: [],
    reconnectCount: 0,
    compactionCount: 0,
    usageTrend,
  };
}

const traceFile = (ctx: Ctx, sessionId: string) => {
  const transcript = ctx.store.transcript(sessionId);
  const row = ctx.store.session(sessionId);
  if (!transcript || !row) notFound("Trace");
  return { transcript, row };
};

const traceEvents = (ctx: Ctx, sessionId: string): TraceEventsResponse => {
  const { transcript } = traceFile(ctx, sessionId);
  const offset = Number(ctx.query.get("offset")) || 0;
  const limit = Number(ctx.query.get("limit")) || 200;
  return {
    events: transcript.history.slice(offset, offset + limit),
    offset,
    limit,
    total: transcript.history.length,
  };
};

const traceJsonl = (ctx: Ctx, sessionId: string) =>
  raw(
    traceFile(ctx, sessionId)
      .transcript.history.map((m) => JSON.stringify(m))
      .join("\n"),
    {
      "content-type": "application/x-ndjson",
      "content-disposition": `attachment; filename="${sessionId}-001.jsonl"`,
    },
  );

router
  .get("/api/sessions/:sessionId/traces", (ctx): SessionTracesResponse => {
    const { transcript, row } = traceFile(ctx, ctx.params.sessionId!);
    return {
      files: [
        {
          index: 1,
          date: dayKey(Date.parse(row.createdAt)),
          sizeBytes: JSON.stringify(transcript.history).length,
          mtime: row.lastActiveAt,
        },
      ],
    };
  })
  .get("/api/sessions/:sessionId/traces/:index", (ctx) => traceEvents(ctx, ctx.params.sessionId!))
  .get("/api/sessions/:sessionId/traces/:index/analysis", (ctx): TraceAnalysisResponse =>
    analyze(traceFile(ctx, ctx.params.sessionId!).transcript.history),
  )
  .get("/api/projects/:projectId/agents/:agentId/traces/:sessionId/:index", (ctx) =>
    traceEvents(ctx, ctx.params.sessionId!),
  )
  .get(
    "/api/projects/:projectId/agents/:agentId/traces/:sessionId/:index/analysis",
    (ctx): TraceAnalysisResponse =>
      analyze(traceFile(ctx, ctx.params.sessionId!).transcript.history),
  )
  .get("/api/projects/:projectId/agents/:agentId/traces/:sessionId/:index/download", (ctx) =>
    traceJsonl(ctx, ctx.params.sessionId!),
  )
  .post("/api/projects/:projectId/agents/:agentId/traces/import", (): unknown =>
    json(
      { sessionId: "s-imported", index: 1, date: dayKey(Date.now()) } satisfies TraceImportResponse,
      201,
    ),
  );

// ---------------------------------------------------------------------------------------------
// Usage
// ---------------------------------------------------------------------------------------------

function filterUsage(store: DemoStore, query: URLSearchParams, withModel: boolean): UsageDay[] {
  const from = query.get("from");
  const to = query.get("to");
  const agentId = query.get("agentId");
  const provider = query.get("provider");
  const modelId = query.get("modelId");
  return store.f.usage.filter(
    (day) =>
      (!from || day.date >= from) &&
      (!to || day.date <= to) &&
      (!agentId || day.agentId === agentId) &&
      (!withModel || !provider || (day.provider === provider && day.modelId === modelId)),
  );
}

/**
 * The error rows a usage read covers, as the server's error filter picks them: the date range
 * (and a trailing window's instants) and the Agent, never the model (an HTTP or process error
 * has no model). An Agent filter leaves out the unattributed rows.
 */
function filterUsageErrors(store: DemoStore, query: URLSearchParams): UsageErrorFixture[] {
  const from = query.get("from");
  const to = query.get("to");
  const fromTs = query.get("fromTs");
  const toTs = query.get("toTs");
  const agentId = query.get("agentId");
  return store.f.usageErrors.filter((e) => {
    const date = dayKey(Date.parse(e.ts));
    return (
      (!from || date >= from) &&
      (!to || date <= to) &&
      (!fromTs || e.ts >= fromTs) &&
      (!toTs || e.ts <= toTs) &&
      (!agentId || e.agentId === agentId)
    );
  });
}

/** An error fixture as the wire carries it: the mock-only attribution stays behind. */
const errorItem = ({ agentId: _agentId, ...item }: UsageErrorFixture): UsageErrorItem => item;

/** A day's Tokens as the Token figures count them: a tool request's are not (see UsageDay.purpose). */
const chatTokens = (d: UsageDay): number =>
  d.purpose === undefined ? d.cacheRead + d.cacheWrite + d.output : 0;

const bucket = (day: UsageDay[]): UsageResponse["summary"]["today"] => {
  const tools = day.filter((d) => d.purpose !== undefined);
  return {
    total: day.reduce((s, d) => s + chatTokens(d), 0),
    requests: day.reduce((s, d) => s + d.requests, 0),
    cost: day.reduce((s, d) => s + costOf(d), 0),
    hasUncosted: false,
    toolRequests: tools.reduce((s, d) => s + d.requests, 0),
    toolCost: tools.length > 0 ? tools.reduce((s, d) => s + costOf(d), 0) : null,
  };
};

/** The tool requests by purpose, costliest first. */
function toolRows(days: UsageDay[]): UsageResponse["tools"] {
  const rows = new Map<string, UsageResponse["tools"][number]>();
  for (const d of days) {
    if (d.purpose === undefined) continue;
    const row = rows.get(d.purpose) ?? {
      purpose: d.purpose,
      requests: 0,
      cost: 0,
      hasUncosted: false,
    };
    row.requests += d.requests;
    row.cost = (row.cost ?? 0) + costOf(d);
    rows.set(d.purpose, row);
  }
  return [...rows.values()].sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0));
}

/** A query with its date range taken out: the summary's today / last-7-days cards pick their own dates. */
function withoutRange(query: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(query);
  for (const key of ["from", "to", "fromTs", "toTs"]) next.delete(key);
  return next;
}

/** Descending by total requests (the server's per-entity series order). */
const byRequests = (a: { requests: number[] }, b: { requests: number[] }) =>
  b.requests.reduce((s, n) => s + n, 0) - a.requests.reduce((s, n) => s + n, 0);

/** Every model the Project has used, by provider then id, whatever the filters (the server's distinctModels). */
function projectModels(store: DemoStore): UsageResponse["models"] {
  const refs = new Map<string, { provider: string; modelId: string }>();
  for (const d of store.f.usage) refs.set(`${d.provider}\u0000${d.modelId}`, d);
  return [...refs.values()]
    .map(({ provider, modelId }) => ({ provider, modelId }))
    .sort((a, b) =>
      a.provider === b.provider
        ? a.modelId < b.modelId
          ? -1
          : a.modelId > b.modelId
            ? 1
            : 0
        : a.provider < b.provider
          ? -1
          : 1,
    );
}

/** The series bucket a day falls in at a granularity: the day, its ISO week's Monday, or its month. */
function bucketKey(date: string, granularity: UsageGranularity): string {
  if (granularity === "month") return date.slice(0, 7);
  if (granularity === "week") {
    const d = new Date(`${date}T00:00:00Z`);
    const weekday = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - weekday);
    return d.toISOString().slice(0, 10);
  }
  return date;
}

router
  .get("/api/projects/:projectId/usage/errors", ({ store, query }): UsageErrorsPage => {
    const kind = query.get("kind");
    const items = filterUsageErrors(store, query).filter((e) => !kind || e.kind === kind);
    const offset = Number(query.get("offset")) || 0;
    const limit = Number(query.get("limit")) || items.length;
    return {
      items: items.slice(offset, offset + limit).map(errorItem),
      total: items.reduce((n, e) => n + e.count, 0),
      rows: items.length,
    };
  })
  .delete("/api/projects/:projectId/usage/errors", ({ store }): UsageErrorsClearResponse => {
    const deleted = store.f.usageErrors.length;
    store.f.usageErrors = [];
    return { deleted };
  })
  .get("/api/projects/:projectId/usage/model-totals", ({ store }): UsageModelTotals => {
    const totals = new Map<string, UsageModelTotals["totals"][number]>();
    for (const day of store.f.usage) {
      const key = `${day.provider}/${day.modelId}`;
      const entry = totals.get(key) ?? {
        provider: day.provider,
        modelId: day.modelId,
        tokens: 0,
        requests: 0,
      };
      entry.tokens += day.cacheRead + day.cacheWrite + day.output;
      entry.requests += day.requests;
      totals.set(key, entry);
    }
    return { totals: [...totals.values()] };
  })
  .get(
    "/api/projects/:projectId/usage/sessions/:sessionId",
    ({ store, params }): UsageSessionResponse => {
      const sessionId = params.sessionId ?? "";
      const recorded = store.f.usage.filter((day) => day.sessionId === sessionId);
      const days = recorded.length > 0 ? recorded : requestsOf(store, sessionId);
      if (days.length === 0) return { usage: null };
      const usage: NonNullable<UsageSessionResponse["usage"]> = {
        key: sessionId,
        cacheRead: 0,
        cacheWrite: 0,
        output: 0,
        total: 0,
        requests: 0,
        cost: 0,
        hasUncosted: false,
      };
      for (const d of days) {
        usage.cacheRead += d.cacheRead;
        usage.cacheWrite += d.cacheWrite;
        usage.output += d.output;
        usage.total += d.cacheRead + d.cacheWrite + d.output;
        usage.requests += d.requests;
        usage.cost = (usage.cost ?? 0) + costOf(d);
      }
      return { usage };
    },
  )
  .get("/api/projects/:projectId/usage", ({ store, query }): UsageResponse => {
    const groupBy = (query.get("groupBy") ?? "date") as UsageGroupBy;
    const granularity = (query.get("granularity") ?? "day") as UsageGranularity;
    const days = filterUsage(store, query, true);
    // The summary cards honour the Agent and model filters as the server's do (its `win()`):
    // today and the last 7 days on their own dates, the total over the range.
    const scoped = filterUsage(store, new URLSearchParams(withoutRange(query)), true);
    const errorRows = filterUsageErrors(store, query);
    const today = dayKey(store.f.now);
    // Today and the six days before it, as the server's last-7-days card counts them.
    const weekAgo = dayKey(store.f.now - 6 * 86_400_000);
    const keyOf = (d: UsageDay) =>
      groupBy === "date"
        ? d.date
        : groupBy === "agent"
          ? d.agentId
          : groupBy === "model"
            ? d.modelId
            : d.sessionId;
    const groups = new Map<string, UsageResponse["groups"][number]>();
    for (const d of days) {
      const key = keyOf(d);
      const row = groups.get(key) ?? {
        key,
        ...(groupBy === "model" ? { provider: d.provider } : {}),
        cacheRead: 0,
        cacheWrite: 0,
        output: 0,
        total: 0,
        requests: 0,
        cost: 0,
        hasUncosted: false,
      };
      row.cacheRead += d.cacheRead;
      row.cacheWrite += d.cacheWrite;
      row.output += d.output;
      row.total += d.cacheRead + d.cacheWrite + d.output;
      row.requests += d.requests;
      row.cost = (row.cost ?? 0) + costOf(d);
      groups.set(key, row);
    }
    const buckets = new Map<string, UsageResponse["series"][number]>();
    const dates = [...new Set(days.map((d) => d.date))].sort();
    for (const date of dates) {
      const key = bucketKey(date, granularity);
      if (!buckets.has(key)) {
        buckets.set(key, {
          bucket: key,
          cacheRead: 0,
          cacheWrite: 0,
          output: 0,
          total: 0,
          cost: 0,
          requests: 0,
          completed: 0,
          denominator: 0,
        });
      }
    }
    const perAgent = new Map<string, UsageResponse["byAgentSeries"][number]>();
    const perModel = new Map<string, UsageResponse["byModelSeries"][number]>();
    const keys = [...buckets.keys()];
    const zeros = () => keys.map(() => 0);
    for (const d of days) {
      const key = bucketKey(d.date, granularity);
      const point = buckets.get(key)!;
      if (d.purpose === undefined) {
        point.cacheRead += d.cacheRead;
        point.cacheWrite += d.cacheWrite;
        point.output += d.output;
        point.total += d.cacheRead + d.cacheWrite + d.output;
      }
      point.cost = (point.cost ?? 0) + costOf(d);
      point.requests += d.requests;
      point.completed += d.completed;
      point.denominator += d.requests - d.aborted;
      const index = keys.indexOf(key);
      const agent = perAgent.get(d.agentId) ?? {
        agentId: d.agentId,
        requests: zeros(),
        completed: zeros(),
        denominator: zeros(),
        tokens: zeros(),
        cost: keys.map(() => null),
        hasUncosted: false,
      };
      agent.requests[index]! += d.requests;
      agent.completed[index]! += d.completed;
      agent.denominator[index]! += d.requests - d.aborted;
      if (d.purpose === undefined) agent.tokens[index]! += d.cacheRead + d.cacheWrite + d.output;
      agent.cost[index] = (agent.cost[index] ?? 0) + costOf(d);
      perAgent.set(d.agentId, agent);
      const modelKey = `${d.provider}/${d.modelId}`;
      const model = perModel.get(modelKey) ?? {
        provider: d.provider,
        modelId: d.modelId,
        requests: zeros(),
        completed: zeros(),
        denominator: zeros(),
        tokens: zeros(),
        cost: keys.map(() => null),
        hasUncosted: false,
      };
      model.requests[index]! += d.requests;
      model.completed[index]! += d.completed;
      model.denominator[index]! += d.requests - d.aborted;
      if (d.purpose === undefined) model.tokens[index]! += d.cacheRead + d.cacheWrite + d.output;
      model.cost[index] = (model.cost[index] ?? 0) + costOf(d);
      perModel.set(modelKey, model);
    }
    // Counted like the server's error repo (repos/errors.ts): records, not table rows — a row
    // folds `count` records — and the top code is the source · code · kind with the most.
    const unexpected = errorRows
      .filter((e) => e.kind === "unexpected")
      .reduce((n, e) => n + e.count, 0);
    const codeCounts = new Map<
      string,
      { source: string; code: string; kind: string; count: number }
    >();
    for (const e of errorRows) {
      const key = `${e.source}\u0000${e.code}\u0000${e.kind}`;
      const entry = codeCounts.get(key) ?? {
        source: e.source,
        code: e.code,
        kind: e.kind,
        count: 0,
      };
      entry.count += e.count;
      codeCounts.set(key, entry);
    }
    const topCode =
      [...codeCounts.values()].sort(
        (a, b) => b.count - a.count || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0),
      )[0] ?? null;
    return {
      summary: {
        today: bucket(scoped.filter((d) => d.date === today)),
        last7d: bucket(scoped.filter((d) => d.date >= weekAgo)),
        total: bucket(days),
      },
      groupBy,
      groups: [...groups.values()],
      granularity,
      series: keys.map((key) => buckets.get(key)!),
      // Sorted by total requests, descending: the server's contract the charts fold by.
      byAgentSeries: [...perAgent.values()].sort(byRequests),
      byModelSeries: [...perModel.values()].sort(byRequests),
      tools: toolRows(days),
      errors: {
        total: errorRows.reduce((n, e) => n + e.count, 0),
        rows: errorRows.length,
        unexpected,
        topCode,
        recent: errorRows.map(errorItem),
      },
      // Both lists are Project-wide, as the server's are (distinct over the Project, sorted,
      // never filtered): the filter menus and the charts' colour slots read them.
      agentIds: [...new Set(store.f.usage.map((d) => d.agentId))].sort(),
      models: projectModels(store),
    };
  });

// ---------------------------------------------------------------------------------------------
// Workspace files
// ---------------------------------------------------------------------------------------------

const normalizePath = (path: string) => path.replace(/^\.?\/+/, "").replace(/\/+$/, "");

/**
 * The Files panel's operations over the one demo Workspace, for both ways the panel names it: a
 * Session (`/api/sessions/:sessionId/files…`) and a directory (`/api/projects/:projectId/
 * workspace-files…?workspace=`, the new-chat draft's folder). Every scope sees the same files.
 */
const workspaceFiles = {
  list: ({ store, query }: Ctx): WorkspaceFilesResponse => {
    const path = normalizePath(query.get("path") ?? "");
    const entries = store.f.workspace.entries[path];
    if (!entries) notFound("Directory");
    return { path, entries };
  },
  read: ({ store, query }: Ctx) => {
    const path = normalizePath(query.get("path") ?? "");
    const content = store.f.workspace.content[path];
    if (content === undefined) notFound("File");
    const name = path.slice(path.lastIndexOf("/") + 1);
    return raw(content, {
      "content-type": path.endsWith(".json") ? "application/json" : "text/plain; charset=utf-8",
      etag: `"${content.length}-${path.length}"`,
      ...(query.get("download") === "1"
        ? { "content-disposition": `attachment; filename="${name}"` }
        : {}),
    });
  },
  write: ({ store, query, body }: Ctx) => {
    const path = normalizePath(query.get("path") ?? "");
    const data = str(record(body).dataBase64);
    try {
      store.f.workspace.content[path] = decodeURIComponent(escape(atob(data)));
    } catch {
      store.f.workspace.content[path] = "";
    }
    const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    const name = path.slice(path.lastIndexOf("/") + 1);
    const entries = (store.f.workspace.entries[dir] ??= []);
    const size = store.f.workspace.content[path]!.length;
    const existing = entries.find((e) => e.name === name);
    if (existing) {
      existing.sizeBytes = size;
      existing.mtime = new Date().toISOString();
    } else entries.push({ name, kind: "file", sizeBytes: size, mtime: new Date().toISOString() });
    return empty();
  },
  remove: ({ store, query }: Ctx) => {
    const path = normalizePath(query.get("path") ?? "");
    delete store.f.workspace.content[path];
    const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    const name = path.slice(path.lastIndexOf("/") + 1);
    store.f.workspace.entries[dir] = (store.f.workspace.entries[dir] ?? []).filter(
      (e) => e.name !== name,
    );
    return empty();
  },
  reveal: () => fail(404, "not_desktop", "Only the desktop shell can reveal a file."),
  create: ({ store, body }: Ctx) => {
    const { path: named, kind } = record(body);
    const path = normalizePath(str(named));
    if (path === "") fail(400, "bad_request", "path must name the new entry.");
    const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    const name = path.slice(path.lastIndexOf("/") + 1);
    const entries = (store.f.workspace.entries[dir] ??= []);
    if (entries.some((e) => e.name === name))
      fail(409, "target_exists", "Something already exists at this path.");
    const mtime = new Date().toISOString();
    if (kind === "dir") {
      entries.push({ name, kind: "dir", sizeBytes: 0, mtime });
      store.f.workspace.entries[path] ??= [];
    } else {
      entries.push({ name, kind: "file", sizeBytes: 0, mtime });
      store.f.workspace.content[path] = "";
    }
    return empty();
  },
  /** A file moves alone; a folder takes every listing and file under it along. */
  move: ({ store, body }: Ctx) => {
    const { from, to } = record(body);
    const source = normalizePath(str(from));
    const target = normalizePath(str(to));
    const ws = store.f.workspace;
    const folder = ws.entries[source] !== undefined;
    if (!folder && ws.content[source] === undefined) notFound("File");
    if (ws.content[target] !== undefined || ws.entries[target] !== undefined)
      fail(409, "target_exists", "The destination exists.");
    if (folder && target.startsWith(`${source}/`))
      fail(400, "bad_request", "A folder cannot move into itself.");
    const moved = (path: string) =>
      path === source || path.startsWith(`${source}/`)
        ? `${target}${path.slice(source.length)}`
        : path;
    for (const key of Object.keys(ws.content)) {
      const next = moved(key);
      if (next === key) continue;
      ws.content[next] = ws.content[key]!;
      delete ws.content[key];
    }
    for (const key of Object.keys(ws.entries)) {
      const next = moved(key);
      if (next === key) continue;
      ws.entries[next] = ws.entries[key]!;
      delete ws.entries[key];
    }
    const parentOf = (path: string) =>
      path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
    const was = (ws.entries[parentOf(source)] ?? []).find((e) => e.name === nameOf(source));
    ws.entries[parentOf(source)] = (ws.entries[parentOf(source)] ?? []).filter(
      (e) => e.name !== nameOf(source),
    );
    (ws.entries[parentOf(target)] ??= []).push({
      name: nameOf(target),
      kind: folder ? "dir" : "file",
      sizeBytes: was?.sizeBytes ?? 0,
      mtime: new Date().toISOString(),
    });
    return empty();
  },
  search: ({ store, query }: Ctx): WorkspaceSearchResponse => {
    const q = (query.get("q") ?? "").toLowerCase();
    if (q === "") fail(400, "empty_query", "Nothing to search for.");
    const hits: WorkspaceSearchResponse["hits"] = [];
    for (const [dir, entries] of Object.entries(store.f.workspace.entries)) {
      for (const entry of entries) {
        if (entry.name.toLowerCase().includes(q)) {
          hits.push({
            path: dir ? `${dir}/${entry.name}` : entry.name,
            kind: entry.kind,
            sizeBytes: entry.sizeBytes,
            mtime: entry.mtime,
          });
        }
      }
    }
    return { hits, truncated: false };
  },
};

for (const base of ["/api/sessions/:sessionId/files", "/api/projects/:projectId/workspace-files"]) {
  router
    .get(base, workspaceFiles.list)
    .get(`${base}/content`, workspaceFiles.read)
    .put(`${base}/content`, workspaceFiles.write)
    .delete(`${base}/content`, workspaceFiles.remove)
    .post(`${base}/reveal`, workspaceFiles.reveal)
    .post(`${base}/create`, workspaceFiles.create)
    .post(`${base}/move`, workspaceFiles.move)
    .get(`${base}/search`, workspaceFiles.search);
}

router
  // The separate preview origin has no counterpart here: the file is served as the page itself.
  .get("/api/sessions/:sessionId/files/preview-redirect", ({ store, query }) => {
    const path = normalizePath(query.get("path") ?? "");
    const content = store.f.workspace.content[path];
    if (content === undefined) notFound("File");
    return raw(content, {
      "content-type": path.endsWith(".html")
        ? "text/html; charset=utf-8"
        : "text/plain; charset=utf-8",
    });
  })
  .post("/api/sessions/:sessionId/files/stat", ({ store, body }): FilesStatResponse => {
    const paths = record(body).paths;
    return {
      existing: Array.isArray(paths)
        ? paths.filter(
            (p): p is string =>
              typeof p === "string" && store.f.workspace.content[normalizePath(p)] !== undefined,
          )
        : [],
    };
  });

// ---------------------------------------------------------------------------------------------
// Schedules
// ---------------------------------------------------------------------------------------------

const withoutAgent = (item: ProjectSchedulesResponse["schedules"][number]): ScheduleItem => {
  const { agentId, ...rest } = item;
  void agentId;
  return rest;
};

router
  .get("/api/projects/:projectId/agents/:agentId/schedules", (ctx): SchedulesResponse => ({
    schedules: ctx.store.f.schedules
      .filter((s) => s.agentId === agentOf(ctx).agentId)
      .map(withoutAgent),
    invalidFiles: [],
  }))
  .get("/api/projects/:projectId/schedules", ({ store }): ProjectSchedulesResponse => ({
    schedules: store.f.schedules,
    invalidFiles: [],
  }))
  .post("/api/projects/:projectId/agents/:agentId/schedules", (ctx): unknown => {
    const agent = agentOf(ctx);
    const body = record(ctx.body);
    const name = str(body.name, `task-${ctx.store.f.schedules.length + 1}`);
    if (ctx.store.f.schedules.some((s) => s.agentId === agent.agentId && s.name === name)) {
      fail(409, "schedule_exists", "A task with that name exists.");
    }
    const item: ProjectSchedulesResponse["schedules"][number] = {
      agentId: agent.agentId,
      name,
      prompt: str(body.prompt),
      enabled: body.enabled !== false,
      startAt: str(body.startAt, new Date().toISOString()),
      ...(typeof body.period === "string" ? { period: body.period } : {}),
      ...(typeof body.endAt === "string" ? { endAt: body.endAt } : {}),
      ...(typeof body.sessionId === "string" ? { sessionId: body.sessionId } : {}),
      ...(typeof body.workspace === "string" ? { workspace: body.workspace } : {}),
      ...(typeof body.modelId === "string" && typeof body.provider === "string"
        ? { modelId: body.modelId, provider: body.provider }
        : {}),
      status: body.enabled === false ? "disabled" : "active",
      nextFireAt: str(body.startAt, new Date(Date.now() + 3_600_000).toISOString()),
      queued: false,
      creatorUserId: ctx.store.f.user.userId,
    };
    ctx.store.f.schedules.push(item);
    agent.scheduleCount += 1;
    return json(withoutAgent(item), 201);
  })
  .put("/api/projects/:projectId/agents/:agentId/schedules/:name", (ctx): ScheduleItem => {
    const agent = agentOf(ctx);
    const item = ctx.store.f.schedules.find(
      (s) => s.agentId === agent.agentId && s.name === ctx.params.name,
    );
    if (!item) notFound("Scheduled task");
    const body = record(ctx.body);
    Object.assign(item, body);
    item.status = item.enabled ? "active" : "disabled";
    if (item.enabled)
      item.nextFireAt = item.nextFireAt ?? new Date(Date.now() + 3_600_000).toISOString();
    else delete item.nextFireAt;
    return withoutAgent(item);
  })
  .delete("/api/projects/:projectId/agents/:agentId/schedules/:name", (ctx) => {
    const agent = agentOf(ctx);
    const before = ctx.store.f.schedules.length;
    ctx.store.f.schedules = ctx.store.f.schedules.filter(
      (s) => !(s.agentId === agent.agentId && s.name === ctx.params.name),
    );
    if (ctx.store.f.schedules.length === before) notFound("Scheduled task");
    agent.scheduleCount = Math.max(0, agent.scheduleCount - 1);
    return empty();
  });

// ---------------------------------------------------------------------------------------------
// Plugins, skills and hooks
// ---------------------------------------------------------------------------------------------

const installedOf = (ctx: Ctx) => {
  const agent = agentOf(ctx);
  return (ctx.store.f.installed[agent.agentId] ??= { skills: [], hooks: [] });
};

const libraryPlugins = (store: DemoStore) => store.f.library.groups.flatMap((g) => g.plugins);

/** The administrator's ledger of module requests, with how many wait. */
const moduleLedger = (store: DemoStore): PluginModuleRequestsResponse => ({
  requests: store.f.pluginModuleRequests,
  pending: store.f.pluginModuleRequests.filter((r) => r.decision === null).length,
});

router
  .get("/api/plugins", ({ store }): PluginLibraryResponse => store.f.library)
  .get("/api/plugins/registry", ({ store }): PluginIndexResponse => store.f.pluginIndex)
  .get("/api/plugins/market", ({ store }): PluginMarketResponse => store.f.market)
  // The demo installs no languages plugin: every fence is one the bundle carries or plain.
  .get("/api/languages", (): LanguageIndexResponse => ({ languages: [] }))
  .get("/api/plugins/registry/readme", ({ store, query }): PluginReadmeResponse => {
    const name = query.get("name") ?? "";
    return { name, readme: store.f.readmes[name] ?? null };
  })
  // A listed server module's package as a zip: the demo's bytes stand in for the package.
  .get("/api/plugins/registry/archive", ({ store, query }) => {
    const name = query.get("name") ?? "";
    if (!store.f.pluginIndex.plugins.some((e) => e.name === name)) notFound("Plugin");
    return raw("PK\u0003\u0004 demo archive", {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${name.replace(/^@[^/]+\//, "")}.zip"`,
    });
  })
  // A library plugin's own README.md: the demo's plugins ship none unless the store has one.
  .get("/api/plugins/:plugin/readme", ({ store, params }): PluginReadmeResponse => {
    const name = params.plugin!;
    if (!libraryPlugins(store).some((p) => p.name === name)) notFound("Plugin");
    const readme = store.f.readmes[name];
    if (readme === undefined) notFound("README");
    return { name, readme };
  })
  .get("/api/plugins/:plugin/archive", ({ store, params }) => {
    if (!libraryPlugins(store).some((p) => p.name === params.plugin)) notFound("Plugin");
    return raw("PK\u0003\u0004 demo archive", {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${params.plugin!}.zip"`,
    });
  })
  .get("/api/plugins/:plugin/files", ({ store, params }): PluginFilesResponse => {
    const files = store.f.pluginFiles[params.plugin!];
    if (!files) {
      if (!libraryPlugins(store).some((p) => p.name === params.plugin)) notFound("Plugin");
      return { files: {} };
    }
    return { files };
  })
  .get("/api/projects/:projectId/agents/:agentId/plugins", (ctx): AgentPluginsInstallResponse => ({
    skills: installedOf(ctx).skills,
    hooks: installedOf(ctx).hooks,
    mcpServers: mcpServerItems(ctx),
    workbenches: installedOf(ctx).pluginWorkbenches ?? [],
    modules: ctx.store.f.pluginModules,
  }))
  // A plugin's server module asked for by hand: the demo's server runs what is asked of it.
  .post("/api/projects/:projectId/plugins/modules", ({ store, body }): PluginModuleAskResponse => {
    // A member's ask for a package not on the server yet: a waiting request for the admin.
    const asked = record(body).package;
    if (typeof asked === "string" && record(body).plugin === undefined) {
      const plugin = asked.replace(/^@[^/]+\//, "");
      if (!store.f.pluginModuleRequests.some((r) => r.package === asked)) {
        store.f.pluginModuleRequests.push({
          package: asked,
          plugin,
          projectId: IDS.project,
          projectName: null,
          agentId: typeof record(body).agentId === "string" ? str(record(body).agentId) : null,
          requestedBy: store.f.user.userId,
          requestedByName: null,
          requestedAt: new Date(store.f.now).toISOString(),
          decision: null,
          decidedBy: null,
          decidedAt: null,
          via: null,
          builtin: false,
          state: "off",
          onServer: false,
        });
      }
      return { modules: store.f.pluginModules, moduleActions: [{ plugin, action: "requested" }] };
    }
    const name = str(record(body).plugin);
    const plugin = libraryPlugins(store).find((p) => p.name === name);
    if (plugin === undefined) fail(404, "unknown_plugin", `Plugin is not in the library: ${name}`);
    if (plugin.modules !== true) {
      fail(400, "no_server_module", `Plugin ${name} ships no server module.`);
    }
    for (const mod of store.f.pluginModules) {
      if (mod.plugin !== name) continue;
      mod.state = "running";
      mod.listed = true;
    }
    return {
      modules: store.f.pluginModules,
      moduleActions: [{ plugin: name, action: "enabled" }],
    };
  })
  .post("/api/projects/:projectId/agents/:agentId/plugins", (ctx): unknown => {
    const installed = installedOf(ctx);
    const agent = agentOf(ctx);
    const names = record(ctx.body).names;
    const wanted = Array.isArray(names)
      ? names.filter((n): n is string => typeof n === "string")
      : [];
    for (const name of wanted) {
      const plugin = libraryPlugins(ctx.store).find((p) => p.name === name);
      if (!plugin) fail(404, "unknown_plugin", `No plugin named ${name}.`);
      for (const skill of plugin.skills) {
        installed.skills = installed.skills.filter((s) => s.name !== skill.name);
        installed.skills.push({ ...skill });
      }
      if (plugin.hooks.length > 0) {
        installed.hooks = installed.hooks.filter((h) => h.name !== plugin.name);
        installed.hooks.push({
          name: plugin.name,
          description: plugin.description,
          ...(plugin.descriptionZh ? { descriptionZh: plugin.descriptionZh } : {}),
          version: plugin.version,
          events: [...plugin.hooks],
        });
      }
      agent.pluginUpdates = agent.pluginUpdates.filter((u) => u.name !== name);
    }
    agent.skillCount = installed.skills.length;
    agent.hookCount = installed.hooks.length;
    return json(
      {
        skills: installed.skills,
        hooks: installed.hooks,
        mcpServers: mcpServerItems(ctx),
        modules: ctx.store.f.pluginModules,
        moduleActions: [],
      } satisfies AgentPluginsInstallResponse,
      201,
    );
  })
  .get("/api/projects/:projectId/agents/:agentId/skills", (ctx): AgentSkillsResponse => ({
    skills: installedOf(ctx).skills,
  }))
  .get("/api/projects/:projectId/agents/:agentId/hooks", (ctx): AgentHooksResponse => ({
    hooks: installedOf(ctx).hooks,
  }))
  .get("/api/projects/:projectId/agents/:agentId/mcp-servers", (ctx): AgentMcpServersResponse => ({
    servers: mcpServerItems(ctx),
  }))
  .delete("/api/projects/:projectId/agents/:agentId/mcp-servers/:name", (ctx) => {
    const config = configOf(ctx).config;
    const kept = config.mcpServers.filter((entry) => entry.name !== ctx.params.name);
    if (kept.length === config.mcpServers.length) notFound("MCP server");
    config.mcpServers = kept;
    return empty();
  })
  .delete("/api/projects/:projectId/agents/:agentId/hooks/:name", (ctx) => {
    const installed = installedOf(ctx);
    const before = installed.hooks.length;
    installed.hooks = installed.hooks.filter((h) => h.name !== ctx.params.name);
    if (installed.hooks.length === before) notFound("Hook package");
    agentOf(ctx).hookCount = installed.hooks.length;
    return empty();
  })
  .post("/api/projects/:projectId/agents/:agentId/hooks/archive", () =>
    readOnly("install a hook archive"),
  )
  .get("/api/projects/:projectId/agents/:agentId/hooks/:name/archive", ({ params }) =>
    raw("PK\u0003\u0004 demo archive", {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${params.name}.zip"`,
    }),
  )
  .post("/api/projects/:projectId/agents/:agentId/skills/archive", () =>
    readOnly("install a skill archive"),
  )
  .get("/api/projects/:projectId/agents/:agentId/skills/:name/archive", ({ params }) =>
    raw("PK\u0003\u0004 demo archive", {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${params.name}.zip"`,
    }),
  )
  // The data a plugin's workbenches keep on the Agent: none in the demo, which has no workbenches.
  .get("/api/projects/:projectId/agents/:agentId/plugins/:name/data", (): PluginDataResponse => ({
    folders: [],
  }))
  // A whole plugin at once, as the server does it: the Skills its library entry contributes, its
  // hook package and the MCP entries it installed (the demo has no workbenches).
  .delete(
    "/api/projects/:projectId/agents/:agentId/plugins/:name",
    (ctx): PluginUninstallResponse => {
      const installed = installedOf(ctx);
      const agent = agentOf(ctx);
      const config = configOf(ctx).config;
      const name = ctx.params.name ?? "";
      const plugin = libraryPlugins(ctx.store).find((p) => p.name === name);
      const skillNames = new Set((plugin?.skills ?? []).map((s) => s.name));
      const removed = {
        skills: installed.skills.filter((s) => skillNames.has(s.name)).map((s) => s.name),
        hooks: installed.hooks.filter((h) => h.name === name).map((h) => h.name),
        mcpServers: config.mcpServers.filter((e) => e.plugin === name).map((e) => e.name),
        workbenches: [],
      };
      if (removed.skills.length + removed.hooks.length + removed.mcpServers.length === 0) {
        fail(404, "plugin_not_installed", `Nothing of ${name} is installed on this agent.`);
      }
      installed.skills = installed.skills.filter((s) => !skillNames.has(s.name));
      installed.hooks = installed.hooks.filter((h) => h.name !== name);
      config.mcpServers = config.mcpServers.filter((e) => e.plugin !== name);
      agent.skillCount = installed.skills.length;
      agent.hookCount = installed.hooks.length;
      agent.pluginUpdates = agent.pluginUpdates.filter((u) => u.name !== name);
      return { removed };
    },
  )
  .delete("/api/projects/:projectId/agents/:agentId/skills/:name", (ctx) => {
    const installed = installedOf(ctx);
    const before = installed.skills.length;
    installed.skills = installed.skills.filter((s) => s.name !== ctx.params.name);
    if (installed.skills.length === before) notFound("Skill");
    agentOf(ctx).skillCount = installed.skills.length;
    return empty();
  });

// ---------------------------------------------------------------------------------------------
// Theme packs
// ---------------------------------------------------------------------------------------------

/**
 * The one pack an admin imported on the demo's server: warm paper over Frost, tokens and one
 * accent preset, served as the stylesheet the server would assemble for it.
 */
const THEME_PACK: ThemePackDto = {
  id: "paper",
  names: { zh: "纸页", en: "Paper" },
  version: "1.0.0",
  api: 1,
  base: "modern",
  modes: ["light", "dark"],
  swatches: {
    light: { canvas: "#f6f1e7", ink: "#2b2521", accent: "#2b2521" },
    dark: { canvas: "#1c1a17", ink: "#ece4d6", accent: "#ece4d6" },
  },
  accent: {
    own: { light: "#2b2521", dark: "#ece4d6" },
    presets: [{ id: "ink-blue", swatch: "#2c4f9e" }],
  },
  fonts: {
    sans: "MiSans",
    ui: "MiSans",
    mono: "JetBrains Mono Variable",
    cjk: "MiSans",
    display: "MiSans",
  },
  href: `${import.meta.env.BASE_URL}api/themes/paper/files/index.css?v=5e1f0c2a`,
  v: "5e1f0c2a",
};

/** The server's refusal of a write a member may not make. */
function adminOnly(store: DemoStore): void {
  if (!store.f.user.isAdmin) {
    fail(403, "admin_required", "Only an admin can perform this operation.");
  }
}

router
  .get("/api/themes", (): ThemePacksResponse => ({ themes: [THEME_PACK] }))
  .get("/api/themes/:id/files/*", ({ params }) => {
    if (params.id !== THEME_PACK.id || params["*"] !== "index.css") notFound("Theme file");
    return raw(THEME_PACK_CSS, { "content-type": "text/css; charset=utf-8" });
  })
  .post("/api/themes", ({ store }): unknown => {
    adminOnly(store);
    return readOnly("import a theme pack");
  })
  .delete("/api/themes/:id", ({ store }): unknown => {
    adminOnly(store);
    return readOnly("remove a theme pack");
  })
  // A built-in pack or the demo's own, as a zip: the demo's bytes stand in for the archive.
  .get("/api/themes/:id/export", ({ params }) => {
    const id = params.id!;
    if (id !== THEME_PACK.id && !isThemeId(id)) notFound("Theme pack");
    return raw("PK\u0003\u0004 demo archive", {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${id}-1.0.0.zip"`,
    });
  });

// ---------------------------------------------------------------------------------------------
// The Self-Evolution Workbench's handler (benchmark-workbench.ts)
// ---------------------------------------------------------------------------------------------

benchmarkWorkbenchRoutes(router);

// ---------------------------------------------------------------------------------------------
// Agent zip export / import
// ---------------------------------------------------------------------------------------------

router
  .get("/api/projects/:projectId/agents/:agentId/archive", ({ params }) =>
    raw("PK\u0003\u0004 demo archive", {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${params.agentId}.zip"`,
    }),
  )
  .post("/api/projects/:projectId/agents/import", () => readOnly("import an Agent"));

// An Agent's own picture: the demo's Agents have none (no `avatarRev`), so each draws its default.
router
  .get("/api/projects/:projectId/agents/:agentId/avatar", () => notFound("The agent's avatar"))
  .put("/api/projects/:projectId/agents/:agentId/avatar", () =>
    readOnly("change an agent's avatar"),
  );

// ---------------------------------------------------------------------------------------------
// Machines (admin)
// ---------------------------------------------------------------------------------------------

// A copy, as the wire hands one: the app keeps the list as its state, and the store moving a
// machine's link must reach it as a new answer rather than as a mutation of the one it holds.
const machinesResponse = (store: DemoStore): MachinesResponse => structuredClone(store.f.machines);

router
  .get("/api/projects/:projectId/machines", ({ store }) => machinesResponse(store))
  .post("/api/projects/:projectId/machines/probe", ({ store }) => {
    const checkedAt = new Date().toISOString();
    for (const machine of store.f.machines.machines) {
      if (machine.status) machine.status = { ...machine.status, checkedAt };
    }
    return machinesResponse(store);
  })
  .post("/api/projects/:projectId/machines/use", ({ store, body }): unknown => {
    const ids = record(body).machines;
    const refused: MachinesUseResponse["refused"] = Array.isArray(ids)
      ? ids
          .filter((id): id is string => typeof id === "string")
          .map((machineId) => ({ machineId, why: "no-image" as const }))
      : [];
    return json({ ...machinesResponse(store), refused } satisfies MachinesUseResponse, 202);
  })
  .post("/api/projects/:projectId/machines/ssh-hosts", ({ store, body }): unknown => {
    const { alias, hostName } = record(body);
    const name = str(alias, "new-host");
    if (store.f.machines.machines.some((m) => m.alias === name))
      fail(409, "ssh_host_exists", "That alias exists.");
    store.f.machines.machines.push({
      id: `ssh:${name}`,
      alias: name,
      installed: null,
      machineId: null,
      local: false,
      connection: null,
      socket: null,
      api: null,
      status: null,
      root: `~/.penguin/data`,
    });
    void hostName;
    return json(machinesResponse(store), 201);
  })
  .get("/api/projects/:projectId/machines/ssh-hosts", ({ store }): SshHostsResponse => ({
    hosts: store.f.machines.machines
      .filter((m) => !m.local)
      .map((m) => ({ alias: m.alias, hostName: `${m.alias}.example.internal`, user: "ubuntu" })),
  }))
  .post("/api/projects/:projectId/machines/add", ({ store, body }): MachinesUseResponse => {
    const ids = record(body).machines;
    for (const machine of store.f.machines.machines) {
      if (Array.isArray(ids) && ids.includes(machine.id) && !machine.local) machine.member = true;
    }
    return { ...machinesResponse(store), refused: [] };
  })
  .get("/api/projects/:projectId/machines/ssh-hosts/:alias", ({ params }): SshHostResponse => ({
    alias: params.alias!,
    hostName: `${params.alias}.example.internal`,
    user: "ubuntu",
    port: 22,
    editable: true,
  }))
  .put("/api/projects/:projectId/machines/ssh-hosts/:alias", ({ store }) => machinesResponse(store))
  .post("/api/projects/:projectId/machines/stop-using", ({ store }) => machinesResponse(store))
  .post("/api/projects/:projectId/machines/:machineId/install", () =>
    readOnly("install on a machine"),
  )
  .post("/api/projects/:projectId/machines/:machineId/connect", () => readOnly("connect a machine"))
  // Nothing in the fixtures is being brought back: a Retry or a Stop retrying finds nothing to
  // do, as the server answers for a machine that is up — unless a frame took the remote
  // conversation's machine down (remote-machine.ts), where a Retry brings it back.
  .post("/api/projects/:projectId/machines/:machineId/reconnect", ({ store, params }) => {
    store.reconnectMachine(params.machineId!);
    return machinesResponse(store);
  })
  .post("/api/projects/:projectId/machines/:machineId/stop-reconnecting", ({ store, params }) => {
    store.stopReconnectingMachine(params.machineId!);
    return machinesResponse(store);
  })
  .post("/api/projects/:projectId/machines/:machineId/restart", () => readOnly("restart a machine"))
  .post("/api/projects/:projectId/machines/:machineId/sync", () =>
    readOnly("sync a machine's config"),
  )
  .post("/api/projects/:projectId/machines/:machineId/stop", () => readOnly("stop a machine"))
  .post("/api/projects/:projectId/machines/:machineId/uninstall", () =>
    readOnly("uninstall from a machine"),
  );

// ---------------------------------------------------------------------------------------------
// Version, self-update, desktop
// ---------------------------------------------------------------------------------------------

const idleJob: UpdateJobStatus = { state: "idle", targetVersion: null, output: "" };

router
  .get("/api/version", ({ store }): VersionResponse => store.f.version)
  .get("/api/version/history", (): VersionHistoryResponse => ({
    current: null,
    entries: [],
    lastRollback: null,
  }))
  .post("/api/version/history/rollback", () => readOnly("roll a version back"))
  .get("/api/version/history/ifaces/:hash", () => notFound("Interface table"))
  .get("/api/version/history/diff", () => ({ added: [], removed: [], changed: [] }))
  .get("/api/version/update-check", ({ store }): UpdateCheckResponse => store.f.update)
  .get("/api/version/update", (): UpdateJobStatus => idleJob)
  .post("/api/version/update", () => readOnly("update the server"))
  .post("/api/version/restart", (): RestartResponse => ({
    restarting: false,
    reason: "no_supervisor",
  }))
  .get("/api/desktop/update", (): DesktopUpdateStatusResponse => ({ status: null }))
  .post("/api/desktop/update/check", () => notFound("Desktop updater"))
  .post("/api/desktop/update/download", () => notFound("Desktop updater"))
  .post("/api/desktop/update/install", () => notFound("Desktop updater"))
  .get("/api/desktop/tray", (): DesktopTrayStatusResponse => ({ status: null }))
  .put("/api/desktop/tray", () => empty())
  .post("/api/desktop/privacy-settings", () => notFound("Desktop mode"))
  // Host commands: a plain server's host offers none, so there is nothing to run.
  .get("/api/command", (): HostCommandsResponse => ({ commands: [], offers: [] }))
  .post("/api/command/:command", () => notFound("Host command"))
  .post("/api/desktop/window", () => notFound("Desktop mode"));

// ---------------------------------------------------------------------------------------------
// The agent browser: the demo answers as a server with no desktop shell does, where the only
// backend is the user's own Chrome, and this user has not paired one
// ---------------------------------------------------------------------------------------------

function browserUnavailable(): never {
  return fail(
    503,
    "browser_unavailable",
    "No Chrome is paired for this user; the demo has no extension to connect.",
  );
}

const managedSessionTabs =
  "/api/builtin-browser/projects/:projectId/session-resources/:sessionId/tabs";

function managedBrowserUnavailable({ store, params }: Ctx): never {
  if (store.session(params.sessionId!)?.projectId !== params.projectId) {
    return fail(404, "session_not_found", "Session is unavailable.");
  }
  return fail(503, "browser_unavailable", "The built-in browser requires the desktop app.");
}

/** A pairing code's shape: 43 base64url characters. */
const DEMO_PAIRING_CODE = "demo-pairing-code-for-the-gallery-0123456789";

router
  .get("/api/builtin-browser/status", (): BuiltinBrowserStatus => ({
    available: false,
    reason: "extension_not_paired",
    backend: "chrome",
    backends: [{ backend: "chrome", available: false, reason: "extension_not_paired" }],
    tabs: [],
    activeTabId: null,
  }))
  .get("/api/builtin-browser/backend", (): BrowserBackendResponse => ({
    backend: "chrome",
    choices: ["chrome"],
  }))
  .put("/api/builtin-browser/backend", () => readOnly("switch the agent browser"))
  .get("/api/builtin-browser/user-input", (): BrowserUserInputResponse => ({
    allowWhileDriving: false,
  }))
  .put("/api/builtin-browser/user-input", () =>
    readOnly("change whether you may use the browser while an agent drives"),
  )
  .put("/api/builtin-browser/links", () => readOnly("choose where links open"))
  .post("/api/builtin-browser/extension/pairings", (): BrowserExtensionPairingResponse => ({
    code: DEMO_PAIRING_CODE.slice(0, 43),
    expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    origin: null,
  }))
  .get("/api/builtin-browser/extension", (): BrowserExtensionsResponse => ({
    paired: [],
    enabled: true,
  }))
  .delete("/api/builtin-browser/extension/:id", () => notFound("Paired Chrome"))
  .get(managedSessionTabs, managedBrowserUnavailable)
  .post(managedSessionTabs, managedBrowserUnavailable)
  .post(managedSessionTabs + "/:tab/activate", managedBrowserUnavailable)
  .delete(managedSessionTabs + "/:tab", managedBrowserUnavailable)
  .post("/api/builtin-browser/tabs/:tab/navigate", browserUnavailable)
  .post("/api/builtin-browser/tabs", browserUnavailable)
  .post("/api/builtin-browser/tabs/session", browserUnavailable)
  .post("/api/builtin-browser/tabs/claim", browserUnavailable)
  .post("/api/builtin-browser/tabs/on-screen", browserUnavailable)
  .post("/api/builtin-browser/tabs/:tab/activate", browserUnavailable)
  .post("/api/builtin-browser/tabs/:tab/control", browserUnavailable)
  .post("/api/builtin-browser/tabs/:tab/viewport", browserUnavailable)
  .delete("/api/builtin-browser/tabs/:tab", browserUnavailable)
  .get("/api/builtin-browser/import/sources", (): BuiltinBrowserImportSourcesResponse => ({
    sources: [],
  }))
  .post("/api/builtin-browser/import", () => readOnly("import into the built-in browser"))
  .get("/api/builtin-browser/settings", (): BuiltinBrowserSettings => ({ homepage: null }))
  .put("/api/builtin-browser/settings", () => readOnly("change the built-in browser's settings"))
  .get("/api/builtin-browser/history", (): BuiltinBrowserHistoryResponse => ({ entries: [] }))
  .delete("/api/builtin-browser/history", () => empty())
  // The demo reaches no site, so no start page icon: the page draws each site's glyph instead.
  .get("/api/builtin-browser/site-icons/:site", () =>
    fail(404, "no_icon", "The demo does not fetch site icons."),
  )
  .post("/api/builtin-browser/clear-data", browserUnavailable);

// ---------------------------------------------------------------------------------------------
// Company mode: off in the demo unless the frame asks for it (`company=1`, company-demo.ts), so
// every organization route answers as the server does then
// ---------------------------------------------------------------------------------------------

function companyOff(): never {
  return fail(404, "company_mode_off", "Company mode is off.");
}

/** The demo's organization when the route names it, else the answer a server without it gives. */
function demoOrg({ store, params }: RequestContext): DemoCompany {
  const company = store.company;
  if (!company) companyOff();
  if (params.orgId !== undefined && params.orgId !== DEMO_ORG) notFound("Organization");
  return company;
}

/** A company read: the demo organization's, or company mode off. */
const orgRead =
  <T>(read: (company: DemoCompany, ctx: RequestContext) => T) =>
  (ctx: RequestContext): T =>
    read(demoOrg(ctx), ctx);

/** A company write the demo cannot make. */
const orgWrite = (what: string) => (ctx: RequestContext) => {
  demoOrg(ctx);
  return readOnly(what);
};

router
  .get("/api/projects/:projectId/organizations", ({ store }): OrganizationsResponse => ({
    organizations: store.company ? [store.company.summary] : [],
  }))
  .post("/api/projects/:projectId/organizations", (ctx) =>
    ctx.store.company ? readOnly("create an organization") : companyOff(),
  )
  .post("/api/projects/:projectId/suggest-id", ({ body }): SemanticIdSuggestResponse => {
    const name = str(record(body).name, "untitled");
    const id = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return id === ""
      ? { id: `untitled-${dayKey(Date.now())}`, source: "placeholder", reason: "no_ascii" }
      : { id, source: "fallback", reason: "no_default_model" };
  })
  .get(
    "/api/projects/:projectId/organizations/:orgId",
    orgRead((c): OrganizationDetail => c.detail),
  )
  .patch("/api/projects/:projectId/organizations/:orgId", orgWrite("change an organization"))
  .delete("/api/projects/:projectId/organizations/:orgId", orgWrite("delete an organization"))
  .get(
    "/api/projects/:projectId/organizations/:orgId/chart",
    orgRead((c): OrgChartResponse => c.chart),
  )
  .post("/api/projects/:projectId/organizations/:orgId/employees", orgWrite("hire an employee"))
  .patch(
    "/api/projects/:projectId/organizations/:orgId/employees/:agentId",
    orgWrite("change an employee"),
  )
  .delete(
    "/api/projects/:projectId/organizations/:orgId/employees/:agentId",
    orgWrite("let an employee go"),
  )
  .get("/api/projects/:projectId/organizations/:orgId/employees/:agentId/avatar", (ctx) => {
    demoOrg(ctx);
    return notFound("Avatar");
  })
  .put(
    "/api/projects/:projectId/organizations/:orgId/employees/:agentId/avatar",
    orgWrite("change an avatar"),
  )
  .get(
    "/api/projects/:projectId/organizations/:orgId/employees/:agentId/desk",
    orgRead((c, { params }): OrgDeskResponse => {
      const desk = c.chart.employees.find((e) => e.agentId === params.agentId)?.desk;
      if (!desk) return readOnly("open a desk");
      return { agentId: params.agentId!, ...desk, created: false };
    }),
  )
  .post(
    "/api/projects/:projectId/organizations/:orgId/employees/:agentId/desk",
    orgWrite("open a new desk"),
  )
  .get(
    "/api/projects/:projectId/organizations/:orgId/handbook",
    orgRead((c): OrgHandbookResponse => ({
      content: c.lang === "zh" ? "# 文档团队手册\n" : "# Docs team handbook\n",
    })),
  )
  .put("/api/projects/:projectId/organizations/:orgId/handbook", orgWrite("edit the handbook"))
  .get("/api/projects/:projectId/organizations/:orgId/file", (ctx) => {
    demoOrg(ctx);
    return notFound("File");
  })
  .get(
    "/api/projects/:projectId/organizations/:orgId/handbook/files",
    orgRead((c): OrgHandbookFilesResponse => c.handbook),
  )
  .get(
    "/api/projects/:projectId/organizations/:orgId/handbook/files/*",
    orgRead((): OrgHandbookFileResponse => ({ path: "README.md", content: "" })),
  )
  .put(
    "/api/projects/:projectId/organizations/:orgId/handbook/files/*",
    orgWrite("edit the handbook"),
  )
  .delete(
    "/api/projects/:projectId/organizations/:orgId/handbook/files/*",
    orgWrite("edit the handbook"),
  )
  .get(
    "/api/projects/:projectId/organizations/:orgId/calendar",
    orgRead((c): OrgCalendarResponse => c.calendar),
  )
  .post("/api/projects/:projectId/organizations/:orgId/calendar", orgWrite("add an event"))
  .put(
    "/api/projects/:projectId/organizations/:orgId/calendar/:agentId/:name",
    orgWrite("change an event"),
  )
  .delete(
    "/api/projects/:projectId/organizations/:orgId/calendar/:agentId/:name",
    orgWrite("delete an event"),
  )
  .get(
    "/api/projects/:projectId/organizations/:orgId/tickets",
    orgRead((c): OrgTicketsResponse => ticketBoard(c)),
  )
  .get(
    "/api/projects/:projectId/organizations/:orgId/tickets/:ticketId",
    orgRead(
      (c, { params }): OrgTicketDetail => ticketDetail(c, params.ticketId!) ?? notFound("Ticket"),
    ),
  )
  .post("/api/projects/:projectId/organizations/:orgId/tickets", orgWrite("file a ticket"))
  .put(
    "/api/projects/:projectId/organizations/:orgId/tickets/:ticketId",
    orgWrite("change a ticket"),
  )
  .post(
    "/api/projects/:projectId/organizations/:orgId/tickets/:ticketId/:action",
    orgWrite("move a ticket"),
  )
  .get(
    "/api/projects/:projectId/organizations/:orgId/channels",
    orgRead((c): OrgChannelsResponse => ({ channels: c.channels })),
  )
  .post("/api/projects/:projectId/organizations/:orgId/channels", orgWrite("create a channel"))
  .get(
    "/api/projects/:projectId/organizations/:orgId/channels/:channelId",
    orgRead(
      (c, { params }): OrgChannelDetail =>
        channelDetail(c, params.channelId!) ?? notFound("Channel"),
    ),
  )
  .patch(
    "/api/projects/:projectId/organizations/:orgId/channels/:channelId",
    orgWrite("change a channel"),
  )
  .post(
    "/api/projects/:projectId/organizations/:orgId/channels/:channelId/members",
    orgWrite("add a member"),
  )
  .delete(
    "/api/projects/:projectId/organizations/:orgId/channels/:channelId/members/:principal",
    orgWrite("remove a member"),
  )
  .get(
    "/api/projects/:projectId/organizations/:orgId/channels/:channelId/messages",
    orgRead((c, { params }): OrgChannelMessagesResponse => channelMessages(c, params.channelId!)),
  )
  .post(
    "/api/projects/:projectId/organizations/:orgId/channels/:channelId/messages",
    orgRead((c, { params, body }): OrgChannelMessage => {
      const list = (c.messages[params.channelId!] ??= []);
      const message: OrgChannelMessage = {
        id: `m-demo-${list.length + 1}`,
        time: new Date().toISOString(),
        sender: `user:${IDS.users.admin}`,
        hop: 0,
        text: str(record(body).text, ""),
        mentions: [],
      };
      list.push(message);
      return message;
    }),
  )
  .post(
    "/api/projects/:projectId/organizations/:orgId/channels/:channelId/read",
    orgRead((c, { params }) => {
      const channel = c.channels.find((ch) => ch.channelId === params.channelId);
      if (channel) {
        channel.unread = 0;
        channel.mentionsMe = 0;
      }
      return empty();
    }),
  )
  .get(
    "/api/projects/:projectId/organizations/:orgId/finance",
    orgRead((c): OrgFinanceResponse => c.finance),
  )
  .get(
    "/api/projects/:projectId/organizations/:orgId/sessions",
    orgRead((c): OrgSessionsResponse => c.sessions),
  );

// ---------------------------------------------------------------------------------------------
// Workbenches and the Project's plugin list
// ---------------------------------------------------------------------------------------------

/**
 * The rows of an Agent's sidebar list (`?view=sidebar`): its installed workbenches that run and
 * have a tab, none hidden from the sidebar, in the App Center tile's shape.
 */
const sidebarApps = (ctx: Ctx): AppCenterShortcut[] => {
  const agent = agentOf(ctx);
  const installed = installedOf(ctx);
  if (installed.workbenchesOff === true) return [];
  return (installed.workbenches ?? []).flatMap((w): AppCenterShortcut[] => {
    const first = w.tabs[0];
    if (first === undefined || w.enabled === false || w.showInSidebar === false) return [];
    const titleZh = w.appCenter?.titleZh ?? first.titleZh;
    return [
      {
        agentId: agent.agentId,
        agentName: agent.name ?? agent.agentId,
        workbenchId: w.id,
        title: w.appCenter?.title ?? first.title,
        ...(titleZh !== undefined ? { titleZh } : {}),
        ...(w.icon !== undefined ? { icon: w.icon } : {}),
        ...(w.lucide !== undefined ? { lucide: w.lucide } : {}),
        path: `/app/${ctx.params.projectId!}/${agent.agentId}/${w.id}`,
        tab: first.key,
        build: w.error === null ? "ready" : "failed",
        showInSidebar: true,
      },
    ];
  });
};

/** The App Center listing; build-runner, on the Machines page for its older build, lists no apps. */
const appCenterListing = ({ store, machineId }: Ctx, hidden: boolean): AppCenterResponse => ({
  layout: store.f.appCenter.layout,
  shortcuts: store.f.appCenter.shortcuts.filter((app) => {
    if (machineId === IDS.behind.machineId) return false;
    const source = store.f.installed[app.agentId]?.workbenches?.find(
      (w) => w.id === app.workbenchId,
    );
    return (source?.appCenter?.show === false) === hidden;
  }),
});

router
  .get(
    "/api/projects/:projectId/agents/:agentId/workbenches",
    (ctx): WorkbenchesResponse | WorkbenchSidebarResponse => {
      if (ctx.query.get("view") === "sidebar") return { apps: sidebarApps(ctx) };
      const installed = installedOf(ctx);
      return {
        workbenches: installed.workbenches ?? [],
        enabled: installed.workbenchesOff !== true,
      };
    },
  )
  .put(
    "/api/projects/:projectId/agents/:agentId/workbenches/enabled",
    (ctx): WorkbenchesResponse => {
      const installed = installedOf(ctx);
      installed.workbenchesOff = record(ctx.body).enabled === false;
      return { workbenches: installed.workbenches ?? [], enabled: !installed.workbenchesOff };
    },
  )
  .put("/api/projects/:projectId/agents/:agentId/workbenches/:workbenchId/enabled", () =>
    notFound("Workbench"),
  )
  .post("/api/projects/:projectId/agents/:agentId/workbenches/archive", () =>
    readOnly("import a workbench archive"),
  )
  .get("/api/projects/:projectId/agents/:agentId/workbenches/:workbenchId/archive", ({ params }) =>
    raw("PK\u0003\u0004 demo archive", {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${params.workbenchId}.zip"`,
    }),
  )
  .post("/api/projects/:projectId/agents/:agentId/workbenches/:workbenchId/reload", () =>
    notFound("Workbench"),
  )
  .get("/api/projects/:projectId/agents/:agentId/workbenches/:workbenchId/history", (ctx) => {
    const workbench = installedOf(ctx).workbenches?.find((w) => w.id === ctx.params.workbenchId);
    if (!workbench) notFound("Workbench");
    return { versions: workbenchVersions(ctx.store, ctx.params.agentId!, workbench) };
  })
  .post("/api/projects/:projectId/agents/:agentId/workbenches/:workbenchId/rollback", (ctx) => {
    const installed = installedOf(ctx);
    const current = installed.workbenches?.find((w) => w.id === ctx.params.workbenchId);
    if (!current) notFound("Workbench");
    const versions = workbenchVersions(ctx.store, ctx.params.agentId!, current);
    const revision = str(record(ctx.body).revision);
    if (!versions.some((v) => v.revision === revision)) notFound("Workbench revision");
    if (revision === current.revision) return { workbench: current };
    const savedAt = new Date().toISOString();
    const workbench = { ...current, revision, uiRev: revision, loadedAt: savedAt };
    versions.unshift({ revision, savedAt, commit: "restore-" + versions.length });
    installed.workbenches = installed.workbenches!.map((w) =>
      w.id === current.id ? workbench : w,
    );
    ctx.store.userChannel.event({
      type: "workbench_updated",
      projectId: ctx.params.projectId!,
      agentId: ctx.params.agentId!,
      workbench,
    });
    return { workbench };
  })
  .delete("/api/projects/:projectId/agents/:agentId/workbenches/:workbenchId", () =>
    notFound("Workbench"),
  )
  .patch("/api/projects/:projectId/agents/:agentId/workbenches/:workbenchId/sidebar", (ctx) => {
    const installed = installedOf(ctx);
    const show = record(ctx.body).show;
    if (typeof show !== "boolean") fail(400, "bad_request", "show must be true or false");
    const all = installed.workbenches ?? [];
    const current = all.find((w) => w.id === ctx.params.workbenchId);
    if (!current) notFound("Workbench");
    const workbench = { ...current, showInSidebar: show };
    installed.workbenches = all.map((w) => (w.id === workbench.id ? workbench : w));
    ctx.store.userChannel.event({
      type: "workbench_updated",
      projectId: ctx.params.projectId!,
      agentId: ctx.params.agentId!,
      workbench,
    });
    return { workbench };
  })
  .patch("/api/projects/:projectId/agents/:agentId/workbenches/:workbenchId/app-center", (ctx) => {
    const show = record(ctx.body).show;
    if (typeof show !== "boolean") fail(400, "bad_request", "show must be true or false");
    const installed = installedOf(ctx);
    const current = installed.workbenches?.find((item) => item.id === ctx.params.workbenchId);
    if (!current) notFound("Workbench");
    const workbench = { ...current, appCenter: { ...current.appCenter, show } };
    installed.workbenches = installed.workbenches!.map((item) =>
      item.id === current.id ? workbench : item,
    );
    ctx.store.userChannel.event({
      type: "workbench_updated",
      projectId: ctx.params.projectId!,
      agentId: ctx.params.agentId!,
      workbench,
    });
    return { workbench };
  })
  // The App Center lists shortcuts in every build state under a stored arrangement; the demo's
  // Agents keep no workbench files, so a tile opened in a window finds no page to show.
  .get("/api/projects/:projectId/app-center", (ctx) => appCenterListing(ctx, false))
  .get("/api/projects/:projectId/app-center/hidden", (ctx) => appCenterListing(ctx, true))
  .put("/api/projects/:projectId/app-center/layout", ({ store, body }): AppCenterLayoutResponse => {
    const layout = (record(body).layout ?? null) as AppCenterLayout | null;
    store.f.appCenter = { ...store.f.appCenter, layout };
    return { layout };
  })
  .get("/api/projects/:projectId/plugins/installed", ({ store }): InstalledPluginsResponse => ({
    ...store.f.installedPlugins,
    modules: store.f.pluginModules,
  }))
  .put(
    "/api/projects/:projectId/plugins/installed",
    ({ store, body }): InstalledPluginsResponse => {
      const list = record(body).plugins;
      if (Array.isArray(list)) {
        const wanted = new Set(list.filter((p): p is string => typeof p === "string"));
        for (const plugin of store.f.installedPlugins.plugins)
          plugin.everywhere = wanted.has(plugin.specifier);
      }
      return store.f.installedPlugins;
    },
  )
  .post("/api/projects/:projectId/plugins/installed", ({ store, body }): InstalledPluginsResponse =>
    landInstall(store, body),
  )
  .post("/api/projects/:projectId/plugins/installed/archive", () =>
    readOnly("install a plugin archive"),
  )
  // The demo's installs answer at once, so there is never one under way to cancel.
  .delete("/api/projects/:projectId/plugins/installed/runs/:run", () =>
    fail(404, "install_not_found", "No install is under way in the gallery's demo."),
  )
  .delete(
    "/api/projects/:projectId/plugins/installed",
    ({ store, query }): InstalledPluginsResponse => {
      const specifier = query.get("specifier");
      store.f.installedPlugins.plugins = store.f.installedPlugins.plugins.filter(
        (p) => p.specifier !== specifier,
      );
      return store.f.installedPlugins;
    },
  );

// ---------------------------------------------------------------------------------------------
// Session-owned terminal resources and browser page counts.
// ---------------------------------------------------------------------------------------------

registerDemoTerminals(router);
router.get("/api/builtin-browser/projects/:projectId/session-resources", () => ({ counts: {} }));
