import {
  matchesKey,
  truncateToWidth,
  wrapTextWithAnsi,
  type Component,
  type Focusable,
} from "@earendil-works/pi-tui";
import type { ScreenCopy } from "./copy.js";
import { isDiffContent, styleDiffLine } from "./diff.js";
import { isCtrlC, isEscape } from "./keys.js";
import { sanitizeLines, sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import type { ApprovalOption, ApprovalRequest, ApprovalResult } from "./types.js";

const MAX_APPROVAL_PAYLOAD_LINES = 20;

/**
 * Inline approval selector mounted above the editor while an approval is pending.
 *
 * Takes keyboard focus without touching the editor's draft text or cursor position.
 * Supports arrow / j / k navigation, Enter to confirm, single-key shortcuts (`y`/`n`/digits),
 * and `Esc` or `Ctrl+C` to deny.
 */
export class ApprovalPanel implements Component, Focusable {
  focused = false;
  private request: ApprovalRequest | null = null;
  private options: readonly ApprovalOption[] = [];
  private selectedIndex = 0;
  private theme: ScreenTheme;
  private copy: ScreenCopy;
  private readonly onDecide: (result: ApprovalResult) => void;

  constructor(theme: ScreenTheme, copy: ScreenCopy, onDecide: (result: ApprovalResult) => void) {
    this.theme = theme;
    this.copy = copy;
    this.onDecide = onDecide;
  }

  setCopy(copy: ScreenCopy): void {
    this.copy = copy;
    if (this.request && !this.request.options) {
      this.options = this.defaultOptions();
    }
  }

  setRequest(request: ApprovalRequest | null): void {
    this.request = request;
    if (request === null) {
      this.options = [];
      this.selectedIndex = 0;
      return;
    }
    this.options =
      request.options && request.options.length > 0 ? request.options : this.defaultOptions();
    const defaultIdx = request.defaultOptionId
      ? this.options.findIndex((o) => o.id === request.defaultOptionId)
      : 0;
    this.selectedIndex = defaultIdx >= 0 ? defaultIdx : 0;
  }

  getActiveRequest(): ApprovalRequest | null {
    return this.request;
  }

  isActive(): boolean {
    return this.request !== null;
  }

  invalidate(): void {
    // Re-rendered directly from current selection state.
  }

  handleInput(data: string): void {
    if (this.request === null || this.options.length === 0) return;

    if (isEscape(data) || isCtrlC(data)) {
      this.emitDeny();
      return;
    }

    if (matchesKey(data, "up") || matchesKey(data, "left") || data === "k") {
      this.selectedIndex = (this.selectedIndex - 1 + this.options.length) % this.options.length;
      return;
    }

    if (
      matchesKey(data, "down") ||
      matchesKey(data, "right") ||
      matchesKey(data, "tab") ||
      data === "j"
    ) {
      this.selectedIndex = (this.selectedIndex + 1) % this.options.length;
      return;
    }

    if (matchesKey(data, "enter") || matchesKey(data, "space")) {
      const chosen = this.options[this.selectedIndex];
      if (chosen) {
        this.emitOption(chosen);
      }
      return;
    }

    // Single-character shortcuts: option.shortcut, y/Y (allow), n/N (deny), or 1-based index.
    if (data.length === 1) {
      const lower = data.toLowerCase();
      const byShortcut = this.options.find((opt) => opt.shortcut?.toLowerCase() === lower);
      if (byShortcut) {
        this.emitOption(byShortcut);
        return;
      }
      if (lower === "y") {
        const allowOpt = this.options.find((opt) => opt.decision === "allow");
        if (allowOpt) {
          this.emitOption(allowOpt);
          return;
        }
      }
      if (lower === "n") {
        this.emitDeny();
        return;
      }
      const num = Number.parseInt(lower, 10);
      if (Number.isInteger(num) && num >= 1 && num <= this.options.length) {
        const opt = this.options[num - 1];
        if (opt) this.emitOption(opt);
      }
    }
  }

  render(width: number): readonly string[] {
    if (this.request === null) return [];
    const safeWidth = Math.max(1, width);
    const lines: string[] = [];

    lines.push(this.theme.border("─".repeat(safeWidth)));

    const originPart = this.request.origin
      ? ` ${this.theme.dim(`[${sanitizeSingleLine(this.request.origin)}]`)}`
      : "";
    const toolName = this.theme.accentBold(sanitizeSingleLine(this.request.toolName));
    const header = `${this.theme.bold(this.copy.approvalTitle)}  ${toolName}${originPart}`;
    lines.push(truncateToWidth(header, safeWidth, "…"));

    if (this.request.summary) {
      const summary = sanitizeSingleLine(this.request.summary);
      for (const wrapped of wrapTextWithAnsi(summary, Math.max(1, safeWidth - 2))) {
        lines.push(`  ${wrapped}`);
      }
    }

    if (this.request.payload && this.request.payload.length > 0) {
      const rawLines = sanitizeLines(this.request.payload.split("\n"));
      const diffMode = isDiffContent(rawLines, {
        toolName: this.request.toolName,
        explicit: this.request.isDiff,
      });
      const shown = rawLines.slice(0, MAX_APPROVAL_PAYLOAD_LINES);
      const hidden = Math.max(0, rawLines.length - shown.length);
      const bodyWidth = Math.max(1, safeWidth - 2);
      for (const line of shown) {
        const styled = diffMode ? styleDiffLine(line, this.theme) : this.theme.dim(line);
        for (const wrapped of wrapTextWithAnsi(styled, bodyWidth)) {
          lines.push(`  ${wrapped}`);
        }
      }
      if (hidden > 0) {
        lines.push(
          truncateToWidth(
            `  ${this.theme.dim(this.copy.approvalPayloadElided(hidden))}`,
            safeWidth,
            "…",
          ),
        );
      }
    }

    for (let i = 0; i < this.options.length; i += 1) {
      const opt = this.options[i]!;
      const selected = i === this.selectedIndex;
      const prefix = selected ? this.theme.accentBold("› ") : "  ";
      const shortcut = opt.shortcut ? this.theme.dim(`[${sanitizeSingleLine(opt.shortcut)}] `) : "";
      const labelText = sanitizeSingleLine(opt.label);
      const label = selected ? this.theme.bold(labelText) : labelText;
      const desc = opt.description
        ? `  ${this.theme.dim(sanitizeSingleLine(opt.description))}`
        : "";
      lines.push(truncateToWidth(`${prefix}${shortcut}${label}${desc}`, safeWidth, "…"));
    }

    lines.push(truncateToWidth(this.theme.dim(this.copy.approvalHints), safeWidth, "…"));
    return lines;
  }

  private defaultOptions(): ApprovalOption[] {
    return [
      { id: "allow", label: this.copy.approvalAllow, shortcut: "y", decision: "allow" },
      { id: "deny", label: this.copy.approvalDeny, shortcut: "n", decision: "deny" },
    ];
  }

  private emitOption(option: ApprovalOption): void {
    const req = this.request;
    if (req === null) return;
    this.onDecide({
      id: req.id,
      decision: option.decision,
      optionId: option.id,
    });
  }

  private emitDeny(): void {
    const req = this.request;
    if (req === null) return;
    const denyOpt = this.options.find((opt) => opt.decision === "deny");
    this.onDecide({
      id: req.id,
      decision: "deny",
      optionId: denyOpt?.id ?? "deny",
    });
  }
}
