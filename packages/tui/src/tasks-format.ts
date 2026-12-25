/**
 * Localized EN/ZH formatters for subagent `/tasks` rows and child detail views.
 *
 * Keeps presentation consistent with the TUI design language: explicit `~` for estimated or
 * stale values, `+` for partial pricing, `last` / `上次` distinction for settled speed and
 * cache-hit readings, hidden quantiles below `n20`, and compact narrow-screen layouts.
 */
import { humanizeTokens } from "@prismshadow/penguin-server/cli";
import { humanizeDuration } from "@prismshadow/penguin-cli-runtime/transcript";
import { formatElapsedSeconds } from "./elapsed.js";
import type { ScreenLocale } from "./screen/types.js";
import type { ChildCostData, ChildSpeedMetrics, ChildTokenMetrics } from "./subagent-metrics.js";

/** Formats a non-negative duration in ms compactly (`339ms`, `1.1s`, `22.5s`, `1m12s`, `1h2m3s`). */
export function formatDurationCompact(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "";
  if (ms >= 3_600_000) return formatElapsedSeconds(Math.round(ms / 1000));
  return humanizeDuration(ms);
}

/** Formats subagent elapsed time cleanly without `0ms` jitter (`0s`, `0.5s`, `22.5s`, `1m12s`). */
export function formatElapsedCompact(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "";
  if (ms < 100) return "0s";
  if (ms < 1000) return `${(ms / 1000).toFixed(1)}s`;
  return formatDurationCompact(ms);
}

/** Formats a reliable client-clock age since the latest live child event. */
export function formatActivityAge(ms: number, locale: ScreenLocale): string {
  if (!Number.isFinite(ms) || ms < 0) return "";
  if (ms < 100) return locale === "zh" ? "刚刚活跃" : "active just now";
  if (ms < 10_000) {
    const s = (ms / 1000).toFixed(1).replace(/\.0$/, "");
    return locale === "zh" ? `${s}s 前活跃` : `active ${s}s ago`;
  }
  if (ms < 60_000) {
    const s = Math.round(ms / 1000);
    return locale === "zh" ? `${s}s 前活跃` : `active ${s}s ago`;
  }
  const dur = formatDurationCompact(ms);
  return locale === "zh" ? `${dur} 前活跃` : `active ${dur} ago`;
}

/** Formats a compact tool-count label for `/tasks` list rows (omits zero to avoid noise). */
export function formatToolCountCompact(
  totalCount: number,
  activeCount: number,
  locale: ScreenLocale,
): string | undefined {
  if (totalCount <= 0) return undefined;
  if (activeCount > 1 && activeCount === totalCount) {
    return locale === "zh" ? `${activeCount} 个工具运行中` : `${activeCount} active tools`;
  }
  if (activeCount > 0 && totalCount > activeCount) {
    return locale === "zh"
      ? `${activeCount} 运行，共 ${totalCount} 工具`
      : `${activeCount} active, ${totalCount} tools`;
  }
  return locale === "zh"
    ? `${totalCount} 次工具`
    : totalCount === 1
      ? "1 tool"
      : `${totalCount} tools`;
}

/** Formats the child detail view's `Tools` row (`description` + full `detail`). */
export function formatToolsDetail(
  totalCount: number,
  activeCount: number,
  activeTools: readonly string[],
  hasTranscript: boolean,
  locale: ScreenLocale,
): { readonly description: string; readonly detail: string } | undefined {
  if (!hasTranscript && totalCount === 0) return undefined;
  if (totalCount === 0) {
    const zero = locale === "zh" ? "0 次" : "0";
    return { description: zero, detail: zero };
  }
  const base =
    activeCount > 0
      ? locale === "zh"
        ? `${activeCount} 运行中，共 ${totalCount} 次`
        : `${activeCount} active, ${totalCount} total`
      : locale === "zh"
        ? `共 ${totalCount} 次`
        : `${totalCount} total`;

  if (activeTools.length === 0) {
    return { description: base, detail: base };
  }
  const extra = activeTools.length - 1;
  const first = activeTools[0]!;
  const descTool =
    extra > 0 ? (locale === "zh" ? `${first}（另有 ${extra} 个）` : `${first} (+${extra})`) : first;
  const fullTools = activeTools.join(locale === "zh" ? "、" : ", ");
  return {
    description: `${base} — ${descTool}`,
    detail: `${base} — ${fullTools}`,
  };
}

function formatContextText(
  tokens: ChildTokenMetrics,
  locale: ScreenLocale,
  narrow: boolean,
): string | undefined {
  const prefix = tokens.contextStale ? "~" : "";
  if (tokens.contextTokens !== undefined) {
    if (narrow && tokens.contextPercent !== undefined) {
      return locale === "zh"
        ? `上下文 ${prefix}${tokens.contextPercent}%`
        : `ctx ${prefix}${tokens.contextPercent}%`;
    }
    const windowPart =
      tokens.contextWindow !== undefined
        ? `/${humanizeTokens(tokens.contextWindow)}${
            tokens.contextPercent !== undefined ? ` (${tokens.contextPercent}%)` : ""
          }`
        : "";
    const value = `${prefix}${humanizeTokens(tokens.contextTokens)}${windowPart}`;
    return locale === "zh" ? `上下文 ${value}` : `ctx ${value}`;
  }
  if (tokens.contextStale) {
    return locale === "zh" ? "上下文 ~待更新" : "ctx ~stale";
  }
  return undefined;
}

/** Formats a child's own token usage and context summary (`compact` | `narrow` | `detail`). */
export function formatChildTokens(
  tokens: ChildTokenMetrics | undefined,
  locale: ScreenLocale,
  mode: "compact" | "narrow" | "detail",
): string | undefined {
  if (!tokens) return undefined;
  const sep = locale === "zh" ? "，" : ", ";
  const parts: string[] = [];

  if (mode === "narrow") {
    const ctx = formatContextText(tokens, locale, true);
    if (tokens.totalTokens !== undefined) {
      parts.push(`${humanizeTokens(tokens.totalTokens)} tok`);
    }
    if (ctx) parts.push(ctx);
    return parts.length > 0 ? parts.join(" ") : undefined;
  }

  if (tokens.totalTokens !== undefined) {
    let tokText = `${humanizeTokens(tokens.totalTokens)} tokens`;
    if (
      mode === "detail" &&
      tokens.inputTokens !== undefined &&
      tokens.outputTokens !== undefined
    ) {
      const rw =
        tokens.cacheRead !== undefined && tokens.cacheWrite !== undefined
          ? ` R${humanizeTokens(tokens.cacheRead)} W${humanizeTokens(tokens.cacheWrite)}`
          : "";
      tokText += ` (↑${humanizeTokens(tokens.inputTokens)} ↓${humanizeTokens(tokens.outputTokens)}${rw})`;
    }
    parts.push(tokText);
  }

  if (mode === "detail" && tokens.cacheHitPercent !== undefined) {
    const rounded = Math.round(tokens.cacheHitPercent * 10) / 10;
    const pct = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
    parts.push(locale === "zh" ? `最近 CH ${pct}%` : `last CH ${pct}%`);
  }

  const ctx = formatContextText(tokens, locale, false);
  if (ctx) parts.push(ctx);

  if (mode === "detail" && tokens.nestedSubagentTokens !== undefined) {
    parts.push(
      locale === "zh"
        ? `另含嵌套子 Agent ${humanizeTokens(tokens.nestedSubagentTokens)} tokens`
        : `+${humanizeTokens(tokens.nestedSubagentTokens)} nested`,
    );
  }

  return parts.length > 0 ? parts.join(sep) : undefined;
}

function formatSpeedRate(v: number): string {
  return v >= 100 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, "");
}

function formatTtft(ms: number): string {
  const rounded = Math.round(ms);
  if (rounded < 1000) return `${rounded}ms`;
  const s = ms / 1000;
  return `${s >= 10 ? Math.round(s) : s.toFixed(1).replace(/\.0$/, "")}s`;
}

/**
 * Formats measured per-child model speed, explicitly labeling settled/non-decoding readings
 * with `last` / `上次` and hiding p10/p95 quantiles until `n20`.
 */
export function formatChildSpeed(
  speed: ChildSpeedMetrics | undefined,
  locale: ScreenLocale,
  mode: "compact" | "detail",
): string | undefined {
  if (!speed) return undefined;
  const lastPrefix = speed.isLast ? (locale === "zh" ? "上次 " : "last ") : "";
  const tpsText =
    speed.tps !== undefined
      ? `${lastPrefix}${speed.tpsEstimated ? "~" : ""}${formatSpeedRate(speed.tps)} tok/s`
      : undefined;
  const ttftText =
    speed.ttftMs !== undefined ? `${lastPrefix}TTFT ${formatTtft(speed.ttftMs)}` : undefined;

  if (mode === "compact") {
    return tpsText ?? ttftText;
  }

  const sep = locale === "zh" ? "，" : ", ";
  const parts: string[] = [];
  if (tpsText) parts.push(tpsText);
  if (ttftText) parts.push(ttftText);
  if (speed.tpsMean !== undefined) {
    if (speed.tpsP10 !== undefined && speed.tpsP95 !== undefined) {
      parts.push(
        `μ${formatSpeedRate(speed.tpsMean)} p10 ${formatSpeedRate(speed.tpsP10)} p95 ${formatSpeedRate(speed.tpsP95)} n${speed.sampleCount}`,
      );
    } else {
      parts.push(`μ${formatSpeedRate(speed.tpsMean)} (n${speed.sampleCount})`);
    }
  }
  return parts.length > 0 ? parts.join(sep) : undefined;
}

function formatCompactUsd(usd: number): string {
  const abs = Math.abs(usd);
  if (abs === 0) return "$0.00";
  if (abs < 0.001) {
    const sig = Number(usd.toPrecision(4)).toLocaleString("en-US", {
      maximumSignificantDigits: 4,
      useGrouping: false,
    });
    return `$${sig}`;
  }
  if (abs < 0.01) {
    return `$${usd.toFixed(4).replace(/0+$/, "")}`;
  }
  if (abs < 1) {
    return `$${usd.toFixed(3).replace(/0$/, "")}`;
  }
  return `$${usd.toFixed(2)}`;
}

/** Formats accurate existing per-child cost data; returns undefined when cost is unknown. */
export function formatChildCost(
  cost: ChildCostData | undefined,
  locale: ScreenLocale,
): string | undefined {
  if (!cost) return undefined;
  if (cost.costUsd !== null && Number.isFinite(cost.costUsd) && cost.costUsd >= 0) {
    const usd = cost.costUsd === 0 ? 0 : cost.costUsd;
    const base = formatCompactUsd(usd);
    return cost.hasUncosted === true ? `${base}+` : base;
  }
  if (cost.hasUncosted === true) {
    return locale === "zh" ? "未定价" : "unpriced";
  }
  return undefined;
}
