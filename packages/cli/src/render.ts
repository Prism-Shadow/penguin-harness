/**
 * CLI streaming renderer.
 *
 * Rendering rule: **only the streaming `partial_*` variants of model_msg are rendered**;
 * complete (non-streaming) model_msg is never rendered. A complete message's content has
 * already been delivered by its corresponding `partial_*` stream, so re-rendering it would
 * be redundant. `partial_*` is written out token by token as it arrives.
 * event_msg is not message rendering and is handled separately: `token_usage` accumulates
 * and is summarized in the `[stats]` line at task end, `approval_decision` prints one line
 * with the approval result, `abort` prints one line noting the interruption, and each of
 * `compaction_begin`/`compaction_end` prints one line of compaction progress;
 * `session_meta` is never rendered.
 *
 * **Screen lock (concurrent tools)**: tools run concurrently and asynchronously, so
 * messages may arrive interleaved. The renderer queues internally to guarantee:
 * - a streaming segment (the LLM's text/thinking/tool_call stream, or a given tool's
 *   output stream start->delta->stop) holds the screen until stop, while other messages
 *   queue up;
 * - all output is locked while waiting for user input (the approval prompt,
 *   `beginUserPrompt`/`endUserPrompt`);
 * - when the head of the queue is held, the holder's own subsequent messages are let
 *   through first (preserving in-segment order), avoiding deadlock.
 *
 * **Call/output pairing**: both sides carry the same `[tool-653] <toolName>` prefix
 * (653 being the last 3 characters of tool_call_id) — the call line reads
 * `[tool-653] exec_command <- $ cmd`, each output line `[tool-653] exec_command -> ...`;
 * nested (subagent) tools use `[agent-f2a-tool-653] …` (f2a being the last 3 characters
 * of the direct child Session id). The output-side tool name is resolved from the
 * preceding call via a tool_call_id → name map (the call always precedes its output; if
 * no call was seen, the bare `[tool-653]` tag remains). Approval lines carry no tag
 * (they immediately follow the matching call line, so context makes the pairing clear):
 * `[approved]`.
 *
 * **Nested sub-session messages** (those carrying an origin) are handled separately:
 * child tool calls (so the user can see what the subagent is calling before approval)
 * and child approval results are rendered, and child token_usage counts toward this
 * task's delta and the Session total; everything else (child text/thinking, etc.) is
 * not rendered — the child Agent's final text is already streamed through the parent
 * tool's output gutter.
 *
 * **Rich blocks**: a reply's ```a2ui blocks (a choice, a form, steps, a callout, a widget), which the
 * Web App draws as components, print as core's text fallback here, streamed and in history
 * alike (see a2ui-stream.ts); every other fence prints as written.
 *
 * No third-party color library is used; only minimal ANSI escapes — and they are emitted at
 * all only when the output stream supports color (see `supportsColor`): piped output, e.g. a
 * nested `penguin run` driven through `exec_command`, must stay plain (#102).
 */
import type { WriteStream } from "node:tty";
import type {
  AbortPayload,
  ApprovalDecision,
  ApprovalDecisionPayload,
  CompactionBeginPayload,
  CompactionEndPayload,
  HookPayload,
  McpConnectBeginPayload,
  McpConnectEndPayload,
  MessageOrigin,
  AmspRecord,
  PartialTextPayload,
  PartialThinkingPayload,
  PartialToolCallOutputPayload,
  PartialToolCallPayload,
  RequestEndPayload,
  SessionMetaPayload,
  TextPayload,
  TokenUsagePayload,
  OutsidePath,
  ToolCallPayload,
  ToolDefinition,
  ToolListReadyPayload,
} from "@prismshadow/penguin-core";
import {
  isEventMessage,
  isHarnessInput,
  isModelMessage,
  parseInPlaceModelSwitch,
  parseUserSteeringText,
  textLabel,
} from "@prismshadow/penguin-core";

import { toFallbackMarkdown } from "@prismshadow/a2ui";
import { A2uiStreamFilter } from "./a2ui-stream.js";
import { approvalRequestLines } from "./approval-request.js";
import { inertOutput, plainLetters, type TextOutput } from "./terminal-text.js";
import { renderPartialToolCall } from "./tool-render.js";
import { ToolOutputCollapser, collapseLines } from "./output-collapse.js";
import { ImagePlaceholders } from "./image-placeholders.js";
import type { Messages } from "@prismshadow/penguin-server/cli";
import { defaultMessages, humanizeTokens } from "@prismshadow/penguin-server/cli";

/** The ANSI codes the renderer uses; the plain palette maps every code to "" so all writes degrade to uncolored text with no further branching. */
export interface Palette {
  readonly dim: string;
  readonly green: string;
  readonly red: string;
  readonly cyan: string;
  readonly magenta: string;
  readonly reset: string;
}

const ANSI_PALETTE: Palette = {
  dim: "\x1b[2m",
  green: "\x1b[32m",
  red: "\x1b[31m",
  cyan: "\x1b[36m",
  magenta: "\x1b[35m",
  reset: "\x1b[0m",
};

const PLAIN_PALETTE: Palette = { dim: "", green: "", red: "", cyan: "", magenta: "", reset: "" };

/**
 * Whether ANSI color should be emitted on `stream`: requires a TTY with `NO_COLOR`
 * unset/empty and `TERM` other than `dumb`; a non-empty `FORCE_COLOR` overrides all of that —
 * `"0"` forces plain, anything else forces color (Node's own semantics, where `FORCE_COLOR`
 * defeats `NO_COLOR`). Keeps a piped nested CLI — `penguin run` driven through
 * `exec_command` — from leaking escapes into tool output (#102).
 */
export function supportsColor(
  stream: { isTTY?: boolean | undefined },
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const force = env.FORCE_COLOR;
  if (force !== undefined && force !== "") return force !== "0";
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== "") return false;
  if (env.TERM === "dumb") return false;
  return stream.isTTY === true;
}

/** The palette for one output stream, decided once per renderer rather than per write. */
function paletteFor(stream: NodeJS.WritableStream): Palette {
  return supportsColor(stream as { isTTY?: boolean }) ? ANSI_PALETTE : PLAIN_PALETTE;
}

/** stdout's palette, decided at startup: the default for the standalone helpers below (hosts write their own notices to stdout). */
const STDOUT_PALETTE = paletteFor(process.stdout);

export function dim(text: string, c: Palette = STDOUT_PALETTE): string {
  return `${c.dim}${text}${c.reset}`;
}

/** The two file tools whose outputs carry git-style diffs; their `+`/`-`/`@@` lines get colored. */
const DIFF_OUTPUT_TOOLS = new Set(["edit_file", "write_file"]);

/** Color for one diff-output line, picked from its first character (null = plain; a colorless palette yields "", equally falsy for callers). */
function diffLineColor(firstChar: string | undefined, c: Palette): string | null {
  if (firstChar === "+") return c.green;
  if (firstChar === "-") return c.red;
  if (firstChar === "@") return c.dim;
  return null;
}

/** Colors a tool call line cyan, distinguishing it from body text/thinking (review comment #5). */
function cyan(text: string, c: Palette): string {
  return `${c.cyan}${text}${c.reset}`;
}

/** Takes the last 3 characters of an id as the on-screen pairing number. */
function shortId(id: string): string {
  return id.slice(-3);
}

/**
 * On-screen pairing tag for a tool call/output: main-session tools ->
 * `tool-<last 3 chars of id>`; nested (subagent) tools ->
 * `agent-<last 3 chars of direct child Session>-tool-<last 3 chars of id>`.
 */
function callTag(toolCallId: string, origin?: readonly MessageOrigin[]): string {
  const tid = `tool-${shortId(toolCallId)}`;
  return origin && origin.length > 0 ? `agent-${shortId(origin[origin.length - 1]!)}-${tid}` : tid;
}

/** Keeps one decimal place but drops a trailing `.0`. */
function trimZero(v: number): string {
  const s = v.toFixed(1);
  return s.endsWith(".0") ? s.slice(0, -2) : s;
}

/** Adds an explicit sign to a delta string: non-negative gets a `+` prefix, negative already has its own `-` (context can go negative after compaction shrinks it). */
function signedDelta(formatted: string): string {
  return formatted.startsWith("-") ? formatted : `+${formatted}`;
}

/** Converts milliseconds into a human-readable duration: `820ms`, `2.3s`, `1m3s`. */
function humanizeDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  if (s < 60) return `${trimZero(s)}s`;
  // The minute form rounds the total before splitting it: rounding the remainder while
  // flooring the minutes lets 119.7s print as `1m60s` instead of `2m0s`.
  const whole = Math.round(s);
  return `${Math.floor(whole / 60)}m${whole % 60}s`;
}

export function formatAbort(p: AbortPayload, t: Messages, c: Palette = STDOUT_PALETTE): string {
  return dim(
    t.abortLabel({
      ...(p.error_code !== undefined ? { errorCode: p.error_code } : {}),
      ...(p.error_message !== undefined ? { errorMessage: p.error_message } : {}),
      ...(p.reason != null ? { reason: p.reason } : {}),
    }),
    c,
  );
}

/** Options shared by history and streaming rendering. */
export interface RenderOptions {
  /**
   * Collapse long tool outputs to head/tail lines plus a dim elision marker (see
   * output-collapse.ts). Display only — the Trace keeps the full text. Default off, so
   * `penguin run` (whose output feeds pipes and nested CLIs) stays complete; the chat
   * REPL turns it on unless `--verbose`.
   */
  collapseToolOutput?: boolean;
  /**
   * Print the input a run opens with (`> text`), as history shows it. The chat REPL follows
   * runs it did not start — another surface's, or one under way when it resumed — whose input
   * nobody typed on this screen; its own message is on the screen already (see expectInput).
   * Off for `penguin run`, whose input is its argument.
   */
  echoInput?: boolean;
  /** Vacate an editable line before an approval or task completion takes the screen. */
  hideInput?: () => (() => void) | undefined;
}

/**
 * Statically renders resumed history messages (`--resume`: full-message semantics, no
 * partial_*, including the abort markers). Uses the same color scheme as streaming rendering:
 * user input `> `, dim thinking, cyan tool calls, dim tool-output gutter; a tool result whose
 * `status` isn't completed gets a dim marker after its last line.
 */
export function renderHistory(
  messages: AmspRecord[],
  screen: NodeJS.WritableStream,
  t: Messages = defaultMessages(),
  opts: RenderOptions & { tail?: number; sessionId?: string } = {},
): void {
  const c = paletteFor(screen);
  const out = inertOutput(screen);
  const first = opts.tail === undefined ? 0 : Math.max(0, messages.length - opts.tail);
  let sessionId = opts.sessionId;
  // tool_call_id -> tool name (keyed with the origin chain: parent/child ids may collide),
  // so output lines can be labeled with the tool name of their preceding call.
  const toolNames = new Map<string, string>();
  const originKey = (msg: AmspRecord): string => msg.origin?.join("/") ?? "";
  const nameKey = (msg: AmspRecord, id: string): string => `${originKey(msg)}:${id}`;
  // A successful summary rotates the Trace. Its new file starts with metadata, bootstrap
  // events and the generated opening, before the first real input. Read boundaries even
  // before --tail's display cutoff, so a tail beginning inside a span inherits its state.
  const compactions = new Map<string, "active" | "rotating" | "opening">();
  // Per conversation (the parent's, each subagent's): an image its user text names by a line.
  const placeholders = new Map<string, ImagePlaceholders>();
  for (const [index, msg] of messages.entries()) {
    const origin = originKey(msg);
    if (msg.type === "session_meta") {
      if (origin === "") sessionId = (msg.payload as SessionMetaPayload).session_id;
      if (compactions.get(origin) === "rotating") compactions.set(origin, "opening");
      else compactions.delete(origin);
      continue;
    }
    if (isEventMessage(msg)) {
      const p = msg.payload;
      if (p.type === "compaction_begin") compactions.set(origin, "active");
      else if (p.type === "compaction_end") {
        if (p.mode === "summarize" && p.status === "completed") compactions.set(origin, "rotating");
        else compactions.delete(origin);
      } else if (p.type === "request_begin" && compactions.get(origin) === "rotating") {
        // A request in the old file reopens that context. An input alone can be left there
        // by a run stopped during bootstrap, before the pending rotation took place.
        compactions.delete(origin);
      } else if (p.type === "abort" && index >= first)
        out.write(`${formatAbort(p as AbortPayload, t, c)}\n`);
      continue;
    }
    if (!isModelMessage(msg) || compactions.get(origin) === "active") continue;
    let images = placeholders.get(origin);
    if (images === undefined) placeholders.set(origin, (images = new ImagePlaceholders()));
    const unnamedImage = images.next(msg);
    const opening = compactions.get(origin) === "opening";
    if (opening) compactions.delete(origin);
    if (index < first) continue;
    const p = msg.payload as {
      type?: string;
      role?: string;
      text?: string;
      thinking?: string;
      name?: string;
      arguments?: string;
      output?: string;
      images?: string[];
      tool_call_id?: string;
      status?: string;
    };
    switch (p.type) {
      case "text":
        if (p.role === "user") {
          const text = p.text ?? "";
          if (
            opening &&
            ((text.startsWith("[context_summary]") && text.endsWith("[/context_summary]")) ||
              (text.startsWith("<context_summary>") && text.endsWith("</context_summary>")))
          )
            break;
          // In-place model switch Trace handoff: render the same single line as streaming,
          // rather than echoing the raw [model_switch_from] prompt block.
          const handover = origin === "" ? parseInPlaceModelSwitch(text, sessionId) : null;
          if (handover !== null) {
            out.write(`${dim(t.switchModelHandedOver(handover.tracePath), c)}\n`);
            break;
          }
          // Mid-run steering ([user_steering]-wrapped user text delivered between turns):
          // rendered as distinct user-speech lines instead of a raw marker block or a prompt.
          const steering = parseUserSteeringText(text);
          if (steering !== null) {
            writeSteeringLines(out, steering, t, c);
          } else {
            out.write(`\n> ${text}\n`);
          }
        } else {
          // A reply's a2ui blocks print as their text fallback, as they do while streaming.
          out.write(`${toFallbackMarkdown(p.text ?? "")}\n`);
        }
        break;
      case "image_url":
        // An image its text names by an `[attached image: …]` line is shown by that line.
        if (unnamedImage) out.write(`\n> ${dim("[image]", c)}\n`);
        break;
      case "thinking":
        out.write(`${dim(p.thinking ?? "", c)}\n`);
        break;
      case "tool_call": {
        if (p.name) toolNames.set(nameKey(msg, p.tool_call_id ?? ""), p.name);
        const preview =
          renderPartialToolCall(p.name ?? "", p.arguments ?? "", { final: true }) ??
          textLabel(`${p.name} ${p.arguments}`);
        out.write(`${cyan(`[${callTag(p.tool_call_id ?? "")}] ${preview}`, c)}\n`);
        break;
      }
      case "tool_call_output": {
        // Output lines carry the pairing tag plus the tool name (the bare tag when the
        // transcript has no matching call); file-tool diff lines are colored like git's.
        const tag = `[${callTag(p.tool_call_id ?? "")}]`;
        const name = toolNames.get(nameKey(msg, p.tool_call_id ?? ""));
        const label = name ? `${tag} ${name}` : tag;
        const colorDiff = name !== undefined && DIFF_OUTPUT_TOOLS.has(name);
        const writeLine = (line: string): void => {
          const color = colorDiff ? diffLineColor(line[0], c) : null;
          out.write(
            color
              ? `${c.dim}${label} -> ${c.reset}${color}${line}${c.reset}\n`
              : `${c.dim}${label} -> ${c.reset}${line}\n`,
          );
        };
        // Collapsed history rendering keeps the same head/tail shape as the streaming
        // collapse, so a resumed transcript doesn't re-flood the screen. An output ending
        // in a newline splits into a trailing "" that the streaming collapser never counts
        // (flush only buffers its partial line when non-empty) — drop it here too, so the
        // same output reports the same hidden count live and on resume instead of spending
        // one of the four tail rows on a blank gutter line. The uncollapsed path keeps it
        // and renders exactly as before.
        const lines = (p.output ?? "").split("\n");
        const collapsed = opts.collapseToolOutput
          ? collapseLines(lines.length > 1 && lines.at(-1) === "" ? lines.slice(0, -1) : lines)
          : { head: lines, hidden: 0, tail: [] };
        for (const line of collapsed.head) writeLine(line);
        if (collapsed.hidden > 0) {
          out.write(`${c.dim}${label} -> ${t.toolOutputElided(collapsed.hidden)}${c.reset}\n`);
        }
        for (const line of collapsed.tail) writeLine(line);
        // Attached images aren't rendered by the terminal; print one placeholder line per image.
        for (const _ of p.images ?? []) {
          out.write(`${c.dim}${label} -> [image]${c.reset}\n`);
        }
        if (p.status && p.status !== "completed")
          out.write(`${dim(`${label} [${p.status}]`, c)}\n`);
        break;
      }
      default:
        break; // inline_data / inline_thinking etc.: not shown in static history rendering for now
    }
  }
}

/** Writes a steering message's lines with the colored user prefix (shared by history rendering and the streaming renderer). */
function writeSteeringLines(out: TextOutput, text: string, t: Messages, c: Palette): void {
  for (const line of text.split("\n")) {
    out.write(`${c.magenta}${t.steerLinePrefix()}${line}${c.reset}\n`);
  }
}

/**
 * Streaming renderer: writes the AmspRecord stream to the output stream. The display
 * text for tool calls is decided locally by `tool-render.ts`; it no longer accepts a
 * tool-render callback from core (rendering has moved down into the CLI).
 */
export class StreamRenderer {
  /** The terminal, or what stands for it. Written to through `out`: what is printed here gives it no orders. */
  private readonly screen: NodeJS.WritableStream;
  private readonly out: TextOutput;
  private readonly t: Messages;
  /** This renderer's palette, decided once at construction from the output stream and NO_COLOR/FORCE_COLOR/TERM (see supportsColor). */
  private readonly c: Palette;
  /** Collapse long tool outputs to head/tail + a dim elision marker (see RenderOptions); toggled live by the chat REPL's `/verbose`. */
  private collapseToolOutput: boolean;
  /** Print a run's input (see RenderOptions.echoInput). */
  private readonly echoInput: boolean;
  private readonly hideInput?: () => (() => void) | undefined;
  /** The message this screen just sent, whose echoed input is not printed again (expectInput). */
  private expectedInput: string | null = null;
  /** The parent conversation's images its user text already names (see image-placeholders.ts). */
  private readonly imagePlaceholders = new ImagePlaceholders();
  /** Per-stream collapse state (keyed by tool_call_id), created lazily on the first output delta; settled and dropped at the stream's stop (endTask settles leftovers of aborted streams). */
  private readonly toolOutCollapsers = new Map<string, ToolOutputCollapser>();

  /** Pending render queue: while the screen is held (a streaming segment is in progress / awaiting user input), messages queue up here. */
  private pending: AmspRecord[] = [];
  /** The streaming segment currently holding the screen ("llm" or "out:<tool_call_id>"); null = idle. */
  private holder: string | null = null;
  /** Awaiting user input (approval prompt): locks the screen, all messages queue up. */
  private promptActive = false;
  /**
   * The user is composing an input line mid-run (chat REPL): streaming output must not
   * scribble over the half-typed line, so rendering is held (messages queue up) until the
   * line is submitted or cleared (see `setInputHold`). Independent of the approval-prompt
   * lock — approval answers use `beginUserPrompt`/`endUserPrompt`.
   */
  private inputHold = false;
  /** Key of the call the current interactive prompt belongs to (the tool_call passed to beginUserPrompt); null = unattached. */
  private promptKey: string | null = null;
  /**
   * Approval results for **other calls** that arrive during an interactive prompt
   * (concurrent subagent / auto-approval paths): must not be written straight into the
   * middle of an unanswered prompt, so they're deferred and rendered in order once
   * endUserPrompt unlocks the screen.
   */
  private deferredDecisions: Array<{
    toolCall: AmspRecord<ToolCallPayload>;
    decision: ApprovalDecision;
  }> = [];
  /** Reentrancy guard for drain. */
  private draining = false;
  private notices: string[] = [];
  /**
   * Keys (origin chain + tool_call_id) of call lines already **rendered in place** from
   * a complete message: rendered ahead of the streaming copy at approval time, so any
   * streaming/nested copy that arrives afterward is deduplicated and skipped based on
   * this set. Guarantees the approval prompt always immediately follows its matching
   * call line (messages arrive through an async pipeline and may arrive later than the
   * approval callback). Cleared at task end (see endTask).
   */
  private ensuredCallLines = new Set<string>();
  /** Call-line key of the last **content line actually written**; cleared once anything else is written. Used to check whether a call line is still adjacent to the current position. */
  private lastLineKey: string | null = null;
  /** Calls whose result has already been rendered in place at the approval callback (keyed the same as callLineKey); deduplicates a later-arriving approval_decision event. */
  private renderedDecisions = new Set<string>();

  /** Whether we're currently mid-way through a streaming line (text/thinking/tool output) that hasn't been newline-terminated yet. */
  private inLine = false;
  /** Whether we're currently in a dim span (thinking), used to know when to emit RESET. */
  private inDim = false;
  /** Whether tool-call output is at the start of a line (decides whether the gutter needs to be written). */
  private toolOutLineStart = true;
  /**
   * The reply's ```a2ui blocks, printed as their text fallback: a block is held while it
   * streams and printed converted once it closes (see a2ui-stream.ts).
   */
  private readonly replyBlocks = new A2uiStreamFilter();

  /**
   * tool_call_id -> tool name for the current task's parent-session calls (nested tool
   * outputs are not gutter-rendered), so output lines can be prefixed with the tool name
   * of the call that produced them. Populated from partial/complete call messages (the
   * call always precedes its output); cleared with the other per-task registrations.
   */
  private toolNames = new Map<string, string>();
  /** Timestamp (ms) of the pending mcp_connect_begin; the end line derives its wall time from message timestamps. */
  private mcpConnectStartMs: number | null = null;
  /**
   * Names of the tools whose assembled schema carries the `description` argument (from
   * the `tool_list_ready` event, i.e. after the per-tool `call_description` switch has been
   * applied). Decides the preview path before a call's arguments stream: awaiting the
   * description, or streaming the plain form right away (see tool-render.ts). An unknown
   * tool falls back to "no description".
   */
  private describedTools = new Set<string>();
  /** Buffer for partial_tool_call; each delta streams out the newly appended suffix of the preview. */
  private partialToolCalls = new Map<
    string,
    { name: string; arguments: string; lastPreview: string }
  >();
  /** The partial_tool_call currently being rendered as a stream. */
  private partialToolCallLineId: string | null = null;
  /** This task's accumulated request tokens, the parent session's cumulative Session tokens, and whether this task has seen any usage. */
  private taskTokens = 0;
  private sessionTotal = 0;
  private hasUsage = false;
  /**
   * Session-level accumulation of sub-session (subagent) request tokens: persists across
   * tasks, never reset by endTask. The Token total shown to the user =
   * sessionTotal + subagentTotal, using the same accounting as this task's delta
   * (parent + child), guaranteeing the sum of per-task deltas never exceeds the
   * cumulative increase.
   */
  private subagentTotal = 0;
  /** Current context (= input+output = total of the most recent request), the context at the end of the previous task, and cumulative Session elapsed time (ms). */
  private contextWindow: number | undefined;
  private contextNow = 0;
  private contextAtTaskStart = 0;
  private sessionElapsedMs = 0;
  /**
   * Compaction in progress (between a pair of parent-session compaction events): any
   * parent-session token_usage arriving during this window is compaction-request usage —
   * it does not update the context accounting (the actual usage after compaction is
   * reported by the next normal request); it's accumulated into compactionTokens so the
   * compaction-completion line can show "usage this time", and also staged into
   * pendingCompactionTokens pending final attribution (see below).
   */
  private compactionActive = false;
  private compactionTokens = 0;
  /**
   * Staged compaction usage: when a compaction event arrives, it's not yet known whether
   * it happened **mid-turn** (a normal request_end still follows in this turn ->
   * attribute to this turn) or **after the turn ended** (nothing follows -> don't
   * attribute to this turn). Mid-turn compaction is folded into taskTokens at the next
   * non-compaction request_end; compaction after the turn ended is discarded when
   * endTask/endCompact settles up. Uses the same accounting as the Web side
   * (stream-model / task-stats).
   */
  private pendingCompactionTokens = 0;
  /**
   * Timestamps (ms) of this task's first (non-session_meta) message and its last
   * **non-compaction** request_end: the elapsed time shown in the stats line = the
   * latter minus the former. A mid-turn compaction naturally falls within this span and
   * is counted; one after the turn ends falls after it and is naturally excluded
   * (consistent with "the last request_end before stats were queried"). The degenerate
   * case of a turn with no request_end at all falls back to the externally supplied
   * wall-clock elapsed time.
   */
  private taskFirstTsMs: number | null = null;
  private taskLastReqEndMs: number | null = null;
  /** Retryable terminal state of the previous request (legacy Traces carry the finer pre-convergence spellings): the next request_begin is a retry, at which point a notice is printed. */
  private pendingRetry: "retryable" | "failed" | "timeout" | "malformed" | null = null;
  /** The pending failure's classified cause (request_end.error_code), for the retry line's wording. */
  private pendingRetryCode: string | undefined;
  /** The pending failure's attempt ordinal (request_end.attempt — the core's authoritative count, printed on the retry line). */
  private pendingRetryAttempt: number | undefined;
  /** The Session the stream is of — as its last main-session session_meta named it, or as the follower named it (see `followSession`): what tells a model switch's Trace handoff (it names this Session) from any other origin block. */
  private sessionId: string | undefined;

  constructor(
    out: NodeJS.WritableStream = process.stdout,
    t: Messages = defaultMessages(),
    opts: RenderOptions = {},
  ) {
    this.screen = out;
    this.out = inertOutput(out);
    this.t = t;
    this.c = paletteFor(out);
    this.collapseToolOutput = opts.collapseToolOutput === true;
    this.echoInput = opts.echoInput === true;
    this.hideInput = opts.hideInput;
  }

  /**
   * The text this screen just sent as a message: its input record, when the run echoes it, is
   * not printed again under the line typed. Null forgets it (the message did not start a run).
   */
  expectInput(text: string | null): void {
    this.expectedInput = text;
  }

  /**
   * Turns tool-output collapsing on/off (the chat REPL's `/verbose` toggle). Commands are
   * accepted only while the REPL is idle, so no stream is mid-collapse when this flips —
   * it simply decides how subsequent outputs render.
   */
  setCollapseToolOutput(collapse: boolean): void {
    this.collapseToolOutput = collapse;
  }

  handle(msg: AmspRecord): void {
    this.pending.push(msg);
    this.drain();
  }

  /**
   * Names the Session the stream is of, ahead of any session_meta: a switch streams its
   * `session_update` and then its handoff, and the new context's session_meta comes only with
   * the next message — a chat that resumed a Session and has sent nothing yet has seen none.
   */
  followSession(sessionId: string): void {
    if (this.sessionId !== sessionId) this.contextWindow = undefined;
    this.sessionId = sessionId;
  }

  /** Adopt the effective window of the parent context, including a move to an unknown model. */
  setContextWindow(raw: number | string): void {
    const window = typeof raw === "number" ? raw : Number(raw);
    this.contextWindow = Number.isFinite(window) && window > 0 ? window : undefined;
  }

  /**
   * Enters user interaction (approval prompt): first ensures the call line awaiting
   * approval is **immediately adjacent to the current position** (if unrendered or
   * separated by other output, render it in place from the complete message directly),
   * then finishes the current line and locks the screen, queuing any messages that
   * arrive in the meantime — guaranteeing "tool call -> approval prompt" stay adjacent,
   * for both the main Agent and subagents.
   */
  beginUserPrompt(toolCall?: AmspRecord<ToolCallPayload>, outside?: readonly OutsidePath[]): void {
    this.hideInput?.();
    if (toolCall) this.ensureAdjacentCallLine(toolCall);
    this.finishLine();
    // The call line is a label; what the person approves is the call itself, printed whole right
    // before the prompt.
    if (toolCall) {
      const { columns, rows } = this.screen as Partial<WriteStream>;
      plainLetters(this.screen);
      const lines = approvalRequestLines(toolCall.payload, {
        t: this.t,
        c: this.c,
        ...(outside !== undefined ? { outside } : {}),
        ...(columns !== undefined && rows !== undefined ? { size: { columns, rows } } : {}),
      });
      for (const line of lines) this.out.write(`${line}\n`);
      // lastLineKey stays on the call's key: these lines belong to this call, so the later
      // noteApprovalDecision must not re-render the call line as "not adjacent".
    }
    this.promptActive = true;
    this.promptKey = toolCall
      ? this.callLineKey(toolCall.payload.tool_call_id, toolCall.origin)
      : null;
  }

  /**
   * Renders one approval result, guaranteeing "tool call -> (approval prompt) ->
   * approval result" appear consecutively:
   * - interactive path: called **before** the prompt ends and unlocks (nothing else can
   *   preempt output while the lock is held);
   * - auto-approval path (allow-all etc., no prompt): if the call line isn't adjacent,
   *   render it in place first, then write the result, so they appear as a pair.
   * Idempotent (a given call's result is rendered only once); a subsequent
   * approval_decision event arriving through the pipeline is deduplicated by key.
   */
  noteApprovalDecision(toolCall: AmspRecord<ToolCallPayload>, decision: ApprovalDecision): void {
    const key = this.callLineKey(toolCall.payload.tool_call_id, toolCall.origin);
    // The screen is locked by **another call's** interactive prompt (e.g. auto-approval
    // of a concurrent subagent): must not write straight into the middle of an
    // unanswered prompt, so defer until unlocked; this prompt's own result still renders
    // in place as usual (it holds the lock).
    if (this.promptActive && this.promptKey !== key) {
      this.deferredDecisions.push({ toolCall, decision });
      return;
    }
    if (this.renderedDecisions.has(key)) return;
    this.renderedDecisions.add(key);
    const redraw = this.hideInput?.();
    this.ensureAdjacentCallLine(toolCall);
    this.finishLine();
    this.out.write(`${dim(this.t.approvalDecision(decision), this.c)}\n`);
    this.lastLineKey = null;
    redraw?.();
  }

  /** Call-line dedup key: origin chain + tool_call_id (parent/child session ids may collide, so the chain is needed to disambiguate). */
  private callLineKey(id: string, origin?: readonly MessageOrigin[]): string {
    return `${origin?.join("/") ?? ""}:${id}`;
  }

  /**
   * Ensures a given tool_call's call line is adjacent to the current position: if it
   * isn't the last content line (unrendered, or separated by other output since), it is
   * (re-)rendered in place from the complete message, and registered so any late
   * streaming/nested copy is deduplicated and skipped.
   */
  private ensureAdjacentCallLine(tc: AmspRecord<ToolCallPayload>): void {
    const key = this.callLineKey(tc.payload.tool_call_id, tc.origin);
    // The call line is already the last content line and its streaming segment has
    // already finished: already adjacent, nothing to do. If it's still mid-stream (the
    // line may show only half the arguments), re-render the full line in place and
    // register it for dedup — otherwise a late tail delta arriving after unlock would
    // start a duplicate call line, breaking the "call -> prompt -> result" adjacency
    // invariant.
    if (this.lastLineKey === key && this.partialToolCallLineId !== tc.payload.tool_call_id) {
      return;
    }
    this.renderCallLine(tc.payload, tc.origin, key);
  }

  /** Renders one call line in place from a complete tool_call and registers its dedup key (shared by in-place approval rendering and nested rendering). */
  private renderCallLine(
    p: ToolCallPayload,
    origin: readonly MessageOrigin[] | undefined,
    key: string,
  ): void {
    this.ensuredCallLines.add(key);
    // Parent-session calls feed the output-gutter name map (nested outputs are not
    // gutter-rendered, and a child id could collide with a parent id).
    if (!origin || origin.length === 0) this.toolNames.set(p.tool_call_id, p.name);
    const preview =
      renderPartialToolCall(p.name, p.arguments, { final: true }) ??
      textLabel(`${p.name} ${p.arguments}`);
    this.finishLine();
    this.out.write(`${cyan(`[${callTag(p.tool_call_id, origin)}] ${preview}`, this.c)}\n`);
    this.lastLineKey = key;
  }

  /**
   * Chat REPL typing hold: while the user is composing a line mid-run, hold rendering so
   * streamed output doesn't scribble over the input; releasing flushes everything queued in
   * the meantime. Idempotent; `endTask` force-releases it as a safety net.
   */
  setInputHold(active: boolean): void {
    if (this.inputHold === active) return;
    this.inputHold = active;
    if (active) this.finishLine();
    else this.drain();
  }

  /**
   * Writes one standalone line through the renderer at the current position (finishing any
   * open streamed line first). Meant for host notices tied to the input flow — e.g. the chat
   * REPL's steering acknowledgment — printed while the screen is held so they don't
   * interleave with streamed output.
   */
  printLine(text: string): void {
    this.finishLine();
    this.out.write(`${text}\n`);
    this.lastLineKey = null;
  }

  /** An asynchronous submission result waits for the current draft or approval to finish. */
  printSubmissionResult(text: string): void {
    this.notices.push(text);
    this.drain();
  }

  /** A goal round can finish while the same draft is still being edited. */
  printGoalRound(text: string, previousRoundElapsed?: number): void {
    const redraw = this.hideInput?.();
    if (previousRoundElapsed !== undefined) this.endTask(previousRoundElapsed);
    this.printLine(text);
    redraw?.();
  }

  /** One line about a question, between it and what was decided while it is open; a locked screen stays locked. */
  noteQuestion(text: string): void {
    const redraw = this.hideInput?.();
    this.finishLine();
    this.out.write(`${dim(text, this.c)}\n`);
    redraw?.();
  }

  /**
   * Before a call is asked about again on a screen of its own, so that its new decision prints, too.
   * Where the run is rendered, the decision's own record does this.
   */
  forgetDecision(toolCall: AmspRecord<ToolCallPayload>): void {
    this.renderedDecisions.delete(this.callLineKey(toolCall.payload.tool_call_id, toolCall.origin));
  }

  /** A question was taken back: the cursor stands behind it, and what comes next goes below. */
  leaveQuestion(): void {
    this.out.write("\n");
  }

  /** User interaction ends: unlocks the screen, first renders approval results deferred during the lock, then drains the queue. */
  endUserPrompt(): void {
    this.promptActive = false;
    this.promptKey = null;
    this.flushDeferredDecisions();
    this.drain();
  }

  /** Renders approval results deferred during the interactive prompt (call line + result as a pair; called after unlocking). */
  private flushDeferredDecisions(): void {
    const deferred = this.deferredDecisions;
    if (deferred.length === 0) return;
    this.deferredDecisions = [];
    for (const d of deferred) this.noteApprovalDecision(d.toolCall, d.decision);
  }

  /** Streaming segment ownership: the LLM stream (text/thinking/tool_call share one stream serially) or a given tool's output stream; null = atomic message. */
  private streamOwner(msg: AmspRecord): string | null {
    if (msg.origin && msg.origin.length > 0) return null; // nested messages render as atomic lines
    if (!isModelMessage(msg)) return null;
    const type = msg.payload.type;
    if (type === "partial_text" || type === "partial_thinking" || type === "partial_tool_call") {
      return "llm";
    }
    if (type === "partial_tool_call_output") {
      return `out:${(msg.payload as PartialToolCallOutputPayload).tool_call_id}`;
    }
    return null;
  }

  private isStop(msg: AmspRecord): boolean {
    return (msg.payload as { event_type?: string }).event_type === "stop";
  }

  /**
   * Drains the pending render queue. The same streaming segment (start->delta->stop)
   * holds the screen until stop, while other messages queue up; while the screen is
   * held, the holder's own subsequent messages are let through first (preserving
   * in-segment order, while other messages keep their arrival order); nothing is let
   * through while awaiting user input.
   */
  private drain(): void {
    if (this.draining) return;
    this.draining = true;
    try {
      if (!this.promptActive && !this.inputHold) {
        for (const notice of this.notices.splice(0)) this.printLine(notice);
      }
      while (!this.promptActive && !this.inputHold && this.pending.length > 0) {
        if (this.holder === null) {
          const msg = this.pending.shift()!;
          const owner = this.streamOwner(msg);
          if (owner !== null) this.holder = this.isStop(msg) ? null : owner;
          this.renderNow(msg);
          continue;
        }
        // Screen is held: let through all of the holder's own messages in a single
        // pass (avoiding the quadratic cost of rescanning from the queue head after
        // each message); once the holder releases mid-scan (stop), put the remaining
        // messages back in original order, returning to plain FIFO.
        const keep: AmspRecord[] = [];
        let progressed = false;
        for (let i = 0; i < this.pending.length; i++) {
          if (this.promptActive || this.inputHold || this.holder === null) {
            keep.push(...this.pending.slice(i));
            break;
          }
          const msg = this.pending[i]!;
          if (this.streamOwner(msg) === this.holder) {
            if (this.isStop(msg)) this.holder = null;
            this.renderNow(msg);
            progressed = true;
          } else {
            keep.push(msg);
          }
        }
        this.pending = keep;
        if (!progressed) break; // no message from the holder in the queue: wait for it to arrive
      }
    } finally {
      this.draining = false;
    }
  }

  /** Actually renders one message (queue scheduling is already done by drain). */
  private renderNow(msg: AmspRecord): void {
    if (msg.origin && msg.origin.length > 0) {
      this.handleNested(msg);
      return;
    }
    // A session_update (a Session setting changed: today the model the next context opens on)
    // prints nothing — the switch's "model: A → B" line is read from the Session it returns —
    // and is no part of a Task: it lands at a Task boundary, possibly long before the next Task,
    // so it must not start that Task's clock either.
    if (isEventMessage(msg) && msg.payload.type === "session_update") return;
    // The timestamp of this task's first (non-session_meta) message = the start point for
    // the stats-line elapsed time. session_meta can predate this turn by a long time (a
    // session may sit idle for a day before the first question), so it is excluded,
    // matching Web / Trace accounting.
    if (this.taskFirstTsMs === null && msg.type !== "session_meta") {
      const ms = Date.parse(msg.timestamp);
      if (Number.isFinite(ms)) this.taskFirstTsMs = ms;
    }
    if (msg.type === "session_meta") {
      const meta = msg.payload as SessionMetaPayload;
      this.sessionId = meta.session_id;
      this.setContextWindow(meta.model_context_window);
    }
    if (isModelMessage(msg)) {
      const payload = msg.payload;
      const unnamedImage = this.imagePlaceholders.next(msg);
      switch (payload.type) {
        case "partial_text":
          this.handlePartialText(payload as PartialTextPayload);
          return;
        case "partial_thinking":
          this.handlePartialThinking(payload as PartialThinkingPayload);
          return;
        case "partial_tool_call":
          this.handlePartialToolCall(payload as PartialToolCallPayload);
          return;
        case "partial_tool_call_output":
          this.handlePartialToolOutput(payload as PartialToolCallOutputPayload);
          return;
        // Complete (non-streaming) model_msg is never rendered (including image_url/inline_*);
        // the content has already been shown by partial_*. A complete tool_call still feeds
        // the name map so its output gutter can carry the tool name.
        case "tool_call": {
          const p = payload as ToolCallPayload;
          this.toolNames.set(p.tool_call_id, p.name);
          return;
        }
        case "text": {
          // Another exception: a mid-run steering message ([user_steering]-wrapped user text
          // delivered between turns) has no streamed copy — it is rendered here, in the
          // steering style.
          const p = payload as TextPayload;
          if (p.role === "user") {
            const steering = parseUserSteeringText(p.text);
            if (steering !== null) {
              this.finishLine();
              writeSteeringLines(this.out, steering, this.t, this.c);
              this.lastLineKey = null;
            }
            // And a model switch's Trace handoff (it streams right after the switch's
            // session_update): one line naming the file the new model reads the history from.
            const handover = parseInPlaceModelSwitch(p.text, this.sessionId);
            if (handover !== null) {
              this.finishLine();
              this.out.write(`${dim(this.t.switchModelHandedOver(handover.tracePath), this.c)}\n`);
              this.lastLineKey = null;
            }
            if (steering === null && handover === null && this.echoInput && !isHarnessInput(msg)) {
              if (this.expectedInput === p.text) {
                this.expectedInput = null;
              } else {
                this.finishLine();
                this.out.write(`\n> ${p.text}\n`);
                this.lastLineKey = null;
              }
            }
          }
          return;
        }
        case "image_url":
          // An image its text names by an `[attached image: …]` line is shown by that line.
          if (this.echoInput && unnamedImage) {
            this.finishLine();
            this.out.write(`\n> ${dim("[image]", this.c)}\n`);
            this.lastLineKey = null;
          }
          return;
        default:
          return;
      }
    }

    if (isEventMessage(msg)) {
      const payload = msg.payload;
      // A compaction's own requests and tool-round decisions print nothing (no retry, error or
      // decision line); a decision an approval prompt already printed is forgotten as below.
      if (
        this.compactionActive &&
        (payload.type === "request_begin" ||
          payload.type === "request_end" ||
          payload.type === "approval_decision")
      ) {
        if (payload.type === "approval_decision") {
          this.renderedDecisions.delete(
            this.callLineKey((payload as ApprovalDecisionPayload).tool_call_id),
          );
        }
        return;
      }
      if (payload.type === "token_usage") {
        // Accumulate this task's usage, printed together when the task ends (endTask),
        // not shown after every tool call/round.
        const p = payload as TokenUsagePayload;
        this.sessionTotal = p.session.total;
        if (this.compactionActive) {
          // Usage of a compaction request: staged first (final attribution depends on
          // whether a normal request_end still follows in this turn), and accumulated
          // into compactionTokens so the compaction-completion line can show "usage this
          // time"; does not update context accounting (see the compactionActive comment).
          this.pendingCompactionTokens += p.request.total;
          this.compactionTokens += p.request.total;
        } else {
          this.taskTokens += p.request.total;
          this.contextNow = p.request.total; // current context = total of the most recent normal request
          this.hasUsage = true;
        }
      } else if (payload.type === "approval_decision") {
        // The approval result has usually already been rendered in place at the
        // approval callback (noteApprovalDecision, guaranteeing three consecutive
        // lines); deduplicated here by key; falls back to rendering one line (without a
        // pairing tag) if it wasn't rendered yet.
        const p = payload as ApprovalDecisionPayload;
        if (this.renderedDecisions.delete(this.callLineKey(p.tool_call_id))) return;
        this.finishLine();
        this.out.write(`${dim(this.t.approvalDecision(p.decision), this.c)}\n`);
        this.lastLineKey = null;
      } else if (payload.type === "abort") {
        // Run ended (a user interruption — failures end on their own terminal records):
        // clear any pending retry state so the next run doesn't mistakenly print a retry line.
        this.pendingRetry = null;
        this.pendingRetryAttempt = undefined;
        this.pendingRetryCode = undefined;
        this.finishLine();
        this.out.write(`${formatAbort(payload as AbortPayload, this.t, this.c)}\n`);
        this.lastLineKey = null;
      } else if (payload.type === "request_begin") {
        // The previous request ended in a retryable status -> this request is a retry
        // carrying [turn_retried]: printed when the retry **actually starts** (when
        // retries are exhausted, there's no retry after the last failure, only an abort
        // explaining why).
        if (this.pendingRetry) {
          // The failed request_end stamped its authoritative attempt ordinal — print it
          // (the CLI renders live streams only, which always come from a stamping core).
          const attempt = this.pendingRetryAttempt ?? 1;
          this.pendingRetryAttempt = undefined;
          this.finishLine();
          this.out.write(
            `${dim(this.t.reconnectLabel(this.pendingRetry, attempt, this.pendingRetryCode), this.c)}\n`,
          );
          this.lastLineKey = null;
          this.pendingRetry = null;
          this.pendingRetryCode = undefined;
        }
      } else if (payload.type === "request_end") {
        const p = payload as RequestEndPayload;
        if (!this.compactionActive) {
          // A non-compaction request_end = the end of the turn so far: records the
          // timestamp (the end point for elapsed time), and settles any previously
          // staged compaction usage — reaching here means that compaction was followed
          // by a normal Request in this turn (mid-turn compaction), so its usage is
          // attributed to this turn.
          const ms = Date.parse(msg.timestamp);
          if (Number.isFinite(ms)) this.taskLastReqEndMs = ms;
          if (this.pendingCompactionTokens > 0) {
            this.taskTokens += this.pendingCompactionTokens;
            this.pendingCompactionTokens = 0;
            this.hasUsage = true;
          }
        }
        const endStatus = p.status as string;
        if (endStatus === "fatal") {
          // A fatal end stops the run; no abort event follows — this request_end is the
          // terminal record, printed here.
          this.pendingRetry = null;
          this.pendingRetryAttempt = undefined;
          this.pendingRetryCode = undefined;
          this.finishLine();
          this.out.write(`${dim(this.t.llmFatalLabel(p.error_message), this.c)}\n`);
          this.lastLineKey = null;
        } else if (endStatus === "retryable" && p.retry_in_ms === undefined) {
          // A live-protocol retryable with no planned wait is the ladder giving up — the
          // run ends on it. The legacy spellings never take this branch: their era stamped
          // no retry_in_ms mid-ladder, and their exhaustion printed from the abort event.
          this.pendingRetry = null;
          this.pendingRetryAttempt = undefined;
          this.pendingRetryCode = undefined;
          this.finishLine();
          this.out.write(
            `${dim(this.t.reconnectGaveUpLabel(p.attempt ?? 1, p.error_message), this.c)}\n`,
          );
          this.lastLineKey = null;
        } else if (
          endStatus === "retryable" ||
          endStatus === "failed" ||
          endStatus === "timeout" ||
          endStatus === "malformed"
        ) {
          // Every status the engine reconnects on gets the retry notice (printed when the
          // retry actually starts); the legacy spellings keep pre-convergence Traces
          // printing the same way.
          this.pendingRetry = endStatus;
          this.pendingRetryAttempt = p.attempt;
          this.pendingRetryCode = p.error_code;
        } else {
          this.pendingRetry = null;
          this.pendingRetryAttempt = undefined;
          this.pendingRetryCode = undefined;
        }
      } else if (payload.type === "compaction_begin") {
        // Paired compaction events: begin signals compaction is in progress.
        const p = payload as CompactionBeginPayload;
        this.finishLine();
        this.compactionActive = true;
        this.compactionTokens = 0;
        this.out.write(`${dim(this.t.compactionStart(p.mode, p.reason), this.c)}\n`);
        this.lastLineKey = null;
      } else if (payload.type === "compaction_end") {
        // end signals the result and shows the tokens consumed by the compaction request (if any).
        const p = payload as CompactionEndPayload;
        this.finishLine();
        this.compactionActive = false;
        // Completed with the error pair: no full summary. A refusal or a summary cut off at the
        // output limit means too little room was left for it.
        const degraded =
          p.status === "completed" && (p.error_code !== undefined || p.error_message !== undefined)
            ? { room: p.error_code === "rejected" || p.error_code === "output_truncated" }
            : undefined;
        // A refused request's announced resend that its hand-off then prevented never goes out.
        if (p.status === "fatal") {
          this.pendingRetry = null;
          this.pendingRetryAttempt = undefined;
          this.pendingRetryCode = undefined;
        }
        // Same accounting as the stats line: total = Session cumulative (parent + child), delta = usage of this compaction.
        const tokens =
          this.compactionTokens > 0
            ? {
                total: humanizeTokens(this.sessionTotal + this.subagentTotal),
                delta: signedDelta(humanizeTokens(this.compactionTokens)),
              }
            : undefined;
        this.compactionTokens = 0;
        this.out.write(
          `${dim(this.t.compactionStop(p.mode, p.status, tokens, p.error_message, degraded), this.c)}\n`,
        );
        this.lastLineKey = null;
      } else if (payload.type === "mcp_connect_begin") {
        // Paired MCP connect events (the first run, and every context a compaction opens):
        // begin shows which servers are being contacted so the wait before the next
        // request is never a silent hang. The begin timestamp is kept so the end line can
        // report the wall time (messages carry their own timestamps; the payload holds no
        // duplicate duration).
        const p = payload as McpConnectBeginPayload;
        this.mcpConnectStartMs = Date.parse(msg.timestamp);
        this.finishLine();
        this.out.write(`${dim(this.t.mcpConnectStart(p.servers), this.c)}\n`);
        this.lastLineKey = null;
      } else if (payload.type === "mcp_connect_end") {
        const p = payload as McpConnectEndPayload;
        this.finishLine();
        const startMs = this.mcpConnectStartMs;
        this.mcpConnectStartMs = null;
        const durationMs =
          startMs !== null && Number.isFinite(startMs)
            ? Math.max(0, Date.parse(msg.timestamp) - startMs)
            : 0;
        // One line, reasons included: the failure reason (spawn error, timeout, HTTP
        // status) otherwise never reaches the terminal — only the server-side stderr warning.
        const failures = p.results
          .filter((r) => r.status === "fatal" || (r.status as string) === "failed")
          .map((r) => ({
            server: r.server,
            // Live results carry the unified pair; legacy Traces spell the detail `error`.
            error: r.error_message ?? (r as { error?: string }).error ?? "unknown error",
          }));
        this.out.write(
          `${dim(this.t.mcpConnectStop(durationMs, failures, p.status === "aborted"), this.c)}\n`,
        );
        this.lastLineKey = null;
      } else if (payload.type === "tool_list_ready") {
        // Not rendered; the tool list settles each tool's preview path (description argument).
        this.useToolSchemas((payload as ToolListReadyPayload).tools);
      } else if (payload.type === "hook") {
        // A hook's answer, one dim line — except the goal hook's: goal mode's own round and
        // summary lines (watchTask) already say what it decided.
        const p = payload as HookPayload;
        if (p.name === "goal") return;
        this.finishLine();
        this.out.write(`${dim(this.t.hookEvent(p.name, p.decision, p.reason), this.c)}\n`);
        this.lastLineKey = null;
      }
      return;
    }
  }

  /**
   * Registers the Session's assembled tool schemas, which decide each tool's preview path
   * before its arguments stream (see `describedTools`). Schemas arrive on the stream as the
   * first run's `tool_list_ready` event (after MCP discovery) — handled in `renderEvent` —
   * for the main session and sub-sessions alike.
   */
  useToolSchemas(tools: readonly ToolDefinition[]): void {
    for (const tool of tools) {
      const properties = (tool.parameters as { properties?: Record<string, unknown> } | undefined)
        ?.properties;
      if (properties && Object.hasOwn(properties, "description"))
        this.describedTools.add(tool.name);
      else this.describedTools.delete(tool.name);
    }
  }

  /**
   * Nested sub-session messages (carrying an origin): renders the child tool call
   * (tagged `agent-xxx-tool-xxx` to mark it as coming from a subagent) and its approval
   * result; the request delta of a child token_usage counts toward this task's usage;
   * everything else is not rendered (see the rendering rule at the top of this file).
   */
  private handleNested(msg: AmspRecord): void {
    const origin = msg.origin!;
    if (isModelMessage(msg)) {
      if (msg.payload.type === "tool_call") {
        // A complete tool_call renders one line (nested messages never render
        // partial_*, so there's no duplication); one already rendered in place at
        // approval time (message arrived later than the approval callback) is
        // deduplicated by key and skipped.
        const p = msg.payload as ToolCallPayload;
        const key = this.callLineKey(p.tool_call_id, origin);
        if (this.ensuredCallLines.has(key)) return;
        this.renderCallLine(p, origin, key);
      }
      return;
    }
    if (isEventMessage(msg)) {
      if (msg.payload.type === "approval_decision") {
        // The approval result is usually already rendered in place at the approval callback; deduplicated here by key; falls back to rendering if it wasn't rendered yet.
        const p = msg.payload as ApprovalDecisionPayload;
        if (this.renderedDecisions.delete(this.callLineKey(p.tool_call_id, origin))) {
          return;
        }
        this.finishLine();
        this.out.write(`${dim(this.t.approvalDecision(p.decision), this.c)}\n`);
        this.lastLineKey = null;
      } else if (msg.payload.type === "token_usage") {
        // Child-session usage counts toward this task's Token delta and the Session total (parent and child use the same accounting); context still follows parent-session accounting.
        const req = (msg.payload as TokenUsagePayload).request.total;
        this.taskTokens += req;
        this.subagentTotal += req;
        this.hasUsage = true;
      }
    }
  }

  private handlePartialText(p: PartialTextPayload): void {
    // Between the paired compaction events the stream carries the summary being written as
    // ordinary partial_text (issue #290): the CLI keeps its one-line compaction progress and
    // stays quiet — the Web banner is where the streamed text shows.
    if (this.compactionActive) return;
    if (p.event_type === "stop") {
      this.writeReply(this.replyBlocks.flush());
      this.finishLine();
      return;
    }
    // Insert a line break when switching from thinking (dim) to body text, to avoid them running together.
    if (this.inDim) this.finishLine();
    if (p.text) this.writeReply(this.replyBlocks.push(p.text));
  }

  /** Writes the reply text the a2ui filter released; a delta it holds back releases nothing. */
  private writeReply(text: string): void {
    if (text === "") return;
    this.out.write(text);
    this.inLine = true;
    this.lastLineKey = null;
  }

  private handlePartialThinking(p: PartialThinkingPayload): void {
    // Between the paired compaction events the stream carries the compaction request's
    // thinking as ordinary partial_thinking, beside its summary (see handlePartialText): the
    // CLI keeps its one-line compaction progress and prints none of it.
    if (this.compactionActive) return;
    if (p.event_type === "stop") {
      this.finishLine();
      return;
    }
    if (!this.inDim) {
      this.out.write(this.c.dim);
      this.inDim = true;
    }
    if (p.thinking) {
      this.out.write(p.thinking);
      this.inLine = true;
      this.lastLineKey = null;
    }
  }

  /**
   * Renders a call line whose preview was withheld for the whole stream (the arguments never
   * settled — e.g. the turn was interrupted mid-arguments — so a description could still have
   * arrived, see tool-render.ts). Called once at `stop` with the fragment marked final, so an
   * in-flight call is never left invisible.
   */
  private renderWithheldCallLine(
    toolCallId: string,
    partial: { name: string; arguments: string },
  ): void {
    const key = this.callLineKey(toolCallId);
    if (this.ensuredCallLines.has(key)) return;
    const preview = renderPartialToolCall(partial.name, partial.arguments, { final: true });
    if (preview === null) return;
    this.finishLine();
    this.out.write(`${cyan(`[${callTag(toolCallId)}] ${preview}`, this.c)}\n`);
    this.lastLineKey = key;
  }

  private handlePartialToolCall(p: PartialToolCallPayload): void {
    // A compaction's tool round prints nothing (an approval prompt still renders the call it
    // asks about, through beginUserPrompt).
    if (this.compactionActive) return;
    // The call line was already rendered in place from the complete message at approval time: skip the whole late-arriving streaming copy (clean up the buffer on stop).
    if (this.ensuredCallLines.has(this.callLineKey(p.tool_call_id))) {
      if (p.event_type === "stop") this.partialToolCalls.delete(p.tool_call_id);
      return;
    }
    let partial = this.partialToolCalls.get(p.tool_call_id);
    if (!partial) {
      if (p.event_type === "stop") return;
      partial = { name: p.name, arguments: "", lastPreview: "" };
      this.partialToolCalls.set(p.tool_call_id, partial);
    }
    if (p.name) {
      partial.name = p.name;
      // Remember the name for this call's output gutter (`<name> -> …`).
      this.toolNames.set(p.tool_call_id, p.name);
    }
    if (p.arguments) {
      partial.arguments += p.arguments;
    }

    if (p.event_type === "stop") {
      if (partial.lastPreview) this.finishLine();
      else this.renderWithheldCallLine(p.tool_call_id, partial);
      this.partialToolCalls.delete(p.tool_call_id);
      return;
    }

    if (!p.arguments) return;

    if (this.inDim) this.finishLine();
    const preview = renderPartialToolCall(partial.name, partial.arguments, {
      expectDescription: this.describedTools.has(partial.name),
    });
    if (preview === null) return;

    // The line starts with a pairing tag [tool-<last 3 chars of id>], matching the output line that follows.
    const key = this.callLineKey(p.tool_call_id);
    if (this.partialToolCallLineId !== p.tool_call_id) {
      this.finishLine();
      this.partialToolCallLineId = p.tool_call_id;
      this.out.write(cyan(`[${callTag(p.tool_call_id)}] ${preview}`, this.c));
    } else if (preview.startsWith(partial.lastPreview)) {
      this.out.write(cyan(preview.slice(partial.lastPreview.length), this.c));
    } else {
      // The preview usually grows monotonically with the arguments; if escaping/folding makes it non-appendable, start a new line with the current readable state.
      this.finishLine();
      this.partialToolCallLineId = p.tool_call_id;
      this.out.write(cyan(`[${callTag(p.tool_call_id)}] ${preview}`, this.c));
    }
    partial.lastPreview = preview;
    this.inLine = true;
    this.lastLineKey = key;
  }

  private handlePartialToolOutput(p: PartialToolCallOutputPayload): void {
    if (this.compactionActive) return; // a compaction tool round's output: see above
    const label = this.outputLabel(p.tool_call_id);
    const name = this.toolNames.get(p.tool_call_id);
    const colorDiff = name !== undefined && DIFF_OUTPUT_TOOLS.has(name);
    if (p.event_type === "stop") {
      this.settleCollapser(p.tool_call_id, label, colorDiff);
      this.finishLine();
      return;
    }
    if (this.inDim) this.finishLine();
    if (p.output) {
      if (this.collapseToolOutput) {
        // Collapsed mode: the head lines stream through live; the rest is held back and
        // settled at the stream's stop (elision marker + tail, see output-collapse.ts).
        let collapser = this.toolOutCollapsers.get(p.tool_call_id);
        if (!collapser) {
          collapser = new ToolOutputCollapser();
          this.toolOutCollapsers.set(p.tool_call_id, collapser);
        }
        const live = collapser.push(p.output);
        if (live) this.writeToolOutput(live, label, colorDiff);
      } else {
        this.writeToolOutput(p.output, label, colorDiff);
      }
    }
    // Image delta (carried whole in a single delta): the terminal doesn't render the
    // image itself, so print one placeholder line per image, using the same gutter label
    // as the text output.
    if (p.images && p.images.length > 0) {
      // Keep display order under collapsing: settle any held-back text before the image
      // placeholders (text arriving after starts a fresh collapser — a new head allowance
      // for this rare mixed text/image output).
      this.settleCollapser(p.tool_call_id, label, colorDiff);
      this.finishLine();
      for (const _ of p.images) {
        this.out.write(`${this.c.dim}${label} -> [image]${this.c.reset}\n`);
      }
      this.lastLineKey = null;
    }
  }

  /**
   * Writes a collapsed stream's held-back remainder — the dim elision marker (when lines
   * stay hidden) followed by the tail lines — and retires its collapse state. No-op for
   * streams that never held anything back (short outputs, verbose mode).
   */
  private settleCollapser(toolCallId: string, label: string, colorDiff: boolean): void {
    const collapser = this.toolOutCollapsers.get(toolCallId);
    if (!collapser) return;
    this.toolOutCollapsers.delete(toolCallId);
    if (!collapser.hasBuffered()) return;
    const { hidden, lines } = collapser.flush();
    this.finishLine();
    if (hidden > 0) {
      this.out.write(
        `${this.c.dim}${label} -> ${this.t.toolOutputElided(hidden)}${this.c.reset}\n`,
      );
    }
    if (lines.length > 0) this.writeToolOutput(`${lines.join("\n")}\n`, label, colorDiff);
    this.lastLineKey = null;
  }

  /** Settles every outstanding collapser (a stream aborted before its stop must not swallow its held-back tail); called by endTask. */
  private settleAllCollapsers(): void {
    for (const id of [...this.toolOutCollapsers.keys()]) {
      const name = this.toolNames.get(id);
      this.settleCollapser(
        id,
        this.outputLabel(id),
        name !== undefined && DIFF_OUTPUT_TOOLS.has(name),
      );
    }
  }

  /** Output-gutter label: the `[tool-xxx]` pairing tag plus the tool name of the preceding call (the bare tag when no call was seen). */
  private outputLabel(toolCallId: string): string {
    const tag = `[${callTag(toolCallId)}]`;
    const name = this.toolNames.get(toolCallId);
    return name ? `${tag} ${name}` : tag;
  }

  /**
   * Writes tool-call **output** line by line, each line starting with the dim gutter
   * `[tool-xxx] <toolName> -> ` (the same prefix as the call line, cyan
   * `[tool-xxx] <name> <- …`; the bare tag when no call was seen). Streaming chunks
   * arrive incrementally; whether to write the gutter is decided by the current
   * line-start state.
   */
  private writeToolOutput(chunk: string, label: string, colorDiff: boolean): void {
    let i = 0;
    while (i < chunk.length) {
      let lineColor: string | null = null;
      if (this.toolOutLineStart) {
        this.out.write(`${this.c.dim}${label} -> ${this.c.reset}`);
        this.toolOutLineStart = false;
        this.inLine = true;
        // Diff coloring keys off the line's first character. File-tool outputs arrive as
        // one delta of whole lines, so the first character is always in this chunk; a
        // line continued from a previous chunk stays plain.
        if (colorDiff) lineColor = diffLineColor(chunk[i], this.c);
      }
      const nl = chunk.indexOf("\n", i);
      const end = nl === -1 ? chunk.length : nl;
      const segment = chunk.slice(i, end);
      if (segment) {
        this.out.write(lineColor ? `${lineColor}${segment}${this.c.reset}` : segment);
      }
      if (nl === -1) {
        i = chunk.length;
      } else {
        this.out.write("\n");
        this.toolOutLineStart = true;
        this.inLine = false;
        i = nl + 1;
      }
    }
    this.lastLineKey = null;
  }

  /**
   * Task end: forcibly releases the screen lock and drains any remaining messages
   * (normally every streaming segment has already closed), finishes the current line,
   * and prints one line of stats — all as Session cumulative values + this task's
   * delta: context (input+output of the most recent request; delta = minus the context
   * at the start of this task, which can be negative once compaction shrinks context),
   * Token (Session cumulative = parent-session cumulative + child-session cumulative;
   * delta = added this task, same accounting for parent and child), elapsed time
   * (Session total elapsed; delta = this task's elapsed). This task's counters are then
   * reset.
   */
  endTask(elapsedMs = 0): void {
    this.hideInput?.();
    this.promptActive = false;
    this.promptKey = null;
    this.inputHold = false;
    this.flushDeferredDecisions();
    this.holder = null;
    this.drain();
    // A tool-output stream cut off before its stop (aborted turn) still has held-back
    // collapsed lines: settle them here so nothing silently vanishes from the screen.
    this.settleAllCollapsers();
    // Likewise a reply cut off inside an a2ui block: what the filter still holds is printed.
    this.writeReply(this.replyBlocks.flush());
    this.finishLine();
    // This task's elapsed time = first message -> last non-compaction request_end
    // (mid-turn compaction falls within the span and is counted; compaction after the
    // turn ends falls after it and isn't). The degenerate case of a turn with no
    // request_end at all (e.g. aborted before the first Request even ran) falls back to
    // the externally supplied wall-clock elapsedMs. Any staged but unsettled compaction
    // usage is discarded here (compaction after the turn ended isn't attributed to it).
    const elapsed =
      this.taskFirstTsMs !== null && this.taskLastReqEndMs !== null
        ? Math.max(0, this.taskLastReqEndMs - this.taskFirstTsMs)
        : elapsedMs;
    this.sessionElapsedMs += elapsed;
    if (this.hasUsage) {
      const contextDelta = this.contextNow - this.contextAtTaskStart;
      this.out.write(
        `${dim(
          this.t.taskStats({
            context: humanizeTokens(this.contextNow),
            contextDelta: signedDelta(humanizeTokens(contextDelta)),
            contextPercent:
              this.contextWindow === undefined
                ? undefined
                : Math.round((this.contextNow / this.contextWindow) * 100),
            tokens: humanizeTokens(this.sessionTotal + this.subagentTotal),
            tokensDelta: signedDelta(humanizeTokens(this.taskTokens)),
            elapsed: humanizeDuration(this.sessionElapsedMs),
            elapsedDelta: signedDelta(humanizeDuration(elapsed)),
          }),
          this.c,
        )}\n`,
      );
      this.contextAtTaskStart = this.contextNow;
      this.lastLineKey = null;
    }
    this.taskTokens = 0;
    this.pendingCompactionTokens = 0;
    this.taskFirstTsMs = null;
    this.taskLastReqEndMs = null;
    this.hasUsage = false;
    // Compaction always closes within run/compact (stop is always reached); this is a
    // defensive reset to prevent state from leaking into the next task on an
    // exceptional path.
    this.compactionActive = false;
    this.compactionTokens = 0;
    // Dedup/buffer registrations are only meaningful within this task: clear them to prevent unbounded growth in long sessions (chat).
    this.ensuredCallLines.clear();
    this.renderedDecisions.clear();
    this.partialToolCalls.clear();
    this.toolNames.clear();
  }

  /**
   * Cleans up after a manual `/compact` (outside a Task boundary): compaction usage has
   * already been shown on the compaction-completion line and counted into the Session
   * total, so no stats line is printed here; only settles the Session elapsed time and
   * resets this task's counters — otherwise the compaction's usage would remain in
   * taskTokens and be mistakenly counted into the next task's `[stats]` delta (or never
   * settled at all if the user exits right after).
   */
  endCompact(elapsedMs = 0): void {
    this.sessionElapsedMs += elapsedMs;
    this.taskTokens = 0;
    this.pendingCompactionTokens = 0;
    this.taskFirstTsMs = null;
    this.taskLastReqEndMs = null;
    this.hasUsage = false;
    this.compactionActive = false;
    this.compactionTokens = 0;
  }

  private closeDim(): void {
    if (this.inDim) {
      this.out.write(this.c.reset);
      this.inDim = false;
    }
  }

  /** Finishes the current streaming line: closes dim mode, emits a trailing newline, and resets tool output to line-start. */
  private finishLine(): void {
    this.closeDim();
    if (this.inLine) {
      this.out.write("\n");
      this.inLine = false;
    }
    this.toolOutLineStart = true;
    this.partialToolCallLineId = null;
  }
}
