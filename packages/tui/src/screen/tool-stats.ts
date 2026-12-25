import { stripTerminalSequences, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { ToolCallMetrics, ToolMetricPhase } from "@prismshadow/penguin-cli-runtime/transcript";
import { formatCompactTokens } from "./footer-format.js";
import { sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import { createToolHighlightPalette } from "./tool-highlight.js";
import type { ScreenLocale } from "./types.js";

const INDENT = "  ";
const INTRA_GAP = "  ";
const INTRA_GAP_W = 2;
const PIPE_PLAIN = " | ";
const PIPE_W = 3;
const MIN_RIGHT_GAP = 2;
const LIVE_CTX_NUM_WIDTH = 6;
const ACTIVE_INLINE_RESERVE_EN = 60;
const ACTIVE_INLINE_RESERVE_ZH = 62;

const WAITING = new Set<ToolMetricPhase>(["preparing", "awaiting_approval", "approved"]);
const LIVE = new Set<ToolMetricPhase>(["running", "quiet", "waiting_remote"]);
const BLOCKED = new Set<ToolMetricPhase>(["denied", "forbidden"]);
type StyleKey = "dim" | "accent" | "warning" | "warningBold" | "danger";

const GROUP_STATUS = 0;
const GROUP_PRIMARY = 1;
const GROUP_SECONDARY = 2;
const GROUP_META = 6;

interface StatsField {
  readonly group: number;
  readonly priority: number;
  readonly styled: string;
  readonly width: number;
}

interface RightField {
  readonly styled: string;
  readonly width: number;
}

interface StatsStyles {
  readonly dim: (text: string) => string;
  readonly accent: (text: string) => string;
  readonly warning: (text: string) => string;
  readonly warningBold: (text: string) => string;
  readonly danger: (text: string) => string;
  readonly success: (text: string) => string;
  readonly diffAdd: (text: string) => string;
  readonly diffRemove: (text: string) => string;
}

const RICH_STYLES_CACHE = new Map<string, StatsStyles>();

function resolveStatsStyles(theme: ScreenTheme): StatsStyles {
  if (!theme.colorEnabled || (theme.colorDepth !== "truecolor" && theme.colorDepth !== "256")) {
    return theme;
  }
  const palette = createToolHighlightPalette(theme);
  const cached = RICH_STYLES_CACHE.get(palette.cacheKey);
  if (cached) return cached;
  const styles: StatsStyles = {
    dim: palette.muted,
    accent: palette.command,
    warning: palette.warn,
    warningBold: palette.warnStrong,
    danger: palette.fail,
    success: palette.pass,
    diffAdd: palette.diffAdd,
    diffRemove: palette.diffRemove,
  };
  RICH_STYLES_CACHE.set(palette.cacheKey, styles);
  return styles;
}

const PHASE_META: Partial<Record<ToolMetricPhase, readonly [string, string, StyleKey]>> = {
  preparing: ["preparing", "准备中", "dim"],
  awaiting_approval: ["awaiting approval", "等待批准", "warningBold"],
  approved: ["approved", "已批准", "accent"],
  running: ["running", "运行中", "accent"],
  quiet: ["quiet", "静默", "warning"],
  waiting_remote: ["waiting remote", "等待远程", "accent"],
  background: ["background", "后台运行", "accent"],
  failed: ["failed", "失败", "danger"],
  aborted: ["aborted", "已中断", "warning"],
  denied: ["denied", "已拒绝", "danger"],
  forbidden: ["forbidden", "策略禁止", "danger"],
  signaled: ["signaled", "信号终止", "danger"],
};

const isNonNeg = (v: number | null | undefined): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;
const isPos = (v: number | null | undefined): v is number =>
  typeof v === "number" && Number.isFinite(v) && v > 0;
const unit = (n: number, zh: boolean, z: string, one: string, many: string): string =>
  zh ? `${n} ${z}` : `${n} ${n === 1 ? one : many}`;
const trimZero = (n: number): string => n.toFixed(1).replace(/\.0$/, "");
const makeField = (
  group: number,
  priority: number,
  plain: string,
  style: (text: string) => string,
): StatsField => ({
  group,
  priority,
  styled: style(plain),
  width: visibleWidth(plain),
});

function fmtCompactMs(ms: number): string {
  if (ms < 999.5) return `${Math.round(ms)}ms`;
  if (ms < 9_950) return `${trimZero(ms / 1_000)}s`;
  const s = Math.round(ms / 1_000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m}m${s % 60}s` : `${m}m`;
  return m % 60 ? `${Math.floor(m / 60)}h${m % 60}m` : `${Math.floor(m / 60)}h`;
}

function fmtLiveMs(ms: number): string {
  if (ms < 60_000) return `${(Math.floor(ms / 100) / 10).toFixed(1)}s`.padStart(5);
  const s = Math.floor(ms / 1_000);
  const m = Math.floor(s / 60);
  const pad2 = (n: number) => String(n).padStart(2, "0");
  return m < 60 ? `${m}m${pad2(s % 60)}s`.padStart(5) : `${Math.floor(m / 60)}h${pad2(m % 60)}m`;
}

function fmtLiveAge(ms: number): string {
  const s = Math.floor(ms / 1_000);
  if (s < 60) return `${s}s`.padStart(3);
  const m = Math.floor(s / 60);
  return (m < 60 ? `${m}m` : `${Math.floor(m / 60)}h`).padStart(3);
}

function fmtLiveRate(bps: number): string {
  if (bps < 1_024) return `${Math.round(bps)} B/s`.padStart(9);
  const kib = bps / 1_024;
  if (kib < 999.5) return `${kib < 10 ? kib.toFixed(1) : Math.round(kib)} KiB/s`.padStart(9);
  const mib = kib / 1_024;
  if (mib < 999.5) return `${mib < 10 ? mib.toFixed(1) : Math.round(mib)} MiB/s`.padStart(9);
  return `${(mib / 1_024).toFixed(1)} GiB/s`.padStart(9);
}

function fmtBytes(bytes: number): string {
  if (bytes < 1_024) return `${Math.round(bytes)} B`;
  const kib = bytes / 1_024;
  if (kib < 1_023.5) return `${kib < 99.95 ? trimZero(kib) : Math.round(kib)} KiB`;
  const mib = kib / 1_024;
  return `${mib < 99.95 ? trimZero(mib) : Math.round(mib)} MiB`;
}

function buildContextField(
  m: ToolCallMetrics,
  contextStyle: (text: string) => string,
): RightField | null {
  if (m.approvalPending || WAITING.has(m.phase) || BLOCKED.has(m.phase) || m.phase === "aborted") {
    return null;
  }
  if (!isPos(m.estimatedOutputTokens)) return null;
  const tokenPart = `~${formatCompactTokens(Math.max(1, Math.round(m.estimatedOutputTokens)))}`;
  const plain = LIVE.has(m.phase)
    ? `ctx ${tokenPart.padStart(LIVE_CTX_NUM_WIDTH)} tok`
    : `ctx ${tokenPart} tok`;
  return { styled: contextStyle(plain), width: visibleWidth(plain) };
}

function buildLeftFields(
  m: ToolCallMetrics,
  zh: boolean,
  t: StatsStyles,
  speed: (text: string) => string,
): StatsField[] {
  const out: StatsField[] = [];
  const push = (field: StatsField | null | undefined) => {
    if (field && field.width > 0) out.push(field);
  };
  const dimId = (group: number, priority: number, s?: string) => {
    const clean = s ? sanitizeSingleLine(s) : "";
    if (clean) out.push(makeField(group, priority, clean, t.dim));
  };
  const pushPhase = (p: ToolMetricPhase, priority = 0) => {
    const meta = PHASE_META[p];
    if (meta) out.push(makeField(GROUP_STATUS, priority, zh ? meta[1] : meta[0], t[meta[2]]));
  };
  const ageField = (group: number, priority: number, ms: number, en: string, zhLbl: string) =>
    makeField(
      group,
      priority,
      zh ? `${zhLbl} ${fmtLiveAge(ms)} 前` : `${en} ${fmtLiveAge(ms)} ago`,
      ms >= 30_000 ? t.warningBold : ms >= 5_000 ? t.warning : t.dim,
    );
  const pushDiff = (d: { addedLines: number; removedLines: number } | undefined): void => {
    if (!d || !isNonNeg(d.addedLines) || !isNonNeg(d.removedLines)) return;
    const a = Math.trunc(d.addedLines);
    const r = Math.trunc(d.removedLines);
    const plain = `+${a} -${r}`;
    out.push({
      group: GROUP_PRIMARY,
      priority: 3,
      styled: `${(a > 0 ? t.diffAdd : t.dim)(`+${a}`)} ${(r > 0 ? t.diffRemove : t.dim)(`-${r}`)}`,
      width: visibleWidth(plain),
    });
  };
  const pushSub = (baseGroup: number): void => {
    const sub = m.subagent;
    if (!sub) return;
    const pend = isNonNeg(sub.pendingApprovalCount) ? Math.trunc(sub.pendingApprovalCount) : 0;
    const act = isNonNeg(sub.activeToolCount) ? Math.trunc(sub.activeToolCount) : 0;
    if (pend > 0) {
      out.push(
        makeField(baseGroup, 1, zh ? `${pend} 项待批准` : `${pend} awaiting approval`, t.warning),
      );
    }
    if (act > 0) {
      out.push(
        makeField(
          baseGroup + 1,
          3,
          unit(act, zh, "个活动工具", "active tool", "active tools"),
          t.accent,
        ),
      );
    }
    if (isNonNeg(sub.lastActivityAgeMs)) {
      out.push(ageField(baseGroup + 2, 4, sub.lastActivityAgeMs, "active", "活动"));
    }
    dimId(GROUP_META, 6, sub.sessionId);
  };

  const mcpLabel = m.mcp
    ? [m.mcp.server, m.mcp.tool].map(sanitizeSingleLine).filter(Boolean).join("/")
    : "";
  const mcpField = mcpLabel ? makeField(GROUP_META, 6, `MCP ${mcpLabel}`, t.dim) : null;

  if (m.approvalPending || WAITING.has(m.phase)) {
    pushPhase(m.approvalPending ? "awaiting_approval" : m.phase, 0);
    push(mcpField);
    return out;
  }

  if (LIVE.has(m.phase)) {
    pushPhase(m.phase, 0);
    if (isNonNeg(m.elapsedMs)) out.push(makeField(GROUP_STATUS, 2, fmtLiveMs(m.elapsedMs), t.dim));
    if (m.category === "subagent" && m.subagent) {
      pushSub(GROUP_PRIMARY);
      push(mcpField);
      return out;
    }
    if (isNonNeg(m.rateBytesPerSec)) {
      out.push(
        makeField(
          GROUP_PRIMARY,
          3,
          fmtLiveRate(m.rateBytesPerSec),
          m.rateBytesPerSec > 0 ? speed : t.dim,
        ),
      );
    }
    if (isNonNeg(m.lastOutputAgeMs)) {
      out.push(ageField(GROUP_SECONDARY, 4, m.lastOutputAgeMs, "last", "最近输出"));
    } else if (m.outputState === "never" && !m.hasOutput) {
      out.push(makeField(GROUP_SECONDARY, 4, zh ? "未收到输出" : "no output", t.dim));
    } else if (m.hasOutput) {
      out.push(makeField(GROUP_SECONDARY, 4, zh ? "最近输出 —" : "last —", t.dim));
    }
    push(mcpField);
    return out;
  }

  const bytesField =
    isNonNeg(m.command?.rawOutputBytes) && m.command.rawOutputBytes > 0
      ? makeField(GROUP_SECONDARY, 4, fmtBytes(m.command.rawOutputBytes), t.dim)
      : null;

  if (m.phase === "background") {
    pushPhase("background", 0);
    if (isNonNeg(m.elapsedMs)) {
      out.push(makeField(GROUP_STATUS, 2, fmtCompactMs(m.elapsedMs), t.dim));
    }
    dimId(GROUP_PRIMARY, 3, m.command?.processId);
    push(bytesField);
    if (m.subagent) pushSub(3);
    push(mcpField);
    return out;
  }

  const blocked = BLOCKED.has(m.phase);
  let outcome: StatsField | null = null;
  if (!blocked && m.command) {
    if (typeof m.command.signal === "string") {
      const sig = sanitizeSingleLine(m.command.signal);
      const plain = sig ? `${zh ? "信号" : "signal"} ${sig}` : zh ? "信号终止" : "signaled";
      outcome = makeField(GROUP_STATUS, 0, plain, t.danger);
    } else if (typeof m.command.exitCode === "number" && Number.isFinite(m.command.exitCode)) {
      const c = Math.trunc(m.command.exitCode);
      const neutral1 = c === 1 && m.result?.kind === "search" && m.result.count === 0;
      const style = c === 0 ? t.success : neutral1 ? t.dim : t.danger;
      outcome = makeField(GROUP_STATUS, 0, `${zh ? "退出" : "exit"} ${c}`, style);
    }
  }
  const hasPhaseLabel = m.phase === "failed" || m.phase === "aborted" || !outcome;
  if (hasPhaseLabel) pushPhase(m.phase, outcome ? 3 : 0);
  push(outcome);

  const r = blocked ? undefined : m.result;
  if (r?.kind === "file_write") {
    const cr = r.action === "created";
    const hasPrimary = out.some((f) => f.priority === 0);
    out.push(
      makeField(
        GROUP_STATUS,
        hasPrimary ? 1 : 0,
        cr ? (zh ? "新建" : "created") : zh ? "写入" : "wrote",
        cr ? t.success : t.dim,
      ),
    );
  }
  if (!blocked && isNonNeg(m.elapsedMs)) {
    out.push(makeField(GROUP_STATUS, 2, fmtCompactMs(m.elapsedMs), t.dim));
  }

  if (r?.kind === "file_read") {
    if (isNonNeg(r.images) && r.images > 0) {
      out.push(
        makeField(
          GROUP_PRIMARY,
          3,
          unit(Math.trunc(r.images), zh, "张图片", "image", "images"),
          t.dim,
        ),
      );
    } else if (isNonNeg(r.lines)) {
      const n = Math.trunc(r.lines);
      const tot = isNonNeg(r.totalLines) && r.totalLines > n ? Math.trunc(r.totalLines) : null;
      const rng = tot ? `${n}/${tot}` : r.hasMore ? `${n}+` : null;
      const plain = rng ? `${rng} ${zh ? "行" : "lines"}` : unit(n, zh, "行", "line", "lines");
      out.push(makeField(GROUP_PRIMARY, 3, plain, t.dim));
    }
  } else if (r?.kind === "file_write") {
    if (isNonNeg(r.lines)) {
      out.push(
        makeField(GROUP_PRIMARY, 3, unit(Math.trunc(r.lines), zh, "行", "line", "lines"), t.dim),
      );
    }
    pushDiff(r.diff);
    if (isNonNeg(r.bytes)) out.push(makeField(GROUP_SECONDARY, 4, fmtBytes(r.bytes), t.dim));
  } else if (r?.kind === "file_edit") {
    if (isNonNeg(r.replacements)) {
      out.push(
        makeField(
          GROUP_PRIMARY,
          4,
          unit(Math.trunc(r.replacements), zh, "处修改", "edit", "edits"),
          t.dim,
        ),
      );
    }
    pushDiff(r.diff);
  } else if (r?.kind === "search" && isNonNeg(r.count)) {
    const n = Math.trunc(r.count);
    if (r.unit === "files") {
      out.push(makeField(GROUP_PRIMARY, 3, unit(n, zh, "个文件", "file", "files"), t.dim));
    } else {
      const f = isNonNeg(r.fileCount) ? Math.trunc(r.fileCount) : null;
      const suf =
        f !== null ? (zh ? `（${f} 个文件）` : ` (${unit(f, false, "", "file", "files")})`) : "";
      out.push(
        makeField(GROUP_PRIMARY, 3, `${unit(n, zh, "处匹配", "match", "matches")}${suf}`, t.dim),
      );
    }
  }

  if (!blocked && r?.kind !== "file_write") push(bytesField);
  push(mcpField);
  dimId(GROUP_META, 6, m.subagent?.sessionId);
  return out;
}

function joinLeftFields(
  fields: readonly StatsField[],
  pipeStyled: string,
): { readonly styled: string; readonly width: number } {
  if (fields.length === 0) return { styled: "", width: 0 };
  let styled = fields[0]!.styled;
  let width = fields[0]!.width;
  let prevGroup = fields[0]!.group;
  for (let i = 1; i < fields.length; i += 1) {
    const field = fields[i]!;
    if (field.group === prevGroup) {
      styled += `${INTRA_GAP}${field.styled}`;
      width += INTRA_GAP_W + field.width;
    } else {
      styled += `${pipeStyled}${field.styled}`;
      width += PIPE_W + field.width;
    }
    prevGroup = field.group;
  }
  return { styled, width };
}

function fitLeftFields(
  fields: readonly StatsField[],
  budget: number,
  pipeStyled: string,
): readonly StatsField[] {
  if (fields.length === 0) return fields;
  const active = [...fields];
  const hasPrimary = active.some((f) => f.priority === 0);
  const floorField = hasPrimary
    ? null
    : active.reduce((best, cur) => (cur.priority < best.priority ? cur : best), active[0]!);

  while (joinLeftFields(active, pipeStyled).width > budget) {
    let dropIdx = -1;
    let worstPriority = -1;
    for (let i = active.length - 1; i >= 0; i -= 1) {
      const field = active[i]!;
      const protectedField = hasPrimary ? field.priority === 0 : field === floorField;
      if (protectedField) continue;
      if (field.priority > worstPriority) {
        worstPriority = field.priority;
        dropIdx = i;
      }
    }
    if (dropIdx < 0) break;
    active.splice(dropIdx, 1);
  }
  return active;
}

/** Render a single localized, width-bounded tool stats row (incl. 2-space indent) or `""`. */
export function renderToolStats(
  metrics: ToolCallMetrics,
  width: number,
  theme: ScreenTheme,
  locale: ScreenLocale,
): string {
  const avail = (Number.isFinite(width) ? Math.floor(width) : 0) - INDENT.length;
  if (avail <= 0) return "";
  const styles = resolveStatsStyles(theme);
  const leftFields = buildLeftFields(metrics, locale === "zh", styles, theme.footer.speed);
  const rightField = buildContextField(metrics, theme.footer.context);
  if (leftFields.length === 0 && !rightField) return "";

  const pipeStyled = styles.dim(PIPE_PLAIN);
  let body = "";

  if (leftFields.length === 0 && rightField) {
    if (rightField.width > avail) return "";
    body = `${" ".repeat(avail - rightField.width)}${rightField.styled}`;
  } else {
    let composedWithRight = false;
    if (rightField) {
      const leftBudget = avail - MIN_RIGHT_GAP - rightField.width;
      if (leftBudget > 0) {
        const fitted = fitLeftFields(leftFields, leftBudget, pipeStyled);
        const left = joinLeftFields(fitted, pipeStyled);
        if (left.width <= leftBudget) {
          const gap = avail - left.width - rightField.width;
          body = `${left.styled}${" ".repeat(gap)}${rightField.styled}`;
          composedWithRight = true;
        }
      }
    }
    if (!composedWithRight) {
      const fitted = fitLeftFields(leftFields, avail, pipeStyled);
      const left = joinLeftFields(fitted, pipeStyled);
      body =
        left.width <= avail
          ? left.styled
          : truncateToWidth(left.styled, avail, avail >= 2 ? "…" : "");
    }
  }

  const clean = stripTerminalSequences(body);
  return clean.trim() ? `${INDENT}${theme.colorEnabled ? body : clean}` : "";
}

/**
 * Render a single stats row with an inline trailing hint placed before any right-aligned context
 * estimate, returning `null` when all left fields, hint, and context cannot fit on one line.
 */
export function renderToolStatsWithHint(
  metrics: ToolCallMetrics,
  hint: string,
  width: number,
  theme: ScreenTheme,
  locale: ScreenLocale,
): string | null {
  const avail = (Number.isFinite(width) ? Math.floor(width) : 0) - INDENT.length;
  const cleanHint = sanitizeSingleLine(hint).trim();
  if (avail <= 0 || !cleanHint) return null;
  const styles = resolveStatsStyles(theme);
  const leftFields = buildLeftFields(metrics, locale === "zh", styles, theme.footer.speed);
  const rightField = buildContextField(metrics, theme.footer.context);
  if (leftFields.length === 0 && !rightField) return null;

  const pipeStyled = styles.dim(PIPE_PLAIN);
  const hintWidth = visibleWidth(cleanHint);
  const hintStyled = styles.dim(cleanHint);
  const left = joinLeftFields(leftFields, pipeStyled);
  const combinedStyled = left.width > 0 ? `${left.styled}${pipeStyled}${hintStyled}` : hintStyled;
  const combinedWidth = left.width > 0 ? left.width + PIPE_W + hintWidth : hintWidth;

  let body: string;
  if (rightField) {
    if (combinedWidth + MIN_RIGHT_GAP + rightField.width > avail) return null;
    body = `${combinedStyled}${" ".repeat(avail - combinedWidth - rightField.width)}${rightField.styled}`;
  } else {
    if (combinedWidth > avail) return null;
    body = combinedStyled;
  }

  const clean = stripTerminalSequences(body);
  return clean.trim() ? `${INDENT}${theme.colorEnabled ? body : clean}` : null;
}

export interface InlineToolStats {
  readonly styled: string;
  readonly width: number;
  readonly reservedWidth: number;
}

function isActiveMetrics(m: ToolCallMetrics): boolean {
  return (
    Boolean(m.approvalPending) ||
    Boolean(m.isLive) ||
    m.subagent?.running === true ||
    WAITING.has(m.phase) ||
    LIVE.has(m.phase)
  );
}

function inlineReservedWidth(
  m: ToolCallMetrics,
  actualWidth: number,
  zh: boolean,
  mcpFieldWidth: number,
): number {
  if (!isActiveMetrics(m)) return actualWidth;
  let reserve = zh ? ACTIVE_INLINE_RESERVE_ZH : ACTIVE_INLINE_RESERVE_EN;
  if (m.category === "mcp" || m.phase === "waiting_remote") {
    reserve += zh ? 2 : 7;
  } else if (m.category === "subagent") {
    reserve += zh ? 12 : 20;
  }
  if (mcpFieldWidth > 0) reserve += PIPE_W + mcpFieldWidth;
  return Math.max(actualWidth, reserve);
}

/**
 * Render a tight single-line metrics group (status/elapsed, bytes/rate, and ctx separated by
 * muted `" | "`) for right-aligned first-line placement on collapsed tools, or `null` when empty.
 */
export function renderInlineToolStats(
  metrics: ToolCallMetrics,
  theme: ScreenTheme,
  locale: ScreenLocale,
): InlineToolStats | null {
  const zh = locale === "zh";
  const styles = resolveStatsStyles(theme);
  const leftFields = buildLeftFields(metrics, zh, styles, theme.footer.speed);
  const rightField = buildContextField(metrics, theme.footer.context);
  if (leftFields.length === 0 && !rightField) return null;

  const pipeStyled = styles.dim(PIPE_PLAIN);
  const left = joinLeftFields(leftFields, pipeStyled);
  let body: string;
  let width: number;
  if (left.width > 0 && rightField) {
    body = `${left.styled}${pipeStyled}${rightField.styled}`;
    width = left.width + PIPE_W + rightField.width;
  } else if (left.width > 0) {
    body = left.styled;
    width = left.width;
  } else {
    body = rightField!.styled;
    width = rightField!.width;
  }

  const clean = stripTerminalSequences(body);
  if (!clean.trim()) return null;

  const mcpLabel = metrics.mcp
    ? [metrics.mcp.server, metrics.mcp.tool].map(sanitizeSingleLine).filter(Boolean).join("/")
    : "";
  const mcpFieldWidth = mcpLabel ? visibleWidth(`MCP ${mcpLabel}`) : 0;
  return {
    styled: theme.colorEnabled ? body : clean,
    width,
    reservedWidth: inlineReservedWidth(metrics, width, zh, mcpFieldWidth),
  };
}
