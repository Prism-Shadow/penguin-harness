/**
 * Agent and the `createAgent` entry point.
 *
 * `createAgent` is the unified way to create/load an Agent: it initializes Agent State
 * if the directory is empty, otherwise loads by agentId.
 * An Agent has exactly one Agent State and can run multiple times; the
 * Workspace is determined when a Session is created.
 *
 * A Session runs on **model contexts**, each assembled from the Agent State as it is on disk
 * the moment the context opens — Session creation, the context a completed compaction opens,
 * a resume that finds its context closed — and fixed until the context closes (see
 * `assembleContext`). The model is a fact of the context too: every rotation keeps the
 * closing context's model except the one a user's in-session switch drives, which opens the
 * next context on the model they picked (see `Session.switchModel`). The Agent object's own
 * `state` is the load-time snapshot, used for identity and initialization; no Session runs on
 * it.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import {
  agentDir,
  agentStateDirFrom,
  agentVaultPathFrom,
  assertValidId,
  assembleSystemPrompt,
  buildToolConfig,
  selectBuiltinToolsForModel,
  defaultProjectConfig,
  ensureDataRootLayout,
  ensureWorktreeMemoryMerged,
  formatModelRef,
  formatSafeConfigSyntaxWarning,
  getModel,
  listInstalledHooksFrom,
  listInstalledSkillsFrom,
  listScheduleNamesFrom,
  loadAgentState,
  loadAgentVaultFrom,
  loadProjectConfig,
  loadProjectConfigReadOnly,
  projectConfigPath,
  projectDir,
  resolveCompactionPolicy,
  providerConnectionShape,
  readExistingAgentDirState,
  resolveEntryCredential,
  resolveRoot,
  resolveSessionMemoryFrom,
  relocatedSystemPrompt,
  relocatedWorkspace,
  sameModelRef,
  sessionScratchpadDirFrom,
  systemConfigPath,
  systemConfigPathFrom,
  tracesDirFrom,
  type AgentState,
  type CompactionConfig,
  type ExistingAgentDirState,
  type InstalledHook,
  type ModelRef,
  type ModelEntry,
  type ProjectConfig,
  type SystemConfig,
} from "./state/index.js";
import { approximateTokens, GenerativeModel, ToolCallIdAllocator } from "./llm/index.js";
import { unreachableModel } from "./llm/unreachable-model.js";
import { registeredChatAudio } from "./llm/model-registry.js";
import { withholdsThinking } from "./llm/thinking-registry.js";
import { entryDefaultThinkingLevel, entryThinkingLevel } from "./llm/entry-thinking-level.js";
import { Environment } from "./environment/index.js";
import {
  Writer,
  findLatestTraceFile,
  findSessionTraceFiles,
  latestSessionId as latestTraceSessionId,
  readTraceTolerant,
  resumeTrace,
} from "./trace/index.js";
import { computeHeadroomLimits } from "./engine/compaction/index.js";
import type {
  IsolatedCompactionClientHandle,
  IsolatedCompactionClientRequest,
  RestorationPolicy,
} from "./engine/compaction/index.js";
import { ModelSwitchRefusedError, Session } from "./session.js";
import {
  scriptCompactionHook,
  scriptPreToolUseHook,
  scriptStopHook,
  scriptUserPromptHook,
} from "./hooks/script-hook.js";
import type { ScriptHookOptions } from "./hooks/script-hook.js";
import type { HookSubagentRequest, SessionHooks } from "./hooks/stop-hook.js";
import { predatesEveryPromptHooks, userPromptTrigger } from "./plugin/versions.js";
import type {
  ModelSwitchSupport,
  SessionConfig,
  SessionOpenContextOptions,
  SessionOpenedContext,
} from "./session.js";
import {
  createTempWorkspaceFrom,
  formatSessionId,
  isSessionIdToken,
  mcpConnectOutcome,
  sessionEnvironment,
} from "./internal/session-support.js";
import { compactionToolGate } from "./internal/compaction-tool-gate.js";
import { modelVisiblePath } from "./internal/model-visible-path.js";
import {
  compactionEnd,
  emptyTokenCounts,
  isEventMessage,
  isSessionMeta,
  mcpConnectBegin,
  mcpConnectEnd,
  normalizeSessionSource,
  sessionMeta,
  toolListReady,
  userText,
  withOrigin,
} from "@prismshadow/amsp/records";
import type {
  MessageOrigin,
  AmspRecord,
  SessionMetaPayload,
  SessionSource,
  TokenCounts,
  TokenUsagePayload,
} from "@prismshadow/amsp/records";
import { SUBAGENT_NAME } from "./environment/tools/run-subagent.js";
import { INPUT_SUBAGENT_NAME } from "./environment/tools/input-subagent.js";
import type { CompactionSettings, OpenContextOptions } from "./engine/context-engine.js";
import type {
  ApproveFn,
  CommandPolicyConfig,
  GenerativeModelConfig,
  ProxyEnvPolicy,
  SpawnConfiner,
  SubagentHandle,
  SubagentRunner,
  ThinkingLevelName,
  ToolConfig,
  ToolDefinition,
  VisionDescriberService,
} from "./interfaces/index.js";

/**
 * Maximum subagent spawn depth. Currently capped at 1 level (a subagent cannot spawn
 * another subagent); the depth mechanism is designed to support multiple levels —
 * raise this constant to allow deeper nesting.
 */
const MAX_SUBAGENT_DEPTH = 1;

export interface CreateAgentOptions {
  agentId?: string;
  projectId?: string;
  /** Local data root directory; defaults to `resolveRoot()` (PENGUIN_HOME or ~/.penguin/data). */
  root?: string;
  /**
   * Proxy policy for exec_command subprocess environments of every Session this Agent
   * creates or resumes — and of its subagents' Sessions, which inherit the getter (see
   * {@link ProxyEnvPolicy}: strip the proxy variables, inject an explicit proxy over the
   * inherited env, or null = pass through). The Web server threads its admin-level proxy
   * settings through here; the getter is re-read at every command spawn, so a settings
   * change needs no restart. Absent = pass through (SDK/CLI standalone use follows the
   * user's own shell environment).
   */
  proxyEnv?: () => ProxyEnvPolicy | null;
  /**
   * Harness-control variables for the command subprocesses of every Session this Agent
   * creates or resumes. The hosting server passes a policy getter here; core evaluates it
   * with each Session's own coordinates (subagent Sessions get their own agent/session
   * ids — a child Agent inherits the getter like `proxyEnv`, and its Sessions call it with
   * their own context). The returned entries override vault entries of the same name (see
   * {@link EnvironmentConfig.controlEnv}). Absent = nothing is injected (SDK/CLI
   * standalone use).
   */
  controlEnv?: (ctx: ControlEnvContext) => Record<string, string>;
  /**
   * Directories put at the FRONT of PATH for the command subprocesses — and the hook
   * scripts — of every Session this Agent creates or resumes, and of its subagents'
   * Sessions, which inherit the getter like `proxyEnv`. The Web server points it at the
   * shim directory holding its own `penguin`, so a command an Agent runs reaches the CLI
   * of the harness that is running it rather than whatever is installed globally. Re-read
   * at every spawn. Absent = PATH is untouched (SDK/CLI standalone use).
   */
  pathPrepend?: () => string[];
  /**
   * Sandbox-confinement seam for the command subprocesses of every Session this Agent
   * creates or resumes — and of its subagents' Sessions, which inherit the getter (see
   * {@link SpawnConfiner}). Host policy exactly like `proxyEnv`: re-read at every
   * spawn, so the hosting server can swap the active confiner without restarting
   * Sessions. Evaluated with the Session's coordinates, like `controlEnv`, so a host can
   * keep a policy per Session. Absent = commands spawn unconfined.
   */
  confineSpawn?: (ctx: ControlEnvContext) => SpawnConfiner | null;
  /**
   * Live confined restoration policy (`denyAll`, `maskPaths`, `protectedPaths`) per Session for
   * `restore_state`, inherited by child Agents like `confineSpawn`.
   */
  restorationPolicy?: (ctx: ControlEnvContext) => RestorationPolicy | undefined;
  /**
   * What a host adds to every Session this Agent assembles — see {@link AgentAssembly}.
   * Host policy like
   * `proxyEnv`: inherited by subagents' Agents, re-read at every Session creation so a
   * hot push that changes the set reaches the next Session without a restart.
   */
  assembly?: AgentAssembly;
}

/**
 * The host's contributions to Session assembly. Everything an Agent's own folder
 * decides (system prompt, tool selection, MCP servers, model, compaction, memory) stays
 * in its config; this is what the HOSTING PROCESS adds on top, for every Agent.
 */
export interface AgentAssembly {
  /**
   * Sections appended to the assembled system prompt, in order, each as `# <title>` +
   * text. Empty = the prompt is exactly the Agent's own.
   */
  promptSections?(): readonly PromptSection[];
  /** The host can resolve gateway capabilities for the same connection its model picker shows. */
  supportsChatAudio?(modelId: string, clientType?: string, baseUrl?: string): boolean;
  /**
   * Resolves a model credential immediately before an upstream request. Hosting processes can
   * rotate short-lived credentials here; core neither knows nor interprets the provider.
   */
  resolveModelApiKey?(context: ModelRequestContext): Promise<string | undefined>;
}

export interface ModelRequestContext {
  projectId: string;
  agentId?: string;
  sessionId?: string;
  provider: string;
  modelId: string;
}

export interface PromptSection {
  /** The `# ` heading the section is appended under. */
  title: string;
  text: string;
}

/** The Session coordinates a {@link CreateAgentOptions.controlEnv} policy is evaluated with. */
export interface ControlEnvContext {
  projectId: string;
  agentId: string;
  sessionId: string;
}

/**
 * Host identity supplied alongside an already-resolved Agent directory. Kept distinct from disk
 * location (`agentDir`): never used to derive paths or override the opened directory.
 *
 * COMPAT (remove `root` at 0.3.0): `root` is kept only for core `Agent`'s remaining legacy
 * helpers (Windows data relocation on resume, `{{PROJECT_DIR}}` prompt rendering, and cross-agent
 * subagent spawning) until those migrate off data-root coordinates.
 */
export interface AgentHostIdentity {
  projectId: string;
  agentId: string;
  /** COMPAT (remove at 0.3.0): legacy data root for prompt `{{PROJECT_DIR}}`, Windows relocation, and cross-agent subagents. */
  root?: string;
}

/** Options for opening an `Agent` bound authoritatively to a resolved Agent directory. */
export interface OpenAgentDirectoryOptions {
  /** Authoritative resolved Agent directory on disk. */
  agentDir: string;
  /** Dynamic Project config reader; consumers decide when to read. */
  projectConfig?: () => Promise<ProjectConfig>;
  /** Optional host identity, kept distinct from disk location `agentDir`. */
  identity?: AgentHostIdentity;
  proxyEnv?: () => ProxyEnvPolicy | null;
  controlEnv?: (ctx: ControlEnvContext) => Record<string, string>;
  pathPrepend?: () => string[];
  confineSpawn?: (ctx: ControlEnvContext) => SpawnConfiner | null;
  /** See {@link CreateAgentOptions.restorationPolicy}. */
  restorationPolicy?: (ctx: ControlEnvContext) => RestorationPolicy | undefined;
  assembly?: AgentAssembly;
}

export interface CreateSessionOptions {
  /** Workspace for this run; if unspecified, a temporary Workspace is created under the Agent directory. */
  workspaceDir?: string;
  /**
   * Model used for this Session (upstream model_id); must be given together with `provider`.
   * Omit both to use the Project's default Model.
   */
  modelId?: string;
  /**
   * Provider grouping for `modelId`: the two together form the paired reference. It is never
   * inferred, so it's "both or neither" — either half alone is an error, not a lookup.
   */
  provider?: string;
  /**
   * Thinking level for this Session — a tri-state:
   * - a `ThinkingLevelName` pins the level, as it applies on the Session's model;
   * - `undefined` (omitted) pins the config chain's level read at creation: the Agent's
   *   explicit `model.thinking_level` > the Project's `default_chat.thinking_level` > the
   *   model's own default (see `configuredThinkingLevel`), as it applies on the Session's model. The
   *   created Session holds it (`Session.thinkingLevel`), for the host to store and show;
   * - `null` means "no thinking level": the config fallback is suppressed entirely
   *   (nothing goes into the LLM config).
   * Subagent spawning passes the parent Session's effective level (its level, or `null`
   * when the parent has none) unless the spawn requests an explicit level (`run_subagent`'s
   * `thinking_level`) — either way a child Session never falls back to the child Agent's
   * own config.
   */
  thinkingLevel?: ThinkingLevelName | null;
  /**
   * Explicit credentials; if unspecified, falls back to the credentials in the Project config,
   * then to what MMSP's routed client does with no key: it reads its vendor's `*_API_KEY` for
   * its own default endpoint, and refuses any other base URL, which reaches the caller as a
   * ModelCredentialError at creation; see resolveEntryCredential.
   */
  apiKey?: string;
  baseUrl?: string;
  /** Internal use: this Session's depth in the subagent spawn chain (0 at the top level), used to cap spawn depth. */
  subagentDepth?: number;
  /**
   * What kind of conversation this is, recorded in session_meta; absent = `user`, a person's.
   * The subagent spawn site passes `subagent`; a host passes the source its caller stands for
   * (the server: `schedule` for a scheduled task, `cli` for `penguin run`, `api` for the Agent API,
   * `company` for company mode's desk and ticket Sessions).
   */
  source?: SessionSource;
  /**
   * The id to create the Session under; absent, a new one is minted. For a host that recorded a
   * Session before its first run and has lost the runtime object since (a process restart): such
   * a Session has no Trace to resume from, and recreating it under a new id would orphan
   * everything the host keyed by the old one. The id must consist of letters, digits, `-` and
   * `_` (every minted id does), and must have no Trace under this Agent yet: one that has is
   * resumed with `resumeSession`, never created again.
   */
  sessionId?: string;
}

export interface ResumeSessionOptions {
  /** Id of the Session to resume. */
  sessionId: string;
  /** Explicit credentials; if unspecified, falls back to the Project config, then to the vendor's environment variable on the same terms as CreateSessionOptions.apiKey. */
  apiKey?: string;
  baseUrl?: string;
  /**
   * Resume even when the model the Trace names can no longer be reached — removed from the
   * Project config, or with a client that cannot be built (a deleted key) — where resume
   * otherwise throws. For a host that resumes the Session only to switch it to another model:
   * the switch sends that model nothing and hands the history over by Trace path (see
   * Session.switchModel). The context it leaves is never opened (no MCP connect, no history),
   * and a Session that is run on it instead ends every request `fatal` with that reason.
   */
  allowUnreachableModel?: boolean;
}

/**
 * What an embedder may bind to one Session beside its options. Apart from them on purpose: the
 * options cross to a Session package that carries its own copy of core, and there only plain
 * data has the same type on both sides.
 */
export interface SessionHostOptions {
  /** This Session's restoration policy, in place of the Agent's (see {@link CreateAgentOptions.restorationPolicy}). */
  restorationPolicy?: () => RestorationPolicy | undefined;
}

/**
 * The facts fixed for a Session's lifetime — every model context of the Session is opened
 * against them. Everything else a context runs with — the model included — comes from the
 * Agent State and the Project config as they are on disk when the context opens (see
 * `Agent.assembleContext`).
 */
interface SessionSpec {
  sessionId: string;
  workspaceDir: string;
  /** The model the Session was created on (or resumed on). The model a context runs on is the context's own fact (see AssembledContext.modelEntry); this one only says which entry the credentials below were given for. */
  creationRef: ModelRef;
  /**
   * Explicit credentials the SDK caller gave (CreateSessionOptions / ResumeSessionOptions
   * `apiKey` / `baseUrl`). They were given for `creationRef` and apply to that entry alone: a
   * context an in-session switch opens on another model runs on that entry's own configured
   * credentials (a key handed in for one vendor must never be sent to another).
   */
  credentialOverride: { apiKey: string | undefined; baseUrl: string | undefined };
  /**
   * The Session's thinking-level pin, the tri-state of {@link CreateSessionOptions.thinkingLevel}:
   * a value pins every context opened from now on (createSession always resolves one, unless
   * asked for `null`); `null` runs them without a level; `undefined` (a resumed Session) reads
   * the Agent config's default when each context opens. Fixed at
   * creation: a mid-session change (`Session.thinkingLevel`) is engine state — it rides
   * requests but reshapes no context and never lands here.
   */
  thinkingLevel: ThinkingLevelName | null | undefined;
  subagentDepth: number;
  source: SessionSource;
}

/**
 * A Session's runtime components, assembled once by `buildRuntime` (shared by createSession
 * and resumeSession) around the context the Session starts in.
 */
interface SessionRuntime {
  /** Session-lifetime Environment, equipped with the initial context's toolset and vault (a later context re-equips it — see openNextContext). */
  environment: Environment;
  /**
   * Opens the Session's FIRST context, lazily at the start of the first run: resolves the
   * toolset (the Environment's first listTools connects any configured MCP Servers,
   * published through `opts.emit` as the connect pair, then the toolset record) and builds
   * that context's LLM object. Kept out of createSession on purpose — Session creation
   * stays instant and the records stream on the run. The same opening procedure as
   * `openNextContext`: only what is being opened differs.
   */
  bootstrap: (opts: OpenContextOptions) => Promise<{ llm: GenerativeModel }>;
  /**
   * Opens the context that follows a completed compaction (see ContextEngineDeps.openNextContext):
   * the whole configuration assembled anew from the Agent State, the Environment re-equipped
   * with it, then the same opening procedure as `bootstrap` — and the session_meta recording
   * the context alongside its engine settings, with the hooks the context runs with.
   */
  openNextContext: (opts: SessionOpenContextOptions) => Promise<SessionOpenedContext>;
  /** The running context's command policy — follows the rotation (see SessionConfig.commandPolicy). */
  commandPolicy: () => CommandPolicyConfig | undefined;
  /** The running context's model entry — follows the rotation (see `compactionReader`). */
  modelEntry: () => ModelEntry | undefined;
  /** Builds isolated compaction clients for `summarize_model` and `overflow_trim_head`. */
  createIsolatedCompactionClient: (
    req: IsolatedCompactionClientRequest,
  ) => Promise<IsolatedCompactionClientHandle | null>;
  /** The composition layer's half of an in-session model switch (see SessionConfig.modelSwitch). */
  modelSwitch: ModelSwitchSupport;

  createBareLLM: () => GenerativeModel;
  /** The child-session runner the run_subagent tool uses; sessionHooks' subagent spawner shares it. */
  subagentRunner: SubagentRunner;
}

/**
 * What one model context runs with, assembled from the Agent State as it was on disk at the
 * moment the context opened; immutable for the context's lifetime.
 */
interface AssembledContext {
  /** The Project config snapshot used when this context was assembled. */
  projectConfig: ProjectConfig;
  /** The model this context runs on: its entry as resolved from the Project config when the context opened — reference, credentials, window and per-model annotations. */
  modelEntry: ModelEntry;
  /** Shared by input storage and request assembly for the lifetime of this context. */
  modelHasAudio: boolean;
  systemPrompt: string;
  /** The vault's values, for the Environment's command subprocesses; only the key names enter the prompt. */
  vault: Record<string, string>;
  toolConfig: ToolConfig;
  /** The Project's command policy as read when this context opened (`[command_policy]` of `.project_config.toml`) — Project-owned rather than Agent State, rotated on the same strict-tier schedule. */
  commandPolicy: CommandPolicyConfig | undefined;
  /** The context's effective thinking level: the Session's pin, or the config default read now. */
  thinkingLevel: ThinkingLevelName | undefined;
  maxTokens: number | undefined;
  requestTimeoutMs: number | undefined;
  /** `system_config.max_turns`; the engine treats absent as unlimited (-1). */
  maxTurns: number | undefined;
  compaction: CompactionSettings;
  /**
   * The hook packages this context consults: the ones installed in `agent_state/hooks/`
   * when it opened. Empty with `hooks.enabled: false` — the one switch over all of them,
   * the packages stay installed — and for a child Session, which carries no hooks: a
   * subagent's work belongs to its parent's Trace, and a child could not spawn a subagent
   * anyway.
   */
  hookPackages: InstalledHook[];
  /** The session_meta describing this context: the prompt and the model it runs with, and the Session-fixed facts. */
  meta: SessionMetaPayload;
}

// Compaction-threshold derivation (`effectiveMaxContextLength`) lives with the rest of the
// window arithmetic in llm/context-limits.ts; re-exported by llm/index.js.

/**
 * The Session's compaction settings as they follow from a `compaction` section: defaults
 * filled in, the threshold capped by what the model's window leaves room for, and an unknown
 * mode read as the default `summarize`.
 *
 * Stated once because two callers need the same answer from the same input — the context
 * assembly below, and the live re-reader every checkpoint calls (see `compactionReader`). Two
 * copies of the rule would let a running Session compact at a threshold no rotation would
 * have chosen.
 */
function resolveCompaction(
  projectCompaction: unknown,
  agentCompaction: CompactionConfig | undefined,
  modelEntry: ModelEntry | undefined,
  scratchpadDir: string,
): CompactionSettings {
  const scratchpad = modelVisiblePath(scratchpadDir);
  const resolved = resolveCompactionPolicy({
    project: projectCompaction,
    agent: agentCompaction,
    ...(modelEntry?.context_window !== undefined
      ? { contextWindow: modelEntry.context_window }
      : {}),
    scratchpadDir: scratchpad,
  });
  return {
    maxContextLength: resolved.maxContextLength,
    maxSessionTurns: resolved.maxSessionTurns,
    mode: resolved.mode,
    prompt: resolved.prompt,
    maxRounds: resolved.maxRounds,
    reminder: resolved.reminder,
    handoffNote: resolved.handoffNote,
    ...(resolved.postTurnRatio !== undefined ? { postTurnRatio: resolved.postTurnRatio } : {}),
    maxConsecutiveFailures: resolved.maxConsecutiveFailures,
    pruneToolOutputs: resolved.pruneToolOutputs,
    retainTokens: resolved.retainTokens,
    ...(resolved.summarizeModel !== undefined ? { summarizeModel: resolved.summarizeModel } : {}),
    restoreState: resolved.restoreState,
    policy: resolved,
    configDigest: resolved.configDigest,
  };
}

/**
 * The credential and protocol a Session's (or a describer's) client is built with for a model
 * entry: the explicit override, else the entry's own fields, else its group's
 * `[providers.<id>]` table — the file's values only, never the catalog's
 * (resolveEntryCredential) — and nothing for a field none of them sets, which MMSP's routed
 * client then fills in by its own rule.
 */
function entryCredential(
  entry: ModelEntry,
  config: ProjectConfig,
  opts: { apiKey?: string | undefined; baseUrl?: string | undefined },
): { apiKey?: string; baseUrl?: string; clientType?: string } {
  return resolveEntryCredential(
    entry,
    providerConnectionShape(config.providers?.[entry.provider]),
    opts,
  );
}

/** An explicit SDK connection override belongs to the creation model alone. */
function contextCredential(entry: ModelEntry, config: ProjectConfig, spec: SessionSpec) {
  return entryCredential(
    entry,
    config,
    sameModelRef(entry, spec.creationRef) ? spec.credentialOverride : {},
  );
}

/**
 * Builds, and discards, the client a Session on this entry would get, so that whatever its
 * construction refuses surfaces before the Session leaves anything on disk: MMSP's refusal of a
 * keyless base URL (a ModelCredentialError) or a provider SDK's own missing credential — both of
 * which hosts file as a missing credential (the server's `isMissingCredential`). Nothing is
 * sent.
 */
function checkEntryClient(
  entry: ModelEntry,
  config: ProjectConfig,
  opts: { apiKey?: string | undefined; baseUrl?: string | undefined },
): void {
  void new GenerativeModel({
    modelId: entry.model_id,
    ...entryCredential(entry, config, opts),
    tools: [],
  });
}

/** Domain error preserving any underlying rejection from a dynamic `projectConfig()` reader. */
export class ProjectConfigReadError extends Error {
  readonly code = "project_config_read_failed" as const;

  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = "ProjectConfigReadError";
  }
}

/** Cross-bundle-safe predicate for Project config acquisition failures (distinct from Session/Trace errors). */
export function isProjectConfigReadError(
  err: unknown,
): err is Error & { readonly code: "project_config_read_failed"; readonly cause?: unknown } {
  return (
    err instanceof ProjectConfigReadError ||
    (err instanceof Error && (err as { code?: unknown }).code === "project_config_read_failed")
  );
}

/** Cross-bundle-safe predicate for missing Project `default_model` in `Agent.createSession`. */
export function isNoDefaultModelError(err: unknown): boolean {
  return err instanceof Error && (err as { code?: unknown }).code === "no_default_model";
}

/** Cross-bundle-safe predicate for an unconfigured model reference in `Agent.createSession`. */
export function isModelNotConfiguredError(err: unknown): boolean {
  return err instanceof Error && (err as { code?: unknown }).code === "model_not_configured";
}

/** Model id carried on a creation error when resolved before credential/runtime validation failed. */
export function createSessionErrorModelId(err: unknown): string | undefined {
  return err !== null &&
    typeof err === "object" &&
    typeof (err as { modelId?: unknown }).modelId === "string"
    ? (err as { modelId: string }).modelId
    : undefined;
}

function attachErrorModelId(err: unknown, modelId: string): unknown {
  if (err instanceof Error) {
    if (typeof (err as { modelId?: unknown }).modelId === "string") return err;
    if (Object.isExtensible(err)) {
      try {
        Object.defineProperty(err, "modelId", {
          value: modelId,
          configurable: true,
          enumerable: false,
        });
        return err;
      } catch {
        // Fall through to cause-preserving wrapper if defineProperty is disallowed.
      }
    }
    const wrapped = new Error(err.message, { cause: err });
    wrapped.name = err.name;
    return Object.assign(wrapped, { modelId });
  }
  return Object.assign(new Error(String(err), { cause: err }), { modelId });
}

function isLegacyAgentState(state: ExistingAgentDirState): state is AgentState {
  return (
    "root" in state &&
    typeof state.root === "string" &&
    "projectId" in state &&
    typeof state.projectId === "string" &&
    "agentId" in state &&
    typeof state.agentId === "string"
  );
}

/** The message for a model reference that names no entry in the Project config. */
function modelNotConfigured(ref: ModelRef): string {
  return `Model is not in the Project config: ${formatModelRef(ref)}. Use \`penguin config model list\` to see the configured models, or \`penguin config model add\` to add one.`;
}

/**
 * Output cap for meta requests (title generation / vision describing): these carry their own
 * small hardcoded budget, tightened further by the entry's per-model `max_tokens` when that is
 * smaller — a cap the user pinned below the budget must bind every request to that model. The
 * budget is never raised. A non-positive cap (-1 = uncapped) never tightens: Math.min against
 * it would send max_tokens -1 on the wire, and meta requests must keep their small budget.
 */
export function metaMaxTokens(budget: number, modelCap: number | undefined): number {
  return modelCap !== undefined && modelCap > 0 ? Math.min(budget, modelCap) : budget;
}

/** The assembled prompt plus the host's sections, each under its own heading. */
function withPromptSections(prompt: string, sections: readonly PromptSection[]): string {
  if (sections.length === 0) return prompt;
  return [prompt, ...sections.map((s) => `# ${s.title}\n${s.text}`)].join("\n\n");
}

/**
 * Create or load an Agent (the one init-enabled use of `loadAgentState`). A data root still in
 * the layout before `projects/` is migrated first when no server holds it, and refused while one
 * does (state/layout-migration/, until 1.0).
 */
export async function createAgent(opts: CreateAgentOptions = {}): Promise<Agent> {
  await ensureDataRootLayout(opts.root ?? resolveRoot());
  // Old per-worktree Workspace Memory joins its main checkout's (until 1.0, see the module).
  await ensureWorktreeMemoryMerged(opts.root ?? resolveRoot());
  const state = await loadAgentState({
    ...(opts.agentId !== undefined ? { agentId: opts.agentId } : {}),
    ...(opts.projectId !== undefined ? { projectId: opts.projectId } : {}),
    ...(opts.root !== undefined ? { root: opts.root } : {}),
    init: {},
  });
  const projectConfig = await loadProjectConfig(state.root, state.projectId);
  return new Agent(
    state,
    projectConfig,
    opts.proxyEnv,
    opts.controlEnv,
    opts.pathPrepend,
    opts.confineSpawn,
    opts.assembly,
    opts.restorationPolicy,
  );
}

export class Agent<S extends ExistingAgentDirState = AgentState> {
  /** Authoritative resolved Agent directory on disk (state, traces, scratchpad, workspaces, vault, skills, hooks, memory, schedules). */
  private readonly dir: string;
  /** Host identity kept distinct from disk location `dir`; populated from `binding.identity` or legacy `state`. */
  private readonly identity: AgentHostIdentity | undefined;
  /** Dynamic per-operation ProjectConfig loader (supplied when opened via `Agent.fromDirectory`). */
  private readonly readProjectConfig: (() => Promise<ProjectConfig>) | undefined;

  constructor(
    readonly state: S,
    /** The Project config as this Agent last read it from disk (see `projectConfig`). */
    private config: ProjectConfig,
    /** See {@link CreateAgentOptions.proxyEnv}; forwarded into every Session's Environment. */
    private readonly proxyEnv?: () => ProxyEnvPolicy | null,
    /** See {@link CreateAgentOptions.controlEnv}; evaluated per Session with that Session's coordinates. */
    private readonly controlEnv?: (ctx: ControlEnvContext) => Record<string, string>,
    /** See {@link CreateAgentOptions.pathPrepend}; forwarded into every Session's Environment and hooks. */
    private readonly pathPrepend?: () => string[],
    /** See {@link CreateAgentOptions.confineSpawn}; evaluated per Session with that Session's coordinates. */
    private readonly confineSpawn?: (ctx: ControlEnvContext) => SpawnConfiner | null,
    /** See {@link CreateAgentOptions.assembly}; read at every Session creation. */
    private readonly assembly?: AgentAssembly,
    /** See {@link CreateAgentOptions.restorationPolicy}; evaluated per Session with that Session's coordinates. */
    private readonly restorationPolicy?: (ctx: ControlEnvContext) => RestorationPolicy | undefined,
    binding?: Pick<OpenAgentDirectoryOptions, "agentDir" | "projectConfig" | "identity">,
  ) {
    if (binding !== undefined) {
      this.dir = path.resolve(binding.agentDir);
      this.identity = binding.identity;
      this.readProjectConfig =
        binding.projectConfig ?? (() => Promise.resolve(defaultProjectConfig()));
    } else if (isLegacyAgentState(state)) {
      this.dir = agentDir(state.root, state.projectId, state.agentId);
      this.identity = {
        projectId: state.projectId,
        agentId: state.agentId,
        root: state.root,
      };
      this.readProjectConfig = undefined;
    } else {
      throw new Error(
        "Agent requires either legacy AgentState coordinates or a directory binding.",
      );
    }
  }

  /**
   * Constructs an `Agent` bound authoritatively to a resolved directory on disk, with an optional
   * per-operation `projectConfig` reader and separate host identity. Never infers parents/roots
   * and never fabricates coordinate placeholders.
   */
  static fromDirectory(
    loaded: ExistingAgentDirState,
    opts: OpenAgentDirectoryOptions,
  ): Agent<ExistingAgentDirState> {
    return new Agent(
      loaded,
      defaultProjectConfig(),
      opts.proxyEnv,
      opts.controlEnv,
      opts.pathPrepend,
      opts.confineSpawn,
      opts.assembly,
      opts.restorationPolicy,
      opts,
    );
  }

  /**
   * COMPAT (remove at 0.3.0): residual legacy data-root scope used only for Windows data
   * relocation on resume, `{{PROJECT_DIR}}` prompt rendering, sibling temp-workspace checks, and
   * cross-agent subagent spawning. Never derived by walking up `this.dir`.
   */
  private legacyHostScope(): { root: string; projectId: string } | undefined {
    const root = this.identity?.root;
    const projectId = this.identity?.projectId;
    return root !== undefined && projectId !== undefined ? { root, projectId } : undefined;
  }

  private controlContext(sessionId: string): ControlEnvContext {
    return {
      projectId: this.identity?.projectId ?? "",
      agentId: this.identity?.agentId ?? "",
      sessionId,
    };
  }

  /**
   * The Project config as this Agent last read it from disk: when it was created, and again
   * whenever a model switch resolved its target (see `loadFreshProjectConfig`). Conventional
   * direct SDK callers (`createAgent`) read this; directory-opened Agents read dynamically per
   * operation via `readProjectConfig`.
   */
  get projectConfig(): ProjectConfig {
    return this.config;
  }

  /**
   * A Session's default thinking level when no explicit per-session level is given — the
   * resolution chain (the single rule, keep both sites on it): the Agent's explicit
   * `model.thinking_level` > the Project's `default_chat.thinking_level` > the model's own
   * default level (MMSP) > none. There is no built-in level: every Agent is written with one
   * (at creation, and by the one-time migration for those stored before), so the last two rungs
   * answer only for a config edited by hand. Read against the Agent State and the Project config
   * a context is assembled from: a new Session pins it at creation, and a resumed Session its
   * host stored no level for reads it again for each context it opens. Mirrored by the web draft
   * picker's DISPLAY (library/model's thinking-level.ts `effectiveThinkingLevel`): the picker
   * shows this effective value, and a pick writes through to the AGENT config — the project
   * default is only ever a fallback, never overwritten from there.
   */
  private configuredThinkingLevel(
    state: Pick<AgentState, "systemConfig">,
    projectConfig: ProjectConfig,
    modelEntry: ModelEntry,
  ): ThinkingLevelName | undefined {
    return (
      state.systemConfig.model?.thinking_level ??
      projectConfig.default_chat?.thinking_level ??
      entryDefaultThinkingLevel(projectConfig, modelEntry)
    );
  }

  /**
   * Assembles what a model context runs with, from the Agent State as it is on disk **now**:
   * `system_config.yaml` in full — the prompt template with its section prompts and toggles,
   * the builtin tool entries and MCP Servers, the compaction settings, `max_turns`, the
   * model defaults — plus `AGENTS.md`, the vault, the installed Skills' metadata, the
   * installed hook packages, the Memory indexes, the schedule roster and the Environment
   * values (the date included). Every
   * context opener goes through here — createSession, the context a completed compaction
   * opens (buildRuntime's openNextContext) and a resume that finds its context closed — so an
   * edit made during one context, by the user or by the model working on its own
   * configuration, lands in the next context and never in the one that is running. What
   * stays fixed is the Session itself (`spec`): id, Workspace, origin, depth and the
   * thinking-level pin. The model is the caller's to name: `modelEntry` is the entry the
   * context runs on — the closing context's for an ordinary rotation, the one the user picked
   * for a switch (see `loadFreshProjectConfig`).
   *
   * The vault's values go to the Environment's command subprocesses and only its **key
   * names** enter the prompt (so the model knows which API keys are available); Skills only
   * inject metadata (name and description) and the model reads the body on demand via shell;
   * Memory likewise injects only its index; Schedules inject only task names.
   *
   * `systemPrompt`, when given, is used instead of assembling it: a
   * resume of an open context keeps the prompt its Trace recorded, since the history
   * replayed into it was produced under that request prefix.
   * Docs: /docs/agent-loop § "Compaction".
   */
  private async assembleContext(
    spec: SessionSpec,
    modelEntry: ModelEntry,
    opts: {
      systemPrompt?: string;
      projectConfig?: ProjectConfig;
      /** Legacy SDK Sessions keep their connection snapshot when policy is re-read from disk. */
      connectionConfig?: ProjectConfig;
    } = {},
  ): Promise<AssembledContext> {
    const dir = this.dir;
    const state = await readExistingAgentDirState(dir);
    if (state === null) {
      throw new Error(
        `Agent State is not initialized: ${systemConfigPathFrom(dir)} does not exist.`,
      );
    }
    const vault = await loadAgentVaultFrom(dir);
    // Strict-tier alongside the Agent State even though it is Project-owned: reuse the
    // per-create/per-resume config when supplied, otherwise re-read fresh for context refresh.
    const projectConfig = opts.projectConfig ?? (await this.loadFreshProjectConfig());
    // The Project's compaction defaults as the file has them: a field that can't be read must not
    // take the others with it (see resolveCompactionPolicy).
    const fileScope = this.readProjectConfig === undefined ? this.legacyHostScope() : undefined;
    const rawCompaction =
      fileScope === undefined
        ? undefined
        : (await loadProjectConfigReadOnly(fileScope.root, fileScope.projectId).catch(() => null))
            ?.rawCompaction;
    const commandPolicy = projectConfig.command_policy;
    // Hook packages are not part of the request prefix, and are read on the same schedule
    // all the same: a package the model wrote during one context is consulted from the next.
    const child = spec.subagentDepth > 0 || spec.source === "subagent";
    const hookPackages =
      child || state.systemConfig.hooks?.enabled === false ? [] : await listInstalledHooksFrom(dir);
    let systemPrompt = opts.systemPrompt;
    if (systemPrompt === undefined) {
      const installedSkills = await listInstalledSkillsFrom(dir);
      // Schedule task names for the {{SCHEDULES}} roster (names only; the files' contents are
      // the server-side scheduler's concern).
      const scheduleNames = await listScheduleNamesFrom(dir);
      // Memory for this Session: null when the Agent has Memory off; a temporary Workspace
      // gets the user scope only (nothing written against it could ever be read back).
      const legacyScope = this.legacyHostScope();
      const memory = await resolveSessionMemoryFrom({
        agentDir: dir,
        workspaceDir: spec.workspaceDir,
        enabled: state.systemConfig.memory?.enabled !== false,
        ...(legacyScope !== undefined ? { legacyScope } : {}),
      });
      systemPrompt = withPromptSections(
        assembleSystemPrompt(
          state,
          sessionEnvironment(spec.workspaceDir, spec.sessionId, {
            agentId: this.identity?.agentId ?? "",
            projectDir: legacyScope ? projectDir(legacyScope.root, legacyScope.projectId) : "",
            provider: modelEntry.provider,
            modelId: modelEntry.model_id,
          }),
          Object.keys(vault),
          installedSkills,
          memory,
          scheduleNames,
        ),
        this.assembly?.promptSections?.() ?? [],
      );
    }

    // Tool exposure is capped by depth: a (leaf) child Agent that has reached the max spawn
    // depth no longer gets run_subagent or input_subagent (the latter depends on the
    // subagent_id produced by the former, so exposing it alone is meaningless). Tool entries
    // are also selected by the context model's type through their forModel annotation
    // (entries without it are unaffected — the built-in set carries none; read_file decides
    // per model at runtime through the injected vision describer), and a model that views
    // images gets read_file without the `prompt` it would put to the vision model.
    const canSpawn = spec.subagentDepth < MAX_SUBAGENT_DEPTH;
    const baseToolConfig = buildToolConfig(state);
    const modelVision = modelEntry.vision !== false;
    let customTools = selectBuiltinToolsForModel(baseToolConfig.customTools, modelVision);
    if (!canSpawn) {
      customTools = customTools.filter(
        (d) =>
          d.name !== SUBAGENT_NAME &&
          d.name !== INPUT_SUBAGENT_NAME &&
          // Legacy entry still present in stale stored configs; the registry no longer
          // assembles it, this just keeps the leaf filter symmetrical.
          d.name !== "kill_subagent",
      );
    }
    const toolConfig: ToolConfig = { ...baseToolConfig, customTools };

    // The context's base thinking level — the Session's tri-state pin: a value wins over
    // every config; `null` — how subagent spawning says "the parent has none" — suppresses
    // the config fallback entirely; only `undefined` (no pin) reads the config chain,
    // against this context's State (Agent explicit > Project default_chat > the model's own
    // default, see configuredThinkingLevel). A per-request parameter, not part of the
    // prefix: this is only the base the Session's live pin overrides; `session_meta` does not
    // record it (each request's `request_begin` records the level it went out at).
    const pin = spec.thinkingLevel;
    const thinkingLevel =
      pin === null
        ? undefined
        : (pin ?? this.configuredThinkingLevel(state, projectConfig, modelEntry));

    // Compaction config: this context's baseline (Agent override > Project default > model-aware
    // built-in defaults). Re-read live at every compaction checkpoint through `compactionReader`.
    const compaction = resolveCompaction(
      rawCompaction ?? projectConfig.compaction,
      state.systemConfig.compaction,
      modelEntry,
      sessionScratchpadDirFrom(dir, spec.sessionId),
    );

    // session_meta: this context's runtime configuration — the assembled prompt goes both to
    // the LLM and in here, so the Trace can audit the actual effective value and a resume
    // rebuilds the same request prefix; the toolset travels as the tool_list_ready event (it
    // is only known once the context's MCP Servers connected).
    const meta: SessionMetaPayload = {
      session_id: spec.sessionId,
      provider: modelEntry.provider,
      model_id: modelEntry.model_id,
      model_context_window: modelEntry.context_window ?? "unknown",
      system_prompt: systemPrompt,
      agent_state: state.stateDir,
      workspace: spec.workspaceDir,
      source: spec.source,
    };

    return {
      projectConfig,
      modelEntry,
      modelHasAudio: this.entryHasAudio(modelEntry, opts.connectionConfig ?? projectConfig, spec),
      systemPrompt,
      vault,
      toolConfig,
      commandPolicy,
      thinkingLevel,
      // Configured output cap: the entry's per-model annotation wins over the Agent's
      // system_config value; unset inherits the Agent value. This is a ceiling, not the
      // literal wire value: GenerativeModel clamps each request's effective cap to the model's
      // own output limit (`max_output_tokens`) and to what the entry's context window can
      // still fit (see llm/context-limits.ts, issue #218).
      maxTokens: modelEntry.max_tokens ?? state.systemConfig.model?.max_tokens,
      requestTimeoutMs: state.systemConfig.model?.timeoutMs,
      // Max turns is an Agent runtime parameter (system_config), not a Session option.
      maxTurns: state.systemConfig.max_turns,
      compaction,
      hookPackages,
      meta,
    };
  }

  /**
   * Whether a client of this Session on `entry` may be sent audio: what the entry declares,
   * which holds for the endpoint it configures, else what the host — or core's registry without
   * one — knows of the model on the connection it is reached over.
   */
  private entryHasAudio(entry: ModelEntry, config: ProjectConfig, spec: SessionSpec): boolean {
    const connection = contextCredential(entry, config, spec);
    if (
      typeof entry.audio_input === "boolean" &&
      connection.baseUrl === entryCredential(entry, config, {}).baseUrl
    ) {
      return entry.audio_input;
    }
    const supportsChatAudio = this.assembly?.supportsChatAudio ?? registeredChatAudio;
    return supportsChatAudio(entry.model_id, connection.clientType, connection.baseUrl);
  }

  /**
   * The entry `ref` names in the Project config **as it is on disk**, or undefined: the user
   * picks a switch target from the models configured now, and a long-lived Agent must not
   * answer from the ones configured when it loaded. The Agent's own copy follows the read, so
   * what is resolved against it afterwards — a subagent spawned on the model just switched to,
   * the vision model a text-only target describes images with — sees the same config.
   */
  private async readDynamicProjectConfig(): Promise<ProjectConfig> {
    try {
      return await this.readProjectConfig!();
    } catch (err) {
      if (isProjectConfigReadError(err)) throw err;
      throw new ProjectConfigReadError(err);
    }
  }

  private async loadFreshProjectConfig(updateLegacyCache = false): Promise<ProjectConfig> {
    if (this.readProjectConfig !== undefined) {
      return await this.readDynamicProjectConfig();
    }
    const legacyScope = this.legacyHostScope();
    if (legacyScope === undefined) return this.config;
    const fresh = await loadProjectConfig(legacyScope.root, legacyScope.projectId);
    if (updateLegacyCache) this.config = fresh;
    return fresh;
  }

  /**
   * Create a Session in the specified (or a temporary) Workspace.
   * Docs: /docs/sessions-and-traces § "Run model".
   */
  async createSession(opts: CreateSessionOptions & SessionHostOptions = {}): Promise<Session> {
    // Model is validated first (before creating the Workspace, so failure leaves no
    // temporary workspace behind): the reference must be the complete (provider, model_id)
    // pair — the config's unique key — and must name an entry in the Project config; a
    // reference outside the config throws immediately rather than passing silently,
    // otherwise credentials, pricing, and the context window would all be unavailable.
    // Half a reference is always an error: the missing half is never inferred, since a
    // guessed provider would send the entry's credential to a vendor nobody named.
    if ((opts.modelId === undefined) !== (opts.provider === undefined)) {
      throw new Error(
        "A model reference must be given as a (provider, model_id) pair: both must be specified, or neither (to use the Project's default model).",
      );
    }
    // Read ProjectConfig once locally for this createSession call when a dynamic reader is
    // supplied so concurrent creates on the same opened Agent never overwrite each other.
    const projectConfig =
      this.readProjectConfig !== undefined ? await this.readDynamicProjectConfig() : this.config;
    let ref: ModelRef;
    if (opts.modelId !== undefined && opts.provider !== undefined) {
      ref = { provider: opts.provider, model_id: opts.modelId };
    } else if (projectConfig.default_model) {
      ref = projectConfig.default_model;
    } else {
      throw Object.assign(
        new Error(
          "No modelId was specified and the Project config has no default_model. Use `penguin config model add/default` to set the default model.",
        ),
        { code: "no_default_model" },
      );
    }
    const modelEntry = getModel(projectConfig, ref);
    if (!modelEntry) {
      throw Object.assign(new Error(modelNotConfigured(ref)), { code: "model_not_configured" });
    }
    // Credentials are inlined on the model entry (single config file); an explicit
    // argument takes priority. With neither, MMSP's routed client decides what a missing key
    // means, at construction: a client built here refuses a keyless base URL its environment
    // key may not go to before the Workspace or the Trace exists. Built for that refusal alone:
    // each context's clients resolve the credential of the entry the context runs on (see
    // buildRuntime's `credentialsFor`).
    try {
      checkEntryClient(modelEntry, projectConfig, opts);
    } catch (err) {
      throw attachErrorModelId(err, modelEntry.model_id);
    }
    // A given id is checked before the Workspace for the same reason as the model: a refusal
    // must leave no temporary workspace behind.
    if (opts.sessionId !== undefined) await this.checkRecreatedSessionId(opts.sessionId);

    // An explicit Workspace must already exist as a directory: if it
    // doesn't, throw rather than auto-create (to avoid a typo silently working in
    // the wrong location); a temporary workspace is only created when unspecified.
    let workspaceDir: string;
    if (opts.workspaceDir) {
      workspaceDir = path.resolve(opts.workspaceDir);
      let stat;
      try {
        stat = await fs.stat(workspaceDir);
      } catch {
        throw new Error(
          `Workspace does not exist: ${workspaceDir}. Specify an existing directory, or omit the Workspace to use a temporary workspace.`,
        );
      }
      if (!stat.isDirectory()) {
        throw new Error(`Workspace is not a directory: ${workspaceDir}.`);
      }
    } else {
      workspaceDir = await createTempWorkspaceFrom(this.dir);
    }
    const sessionId = opts.sessionId ?? formatSessionId();
    const spec: SessionSpec = {
      sessionId,
      workspaceDir,
      creationRef: ref,
      credentialOverride: { apiKey: opts.apiKey, baseUrl: opts.baseUrl },
      thinkingLevel: opts.thinkingLevel,
      subagentDepth: opts.subagentDepth ?? 0,
      source: opts.source ?? "user",
    };
    // The first context: assembled from the Agent State on disk now (never from this Agent
    // object's load-time snapshot — a long-lived Agent, a self-spawned subagent's for
    // instance, would otherwise start Sessions on stale configuration). When opened with a
    // dynamic ProjectConfig reader, reuse this createSession call's single local result.
    const context = await this.assembleContext(
      spec,
      modelEntry,
      this.readProjectConfig !== undefined
        ? { projectConfig }
        : { connectionConfig: projectConfig },
    );
    // The level is written at creation, never left to resolve later: the config default read
    // now, or the level asked for, as it applies on this model — so the Session holds what its
    // requests go out at, and its host stores and shows exactly that (Session.thinkingLevel).
    // An explicit `null` stays "no level".
    const pinned =
      context.thinkingLevel === undefined
        ? undefined
        : entryThinkingLevel(projectConfig, modelEntry, context.thinkingLevel);
    if (pinned !== undefined) {
      spec.thinkingLevel = pinned;
      context.thinkingLevel = pinned;
    }
    let rt: SessionRuntime;
    try {
      rt = this.buildRuntime(spec, context, { projectConfig });
    } catch (err) {
      throw attachErrorModelId(err, modelEntry.model_id);
    }

    const trace = new Writer({
      tracesDir: tracesDirFrom(this.dir),
      sessionId,
    });

    const session = this.newSession(spec, context, rt, trace, this.hostExtras(sessionId, opts));
    if (pinned !== undefined) session.thinkingLevel = pinned;
    return session;
  }

  /**
   * The id a host recreates a Session under (CreateSessionOptions.sessionId) must name Trace
   * files inside the Trace directory, and must have none yet: a second Writer under the id of a
   * Session that has a Trace would write a new opening into a history it never read.
   */
  private async checkRecreatedSessionId(sessionId: string): Promise<void> {
    if (!isSessionIdToken(sessionId)) {
      throw new Error(
        `Cannot create a Session under the id ${JSON.stringify(sessionId)}: an id may contain only letters, digits, "-" and "_".`,
      );
    }
    const dir = tracesDirFrom(this.dir);
    if ((await findLatestTraceFile(dir, sessionId)) !== null) {
      throw new Error(
        `Session ${sessionId} already has a Trace, so it cannot be created again; resume it instead.`,
      );
    }
  }

  /**
   * Resume an existing Session and continue the conversation.
   *
   * The resume source is the Session's **latest-index** Trace file: the Session-fixed facts
   * are read from its `session_meta` (the Workspace carries over from the original Session and
   * cannot be changed), the model is the one that file's `session_meta` records — or, when the
   * file ends with a completed switch's `session_update` that no request followed, the model it
   * names, which the next context opens on — and the context is assembled from the current Agent
   * State, keeping the recorded system prompt when the file's context is still open (see
   * below). A resume never changes the model on its own; switching goes through
   * `Session.switchModel`. The replayed,
   * already-committed history is injected once via MMSP's
   * setHistory (used only on resume); any leftover input is rebuilt as carry-over (paired
   * fallback placeholders are synthesized in memory only, never written to the Trace).
   * Messages after resume continue in the original Trace file (the file follows the
   * context, not the date), and Token / turn-count stats carry over from their original
   * values.
   * Docs: /docs/sessions-and-traces § "Session recovery".
   */
  async resumeSession(opts: ResumeSessionOptions & SessionHostOptions): Promise<Session> {
    const { sessionId } = opts;
    const dir = tracesDirFrom(this.dir);
    const allShards = await findSessionTraceFiles(dir, sessionId);
    const located = allShards.at(-1);
    if (!located) {
      throw new Error(
        `Session does not exist: ${sessionId} (no matching Trace file found under ${dir}).`,
      );
    }

    // Load the active shard, the immediate predecessor shard (for verifying pre-open carried turns
    // and predecessor closure spans), and at most the newest predecessor shard carrying a
    // `token_usage` record when the active shard has none.
    const latestMessages = await readTraceTolerant(located.path);

    const shardByIndex = new Map<number, (typeof allShards)[number]>();
    for (const s of allShards) shardByIndex.set(s.index, s);

    let predecessorMessages: AmspRecord[] | undefined;
    const immPred = shardByIndex.get(located.index - 1);
    if (immPred) {
      try {
        predecessorMessages = await readTraceTolerant(immPred.path);
      } catch {
        // Missing/unreadable immediate predecessor degrades cleanly via standalone replay rules.
      }
    }

    const findLastUsageIn = (msgs: readonly AmspRecord[]): TokenCounts | null => {
      for (let k = msgs.length - 1; k >= 0; k--) {
        const rec = msgs[k]!;
        if (isEventMessage(rec)) {
          const p = rec.payload as Partial<TokenUsagePayload>;
          if (p.type === "token_usage" && p.session) return p.session;
        }
      }
      return null;
    };

    let fallbackSessionTokens: TokenCounts = emptyTokenCounts();
    const shardCache = new Map<number, AmspRecord[]>();
    shardCache.set(located.index, latestMessages);
    if (predecessorMessages !== undefined && located.index > 1) {
      shardCache.set(located.index - 1, predecessorMessages);
    }
    const allShardMessages: AmspRecord[][] = [];
    for (const sh of allShards) {
      let recs = shardCache.get(sh.index);
      if (recs === undefined) {
        recs = await readTraceTolerant(sh.path).catch(() => []);
        shardCache.set(sh.index, recs);
      }
      allShardMessages.push(recs);
    }
    if (findLastUsageIn(latestMessages) === null) {
      for (let i = allShards.length - 2; i >= 0; i--) {
        const found = findLastUsageIn(allShardMessages[i]!);
        if (found !== null) {
          fallbackSessionTokens = found;
          break;
        }
      }
    }

    // A file a compaction closed opens its next context here, so a hand-off note it ended with
    // is built from the template on disk now — the built-in one while the config can't be read.
    let handoffNote: string | undefined;
    try {
      ({ handoffNote } = await this.compactionReader(
        () => undefined,
        sessionScratchpadDirFrom(this.dir, sessionId),
      )());
    } catch {
      handoffNote = undefined;
    }

    const baseResumeOpts = {
      tracePath: located.path,
      sessionId,
      shardIndex: located.index,
      ...(predecessorMessages !== undefined ? { predecessorMessages } : {}),
      ...(allShardMessages.length > 1 ? { allShardMessages } : {}),
      ...(fallbackSessionTokens.total > 0 ? { fallbackSessionTokens } : {}),
      ...(handoffNote !== undefined ? { handoffNote } : {}),
    };
    let resumed = resumeTrace(latestMessages, baseResumeOpts);
    if (!resumed.meta) {
      throw new Error(`Trace is missing session_meta and cannot be resumed: ${located.path}`);
    }
    const meta = resumed.meta.payload;
    // Model reference is stored as a pair in session_meta; a missing provider means legacy data (no migration since the product hasn't shipped yet).
    if (typeof meta.provider !== "string") {
      throw new Error(
        `Trace is from legacy data (session_meta is missing provider; the model reference is not split into separate fields): ${located.path}. Delete the data directory and recreate the Session.`,
      );
    }

    // The Workspace carries over from the original Session and must still exist (throw if missing, never auto-create).
    const legacyRoot = this.identity?.root;
    const workspaceDir =
      legacyRoot !== undefined ? relocatedWorkspace(legacyRoot, meta.workspace) : meta.workspace;
    let stat;
    try {
      stat = await fs.stat(workspaceDir);
    } catch {
      throw new Error(
        `The original Session's Workspace no longer exists: ${workspaceDir}; cannot resume.`,
      );
    }
    if (!stat.isDirectory()) {
      throw new Error(
        `The original Session's Workspace is not a directory: ${workspaceDir}; cannot resume.`,
      );
    }

    const projectConfig =
      this.readProjectConfig !== undefined ? await this.readDynamicProjectConfig() : this.config;
    // The Model carries over from the Trace (the latest file's paired reference, or the target
    // of a completed switch whose session_update is still pending there — the next context
    // opens on it) and must still be present in the Project config, with a client that can be
    // built — unless the caller resumes only to switch away from it (see
    // ResumeSessionOptions.allowUnreachableModel).
    const ref: ModelRef = resumed.pendingModel ?? {
      provider: meta.provider,
      model_id: meta.model_id,
    };
    const configured = getModel(projectConfig, ref);
    let unreachable: string | undefined;
    try {
      if (!configured) {
        throw new Error(
          `The original Session's Model is not in the Project config: ${formatModelRef(ref)}. Use \`penguin config model add\` to configure it again before resuming.`,
        );
      }
      // Same check as createSession (see checkEntryClient): a key deleted since the Session was
      // created surfaces here, at resume.
      checkEntryClient(configured, projectConfig, opts);
    } catch (err) {
      if (!opts.allowUnreachableModel) throw err;
      unreachable = err instanceof Error ? err.message : String(err);
    }
    // An unconfigured model's context is assembled on what its own Trace recorded of it (a
    // pending switch's target has no record of its window).
    const modelEntry: ModelEntry = configured ?? {
      ...ref,
      ...(typeof meta.model_context_window === "number" && resumed.pendingModel === undefined
        ? { context_window: meta.model_context_window }
        : {}),
    };
    if (
      modelEntry.vision === false &&
      (resumed.history.length > 0 ||
        (resumed.retainedTurns?.length ?? 0) > 0 ||
        (resumed.localTurns?.length ?? 0) > 0)
    ) {
      resumed = resumeTrace(latestMessages, { ...baseResumeOpts, targetVision: false });
    }

    // No level at resume: the host re-applies its stored value (Session.thinkingLevel) when it holds one,
    // and contexts opened without a pin read the Agent config's chain (the same chain
    // createSession uses). The source carries over from the original session_meta (a
    // resumed subagent / scheduled / CLI Session stays what it was); the on-disk value is
    // untrusted and is narrowed (a Trace from before the source was required reads as
    // `user`, the retired `benchmark` as `cli`, junk as `user`).
    const spec: SessionSpec = {
      sessionId,
      workspaceDir,
      creationRef: ref,
      credentialOverride: { apiKey: opts.apiKey, baseUrl: opts.baseUrl },
      thinkingLevel: undefined,
      subagentDepth: 0,
      source: normalizeSessionSource(meta.source),
    };
    // The context follows the Trace. A closed context (a completed compaction, or a switch
    // whose session_update is pending) is opened here for the first time — nothing was produced under any configuration yet — so it is
    // assembled from the current Agent State exactly as the compaction would have opened it,
    // and the rotation deferred to the first write records its meta at the new file's head.
    // An open context keeps the system prompt its file recorded — the history replayed into
    // it was produced under that request prefix — while its tools, Environment, vault and
    // run parameters can only come from the current Agent State: the Trace records no
    // executable configuration (tool definitions travel with every Request and are not part
    // of the history). The thinking level is a per-request parameter, not part of the
    // recorded prefix: it resolves from the pin and the config like on any other open.
    const context = await this.assembleContext(spec, modelEntry, {
      ...(this.readProjectConfig !== undefined
        ? { projectConfig }
        : { connectionConfig: projectConfig }),
      ...(resumed.contextClosed
        ? {}
        : {
            systemPrompt:
              legacyRoot !== undefined
                ? relocatedSystemPrompt(legacyRoot, meta.system_prompt)
                : meta.system_prompt,
          }),
    });
    const rt = this.buildRuntime(spec, context, {
      validateClient: unreachable === undefined,
      projectConfig,
    });

    // History is injected once into the freshly built context object as part of the lazy
    // bootstrap (setHistory is only used on resume); Session cumulative Token counts carry
    // over the same way. The wrap keeps the descriptive error: bad tool arguments in the
    // history (e.g. truncated JSON written by a third-party OpenAI-compatible endpoint)
    // throw a raw SyntaxError during conversion, and the message must indicate Trace
    // history corruption rather than a regular runtime error. With the bootstrap being
    // lazy, that corruption now surfaces on the first run instead of at resume time —
    // the price of a resume that no longer blocks on MCP connects.
    const bootstrap: typeof rt.bootstrap = async (opts) => {
      const r = await rt.bootstrap(opts);
      if (resumed.history.length > 0) {
        try {
          r.llm.setHistory(resumed.history);
        } catch (err) {
          const detail = err instanceof Error ? err.message : String(err);
          throw new Error(
            `Resume failed: the Trace history could not be injected (records may be corrupted, e.g. invalid tool-argument JSON): ${detail}`,
          );
        }
      }
      return r;
    };

    // Continue writing to the original Trace file (the Trace only records real messages; synthesized paired placeholders are re-emitted in memory alongside carry-over).
    const trace = new Writer({
      tracesDir: dir,
      sessionId,
      dateDir: located.dateDir,
      startIndex: located.index,
    });

    // A compaction the user quit out of (a compaction_begin with no end — the process died
    // mid-request) is simply an abandoned compaction: close the span with a `retryable`
    // compaction_end before any new record lands, and discard whatever half-summary it had
    // written — nothing is reconstructed from it (the original context is intact and the
    // standing threshold makes the compaction up at the next trigger). Closing the span is
    // what keeps the rest of the conversation visible: readers treat messages between the
    // paired events as compaction-internal, so an unclosed span would hide everything the
    // user sends afterwards, and tool outputs whose calls it swallowed would render as
    // "unknown tool" cards (issue #288). Best-effort like every Trace write: a failure here
    // must not block the resume itself.
    if (resumed.danglingCompaction) {
      try {
        await trace.write(compactionEnd({ ...resumed.danglingCompaction, status: "retryable" }));
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        process.stderr.write(`[trace] interrupted-compaction closure failed: ${detail}\n`);
      }
    }

    // A model that cannot be reached is sent nothing: its context opens on the stand-in (no MCP
    // connect, no history), and so does a bare request (a title) until the Session moves off it.
    const reason = unreachable;
    const standIn: Partial<SessionConfig> =
      reason === undefined
        ? {}
        : {
            bootstrap: async () => ({ llm: unreachableModel(reason) }),
            createBareLLM: () =>
              sameModelRef({ provider: session.provider, model_id: session.modelId }, ref)
                ? unreachableModel(reason)
                : rt.createBareLLM(),
          };
    const session = this.newSession(spec, context, rt, trace, {
      bootstrap,
      ...standIn,
      ...this.hostExtras(sessionId, opts),
      // session_meta is already in the original Trace file, so it isn't rewritten; on the first write after a compaction-triggered rotation, the file is split first.
      metaAlreadyWritten: true,
      initialEngineState: {
        carryOver: resumed.carryOver,
        ...(resumed.pendingSummary ? { pendingSummary: resumed.pendingSummary } : {}),
        ...(resumed.openingSummary ? { openingSummary: resumed.openingSummary } : {}),
        sessionTurns: resumed.sessionTurns,
        sessionTokens: resumed.sessionTokens,
        lastRequestTotal: resumed.lastRequestTotal,
        pendingTraceRotation: resumed.contextClosed,
        fromCompaction: resumed.contextClosed || (located.index > 1 && resumed.sessionTurns === 0),
        ...(resumed.retainedTurns !== undefined ? { retainedTurns: resumed.retainedTurns } : {}),
        ...(resumed.localTurns !== undefined ? { localTurns: resumed.localTurns } : {}),
        ...(resumed.priorOpening !== undefined ? { priorOpening: resumed.priorOpening } : {}),
        ...(resumed.compactionState !== undefined
          ? { compactionState: resumed.compactionState }
          : {}),
        modelHasVision: context.modelEntry.vision !== false,
      },
      resumedHistory: resumed.renderMessages,
    });
    return session;
  }

  private compactionReader(
    modelEntryGetter: () => ModelEntry | undefined,
    scratchpadDir: string,
  ): () => Promise<CompactionSettings> {
    const configPath = systemConfigPathFrom(this.dir);
    // An Agent opened on a directory reads its host's config; only the data-root file can be
    // cached by its identity on disk.
    const fileScope = this.readProjectConfig === undefined ? this.legacyHostScope() : undefined;
    let cachedKey: string | null = null;
    let cached: CompactionSettings | null = null;
    let lastErrorWarning: string | null = null;
    const statSig = async (file: string): Promise<string> => {
      try {
        const s = await fs.stat(file, { bigint: true });
        return `${s.mtimeNs}:${s.size}:${s.ino}`;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return "missing";
        throw err;
      }
    };
    /** What the Project says, behind a key that tells whether it said the same last time. */
    const projectState = async (): Promise<{
      key: string;
      read: () => Promise<{ config: ProjectConfig; compaction: unknown }>;
    }> => {
      if (fileScope === undefined) {
        const config = await this.loadFreshProjectConfig();
        const { compaction } = config;
        const live = modelEntryGetter();
        const window = live && getModel(config, live)?.context_window;
        const key = JSON.stringify([compaction ?? null, window ?? null]);
        return { key, read: async () => ({ config, compaction }) };
      }
      const { root, projectId } = fileScope;
      return {
        key: await statSig(projectConfigPath(root, projectId)),
        read: async () => {
          try {
            const loaded = await loadProjectConfigReadOnly(root, projectId);
            return { config: loaded.config, compaction: loaded.rawCompaction };
          } catch (tomlErr) {
            throw new Error(formatSafeConfigSyntaxWarning(".project_config.toml", tomlErr));
          }
        },
      };
    };
    return async (): Promise<CompactionSettings> => {
      const entry = modelEntryGetter();
      const modelKey = entry ? `${entry.provider}\0${entry.model_id}` : "";
      try {
        const [agentSig, project] = await Promise.all([statSig(configPath), projectState()]);
        const key = `${agentSig}|${project.key}|${modelKey}|${entry?.context_window ?? "unknown"}`;
        if (cached !== null && key === cachedKey) return cached;
        let agentRaw: string;
        try {
          agentRaw = await fs.readFile(configPath, "utf8");
        } catch (err) {
          throw new Error(
            `Failed to read system_config.yaml: ${(err as NodeJS.ErrnoException).code ?? "io_error"}.`,
          );
        }
        let parsed: unknown;
        try {
          parsed = parseYaml(agentRaw) as unknown;
        } catch (yamlErr) {
          throw new Error(formatSafeConfigSyntaxWarning("system_config.yaml", yamlErr));
        }
        if (parsed === null || typeof parsed !== "object") {
          throw new Error("Invalid Agent State config: system_config.yaml is empty or corrupted.");
        }
        const { config, compaction } = await project.read();
        const liveEntry = entry !== undefined ? (getModel(config, entry) ?? entry) : undefined;
        cached = resolveCompaction(
          compaction,
          (parsed as SystemConfig).compaction,
          liveEntry,
          scratchpadDir,
        );
        cachedKey = key;
        lastErrorWarning = null;
        return cached;
      } catch (err) {
        const detail = err instanceof Error ? err.message : "configuration error";
        if (cached !== null) {
          if (lastErrorWarning !== detail) {
            lastErrorWarning = detail;
            process.stderr.write(
              `[compaction] failed to reload compaction policy (${detail}); keeping previous valid policy.\n`,
            );
          }
          return cached;
        }
        throw err;
      }
    };
  }

  /** What no restoration may read back into a context: the Project's config (it holds keys), the Agent's vault and its state. */
  private defaultProtectedPaths(): string[] {
    const scope = this.legacyHostScope();
    return [
      ...(scope !== undefined ? [projectConfigPath(scope.root, scope.projectId)] : []),
      agentVaultPathFrom(this.dir),
      agentStateDirFrom(this.dir),
    ];
  }

  /** The part of a Session's assembly an embedder bound to it alone (see SessionHostOptions). */
  private hostExtras(sessionId: string, opts: SessionHostOptions): Partial<SessionConfig> {
    return opts.restorationPolicy !== undefined
      ? { restorationPolicy: this.wrapRestorationPolicy(sessionId, opts.restorationPolicy) }
      : {};
  }

  private wrapRestorationPolicy(
    sessionId: string,
    explicit?: () => RestorationPolicy | undefined,
  ): () => RestorationPolicy {
    const ctx = this.controlContext(sessionId);
    return (): RestorationPolicy => {
      const base = explicit ? explicit() : this.restorationPolicy?.(ctx);
      const baseProtected = base?.protectedPaths ?? [];
      return {
        ...(base?.denyAll !== undefined ? { denyAll: base.denyAll } : {}),
        ...(base?.readDisabled !== undefined ? { readDisabled: base.readDisabled } : {}),
        ...(base?.interactiveApproval !== undefined
          ? { interactiveApproval: base.interactiveApproval }
          : {}),
        ...(base?.readOnlyApproval !== undefined
          ? { readOnlyApproval: base.readOnlyApproval }
          : {}),
        ...(base?.unattendedReadAllowed !== undefined
          ? { unattendedReadAllowed: base.unattendedReadAllowed }
          : {}),
        ...(base?.maskPaths !== undefined ? { maskPaths: base.maskPaths } : {}),
        protectedPaths: [...this.defaultProtectedPaths(), ...baseProtected],
      };
    };
  }

  /**
   * Constructs the Session for `spec` running on `context` — the one assembly behind
   * createSession and resumeSession, so initialization and resumption cannot drift apart.
   * `extras` carries the resume-only fields (its history-injecting bootstrap wrapper, the
   * replay-derived engine state); spread last, so an override there wins.
   */
  private newSession(
    spec: SessionSpec,
    context: AssembledContext,
    rt: SessionRuntime,
    trace: Writer,
    extras: Partial<SessionConfig> = {},
  ): Session {
    const scratchpad = sessionScratchpadDirFrom(this.dir, spec.sessionId);
    return new Session({
      meta: context.meta,
      bootstrap: rt.bootstrap,
      cancelBootstrap: () => rt.environment.cancelMcpConnect(),
      environment: rt.environment,
      trace,
      openNextContext: rt.openNextContext,
      hooks: this.sessionHooks(rt.subagentRunner, context.hookPackages, spec),

      createBareLLM: rt.createBareLLM,
      compaction: context.compaction,
      readCompaction: this.compactionReader(rt.modelEntry, scratchpad),
      compactionToolGate: compactionToolGate(scratchpad),
      // Where every input image lands, named by a path line (see SessionConfig.imagesDir).
      imagesDir: scratchpad,
      modelHasVision: context.modelEntry.vision !== false,
      modelHasAudio: context.modelHasAudio,
      modelSwitch: rt.modelSwitch,
      ...(context.maxTurns !== undefined ? { maxTurns: context.maxTurns } : {}),
      commandPolicy: rt.commandPolicy,
      restorationPolicy: this.wrapRestorationPolicy(spec.sessionId),
      createIsolatedCompactionClient: rt.createIsolatedCompactionClient,
      ...extras,
    });
  }

  /** Id of the most recent Session under the current Agent (determined by the timestamp in session_id); returns null if there is no Session. */
  async latestSessionId(): Promise<string | null> {
    return latestTraceSessionId(tracesDirFrom(this.dir));
  }

  /**
   * Assembles a Session's runtime components (shared by createSession and resumeSession)
   * around the context it starts in — see {@link SessionRuntime} for what each part does.
   */
  private buildRuntime(
    spec: SessionSpec,
    initial: AssembledContext,
    opts: { validateClient?: boolean; projectConfig: ProjectConfig },
  ): SessionRuntime {
    const { sessionId, workspaceDir, subagentDepth } = spec;
    // The context the Session is running: the initial one, then whatever `openNextContext` last
    // opened (or a never-run Session's model switch re-assembled, see `modelSwitch` below). Its
    // model entry is the model the Session is on.
    let current = initial;
    // Session-local ProjectConfig snapshot: starts from this create/resume call's config and
    // moves only when this Session switches models or opens a refreshed context, so concurrent
    // Sessions on the same opened Agent never overwrite each other's config.
    let sessionProjectConfig = opts.projectConfig;
    const hostCtx = this.controlContext(sessionId);
    // The host's per-request credential resolver for one entry (see
    // AgentAssembly.resolveModelApiKey), when the host supplies one.
    const apiKeyResolverFor = (entry: ModelEntry): Pick<GenerativeModelConfig, "resolveApiKey"> =>
      this.assembly?.resolveModelApiKey
        ? {
            resolveApiKey: () =>
              this.assembly!.resolveModelApiKey!({
                projectId: hostCtx.projectId,
                ...(this.identity?.agentId !== undefined ? { agentId: this.identity.agentId } : {}),
                sessionId,
                provider: entry.provider,
                modelId: entry.model_id,
              }),
          }
        : {};
    // The credentials and protocol a context's LLM objects run on: the caller's explicit
    // override for the entry it was given for (the creation model), every other entry's own
    // configured connection, else its group's table — the file's, never the catalog's (see
    // entryCredential) — plus the host's resolver for that entry. A keyless base URL MMSP
    // refuses throws when the context's client is built.
    const credentialsFor = (
      entry: ModelEntry,
      cfg: ProjectConfig = sessionProjectConfig,
    ): Pick<GenerativeModelConfig, "apiKey" | "baseUrl" | "clientType" | "resolveApiKey"> => ({
      ...contextCredential(entry, cfg, spec),
      ...apiKeyResolverFor(entry),
    });
    // A row on an opt-in client (Chat Completions) sends no level until it is opted in, so a
    // level stored while the client ignored it — and the meta requests' fixed "none" — does not
    // start going out (llm/thinking-registry.ts withholdsThinking).
    const thinkingGate = (
      entry: ModelEntry,
      credentials: { clientType?: string; baseUrl?: string },
    ): { withholdThinking?: true } =>
      withholdsThinking(
        entry.model_id,
        entry.thinking_levels,
        credentials.clientType,
        credentials.baseUrl,
      )
        ? { withholdThinking: true }
        : {};
    // Child-Agent runner: injected into the run_subagent tool so it doesn't need to
    // depend on Agent/Session (breaking a circular dependency). The model can
    // optionally choose agentId (omitted = call the current Agent), the child
    // Session's model (omitted = the parent Session's model), and its thinking level
    // (omitted = the parent Session's effective level); an explicit model reference
    // is forwarded to createSession as-is and must be a complete (provider, model_id)
    // pair — half a reference is rejected there rather than being guessed here. Precheck
    // errors (depth limit exceeded / agent doesn't exist) are expressed as throws, which
    // the Environment collapses to failed.
    // Docs: /docs/interfaces § "Subagent interfaces"
    const parentAgent = this;
    const parentAgentId = this.identity?.agentId;
    const legacyScope = this.legacyHostScope();
    const subagentRunner: SubagentRunner = {
      // Spawn and run are separate: the same child Session can run for multiple turns
      // (continuing via input_subagent appending a prompt); resource cleanup is
      // consolidated in handle.dispose (called by the managing ManagedSubagentSession).
      async spawn({ agentId, modelId, provider, thinkingLevel: spawnThinkingLevel }) {
        if (subagentDepth >= MAX_SUBAGENT_DEPTH) {
          throw new Error(
            `subagent depth limit ${MAX_SUBAGENT_DEPTH} reached; not spawning another subagent`,
          );
        }
        if (agentId !== undefined && agentId !== parentAgentId) {
          if (legacyScope === undefined) {
            throw new Error(
              `subagent error: cross-agent spawn for "${agentId}" requires host project coordinates`,
            );
          }
          try {
            assertValidId("agent_id", agentId);
            await fs.access(systemConfigPath(legacyScope.root, legacyScope.projectId, agentId));
          } catch {
            throw new Error(
              `subagent error: agent "${agentId}" does not exist or is not accessible`,
            );
          }
        }
        const childAgent =
          agentId !== undefined && agentId !== parentAgentId
            ? await createAgent({
                root: legacyScope!.root,
                projectId: legacyScope!.projectId,
                agentId,
                // A child Agent loads its own vault/config, but the proxy-env, control-env
                // and spawn-confinement getters are host policy, not Agent state: the
                // subagent's commands run in the same serving process, so they follow the
                // same settings as the parent's — controlEnv is then evaluated with the
                // child Session's own coordinates.
                ...(parentAgent.proxyEnv ? { proxyEnv: parentAgent.proxyEnv } : {}),
                ...(parentAgent.controlEnv ? { controlEnv: parentAgent.controlEnv } : {}),
                ...(parentAgent.pathPrepend ? { pathPrepend: parentAgent.pathPrepend } : {}),
                ...(parentAgent.confineSpawn ? { confineSpawn: parentAgent.confineSpawn } : {}),
                ...(parentAgent.restorationPolicy
                  ? { restorationPolicy: parentAgent.restorationPolicy }
                  : {}),
                ...(parentAgent.assembly ? { assembly: parentAgent.assembly } : {}),
              })
            : parentAgent;
        // The child Session follows the PARENT Session, never the Project default: with the
        // model pair fully omitted it reuses the parent's CURRENT (provider, model_id) — the
        // model the parent's running context is on, after any in-session switch — the same
        // Project-config entry, so max_tokens / context_window / vision follow
        // automatically. An explicit pair still wins, and half a pair is forwarded as-is so
        // createSession rejects it (never silently completed from the parent's here).
        const childModel =
          modelId === undefined && provider === undefined
            ? { modelId: current.modelEntry.model_id, provider: current.modelEntry.provider }
            : {
                ...(modelId !== undefined ? { modelId } : {}),
                ...(provider !== undefined ? { provider } : {}),
              };
        // An explicit spawn-time level (run_subagent's `thinking_level`) pins the child;
        // otherwise the parent Session's creation-time level, else the base its running
        // context opened with, is passed down as a tri-state: `null` when the parent has
        // none, so the child never falls back to its own Agent config (which would apply on
        // a cross-agent spawn). A mid-session `Session.thinkingLevel` assignment is engine
        // state and is not inherited — the spawn argument exists for explicit control.
        const parentLevel =
          spec.thinkingLevel === undefined ? current.thinkingLevel : spec.thinkingLevel;
        const childSession = await childAgent.createSession({
          workspaceDir,
          ...childModel,
          thinkingLevel: spawnThinkingLevel ?? parentLevel ?? null,
          subagentDepth: subagentDepth + 1,
          source: "subagent",
        });
        return subagentHandleFor(childSession);
      },
      // Revival: a RELEASED child session resumes with its own history, model and Workspace
      // (resumeSession semantics) — reached by the panel and by input_subagent on a released
      // id alike. The owning Agent comes from the caller's record (the host's session
      // registry, or the spawn-time tombstone); omitted or self-owned reuses the parent
      // Agent instance.
      async resume({ agentId, sessionId }) {
        if (agentId !== undefined) assertValidId("agent_id", agentId);
        if (agentId !== undefined && agentId !== parentAgentId && legacyScope === undefined) {
          throw new Error(
            `subagent error: cross-agent resume for "${agentId}" requires host project coordinates`,
          );
        }
        const childAgent =
          agentId === undefined || agentId === parentAgentId
            ? parentAgent
            : await createAgent({
                root: legacyScope!.root,
                projectId: legacyScope!.projectId,
                agentId,
                ...(parentAgent.proxyEnv ? { proxyEnv: parentAgent.proxyEnv } : {}),
                ...(parentAgent.controlEnv ? { controlEnv: parentAgent.controlEnv } : {}),
                ...(parentAgent.pathPrepend ? { pathPrepend: parentAgent.pathPrepend } : {}),
                ...(parentAgent.confineSpawn ? { confineSpawn: parentAgent.confineSpawn } : {}),
                ...(parentAgent.restorationPolicy
                  ? { restorationPolicy: parentAgent.restorationPolicy }
                  : {}),
                ...(parentAgent.assembly ? { assembly: parentAgent.assembly } : {}),
              });
        const childSession = await childAgent.resumeSession({ sessionId });
        return subagentHandleFor(childSession, true);
      },
    };

    /**
     * Wraps a child Session as a SubagentHandle — shared by spawn and resume. All
     * child-session messages are tagged with an origin (the child Session id, prepended as
     * one hop from outer to inner); the first turn forwards the child's session_meta first
     * (including agent_state and other metadata) so the parent frontend can recognize the
     * nested session (for rendering, stats, approval visibility); the parent Trace skips
     * these accordingly (the child Session has its own Trace, linked by session id). A
     * resumed child has already recorded its pointer in the parent Trace at spawn time, so
     * it skips re-sending session_meta to avoid recording a duplicate subagent pointer in a
     * later Task.
     */
    function subagentHandleFor(childSession: Session, resumed = false): SubagentHandle {
      const hop: MessageOrigin = childSession.sessionId;
      let metaSent = resumed;
      return {
        sessionId: hop,
        // One-shot upfront meta for background launches (see SubagentHandle.takeMeta):
        // shares metaSent with run, so the meta reaches the parent stream exactly once
        // whichever side sends it first.
        takeMeta() {
          if (metaSent) return null;
          metaSent = true;
          return withOrigin(childSession.metaMessage, hop);
        },
        async *run({ messages, signal, approve }) {
          if (!metaSent) {
            metaSent = true;
            yield withOrigin(childSession.metaMessage, hop);
          }
          // Pass through the parent's approval callback: the child Session inherits
          // the parent Agent's approval mode (with no callback, the child engine
          // defaults to deny). The tool_call received for approval also carries the
          // origin, so the approval UI can identify which tool a subagent is calling, and
          // the child's policy reason rides along untouched.
          const childApprove: ApproveFn | undefined = approve
            ? (tc, context) =>
                context === undefined
                  ? approve(withOrigin(tc, hop))
                  : approve(withOrigin(tc, hop), context)
            : undefined;
          // The engine writes a run's input to the CHILD's own Trace but never replays
          // it to its consumer (a session's normal caller typed that input itself) —
          // here the consumer is the PARENT, whose frontend has never seen the child's
          // prompt. Forward the input messages themselves (origin-tagged) right behind the
          // run's first record — its Task's `task_begin`, which precedes the input in the
          // child's own Trace too — so the live nested view shows the child's user side
          // exactly like a reloaded one (history expansion splices the child Trace, which
          // carries these same messages, in this order). The parent engine drops origin
          // messages from the parent Trace, so replay never duplicates them. Later rounds
          // (input_subagent follow-up prompts, a host panel's message) come through this
          // same generator and are forwarded the same way.
          // The caller owns each message's `sender` — "parent_agent" for the model's own
          // dispatch, none for a human's message from a host panel — so the child's Trace
          // records who actually spoke.
          // Manual iteration so the child run's return value — whether the round was cut
          // off — propagates to the handle's own return for the parent's round report.
          // A round is one-shot to the parent, which takes its final answer: it lasts until
          // the child is quiescent, its own background work reported and acted on in further
          // Tasks of the round (see Session.runUntilQuiescent).
          const it = childSession.runUntilQuiescent(messages, {
            ...(signal ? { signal } : {}),
            ...(childApprove ? { approve: childApprove } : {}),
          });
          let inputForwarded = false;
          for (;;) {
            const res = await it.next();
            if (res.done) return res.value;
            // The child streams its own session_meta when it writes one (its first run's, a
            // compaction's). The parent's stream carries the child's meta once, as sent above
            // or by takeMeta: it identifies the nested Session, and each copy reaching the
            // parent engine would record another `subagent` pointer.
            if (isSessionMeta(res.value) && !res.value.origin?.length) continue;
            yield withOrigin(res.value, hop);
            if (!inputForwarded) {
              inputForwarded = true;
              for (const input of messages) yield withOrigin(input, hop);
            }
          }
        },
        // Mid-run steering rides the child Session's own steering queue — the same
        // mechanism a user steers the main session with. The queued message keeps its
        // caller-chosen sender ("parent_agent" from input_subagent, none from a human
        // panel), and the delivered [user_steering] message streams back out through
        // `run` with the origin hop like every other child message.
        steer(messages) {
          return childSession.steer(messages);
        },
        setThinkingLevel(level) {
          childSession.thinkingLevel = level;
        },
        listToolCalls(targetSessionId) {
          return targetSessionId && targetSessionId !== childSession.sessionId
            ? childSession.listSubagentToolCalls(targetSessionId)
            : childSession.listToolCalls();
        },
        listBackgroundCommands(targetSessionId) {
          return targetSessionId && targetSessionId !== childSession.sessionId
            ? childSession.listSubagentBackgroundCommands(targetSessionId)
            : childSession.listBackgroundCommands();
        },
        killBackgroundCommand(processId, targetSessionId) {
          return targetSessionId && targetSessionId !== childSession.sessionId
            ? childSession.killSubagentBackgroundCommand(targetSessionId, processId)
            : childSession.killBackgroundCommand(processId);
        },
        detachToolCall(toolCallId, targetSessionId) {
          return targetSessionId && targetSessionId !== childSession.sessionId
            ? childSession.detachSubagentToolCall(targetSessionId, toolCallId)
            : childSession.detachToolCall(toolCallId);
        },
        listBackgroundSubagents() {
          return childSession.listBackgroundSubagents();
        },
        abortBackgroundSubagentRun(nestedSessionId) {
          return childSession.abortBackgroundSubagentRun(nestedSessionId);
        },
        onSubagentState(listener) {
          childSession.onSubagentState(listener);
        },
        disposeSubagents(reason) {
          return childSession.disposeSubagents(reason);
        },
        dispose() {
          return childSession.dispose();
        },
      };
    }

    // When a context's model doesn't support images (vision=false): inject a vision model
    // service for read_file's image branch — images are described by the Project config's
    // vision_model (a paired reference), and the tool returns text instead of image content.
    // Even when unconfigured or invalid, it is still injected (modelId=null): its presence is
    // what tells read_file the session model cannot view images; the tool then finishes with a
    // failed explanation, and images are never allowed into that session's history. Decided
    // per context (a model switch can move to or from a text-only model): the Environment is
    // handed the answer for each context it is equipped for.
    const visionDescriberFor = (
      entry: ModelEntry,
      cfg: ProjectConfig = sessionProjectConfig,
    ): VisionDescriberService | undefined => {
      if (entry.vision !== false) return undefined;
      const visionRef = cfg.vision_model;
      const visionEntry = visionRef ? getModel(cfg, visionRef) : undefined;
      if (!visionEntry || visionEntry.vision === false) return { modelId: null };
      return {
        // The model attribution in the tool output matches the request's source: both are the entry's upstream model_id.
        modelId: visionEntry.model_id,
        // Resolved on each call rather than once here: the same credential rule as the
        // session model (a keyless entry pointed away from its vendor is refused), and a
        // refusal is a failed read_file, not a failed Session.
        createLLM: () => {
          const credentials = entryCredential(visionEntry, cfg, {});
          return new GenerativeModel({
            modelId: visionEntry.model_id,
            ...credentials,
            ...apiKeyResolverFor(visionEntry),
            tools: [],
            thinkingLevel: "none",
            ...thinkingGate(visionEntry, credentials),
            // The describing budget, tightened by the vision entry's own pinned cap when smaller.
            maxTokens: metaMaxTokens(2048, visionEntry.max_tokens),
            // Same window derivation as ordinary requests (a formality here: the meta
            // budget is far below any real window, so the clamp never binds).
            ...(visionEntry.context_window !== undefined
              ? { contextWindow: visionEntry.context_window }
              : {}),
            ...(visionEntry.max_output_tokens !== undefined
              ? { maxOutputTokens: visionEntry.max_output_tokens }
              : {}),
            sessionId,
            requestTimeoutMs: 60_000,
          });
        },
      };
    };
    const visionDescriber = visionDescriberFor(initial.modelEntry);
    const scratchpad = sessionScratchpadDirFrom(this.dir, sessionId);

    // Environment binds the Workspace for the Session's lifetime and is equipped with the
    // initial context's tool config and vault (a later context re-equips it, see
    // openNextContext). The toolset is resolved lazily by the bootstrap below (Session's first
    // run), not here — its first listTools connects any configured MCP Servers, and that
    // wait belongs on the run stream (bracketed by mcp_connect events), not inside
    // createSession. Vault environment variables are injected into command subprocesses; a
    // child Agent loads **its own** vault via createAgent rather than inheriting the
    // parent's.
    const environment = new Environment({
      workspaceDir,
      toolConfig: initial.toolConfig,
      // The Session's generic scratchpad root; Environment derives its truncated-tool-output
      // recovery directory from it.
      sessionScratchpadDir: scratchpad,
      services: { subagentRunner, ...(visionDescriber ? { visionDescriber } : {}) },
      ...(Object.keys(initial.vault).length > 0 ? { vault: initial.vault } : {}),
      ...(this.proxyEnv ? { proxyEnv: this.proxyEnv } : {}),
      // The control-env policy is bound to THIS Session's coordinates here (sessionId is
      // final by now); the getter shape keeps it re-evaluated at every command spawn, so
      // the host can rotate what it injects (e.g. its API token) without a rebuild.
      ...(this.controlEnv
        ? {
            controlEnv: () => this.controlEnv!(hostCtx),
          }
        : {}),
      ...(this.pathPrepend ? { pathPrepend: this.pathPrepend } : {}),
      // Bound to THIS Session's coordinates like controlEnv: the host may confine each
      // Session under its own policy, and the getter is still re-read at every spawn.
      ...(this.confineSpawn
        ? {
            confineSpawn: () => this.confineSpawn!(hostCtx),
          }
        : {}),
    });

    // The tool_call_id uniqueness registry is shared by every context's LLM object: its
    // uniqueness scope is the Session's whole render span, so same-named tool calls after
    // compaction don't collide with earlier cards' ids.
    const toolCallIds = new ToolCallIdAllocator();
    // The LLM object of one context: the context's model entry and its credentials, plus the
    // context's prompt, toolset and model defaults. The model id sent to MMSP is always
    // the entry's upstream `model_id` (routed by the effective client type — the row's, else
    // its group's, else MMSP's routing by id; see credentialsFor);
    // session_meta, Trace, usage, pricing, and catalog matching all use the (provider,
    // model_id) pair as the primary key.
    const buildLLM = (
      context: AssembledContext,
      tools: ToolDefinition[],
      cfg: ProjectConfig = sessionProjectConfig,
    ): GenerativeModel => {
      const entry = context.modelEntry;
      const credentials = credentialsFor(entry, cfg);
      return new GenerativeModel({
        modelId: entry.model_id,
        toolCallIds,
        // Where the input images and audio this Session recorded by reference are read back from.
        scratchpadDir: scratchpad,
        audioInput: context.modelHasAudio,
        ...credentials,
        tools,
        systemPrompt: context.systemPrompt,
        ...(entry.context_window !== undefined ? { contextWindow: entry.context_window } : {}),
        ...(context.maxTokens !== undefined ? { maxTokens: context.maxTokens } : {}),
        // The model's own output limit: a third ceiling beside the configured cap and the
        // window (llm/context-limits.ts effectiveMaxOutputTokens).
        ...(entry.max_output_tokens !== undefined
          ? { maxOutputTokens: entry.max_output_tokens }
          : {}),
        // Fast mode is a session-request annotation: it rides every context's LLM object,
        // while the bare/meta LLM below and the vision describer deliberately skip it — their
        // background requests gain nothing user-facing from a premium tier, and skipping
        // keeps them working (titles included) even while the annotation is enabled on a
        // model that rejects it.
        ...(entry.fast_mode === true ? { fastMode: true } : {}),
        ...(context.thinkingLevel !== undefined ? { thinkingLevel: context.thinkingLevel } : {}),
        ...thinkingGate(entry, credentials),
        sessionId,
        ...(context.requestTimeoutMs !== undefined
          ? { requestTimeoutMs: context.requestTimeoutMs }
          : {}),
      });
    };

    // THE opening procedure — behind the first run's bootstrap and every post-compaction
    // openNextContext alike, so initialization and rotation cannot drift apart: connects
    // whatever MCP Servers are still pending on the Environment (publishing the connect
    // pair around the wait when there are any — at the first open that is every configured
    // server), resolves the toolset, publishes the toolset record, and builds the context's
    // LLM object. The caller's `emit` decides when the records reach the stream: the Session's
    // first-run pump yields them as they are published, the engine holds a rotation's until
    // the context is open.
    const openAssembled = async (
      context: AssembledContext,
      emit: OpenContextOptions["emit"],
      cfg: ProjectConfig = sessionProjectConfig,
    ): Promise<{ llm: GenerativeModel }> => {
      const pending = environment.pendingMcpServerNames();
      if (pending.length > 0) emit(mcpConnectBegin(pending));
      const tools = await environment.listTools();
      if (pending.length > 0) {
        emit(mcpConnectEnd(mcpConnectOutcome(environment.mcpConnectResults())));
      }
      emit(toolListReady(tools));
      return { llm: buildLLM(context, tools, cfg) };
    };

    // The first context's opener (see SessionRuntime.bootstrap).
    const bootstrap = async (opts: OpenContextOptions): Promise<{ llm: GenerativeModel }> =>
      openAssembled(current, opts.emit);

    // Equips the Environment for a context: its toolset (selected for its model's type), its
    // vault, and the vision answer read_file needs.
    const equip = (context: AssembledContext, cfg: ProjectConfig = sessionProjectConfig): void =>
      environment.reconfigure({
        toolConfig: context.toolConfig,
        vault: context.vault,
        visionDescriber: visionDescriberFor(context.modelEntry, cfg) ?? null,
      });
    // What an assembled context tells the Session and its engine beyond its LLM (see
    // SessionOpenedContext): its meta and engine settings, its vision answer, and the hooks
    // it runs with.
    const contextFacts = (context: AssembledContext): Omit<SessionOpenedContext, "llm"> => ({
      sessionMeta: sessionMeta(context.meta),
      maxTurns: context.maxTurns ?? -1,
      compaction: context.compaction,
      modelHasVision: context.modelEntry.vision !== false,
      modelHasAudio: context.modelHasAudio,
      hooks: this.sessionHooks(subagentRunner, context.hookPackages, spec),
    });
    // A switch target's entry once the switch is under way (the opener, or the never-run
    // re-assembly): validated a moment ago, so one that is gone by now is a failure, not the
    // refusal `modelSwitch.validate` answers with.
    const switchTargetEntry = async (
      ref: ModelRef,
    ): Promise<{ entry: ModelEntry; projectConfig: ProjectConfig }> => {
      const fresh = await this.loadFreshProjectConfig(true);
      const entry = getModel(fresh, ref);
      if (!entry) throw new Error(modelNotConfigured(ref));
      return { entry, projectConfig: fresh };
    };

    // The context that follows a completed compaction: assembled anew from the Agent State
    // as it is now — an edit the model (or the user) made during the old context to
    // AGENTS.md, system_config.yaml, the vault, the Skills or the MCP Servers lands here —
    // on the model the closing context ran on, or on the one a model switch names
    // (`modelRef`, resolved against the Project config on disk). The Environment is
    // re-equipped with the new toolset and vault, then the context is opened by the same
    // procedure as the first one. An Agent State that cannot be assembled (a config that no
    // longer parses) does not end a same-model rotation: the configuration in force reopens on
    // a fresh LLM object and the next rotation tries the state again — the rule the live
    // compaction re-read follows. A model switch rethrows, keeping its model; so does this
    // layer when the open itself fails: `current` moves only once the context is open, and the
    // Environment goes back to the running one.
    const openNextContext = async ({
      emit,
      modelRef,
    }: SessionOpenContextOptions): Promise<SessionOpenedContext> => {
      const target = modelRef ? await switchTargetEntry(modelRef) : null;
      const entry = target ? target.entry : current.modelEntry;
      let next: AssembledContext;
      let nextConfig = target ? target.projectConfig : sessionProjectConfig;
      try {
        next = await this.assembleContext(
          spec,
          entry,
          target
            ? { projectConfig: target.projectConfig }
            : this.readProjectConfig !== undefined
              ? {}
              : { connectionConfig: sessionProjectConfig },
        );
        if (target !== null || this.readProjectConfig !== undefined) {
          nextConfig = next.projectConfig;
        }
      } catch (err) {
        const safeErr =
          err instanceof Error && err.name === "YAMLParseError"
            ? new Error(formatSafeConfigSyntaxWarning("system_config.yaml", err))
            : err;
        if (modelRef) throw safeErr;
        const message = safeErr instanceof Error ? safeErr.message : String(safeErr);
        next = current;
        nextConfig = sessionProjectConfig;
        process.stderr.write(
          `[penguin] the next context could not be assembled from the Agent State: ${message}; reopening the configuration in force.\n`,
        );
      }
      // Prepare target tools and LLM WITHOUT mutating the outgoing Environment or `current`.
      // Commit adopts the staged environment/context only once durable closure succeeds; abort
      // discards any staged resources while leaving the running context completely intact.
      const prepared = await environment.prepareTools({
        toolConfig: next.toolConfig,
        vault: next.vault,
      });
      if (prepared.pendingServers.length > 0) {
        emit(mcpConnectBegin(prepared.pendingServers));
        emit(mcpConnectEnd(mcpConnectOutcome(prepared.mcpResults)));
      }
      emit(toolListReady(prepared.tools));
      let llm: GenerativeModel;
      try {
        llm = buildLLM(next, prepared.tools, nextConfig);
      } catch (err) {
        prepared.abort();
        throw err;
      }
      return {
        llm,
        ...contextFacts(next),
        onCommit: () => {
          prepared.commit(visionDescriberFor(next.modelEntry, nextConfig) ?? null);
          current = next;
          sessionProjectConfig = nextConfig;
        },
        onAbort: () => {
          prepared.abort();
        },
      };
    };

    // Bare LLM for one-off out-of-band requests (meta requests like generateTitle): the
    // running context's Model/credentials (or the given entry's), no tools, no system prompt,
    // thinking disabled, a small output cap, and an independent timeout.
    const createBareLLM = (
      entry: ModelEntry = current.modelEntry,
      cfg: ProjectConfig = sessionProjectConfig,
    ): GenerativeModel => {
      const credentials = credentialsFor(entry, cfg);
      return new GenerativeModel({
        modelId: entry.model_id,
        ...credentials,
        tools: [],
        thinkingLevel: "none",
        ...thinkingGate(entry, credentials),
        // The meta budget, tightened by the entry's pinned per-model cap when smaller.
        maxTokens: metaMaxTokens(300, entry.max_tokens),
        // Same window derivation as ordinary requests (a formality here: the meta budget
        // is far below any real window, so the clamp never binds).
        ...(entry.context_window !== undefined ? { contextWindow: entry.context_window } : {}),
        ...(entry.max_output_tokens !== undefined
          ? { maxOutputTokens: entry.max_output_tokens }
          : {}),
        sessionId,
        requestTimeoutMs: 30_000,
      });
    };

    // Credential validation stays at Session-creation time even though the session LLM is
    // built lazily now: provider SDKs throw at **client construction** when a credential
    // is missing (e.g. OpenAI-protocol models without apiKey/OPENAI_API_KEY), and hosts
    // map that into their clean "credential missing" error before any Session or Trace
    // exists. Constructing the bare LLM (same credentials, no tools, no network) keeps
    // that throw here; the instance is discarded. A resume that was allowed an unreachable
    // model (see ResumeSessionOptions.allowUnreachableModel) is the one runtime built on a
    // context whose client cannot be built: it never builds one.
    if (opts.validateClient !== false) createBareLLM();

    // The composition layer's half of an in-session model switch (see Session.switchModel):
    // the target is validated exactly as a creation model is — configured on disk, credential
    // present at client construction — before anything is sent or recorded, and the model the
    // Session is on is asked the same question before it is sent the summary request; a
    // Session that never ran has its first context assembled again on the target, which the
    // bootstrap then opens like any first context.
    const modelSwitch: ModelSwitchSupport = {
      validate: async (ref) => {
        const fresh = await this.loadFreshProjectConfig(true);
        const entry = getModel(fresh, ref);
        if (!entry)
          throw new ModelSwitchRefusedError("model_not_configured", modelNotConfigured(ref));
        try {
          createBareLLM(entry, fresh);
        } catch (err) {
          // A configured target whose client cannot be built — a missing credential foremost:
          // a refusal with the loader's own wording, not a failure of the switch.
          throw new ModelSwitchRefusedError(
            "model_unavailable",
            err instanceof Error ? err.message : String(err),
          );
        }
      },
      thinkingLevelOn: async (ref, level) => {
        const fresh = await this.loadFreshProjectConfig(true);
        const entry = getModel(fresh, ref);
        return entry ? entryThinkingLevel(fresh, entry, level) : level;
      },
      reassembleInitialContext: async (ref) => {
        const target = await switchTargetEntry(ref);
        const next = await this.assembleContext(spec, target.entry, {
          projectConfig: target.projectConfig,
        });
        equip(next, target.projectConfig);
        current = next;
        sessionProjectConfig = target.projectConfig;
        return contextFacts(next);
      },
      checkTargetHeadroom: async (ref, mandatoryPayloadTokens) => {
        const fresh = await this.loadFreshProjectConfig(true);
        const entry = getModel(fresh, ref);
        if (!entry || entry.context_window === undefined) return;
        const targetCtx = await this.assembleContext(spec, entry, { projectConfig: fresh }).catch(
          () => null,
        );
        const targetThreshold = targetCtx
          ? (targetCtx.compaction?.maxContextLength ?? 0)
          : (current.compaction?.maxContextLength ?? 0);
        const targetPostRatio = targetCtx
          ? targetCtx.compaction?.postTurnRatio
          : current.compaction?.postTurnRatio;
        const limits = computeHeadroomLimits({
          contextWindow: entry.context_window,
          effectiveThreshold: targetThreshold,
          ...(targetPostRatio !== undefined ? { postTurnRatio: targetPostRatio } : {}),
        });
        if (!Number.isFinite(limits.windowCeiling)) return;
        const approxSysTokens = approximateTokens((targetCtx ?? current).systemPrompt);
        const targetTools = (targetCtx ?? current).toolConfig.customTools ?? [];
        const approxTargetToolTokens =
          targetTools.length > 0 ? approximateTokens(JSON.stringify(targetTools)) : 0;
        if (
          approxSysTokens + approxTargetToolTokens + mandatoryPayloadTokens >
          limits.windowCeiling
        ) {
          throw new ModelSwitchRefusedError(
            "context_exceeds_target",
            `Conversation mandatory payload exceeds target model ${formatModelRef(ref)} context window ceiling.`,
          );
        }
      },
      rollbackOpenedContext: () => {
        // Staged target preparation (`environment.prepareTools`) never mutates `current` or
        // `environment` until `onCommit()`, so aborting a switch leaves the outgoing context intact.
      },
    };

    const createIsolatedCompactionClient = async (
      req: IsolatedCompactionClientRequest,
    ): Promise<IsolatedCompactionClientHandle | null> => {
      if (req.model !== undefined) {
        const auxRef: ModelRef = {
          provider: req.model.provider,
          model_id: req.model.modelId,
        };
        const fresh = await this.loadFreshProjectConfig(true);
        const auxEntry = getModel(fresh, auxRef);
        if (!auxEntry) {
          return null;
        }
        try {
          const credentials = credentialsFor(auxEntry, fresh);
          const llm = new GenerativeModel({
            modelId: auxEntry.model_id,
            toolCallIds,
            // Input images and audio are recorded by reference: the turns it summarizes name them.
            scratchpadDir: scratchpad,
            audioInput: this.entryHasAudio(auxEntry, fresh, spec),
            ...credentials,
            ...thinkingGate(auxEntry, credentials),
            tools: [],
            systemPrompt:
              "You are a context compaction assistant. Produce a faithful, concise summary wrapped in [summary]...[/summary] tags.",
            ...(auxEntry.context_window !== undefined
              ? { contextWindow: auxEntry.context_window }
              : {}),
            ...(auxEntry.max_tokens !== undefined ? { maxTokens: auxEntry.max_tokens } : {}),
            ...(auxEntry.max_output_tokens !== undefined
              ? { maxOutputTokens: auxEntry.max_output_tokens }
              : {}),
            thinkingLevel: "none",
            sessionId,
            ...(current.requestTimeoutMs !== undefined
              ? { requestTimeoutMs: current.requestTimeoutMs }
              : {}),
          });
          return {
            llm,
            provider: auxEntry.provider,
            modelId: auxEntry.model_id,
            vision: auxEntry.vision !== false,
          };
        } catch {
          return null;
        }
      }

      // Ephemeral isolated client on the active model (`overflow_trim_head`).
      const activeEntry = current.modelEntry;
      const credentials = credentialsFor(activeEntry);
      const llm = new GenerativeModel({
        modelId: activeEntry.model_id,
        toolCallIds,
        scratchpadDir: scratchpad,
        audioInput: current.modelHasAudio,
        ...credentials,
        ...thinkingGate(activeEntry, credentials),
        tools: [...req.tools],
        systemPrompt: current.systemPrompt,
        ...(activeEntry.context_window !== undefined
          ? { contextWindow: activeEntry.context_window }
          : {}),
        ...(current.maxTokens !== undefined ? { maxTokens: current.maxTokens } : {}),
        ...(activeEntry.max_output_tokens !== undefined
          ? { maxOutputTokens: activeEntry.max_output_tokens }
          : {}),
        ...(current.thinkingLevel !== undefined ? { thinkingLevel: current.thinkingLevel } : {}),
        sessionId,
        ...(current.requestTimeoutMs !== undefined
          ? { requestTimeoutMs: current.requestTimeoutMs }
          : {}),
      });
      return {
        llm,
        provider: activeEntry.provider,
        modelId: activeEntry.model_id,
        vision: activeEntry.vision !== false,
      };
    };

    return {
      environment,
      bootstrap,
      openNextContext,
      commandPolicy: () => current.commandPolicy,
      modelEntry: () => current.modelEntry,
      createIsolatedCompactionClient,
      modelSwitch,

      createBareLLM,
      subagentRunner,
    };
  }

  /**
   * The hooks a model context runs with, built from the hook packages it was assembled with
   * (see AssembledContext.hookPackages): each command run as a script (hooks/script-hook.ts),
   * plus the spawner that honors a stop hook's `subagent` answer — a detached child Session
   * of this Agent (or the one it names) whose stream is dropped (its own Trace is the
   * record) and which inherits the run's approval callback.
   *
   * Always a whole set, empty lists included: the Session replaces its hooks with it when
   * the context opens, which is how uninstalling the last package reaches a conversation
   * that is running. This is the one place a Session's hooks are assembled.
   */
  private sessionHooks(
    runner: SubagentRunner,
    installed: readonly InstalledHook[],
    spec: SessionSpec,
  ): SessionHooks {
    const ctx = this.controlContext(spec.sessionId);
    // A hook script is spawned the way a command is: the same PATH front (see
    // CreateAgentOptions.pathPrepend — only the environment half applies, a hook is run
    // as `node <script>` with no shell to re-order PATH afterwards), and the same sandbox
    // (CreateAgentOptions.confineSpawn, bound to this Session's coordinates and re-read
    // at every run), with the Session's Workspace and scratchpad as its scope.
    const options: ScriptHookOptions = {
      ...(this.pathPrepend ? { pathPrepend: this.pathPrepend } : {}),
      ...(this.confineSpawn ? { confineSpawn: () => this.confineSpawn!(ctx) } : {}),
      scope: {
        workspaceDir: spec.workspaceDir,
        scratchpadDir: sessionScratchpadDirFrom(this.dir, spec.sessionId),
      },
    };
    const withTimeout = (timeoutS: number | undefined): ScriptHookOptions => ({
      ...options,
      ...(timeoutS !== undefined ? { timeoutS } : {}),
    });
    const stop = installed.flatMap((hook) =>
      hook.stop.map((cmd) =>
        scriptStopHook(hook.name, hook.dir, cmd.command, withTimeout(cmd.timeout)),
      ),
    );
    const preToolUse = installed.flatMap((hook) =>
      hook.pre_tool_use.map((cmd) =>
        scriptPreToolUseHook(hook.name, hook.dir, cmd.command, withTimeout(cmd.timeout)),
      ),
    );
    const userPrompt = installed.flatMap((hook) => {
      remindToUpdate(hook);
      return hook.user_prompt.map((cmd) =>
        scriptUserPromptHook(hook.name, hook.dir, cmd.command, {
          ...withTimeout(cmd.timeout),
          trigger: userPromptTrigger(hook.version, cmd),
        }),
      );
    });
    const compaction = installed.flatMap((hook) =>
      (hook.compaction ?? []).map((cmd) =>
        scriptCompactionHook(hook.name, hook.dir, cmd.command, withTimeout(cmd.timeout)),
      ),
    );
    return {
      stop,
      preToolUse,
      userPrompt,
      compaction,
      spawnSubagent: async (request: HookSubagentRequest, approve?: ApproveFn) => {
        const handle = await runner.spawn({
          ...(request.agentId !== undefined ? { agentId: request.agentId } : {}),
        });
        // The child's upfront session_meta goes back to the Session, which streams it behind
        // the hook event so a host registers the child session (a row, a place in the
        // subagent listing) the way it does a tool-spawned one; the detached run then skips
        // its own meta forwarding.
        const meta = handle.takeMeta?.() ?? null;
        runDetached(handle, [userText(request.prompt, "harness")], approve);
        return { sessionId: handle.sessionId, meta };
      },
    };
  }
}

/** Package directories already named by {@link remindToUpdate} in this process. */
const remindedPackages = new Set<string>();

/**
 * COMPAT (remove at 0.3.0 release preparation, together with the rule it reports — see
 * plugins' userPromptTrigger): says once per process, per package directory, that an
 * installed package predates `user_prompt` commands running on every Prompt and is being
 * read the old way. The user-facing reminder is the plugin library's update notice; this
 * line is for whoever reads the host's log.
 */
function remindToUpdate(hook: InstalledHook): void {
  if (!predatesEveryPromptHooks(hook.version)) return;
  if (!hook.user_prompt.some((cmd) => cmd.trigger === undefined)) return;
  if (remindedPackages.has(hook.dir)) return;
  remindedPackages.add(hook.dir);
  process.stderr.write(
    `[hooks] ${hook.name} ${hook.version} (${hook.dir}) predates user_prompt hooks running on every prompt: its user_prompt commands run only when the host starts them by name. Update the package from the plugin library; this compatibility reading ends with 0.3.0.\n`,
  );
}

/** Drives a hook-spawned child to completion in the background, dropping its stream (its own Trace is the record), and releases it. */
function runDetached(handle: SubagentHandle, messages: AmspRecord[], approve?: ApproveFn): void {
  void (async () => {
    try {
      const it = handle.run({ messages, ...(approve ? { approve } : {}) });
      for (;;) {
        const res = await it.next();
        if (res.done) break;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`[hooks] subagent ${handle.sessionId} failed: ${message}\n`);
    } finally {
      handle.dispose();
    }
  })();
}
