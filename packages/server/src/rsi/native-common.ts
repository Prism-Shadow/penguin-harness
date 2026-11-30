/**
 * What the native Penguin Adapter's operations share: reading a request body field by field and
 * resolving which Agent a call is about. The Agent is never taken on a caller's word alone: a
 * source bound to an Agent answers for that Agent only, and any Agent must exist in the source's
 * own Project.
 */
import { isValidId } from "@prismshadow/penguin-core";
import { RsiError } from "@prismshadow/rsi-protocol";
import type { RsiErrorPhase } from "@prismshadow/rsi-protocol";
import type { RsiSourceRow } from "@prismshadow/penguin-library-rsi";
import type { AgentConfig } from "../mechanisms/agents.js";

export type Obj = Record<string, unknown>;

export const isObject = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export const invalidRequest = (
  phase: RsiErrorPhase,
  message: string,
  details?: Record<string, unknown>,
): RsiError =>
  new RsiError("invalid_request", message, {
    phase,
    ...(details !== undefined ? { details } : {}),
  });

/** 501 for an operation the source's registration says it does not offer. */
export function requireCapability(offered: boolean, phase: RsiErrorPhase, method: string): void {
  if (!offered) {
    throw new RsiError("unsupported_capability", `This source does not offer ${method}.`, {
      phase,
    });
  }
}

/** A non-empty string field, or the `invalid_request` that says which. */
export function requireText(body: Obj, key: string, phase: RsiErrorPhase, maxLen = 512): string {
  const v = body[key];
  if (typeof v !== "string" || v === "" || v.length > maxLen) {
    throw invalidRequest(phase, `${key} must be a non-empty string of at most ${maxLen} chars.`);
  }
  return v;
}

/** An object whose values are all strings (`base_hashes`, `expected_current_hashes`). */
export function requireStringMap(
  body: Obj,
  key: string,
  phase: RsiErrorPhase,
): Record<string, string> {
  const v = body[key];
  if (!isObject(v) || !Object.values(v).every((x) => typeof x === "string")) {
    throw invalidRequest(phase, `${key} must be an object of strings.`);
  }
  return v as Record<string, string>;
}

export interface AgentResolverDeps {
  agentConfig: Pick<AgentConfig, "exists">;
}

/**
 * The Agent a call is for: the request's `agent_id`, else the source's bound Agent, else null.
 * A request naming another Agent than the bound one is 403; a name that is no valid id or no
 * Agent of the source's Project is `invalid_request`.
 */
export async function resolveAgentId(
  deps: AgentResolverDeps,
  source: RsiSourceRow,
  requested: unknown,
  phase: RsiErrorPhase,
): Promise<string | null> {
  if (requested !== undefined) {
    if (typeof requested !== "string" || !isValidId(requested)) {
      throw invalidRequest(phase, "agent_id is not a valid Agent id.");
    }
    if (source.agentId !== null && requested !== source.agentId) {
      throw new RsiError("permission_denied", "This source is bound to another Agent.", {
        phase,
      });
    }
  }
  const agentId = (requested as string | undefined) ?? source.agentId;
  if (agentId === null) return null;
  if (!(await deps.agentConfig.exists(source.projectId, agentId))) {
    throw invalidRequest(phase, "agent_id names no Agent of this Project.");
  }
  return agentId;
}
