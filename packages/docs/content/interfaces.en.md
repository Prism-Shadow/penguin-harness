---
title: Core Interfaces
description: The Human, LLM and Environment contracts behind the engine, with their full signatures, inner types and extension seams.
---

The `context_engine` depends on three interfaces: Human, LLM and Environment. All protocol conversion happens inside the implementations, so the engine sees only [AMSP records](/amsp-records).

This page follows a turn's control flow: [the Human boundary](#the-human-boundary), the [LLM contract](#llminterface), the [approval callback](#approvefn) and the [Environment contract](#environmentinterface). It ends with the [subagent](#subagent-interfaces) and [vision](#visiondescriberservice) services and the [extension seams](#extension-seams).

All types are exported by `@prismshadow/penguin-core`. The source lives in `packages/core/src/interfaces/`:

- `llm.ts`: what the model side needs.
- `environment.ts`: what the Environment side needs.
- `shared.ts`: the vocabulary both sides genuinely need.
- `index.ts`: the barrel behind the `@prismshadow/penguin-core/interfaces` subpath.

## The three boundaries

```text
            Human (a boundary, not a class)
            session.run(newMessages, { approve, signal })
                          │ ▲
                          ▼ │ streamed AmspRecord
                    context_engine
                     │            │
        LLMInterface │            │ EnvironmentInterface
                     ▼            ▼
        GenerativeModel        Environment
         └─ MMSP gateway        └─ BuiltinTool registry (exec_command …)
```

| Interface | Contract | Built-in implementation |
| --- | --- | --- |
| Human | `session.run`'s inputs and streamed output | CLI, Server (SSE) |
| LLM | `LLMInterface.streamGenerate` | `GenerativeModel` (over MMSP) |
| Environment | `EnvironmentInterface.executeTool` et al. | `Environment` + the builtin tool registry |

Every interface follows two rules:

- **Never throw into the engine.** Errors become messages (a tool result's `status`) or return values (`LLMOutcome.status`, recorded as `request_end.status`).
- **Follow the streaming discipline.** A stream goes `start → delta → stop`, and the complete message follows immediately — for an item an interruption cut off too, holding what arrived.

### Message plane and control plane

The **content** that crosses all three boundaries is AMSP records and nothing else:

- `session.run`'s input and its streamed output
- `streamGenerate`'s input array and its yielded stream
- `executeTool`'s approved tool call and its output stream
- a subagent round's input and its forwarded messages
- every Trace write

What travels alongside it is the **control plane**. It is deliberately not message-shaped, because none of it is conversation content:

| Control-plane item | Where | Why it is not a message |
| --- | --- | --- |
| `signal: AbortSignal` | `RunOptions`, `GenerativeModelParameters`, `ToolExecutionRequest` | An interruption that had to wait its turn in a message queue would not be an interruption. |
| `thinkingLevel` | `GenerativeModelParameters` | A per-request parameter, like a timeout: it says how to run the request, not what to say. The engine holds the live value as its own state (`ContextEngine.setThinkingLevel`, fed by the `Session.thinkingLevel` setter, the soft-limited knob). When a request omits it, the LLM object's construction default applies, which is the context's opening level. `RunOptions` carries no level. |
| `approve` and its `ApprovalDecision` | `RunOptions`, `ToolExecutionRequest` | The callback takes a `tool_call` record. The answer is a three-value enum, which the engine turns into an `approval_decision` message as soon as it has it. |
| `LLMOutcome` | `streamGenerate`'s generator return value | The request's terminal state, which the engine's retry and reconnect policy branches on. A generator's return value is guaranteed by the type system; "the last message yielded must be a `request_end`" could only ever be a runtime convention. The engine writes that `request_end` from it. |
| `markInterruptedToolCall` | a mark on a yielded `tool_call` record | A tool call the implementation closed because its request ended early, held in the process only. The record is written like any other; the mark tells the engine not to dispatch it. Readers of the stream or the Trace read the same fact from the Request's `request_end.status`. |

Everything else that is not a record belongs to the Environment's management plane, described under [EnvironmentInterface](#environmentinterface).

## The Human boundary

Human is deliberately not an interface class. The SDK caller *is* the Human:

```ts
const session = await agent.createSession({ workspaceDir, provider, modelId });

session.run(
  newMessages: AmspRecord[],                     // input: the Prompt
  opts?: RunOptions,
): AsyncGenerator<AmspRecord, RunCutoff | null>; // output: streamed AmspRecord; returns null when the run completed

interface RunOptions {
  signal?: AbortSignal;    // interrupt (e.g. Ctrl-C)
  approve?: ApproveFn;     // per-tool approval; denies everything when omitted
  preToolUse?: PreToolUseFn; // pre-tool-use hook consult; the Session wires it from installed hook packages
  userPrompt?: UserPromptFn; // user-prompt hook consult; the Session wires it from installed hook packages
}

interface RunCutoff {       // how a run was cut off early
  kind: "abort" | "llm_failure" | "compaction_failure" | "max_turns";
                            // compaction_failure: mid-Task, no next context could be opened
                            // (the old context is kept, the pending input is carry-over),
                            // a refused request's hand-off included
  errorCode?: ErrorCode;    // mirrors the terminal record's error_code (none for max_turns)
  errorMessage?: string;    // mirrors the terminal record's error_message
}
```

The CLI wires terminal I/O onto this boundary. The Server wires HTTP requests and SSE channels onto it. Any programmatic caller that connects becomes a new Human implementation, with nothing to register.

The return value tells a consumer whether the run really finished. Failures emit no abort event, only their terminal `request_end` or `compaction_end` record, so code that must not treat a cut-off run as finished reads `RunCutoff` instead of inspecting the stream. A compaction that completes without a full summary is no cutoff: its `compaction_end` is `completed`, carrying the error pair, and the run carries on in the new context. Nor is a refused request answered by a hand-off: its `request_end` is `retryable` and the turn is sent again in the next context (see [A refused request hands off](/agent-loop#a-refused-request-hands-off)).

## LLMInterface

The complete model-side contract is a single method, plus one optional property:

```ts
interface LLMInterface {
  streamGenerate(parameters: GenerativeModelParameters): AsyncGenerator<AmspRecord, LLMOutcome>;
  readonly defaultThinkingLevel?: ThinkingLevelName; // the level a request with no pin goes out at;
                                                     // the engine sends and records it per request
}

interface GenerativeModelParameters {
  newMessages: AmspRecord[];     // only this turn's new messages (the impl owns history; mixed roles rejected)
  signal?: AbortSignal;
  thinkingLevel?: ThinkingLevelName;   // per-request override; omitted = the construction default
}
```

The generator yields `partial_*` fragments and complete messages, and emits Token usage as `token_usage` events. It reports the terminal state through its **return value**, not a yielded message.

### LLMOutcome semantics

```ts
interface LLMOutcome {
  status: StopReason;      // completed | aborted | retryable | fatal
  errorCode?: ErrorCode;   // classified cause on a non-completed failure; carried onto request_end as error_code
  errorMessage?: string;   // failure detail: on fatal, and on retryable when a concrete error was caught or the response was cut off;
                           // carried onto request_end as error_message, so the errors panel shows
                           // the real reason behind a retried request
}
```

| status | Meaning | Engine reaction |
| --- | --- | --- |
| `completed` | Finished normally (`token_usage` already emitted) | Proceed |
| `retryable` | A failure worth retrying: transport drops, idle timeouts, 408/429/5xx, malformed responses, and anything unclassifiable. A response that arrived whole but stopped at its output cap is one too, coded `output_truncated`: the implementation removes the turn from its stateful history, and still emits its `token_usage` (it was billed) | Reconnect within the run on the backoff ladder |
| `fatal` | A failure no retry can fix: a definitive provider 4xx — `rejected` when it refuses the request as sent (400, 413, 415, 422), `denied` for any other (402, 403, 404, …; 408 and 429 are retried) — rejected credentials (`auth`, 401 included), or a deterministic client-side rejection before any network I/O (for example, fast mode on a model without a fast tier) | Stop the run and surface `errorMessage` |
| `aborted` | User interrupt | Stop and hand back to the user |

The status answers one question: should this request be retried? `errorCode` says what kind of failure it was. Unclassifiable errors are `retryable` on purpose: the fatal detector is an allowlist, so a gateway that words a transient fault its own way keeps its retries.

The fix for a `fatal` outcome is a configuration or credential change, then a new request. Only the model reference is fixed at Session creation. Credentials come from the current Project config, so after a key update the Session can continue.

Implementation constraints:

- Never throw.
- Do no internal retries. Reconnecting is the engine's job; see [The Agent Loop](/agent-loop).
- Close every item. One still streaming when the request is interrupted, fails or is cut off gets its `stop` and a complete message holding what arrived. A tool call closed this way carries the raw argument text and goes through `markInterruptedToolCall` (exported by core), so the engine never dispatches it.

### GenerativeModelConfig

The built-in implementation's init config, field by field:

```ts
interface GenerativeModelConfig {
  modelId: string;
  apiKey?: string;
  baseUrl?: string;
  clientType?: string;             // MMSP client type (openai-chat / openai-responses / …); when omitted, routed by the vendor family modelId begins with (gpt-, claude-, …)
  tools: ToolDefinition[];
  systemPrompt?: string;           // fully assembled system prompt, placeholders substituted
  contextWindow?: number;
  maxTokens?: number;
  fastMode?: boolean;              // per-model fast mode (MMSP fast_mode; premium faster tier), off by default
  thinkingLevel?: ThinkingLevelName;   // construction default (a per-request parameter can override); "none" | "low" | "medium" | "high" | "xhigh" | "max"
  requestTimeoutMs?: number;       // Request idle budget: the longest wait for the next upstream event, default 600000; <=0 disables
  sessionId?: string;              // the Session's id, sent only to endpoints whose attribution header names the conversation
  toolCallIds?: ToolCallIdAllocator;   // Session-level tool_call_id registry (pass the same instance across compaction)
  scratchpadDir?: string;          // the Session scratchpad a penguin-file: image reference is read from at request assembly
}
```

### The built-in implementation: GenerativeModel

`GenerativeModel` (`packages/core/src/llm/generative-model.ts`) builds the contract on the `AutoLLMClient` of the MMSP model gateway ([`@prismshadow/mmsp`](https://www.npmjs.com/package/@prismshadow/mmsp)).

**History.** The gateway keeps conversation history **statefully** and receives only the new messages each turn. Resuming a Session replays the committed history through a one-time `setHistory`.

**Event translation.** An internal `EventTranslator` turns gateway stream events into `partial_*` fragments plus complete messages, and keeps each item's opaque `fidelity` payload verbatim. The gateway streams one item at a time, as `.delta` fragments closed by the item's `.done`, and ends every response with one `stop` event, so the translation is one to one and nothing is reassembled:

- A `.delta` becomes a `partial_*` delta, behind a `start` on the item's first fragment.
- A `.done` becomes the partial `stop` and the complete message (thinking, text or tool call), read off the `.done` item alone.
- The `stop` event carries the request's Token usage and finish reason. A response that finishes on `length` (cut off at the output cap) ends `retryable` with `errorCode` `output_truncated`, and one that finishes on `unknown` ends `retryable` coded `malformed`; either is taken back out of the stateful history and still metered. A stream that ends without a `stop` event is `retryable`.
- An item still streaming when the request ends early is closed with what had arrived; a tool call closed this way is marked with `markInterruptedToolCall`.

**Thought summaries.** Every request asks the gateway for thought summaries (`thinking_summary`). No provider rejects the flag: the gateway drops it for families without such a feature, and the Claude family reads it as summarized thinking. Besides letting the reader watch the model reason, it keeps events arriving during a reasoning phase.

**Idle timeout.** Those events are what `requestTimeoutMs` measures. The timer runs only while awaiting the next upstream event and resets on each one. It never counts consumer-side time such as yielding, approvals or Trace writes. It bounds silence, not the length of a response.

**Tool call ids.** `ToolCallIdAllocator` handles providers that use the function name as the call id: it appends `#n` inbound and strips it outbound. Its scope is the whole Session.

**Provider differences.** Tool-call formats, reasoning content and streaming events are absorbed entirely inside the gateway. See [Models & Providers](/models).

## ApproveFn

`RunOptions` and `ToolExecutionRequest` both carry this callback type:

```ts
type ApprovalDecision = "allow" | "deny" | "forbidden"; // "forbidden" = the command policy's veto
type ApproveFn = (
  toolCall: AmspRecord<ToolCallPayload>,
  context?: ApprovalContext, // what the call is, and why it needs a person when the command policy says so
) => Promise<ApprovalDecision>;
interface ApprovalContext {
  permission?: "r" | "rw";                    // the tool's level in the Session that makes the call
  target?: { server: string; tool: string }; // set for an MCP call
  reason?: ApprovalReason;
}
type ApprovalReason = { kind: "policy"; rule: string }; // a command-policy `ask` rule matched
```

| Rule | Behavior |
| --- | --- |
| Call frequency | Called exactly once per complete `tool_call` |
| Callback throws | Counts as `deny` |
| No callback injected | The engine denies everything (the conservative default) |
| Subagents | A subagent inherits its parent's approval callback, invoked with an `origin` tag, so the approval policy spans the whole delegation tree |

`"forbidden"` is never a host's answer. `Session.run` wraps the injected callback with the [Project command policy](/configuration#command-policy), so while that policy is switched on, a command a `deny` rule matches gets `"forbidden"` before the host is asked at all. A command an `ask` rule matches reaches the callback with a `reason`, `{ kind: "policy", rule }`: the host must not answer it by approval mode alone, and puts it to a person (the server does so under every mode but `deny-all`). The engine itself always calls with the call alone and never reads the context.

The Session adds `permission` to every call, and `target` to an MCP call. A call through `mcp_call` arrives under that name, with the permission and target of the tool it names. Decide by `context.permission`, not by looking the tool's name up in the parent: a subagent has its own toolset, and the parent may have another tool of the same name.

The second argument is optional, so a callback written for the one-argument signature still compiles; it then decides an `ask` hit like any other call. A child Session forwards nothing extra: the callback it inherits is the parent's policy wrapper, and the child's reason, permission and target travel with the call through it.

Either denial produces one fixed `aborted` output line: "Tool call denied by user." for `"deny"`, and "Tool call denied by policy." for `"forbidden"`. The decision value itself rides the `approval_decision` event, so the Trace names the decider without an extra field. An existing callback that returns only `"allow"` or `"deny"` needs no change.

## EnvironmentInterface

The core of the tool-execution contract:

```ts
interface EnvironmentInterface {
  listTools(): Promise<ToolDefinition[]>;
  executeTool(request: ToolExecutionRequest): AsyncGenerator<AmspRecord>;
  toolPermission(name: string): "r" | "rw" | undefined;   // for frontend approval-mode decisions
  callFacts?(call): { permission; target? };              // what the approval callback is told about one call
  dispose?(): void | Promise<void>;                        // release runtime resources; resolves once subagent children have finished writing; idempotent
}
```

The interface carries two planes, and only the first belongs to the agent loop:

- **The message plane** is `executeTool`, the only method `context_engine` calls here. A `tool_call` record goes in; a stream of records comes out.
- **The management plane** is `listTools`, `toolPermission`, `callFacts`, `dispose` and the optional members below. None of them pass through the engine. They serve Session assembly and a host's own UI, such as the Web App's process and subagents panels or an approval mode's permission lookup. They are ordinary method calls that return ordinary data, which is why they are not message-shaped: making them messages would not make the engine's boundary any purer.

| Optional management member | Purpose |
| --- | --- |
| `listBackgroundCommands()`, `killBackgroundCommand(processId)` | List the background command processes; kill one by id (the whole process group) |
| `probeBackgroundCommandServices()` | Refresh the listen-port probe behind a command's detected service URL |
| `detachToolCall(toolCallId)` | Ask one running call to continue as a background task (the Web App's per-card button); answers `detached`, `not_running` or `not_detachable` |
| `listBackgroundSubagents()`, `hasRunningBackgroundSubagents()` | List the live child sessions; report whether a background child is mid-round |
| `sendToBackgroundSubagent(childSessionId, messages, opts?)` | Steer a running child, start a follow-up round on an idle one, or revive a released one (`opts.resume`); answers `steered`, `started`, `resumed`, `busy` or `gone` |
| `abortBackgroundSubagentRun(childSessionId)` | Stop a child's current run; the session survives |
| `setBackgroundSubagentThinkingLevel(childSessionId, level)` | Pin a live child's thinking level |
| `setSubagentApprovalFallback(approve)` | Attach the host's session-lifetime fallback approval sink for child sessions |
| `setSubagentStateListener`, `setBackgroundStateListener`, `setBackgroundTaskListener`, `setBackgroundMessageListener` | Attach the single listener for subagent run-state changes, background-task state changes, completion reports and live background-subagent messages |

`executeTool` yields `partial_tool_call_output` fragments and ends with exactly one complete `tool_call_output`. Nested messages tagged with `origin`, such as those `run_subagent` forwards, pass through unchanged.

The built-in Environment can keep truncated text in the Session scratchpad without exposing storage lifecycle hooks through this public interface. The recovery path it shows the model is a plain absolute path. On Windows the path uses forward slashes, which Node's fs APIs and the package's (Git) Bash tool shell both accept, so the same spelling works as a `read_file` argument and inside shell commands.

Rendering is not this interface's concern. Streaming rendering belongs to the CLI and Web front ends.

### ToolExecutionRequest and EnvironmentConfig

```ts
interface ToolExecutionRequest {
  toolCall: AmspRecord<ToolCallPayload>;    // an approved call
  signal?: AbortSignal;
  approve?: ApproveFn;                      // forwarded to tools that spawn child Sessions (approval inheritance)
}

interface EnvironmentConfig {
  workspaceDir: string;
  toolConfig: ToolConfig;                   // { customTools: ToolDefinitionConfig[]; mcpServers: MCPServerConfig[] }
  sessionScratchpadDir?: string;            // this Session's scratchpad (scratchpad/<sessionId>); enables truncated-output recovery,
                                            // and is writable beside the Workspace under a workspace-write sandbox
  services?: EnvironmentServices;           // runtime services injected into individual tools
  vault?: Record<string, string>;           // Vault env vars, injected into exec_command / input_command subprocesses
  proxyEnv?: () => ProxyEnvPolicy | null;   // command-subprocess proxy policy; re-read per spawn, absent or null = pass through
  controlEnv?: () => Record<string, string>; // host control variables (API address, token, Session coordinates); re-read per
                                            // spawn; override vault entries, never the hardened ones
  pathPrepend?: () => string[];             // directories put at the front of PATH for command subprocesses; re-read per spawn
  confineSpawn?: () => SpawnConfiner | null; // sandbox confinement for everything spawned for the Session: command
                                            // subprocesses, stdio MCP Servers and the file tools' helper; re-read per
                                            // spawn, absent or null = everything spawns unconfined
  mcpCatalogs?: McpCatalogStore;            // the host's memory of what on-demand MCP Servers offer, read and written by
                                            // server name and identity; absent = each Session asks the Servers itself
}

// "strip" removes HTTP(S)_PROXY/ALL_PROXY (NO_PROXY kept); "inject" forces the explicit
// proxy over the inherited env: HTTP(S)_PROXY (+ lowercase twins) = url, NO_PROXY = noProxy
// (supplied pre-merged by the caller), inherited ALL_PROXY removed. Vault entries still win.
type ProxyEnvPolicy = { mode: "strip" } | { mode: "inject"; url: string; noProxy: string };

// Rewrites the exact argv a command is about to spawn so it runs confined. Fail-closed: a
// confiner that cannot enforce its policy throws, and the command fails to spawn. What
// workspace-write may write is `workspaceDir` and `scratchpadDir` (the Session's scratchpad,
// absent without one), never `cwd`. Handed to createAgent, the same confiner also confines
// hook scripts: argv `[node, <script>]`, `cwd` the package directory.
type SpawnConfiner = (
  argv: readonly string[],
  opts: { cwd: string; workspaceDir: string; scratchpadDir?: string },
) => ConfinedSpawn;

interface ConfinedSpawn {
  argv: readonly string[];                  // spawned instead of the original argv
  env?: Readonly<Record<string, string>>;   // entries the sandbox runner itself needs, laid over the command's env
  runnerLines?: readonly string[];          // lines the runner prints before the command; dropped from the head of its stderr
}

// The policy itself (@prismshadow/penguin-core/plugin). "danger-full-access" with no network cut
// and no masked path is the sandbox off.
type SandboxSettings = {
  mode: "read-only" | "workspace-write" | "danger-full-access";
  network?: "none" | "local";               // absent = unrestricted; also bounds read_file's URL source
  maskPaths?: string[];                     // hidden from commands, hook scripts and the file tools, reads included
  writableTemp?: boolean;                   // absent = the temporary directory is writable
};

interface EnvironmentServices {
  subagentRunner?: SubagentRunner;          // needed by run_subagent
  visionDescriber?: VisionDescriberService; // injected for text-only models only: read_file describes images through it
  commandSessions?: CommandSessionManager;  // long-running command session registry (built by Environment)
  subagentSessions?: SubagentSessionManager;// background subagent session registry (likewise)
  backgroundDone?: (event: BackgroundTaskDoneEvent) => void; // completion-report sink for run_in_background launches (likewise)
  backgroundForward?: (msg: AmspRecord) => void;            // live message tap of a background subagent (likewise)
}

interface MCPServerConfig {
  name: string;                             // tool-name prefix: discovered tools appear as mcp__<name>__<tool>
  config: Record<string, unknown>;          // stays an open object at this seam; typed at assembly time by
                                            // environment/mcp into a transport description (stdio / http / sse),
                                            // see /tools § MCP Servers
}
```

`Agent.createSession()` and `resumeSession()` pass the Session scratchpad directory automatically. A standalone embedder that owns a stable per-Session directory opts in by supplying it. No archive-specific type is exposed:

```ts
const environment = new Environment({
  workspaceDir,
  toolConfig,
  sessionScratchpadDir, // e.g. <dataRoot>/projects/<project>/agents/<agent>/scratchpad/<sessionId>
});
```

### The inner tool contract: BuiltinTool

Inside the Environment, each tool follows a deliberately narrower contract ("loose tool, strict framework"):

```ts
interface BuiltinTool {
  name: string;
  definition: ToolDefinitionConfig;
  detachable?: boolean;              // has a background form a running call can be moved to
  execute(
    args: Record<string, unknown>,
    ctx: ToolExecutionContext,       // { workspaceDir, toolCallId, signal?, detachSignal?, approve?, fs? };
                                     // fs = the file-system port a file tool works through (the sandboxed helper
                                     // when the Session is confined, this process otherwise; fs.sandboxed says which)
  ): AsyncGenerator<AmspRecord, ToolResult | void>;
}

interface ToolDefinitionConfig {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;   // JSON Schema
  permission?: "r" | "rw";
  forModel?: "vision" | "text-only";      // assembled per session-model class (unset by the built-in entries)
  timeoutMs?: number;                     // default 120000; <=0 disables
  maxOutputLength?: number;               // default 16000, head-kept truncation; <=0 disables
  call_description?: boolean;             // false filters the `description` call argument out of the schema; missing = kept
}
```

A tool emits only content deltas. The Environment handles framing, timeouts, truncation, the result's `status` priority and turning errors into messages centrally, so a tool author can hardly break the protocol.

Adding a tool is registration: add one `name → factory` entry to `BUILTIN_TOOL_FACTORIES` (`packages/core/src/environment/tools/registry.ts`). For each tool's parameters and behavior, see [Tools & Approval](/tools).

## Subagent interfaces

Subagent creation is injected at the `createAgent` composition layer, so the Environment never depends on the layers above it:

```ts
interface SubagentRunner {
  // Precheck errors (depth limit, unknown agent) are thrown — Environment collapses them to a fatal result
  spawn(input: {
    agentId?: string;     // defaults to the current Agent (self-spawn)
    modelId?: string;     // paired with provider; both omitted = inherit the parent Session's model
    provider?: string;    // required whenever modelId is given (a model reference is the pair)
    thinkingLevel?: ThinkingLevelName; // omitted = inherit the parent Session's effective level
  }): Promise<SubagentHandle>;
  resume?(input: { agentId?: string; sessionId: string }): Promise<SubagentHandle>; // revive a released child Session
}

interface SubagentHandle {
  sessionId: string;      // the child Session id: the origin hop; subagent_id derives from its tail
  takeMeta?(): AmspRecord | null; // one-shot take of the child's session_meta (a background launch forwards it upfront)
  run(input: {
    messages: AmspRecord[];   // the round's input, the shape Session.run takes a Prompt in
    signal?: AbortSignal;
    approve?: ApproveFn;  // the parent's approval callback — forwarding is inheritance
  }): AsyncGenerator<AmspRecord, RunCutoff | null>; // returns null when the round completed
  steer?(messages: AmspRecord[]): boolean; // queue a steering message for a running round; false when none is running
  setThinkingLevel?(level: ThinkingLevelName): void; // pin the child's thinking level from its next request
  dispose(): void | Promise<void>; // release the child Session's runtime resources; idempotent
}
```

Spawning and running are separate, so the same child Session can accept a follow-up Prompt after a round ends. This is how `input_subagent` drives a long-running subagent. A released child Session can be revived with `resume`, which restores its own history, model and Workspace. Child Sessions run in the same Workspace, each with its own Trace. Nesting depth is currently capped at 1.

A round reports a cut-off through its return value, so the parent reports that round as failed instead of handing the model half an answer.

A round's input is a record list: the same shape `steer` takes, and the same shape a host passes to `EnvironmentInterface.sendToBackgroundSubagent`. Both ways into a child session speak one vocabulary. The caller owns each message's `sender`. The model's own dispatch (`run_subagent`, `input_subagent`) stamps `parent_agent`, while a human's message from a host panel carries none, so the child's Trace records who actually spoke.

## VisionDescriberService

The image proxy-reading service for text-only models. `read_file` needs it when the Session model cannot view images, and its presence is how the tool knows:

```ts
interface VisionDescriberService {
  modelId: string | null;          // null when the Project has no vision_model — the tool ends with a failed explanation
  createLLM?: () => LLMInterface;  // one-shot LLM for the vision model (no tools, no system prompt)
}
```

## Extension seams

| To … | Do … |
| --- | --- |
| Swap or customize model access | Implement `LLMInterface` (or just set `client_type` for OpenAI-compatible endpoints) |
| Swap the execution sandbox | Implement `EnvironmentInterface` |
| Confine what an agent runs and writes | Supply `confineSpawn` with a `SpawnConfiner`: it wraps commands, hook scripts, stdio MCP Servers and the file tools' helper alike |
| Add a tool | Implement `BuiltinTool`, register a factory, and list the tool under `tools.builtin` in `system_config.yaml` (entries without a registered factory are skipped); or connect an MCP server under `tools.mcpServers` |
| Customize approval policy | Inject an `ApproveFn` (the CLI and Web approval modes are wrappers over it) |
| Change an agent's behavior | Edit its Agent State (`system_config.yaml`, `AGENTS.md`, Skills); see the [Configuration Reference](/configuration) |
