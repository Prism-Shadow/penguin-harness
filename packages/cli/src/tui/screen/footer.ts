import { sliceByColumn, visibleWidth, type Component } from "@earendil-works/pi-tui";
import type { ScreenCopy } from "./copy.js";
import { sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import type { FooterState, UsageSummary } from "./types.js";

const FIELD_GAP = "  ";
const FIELD_GAP_WIDTH = 2;
const MIN_IDENTITY_WIDTH = 12;
const TRAILING_PROVIDER_RE = /^(.*\S)\s+(\([^()]*\))$/;
const WORD_BOUNDARY_RE = /[\s/_\-:.()（）]/;
const TRAILING_SEP_RE = /[\s/_\-:.(（]+$/;

const [SLOT_IDENTITY, SLOT_LOCATION, SLOT_APPROVAL, SLOT_STATUS, SLOT_CONTEXT, SLOT_HELP] = [
  0, 1, 2, 3, 4, 5,
] as const;

type FooterSlot = 0 | 1 | 2 | 3 | 4 | 5;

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
): { readonly compact: string; readonly full: string } {
  const single = (text: string) => ({ compact: text, full: text });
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

  if (usage.contextTokens !== undefined) {
    const used = formatCompactTokens(usage.contextTokens);
    const windowPart =
      usage.contextWindow !== undefined && usage.contextWindow > 0
        ? `/${formatCompactTokens(usage.contextWindow)}`
        : "";
    const full = copy.footerContext(`${used}${windowPart}${pct !== undefined ? ` (${pct}%)` : ""}`);
    return { compact: pct !== undefined ? copy.footerContext(`${pct}%`) : full, full };
  }
  if (pct !== undefined) return single(copy.footerContext(`${pct}%`));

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

export type FooterHintMode = "idle" | "busy" | "approval" | "exit-confirm";

/**
 * Single calm adaptive footer line below the composer.
 *
 * Fits whole fields in priority order into fixed display slots: model ID (or agent fallback),
 * remote/approval/mode signals, compact context usage, and right-anchored F1 help, then
 * upgrades location, full context, thinking level, provider suffix, and the idle Ctrl+L model
 * shortcut in place when space remains. Strictly CJK-width-safe and NO_COLOR-safe.
 */
export class FooterBar implements Component {
  private state: FooterState | null;
  private hintMode: FooterHintMode = "idle";
  private theme: ScreenTheme;
  private copy: ScreenCopy;
  private cachedWidth = -1;
  private cachedLines: readonly string[] | null = null;

  constructor(state: FooterState | null, theme: ScreenTheme, copy: ScreenCopy) {
    this.state = state;
    this.theme = theme;
    this.copy = copy;
  }

  update(state: FooterState | null, hintMode: FooterHintMode, copy: ScreenCopy): void {
    if (this.state === state && this.hintMode === hintMode && this.copy === copy) return;
    this.state = state;
    this.hintMode = hintMode;
    this.copy = copy;
    this.cachedLines = null;
  }

  invalidate(): void {
    this.cachedLines = null;
  }

  render(width: number): readonly string[] {
    if (this.cachedLines !== null && this.cachedWidth === width) {
      return this.cachedLines;
    }
    this.cachedWidth = width;
    const safeWidth = Math.max(1, width);

    if (this.hintMode === "exit-confirm") {
      this.cachedLines = [
        this.theme.warning(truncatePlain(this.copy.footerExitConfirm, safeWidth)),
      ];
      return this.cachedLines;
    }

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
    const helpHintText =
      this.hintMode === "idle"
        ? this.copy.footerHintsIdle
        : this.hintMode === "busy"
          ? this.copy.footerHintsBusy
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

    // Priority 3: compact context usage (e.g. `ctx 9%`) and right-anchored `F1 help`.
    tryPlace(SLOT_CONTEXT, context.compact, this.theme.dim(context.compact));
    tryPlace(SLOT_HELP, helpHintText, this.theme.dim(helpHintText));

    // Priority 4: in-place detail upgrades when room remains.
    tryPlace(SLOT_LOCATION, locationText, this.theme.dim(locationText));
    if (context.full !== context.compact) {
      tryPlace(SLOT_CONTEXT, context.full, this.theme.dim(context.full));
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
    if (this.hintMode === "idle" && slots[SLOT_HELP] !== null) {
      const upgradedHint = this.copy.footerHintsIdleWithModel;
      tryPlace(SLOT_HELP, upgradedHint, this.theme.dim(upgradedHint));
    }

    const leftText = slots
      .slice(0, SLOT_HELP)
      .filter((field) => field !== null)
      .map((field) => field.text)
      .join(FIELD_GAP);
    const rightField = slots[SLOT_HELP];

    let line: string;
    if (!rightField) {
      line = leftText;
    } else if (leftText.length === 0) {
      line = `${" ".repeat(Math.max(0, safeWidth - rightField.width))}${rightField.text}`;
    } else {
      line = `${leftText}${" ".repeat(FIELD_GAP_WIDTH + Math.max(0, safeWidth - usedWidth))}${rightField.text}`;
    }

    this.cachedLines = [line];
    return this.cachedLines;
  }
}
