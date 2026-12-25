import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { ScreenCopy } from "./copy.js";
import { sanitizeSingleLine } from "./sanitize.js";
import { shadeSurfaceLine, type ScreenTheme } from "./theme.js";

/** Minimum transcript body rows preserved beneath a sticky prompt header. */
export const MIN_STICKY_BODY_ROWS = 3;

/** Minimum total history viewport rows required before showing a sticky prompt header. */
export const MIN_STICKY_HISTORY_ROWS = MIN_STICKY_BODY_ROWS + 1;

/** Minimum column width required before showing a sticky prompt header. */
export const MIN_STICKY_WIDTH = 16;

/** Maximum UTF-16 code units retained for a sticky prompt preview. */
export const MAX_STICKY_PREVIEW_CHARS = 512;

/** Bounded raw prefix inspected before sanitizing so oversized prompts stay O(1). */
const MAX_STICKY_PREVIEW_RAW_CHARS = 4096;

const GRAPHEME_SEGMENTER = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// Any C0/C1 control (including ESC/CR/LF/TAB), bidi override, non-ASCII space,
// leading/trailing space, or repeated whitespace requires sanitization.
const NEEDS_PREVIEW_SANITIZE =
  /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]|^\s|\s$|\s{2}|[^\S ]/;

function normalizeViewportWidth(width: number): number {
  if (!Number.isFinite(width)) return 0;
  return Math.max(0, Math.floor(width));
}

function sliceCodeUnitSafe(text: string, maxCodeUnits: number): string {
  if (text.length <= maxCodeUnits) return text;
  let end = maxCodeUnits;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) {
    end -= 1;
  }
  return text.slice(0, end);
}

function sliceGraphemeSafe(text: string, maxCodeUnits: number): string {
  if (text.length <= maxCodeUnits) return text;
  let end = 0;
  for (const { index, segment } of GRAPHEME_SEGMENTER.segment(text)) {
    const nextEnd = index + segment.length;
    if (nextEnd > maxCodeUnits) {
      return end > 0 ? text.slice(0, end) : sliceCodeUnitSafe(segment, maxCodeUnits);
    }
    end = nextEnd;
  }
  return text.slice(0, end);
}

/**
 * Sanitize and bound a prompt into a single-line, CJK/emoji-safe sticky preview (~512 chars).
 *
 * Bounds the raw prefix before regex sanitization so megabyte prompts never incur full-buffer
 * passes, and short-circuits already-clean bounded previews to avoid repeated work.
 */
export function sanitizeStickyPromptPreview(text: string): string {
  if (text.length === 0) return "";
  if (text.length <= MAX_STICKY_PREVIEW_CHARS && !NEEDS_PREVIEW_SANITIZE.test(text)) {
    return text;
  }
  const clean = sanitizeSingleLine(sliceCodeUnitSafe(text, MAX_STICKY_PREVIEW_RAW_CHARS));
  if (clean.length <= MAX_STICKY_PREVIEW_CHARS) {
    return clean;
  }
  return sliceGraphemeSafe(clean, MAX_STICKY_PREVIEW_CHARS).trimEnd();
}

export type StickyPromptBlockKind =
  "banner" | "user" | "assistant" | "tool" | "tool-group" | "notice";

/** Rendered row span for one transcript child block at a specific column width. */
export interface StickyPromptBlock {
  readonly blockKey: string;
  readonly itemId: string | null;
  readonly memberIds?: readonly string[];
  readonly kind: StickyPromptBlockKind;
  readonly turnId: string | null;
  readonly promptIndex: number;
  readonly startRow: number;
  readonly endRow: number;
  readonly contentStartRow: number;
  readonly contentEndRow: number;
}

/** Row bounds and sanitized preview metadata for one user prompt turn. */
export interface StickyPromptRecord {
  readonly id: string;
  readonly previewText: string;
  readonly steering: boolean;
  readonly startRow: number;
  readonly contentEndRow: number;
  readonly turnStartRow: number;
  readonly turnEndRow: number;
}

/** Width-keyed row index of transcript blocks and prompt turns for O(log N) sticky lookup. */
export interface StickyPromptLayoutIndex {
  readonly width: number;
  readonly version: number;
  readonly totalRows: number;
  readonly blocks: readonly StickyPromptBlock[];
  readonly prompts: readonly StickyPromptRecord[];
  readonly blockIndexByKey: ReadonlyMap<string, number>;
  readonly blockIndexByMemberId: ReadonlyMap<string, number>;
  readonly promptIndexById: ReadonlyMap<string, number>;
}

/** Resolved prompt to pin at the top of the transcript viewport. */
export interface StickyPromptMatch {
  readonly turnId: string;
  readonly promptIndex: number;
  readonly previewText: string;
  readonly steering: boolean;
}

/** Logical viewport anchor locking scroll position by block and turn + row across layout changes. */
export interface TranscriptAnchor {
  readonly blockKey: string;
  readonly itemId: string | null;
  readonly turnId: string | null;
  readonly blockRow: number;
  readonly blockContentHeight: number;
  readonly inTrailingGap: boolean;
  readonly turnRow: number;
  readonly turnHeight: number;
  readonly width: number;
}

/** Stable single-frame layout decision for the sticky prompt row and body scroll viewport. */
export interface StickyViewportState {
  readonly match: StickyPromptMatch | null;
  readonly bodyHeight: number;
  readonly scrollTop: number;
}

/** Contract implemented by `TranscriptView` for `FullscreenLayout` sticky prompt integration. */
export interface StickyPromptSource {
  getStickyPromptLayout(width: number): StickyPromptLayoutIndex;
  renderStickyPromptLine(match: StickyPromptMatch, width: number): string;
}

/** Runtime type guard identifying transcript components that expose sticky prompt layout metadata. */
export function isStickyPromptSource(value: unknown): value is StickyPromptSource {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<StickyPromptSource>;
  return (
    typeof candidate.getStickyPromptLayout === "function" &&
    typeof candidate.renderStickyPromptLine === "function"
  );
}

/** Compute first and exclusive-last non-empty row indices for a rendered block. */
export function computeContentRowBounds(
  lines: readonly string[],
  startRow: number,
): { readonly contentStartRow: number; readonly contentEndRow: number } {
  let first = 0;
  let last = lines.length;
  while (first < last && lines[first] === "") first += 1;
  while (last > first && lines[last - 1] === "") last -= 1;
  if (first >= last) {
    return {
      contentStartRow: startRow + lines.length,
      contentEndRow: startRow,
    };
  }
  return {
    contentStartRow: startRow + first,
    contentEndRow: startRow + last,
  };
}

function findFirstBlockEndingAfter(blocks: readonly StickyPromptBlock[], row: number): number {
  let low = 0;
  let high = blocks.length;
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);
    if (blocks[mid]!.endRow <= row) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

/**
 * Resolve the sticky prompt owning the first visible content row of `[scrollTop, scrollTop + bodyHeight)`.
 *
 * Returns `null` when no user prompt precedes the first visible content, when that prompt is
 * still partially or wholly visible in the viewport, or when the first visible content itself
 * is a user prompt.
 */
export function resolveStickyPromptForViewport(
  index: StickyPromptLayoutIndex,
  scrollTop: number,
  bodyHeight: number,
  viewportWidth = index.width,
): StickyPromptMatch | null {
  const effectiveWidth = Math.min(
    normalizeViewportWidth(index.width),
    normalizeViewportWidth(viewportWidth),
  );
  if (
    bodyHeight < MIN_STICKY_BODY_ROWS ||
    effectiveWidth < MIN_STICKY_WIDTH ||
    index.blocks.length === 0 ||
    index.prompts.length === 0
  ) {
    return null;
  }
  const safeTop = Math.max(0, Math.trunc(scrollTop));
  const viewportEnd = safeTop + Math.floor(bodyHeight);

  let blockIdx = findFirstBlockEndingAfter(index.blocks, safeTop);
  while (blockIdx < index.blocks.length) {
    const candidate = index.blocks[blockIdx]!;
    if (candidate.contentStartRow < candidate.contentEndRow && candidate.contentEndRow > safeTop) {
      break;
    }
    blockIdx += 1;
  }

  if (blockIdx >= index.blocks.length) return null;
  const firstVisible = index.blocks[blockIdx]!;
  if (firstVisible.contentStartRow >= viewportEnd) return null;
  if (firstVisible.kind === "user" || firstVisible.promptIndex < 0) return null;

  const prompt = index.prompts[firstVisible.promptIndex];
  if (!prompt || prompt.contentEndRow > safeTop || prompt.previewText.length === 0) {
    return null;
  }

  return {
    turnId: prompt.id,
    promptIndex: firstVisible.promptIndex,
    previewText: prompt.previewText,
    steering: prompt.steering,
  };
}

/**
 * Compute a deterministic, oscillation-free sticky header state and scroll offset for one frame.
 *
 * Hides the sticky prompt whenever total history height is below 4 rows (preserving at least
 * 3 body rows) and resolves the 1-row boundary between pinned (`H - 1`) and unpinned (`H`)
 * heights without ping-ponging across follow-end, boundary scroll, resize, or replay.
 */
export function resolveStickyViewportState(
  index: StickyPromptLayoutIndex,
  totalHistoryHeight: number,
  desiredScrollTop: number,
  followingEnd: boolean,
  viewportWidth = index.width,
  suppressSticky = false,
): StickyViewportState {
  const safeHistoryHeight = Math.max(0, Math.floor(totalHistoryHeight));
  const totalRows = index.totalRows;
  const maxScrollOff = Math.max(0, totalRows - safeHistoryHeight);
  const safeDesired = Number.isFinite(desiredScrollTop) ? Math.trunc(desiredScrollTop) : 0;
  const effectiveWidth = Math.min(
    normalizeViewportWidth(index.width),
    normalizeViewportWidth(viewportWidth),
  );

  if (
    safeHistoryHeight < MIN_STICKY_HISTORY_ROWS ||
    effectiveWidth < MIN_STICKY_WIDTH ||
    totalRows === 0 ||
    totalRows <= safeHistoryHeight
  ) {
    return {
      match: null,
      bodyHeight: safeHistoryHeight,
      scrollTop: followingEnd ? maxScrollOff : Math.max(0, Math.min(maxScrollOff, safeDesired)),
    };
  }

  if (!followingEnd && suppressSticky && safeDesired >= 0 && safeDesired <= maxScrollOff) {
    return { match: null, bodyHeight: safeHistoryHeight, scrollTop: safeDesired };
  }

  const pinnedBodyHeight = safeHistoryHeight - 1;
  const maxScrollOn = Math.max(0, totalRows - pinnedBodyHeight);

  if (followingEnd) {
    const wantOff = resolveStickyPromptForViewport(
      index,
      maxScrollOff,
      safeHistoryHeight,
      effectiveWidth,
    );
    if (wantOff === null) {
      return { match: null, bodyHeight: safeHistoryHeight, scrollTop: maxScrollOff };
    }
    const wantOn = resolveStickyPromptForViewport(
      index,
      maxScrollOn,
      pinnedBodyHeight,
      effectiveWidth,
    );
    if (wantOn === null) {
      return { match: null, bodyHeight: safeHistoryHeight, scrollTop: maxScrollOff };
    }
    return { match: wantOn, bodyHeight: pinnedBodyHeight, scrollTop: maxScrollOn };
  }

  const clampedDesired = Math.max(0, Math.min(maxScrollOn, safeDesired));
  if (clampedDesired < maxScrollOff) {
    const match = resolveStickyPromptForViewport(
      index,
      clampedDesired,
      pinnedBodyHeight,
      effectiveWidth,
    );
    if (match !== null) {
      return { match, bodyHeight: pinnedBodyHeight, scrollTop: clampedDesired };
    }
    return { match: null, bodyHeight: safeHistoryHeight, scrollTop: clampedDesired };
  }

  const wantOn = resolveStickyPromptForViewport(
    index,
    maxScrollOn,
    pinnedBodyHeight,
    effectiveWidth,
  );
  if (clampedDesired === maxScrollOff) {
    if (wantOn === null) {
      return { match: null, bodyHeight: safeHistoryHeight, scrollTop: maxScrollOff };
    }
    const match = resolveStickyPromptForViewport(
      index,
      maxScrollOff,
      pinnedBodyHeight,
      effectiveWidth,
    );
    if (match !== null) {
      return { match, bodyHeight: pinnedBodyHeight, scrollTop: maxScrollOff };
    }
    return { match: null, bodyHeight: safeHistoryHeight, scrollTop: maxScrollOff };
  }

  if (wantOn !== null) {
    return { match: wantOn, bodyHeight: pinnedBodyHeight, scrollTop: maxScrollOn };
  }
  return { match: null, bodyHeight: safeHistoryHeight, scrollTop: maxScrollOff };
}

/**
 * Return true when a parked viewport at or past `maxScrollOff` suppresses an otherwise-matching
 * sticky prompt because pinning at `maxScrollOn` has no sticky prompt.
 */
export function isStickySuppressedAtEnd(
  index: StickyPromptLayoutIndex,
  totalHistoryHeight: number,
  desiredScrollTop: number,
  viewportWidth = index.width,
): boolean {
  const safeHistoryHeight = Math.max(0, Math.floor(totalHistoryHeight));
  const totalRows = index.totalRows;
  const effectiveWidth = Math.min(
    normalizeViewportWidth(index.width),
    normalizeViewportWidth(viewportWidth),
  );
  if (
    safeHistoryHeight < MIN_STICKY_HISTORY_ROWS ||
    effectiveWidth < MIN_STICKY_WIDTH ||
    totalRows <= safeHistoryHeight
  ) {
    return false;
  }
  const maxScrollOff = totalRows - safeHistoryHeight;
  const safeDesired = Number.isFinite(desiredScrollTop) ? Math.trunc(desiredScrollTop) : 0;
  if (safeDesired < maxScrollOff) return false;
  const pinnedBodyHeight = safeHistoryHeight - 1;
  const maxScrollOn = totalRows - pinnedBodyHeight;
  if (
    resolveStickyPromptForViewport(index, maxScrollOn, pinnedBodyHeight, effectiveWidth) !== null
  ) {
    return false;
  }
  return (
    resolveStickyPromptForViewport(index, maxScrollOff, pinnedBodyHeight, effectiveWidth) !== null
  );
}

/** Capture a `block + turn + row` anchor for the current top row of the transcript viewport. */
export function captureTranscriptAnchor(
  index: StickyPromptLayoutIndex,
  scrollTop: number,
): TranscriptAnchor | null {
  if (index.blocks.length === 0 || index.totalRows <= 0) return null;
  const safeTop = Math.max(0, Math.min(index.totalRows - 1, Math.trunc(scrollTop)));
  const blockIdx = findFirstBlockEndingAfter(index.blocks, safeTop);
  const block = index.blocks[Math.min(blockIdx, index.blocks.length - 1)];
  if (!block) return null;

  const hasContent = block.contentStartRow < block.contentEndRow;
  const inTrailingGap = hasContent && safeTop >= block.contentEndRow;
  const blockContentHeight = hasContent
    ? block.contentEndRow - block.startRow
    : Math.max(1, block.endRow - block.startRow);
  const blockRow = Math.max(0, Math.min(blockContentHeight - 1, safeTop - block.startRow));

  let turnRow = 0;
  let turnHeight = 1;
  if (block.turnId !== null && block.promptIndex >= 0) {
    const prompt = index.prompts[block.promptIndex];
    if (prompt) {
      turnHeight = Math.max(1, prompt.turnEndRow - prompt.turnStartRow);
      turnRow = Math.max(0, Math.min(turnHeight - 1, safeTop - prompt.turnStartRow));
    }
  }

  return {
    blockKey: block.blockKey,
    itemId: block.itemId,
    turnId: block.turnId,
    blockRow,
    blockContentHeight,
    inTrailingGap,
    turnRow,
    turnHeight,
    width: index.width,
  };
}

function mapAnchoredRow(
  oldOffset: number,
  oldHeight: number,
  newHeight: number,
  widthChanged: boolean,
): number {
  if (newHeight <= 1 || oldOffset <= 0) return 0;
  if (!widthChanged || oldHeight <= 1) {
    return Math.min(newHeight - 1, oldOffset);
  }
  return Math.min(newHeight - 1, Math.floor((oldOffset * newHeight) / oldHeight));
}

function resolveBlockRow(
  block: StickyPromptBlock,
  anchor: TranscriptAnchor,
  widthChanged: boolean,
): number {
  const blockHeight = Math.max(1, block.endRow - block.startRow);
  const hasContent = block.contentStartRow < block.contentEndRow;
  if (anchor.inTrailingGap) {
    const gapRow = hasContent ? block.contentEndRow : block.endRow - 1;
    return Math.max(block.startRow, Math.min(block.endRow - 1, gapRow));
  }
  const newContentHeight = hasContent ? block.contentEndRow - block.startRow : blockHeight;
  const mappedOffset = mapAnchoredRow(
    anchor.blockRow,
    anchor.blockContentHeight,
    newContentHeight,
    widthChanged,
  );
  return block.startRow + mappedOffset;
}

/**
 * Resolve a previously captured `TranscriptAnchor` into the new layout index.
 *
 * Resolution order:
 * 1. Exact block key (preserving proportional row offset on width reflow, exact row otherwise,
 *    and keeping trailing-gap anchors past the prompt body so sticky visibility does not flicker).
 * 2. Member item id across collapsed `tool-group` <-> expanded `tool` transitions (`Ctrl+O`).
 * 3. `turn + row` fallback when an individual block inside the turn was replaced or removed.
 */
export function resolveTranscriptAnchor(
  index: StickyPromptLayoutIndex,
  anchor: TranscriptAnchor,
): number | null {
  if (index.totalRows <= 0) return null;
  const widthChanged = anchor.width !== index.width;

  const exactIdx = index.blockIndexByKey.get(anchor.blockKey);
  if (exactIdx !== undefined) {
    const block = index.blocks[exactIdx]!;
    return resolveBlockRow(block, anchor, widthChanged);
  }

  if (anchor.itemId !== null) {
    const memberBlockIdx = index.blockIndexByMemberId.get(anchor.itemId);
    if (memberBlockIdx !== undefined) {
      const block = index.blocks[memberBlockIdx]!;
      if (block.kind === "tool-group") {
        return block.startRow;
      }
      return resolveBlockRow(block, anchor, widthChanged);
    }
  }

  if (anchor.turnId !== null) {
    const promptIdx = index.promptIndexById.get(anchor.turnId);
    if (promptIdx !== undefined) {
      const prompt = index.prompts[promptIdx]!;
      const newTurnHeight = Math.max(1, prompt.turnEndRow - prompt.turnStartRow);
      const mappedTurnRow = mapAnchoredRow(
        anchor.turnRow,
        anchor.turnHeight,
        newTurnHeight,
        widthChanged,
      );
      return prompt.turnStartRow + mappedTurnRow;
    }
  }

  return null;
}

/**
 * Format a sticky prompt preview as a single width-clamped terminal row.
 *
 * Sanitizes control sequences, control characters, bidi overrides, and line breaks before
 * truncating so untrusted prompts cannot break layout or inject escapes.
 */
export function formatStickyPromptLine(
  match: StickyPromptMatch,
  width: number,
  theme: ScreenTheme,
  copy: ScreenCopy,
): string {
  const safeWidth = Math.max(1, Math.floor(Number.isFinite(width) ? width : 1));
  const cleanPreview = sanitizeStickyPromptPreview(match.previewText);
  const gutterX = safeWidth >= 6 ? 1 : 0;
  const leftGutter = gutterX > 0 ? " ".repeat(gutterX) : "";
  const contentWidth = Math.max(1, safeWidth - gutterX);

  const fullPrefix = match.steering
    ? `${leftGutter}${theme.userMarker("»")} ${theme.accent(`${copy.steerLabel}:`)} `
    : `${leftGutter}${theme.userMarker("›")} `;
  const compactPrefix = match.steering
    ? `${leftGutter}${theme.userMarker("»")} `
    : `${leftGutter}${theme.userMarker("›")} `;

  const prefix =
    match.steering && visibleWidth(fullPrefix) >= contentWidth ? compactPrefix : fullPrefix;
  const prefixWidth = visibleWidth(prefix);

  let row: string;
  if (prefixWidth >= contentWidth) {
    const markerOnly = `${leftGutter}${theme.userMarker(match.steering ? "»" : "›")}`;
    const ellipsis = safeWidth > 1 ? "…" : "";
    row =
      visibleWidth(markerOnly) <= safeWidth && cleanPreview.length === 0
        ? markerOnly
        : truncateToWidth(`${prefix}${theme.userText(cleanPreview)}`, safeWidth, ellipsis);
  } else {
    const textBudget = Math.max(1, contentWidth - prefixWidth);
    const truncatedPreview = truncateToWidth(cleanPreview, textBudget, "…");
    row = `${prefix}${theme.userText(truncatedPreview)}`;
  }

  return shadeSurfaceLine(row, safeWidth, theme);
}
