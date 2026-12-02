/**
 * Context composition: what the Session's current model context is made of, split into the six
 * parts a reader can act on — system prompt, tool definitions, user messages, model messages,
 * tool requests, tool results — plus the tools whose call traffic occupies the most of it, and
 * the files the three file tools spent the most of it on.
 *
 * The basis is **one Trace shard**. A shard is one complete model context by construction: the
 * writer rotates on compaction and opens the new file with `session_meta` followed by
 * `tool_list_ready`, and Session resumption keeps appending to the shard it left off in. So a
 * Session's newest shard holds exactly the messages the model still sees. The one exception is
 * a shard whose context is closed — by a completed `compaction_end`, or by a model switch whose
 * `session_update` is still pending — while the next one has not been written yet (rotation is
 * deferred until the next context's first write), so the composition describes what was left
 * behind rather than what the model now carries. `contextClosed` reports it; the rule is the
 * same one Trace replay applies to decide it must replay nothing.
 *
 * Sizes come from the character heuristic core already applies to request inputs
 * (`approximateMessagesTokens`: ASCII at ~4 characters per token, wide characters at 1, a flat
 * allowance per image), not from a tokenizer — this project ships none, and occupancy itself is
 * read off the provider's `token_usage`. Every figure here is therefore an estimate; what it is
 * good for is **shares**, which is what its consumers spend it on.
 */
import os from "node:os";
import path from "node:path";
import {
  DEFAULT_MAX_CONTEXT_LENGTH,
  MARKER_TAGS,
  RETAINED_SLICE_PREFIX,
  approximateMessagesTokens,
  approximateTokens,
  closingCompaction,
  effectiveMaxContextLength,
  extractRetainedSliceTrailer,
  isEventMessage,
  pendingModel,
  resumeTrace,
  startsWithMarker,
} from "@prismshadow/penguin-core";
import type {
  AmspRecord,
  RequestBeginPayload,
  SessionMetaPayload,
  ToolCallOutputPayload,
  ToolCallPayload,
  ToolListReadyPayload,
} from "@prismshadow/penguin-core";
import type { ContextFileShare, SessionContextParts } from "./trace.js";

export interface BuildContextBreakdownOptions {
  sessionId?: string;
  shardIndex?: number;
  readPredecessorShard?: (shardIndex: number) => string | null;
}

/** How many entries each ranking — tools, files — names before the tail is dropped. */
const RANKING_SIZE = 5;

/**
 * The file tools, each by the op a call of it counts as. A Map, not an object literal: the key
 * is a tool name off the wire, and a model that hallucinates a call to `toString` would find
 * `Object.prototype`'s member through an index signature.
 */
const FILE_TOOL_OPS = new Map<string, keyof ContextFileShare["ops"]>([
  ["read_file", "read"],
  ["edit_file", "edit"],
  ["write_file", "write"],
]);

/** The answer for a Session with no Trace yet: measured as empty, not unknown. */
export function emptyContextBreakdown(): SessionContextParts {
  return {
    systemPrompt: 0,
    toolDefs: 0,
    userMessages: 0,
    assistantMessages: 0,
    toolRequests: 0,
    toolResults: 0,
    total: 0,
    topTools: [],
    topFiles: [],
    contextClosed: false,
  };
}

function bump(per: Map<string, number>, name: string, tokens: number): void {
  per.set(name, (per.get(name) ?? 0) + tokens);
}

type FileRow = Pick<ContextFileShare, "tokens" | "ops">;

function fileRow(per: Map<string, FileRow>, file: string): FileRow {
  let row = per.get(file);
  if (row === undefined) {
    row = { tokens: 0, ops: { read: 0, edit: 0, write: 0 } };
    per.set(file, row);
  }
  return row;
}

/**
 * The file a file-tool call names, spelled the way the ranking shows it — or null when the call
 * carries no usable `file_path` (arguments that never became valid JSON, a missing, empty or
 * non-string value), which is a call the tool itself refused.
 *
 * The argument is resolved the way the file tools resolve it, against the Workspace, so `a.ts`,
 * `./a.ts` and `<workspace>/a.ts` are one file and one row. A file inside the Workspace is
 * shown relative to it; anything else is absolute, with the home directory shortened to `~`.
 * Without a Workspace to resolve against (a shard with no `session_meta`), a relative path is
 * shown as written.
 */
function fileDisplayPath(argumentsJson: string, workspace: string | undefined): string | null {
  let args: unknown;
  try {
    args = JSON.parse(argumentsJson);
  } catch {
    return null;
  }
  const filePath =
    typeof args === "object" && args !== null
      ? (args as Record<string, unknown>)["file_path"]
      : undefined;
  if (typeof filePath !== "string" || filePath.length === 0) return null;
  if (workspace === undefined) {
    return path.isAbsolute(filePath)
      ? shortenHome(path.normalize(filePath))
      : path.normalize(filePath);
  }
  const absolute = path.resolve(workspace, filePath);
  const rel = path.relative(workspace, absolute);
  return isInside(rel) ? rel : shortenHome(absolute);
}

/** `~` for the home directory, the way a shell prints a path under it. */
function shortenHome(absolute: string): string {
  const home = os.homedir();
  if (home === "") return absolute;
  const rel = path.relative(home, absolute);
  return isInside(rel) ? `~${path.sep}${rel}` : absolute;
}

/** True when a `path.relative` result stays under its base: not the base itself, not above it, not on another drive. */
function isInside(rel: string): boolean {
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/**
 * True when this shard's context is closed — the same test Trace replay uses (spec replay rule
 * 1): its last `compaction_end` is `completed`, or its last model-naming `session_update` is
 * still pending, with no `request_begin` after it. The next context's first message opens the
 * next shard; what the Session writes itself (Task records, a stop hook's record, the
 * `session_update`) never opens a file, so it lands here, behind the closing point.
 */
function contextIsClosed(messages: readonly AmspRecord[]): boolean {
  return (
    closingCompaction(messages as AmspRecord[]) !== undefined ||
    pendingModel(messages as AmspRecord[]) !== undefined
  );
}

const INTERRUPTED_TOOL_PLACEHOLDER = "[tool_call interrupted before output was recorded]";

/**
 * Extracts referenced predecessor shard indices (`<= 4`) from a verified `sender: "harness"`
 * shard-head opening carrying `Retained context slice:`, returning `[]` when none is present.
 */
export function extractReferencedPredecessorIndices(messages: readonly AmspRecord[]): number[] {
  for (const msg of messages) {
    if (msg.origin && msg.origin.length > 0) continue;
    if (isEventMessage(msg)) {
      if ((msg.payload as { type?: string }).type === "request_begin") break;
      continue;
    }
    if (msg.type !== "model_msg") continue;
    const p = msg.payload as { type?: string; role?: string; text?: string; sender?: string };
    if (p.role !== "user" || p.type === "tool_call_output") continue;
    if (p.type === "text" && p.sender === "harness" && typeof p.text === "string") {
      if (!p.text.includes(RETAINED_SLICE_PREFIX)) return [];
      const parsed = extractRetainedSliceTrailer(p.text);
      if (parsed.malformed || parsed.segments.length === 0) return [];
      return [...new Set(parsed.segments.map((s) => s.shardIndex))];
    }
    break;
  }
  return [];
}

function shouldUseProjectedSequence(messages: readonly AmspRecord[]): boolean {
  if (contextIsClosed(messages)) return false;
  let inRequest = false;
  let inCompaction = false;
  let sawOrdinaryRequestBegin = false;
  let sawHarnessHeadOpening = false;
  let checkedFirstUser = false;

  for (const msg of messages) {
    if (msg.origin && msg.origin.length > 0) continue;
    if (msg.type === "event_msg") {
      const t = (msg.payload as { type?: string }).type;
      if (t === "compaction_begin") {
        inCompaction = true;
        inRequest = false;
      } else if (t === "compaction_end") {
        inCompaction = false;
        inRequest = false;
      } else if (t === "request_begin") {
        inRequest = true;
        if (!inCompaction) sawOrdinaryRequestBegin = true;
      } else if (t === "request_end") {
        inRequest = false;
      }
      continue;
    }
    if (msg.type === "model_msg" && !inCompaction) {
      const p = msg.payload as { type?: string; role?: string; text?: string; sender?: string };
      if (
        !inRequest &&
        (p.role === "assistant" ||
          p.type === "thinking" ||
          p.type === "inline_thinking" ||
          p.type === "tool_call")
      ) {
        // Synthetic test array without request_begin/request_end brackets: use linear walk.
        return false;
      }
      if (!sawOrdinaryRequestBegin && !checkedFirstUser && p.role === "user" && p.type === "text") {
        checkedFirstUser = true;
        if (
          p.sender === "harness" &&
          typeof p.text === "string" &&
          (startsWithMarker(p.text, MARKER_TAGS.contextSummary) ||
            startsWithMarker(p.text, MARKER_TAGS.modelSwitchFrom))
        ) {
          sawHarnessHeadOpening = true;
        }
      }
    }
  }
  return sawOrdinaryRequestBegin || sawHarnessHeadOpening;
}

function openingIndicatesDegraded(messages: readonly AmspRecord[]): boolean {
  for (const msg of messages) {
    if (msg.origin && msg.origin.length > 0) continue;
    if (msg.type === "event_msg") {
      if ((msg.payload as { type?: string }).type === "request_begin") break;
      continue;
    }
    if (msg.type !== "model_msg") continue;
    const p = msg.payload as { type?: string; role?: string; text?: string };
    if (p.role !== "user" || p.type === "tool_call_output") continue;
    if (p.type === "text" && typeof p.text === "string") {
      if (startsWithMarker(p.text, MARKER_TAGS.modelSwitchFrom)) return true;
      if (
        p.text.includes("retained shard segment(s) unavailable during recovery]") ||
        p.text.includes("[closure checkpoint unavailable during import]")
      ) {
        return true;
      }
    }
    break;
  }
  return false;
}

function accumulatePayloadMessages(
  payloadSeq: readonly AmspRecord[],
  workspace: string | undefined,
  out: SessionContextParts,
): void {
  const perTool = new Map<string, number>();
  const callName = new Map<string, string>();
  const perFile = new Map<string, FileRow>();
  const callFile = new Map<string, string>();

  for (const msg of payloadSeq) {
    if (msg.type !== "model_msg") continue;
    const p = msg.payload as { type?: string; role?: string; text?: string };
    // Skip synthetic in-memory continuation bridge `[context continued]` if ever present.
    if (
      p.type === "text" &&
      p.role === "user" &&
      (msg.payload as { sender?: string }).sender === "harness" &&
      p.text === "[context continued]"
    ) {
      continue;
    }
    const size = approximateMessagesTokens([msg]);
    switch (p.type) {
      case "text":
      case "image_url":
      case "inline_data":
        if (p.role === "assistant") out.assistantMessages += size;
        else out.userMessages += size;
        break;
      case "thinking":
      case "inline_thinking":
        out.assistantMessages += size;
        break;
      case "tool_call": {
        const tc = p as unknown as ToolCallPayload;
        out.toolRequests += size;
        callName.set(tc.tool_call_id, tc.name);
        bump(perTool, tc.name, size);
        const op = FILE_TOOL_OPS.get(tc.name);
        if (op !== undefined) {
          const file = fileDisplayPath(tc.arguments, workspace);
          if (file !== null) {
            callFile.set(tc.tool_call_id, file);
            const row = fileRow(perFile, file);
            row.tokens += size;
            row.ops[op] += 1;
          }
        }
        break;
      }
      case "tool_call_output": {
        const result = p as unknown as ToolCallOutputPayload;
        out.toolResults += size;
        const name = callName.get(result.tool_call_id);
        if (name !== undefined) bump(perTool, name, size);
        const file = callFile.get(result.tool_call_id);
        if (file !== undefined) fileRow(perFile, file).tokens += size;
        break;
      }
    }
  }

  out.topTools = [...perTool]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, RANKING_SIZE)
    .map(([name, tokens]) => ({ name, tokens }));
  out.topFiles = [...perFile]
    .sort((a, b) => b[1].tokens - a[1].tokens || a[0].localeCompare(b[0]))
    .slice(0, RANKING_SIZE)
    .map(([file, row]) => ({ path: file, tokens: row.tokens, ops: row.ops }));
}

function computePostMeasurementMaskDelta(
  messages: readonly AmspRecord[],
  opts: BuildContextBreakdownOptions | undefined,
  currentHistoryTokens: number,
): number {
  let lastCompletedEndIdx = -1;
  let inCompaction = false;
  let currentIsolated = false;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!;
    if (m.origin && m.origin.length > 0) continue;
    if (m.type !== "event_msg") continue;
    const p = m.payload as { type?: string; status?: string; isolated?: boolean };
    if (p.type === "compaction_begin") inCompaction = true;
    else if (p.type === "compaction_end") inCompaction = false;
    else if (p.type === "request_begin") currentIsolated = p.isolated === true;
    else if (
      p.type === "request_end" &&
      !inCompaction &&
      !currentIsolated &&
      p.status === "completed"
    ) {
      lastCompletedEndIdx = i;
    }
  }
  if (lastCompletedEndIdx < 0) return 0;

  let hasTrailingMasks = false;
  for (let i = lastCompletedEndIdx + 1; i < messages.length; i++) {
    const m = messages[i]!;
    if (m.origin && m.origin.length > 0) continue;
    if (m.type !== "event_msg") continue;
    const p = m.payload as Partial<RequestBeginPayload>;
    if (
      p.type === "request_begin" &&
      p.isolated !== true &&
      ((p.masked_slots?.length ?? 0) > 0 || (p.stripped_image_slots?.length ?? 0) > 0)
    ) {
      hasTrailingMasks = true;
      break;
    }
  }
  if (!hasTrailingMasks) return 0;

  const atLastMeasurement = resumeTrace(messages.slice(0, lastCompletedEndIdx + 1), {
    ...(opts?.sessionId !== undefined ? { sessionId: opts.sessionId } : {}),
    ...(opts?.shardIndex !== undefined ? { shardIndex: opts.shardIndex } : {}),
    ...(opts?.readPredecessorShard !== undefined
      ? { readPredecessorShard: opts.readPredecessorShard }
      : {}),
  });
  const priorHistoryTokens = approximateMessagesTokens(atLastMeasurement.history);
  return Math.max(0, priorHistoryTokens - currentHistoryTokens);
}

/** Composition of the context held by one Trace shard's messages (and any referenced retained slice). */
export function buildContextBreakdown(
  messages: AmspRecord[],
  opts?: BuildContextBreakdownOptions,
): SessionContextParts {
  const out = emptyContextBreakdown();
  let workspace: string | undefined;

  for (const msg of messages) {
    if (msg.origin && msg.origin.length > 0) continue;
    if (msg.type === "session_meta") {
      const meta = msg.payload as SessionMetaPayload;
      out.systemPrompt = approximateTokens(meta.system_prompt ?? "");
      workspace = meta.workspace || undefined;
    } else if (msg.type === "event_msg") {
      const p = msg.payload as { type?: string };
      if (p.type === "tool_list_ready") {
        const tools = (p as unknown as ToolListReadyPayload).tools ?? [];
        out.toolDefs = tools.reduce((n, t) => n + approximateTokens(JSON.stringify(t)), 0);
      }
    }
  }

  if (shouldUseProjectedSequence(messages)) {
    const resumed = resumeTrace(messages, {
      ...(opts?.sessionId !== undefined ? { sessionId: opts.sessionId } : {}),
      ...(opts?.shardIndex !== undefined ? { shardIndex: opts.shardIndex } : {}),
      ...(opts?.readPredecessorShard !== undefined
        ? { readPredecessorShard: opts.readPredecessorShard }
        : {}),
    });
    const pendingInput = resumed.carryOver.filter((m) => {
      const p = m.payload as { type?: string; output?: string };
      return !(p.type === "tool_call_output" && p.output === INTERRUPTED_TOOL_PLACEHOLDER);
    });
    const projectedSequence: AmspRecord[] = [...resumed.history, ...pendingInput];
    accumulatePayloadMessages(projectedSequence, workspace, out);
    out.total =
      out.systemPrompt +
      out.toolDefs +
      out.userMessages +
      out.assistantMessages +
      out.toolRequests +
      out.toolResults;
    out.contextClosed = false;

    if (resumed.lastRequestTotal > 0) {
      const currentHistoryTokens = approximateMessagesTokens(resumed.history);
      const maskDelta = computePostMeasurementMaskDelta(messages, opts, currentHistoryTokens);
      const pendingTokens = approximateMessagesTokens(pendingInput);
      out.estimatedOccupancy = Math.max(0, resumed.lastRequestTotal - maskDelta + pendingTokens);
    } else {
      out.estimatedOccupancy = out.total;
    }

    if (resumed.compactionDegraded || openingIndicatesDegraded(messages)) {
      out.compactionDegraded = true;
    }
    return out;
  }

  /** name -> its calls plus their results; the definition is the `toolDefs` part, not a tool's own share. */
  const perTool = new Map<string, number>();
  /** tool_call_id -> tool name, so a result can be attributed to the tool that produced it. */
  const callName = new Map<string, string>();
  /** display path -> its file-tool calls plus their results, and how many calls of each kind. */
  const perFile = new Map<string, FileRow>();
  /** tool_call_id -> the file its call named, so a file tool's result reaches the same row. */
  const callFile = new Map<string, string>();
  let compacting = false;

  for (const msg of messages) {
    if (msg.type === "session_meta") {
      continue;
    }
    const p = msg.payload as { type?: string; role?: string };
    if (msg.type === "event_msg") {
      if (p.type === "compaction_begin") {
        compacting = true;
      } else if (p.type === "compaction_end") {
        compacting = false;
      }
      continue;
    }
    if (compacting) continue;

    const size = approximateMessagesTokens([msg]);
    switch (p.type) {
      case "text":
      case "image_url":
      case "inline_data":
        if (p.role === "assistant") out.assistantMessages += size;
        else out.userMessages += size;
        break;
      case "thinking":
      case "inline_thinking":
        out.assistantMessages += size;
        break;
      case "tool_call": {
        const tc = p as unknown as ToolCallPayload;
        out.toolRequests += size;
        callName.set(tc.tool_call_id, tc.name);
        bump(perTool, tc.name, size);
        const op = FILE_TOOL_OPS.get(tc.name);
        if (op !== undefined) {
          const file = fileDisplayPath(tc.arguments, workspace);
          if (file !== null) {
            callFile.set(tc.tool_call_id, file);
            const row = fileRow(perFile, file);
            row.tokens += size;
            row.ops[op] += 1;
          }
        }
        break;
      }
      case "tool_call_output": {
        const result = p as unknown as ToolCallOutputPayload;
        out.toolResults += size;
        const name = callName.get(result.tool_call_id);
        if (name !== undefined) bump(perTool, name, size);
        const file = callFile.get(result.tool_call_id);
        if (file !== undefined) fileRow(perFile, file).tokens += size;
        break;
      }
    }
  }

  out.total =
    out.systemPrompt +
    out.toolDefs +
    out.userMessages +
    out.assistantMessages +
    out.toolRequests +
    out.toolResults;
  out.topTools = [...perTool]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, RANKING_SIZE)
    .map(([name, tokens]) => ({ name, tokens }));
  out.topFiles = [...perFile]
    .sort((a, b) => b[1].tokens - a[1].tokens || a[0].localeCompare(b[0]))
    .slice(0, RANKING_SIZE)
    .map(([file, row]) => ({ path: file, tokens: row.tokens, ops: row.ops }));
  out.contextClosed = contextIsClosed(messages);
  if (!out.contextClosed && messages.length > 0) {
    out.estimatedOccupancy = out.total;
  }
  if (openingIndicatesDegraded(messages)) {
    out.compactionDegraded = true;
  }
  return out;
}

/**
 * Where compaction will fire for a Session, in tokens of occupancy — the Agent's configured
 * `compaction.max_context_length` (its seeded default when unset) capped by what the model's
 * context window leaves room for, which is the same derivation the Agent applies when it builds a
 * Session's compaction settings.
 *
 * Null means "nothing to mark on a gauge that runs to the window": compaction switched off
 * (`<= 0`), or a threshold at or past the window itself — which is what an implausibly small
 * `context_window` produces, since the derivation then reasons from the assumed default window
 * instead of the configured one.
 */
export function compactionThresholdFor(
  configured: number | undefined,
  contextWindow: number | undefined,
): number | null {
  const threshold = effectiveMaxContextLength(
    configured ?? DEFAULT_MAX_CONTEXT_LENGTH,
    contextWindow,
  );
  if (threshold <= 0) return null;
  return contextWindow !== undefined && threshold >= contextWindow ? null : threshold;
}
