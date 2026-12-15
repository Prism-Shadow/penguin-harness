import os from "node:os";
import { sliceByColumn, visibleWidth } from "@earendil-works/pi-tui";
import type { ScreenCopy } from "./copy.js";
import { sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import type { FooterFlash, FooterState, ScreenLocale, UsageSummary } from "./types.js";

export const HIGH_CONTEXT_WARNING_PERCENT = 85;
export const MAX_SPARKLINE_SAMPLES = 8;
export const MIN_SPEED_STATS_SAMPLES = 3;

const SPARK_BARS = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"] as const;
const TRAILING_PROVIDER_RE = /^(.*\S)\s+(\([^()]*\))$/;
const WORD_BOUNDARY_RE = /[\s/_\-:.()（）]/;
const TRAILING_SEP_RE = /[\s/_\-:.(（]+$/;

export interface StyledChunk {
  readonly plain: string;
  readonly styled: string;
  readonly width: number;
}

export interface ChunkPair {
  readonly full: StyledChunk;
  readonly compact: StyledChunk;
}

export interface FormattedPermission extends ChunkPair {
  readonly style: (text: string) => string;
}

export interface FormattedContext extends ChunkPair {
  readonly highPressure: boolean;
  readonly stale: boolean;
}

export interface FormattedUsage {
  readonly input?: StyledChunk | undefined;
  readonly output?: StyledChunk | undefined;
  readonly cacheRead?: StyledChunk | undefined;
  readonly cacheWrite?: StyledChunk | undefined;
  readonly cacheHit?: ChunkPair | undefined;
  readonly cost?: StyledChunk | undefined;
  readonly context?: FormattedContext | undefined;
  readonly tokensFallback?: StyledChunk | undefined;
  readonly speedTrend: readonly number[];
  readonly tps?: StyledChunk | undefined;
  readonly tpsMean?: StyledChunk | undefined;
  readonly tpsP10?: StyledChunk | undefined;
  readonly tpsP95?: StyledChunk | undefined;
  readonly ttft?: StyledChunk | undefined;
  readonly hasMetrics: boolean;
  readonly hasSpeedOrTiming: boolean;
}

const isNonNeg = (v: number | undefined): v is number =>
  v !== undefined && Number.isFinite(v) && v >= 0;
const isPos = (v: number | undefined): v is number =>
  v !== undefined && Number.isFinite(v) && v > 0;

export function makeChunk(plain: string, style?: (text: string) => string): StyledChunk {
  return { plain, styled: style ? style(plain) : plain, width: visibleWidth(plain) };
}

export function blankChunk(width: number): StyledChunk {
  const safe = Math.max(0, width);
  const spaces = " ".repeat(safe);
  return { plain: spaces, styled: spaces, width: safe };
}

export function padLeftChunk(chunk: StyledChunk, minWidth: number): StyledChunk {
  const pad = minWidth - chunk.width;
  if (pad <= 0) return chunk;
  const spaces = " ".repeat(pad);
  return { plain: `${spaces}${chunk.plain}`, styled: `${spaces}${chunk.styled}`, width: minWidth };
}

export function padRightChunk(chunk: StyledChunk, minWidth: number): StyledChunk {
  const pad = minWidth - chunk.width;
  if (pad <= 0) return chunk;
  const spaces = " ".repeat(pad);
  return { plain: `${chunk.plain}${spaces}`, styled: `${chunk.styled}${spaces}`, width: minWidth };
}

export function formatCompactTokens(count: number): string {
  if (!Number.isFinite(count) || count < 0) return "0";
  if (count < 1000) return String(Math.round(count));
  const [unit, suffix] = count < 1_000_000 ? [1000, "k"] : [1_000_000, "M"];
  const value = count / unit;
  return `${value >= 100 ? Math.round(value) : value.toFixed(1).replace(/\.0$/, "")}${suffix}`;
}

function abbreviateHomePath(clean: string, sep: "/" | "\\", homeDir?: string): string {
  const rawHome = homeDir ?? process.env.HOME ?? process.env.USERPROFILE ?? os.homedir();
  const home = rawHome ? rawHome.replace(/[\\/]+$/, "") : "";
  if (!home) return clean;
  const normClean = sep === "\\" ? clean.toLowerCase() : clean;
  const normHome = sep === "\\" ? home.toLowerCase() : home;
  if (normClean === normHome) return "~";
  if (normClean.startsWith(`${normHome}/`) || normClean.startsWith(`${normHome}\\`)) {
    const rest = clean.slice(home.length + 1).replace(/^[\\/]+/, "");
    return rest ? `~${sep}${rest}` : "~";
  }
  return clean;
}

export function shortenWorkspacePath(raw: string, homeDir?: string): string {
  const clean = sanitizeSingleLine(raw);
  if (!clean) return "";
  const sep: "/" | "\\" = clean.includes("/") ? "/" : "\\";
  const abbrev = abbreviateHomePath(clean, sep, homeDir);
  if (abbrev === "~") return "~";
  if (abbrev.startsWith(`~${sep}`)) {
    const rel = abbrev
      .slice(2)
      .split(/[\\/]+/)
      .filter(Boolean);
    return rel.length <= 2
      ? `~${sep}${rel.join(sep)}`
      : `~${sep}…${sep}${rel.at(-2)}${sep}${rel.at(-1)}`;
  }
  const parts = clean.split(/[\\/]+/).filter(Boolean);
  return parts.length <= 2 ? clean : `…${sep}${parts.at(-2)}${sep}${parts.at(-1)}`;
}

export function buildWorkspacePathVariants(raw: string, homeDir?: string): readonly string[] {
  const clean = sanitizeSingleLine(raw);
  if (!clean) return [];
  const sep: "/" | "\\" = clean.includes("/") ? "/" : "\\";
  const abbrev = abbreviateHomePath(clean, sep, homeDir);
  const medium = shortenWorkspacePath(clean, homeDir);
  const variants: string[] = [];
  const push = (value: string): void => {
    if (value && !variants.includes(value)) variants.push(value);
  };

  if (abbrev.startsWith(`~${sep}`)) {
    const rel = abbrev
      .slice(2)
      .split(/[\\/]+/)
      .filter(Boolean);
    if (rel.length <= 4) push(`~${sep}${rel.join(sep)}`);
    push(medium);
    if (rel.length >= 3) push(`~${sep}…${sep}${rel.at(-1)}`);
    if (rel.length >= 1) push(rel.at(-1)!);
    return variants;
  }

  push(medium);
  const parts = clean.split(/[\\/]+/).filter(Boolean);
  if (parts.length >= 3) push(`…${sep}${parts.at(-1)}`);
  if (parts.length >= 1) push(parts.at(-1)!);
  return variants;
}

export function splitModelProvider(rawModel: string): {
  readonly id: string;
  readonly provider: string;
  readonly full: string;
} {
  const match = TRAILING_PROVIDER_RE.exec(rawModel);
  return match
    ? { id: match[1]!, provider: match[2]!, full: rawModel }
    : { id: rawModel, provider: "", full: rawModel };
}

export function stripUnclosedParens(text: string): string {
  let depth = 0;
  let openAt = -1;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "(" || ch === "（") {
      if (depth === 0) openAt = i;
      depth += 1;
    } else if ((ch === ")" || ch === "）") && depth > 0) {
      depth -= 1;
      if (depth === 0) openAt = -1;
    }
  }
  return depth > 0 && openAt >= 0 ? text.slice(0, openAt) : text;
}

export function truncatePlain(text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (visibleWidth(text) <= maxWidth) return text;
  if (maxWidth === 1) return "…";
  const sliced = sliceByColumn(text, 0, maxWidth - 1, true);
  const balanced = stripUnclosedParens(sliced).replace(/\s+$/, "");
  if (balanced) return `${balanced}…`;
  const stripped = sliced.replace(/[()（）]/g, "").trimEnd();
  return stripped ? `${stripped}…` : "…";
}

export function truncateIdentity(text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (visibleWidth(text) <= maxWidth) return text;
  if (maxWidth === 1) return "…";

  const sliced = sliceByColumn(text, 0, maxWidth - 1, true);
  let cut = stripUnclosedParens(sliced);
  const nextChar = text.slice(cut.length, cut.length + 1);
  if (
    cut.length === sliced.length &&
    nextChar &&
    !WORD_BOUNDARY_RE.test(nextChar) &&
    !WORD_BOUNDARY_RE.test(cut.slice(-1))
  ) {
    for (let i = cut.length - 1; i >= 0; i -= 1) {
      if (WORD_BOUNDARY_RE.test(cut[i]!)) {
        if (i > 0) cut = cut.slice(0, i);
        break;
      }
    }
    cut = stripUnclosedParens(cut);
  }

  cut = cut.replace(TRAILING_SEP_RE, "");
  if (!cut) {
    const fallback = sliced.replace(/[()（）]/g, "").replace(TRAILING_SEP_RE, "");
    return fallback ? `${fallback}…` : "…";
  }
  return `${cut}…`;
}

export function truncateProse(text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (visibleWidth(text) <= maxWidth) return text;
  if (maxWidth === 1) return "…";

  const sliced = sliceByColumn(text, 0, maxWidth - 1, true);
  let cut = stripUnclosedParens(sliced);
  const nextChar = text.slice(cut.length, cut.length + 1);
  if (cut.length === sliced.length && nextChar && !/\s/.test(nextChar)) {
    const lastSpace = cut.lastIndexOf(" ");
    if (lastSpace >= Math.floor(cut.length * 0.5)) {
      cut = stripUnclosedParens(cut.slice(0, lastSpace));
    }
  }
  cut = cut.replace(/[\s·,:;\-]+$/, "");
  return cut ? `${cut}…` : truncatePlain(text, maxWidth);
}

const PERMISSION_SPEC: Readonly<
  Record<string, readonly [enFull: string, enCompact: string, zhFull: string, zhCompact: string]>
> = {
  "allow-all": ["Allow all (unsafe)", "Allow all!", "全部放行(危险)", "全放行!"],
  "always-ask": ["Ask every tool", "Ask tools", "逐个询问", "询问"],
  "read-only": ["Read-only", "Read-only", "只读放行", "只读"],
  "deny-all": ["Deny all", "Deny all", "全部拒绝", "全拒绝"],
};

export function formatPermissionMode(
  rawMode: string | undefined,
  locale: ScreenLocale,
  theme: ScreenTheme,
): FormattedPermission | undefined {
  const clean = rawMode ? sanitizeSingleLine(rawMode) : "";
  if (!clean) return undefined;
  const key = clean.toLowerCase();
  const labels = PERMISSION_SPEC[key];
  if (!labels) {
    const chunk = makeChunk(clean, theme.footer.permissionOther);
    return { full: chunk, compact: chunk, style: theme.footer.permissionOther };
  }
  const style =
    key === "allow-all"
      ? theme.footer.permissionAllowAll
      : key === "always-ask"
        ? theme.footer.permissionAlwaysAsk
        : key === "read-only"
          ? theme.footer.permissionReadOnly
          : theme.footer.permissionDenyAll;
  const [enFull, enCompact, zhFull, zhCompact] = labels;
  return {
    full: makeChunk(locale === "zh" ? zhFull : enFull, style),
    compact: makeChunk(locale === "zh" ? zhCompact : enCompact, style),
    style,
  };
}

const formatSpeed = (v: number): string =>
  v >= 100 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, "");

function formatTtftMs(ms: number): string {
  const rounded = Math.round(ms);
  if (rounded < 1000) return `${rounded}ms`;
  const s = ms / 1000;
  return `${s >= 10 ? Math.round(s) : s.toFixed(1).replace(/\.0$/, "")}s`;
}

function formatCostUsd(costUsd: number): string {
  if (costUsd === 0) return "$0.00";
  if (costUsd < 0.0001) return "<$0.0001";
  return `$${costUsd.toFixed(costUsd < 0.01 ? 4 : 2)}`;
}

export function formatSparkline(samples: readonly number[], maxLen: number): string {
  if (maxLen <= 0 || samples.length === 0) return "";
  const valid = samples.filter((v) => Number.isFinite(v) && v >= 0);
  if (valid.length === 0) return "";
  const tail = valid.length > maxLen ? valid.slice(-maxLen) : valid;
  const max = Math.max(...tail);
  if (max <= 0) return "";
  return tail
    .map(
      (v) =>
        SPARK_BARS[
          Math.max(
            0,
            Math.min(SPARK_BARS.length - 1, Math.floor((v / max) * (SPARK_BARS.length - 0.001))),
          )
        ]!,
    )
    .join("");
}

function formatContextSummary(
  usage: UsageSummary,
  copy: ScreenCopy,
  theme: ScreenTheme,
): FormattedContext | undefined {
  const stale = usage.contextStale === true;
  const prefix = stale ? "~" : "";
  const styleFor = (high: boolean): ((t: string) => string) =>
    stale ? theme.dim : high ? theme.warning : theme.footer.metricStrong;

  const contextLabel = usage.contextLabel ? sanitizeSingleLine(usage.contextLabel) : "";
  if (contextLabel) {
    const chunk = makeChunk(copy.footerContext(`${prefix}${contextLabel}`), styleFor(false));
    return { full: chunk, compact: chunk, highPressure: false, stale };
  }

  const pct =
    usage.contextPercent !== undefined && Number.isFinite(usage.contextPercent)
      ? Math.max(0, Math.round(usage.contextPercent))
      : isNonNeg(usage.contextTokens) && isPos(usage.contextWindow)
        ? Math.max(0, Math.round((usage.contextTokens / usage.contextWindow) * 100))
        : undefined;
  const highPressure = pct !== undefined && pct >= HIGH_CONTEXT_WARNING_PERCENT;
  const style = styleFor(highPressure);

  if (isNonNeg(usage.contextTokens)) {
    const used = formatCompactTokens(usage.contextTokens);
    const win = isPos(usage.contextWindow) ? `/${formatCompactTokens(usage.contextWindow)}` : "";
    const fullText = copy.footerContext(
      `${prefix}${used}${win}${pct !== undefined ? ` (${pct}%)` : ""}`,
    );
    const compactText = pct !== undefined ? copy.footerContext(`${prefix}${pct}%`) : fullText;
    return {
      full: makeChunk(fullText, style),
      compact: makeChunk(compactText, style),
      highPressure,
      stale,
    };
  }
  if (pct !== undefined) {
    const chunk = makeChunk(copy.footerContext(`${prefix}${pct}%`), style);
    return { full: chunk, compact: chunk, highPressure, stale };
  }
  return undefined;
}

export function formatUsageSummary(
  usage: UsageSummary | undefined,
  copy: ScreenCopy,
  theme: ScreenTheme,
): FormattedUsage {
  if (!usage) return { speedTrend: [], hasMetrics: false, hasSpeedOrTiming: false };

  const metric = theme.footer.metric;
  const strong = theme.footer.metricStrong;
  const input = isNonNeg(usage.inputTokens)
    ? makeChunk(`↑${formatCompactTokens(usage.inputTokens)}`, metric)
    : undefined;
  const output = isNonNeg(usage.outputTokens)
    ? makeChunk(`↓${formatCompactTokens(usage.outputTokens)}`, metric)
    : undefined;
  const cacheRead = isNonNeg(usage.cacheRead)
    ? makeChunk(`R${formatCompactTokens(usage.cacheRead)}`, metric)
    : undefined;
  const cacheWrite = isNonNeg(usage.cacheWrite)
    ? makeChunk(`W${formatCompactTokens(usage.cacheWrite)}`, metric)
    : undefined;

  let cacheHit: ChunkPair | undefined;
  if (usage.cacheHitPercent !== undefined && Number.isFinite(usage.cacheHitPercent)) {
    const rounded = Math.round(Math.max(0, Math.min(100, usage.cacheHitPercent)) * 10) / 10;
    const pct = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
    cacheHit = {
      full: makeChunk(copy.locale === "zh" ? `最近 CH ${pct}%` : `last CH ${pct}%`, strong),
      compact: makeChunk(`CH ${pct}%`, strong),
    };
  }

  const costLabel = usage.costLabel ? sanitizeSingleLine(usage.costLabel) : "";
  const cost = costLabel
    ? makeChunk(costLabel, strong)
    : isNonNeg(usage.costUsd)
      ? makeChunk(formatCostUsd(usage.costUsd), strong)
      : undefined;

  const context = formatContextSummary(usage, copy, theme);
  const tokensLabel =
    !input && !output && !context && usage.tokensLabel ? sanitizeSingleLine(usage.tokensLabel) : "";
  const tokensFallback =
    !input && !output && !context
      ? tokensLabel
        ? makeChunk(copy.footerTokens(tokensLabel), metric)
        : isNonNeg(usage.totalTokens)
          ? makeChunk(copy.footerTokens(formatCompactTokens(usage.totalTokens)), metric)
          : undefined
      : undefined;

  const speedTrend = (usage.speedTrend ?? []).filter((v) => Number.isFinite(v) && v >= 0);
  const hasStatsSamples = speedTrend.filter((v) => v > 0).length >= MIN_SPEED_STATS_SAMPLES;
  const tps = isPos(usage.tps)
    ? makeChunk(`${usage.tpsEstimated ? "~" : ""}${formatSpeed(usage.tps)} tok/s`, strong)
    : undefined;
  const tpsMean =
    hasStatsSamples && isPos(usage.tpsMean)
      ? makeChunk(`μ${formatSpeed(usage.tpsMean)}`, metric)
      : undefined;
  const tpsP10 =
    hasStatsSamples && isPos(usage.tpsP10)
      ? makeChunk(`p10 ${formatSpeed(usage.tpsP10)}`, metric)
      : undefined;
  const tpsP95 =
    hasStatsSamples && isPos(usage.tpsP95)
      ? makeChunk(`p95 ${formatSpeed(usage.tpsP95)}`, metric)
      : undefined;
  const ttft = isNonNeg(usage.ttftMs)
    ? makeChunk(`TTFT ${formatTtftMs(usage.ttftMs)}`, metric)
    : undefined;

  const hasMetrics = Boolean(
    input || output || cacheRead || cacheWrite || cacheHit || cost || context || tokensFallback,
  );
  const hasSpeedOrTiming = Boolean(
    formatSparkline(speedTrend, MAX_SPARKLINE_SAMPLES) ||
    tps ||
    tpsMean ||
    tpsP10 ||
    tpsP95 ||
    ttft,
  );

  return {
    input,
    output,
    cacheRead,
    cacheWrite,
    cacheHit,
    cost,
    context,
    tokensFallback,
    speedTrend,
    tps,
    tpsMean,
    tpsP10,
    tpsP95,
    ttft,
    hasMetrics,
    hasSpeedOrTiming,
  };
}

export function buildFooterCacheKey(
  state: FooterState | null,
  hintMode: string,
  locale: ScreenLocale,
  interruptible: boolean,
  hasToolOutput: boolean,
  toolsExpanded: boolean,
  flash: FooterFlash | null,
): string {
  const u = state?.usage;
  const usageKey = u
    ? [
        u.contextTokens,
        u.contextWindow,
        u.contextPercent,
        u.contextStale,
        u.totalTokens,
        u.inputTokens,
        u.outputTokens,
        u.cacheRead,
        u.cacheWrite,
        u.cacheHitPercent,
        u.costUsd,
        u.tps,
        u.tpsEstimated,
        u.ttftMs,
        u.speedTrend?.join(","),
        u.tpsMean,
        u.tpsP10,
        u.tpsP95,
        u.contextLabel,
        u.tokensLabel,
        u.costLabel,
      ]
        .map((v) => (v === undefined ? "" : String(v)))
        .join("\u001f")
    : "";
  const agentsKey = (state?.agents ?? [])
    .map(
      (a) =>
        `${a.id}\u001e${a.label}\u001e${a.detail ?? ""}\u001e${a.toolCount ?? ""}\u001e${a.tokens ?? ""}\u001e${a.waiting ? 1 : 0}`,
    )
    .join("\u001d");
  const stateKey = state
    ? [
        state.agent,
        state.model ?? "",
        state.thinkingLevel ?? "",
        state.workspace ?? "",
        state.title ?? "",
        state.branch ?? "",
        state.remote ? 1 : 0,
        state.connection ?? "",
        state.approvalMode ?? "",
        state.statusText ?? "",
        usageKey,
        agentsKey,
      ].join("\u001c")
    : "";
  const flashKey = flash ? `${flash.tone ?? ""}\u001f${flash.text}` : "";
  return `${hintMode}|${locale}|${interruptible ? 1 : 0}|${hasToolOutput ? 1 : 0}|${toolsExpanded ? 1 : 0}|${flashKey}|${stateKey}`;
}
