import { visibleWidth } from "@earendil-works/pi-tui";
import {
  MAX_SPARKLINE_SAMPLES,
  UNKNOWN_MARK,
  blankChunk,
  formatSparkline,
  gutterFor,
  makeChunk,
  measureList,
  padLeftChunk,
  padRightChunk,
  truncatePlain,
  type FormattedUsage,
  type StyledChunk,
} from "./footer-format.js";
import type { ScreenTheme } from "./theme.js";
import type { ScreenLocale } from "./types.js";

export const METRICS_NARROW_MIN_COLS = 48;
export const METRICS_NARROW_TTFT_MIN_COLS = 58;
export const METRICS_STANDARD_MIN_COLS = 80;
export const METRICS_PIPE_STANDARD_MIN_COLS = 90;
export const METRICS_WIDE_MIN_COLS = 120;
export const METRICS_FULL_MIN_COLS = 160;

const DOT_SEP_PLAIN = " · ";
const DOT_SEP_WIDTH = 3;
const GAP_SEP_PLAIN = "  ";
const GAP_SEP_WIDTH = 2;

const TOKEN_SLOT_W = 6;
const CH_COMPACT_SLOT_W = 7;
const CH_WIDE_SLOT_W = 12;
const TPS_SLOT_W = 11;
const SPARK_SLOT_W = MAX_SPARKLINE_SAMPLES;
const TTFT_SLOT_W = 10;
const MEAN_SLOT_W = 5;
const PCTL_SLOT_W = 8;
const SAMPLE_COUNT_SLOT_W = 3;
const SPEED_STATS_SLOT_W =
  MEAN_SLOT_W + 1 + PCTL_SLOT_W + 1 + PCTL_SLOT_W + 1 + SAMPLE_COUNT_SLOT_W;
const CTX_FULL_SLOT_W = 18;
const CTX_COMPACT_SLOT_W = 8;
const COST_SLOT_W = 8;

const EMPTY_CHUNK: StyledChunk = { plain: "", styled: "", width: 0 };

function joinChunks(
  chunks: readonly StyledChunk[],
  sepPlain: string,
  sepStyled: string,
  sepWidth: number,
): StyledChunk {
  if (chunks.length === 0) return EMPTY_CHUNK;
  if (chunks.length === 1) return chunks[0]!;
  return {
    plain: chunks.map((c) => c.plain).join(sepPlain),
    styled: chunks.map((c) => c.styled).join(sepStyled),
    width: measureList(chunks, sepWidth),
  };
}

function joinSpace(chunks: readonly StyledChunk[]): StyledChunk {
  return joinChunks(chunks, " ", " ", 1);
}

function joinGap(chunks: readonly StyledChunk[]): StyledChunk {
  return joinChunks(chunks, GAP_SEP_PLAIN, GAP_SEP_PLAIN, GAP_SEP_WIDTH);
}

function unknownChunk(text: string, theme: ScreenTheme): StyledChunk {
  return makeChunk(text, theme.dim);
}

function truncatePreservingMarkers(text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (visibleWidth(text) <= maxWidth) return text;
  if (text.endsWith("+") && maxWidth >= 2) {
    return `${truncatePlain(text.slice(0, -1), maxWidth - 1)}+`;
  }
  return truncatePlain(text, maxWidth);
}

function formatCacheHitChunk(
  usage: FormattedUsage,
  explicitLast: boolean,
  locale: ScreenLocale,
  theme: ScreenTheme,
): StyledChunk {
  const prefix = explicitLast ? (locale === "zh" ? "上次 " : "last ") : "";
  const raw = usage.cacheHit;
  if (!raw) return unknownChunk(`${prefix}CH ${UNKNOWN_MARK}`, theme);
  if (!explicitLast || !raw.plain.startsWith("CH ")) return raw;
  const plain = `${prefix}${raw.plain}`;
  return {
    plain,
    styled: `${theme.dim(prefix)}${raw.styled}`,
    width: visibleWidth(plain),
  };
}

function tokenGroupWidth(includeRw: boolean): number {
  const pairW = 2 * TOKEN_SLOT_W + 1;
  return includeRw ? pairW + GAP_SEP_WIDTH + pairW : pairW;
}

function formatTokenGroup(
  usage: FormattedUsage,
  includeRw: boolean,
  theme: ScreenTheme,
  tight: boolean,
): StyledChunk | null {
  const hasAnyToken = Boolean(
    usage.input ||
    usage.output ||
    (includeRw && (usage.cacheRead || usage.cacheWrite)) ||
    usage.tokensFallback,
  );
  if (!hasAnyToken) return null;

  const totalWidth = tokenGroupWidth(includeRw);
  if (
    !usage.input &&
    !usage.output &&
    !usage.cacheRead &&
    !usage.cacheWrite &&
    usage.tokensFallback
  ) {
    return tight ? usage.tokensFallback : padRightChunk(usage.tokensFallback, totalWidth);
  }

  const slot = (chunk: StyledChunk | undefined, fallback: string): StyledChunk => {
    const raw = chunk ?? unknownChunk(fallback, theme);
    return tight ? raw : padRightChunk(raw, TOKEN_SLOT_W);
  };
  const ioPair = joinSpace([
    slot(usage.input, `↑${UNKNOWN_MARK}`),
    slot(usage.output, `↓${UNKNOWN_MARK}`),
  ]);
  if (!includeRw) return ioPair;
  const rwPair = joinSpace([
    slot(usage.cacheRead, `R${UNKNOWN_MARK}`),
    slot(usage.cacheWrite, `W${UNKNOWN_MARK}`),
  ]);
  return tight ? joinSpace([ioPair, rwPair]) : joinGap([ioPair, rwPair]);
}

function formatLeftCluster(
  usage: FormattedUsage,
  includeTokens: boolean,
  includeRw: boolean,
  explicitLastCh: boolean,
  useDotSep: boolean,
  locale: ScreenLocale,
  theme: ScreenTheme,
  tight: boolean,
): StyledChunk {
  const chSlotW = explicitLastCh ? CH_WIDE_SLOT_W : CH_COMPACT_SLOT_W;
  const hasCh = Boolean(usage.cacheHit);

  if (!includeTokens) {
    if (!hasCh) return EMPTY_CHUNK;
    const ch = formatCacheHitChunk(usage, explicitLastCh, locale, theme);
    return tight ? ch : padRightChunk(ch, chSlotW);
  }

  const tokens = formatTokenGroup(usage, includeRw, theme, tight);
  if (!tokens && !hasCh) return EMPTY_CHUNK;

  const chRaw = formatCacheHitChunk(usage, explicitLastCh, locale, theme);
  const ch = tight ? chRaw : padRightChunk(chRaw, chSlotW);
  if (tight) {
    return tokens ? joinSpace([tokens, ch]) : ch;
  }

  const leftTokens = tokens ?? blankChunk(tokenGroupWidth(includeRw));
  if (useDotSep) {
    const sep = tokens ? theme.footer.separator(DOT_SEP_PLAIN) : " ".repeat(DOT_SEP_WIDTH);
    return joinChunks([leftTokens, ch], DOT_SEP_PLAIN, sep, DOT_SEP_WIDTH);
  }
  return joinGap([leftTokens, ch]);
}

function formatSpeedStats(usage: FormattedUsage, tight: boolean): StyledChunk | null {
  const { tpsMean, tpsP10, tpsP95, tpsSampleLabel } = usage;
  if (tpsMean && tpsP10 && tpsP95 && tpsSampleLabel) {
    if (tight) return joinSpace([tpsMean, tpsP10, tpsP95, tpsSampleLabel]);
    return joinSpace([
      padRightChunk(tpsMean, MEAN_SLOT_W),
      padRightChunk(tpsP10, PCTL_SLOT_W),
      padRightChunk(tpsP95, PCTL_SLOT_W),
      padRightChunk(tpsSampleLabel, SAMPLE_COUNT_SLOT_W),
    ]);
  }
  if (tpsMean && tpsSampleLabel) {
    return joinSpace([tpsMean, tpsSampleLabel]);
  }
  return tpsMean ?? null;
}

function formatCenterCluster(
  usage: FormattedUsage,
  includeSpark: boolean,
  includeTtft: boolean,
  includeStats: boolean,
  theme: ScreenTheme,
  tight: boolean,
): StyledChunk {
  if (!usage.hasSpeedOrTiming) return EMPTY_CHUNK;

  if (!includeTtft) {
    const primary = usage.tps ?? usage.ttft;
    if (!primary) return EMPTY_CHUNK;
    return tight ? primary : padLeftChunk(primary, TPS_SLOT_W);
  }

  const sparkText = includeSpark ? formatSparkline(usage.speedTrend, SPARK_SLOT_W) : "";
  const sparkRaw = sparkText ? makeChunk(sparkText, theme.footer.sparkline) : undefined;
  const stats = includeStats ? formatSpeedStats(usage, tight) : null;

  if (tight) {
    const parts: StyledChunk[] = [];
    if (usage.tps) parts.push(usage.tps);
    if (sparkRaw) parts.push(sparkRaw);
    if (usage.ttft) parts.push(usage.ttft);
    if (stats) parts.push(stats);
    return joinSpace(parts);
  }

  // Keep tok/s, spark, TTFT, and optional μ/p10/p95/n at locked columns with zero hole before TTFT.
  const tpsSlot = usage.tps ? padLeftChunk(usage.tps, TPS_SLOT_W) : blankChunk(TPS_SLOT_W);
  const sparkSlot = includeSpark
    ? sparkRaw
      ? padRightChunk(sparkRaw, SPARK_SLOT_W)
      : blankChunk(SPARK_SLOT_W)
    : null;
  const speedPart = sparkSlot ? joinSpace([tpsSlot, sparkSlot]) : tpsSlot;

  if (!usage.ttft && !stats) {
    return sparkRaw ? joinSpace([tpsSlot, sparkSlot!]) : tpsSlot;
  }
  const ttftSlot = usage.ttft ? padRightChunk(usage.ttft, TTFT_SLOT_W) : blankChunk(TTFT_SLOT_W);
  return stats ? joinGap([speedPart, ttftSlot, stats]) : joinGap([speedPart, ttftSlot]);
}

function formatRightCluster(
  usage: FormattedUsage,
  compactCtx: boolean,
  ctxSlotW: number,
  theme: ScreenTheme,
  tight: boolean,
): StyledChunk {
  const ctxRaw =
    (compactCtx ? usage.context?.compact : usage.context?.full) ??
    unknownChunk(`ctx${UNKNOWN_MARK}`, theme);
  const costRaw = usage.cost ?? unknownChunk(`$${UNKNOWN_MARK}`, theme);

  if (tight) return joinSpace([ctxRaw, costRaw]);
  return joinSpace([padLeftChunk(ctxRaw, ctxSlotW), padLeftChunk(costRaw, COST_SLOT_W)]);
}

function placeThreeClusters(
  innerWidth: number,
  left: StyledChunk,
  center: StyledChunk,
  right: StyledChunk,
  fixedLeftW: number,
  fixedCenterW: number,
  fixedRightW: number,
): string | null {
  const rightStart = innerWidth - right.width;
  if (rightStart < 0) return null;

  if (left.width === 0 && center.width === 0) {
    return `${" ".repeat(rightStart)}${right.styled}`;
  }

  if (center.width === 0) {
    const gap = rightStart - left.width;
    if (gap < 1) return null;
    return `${left.styled}${" ".repeat(gap)}${right.styled}`;
  }

  const idealCenterStart =
    fixedLeftW + Math.floor((innerWidth - fixedLeftW - fixedRightW - fixedCenterW) / 2);
  const minCenterStart = left.width > 0 ? left.width + 1 : 0;
  const maxCenterStart = rightStart - center.width - 1;
  if (minCenterStart > maxCenterStart) return null;

  const centerStart = Math.max(minCenterStart, Math.min(maxCenterStart, idealCenterStart));
  const gap1 = centerStart - left.width;
  const gap2 = rightStart - (centerStart + center.width);
  return `${left.styled}${" ".repeat(gap1)}${center.styled}${" ".repeat(gap2)}${right.styled}`;
}

function placeTightClusters(
  innerWidth: number,
  left: StyledChunk,
  center: StyledChunk,
  right: StyledChunk,
): string | null {
  const active = [left, center, right].filter((c) => c.width > 0);
  if (active.length === 0) return "";
  if (active.length === 1) {
    const only = active[0]!;
    if (only.width > innerWidth) return null;
    return only === right ? `${" ".repeat(innerWidth - only.width)}${only.styled}` : only.styled;
  }

  const minNeeded =
    left.width +
    center.width +
    right.width +
    (left.width > 0 && center.width > 0 ? 1 : 0) +
    (right.width > 0 && (left.width > 0 || center.width > 0) ? 1 : 0);
  if (minNeeded > innerWidth) return null;

  if (center.width === 0) {
    return `${left.styled}${" ".repeat(innerWidth - left.width - right.width)}${right.styled}`;
  }
  const rightStart = innerWidth - right.width;
  const band = rightStart - left.width - center.width;
  const gap1 = left.width > 0 ? Math.max(1, Math.floor(band / 2)) : Math.floor(band / 2);
  const gap2 = rightStart - (left.width + gap1 + center.width);
  return `${left.styled}${" ".repeat(gap1)}${center.styled}${" ".repeat(gap2)}${right.styled}`;
}

function renderEmptyMetricsRow(innerWidth: number, theme: ScreenTheme): string {
  const ctx = unknownChunk(`ctx${UNKNOWN_MARK}`, theme);
  const cost = unknownChunk(`$${UNKNOWN_MARK}`, theme);
  if (innerWidth >= METRICS_NARROW_MIN_COLS - 4) {
    const aligned = joinSpace([ctx, padLeftChunk(cost, COST_SLOT_W)]);
    if (aligned.width <= innerWidth) {
      return `${" ".repeat(innerWidth - aligned.width)}${aligned.styled}`;
    }
  }
  const pair = joinGap([ctx, cost]);
  if (pair.width <= innerWidth) {
    return `${" ".repeat(innerWidth - pair.width)}${pair.styled}`;
  }
  const tightPair = joinSpace([ctx, cost]);
  if (tightPair.width <= innerWidth) {
    return `${" ".repeat(innerWidth - tightPair.width)}${tightPair.styled}`;
  }
  return theme.dim(truncatePreservingMarkers(ctx.plain, innerWidth));
}

function renderMicroMetricsRow(
  innerWidth: number,
  usage: FormattedUsage,
  theme: ScreenTheme,
): string {
  if (!usage.hasMetrics && !usage.hasSpeedOrTiming) {
    return renderEmptyMetricsRow(innerWidth, theme);
  }

  // Admit present metrics by priority (cost & ctx first, then speed/TTFT/CH), keeping visual order.
  const ranked: Array<{
    readonly side: "left" | "right";
    readonly order: number;
    readonly chunk: StyledChunk;
  }> = [];
  if (usage.cost) ranked.push({ side: "right", order: 4, chunk: usage.cost });
  if (usage.context?.compact)
    ranked.push({ side: "right", order: 3, chunk: usage.context.compact });
  if (usage.tps) ranked.push({ side: "left", order: 0, chunk: usage.tps });
  if (usage.ttft) ranked.push({ side: "left", order: 1, chunk: usage.ttft });
  if (usage.cacheHit) ranked.push({ side: "left", order: 2, chunk: usage.cacheHit });
  if (ranked.length === 0) {
    const tokenFallback = usage.tokensFallback ?? usage.input ?? usage.output;
    if (tokenFallback) ranked.push({ side: "left", order: 0, chunk: tokenFallback });
    else return renderEmptyMetricsRow(innerWidth, theme);
  }

  const chosen: Array<{
    readonly side: "left" | "right";
    readonly order: number;
    readonly chunk: StyledChunk;
  }> = [];
  let used = 0;
  for (const item of ranked) {
    const needed = chosen.length === 0 ? item.chunk.width : 1 + item.chunk.width;
    if (used + needed <= innerWidth) {
      chosen.push(item);
      used += needed;
    }
  }

  if (chosen.length === 0) {
    const fallback = ranked[0]!.chunk;
    const clipped = truncatePreservingMarkers(fallback.plain, innerWidth);
    return fallback === usage.cost
      ? theme.footer.cost(clipped)
      : fallback === usage.tps
        ? theme.footer.speed(clipped)
        : theme.dim(clipped);
  }

  chosen.sort((a, b) => a.order - b.order);
  const leftItems = chosen.filter((i) => i.side === "left").map((i) => i.chunk);
  const rightItems = chosen.filter((i) => i.side === "right").map((i) => i.chunk);
  const left = joinSpace(leftItems);
  const right = joinSpace(rightItems);

  if (left.width > 0 && right.width > 0) {
    const gap = Math.max(1, innerWidth - left.width - right.width);
    return `${left.styled}${" ".repeat(gap)}${right.styled}`;
  }
  if (right.width > 0) {
    return `${" ".repeat(Math.max(0, innerWidth - right.width))}${right.styled}`;
  }
  return left.styled;
}

interface TierSpec {
  readonly includeTokens: boolean;
  readonly includeRw: boolean;
  readonly explicitLastCh: boolean;
  readonly useDotSep: boolean;
  readonly includeSpark: boolean;
  readonly includeTtft: boolean;
  readonly includeStats: boolean;
  readonly compactCtx: boolean;
  readonly ctxSlotW: number;
  readonly fixedLeftW: number;
  readonly fixedCenterW: number;
  readonly fixedRightW: number;
}

function tierForWidth(safeWidth: number): TierSpec {
  if (safeWidth >= METRICS_FULL_MIN_COLS) {
    return {
      includeTokens: true,
      includeRw: true,
      explicitLastCh: true,
      useDotSep: true,
      includeSpark: true,
      includeTtft: true,
      includeStats: true,
      compactCtx: false,
      ctxSlotW: CTX_FULL_SLOT_W,
      fixedLeftW: tokenGroupWidth(true) + DOT_SEP_WIDTH + CH_WIDE_SLOT_W,
      fixedCenterW:
        TPS_SLOT_W +
        1 +
        SPARK_SLOT_W +
        GAP_SEP_WIDTH +
        TTFT_SLOT_W +
        GAP_SEP_WIDTH +
        SPEED_STATS_SLOT_W,
      fixedRightW: CTX_FULL_SLOT_W + 1 + COST_SLOT_W,
    };
  }
  if (safeWidth >= METRICS_WIDE_MIN_COLS) {
    return {
      includeTokens: true,
      includeRw: true,
      explicitLastCh: true,
      useDotSep: true,
      includeSpark: true,
      includeTtft: true,
      includeStats: false,
      compactCtx: false,
      ctxSlotW: CTX_FULL_SLOT_W,
      fixedLeftW: tokenGroupWidth(true) + DOT_SEP_WIDTH + CH_WIDE_SLOT_W,
      fixedCenterW: TPS_SLOT_W + 1 + SPARK_SLOT_W + GAP_SEP_WIDTH + TTFT_SLOT_W,
      fixedRightW: CTX_FULL_SLOT_W + 1 + COST_SLOT_W,
    };
  }
  if (safeWidth >= METRICS_STANDARD_MIN_COLS) {
    const useDotSep = safeWidth >= METRICS_PIPE_STANDARD_MIN_COLS;
    const leftSepW = useDotSep ? DOT_SEP_WIDTH : GAP_SEP_WIDTH;
    return {
      includeTokens: true,
      includeRw: false,
      explicitLastCh: false,
      useDotSep,
      includeSpark: false,
      includeTtft: true,
      includeStats: false,
      compactCtx: false,
      ctxSlotW: CTX_FULL_SLOT_W,
      fixedLeftW: tokenGroupWidth(false) + leftSepW + CH_COMPACT_SLOT_W,
      fixedCenterW: TPS_SLOT_W + GAP_SEP_WIDTH + TTFT_SLOT_W,
      fixedRightW: CTX_FULL_SLOT_W + 1 + COST_SLOT_W,
    };
  }
  const includeTtft = safeWidth >= METRICS_NARROW_TTFT_MIN_COLS;
  return {
    includeTokens: false,
    includeRw: false,
    explicitLastCh: false,
    useDotSep: false,
    includeSpark: false,
    includeTtft,
    includeStats: false,
    compactCtx: true,
    ctxSlotW: CTX_COMPACT_SLOT_W,
    fixedLeftW: CH_COMPACT_SLOT_W,
    fixedCenterW: includeTtft ? TPS_SLOT_W + GAP_SEP_WIDTH + TTFT_SLOT_W : TPS_SLOT_W,
    fixedRightW: CTX_COMPACT_SLOT_W + 1 + COST_SLOT_W,
  };
}

/**
 * Renders the bottom single-row global telemetry bar with 3 fixed-anchor clusters
 * (left: tokens/cache, center: speed/spark/TTFT/optional stats, right: ctx + cost flush
 * to the right gutter), avoiding value-dependent jitter and dash clutter across tiers:
 * - `160+`: `↑/↓ R/W · last CH` | `tok/s spark  TTFT  [μ [p10 p95] n]` | `ctx  $`
 * - `120..159`: `↑/↓ R/W · last CH` | `tok/s spark  TTFT` | `ctx  $`
 * - `80..119`: `↑/↓  CH` (`·` >= 90) | `tok/s  TTFT` | `ctx  $`
 * - `48..79`: `CH` | `tok/s [TTFT >=58]` | `ctx%  $`
 * - `< 48`: progressive compact fallback keeping cost/ctx/markers bounded to `safeWidth`.
 */
export function renderMetricsRow(
  safeWidth: number,
  usage: FormattedUsage,
  theme: ScreenTheme,
  locale: ScreenLocale = "en",
): string {
  const { prefix, innerWidth } = gutterFor(safeWidth);
  if (innerWidth <= 0) return "";

  if (!usage.hasMetrics && !usage.hasSpeedOrTiming) {
    const body = renderEmptyMetricsRow(innerWidth, theme);
    return body ? `${prefix}${body}`.replace(/ +$/, "") : "";
  }

  if (safeWidth < METRICS_NARROW_MIN_COLS) {
    const body = renderMicroMetricsRow(innerWidth, usage, theme);
    return body ? `${prefix}${body}`.replace(/ +$/, "") : "";
  }

  const tier = tierForWidth(safeWidth);

  const left = formatLeftCluster(
    usage,
    tier.includeTokens,
    tier.includeRw,
    tier.explicitLastCh,
    tier.useDotSep,
    locale,
    theme,
    false,
  );
  const center = formatCenterCluster(
    usage,
    tier.includeSpark,
    tier.includeTtft,
    tier.includeStats,
    theme,
    false,
  );
  const right = formatRightCluster(usage, tier.compactCtx, tier.ctxSlotW, theme, false);

  const placed = placeThreeClusters(
    innerWidth,
    left,
    center,
    right,
    tier.fixedLeftW,
    tier.fixedCenterW,
    tier.fixedRightW,
  );
  if (placed) {
    const line = `${prefix}${placed}`.replace(/ +$/, "");
    if (visibleWidth(line) <= safeWidth) return line;
  }

  // Tight fallback: shave slack padding and step down ctx before dropping cost or TTFT.
  const tightLeft = formatLeftCluster(
    usage,
    tier.includeTokens,
    tier.includeRw,
    tier.explicitLastCh,
    false,
    locale,
    theme,
    true,
  );
  const tightCenter = formatCenterCluster(
    usage,
    tier.includeSpark,
    tier.includeTtft,
    tier.includeStats,
    theme,
    true,
  );
  for (const compactCtx of tier.compactCtx ? [true] : [false, true]) {
    const tightRight = formatRightCluster(usage, compactCtx, tier.ctxSlotW, theme, true);
    const tightPlaced = placeTightClusters(innerWidth, tightLeft, tightCenter, tightRight);
    if (tightPlaced) {
      const line = `${prefix}${tightPlaced}`.replace(/ +$/, "");
      if (visibleWidth(line) <= safeWidth) return line;
    }
  }

  const fallback = renderMicroMetricsRow(innerWidth, usage, theme);
  return fallback ? `${prefix}${fallback}`.replace(/ +$/, "") : "";
}
