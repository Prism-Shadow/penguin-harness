import {
  CURSOR_MARKER,
  decodePrintableKey,
  matchesKey,
  renderFakeCursor,
  sliceByColumn,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
  type Component,
  type Focusable,
  type TuiMouseEvent,
  type TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import { isCtrlC, isEscape } from "./keys.js";
import { sanitizeMultiline, sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import type { PromptInputOptions, ScreenLocale } from "./types.js";

const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";
const MASK_CHAR = "•";
// SS3 function/cursor sequences (e.g. ESC O P) are stripped before sanitizeMultiline so final bytes
// never leak as printable characters inside pasted payloads.
const SS3_SEQ = /\u001bO[\x20-\x7e]?/g;
const SGR_MOUSE_SEQ = /^\x1b\[<\d+;\d+;\d+[Mm]$/;

function isTerminalMouseOrFocusSequence(data: string): boolean {
  return (
    data === "\x1b[I" ||
    data === "\x1b[O" ||
    SGR_MOUSE_SEQ.test(data) ||
    (data.length === 6 && data.startsWith("\x1b[M"))
  );
}

const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Callbacks invoked when the inline prompt submits or cancels. */
export interface PromptInputCallbacks {
  readonly onSubmit: (value: string) => void;
  readonly onCancel: () => void;
}

function getPromptHints(locale: ScreenLocale): string {
  return locale === "zh" ? "Enter 确认  Esc 取消" : "Enter submit  Esc cancel";
}

/**
 * Sanitize untrusted single-line user input (initial values, typed text, or clipboard paste).
 * Strips all escape sequences (SS3, OSC, DCS, SOS, PM, APC, 7-bit/8-bit CSI, 2-byte ESC),
 * C0/C1 control characters, newlines, carriage returns, tabs, and Unicode bidi overrides,
 * while preserving normal spaces, punctuation, and CJK/Unicode graphemes.
 */
function sanitizePromptText(raw: string): string {
  if (raw.length === 0) return "";
  return sanitizeMultiline(raw.replace(SS3_SEQ, "").replace(/\t/g, "")).replace(/\n/g, "");
}

function isControlCode(code: number): boolean {
  return code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f);
}

function countGraphemes(text: string): number {
  let count = 0;
  for (const _ of graphemeSegmenter.segment(text)) {
    count += 1;
  }
  return count;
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

/**
 * Secret-safe single-line focused inline prompt panel (Pi-style ruled chrome).
 *
 * Designed for API key entry and other single-line setup prompts:
 * - Masks every grapheme as `•` when `secret: true` so raw characters never appear in
 *   rendered output (during typing, cursor movement, horizontal scrolling, or paste).
 * - Keeps no history, undo stack, kill ring, or cached lines containing secret values.
 * - Immediately wipes internal value and paste buffers on submit, cancel, or `clear()`.
 * - Defends against terminal escape/control/bidi injection across titles, placeholders,
 *   typed chunks, and single/split bracketed pastes.
 * - Supports grapheme-safe CJK/Unicode editing (`Left`, `Right`, `Home`, `End`, `Backspace`,
 *   `Delete`, `Ctrl+A`/`E`/`B`/`F`/`D`/`U`/`K`/`W`, `Alt+Backspace`) and IME hardware cursor.
 */
export class PromptInputPanel implements Component, Focusable {
  focused = false;
  readonly capturesViewportInput = true;
  private options: PromptInputOptions | null = null;
  private value = "";
  private cursor = 0;
  private isInPaste = false;
  private pasteBuffer = "";
  private readonly theme: ScreenTheme;
  private locale: ScreenLocale;
  private readonly callbacks: PromptInputCallbacks;

  constructor(theme: ScreenTheme, locale: ScreenLocale, callbacks: PromptInputCallbacks) {
    this.theme = theme;
    this.locale = locale;
    this.callbacks = callbacks;
  }

  setLocale(locale: ScreenLocale): void {
    this.locale = locale;
  }

  open(options: PromptInputOptions): void {
    this.clear();
    this.options = options;
    this.value = options.initialValue ? sanitizePromptText(options.initialValue) : "";
    this.cursor = this.value.length;
  }

  /** Wipe all active prompt options, secret buffers, and paste state immediately. */
  clear(): void {
    this.options = null;
    this.value = "";
    this.cursor = 0;
    this.isInPaste = false;
    this.pasteBuffer = "";
  }

  isActive(): boolean {
    return this.options !== null;
  }

  invalidate(): void {
    // Rebuilt directly on render so no secret state is ever retained in a line cache.
  }

  handleMouse(_event: TuiMouseEvent): TuiMouseEventResult | undefined {
    return this.options !== null ? { handled: true, render: false } : undefined;
  }

  handleInput(data: string): void {
    if (this.options === null || data.length === 0) return;
    if (isTerminalMouseOrFocusSequence(data)) return;

    // Bracketed paste mode (including multi-chunk splits): buffer silently and sanitize before insert.
    if (this.isInPaste || data.includes(PASTE_START)) {
      this.handleBracketedPaste(data);
      return;
    }

    if (isEscape(data) || isCtrlC(data)) {
      this.clear();
      this.callbacks.onCancel();
      return;
    }

    if (matchesKey(data, "enter") || data === "\r" || data === "\n") {
      const allowEmpty = this.options.allowEmpty === true;
      if (!allowEmpty && this.value.trim().length === 0) {
        return;
      }
      const submitted = this.value;
      this.clear();
      this.callbacks.onSubmit(submitted);
      return;
    }

    if (matchesKey(data, "backspace")) {
      this.deleteBackward();
      return;
    }

    if (matchesKey(data, "delete") || matchesKey(data, "ctrl+d")) {
      this.deleteForward();
      return;
    }

    if (matchesKey(data, "left") || matchesKey(data, "ctrl+b")) {
      this.cursor = prevGraphemeBoundary(this.value, this.cursor);
      return;
    }

    if (matchesKey(data, "right") || matchesKey(data, "ctrl+f")) {
      this.cursor = nextGraphemeBoundary(this.value, this.cursor);
      return;
    }

    if (matchesKey(data, "home") || matchesKey(data, "ctrl+a")) {
      this.cursor = 0;
      return;
    }

    if (matchesKey(data, "end") || matchesKey(data, "ctrl+e")) {
      this.cursor = this.value.length;
      return;
    }

    if (matchesKey(data, "ctrl+u")) {
      if (this.cursor > 0) {
        this.value = this.value.slice(this.cursor);
        this.cursor = 0;
      }
      return;
    }

    if (matchesKey(data, "ctrl+k")) {
      if (this.cursor < this.value.length) {
        this.value = this.value.slice(0, this.cursor);
      }
      return;
    }

    if (matchesKey(data, "ctrl+w") || matchesKey(data, "alt+backspace")) {
      if (this.cursor > 0) {
        const start = wordStartBefore(this.value, this.cursor);
        this.value = this.value.slice(0, start) + this.value.slice(this.cursor);
        this.cursor = start;
      }
      return;
    }

    // Kitty CSI-u and xterm modifyOtherKeys printable character (e.g. `\x1b[97u`).
    const printable = decodePrintableKey(data);
    if (printable !== undefined) {
      const clean = sanitizePromptText(printable);
      if (clean.length > 0) {
        this.insertText(clean);
      }
      return;
    }

    // Ignore unrecognized escape sequences (F1, Up/Down, Shift+Tab, Shift+Ctrl+D, Alt+key, etc.)
    // and standalone control keystrokes so they never inject stray bytes into the value.
    const firstCode = data.charCodeAt(0);
    if (data.startsWith("\x1b") || isControlCode(firstCode)) {
      return;
    }

    const clean = sanitizePromptText(data);
    if (clean.length > 0) {
      this.insertText(clean);
    }
  }

  render(width: number): readonly string[] {
    if (this.options === null) return [];
    const safeWidth = Math.max(1, width);
    const indent = safeWidth >= 8 ? "  " : "";
    const contentWidth = Math.max(1, safeWidth - indent.length * 2);

    const cleanTitle = sanitizeSingleLine(this.options.title);
    const cleanSubtitle = this.options.subtitle ? sanitizeSingleLine(this.options.subtitle) : "";
    const cleanPlaceholder = this.options.placeholder
      ? sanitizeSingleLine(this.options.placeholder)
      : "";

    const lines: string[] = [this.theme.borderActive("─".repeat(safeWidth))];
    lines.push(`${indent}${truncateToWidth(this.theme.bold(cleanTitle), contentWidth, "…")}`);
    if (cleanSubtitle.length > 0) {
      for (const wrapped of wrapTextWithAnsi(cleanSubtitle, contentWidth)) {
        const fitted =
          visibleWidth(wrapped) > contentWidth
            ? truncateToWidth(wrapped, contentWidth, "")
            : wrapped;
        lines.push(`${indent}${this.theme.dim(fitted)}`);
      }
    }
    lines.push(`${indent}${this.renderInputLine(contentWidth, cleanPlaceholder)}`);
    lines.push(
      `${indent}${truncateToWidth(this.theme.dim(getPromptHints(this.locale)), contentWidth, "…")}`,
    );
    lines.push(this.theme.borderActive("─".repeat(safeWidth)));
    return lines;
  }

  private handleBracketedPaste(data: string): void {
    let remaining = data;
    if (!this.isInPaste) {
      const startIdx = remaining.indexOf(PASTE_START);
      if (startIdx > 0) {
        this.handleInput(remaining.slice(0, startIdx));
        if (!this.isActive()) return;
      }
      remaining = remaining.slice(startIdx + PASTE_START.length);
      this.isInPaste = true;
      this.pasteBuffer = "";
    }

    this.pasteBuffer += remaining;
    const endIdx = this.pasteBuffer.indexOf(PASTE_END);
    if (endIdx === -1) return;

    const rawContent = this.pasteBuffer.slice(0, endIdx);
    const trailing = this.pasteBuffer.slice(endIdx + PASTE_END.length);
    this.isInPaste = false;
    this.pasteBuffer = "";

    const clean = sanitizePromptText(rawContent);
    if (clean.length > 0) {
      this.insertText(clean);
    }
    if (trailing.length > 0 && this.isActive()) {
      this.handleInput(trailing);
    }
  }

  private insertText(text: string): void {
    this.value = this.value.slice(0, this.cursor) + text + this.value.slice(this.cursor);
    this.cursor += text.length;
  }

  private deleteBackward(): void {
    if (this.cursor <= 0) return;
    const start = prevGraphemeBoundary(this.value, this.cursor);
    this.value = this.value.slice(0, start) + this.value.slice(this.cursor);
    this.cursor = start;
  }

  private deleteForward(): void {
    if (this.cursor >= this.value.length) return;
    const end = nextGraphemeBoundary(this.value, this.cursor);
    this.value = this.value.slice(0, this.cursor) + this.value.slice(end);
  }

  private renderInputLine(width: number, cleanPlaceholder: string): string {
    const promptPrefix = this.focused ? this.theme.accentBold("› ") : this.theme.dim("› ");
    const availableWidth = width - 2;
    if (availableWidth <= 0) {
      return truncateToWidth(promptPrefix, width, "");
    }

    const marker = this.focused ? CURSOR_MARKER : "";

    if (this.value.length === 0 && cleanPlaceholder.length > 0) {
      const clipped = truncateToWidth(cleanPlaceholder, availableWidth, "…");
      const firstSeg = [...graphemeSegmenter.segment(clipped)][0]?.segment ?? " ";
      const atCursor = visibleWidth(firstSeg) <= availableWidth ? firstSeg : " ";
      const afterCursor = atCursor === firstSeg ? clipped.slice(firstSeg.length) : "";
      const cursorChar = renderFakeCursor(this.theme.placeholder(atCursor));
      const body = `${marker}${cursorChar}${this.theme.placeholder(afterCursor)}`;
      const pad = " ".repeat(Math.max(0, availableWidth - visibleWidth(body)));
      return `${promptPrefix}${body}${pad}`;
    }

    // Secret values are converted strictly to `•` bullets before any slicing, width, or cursor
    // formatting so raw secret characters can never appear in rendered lines.
    const isSecret = this.options?.secret === true;
    const displayValue = isSecret ? MASK_CHAR.repeat(countGraphemes(this.value)) : this.value;
    const displayCursor = isSecret ? countGraphemes(this.value.slice(0, this.cursor)) : this.cursor;

    const totalWidth = visibleWidth(displayValue);
    let visibleText = "";
    let cursorDisplay = displayCursor;

    if (totalWidth < availableWidth) {
      visibleText = displayValue;
    } else {
      const scrollWidth =
        displayCursor === displayValue.length ? availableWidth - 1 : availableWidth;
      const cursorCol = visibleWidth(displayValue.slice(0, displayCursor));
      if (scrollWidth > 0) {
        const halfWidth = Math.floor(scrollWidth / 2);
        let startCol = 0;
        if (cursorCol < halfWidth) {
          startCol = 0;
        } else if (cursorCol > totalWidth - halfWidth) {
          startCol = Math.max(0, totalWidth - scrollWidth);
        } else {
          startCol = Math.max(0, cursorCol - halfWidth);
        }
        visibleText = sliceByColumn(displayValue, startCol, scrollWidth, true);
        const beforeInView = sliceByColumn(
          displayValue,
          startCol,
          Math.max(0, cursorCol - startCol),
          true,
        );
        cursorDisplay = beforeInView.length;
      } else {
        visibleText = "";
        cursorDisplay = 0;
      }
    }

    let beforeCursor = visibleText.slice(0, cursorDisplay);
    const rest = visibleText.slice(cursorDisplay);
    const firstRestSeg = [...graphemeSegmenter.segment(rest)][0]?.segment;
    let atCursor = firstRestSeg ?? " ";
    let afterCursor = firstRestSeg ? rest.slice(firstRestSeg.length) : "";

    const atWidth = visibleWidth(atCursor);
    if (atWidth > availableWidth) {
      beforeCursor = "";
      atCursor = " ";
      afterCursor = "";
    } else {
      const beforeBudget = availableWidth - visibleWidth(atCursor);
      if (visibleWidth(beforeCursor) > beforeBudget) {
        const trimCols = visibleWidth(beforeCursor) - beforeBudget;
        beforeCursor = sliceByColumn(beforeCursor, trimCols, beforeBudget, true);
      }
      const afterBudget = availableWidth - visibleWidth(beforeCursor) - visibleWidth(atCursor);
      if (visibleWidth(afterCursor) > afterBudget) {
        afterCursor = sliceByColumn(afterCursor, 0, Math.max(0, afterBudget), true);
      }
    }

    const cursorChar = renderFakeCursor(atCursor);
    const textWithCursor = `${beforeCursor}${marker}${cursorChar}${afterCursor}`;
    const pad = " ".repeat(Math.max(0, availableWidth - visibleWidth(textWithCursor)));
    return `${promptPrefix}${textWithCursor}${pad}`;
  }
}
