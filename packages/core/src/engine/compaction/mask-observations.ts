/**
 * Deterministic pre-summary tool-output pruning (`prune_tool_outputs`, Stage 1 of PRFC-0046).
 *
 * Replaces older oversized `tool_call_output` bodies (`>= 200` tokens by default) and superseded
 * byte-identical `read_file` views outside a protected recent token window with compact plain-text
 * placeholders referencing the Trace path, preserving original record timestamps for multi-shard
 * deduplication. Never runs during ordinary turns below compaction thresholds.
 */
import path from "node:path";
import { userText } from "@prismshadow/amsp/records";
import type { AmspRecord, ToolCallOutputPayload, ToolCallPayload } from "@prismshadow/amsp/records";
import { approximateMessagesTokens, approximateTokens } from "../../llm/context-limits.js";
import { DEFAULT_PRUNE_MIN_OUTPUT_TOKENS } from "../../state/compaction-config.js";
import type { ResolvedPruneToolOutputs } from "../../state/compaction-config.js";
import { cloneCanonicalTurn } from "./canonical-turns.js";
import type { CanonicalTurn } from "./types.js";

const IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".bmp",
  ".svg",
  ".ico",
]);

const TARGET_SUMMARY_KEYS = [
  "file_path",
  "path",
  "cmd",
  "command",
  "process_id",
  "subagent_id",
  "url",
  "query",
] as const;

function parseCallArgs(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function summarizeTargetFromCall(call: ToolCallPayload | undefined): string {
  if (!call) return "";
  const args = parseCallArgs(call.arguments);
  if (!args) return "";
  for (const key of TARGET_SUMMARY_KEYS) {
    const val = args[key];
    if (typeof val === "string" && val.trim().length > 0) {
      const oneLine = val.trim().replace(/\s+/g, " ");
      return oneLine.length > 80 ? `${oneLine.slice(0, 77)}...` : oneLine;
    }
  }
  return "";
}

/** PRFC-0046 deterministic pruned tool output placeholder. */
export function formatPrunedToolOutputText(
  toolName: string,
  targetSummary: string,
  charCount: number,
  traceRef: string,
): string {
  const targetPart = targetSummary ? ` ${targetSummary}` : "";
  return `[pruned tool output: ${toolName || "tool"}${targetPart} (${charCount} chars); see ${traceRef}]`;
}

/** PRFC-0046 stripped old image note when `prune_tool_outputs.strip_old_images` is enabled. */
export function formatStrippedImageText(traceRef: string): string {
  return `[image stripped during compaction; see ${traceRef}]`;
}

function isAlreadyPrunedOutput(output: string): boolean {
  return output.startsWith("[pruned tool output: ") && output.endsWith("]");
}

function isUserImageRecord(msg: AmspRecord): boolean {
  if (msg.type !== "model_msg") return false;
  const p = msg.payload as { type?: string; role?: string; mime_type?: string };
  if (p.role !== "user") return false;
  if (p.type === "image_url") return true;
  if (p.type === "inline_data" && typeof p.mime_type === "string") {
    return p.mime_type.startsWith("image/");
  }
  return false;
}

interface ParsedReadWindow {
  canonicalPath: string;
  startLine: number;
  endLine: number;
  lines: Map<number, string>;
}

const NUMBERED_LINE_RE = /^ {0,5}(\d+)\t(.*)$/;
const CONTINUATION_NOTE_RE =
  /^\[file has (?:more than )?\d+ lines(?: total)?; showing \d+-\d+ — call again with offset to continue\]$/;

/**
 * Parses a completed `read_file` output into its exact rendered `(lineNumber -> content)` map,
 * returning `null` whenever any truncation marker, image output, or non-numbered row is present.
 */
export function parseUntruncatedReadFileWindow(
  call: ToolCallPayload,
  output: ToolCallOutputPayload,
  workspaceDir: string,
): ParsedReadWindow | null {
  if ((output.status ?? "completed") !== "completed") return null;
  if (Array.isArray(output.images) && output.images.length > 0) return null;
  const args = parseCallArgs(call.arguments);
  if (!args || typeof args.file_path !== "string" || args.file_path.trim() === "") return null;
  // Exclude vision-described image reads (`prompt` argument or HTTP/image paths).
  if (args.prompt !== undefined) return null;
  const rawPath = args.file_path.trim();
  if (/^https?:\/\//i.test(rawPath)) return null;
  if (IMAGE_EXTENSIONS.has(path.extname(rawPath).toLowerCase())) return null;

  const text = output.output;
  if (
    text.includes("… [line truncated]") ||
    text.includes("(output limit reached)") ||
    text.includes("[output truncated:")
  ) {
    return null;
  }

  const rawLines = text.split("\n");
  let endIdx = rawLines.length;
  while (endIdx > 0) {
    const tail = rawLines[endIdx - 1]!;
    if (tail === "(file uses CRLF line endings)" || CONTINUATION_NOTE_RE.test(tail)) {
      endIdx -= 1;
    } else {
      break;
    }
  }
  if (endIdx === 0) return null;

  const lines = new Map<number, string>();
  let startLine = -1;
  let prevLine = -1;
  for (let i = 0; i < endIdx; i++) {
    const m = NUMBERED_LINE_RE.exec(rawLines[i]!);
    if (!m) return null;
    const lineNo = Number(m[1]);
    if (!Number.isSafeInteger(lineNo) || lineNo < 1) return null;
    if (startLine === -1) {
      startLine = lineNo;
    } else if (lineNo !== prevLine + 1) {
      return null;
    }
    prevLine = lineNo;
    lines.set(lineNo, m[2]!);
  }

  return {
    canonicalPath: path.resolve(workspaceDir, rawPath),
    startLine,
    endLine: prevLine,
    lines,
  };
}

function isWindowCoveredBy(earlier: ParsedReadWindow, later: ParsedReadWindow): boolean {
  if (earlier.canonicalPath !== later.canonicalPath) return false;
  if (later.startLine > earlier.startLine || later.endLine < earlier.endLine) return false;
  for (let ln = earlier.startLine; ln <= earlier.endLine; ln++) {
    if (earlier.lines.get(ln) !== later.lines.get(ln)) return false;
  }
  return true;
}

function findMatchingToolCall(
  turn: CanonicalTurn,
  toolCallId: string,
): ToolCallPayload | undefined {
  for (const m of turn.assistant) {
    if (m.type !== "model_msg") continue;
    const p = m.payload as Partial<ToolCallPayload>;
    if (p.type === "tool_call" && p.tool_call_id === toolCallId) {
      return p as ToolCallPayload;
    }
  }
  return undefined;
}

/** Estimates total tokens of a single canonical turn. */
export function approximateCanonicalTurnTokens(turn: CanonicalTurn): number {
  return (
    approximateMessagesTokens(turn.userInputs) +
    approximateMessagesTokens(turn.assistant) +
    approximateMessagesTokens(turn.toolOutputs)
  );
}

const MUTATING_TOOL_NAMES = new Set([
  "write_file",
  "edit_file",
  "exec_command",
  "input_command",
  "run_subagent",
  "input_subagent",
  "delete_file",
  "apply_patch",
]);

function isReadOnlyTool(name: string): boolean {
  if (MUTATING_TOOL_NAMES.has(name)) return false;
  return (
    name === "read_file" ||
    name === "grep" ||
    name === "glob" ||
    name === "list_files" ||
    name === "search_files" ||
    name === "find_files"
  );
}

export interface PruneToolOutputsOptions {
  workspaceDir: string;
  /** Trace path or shard filename included in placeholders (`see <trace_path>`). */
  tracePath?: string;
  /** Token size of any upfront-fitted `retained_tail` that must be protected alongside `protectRecentTokens`. */
  retainedTailTokens?: number;
  /** Exact count of trailing turns belonging to `retained_tail` that must stay completely untouched. */
  protectedTailTurnCount?: number;
  /** Minimum output tokens to prune oversized tool outputs (defaults to 200). */
  minOutputTokens?: number;
}

export interface PruneToolOutputsResult {
  turns: CanonicalTurn[];
  prunedToolCount: number;
  strippedImageCount: number;
  beforeTokens: number;
  afterTokens: number;
  savedTokens: number;
}

/**
 * Evaluates Stage-1 deterministic `prune_tool_outputs` over `inputTurns`.
 * Protects `max(config.protectRecentTokens, retainedTailTokens)` from the newest end (plus every
 * turn in `protectedTailTurnCount`), deduplicates superseded byte-identical `read_file` outputs
 * within uninterrupted read-only spans, prunes older oversized `tool_call_output` bodies, and
 * optionally strips old images outside the protected window.
 */
export function evaluateToolOutputPruning(
  inputTurns: readonly CanonicalTurn[],
  config: ResolvedPruneToolOutputs,
  options: PruneToolOutputsOptions,
): PruneToolOutputsResult {
  const baseTurns = inputTurns.map(cloneCanonicalTurn);
  const beforeTokens = baseTurns.reduce((sum, t) => sum + approximateCanonicalTurnTokens(t), 0);

  if (!config.enabled || baseTurns.length === 0) {
    return {
      turns: baseTurns,
      prunedToolCount: 0,
      strippedImageCount: 0,
      beforeTokens,
      afterTokens: beforeTokens,
      savedTokens: 0,
    };
  }

  const minOutputTokens = options.minOutputTokens ?? DEFAULT_PRUNE_MIN_OUTPUT_TOKENS;
  const protectedBudget = Math.max(config.protectRecentTokens, options.retainedTailTokens ?? 0);
  const protectedTailTurnStart =
    options.protectedTailTurnCount !== undefined && options.protectedTailTurnCount > 0
      ? Math.max(0, baseTurns.length - options.protectedTailTurnCount)
      : baseTurns.length;

  // Identify protected slots from the tail covering `protectedBudget` and `protectedTailTurnStart`.
  const protectedOutputSlots = new Set<string>();
  const protectedUserImageSlots = new Set<string>();
  const slotKey = (tIdx: number, kind: "o" | "u", idx: number): string => `${tIdx}:${kind}:${idx}`;

  for (let tIdx = protectedTailTurnStart; tIdx < baseTurns.length; tIdx++) {
    const turn = baseTurns[tIdx]!;
    for (let oIdx = 0; oIdx < turn.toolOutputs.length; oIdx++) {
      protectedOutputSlots.add(slotKey(tIdx, "o", oIdx));
    }
    for (let uIdx = 0; uIdx < turn.userInputs.length; uIdx++) {
      if (isUserImageRecord(turn.userInputs[uIdx]!)) {
        protectedUserImageSlots.add(slotKey(tIdx, "u", uIdx));
      }
    }
  }

  if (protectedBudget > 0) {
    let accTokens = 0;
    for (let tIdx = baseTurns.length - 1; tIdx >= 0; tIdx--) {
      const turn = baseTurns[tIdx]!;
      const turnTokens = approximateCanonicalTurnTokens(turn);
      if (accTokens > 0 && accTokens + turnTokens > protectedBudget) {
        // Walk individual outputs from the end of this boundary turn while budget remains.
        for (let oIdx = turn.toolOutputs.length - 1; oIdx >= 0; oIdx--) {
          const itemTokens = approximateMessagesTokens([turn.toolOutputs[oIdx]!]);
          if (accTokens + itemTokens > protectedBudget) break;
          accTokens += itemTokens;
          protectedOutputSlots.add(slotKey(tIdx, "o", oIdx));
        }
        break;
      }
      accTokens += turnTokens;
      for (let oIdx = 0; oIdx < turn.toolOutputs.length; oIdx++) {
        protectedOutputSlots.add(slotKey(tIdx, "o", oIdx));
      }
      for (let uIdx = 0; uIdx < turn.userInputs.length; uIdx++) {
        if (isUserImageRecord(turn.userInputs[uIdx]!)) {
          protectedUserImageSlots.add(slotKey(tIdx, "u", uIdx));
        }
      }
    }
  }

  // Pass 1: identify superseded `read_file` windows within uninterrupted read-only spans.
  // A read-only span resets whenever a human prompt boundary occurs or any non-read-only tool runs.
  interface ReadEntry {
    tIdx: number;
    oIdx: number;
    win: ParsedReadWindow;
  }
  const supersededReadSlots = new Set<string>();
  let spanReads: ReadEntry[] = [];

  for (let tIdx = 0; tIdx < baseTurns.length; tIdx++) {
    const turn = baseTurns[tIdx]!;
    if (turn.startsNewReadEpoch) {
      spanReads = [];
    }
    for (let oIdx = 0; oIdx < turn.toolOutputs.length; oIdx++) {
      const outMsg = turn.toolOutputs[oIdx]!;
      const p = outMsg.payload as ToolCallOutputPayload;
      const call = findMatchingToolCall(turn, p.tool_call_id);
      const toolName = call?.name ?? "";
      if (!isReadOnlyTool(toolName)) {
        // Any mutating or unknown tool ends the current read-only span.
        spanReads = [];
        continue;
      }
      if (toolName !== "read_file" || !call) continue;
      const parsed = parseUntruncatedReadFileWindow(call, p, options.workspaceDir);
      if (!parsed) continue;
      for (const prev of spanReads) {
        if (isWindowCoveredBy(prev.win, parsed)) {
          const prevKey = slotKey(prev.tIdx, "o", prev.oIdx);
          if (!protectedOutputSlots.has(prevKey)) {
            supersededReadSlots.add(prevKey);
          }
        }
      }
      spanReads.push({ tIdx, oIdx, win: parsed });
    }
  }

  // Pass 2: materialize pruned placeholders & optional image stripping, preserving timestamps.
  let prunedToolCount = 0;
  let strippedImageCount = 0;

  for (let tIdx = 0; tIdx < baseTurns.length; tIdx++) {
    const turn = baseTurns[tIdx]!;
    const traceRef = options.tracePath ?? turn.shardFilename;

    if (config.stripOldImages) {
      for (let uIdx = 0; uIdx < turn.userInputs.length; uIdx++) {
        const msg = turn.userInputs[uIdx]!;
        if (!isUserImageRecord(msg)) continue;
        if (protectedUserImageSlots.has(slotKey(tIdx, "u", uIdx))) continue;
        const stripped = userText(formatStrippedImageText(traceRef));
        stripped.timestamp = msg.timestamp;
        const origRole = (msg.payload as { role?: string }).role;
        if (typeof origRole === "string" && origRole !== "user") {
          (stripped.payload as { role: string }).role = origRole;
        }
        turn.userInputs[uIdx] = stripped;
        strippedImageCount += 1;
      }
    }

    for (let oIdx = 0; oIdx < turn.toolOutputs.length; oIdx++) {
      const key = slotKey(tIdx, "o", oIdx);
      const outMsg = turn.toolOutputs[oIdx]!;
      const p = outMsg.payload as ToolCallOutputPayload;
      const isProtected = protectedOutputSlots.has(key);
      const isSuperseded = supersededReadSlots.has(key);

      if (!isProtected && !isAlreadyPrunedOutput(p.output)) {
        const outputTokens = approximateTokens(p.output);
        const shouldPrune = isSuperseded || outputTokens >= minOutputTokens;
        if (shouldPrune) {
          const call = findMatchingToolCall(turn, p.tool_call_id);
          const prunedText = formatPrunedToolOutputText(
            call?.name ?? "tool",
            summarizeTargetFromCall(call),
            p.output.length,
            traceRef,
          );
          if (prunedText.length < p.output.length || (config.stripOldImages && p.images?.length)) {
            const { images: existingImages, ...rest } = p;
            const keepImages =
              !config.stripOldImages && Array.isArray(existingImages) && existingImages.length > 0;
            if (
              config.stripOldImages &&
              Array.isArray(existingImages) &&
              existingImages.length > 0
            ) {
              strippedImageCount += existingImages.length;
            }
            turn.toolOutputs[oIdx] = {
              ...outMsg,
              payload: {
                ...rest,
                output: prunedText,
                ...(keepImages ? { images: existingImages } : {}),
              },
            } as AmspRecord;
            prunedToolCount += 1;
            continue;
          }
        }
      }

      if (!isProtected && config.stripOldImages && Array.isArray(p.images) && p.images.length > 0) {
        const note = formatStrippedImageText(traceRef);
        const nextOutput = p.output.length > 0 ? `${p.output}\n${note}` : note;
        const { images: droppedImages, ...rest } = p;
        strippedImageCount += droppedImages.length;
        turn.toolOutputs[oIdx] = {
          ...outMsg,
          payload: { ...rest, output: nextOutput },
        } as AmspRecord;
      }
    }
  }

  const afterTokens = baseTurns.reduce((sum, t) => sum + approximateCanonicalTurnTokens(t), 0);
  return {
    turns: baseTurns,
    prunedToolCount,
    strippedImageCount,
    beforeTokens,
    afterTokens,
    savedTokens: Math.max(0, beforeTokens - afterTokens),
  };
}
