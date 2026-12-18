/**
 * BuiltinTool abstraction — lets Environment avoid special-casing any specific tool name.
 *
 * Each builtin tool carries its own: `name`, the `definition` handed to the LLM, and a streaming
 * `execute`. Environment dispatches purely by looking up `name`; an unknown tool collapses to an
 * explanatory `tool_call_output`, never throwing. Adding a new tool later (e.g. file read/write,
 * retrieval) only requires implementing this interface and registering it with the registry, with
 * no changes needed to Environment.
 */
import type { AmspRecord, ToolStatus } from "@prismshadow/amsp/records";
import type { ApproveFn, JsonValue, ToolDefinitionConfig } from "../../interfaces/index.js";
import type { ToolFs } from "./fs-port.js";

/**
 * Tool execution context: runtime information needed to execute one tool call.
 * Docs: /docs/tools § "Execution contract".
 */
export interface ToolExecutionContext {
  /** Workspace absolute path; relative-path arguments should be resolved against it. */
  workspaceDir: string;
  /** The tool_call_id passed through unchanged, used to build streaming deltas and nested origin tags. */
  toolCallId: string;
  /** Abort signal; the tool should close out and return as soon as possible once it fires. */
  signal?: AbortSignal;
  /**
   * Per-call detach request: the host asked for THIS call to continue as a background task so
   * the conversation can move on. Deliberately a channel of its own rather than a second
   * meaning for `signal`: Environment classifies any `signal.aborted` as `aborted` and appends
   * the interruption note, and a detached call is not interrupted — it hands back a registry
   * handle and its work keeps running. A tool that ignores this field behaves exactly as it
   * did before; only tools with a background form (exec_command and run_subagent, and the
   * waits on their work, input_command and input_subagent) observe it.
   */
  detachSignal?: AbortSignal;
  /** The parent Agent's approval callback; run_subagent passes it through to the child Session so it inherits the parent's approval mode (unused by most tools). */
  approve?: ApproveFn;
  approveCodemodeTool?: ApproveFn;
  codemodeEntrypoint?: "cli";
  /**
   * The file system the file tools work through (see fs-port.ts): the Session's sandboxed
   * helper for a confined Session, this process for an unconfined one, decided on first
   * use. Absent = this process.
   */
  fs?: ToolFs;
  /** Projection mode: `"direct"` (default) or `"codemode"` (single-execution structured projection, PRFC-0044 §4.5). */
  projection?: "direct" | "codemode";
  /** Active CodeMode execution metadata when invoked from inside a CodeMode script. */
  codemodeContext?: { readonly executionId: string; readonly depth: number };
  /**
   * Reports the OS pid of a foreground subprocess spawned by this tool call (e.g. `exec_command`
   * during its yield window) so `Environment.listToolCalls()` can expose it for live resource
   * monitoring.
   */
  onSpawnPid?: (pid: number | null) => void;
  /**
   * Reports the child Session id associated with this tool call (e.g. `run_subagent` /
   * `input_subagent`) so `Environment.listToolCalls()` can link the call to its subagent session.
   */
  onSubagentSession?: (sessionId: string) => void;
}

/**
 * Tool execution result (the generator's return value); treated as `completed` if omitted.
 * Docs: /docs/tools § "Execution contract".
 */
export interface ToolResult {
  /** What the result is (the `tool_call_output.status` Environment writes); `completed` if omitted. */
  status?: ToolStatus;
  /**
   * Terminal marker (e.g. `[exit code: 1]`): appended by Environment during its unified
   * close-out, **outside** the maxOutputLength truncation, and streamed to the frontend as an
   * extra chunk — so the failure marker isn't lost when long output gets truncated (it would be
   * cut off if produced as a content delta instead).
   */
  note?: string;
  /**
   * Images carried by the tool output (e.g. an image read by read_file): each entry is a
   * `data:<mime>;base64,...` data URL. Attached by Environment during close-out: a single
   * streaming delta carries it all at once before stop, plus the final complete
   * `tool_call_output` (only carried on normal completion; images are not chunked and don't
   * count toward text truncation).
   */
  images?: string[];
  /** Structured JSON payload returned in CodeMode projection (PRFC-0044 §4.5). */
  structured?: JsonValue;
  /** Structured error code and message returned when a tool fails in CodeMode projection. */
  error?: { code: string; message: string };
}

/**
 * Builtin tool interface. `execute` receives the already-parsed tool argument object and the
 * execution context, streaming out AmspRecord as an async generator. Contract (a relaxed
 * version — framing and close-out are handled uniformly by Environment):
 *
 * - **Own output**: yielding the **delta** of `partial_tool_call_output` is enough; `start`/`stop`
 *   are optional (Environment ignores the tool's start/stop and frames it itself), and there's
 *   **no need** to produce a complete `tool_call_output` either (the complete message,
 *   maxOutputLength forward truncation, and close-out are all derived by Environment from the
 *   deltas). If a tool does produce a complete `tool_call_output` anyway, Environment uses it as
 *   the basis for content and status (tolerated for compatibility, not recommended).
 * - **Nested forwarding**: yielding any message **tagged with origin** is passed through by
 *   Environment unchanged (e.g. run_subagent forwarding all of a child session's messages).
 * - **Status**: reported via the generator's return value (defaults to completed); a throw
 *   is collapsed by Environment into an interruption or `fatal` based on interruption/error,
 *   never propagating up as an exception.
 * Docs: /docs/interfaces § "The inner tool contract: BuiltinTool"; /docs/tools § "Execution contract".
 */
export interface BuiltinTool {
  /** Tool name (corresponds to the tool_call.name returned by the LLM). */
  name: string;
  /** Tool definition handed to the LLM (including description / parameters / permission / maxOutputLength). */
  definition: ToolDefinitionConfig;
  /**
   * Whether this tool can hand a running call back as a background task when
   * `ctx.detachSignal` fires (it registers the work and returns a handle instead of ending
   * it). Missing = no background form: the detach channel is never armed for the call, and
   * `Environment.detachToolCall` answers `not_detachable`.
   */
  detachable?: boolean;
  /** Executes one tool call: args is the already-parsed argument object, ctx is the runtime context. */
  execute(
    args: Record<string, unknown>,
    ctx: ToolExecutionContext,
  ): AsyncGenerator<AmspRecord, ToolResult | void>;
}
