/**
 * What a harness driver supplies. The HTTP shell, the Skill engine, and the push client are
 * shared; a driver only knows how to list sessions, read them as AMSP, and find a skills root.
 * Hooks and eval are absent unless the driver actually implements them.
 */
import type {
  EvalJob,
  EvalJobAccepted,
  EvalRunResult,
  HarnessCapabilities,
  HarnessType,
  HookInstallResponse,
  HookStatusResponse,
  HookUninstallResponse,
  RsiErrorPhase,
  TracesListRequest,
  TracesListResponse,
  TracesPullRequest,
  TracesPullResponse,
} from "@prismshadow/rsi-protocol";

/** Remembers a session's digests and returns the revision those bytes hold. */
export type RevisionAssigner = (
  sessionId: string,
  contentSha256: string,
  metadataSha256: string,
) => number;

export interface ListTracesArgs extends TracesListRequest {
  agent_id?: string;
}

export interface PullTraceArgs extends TracesPullRequest {
  agent_id?: string;
}

export interface HarnessHookControl {
  install(body: unknown): Promise<HookInstallResponse>;
  /** Without an id, every hook this source manages; with one, that hook or `hook_not_found`. */
  status(hookId?: string): Promise<HookStatusResponse>;
  remove(hookId: string, purgeBuffer: boolean): Promise<HookUninstallResponse>;
}

export interface HarnessDriver {
  readonly harnessType: HarnessType;
  readonly harnessVersion?: string;
  /** The operations this process really performs. Never a copy of a stored claim. */
  capabilities(): HarnessCapabilities;
  listTraces(req: ListTracesArgs): Promise<TracesListResponse>;
  pullTrace(req: PullTraceArgs, assignRevision: RevisionAssigner): Promise<TracesPullResponse>;
  resolveSkillsDir(agentId: string, phase: RsiErrorPhase): Promise<string>;
  hooks?: HarnessHookControl;
  /** A synchronous result, or `{ job_id }` when the request asked for a job. */
  evalRun?(body: unknown): Promise<EvalRunResult | EvalJobAccepted>;
  evalJob?(jobId: string): Promise<EvalJob>;
}
