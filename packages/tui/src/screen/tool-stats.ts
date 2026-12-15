import { stripTerminalSequences, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { ToolCallMetrics, ToolMetricPhase } from "@prismshadow/penguin-cli-runtime/transcript";
import { sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import { createToolHighlightPalette } from "./tool-highlight.js";
import type { ScreenLocale } from "./types.js";

const INDENT = "  ";
const WAITING = new Set<ToolMetricPhase>(["preparing", "awaiting_approval", "approved"]);
const LIVE = new Set<ToolMetricPhase>(["running", "quiet", "waiting_remote"]);
type StyleKey = "dim" | "accent" | "warning" | "warningBold" | "danger";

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
const unit = (n: number, zh: boolean, z: string, one: string, many: string): string =>
  zh ? `${n} ${z}` : `${n} ${n === 1 ? one : many}`;
const trimZero = (n: number): string => n.toFixed(1).replace(/\.0$/, "");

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

function buildSegments(
  m: ToolCallMetrics,
  zh: boolean,
  t: StatsStyles,
  speed: (text: string) => string,
): string[] {
  const out: string[] = [];
  const push = (v: string | null | undefined) => v && out.push(v);
  const dimId = (s?: string) =>
    push(s ? sanitizeSingleLine(s) && t.dim(sanitizeSingleLine(s)) : "");
  const phase = (p: ToolMetricPhase) => {
    const meta = PHASE_META[p];
    if (meta) out.push(t[meta[2]](zh ? meta[1] : meta[0]));
  };
  const ageSeg = (ms: number, en: string, zhLbl: string): string =>
    (ms >= 30_000 ? t.warningBold : ms >= 5_000 ? t.warning : t.dim)(
      zh ? `${zhLbl} ${fmtLiveAge(ms)} 前` : `${en} ${fmtLiveAge(ms)} ago`,
    );
  const pushDiff = (d: { addedLines: number; removedLines: number } | undefined): void => {
    if (!d || !isNonNeg(d.addedLines) || !isNonNeg(d.removedLines)) return;
    const a = Math.trunc(d.addedLines);
    const r = Math.trunc(d.removedLines);
    out.push(`${(a > 0 ? t.diffAdd : t.dim)(`+${a}`)} ${(r > 0 ? t.diffRemove : t.dim)(`-${r}`)}`);
  };
  const pushSub = (): void => {
    const sub = m.subagent;
    if (!sub) return;
    const pend = isNonNeg(sub.pendingApprovalCount) ? Math.trunc(sub.pendingApprovalCount) : 0;
    const act = isNonNeg(sub.activeToolCount) ? Math.trunc(sub.activeToolCount) : 0;
    if (pend > 0) out.push(t.warning(zh ? `${pend} 项待批准` : `${pend} awaiting approval`));
    if (act > 0) out.push(t.accent(unit(act, zh, "个活动工具", "active tool", "active tools")));
    if (isNonNeg(sub.lastActivityAgeMs)) out.push(ageSeg(sub.lastActivityAgeMs, "active", "活动"));
    dimId(sub.sessionId);
  };

  const mcpLabel = m.mcp
    ? [m.mcp.server, m.mcp.tool].map(sanitizeSingleLine).filter(Boolean).join("/")
    : "";
  const mcp = mcpLabel ? t.dim(`MCP ${mcpLabel}`) : null;

  if (m.approvalPending || WAITING.has(m.phase)) {
    phase(m.approvalPending ? "awaiting_approval" : m.phase);
    push(mcp);
    return out;
  }
  if (LIVE.has(m.phase)) {
    phase(m.phase);
    if (isNonNeg(m.elapsedMs)) out.push(t.dim(fmtLiveMs(m.elapsedMs)));
    push(mcp);
    if (m.category === "subagent" && m.subagent) {
      pushSub();
      return out;
    }
    if (isNonNeg(m.rateBytesPerSec)) {
      out.push((m.rateBytesPerSec > 0 ? speed : t.dim)(fmtLiveRate(m.rateBytesPerSec)));
    }
    if (isNonNeg(m.lastOutputAgeMs)) out.push(ageSeg(m.lastOutputAgeMs, "last", "最近输出"));
    else if (m.outputState === "never" && !m.hasOutput)
      out.push(t.dim(zh ? "未收到输出" : "no output"));
    else if (m.hasOutput) out.push(t.dim(zh ? "最近输出 —" : "last —"));
    return out;
  }
  const bytes =
    isNonNeg(m.command?.rawOutputBytes) && m.command.rawOutputBytes > 0
      ? t.dim(fmtBytes(m.command.rawOutputBytes))
      : null;
  if (m.phase === "background") {
    phase("background");
    dimId(m.command?.processId);
    if (isNonNeg(m.elapsedMs)) out.push(t.dim(fmtCompactMs(m.elapsedMs)));
    push(bytes);
    if (m.subagent) pushSub();
    push(mcp);
    return out;
  }

  const blocked = m.phase === "denied" || m.phase === "forbidden";
  let outcome: string | null = null;
  if (!blocked && m.command) {
    if (typeof m.command.signal === "string") {
      const sig = sanitizeSingleLine(m.command.signal);
      outcome = t.danger(sig ? `${zh ? "信号" : "signal"} ${sig}` : zh ? "信号终止" : "signaled");
    } else if (typeof m.command.exitCode === "number" && Number.isFinite(m.command.exitCode)) {
      const c = Math.trunc(m.command.exitCode);
      const neutral1 = c === 1 && m.result?.kind === "search" && m.result.count === 0;
      outcome = (c === 0 ? t.success : neutral1 ? t.dim : t.danger)(`${zh ? "退出" : "exit"} ${c}`);
    }
  }
  if (m.phase === "failed" || m.phase === "aborted" || !outcome) phase(m.phase);
  push(outcome);
  if (!blocked && isNonNeg(m.elapsedMs)) out.push(t.dim(fmtCompactMs(m.elapsedMs)));

  const r = m.result;
  if (r?.kind === "file_read") {
    if (isNonNeg(r.images) && r.images > 0)
      out.push(t.dim(unit(Math.trunc(r.images), zh, "张图片", "image", "images")));
    else if (isNonNeg(r.lines)) {
      const n = Math.trunc(r.lines);
      const tot = isNonNeg(r.totalLines) && r.totalLines > n ? Math.trunc(r.totalLines) : null;
      const rng = tot ? `${n}/${tot}` : r.hasMore ? `${n}+` : null;
      out.push(t.dim(rng ? `${rng} ${zh ? "行" : "lines"}` : unit(n, zh, "行", "line", "lines")));
    }
  } else if (r?.kind === "file_write") {
    const cr = r.action === "created";
    out.push((cr ? t.success : t.dim)(cr ? (zh ? "新建" : "created") : zh ? "写入" : "wrote"));
    if (isNonNeg(r.lines)) out.push(t.dim(unit(Math.trunc(r.lines), zh, "行", "line", "lines")));
    if (isNonNeg(r.bytes)) out.push(t.dim(fmtBytes(r.bytes)));
    pushDiff(r.diff);
  } else if (r?.kind === "file_edit") {
    if (isNonNeg(r.replacements))
      out.push(t.dim(unit(Math.trunc(r.replacements), zh, "处修改", "edit", "edits")));
    pushDiff(r.diff);
  } else if (r?.kind === "search" && isNonNeg(r.count)) {
    const n = Math.trunc(r.count);
    if (r.unit === "files") out.push(t.dim(unit(n, zh, "个文件", "file", "files")));
    else {
      const f = isNonNeg(r.fileCount) ? Math.trunc(r.fileCount) : null;
      const suf =
        f !== null ? (zh ? `（${f} 个文件）` : ` (${unit(f, false, "", "file", "files")})`) : "";
      out.push(t.dim(`${unit(n, zh, "处匹配", "match", "matches")}${suf}`));
    }
  }
  if (!blocked) push(bytes);
  push(mcp);
  dimId(m.subagent?.sessionId);
  return out;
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
  const segments = buildSegments(metrics, locale === "zh", styles, theme.footer.speed);
  if (segments.length === 0) return "";
  const sep = styles.dim(" · ");
  let body = "";
  let used = 0;
  for (const part of segments) {
    const next = used === 0 ? visibleWidth(part) : used + 3 + visibleWidth(part);
    if (next <= avail) {
      body = used === 0 ? part : `${body}${sep}${part}`;
      used = next;
    } else {
      if (used === 0) body = truncateToWidth(part, avail, avail >= 2 ? "…" : "");
      break;
    }
  }
  const clean = stripTerminalSequences(body);
  return clean.trim() ? `${INDENT}${theme.colorEnabled ? body : clean}` : "";
}
