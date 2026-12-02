/**
 * Observation and image masking (`mask_observations` and cold-cache `pre_turn.mask_observations`).
 *
 * Implements minimum-size preservation, content-verified `dedupe_file_reads` within uninterrupted
 * Task read epochs, independent `strip_images`, and source-qualified slot tracking.
 */
import path from "node:path";
import { userText } from "@prismshadow/amsp/records";
import type { AmspRecord, ToolCallPayload, ToolCallOutputPayload } from "@prismshadow/amsp/records";
import { approximateMessagesTokens, approximateTokens } from "../../llm/context-limits.js";
import type { CompiledMaskObservations } from "../../state/compaction-config.js";
import { cloneCanonicalTurn } from "./canonical-turns.js";
import { formatQualifiedSlotKey, parseQualifiedSlotKey } from "./slice-pointer.js";
import type { CanonicalTurn, TurnSource } from "./types.js";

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

export function formatMaskedObservationText(
  toolName: string,
  targetSummary: string,
  charCount: number,
  shardFilename: string,
): string {
  const targetPart = targetSummary ? ` ${targetSummary}` : "";
  return `[observation masked: ${toolName || "tool"}${targetPart} (${charCount} chars); Trace shard: ${shardFilename}]`;
}

export function formatStrippedImageText(shardFilename: string): string {
  return `[image stripped during compaction; Trace shard: ${shardFilename}]`;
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
  // Strip trailing CRLF / continuation notes that carry zero truncation markers.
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
    if (!m) return null; // Hard-cut row or non-numbered diagnostic text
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

/**
 * Replays already-committed `masked_slots` and `stripped_image_slots` onto a turn list, returning a
 * cloned turn list with all matching slots masked/stripped in memory.
 */
export function applyPersistedSlotMasks(
  turns: readonly CanonicalTurn[],
  maskedSlots: readonly string[],
  strippedImageSlots: readonly string[],
): CanonicalTurn[] {
  if (maskedSlots.length === 0 && strippedImageSlots.length === 0) {
    return turns.map(cloneCanonicalTurn);
  }
  const maskedSet = new Set(maskedSlots);
  const strippedSet = new Set(strippedImageSlots);

  return turns.map((orig) => {
    const turn = cloneCanonicalTurn(orig);
    for (let uIdx = 0; uIdx < turn.userInputs.length; uIdx++) {
      const slot = formatQualifiedSlotKey(turn.source, turn.ordinal, "u", uIdx);
      if (strippedSet.has(slot) && isUserImageRecord(turn.userInputs[uIdx]!)) {
        turn.userInputs[uIdx] = userText(formatStrippedImageText(turn.shardFilename));
      }
    }
    for (let oIdx = 0; oIdx < turn.toolOutputs.length; oIdx++) {
      const outMsg = turn.toolOutputs[oIdx]!;
      const p = outMsg.payload as ToolCallOutputPayload;
      const slot = formatQualifiedSlotKey(turn.source, turn.ordinal, "o", oIdx);
      if (maskedSet.has(slot)) {
        const call = findMatchingToolCall(turn, p.tool_call_id);
        const maskedText = formatMaskedObservationText(
          call?.name ?? "tool",
          summarizeTargetFromCall(call),
          p.output.length,
          turn.shardFilename,
        );
        const { images: _images, ...rest } = p;
        turn.toolOutputs[oIdx] = {
          ...outMsg,
          payload: { ...rest, output: maskedText },
        } as AmspRecord;
      } else if (strippedSet.has(slot) && Array.isArray(p.images) && p.images.length > 0) {
        const note = formatStrippedImageText(turn.shardFilename);
        const nextOutput = p.output.length > 0 ? `${p.output}\n${note}` : note;
        const { images: _images, ...rest } = p;
        turn.toolOutputs[oIdx] = {
          ...outMsg,
          payload: { ...rest, output: nextOutput },
        } as AmspRecord;
      }
    }
    return turn;
  });
}

export interface MaskObservationsOptions {
  workspaceDir: string;
  /** Already-committed masked slots to skip during delta computation. */
  existingMaskedSlots?: readonly string[];
  /** Already-committed stripped-image slots to skip during delta computation. */
  existingStrippedImageSlots?: readonly string[];
}

export interface MaskObservationsResult {
  turns: CanonicalTurn[];
  newlyMaskedSlots: string[];
  newlyStrippedImageSlots: string[];
  allMaskedSlots: string[];
  allStrippedImageSlots: string[];
  savedTokens: number;
}

/**
 * Evaluates `mask_observations` over `inputTurns`, returning the masked turn list, newly added
 * source-qualified slot keys, cumulative slot keys, and estimated token savings.
 */
export function evaluateObservationMasking(
  inputTurns: readonly CanonicalTurn[],
  config: CompiledMaskObservations,
  options: MaskObservationsOptions,
): MaskObservationsResult {
  const existingMasked = new Set(options.existingMaskedSlots ?? []);
  const existingStripped = new Set(options.existingStrippedImageSlots ?? []);

  // Ensure existing masks are applied before computing incremental savings.
  const baseTurns = applyPersistedSlotMasks(
    inputTurns,
    options.existingMaskedSlots ?? [],
    options.existingStrippedImageSlots ?? [],
  );
  const beforeTokens = baseTurns.reduce((sum, t) => sum + approximateCanonicalTurnTokens(t), 0);

  // Determine protected tail window (`keepRecentCalls` and `keepRecentTokens`).
  const protectedOutputSlots = new Set<string>();
  const protectedUserImageSlots = new Set<string>();

  if ((config.keepRecentCalls ?? 0) > 0) {
    let remainingCalls = config.keepRecentCalls!;
    for (let tIdx = baseTurns.length - 1; tIdx >= 0 && remainingCalls > 0; tIdx--) {
      const turn = baseTurns[tIdx]!;
      for (let oIdx = turn.toolOutputs.length - 1; oIdx >= 0 && remainingCalls > 0; oIdx--) {
        protectedOutputSlots.add(formatQualifiedSlotKey(turn.source, turn.ordinal, "o", oIdx));
        remainingCalls -= 1;
      }
      if (remainingCalls > 0) {
        for (let uIdx = 0; uIdx < turn.userInputs.length; uIdx++) {
          if (isUserImageRecord(turn.userInputs[uIdx]!)) {
            protectedUserImageSlots.add(
              formatQualifiedSlotKey(turn.source, turn.ordinal, "u", uIdx),
            );
          }
        }
      }
    }
  }

  if ((config.keepRecentTokens ?? 0) > 0) {
    let accTokens = 0;
    const budget = config.keepRecentTokens!;
    for (let tIdx = baseTurns.length - 1; tIdx >= 0; tIdx--) {
      const turn = baseTurns[tIdx]!;
      const turnTokens = approximateCanonicalTurnTokens(turn);
      if (accTokens + turnTokens > budget) break;
      accTokens += turnTokens;
      for (let oIdx = 0; oIdx < turn.toolOutputs.length; oIdx++) {
        protectedOutputSlots.add(formatQualifiedSlotKey(turn.source, turn.ordinal, "o", oIdx));
      }
      for (let uIdx = 0; uIdx < turn.userInputs.length; uIdx++) {
        if (isUserImageRecord(turn.userInputs[uIdx]!)) {
          protectedUserImageSlots.add(formatQualifiedSlotKey(turn.source, turn.ordinal, "u", uIdx));
        }
      }
    }
  }

  // Content-verified `dedupe_file_reads` within uninterrupted Task read epochs.
  const dedupeMaskedSlots = new Set<string>();
  if (config.dedupeFileReads) {
    interface EpochReadEntry {
      slot: string;
      window: ParsedReadWindow;
    }
    let epochReads: EpochReadEntry[] = [];

    const flushEpoch = () => {
      for (let i = 0; i < epochReads.length; i++) {
        const earlier = epochReads[i]!;
        for (let j = i + 1; j < epochReads.length; j++) {
          if (isWindowCoveredBy(earlier.window, epochReads[j]!.window)) {
            dedupeMaskedSlots.add(earlier.slot);
            break;
          }
        }
      }
      epochReads = [];
    };

    for (const turn of baseTurns) {
      if (turn.startsNewReadEpoch) {
        flushEpoch();
      }
      for (let oIdx = 0; oIdx < turn.toolOutputs.length; oIdx++) {
        const slot = formatQualifiedSlotKey(turn.source, turn.ordinal, "o", oIdx);
        if (existingMasked.has(slot)) continue;
        const outMsg = turn.toolOutputs[oIdx]!;
        const outPayload = outMsg.payload as ToolCallOutputPayload;
        const call = findMatchingToolCall(turn, outPayload.tool_call_id);
        const toolName = call?.name ?? "";
        if (toolName !== "read_file") {
          // Any non-read_file tool call breaks the uninterrupted read epoch.
          flushEpoch();
          continue;
        }
        if (approximateTokens(outPayload.output) < config.minOutputTokens) {
          continue;
        }
        if (call) {
          const parsed = parseUntruncatedReadFileWindow(call, outPayload, options.workspaceDir);
          if (parsed !== null) {
            epochReads.push({ slot, window: parsed });
          }
        }
      }
    }
    flushEpoch();
  }

  const newlyMaskedSlots: string[] = [];
  const newlyStrippedImageSlots: string[] = [];
  const nextTurns = baseTurns.map(cloneCanonicalTurn);

  for (let tIdx = 0; tIdx < nextTurns.length; tIdx++) {
    const turn = nextTurns[tIdx]!;

    if (config.stripImages) {
      for (let uIdx = 0; uIdx < turn.userInputs.length; uIdx++) {
        const slot = formatQualifiedSlotKey(turn.source, turn.ordinal, "u", uIdx);
        if (existingStripped.has(slot) || protectedUserImageSlots.has(slot)) continue;
        if (isUserImageRecord(turn.userInputs[uIdx]!)) {
          turn.userInputs[uIdx] = userText(formatStrippedImageText(turn.shardFilename));
          newlyStrippedImageSlots.push(slot);
        }
      }
    }

    for (let oIdx = 0; oIdx < turn.toolOutputs.length; oIdx++) {
      const slot = formatQualifiedSlotKey(turn.source, turn.ordinal, "o", oIdx);
      if (existingMasked.has(slot)) continue;

      const outMsg = turn.toolOutputs[oIdx]!;
      const p = outMsg.payload as ToolCallOutputPayload;
      const textTokens = approximateTokens(p.output);
      const eligibleBySize = textTokens >= config.minOutputTokens;
      const shouldMaskText =
        eligibleBySize && (dedupeMaskedSlots.has(slot) || !protectedOutputSlots.has(slot));

      if (shouldMaskText) {
        const call = findMatchingToolCall(turn, p.tool_call_id);
        const maskedText = formatMaskedObservationText(
          call?.name ?? "tool",
          summarizeTargetFromCall(call),
          p.output.length,
          turn.shardFilename,
        );
        // Only mask when replacing actually shrinks or matches without inflating tiny outputs.
        if (
          maskedText.length < p.output.length ||
          (Array.isArray(p.images) && p.images.length > 0)
        ) {
          const { images: _images, ...rest } = p;
          turn.toolOutputs[oIdx] = {
            ...outMsg,
            payload: { ...rest, output: maskedText },
          } as AmspRecord;
          newlyMaskedSlots.push(slot);
          continue;
        }
      }

      if (
        config.stripImages &&
        !existingStripped.has(slot) &&
        !protectedOutputSlots.has(slot) &&
        Array.isArray(p.images) &&
        p.images.length > 0
      ) {
        const note = formatStrippedImageText(turn.shardFilename);
        const nextOutput = p.output.length > 0 ? `${p.output}\n${note}` : note;
        const { images: _images, ...rest } = p;
        turn.toolOutputs[oIdx] = {
          ...outMsg,
          payload: { ...rest, output: nextOutput },
        } as AmspRecord;
        newlyStrippedImageSlots.push(slot);
      }
    }
  }

  const afterTokens = nextTurns.reduce((sum, t) => sum + approximateCanonicalTurnTokens(t), 0);
  const savedTokens = Math.max(0, beforeTokens - afterTokens);

  return {
    turns: nextTurns,
    newlyMaskedSlots,
    newlyStrippedImageSlots,
    allMaskedSlots: [...existingMasked, ...newlyMaskedSlots],
    allStrippedImageSlots: [...existingStripped, ...newlyStrippedImageSlots],
    savedTokens,
  };
}

/**
 * Translates `"local"` slot keys into `<closingShardIndex>:*` keys for serializing into a
 * successor shard's `Retained context slice:` pointer.
 */
export function qualifyLocalSlotKeys(
  slots: readonly string[],
  closingShardIndex: number,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const slot of slots) {
    const parsed = parseQualifiedSlotKey(slot);
    if (!parsed) continue;
    const resolvedSource: TurnSource =
      parsed.source === "local" ? closingShardIndex : parsed.source;
    const formatted = formatQualifiedSlotKey(
      resolvedSource,
      parsed.turn,
      parsed.kind,
      parsed.index,
    );
    if (!seen.has(formatted)) {
      seen.add(formatted);
      out.push(formatted);
    }
  }
  return out;
}
