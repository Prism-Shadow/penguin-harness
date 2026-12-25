/**
 * Lower-level error and usage recording contracts shared across domain libraries
 * (`library/session`, `library/observability`, `library/platform`). Living in `library/http`
 * lets runtime helpers below observability record errors and token usage without creating a
 * `session -> observability -> trace -> session` dependency cycle.
 */
import type { AmspPayload, AmspRecord } from "@prismshadow/penguin-core";

/** Capture-site source (maps one-to-one to error_records.source). */
export type ErrorSource =
  | "http"
  | "organization"
  | "session"
  | "llm"
  | "environment"
  | "compaction"
  | "usage"
  | "title"
  | "subagent"
  | "process"
  | "schedule"
  | "messaging"
  | "id_suggest"
  | "plugin"
  /** The API socket (PRFC-0011): a call that failed inside the platform, or the socket itself. */
  | "socket"
  /** A connected machine's relay: its socket, its event stream, a terminal relayed to it. */
  | "machine"
  /** Reported by a browser over POST /api/errors/browser: what the server cannot see. */
  | "browser"
  | "project";

/** Error classification: the criterion is "does a human need to step in". */
export type ErrorKind = "expected" | "unexpected";

/** Attribution context (all optional: login has no Project, process fallback has no request). */
export interface ErrorContext {
  projectId?: string;
  agentId?: string;
  sessionId?: string;
  /** The Task: the timestamp of its input message — the prompt's own Trace timestamp. */
  taskId?: string;
  /** The request; absent, the recorder takes telemetry's request key (set only while telemetry is on). */
  requestId?: string;
}

/**
 * Message truncation length for error records (keep only a readable summary; the full
 * stack is still logged).
 */
export const MESSAGE_MAX = 500;

export interface ErrorRecordArgs {
  source: ErrorSource;
  /** The caught error (unknown: the value caught may not be an Error; failures from the message stream pass the reason text directly). */
  err: unknown;
  ctx?: ErrorContext;
  /** Semantic code (required for non-HTTP sources, e.g. session_run_failed); defaults to HttpError.code. */
  code?: string;
  /** HTTP status code; leave empty for non-HTTP sources. */
  status?: number;
  /** Explicit classification; defaults to inferring from `HttpError` — HTTP sources rely on this, other sources should pass it explicitly. */
  kind?: ErrorKind;
  /** A stack from elsewhere (a browser's report); absent, an unexpected Error's own stack is kept. */
  stack?: string;
}

/** What an error sink needs of the recorder: one-sided record. */
export interface ErrorSink {
  record(args: ErrorRecordArgs): void;
}

export interface UsageContext {
  projectId: string;
  agentId: string;
  /** Top-level Session id (the current actual id after self-heal). */
  sessionId: string;
  /** Vendor grouping for the top-level Session's model (paired with modelId; the fallback attribution when the origin mapping has no hit). */
  provider: string;
  /** Upstream model_id of the top-level Session (paired with provider). */
  modelId: string;
  /**
   * What a request outside a chat turn is for (`<package>:<operation>`, ProjectModelRequests),
   * stored on its row; absent for a chat turn's requests and the Session's title.
   */
  purpose?: string;
}

/** Narrow structural port for recording AMSP token usage (satisfied by observability's UsageRecording). */
export interface UsageRecorderPort {
  record(
    ctx: UsageContext,
    msg: AmspRecord<AmspPayload>,
    source?: "stream" | "standalone",
  ): Promise<void>;
}
