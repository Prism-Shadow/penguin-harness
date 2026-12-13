import {
  Editor,
  truncateToWidth,
  visibleWidth,
  type Component,
  type EditorOptions,
  type TUI,
} from "@earendil-works/pi-tui";
import type { ScreenCopy } from "./copy.js";
import { isAltEnter, isAltUp, isCtrlD } from "./keys.js";
import { sanitizeMultiline, sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import type { QueuedMessage, ScreenActivity } from "./types.js";

const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";
const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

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
 * - `Alt+Enter` -> follow-up submit (instead of newline)
 * - `Alt+Up` -> recall queued message or previous prompt
 * - `Ctrl+D` on empty buffer -> leave session
 * - Control-character sanitization on bracketed pastes
 * - Optional placeholder label on the top border when empty
 */
export class PenguinEditor extends Editor {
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
    super(tui, theme.editor, options);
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
    if (trimmed.length > 0) {
      const existing = this.promptHistory.indexOf(trimmed);
      if (existing !== -1) this.promptHistory.splice(existing, 1);
      this.promptHistory.push(trimmed);
      if (this.promptHistory.length > 100) {
        this.promptHistory.splice(0, this.promptHistory.length - 100);
      }
    }
    this.resetRecall();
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

  protected override renderTopBorder(width: number, hiddenLineCount: number): string {
    if (hiddenLineCount > 0 || !this.placeholderText || this.getText().length > 0) {
      return super.renderTopBorder(width, hiddenLineCount);
    }
    const label = ` ${this.placeholderText} `;
    const labelW = visibleWidth(label);
    if (labelW + 2 >= width) {
      return super.renderTopBorder(width, hiddenLineCount);
    }
    const rest = Math.max(0, width - labelW - 1);
    return this.borderColor(`─${label}${"─".repeat(rest)}`);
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
    const header = `${this.theme.bold(this.copy.queuedHeader(this.items.length))}  ${this.theme.dim(this.copy.queuedRecallHint)}`;
    lines.push(truncateToWidth(header, safeWidth, "…"));

    const maxShown = 4;
    const visible = this.items.slice(0, maxShown);
    for (const item of visible) {
      const modeLabel = item.mode === "followup" ? this.copy.queuedFollowup : this.copy.queuedSteer;
      const preview = sanitizeSingleLine(item.text);
      const row = `  ${this.theme.accent(modeLabel)}  ${preview}`;
      lines.push(truncateToWidth(row, safeWidth, "…"));
    }
    if (this.items.length > maxShown) {
      lines.push(
        truncateToWidth(`  ${this.theme.dim(`+${this.items.length - maxShown}`)}`, safeWidth, "…"),
      );
    }
    this.cachedLines = lines;
    return lines;
  }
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
    const detail = this.activity.detail
      ? `  ${this.theme.dim(sanitizeSingleLine(this.activity.detail))}`
      : "";
    const hint =
      this.activity.interruptible !== false
        ? `  ${this.theme.dim(this.copy.activityInterruptHint)}`
        : "";
    return [
      truncateToWidth(`${this.theme.accent(frame)} ${label}${detail}${hint}`, safeWidth, "…"),
    ];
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
