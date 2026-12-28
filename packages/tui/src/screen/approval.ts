import {
  decodePrintableKey,
  matchesKey,
  stripTerminalSequences,
  truncateToWidth,
  wrapTextWithAnsi,
  type Component,
  type Focusable,
  type TuiMouseEvent,
  type TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import { getApprovalCopy, type ApprovalCopy } from "./approval-copy.js";
import type { ScreenCopy } from "./copy.js";
import { isDiffContent, styleDiffLine } from "./diff.js";
import { isCtrlC, isEscape } from "./keys.js";
import { sanitizeLines, sanitizeMultiline, sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import type { ApprovalOption, ApprovalRequest, ApprovalResult } from "./types.js";

/** Terminal dimensions read dynamically for viewport height budgeting and paging. */
export interface TerminalViewportSize {
  readonly columns: number;
  readonly rows: number;
}

const DEFAULT_VIEWPORT_SIZE: TerminalViewportSize = { columns: 80, rows: 24 };
const MAX_APPROVAL_PANEL_ROWS = 22;

/** Covers a key pressed just before the panel appeared and the first repeat of a held one; reading the call takes longer. */
export const DEFAULT_APPROVAL_GUARD_MS = 500;
/** Upper limit for repeats of one key, so that a stuck key can't block the answer for ever. */
const APPROVAL_GUARD_MAX_MS = 5000;

// Additional invisible/bidi formatting marks stripped from untrusted single-line metadata/prose.
const EXTRA_INVISIBLES = /[\u061c\u200b\u200e\u200f\u2060\ufeff]/g;

function sanitizeMetadata(text: string): string {
  return sanitizeSingleLine(text.replace(EXTRA_INVISIBLES, ""));
}

/** Whether input that the panel has no use for is text: typed, from an input method, or pasted. */
function isMessageText(data: string): boolean {
  return data.startsWith("\x1b[200~") || /^[^\p{Cc}]/u.test(decodePrintableKey(data) ?? data);
}

function resolveApprovalMaxHeight(terminalRows: number): number {
  const rows = Math.max(1, Math.floor(terminalRows));
  if (rows <= 8) return rows;
  return Math.min(MAX_APPROVAL_PANEL_ROWS, Math.max(8, rows - 2));
}

function isDuplicateSummary(summary: string, payload: string): boolean {
  const normalizedSummary = sanitizeSingleLine(summary);
  const normalizedPayload = sanitizeSingleLine(payload);
  if (!normalizedSummary || !normalizedPayload) return false;
  return normalizedSummary === normalizedPayload || normalizedSummary === `$ ${normalizedPayload}`;
}

interface CachedBodyLines {
  readonly request: ApprovalRequest;
  readonly width: number;
  readonly preambleBudget: number;
  readonly lines: readonly string[];
}

interface ApprovalLayout {
  readonly metaLines: readonly string[];
  readonly bodyLines: readonly string[];
  readonly needsPaging: boolean;
  readonly viewportLines: number;
  readonly maxScrollOffset: number;
}

/**
 * Focused inline approval prompt mounted in place of the activity/queue/composer/footer chrome.
 *
 * Takes keyboard focus without disturbing the editor's draft text or cursor position.
 * Budgets height dynamically against the terminal viewport (keeping 60x18 CJK usable), supports
 * paging (`PageDown`/`PageUp`/`Home`/`End`/`Ctrl+F`/`Ctrl+B`/`Shift+Up`/`Shift+Down`/`[`/`]`)
 * so very long commands and payloads can be inspected all the way to the tail, distinguishes the
 * active option via both pointer and accent color (with plain pointer fallback under `NO_COLOR`),
 * renders a single row of decision hints, and handles `Esc` / `Ctrl+C` as explicit deny.
 *
 * Keys typed for the draft can still be under way when the panel appears. For a short time every
 * key that chooses or confirms is dropped, and each dropped key starts that time again. Text that
 * means nothing here starts it too: somebody is writing a message.
 * `Esc` / `Ctrl+C` deny at once: a denial that wasn't meant runs nothing. Paging works at once too.
 */
export class ApprovalPanel implements Component, Focusable {
  focused = false;
  readonly capturesViewportInput = true;
  private request: ApprovalRequest | null = null;
  private options: readonly ApprovalOption[] = [];
  private selectedIndex = 0;
  private scrollOffset = 0;
  private lastRenderWidth: number | null = null;
  private cachedBody: CachedBodyLines | null = null;
  private theme: ScreenTheme;
  private approvalCopy: ApprovalCopy;
  private readonly onDecide: (result: ApprovalResult) => void;
  private readonly getTerminalSize: () => TerminalViewportSize;
  private readonly guardMs: number;
  private guardUntil = 0;
  private guardLimit = 0;
  private guardKey: string | null = null;
  private answered = false;

  constructor(
    theme: ScreenTheme,
    copy: ScreenCopy,
    onDecide: (result: ApprovalResult) => void,
    getTerminalSize: () => TerminalViewportSize = () => DEFAULT_VIEWPORT_SIZE,
    guardMs: number = DEFAULT_APPROVAL_GUARD_MS,
  ) {
    this.theme = theme;
    this.approvalCopy = getApprovalCopy(copy.locale);
    this.onDecide = onDecide;
    this.getTerminalSize = getTerminalSize;
    this.guardMs = guardMs;
  }

  setCopy(copy: ScreenCopy): void {
    this.approvalCopy = getApprovalCopy(copy.locale);
    this.cachedBody = null;
    if (this.request && !this.request.options) {
      this.options = this.defaultOptions();
    }
  }

  setRequest(request: ApprovalRequest | null): void {
    this.request = request;
    this.answered = false;
    this.scrollOffset = 0;
    this.cachedBody = null;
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
    this.startGuard();
  }

  /** Starts the time in which answers are dropped; `key` is the one that caused it, if any. */
  startGuard(key: string | null = null): void {
    const now = performance.now();
    this.guardUntil = now + this.guardMs;
    this.guardLimit = now + APPROVAL_GUARD_MAX_MS;
    this.guardKey = key;
  }

  /** Whether a key arrives too early to be an answer; such a key starts the wait again. */
  private dropsEarlyKey(data: string): boolean {
    const now = performance.now();
    if (now >= this.guardUntil) return false;
    if (data === this.guardKey) this.guardUntil = Math.min(now + this.guardMs, this.guardLimit);
    else this.startGuard(data);
    return true;
  }

  /** Keeps the answered call on screen until the next one replaces it; keys do nothing meanwhile. */
  markAnswered(): void {
    this.answered = true;
  }

  getActiveRequest(): ApprovalRequest | null {
    return this.request;
  }

  isActive(): boolean {
    return this.request !== null;
  }

  invalidate(): void {
    this.cachedBody = null;
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (this.request === null) return undefined;
    if (event.type === "wheel") {
      if (event.wheelDelta !== undefined && event.wheelDelta !== 0) {
        const layout = this.resolveLayout(this.activeWidth());
        if (layout.maxScrollOffset > 0) {
          const prevOffset = this.scrollOffset;
          this.scrollByLines(event.wheelDelta);
          return { handled: true, render: this.scrollOffset !== prevOffset };
        }
      }
      return { handled: true, render: false };
    }
    return undefined;
  }

  handleInput(data: string): void {
    if (this.request === null || this.options.length === 0 || this.answered) return;

    if (isEscape(data) || isCtrlC(data)) {
      this.emitDeny();
      return;
    }

    if (matchesKey(data, "pageDown") || matchesKey(data, "ctrl+f")) {
      this.pageBy(1);
      return;
    }

    if (matchesKey(data, "pageUp") || matchesKey(data, "ctrl+b")) {
      this.pageBy(-1);
      return;
    }

    if (matchesKey(data, "home")) {
      this.scrollOffset = 0;
      return;
    }

    if (matchesKey(data, "end")) {
      const layout = this.resolveLayout(this.activeWidth());
      this.scrollOffset = layout.maxScrollOffset;
      return;
    }

    if (matchesKey(data, "shift+down") || matchesKey(data, "ctrl+down")) {
      this.scrollByLines(1);
      return;
    }

    if (matchesKey(data, "shift+up") || matchesKey(data, "ctrl+up")) {
      this.scrollByLines(-1);
      return;
    }

    if (this.dropsEarlyKey(data)) return;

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

    // Single-character shortcuts: option.shortcut, y/Y (allow), n/N (deny), 1-based index,
    // and `[` / `]` page fallback when unclaimed by an option shortcut.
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
        if (opt) {
          this.emitOption(opt);
          return;
        }
      }
      if (data === "]") {
        this.pageBy(1);
        return;
      }
      if (data === "[") {
        this.pageBy(-1);
        return;
      }
    }

    if (isMessageText(data)) this.startGuard(data);
  }

  render(width: number): readonly string[] {
    if (this.request === null) return [];
    const safeWidth = Math.max(1, width);
    this.lastRenderWidth = safeWidth;

    const layout = this.resolveLayout(safeWidth);
    const lines: string[] = [];

    lines.push(this.theme.border("─".repeat(safeWidth)));

    const titleText = this.approvalCopy.promptTitle(this.request.toolName);
    const cleanOrigin = this.request.origin ? sanitizeMetadata(this.request.origin) : "";
    const inlineOrigin =
      cleanOrigin.length > 0 && layout.metaLines.length === 0
        ? `  ${this.theme.dim(`[${cleanOrigin}]`)}`
        : "";
    lines.push(truncateToWidth(`${this.theme.bold(titleText)}${inlineOrigin}`, safeWidth, "…"));

    for (const metaRow of layout.metaLines) {
      lines.push(metaRow);
    }

    if (layout.bodyLines.length > 0) {
      this.scrollOffset = Math.max(0, Math.min(this.scrollOffset, layout.maxScrollOffset));
      const visibleBody = layout.needsPaging
        ? layout.bodyLines.slice(this.scrollOffset, this.scrollOffset + layout.viewportLines)
        : layout.bodyLines;
      for (const row of visibleBody) {
        lines.push(row);
      }
      if (layout.needsPaging) {
        const indent = safeWidth >= 4 ? "  " : "";
        const status = this.approvalCopy.pageStatus(
          this.scrollOffset + 1,
          this.scrollOffset + visibleBody.length,
          layout.bodyLines.length,
        );
        lines.push(truncateToWidth(`${indent}${this.theme.dim(status)}`, safeWidth, "…"));
      }
    }

    for (let i = 0; i < this.options.length; i += 1) {
      const opt = this.options[i]!;
      const selected = i === this.selectedIndex;
      const prefix = selected ? this.theme.accentBold("› ") : "  ";
      const shortcutText = opt.shortcut ? `[${sanitizeSingleLine(opt.shortcut)}] ` : "";
      const shortcut = shortcutText
        ? selected
          ? this.theme.accent(shortcutText)
          : this.theme.dim(shortcutText)
        : "";
      const labelText = sanitizeSingleLine(opt.label);
      const label = selected ? this.theme.accentBold(labelText) : labelText;
      const desc = opt.description
        ? `  ${this.theme.dim(sanitizeSingleLine(opt.description))}`
        : "";
      lines.push(truncateToWidth(`${prefix}${shortcut}${label}${desc}`, safeWidth, "…"));
    }

    lines.push(truncateToWidth(this.theme.dim(this.approvalCopy.decisionHints), safeWidth, "…"));
    return lines;
  }

  private activeWidth(): number {
    return Math.max(1, this.lastRenderWidth ?? this.getTerminalSize().columns);
  }

  private pageBy(direction: 1 | -1): void {
    const layout = this.resolveLayout(this.activeWidth());
    if (layout.maxScrollOffset === 0) return;
    const step = Math.max(1, layout.viewportLines);
    const current = Math.max(0, Math.min(this.scrollOffset, layout.maxScrollOffset));
    this.scrollOffset = Math.max(0, Math.min(layout.maxScrollOffset, current + direction * step));
  }

  private scrollByLines(delta: number): void {
    const layout = this.resolveLayout(this.activeWidth());
    if (layout.maxScrollOffset === 0) return;
    const current = Math.max(0, Math.min(this.scrollOffset, layout.maxScrollOffset));
    this.scrollOffset = Math.max(0, Math.min(layout.maxScrollOffset, current + delta));
  }

  private buildMetaLines(width: number): readonly string[] {
    const req = this.request;
    if (req === null) return [];
    const safeWidth = Math.max(1, width);
    const indent = safeWidth >= 4 ? "  " : "";
    const lineWidth = Math.max(1, safeWidth - indent.length);
    const meta: string[] = [];

    const cleanOrigin = req.origin ? sanitizeMetadata(req.origin) : "";
    if (cleanOrigin.length > 0) {
      const labeled = stripTerminalSequences(
        truncateToWidth(this.approvalCopy.requestingSubagent(cleanOrigin), lineWidth, "…"),
      );
      meta.push(`${indent}${this.theme.accent(labeled)}`);
    }

    if (req.reason?.kind === "policy") {
      const cleanRule = sanitizeMetadata(req.reason.rule);
      const labeled = stripTerminalSequences(
        truncateToWidth(this.approvalCopy.policyReason(cleanRule), lineWidth, "…"),
      );
      meta.push(`${indent}${this.theme.warning(labeled)}`);
    }

    return meta;
  }

  private resolveLayout(width: number): ApprovalLayout {
    const maxPanelLines = resolveApprovalMaxHeight(this.getTerminalSize().rows);
    const baseChrome = 3 + this.options.length; // top rule + heading + options + 1 hints row
    const allMetaLines = this.buildMetaLines(width);
    const maxUnpagedMeta = Math.max(0, maxPanelLines - baseChrome - 1);
    const maxPagedMeta = Math.max(0, maxPanelLines - baseChrome - 2);
    let metaLines = allMetaLines.slice(0, maxUnpagedMeta);
    let fixedChrome = baseChrome + metaLines.length;
    let unpagedCapacity = Math.max(1, maxPanelLines - fixedChrome);
    const initialBudget = Math.min(2, unpagedCapacity - 1);
    let bodyLines = this.getBodyLines(width, initialBudget);
    let needsPaging = bodyLines.length > unpagedCapacity;
    if (needsPaging) {
      if (metaLines.length > maxPagedMeta) {
        metaLines = allMetaLines.slice(0, maxPagedMeta);
        fixedChrome = baseChrome + metaLines.length;
        unpagedCapacity = Math.max(1, maxPanelLines - fixedChrome);
        needsPaging = bodyLines.length > unpagedCapacity;
      }
      if (needsPaging) {
        const pagedCapacity = Math.max(1, maxPanelLines - fixedChrome - 1);
        const pagedBudget = Math.min(2, pagedCapacity - 1);
        if (pagedBudget !== initialBudget) {
          bodyLines = this.getBodyLines(width, pagedBudget);
          needsPaging = bodyLines.length > unpagedCapacity;
        }
      }
    }
    const viewportLines = needsPaging
      ? Math.max(1, maxPanelLines - fixedChrome - 1)
      : unpagedCapacity;
    const maxScrollOffset = needsPaging ? Math.max(0, bodyLines.length - viewportLines) : 0;
    return {
      metaLines,
      bodyLines,
      needsPaging,
      viewportLines,
      maxScrollOffset,
    };
  }

  private getBodyLines(width: number, preambleBudget: number): readonly string[] {
    const req = this.request;
    if (req === null) return [];
    if (
      this.cachedBody &&
      this.cachedBody.request === req &&
      this.cachedBody.width === width &&
      this.cachedBody.preambleBudget === preambleBudget
    ) {
      return this.cachedBody.lines;
    }

    const safeWidth = Math.max(1, width);
    const indent = safeWidth >= 4 ? "  " : "";
    const subIndent = safeWidth >= 12 ? "    " : indent;
    const bodyWidth = Math.max(1, safeWidth - indent.length);
    const out: string[] = [];

    const appendWrapped = (
      rawLines: readonly string[],
      style: (line: string) => string,
      lineIndent = indent,
    ): void => {
      const lineWidth = Math.max(1, safeWidth - lineIndent.length);
      for (const line of rawLines) {
        if (line.length === 0) {
          out.push("");
          continue;
        }
        const styled = style(line);
        const wrapped = wrapTextWithAnsi(styled, lineWidth);
        if (wrapped.length === 0) {
          out.push("");
        } else {
          for (const part of wrapped) {
            out.push(`${lineIndent}${part}`);
          }
        }
      }
    };

    const cleanExplanation = req.explanation ? sanitizeMetadata(req.explanation) : "";
    const hasExplanation = cleanExplanation.length > 0;
    const hasPayload = req.payload !== undefined && req.payload.length > 0;
    const cleanSummary = req.summary ? sanitizeMultiline(req.summary).trim() : "";
    const hasDistinctSummary =
      cleanSummary.length > 0 && (!hasPayload || !isDuplicateSummary(cleanSummary, req.payload!));
    const commandFirst =
      hasPayload && (sanitizeSingleLine(req.toolName) === "exec_command" || hasExplanation);

    const minExplanationBudget = hasPayload ? 2 : cleanSummary.length > 0 ? 1 : 0;
    const showExplanation = hasExplanation && preambleBudget >= minExplanationBudget;
    const showCommandHeader =
      commandFirst && (showExplanation || hasDistinctSummary) && preambleBudget >= 1;

    if (showExplanation) {
      const labeled = stripTerminalSequences(
        truncateToWidth(this.approvalCopy.modelExplanation(cleanExplanation), bodyWidth, "…"),
      );
      out.push(`${indent}${this.theme.dim(labeled)}`);
    }

    const appendSummary = (): void => {
      if (hasDistinctSummary) {
        appendWrapped(sanitizeLines(cleanSummary.split("\n")), (line) => this.theme.dim(line));
      }
    };

    if (hasPayload) {
      const rawPayload = sanitizeLines(req.payload!.split("\n"));
      const diffMode = isDiffContent(rawPayload, {
        toolName: req.toolName,
        explicit: req.isDiff,
      });
      const stylePayload = (line: string): string =>
        diffMode ? styleDiffLine(line, this.theme) : line;

      if (!commandFirst) appendSummary();
      if (showCommandHeader) {
        const cmdHeader = stripTerminalSequences(
          truncateToWidth(this.approvalCopy.commandLabel, bodyWidth, "…"),
        );
        out.push(`${indent}${this.theme.bold(cmdHeader)}`);
      }
      appendWrapped(rawPayload, stylePayload, showCommandHeader ? subIndent : indent);
      if (commandFirst) appendSummary();
    } else if (cleanSummary.length > 0) {
      appendWrapped(sanitizeLines(cleanSummary.split("\n")), (line) => line);
    }

    this.cachedBody = { request: req, width, preambleBudget, lines: out };
    return out;
  }

  private defaultOptions(): ApprovalOption[] {
    return [
      { id: "allow", label: this.approvalCopy.allowLabel, shortcut: "y", decision: "allow" },
      { id: "deny", label: this.approvalCopy.denyLabel, shortcut: "n", decision: "deny" },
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
