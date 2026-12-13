import { truncateToWidth, visibleWidth, type Component } from "@earendil-works/pi-tui";
import type { ScreenCopy } from "./copy.js";
import { sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import type { FooterState, UsageSummary } from "./types.js";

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

function formatUsage(usage: UsageSummary | undefined, copy: ScreenCopy): string {
  if (!usage) return "";
  const parts: string[] = [];

  if (usage.contextLabel) {
    parts.push(copy.footerContext(sanitizeSingleLine(usage.contextLabel)));
  } else if (usage.contextTokens !== undefined) {
    const used = formatCompactTokens(usage.contextTokens);
    const windowPart =
      usage.contextWindow !== undefined && usage.contextWindow > 0
        ? `/${formatCompactTokens(usage.contextWindow)}`
        : "";
    const pct =
      usage.contextPercent !== undefined
        ? Math.round(usage.contextPercent)
        : usage.contextWindow !== undefined && usage.contextWindow > 0
          ? Math.round((usage.contextTokens / usage.contextWindow) * 100)
          : undefined;
    const pctPart = pct !== undefined ? ` (${pct}%)` : "";
    parts.push(copy.footerContext(`${used}${windowPart}${pctPart}`));
  }

  if (usage.tokensLabel) {
    parts.push(copy.footerTokens(sanitizeSingleLine(usage.tokensLabel)));
  } else if (usage.totalTokens !== undefined) {
    parts.push(copy.footerTokens(formatCompactTokens(usage.totalTokens)));
  }

  if (usage.costLabel) {
    parts.push(sanitizeSingleLine(usage.costLabel));
  } else if (usage.costUsd !== undefined && Number.isFinite(usage.costUsd)) {
    parts.push(`$${usage.costUsd.toFixed(usage.costUsd < 0.01 ? 4 : 2)}`);
  }

  if (usage.elapsed) {
    parts.push(sanitizeSingleLine(usage.elapsed));
  }

  return parts.join("  ");
}

export type FooterHintMode = "idle" | "busy" | "approval" | "exit-confirm";

/**
 * Minimal footer bar below the editor displaying Agent, Model, Workspace, Usage,
 * and contextual keyboard hints. Strictly CJK-width-safe.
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
    const lines: string[] = [];

    if (this.state !== null) {
      const leftSegments: string[] = [];
      const agent = sanitizeSingleLine(this.state.agent);
      if (agent) leftSegments.push(this.theme.accent(agent));

      if (this.state.model) {
        const model = sanitizeSingleLine(this.state.model);
        const thinking = this.state.thinkingLevel
          ? ` (${sanitizeSingleLine(this.state.thinkingLevel)})`
          : "";
        leftSegments.push(`${model}${this.theme.dim(thinking)}`);
      }

      if (this.state.workspace) {
        const ws = shortenWorkspacePath(this.state.workspace);
        const remoteTag = this.state.remote ? ` (${this.copy.footerRemote})` : "";
        leftSegments.push(this.theme.dim(`${ws}${remoteTag}`));
      } else if (this.state.remote && this.state.connection) {
        leftSegments.push(
          this.theme.dim(
            `${sanitizeSingleLine(this.state.connection)} (${this.copy.footerRemote})`,
          ),
        );
      }

      if (this.state.approvalMode) {
        leftSegments.push(this.theme.dim(sanitizeSingleLine(this.state.approvalMode)));
      }

      const rightSegments: string[] = [];
      const usageText = formatUsage(this.state.usage, this.copy);
      if (usageText) rightSegments.push(this.theme.dim(usageText));
      if (this.state.statusText) {
        rightSegments.push(this.theme.dim(sanitizeSingleLine(this.state.statusText)));
      }

      const leftText = leftSegments.join("  ");
      const rightText = rightSegments.join("  ");

      if (rightText.length === 0) {
        lines.push(truncateToWidth(leftText, safeWidth, "…"));
      } else {
        const leftW = visibleWidth(leftText);
        const rightW = visibleWidth(rightText);
        if (leftW + 2 + rightW <= safeWidth) {
          const gap = " ".repeat(safeWidth - leftW - rightW);
          lines.push(`${leftText}${gap}${rightText}`);
        } else if (rightW < safeWidth - 10) {
          const clippedLeft = truncateToWidth(leftText, safeWidth - rightW - 2, "…");
          const gap = " ".repeat(Math.max(2, safeWidth - visibleWidth(clippedLeft) - rightW));
          lines.push(`${clippedLeft}${gap}${rightText}`);
        } else {
          lines.push(truncateToWidth(leftText, safeWidth, "…"));
          lines.push(truncateToWidth(rightText, safeWidth, "…"));
        }
      }
    }

    const hintLine =
      this.hintMode === "exit-confirm"
        ? this.theme.warning(this.copy.footerExitConfirm)
        : this.hintMode === "approval"
          ? this.theme.dim(this.copy.footerHintsApproval)
          : this.hintMode === "busy"
            ? this.theme.dim(this.copy.footerHintsBusy)
            : this.theme.dim(this.copy.footerHintsIdle);
    lines.push(truncateToWidth(hintLine, safeWidth, "…"));

    this.cachedLines = lines;
    return lines;
  }
}
