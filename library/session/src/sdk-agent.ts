/**
 * SDK Agent acquisition contract consumed via DI by new Session creation
 * (`SessionService.createSession`) and cold restore (`createCoreSessionLoader`).
 *
 * The plugin implementation lives in `./plugin.ts` (`@prismshadow/penguin-library-session`).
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
 * Transport-free domain error raised when the target Agent folder or `system_config.yaml` is
 * absent on disk. Host boundaries translate this to `HttpError(404, "agent_not_found")`.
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

/** Cross-bundle-safe predicate matching `AgentNotFoundError` across plugin boundaries. */
export function isAgentNotFoundError(err: unknown): err is AgentNotFoundError {
  return (
    err instanceof AgentNotFoundError ||
    (err instanceof Error &&
      err.name === "AgentNotFoundError" &&
      (err as { code?: unknown }).code === AGENT_NOT_FOUND_ERROR_CODE)
  );
}

/** Host environment and assembly callbacks threaded into each opened SDK `Agent`. */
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

/** Existing Agent coordinates supplied to SDK Agent acquisition. */
export interface SdkAgentOpenTarget {
  root: string;
  projectId: string;
  agentId: string;
  /** Optional caller-supplied Agent directory; verified against the canonical path when given. */
  agentDir?: string;
}

/** Acquires a fresh SDK `Agent` for an existing Agent owned by the host. */
export type SdkAgentOpener = (projectId: string, agentId: string) => Promise<Agent>;

/** SDK Agent acquisition capability provided by `@prismshadow/penguin-library-session`. */
@Interface()
export abstract class SdkAgentAcquisition {
  abstract openExisting(
    target: SdkAgentOpenTarget,
    bindings?: SdkAgentBindings,
  ): Promise<Opaque<"Agent", Agent>>;
}

/** Binds `root` and host `SdkAgentBindings` to an injected `SdkAgentAcquisition` capability. */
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
