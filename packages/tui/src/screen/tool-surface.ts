import {
  stripTerminalSequences,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import type { ToolCallMetrics } from "@prismshadow/penguin-cli-runtime/transcript";
import type { ScreenCopy } from "./copy.js";
import { closeOpenAnsiAtLineEnd, type ScreenTheme, type ToolSurfaceTone } from "./theme.js";
import type { CollapsedToolRow, ToolHeaderParts } from "./tool-summary.js";
import type { ScreenLocale, ToolRunStatus, ToolTranscriptItem } from "./types.js";

export const COLLAPSED_COMMAND_MAX_ROWS = 3;
export const COLLAPSED_PREVIEW_MAX_VISUAL_ROWS = 5;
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

export function toolSurfaceInset(width: number): number {
  return width >= 48 ? 2 : width >= 4 ? 1 : 0;
}

export function toolSurfaceInnerWidth(width: number): number {
  const safeWidth = Math.max(1, width);
  return Math.max(1, safeWidth - toolSurfaceInset(safeWidth) * 2);
}

export function hasToolSurfaceShading(
  theme: Pick<ScreenTheme, "colorEnabled" | "colorDepth">,
): boolean {
  return theme.colorEnabled && (theme.colorDepth === "truecolor" || theme.colorDepth === "256");
}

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
    return metrics.approvalPending ||
      metrics.isLive ||
      metrics.subagent?.running === true ||
      ACTIVE_METRIC_PHASES.has(metrics.phase)
      ? "pending"
      : "ok";
  }
  return item.status === "done" ? "ok" : "pending";
}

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

export function extractCommandText(header: ToolHeaderParts): string | undefined {
  if (header.command === undefined) return undefined;
  const trimmed = header.command.trim();
  const cmd = trimmed.startsWith("$ ") ? trimmed.slice(2).trimStart() : trimmed;
  return cmd.length > 0 ? cmd : undefined;
}

export function extractCommandDescription(header: ToolHeaderParts): string {
  const cmd = extractCommandText(header);
  const desc = header.primary.trim();
  if (!cmd || !desc) return "";
  const normalizedDesc = desc.startsWith("$ ") ? desc.slice(2).trimStart() : desc;
  return normalizedDesc.toLowerCase() === cmd.toLowerCase() ? "" : desc;
}

function truncateClean(text: string, maxWidth: number, ellipsis = "…"): string {
  const truncated = truncateToWidth(text, maxWidth, ellipsis);
  return !text.includes("\x1b") && truncated.includes("\x1b")
    ? stripTerminalSequences(truncated)
    : truncated;
}

function alignSafeStart(text: string, index: number): number {
  let i = Math.max(0, Math.min(index, text.length));
  while (i > 0 && i < text.length) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0xdc00 && code <= 0xdfff) ||
      code === 0x200d ||
      code === 0xfe0e ||
      code === 0xfe0f ||
      code === 0x20e3
    ) {
      i += 1;
    } else {
      break;
    }
  }
  return i;
}

function alignSafeEnd(text: string, index: number): number {
  let end = Math.max(0, Math.min(index, text.length));
  while (end > 0 && end < text.length) {
    const code = text.charCodeAt(end - 1);
    if ((code >= 0xd800 && code <= 0xdbff) || code === 0x200d) {
      end -= 1;
    } else {
      break;
    }
  }
  return end;
}

function boundRowPrefix(
  text: string,
  maxCells: number,
): { readonly text: string; readonly preTruncated: boolean } {
  if (text.length <= maxCells) return { text, preTruncated: false };
  const maxUnits = maxCells * 4;
  const preTruncated = text.length > maxUnits;
  const candidate = preTruncated ? text.slice(0, alignSafeEnd(text, maxUnits)) : text;
  if (visibleWidth(candidate) <= maxCells) return { text: candidate, preTruncated };
  return { text: truncateClean(candidate, maxCells, ""), preTruncated: true };
}

function boundRowSuffix(
  text: string,
  maxCells: number,
): { readonly text: string; readonly preTruncated: boolean } {
  if (text.length <= maxCells) return { text, preTruncated: false };
  const maxUnits = maxCells * 4;
  const rawStart = text.length > maxUnits ? alignSafeStart(text, text.length - maxUnits) : 0;
  const candidate = rawStart > 0 ? text.slice(rawStart) : text;
  if (visibleWidth(candidate) <= maxCells) return { text: candidate, preTruncated: rawStart > 0 };

  let lo = 0;
  let hi = candidate.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (visibleWidth(candidate.slice(alignSafeStart(candidate, mid))) <= maxCells) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }
  const start = alignSafeStart(candidate, lo);
  return { text: candidate.slice(start), preTruncated: rawStart > 0 || start > 0 };
}

function wrapStyledRow(styled: string, safeW: number): string[] {
  if (visibleWidth(styled) <= safeW) return [styled];
  const wrapped = wrapTextWithAnsi(styled, safeW);
  if (wrapped.length === 0) return [""];
  const hasAnsi = styled.includes("\x1b");
  return wrapped.map((part) => {
    const fitted = visibleWidth(part) <= safeW ? part : truncateClean(part, safeW, "…");
    return !hasAnsi && fitted.includes("\x1b") ? stripTerminalSequences(fitted) : fitted;
  });
}

export function appendForcedEllipsis(line: string, maxWidth: number): string {
  const safeW = Math.max(1, maxWidth);
  if (safeW === 1) return "…";
  const trimmed = line.trimEnd();
  const base = visibleWidth(trimmed) < safeW ? trimmed : truncateClean(trimmed, safeW - 1, "");
  return `${closeOpenAnsiAtLineEnd(base)}…`;
}

export interface WrappedCommandHeader {
  readonly lines: readonly string[];
  readonly truncated: boolean;
}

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
    return {
      lines: [truncateClean(combined, safeW, safeW > 1 ? "…" : "")],
      truncated: collapsed && visibleWidth(combined) > safeW,
    };
  }

  const cmdWidth = safeW - prefixW;
  if (visibleWidth(styledCommand) <= cmdWidth) {
    return { lines: [`${promptPrefix}${styledCommand}`], truncated: false };
  }

  const maxRows = Math.max(1, maxCollapsedRows);
  let input = styledCommand;
  let preTruncated = false;
  if (collapsed) {
    const maxBoundedCells = cmdWidth * (maxRows + 2);
    if (styledCommand.length > Math.max(512, maxBoundedCells * 2)) {
      const clipped = truncateClean(styledCommand, maxBoundedCells, "");
      if (clipped !== styledCommand) {
        input = closeOpenAnsiAtLineEnd(clipped);
        preTruncated = true;
      }
    }
  }

  const hasAnsi = input.includes("\x1b") || promptPrefix.includes("\x1b");
  const wrapped = wrapTextWithAnsi(input, cmdWidth);
  if (wrapped.length === 0) {
    return { lines: [truncateClean(promptPrefix.trimEnd(), safeW, "…")], truncated: false };
  }

  const truncated = collapsed && (preTruncated || wrapped.length > maxRows);
  const keepCount = collapsed ? Math.min(maxRows, wrapped.length) : wrapped.length;
  const contPrefix = " ".repeat(prefixW);
  const lines: string[] = [];
  for (let i = 0; i < keepCount; i += 1) {
    const part =
      truncated && i === keepCount - 1 ? appendForcedEllipsis(wrapped[i]!, cmdWidth) : wrapped[i]!;
    const row = `${i === 0 ? promptPrefix : contPrefix}${part}`;
    const fitted = visibleWidth(row) <= safeW ? row : truncateClean(row, safeW, "…");
    lines.push(!hasAnsi && fitted.includes("\x1b") ? stripTerminalSequences(fitted) : fitted);
  }
  return { lines, truncated };
}

export function isCommandHeaderTruncated(
  plainCommand: string,
  innerWidth: number,
  maxRows = COLLAPSED_COMMAND_MAX_ROWS,
): boolean {
  const safeW = Math.max(1, innerWidth);
  const clampedRows = Math.max(1, maxRows);
  if (safeW <= 2) return visibleWidth(plainCommand) > 0;
  const cmdWidth = safeW - 2;
  if (plainCommand.length <= cmdWidth && visibleWidth(plainCommand) <= cmdWidth) return false;
  if (plainCommand.length > Math.max(512, cmdWidth * (clampedRows + 4))) return true;
  return wrapTextWithAnsi(plainCommand, cmdWidth).length > clampedRows;
}

export interface CollapsedPreviewResult {
  readonly lines: readonly string[];
  readonly overflow: boolean;
}

export function formatCollapsedPreview(
  rawRows: readonly CollapsedToolRow[],
  styleRow: (row: CollapsedToolRow, boundedText: string) => string,
  innerWidth: number,
  failed: boolean,
  maxVisualRows = COLLAPSED_PREVIEW_MAX_VISUAL_ROWS,
): CollapsedPreviewResult {
  if (rawRows.length === 0) return { lines: [], overflow: false };
  const safeW = Math.max(1, innerWidth);
  const maxRows = Math.max(1, maxVisualRows);
  const maxCells = Math.max(256, safeW * (maxRows + 2));

  if (!failed) {
    const collected: string[][] = [];
    let keptVisualCount = 0;
    let overflow = false;

    for (let i = rawRows.length - 1; i >= 0; i -= 1) {
      const row = rawRows[i]!;
      const bounded = boundRowSuffix(row.text, maxCells);
      if (bounded.preTruncated) overflow = true;
      const visual = wrapStyledRow(styleRow(row, bounded.text), safeW);
      collected.push(visual);
      keptVisualCount += visual.length;
      if (keptVisualCount >= maxRows) {
        if (keptVisualCount > maxRows || i > 0) overflow = true;
        break;
      }
    }

    const flat = collected.reverse().flat();
    return { lines: flat.length > maxRows ? flat.slice(-maxRows) : flat, overflow };
  }

  // Failed output keeps primary error + tail and allocates from each row's start.
  const keptRows =
    rawRows.length <= maxRows
      ? rawRows
      : [rawRows[0]!, ...rawRows.slice(rawRows.length - (maxRows - 1))];
  let overflow = rawRows.length > maxRows;
  let totalVisual = 0;
  const kept = keptRows.map((row) => {
    const bounded = boundRowPrefix(row.text, maxCells);
    if (bounded.preTruncated) overflow = true;
    const lines = wrapStyledRow(styleRow(row, bounded.text), safeW);
    totalVisual += lines.length;
    return {
      lines,
      preTruncated: bounded.preTruncated,
      isError: row.tone === "danger" || ERROR_LINE_HINT_RE.test(bounded.text),
    };
  });

  if (!overflow && totalVisual <= maxRows) {
    return { lines: kept.flatMap((g) => g.lines), overflow: false };
  }

  const alloc = kept.map(() => 1);
  let remaining = maxRows - kept.length;
  for (const errorsOnly of [true, false]) {
    for (let i = 0; i < kept.length && remaining > 0; i += 1) {
      if (errorsOnly && !kept[i]!.isError) continue;
      const give = Math.min(kept[i]!.lines.length - alloc[i]!, remaining);
      if (give > 0) {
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
  return { lines, overflow: true };
}

export function hasCollapsedPreviewOverflow(
  rawRows: readonly CollapsedToolRow[],
  innerWidth: number,
  maxVisualRows = COLLAPSED_PREVIEW_MAX_VISUAL_ROWS,
): boolean {
  if (rawRows.length === 0) return false;
  const safeW = Math.max(1, innerWidth);
  const maxRows = Math.max(1, maxVisualRows);
  if (rawRows.length > maxRows) return true;
  const maxCells = Math.max(256, safeW * (maxRows + 2));
  let total = 0;
  for (const { text } of rawRows) {
    if (text.length > maxCells * 4) return true;
    const width = visibleWidth(text);
    if (width > maxCells) return true;
    total += width <= safeW ? 1 : Math.max(1, wrapTextWithAnsi(text, safeW).length);
    if (total > maxRows) return true;
  }
  return false;
}

export function formatOmissionLine(
  hiddenCount: number | null,
  showExpandHint: boolean,
  locale: ScreenLocale,
  innerWidth: number,
  theme: ScreenTheme,
): string {
  const safeW = Math.max(1, innerWidth);
  const zh = locale === "zh";
  const known = hiddenCount !== null && hiddenCount > 0 ? hiddenCount : null;
  const fullPrefix =
    known === null
      ? zh
        ? "…（部分输出已折叠"
        : "... (output folded"
      : zh
        ? `……（前 ${known} 行已省略`
        : `... (${known} earlier ${known === 1 ? "line" : "lines"}`;

  if (!showExpandHint) {
    return truncateClean(theme.dim(`${fullPrefix}${zh ? "）" : ")"}`), safeW, "…");
  }

  const full = zh
    ? `${theme.dim(`${fullPrefix}，`)}Ctrl+O${theme.dim(" 展开）")}`
    : `${theme.dim(`${fullPrefix}, `)}Ctrl+O${theme.dim(" to expand)")}`;
  if (visibleWidth(full) <= safeW) return full;

  const compactPrefix =
    known === null
      ? zh
        ? "…（输出已折叠，"
        : "... (folded, "
      : zh
        ? `……（前 ${known} 行，`
        : `... (${known} lines, `;
  const compact = `${theme.dim(compactPrefix)}Ctrl+O${theme.dim(zh ? "）" : ")")}`;
  return visibleWidth(compact) <= safeW ? compact : truncateClean(compact, safeW, "…");
}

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
  return visibleWidth(full) <= safeW ? full : truncateClean(theme.dim("Ctrl+O"), safeW, "…");
}

export function formatFallbackToolStatus(
  status: ToolRunStatus,
  failed: boolean,
  copy: ScreenCopy,
  theme: ScreenTheme,
): string {
  if (status === "denied" || status === "forbidden" || status === "error") {
    return theme.danger(copy.toolStatus(status));
  }
  if (failed) return theme.danger(copy.locale === "zh" ? "失败" : "failed");
  if (status === "running") return theme.accent(copy.toolStatus("running"));
  if (status === "approved") return theme.success(copy.toolStatus("approved"));
  if (status === "pending") return theme.dim(copy.toolStatus("pending"));
  return "";
}

export function normalizeStatsRow(rawStats: string): string {
  return rawStats.startsWith("  ") ? rawStats.slice(2) : rawStats;
}
