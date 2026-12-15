/**
 * Shared L2 SDK Agent acquisition contract for the host runtime: consumed via DI by both new
 * Session creation (`SessionService.createSession`) and cold restore (`createCoreSessionLoader`).
 *
 * The concrete opener implementation lives in the independent `@prismshadow/penguin-plugin-sdk-agent`
 * platform plugin (`library/session/plugin/`). This module declares only the kernel contract,
 * transport-free domain error (`AgentNotFoundError`), and the thin opener binder so neither the
 * SDK nor its plugin depends on HTTP, server, HMR, or `web.db`.
 */
import { Interface, type Opaque } from "@prismshadow/penguin-core/kernel";
import {
  assertValidId,
  type Agent,
  type ControlEnvContext,
  type ModelRequestContext,
  type PromptSection,
  type ProxyEnvPolicy,
  type SpawnConfiner,
} from "@prismshadow/penguin-core";

export const AGENT_NOT_FOUND_ERROR_CODE = "agent_not_found" as const;

/**
 * Transport-free domain error raised by L2 SDK Agent acquisition when the target Agent folder
 * or `system_config.yaml` is absent on disk. Host/L3 boundaries translate this to
 * `HttpError(404, "agent_not_found")` without coupling the SDK or plugin to HTTP transport.
 */
export class AgentNotFoundError extends Error {
  readonly code = AGENT_NOT_FOUND_ERROR_CODE;

  constructor(
    readonly projectId: string,
    readonly agentId: string,
  ) {
    super(`Agent does not exist: ${projectId}/${agentId}.`);
    this.name = "AgentNotFoundError";
  }
}

/** Cross-bundle-safe predicate matching `AgentNotFoundError` thrown across plugin boundaries. */
export function isAgentNotFoundError(err: unknown): err is AgentNotFoundError {
  return (
    err instanceof AgentNotFoundError ||
    (err instanceof Error &&
      err.name === "AgentNotFoundError" &&
      (err as { code?: unknown }).code === AGENT_NOT_FOUND_ERROR_CODE)
  );
}

/**
 * Host environment and assembly bindings threaded into every SDK `Agent` the host opens.
 * Assembled once at the host (`SessionsModule`) and shared by new Session creation and cold
 * restore alike.
 */
export interface SdkAgentBindings {
  proxyEnv?: () => ProxyEnvPolicy | null;
  controlEnv?: (ctx: ControlEnvContext) => Record<string, string>;
  pathPrepend?: () => string[];
  confineSpawn?: (ctx: ControlEnvContext) => SpawnConfiner | null;
  assembly?: {
    promptSections?: () => readonly PromptSection[];
    resolveModelApiKey?: (context: ModelRequestContext) => Promise<string | undefined>;
  };
}

/** Existing Agent coordinates supplied to L2 acquisition. */
export interface SdkAgentOpenTarget {
  root: string;
  projectId: string;
  agentId: string;
  /** Optional caller-supplied Agent directory; when provided, L2 verifies it matches the canonical path. */
  agentDir?: string;
}

/** Acquires a fresh SDK `Agent` for an existing Agent owned by the host. */
export type SdkAgentOpener = (projectId: string, agentId: string) => Promise<Agent>;

/**
 * L2 SDK Agent acquisition capability provided by `@prismshadow/penguin-plugin-sdk-agent` and
 * injected via DI into L3 (`SessionsModule` / `CoreSessionLoaders`).
 */
@Interface()
export abstract class SdkAgentAcquisition {
  abstract openExisting(
    target: SdkAgentOpenTarget,
    bindings?: SdkAgentBindings,
  ): Promise<Opaque<"Agent", Agent>>;
}

/**
 * Binds `root` and host `SdkAgentBindings` to an injected `SdkAgentAcquisition` capability,
 * validating IDs before delegating canonical path verification and opening to L2.
 */
export function bindSdkAgentOpener(
  acquisition: SdkAgentAcquisition,
  root: string,
  bindings?: SdkAgentBindings,
): SdkAgentOpener {
  return (projectId: string, agentId: string): Promise<Agent> => {
    assertValidId("project_id", projectId);
    assertValidId("agent_id", agentId);
    return acquisition.openExisting({ root, projectId, agentId }, bindings);
  };
}
