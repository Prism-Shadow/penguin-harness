import {
  CURSOR_MARKER,
  Editor,
  sliceByColumn,
  visibleWidth,
  type Component,
  type EditorOptions,
  type TUI,
} from "@earendil-works/pi-tui";
import { formatElapsedSeconds } from "../elapsed.js";
import type { ScreenCopy } from "./copy.js";
import { isAltEnter, isAltUp, isCtrlD } from "./keys.js";
import { sanitizeMultiline, sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import type { QueuedMessage, ScreenActivity } from "./types.js";

const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";
const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const PROMPT_GUTTER_WIDTH = 2;
const MIN_INNER_WIDTH_FOR_PLACEHOLDER = 4;
const PLACEHOLDER_BOUNDARY_RE = /[\s,，;；]/;
const PLACEHOLDER_TRAILING_SEP_RE = /[\s,，;；/]+$/;
const LOGIN_WITH_ARGS_RE = /^\/login[\s:=]/i;

function truncatePlain(text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (visibleWidth(text) <= maxWidth) return text;
  if (maxWidth === 1) return "…";
  return `${sliceByColumn(text, 0, maxWidth - 1, true)}…`;
}

/** Clip an inline prompt placeholder cleanly, preferring word boundaries when space allows. */
function truncatePlaceholder(text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (visibleWidth(text) <= maxWidth) return text;
  if (maxWidth === 1) return "…";
  const sliced = sliceByColumn(text, 0, maxWidth - 1, true);
  const nextChar = text.slice(sliced.length, sliced.length + 1);
  let cut = sliced;
  if (nextChar.length > 0 && !PLACEHOLDER_BOUNDARY_RE.test(nextChar)) {
    for (let i = cut.length - 1; i >= 0; i -= 1) {
      if (PLACEHOLDER_BOUNDARY_RE.test(cut[i]!)) {
        const candidate = cut.slice(0, i).replace(PLACEHOLDER_TRAILING_SEP_RE, "");
        if (visibleWidth(candidate) >= Math.ceil(maxWidth * 0.5)) {
          cut = candidate;
        }
        break;
      }
    }
  }
  cut = cut.replace(PLACEHOLDER_TRAILING_SEP_RE, "");
  return cut.length > 0 ? `${cut}…` : truncatePlain(text, maxWidth);
}

export interface PenguinEditorCallbacks {
  readonly onFollowup?: (text: string) => void;
  /**
   * Called on Alt+Up. Return `true` if handled externally (e.g. recalled a queued message);
   * return `false` to fall back to recalling the previous submitted prompt from history.
   */
  readonly onRecall?: (currentDraft: string) => boolean;
  readonly onLeave?: () => void;
}

/**
 * Penguin multi-line composer built on pi-tui's `Editor`.
 *
 * Adds:
 * - Inline `› ` prompt gutter on the top content row (using pi-tui's native `paddingX: 2`
 *   so continuation lines, borders, autocomplete alignment, mouse hits, and IME stay native)
 * - Inline dim placeholder on empty input reusing the editor's cursor marker
 * - `Alt+Enter` -> follow-up submit (instead of newline)
 * - `Alt+Up` -> recall queued message or previous prompt
 * - `Ctrl+D` on empty buffer -> leave session
 * - Control-character sanitization on bracketed pastes
 */
export class PenguinEditor extends Editor {
  private readonly screenTheme: ScreenTheme;
  private readonly callbacks: PenguinEditorCallbacks;
  private readonly promptHistory: string[] = [];
  private recallCursor = -1;
  private savedDraftBeforeRecall: string | null = null;
  private placeholderText = "";
  private pasteSanitizing = false;
  private pendingPasteChunk = "";

  constructor(
    tui: TUI,
    theme: ScreenTheme,
    callbacks: PenguinEditorCallbacks,
    options?: EditorOptions,
  ) {
    // Use `paddingX: 2` so pi-tui natively aligns continuation rows, autocomplete, borders,
    // and mouse clicks across the 2-column `› ` prompt gutter.
    super(tui, theme.editor, { ...options, paddingX: PROMPT_GUTTER_WIDTH });
    this.screenTheme = theme;
    this.callbacks = callbacks;
  }

  setPlaceholder(text: string): void {
    const clean = sanitizeSingleLine(text);
    if (this.placeholderText === clean) return;
    this.placeholderText = clean;
    this.invalidate();
  }

  override addToHistory(text: string): void {
    const trimmed = text.trim();
    this.resetRecall();
    if (trimmed.length === 0 || LOGIN_WITH_ARGS_RE.test(sanitizeSingleLine(trimmed))) return;
    const existing = this.promptHistory.indexOf(trimmed);
    if (existing !== -1) this.promptHistory.splice(existing, 1);
    this.promptHistory.push(trimmed);
    if (this.promptHistory.length > 100) {
      this.promptHistory.splice(0, this.promptHistory.length - 100);
    }
    super.addToHistory(text);
  }

  /** Recall the previous submitted prompt into the editor (used when queue is empty). */
  recallPreviousPrompt(): boolean {
    if (this.promptHistory.length === 0) return false;
    if (this.recallCursor === -1) {
      this.savedDraftBeforeRecall = this.getText();
      this.recallCursor = this.promptHistory.length - 1;
    } else if (this.recallCursor > 0) {
      this.recallCursor -= 1;
    }
    const entry = this.promptHistory[this.recallCursor];
    if (entry === undefined) return false;
    super.setText(entry);
    return true;
  }

  /** Clear recall tracking when user edits or submits. */
  resetRecall(): void {
    this.recallCursor = -1;
    this.savedDraftBeforeRecall = null;
  }

  /** Cancel an open autocomplete dropdown through Editor's public input handler. */
  dismissAutocomplete(): void {
    if (this.isShowingAutocomplete()) {
      super.handleInput("\x1b");
    }
  }

  override setText(text: string): void {
    this.resetRecall();
    super.setText(sanitizeMultiline(text));
  }

  override insertTextAtCursor(text: string): void {
    this.resetRecall();
    super.insertTextAtCursor(sanitizeMultiline(text));
  }

  override render(width: number): string[] {
    const safeWidth = Math.max(1, width);
    // Consciously style active composer dividers in the single brand accent when focused,
    // receding quietly to dim when an overlay or secondary control owns focus.
    const activeBorder = this.focused ? this.screenTheme.borderActive : this.screenTheme.border;
    this.borderColor = activeBorder;
    const lines = super.render(safeWidth);
    const effectivePaddingX = Math.min(
      this.getPaddingX(),
      Math.max(0, Math.floor((safeWidth - 1) / 2)),
    );
    if (
      effectivePaddingX < PROMPT_GUTTER_WIDTH ||
      lines.length < 3 ||
      lines[0] !== activeBorder("─".repeat(safeWidth)) ||
      !lines[1]!.startsWith("  ")
    ) {
      return lines;
    }

    const promptPrefix = `${this.focused ? this.screenTheme.accentBold("›") : this.screenTheme.dim("›")} `;
    const contentLine = lines[1]!;
    const contentWidth = Math.max(1, safeWidth - effectivePaddingX * 2);
    const showPlaceholder =
      this.getText().length === 0 &&
      this.placeholderText.length > 0 &&
      !this.isShowingAutocomplete() &&
      lines.length === 3 &&
      contentWidth >= MIN_INNER_WIDTH_FOR_PLACEHOLDER;

    if (showPlaceholder) {
      const clipped = truncatePlaceholder(this.placeholderText, contentWidth);
      const marker = contentLine.includes(CURSOR_MARKER) ? CURSOR_MARKER : "";
      const pad = " ".repeat(Math.max(0, safeWidth - PROMPT_GUTTER_WIDTH - visibleWidth(clipped)));
      lines[1] = `${promptPrefix}${marker}${this.screenTheme.placeholder(clipped)}${pad}`;
    } else {
      lines[1] = `${promptPrefix}${contentLine.slice(PROMPT_GUTTER_WIDTH)}`;
    }
    return lines;
  }

  override handleInput(data: string): void {
    // Sanitize bracketed pastes before forwarding to Editor so untrusted escape codes
    // pasted from a clipboard cannot enter the draft or terminal.
    if (this.pasteSanitizing || data.includes(PASTE_START)) {
      this.handleSanitizedPasteInput(data);
      return;
    }

    // Alt+Enter -> queue follow-up message (intercepted before Editor turns ESC+CR into newline).
    if (isAltEnter(data)) {
      this.dismissAutocomplete();
      const expanded = this.getExpandedText().trim();
      if (expanded.length === 0 || this.disableSubmit) return;
      this.addToHistory(expanded);
      super.setText("");
      this.callbacks.onFollowup?.(expanded);
      return;
    }

    // Alt+Up -> recall queued message (delegated) or previous prompt from history.
    if (isAltUp(data)) {
      this.dismissAutocomplete();
      const current = this.getExpandedText();
      const handled = this.callbacks.onRecall?.(current) === true;
      if (!handled) {
        this.recallPreviousPrompt();
      }
      return;
    }

    // Ctrl+D on an empty buffer leaves the session; non-empty buffer keeps forward-delete.
    if (isCtrlD(data) && this.getText().length === 0) {
      this.dismissAutocomplete();
      this.callbacks.onLeave?.();
      return;
    }

    // Any other editing input exits Alt+Up recall cursor.
    if (this.recallCursor !== -1) {
      this.savedDraftBeforeRecall = null;
      this.recallCursor = -1;
    }

    super.handleInput(data);
  }

  /** Restore draft saved before Alt+Up recall, if any. */
  getSavedDraftBeforeRecall(): string | null {
    return this.savedDraftBeforeRecall;
  }

  private handleSanitizedPasteInput(data: string): void {
    let remaining = data;
    if (!this.pasteSanitizing) {
      const startIdx = remaining.indexOf(PASTE_START);
      if (startIdx > 0) {
        super.handleInput(remaining.slice(0, startIdx));
      }
      remaining = remaining.slice(startIdx + PASTE_START.length);
      this.pasteSanitizing = true;
      this.pendingPasteChunk = "";
    }

    this.pendingPasteChunk += remaining;
    const endIdx = this.pendingPasteChunk.indexOf(PASTE_END);
    if (endIdx === -1) return;

    const rawContent = this.pendingPasteChunk.slice(0, endIdx);
    const trailing = this.pendingPasteChunk.slice(endIdx + PASTE_END.length);
    this.pasteSanitizing = false;
    this.pendingPasteChunk = "";

    const clean = sanitizeMultiline(rawContent);
    super.handleInput(`${PASTE_START}${clean}${PASTE_END}`);
    if (trailing.length > 0) {
      this.handleInput(trailing);
    }
  }
}

/** Compact list of queued steering / follow-up messages rendered above the composer. */
export class QueueBar implements Component {
  private items: readonly QueuedMessage[] = [];
  private theme: ScreenTheme;
  private copy: ScreenCopy;
  private cachedWidth = -1;
  private cachedLines: readonly string[] | null = null;

  constructor(theme: ScreenTheme, copy: ScreenCopy) {
    this.theme = theme;
    this.copy = copy;
  }

  update(items: readonly QueuedMessage[], copy: ScreenCopy): void {
    this.items = items;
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
    if (this.items.length === 0) {
      this.cachedLines = [];
      return this.cachedLines;
    }

    const safeWidth = Math.max(1, width);
    const lines: string[] = [];
    const headerText = this.copy.queuedHeader(this.items.length);
    const headerTitle = this.theme.bold(headerText);
    const headerWithHint = `${headerTitle}  ${this.theme.dim(this.copy.queuedRecallHint)}`;
    const header =
      visibleWidth(headerWithHint) <= safeWidth
        ? headerWithHint
        : this.theme.bold(truncatePlain(headerText, safeWidth));
    lines.push(header);

    const maxShown = 4;
    const visible = this.items.slice(0, maxShown);
    for (const item of visible) {
      const modeLabel = item.mode === "followup" ? this.copy.queuedFollowup : this.copy.queuedSteer;
      const preview = sanitizeSingleLine(item.text);
      const prefixWidth = 4 + visibleWidth(modeLabel);
      const row =
        prefixWidth < safeWidth
          ? `  ${this.theme.accent(modeLabel)}  ${truncatePlain(preview, safeWidth - prefixWidth)}`
          : truncatePlain(`  ${modeLabel}  ${preview}`, safeWidth);
      lines.push(row);
    }
    if (this.items.length > maxShown) {
      const overflow = `+${this.items.length - maxShown}`;
      lines.push(
        safeWidth > 2
          ? `  ${this.theme.dim(truncatePlain(overflow, safeWidth - 2))}`
          : truncatePlain(overflow, safeWidth),
      );
    }
    this.cachedLines = lines;
    return lines;
  }
}

/** Formats whole-second live elapsed duration (`0s`, `12s`, `1m5s`, `1h2m3s`). */
function formatActivityElapsed(startedAtMs: number | undefined): string {
  if (startedAtMs === undefined || !Number.isFinite(startedAtMs)) return "";
  return formatElapsedSeconds((Date.now() - startedAtMs) / 1000);
}

/** Live status line shown above the composer while the Session is busy. */
export class ActivityBar implements Component {
  private activity: ScreenActivity = { status: "idle" };
  private theme: ScreenTheme;
  private copy: ScreenCopy;
  private readonly requestRender: () => void;
  private readonly intervalMs: number;
  private frameIndex = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(theme: ScreenTheme, copy: ScreenCopy, requestRender: () => void, intervalMs = 100) {
    this.theme = theme;
    this.copy = copy;
    this.requestRender = requestRender;
    this.intervalMs = intervalMs;
  }

  setScreenRunning(running: boolean): void {
    this.running = running;
    this.syncTimer();
  }

  update(activity: ScreenActivity, copy: ScreenCopy): void {
    this.activity = activity;
    this.copy = copy;
    this.syncTimer();
  }

  stopTimer(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  invalidate(): void {
    // Dynamic single-line output; no cache required.
  }

  render(width: number): readonly string[] {
    if (this.activity.status === "idle") return [];
    const safeWidth = Math.max(1, width);
    const frame = SPINNER_FRAMES[this.frameIndex % SPINNER_FRAMES.length] ?? "⠋";
    const defaultLabel =
      this.activity.status === "compacting"
        ? this.copy.activityCompacting
        : this.activity.status === "connecting"
          ? this.copy.activityConnecting
          : this.copy.activityRunning;
    const label = this.activity.label ? sanitizeSingleLine(this.activity.label) : defaultLabel;
    const base =
      safeWidth > 2
        ? `${this.theme.accent(frame)} ${this.theme.bold(truncatePlain(label, safeWidth - 2))}`
        : truncatePlain(`${frame} ${label}`, safeWidth);
    const cleanDetail = this.activity.detail ? sanitizeSingleLine(this.activity.detail) : "";
    const elapsedText = formatActivityElapsed(this.activity.startedAtMs);
    const elapsed = elapsedText ? this.theme.dim(elapsedText) : "";
    const elapsedCost = elapsed ? 2 + visibleWidth(elapsed) : 0;
    const hint =
      this.activity.interruptible !== false ? this.theme.dim(this.copy.activityInterruptHint) : "";
    const hintCost = hint ? 2 + visibleWidth(hint) : 0;

    const parts = [base];
    let usedWidth = visibleWidth(base);
    const avail = safeWidth - usedWidth - 2;
    if (cleanDetail && avail >= 4) {
      let detailBudget = avail;
      if (avail - elapsedCost - hintCost >= 6) {
        detailBudget = avail - elapsedCost - hintCost;
      } else if (hintCost > 0 && avail - hintCost >= 6) {
        detailBudget = avail - hintCost;
      } else if (elapsedCost > 0 && avail - elapsedCost >= 6) {
        detailBudget = avail - elapsedCost;
      }
      const clipped = this.theme.dim(truncatePlain(cleanDetail, detailBudget));
      parts.push(clipped);
      usedWidth += 2 + visibleWidth(clipped);
    }
    if (elapsed && hint && usedWidth + elapsedCost + hintCost <= safeWidth) {
      parts.push(elapsed, hint);
    } else if (hint && usedWidth + hintCost <= safeWidth) {
      parts.push(hint);
    } else if (elapsed && usedWidth + elapsedCost <= safeWidth) {
      parts.push(elapsed);
    }

    return [parts.join("  ")];
  }

  private syncTimer(): void {
    const shouldSpin = this.running && this.activity.status !== "idle" && this.intervalMs > 0;
    if (shouldSpin && this.timer === null) {
      this.timer = setInterval(() => {
        this.frameIndex = (this.frameIndex + 1) % SPINNER_FRAMES.length;
        this.requestRender();
      }, this.intervalMs);
      this.timer.unref?.();
    } else if (!shouldSpin && this.timer !== null) {
      this.stopTimer();
    }
  }
}
