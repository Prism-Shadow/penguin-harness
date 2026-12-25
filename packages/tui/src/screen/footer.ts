import { stripTerminalSequences, type Component } from "@earendil-works/pi-tui";
import type { ScreenCopy } from "./copy.js";
import {
  RIGHT_GAP_WIDTH,
  alignLeftRight,
  buildFooterCacheKey,
  formatCompactTokens,
  formatPermissionMode,
  formatUsageSummary,
  gutterFor,
  makeChunk,
  measureList,
  shortenWorkspacePath,
  truncateIdentity,
  truncatePlain,
  type StyledChunk,
} from "./footer-format.js";
import { renderMetricsRow } from "./footer-metrics.js";
import {
  extractIdentity,
  renderAgentGroup,
  renderCompactRow,
  renderControlsRow,
  renderIdentityRow,
  renderShortHeaderRow,
  type FooterContext,
  type FooterHintMode,
} from "./footer-rows.js";
import type { ScreenTheme } from "./theme.js";
import type { FooterFlash, FooterState } from "./types.js";

export { formatCompactTokens, shortenWorkspacePath };
export type { FooterContext, FooterHintMode };

const MAX_VISIBLE_AGENT_ROWS = 2;
const COMPACT_SEP_PLAIN = " · ";
const COMPACT_SEP_WIDTH = 3;
const MIN_COMPACT_MODEL_WIDTH = 4;

export const FOOTER_TWO_ROW_MIN_ROWS = 16;
export const FOOTER_FULL_MIN_ROWS = 21;

type HeightTier = "compact" | "short" | "full";

const DEFAULT_FOOTER_CONTEXT: FooterContext = {};

function ensureCompactEscInterrupt(
  rendered: string,
  state: FooterState | null,
  hintMode: FooterHintMode,
  context: FooterContext,
  flash: FooterFlash | null,
  safeWidth: number,
  copy: ScreenCopy,
  theme: ScreenTheme,
): string {
  if (hintMode !== "busy" || context.interruptible === false || flash) return rendered;
  const escText = copy.locale === "zh" ? "Esc 中断" : "Esc interrupt";
  if (stripTerminalSequences(rendered).includes(escText)) return rendered;

  const { prefix, innerWidth } = gutterFor(safeWidth);
  const escChunk = makeChunk(escText, theme.footer.hint);
  if (innerWidth < escChunk.width) return rendered;

  const leftBudget = innerWidth - escChunk.width - RIGHT_GAP_WIDTH;
  if (leftBudget <= 0) {
    return alignLeftRight(prefix, innerWidth, "", 0, escChunk.styled, escChunk.width);
  }

  const sep = theme.footer.separator(COMPACT_SEP_PLAIN);
  const perm = formatPermissionMode(state?.approvalMode, copy.locale, theme)?.compact;
  const waitingCount = (state?.agents ?? []).filter((a) => a.waiting === true).length;
  const waiting =
    waitingCount > 0
      ? makeChunk(
          copy.locale === "zh" ? `${waitingCount} 待批` : `${waitingCount} waiting`,
          theme.footer.agentWaiting,
        )
      : undefined;
  const remote = state?.remote === true ? makeChunk(copy.footerRemote, theme.accent) : undefined;

  const kept: Array<{ readonly order: number; readonly chunk: StyledChunk }> = [];
  const tryAdd = (order: number, chunk: StyledChunk | undefined): void => {
    if (!chunk) return;
    const candidate = [...kept, { order, chunk }].map((entry) => entry.chunk);
    if (measureList(candidate, COMPACT_SEP_WIDTH) <= leftBudget) {
      kept.push({ order, chunk });
    }
  };

  tryAdd(1, perm);
  tryAdd(2, waiting);
  tryAdd(3, remote);

  const idBase = extractIdentity(state).base;
  if (idBase) {
    const usedW = measureList(
      kept.map((entry) => entry.chunk),
      COMPACT_SEP_WIDTH,
    );
    const modelBudget = kept.length > 0 ? leftBudget - usedW - COMPACT_SEP_WIDTH : leftBudget;
    if (modelBudget >= MIN_COMPACT_MODEL_WIDTH) {
      kept.push({
        order: 0,
        chunk: makeChunk(truncateIdentity(idBase, modelBudget), theme.footer.model),
      });
    }
  }

  kept.sort((a, b) => a.order - b.order);
  const leftChunks = kept.map((entry) => entry.chunk);
  const leftWidth = measureList(leftChunks, COMPACT_SEP_WIDTH);
  const leftStyled = leftChunks.map((chunk) => chunk.styled).join(sep);
  return alignLeftRight(prefix, innerWidth, leftStyled, leftWidth, escChunk.styled, escChunk.width);
}

function resolveHeightTier(
  getRows: (() => number) | undefined,
  hintMode: FooterHintMode,
): HeightTier {
  const raw = getRows ? getRows() : 24;
  const rows = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  if ((hintMode !== "idle" && hintMode !== "busy") || rows < FOOTER_TWO_ROW_MIN_ROWS) {
    return "compact";
  }
  return rows < FOOTER_FULL_MIN_ROWS ? "short" : "full";
}

function hasTimedAgents(state: FooterState | null): boolean {
  return (
    state?.agents?.some(
      (a) =>
        a.startedAtMs !== undefined &&
        Number.isFinite(a.startedAtMs) &&
        stripTerminalSequences(a.label).trim().length > 0,
    ) ?? false
  );
}

export class FooterBar implements Component {
  private state: FooterState | null;
  private hintMode: FooterHintMode = "idle";
  private context: FooterContext = DEFAULT_FOOTER_CONTEXT;
  private flash: FooterFlash | null = null;
  private theme: ScreenTheme;
  private copy: ScreenCopy;
  private readonly getTerminalRows: (() => number) | undefined;
  private readonly separateAgents: boolean;
  private lastStateKey: string;
  private hasTimedAgents: boolean;
  private cachedWidth = -1;
  private cachedTier: HeightTier | null = null;
  private cachedElapsedSec = -1;
  private cachedLines: readonly string[] | null = null;
  private cachedAgentsWidth = -1;
  private cachedAgentsTier: HeightTier | null = null;
  private cachedAgentsElapsedSec = -1;
  private cachedAgentsLines: readonly string[] | null = null;

  constructor(
    state: FooterState | null,
    theme: ScreenTheme,
    copy: ScreenCopy,
    getTerminalRows?: () => number,
    separateAgents = false,
  ) {
    this.state = state;
    this.theme = theme;
    this.copy = copy;
    this.getTerminalRows = getTerminalRows;
    this.separateAgents = separateAgents;
    this.lastStateKey = buildFooterCacheKey(
      state,
      this.hintMode,
      copy.locale,
      true,
      false,
      false,
      null,
    );
    this.hasTimedAgents = hasTimedAgents(state);
  }

  update(
    state: FooterState | null,
    hintMode: FooterHintMode,
    copy: ScreenCopy,
    context: FooterContext = DEFAULT_FOOTER_CONTEXT,
    flash: FooterFlash | null = null,
  ): void {
    const nextKey = buildFooterCacheKey(
      state,
      hintMode,
      copy.locale,
      context.interruptible !== false,
      Boolean(context.hasToolOutput),
      Boolean(context.toolsExpanded),
      flash,
    );
    if (nextKey === this.lastStateKey && this.copy === copy) return;
    this.state = state;
    this.hintMode = hintMode;
    this.copy = copy;
    this.context = context;
    this.flash = flash;
    this.lastStateKey = nextKey;
    this.hasTimedAgents = hasTimedAgents(state);
    this.cachedLines = null;
    this.cachedAgentsLines = null;
  }

  invalidate(): void {
    this.cachedLines = null;
    this.cachedAgentsLines = null;
  }

  private hasLiveTimedAgents(tier: HeightTier, includeAgents: boolean): boolean {
    return (
      includeAgents &&
      tier === "full" &&
      (this.hintMode === "idle" || this.hintMode === "busy") &&
      this.hasTimedAgents
    );
  }

  private renderAgentsAt(
    safeWidth: number,
    tier: HeightTier,
    nowMs: number,
    elapsedSec: number,
  ): readonly string[] {
    if (
      this.cachedAgentsLines !== null &&
      this.cachedAgentsWidth === safeWidth &&
      this.cachedAgentsTier === tier &&
      this.cachedAgentsElapsedSec === elapsedSec
    ) {
      return this.cachedAgentsLines;
    }
    this.cachedAgentsWidth = safeWidth;
    this.cachedAgentsTier = tier;
    this.cachedAgentsElapsedSec = elapsedSec;
    const showGroup = (this.hintMode === "idle" || this.hintMode === "busy") && tier !== "compact";
    if (!showGroup) {
      return (this.cachedAgentsLines = []);
    }
    const maxDetailRows = tier === "full" ? MAX_VISIBLE_AGENT_ROWS : 0;
    return (this.cachedAgentsLines = renderAgentGroup(
      this.state,
      safeWidth,
      maxDetailRows,
      this.copy,
      this.theme,
      nowMs,
    ));
  }

  renderAgents(width: number): readonly string[] {
    const safeWidth = Math.max(1, Math.floor(Number.isFinite(width) ? width : 1));
    const tier = resolveHeightTier(this.getTerminalRows, this.hintMode);
    const timed = this.hasLiveTimedAgents(tier, true);
    const nowMs = timed ? Date.now() : 0;
    return this.renderAgentsAt(safeWidth, tier, nowMs, timed ? Math.floor(nowMs / 1000) : -1);
  }

  render(width: number): readonly string[] {
    const safeWidth = Math.max(1, Math.floor(Number.isFinite(width) ? width : 1));
    const tier = resolveHeightTier(this.getTerminalRows, this.hintMode);
    const timed = this.hasLiveTimedAgents(tier, !this.separateAgents);
    const nowMs = timed ? Date.now() : 0;
    const elapsedSec = timed ? Math.floor(nowMs / 1000) : -1;
    if (
      this.cachedLines !== null &&
      this.cachedWidth === safeWidth &&
      this.cachedTier === tier &&
      this.cachedElapsedSec === elapsedSec
    ) {
      return this.cachedLines;
    }
    this.cachedWidth = safeWidth;
    this.cachedTier = tier;
    this.cachedElapsedSec = elapsedSec;

    if (this.hintMode === "exit-confirm") {
      const { prefix, innerWidth } = gutterFor(safeWidth);
      return (this.cachedLines = [
        `${prefix}${this.theme.warning(truncatePlain(this.copy.footerExitConfirm, innerWidth))}`,
      ]);
    }

    const usage = formatUsageSummary(this.state?.usage, this.copy, this.theme);
    if (this.hintMode === "overlay" || this.hintMode === "approval") {
      return (this.cachedLines = [
        renderCompactRow(
          this.state,
          this.hintMode,
          this.context,
          null,
          this.hintMode === "overlay",
          safeWidth,
          this.copy,
          this.theme,
          usage,
        ),
      ]);
    }

    if (tier === "compact") {
      const compact = renderCompactRow(
        this.state,
        this.hintMode,
        this.context,
        this.flash,
        true,
        safeWidth,
        this.copy,
        this.theme,
        usage,
      );
      return (this.cachedLines = [
        ensureCompactEscInterrupt(
          compact,
          this.state,
          this.hintMode,
          this.context,
          this.flash,
          safeWidth,
          this.copy,
          this.theme,
        ),
      ]);
    }

    const out = this.separateAgents
      ? []
      : [...this.renderAgentsAt(safeWidth, tier, nowMs, elapsedSec)];
    const id = extractIdentity(this.state);
    const showStatsRow = id.hasActiveModel || usage.hasMetrics || usage.hasSpeedOrTiming;

    if (tier === "short") {
      const merged = renderShortHeaderRow(
        this.state,
        this.hintMode,
        this.context,
        this.flash,
        safeWidth,
        this.copy,
        this.theme,
      );
      if (merged) out.push(merged);
      if (showStatsRow) {
        const stats = renderMetricsRow(safeWidth, usage, this.theme, this.copy.locale);
        if (stats) out.push(stats);
      }
      return (this.cachedLines = out.length > 0 ? out : [""]);
    }

    // Full height (>= 21 rows):
    // Row 1: Identity (model · path | title · branch)
    // Row 2: Controls (permission · waiting · remote · status | shortcuts or flash)
    // Row 3: Single-row global telemetry stats (never displaced by flash)
    const l1 = renderIdentityRow(this.state, safeWidth, this.theme);
    const l2 = renderControlsRow(
      this.state,
      this.hintMode,
      this.context,
      this.flash,
      safeWidth,
      this.copy,
      this.theme,
    );
    if (id.hasActiveModel) {
      out.push(l1, l2, renderMetricsRow(safeWidth, usage, this.theme, this.copy.locale));
      return (this.cachedLines = out);
    }

    // Setup / no-active-model state stays compact (2 rows) until metrics arrive.
    if (l1) out.push(l1);
    if (l2) out.push(l2);
    if (showStatsRow) {
      const l3 = renderMetricsRow(safeWidth, usage, this.theme, this.copy.locale);
      if (l3) out.push(l3);
    }
    return (this.cachedLines = out.length > 0 ? out : [""]);
  }
}
