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
export const METRICS_PIPE_STANDARD_MIN_COLS = 80;
export const METRICS_SPARK_MIN_COLS = 100;
export const METRICS_WIDE_MIN_COLS = 120;
export const METRICS_FULL_MIN_COLS = 160;

const PIPE_SEP_PLAIN = " | ";
const PIPE_SEP_WIDTH = 3;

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
  MEAN_SLOT_W +
  PIPE_SEP_WIDTH +
  PCTL_SLOT_W +
  PIPE_SEP_WIDTH +
  PCTL_SLOT_W +
  1 +
  SAMPLE_COUNT_SLOT_W;
const CTX_FULL_NOMINAL_W = 16;
const CTX_COMPACT_SLOT_W = 8;
const COST_SLOT_W = 8;
const MICRO_RIGHT_SLOT_W = CTX_COMPACT_SLOT_W + PIPE_SEP_WIDTH + COST_SLOT_W;
const MICRO_FIXED_MIN_INNER_W = TPS_SLOT_W + 1 + MICRO_RIGHT_SLOT_W;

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

function joinPipe(chunks: readonly StyledChunk[], theme: ScreenTheme): StyledChunk {
  if (chunks.length <= 1) return chunks[0] ?? EMPTY_CHUNK;
  return joinChunks(chunks, PIPE_SEP_PLAIN, theme.footer.separator(PIPE_SEP_PLAIN), PIPE_SEP_WIDTH);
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
  return includeRw ? pairW + 1 + pairW : pairW;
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
  return joinSpace([ioPair, rwPair]);
}

function formatLeftCluster(
  usage: FormattedUsage,
  includeTokens: boolean,
  includeRw: boolean,
  explicitLastCh: boolean,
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
    return tokens ? joinPipe([tokens, ch], theme) : ch;
  }

  const leftTokens = tokens ?? blankChunk(tokenGroupWidth(includeRw));
  const sepPlain = tokens ? PIPE_SEP_PLAIN : " ".repeat(PIPE_SEP_WIDTH);
  const sepStyled = tokens ? theme.footer.separator(PIPE_SEP_PLAIN) : sepPlain;
  return joinChunks([leftTokens, ch], sepPlain, sepStyled, PIPE_SEP_WIDTH);
}

function formatSpeedStats(
  usage: FormattedUsage,
  theme: ScreenTheme,
  tight: boolean,
): StyledChunk | null {
  const { tpsMean, tpsP10, tpsP95, tpsSampleLabel } = usage;
  if (tpsMean && tpsP10 && tpsP95 && tpsSampleLabel) {
    if (tight) {
      return joinPipe([tpsMean, tpsP10, joinSpace([tpsP95, tpsSampleLabel])], theme);
    }
    return joinPipe(
      [
        padRightChunk(tpsMean, MEAN_SLOT_W),
        padRightChunk(tpsP10, PCTL_SLOT_W),
        joinSpace([
          padRightChunk(tpsP95, PCTL_SLOT_W),
          padRightChunk(tpsSampleLabel, SAMPLE_COUNT_SLOT_W),
        ]),
      ],
      theme,
    );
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
  const stats = includeStats ? formatSpeedStats(usage, theme, tight) : null;

  if (tight) {
    const parts: StyledChunk[] = [];
    if (usage.tps && sparkRaw) parts.push(joinSpace([usage.tps, sparkRaw]));
    else if (usage.tps) parts.push(usage.tps);
    else if (sparkRaw) parts.push(sparkRaw);
    if (usage.ttft) parts.push(usage.ttft);
    if (stats) parts.push(stats);
    return joinPipe(parts, theme);
  }

  // Keep tok/s, spark, TTFT, and μ | p10 | p95 n20 at locked columns with zero orphan pipes.
  const hasSpeed = Boolean(usage.tps || sparkRaw);
  const tpsSlot = usage.tps ? padLeftChunk(usage.tps, TPS_SLOT_W) : blankChunk(TPS_SLOT_W);
  const sparkSlot = includeSpark
    ? sparkRaw
      ? padRightChunk(sparkRaw, SPARK_SLOT_W)
      : blankChunk(SPARK_SLOT_W)
    : null;
  const speedPart = sparkSlot ? joinSpace([tpsSlot, sparkSlot]) : tpsSlot;

  if (!usage.ttft && !stats) {
    return hasSpeed ? speedPart : EMPTY_CHUNK;
  }

  const ttftSlot = usage.ttft ? padRightChunk(usage.ttft, TTFT_SLOT_W) : blankChunk(TTFT_SLOT_W);
  const showSpeedTtftPipe = hasSpeed && Boolean(usage.ttft);
  const sep1Plain = showSpeedTtftPipe ? PIPE_SEP_PLAIN : " ".repeat(PIPE_SEP_WIDTH);
  const sep1Styled = showSpeedTtftPipe ? theme.footer.separator(PIPE_SEP_PLAIN) : sep1Plain;
  const head = joinChunks([speedPart, ttftSlot], sep1Plain, sep1Styled, PIPE_SEP_WIDTH);

  if (!stats) return head;

  const showStatsPipe = hasSpeed || Boolean(usage.ttft);
  const sep2Plain = showStatsPipe ? PIPE_SEP_PLAIN : " ".repeat(PIPE_SEP_WIDTH);
  const sep2Styled = showStatsPipe ? theme.footer.separator(PIPE_SEP_PLAIN) : sep2Plain;
  return joinChunks([head, stats], sep2Plain, sep2Styled, PIPE_SEP_WIDTH);
}

function formatRightCluster(
  usage: FormattedUsage,
  compactCtx: boolean,
  maxFullCtxW: number,
  theme: ScreenTheme,
  tight: boolean,
): StyledChunk {
  const fullCtx = usage.context?.full;
  const useCompact =
    compactCtx || (fullCtx !== undefined && maxFullCtxW > 0 && fullCtx.width > maxFullCtxW);
  const ctxRaw =
    (useCompact ? usage.context?.compact : fullCtx) ?? unknownChunk(`ctx${UNKNOWN_MARK}`, theme);
  const costRaw = usage.cost ?? unknownChunk(`$${UNKNOWN_MARK}`, theme);
  const costSlot = tight ? costRaw : padLeftChunk(costRaw, COST_SLOT_W);
  return joinPipe([ctxRaw, costSlot], theme);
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

function placeCompactClusters(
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
  if (innerWidth >= MICRO_FIXED_MIN_INNER_W) {
    const aligned = joinPipe([ctx, padLeftChunk(cost, COST_SLOT_W)], theme);
    if (aligned.width <= innerWidth) {
      return `${" ".repeat(innerWidth - aligned.width)}${aligned.styled}`;
    }
  }
  const piped = joinPipe([ctx, cost], theme);
  if (piped.width <= innerWidth) {
    return `${" ".repeat(innerWidth - piped.width)}${piped.styled}`;
  }
  const tightPair = joinSpace([ctx, cost]);
  if (tightPair.width <= innerWidth) {
    return `${" ".repeat(innerWidth - tightPair.width)}${tightPair.styled}`;
  }
  return theme.dim(truncatePreservingMarkers(ctx.plain, innerWidth));
}

interface MicroItem {
  readonly side: "left" | "right";
  readonly order: number;
  readonly chunk: StyledChunk;
}

function measureMicroSet(items: readonly MicroItem[], itemSepW: number): number {
  const left = items.filter((i) => i.side === "left").map((i) => i.chunk);
  const right = items.filter((i) => i.side === "right").map((i) => i.chunk);
  const leftW = measureList(left, itemSepW);
  const rightW = measureList(right, itemSepW);
  return leftW > 0 && rightW > 0 ? leftW + 1 + rightW : leftW + rightW;
}

function admitMicroItems(
  ranked: readonly MicroItem[],
  innerWidth: number,
  itemSepW: number,
): MicroItem[] {
  const chosen: MicroItem[] = [];
  for (const item of ranked) {
    const candidate = [...chosen, item];
    if (measureMicroSet(candidate, itemSepW) <= innerWidth) {
      chosen.push(item);
    }
  }
  return chosen;
}

function renderFixedMicroMetricsRow(
  innerWidth: number,
  usage: FormattedUsage,
  theme: ScreenTheme,
): string | null {
  if (innerWidth < MICRO_FIXED_MIN_INNER_W) return null;

  const ctxSlot = usage.context?.compact
    ? padLeftChunk(usage.context.compact, CTX_COMPACT_SLOT_W)
    : undefined;
  const costSlot = usage.cost ? padLeftChunk(usage.cost, COST_SLOT_W) : undefined;
  const right =
    ctxSlot && costSlot
      ? joinPipe([ctxSlot, costSlot], theme)
      : (ctxSlot ?? costSlot ?? EMPTY_CHUNK);
  const gapW = right.width > 0 ? 1 : 0;

  let left = EMPTY_CHUNK;
  if (usage.tps) {
    const includeTtft =
      usage.ttft !== undefined &&
      Math.max(TPS_SLOT_W, usage.tps.width) +
        PIPE_SEP_WIDTH +
        Math.max(TTFT_SLOT_W, usage.ttft.width) +
        gapW +
        right.width <=
        innerWidth;
    left = formatCenterCluster(usage, false, includeTtft, false, theme, false);
  } else if (usage.ttft) {
    left = padRightChunk(usage.ttft, TTFT_SLOT_W);
  } else if (usage.cacheHit) {
    left = padRightChunk(usage.cacheHit, CH_COMPACT_SLOT_W);
  }

  if (left.width === 0 && right.width === 0) return null;
  return placeCompactClusters(innerWidth, left, EMPTY_CHUNK, right);
}

function renderMicroMetricsRow(
  innerWidth: number,
  usage: FormattedUsage,
  theme: ScreenTheme,
): string {
  if (!usage.hasMetrics && !usage.hasSpeedOrTiming) {
    return renderEmptyMetricsRow(innerWidth, theme);
  }

  const fixed = renderFixedMicroMetricsRow(innerWidth, usage, theme);
  if (fixed !== null) return fixed;

  // Admit present metrics by priority (cost & ctx first, then speed/TTFT/CH), keeping visual order.
  const ranked: MicroItem[] = [];
  if (usage.cost) ranked.push({ side: "right", order: 4, chunk: usage.cost });
  if (usage.context?.compact) {
    ranked.push({ side: "right", order: 3, chunk: usage.context.compact });
  }
  if (usage.tps) ranked.push({ side: "left", order: 0, chunk: usage.tps });
  if (usage.ttft) ranked.push({ side: "left", order: 1, chunk: usage.ttft });
  if (usage.cacheHit) ranked.push({ side: "left", order: 2, chunk: usage.cacheHit });
  if (ranked.length === 0) {
    const tokenFallback = usage.tokensFallback ?? usage.input ?? usage.output;
    if (tokenFallback) ranked.push({ side: "left", order: 0, chunk: tokenFallback });
    else return renderEmptyMetricsRow(innerWidth, theme);
  }

  // Prefer subdued ` | ` separators even on compact rows; step down to space only when ` | ` would
  // squeeze out the primary ctx/cost pair.
  let usePipe = true;
  let chosen = admitMicroItems(ranked, innerWidth, PIPE_SEP_WIDTH);
  const hasBothPrimary = Boolean(usage.cost && usage.context?.compact);
  if (hasBothPrimary && chosen.length < 2) {
    const spaceChosen = admitMicroItems(ranked, innerWidth, 1);
    if (spaceChosen.length > chosen.length) {
      chosen = spaceChosen;
      usePipe = false;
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
  const left = usePipe ? joinPipe(leftItems, theme) : joinSpace(leftItems);
  const right = usePipe ? joinPipe(rightItems, theme) : joinSpace(rightItems);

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
  readonly includeSpark: boolean;
  readonly includeTtft: boolean;
  readonly includeStats: boolean;
  readonly compactCtx: boolean;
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
      includeSpark: true,
      includeTtft: true,
      includeStats: true,
      compactCtx: false,
      fixedLeftW: tokenGroupWidth(true) + PIPE_SEP_WIDTH + CH_WIDE_SLOT_W,
      fixedCenterW:
        TPS_SLOT_W +
        1 +
        SPARK_SLOT_W +
        PIPE_SEP_WIDTH +
        TTFT_SLOT_W +
        PIPE_SEP_WIDTH +
        SPEED_STATS_SLOT_W,
      fixedRightW: CTX_FULL_NOMINAL_W + PIPE_SEP_WIDTH + COST_SLOT_W,
    };
  }
  if (safeWidth >= METRICS_WIDE_MIN_COLS) {
    return {
      includeTokens: true,
      includeRw: true,
      explicitLastCh: true,
      includeSpark: true,
      includeTtft: true,
      includeStats: false,
      compactCtx: false,
      fixedLeftW: tokenGroupWidth(true) + PIPE_SEP_WIDTH + CH_WIDE_SLOT_W,
      fixedCenterW: TPS_SLOT_W + 1 + SPARK_SLOT_W + PIPE_SEP_WIDTH + TTFT_SLOT_W,
      fixedRightW: CTX_FULL_NOMINAL_W + PIPE_SEP_WIDTH + COST_SLOT_W,
    };
  }
  if (safeWidth >= METRICS_SPARK_MIN_COLS) {
    return {
      includeTokens: true,
      includeRw: false,
      explicitLastCh: false,
      includeSpark: true,
      includeTtft: true,
      includeStats: false,
      compactCtx: false,
      fixedLeftW: tokenGroupWidth(false) + PIPE_SEP_WIDTH + CH_COMPACT_SLOT_W,
      fixedCenterW: TPS_SLOT_W + 1 + SPARK_SLOT_W + PIPE_SEP_WIDTH + TTFT_SLOT_W,
      fixedRightW: CTX_FULL_NOMINAL_W + PIPE_SEP_WIDTH + COST_SLOT_W,
    };
  }
  if (safeWidth >= METRICS_STANDARD_MIN_COLS) {
    return {
      includeTokens: true,
      includeRw: false,
      explicitLastCh: false,
      includeSpark: false,
      includeTtft: true,
      includeStats: false,
      compactCtx: false,
      fixedLeftW: tokenGroupWidth(false) + PIPE_SEP_WIDTH + CH_COMPACT_SLOT_W,
      fixedCenterW: TPS_SLOT_W + PIPE_SEP_WIDTH + TTFT_SLOT_W,
      fixedRightW: CTX_FULL_NOMINAL_W + PIPE_SEP_WIDTH + COST_SLOT_W,
    };
  }
  const includeTtft = safeWidth >= METRICS_NARROW_TTFT_MIN_COLS;
  return {
    includeTokens: false,
    includeRw: false,
    explicitLastCh: false,
    includeSpark: false,
    includeTtft,
    includeStats: false,
    compactCtx: true,
    fixedLeftW: CH_COMPACT_SLOT_W,
    fixedCenterW: includeTtft ? TPS_SLOT_W + PIPE_SEP_WIDTH + TTFT_SLOT_W : TPS_SLOT_W,
    fixedRightW: CTX_COMPACT_SLOT_W + PIPE_SEP_WIDTH + COST_SLOT_W,
  };
}

function buildStepDownSpecs(base: TierSpec): readonly TierSpec[] {
  const steps: TierSpec[] = [base];
  let cur: TierSpec = base;
  const pushIfChanged = (patch: Partial<TierSpec>): void => {
    const next: TierSpec = { ...cur, ...patch };
    if (
      next.includeTokens !== cur.includeTokens ||
      next.includeRw !== cur.includeRw ||
      next.explicitLastCh !== cur.explicitLastCh ||
      next.includeSpark !== cur.includeSpark ||
      next.includeTtft !== cur.includeTtft ||
      next.includeStats !== cur.includeStats ||
      next.compactCtx !== cur.compactCtx
    ) {
      cur = next;
      steps.push(cur);
    }
  };

  pushIfChanged({ includeStats: false });
  pushIfChanged({ explicitLastCh: false });
  pushIfChanged({ includeSpark: false });
  pushIfChanged({ includeRw: false });
  pushIfChanged({ compactCtx: true });
  pushIfChanged({ includeTokens: false });
  pushIfChanged({ includeTtft: false });
  return steps;
}

/**
 * Renders the bottom single-row global telemetry bar with 3 fixed-anchor clusters
 * (left: tokens/cache, center: speed/spark/TTFT/optional stats, right: ctx + cost flush
 * to the right gutter), subdued ASCII ` | ` separators between distinct metrics without
 * orphan pipes, and zero value-dependent horizontal jitter across tiers:
 * - `160+`: `↑/↓ R/W | last CH`   `tok/s spark | TTFT | μ | p10 | p95 n20`   `ctx | $`
 * - `120..159`: `↑/↓ R/W | last CH`   `tok/s spark | TTFT`   `ctx | $`
 * - `100..119`: `↑/↓ | CH`   `tok/s spark | TTFT`   `ctx | $`
 * - `80..99`: `↑/↓ | CH`   `tok/s | TTFT`   `ctx | $`
 * - `48..79`: `CH`   `tok/s [| TTFT >=58]`   `ctx% | $`
 * - `< 48`: fixed-budget `tok/s [| TTFT]` + `ctx% | $` when slots fit, else progressive compact fallback.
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
  const maxFullCtxW =
    center.width > 0
      ? innerWidth - tier.fixedLeftW - tier.fixedCenterW - 2 - PIPE_SEP_WIDTH - COST_SLOT_W
      : innerWidth - left.width - (left.width > 0 ? 1 : 0) - PIPE_SEP_WIDTH - COST_SLOT_W;
  const right = formatRightCluster(usage, tier.compactCtx, maxFullCtxW, theme, false);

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

  // Codex-style progressive step-down: shave padding and drop lower-priority whole items while retaining ` | `.
  for (const step of buildStepDownSpecs(tier)) {
    const stepLeft = formatLeftCluster(
      usage,
      step.includeTokens,
      step.includeRw,
      step.explicitLastCh,
      locale,
      theme,
      true,
    );
    const stepCenter = formatCenterCluster(
      usage,
      step.includeSpark,
      step.includeTtft,
      step.includeStats,
      theme,
      true,
    );
    const stepRight = formatRightCluster(usage, step.compactCtx, 0, theme, true);
    const stepPlaced = placeCompactClusters(innerWidth, stepLeft, stepCenter, stepRight);
    if (stepPlaced) {
      const line = `${prefix}${stepPlaced}`.replace(/ +$/, "");
      if (visibleWidth(line) <= safeWidth) return line;
    }
  }

  const fallback = renderMicroMetricsRow(innerWidth, usage, theme);
  return fallback ? `${prefix}${fallback}`.replace(/ +$/, "") : "";
}
