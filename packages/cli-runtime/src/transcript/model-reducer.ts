/**
 * Cohesive reducer for AMSP `model_msg` records (streaming `partial_*` + complete payloads),
 * tool call/output pairing, bounded output retention, approval seeding, and stream settlement.
 */
import type {
  AmspRecord,
  ApprovalDecision,
  ImageUrlPayload,
  ModelMessage,
  ModelPayload,
  PartialTextPayload,
  PartialThinkingPayload,
  PartialToolCallOutputPayload,
  PartialToolCallPayload,
  TextPayload,
  ThinkingPayload,
  ToolCallOutputPayload,
  ToolCallPayload,
} from "@prismshadow/penguin-core";
import {
  parseBackgroundTaskDoneMessage,
  parseInPlaceModelSwitch,
  parseUserSteeringText,
} from "@prismshadow/penguin-core";
import type { ApprovalReason } from "@prismshadow/penguin-server/api";
import { toFallbackMarkdown } from "@prismshadow/a2ui";

import { A2uiStreamFilter } from "../a2ui-stream.js";
import { renderPartialToolCall } from "../tool-render.js";
import { DIFF_OUTPUT_TOOLS, callTag, isContextSummaryOpening, parseTimestampMs } from "./shared.js";
import { nextScopeEntryId, removeScopeEntry, type TranscriptScope } from "./state.js";
import { advanceTurnServerTime, noteTurnActivity, noteUserTurnInput } from "./turn-timing.js";
import {
  IMAGE_PLACEHOLDER,
  StreamingToolOutput,
  boundToolOutputText,
  placeholderImages,
  sanitizeImageUrl,
  type BoundedToolOutput,
} from "./tool-output.js";
import type {
  AssistantTextEntry,
  ThinkingEntry,
  ToolCallEntry,
  UserSteeringEntry,
} from "./types.js";

/** Final single-line preview for a settled tool call. */
export function finalToolPreview(name: string, argsJson: string): string {
  const preview = renderPartialToolCall(name, argsJson, { final: true });
  if (preview !== null) return preview;
  return argsJson ? `${name} ${argsJson}`.trim() : name;
}

/** Applies a bounded output snapshot onto a `ToolCallEntry`. */
function applyBoundedOutput(entry: ToolCallEntry, bounded: BoundedToolOutput): void {
  entry.output = bounded.text;
  entry.outputTruncated = bounded.truncated;
  if (bounded.truncated) {
    entry.outputTotalChars = bounded.totalChars;
    entry.outputOmittedChars = bounded.omittedChars;
    entry.outputTotalLines = bounded.totalLines;
    if (bounded.retainedHeadLines !== undefined) {
      entry.outputHeadLines = bounded.retainedHeadLines;
    } else {
      delete entry.outputHeadLines;
    }
  } else {
    delete entry.outputTotalChars;
    delete entry.outputOmittedChars;
    delete entry.outputTotalLines;
    delete entry.outputHeadLines;
  }
}

/** Reduces one `model_msg` record into `scope` (handling compaction spans and visibility cutoffs). */
export function reduceModelMessage(
  scope: TranscriptScope,
  msg: ModelMessage,
  opts: { visible: boolean; replay?: boolean },
): void {
  const p = msg.payload;
  const atMs = parseTimestampMs(msg.timestamp);
  const nowMs = Date.now();
  const replay = opts.replay === true;

  // Compaction-internal model messages stay off the main timeline (draft text/thinking updates
  // the open CompactionEntry so TUI compaction banners can show live progress).
  if (scope.compactionSpans.isActive()) {
    advanceTurnServerTime(scope.turn, atMs, nowMs);
    reduceCompactionModel(scope, p);
    return;
  }

  noteSpeedDelta(scope, p, atMs);

  const opening = scope.compactionSpans.consumeOpening();

  // Even before a `--tail` cutoff, remember tool names and turn timing so post-cutoff entries stay accurate.
  if (!opts.visible) {
    if (p.type === "tool_call" && p.name) {
      scope.toolNames.set(p.tool_call_id, p.name);
    }
    if (p.type === "text" && p.role === "user") {
      if (
        (opening && isContextSummaryOpening(p.text)) ||
        parseUserSteeringText(p.text) !== null ||
        parseBackgroundTaskDoneMessage(p.text) !== null
      ) {
        advanceTurnServerTime(scope.turn, atMs, nowMs);
      } else if (
        scope.isNested ||
        parseInPlaceModelSwitch(p.text, scope.sessionMeta.sessionId) === null
      ) {
        noteUserTurnInput(scope, atMs, nowMs, p.sender === "harness");
      }
    } else if (p.type === "image_url") {
      noteUserTurnInput(scope, atMs, nowMs, false);
    } else if (p.type !== "inline_data" && p.type !== "inline_thinking") {
      noteTurnActivity(scope, atMs, nowMs);
    }
    return;
  }

  // Any non-image model record closes the open steering image window.
  if (p.type !== "image_url") scope.openSteering = null;

  switch (p.type) {
    case "partial_text":
      noteTurnActivity(scope, atMs, nowMs);
      handlePartialText(scope, p, atMs);
      return;
    case "partial_thinking":
      noteTurnActivity(scope, atMs, nowMs);
      handlePartialThinking(scope, p, atMs);
      return;
    case "partial_tool_call":
      noteTurnActivity(scope, atMs, nowMs);
      handlePartialToolCall(scope, p, atMs, replay);
      return;
    case "partial_tool_call_output":
      noteTurnActivity(scope, atMs, nowMs);
      handlePartialToolOutput(scope, p, atMs, replay);
      return;
    case "text":
      handleCompleteText(scope, p, opening, atMs, nowMs);
      return;
    case "image_url":
      handleImageUrl(scope, p, atMs, nowMs);
      return;
    case "thinking":
      noteTurnActivity(scope, atMs, nowMs);
      handleCompleteThinking(scope, p, atMs);
      return;
    case "tool_call":
      noteTurnActivity(scope, atMs, nowMs);
      handleCompleteToolCall(scope, p, atMs, replay);
      return;
    case "tool_call_output":
      noteTurnActivity(scope, atMs, nowMs);
      handleCompleteToolOutput(scope, p, atMs, replay);
      return;
    default:
      // inline_data / inline_thinking: not rendered as standalone entries.
      return;
  }
}

function noteSpeedDelta(scope: TranscriptScope, p: ModelPayload, atMs: number | undefined): void {
  if (scope.isNested || scope.usage.isCompacting) return;
  if (p.type === "partial_text") {
    if (p.event_type !== "stop" && p.text.length > 0) scope.speed.onDelta(atMs, p.text);
  } else if (p.type === "partial_thinking") {
    if (p.event_type !== "stop" && p.thinking.length > 0) scope.speed.onDelta(atMs, p.thinking);
  } else if (p.type === "partial_tool_call") {
    if (p.event_type !== "stop" && p.arguments.length > 0) scope.speed.onDelta(atMs, p.arguments);
  } else if (p.type === "tool_call") {
    scope.speed.onToolCall(p.tool_call_id, atMs);
  }
}

function reduceCompactionModel(scope: TranscriptScope, p: ModelPayload): void {
  if (!scope.openCompaction) return;
  switch (p.type) {
    case "partial_text":
      if (p.event_type !== "stop" && p.text) {
        scope.openCompaction.summaryText = (scope.openCompaction.summaryText ?? "") + p.text;
      }
      return;
    case "text":
      if (p.role === "assistant" && p.text) scope.openCompaction.summaryText = p.text;
      return;
    case "partial_thinking":
      if (p.event_type !== "stop" && p.thinking) {
        scope.openCompaction.thinkingText = (scope.openCompaction.thinkingText ?? "") + p.thinking;
      }
      return;
    case "thinking":
      if (p.thinking) scope.openCompaction.thinkingText = p.thinking;
      return;
    default:
      return;
  }
}

function handlePartialText(
  scope: TranscriptScope,
  p: PartialTextPayload,
  atMs: number | undefined,
): void {
  if (p.event_type === "stop") {
    if (scope.openText) {
      if (scope.openTextFilter) {
        scope.openText.displayText += scope.openTextFilter.flush();
        scope.openTextFilter = null;
      }
      scope.openText.streaming = false;
      scope.pendingText = scope.openText;
      scope.openText = null;
    }
    return;
  }

  if (p.event_type === "start" && scope.openText) {
    if (scope.openTextFilter) {
      scope.openText.displayText += scope.openTextFilter.flush();
      scope.openTextFilter = null;
    }
    scope.openText.streaming = false;
    scope.openText = null;
  }

  if (!scope.openText) {
    scope.pendingText = null;
    const entry: AssistantTextEntry = {
      kind: "assistant_text",
      id: nextScopeEntryId(scope),
      text: "",
      displayText: "",
      streaming: true,
      ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
      ...(atMs !== undefined ? { atMs } : {}),
    };
    scope.entries.push(entry);
    scope.openText = entry;
    scope.openTextFilter = new A2uiStreamFilter();
  }

  if (p.text) {
    scope.openText.text += p.text;
    scope.openText.displayText += scope.openTextFilter!.push(p.text);
  }
}

function handleCompleteText(
  scope: TranscriptScope,
  p: TextPayload,
  opening: boolean,
  atMs: number | undefined,
  nowMs: number,
): void {
  if (p.role === "user") {
    if (opening && isContextSummaryOpening(p.text)) {
      advanceTurnServerTime(scope.turn, atMs, nowMs);
      return;
    }

    if (!scope.isNested) {
      const handover = parseInPlaceModelSwitch(p.text, scope.sessionMeta.sessionId);
      if (handover !== null) {
        scope.entries.push({
          kind: "model_switch",
          id: nextScopeEntryId(scope),
          ...(handover.tracePath !== undefined ? { tracePath: handover.tracePath } : {}),
          ...(handover.prevProvider !== undefined ? { prevProvider: handover.prevProvider } : {}),
          ...(handover.prevModelId !== undefined ? { prevModelId: handover.prevModelId } : {}),
          ...(atMs !== undefined ? { atMs } : {}),
        });
        return;
      }
    }

    const steering = parseUserSteeringText(p.text);
    if (steering !== null) {
      advanceTurnServerTime(scope.turn, atMs, nowMs);
      const entry: UserSteeringEntry = {
        kind: "user_steering",
        id: nextScopeEntryId(scope),
        text: steering,
        ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
        ...(atMs !== undefined ? { atMs } : {}),
      };
      scope.entries.push(entry);
      scope.openSteering = entry;
      return;
    }

    const bg = parseBackgroundTaskDoneMessage(p.text);
    if (bg !== null) {
      advanceTurnServerTime(scope.turn, atMs, nowMs);
      scope.entries.push({
        kind: "background_notice",
        id: nextScopeEntryId(scope),
        done: bg.done,
        body: bg.rest,
        rawText: p.text,
        ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
        ...(atMs !== undefined ? { atMs } : {}),
      });
      return;
    }

    noteUserTurnInput(scope, atMs, nowMs, p.sender === "harness");
    scope.entries.push({
      kind: "user_text",
      id: nextScopeEntryId(scope),
      text: p.text,
      ...(p.sender !== undefined ? { sender: p.sender } : {}),
      ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
      ...(atMs !== undefined ? { atMs } : {}),
    });
    return;
  }

  noteTurnActivity(scope, atMs, nowMs);

  // Assistant text: converge into open/pending streaming entry if present.
  const target = scope.pendingText ?? scope.openText;
  if (target) {
    if (target === scope.openText) {
      scope.openText = null;
      scope.openTextFilter = null;
    }
    scope.pendingText = null;
    if (!p.text.trim()) {
      removeScopeEntry(scope, target);
      return;
    }
    target.text = p.text;
    target.displayText = toFallbackMarkdown(p.text);
    target.streaming = false;
    if (atMs !== undefined) target.atMs = atMs;
    return;
  }

  // Skip fidelity-only blank assistant records (e.g. Gemini thoughtSignature / GPT-5 phase).
  if (!p.text.trim()) return;

  scope.entries.push({
    kind: "assistant_text",
    id: nextScopeEntryId(scope),
    text: p.text,
    displayText: toFallbackMarkdown(p.text),
    streaming: false,
    ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
    ...(atMs !== undefined ? { atMs } : {}),
  });
}

function handleImageUrl(
  scope: TranscriptScope,
  p: ImageUrlPayload,
  atMs: number | undefined,
  nowMs: number,
): void {
  if (scope.openSteering) {
    advanceTurnServerTime(scope.turn, atMs, nowMs);
    const nextCount = (scope.openSteering.imageCount ?? 0) + 1;
    scope.openSteering.imageCount = nextCount;
    scope.openSteering.images = [...(scope.openSteering.images ?? []), IMAGE_PLACEHOLDER];
    return;
  }
  noteUserTurnInput(scope, atMs, nowMs, false);
  scope.entries.push({
    kind: "user_image",
    id: nextScopeEntryId(scope),
    imageUrl: sanitizeImageUrl(p.image_url),
    ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
    ...(atMs !== undefined ? { atMs } : {}),
  });
}

function handlePartialThinking(
  scope: TranscriptScope,
  p: PartialThinkingPayload,
  atMs: number | undefined,
): void {
  if (p.event_type === "stop") {
    if (scope.openThinking) {
      scope.openThinking.streaming = false;
      scope.pendingThinking = scope.openThinking;
      scope.openThinking = null;
    }
    return;
  }

  if (p.event_type === "start" && scope.openThinking) {
    scope.openThinking.streaming = false;
    scope.openThinking = null;
  }

  if (!scope.openThinking) {
    scope.pendingThinking = null;
    const entry: ThinkingEntry = {
      kind: "thinking",
      id: nextScopeEntryId(scope),
      text: "",
      streaming: true,
      ...(scope.sessionMeta.thinkingLevel !== undefined
        ? { level: scope.sessionMeta.thinkingLevel }
        : {}),
      ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
      ...(atMs !== undefined ? { startedAtMs: atMs } : {}),
    };
    scope.entries.push(entry);
    scope.openThinking = entry;
  }

  if (p.thinking) scope.openThinking.text += p.thinking;
}

function handleCompleteThinking(
  scope: TranscriptScope,
  p: ThinkingPayload,
  atMs: number | undefined,
): void {
  const started = parseTimestampMs(p.started_at);
  const target = scope.pendingThinking ?? scope.openThinking;
  if (target) {
    if (target === scope.openThinking) scope.openThinking = null;
    scope.pendingThinking = null;
    if (!p.thinking.trim()) {
      removeScopeEntry(scope, target);
      return;
    }
    target.text = p.thinking;
    target.streaming = false;
    if (started !== undefined) target.startedAtMs = started;
    if (atMs !== undefined) {
      target.completedAtMs = atMs;
      if (target.startedAtMs !== undefined) {
        target.durationMs = Math.max(0, atMs - target.startedAtMs);
      }
    }
    return;
  }

  // Skip fidelity-only blank thinking records (e.g. encrypted reasoning).
  if (!p.thinking.trim()) return;

  const entry: ThinkingEntry = {
    kind: "thinking",
    id: nextScopeEntryId(scope),
    text: p.thinking,
    streaming: false,
    ...(scope.sessionMeta.thinkingLevel !== undefined
      ? { level: scope.sessionMeta.thinkingLevel }
      : {}),
    ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
    ...(started !== undefined ? { startedAtMs: started } : {}),
    ...(atMs !== undefined ? { completedAtMs: atMs } : {}),
  };
  if (entry.startedAtMs !== undefined && entry.completedAtMs !== undefined) {
    entry.durationMs = Math.max(0, entry.completedAtMs - entry.startedAtMs);
  }
  scope.entries.push(entry);
}

function createToolCallEntry(
  scope: TranscriptScope,
  toolCallId: string,
  name: string,
  argumentsText: string,
  startedAtMs?: number,
  replay = false,
): ToolCallEntry {
  const entry: ToolCallEntry = {
    kind: "tool_call",
    id: nextScopeEntryId(scope),
    toolCallId,
    tag: callTag(toolCallId, scope.originPrefix),
    ...(scope.originPrefix !== undefined ? { origin: scope.originPrefix } : {}),
    name,
    argumentsText,
    preview: argumentsText ? finalToolPreview(name, argumentsText) : null,
    callStreaming: false,
    callComplete: false,
    output: "",
    outputTruncated: false,
    imageCount: 0,
    outputStreaming: false,
    outputComplete: false,
    isDiffOutput: DIFF_OUTPUT_TOOLS.has(name),
    approvalPending: false,
    ...(startedAtMs !== undefined ? { startedAtMs } : {}),
  };
  const pendingDecision = scope.pendingDecisions.get(toolCallId);
  if (pendingDecision !== undefined) {
    entry.decision = pendingDecision.decision;
    if (pendingDecision.decision === "allow" && pendingDecision.atMs !== undefined) {
      entry.approvedAtMs = pendingDecision.atMs;
    }
    scope.pendingDecisions.delete(toolCallId);
  }
  scope.entries.push(entry);
  scope.toolCalls.set(toolCallId, entry);
  scope.toolMetrics.syncEntry(entry, { replay });
  if (pendingDecision !== undefined) {
    scope.toolMetrics.onApprovalDecision(entry, pendingDecision.decision, pendingDecision.atMs, {
      replay,
    });
  }
  return entry;
}

function handlePartialToolCall(
  scope: TranscriptScope,
  p: PartialToolCallPayload,
  atMs: number | undefined,
  replay: boolean,
): void {
  if (scope.seededByApproval.has(p.tool_call_id)) return;

  let entry = scope.toolCalls.get(p.tool_call_id);
  if (entry?.callComplete) {
    if (!entry.outputComplete) return;
    entry = undefined; // legacy provider reusing tool_call_id for a fresh call
  }

  if (!entry) {
    if (p.event_type === "stop") return;
    entry = createToolCallEntry(scope, p.tool_call_id, p.name, "", atMs, replay);
    entry.callStreaming = true;
  }

  if (p.name) {
    entry.name = p.name;
    entry.isDiffOutput = DIFF_OUTPUT_TOOLS.has(p.name);
    scope.toolNames.set(p.tool_call_id, p.name);
  }
  if (p.arguments) entry.argumentsText += p.arguments;
  scope.toolMetrics.syncEntry(entry, { replay });

  if (p.event_type === "stop") {
    entry.callStreaming = false;
    if (entry.argumentsText || entry.name) {
      entry.preview = finalToolPreview(entry.name, entry.argumentsText);
    }
    return;
  }

  if (entry.argumentsText) {
    entry.preview = renderPartialToolCall(entry.name, entry.argumentsText, {
      expectDescription: scope.describedTools.has(entry.name),
    });
  }
}

function handleCompleteToolCall(
  scope: TranscriptScope,
  p: ToolCallPayload,
  atMs: number | undefined,
  replay: boolean,
): void {
  scope.toolNames.set(p.tool_call_id, p.name);
  const wasSeeded = scope.seededByApproval.delete(p.tool_call_id);
  const existing = scope.toolCalls.get(p.tool_call_id);
  const canReuse =
    existing !== undefined &&
    (!existing.callComplete ||
      wasSeeded ||
      (!existing.outputComplete &&
        existing.name === p.name &&
        existing.argumentsText === p.arguments));

  let entry: ToolCallEntry;
  if (canReuse) {
    entry = existing;
    delete entry.outputOnly;
  } else {
    if (existing && !existing.outputComplete) {
      existing.outputComplete = true;
      existing.outputStreaming = false;
      existing.outputStatus ??= "aborted";
      scope.toolOutputBuffers.delete(p.tool_call_id);
      scope.toolMetrics.onCloseOpenStreams([existing], { clearScopeActivity: false });
    }
    entry = createToolCallEntry(scope, p.tool_call_id, p.name, p.arguments, atMs, replay);
  }

  entry.name = p.name;
  entry.argumentsText = p.arguments;
  entry.preview = finalToolPreview(p.name, p.arguments);
  entry.isDiffOutput = DIFF_OUTPUT_TOOLS.has(p.name);
  entry.callStreaming = false;
  entry.callComplete = true;
  const started = parseTimestampMs(p.started_at);
  if (started !== undefined) entry.startedAtMs = started;
  else if (entry.startedAtMs === undefined && atMs !== undefined) entry.startedAtMs = atMs;
  scope.toolMetrics.syncEntry(entry, { replay });
}

function handlePartialToolOutput(
  scope: TranscriptScope,
  p: PartialToolCallOutputPayload,
  atMs: number | undefined,
  replay: boolean,
): void {
  let entry = scope.toolCalls.get(p.tool_call_id);
  if (entry?.outputComplete) return; // late partial after complete output

  if (!entry) {
    if (p.event_type === "stop") return;
    const name = scope.toolNames.get(p.tool_call_id) ?? "";
    entry = createToolCallEntry(scope, p.tool_call_id, name, "", undefined, replay);
    entry.outputOnly = true;
  }

  scope.toolMetrics.onPartialOutput(entry, p.event_type, p.output ?? "", atMs, { replay });

  if (p.event_type === "stop") {
    entry.outputStreaming = false;
    scope.toolOutputBuffers.delete(p.tool_call_id);
    return;
  }

  entry.outputStreaming = true;
  if (p.output) {
    let buffer = scope.toolOutputBuffers.get(p.tool_call_id);
    if (!buffer) {
      buffer = new StreamingToolOutput(scope.maxToolOutputChars);
      scope.toolOutputBuffers.set(p.tool_call_id, buffer);
    }
    applyBoundedOutput(entry, buffer.push(p.output));
  }
  if (p.images && p.images.length > 0) {
    const img = placeholderImages(p.images);
    entry.imageCount = img.count;
    entry.images = img.placeholders;
  }
}

function handleCompleteToolOutput(
  scope: TranscriptScope,
  p: ToolCallOutputPayload,
  atMs: number | undefined,
  replay: boolean,
): void {
  let entry = scope.toolCalls.get(p.tool_call_id);
  if (entry?.outputComplete) return; // Deduplicate repeated terminal tool_call_output (e.g. reconnect replay).

  scope.toolOutputBuffers.delete(p.tool_call_id);
  if (!entry) {
    const name = scope.toolNames.get(p.tool_call_id) ?? "";
    entry = createToolCallEntry(scope, p.tool_call_id, name, "", undefined, replay);
    entry.outputOnly = true;
  }

  applyBoundedOutput(entry, boundToolOutputText(p.output, scope.maxToolOutputChars));
  if (p.images && p.images.length > 0) {
    const img = placeholderImages(p.images);
    entry.imageCount = img.count;
    entry.images = img.placeholders;
  }
  const status = p.status ?? "completed";
  entry.outputStreaming = false;
  entry.outputComplete = true;
  entry.approvalPending = false;
  entry.outputStatus = status;
  if (atMs !== undefined) {
    entry.completedAtMs = atMs;
    if (entry.startedAtMs !== undefined) {
      entry.durationMs = Math.max(0, atMs - entry.startedAtMs);
    }
  }
  scope.toolMetrics.onCompleteOutput(entry, {
    rawOutput: p.output,
    status,
    imageCount: entry.imageCount,
    ...(p.command !== undefined ? { command: p.command } : {}),
    ...(atMs !== undefined ? { atServerMs: atMs } : {}),
    replay,
  });
}

/** Seeds or updates a `ToolCallEntry` from an `approval_request` or early local decision. */
export function seedApprovalToolCall(
  scope: TranscriptScope,
  tc: AmspRecord<ToolCallPayload>,
  reason?: ApprovalReason,
): ToolCallEntry {
  const p = tc.payload;
  scope.toolNames.set(p.tool_call_id, p.name);
  let entry = scope.toolCalls.get(p.tool_call_id);
  if (!entry || entry.outputComplete) {
    entry = createToolCallEntry(
      scope,
      p.tool_call_id,
      p.name,
      p.arguments,
      parseTimestampMs(p.started_at) ?? parseTimestampMs(tc.timestamp),
    );
    scope.seededByApproval.add(p.tool_call_id);
  } else {
    entry.name = p.name;
    entry.argumentsText = p.arguments;
    entry.preview = finalToolPreview(p.name, p.arguments);
    entry.isDiffOutput = DIFF_OUTPUT_TOOLS.has(p.name);
    entry.callStreaming = false;
    if (!entry.callComplete) scope.seededByApproval.add(p.tool_call_id);
  }
  if (reason !== undefined) entry.approvalReason = reason;
  if (entry.decision === undefined) entry.approvalPending = true;
  scope.toolMetrics.syncEntry(entry);
  scope.toolMetrics.onApprovalPending(entry, entry.approvalPending);
  if (!scope.isNested && !scope.compactionSpans.isActive() && !scope.usage.isCompacting) {
    scope.speed.onToolCall(p.tool_call_id, parseTimestampMs(tc.timestamp));
  }
  return entry;
}

/** Records an approval decision on a `ToolCallEntry` (or stashes it if the call has not arrived yet). */
export function applyApprovalDecision(
  scope: TranscriptScope,
  toolCallId: string,
  decision: ApprovalDecision,
  atMs?: number,
  replay = false,
): void {
  const entry = scope.toolCalls.get(toolCallId);
  if (entry) {
    entry.decision = decision;
    entry.approvalPending = false;
    if (decision === "allow" && atMs !== undefined && entry.approvedAtMs === undefined) {
      entry.approvedAtMs = atMs;
    }
    scope.toolMetrics.onApprovalDecision(entry, decision, atMs, { replay });
  } else {
    scope.pendingDecisions.set(toolCallId, {
      decision,
      ...(atMs !== undefined ? { atMs } : {}),
    });
  }
}

/** Closes any open streaming text/thinking/tool entries on `abort`, `task_end`, `idle`, or `endTask`. */
export function closeOpenStreams(scope: TranscriptScope): void {
  if (scope.openText) {
    if (scope.openTextFilter) {
      scope.openText.displayText += scope.openTextFilter.flush();
      scope.openTextFilter = null;
    }
    scope.openText.streaming = false;
    scope.openText = null;
  }
  scope.pendingText = null;

  if (scope.openThinking) {
    scope.openThinking.streaming = false;
    scope.openThinking = null;
  }
  scope.pendingThinking = null;

  scope.toolOutputBuffers.clear();
  for (const entry of scope.toolCalls.values()) {
    if (entry.callStreaming) {
      entry.callStreaming = false;
      if (entry.argumentsText || entry.name) {
        entry.preview = finalToolPreview(entry.name, entry.argumentsText);
      }
    }
    const wasExecuting =
      entry.outputStreaming || entry.outputOnly === true || scope.toolMetrics.isExecuting(entry.id);
    if (entry.outputStreaming) entry.outputStreaming = false;
    if (!entry.outputComplete && (entry.callComplete || wasExecuting)) {
      entry.outputComplete = true;
      entry.outputStatus ??= "aborted";
    }
  }
  scope.toolMetrics.onCloseOpenStreams(scope.toolCalls.values());
}
