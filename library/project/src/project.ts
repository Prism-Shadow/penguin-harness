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

import type { ProjectRole } from "@prismshadow/penguin-library-session/ports";
export type { ProjectRole };

import type { ModelRefDto } from "@prismshadow/penguin-library-agent-api";
import type { TraceFileInfo } from "@prismshadow/penguin-library-trace";
import type {
  SessionSandbox,
  ApprovalMode,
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
  ModelAudioDetectRequest,
  ModelAudioDetectResponse,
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

/** Live declarations and the same notification as a manual tool binding change. */
export interface ConnectToolBindings {
  declared(): import("@prismshadow/penguin-library-model/tool-model-bindings").DeclaredBinding[];
  changed(projectId: string): void;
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
  abstract setConnectToolBindings(bindings: ConnectToolBindings): void;
  abstract setDefaultModelRef(
    projectId: string,
    ref: ModelRefDto,
    useConnectDefaults?: boolean,
  ): Promise<ModelRefDto>;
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
  abstract detectAudio(
    projectId: string,
    req: ModelAudioDetectRequest,
  ): Promise<ModelAudioDetectResponse>;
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
   * group's first key may set missing defaults and reports its suggestion as `defaultOffer`.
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
  abstract notifyProjectUsers<E extends { type: string }>(projectId: string, event: E): void;
}
