/**
 * Directory-based Agent opener contract for Session creation and cold restore.
 *
 * The plugin implementation lives in `./plugin.ts` (`@prismshadow/penguin-library-session`).
 */
import { Interface } from "@prismshadow/penguin-core/plugin";
import type {
  AgentHostIdentity,
  AmspRecord,
  ControlEnvContext,
  CreateSessionOptions,
  McpAuthChallenge,
  McpCatalogStore,
  ModelRequestContext,
  ProjectConfig,
  PromptSection,
  ProxyEnvPolicy,
  ResumeSessionOptions,
  SpawnConfiner,
} from "@prismshadow/penguin-core";
import type { RuntimeSession } from "./session.js";

export const AGENT_NOT_FOUND_ERROR_CODE = "agent_not_found" as const;

/**
 * Raised when the target Agent directory or `agent_state/system_config.yaml` is missing.
 *
 * Malformed or unreadable state raises a separate error. Host boundaries translate this error to
 * HTTP `404` (`agent_not_found`).
 */
export class AgentNotFoundError extends Error {
  readonly code = AGENT_NOT_FOUND_ERROR_CODE;

  constructor(readonly agentDir: string) {
    super(`Agent does not exist: ${agentDir}.`);
    this.name = "AgentNotFoundError";
  }
}

/** Match `AgentNotFoundError` across plugin bundle boundaries. */
export function isAgentNotFoundError(err: unknown): err is AgentNotFoundError {
  return (
    err instanceof AgentNotFoundError ||
    (err instanceof Error &&
      err.name === "AgentNotFoundError" &&
      (err as { code?: unknown }).code === AGENT_NOT_FOUND_ERROR_CODE)
  );
}

/** Session handle returned by `createSession` and `resumeSession`. */
export interface OpenedSession extends RuntimeSession {
  readonly metaMessage: AmspRecord;
  readonly provider: string;
  readonly modelId: string;
  readonly workspaceDir: string;
}

/** Structural capability for creating Sessions on an opened Agent. */
export interface SessionCreator {
  createSession(opts?: CreateSessionOptions): Promise<OpenedSession>;
}

/** Structural capability for resuming Sessions on an opened Agent. */
export interface SessionResumer {
  resumeSession(opts: ResumeSessionOptions): Promise<OpenedSession>;
}

/**
 * Session creation and resume capabilities returned by `AgentOpener.openExisting`.
 *
 * Opening an existing Agent gives access to create or resume Sessions, not a Session itself.
 */
export interface AgentSessions extends SessionCreator, SessionResumer {}

/** Host config reader, identity, and runtime hooks bound when opening an existing Agent. */
export interface AgentOpenOptions {
  /**
   * Per-operation Project config reader evaluated on Session create, resume, or switch.
   *
   * Not called during `openExisting`. When omitted, operations use an empty default Project config.
   */
  projectConfig?: () => Promise<ProjectConfig>;
  /**
   * Host identity for this binding; it never selects or overrides the opened directory.
   *
   * Directory state, traces, and temporary workspaces remain bound to `agentDir`.
   */
  identity?: AgentHostIdentity;
  proxyEnv?: () => ProxyEnvPolicy | null;
  controlEnv?: (ctx: ControlEnvContext) => Record<string, string>;
  pathPrepend?: () => string[];
  confineSpawn?: (ctx: ControlEnvContext) => SpawnConfiner | null;
  /** The host's memory of the Agent's on-demand MCP servers; it must live in the host, since the plugin's own copy of core remembers nothing between Sessions. */
  mcpCatalogs?: (ctx: ControlEnvContext) => McpCatalogStore;
  assembly?: {
    promptSections?: () => readonly PromptSection[];
    supportsChatAudio?: (modelId: string, clientType?: string, baseUrl?: string) => boolean;
    resolveModelApiKey?: (context: ModelRequestContext) => Promise<string | undefined>;
    /**
     * See core's `AgentAssembly.mcpAuth`. Spelled out: the host compares this interface with the
     * plugin's own copy by its members, and a named type with functions in it isn't one it can.
     */
    mcpAuth?: (
      agent: { projectId: string; agentId: string },
      server: { name: string; url: string; issuer?: string },
    ) => {
      identity?: string;
      token: () => Promise<string | undefined>;
      onUnauthorized: (challenge: McpAuthChallenge, refused: string | undefined) => Promise<void>;
      onInsufficientScope?: (challenge: McpAuthChallenge) => void;
      secrets?: () => readonly string[];
    } | null;
  };
}

/**
 * Open an existing Agent directory for Session creation and cold restore.
 *
 * For a new Session, call `createSession` without a `sessionId`. If the host recorded a Session
 * that never ran and has no Trace, pass its original `sessionId` to `createSession` after a
 * restart. This keeps existing bindings attached. If a Trace exists, use `resumeSession` instead.
 *
 * The host resolves `agentDir` and may supply a `projectConfig` reader; `openExisting` does not
 * call it. Each `createSession` and `resumeSession` reads `projectConfig` once locally, so
 * concurrent creates on the same opened Agent stay independent and later Sessions or model
 * switches see updated config without reopening. Reader rejections surface as
 * `ProjectConfigReadError` with the underlying `cause`, distinct from `AgentNotFoundError` and
 * unrecoverable-Trace errors.
 */
@Interface()
export abstract class AgentOpener {
  /**
   * Return the opened Agent with `createSession` and `resumeSession` without starting a Session.
   *
   * Does not initialize missing state. Rejects a blank path with an `Error`, a missing directory or
   * `agent_state/system_config.yaml` with `AgentNotFoundError`, and malformed or unreadable state
   * with the underlying error.
   */
  abstract openExisting(agentDir: string, options?: AgentOpenOptions): Promise<AgentSessions>;
}
