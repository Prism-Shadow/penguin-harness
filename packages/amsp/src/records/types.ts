/**
 * AMSP records — PenguinHarness's one message format.
 *
 * All messages share one envelope: `timestamp` (ISO 8601 UTC), `type`, and `payload`.
 * The outer `type` falls into three categories:
 *   - `session_meta`: Session metadata;
 *   - `model_msg`: model input/output messages (both complete messages and streaming
 *     `partial_*` messages);
 *   - `event_msg`: control/statistics events during execution.
 *
 * Trace records only: `session_meta`, complete `model_msg`, and all `event_msg`;
 * the Human interface communicates using: complete `model_msg`, streaming `partial_*`, and all
 * `event_msg`.
 *
 * The records are a closed vocabulary. A new payload field or enum value is a protocol change
 * every reader — Trace replay, the server, the Web App, the CLI, third-party consumers — has to
 * learn, forever. Before adding one, show that no existing record carries the fact (the model
 * lives in `session_meta`; a context's boundaries in the compaction pair and the file split)
 * and that readers cannot derive it. The PR description says why the existing records could
 * not carry it. The rule itself is stated in the architecture spec's message-format section.
 * Four stated exceptions, all asked for by the owner: `request_begin.thinking_level` (each
 * request's effective level — `session_meta` deliberately omits the level and it can change
 * mid-context, so no existing record carries it), the `task_begin` / `task_end` pair
 * (where a Task starts and whether it reached its end — see TaskBeginPayload),
 * `session_update` (the model a completed switch left for the next context, which no record
 * names until that context's file opens — see SessionUpdatePayload), and
 * `compaction_end.handoff` (the text a compaction that got no summary opened the next context
 * with, which no record holds until that context's file opens and no stream ever carried —
 * see CompactionHandoff).
 *
 * These types are the Trace's vocabulary and AMSP's alike: every Trace line is an AMSP
 * record as it stands. They live in this package, which has no dependency and runs in browsers,
 * and `@prismshadow/penguin-core` re-exports them from its root. Nothing here may import
 * Node or core.
 *
 * Docs: packages/docs/content/amsp-records.{zh,en}.md (site path /docs/amsp-records) documents
 * the records payload-for-payload — keep the page in sync when changing types here.
 */

/** Thinking level of one request: what `request_begin.thinking_level` records. Core re-exports it as the level a Session sets and a request carries. */
export type ThinkingLevelName = "none" | "low" | "medium" | "high" | "xhigh" | "max";

/** The outer message category. */
export type AmspRecordType = "session_meta" | "model_msg" | "event_msg";

/** The message's originating role. */
export type Role = "user" | "assistant";

/**
 * How an operation ended — an LLM Request (`request_end.status`, the only record of why a
 * Request ended), a compaction, an MCP connect:
 *   - `completed`: it ended normally;
 *   - `aborted`: user-initiated interruption or cancellation;
 *   - `retryable`: a failure worth retrying — transport drops, timeouts, 408/429/5xx,
 *     malformed responses, a response cut off at its output cap (`output_truncated`), and
 *     anything unclassifiable. The classified cause rides on `error_code` and the specific
 *     error on `error_message`, never on the value;
 *   - `fatal`: a failure no retry can fix — a provider 4xx rejection (invalid request,
 *     quota, and the credential failures of `isAuthenticationError`) or a deterministic
 *     client-side rejection (fast mode on a model without a fast tier). The fix is a
 *     config/credential change, then a new request.
 *
 * No record carries a per-item end reason. Every streamed item has its complete record, one an
 * interruption cut off included (it holds what arrived); whether an item entered the model
 * history is its Request's `request_end.status`, and a tool result's nature is its own `status`
 * (see ToolStatus). Records written before that change carry a `stop_reason` field on every
 * model payload; readers ignore it.
 * Docs: /docs/amsp-records § "End reasons".
 */
export type StopReason = "completed" | "aborted" | "retryable" | "fatal";

/**
 * What a tool result is — `tool_call_output.status`:
 *   - `completed`: the tool ran to its end (whatever it reported, e.g. a non-zero exit, is in
 *     the output);
 *   - `fatal`: the call failed — an unknown tool, unparseable arguments, a tool error, an
 *     execution-environment error, or a timeout;
 *   - `aborted`: the call did not run to its end — the user, the command policy or a
 *     pre_tool_use hook denied it, or the user interrupted it while it ran (the output holds
 *     what it had produced, then the interruption note).
 */
export type ToolStatus = "completed" | "aborted" | "fatal";

/** The event phase of a streaming fragment. `stop` marks the end of a fragment and usually carries no incremental content. */
export type StreamEventType = "start" | "delta" | "stop";

/**
 * Nested-origin marker: a child Session id. The message envelope's `origin` is a chain of child
 * Session ids ordered **outer-to-inner**, identifying that the message comes from a nested child
 * session (e.g. a child Session derived by `run_subagent`); each layer of host-tool forwarding
 * prepends one more hop at the front. **An absent `origin` (the message carries no `origin`)
 * means the message comes from the main Session itself** (an empty array is never produced
 * either). Only session_id is recorded: the corresponding tool_call / agent info can be obtained
 * from the `run_subagent` tool_call in the parent session's stream and the child Session's own
 * Trace (session_meta).
 * Docs: /docs/amsp-records § "origin: the Subagent chain".
 */
export type MessageOrigin = string;

/** The approval decision for a tool call. */
/**
 * Per-tool approval decision. `"allow"` and `"deny"` are the Human boundary's answers;
 * `"forbidden"` is the project command policy's veto, produced by the `Session.run`
 * wrapper without the host being asked. Every non-allow decision feeds the model one
 * fixed `aborted` output line whose wording names the decider ("Tool call denied by
 * user." / "Tool call denied by policy."), and the `approval_decision` event carries the
 * decision itself — the Trace already says who denied.
 */
export type ApprovalDecision = "allow" | "deny" | "forbidden";

/** A modality a usage count is split by: MMSP's `UsageModality`, spelled the same. */
export type TokenModality = "text" | "image" | "video" | "audio" | "tool";

/**
 * One bucket split by modality, all five keys present. `text` / `image` / `video` / `audio` are
 * Tokens; `tool` is a number of tool calls billed per call, and is non-zero only in `output`.
 */
export interface ModalityCounts {
  text: number;
  image: number;
  video: number;
  audio: number;
  tool: number;
}

/** The three buckets of {@link TokenCounts}, each split by modality. */
export interface TokenModalities {
  cache_read: ModalityCounts;
  cache_write: ModalityCounts;
  output: ModalityCounts;
}

/**
 * Token counts (input/output/cache/total). The four numbers are sums: each bucket is the Tokens
 * of its modalities, `total` the three buckets', and tool calls are in none of them.
 */
export interface TokenCounts {
  cache_read: number;
  cache_write: number;
  output: number;
  total: number;
  /**
   * The buckets split by modality; written only when something is not text. Absent means every
   * Token is text and no tool call was billed — which is how every record before it reads.
   */
  modalities?: TokenModalities;
}

// ---------------------------------------------------------------------------
// session_meta
// ---------------------------------------------------------------------------
// Docs: /docs/amsp-records § "session_meta"

/** Tool definition passed to the LLM (OpenAI/JSON Schema style). */
export interface ToolDefinition {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
}

/**
 * Session metadata: the runtime configuration of one **model context**. One `session_meta`
 * opens every Trace file — the Session's first, and each file a compaction's rotation starts.
 * The paths and the origin are fixed for the Session's lifetime; the model reference and the
 * assembled system prompt are fixed per context — a context is assembled from the Agent State
 * as it is when it opens (the template, `AGENTS.md` and the other placeholders re-read), on the
 * model the Session is running at that point (an in-session model switch opens its new
 * context on another one — see `Session.switchModel`), so each file's meta carries the prompt
 * and the model its context actually ran with; the context's toolset follows as the
 * `tool_list_ready` record. Everything that shapes the request prefix — model, prompt,
 * toolset — holds from a context's open to its close; the thinking level is not part of it (a
 * per-request parameter, recorded on each `request_begin` instead — see the note in the body).
 */
export interface SessionMetaPayload {
  session_id: string;
  /** This context's model: the provider group (paired with `model_id` to form a model reference). */
  provider: string;
  /** This context's model: the upstream model_id (the request id sent to MMSP; paired with `provider`). */
  model_id: string;
  /** The context window of this context's model, or `"unknown"` when its entry configures none. */
  model_context_window: number | string;
  /** The system prompt this context runs with (the assembled result, placeholders already substituted). */
  system_prompt: string;
  // The thinking level is deliberately NOT here: it is a per-request parameter (the Session
  // pin, else the Agent config default read at context open), not part of the recorded
  // prefix; each request's effective level is on its `request_begin`. Legacy Traces may carry
  // a `thinking_level` field here; it is displayed, never read.
  // The tool definitions were embedded here (`tools`) before the tool_list_ready split (see
  // ToolListReadyPayload): the toolset is only known after MCP servers connect, and meta
  // must not wait for that. Pre-split Traces still carry the field on disk; it is
  // deliberately not read anywhere anymore (explicit incompatibility — their tool record
  // is simply not displayed).
  /** Absolute path to the Agent State. */
  agent_state: string;
  /** Absolute path to the Workspace. */
  workspace: string;
  /**
   * What kind of conversation this is (see {@link SessionSource}), recorded in every context's
   * meta. A Trace written before the field was required may lack it or carry the retired
   * `benchmark`; readers narrow what they read through `normalizeSessionSource`.
   */
  source: SessionSource;
}

/**
 * What kind of conversation a Session is: a person's, or one a program opened for its own
 * purposes.
 *
 * - `user`: a person's conversation, and the default when nothing names a source: the Web App
 *   composer, `penguin chat`, and forks.
 * - `api`: an external program opened it through the Agent API.
 * - `schedule`: a scheduled task opened it for one of its runs.
 * - `workbench`: an Agent Workbench opened it for a question or job; archived by default.
 * - `subagent`: a `run_subagent` child, whichever Session spawned it (a company Session's too).
 * - `cli`: `penguin run` created it, the Test Sessions an evaluation launches included.
 * - `company`: company mode's organization runtime opened it, as an employee's desk or for a
 *   ticket. Only company mode's own views list it.
 *
 * - `page-…`: the page id of the Agent Workbench page that opened it (see {@link PageSource}),
 *   which tells one workbench's Sessions from another's. Archived by default, like `workbench`.
 *
 * Which program created the server's index row is a separate fact (the row's `client`); the two
 * can differ, as `penguin chat` (a `cli` client writing a `user` Session) shows.
 */
export type SessionSourceKind =
  "user" | "api" | "schedule" | "subagent" | "cli" | "company" | "workbench";

/**
 * The page id an Agent Workbench page holds — `page-YYYY-MM-DD-HH-mm-ss-<8 hex>`, shaped like a
 * Session id with `page-` in place of `session-` — used as the `source` of every Session that
 * page opens. One page keeps its id for as long as its folder exists, so Sessions of the same
 * page are told apart from another page's by it alone.
 */
export type PageSource = `page-${string}`;

/** What kind of conversation a Session is: one of the kinds, or the page id that opened it. */
export type SessionSource = SessionSourceKind | PageSource;

// ---------------------------------------------------------------------------
// model_msg — complete messages
// ---------------------------------------------------------------------------
// Docs: /docs/amsp-records § "model_msg: complete payloads"

/**
 * Provider-fidelity payload (mirrors MMSP's `Fidelity`): an arbitrary JSON-style object of
 * wire-level data the LLM client records to reproduce the original message on replay — thinking
 * signatures, phase labels, encrypted reasoning, the upstream reasoning field name, etc. Opaque
 * to PenguinHarness: written to the Trace as-is and passed back verbatim; some models **require**
 * it when history is replayed (e.g. Claude thinking signatures, GPT-5 encrypted reasoning) —
 * losing it breaks Session resumption.
 */
export type Fidelity = Record<string, unknown>;

/**
 * Who produced a user-role text: the human user, the parent agent driving a subagent session
 * (run_subagent / input_subagent prompts, `"parent_agent"`), the harness's automatic
 * injections (background-task completion reports, `"harness"`), or the hosting server's own
 * triggers (scheduled tasks, `"server"`). Absent = `"user"` — Traces written before this
 * field existed carry only human input on the user side, so the default is also the
 * historically correct reading.
 */
export type TextSender = "user" | "parent_agent" | "harness" | "server";

export interface TextPayload {
  type: "text";
  role: Role;
  text: string;
  /** Origin of a user-role text (never sent to the provider); absent = the human user. See {@link TextSender}. */
  sender?: TextSender;
  /** Provider-fidelity payload (e.g. `phase` for GPT-5 segment markers, `signature`), kept as-is and restored verbatim. */
  fidelity?: Fidelity;
}

export interface ImageUrlPayload {
  type: "image_url";
  role: "user";
  /**
   * A web URL, a base64 data URL, or `penguin-file:<file name>` — a file in the Session's own
   * scratchpad, which is what core records for an input image (see image-reference.ts).
   */
  image_url: string;
}

export interface InlineDataPayload {
  type: "inline_data";
  role: Role;
  /**
   * Base64-encoded bytes — or, for a user audio clip core's Session has written to the
   * scratchpad, a `penguin-file:<name>` reference to that file (audio-input.ts, PRFC-0041).
   */
  data: string;
  mime_type: string;
  /** Provider-fidelity payload, kept as-is and restored verbatim. */
  fidelity?: Fidelity;
}

export interface ThinkingPayload {
  type: "thinking";
  role: "assistant";
  /** Timestamp of the first observed fragment, when the provider streamed this item. */
  started_at?: string;
  thinking: string;
  /**
   * Provider-fidelity payload closing the thinking block (Claude thinking signatures / redacted
   * thinking, GPT-5 encrypted reasoning, the OpenAI-compatible reasoning field name, etc. —
   * **required** when some models replay history), kept as-is and restored verbatim — losing it
   * breaks Session resumption.
   */
  fidelity?: Fidelity;
}

export interface InlineThinkingPayload {
  type: "inline_thinking";
  role: "assistant";
  /** Base64-encoded bytes. */
  data: string;
  mime_type: string;
  /** Provider-fidelity payload, kept as-is and restored verbatim. */
  fidelity?: Fidelity;
}

export interface ToolCallPayload {
  type: "tool_call";
  role: "assistant";
  /** Timestamp of the first observed fragment, when the provider streamed this item. */
  started_at?: string;
  name: string;
  /** Tool arguments as a JSON string. */
  arguments: string;
  tool_call_id: string;
  /** Provider-fidelity payload, kept as-is and restored verbatim. */
  fidelity?: Fidelity;
}

/**
 * Structured outcome metadata of a command-execution tool call (`exec_command` / `input_command`),
 * optionally carried on `tool_call_output.command`. Observation-only: never sent to the LLM, never
 * alters prompt prefixes, and omitted on non-command tools and legacy Traces.
 *
 * Exception to the closed-vocabulary rule: structured exit status (telling a real `exit 0` apart
 * from unknown/legacy `completed` and from literal `[exit code: N]` stdout text), terminating
 * signal, background handoff, and pre-truncation UTF-8 output byte count cannot be reliably
 * derived from truncated `output` text.
 */
export interface ToolOutputCommandMeta {
  /** Process exit code when the foreground process exited normally (including `0`); `null` when signaled or unknown; omitted while still running in background. */
  exit_code?: number | null;
  /** POSIX signal name (e.g. `"SIGTERM"`, `"SIGINT"`) when terminated by signal; `null` on normal exit; omitted while still running in background. */
  signal?: string | null;
  /** True when the command is running in the background (launched in background, promoted past yield, detached, or still running after poll). */
  background?: boolean;
  /** Background command registry handle (`proc-...`), when associated with a background session. */
  process_id?: string;
  /** Pre-truncation UTF-8 bytes emitted by the subprocess during this call (stdout + stderr after runner-line filtering, before buffer eviction or Environment truncation). */
  raw_output_bytes?: number;
}

export interface ToolCallOutputPayload {
  type: "tool_call_output";
  role: "user";
  output: string;
  /**
   * Images carried by the tool output (optional): each is a `data:<mime>;base64,...` data URL,
   * fed back to the model alongside the text (e.g. images read by read_file). Images aren't
   * incremental: the streaming path carries the whole set once via a single delta (see
   * `PartialToolCallOutputPayload.images`), and the complete message carries them again — the
   * streamed-and-joined result equals the complete message.
   */
  images?: string[];
  tool_call_id: string;
  /** What the result is (see ToolStatus). Records written before the field read as `completed`. */
  status: ToolStatus;
  /**
   * Optional structured outcome metadata for command-execution tools (observation-only: never
   * sent to the provider). Absent on non-command tools and older Traces; readers must treat
   * absence as unknown rather than assuming `exit_code: 0`.
   */
  command?: ToolOutputCommandMeta;
}

// ---------------------------------------------------------------------------
// model_msg — streaming partial_* messages
// ---------------------------------------------------------------------------
// Docs: /docs/amsp-records § "model_msg: streaming partials"

export interface PartialTextPayload {
  type: "partial_text";
  role: "assistant";
  event_type: StreamEventType;
  text: string;
}

export interface PartialThinkingPayload {
  type: "partial_thinking";
  role: "assistant";
  event_type: StreamEventType;
  thinking: string;
}

export interface PartialToolCallPayload {
  type: "partial_tool_call";
  role: "assistant";
  event_type: StreamEventType;
  name: string;
  /** Incremental fragment of the arguments JSON. */
  arguments: string;
  tool_call_id: string;
}

export interface PartialToolCallOutputPayload {
  type: "partial_tool_call_output";
  role: "user";
  event_type: StreamEventType;
  output: string;
  /** Images carried by the tool output (optional): images aren't incremental, carried as a whole by a single delta (consistent with the complete message). */
  images?: string[];
  tool_call_id: string;
}

// ---------------------------------------------------------------------------
// event_msg
// ---------------------------------------------------------------------------
// Docs: /docs/amsp-records § "event_msg"

export interface ApprovalDecisionPayload {
  type: "approval_decision";
  decision: ApprovalDecision;
  tool_call_id: string;
}

/**
 * The one error vocabulary of the records. Every payload that reports a
 * failure carries the same pair: `error_code` — machine-readable and stable, what
 * render layers localize from — and `error_message` — the raw human text (provider
 * output, exception prose), shown verbatim because it is not translatable.
 */
export type ErrorCode =
  // Abort causes: a user interruption, a server shutdown, or the Task reaching its turn cap.
  | "user_abort"
  | "backoff_interrupted"
  | "compaction_interrupted"
  | "server_shutdown" // the server shut down (a restart, an update, a stop) mid-run
  | "max_turns" // the Task reached max_turns; error_message names the cap
  // LLM request failures (request_end / compaction_end; the status carries the retry
  // decision, the code carries the classified cause).
  | "timeout" // idle timeout / connection went silent
  | "network" // transport drops, provider 4xx/5xx and anything unclassifiable
  | "rate_limited" // the provider answered 429: its rate limit or an exhausted quota
  | "malformed" // response failed parsing/validation, or the stream was truncated
  | "output_truncated" // the response stopped at its output cap; retried, never committed
  | "auth" // the provider rejected the credentials
  | "rejected" // the provider refused this request as sent: HTTP 400, 413, 415 or 422
  | "denied" // the provider will not serve this account or model: any other definitive 4xx
  // (402 payment, 403 permission, 404 no such model, …; 401 is `auth`; 408/429 are retried)
  | "image_rejected" // a `rejected` request whose input held images, retried with them replaced
  | "unsupported" // a deterministic client-side rejection (fast mode without a fast tier)
  | "invalid_input" // the input failed to assemble into a request
  // MCP connect failures: a server that could not connect, and a server that was not
  // contacted because the Agent's vault lacks a key its entry references or because it needs
  // an OAuth sign-in (per-server results of mcp_connect_end).
  | "connect_failed"
  | "mcp_needs_setup"
  | "mcp_sign_in_required";

/** The shared error-reporting block (see ErrorCode). */
export interface ErrorInfo {
  /** Machine-readable cause; render layers localize from it. */
  error_code?: ErrorCode;
  /** Raw human text of the failure, shown verbatim. */
  error_message?: string;
}

export interface AbortPayload extends ErrorInfo {
  type: "abort";
  /**
   * Legacy field: Traces written before the unified error pair carry the cause as English
   * prose here (including retired failure spellings from when non-user causes emitted
   * aborts). The engine no longer writes it; renderers show it verbatim when no
   * `error_code` is present.
   */
  reason?: string | null;
}

export interface TokenUsagePayload {
  type: "token_usage";
  /** Current Session cumulative token usage. */
  session: TokenCounts;
  /** Token usage for the most recent Request. */
  request: TokenCounts;
}

/**
 * Task boundary event: the start of one Task, produced **in pairs** with `task_end` by the
 * Session (never the engine), streamed and written to Trace. One pair brackets one Task: one
 * Prompt's run plus the `hook` records of the stop-hook consultation that follows it; a Task a
 * stop hook's `continue` drives (a goal round) gets a pair of its own. A manual compaction and a
 * model switch are not Tasks and get no pair — the compaction pair and the new file's
 * `session_meta` already bound them.
 *
 * Placement: `task_begin` precedes every record of its Task, its input included (the Session's
 * first file still opens with `session_meta`). Task records are appended to the current file and
 * never open a new one: after a completed compaction they land behind its `compaction_end` in
 * the old file, so a reader that asks "was this file closed by a compaction?" skips them (see
 * task-records.ts). A Task may span files: a compaction inside it puts its `task_end` in the
 * later file.
 *
 * The payload is the type alone: how the Task ended is read from the records inside the pair
 * (`abort`, a terminal `request_end` / `compaction_end`) and who started it from its input
 * (`sender`, origin blocks). A Task that ends by throwing (a host failure that left none of
 * those records) still closes: an `abort` carrying the error's message, then `task_end`. Only
 * a process exit leaves a `task_begin` unclosed, and the server that next loads the Session
 * closes it (`abort` with `server_shutdown`, then `task_end`). The stated exception to the
 * closed-vocabulary rule above (owner decision 2026-10-22): before this pair no record said where
 * a Task starts or whether it finished, and every reader derived it from user Prompts. Traces
 * written before the pair carry none, and readers keep that derivation for them.
 */
export interface TaskBeginPayload {
  type: "task_begin";
}

/** Task boundary event: the end of the Task the preceding `task_begin` opened (see TaskBeginPayload). */
export interface TaskEndPayload {
  type: "task_end";
}

/**
 * A Session-level run setting changed: the record lists the new value of each setting that
 * changed, under the name the setting already has elsewhere. One setting today, the model
 * reference: `provider` + `model_id` (as in session_meta) name the model the Session's NEXT
 * context opens on. Written by the Session when an in-session model switch has completed —
 * after the next context opened, behind the `compaction_end` when there is one — and streamed
 * once, when written. Never written for a switch that was refused, stopped, or could not open
 * its context, nor by a Session that has no Trace file yet.
 *
 * Like the Task records it is appended to the current file and never opens a new one: it lands
 * at the end of the file of the context being left. Until a `request_begin` follows it, that
 * file's context is closed and the next one opens on the model it names (see
 * context-state.ts); several in a row, the last wins. Readers draw the model marker from it
 * and leave it out of Task timing. A patch, so a later setting would be one more optional
 * field; a record carries at least one setting, and the two model fields come together.
 *
 * The third stated exception to the closed-vocabulary rule above (owner decision 2026-11-17):
 * between a completed switch and the next file's `session_meta`, no record names the target,
 * and the only alternative was to open that file at once. Traces written before it carry
 * none; readers derive a switch from consecutive `session_meta` records for them.
 */
export interface SessionUpdatePayload {
  type: "session_update";
  /** The next context's model: the provider group. Present together with `model_id`. */
  provider?: string;
  /** The next context's model: the upstream model id. Present together with `provider`. */
  model_id?: string;
}

/**
 * Request boundary event: the boundary of one LLM Request, produced **in pairs** by
 * `context_engine` and written to Trace. `request_end`
 * with `status` of `completed` means the turn has been committed by MMSP — this is the
 * mechanical criterion Trace replay (Session resumption) uses to determine whether a turn was
 * committed, and it also gives performance analysis a basis for Request latency and turn counts.
 * A compaction request produces this same event pair too, streamed between the compaction events.
 */
export interface RequestBeginPayload {
  type: "request_begin";
  /**
   * The effective thinking level this request went out at: the Session's pin, else the level
   * the context opened with — the same value the engine handed the LLM. Absent when no level
   * was sent (the provider default applies), and on Traces written before the field; readers
   * treat absent as unknown. Observation only: replay never reads it. The stated exception to
   * the closed-vocabulary rule above.
   */
  thinking_level?: ThinkingLevelName;
}

/**
 * The unified retry/failure detail block shared by `request_end` and `compaction_end` —
 * one standard group of fields, stamped by the builders (the way `withOrigin` stamps
 * `origin`) rather than accreting as scattered ad-hoc parameters. Every field is optional
 * and additive: old Traces replay unchanged.
 */
export interface RetryDetail extends ErrorInfo {
  // error_code / error_message (ErrorInfo): present only on non-completed statuses — the
  // classified cause and the real reason behind a retried/failed Request (e.g. `403 …
  // (insufficient_user_quota)`); the server's error records / Cost center read them here
  // because a failed request never produces an abort event. Not plain `message`: in this
  // protocol "message" means a record. (Traces written before the rename carry the
  // text as `message`; nothing reads that field semantically after the fact.)
  // The one exception to "only": a `completed` compaction_end (see CompactionEndPayload).
  /**
   * 1-based ordinal of this Request within its retry run — the authoritative retry count
   * the CLI/Web display verbatim. Stamped on every non-completed request_end and on a
   * completed one that needed retries; absent on a clean first-try completion (the common
   * case stays noise-free) and in old Traces.
   */
  attempt?: number;
  /**
   * Planned in-run retry wait (ms) — present ONLY when the engine will retry this failure
   * within the same run (status `retryable` with attempts remaining under the
   * applicable cap). Computed by the same formula as the actual backoff sleep
   * (`reconnectDelayMs`), so the announced wait and the real one cannot drift — except
   * `image_rejected`, retried at once with the images replaced, which announces 0 (and so does
   * `rejected`, answered at once by a hand-off to a new context); the Web App
   * renders it as a live countdown to the next attempt. Absent on completed requests and on
   * final failures — a non-completed request_end without `retry_in_ms` is the run's
   * terminal record (no abort event follows: abort marks a user interruption or the turn cap).
   */
  retry_in_ms?: number;
}

export interface RequestEndPayload extends RetryDetail {
  type: "request_end";
  /** Terminal state of this Request (taken from LLMOutcome): the one record of why it ended. `fatal` carries the no-retry failures — credentials included — with the detail on `error_message`; a response cut off at its output cap is `retryable` with the code `output_truncated`. */
  status: StopReason;
}

/** Compaction trigger reason: context threshold / turn-count threshold / user-initiated request. */
export type CompactionReason = "context" | "turns" | "manual";

/** Context compaction mode: summary relay / direct discard. */
export type CompactionMode = "summarize" | "discard";

/**
 * Compaction boundary event, produced **in pairs** by `context_engine`. Between the pair
 * the stream carries each compaction request's `request_begin` / `request_end` and
 * `token_usage`, its thinking and text (as `partial_*` fragments, or the complete records when
 * nothing streamed), and each tool call of the span with its approval and output; the
 * compaction Prompt and the reminders sent after tool rounds stay Trace-only. Both `reason`
 * and `mode` are carried on both events, for stateless frontend rendering; for `status` see
 * CompactionEndPayload.
 */
export interface CompactionBeginPayload {
  type: "compaction_begin";
  reason: CompactionReason;
  mode: CompactionMode;
  /** Current context token usage (the most recent token_usage's request.total). */
  context: number;
  /** Session cumulative turn count. */
  turns: number;
}

/**
 * What a compaction that got no summary opened the next context with, carried on its
 * `compaction_end`. A stated exception to the closed-vocabulary rule above: the text is in no
 * other record until the next context's Trace file opens — a compaction at a Task boundary
 * leaves that to the next message — it is never on the stream, and a reader cannot rebuild it,
 * since it is a function of the closed file and the Agent's hand-off template at that moment.
 *
 * A summary is not repeated this way: it is the text of the span's last completed Request.
 * Neither are the hand-off files a compaction wrote: they are the span's own tool calls.
 */
export interface CompactionHandoff {
  /**
   * The user text the next context opens with, whole and as sent: the `[context_summary]` block
   * holding the hand-off note, or a model switch's `[model_switch_from]` block. The record
   * written at the head of the next Trace file, once that file opens, holds the same text.
   */
  text: string;
  /**
   * Absolute path of the closed context's Trace file — the file this record is in — on the
   * machine the Session runs on. Absent when the Session writes no Trace.
   */
  trace_path?: string;
}

/**
 * Inherits the shared RetryDetail block: `attempt` is the final attempt's 1-based ordinal
 * (the span's requests that were not tool rounds, failed attempts and retries included —
 * stamped by summarize mode; absent when the span made no request, as when a refused ordinary
 * request is answered by a hand-off), the error pair is the reason the compaction did not get
 * a full summary or could not finish (`rejected`: the provider refused a request on the
 * context, the compaction's own or the ordinary one before the span), and `retry_in_ms` is
 * never stamped here (compaction retries are announced on the compaction request's own
 * request_end).
 */
export interface CompactionEndPayload extends RetryDetail {
  type: "compaction_end";
  reason: CompactionReason;
  mode: CompactionMode;
  /**
   * Compaction result. `completed`: the next context is open — with the error pair, it opened
   * with the harness's Trace hand-off note instead of a full summary. `aborted`: the user
   * stopped it; `fatal`: the next context could not be opened; both keep the original context.
   * `retryable` is written only by Session resume, closing a span the process died in. Older
   * Traces' `retryable`, `fatal` and legacy `failed` all read "abandoned, original context kept".
   */
  status: StopReason;
  /**
   * The hand-off the next context opened with in a summary's place: written on every
   * `completed` summarize end that carries the error pair. The error pair alone still decides
   * which way a compaction completed, so records written before this field read as they did:
   * their hand-off is the user text at the head of the next Trace file. For display only:
   * replay never reads it.
   */
  handoff?: CompactionHandoff;
}

/** A hook's decision: at the stop point `continue` keeps the run going (its injected input follows as the next user message) and `stop` lets the run end; at the pre_tool_use point `allow` approves the call without asking and `deny` refuses it. */
export type HookDecision = "continue" | "stop" | "allow" | "deny";

/**
 * Hook result event: one per non-void answer a hook gave at a hook point — `stop`,
 * consulted after every Task of a `run` call (see hooks/stop-hook.ts), or `pre_tool_use`,
 * consulted before each tool call's approval (see hooks/tool-hook.ts). The `user_prompt`
 * point (see hooks/prompt-hook.ts) leaves one only for a hook that failed: what a hook
 * answered there is the harness-stamped user message itself. Produced by the
 * Session, streamed live and written to the Trace best-effort. `name` is the hook's
 * registered name (`goal`, `continual-learning`, …); `decision` is absent when the hook only
 * left a record; `output` is the hook's own structured record, scalars only — the goal hook
 * writes `status` / `round` / `tokens_used` / `budget`, the continual-learning hook `session_id`
 * / `turns`. A `continue`'s injected input is not here: it is the user message that
 * follows this event on the stream and in the Trace.
 */
export interface HookPayload {
  type: "hook";
  /** The hook point that fired. */
  hook: "stop" | "pre_tool_use" | "user_prompt";
  name: string;
  decision?: HookDecision;
  /** One line for people, as the hook wrote it. */
  reason?: string;
  output?: Record<string, string | number | boolean>;
}

/**
 * Subagent pointer event: when the parent Session spawns a
 * **direct** child session, `context_engine` writes this to the parent Trace (not streamed),
 * recording only the child session's Session id — the child session's other details live in its
 * own Trace's `session_meta`. When the session is reopened, the server uses this to recursively
 * expand the child Trace and reconstruct the `origin` chain; a grandchild session's pointer is
 * recorded by the child Trace itself.
 */
export interface SubagentPayload {
  type: "subagent";
  /** The direct child session's Session id. */
  session_id: string;
}

/**
 * The Session's tool definitions (full schema, matching what is sent to the LLM), emitted
 * once per Session at the start of the first run — after the MCP servers (if any) have
 * connected and their tools were discovered. Split out of `session_meta` so Session
 * creation never blocks on MCP connects: the meta streams immediately and this event
 * follows once the toolset is known. Written to the Trace right after the run's input
 * (so it belongs to the new turn; also rewritten at the head of each post-compaction
 * file alongside `session_meta`) but not part of reload history — live streams re-emit
 * it on the next run, which is when frontends need the schemas.
 * Docs: /docs/amsp-records § "event_msg".
 */
export interface ToolListReadyPayload {
  type: "tool_list_ready";
  tools: ToolDefinition[];
}

/** One MCP server's outcome inside `mcp_connect_end.results`; `duration_ms` covers that server's connect + tool discovery (individual servers have no messages of their own to derive it from). */
export interface McpServerConnectResult {
  server: string;
  transport: "stdio" | "http" | "sse";
  /** `completed` / `fatal` (connect or discovery failed, or the server was skipped — see `error_code`; not retried within the run) / `aborted`. Legacy Traces spell the failure `failed`. */
  status: StopReason;
  duration_ms: number;
  /** Number of tools discovered (present on completed). */
  tools?: number;
  /** Failure cause and detail (present on fatal); legacy Traces carry the detail as `error`. */
  error_code?: ErrorCode;
  error_message?: string;
}

/**
 * MCP connect boundary events: one pair around the first run's connect + discovery phase,
 * emitted only when MCP Servers are configured. The begin lists the servers being
 * contacted (frontends show a connecting status off it); the end carries the overall
 * `status` (the shared `StopReason` vocabulary) plus the per-server results — the phase's total wall
 * time is the pair's timestamp difference (messages carry timestamps, so the payload
 * records no duplicate duration). Failures are per-server and non-fatal: an unreachable
 * server is skipped — its tools are absent — and the run continues (a failed phase is
 * `fatal`: nothing retries it within the run). `status: "aborted"`
 * means the user interrupted mid-connect: the attempt is cancelled and the next run
 * reconnects from scratch. Streamed live; written to the Trace right after the run's
 * input so the phase belongs to the new turn (an attempt aborted before the engine
 * exists is live-only). Not part of reload history (a transient status, unlike
 * `tool_list_ready`).
 * Docs: /docs/amsp-records § "event_msg".
 */
export interface McpConnectBeginPayload {
  type: "mcp_connect_begin";
  servers: string[];
}

export interface McpConnectEndPayload extends ErrorInfo {
  type: "mcp_connect_end";
  /** Overall terminal status: completed (every server connected) / fatal (some server failed) / aborted (user interrupted). Legacy Traces spell the failure `failed`. */
  status: StopReason;
  /** Per-server outcomes (empty on an aborted attempt — nothing settled is claimed). */
  results: McpServerConnectResult[];
}

// ---------------------------------------------------------------------------
// Union types and the message envelope
// ---------------------------------------------------------------------------

/** Complete model_msg payload (written to Trace and exposed externally). */
export type CompleteModelPayload =
  | TextPayload
  | ImageUrlPayload
  | InlineDataPayload
  | ThinkingPayload
  | InlineThinkingPayload
  | ToolCallPayload
  | ToolCallOutputPayload;

/** Streaming model_msg payload. */
export type PartialModelPayload =
  | PartialTextPayload
  | PartialThinkingPayload
  | PartialToolCallPayload
  | PartialToolCallOutputPayload;

export type ModelPayload = CompleteModelPayload | PartialModelPayload;

export type EventPayload =
  | ApprovalDecisionPayload
  | AbortPayload
  | TaskBeginPayload
  | TaskEndPayload
  | SessionUpdatePayload
  | RequestBeginPayload
  | RequestEndPayload
  | TokenUsagePayload
  | CompactionBeginPayload
  | CompactionEndPayload
  | HookPayload
  | SubagentPayload
  | ToolListReadyPayload
  | McpConnectBeginPayload
  | McpConnectEndPayload;

export type AmspPayload = SessionMetaPayload | ModelPayload | EventPayload;

/**
 * One AMSP record: the envelope every Trace line and every unnamed Session-stream event is. The
 * outer `type` is `session_meta`, `model_msg` or `event_msg`; `origin` names the child Session
 * chain (outer→inner) a subagent's record came through, and is absent on the main Session's own
 * records.
 */
export interface AmspRecord<P extends AmspPayload = AmspPayload> {
  /** ISO 8601 UTC timestamp. */
  timestamp: string;
  type: AmspRecordType;
  payload: P;
  /** Nested-origin marker: the chain of child Session ids ordered outer-to-inner; absent = from the main Session (see MessageOrigin). */
  origin?: MessageOrigin[];
}

// Convenience aliases for concrete message types --------------------------------

export type SessionMetaMessage = AmspRecord<SessionMetaPayload>;
export type ModelMessage = AmspRecord<ModelPayload>;
export type EventMessage = AmspRecord<EventPayload>;
export type CompleteModelMessage = AmspRecord<CompleteModelPayload>;
export type PartialModelMessage = AmspRecord<PartialModelPayload>;

// ---------------------------------------------------------------------------
// Runtime discrimination helpers
// ---------------------------------------------------------------------------

/** The set of type values for streaming partial_* payloads. */
const PARTIAL_PAYLOAD_TYPES = [
  "partial_text",
  "partial_thinking",
  "partial_tool_call",
  "partial_tool_call_output",
] as const;

export function isPartialPayload(p: AmspPayload): p is PartialModelPayload {
  return (PARTIAL_PAYLOAD_TYPES as readonly string[]).includes((p as { type?: string }).type ?? "");
}

export function isModelMessage(msg: AmspRecord): msg is ModelMessage {
  return msg.type === "model_msg";
}

export function isEventMessage(msg: AmspRecord): msg is EventMessage {
  return msg.type === "event_msg";
}

/**
 * Whether this is a main-session user text the harness injected (`sender: "harness"`) — a
 * stop hook's `continue` input, a user_prompt hook's expansion context (the goal plugin's
 * round-1 protocol included), or a background-task completion notice. Hosts key origin display on this
 * stamp; a consumer that means only the loop-driving injections (round boundaries)
 * additionally excludes the notices by their `[background_task_done]` block.
 */
export function isHarnessInput(msg: AmspRecord): boolean {
  if (msg.origin && msg.origin.length > 0) return false;
  if (msg.type !== "model_msg") return false;
  const p = msg.payload as { type?: string; role?: string; sender?: string };
  return p.type === "text" && p.role === "user" && p.sender === "harness";
}

export function isSessionMeta(msg: AmspRecord): msg is SessionMetaMessage {
  return msg.type === "session_meta";
}

/** A complete model_msg (not partial_*), i.e. a message that can be written to Trace. */
export function isCompleteModelMessage(msg: AmspRecord): msg is CompleteModelMessage {
  return msg.type === "model_msg" && !isPartialPayload(msg.payload);
}
