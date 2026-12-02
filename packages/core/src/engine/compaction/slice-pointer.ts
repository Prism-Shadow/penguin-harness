/**
 * Provenance-bound `Retained context slice:` pointer grammar, serializer, parser, and validator.
 *
 * Format:
 *   Retained context slice: <sid>_001.jsonl#turns=18-24/25[mask=1:18:o0;strip_images=1:20:u1], <sid>_002.jsonl#turns=0-5/6
 */
import { MARKER_TAGS, startsWithMarker } from "@prismshadow/amsp/markers";
import type { AmspRecord } from "@prismshadow/amsp/records";
import type { CanonicalTurn, RetainedSliceSegment } from "./types.js";

export const RETAINED_SLICE_PREFIX = "Retained context slice: ";
export const MAX_RETAINED_SLICE_SEGMENTS = 4;

/** Shared 3+-digit numeric Trace shard filename pattern (`<sessionId>_<index>.jsonl`). */
export const TRACE_SHARD_FILENAME_RE = /^(.+)_(\d{3,})\.jsonl$/;

/** Formats a 1-based numeric shard index with at least 3 digits (`001`, `999`, `1000`). */
export function formatShardIndex(index: number): string {
  return String(index).padStart(3, "0");
}

/** Formats `<sessionId>_<index>.jsonl` with 3+-digit zero padding. */
export function formatShardFilename(sessionId: string, index: number): string {
  return `${sessionId}_${formatShardIndex(index)}.jsonl`;
}

/** Parses `<sessionId>_<index>.jsonl`, returning `{ sessionId, index }` or `null`. */
export function parseShardFilename(filename: string): { sessionId: string; index: number } | null {
  const m = TRACE_SHARD_FILENAME_RE.exec(filename);
  if (!m) return null;
  const index = Number(m[2]);
  if (!Number.isSafeInteger(index) || index < 1) return null;
  return { sessionId: m[1]!, index };
}

const OUTPUT_SLOT_RE = /^(\d+):(\d+):o(\d+)$/;
const IMAGE_SLOT_RE = /^(\d+):(\d+):(o|u)(\d+)$/;

export function parseQualifiedSlotKey(
  slot: string,
): { source: "local" | number; turn: number; kind: "o" | "u"; index: number } | null {
  const m = /^(local|\d+):(\d+):(o|u)(\d+)$/.exec(slot);
  if (!m) return null;
  const source = m[1] === "local" ? "local" : Number(m[1]);
  if (typeof source === "number" && (!Number.isSafeInteger(source) || source < 1)) return null;
  const turn = Number(m[2]);
  const index = Number(m[4]);
  if (!Number.isSafeInteger(turn) || turn < 0 || !Number.isSafeInteger(index) || index < 0) {
    return null;
  }
  return { source, turn, kind: m[3] as "o" | "u", index };
}

export function formatQualifiedSlotKey(
  source: "local" | number,
  turn: number,
  kind: "o" | "u",
  index: number,
): string {
  return `${source}:${turn}:${kind}${index}`;
}

/** Serializes `<= 4` retained slice segments into one `Retained context slice: ...` trailer line. */
export function serializeRetainedSliceLine(segments: readonly RetainedSliceSegment[]): string {
  if (segments.length === 0) return "";
  const parts = segments.map((seg) => {
    const qualifiers: string[] = [];
    if (seg.maskedSlots.length > 0) {
      qualifiers.push(`mask=${seg.maskedSlots.join(",")}`);
    }
    if (seg.strippedImageSlots.length > 0) {
      qualifiers.push(`strip_images=${seg.strippedImageSlots.join(",")}`);
    }
    const suffix = qualifiers.length > 0 ? `[${qualifiers.join(";")}]` : "";
    return `${seg.shardFilename}#turns=${seg.startTurn}-${seg.endTurn}/${seg.totalTurns}${suffix}`;
  });
  return `${RETAINED_SLICE_PREFIX}${parts.join(", ")}`;
}

const SEGMENT_RE = /^([^#,\s]+)#turns=(\d+)-(\d+)\/(\d+)(?:\[([^\]]*)\])?$/;

function parseOneSegment(raw: string): RetainedSliceSegment | null {
  const m = SEGMENT_RE.exec(raw.trim());
  if (!m) return null;
  const shardFilename = m[1]!;
  const parsedName = parseShardFilename(shardFilename);
  if (!parsedName) return null;
  const startTurn = Number(m[2]);
  const endTurn = Number(m[3]);
  const totalTurns = Number(m[4]);
  if (
    !Number.isSafeInteger(startTurn) ||
    !Number.isSafeInteger(endTurn) ||
    !Number.isSafeInteger(totalTurns) ||
    startTurn < 0 ||
    endTurn < startTurn ||
    totalTurns <= endTurn
  ) {
    return null;
  }
  const maskedSlots: string[] = [];
  const strippedImageSlots: string[] = [];
  if (m[5] !== undefined && m[5] !== "") {
    const seenClauses = new Set<string>();
    for (const clause of m[5].split(";")) {
      const eq = clause.indexOf("=");
      if (eq <= 0) return null;
      const key = clause.slice(0, eq);
      const val = clause.slice(eq + 1);
      if ((key !== "mask" && key !== "strip_images") || seenClauses.has(key) || val === "") {
        return null;
      }
      seenClauses.add(key);
      for (const slot of val.split(",")) {
        if (key === "mask") {
          const sm = OUTPUT_SLOT_RE.exec(slot);
          if (!sm) return null;
          const shard = Number(sm[1]);
          const turn = Number(sm[2]);
          if (shard !== parsedName.index || turn < startTurn || turn > endTurn) return null;
          maskedSlots.push(slot);
        } else {
          const sm = IMAGE_SLOT_RE.exec(slot);
          if (!sm) return null;
          const shard = Number(sm[1]);
          const turn = Number(sm[2]);
          if (shard !== parsedName.index || turn < startTurn || turn > endTurn) return null;
          strippedImageSlots.push(slot);
        }
      }
    }
  }
  return {
    sessionId: parsedName.sessionId,
    shardIndex: parsedName.index,
    shardFilename,
    startTurn,
    endTurn,
    totalTurns,
    maskedSlots,
    strippedImageSlots,
  };
}

export interface ParsedSliceTrailer {
  /** Validated syntactic segments (empty when no slice line is present). */
  segments: RetainedSliceSegment[];
  /** True when a `Retained context slice:` line existed but was duplicated, misplaced, or malformed. */
  malformed: boolean;
  /** Number of raw comma-separated segments on a malformed line (at least 1 when `malformed` is true). */
  rawSegmentCount: number;
}

/**
 * Extracts and syntactically parses `Retained context slice:` strictly from the controlled bottom
 * trailer of an engine-authored opening (`[context_summary]` or `[model_switch_from]`).
 *
 * A duplicate `Retained context slice:` line, a line outside the bottom trailer block, or any
 * syntactically invalid segment marks `malformed: true` so the caller degrades visibly rather than
 * trusting forged or corrupted pointers.
 */
export function extractRetainedSliceTrailer(openingText: string): ParsedSliceTrailer {
  const trimmed = openingText.trim();
  let inner: string | null = null;
  if (startsWithMarker(trimmed, MARKER_TAGS.contextSummary)) {
    const closeMatch = /\n(?:\[\/context_summary\]|<\/context_summary>)$/.exec(trimmed);
    const openEnd = trimmed.indexOf("\n");
    if (closeMatch && openEnd !== -1 && openEnd < closeMatch.index) {
      inner = trimmed.slice(openEnd + 1, closeMatch.index);
    }
  } else if (startsWithMarker(trimmed, MARKER_TAGS.modelSwitchFrom)) {
    const closeMatch = /\n(?:\[\/model_switch_from\]|<\/model_switch_from>)$/.exec(trimmed);
    const openEnd = trimmed.indexOf("\n");
    if (closeMatch && openEnd !== -1 && openEnd < closeMatch.index) {
      inner = trimmed.slice(openEnd + 1, closeMatch.index);
    }
  }
  if (inner === null) {
    return { segments: [], malformed: false, rawSegmentCount: 0 };
  }

  const lines = inner.split("\n");
  const sliceLineIndices: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.startsWith("Retained context slice:")) {
      sliceLineIndices.push(i);
    }
  }
  if (sliceLineIndices.length === 0) {
    return { segments: [], malformed: false, rawSegmentCount: 0 };
  }
  if (sliceLineIndices.length > 1) {
    return { segments: [], malformed: true, rawSegmentCount: sliceLineIndices.length };
  }

  const idx = sliceLineIndices[0]!;
  // Only the controlled bottom trailer may hold `Retained context slice:`: after it at most one
  // `Trace file …:` trailer line may appear before the closing tag.
  for (let after = idx + 1; after < lines.length; after++) {
    const trailing = lines[after]!.trim();
    if (trailing === "") continue;
    if (!trailing.startsWith("Trace file ")) {
      return { segments: [], malformed: true, rawSegmentCount: 1 };
    }
  }

  const line = lines[idx]!;
  if (!line.startsWith(RETAINED_SLICE_PREFIX)) {
    return { segments: [], malformed: true, rawSegmentCount: 1 };
  }
  const rest = line.slice(RETAINED_SLICE_PREFIX.length).trim();
  if (rest === "") {
    return { segments: [], malformed: true, rawSegmentCount: 1 };
  }
  const rawParts: string[] = [];
  let bracketDepth = 0;
  let partStart = 0;
  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i];
    if (ch === "[") {
      bracketDepth += 1;
    } else if (ch === "]") {
      bracketDepth -= 1;
      if (bracketDepth < 0) {
        return { segments: [], malformed: true, rawSegmentCount: Math.max(1, rawParts.length + 1) };
      }
    } else if (ch === "," && bracketDepth === 0) {
      rawParts.push(rest.slice(partStart, i).trim());
      partStart = i + 1;
    }
  }
  if (bracketDepth !== 0) {
    return { segments: [], malformed: true, rawSegmentCount: Math.max(1, rawParts.length + 1) };
  }
  rawParts.push(rest.slice(partStart).trim());
  if (rawParts.length > MAX_RETAINED_SLICE_SEGMENTS) {
    return { segments: [], malformed: true, rawSegmentCount: rawParts.length };
  }

  const segments: RetainedSliceSegment[] = [];
  for (const part of rawParts) {
    const parsed = parseOneSegment(part);
    if (!parsed) {
      return { segments: [], malformed: true, rawSegmentCount: rawParts.length };
    }
    segments.push(parsed);
  }
  return { segments, malformed: false, rawSegmentCount: segments.length };
}

/**
 * Strips engine bottom trailer lines (`Retained context slice:` and `Trace file of the compacted
 * context ...`) and outer `[context_summary]` / `[model_switch_from]` tags when preparing a
 * `prior_opening`'s semantic body for a subsequent `summarize` step.
 */
export function extractOpeningSemanticBody(openingRecord: AmspRecord | null): string {
  if (!openingRecord || openingRecord.type !== "model_msg") return "";
  const text = (openingRecord.payload as { text?: unknown }).text;
  if (typeof text !== "string" || text.trim() === "") return "";
  const trimmed = text.trim();
  let inner = trimmed;
  if (startsWithMarker(trimmed, MARKER_TAGS.contextSummary)) {
    const openEnd = trimmed.indexOf("\n");
    const closeMatch = /\n(?:\[\/context_summary\]|<\/context_summary>)$/.exec(trimmed);
    if (openEnd !== -1 && closeMatch && openEnd < closeMatch.index) {
      inner = trimmed.slice(openEnd + 1, closeMatch.index);
    }
  } else if (startsWithMarker(trimmed, MARKER_TAGS.modelSwitchFrom)) {
    const openEnd = trimmed.indexOf("\n");
    const closeMatch = /\n(?:\[\/model_switch_from\]|<\/model_switch_from>)$/.exec(trimmed);
    if (openEnd !== -1 && closeMatch && openEnd < closeMatch.index) {
      const fullInner = trimmed.slice(openEnd + 1, closeMatch.index);
      const blankAt = fullInner.indexOf("\n\n");
      inner = blankAt === -1 ? "" : fullInner.slice(blankAt + 2);
    }
  }
  const keptLines = inner
    .split("\n")
    .filter(
      (line) =>
        !line.startsWith(RETAINED_SLICE_PREFIX) &&
        !line.startsWith("Trace file of the compacted context ") &&
        !line.startsWith("Trace file (JSONL, one record per line):"),
    );
  return keptLines.join("\n").trim();
}

/**
 * Inserts `[N retained shard segment(s) unavailable during recovery]` inside an opening's body
 * (below any `[model_switch_from]` top metadata header so outer marker and switch recognition stay
 * intact).
 */
export function injectUnavailableSegmentsNotice(openingText: string, droppedCount: number): string {
  if (droppedCount <= 0) return openingText;
  const notice = `[${droppedCount} retained shard segment(s) unavailable during recovery]`;
  const trimmed = openingText.trim();
  if (startsWithMarker(trimmed, MARKER_TAGS.modelSwitchFrom)) {
    const openEnd = trimmed.indexOf("\n");
    const closeMatch = /\n(\[\/model_switch_from\]|<\/model_switch_from>)$/.exec(trimmed);
    if (openEnd !== -1 && closeMatch && openEnd < closeMatch.index) {
      const openTag = trimmed.slice(0, openEnd);
      const closeTag = closeMatch[1]!;
      const inner = trimmed.slice(openEnd + 1, closeMatch.index);
      const blankAt = inner.indexOf("\n\n");
      if (blankAt === -1) {
        return `${openTag}\n${inner}\n\n${notice}\n${closeTag}`;
      }
      const header = inner.slice(0, blankAt);
      const rest = inner.slice(blankAt + 2);
      return `${openTag}\n${header}\n\n${notice}\n\n${rest}\n${closeTag}`;
    }
  }
  if (startsWithMarker(trimmed, MARKER_TAGS.contextSummary)) {
    const openEnd = trimmed.indexOf("\n");
    const closeMatch = /\n(\[\/context_summary\]|<\/context_summary>)$/.exec(trimmed);
    if (openEnd !== -1 && closeMatch && openEnd < closeMatch.index) {
      const openTag = trimmed.slice(0, openEnd);
      const closeTag = closeMatch[1]!;
      const inner = trimmed.slice(openEnd + 1, closeMatch.index);
      return inner.trim() === ""
        ? `${openTag}\n${notice}\n${closeTag}`
        : `${openTag}\n${notice}\n\n${inner}\n${closeTag}`;
    }
  }
  return `${notice}\n\n${openingText}`;
}

/** Validates a single resolved predecessor shard's canonical turns against a `RetainedSliceSegment`. */
export function validateSegmentAgainstTurns(
  segment: RetainedSliceSegment,
  expectedSessionId: string,
  currentShardIndex: number,
  prevShardIndex: number,
  committedTurns: readonly CanonicalTurn[],
): boolean {
  if (segment.sessionId !== expectedSessionId) return false;
  if (segment.shardIndex >= currentShardIndex || segment.shardIndex <= prevShardIndex) return false;
  if (committedTurns.length !== segment.totalTurns) return false;
  if (
    segment.startTurn < 0 ||
    segment.endTurn < segment.startTurn ||
    segment.endTurn >= committedTurns.length
  ) {
    return false;
  }
  for (const slot of segment.maskedSlots) {
    const parsed = parseQualifiedSlotKey(slot);
    if (!parsed || parsed.source !== segment.shardIndex || parsed.kind !== "o") return false;
    if (parsed.turn < segment.startTurn || parsed.turn > segment.endTurn) return false;
    const turn = committedTurns[parsed.turn];
    if (!turn || parsed.index >= turn.toolOutputs.length) return false;
  }
  for (const slot of segment.strippedImageSlots) {
    const parsed = parseQualifiedSlotKey(slot);
    if (!parsed || parsed.source !== segment.shardIndex) return false;
    if (parsed.turn < segment.startTurn || parsed.turn > segment.endTurn) return false;
    const turn = committedTurns[parsed.turn];
    if (!turn) return false;
    if (parsed.kind === "o") {
      if (parsed.index >= turn.toolOutputs.length) return false;
    } else {
      const item = turn.userInputs[parsed.index];
      if (!item || item.type !== "model_msg") return false;
      const pType = (item.payload as { type?: string }).type;
      if (pType !== "image_url" && pType !== "inline_data") return false;
    }
  }
  return true;
}
