/**
 * The projects mechanisms: what a node may require, declared apart from what implements it.
 */
import type {
  ListEndpointModelsOptions,
  ModelRequestContext,
  ModelRef,
  PluginTables,
  ProjectConfig,
  ProjectModelRequest,
  AmspRecord,
  ToolCallPayload,
  ThinkingLevelName,
} from "@prismshadow/penguin-core";
import type { OutsidePath } from "@prismshadow/penguin-core/interfaces";
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { SkippedPath } from "@prismshadow/penguin-library-http/remove-tree";
import type { AccessibleProjectRow, ProjectRow } from "./repos/projects.js";
import type { MemberRow } from "./repos/members.js";
import type { AgentRow } from "./repos/agents.js";

import type { UserRow } from "@prismshadow/penguin-library-auth";

/**
 * Which request the connection test sends a model instead of the chat probe — a tool model's own
 * test, named by the binding that accepts it — or undefined for the chat probe. Handed the draft:
 * its pair, the client type it resolves to and its vision mark.
 */
export type ModelTestRequestSource = (model: {
  provider: string;
  modelId: string;
  clientType?: string;
  baseUrl?: string;
  vision?: boolean;
}) => Pick<ProjectModelRequest, "messages" | "config" | "idleTimeoutMs"> | undefined;

/**
 * What a command-policy hit does: `deny` refuses the call outright; `ask` puts it to a person
 * whatever the approval mode (deny-all still denies).
 */
export type CommandPolicyActionDto = "deny" | "ask";

/**
 * One rule of the sandbox command policy — plain project-editable data. The factory rules
 * are seeded into new projects and carry no special status thereafter: every rule can be
 * edited, disabled, or deleted.
 */
export interface CommandPolicyRuleDto {
  name: string;
  /** JavaScript regex source, matched against the whitespace-normalized command. */
  pattern: string;
  /** What the rule catches (free text). */
  description?: string;
  /** Per-rule switch, effective value (defaults on). */
  enabled: boolean;
  /** What a hit does; absent = `deny` (served only for an `ask` rule, as it is stored). */
  action?: CommandPolicyActionDto;
  /**
   * Read-only, served only for a stored rule whose pattern this server's engine cannot
   * compile: the engine's reason. Such a rule is skipped when commands are matched, so the
   * settings page marks it; a PUT ignores the field (and refuses the pattern).
   */
  patternError?: string;
}

/** The roles a Project membership carries (was api/types.ts's Project authorization section). */
export type ProjectRole = "owner" | "member";

import type { OrgChannelMessage, OrgTriggerKind } from "@prismshadow/penguin-library-organization";
import type { BuiltinBrowserServerEvent } from "@prismshadow/penguin-library-machine";
import type { WorkbenchInfo } from "@prismshadow/penguin-library-workbench";
import type { ModelRefDto } from "@prismshadow/penguin-library-agent-api";
import type { TraceFileInfo } from "@prismshadow/penguin-library-trace";
import type {
  SessionSandbox,
  SessionStatus,
  PendingSteeringInfo,
  PendingFollowUpInfo,
  SubagentRuntimeInfo,
  ApprovalReason,
  ApprovalMode,
  SessionCreatedEvent,
  SessionArchivedEvent,
  SessionDeletedEvent,
  SessionTitleEvent,
  SessionStateEvent,
  SessionBackgroundEvent,
  SessionUnsavedEvent,
  SessionApprovalsEvent,
  ProjectSummary,
} from "@prismshadow/penguin-library-session";

/** A Project in the user's reach: the session domain owns the archive page's DTO. */
export type { ProjectSummary };
import type {
  PricingRates,
  TieredRates,
  PlatformCatalogModel,
  PlatformModelCatalog,
  PlatformModelApplyResult,
  DefaultModelOffer,
  EndpointModelListRequest,
  EndpointModelListResponse,
  ModelProtocolDetectRequest,
  ModelProtocolDetectResponse,
  ModelTestRequest,
  ModelTestResponse,
  ModelVisionDetectRequest,
  ModelVisionDetectResponse,
  ModelsResponse,
  ModelsUpdateRequest,
  PresetSyncMode,
  ProviderConnectionUpdate,
  ProviderConnectionDto,
  ProviderConnectionResponse,
  PresetSyncResponse,
  GroupBalanceConnection,
  GroupKeyApplied,
  ModelPromotion,
  ModelProviderAuthToken,
} from "@prismshadow/penguin-library-model";

/** From packages/server (services/project-config-service.ts): the raw config table shape. */
export type RawTable = Record<string, unknown>;

/** From packages/server (services/project-config-service.ts): a utility completion's finish reason. */
export type UtilityCompletion =
  | { ok: true; text: string }
  | {
      ok: false;
      /** `no_model`: the Project names no default model, or names one it has no entry for - nothing was asked. `failed`: the model was asked and produced no text. */
      cause: "no_model" | "failed";
      error: string;
    };

/** From packages/server (api/types.ts): the project/model plumbing DTOs - the contracts
 * name them, so the types live with the contract. */

/**
 * Per-Project sandbox command policy: rules for shell commands, evaluated ahead of the
 * approval mode while the policy is switched on (a `deny` hit is refused and an `ask` hit is put
 * to a person even under allow-all). Serves as the GET response and the PUT response. The PUT
 * request body carries `enabled?` (omitted = off) plus the full `rules` list (required — a PUT
 * always materializes the list into the config, model-presets style); per-rule `enabled` may be
 * omitted there and defaults to on, per-rule `action` likewise and defaults to `deny`.
 * Owner-only to write; any member may read. A PUT with a pattern this server's engine cannot
 * compile answers 400 `invalid_rule_pattern`, whose `details` name the rule (`rule`), its
 * 0-based place in the list (`index`) and the engine's reason (`reason`).
 */
export interface CommandPolicyDto {
  /** Effective master switch: a stored `false` and an absent key are off, a value that is no boolean is on. */
  enabled: boolean;
  /** The effective rule list — the factory set when the project predates seeding and has none stored. */
  rules: CommandPolicyRuleDto[];
  /** The factory set, served for the settings UI's "restore defaults". */
  defaultRules: CommandPolicyRuleDto[];
  /**
   * What the file holds that could not be read, absent when all of it could: the switch as
   * written (the policy is on), a `rules` that is no list (the factory set applies), and the
   * rules without a pattern (they guard nothing). The next PUT writes the block anew.
   */
  unread?: { enabled?: string; rules?: string; noPattern?: string[] };
  /** Read-only: the block's keys this version does not know. They have no effect; a PUT drops them. */
  unknownKeys?: string[];
}

/** Per-Project new-chat defaults: prefill for the chat draft page. Every key is optional —
 * an absent key means "not set" (the pre-existing behavior). Serves as the GET response,
 * the PUT request body (whole-block replace: an omitted key clears it) and the PUT
 * response (the stored block). The default MODEL is deliberately not here: it stays the
 * top-level `default_model` served/written via the models routes (single-sourced with the
 * models page). */
export interface ChatDefaultsDto {
  /** Preselected Agent; must reference an existing Agent of the Project (400 unknown_agent). */
  agentId?: string;
  /** Prefilled Workspace directory; absent/empty = a temporary workspace. */
  workspace?: string;
  /**
   * Prefilled approval mode, and the one a Session created without a mode starts with; absent =
   * the default sandbox preset's, else "allow-all". One the file states in a way that cannot be
   * read is "always-ask".
   */
  approvalMode?: ApprovalMode;
  /**
   * Read-only: the file's approval mode as written (`approval_mode = "alway-ask"`), when it could
   * not be read and `approvalMode` stands in for it. PUT ignores it, and writes the block anew.
   */
  approvalModeUnread?: string;
  /** Read-only: the block's keys this version does not know. They have no effect; a PUT drops them. */
  unknownKeys?: string[];
  /**
   * Fallback thinking level for Agents whose config has no explicit `model.thinking_level`
   * (resolution chain: Agent explicit > this project default > built-in "medium"). Any of the
   * six levels, "none" included: the picker offers the default model's levels.
   */
  thinkingLevel?: ThinkingLevelName;
  /**
   * Read-only, GET only: the sandbox policy a new Session starts with — the server's Sandbox
   * settings. Not part of the Project's block; PUT ignores it.
   */
  sandbox?: SessionSandbox;
}

export interface MemberInfo {
  userId: string;
  role: ProjectRole;
  createdAt: string;
}

export type ServerEvent =
  /**
   * Approval request escalated to a human: every call under always-ask, plus rw/unknown-permission
   * calls under read-only, plus — under every mode but deny-all — a call a command-policy `ask`
   * rule matched, which carries `reason` (see runtime/approvals.ts); pending approvals are
   * resent on reconnect.
   */
  | {
      type: "approval_request";
      /** What the answer names (`ApprovalDecisionRequest.id`); absent from a server older than it. */
      id?: string;
      toolCall: AmspRecord<ToolCallPayload>;
      origin?: string[];
      reason?: ApprovalReason;
      /** The path arguments that lead outside the Session's workspace; absent when none does. */
      outside?: OutsidePath[];
    }
  /**
   * An `approval_request` that ended without an answer: the run that asked was stopped. No
   * `approval_decision` follows; whoever still shows the question takes it back.
   */
  | { type: "approval_closed"; id?: string; toolCallId: string; origin?: string[] }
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
  | SessionUnsavedEvent
  | SessionApprovalsEvent
  /** Last-Event-ID has been evicted from the buffer: the frontend should re-fetch the history endpoint before continuing to consume this connection. */
  | {
      type: "resync_required";
      /** Records the disk had refused are in the Trace now, maybe far back: no part of a history read before is whole, and all of it is to be read again. */
      filled?: true;
    }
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
   * Unsent drafts of this user changed on the account: `drafts` names each by its key with the
   * `draftMark` of what is stored now. A page that shows one, and does not know that state, reads
   * it (`GET /api/me/drafts?key=`). On that user's channel alone.
   */
  | { type: "drafts_changed"; drafts: Record<string, string> }
  /**
   * A Project's tool-model bindings changed (`PATCH …/models/tool-bindings`): tabs that show
   * them, or offer a tool that needs one, read `GET …/models/tool-bindings` again. On the user
   * channel of everyone who can see the Project.
   */
  | { type: "tool_bindings_changed"; projectId: string }
  /**
   * What an Agent has installed changed through this server: a plugin, a Skill, a hook package or
   * an MCP server was installed, imported, updated or uninstalled. A tab that shows the Agent's
   * lists reads `GET …/agents/:agentId/plugins` again. On the user channel of everyone who can
   * see the Project. A file edited by hand raises no event.
   */
  | { type: "agent_installs_changed"; projectId: string; agentId: string }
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

// ---------------------------------------------------------------------------
// Trace browsing and performance analysis
// ---------------------------------------------------------------------------

export interface SessionTracesResponse {
  files: TraceFileInfo[];
}

/** Projects: the mechanism ProjectsRepo implements. */
@Interface()
export abstract class Projects {
  abstract insert(row: ProjectRow): void;
  abstract findById(projectId: string): ProjectRow | null;
  abstract listAll(): ProjectRow[];
  abstract listAccessible(userId: string): AccessibleProjectRow[];
  abstract listByOwner(userId: string): ProjectRow[];
  abstract delete(projectId: string): void;
}

/** Members: the mechanism MembersRepo implements. */
@Interface()
export abstract class Members {
  abstract insert(row: MemberRow): void;
  abstract isMember(projectId: string, userId: string): boolean;
  abstract list(projectId: string): MemberRow[];
  abstract delete(projectId: string, userId: string): void;
}

/** AgentIndex: the mechanism AgentsRepo implements. */
@Interface()
export abstract class AgentIndex {
  abstract insertOrIgnore(row: AgentRow): void;
  abstract exists(projectId: string, agentId: string): boolean;
  abstract list(projectId: string): AgentRow[];
  abstract delete(projectId: string, agentId: string): void;
  abstract deleteByProject(projectId: string): void;
}

/** Access: the mechanism ProjectAccess implements. */
@Interface()
export abstract class Access {
  abstract find(userId: string, projectId: string): (ProjectRow & { role: ProjectRole }) | null;
  abstract requireProjectAccess(
    userId: string,
    projectId: string,
  ): ProjectRow & { role: ProjectRole };
  abstract canAccess(userId: string, projectId: string): boolean;
  abstract requireProjectOwner(userId: string, projectId: string): ProjectRow;
  abstract accessibleProjectIds(userId: string): string[];
  abstract listProjects(userId: string): Promise<ProjectSummary[]>;
}

/** ProjectLifecycle: the mechanism ProjectService implements. */
@Interface()
export abstract class ProjectLifecycle {
  abstract requireProjectAccess(
    userId: string,
    projectId: string,
  ): ProjectRow & { role: ProjectRole };
  abstract canAccess(userId: string, projectId: string): boolean;
  abstract requireProjectOwner(userId: string, projectId: string): ProjectRow;
  abstract accessibleProjectIds(userId: string): string[];
  abstract listProjects(userId: string): Promise<ProjectSummary[]>;
  abstract createProject(owner: UserRow, projectId: string, name?: string): Promise<ProjectSummary>;
  /** Every id `createProject` refuses as taken, as names only: the rows and the data root's entries. */
  abstract takenProjectIds(): Promise<string[]>;
  abstract provisionInitialProject(user: UserRow, isAdmin: boolean): Promise<void>;
  abstract renameProject(userId: string, projectId: string, name: string): Promise<ProjectSummary>;
  /** Resolves with the entries of the Project's folder the OS refused to remove. */
  abstract deleteProject(userId: string, projectId: string): Promise<SkippedPath[]>;
  abstract destroyProject(projectId: string): Promise<SkippedPath[]>;
  abstract listMembers(userId: string, projectId: string): MemberInfo[];
  abstract addMember(userId: string, projectId: string, targetUserId: string): MemberInfo;
  abstract removeMember(userId: string, projectId: string, targetUserId: string): void;
}

/** ProjectConfigStore: the mechanism ProjectConfigService implements. */
@Interface()
export abstract class ProjectConfigStore {
  abstract readRaw(projectId: string): Promise<RawTable>;
  /** Reads every Project's config once, so what the read path's one-time migrations write back (core's and the server's) is on disk before any Session opens one. */
  abstract migrateStoredConfigs(): Promise<void>;
  abstract loadConfig(projectId: string): Promise<ProjectConfig>;
  abstract writeRaw(projectId: string, data: RawTable): Promise<void>;
  abstract writeInitialConfig(projectId: string, name: string): Promise<void>;
  abstract ensurePresetModels(projectId: string): Promise<boolean>;
  abstract seedPresetPromotions(projectId: string): Promise<void>;
  abstract getName(projectId: string): Promise<string | undefined>;
  abstract setName(projectId: string, name: string): Promise<void>;
  abstract getDefaultModelRef(projectId: string): Promise<ModelRef | undefined>;
  abstract setDefaultModelRef(projectId: string, ref: ModelRefDto): Promise<ModelRefDto>;
  abstract getChatDefaults(projectId: string): Promise<ChatDefaultsDto>;
  abstract setChatDefaults(projectId: string, req: ChatDefaultsDto): Promise<ChatDefaultsDto>;
  /** The `[plugins]` key: the shared table and each machine's own, package name → requirement, in the file's order. */
  abstract getPluginTables(projectId: string): Promise<PluginTables>;
  /** Replaces the tables (a declarative PUT); answers what was written. */
  abstract setPluginTables(projectId: string, tables: PluginTables): Promise<PluginTables>;
  abstract getCommandPolicy(projectId: string): Promise<CommandPolicyDto>;
  abstract setCommandPolicy(
    projectId: string,
    req: {
      enabled?: boolean;
      rules: {
        name: string;
        pattern: string;
        description?: string;
        enabled?: boolean;
        action?: "deny" | "ask";
      }[];
    },
  ): Promise<CommandPolicyDto>;
  abstract getPricing(
    projectId: string,
    provider: string,
    modelId: string,
  ): Promise<TieredRates | undefined>;
  abstract detectVision(
    projectId: string,
    req: ModelVisionDetectRequest,
  ): Promise<ModelVisionDetectResponse>;
  /** The connection test; `testRequestFor` names a tool model's own request (ModelTestRequestSource). */
  abstract testModel(
    projectId: string,
    req: ModelTestRequest,
    testRequestFor?: ModelTestRequestSource,
  ): Promise<ModelTestResponse>;
  abstract detectProtocol(
    projectId: string,
    req: ModelProtocolDetectRequest,
  ): Promise<ModelProtocolDetectResponse>;
  abstract listEndpointModels(
    req: EndpointModelListRequest,
    listImpl?: (options: ListEndpointModelsOptions) => Promise<string[]>,
    timeoutMs?: number,
  ): Promise<EndpointModelListResponse>;
  abstract getModels(projectId: string): Promise<ModelsResponse>;
  abstract updateModels(projectId: string, req: ModelsUpdateRequest): Promise<ModelsResponse>;
  /**
   * One group's `[providers.<id>]` connection, merged per field; rows are never touched. The
   * group's first key reports its connect default as `defaultOffer`; the default is untouched.
   */
  abstract setProviderConnection(
    projectId: string,
    provider: string,
    patch: ProviderConnectionUpdate,
  ): Promise<ProviderConnectionResponse>;
  /** "Add new models" (`add`) or "Restore defaults" (`restore`) against the built-in catalog. */
  abstract syncPresets(projectId: string, mode: PresetSyncMode): Promise<PresetSyncResponse>;
  /**
   * Writes the group key; resolves to how many of the group's rows use it (none of their own),
   * and the connect default the group's first key offers as the default model.
   */
  abstract setGroupApiKey(
    projectId: string,
    provider: string,
    apiKey: string,
  ): Promise<GroupKeyApplied>;
  abstract setGroupApiKeyWithProviderAuthToken(
    projectId: string,
    provider: string,
    apiKey: string,
    token: Omit<ModelProviderAuthToken, "provider" | "updatedAt">,
    options?: { expectedRefreshToken?: string },
  ): Promise<number>;
  /** The group key (`[providers.<id>].api_key`), never a row's own. Server-side only. */
  abstract getGroupApiKey(projectId: string, provider: string): Promise<string | undefined>;
  /**
   * One row's own key (its override of the group's), or undefined. Server-side only; kept for
   * plugins, as getGroupBalanceKey is.
   */
  abstract getModelApiKey(
    projectId: string,
    provider: string,
    modelId: string,
  ): Promise<string | undefined>;
  /** Whether one row is called with its group's key: it has none of its own, and the group's reaches it. */
  abstract usesGroupApiKey(projectId: string, provider: string, modelId: string): Promise<boolean>;
  /**
   * What a group's account balance is read with. The key: the group key (never a row's own), or
   * else the environment key a first-party vendor group's client reads for the group's base URL
   * (none, or that client's own default endpoint). The address: where the group's requests go,
   * which is where that key belongs. Server-side only.
   */
  abstract getGroupBalanceConnection(
    projectId: string,
    provider: string,
  ): Promise<GroupBalanceConnection>;
  /**
   * The key of getGroupBalanceConnection without its address. Kept because plugins are checked
   * against this interface: one built when it held this method is skipped by a server without it.
   */
  abstract getGroupBalanceKey(projectId: string, provider: string): Promise<string | undefined>;
  abstract setModelApiKeyResolver(
    resolver: (context: ModelRequestContext) => Promise<string | undefined>,
  ): void;
  abstract mergePlatformModels(
    projectId: string,
    provider: string,
    catalog: PlatformModelCatalog,
    apiKey: string,
    applyKeyToExisting: boolean,
  ): Promise<PlatformModelApplyResult>;
  abstract completeOnce(projectId: string, prompt: string): Promise<UtilityCompletion>;
  /** The `[tools]` bindings that name a configured model, by key (an empty object when none does). */
  abstract getToolModels(projectId: string): Promise<Record<string, ModelRefDto>>;
  /**
   * Binds `key` to a configured model, or with null unbinds it; answers the bindings as they now
   * stand. A model the Project does not configure is a 400. Which keys exist, and which models
   * a key accepts, is the binding's declarer's rule (ToolModelBindings), not this store's.
   */
  abstract setToolModel(
    projectId: string,
    key: string,
    model: ModelRefDto | null,
  ): Promise<Record<string, ModelRefDto>>;
  /**
   * The key the host resolves for one request to this model (a managed credential it refreshes,
   * as a Session's requests get it), or undefined when the file's own connection applies.
   */
  abstract modelRequestApiKey(projectId: string, model: ModelRefDto): Promise<string | undefined>;
}

/**
 * ProjectEvents: the mechanism ProjectNotifier implements — a user-level event to everyone
 * who can see a Project, its owner and its members with GET /api/events open. The runtime
 * publishes a Session's state flips and its generated title this way, and a route
 * publishes a change the list could not otherwise learn of (a rename, a new Session).
 */
@Interface()
export abstract class ProjectEvents {
  abstract notifyProjectUsers(projectId: string, event: ServerEvent): void;
}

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
