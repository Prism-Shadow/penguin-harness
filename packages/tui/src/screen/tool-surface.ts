import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { ToolCallMetrics } from "@prismshadow/penguin-cli-runtime/transcript";
import type { ScreenCopy } from "./copy.js";
import { closeOpenAnsiAtLineEnd, type ScreenTheme, type ToolSurfaceTone } from "./theme.js";
import type { CollapsedToolRow, ToolHeaderParts } from "./tool-summary.js";
import type { ScreenLocale, ToolRunStatus, ToolTranscriptItem } from "./types.js";

export const COLLAPSED_COMMAND_MAX_ROWS = 3;
export const COLLAPSED_PREVIEW_MAX_VISUAL_ROWS = 5;
const EXPANDED_COMMAND_MAX_ROWS = 64;
const ERROR_LINE_HINT_RE =
  /\b\w*Error\b|\berror\s+TS\d+|(?:^|[\s:])(?:error|fatal|panic|failed)\b/i;

export const ACTIVE_METRIC_PHASES = new Set<ToolCallMetrics["phase"]>([
  "preparing",
  "awaiting_approval",
  "approved",
  "running",
  "quiet",
  "waiting_remote",
]);

export const FAILED_METRIC_PHASES = new Set<ToolCallMetrics["phase"]>([
  "failed",
  "aborted",
  "denied",
  "forbidden",
  "signaled",
]);

/** Horizontal left/right inset inside a full-width tool block (1 space when width permits). */
export function toolSurfaceInset(width: number): number {
  return width >= 4 ? 1 : 0;
}

/** Usable inner text width inside a tool block after left/right 1-space insets. */
export function toolSurfaceInnerWidth(width: number): number {
  const safeWidth = Math.max(1, width);
  const inset = toolSurfaceInset(safeWidth);
  return Math.max(1, safeWidth - inset * 2);
}

/** Resolve the semantic background tone (`pending` / `ok` / `error`) for a tool block. */
export function resolveToolSurfaceTone(
  item: Pick<ToolTranscriptItem, "status">,
  metrics: ToolCallMetrics | undefined,
  failed: boolean,
): ToolSurfaceTone {
  if (
    failed ||
    item.status === "error" ||
    item.status === "denied" ||
    item.status === "forbidden" ||
    (metrics !== undefined && FAILED_METRIC_PHASES.has(metrics.phase))
  ) {
    return "error";
  }
  if (metrics !== undefined) {
    if (
      metrics.approvalPending ||
      metrics.isLive ||
      metrics.subagent?.running === true ||
      ACTIVE_METRIC_PHASES.has(metrics.phase)
    ) {
      return "pending";
    }
    return "ok";
  }
  return item.status === "done" ? "ok" : "pending";
}

/**
 * Apply 1-space horizontal inset and status-keyed full-width background shading to every
 * interior row of a tool block. Empty interior rows paint cleanly in 256/truecolor and stay
 * plain `""` under `NO_COLOR`/basic terminals.
 */
export function shadeToolSurfaceBlock(
  innerRows: readonly string[],
  width: number,
  tone: ToolSurfaceTone,
  theme: ScreenTheme,
): string[] {
  const safeWidth = Math.max(1, width);
  const inset = toolSurfaceInset(safeWidth);
  const padLeft = inset > 0 ? " ".repeat(inset) : "";
  return innerRows.map((row) =>
    theme.toolSurface.shadeRow(tone, row.length === 0 ? "" : `${padLeft}${row}`, safeWidth),
  );
}

/**
 * Extract the shell command from `ToolHeaderParts` without collapsing internal/quoted spaces.
 */
export function extractCommandText(header: ToolHeaderParts): string | undefined {
  if (header.command === undefined) return undefined;
  const trimmed = header.command.trim();
  const cmd = trimmed.startsWith("$ ") ? trimmed.slice(2).trimStart() : trimmed;
  return cmd.length > 0 ? cmd : undefined;
}

/**
 * Extract a non-duplicate human description for a shell tool (shown only when expanded).
 */
export function extractCommandDescription(header: ToolHeaderParts): string {
  const cmd = extractCommandText(header);
  if (!cmd) return "";
  const desc = header.primary.trim();
  if (!desc) return "";
  const normalizedDesc = desc.startsWith("$ ") ? desc.slice(2).trimStart() : desc;
  return normalizedDesc.toLowerCase() === cmd.toLowerCase() ? "" : desc;
}

/** Force a trailing ellipsis onto a visual line while clamping strictly to `maxWidth`. */
export function appendForcedEllipsis(line: string, maxWidth: number): string {
  const safeW = Math.max(1, maxWidth);
  if (safeW === 1) return "…";
  const trimmed = line.trimEnd();
  if (visibleWidth(trimmed) < safeW) {
    return `${closeOpenAnsiAtLineEnd(trimmed)}…`;
  }
  const head = closeOpenAnsiAtLineEnd(truncateToWidth(trimmed, safeW - 1, ""));
  return `${head}…`;
}

export interface WrappedCommandHeader {
  readonly lines: readonly string[];
  readonly truncated: boolean;
}

/**
 * Wrap a shell command under `$ ` with a 2-space hanging indent.
 * Collapsed mode caps at `maxCollapsedRows` visual rows and appends `…` when truncated.
 */
export function wrapCommandHeader(
  styledCommand: string,
  promptPrefix: string,
  innerWidth: number,
  collapsed: boolean,
  maxCollapsedRows = COLLAPSED_COMMAND_MAX_ROWS,
): WrappedCommandHeader {
  const safeW = Math.max(1, innerWidth);
  const prefixW = visibleWidth(promptPrefix);
  if (prefixW >= safeW) {
    const combined = `${promptPrefix}${styledCommand}`;
    const overflow = visibleWidth(combined) > safeW;
    return {
      lines: [truncateToWidth(combined, safeW, safeW > 1 ? "…" : "")],
      truncated: collapsed && overflow,
    };
  }

  const cmdWidth = Math.max(1, safeW - prefixW);
  const contPrefix = " ".repeat(prefixW);
  if (visibleWidth(styledCommand) <= cmdWidth) {
    return { lines: [`${promptPrefix}${styledCommand}`], truncated: false };
  }

  const maxRows = collapsed ? Math.max(1, maxCollapsedRows) : EXPANDED_COMMAND_MAX_ROWS;
  const maxBoundedCells = cmdWidth * (maxRows + 2);
  let input = styledCommand;
  let preTruncated = false;
  if (styledCommand.length > Math.max(512, maxBoundedCells * 2)) {
    const clipped = truncateToWidth(styledCommand, maxBoundedCells, "");
    if (clipped !== styledCommand) {
      input = closeOpenAnsiAtLineEnd(clipped);
      preTruncated = true;
    }
  }

  const wrapped = wrapTextWithAnsi(input, cmdWidth);
  if (wrapped.length === 0) {
    return { lines: [truncateToWidth(promptPrefix.trimEnd(), safeW, "…")], truncated: false };
  }

  const truncated = preTruncated || wrapped.length > maxRows;
  const keepCount = truncated ? maxRows : wrapped.length;
  const lines: string[] = [];
  for (let i = 0; i < keepCount; i += 1) {
    const prefix = i === 0 ? promptPrefix : contPrefix;
    const isEllipsisRow = truncated && i === keepCount - 1;
    const part = isEllipsisRow ? appendForcedEllipsis(wrapped[i]!, cmdWidth) : wrapped[i]!;
    const row = `${prefix}${part}`;
    lines.push(visibleWidth(row) <= safeW ? row : truncateToWidth(row, safeW, "…"));
  }
  return { lines, truncated: collapsed && truncated };
}

/** Fast check whether a plain command wraps beyond `maxRows` at `innerWidth`. */
export function isCommandHeaderTruncated(
  plainCommand: string,
  innerWidth: number,
  maxRows = COLLAPSED_COMMAND_MAX_ROWS,
): boolean {
  const safeW = Math.max(1, innerWidth);
  if (safeW <= 2) return visibleWidth(plainCommand) > Math.max(0, safeW - 2);
  const cmdWidth = safeW - 2;
  if (plainCommand.length <= cmdWidth && visibleWidth(plainCommand) <= cmdWidth) {
    return false;
  }
  if (plainCommand.length > Math.max(512, cmdWidth * (maxRows + 4))) {
    return true;
  }
  return wrapTextWithAnsi(plainCommand, cmdWidth).length > maxRows;
}

export interface CollapsedPreviewResult {
  readonly lines: readonly string[];
  readonly droppedVisualLines: number;
}

/**
 * Bound and wrap collapsed output rows to at most `maxVisualRows` (5) visual rows.
 * Normal output keeps the tail visual rows (Pi style); failed output preserves the start
 * of error lines so diagnostic headlines are never clipped away.
 */
export function formatCollapsedPreview(
  rawRows: readonly CollapsedToolRow[],
  styleRow: (row: CollapsedToolRow, boundedText: string) => string,
  innerWidth: number,
  failed: boolean,
  maxVisualRows = COLLAPSED_PREVIEW_MAX_VISUAL_ROWS,
): CollapsedPreviewResult {
  if (rawRows.length === 0) return { lines: [], droppedVisualLines: 0 };
  const safeW = Math.max(1, innerWidth);
  const maxRows = Math.max(1, maxVisualRows);
  const maxCharsPerRow = Math.max(256, safeW * (maxRows + 2));
  const candidateRows = !failed && rawRows.length > maxRows ? rawRows.slice(-maxRows) : rawRows;
  const preDropped = rawRows.length - candidateRows.length;

  const groups: {
    readonly lines: readonly string[];
    readonly preTruncated: boolean;
    readonly isError: boolean;
  }[] = [];
  let totalVisual = 0;
  let anyPreTruncated = false;

  for (const row of candidateRows) {
    let text = row.text;
    let preTruncated = false;
    if (text.length > maxCharsPerRow) {
      text = text.slice(0, maxCharsPerRow);
      preTruncated = true;
      anyPreTruncated = true;
    }
    const styled = styleRow(row, text);
    let visual: string[];
    if (visibleWidth(styled) <= safeW) {
      visual = [styled];
    } else {
      visual = wrapTextWithAnsi(styled, safeW).map((part) =>
        visibleWidth(part) <= safeW ? part : truncateToWidth(part, safeW, "…"),
      );
      if (visual.length === 0) visual = [""];
    }
    totalVisual += visual.length;
    groups.push({
      lines: visual,
      preTruncated,
      isError: row.tone === "danger" || ERROR_LINE_HINT_RE.test(text),
    });
  }

  if (totalVisual <= maxRows && !anyPreTruncated && preDropped === 0) {
    const flat: string[] = [];
    for (const g of groups) {
      for (const line of g.lines) flat.push(line);
    }
    return { lines: flat, droppedVisualLines: 0 };
  }

  if (!failed) {
    const flat: string[] = [];
    for (const g of groups) {
      for (let i = 0; i < g.lines.length; i += 1) {
        const line = g.lines[i]!;
        flat.push(
          g.preTruncated && i === g.lines.length - 1 ? appendForcedEllipsis(line, safeW) : line,
        );
      }
    }
    const lines = flat.length > maxRows ? flat.slice(-maxRows) : flat;
    const dropped = preDropped + Math.max(anyPreTruncated ? 1 : 0, flat.length - lines.length);
    return { lines, droppedVisualLines: dropped };
  }

  // Failed output: keep up to maxRows logical groups (preserving primary error + tail),
  // allocating visual rows from each line's start so error headlines remain intact.
  const kept =
    groups.length <= maxRows
      ? groups
      : [groups[0]!, ...groups.slice(groups.length - (maxRows - 1))];
  const alloc = kept.map(() => 1);
  let remaining = maxRows - kept.length;
  for (let pass = 0; pass < 2 && remaining > 0; pass += 1) {
    for (let i = 0; i < kept.length && remaining > 0; i += 1) {
      if (pass === 0 && !kept[i]!.isError) continue;
      const need = kept[i]!.lines.length - alloc[i]!;
      if (need > 0) {
        const give = Math.min(need, remaining);
        alloc[i]! += give;
        remaining -= give;
      }
    }
  }

  const lines: string[] = [];
  for (let i = 0; i < kept.length; i += 1) {
    const g = kept[i]!;
    const take = Math.min(alloc[i]!, g.lines.length);
    const clipped = g.preTruncated || take < g.lines.length;
    for (let j = 0; j < take; j += 1) {
      const line = g.lines[j]!;
      lines.push(clipped && j === take - 1 ? appendForcedEllipsis(line, safeW) : line);
    }
  }
  const dropped = Math.max(anyPreTruncated ? 1 : 0, totalVisual - lines.length);
  return { lines, droppedVisualLines: dropped };
}

/** Fast estimate whether collapsed preview rows wrap past `maxVisualRows` at `innerWidth`. */
export function hasCollapsedPreviewOverflow(
  rawRows: readonly CollapsedToolRow[],
  innerWidth: number,
  maxVisualRows = COLLAPSED_PREVIEW_MAX_VISUAL_ROWS,
): boolean {
  if (rawRows.length === 0) return false;
  const safeW = Math.max(1, innerWidth);
  const maxRows = Math.max(1, maxVisualRows);
  let total = 0;
  for (const row of rawRows) {
    if (row.text.length > Math.max(256, safeW * (maxRows + 2))) return true;
    const w = visibleWidth(row.text);
    if (w <= safeW) {
      total += 1;
    } else {
      total += Math.max(1, wrapTextWithAnsi(row.text, safeW).length);
    }
    if (total > maxRows) return true;
  }
  return false;
}

/** Format the muted omission line placed above collapsed output previews. */
export function formatOmissionLine(
  hiddenCount: number,
  showExpandHint: boolean,
  locale: ScreenLocale,
  innerWidth: number,
  theme: ScreenTheme,
): string {
  const safeW = Math.max(1, innerWidth);
  const zh = locale === "zh";
  if (!showExpandHint) {
    const text = zh
      ? `……（前 ${hiddenCount} 行已省略）`
      : `... (${hiddenCount} earlier ${hiddenCount === 1 ? "line" : "lines"})`;
    return truncateToWidth(theme.dim(text), safeW, "…");
  }
  const full = zh
    ? `${theme.dim(`……（前 ${hiddenCount} 行已省略，`)}Ctrl+O${theme.dim(" 展开）")}`
    : `${theme.dim(`... (${hiddenCount} earlier ${hiddenCount === 1 ? "line" : "lines"}, `)}Ctrl+O${theme.dim(" to expand)")}`;
  if (visibleWidth(full) <= safeW) return full;

  const compact = zh
    ? `${theme.dim(`……（前 ${hiddenCount} 行，`)}Ctrl+O${theme.dim("）")}`
    : `${theme.dim(`... (${hiddenCount} lines, `)}Ctrl+O${theme.dim(")")}`;
  if (visibleWidth(compact) <= safeW) return compact;
  return truncateToWidth(compact, safeW, "…");
}

/** Format a compact expand hint when only a long command header was truncated (no hidden output). */
export function formatCommandExpandHint(
  locale: ScreenLocale,
  innerWidth: number,
  theme: ScreenTheme,
): string {
  const safeW = Math.max(1, innerWidth);
  const full =
    locale === "zh"
      ? `${theme.dim("……（")}Ctrl+O${theme.dim(" 展开）")}`
      : `${theme.dim("... (")}Ctrl+O${theme.dim(" to expand)")}`;
  if (visibleWidth(full) <= safeW) return full;
  return truncateToWidth(theme.dim("Ctrl+O"), safeW, "…");
}

/**
 * Format fallback status for the bottom row when a tool has no metrics (or empty metrics).
 * Ensures running, pending, approved, error, denied, forbidden, and inferred failures remain
 * legible everywhere, including `NO_COLOR`.
 */
export function formatFallbackToolStatus(
  status: ToolRunStatus,
  failed: boolean,
  copy: ScreenCopy,
  theme: ScreenTheme,
): string {
  if (status === "denied" || status === "forbidden" || status === "error") {
    return theme.danger(copy.toolStatus(status));
  }
  if (failed) {
    return theme.danger(copy.locale === "zh" ? "失败" : "failed");
  }
  if (status === "running") return theme.accent(copy.toolStatus("running"));
  if (status === "approved") return theme.success(copy.toolStatus("approved"));
  if (status === "pending") return theme.dim(copy.toolStatus("pending"));
  return "";
}

/** Strip `renderToolStats`'s 2-space indent so metrics align cleanly with the tool surface inset. */
export function normalizeStatsRow(rawStats: string): string {
  return rawStats.startsWith("  ") ? rawStats.slice(2) : rawStats;
}
