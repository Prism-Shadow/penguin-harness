import { sliceByColumn, visibleWidth, type Component } from "@earendil-works/pi-tui";
import type { ScreenCopy } from "./copy.js";
import { sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import type { FooterFlash, FooterState, UsageSummary } from "./types.js";

const FIELD_GAP = "  ";
const FIELD_GAP_WIDTH = 2;
const MIN_IDENTITY_WIDTH = 12;
const HIGH_CONTEXT_WARNING_PERCENT = 85;
/** Minimum terminal rows required to expand the status footer to two rows. */
export const FOOTER_TWO_ROW_MIN_ROWS = 25;

const TRAILING_PROVIDER_RE = /^(.*\S)\s+(\([^()]*\))$/;
const WORD_BOUNDARY_RE = /[\s/_\-:.()（）]/;
const TRAILING_SEP_RE = /[\s/_\-:.(（]+$/;

const [SLOT_IDENTITY, SLOT_LOCATION, SLOT_APPROVAL, SLOT_STATUS, SLOT_CONTEXT, SLOT_HELP] = [
  0, 1, 2, 3, 4, 5,
] as const;

type FooterSlot = 0 | 1 | 2 | 3 | 4 | 5;

interface FooterHintStrings {
  readonly model: string;
  readonly commands: string;
  readonly interrupt: string;
  readonly queue: string;
  readonly expandTools: string;
  readonly collapseTools: string;
}

const EN_FOOTER_HINTS: FooterHintStrings = {
  model: "Ctrl+L model",
  commands: "/ commands",
  interrupt: "Esc interrupt",
  queue: "Alt+Enter queue",
  expandTools: "Ctrl+O expand",
  collapseTools: "Ctrl+O collapse",
};

const ZH_FOOTER_HINTS: FooterHintStrings = {
  model: "Ctrl+L 模型",
  commands: "/ 命令",
  interrupt: "Esc 中断",
  queue: "Alt+Enter 续发",
  expandTools: "Ctrl+O 展开",
  collapseTools: "Ctrl+O 折叠",
};

function getFooterHintStrings(copy: ScreenCopy): FooterHintStrings {
  return copy.locale === "zh" ? ZH_FOOTER_HINTS : EN_FOOTER_HINTS;
}

/** Contextual screen state used to decide which secondary operation hints are relevant. */
export interface FooterContext {
  /** Whether an active busy run can be interrupted with Esc (defaults to true). */
  readonly interruptible?: boolean;
  /** Whether the transcript currently contains tool output that Ctrl+O can toggle. */
  readonly hasToolOutput?: boolean;
  /** Whether tool output is currently expanded (adjusts the Ctrl+O hint verb). */
  readonly toolsExpanded?: boolean;
}

const DEFAULT_FOOTER_CONTEXT: FooterContext = {};

function sameFooterContext(a: FooterContext, b: FooterContext): boolean {
  return (
    (a.interruptible !== false) === (b.interruptible !== false) &&
    Boolean(a.hasToolOutput) === Boolean(b.hasToolOutput) &&
    Boolean(a.toolsExpanded) === Boolean(b.toolsExpanded)
  );
}

function sameFooterFlash(a: FooterFlash | null, b: FooterFlash | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return a.text === b.text && a.tone === b.tone;
}

function resolveTerminalRows(getRows: (() => number) | undefined): number {
  if (!getRows) return FOOTER_TWO_ROW_MIN_ROWS;
  const raw = getRows();
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.floor(raw);
}

/** Compact human formatting for token counts (e.g. 950, 4.2k, 1.3M). */
export function formatCompactTokens(count: number): string {
  if (!Number.isFinite(count) || count < 0) return "0";
  if (count < 1000) return String(Math.round(count));
  if (count < 1_000_000) {
    const value = count / 1000;
    return `${value >= 100 ? Math.round(value) : value.toFixed(1).replace(/\.0$/, "")}k`;
  }
  const value = count / 1_000_000;
  return `${value >= 100 ? Math.round(value) : value.toFixed(1).replace(/\.0$/, "")}M`;
}

/** Shorten a workspace path to at most the last two path segments for compact display. */
export function shortenWorkspacePath(raw: string): string {
  const clean = sanitizeSingleLine(raw);
  if (clean.length === 0) return "";
  const sep = clean.includes("/") ? "/" : "\\";
  const parts = clean.split(/[\\/]+/).filter((part) => part.length > 0);
  if (parts.length <= 2) return clean;
  return `…${sep}${parts[parts.length - 2]}${sep}${parts[parts.length - 1]}`;
}

function splitModelProvider(rawModel: string): {
  readonly id: string;
  readonly provider: string;
  readonly full: string;
} {
  const match = TRAILING_PROVIDER_RE.exec(rawModel);
  return match
    ? { id: match[1]!, provider: match[2]!, full: rawModel }
    : { id: rawModel, provider: "", full: rawModel };
}

function stripUnclosedParens(text: string): string {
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

function truncatePlain(text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (visibleWidth(text) <= maxWidth) return text;
  if (maxWidth === 1) return "…";
  return `${sliceByColumn(text, 0, maxWidth - 1, true)}…`;
}

/** Truncate an oversized model/agent label at a clean boundary without partial words or stray `(`. */
function truncateIdentity(text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (visibleWidth(text) <= maxWidth) return text;
  if (maxWidth === 1) return "…";

  const sliced = sliceByColumn(text, 0, maxWidth - 1, true);
  let cut = stripUnclosedParens(sliced);
  const nextChar = text.slice(cut.length, cut.length + 1);
  const lastChar = cut.slice(-1);

  if (
    cut.length === sliced.length &&
    nextChar.length > 0 &&
    !WORD_BOUNDARY_RE.test(nextChar) &&
    !WORD_BOUNDARY_RE.test(lastChar)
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
  if (cut.length === 0) {
    const fallback = sliced.replace(/[()（）]/g, "").replace(TRAILING_SEP_RE, "");
    return fallback.length > 0 ? `${fallback}…` : "…";
  }
  return `${cut}…`;
}

function formatContextUsage(
  usage: UsageSummary | undefined,
  copy: ScreenCopy,
): { readonly compact: string; readonly full: string; readonly highPressure: boolean } {
  const single = (text: string, highPressure = false) => ({
    compact: text,
    full: text,
    highPressure,
  });
  if (!usage) return single("");

  const contextLabel = usage.contextLabel ? sanitizeSingleLine(usage.contextLabel) : "";
  if (contextLabel) return single(copy.footerContext(contextLabel));

  const pct =
    usage.contextPercent !== undefined && Number.isFinite(usage.contextPercent)
      ? Math.max(0, Math.round(usage.contextPercent))
      : usage.contextTokens !== undefined &&
          usage.contextWindow !== undefined &&
          usage.contextWindow > 0
        ? Math.max(0, Math.round((usage.contextTokens / usage.contextWindow) * 100))
        : undefined;
  const highPressure = pct !== undefined && pct >= HIGH_CONTEXT_WARNING_PERCENT;

  if (usage.contextTokens !== undefined) {
    const used = formatCompactTokens(usage.contextTokens);
    const windowPart =
      usage.contextWindow !== undefined && usage.contextWindow > 0
        ? `/${formatCompactTokens(usage.contextWindow)}`
        : "";
    const full = copy.footerContext(`${used}${windowPart}${pct !== undefined ? ` (${pct}%)` : ""}`);
    return {
      compact: pct !== undefined ? copy.footerContext(`${pct}%`) : full,
      full,
      highPressure,
    };
  }
  if (pct !== undefined) return single(copy.footerContext(`${pct}%`), highPressure);

  // Only fall back to total tokens or cost when no context usage metric is provided.
  const tokensLabel = usage.tokensLabel ? sanitizeSingleLine(usage.tokensLabel) : "";
  if (tokensLabel) return single(copy.footerTokens(tokensLabel));
  if (usage.totalTokens !== undefined) {
    return single(copy.footerTokens(formatCompactTokens(usage.totalTokens)));
  }
  const costLabel = usage.costLabel ? sanitizeSingleLine(usage.costLabel) : "";
  if (costLabel) return single(costLabel);
  if (usage.costUsd !== undefined && Number.isFinite(usage.costUsd)) {
    return single(`$${usage.costUsd.toFixed(usage.costUsd < 0.01 ? 4 : 2)}`);
  }
  return single("");
}

export type FooterHintMode = "idle" | "busy" | "approval" | "overlay" | "exit-confirm";

/**
 * Contextual adaptive status footer below the composer.
 *
 * - When terminal height allows (`>= FOOTER_TWO_ROW_MIN_ROWS`) in idle/busy mode, renders a
 *   two-row Codex-inspired footer: a stable metadata row (identity/provider/thinking, workspace
 *   or remote location, approval mode, active composer mode, and right-anchored context usage)
 *   over a subdued contextual operation-hints row (or a transient ~3s status flash).
 * - At compact heights (`< FOOTER_TWO_ROW_MIN_ROWS`) or while a focused overlay/approval is
 *   active, collapses cleanly to one adaptive status line.
 * - `exit-confirm`, focused overlays, and approvals always take visual priority over transient
 *   flashes. Strictly CJK-width-safe and NO_COLOR-safe with zero heavy borders or middle dots.
 */
export class FooterBar implements Component {
  private state: FooterState | null;
  private hintMode: FooterHintMode = "idle";
  private context: FooterContext = DEFAULT_FOOTER_CONTEXT;
  private flash: FooterFlash | null = null;
  private theme: ScreenTheme;
  private copy: ScreenCopy;
  private readonly getTerminalRows: (() => number) | undefined;
  private cachedWidth = -1;
  private cachedTwoRow: boolean | null = null;
  private cachedLines: readonly string[] | null = null;

  constructor(
    state: FooterState | null,
    theme: ScreenTheme,
    copy: ScreenCopy,
    getTerminalRows?: () => number,
  ) {
    this.state = state;
    this.theme = theme;
    this.copy = copy;
    this.getTerminalRows = getTerminalRows;
  }

  update(
    state: FooterState | null,
    hintMode: FooterHintMode,
    copy: ScreenCopy,
    context: FooterContext = DEFAULT_FOOTER_CONTEXT,
    flash: FooterFlash | null = null,
  ): void {
    if (
      this.state === state &&
      this.hintMode === hintMode &&
      this.copy === copy &&
      sameFooterContext(this.context, context) &&
      sameFooterFlash(this.flash, flash)
    ) {
      return;
    }
    this.state = state;
    this.hintMode = hintMode;
    this.copy = copy;
    this.context = context;
    this.flash = flash;
    this.cachedLines = null;
  }

  invalidate(): void {
    this.cachedLines = null;
  }

  render(width: number): readonly string[] {
    const safeWidth = Math.max(1, width);
    const useTwoRows = this.shouldUseTwoRows();
    if (
      this.cachedLines !== null &&
      this.cachedWidth === safeWidth &&
      this.cachedTwoRow === useTwoRows
    ) {
      return this.cachedLines;
    }
    this.cachedWidth = safeWidth;
    this.cachedTwoRow = useTwoRows;

    if (this.hintMode === "exit-confirm") {
      this.cachedLines = [
        this.theme.warning(truncatePlain(this.copy.footerExitConfirm, safeWidth)),
      ];
      return this.cachedLines;
    }

    const flashLine = this.renderFlashLine(safeWidth);

    if (!useTwoRows) {
      if (flashLine !== null) {
        this.cachedLines = [flashLine];
        return this.cachedLines;
      }
      this.cachedLines = [this.renderStatusRow(safeWidth, true)];
      return this.cachedLines;
    }

    const statusRow = this.renderStatusRow(safeWidth, false);
    const secondaryRow = flashLine ?? this.renderHintRow(safeWidth);

    if (statusRow.length === 0) {
      this.cachedLines = [secondaryRow ?? ""];
      return this.cachedLines;
    }
    this.cachedLines = secondaryRow !== null ? [statusRow, secondaryRow] : [statusRow];
    return this.cachedLines;
  }

  private shouldUseTwoRows(): boolean {
    if (this.hintMode !== "idle" && this.hintMode !== "busy") return false;
    return resolveTerminalRows(this.getTerminalRows) >= FOOTER_TWO_ROW_MIN_ROWS;
  }

  private renderFlashLine(safeWidth: number): string | null {
    if (this.flash === null) return null;
    if (this.hintMode !== "idle" && this.hintMode !== "busy") return null;
    const clean = sanitizeSingleLine(this.flash.text).trim();
    if (clean.length === 0) return null;
    const clipped = truncatePlain(clean, safeWidth);
    return this.theme.tone(this.flash.tone ?? "success", clipped);
  }

  private renderStatusRow(safeWidth: number, includeInlineHelp: boolean): string {
    const state = this.state;
    const rawModel = state?.model ? sanitizeSingleLine(state.model) : "";
    const rawAgent = state?.agent ? sanitizeSingleLine(state.agent) : "";
    const modelParts = rawModel ? splitModelProvider(rawModel) : null;
    const identityBase = modelParts?.id || rawAgent;
    const rawThinking =
      rawModel && state?.thinkingLevel ? sanitizeSingleLine(state.thinkingLevel) : "";
    const thinkingSuffix = rawThinking ? ` (${rawThinking})` : "";

    const isRemote = state?.remote === true;
    const remoteBadge = isRemote ? this.copy.footerRemote : "";
    const rawWorkspace = state?.workspace ? shortenWorkspacePath(state.workspace) : "";
    const rawConnection =
      !rawWorkspace && isRemote && state?.connection ? sanitizeSingleLine(state.connection) : "";
    const rawLocation = rawWorkspace || rawConnection;
    const locationText = rawLocation
      ? isRemote
        ? `${rawLocation} (${this.copy.footerRemote})`
        : rawLocation
      : "";

    const rawApprovalMode = state?.approvalMode ? sanitizeSingleLine(state.approvalMode) : "";
    const rawStatusText = state?.statusText ? sanitizeSingleLine(state.statusText) : "";
    const context = formatContextUsage(state?.usage, this.copy);
    const styleContext = (text: string): string =>
      context.highPressure ? this.theme.warning(text) : this.theme.dim(text);
    const helpHintText = includeInlineHelp
      ? this.hintMode === "idle"
        ? this.copy.footerHintsIdle
        : this.hintMode === "busy" || this.hintMode === "overlay"
          ? this.copy.footerHintsBusy
          : ""
      : "";

    const slots: Array<{ readonly text: string; readonly width: number } | null> = [
      null,
      null,
      null,
      null,
      null,
      null,
    ];
    let usedWidth = 0;
    let activeCount = 0;

    const tryPlace = (slot: FooterSlot, plain: string, styled = plain): boolean => {
      if (!plain) return false;
      const w = visibleWidth(plain);
      const prev = slots[slot];
      const delta = prev ? w - prev.width : w + (activeCount > 0 ? FIELD_GAP_WIDTH : 0);
      if (usedWidth + delta > safeWidth) return false;
      slots[slot] = { text: styled, width: w };
      usedWidth += delta;
      if (!prev) activeCount += 1;
      return true;
    };

    // Priority 1: model ID (without trailing `(provider)`) or agent fallback.
    // Reserve room for remote & approval signals before committing an oversized identity.
    let identityTruncated = false;
    let currentIdentity = identityBase;
    if (identityBase) {
      let reserved = 0;
      for (const signal of [remoteBadge, rawApprovalMode]) {
        if (!signal) continue;
        const cost = FIELD_GAP_WIDTH + visibleWidth(signal);
        if (safeWidth - (reserved + cost) >= MIN_IDENTITY_WIDTH) {
          reserved += cost;
        }
      }
      const identityBudget = safeWidth - reserved;
      if (visibleWidth(identityBase) > identityBudget) {
        currentIdentity = truncateIdentity(identityBase, identityBudget);
        identityTruncated = true;
      }
      tryPlace(SLOT_IDENTITY, currentIdentity);
    }

    // Priority 2: environment, permission, and active composer mode signals (whole fields).
    tryPlace(SLOT_LOCATION, remoteBadge, this.theme.dim(remoteBadge));
    tryPlace(SLOT_APPROVAL, rawApprovalMode, this.theme.dim(rawApprovalMode));
    tryPlace(SLOT_STATUS, rawStatusText, this.theme.accent(rawStatusText));

    // Priority 3: compact context usage (e.g. `ctx 9%`) and (in 1-row mode) right-anchored `F1 help`.
    tryPlace(SLOT_CONTEXT, context.compact, styleContext(context.compact));
    if (includeInlineHelp) {
      tryPlace(SLOT_HELP, helpHintText, this.theme.dim(helpHintText));
    }

    // Priority 4: in-place detail upgrades when room remains.
    tryPlace(SLOT_LOCATION, locationText, this.theme.dim(locationText));
    if (context.full !== context.compact) {
      tryPlace(SLOT_CONTEXT, context.full, styleContext(context.full));
    }

    let showingThinking = false;
    const placeIdentityVariant = (withProvider: boolean, withThinking: boolean): boolean => {
      if (identityTruncated || !currentIdentity) return false;
      const providerPart =
        withProvider && modelParts && modelParts.provider ? ` ${modelParts.provider}` : "";
      const thinkingPart = withThinking ? thinkingSuffix : "";
      const plain = `${currentIdentity}${providerPart}${thinkingPart}`;
      const styled = `${currentIdentity}${providerPart ? this.theme.dim(providerPart) : ""}${thinkingPart ? this.theme.dim(thinkingPart) : ""}`;
      return tryPlace(SLOT_IDENTITY, plain, styled);
    };

    if (thinkingSuffix && placeIdentityVariant(false, true)) {
      showingThinking = true;
    }
    if (modelParts && modelParts.provider) {
      placeIdentityVariant(true, showingThinking);
    }
    if (includeInlineHelp && this.hintMode === "idle" && slots[SLOT_HELP] !== null) {
      const upgradedHint = this.copy.footerHintsIdleWithModel;
      tryPlace(SLOT_HELP, upgradedHint, this.theme.dim(upgradedHint));
    }

    // In 1-row mode, `F1 help` anchors right; in 2-row mode, context usage anchors right on Row 1.
    const rightSlot = includeInlineHelp ? SLOT_HELP : SLOT_CONTEXT;
    const leftText = slots
      .slice(0, rightSlot)
      .filter((field) => field !== null)
      .map((field) => field.text)
      .join(FIELD_GAP);
    const rightField = slots[rightSlot];

    if (!rightField) {
      return leftText;
    }
    if (leftText.length === 0) {
      return `${" ".repeat(Math.max(0, safeWidth - rightField.width))}${rightField.text}`;
    }
    return `${leftText}${" ".repeat(FIELD_GAP_WIDTH + Math.max(0, safeWidth - usedWidth))}${rightField.text}`;
  }

  private renderHintRow(safeWidth: number): string | null {
    const hints = getFooterHintStrings(this.copy);
    const rightPlain =
      this.hintMode === "idle" ? this.copy.footerHintsIdle : this.copy.footerHintsBusy;
    const rightWidth = visibleWidth(rightPlain);
    if (rightWidth === 0 || rightWidth > safeWidth) return null;

    const candidates: string[] = [];
    if (this.hintMode === "idle") {
      candidates.push(hints.model, hints.commands);
    } else if (this.hintMode === "busy") {
      if (this.context.interruptible !== false) {
        candidates.push(hints.interrupt);
      }
      candidates.push(hints.queue);
    }
    if (this.context.hasToolOutput) {
      candidates.push(this.context.toolsExpanded ? hints.collapseTools : hints.expandTools);
    }

    const chosen: string[] = [];
    let usedWidth = rightWidth;
    for (const item of candidates) {
      const itemWidth = visibleWidth(item);
      const cost = FIELD_GAP_WIDTH + itemWidth;
      if (usedWidth + cost <= safeWidth) {
        chosen.push(this.theme.dim(item));
        usedWidth += cost;
      }
    }

    const rightStyled = this.theme.dim(rightPlain);
    if (chosen.length === 0) {
      return `${" ".repeat(Math.max(0, safeWidth - rightWidth))}${rightStyled}`;
    }
    const leftStyled = chosen.join(FIELD_GAP);
    return `${leftStyled}${" ".repeat(FIELD_GAP_WIDTH + Math.max(0, safeWidth - usedWidth))}${rightStyled}`;
  }
}
