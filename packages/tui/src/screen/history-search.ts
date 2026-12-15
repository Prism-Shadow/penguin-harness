import {
  CURSOR_MARKER,
  decodePrintableKey,
  matchesKey,
  renderFakeCursor,
  sliceByColumn,
  visibleWidth,
} from "@earendil-works/pi-tui";
import { applyFullWidthBackground, renderShadedPaddingRow } from "./composer-surface.js";
import { isAltEnter, isCtrlC, isCtrlD, isEscape, isShiftEnter } from "./keys.js";
import { sanitizeMultiline, sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import type { ScreenLocale } from "./types.js";

const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";
const DEFAULT_MAX_VISIBLE = 5;

const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// Secret-detection patterns aligned with session-actions-export.ts plus /login args.
const LOGIN_WITH_ARGS_LINE_RE = /(?:^|\n)[ \t]*\/login[\s:=]/i;
const PEM_PRIVATE_KEY_RE = /-----BEGIN [A-Z0-9 ]{0,64}PRIVATE KEY-----/i;
const KNOWN_TOKEN_RE =
  /\b(?:penguin_[A-Za-z0-9_-]{16,}|sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}|(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|AIza[0-9A-Za-z_-]{20,}|(?:AKIA|ASIA)[0-9A-Z]{16}|xox[baprs]-[0-9A-Za-z-]{10,}|(?:hf|npm)_[A-Za-z0-9]{16,}|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/;
const AUTH_HEADER_RE =
  /\b(?:authorization|proxy-authorization|x-api-key|api-key|x-auth-token)[ \t]*:[ \t]*(?:(?:bearer|basic|token)[ \t]+)?([^\s'"`,;\r\n]{6,})/gi;
const COOKIE_HEADER_RE = /\b(?:set-cookie|cookie)[ \t]*:[ \t]*([^\r\n]{6,})/gi;
const BEARER_TOKEN_RE = /\bBearer[ \t]+([A-Za-z0-9._~+/=-]{12,})/gi;
const URL_CREDENTIAL_RE = /https?:\/\/[^/\s:@]+:([^@\s/]+)@/gi;
// Anchored directly on secret key tokens (no leading wildcard prefix) to guarantee linear-time scans.
const SECRET_ASSIGNMENT_RE =
  /(?:API_?KEY|AUTH_?TOKEN|ACCESS_?TOKEN|REFRESH_?TOKEN|API_?TOKEN|BEARER_?TOKEN|SECRET_?TOKEN|SESSION_?TOKEN|GITHUB_?TOKEN|BOT_?TOKEN|PRIVATE_?KEY|CLIENT_?SECRET|SECRET_?KEY|PASSWORD|PASSWD|SESSION_?COOKIE|PENGUIN_?TOKEN)["']?[ \t]*(?:=|:)[ \t]*(?:(["'])([^"'\r\n]{6,})\1|([^\s"'`,;}\]\r\n]{6,}))/gi;

function isPlaceholderValue(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.length === 0 ||
    trimmed === "[REDACTED]" ||
    trimmed.startsWith("${") ||
    (trimmed.startsWith("<") && trimmed.endsWith(">")) ||
    /^[*xX]+$/.test(trimmed)
  );
}

function hasNonPlaceholderMatch(
  text: string,
  regex: RegExp,
  valueGroups: readonly number[],
): boolean {
  for (const match of text.matchAll(regex)) {
    for (const group of valueGroups) {
      const value = match[group];
      if (value !== undefined && !isPlaceholderValue(value)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Return true when a prompt appears to contain credentials, API keys, tokens,
 * private keys, or `/login` command arguments and must be excluded from prompt history.
 */
export function isSensitiveHistoryEntry(text: string): boolean {
  const multiline = sanitizeMultiline(text).trim();
  if (multiline.length === 0) return false;
  if (LOGIN_WITH_ARGS_LINE_RE.test(multiline)) return true;
  if (PEM_PRIVATE_KEY_RE.test(multiline)) return true;
  if (KNOWN_TOKEN_RE.test(multiline)) return true;
  if (hasNonPlaceholderMatch(multiline, AUTH_HEADER_RE, [1])) return true;
  if (hasNonPlaceholderMatch(multiline, COOKIE_HEADER_RE, [1])) return true;
  if (hasNonPlaceholderMatch(multiline, BEARER_TOKEN_RE, [1])) return true;
  if (hasNonPlaceholderMatch(multiline, URL_CREDENTIAL_RE, [1])) return true;
  if (hasNonPlaceholderMatch(multiline, SECRET_ASSIGNMENT_RE, [2, 3])) return true;
  return false;
}

export interface HistoryMatch {
  readonly entry: string;
  readonly preview: string;
  readonly matchStart: number;
  readonly matchLength: number;
}

export type HistorySearchAction =
  | { readonly kind: "handled" }
  | { readonly kind: "accept"; readonly entry: string }
  | { readonly kind: "cancel" };

export interface HistorySearchRenderOptions {
  readonly theme: ScreenTheme;
  readonly locale: ScreenLocale;
  readonly focused: boolean;
  readonly maxVisible?: number;
  readonly paddingX?: number;
  readonly surfaceBg: string | null;
}

interface HistorySearchCopy {
  readonly label: string;
  readonly emptyHistory: string;
  readonly noMatch: string;
  readonly hints: string;
}

function getHistorySearchCopy(locale: ScreenLocale): HistorySearchCopy {
  if (locale === "zh") {
    return {
      label: "搜索历史：",
      emptyHistory: "暂无输入历史。",
      noMatch: "没有匹配的历史记录。",
      hints: "Enter 编辑  Ctrl+R 下一条  Esc 取消",
    };
  }
  return {
    label: "History:",
    emptyHistory: "No prompt history yet.",
    noMatch: "No matching history.",
    hints: "Enter edit  Ctrl+R next  Esc cancel",
  };
}

/** Sanitize typed search text while preserving spaces so multi-word queries work naturally. */
function sanitizeSearchFragment(raw: string): string {
  if (raw.length === 0) return "";
  return sanitizeMultiline(raw).replace(/\n+/g, " ");
}

function prevGraphemeBoundary(text: string, cursor: number): number {
  if (cursor <= 0) return 0;
  let prev = 0;
  for (const seg of graphemeSegmenter.segment(text.slice(0, cursor))) {
    prev = seg.index;
  }
  return prev;
}

function nextGraphemeBoundary(text: string, cursor: number): number {
  if (cursor >= text.length) return text.length;
  for (const seg of graphemeSegmenter.segment(text.slice(cursor))) {
    return cursor + seg.segment.length;
  }
  return text.length;
}

function wordStartBefore(text: string, cursor: number): number {
  const segments = [...graphemeSegmenter.segment(text.slice(0, cursor))];
  let idx = segments.length;
  while (idx > 0 && /^\s+$/.test(segments[idx - 1]!.segment)) {
    idx -= 1;
  }
  while (idx > 0 && !/^\s+$/.test(segments[idx - 1]!.segment)) {
    idx -= 1;
  }
  return idx < segments.length ? segments[idx]!.index : 0;
}

function isPlainPrintableInput(data: string): boolean {
  if (data.length === 0) return false;
  for (let i = 0; i < data.length; i += 1) {
    const code = data.charCodeAt(i);
    if (code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f)) {
      return false;
    }
  }
  return true;
}

function truncatePlain(text: string, maxWidth: number, ellipsis = "…"): string {
  if (maxWidth <= 0) return "";
  if (visibleWidth(text) <= maxWidth) return text;
  const ellipsisWidth = visibleWidth(ellipsis);
  if (ellipsisWidth === 0) return sliceByColumn(text, 0, maxWidth, true);
  if (maxWidth <= ellipsisWidth) return sliceByColumn(ellipsis, 0, maxWidth, true);
  return `${sliceByColumn(text, 0, maxWidth - ellipsisWidth, true)}${ellipsis}`;
}

function renderQueryWithCursor(
  query: string,
  cursor: number,
  maxWidth: number,
  focused: boolean,
): string {
  if (maxWidth <= 0) return "";
  const safeCursor = Math.max(0, Math.min(cursor, query.length));
  const before = query.slice(0, safeCursor);
  const after = query.slice(safeCursor);
  const afterSegments = [...graphemeSegmenter.segment(after)];
  const cursorGrapheme = afterSegments[0]?.segment ?? " ";
  const cursorWidth = Math.max(1, visibleWidth(cursorGrapheme));
  const restAfter = afterSegments[0] ? after.slice(cursorGrapheme.length) : "";

  if (!focused) {
    return truncatePlain(query, maxWidth);
  }

  // Keep the cursor visible inside narrow widths by scrolling the query window horizontally.
  const beforeBudget = Math.max(0, maxWidth - cursorWidth);
  let visibleBefore = before;
  if (visibleWidth(visibleBefore) > beforeBudget) {
    const segments = [...graphemeSegmenter.segment(visibleBefore)];
    let kept = "";
    let used = 0;
    for (let i = segments.length - 1; i >= 0; i -= 1) {
      const seg = segments[i]!.segment;
      const w = visibleWidth(seg);
      if (used + w > beforeBudget) break;
      kept = seg + kept;
      used += w;
    }
    visibleBefore = kept;
  }

  const remainingAfter = Math.max(0, maxWidth - visibleWidth(visibleBefore) - cursorWidth);
  const visibleAfter = remainingAfter > 0 ? sliceByColumn(restAfter, 0, remainingAfter, true) : "";

  return `${visibleBefore}${CURSOR_MARKER}${renderFakeCursor(cursorGrapheme)}${visibleAfter}`;
}

function styleMatchedPreview(
  preview: string,
  matchStart: number,
  matchLength: number,
  maxWidth: number,
  isSelected: boolean,
  theme: ScreenTheme,
): string {
  if (maxWidth <= 0) return "";
  const plain =
    visibleWidth(preview) <= maxWidth
      ? preview
      : maxWidth === 1
        ? "…"
        : `${sliceByColumn(preview, 0, maxWidth - 1, true)}…`;

  const baseStyle = isSelected ? (s: string) => theme.bold(s) : (s: string) => s;
  if (!theme.colorEnabled || matchStart < 0 || matchLength <= 0 || matchStart >= plain.length) {
    return baseStyle(plain);
  }

  // Avoid highlighting a trailing ellipsis character when truncated inside the match.
  const truncated = plain !== preview;
  const maxHighlightEnd = truncated ? plain.length - 1 : plain.length;
  const end = Math.min(matchStart + matchLength, maxHighlightEnd);
  if (end <= matchStart) return baseStyle(plain);

  const head = plain.slice(0, matchStart);
  const hit = plain.slice(matchStart, end);
  const tail = plain.slice(end);
  return `${head ? baseStyle(head) : ""}${theme.accentBold(hit)}${tail ? baseStyle(tail) : ""}`;
}

/**
 * Codex-inspired reverse incremental history search (`Ctrl+R`) for `PenguinEditor`.
 *
 * Operates strictly on its own query and match state without mutating the editor's draft
 * buffer or cursor, so cancelling with `Esc` or `Ctrl+C` restores both draft and cursor
 * losslessly and pressing `Enter` places the chosen match into the editor without submitting.
 */
export class HistorySearchController {
  private active = false;
  private entries: readonly string[] = [];
  private query = "";
  private queryCursor = 0;
  private matches: HistoryMatch[] = [];
  private selectedIndex = 0;
  private pasteSanitizing = false;
  private pendingPasteChunk = "";

  isActive(): boolean {
    return this.active;
  }

  isBracketedPasting(): boolean {
    return this.pasteSanitizing;
  }

  getQuery(): string {
    return this.query;
  }

  getMatches(): readonly HistoryMatch[] {
    return this.matches;
  }

  getSelectedIndex(): number {
    return this.selectedIndex;
  }

  getSelectedEntry(): string | null {
    return this.matches[this.selectedIndex]?.entry ?? null;
  }

  /** Enter history search from oldest-to-newest `promptHistory`, excluding sensitive entries unless pre-filtered. */
  open(promptHistory: readonly string[], filterSensitive = true): void {
    const seen = new Set<string>();
    const newestFirst: string[] = [];
    for (let i = promptHistory.length - 1; i >= 0; i -= 1) {
      const entry = promptHistory[i]!.trim();
      if (entry.length === 0 || seen.has(entry)) continue;
      if (filterSensitive && isSensitiveHistoryEntry(entry)) continue;
      seen.add(entry);
      newestFirst.push(entry);
    }
    this.active = true;
    this.entries = newestFirst;
    this.query = "";
    this.queryCursor = 0;
    this.selectedIndex = 0;
    this.pasteSanitizing = false;
    this.pendingPasteChunk = "";
    this.recomputeMatches();
  }

  close(): void {
    this.active = false;
    this.entries = [];
    this.query = "";
    this.queryCursor = 0;
    this.matches = [];
    this.selectedIndex = 0;
    this.pasteSanitizing = false;
    this.pendingPasteChunk = "";
  }

  /** Fold a rapid-paste CR/LF or Tab into a single query space without accepting or duplicating whitespace. */
  insertFoldedSpace(): void {
    if (!this.active || this.queryCursor === 0) return;
    if (/\s/.test(this.query[this.queryCursor - 1] ?? "")) return;
    this.insertQueryText(" ");
  }

  handleInput(data: string): HistorySearchAction {
    if (!this.active || data.length === 0) return { kind: "handled" };

    // Handle bracketed pastes into the search query (sanitized to single line, never submits).
    if (this.pasteSanitizing || data.includes(PASTE_START)) {
      return this.handleBracketedPaste(data);
    }

    if (isEscape(data) || isCtrlC(data)) {
      this.close();
      return { kind: "cancel" };
    }

    // Enter / Alt+Enter / Shift+Enter / Tab place the selected match in the editor without submitting.
    if (
      data === "\r" ||
      data === "\n" ||
      isAltEnter(data) ||
      isShiftEnter(data) ||
      matchesKey(data, "enter") ||
      matchesKey(data, "tab")
    ) {
      const selected = this.getSelectedEntry();
      if (selected !== null) {
        this.close();
        return { kind: "accept", entry: selected };
      }
      return { kind: "handled" };
    }

    if (matchesKey(data, "ctrl+r") || matchesKey(data, "down") || matchesKey(data, "ctrl+n")) {
      this.stepSelection(1);
      return { kind: "handled" };
    }

    if (matchesKey(data, "ctrl+s") || matchesKey(data, "up") || matchesKey(data, "ctrl+p")) {
      this.stepSelection(-1);
      return { kind: "handled" };
    }

    if (matchesKey(data, "pageDown")) {
      this.clampSelection(this.selectedIndex + DEFAULT_MAX_VISIBLE);
      return { kind: "handled" };
    }

    if (matchesKey(data, "pageUp")) {
      this.clampSelection(this.selectedIndex - DEFAULT_MAX_VISIBLE);
      return { kind: "handled" };
    }

    if (matchesKey(data, "ctrl+u")) {
      if (this.query.length > 0) {
        this.query = "";
        this.queryCursor = 0;
        this.recomputeMatches();
      }
      return { kind: "handled" };
    }

    if (matchesKey(data, "ctrl+w") || matchesKey(data, "alt+backspace")) {
      if (this.queryCursor > 0) {
        const start = wordStartBefore(this.query, this.queryCursor);
        this.query = this.query.slice(0, start) + this.query.slice(this.queryCursor);
        this.queryCursor = start;
        this.recomputeMatches();
      }
      return { kind: "handled" };
    }

    if (matchesKey(data, "backspace")) {
      if (this.queryCursor > 0) {
        const prev = prevGraphemeBoundary(this.query, this.queryCursor);
        this.query = this.query.slice(0, prev) + this.query.slice(this.queryCursor);
        this.queryCursor = prev;
        this.recomputeMatches();
      }
      return { kind: "handled" };
    }

    if (matchesKey(data, "delete") || isCtrlD(data)) {
      if (this.queryCursor < this.query.length) {
        const next = nextGraphemeBoundary(this.query, this.queryCursor);
        this.query = this.query.slice(0, this.queryCursor) + this.query.slice(next);
        this.recomputeMatches();
      }
      return { kind: "handled" };
    }

    if (matchesKey(data, "left") || matchesKey(data, "ctrl+b")) {
      this.queryCursor = prevGraphemeBoundary(this.query, this.queryCursor);
      return { kind: "handled" };
    }

    if (matchesKey(data, "right") || matchesKey(data, "ctrl+f")) {
      this.queryCursor = nextGraphemeBoundary(this.query, this.queryCursor);
      return { kind: "handled" };
    }

    if (matchesKey(data, "home") || matchesKey(data, "ctrl+a")) {
      this.queryCursor = 0;
      return { kind: "handled" };
    }

    if (matchesKey(data, "end") || matchesKey(data, "ctrl+e")) {
      this.queryCursor = this.query.length;
      return { kind: "handled" };
    }

    if (matchesKey(data, "shift+space")) {
      this.insertQueryText(" ");
      return { kind: "handled" };
    }

    const kittyPrintable = decodePrintableKey(data);
    if (kittyPrintable !== undefined) {
      this.insertQueryText(kittyPrintable);
      return { kind: "handled" };
    }

    // Unbracketed multiline/tabbed chunk pasted into search: fold to single-line query text without submitting.
    if (data.length > 1 && (data.includes("\r") || data.includes("\n") || data.includes("\t"))) {
      const clean = sanitizeSingleLine(data);
      if (clean.length > 0) this.insertQueryText(clean);
      return { kind: "handled" };
    }

    if (isPlainPrintableInput(data)) {
      this.insertQueryText(sanitizeSearchFragment(data));
      return { kind: "handled" };
    }

    return { kind: "handled" };
  }

  render(width: number, options: HistorySearchRenderOptions): string[] {
    const safeWidth = Math.max(1, width);
    const { theme, locale, focused, surfaceBg } = options;
    const maxVisible = Math.max(1, options.maxVisible ?? DEFAULT_MAX_VISIBLE);
    const paddingX = Math.min(options.paddingX ?? 2, Math.max(0, Math.floor((safeWidth - 1) / 2)));
    const contentWidth = Math.max(1, safeWidth - paddingX * 2);
    const leftPad = " ".repeat(paddingX);
    const copy = getHistorySearchCopy(locale);

    const activeBorder = focused ? theme.borderActive : theme.border;
    const topRow =
      surfaceBg !== null
        ? renderShadedPaddingRow(safeWidth, surfaceBg)
        : activeBorder("─".repeat(safeWidth));
    const bottomRow =
      surfaceBg !== null
        ? renderShadedPaddingRow(safeWidth, surfaceBg)
        : activeBorder("─".repeat(safeWidth));

    // Build prompt row inside the composer surface.
    const promptRow = this.renderPromptRow(safeWidth, paddingX, copy, theme, focused, surfaceBg);
    const lines: string[] = [topRow, promptRow, bottomRow];

    // Render match list below the composer band, aligned under column 2.
    if (this.entries.length === 0) {
      lines.push(
        this.alignMenuRow(
          theme.dim(truncatePlain(copy.emptyHistory, contentWidth)),
          leftPad,
          safeWidth,
        ),
      );
    } else if (this.matches.length === 0) {
      lines.push(
        this.alignMenuRow(theme.dim(truncatePlain(copy.noMatch, contentWidth)), leftPad, safeWidth),
      );
    } else {
      const startIndex = Math.max(
        0,
        Math.min(this.selectedIndex - Math.floor(maxVisible / 2), this.matches.length - maxVisible),
      );
      const endIndex = Math.min(startIndex + maxVisible, this.matches.length);
      for (let i = startIndex; i < endIndex; i += 1) {
        const match = this.matches[i]!;
        const isSelected = i === this.selectedIndex;
        const prefix = isSelected ? theme.accentBold("→ ") : "  ";
        const previewBudget = Math.max(1, contentWidth - 2);
        const body = styleMatchedPreview(
          match.preview,
          match.matchStart,
          match.matchLength,
          previewBudget,
          isSelected,
          theme,
        );
        lines.push(this.alignMenuRow(`${prefix}${body}`, leftPad, safeWidth));
      }
    }

    if (contentWidth >= 6) {
      lines.push(
        this.alignMenuRow(theme.dim(truncatePlain(copy.hints, contentWidth)), leftPad, safeWidth),
      );
    }

    return lines;
  }

  private renderPromptRow(
    width: number,
    paddingX: number,
    copy: HistorySearchCopy,
    theme: ScreenTheme,
    focused: boolean,
    surfaceBg: string | null,
  ): string {
    const promptPrefix =
      paddingX >= 2 ? `${focused ? theme.accentBold("›") : theme.dim("›")} ` : "";
    const prefixWidth = visibleWidth(promptPrefix);
    const innerBudget = Math.max(1, width - prefixWidth - paddingX);

    const counterPlain =
      this.matches.length > 0 ? `${this.selectedIndex + 1}/${this.matches.length}` : "";
    const counterStyled = counterPlain ? theme.dim(counterPlain) : "";
    const counterCost = counterPlain ? visibleWidth(counterPlain) + 2 : 0;

    const labelPlain = `${copy.label} `;
    const labelWidth = visibleWidth(labelPlain);
    const showLabel = innerBudget >= labelWidth + 2;
    const labelStyled = showLabel
      ? focused
        ? theme.accent(labelPlain)
        : theme.dim(labelPlain)
      : "";
    const usedByLabel = showLabel ? labelWidth : 0;

    const showCounter = counterCost > 0 && innerBudget - usedByLabel - counterCost >= 4;
    const queryBudget = Math.max(1, innerBudget - usedByLabel - (showCounter ? counterCost : 0));
    const renderedQuery = renderQueryWithCursor(this.query, this.queryCursor, queryBudget, focused);

    const leftContent = `${promptPrefix}${labelStyled}${renderedQuery}`;
    let row: string;
    if (showCounter) {
      const gap = Math.max(
        2,
        width - paddingX - visibleWidth(leftContent) - visibleWidth(counterPlain),
      );
      row = `${leftContent}${" ".repeat(gap)}${counterStyled}`;
    } else {
      row = leftContent;
    }

    if (visibleWidth(row) > width) {
      row = sliceByColumn(row, 0, width, true);
    }
    if (surfaceBg !== null) {
      return applyFullWidthBackground(row, width, surfaceBg);
    }
    return row;
  }

  private alignMenuRow(content: string, leftPad: string, maxWidth: number): string {
    const row = `${leftPad}${content}`;
    return visibleWidth(row) > maxWidth ? sliceByColumn(row, 0, maxWidth, true) : row;
  }

  private handleBracketedPaste(data: string): HistorySearchAction {
    let remaining = data;
    if (!this.pasteSanitizing) {
      const startIdx = remaining.indexOf(PASTE_START);
      if (startIdx > 0) {
        const before = remaining.slice(0, startIdx);
        const beforeAction = this.handleInput(before);
        if (beforeAction.kind !== "handled") {
          return beforeAction;
        }
      }
      remaining = remaining.slice(startIdx + PASTE_START.length);
      this.pasteSanitizing = true;
      this.pendingPasteChunk = "";
    }

    this.pendingPasteChunk += remaining;
    const endIdx = this.pendingPasteChunk.indexOf(PASTE_END);
    if (endIdx === -1) return { kind: "handled" };

    const rawContent = this.pendingPasteChunk.slice(0, endIdx);
    const trailing = this.pendingPasteChunk.slice(endIdx + PASTE_END.length);
    this.pasteSanitizing = false;
    this.pendingPasteChunk = "";

    const clean = sanitizeSingleLine(rawContent);
    if (clean.length > 0) {
      this.insertQueryText(clean);
    }
    if (trailing.length > 0) {
      return this.handleInput(trailing);
    }
    return { kind: "handled" };
  }

  private insertQueryText(text: string): void {
    if (text.length === 0) return;
    this.query = this.query.slice(0, this.queryCursor) + text + this.query.slice(this.queryCursor);
    this.queryCursor += text.length;
    this.recomputeMatches();
  }

  private stepSelection(delta: number): void {
    if (this.matches.length === 0) return;
    this.selectedIndex = (this.selectedIndex + delta + this.matches.length) % this.matches.length;
  }

  private clampSelection(next: number): void {
    if (this.matches.length === 0) {
      this.selectedIndex = 0;
      return;
    }
    this.selectedIndex = Math.max(0, Math.min(this.matches.length - 1, next));
  }

  private recomputeMatches(): void {
    const queryLower = this.query.toLowerCase();
    const nextMatches: HistoryMatch[] = [];
    for (const entry of this.entries) {
      const preview = sanitizeSingleLine(entry);
      if (queryLower.length === 0) {
        nextMatches.push({ entry, preview, matchStart: -1, matchLength: 0 });
        continue;
      }
      const previewLower = preview.toLowerCase();
      const idx = previewLower.indexOf(queryLower);
      if (idx !== -1) {
        nextMatches.push({ entry, preview, matchStart: idx, matchLength: this.query.length });
        continue;
      }
      // Also check raw entry in case whitespace differed from normalized preview.
      if (entry.toLowerCase().includes(queryLower)) {
        nextMatches.push({ entry, preview, matchStart: -1, matchLength: 0 });
      }
    }
    this.matches = nextMatches;
    this.selectedIndex = 0;
  }
}
