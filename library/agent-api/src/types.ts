/**
 * Browser-safe wire DTOs for `@prismshadow/penguin-library-agent-api`.
 */
import type { ThinkingLevelName } from "@prismshadow/penguin-core/interfaces";
import type { ApprovalMode, ModelRefDto } from "@prismshadow/penguin-library-session/contract";

export type { ModelRefDto };

/** One API key of an Agent, as listed: the secret itself is shown once, at creation, and never again. */
export interface AgentApiKeyInfo {
  keyId: string;
  /** 1-64 characters, given by whoever created it. */
  name: string;
  /** The key's first 16 characters (`penguin_` + 8), enough to tell keys apart. */
  prefix: string;
  /** user_id of the Project owner who created it. */
  createdBy: string;
  createdAt: string;
  /** Last run request that authenticated with it; null = never used. */
  lastUsedAt: string | null;
}

/**
 * One Agent's public API settings — this server's, kept in web.db, never in the Agent State or
 * the Project file, so the Agent cannot expose itself or loosen its own approvals. An Agent
 * never configured reads as disabled, keyed, allow-all, with no keys.
 */
export interface AgentApiSettings {
  /** The API tab's switch; off = every AMSP request for this Agent is 404 `agent_not_found`. */
  enabled: boolean;
  /** Keyless access: a request without `Authorization` is accepted; off = 401 `unauthorized`. */
  open: boolean;
  /**
   * The approval mode an API Session is created with. It is copied onto each API Session when
   * that Session is created, and the Session's own mode is what every decision reads, so a
   * change here applies to API Sessions created afterwards.
   */
  approvalMode: ApprovalMode;
  /** Null follows the Project's default model. Applied only to new API Sessions. */
  model: ModelRefDto | null;
  /** Null follows the Agent/Project thinking configuration. */
  thinkingLevel: ThinkingLevelName | null;
  /** Null creates a temporary Workspace for each new API Session. */
  workspace: string | null;
  /** Positive integer. Checked for each API run; defaults to four concurrent Agent sessions. */
  maxConcurrentRuns: number;
  keys: AgentApiKeyInfo[];
}

export interface AgentApiUpdateRequest {
  enabled?: boolean;
  open?: boolean;
  approvalMode?: ApprovalMode;
  model?: ModelRefDto | null;
  thinkingLevel?: ThinkingLevelName | null;
  workspace?: string | null;
  maxConcurrentRuns?: number;
}
