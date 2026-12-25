import {
  sliceByColumn,
  stripTerminalSequences,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
  type AutocompleteItem,
} from "@earendil-works/pi-tui";
import { sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";

const PRIMARY_COL_MIN = 12;
const PRIMARY_COL_MAX = 32;
const PRIMARY_COL_RATIO = 0.38;
const PRIMARY_COL_GAP = 2;
const MIN_SIDE_BY_SIDE_CONTENT_WIDTH = 41;
const MIN_SIDE_BY_SIDE_DESC_WIDTH = 14;
const MAX_WRAPPED_DESC_LINES = 3;
const SCROLL_INDICATOR_RE = /^\s*\((\d+)\/(\d+)\)\s*$/;
const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

interface SlashMenuItemMeasure {
  readonly labelWidth: number;
  readonly description: string;
  readonly descWidth: number;
}

interface SlashMenuItemsCache {
  readonly length: number;
  readonly measures: readonly SlashMenuItemMeasure[];
  lastContentWidth: number;
  lastDetailBudget: number;
}

const slashMenuCache = new WeakMap<readonly AutocompleteItem[], SlashMenuItemsCache>();

function getSlashMenuCache(items: readonly AutocompleteItem[]): SlashMenuItemsCache {
  const existing = slashMenuCache.get(items);
  if (existing && existing.length === items.length) {
    return existing;
  }
  const measures: SlashMenuItemMeasure[] = [];
  for (const item of items) {
    const rawLabel = item.label || item.value;
    const description = item.description ? sanitizeSingleLine(item.description) : "";
    measures.push({
      labelWidth: visibleWidth(rawLabel),
      description,
      descWidth: description.length > 0 ? visibleWidth(description) : 0,
    });
  }
  const cache: SlashMenuItemsCache = {
    length: items.length,
    measures,
    lastContentWidth: -1,
    lastDetailBudget: 0,
  };
  slashMenuCache.set(items, cache);
  return cache;
}

function resolveSlashDetailBudget(
  cache: SlashMenuItemsCache,
  params: {
    readonly contentWidth: number;
    readonly useSideBySide: boolean;
    readonly maxLabelWidth: number;
    readonly fullLabelWidth: number;
    readonly sideBySideDescWidth: number;
    readonly wrapWidth: number;
    readonly canShowNarrowDetail: boolean;
  },
): number {
  const {
    contentWidth,
    useSideBySide,
    maxLabelWidth,
    fullLabelWidth,
    sideBySideDescWidth,
    wrapWidth,
    canShowNarrowDetail,
  } = params;
  if (cache.lastContentWidth === contentWidth) {
    return cache.lastDetailBudget;
  }

  let reserved = 0;
  if (!useSideBySide) {
    if (canShowNarrowDetail) {
      for (const measure of cache.measures) {
        if (measure.descWidth === 0) continue;
        if (measure.descWidth <= wrapWidth) {
          if (reserved < 1) reserved = 1;
          continue;
        }
        const wrappedCount = Math.max(1, wrapTextWithAnsi(measure.description, wrapWidth).length);
        if (wrappedCount > reserved) {
          reserved = Math.min(MAX_WRAPPED_DESC_LINES, wrappedCount);
          if (reserved >= MAX_WRAPPED_DESC_LINES) break;
        }
      }
    }
  } else {
    for (const measure of cache.measures) {
      const labelLimit = measure.descWidth > 0 ? maxLabelWidth : fullLabelWidth;
      const labelExtra = measure.labelWidth > labelLimit ? 1 : 0;
      if (measure.descWidth <= sideBySideDescWidth) {
        if (labelExtra > reserved) reserved = labelExtra;
        continue;
      }
      if (measure.descWidth <= wrapWidth) {
        const total = labelExtra + 1;
        if (total > reserved) reserved = total;
        continue;
      }
      const wrappedCount = Math.max(1, wrapTextWithAnsi(measure.description, wrapWidth).length);
      const total = Math.min(MAX_WRAPPED_DESC_LINES, labelExtra + wrappedCount);
      if (total > reserved) {
        reserved = total;
        if (reserved >= MAX_WRAPPED_DESC_LINES) break;
      }
    }
  }

  cache.lastContentWidth = contentWidth;
  cache.lastDetailBudget = reserved;
  return reserved;
}

export interface MatchSpan {
  readonly start: number;
  readonly end: number;
}

export interface RenderedSlashMenu {
  readonly lines: string[];
  /** Maps each rendered row to its 0-based visible item offset in SelectList (undefined for scroll footer). */
  readonly rowToVisibleOffset: readonly (number | undefined)[];
}

export interface SlashMenuRenderOptions {
  readonly items: readonly AutocompleteItem[];
  readonly prefix: string;
  readonly selectedIndex: number;
  readonly maxVisible: number;
  readonly width: number;
  readonly paddingX: number;
  readonly theme: ScreenTheme;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function mergeIndicesToSpans(indices: readonly number[]): MatchSpan[] {
  if (indices.length === 0) return [];
  const sorted = [...new Set(indices)].sort((a, b) => a - b);
  const spans: MatchSpan[] = [];
  let start = sorted[0]!;
  let end = start + 1;
  for (let i = 1; i < sorted.length; i += 1) {
    const idx = sorted[i]!;
    if (idx === end) {
      end += 1;
    } else {
      spans.push({ start, end });
      start = idx;
      end = idx + 1;
    }
  }
  spans.push({ start, end });
  return spans;
}

function matchSingleTokenIndices(tokenLower: string, textLower: string): number[] | null {
  if (tokenLower.length === 0) return [];
  const contiguous = textLower.indexOf(tokenLower);
  if (contiguous !== -1) {
    const out: number[] = [];
    for (let i = 0; i < tokenLower.length; i += 1) {
      out.push(contiguous + i);
    }
    return out;
  }
  const positions: number[] = [];
  let searchFrom = 0;
  for (let i = 0; i < tokenLower.length; i += 1) {
    const found = textLower.indexOf(tokenLower[i]!, searchFrom);
    if (found === -1) return null;
    positions.push(found);
    searchFrom = found + 1;
  }
  return positions;
}

/**
 * Compute character highlight spans for `query` within `text` (case-insensitive).
 * Prefers contiguous substring matches and falls back to token/subsequence matches
 * matching `PenguinAutocompleteProvider`'s fuzzy filter behavior.
 */
export function findMatchSpans(text: string, query: string): readonly MatchSpan[] {
  const trimmed = query.trim();
  if (trimmed.length === 0 || text.length === 0) return [];

  const textLower = text.toLowerCase();
  // Guard against rare locale case-folding length changes so slice offsets stay exact.
  if (textLower.length !== text.length) return [];

  const queryLower = trimmed.toLowerCase();
  const directIdx = textLower.indexOf(queryLower);
  if (directIdx !== -1) {
    return [{ start: directIdx, end: directIdx + queryLower.length }];
  }

  const tokens = queryLower.split(/[\s/]+/).filter((t) => t.length > 0);
  if (tokens.length === 0) return [];

  const allIndices: number[] = [];
  for (const token of tokens) {
    const matched = matchSingleTokenIndices(token, textLower);
    if (matched === null) return [];
    for (const idx of matched) allIndices.push(idx);
  }
  return mergeIndicesToSpans(allIndices);
}

function clipPlainWithSpans(
  text: string,
  spans: readonly MatchSpan[],
  maxWidth: number,
  ellipsis: string,
): { readonly text: string; readonly spans: readonly MatchSpan[] } {
  if (maxWidth <= 0) return { text: "", spans: [] };
  if (visibleWidth(text) <= maxWidth) return { text, spans };

  const ellipsisWidth = visibleWidth(ellipsis);
  if (ellipsisWidth >= maxWidth) {
    return { text: sliceByColumn(ellipsis, 0, maxWidth, true), spans: [] };
  }
  const cut = sliceByColumn(text, 0, maxWidth - ellipsisWidth, true);
  const clippedSpans: MatchSpan[] = [];
  for (const span of spans) {
    if (span.start >= cut.length) break;
    const end = Math.min(span.end, cut.length);
    if (end > span.start) {
      clippedSpans.push({ start: span.start, end });
    }
  }
  return { text: `${cut}${ellipsis}`, spans: clippedSpans };
}

function clipMiddleWithSpans(
  text: string,
  spans: readonly MatchSpan[],
  maxWidth: number,
  ellipsis = "…",
): { readonly text: string; readonly spans: readonly MatchSpan[] } {
  if (maxWidth <= 0) return { text: "", spans: [] };
  if (visibleWidth(text) <= maxWidth) return { text, spans };

  const ellipsisWidth = visibleWidth(ellipsis);
  if (ellipsisWidth >= maxWidth) {
    return { text: sliceByColumn(ellipsis, 0, maxWidth, true), spans: [] };
  }

  const budget = maxWidth - ellipsisWidth;
  const targetTail = budget <= 1 ? 0 : Math.ceil(budget / 2);
  const segments = [...graphemeSegmenter.segment(text)];

  let tailStartSeg = segments.length;
  let tailWidth = 0;
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const w = visibleWidth(segments[i]!.segment);
    if (tailWidth + w > targetTail) break;
    tailWidth += w;
    tailStartSeg = i;
  }

  const headBudget = budget - tailWidth;
  let headEndSeg = 0;
  let headWidth = 0;
  for (let i = 0; i < tailStartSeg; i += 1) {
    const w = visibleWidth(segments[i]!.segment);
    if (headWidth + w > headBudget) break;
    headWidth += w;
    headEndSeg = i + 1;
  }

  // Reclaim any column left unused by a wide CJK grapheme at the head boundary for the suffix.
  let remaining = budget - headWidth - tailWidth;
  while (tailStartSeg > headEndSeg && remaining > 0) {
    const w = visibleWidth(segments[tailStartSeg - 1]!.segment);
    if (w > remaining) break;
    tailStartSeg -= 1;
    tailWidth += w;
    remaining -= w;
  }

  const headEndIdx = headEndSeg < segments.length ? segments[headEndSeg]!.index : text.length;
  const tailStartIdx = tailStartSeg < segments.length ? segments[tailStartSeg]!.index : text.length;
  const head = text.slice(0, headEndIdx);
  const tail = text.slice(tailStartIdx);
  const tailOutOffset = head.length + ellipsis.length;

  const clippedSpans: MatchSpan[] = [];
  for (const span of spans) {
    if (span.start < headEndIdx) {
      const end = Math.min(span.end, headEndIdx);
      if (end > span.start) {
        clippedSpans.push({ start: span.start, end });
      }
    }
    if (span.end > tailStartIdx) {
      const start = Math.max(span.start, tailStartIdx) - tailStartIdx + tailOutOffset;
      const end = span.end - tailStartIdx + tailOutOffset;
      if (end > start) {
        clippedSpans.push({ start, end });
      }
    }
  }
  return { text: `${head}${ellipsis}${tail}`, spans: clippedSpans };
}

function applyHighlightSpans(
  text: string,
  spans: readonly MatchSpan[],
  baseStyle: (s: string) => string,
  matchStyle: (s: string) => string,
  colorEnabled: boolean,
): string {
  if (text.length === 0) return "";
  if (!colorEnabled || spans.length === 0) return baseStyle(text);

  let out = "";
  let pos = 0;
  for (const span of spans) {
    const start = Math.max(pos, Math.min(span.start, text.length));
    const end = Math.max(start, Math.min(span.end, text.length));
    if (start > pos) {
      out += baseStyle(text.slice(pos, start));
    }
    if (end > start) {
      out += matchStyle(text.slice(start, end));
    }
    pos = end;
  }
  if (pos < text.length) {
    out += baseStyle(text.slice(pos));
  }
  return out;
}

function ensureLineReset(line: string, colorEnabled: boolean): string {
  if (!colorEnabled || !line.includes("\x1b[") || line.endsWith("\x1b[0m")) {
    return line;
  }
  return `${line}\x1b[0m`;
}

function truncateBounded(
  text: string,
  maxWidth: number,
  ellipsis: string,
  colorEnabled: boolean,
): string {
  if (maxWidth <= 0) return "";
  if (visibleWidth(text) <= maxWidth) return text;
  if (!colorEnabled) {
    const ellipsisWidth = visibleWidth(ellipsis);
    if (ellipsisWidth === 0) return sliceByColumn(text, 0, maxWidth, true);
    if (maxWidth <= ellipsisWidth) return sliceByColumn(ellipsis, 0, maxWidth, true);
    return `${sliceByColumn(text, 0, maxWidth - ellipsisWidth, true)}${ellipsis}`;
  }
  return ensureLineReset(truncateToWidth(text, maxWidth, ellipsis), true);
}

function wrapStyledDescription(
  description: string,
  spans: readonly MatchSpan[],
  maxWidth: number,
  maxLines: number,
  baseStyle: (s: string) => string,
  matchStyle: (s: string) => string,
  colorEnabled: boolean,
): string[] {
  const safeWidth = Math.max(1, maxWidth);
  const styled = applyHighlightSpans(description, spans, baseStyle, matchStyle, colorEnabled);
  const wrapped = wrapTextWithAnsi(styled, safeWidth).map((line) =>
    ensureLineReset(truncateBounded(line, safeWidth, "", colorEnabled), colorEnabled),
  );
  if (wrapped.length <= maxLines) return wrapped;
  const kept = wrapped.slice(0, maxLines - 1);
  const tail = wrapped.slice(maxLines - 1).join(" ");
  kept.push(truncateBounded(tail, safeWidth, "…", colorEnabled));
  return kept;
}

function padRowToWidth(content: string, width: number): string {
  const safeWidth = Math.max(1, width);
  const clipped =
    visibleWidth(content) > safeWidth ? sliceByColumn(content, 0, safeWidth, true) : content;
  const pad = " ".repeat(Math.max(0, safeWidth - visibleWidth(clipped)));
  return `${clipped}${pad}`;
}

/**
 * Inspect `pi-tui`'s rendered autocomplete lines to extract the currently selected index
 * without touching private `Editor` or `SelectList` fields. Returns `null` if the rendered
 * lines do not match the expected slash suggestion snapshot (triggering safe fallback).
 */
export function resolveSelectedSlashIndex(
  rawMenuLines: readonly string[],
  items: readonly AutocompleteItem[],
  maxVisible: number,
  paddingX: number,
): number | null {
  if (rawMenuLines.length === 0 || items.length === 0) return null;

  const lastPlain = stripTerminalSequences(rawMenuLines[rawMenuLines.length - 1]!);
  const scrollMatch = SCROLL_INDICATOR_RE.exec(lastPlain);

  let selectedIndex: number;
  let itemRowCount: number;
  if (scrollMatch) {
    const oneBased = Number.parseInt(scrollMatch[1]!, 10);
    const total = Number.parseInt(scrollMatch[2]!, 10);
    if (total !== items.length || oneBased < 1 || oneBased > items.length) {
      return null;
    }
    selectedIndex = oneBased - 1;
    itemRowCount = rawMenuLines.length - 1;
  } else {
    itemRowCount = rawMenuLines.length;
    if (itemRowCount !== items.length) return null;
    let found = -1;
    for (let i = 0; i < itemRowCount; i += 1) {
      const plain = stripTerminalSequences(rawMenuLines[i]!).slice(paddingX);
      if (plain.startsWith("→ ")) {
        found = i;
        break;
      }
    }
    if (found === -1) return null;
    selectedIndex = found;
  }

  const startIndex = Math.max(
    0,
    Math.min(selectedIndex - Math.floor(maxVisible / 2), items.length - maxVisible),
  );
  const expectedVisible = Math.min(items.length, maxVisible);
  if (itemRowCount !== expectedVisible) return null;

  const selectedVisibleRow = selectedIndex - startIndex;
  if (selectedVisibleRow < 0 || selectedVisibleRow >= itemRowCount) return null;
  const selectedRowPlain = stripTerminalSequences(rawMenuLines[selectedVisibleRow]!).slice(
    paddingX,
  );
  if (!selectedRowPlain.startsWith("→ ")) return null;

  // Verify the highlighted row's primary label corresponds to `items[selectedIndex]`.
  const item = items[selectedIndex]!;
  const label = item.label || item.value;
  const afterArrow = selectedRowPlain.slice(2).trimStart();
  if (label.length > 0 && afterArrow.length > 0 && afterArrow[0] !== label[0]) {
    return null;
  }

  return selectedIndex;
}

/**
 * Render the slash command suggestion menu with:
 * - Accent match highlighting on matched characters (command name first, else description)
 * - Stable width-derived primary/description columns that do not jitter on selection or filtering
 * - Reserved detail rows after options (never inserted inline) for overflowing labels/descriptions
 *   or narrow-width descriptions, keeping row positions and total height stable across selection
 * - Zero ANSI codes when `theme.colorEnabled === false`
 * - Exact row-to-visible-item mapping for mouse selection
 */
export function renderSlashSuggestionMenu(options: SlashMenuRenderOptions): RenderedSlashMenu {
  const { items, prefix, maxVisible, theme } = options;
  const safeWidth = Math.max(1, options.width);
  const paddingX = Math.min(options.paddingX, Math.max(0, Math.floor((safeWidth - 1) / 2)));
  const contentWidth = Math.max(1, safeWidth - paddingX * 2);
  const leftPad = " ".repeat(paddingX);

  const clampedSelected = clamp(options.selectedIndex, 0, Math.max(0, items.length - 1));
  const startIndex = Math.max(
    0,
    Math.min(clampedSelected - Math.floor(maxVisible / 2), items.length - maxVisible),
  );
  const endIndex = Math.min(startIndex + maxVisible, items.length);

  const query = prefix.startsWith("/") ? prefix.slice(1) : prefix;
  const prefixWidth = 2;
  const useSideBySide = contentWidth >= MIN_SIDE_BY_SIDE_CONTENT_WIDTH;
  const maxAllowedPrimary = Math.max(
    PRIMARY_COL_MIN,
    Math.min(PRIMARY_COL_MAX, contentWidth - prefixWidth - MIN_SIDE_BY_SIDE_DESC_WIDTH),
  );
  const effectivePrimaryWidth = useSideBySide
    ? clamp(Math.floor(contentWidth * PRIMARY_COL_RATIO), PRIMARY_COL_MIN, maxAllowedPrimary)
    : Math.max(1, contentWidth - prefixWidth);
  const maxLabelWidth = useSideBySide
    ? Math.max(1, effectivePrimaryWidth - PRIMARY_COL_GAP)
    : Math.max(1, contentWidth - prefixWidth);
  const fullLabelWidth = Math.max(1, contentWidth - prefixWidth);
  const sideBySideDescWidth = useSideBySide
    ? Math.max(1, contentWidth - prefixWidth - effectivePrimaryWidth)
    : 0;

  const wrapIndent = useSideBySide
    ? "  "
    : contentWidth >= 14
      ? "    "
      : contentWidth >= 8
        ? "  "
        : "";
  const wrapWidth = Math.max(1, contentWidth - wrapIndent.length);
  const cache = getSlashMenuCache(items);
  const reservedDetailLines = resolveSlashDetailBudget(cache, {
    contentWidth,
    useSideBySide,
    maxLabelWidth,
    fullLabelWidth,
    sideBySideDescWidth,
    wrapWidth,
    canShowNarrowDetail: contentWidth >= 4,
  });

  const lines: string[] = [];
  const rowToVisibleOffset: Array<number | undefined> = [];
  let selectedDetail: {
    readonly rawLabel: string;
    readonly labelSpans: readonly MatchSpan[];
    readonly description: string;
    readonly descSpans: readonly MatchSpan[];
    readonly labelWidth: number;
    readonly descWidth: number;
  } | null = null;

  for (let i = startIndex; i < endIndex; i += 1) {
    const item = items[i]!;
    const measure = cache.measures[i]!;
    const isSelected = i === clampedSelected;
    const visibleOffset = i - startIndex;
    const rawLabel = item.label || item.value;
    const description = measure.description;

    let labelSpans: readonly MatchSpan[] = [];
    if (query.length > 0) {
      if (rawLabel.startsWith("/")) {
        labelSpans = findMatchSpans(rawLabel.slice(1), query).map((s) => ({
          start: s.start + 1,
          end: s.end + 1,
        }));
      } else {
        labelSpans = findMatchSpans(rawLabel, query);
      }
    }
    const descSpans: readonly MatchSpan[] =
      query.length > 0 && labelSpans.length === 0 && description.length > 0
        ? findMatchSpans(description, query)
        : [];

    if (isSelected) {
      selectedDetail = {
        rawLabel,
        labelSpans,
        description,
        descSpans,
        labelWidth: measure.labelWidth,
        descWidth: measure.descWidth,
      };
    }

    const rowPrefix = isSelected ? theme.accentBold("→ ") : "  ";
    const labelBaseStyle = isSelected ? theme.bold : (s: string) => s;
    const labelMatchStyle = theme.accentBold;
    const descBaseStyle = isSelected ? (s: string) => s : theme.dim;
    const descMatchStyle = isSelected ? theme.accentBold : theme.accent;

    if (useSideBySide) {
      const effectiveLabelMax = description.length === 0 ? fullLabelWidth : maxLabelWidth;
      const clippedLabel = clipMiddleWithSpans(rawLabel, labelSpans, effectiveLabelMax, "…");
      const styledLabel = applyHighlightSpans(
        clippedLabel.text,
        clippedLabel.spans,
        labelBaseStyle,
        labelMatchStyle,
        theme.colorEnabled,
      );

      if (description.length === 0) {
        lines.push(padRowToWidth(`${leftPad}${rowPrefix}${styledLabel}`, safeWidth));
        rowToVisibleOffset.push(visibleOffset);
        continue;
      }

      const gap = " ".repeat(
        Math.max(PRIMARY_COL_GAP, effectivePrimaryWidth - visibleWidth(clippedLabel.text)),
      );
      const clippedDesc = clipPlainWithSpans(description, descSpans, sideBySideDescWidth, "…");
      const styledDesc = applyHighlightSpans(
        clippedDesc.text,
        clippedDesc.spans,
        descBaseStyle,
        descMatchStyle,
        theme.colorEnabled,
      );
      lines.push(
        padRowToWidth(`${leftPad}${rowPrefix}${styledLabel}${gap}${styledDesc}`, safeWidth),
      );
      rowToVisibleOffset.push(visibleOffset);
      continue;
    }

    const clippedLabel = clipMiddleWithSpans(rawLabel, labelSpans, maxLabelWidth, "…");
    const styledLabel = applyHighlightSpans(
      clippedLabel.text,
      clippedLabel.spans,
      labelBaseStyle,
      labelMatchStyle,
      theme.colorEnabled,
    );
    lines.push(padRowToWidth(`${leftPad}${rowPrefix}${styledLabel}`, safeWidth));
    rowToVisibleOffset.push(visibleOffset);
  }

  if (reservedDetailLines > 0) {
    const detailLines: string[] = [];
    if (selectedDetail !== null) {
      if (!useSideBySide) {
        if (selectedDetail.description.length > 0) {
          const wrapped = wrapStyledDescription(
            selectedDetail.description,
            selectedDetail.descSpans,
            wrapWidth,
            reservedDetailLines,
            theme.dim,
            theme.accentBold,
            theme.colorEnabled,
          );
          for (const line of wrapped) {
            detailLines.push(`${leftPad}${wrapIndent}${line}`);
          }
        }
      } else {
        const labelLimit = selectedDetail.descWidth > 0 ? maxLabelWidth : fullLabelWidth;
        const labelOverflow = selectedDetail.labelWidth > labelLimit;
        const descOverflow = selectedDetail.descWidth > sideBySideDescWidth;
        if (labelOverflow) {
          const clippedFull = clipMiddleWithSpans(
            selectedDetail.rawLabel,
            selectedDetail.labelSpans,
            wrapWidth,
            "…",
          );
          const styledFull = applyHighlightSpans(
            clippedFull.text,
            clippedFull.spans,
            theme.bold,
            theme.accentBold,
            theme.colorEnabled,
          );
          detailLines.push(`${leftPad}${wrapIndent}${styledFull}`);
        }
        if (descOverflow && detailLines.length < reservedDetailLines) {
          const wrapped = wrapStyledDescription(
            selectedDetail.description,
            selectedDetail.descSpans,
            wrapWidth,
            reservedDetailLines - detailLines.length,
            theme.dim,
            theme.accentBold,
            theme.colorEnabled,
          );
          for (const line of wrapped) {
            detailLines.push(`${leftPad}${wrapIndent}${line}`);
          }
        }
      }
    }

    for (let k = 0; k < reservedDetailLines; k += 1) {
      lines.push(padRowToWidth(detailLines[k] ?? "", safeWidth));
      rowToVisibleOffset.push(undefined);
    }
  }

  if (startIndex > 0 || endIndex < items.length) {
    const scrollText = `  (${clampedSelected + 1}/${items.length})`;
    lines.push(
      padRowToWidth(
        `${leftPad}${theme.dim(truncateBounded(scrollText, contentWidth, "", theme.colorEnabled))}`,
        safeWidth,
      ),
    );
    rowToVisibleOffset.push(undefined);
  }

  return { lines, rowToVisibleOffset };
}
