import os from "node:os";
import { sliceByColumn, visibleWidth } from "@earendil-works/pi-tui";
import type { ScreenCopy } from "./copy.js";
import { sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import type { FooterFlash, FooterState, ScreenLocale, UsageSummary } from "./types.js";

export const HIGH_CONTEXT_WARNING_PERCENT = 85;
export const MAX_SPARKLINE_SAMPLES = 8;
export const MIN_SPEED_MEAN_SAMPLES = 3;
export const MIN_SPEED_PERCENTILE_SAMPLES = 20;
export const MAX_SPEED_STATS_WINDOW = 20;
export const UNKNOWN_MARK = "—";

const LEFT_GUTTER = "  ";
const LEFT_GUTTER_WIDTH = 2;
const RIGHT_GUTTER_WIDTH = 2;
const MIN_LEFT_GUTTER_COLS = 8;
const MIN_BOTH_GUTTERS_COLS = 12;
export const RIGHT_GAP_WIDTH = 2;

const SPARK_BARS = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"] as const;
const TRAILING_PROVIDER_RE = /^(.*\S)\s+(\([^()]*\))$/;
const WORD_BOUNDARY_RE = /[\s/_\-:.()（）]/;
const TRAILING_SEP_RE = /[\s/_\-:.(（]+$/;
const UNPRICED_LABELS = new Set(["unpriced", "未定价"]);
const COST_SLOT_MAX_WIDTH = 8;
const COMPACTABLE_COST_LABEL_RE = /^(<?)\$(\d+(?:\.\d+)?(?:e[+-]?\d+)?)(\+?)$/i;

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
  readonly danger: boolean;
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
  readonly cacheHit?: StyledChunk | undefined;
  readonly cost?: StyledChunk | undefined;
  readonly context?: FormattedContext | undefined;
  readonly tokensFallback?: StyledChunk | undefined;
  readonly speedTrend: readonly number[];
  readonly speedSampleCount: number;
  readonly tps?: StyledChunk | undefined;
  readonly tpsLast?: boolean | undefined;
  readonly tpsMean?: StyledChunk | undefined;
  readonly tpsP10?: StyledChunk | undefined;
  readonly tpsP95?: StyledChunk | undefined;
  readonly tpsSampleLabel?: StyledChunk | undefined;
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

export function pairChunks(a?: StyledChunk, b?: StyledChunk): StyledChunk | undefined {
  return a && b
    ? {
        plain: `${a.plain} ${b.plain}`,
        styled: `${a.styled} ${b.styled}`,
        width: a.width + 1 + b.width,
      }
    : (a ?? b);
}

export function measureList(chunks: readonly StyledChunk[], sepWidth: number): number {
  if (chunks.length === 0) return 0;
  let total = (chunks.length - 1) * sepWidth;
  for (const c of chunks) total += c.width;
  return total;
}

export function gutterFor(safeWidth: number): {
  readonly prefix: string;
  readonly innerWidth: number;
  readonly rightGutter: number;
} {
  if (safeWidth >= MIN_BOTH_GUTTERS_COLS) {
    return {
      prefix: LEFT_GUTTER,
      innerWidth: safeWidth - LEFT_GUTTER_WIDTH - RIGHT_GUTTER_WIDTH,
      rightGutter: RIGHT_GUTTER_WIDTH,
    };
  }
  if (safeWidth >= MIN_LEFT_GUTTER_COLS) {
    return { prefix: LEFT_GUTTER, innerWidth: safeWidth - LEFT_GUTTER_WIDTH, rightGutter: 0 };
  }
  return { prefix: "", innerWidth: safeWidth, rightGutter: 0 };
}

export function alignLeftRight(
  prefix: string,
  innerWidth: number,
  leftStyled: string,
  leftWidth: number,
  rightStyled: string,
  rightWidth: number,
): string {
  if (rightWidth === 0) {
    return leftWidth > 0 ? `${prefix}${leftStyled}`.replace(/ +$/, "") : "";
  }
  if (leftWidth === 0) {
    return `${prefix}${" ".repeat(Math.max(0, innerWidth - rightWidth))}${rightStyled}`.replace(
      / +$/,
      "",
    );
  }
  const gap = Math.max(RIGHT_GAP_WIDTH, innerWidth - leftWidth - rightWidth);
  return `${prefix}${leftStyled}${" ".repeat(gap)}${rightStyled}`.replace(/ +$/, "");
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
    return { full: chunk, compact: chunk, style: theme.footer.permissionOther, danger: false };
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
    danger: key === "allow-all",
  };
}

const formatSpeed = (v: number): string =>
  v >= 100 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, "");

function formatLastTps(tps: number, estimated: boolean, locale: ScreenLocale): string {
  const prefix = locale === "zh" ? "上次" : "last";
  const tilde = estimated ? "~" : "";
  // Drop the decimal on estimated 10..99 speeds so `last ~42/s` / `上次 ~42/s` fits the 11-col slot.
  const value = estimated && tps >= 10 && tps < 100 ? String(Math.round(tps)) : formatSpeed(tps);
  return `${prefix} ${tilde}${value}/s`;
}

function formatTtftMs(ms: number): string {
  const rounded = Math.round(ms);
  if (rounded < 1000) return `${rounded}ms`;
  const s = ms / 1000;
  return `${s >= 10 ? Math.round(s) : s.toFixed(1).replace(/\.0$/, "")}s`;
}

function formatLargeCostUsd(costUsd: number, suffix: string): string {
  const twoDec = `$${costUsd.toFixed(2)}${suffix}`;
  if (twoDec.length <= COST_SLOT_MAX_WIDTH) return twoDec;
  const rounded = Math.round(costUsd);
  const whole = `$${rounded}${suffix}`;
  if (whole.length <= COST_SLOT_MAX_WIDTH) return whole;
  if (rounded >= 1_000_000_000_000_000) return `>$999T${suffix}`;
  const units: readonly (readonly [number, string])[] = [
    [1_000_000_000_000, "T"],
    [1_000_000_000, "B"],
    [1_000_000, "M"],
    [1_000, "k"],
  ];
  for (const [divisor, unit] of units) {
    if (rounded >= divisor) {
      const scaled = costUsd / divisor;
      for (const digits of [2, 1, 0] as const) {
        const num = scaled
          .toFixed(digits)
          .replace(/\.0+$/, "")
          .replace(/(\.\d*[1-9])0+$/, "$1");
        const candidate = `$${num}${unit}${suffix}`;
        if (candidate.length <= COST_SLOT_MAX_WIDTH) return candidate;
      }
      break;
    }
  }
  return `>$999T${suffix}`;
}

function formatCostUsd(costUsd: number): string {
  if (costUsd === 0) return "$0.00";
  if (costUsd < 0.0001) return "<$0.0001";
  if (costUsd < 0.01) return `$${costUsd.toFixed(4).replace(/0+$/, "")}`;
  if (costUsd < 1) return `$${costUsd.toFixed(3).replace(/0$/, "")}`;
  return formatLargeCostUsd(costUsd, "");
}

function formatFooterCostLabel(costLabel: string): string {
  if (visibleWidth(costLabel) <= COST_SLOT_MAX_WIDTH) return costLabel;
  const match = COMPACTABLE_COST_LABEL_RE.exec(costLabel);
  if (!match) return costLabel;
  const [, lt, digits, suffix] = match;
  const value = Number(digits);
  if (!Number.isFinite(value) || value < 0) return costLabel;
  if (value === 0) return `$0.00${suffix}`;
  if (value < 0.001) return `<$0.001${suffix}`;
  if (lt) return costLabel;
  if (value < 0.01) return `$${value.toFixed(4).replace(/0+$/, "")}${suffix}`;
  if (value < 1) return `$${value.toFixed(3).replace(/0$/, "")}${suffix}`;
  return formatLargeCostUsd(value, suffix!);
}

export function formatSparkline(samples: readonly number[], maxLen: number): string {
  if (maxLen <= 0 || samples.length === 0) return "";
  const valid = samples.filter((v) => Number.isFinite(v) && v >= 0);
  if (valid.length === 0) return "";
  const tail = valid.length > maxLen ? valid.slice(-maxLen) : valid;
  const max = Math.max(...tail);
  if (max <= 0) return "";
  const min = Math.min(...tail);
  const span = max - min;
  if (tail.length === 1 || span / max < 0.05) {
    return SPARK_BARS[3]!.repeat(tail.length);
  }
  return tail
    .map(
      (v) =>
        SPARK_BARS[
          Math.max(
            0,
            Math.min(
              SPARK_BARS.length - 1,
              Math.floor(((v - min) / span) * (SPARK_BARS.length - 0.001)),
            ),
          )
        ]!,
    )
    .join("");
}

function formatContextSummary(
  usage: UsageSummary,
  theme: ScreenTheme,
): FormattedContext | undefined {
  const stale = usage.contextStale === true;
  const prefix = stale ? "~" : "";
  const styleFor = (high: boolean): ((t: string) => string) =>
    stale ? theme.dim : high ? theme.warning : theme.footer.context;

  const contextLabel = usage.contextLabel ? sanitizeSingleLine(usage.contextLabel) : "";
  if (contextLabel) {
    const chunk = makeChunk(`ctx${prefix}${contextLabel}`, styleFor(false));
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
    const fullText = `ctx${prefix}${used}${win}${pct !== undefined ? ` ${pct}%` : ""}`;
    const compactText = pct !== undefined ? `ctx${prefix}${pct}%` : fullText;
    return {
      full: makeChunk(fullText, style),
      compact: makeChunk(compactText, style),
      highPressure,
      stale,
    };
  }
  if (pct !== undefined) {
    const chunk = makeChunk(`ctx${prefix}${pct}%`, style);
    return { full: chunk, compact: chunk, highPressure, stale };
  }
  return undefined;
}

export function formatUsageSummary(
  usage: UsageSummary | undefined,
  copy: ScreenCopy,
  theme: ScreenTheme,
): FormattedUsage {
  if (!usage) {
    return { speedTrend: [], speedSampleCount: 0, hasMetrics: false, hasSpeedOrTiming: false };
  }

  const defaultVal = theme.footer.metricStrong;
  const input = isNonNeg(usage.inputTokens)
    ? makeChunk(`↑${formatCompactTokens(usage.inputTokens)}`, defaultVal)
    : undefined;
  const output = isNonNeg(usage.outputTokens)
    ? makeChunk(`↓${formatCompactTokens(usage.outputTokens)}`, defaultVal)
    : undefined;
  const cacheRead = isNonNeg(usage.cacheRead)
    ? makeChunk(`R${formatCompactTokens(usage.cacheRead)}`, defaultVal)
    : undefined;
  const cacheWrite = isNonNeg(usage.cacheWrite)
    ? makeChunk(`W${formatCompactTokens(usage.cacheWrite)}`, defaultVal)
    : undefined;

  const cacheHit =
    usage.cacheHitPercent !== undefined && Number.isFinite(usage.cacheHitPercent)
      ? makeChunk(
          `CH ${Math.round(Math.max(0, Math.min(100, usage.cacheHitPercent)))}%`,
          theme.footer.cacheHit,
        )
      : undefined;

  const costLabel = usage.costLabel ? sanitizeSingleLine(usage.costLabel) : "";
  const cost = costLabel
    ? makeChunk(
        formatFooterCostLabel(costLabel),
        UNPRICED_LABELS.has(costLabel) ? theme.dim : theme.footer.cost,
      )
    : isNonNeg(usage.costUsd)
      ? makeChunk(formatCostUsd(usage.costUsd), theme.footer.cost)
      : undefined;

  const context = formatContextSummary(usage, theme);
  const tokensLabel =
    !input && !output && !context && usage.tokensLabel ? sanitizeSingleLine(usage.tokensLabel) : "";
  const tokensFallback =
    !input && !output && !context
      ? tokensLabel
        ? makeChunk(copy.footerTokens(tokensLabel), theme.footer.metric)
        : isNonNeg(usage.totalTokens)
          ? makeChunk(
              copy.footerTokens(formatCompactTokens(usage.totalTokens)),
              theme.footer.metric,
            )
          : undefined
      : undefined;

  const speedTrend = (usage.speedTrend ?? []).filter((v) => Number.isFinite(v) && v >= 0);
  const speedSampleCount = Math.min(MAX_SPEED_STATS_WINDOW, speedTrend.filter((v) => v > 0).length);
  const hasMeanSamples = speedSampleCount >= MIN_SPEED_MEAN_SAMPLES;
  const hasPercentileSamples = speedSampleCount >= MIN_SPEED_PERCENTILE_SAMPLES;

  const tpsLast = isPos(usage.tps) && usage.tpsLast === true;
  const tps = isPos(usage.tps)
    ? makeChunk(
        tpsLast
          ? formatLastTps(usage.tps, usage.tpsEstimated === true, copy.locale)
          : `${usage.tpsEstimated ? "~" : ""}${formatSpeed(usage.tps)} tok/s`,
        theme.footer.speed,
      )
    : undefined;
  const tpsMean =
    hasMeanSamples && isPos(usage.tpsMean)
      ? makeChunk(`μ${formatSpeed(usage.tpsMean)}`, theme.footer.speed)
      : undefined;
  const tpsP10 =
    hasPercentileSamples && isPos(usage.tpsP10)
      ? makeChunk(`p10 ${formatSpeed(usage.tpsP10)}`, theme.footer.speed)
      : undefined;
  const tpsP95 =
    hasPercentileSamples && isPos(usage.tpsP95)
      ? makeChunk(`p95 ${formatSpeed(usage.tpsP95)}`, theme.footer.speed)
      : undefined;
  const tpsSampleLabel =
    hasMeanSamples && (tpsMean || (tpsP10 && tpsP95))
      ? makeChunk(`n${speedSampleCount}`, theme.footer.speed)
      : undefined;
  const ttft = isNonNeg(usage.ttftMs)
    ? makeChunk(`TTFT ${formatTtftMs(usage.ttftMs)}`, defaultVal)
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
    speedSampleCount,
    tps,
    ...(tpsLast ? { tpsLast: true } : {}),
    tpsMean,
    tpsP10,
    tpsP95,
    tpsSampleLabel,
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
        u.tpsLast,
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
        `${a.id}\u001e${a.label}\u001e${a.task ?? ""}\u001e${a.detail ?? ""}\u001e${a.toolCount ?? ""}\u001e${a.tokens ?? ""}\u001e${a.startedAtMs ?? ""}\u001e${a.waiting ? 1 : 0}`,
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
