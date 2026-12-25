---
title: AMSP Records
description: The AMSP record is the one message format: the SDK yields it, the Trace stores it, and the Server streams it verbatim over SSE.
---

An AMSP record is PenguinHarness's one message format. The SDK yields records, the Trace stores them line by line, and the Server pushes them verbatim over SSE. What streams, what is stored, and what the model sees are one structure: there is no second format between front end, back end, and storage.

They are the records of [AMSP](/amsp), the stream the [Agent API](/agent-api) serves to programs outside PenguinHarness: every line of a Trace is a valid AMSP record, so a change to the records is a change to that public protocol.

This page starts with the envelope and its three message types, then lists every payload field by field, and ends with the rules that span every record: the streaming discipline, end reasons, `origin`, `hook_projection` and provider fidelity. The definitions live in `packages/amsp/src/records/` (the `@prismshadow/amsp` package, entry `@prismshadow/amsp/records`), and `@prismshadow/penguin-core` re-exports them from its root.

## The envelope

Every message shares one envelope. Only the `payload` varies:

```ts
interface AmspRecord<P extends AmspPayload = AmspPayload> {
  timestamp: string;        // ISO 8601 UTC
  type: "session_meta" | "model_msg" | "event_msg";
  payload: P;
  origin?: string[];        // child-Session chain (outer→inner); absent = main Session
  hook_projection?: {       // model-visible projection on complete tool_call_output
    output: string;
    source: string;
  };
}
```

Each `type` carries different content:

| type | Meaning | Volume |
| --- | --- | --- |
| `session_meta` | The full runtime configuration of one model context | exactly one per context |
| `model_msg` | Content inside the model context (text, thinking, tool calls and results) | the bulk |
| `event_msg` | Runtime events outside the context (approvals, usage, compaction, aborts, hook answers) | alongside |

The optional `origin` field routes Subagent messages (see [origin: the Subagent chain](#origin-the-subagent-chain)). The optional `hook_projection` field carries a `ToolResultTransform` hook's model-visible text on complete `tool_call_output` records (see [Hook projection](#hook-projection)).

## session_meta

A `session_meta` message describes **one model context**:

```ts
interface SessionMetaPayload {
  session_id: string;
  provider: string;                       // one half of the model-identity pair
  model_id: string;                       // the upstream request id sent to MMSP
  model_context_window: number | string;
  system_prompt: string;                  // fully assembled, placeholders substituted
  agent_state: string;                    // absolute path of the Agent State
  workspace: string;                      // absolute path of the Workspace
  source: "user" | "api" | "schedule" | "subagent" | "cli" | "company" | "workbench"; // what kind of conversation this is
}
```

The Workspace is fixed for the Session's lifetime. The model and the system prompt are fixed per context: an in-session model switch opens its new context on another model. Each context's model is named in its own `session_meta`; until the next context's is written, the switch's `session_update` names it (see [event_msg](#eventmsg)).

`source` says what kind of conversation the Session is, and is fixed for its lifetime too:

- `user`: a person's conversation, the Web App's composer, `penguin chat` and forks included;
- `api`: one an external program opened through the Agent API;
- `schedule`: a scheduled task's run;
- `subagent`: a `run_subagent` child;
- `cli`: one `penguin run` created;
- `workbench`: a Session the Workbench host created for an application;
- `company`: a desk or ticket Session that [company mode](/company-mode) opened.

A Trace written by an older release may have no `source`, which reads as `user`, or as `company` when the server's index row says company mode opened the Session. It may also carry the retired `benchmark`, which reads as `cli`. The file itself is never rewritten.

Every Trace file opens with a `session_meta`. When a compaction opens a new context, the new file's `session_meta` carries the system prompt assembled for that context from the Agent State as it stands at that moment (see [Compaction](/agent-loop#compaction)). On resume, the engine takes the latest file's `session_meta` as the runtime configuration. See [Sessions & Traces](/sessions-and-traces).

The thinking level is not part of the meta. It is a per-request parameter: each request takes the Session's pinned level, which can change mid-context and applies from the next request, or, without a pin, the agent config default read when the context opened. Nothing records the level. A `thinking_level` field found in older Traces is displayed but never read back.

The tool schema is **not in the meta** either. The toolset is only known after the MCP Servers connect, and the meta must not wait for that. The full tool definitions arrive as a standalone `tool_list_ready` event (see [event_msg](#eventmsg)):

- at the first run;
- for every context a compaction opens, right after that context's `session_meta` at the head of its Trace file.

Traces written before this split embedded a `tools` field in the meta. That field is no longer read, and the tool record of those Traces is not displayed.

## model_msg: complete payloads

There are seven content payloads, discriminated by `payload.type`. One optional field is shared: `fidelity`, an opaque provider-fidelity payload (see [Provider-fidelity fields](#provider-fidelity-fields)). No content payload carries an end reason; a tool result carries its `status` (see [End reasons](#end-reasons)):

```ts
type Fidelity = Record<string, unknown>;  // opaque provider-fidelity payload (see below)

interface TextPayload {
  type: "text";
  role: "user" | "assistant";
  text: string;
  sender?: "user" | "parent_agent" | "harness" | "server"; // who produced a user-role text; absent = the human user
  fidelity?: Fidelity;        // e.g. { phase } segment marker (GPT-5), { signature }
}

interface ThinkingPayload {
  type: "thinking";
  role: "assistant";
  started_at?: string;
  thinking: string;
  fidelity?: Fidelity;        // required by some models to replay history
}

interface InlineThinkingPayload {
  type: "inline_thinking";
  role: "assistant";
  data: string;               // reasoning content as base64-encoded bytes
  mime_type: string;
  fidelity?: Fidelity;
}

interface ToolCallPayload {
  type: "tool_call";
  role: "assistant";
  started_at?: string;
  name: string;
  arguments: string;          // arguments as a JSON string
  tool_call_id: string;
  fidelity?: Fidelity;
}

interface ToolCallOutputPayload {
  type: "tool_call_output";
  role: "user";
  output: string;
  images?: string[];          // data:<mime>;base64,… URLs (e.g. read_file's image results)
  tool_call_id: string;
  status: ToolStatus;         // completed / aborted (denied, or interrupted while running) / fatal
}

interface ImageUrlPayload {
  type: "image_url";
  role: "user";
  image_url: string;          // web URL, base64 data URL, or penguin-file:<name> (a file in the Session scratchpad)
}

interface InlineDataPayload {
  type: "inline_data";
  role: "user" | "assistant";
  data: string;               // other binary content, base64-encoded; or, for a user audio clip the Session
                              // saved, penguin-file:<name> (a file in the Session scratchpad, named by
                              // the preceding user text's `[attached file: <path>]` line)
  mime_type: string;
  fidelity?: Fidelity;
}
```

`sender` separates the human user (`user`) from the parent agent driving a subagent (`parent_agent`), the harness's automatic injections such as background-task completion reports, stop-hook continues and user-prompt hook contexts (`harness`), and the server's own triggers such as scheduled tasks (`server`). It is never sent to the provider.

For a streamed thinking block or tool call, `started_at` is the UTC timestamp of its first fragment. The complete record’s timestamp closes the interval. A complete item received without fragments has no recorded start.

`tool_call` and `tool_call_output` pair strictly via `tool_call_id`. The calls of a turn form one batch, and outputs are re-fed in the original call order (see [The Agent Loop](/agent-loop)). When a `ToolResultTransform` hook reshapes a settled result, `tool_call_output.output` and `status` stay immutable in `payload`, and the model-visible text sits on the envelope's optional `hook_projection` (see [Hook projection](#hook-projection)).

## model_msg: streaming partials

Four `partial_*` payloads mirror their complete counterparts. Each carries an `event_type` phase marker:

```ts
type StreamEventType = "start" | "delta" | "stop";

interface PartialTextPayload {
  type: "partial_text";
  role: "assistant";
  event_type: StreamEventType;
  text: string;                 // the text added by this fragment
}

interface PartialThinkingPayload {
  type: "partial_thinking";
  role: "assistant";
  event_type: StreamEventType;
  thinking: string;
}

interface PartialToolCallPayload {
  type: "partial_tool_call";
  role: "assistant";
  event_type: StreamEventType;
  name: string;
  arguments: string;            // incremental fragment of the arguments JSON
  tool_call_id: string;
}

interface PartialToolCallOutputPayload {
  type: "partial_tool_call_output";
  role: "user";
  event_type: StreamEventType;
  output: string;
  images?: string[];            // images are not incremental — one delta carries the whole set
  tool_call_id: string;
}
```

### The streaming discipline

Every streamed segment follows one timing rule, and the complete message arrives immediately after the `stop`:

```text
partial_text(start) → partial_text(delta) → … → partial_text(stop) → text (complete)
                      └── concatenation of all deltas ≡ the complete message ──┘
                          (truncation applies to both alike)
```

Renderers can therefore paint deltas as they arrive and swap in the complete message in place. The Trace records only complete messages, never fragments. Interface implementations close their structures internally and never leak an unclosed fragment upward. Each run of fragments ends with its complete message after the `stop`, so a consumer never has to reassemble fragments itself. That holds for an item an interruption, a failure or a cut-off ended early, too: its complete record holds what arrived (a tool call's raw argument text, which may not parse). Whether it entered the model history is its Request's `request_end.status`. A tool call of a Request that did not complete ran only if its `approval_decision` came before that `request_end`; one closed early never runs.

## event_msg

Fifteen event payloads record the runtime events outside the model context:

| Event `type` | What it records |
| --- | --- |
| `tool_list_ready` | The complete tool schema sent to the model |
| `mcp_connect_begin` | The MCP Servers being contacted |
| `mcp_connect_end` | The overall connect status and the per-server results |
| `task_begin` | The start of a Task |
| `task_end` | The end of the Task the last `task_begin` opened |
| `session_update` | The new value of a Session-level setting that changed: today the model the Session's next context opens on |
| `request_begin` | The start of a model request, with the thinking level it went out at |
| `request_end` | The request's terminal status, plus the retry detail block (`error_code`, `error_message`, `attempt`, `retry_in_ms`) |
| `approval_decision` | An approval decision, paired with its `tool_call_id` |
| `token_usage` | Session-cumulative and per-request Token counts |
| `compaction_begin` | The trigger reason and mode, with the context tokens and turn count at trigger time |
| `compaction_end` | The reason, mode and terminal status of a compaction, plus the retry detail block |
| `abort` | A user interruption, or the Task stopped at its turn cap, and its cause code |
| `subagent` | A pointer in the parent Trace to a direct child Session |
| `hook` | A hook's answer: the hook point, name, decision and the hook's own record |

The vocabulary is closed: a record or field is added only when no existing record carries the fact and no reader can derive it. `task_begin` / `task_end` are one of its four stated exceptions (the others are `request_begin.thinking_level`, `session_update` and `compaction_end.handoff`). Before them no record said where a Task starts or whether it reached its end, and every reader derived both from the user's prompts.

The Session writes one pair around each Task: one prompt's run, followed by the `hook` records of the stop hooks it consults. A Task that a stop hook's `continue` drives, such as a goal round, gets a pair of its own. A manual compaction and a model switch are not Tasks and get none. The payload is the type alone. How the Task ended is read from the records inside the pair (`abort`, a terminal `request_end` or `compaction_end`), and who started it from its input. Every Task that begins is closed: a Task that throws writes an `abort` carrying the error's message, then `task_end`, before the error propagates, so only a process exit leaves a `task_begin` unclosed. Whether a Session is running is read the same way: it runs while its last `task_begin` has no `task_end` or `abort` behind it (`taskRunState(records)` in `@prismshadow/amsp`, which also returns `taskBeganAt` and `lastTaskEnd`). A Task that a process exit left open is closed by the server that next loads the Session, with an `abort` whose `error_code` is `server_shutdown` and a `task_end`. Where the records sit in the Trace is covered under [Trace design](/sessions-and-traces#trace-design).

`session_update` records that a Session-level run setting changed, and carries the new value under the name the setting has elsewhere. It carries one setting today, the model: `provider` and `model_id`, the pair `session_meta` uses, name the model the Session's **next** context opens on. The Session writes it when an in-session model switch completes, through its own Trace sink as it writes the Task records, and it never opens a file: it lands at the end of the file of the context being left, behind the `compaction_end` when there is one, and is streamed once, when written. Until a `request_begin` follows it, that file's context is closed and the next context opens on the model it names; of several, the last one wins. It is not a message, starts no Task and takes no part in a Task's timing. It is a stated exception because between a completed switch and the next file's `session_meta` no other record names the target. Traces written before it carry none, and readers derive a switch from two consecutive `session_meta` records.

Every payload that reports a failure carries the same error pair: `error_code`, a stable machine-readable cause that render layers localize from, and `error_message`, the raw text of the failure, shown verbatim. The complete listing:

```ts
type ErrorCode =
  // abort causes (a user interruption, a server shutdown, or the turn cap)
  | "user_abort"
  | "backoff_interrupted"
  | "compaction_interrupted"
  | "server_shutdown"         // the server shut down (a restart, an update, a stop) mid-run
  | "max_turns"               // the Task reached max_turns; error_message names the cap
  // LLM request failures (request_end / compaction_end)
  | "timeout"                 // idle timeout / connection went silent
  | "network"                 // transport drops, provider 429/5xx, and anything unclassifiable
  | "malformed"               // response failed parsing/validation, or the stream was truncated
  | "output_truncated"        // the response stopped at its output cap; retried, never committed
  | "auth"                    // the provider rejected the credentials
  | "rejected"                // the provider refused this request as sent: HTTP 400, 413, 415 or 422
  | "denied"                  // the provider will not serve this account or model: any other
                              // definitive 4xx (402, 403, 404, …; 401 is auth; 408/429 retried)
  | "image_rejected"          // a rejected request whose input held images, retried with them replaced
  | "unsupported"             // a deterministic client-side rejection (fast mode without a fast tier)
  | "invalid_input"           // the input failed to assemble into a request
  // MCP connect failures (per-server results of mcp_connect_end)
  | "connect_failed"          // the server could not connect or list its tools
  | "mcp_needs_setup"         // not contacted: the vault lacks a key the entry references
  | "mcp_sign_in_required";   // not contacted: the entry needs an OAuth sign-in

interface ToolListReadyPayload {
  type: "tool_list_ready";
  tools: ToolDefinition[];    // the complete tool schema sent to the model; emitted once
                              // at the first run (after MCP discovery), written to the
                              // Trace right after the run's input (it belongs to the new
                              // turn), and rewritten with session_meta at the head of
                              // each post-compaction Trace file
}

interface ToolDefinition {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;   // JSON Schema
}

interface McpConnectBeginPayload {
  type: "mcp_connect_begin";
  servers: string[];          // the MCP Servers being contacted; emitted only when
                              // mcpServers is configured — frontends show a connecting status
}

interface McpConnectEndPayload {
  type: "mcp_connect_end";
  status: StopReason;         // overall terminal status: completed (all connected) / fatal
                              // (some server failed; nothing retries it within the run) /
                              // aborted (user interrupted — the attempt is cancelled and
                              // the next run reconnects from scratch)
  results: McpServerConnectResult[];
                              // the phase's total wall time is the end/begin messages'
                              // timestamp difference (messages carry their own timestamps;
                              // the payload holds no duplicate duration); empty on aborted
  error_code?: ErrorCode;
  error_message?: string;
}

interface McpServerConnectResult {
  server: string;
  transport: "stdio" | "http" | "sse";
  status: StopReason;         // completed / fatal / aborted — per-server and non-fatal to
                              // the run: a failed server is skipped and the run continues
  duration_ms: number;        // this server's own connect + discovery time (no per-server
                              // messages exist to derive it from)
  tools?: number;             // tools discovered (on completed)
  error_code?: ErrorCode;     // failure cause and detail (on fatal)
  error_message?: string;
}

interface TaskBeginPayload {
  type: "task_begin";         // the start of one Task, before everything it writes — its
                              // input included; written and streamed by the Session
}

interface TaskEndPayload {
  type: "task_end";           // the Task returned, however it ended (the records inside
                              // the pair say how); absent when the Task threw
}

interface SessionUpdatePayload {
  type: "session_update";     // a Session-level setting changed: its new value; written
                              // and streamed by the Session, at the end of the file of the
                              // context being left
  provider?: string;          // the model the Session's next context opens on, as in
  model_id?: string;          // session_meta; the two come together
}

interface RequestBeginPayload {
  type: "request_begin";
  thinking_level?: ThinkingLevelName; // the level sent: the Session's pin, else the context's
                                      // default; absent when none was sent, and on Traces
                                      // written before the field
}

interface RequestEndPayload {
  type: "request_end";
  status: StopReason;         // the one record of why the Request ended (see End reasons);
                              // "completed" is the mechanical commit criterion for replay
  // The unified RetryDetail block below is stamped in one place by the builders; every
  // field is additive — old Traces replay unchanged. compaction_end reuses the same block.
  error_code?: ErrorCode;     // classified cause, non-completed only
  error_message?: string;     // error detail (LLMOutcome.errorMessage internally — one
                              // name across the stack), non-completed only: the real
                              // reason behind a retried/failed Request (e.g. a provider
                              // error code) — read by the Cost center's errors panel
  attempt?: number;           // 1-based ordinal of this request within its retry run (the
                              // authoritative retry count): stamped on failures and on a
                              // completion that needed retries; absent on a clean first try
  retry_in_ms?: number;       // planned reconnect wait (ms), present only when the engine
                              // will retry in-run — the Web App renders it as a countdown;
                              // 0 for a resend at once (image_rejected, and a rejected
                              // request answered by a hand-off); a failed request_end
                              // without it is the run's terminal record
}

interface ApprovalDecisionPayload {
  type: "approval_decision";
  decision: "allow" | "deny" | "forbidden"; // "forbidden" = the command policy's veto,
                              // never asked of a human — the record itself names the decider
  tool_call_id: string;       // pairs with the approved tool_call — the audit record
}

interface TokenUsagePayload {
  type: "token_usage";
  session: TokenCounts;       // Session cumulative — authored by the engine (the LLM reports `request` only)
  request: TokenCounts;       // this Request
}

interface TokenCounts {
  cache_read: number;
  cache_write: number;
  output: number;
  total: number;
  modalities?: {             // the three buckets split by modality — written only when something is not text;
    cache_read: ModalityCounts;  // absent = every Token text, no tool call (every record before it)
    cache_write: ModalityCounts;
    output: ModalityCounts;    // thinking + response
  };
}

interface ModalityCounts {
  text: number;               // text / image / video / audio are Tokens; each bucket above is their sum
  image: number;
  video: number;
  audio: number;
  tool: number;               // tool calls billed per call — only in output, in no sum
}

type CompactionReason = "context" | "turns" | "manual";
type CompactionMode = "summarize" | "discard";

interface CompactionBeginPayload {
  type: "compaction_begin";
  reason: CompactionReason;
  mode: CompactionMode;
  context: number;            // context tokens at trigger time
  turns: number;              // cumulative turns at trigger time
}

interface CompactionEndPayload {
  type: "compaction_end";
  reason: CompactionReason;
  mode: CompactionMode;
  status: StopReason;         // completed: the next context is open (with the error pair it
                              // opened with a Trace hand-off note, not a full summary) /
                              // aborted (user interrupted) / fatal (the next context could
                              // not be opened); both keep the original context / retryable:
                              // written only by resume, closing a span the process died in.
                              // Old Traces' retryable, fatal and failed all read "abandoned,
                              // original context kept"
  attempt?: number;           // the final attempt's ordinal, failed attempts included;
                              // absent when the span made no request (a refused
                              // request's hand-off)
  error_code?: ErrorCode;     // the last failure's cause and detail; on a completed end,
  error_message?: string;     // why there was no full summary
  handoff?: {                 // on a completed end that carries the error pair:
    text: string;             // the user text the next context opens with, whole (the
                              // hand-off note's [context_summary] block, or a model
                              // switch's [model_switch_from] block)
    trace_path?: string;      // the closed Trace file's absolute path; absent when the
                              // Session writes no Trace
  };
}

interface AbortPayload {
  type: "abort";
  error_code?: ErrorCode;     // user_abort / backoff_interrupted / compaction_interrupted /
                              // server_shutdown / max_turns (the turn cap)
  error_message?: string;     // the turn cap's names the cap: "reached max turns (40)"
  reason?: string | null;     // legacy: older Traces carry the cause as English prose here;
                              // the engine no longer writes it
}

interface SubagentPayload {
  type: "subagent";
  session_id: string;         // pointer in the parent Trace to a direct child Session
                              // (written to the Trace, not streamed)
}

interface HookPayload {
  type: "hook";
  hook: "stop" | "pre_tool_use"     // the hook point that fired (see the agent loop's hooks)
    | "user_prompt";                // user_prompt: only for a hook that failed
  name: string;               // the hook's name: "goal", "continual-learning", …
  decision?: "continue" | "stop"    // stop point
    | "allow" | "deny";             // pre_tool_use point; absent when the hook only left a record
  reason?: string;            // one line for people
  output?: Record<string, string | number | boolean>;
                              // the hook's own record — the goal hook writes status /
                              // round / tokens_used / budget, the continual-learning hook
                              // session_id / turns; a continue's injected input is NOT
                              // here: it is the user message that follows
}
```

A server that is skipped rather than contacted, because its entry references a vault key the agent lacks or because it needs an OAuth sign-in, appears in `results` as `fatal` with `mcp_needs_setup` or `mcp_sign_in_required`; its `error_message` names the missing keys, never a value. See [Vault references](/tools#vault-references).

`compaction_end` never carries `retry_in_ms`: compaction retries are announced on the compaction request's own `request_end`, which stays in the Trace. A `completed` end may carry the error pair: the compaction completed without a full summary, and the pair says why. It is the one fact replay reads to rebuild that opening, the hand-off note, from the `compaction.handoff_note` template in force at resume, so a `completed` end without the pair replays exactly as before (see [Compaction](/agent-loop#when-no-summary-can-be-had)). Such an end also carries `handoff`: the text the next context opened with and the path of the Trace file it closed, so a reader of the stream can show the hand-off at once instead of waiting for the next Trace file to open. Replay does not read `handoff`, and an end written before the field has none: its hand-off is the user text at the head of the next file. A span may hold no request at all: when the provider refuses an ordinary request on a context that has completed a turn, its `request_end` is `retryable` with `error_code: "rejected"` and `retry_in_ms: 0`, and the `compaction_begin` / `compaction_end` pair that follows, `completed` with that error pair and no `attempt`, holds nothing between them; replay rebuilds the hand-off note from it (see [A refused request hands off](/agent-loop#a-refused-request-hands-off)). Only a `compaction_end` that is not `completed` can end a run. Older Traces may still spell an MCP connect failure or an abandoned compaction as `failed`, and carry a per-server `error` field instead of the error pair.

## End reasons

No record carries a per-item end reason. Every streamed item has its complete record, one an interruption cut off included; whether it entered the model history is its Request's `request_end.status`; how the run ended is read from `abort` and the terminal `request_end` / `compaction_end`. Records written by older versions carry a `stop_reason` field on every model payload; it is no longer read.

A Request ends with a `StopReason`. `LLMOutcome.status` uses the same set (see [Core Interfaces](/interfaces)):

```ts
type StopReason = "completed" | "aborted" | "retryable" | "fatal";  // request_end, compaction_end, MCP connect results
type ToolStatus = "completed" | "aborted" | "fatal";                // tool_call_output
```

A status answers one question: should this be retried? The kind of failure rides on `error_code`, and its detail on `error_message`.

| `request_end.status` | Meaning | Engine reaction |
| --- | --- | --- |
| `completed` | finished normally; the turn is committed | continue |
| `aborted` | user interruption or cancellation | stop, emit an `abort` event, hand back to the user |
| `retryable` | a failure worth retrying: transport drops, idle timeouts, 408/429/5xx, malformed responses, a response that arrived whole but stopped at its output cap (`error_code: "output_truncated"`), and anything unclassifiable | reconnect within the run on the backoff ladder; an attempt stopped at its cap is not committed. When the retries run out, the last `request_end` (no `retry_in_ms`) is the terminal record |
| `fatal` | a failure no retry can fix: the provider refusing the request as sent (`rejected`: 400, 413, 415, 422) or declining the account or model (`denied`: any other definitive 4xx), rejected credentials, or a deterministic client-side rejection | stop the run and hand back to the user; no `abort` event follows, and the `request_end` is the terminal record. A `rejected` request on a context with a completed turn is recorded `retryable` instead and answered by a hand-off |

A tool result's `status` says what the result is:

| `tool_call_output.status` | Meaning |
| --- | --- |
| `completed` | the tool ran to its end; whatever it reported is in the output. A command that ran completes whatever its exit status: a non-zero exit or a signal is the command's result, written on the output's last line (`[exit code: N]`, `[terminated by signal X]`) |
| `fatal` | the call failed: an unknown tool, unparseable arguments, a tool error, an execution-environment error, or a timeout. The error is fed back to the model, never retried |
| `aborted` | the call did not run to its end: the user, the command policy or a pre_tool_use hook denied it (`approval_decision` names who), or the user interrupted it while it ran (the output holds what it had produced, then the interruption note) |

A `tool_call_output` written before the field reads as `completed`. Older Traces may still carry the retired `request_end` values `failed`, `timeout`, `malformed` and `auth`. Replay only ever compares against `completed`, and renderers still display the old spellings.

The turn cap is no Request: when a Task reaches `max_turns`, the engine writes an `abort` with `error_code: "max_turns"` and ends the Task.

Errors never cross an interface boundary as exceptions. They *are* messages (see [The Agent Loop](/agent-loop)).

## origin: the Subagent chain

`origin` serves Subagents. When a child Session's messages are forwarded to the parent, each hop prepends one child Session id, ordered outer to inner. Renderers read the chain to route each message into the right nested card:

```ts
// message from the main Session: no origin
{ timestamp: "…", type: "model_msg", payload: { type: "text", … } }

// message from a one-level Subagent: origin = [child Session id]
{ timestamp: "…", type: "model_msg", origin: ["session-2026-07-18-…-a1b2c3d4"], payload: { … } }
```

Messages tagged with `origin` are not written to the parent Trace. The child Session has its own Trace, and the parent keeps only the `subagent` pointer event.

## Hook projection

`hook_projection` is an optional envelope field (`{ output: string; source: string }`) on complete `model_msg` records whose payload is `tool_call_output`:

```ts
// complete tool_call_output with a ToolResultTransform projection
{
  timestamp: "…",
  type: "model_msg",
  payload: { type: "tool_call_output", role: "user", output: "…", tool_call_id: "…", status: "completed" },
  hook_projection: {
    output: "…",            // model-visible tool output produced by ToolResultTransform
    source: "…",            // hook source tagged with version or content digest
  },
}
```

When a `ToolResultTransform` session hook reshapes a settled tool result, `payload.output`, `payload.status` and any provider `fidelity` stay verbatim in the Trace, and the projected text is recorded alongside them on `hook_projection` under normal redaction and retention. When `hook_projection` is absent, the model reads `payload.output` directly. On recovery, Trace replay reuses recorded projections without invoking historical hooks.

## Provider-fidelity fields

Provider-specific wire data travels in a single optional field, `fidelity`. It is an arbitrary JSON object that the LLM client records so the original message can be reproduced on replay, for example:

- thinking signatures;
- `phase` segment labels;
- GPT-5 encrypted reasoning;
- the OpenAI-compatible upstream reasoning field name.

```ts
// Claude: a thinking block closed by its signature
{ type: "thinking", thinking: "…", fidelity: { signature: "EqQBCkYIBxgCKkB…" } }

// GPT-5: encrypted reasoning (empty thinking text, fidelity only)
{ type: "thinking", thinking: "", fidelity: { id: "rs_0d3…", encrypted_content: "gAAAA…" } }

// OpenAI-compatible: the upstream field the reasoning text came from
{ type: "thinking", thinking: "…", fidelity: { reasoning_field: "reasoning_content" } }
```

The payload is opaque to PenguinHarness: it passes through and persists verbatim end to end. Some models require it byte for byte when history is replayed, so any rewriting or loss breaks compatibility. This is one of the preconditions for lossless Session recovery from the Trace.

## Surfaces and their message subsets

| Surface | Subset used |
| --- | --- |
| SDK boundary (`session.run` output) | complete `model_msg` + streaming `partial_*` + all `event_msg` |
| Trace on disk | `session_meta` + complete `model_msg` + all `event_msg` (no partials, no `origin`-tagged messages) |
| Server SSE stream | same as the SDK boundary, verbatim single-line JSON — see [Server API](/server-api) |

The [Agent API](/agent-api) streams the same messages as [AMSP](/amsp) records, with control frames around them and without the Web App's server events.

How messages travel along these surfaces, and every ordering guarantee, is covered on [Message Flow & Ordering](/message-flow).

## Builders and guards

`@prismshadow/amsp` exports every record type, plus the following, and `@prismshadow/penguin-core` re-exports all of it:

- a builder per message kind in `records/builders.ts`: `userText`, `assistantText`, `toolCall`, `toolCallOutput`, `partialText`, `tokenUsage`, `sessionUpdate`, `withOrigin`, `emptyTokenCounts`, `addTokenCounts`, and more;
- runtime guards: `isCompleteModelMessage`, `isPartialPayload`, `isModelMessage`, `isEventMessage`, `isSessionMeta`, `isTaskRecord`;
- the readers of whether a Trace file's context is closed, in `records/context-state.ts`: `closingCompaction` (the completed `compaction_end` that closed it), `pendingModel` (the model a completed switch left for the next context) and `updatedModel` (the model one `session_update` names).

```ts
import { userText, isCompleteModelMessage } from "@prismshadow/amsp";

const prompt = userText("List the files in the current directory");
// { timestamp: "…", type: "model_msg", payload: { type: "text", role: "user", text: "…" } }
```
