import {
  CURSOR_MARKER,
  Editor,
  ProcessTerminal,
  TuiAltScreen,
  matchesKey,
  sliceByColumn,
  visibleWidth,
  type AutocompleteItem,
  type AutocompleteProvider,
  type Component,
  type EditorOptions,
  type TUI,
  type TuiMouseEvent,
  type TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import { formatElapsedSeconds } from "../elapsed.js";
import {
  applyFullWidthBackground,
  renderShadedPaddingRow,
  resolveComposerSurfaceBg,
} from "./composer-surface.js";
import type { ScreenCopy } from "./copy.js";
import { HistorySearchController, isSensitiveHistoryEntry } from "./history-search.js";
import { isAltEnter, isAltUp, isCtrlD } from "./keys.js";
import { UnbracketedPasteGuard } from "./paste-guard.js";
import { sanitizeMultiline, sanitizeSingleLine } from "./sanitize.js";
import { renderSlashSuggestionMenu, resolveSelectedSlashIndex } from "./slash-menu.js";
import type { ScreenTheme } from "./theme.js";
import type { QueuedMessage, ScreenActivity, ScreenLocale } from "./types.js";

const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";
const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const PROMPT_GUTTER_WIDTH = 2;
const MIN_INNER_WIDTH_FOR_PLACEHOLDER = 4;
const PLACEHOLDER_BOUNDARY_RE = /[\s,，;；]/;
const PLACEHOLDER_TRAILING_SEP_RE = /[\s,，;；/]+$/;
const ACTIVITY_GAP = "  ";
const ACTIVITY_GAP_WIDTH = 2;
const MIN_ACTIVITY_LEFT_WIDTH = 12;
const MIN_ACTIVITY_DETAIL_WIDTH = 4;
const ELAPSED_SLOT_WIDTH = 6;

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

export interface PenguinEditorOptions extends EditorOptions {
  /** UI language for editor-owned prompts such as Ctrl+R history search (defaults to `"en"`). */
  readonly locale?: ScreenLocale;
  /** Environment used for surface capability detection and paste-guard opt-out. */
  readonly env?: NodeJS.ProcessEnv;
  /** Override timing-based unbracketed paste burst detection (defaults to true on ProcessTerminal). */
  readonly unbracketedPasteBurst?: boolean;
  /** Clock source for deterministic paste-burst timing tests. */
  readonly now?: () => number;
}

interface SlashSuggestionSnapshot {
  readonly prefix: string;
  readonly items: readonly AutocompleteItem[];
}

interface PendingDeferredEnter {
  readonly inHistorySearch: boolean;
  readonly mounted: boolean;
  readonly text: string;
  readonly cursorLine: number;
  readonly cursorCol: number;
  readonly searchQuery: string;
  readonly searchSelectedIndex: number;
}

function isTuiStopped(tui: TUI): boolean {
  return (tui as { stopped?: boolean }).stopped === true;
}

/**
 * Penguin multi-line composer built on pi-tui's `Editor`.
 *
 * Adds:
 * - Inline `› ` prompt gutter on the top content row (using pi-tui's native `paddingX: 2`
 *   so continuation lines, borders, autocomplete alignment, mouse hits, and IME stay native)
 * - Full-width quiet neutral composer shading with 1-row top/bottom padding in capable
 *   terminals, falling back to native horizontal rules on `NO_COLOR` / low-color terminals
 * - Inline dim placeholder on empty input reusing the editor's cursor marker
 * - `Ctrl+R` Codex-inspired incremental history search (preserving draft + cursor on cancel)
 * - `Alt+Enter` -> follow-up submit (instead of newline)
 * - `Alt+Up` -> recall queued message or previous prompt
 * - `Ctrl+D` on empty buffer -> leave session
 * - Control-character sanitization on bracketed pastes and unbracketed multiline paste protection
 * - Slash suggestion match highlighting and narrow-width selected description wrapping
 */
export class PenguinEditor extends Editor {
  private readonly screenTheme: ScreenTheme;
  private readonly callbacks: PenguinEditorCallbacks;
  private readonly envOverride: NodeJS.ProcessEnv | undefined;
  private readonly promptHistory: string[] = [];
  private readonly historySearch = new HistorySearchController();
  private readonly pasteGuard: UnbracketedPasteGuard;
  private locale: ScreenLocale;
  private recallCursor = -1;
  private savedDraftBeforeRecall: string | null = null;
  private placeholderText = "";
  private pasteSanitizing = false;
  private pendingPasteChunk = "";
  private activeSurfaceBg: string | null = null;
  private lastTopHiddenLines = 0;
  private lastBottomBorderLine = "";
  private lastSlashSuggestions: SlashSuggestionSnapshot | null = null;
  private slashMenuStartRow = 0;
  private slashMenuRowMap: readonly (number | undefined)[] | null = null;
  private pendingDeferredEnter: PendingDeferredEnter | null = null;

  constructor(
    tui: TUI,
    theme: ScreenTheme,
    callbacks: PenguinEditorCallbacks,
    options?: PenguinEditorOptions,
  ) {
    // Use `paddingX: 2` so pi-tui natively aligns continuation rows, autocomplete, borders,
    // and mouse clicks across the 2-column `› ` prompt gutter.
    super(tui, theme.editor, { ...options, paddingX: PROMPT_GUTTER_WIDTH });
    this.screenTheme = theme;
    this.callbacks = callbacks;
    this.locale = options?.locale ?? "en";
    this.envOverride = options?.env;
    this.pasteGuard = new UnbracketedPasteGuard({
      env: options?.env,
      burstEnabled: options?.unbracketedPasteBurst ?? tui.terminal instanceof ProcessTerminal,
      now: options?.now,
      onDeferredEnter: () => this.flushDeferredEnter(),
    });
    // Cancel any pending deferred-Enter timer immediately when TUI blurs the editor.
    let focused = this.focused;
    Object.defineProperty(this, "focused", {
      configurable: true,
      enumerable: true,
      get: () => focused,
      set: (next: boolean) => {
        if (!next) {
          this.resetPasteGuard();
        }
        focused = next;
      },
    });
  }

  override get capturesViewportInput(): boolean {
    return (
      this.historySearch.isActive() ||
      this.pasteSanitizing ||
      this.pasteGuard.isActive() ||
      super.capturesViewportInput
    );
  }

  setLocale(locale: ScreenLocale): void {
    if (this.locale === locale) return;
    this.locale = locale;
    this.invalidate();
  }

  isHistorySearchActive(): boolean {
    return this.historySearch.isActive();
  }

  /** Cancel an active Ctrl+R history search while keeping draft and cursor untouched. */
  cancelHistorySearch(): boolean {
    if (!this.historySearch.isActive()) return false;
    this.resetPasteGuard();
    this.historySearch.close();
    this.invalidate();
    return true;
  }

  isPasteBurstActive(): boolean {
    return this.pasteGuard.isActive();
  }

  /** Release any pending paste-burst timer and transient search state. */
  dispose(): void {
    this.resetPasteGuard();
    this.historySearch.close();
  }

  setPlaceholder(text: string): void {
    const clean = sanitizeSingleLine(text);
    if (this.placeholderText === clean) return;
    this.placeholderText = clean;
    this.invalidate();
  }

  override setAutocompleteProvider(provider: AutocompleteProvider): void {
    const observed: AutocompleteProvider = {
      ...(provider.triggerCharacters !== undefined
        ? { triggerCharacters: provider.triggerCharacters }
        : {}),
      ...(provider.shouldTriggerFileCompletion
        ? {
            shouldTriggerFileCompletion: (lines, cursorLine, cursorCol) =>
              provider.shouldTriggerFileCompletion!(lines, cursorLine, cursorCol),
          }
        : {}),
      getSuggestions: async (lines, cursorLine, cursorCol, options) => {
        const result = await provider.getSuggestions(lines, cursorLine, cursorCol, options);
        if (!options.signal.aborted) {
          if (
            result &&
            result.items.length > 0 &&
            result.prefix.startsWith("/") &&
            !result.prefix.includes(" ")
          ) {
            this.lastSlashSuggestions = {
              prefix: result.prefix,
              items: [...result.items],
            };
          } else {
            this.lastSlashSuggestions = null;
          }
        }
        return result;
      },
      applyCompletion: (lines, cursorLine, cursorCol, item, prefix) =>
        provider.applyCompletion(lines, cursorLine, cursorCol, item, prefix),
    };
    this.lastSlashSuggestions = null;
    super.setAutocompleteProvider(observed);
  }

  override addToHistory(text: string): void {
    const trimmed = text.trim();
    this.resetRecall();
    if (trimmed.length === 0 || isSensitiveHistoryEntry(trimmed)) return;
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
    this.resetPasteGuard();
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
    this.lastSlashSuggestions = null;
    this.slashMenuRowMap = null;
  }

  override setText(text: string): void {
    this.resetPasteGuard();
    this.historySearch.close();
    this.resetRecall();
    super.setText(sanitizeMultiline(text));
  }

  override insertTextAtCursor(text: string): void {
    this.resetPasteGuard();
    this.historySearch.close();
    this.resetRecall();
    super.insertTextAtCursor(sanitizeMultiline(text));
  }

  protected override renderTopBorder(width: number, hiddenLineCount: number): string {
    this.lastTopHiddenLines = hiddenLineCount;
    const bg = this.activeSurfaceBg;
    const hidden = hiddenLineCount > 0 ? `↑ ${hiddenLineCount} more` : undefined;
    if (this.tui instanceof TuiAltScreen && !this.tui.isFollowingOutput) {
      const safeWidth = Math.max(1, width);
      const jumpLabel = this.locale === "zh" ? "↓ 最新 · Ctrl+End" : "↓ Latest · Ctrl+End";
      const styledJump = this.screenTheme.accent(jumpLabel);
      const left =
        hidden === undefined
          ? ""
          : bg !== null
            ? `  ${this.screenTheme.dim(hidden)}`
            : this.borderColor(`── ${hidden} `);
      const right = bg !== null ? `${styledJump}  ` : ` ${styledJump} ${this.borderColor("──")}`;
      const gap = safeWidth - visibleWidth(left) - visibleWidth(right);
      if (gap >= (hidden === undefined ? 1 : 2)) {
        const fill = bg !== null ? " ".repeat(gap) : this.borderColor("─".repeat(gap));
        const row = `${left}${fill}${right}`;
        return bg !== null ? applyFullWidthBackground(row, safeWidth, bg) : row;
      }
    }
    return bg !== null
      ? renderShadedPaddingRow(width, bg, hidden, this.screenTheme.dim)
      : super.renderTopBorder(width, hiddenLineCount);
  }

  protected override renderBottomBorder(width: number, hiddenLineCount: number): string {
    const rendered =
      this.activeSurfaceBg !== null
        ? renderShadedPaddingRow(
            width,
            this.activeSurfaceBg,
            hiddenLineCount > 0 ? `↓ ${hiddenLineCount} more` : undefined,
            this.screenTheme.dim,
          )
        : super.renderBottomBorder(width, hiddenLineCount);
    this.lastBottomBorderLine = rendered;
    return rendered;
  }

  override render(width: number): string[] {
    const safeWidth = Math.max(1, width);
    const surfaceBg = resolveComposerSurfaceBg(
      this.screenTheme.colorEnabled,
      this.focused,
      this.envOverride ?? process.env,
    );
    this.activeSurfaceBg = surfaceBg;
    this.slashMenuRowMap = null;
    this.slashMenuStartRow = 0;

    if (this.historySearch.isActive()) {
      return this.historySearch.render(safeWidth, {
        theme: this.screenTheme,
        locale: this.locale,
        focused: this.focused,
        maxVisible: this.getAutocompleteMaxVisible(),
        paddingX: this.getPaddingX(),
        surfaceBg,
      });
    }

    // Native fallback borders stay in the single brand accent when focused, dim when unfocused.
    const activeBorder = this.focused ? this.screenTheme.borderActive : this.screenTheme.border;
    this.borderColor = activeBorder;
    this.lastTopHiddenLines = 0;
    this.lastBottomBorderLine = "";

    const lines = super.render(safeWidth);
    const effectivePaddingX = Math.min(
      this.getPaddingX(),
      Math.max(0, Math.floor((safeWidth - 1) / 2)),
    );
    if (lines.length < 3) {
      return lines;
    }

    const showingAutocomplete = this.isShowingAutocomplete();
    let bottomBorderIdx = lines.length - 1;
    if (showingAutocomplete && this.lastBottomBorderLine.length > 0) {
      const found = lines.indexOf(this.lastBottomBorderLine, 1);
      if (found !== -1) {
        bottomBorderIdx = found;
      }
    }

    if (
      effectivePaddingX >= PROMPT_GUTTER_WIDTH &&
      this.lastTopHiddenLines === 0 &&
      lines[1]!.startsWith("  ")
    ) {
      const promptPrefix = `${this.focused ? this.screenTheme.accentBold("›") : this.screenTheme.dim("›")} `;
      const contentLine = lines[1]!;
      const contentWidth = Math.max(1, safeWidth - effectivePaddingX * 2);
      const showPlaceholder =
        this.getText().length === 0 &&
        this.placeholderText.length > 0 &&
        !showingAutocomplete &&
        bottomBorderIdx === 2 &&
        contentWidth >= MIN_INNER_WIDTH_FOR_PLACEHOLDER;

      if (showPlaceholder) {
        const clipped = truncatePlaceholder(this.placeholderText, contentWidth);
        const marker = contentLine.includes(CURSOR_MARKER) ? CURSOR_MARKER : "";
        const pad = " ".repeat(
          Math.max(0, safeWidth - PROMPT_GUTTER_WIDTH - visibleWidth(clipped)),
        );
        lines[1] = `${promptPrefix}${marker}${this.screenTheme.placeholder(clipped)}${pad}`;
      } else {
        lines[1] = `${promptPrefix}${contentLine.slice(PROMPT_GUTTER_WIDTH)}`;
      }
    }

    if (surfaceBg !== null) {
      for (let i = 1; i < bottomBorderIdx; i += 1) {
        lines[i] = applyFullWidthBackground(lines[i]!, safeWidth, surfaceBg);
      }
    }

    if (
      showingAutocomplete &&
      this.lastSlashSuggestions !== null &&
      bottomBorderIdx + 1 < lines.length
    ) {
      const rawMenuLines = lines.slice(bottomBorderIdx + 1);
      const selectedIndex = resolveSelectedSlashIndex(
        rawMenuLines,
        this.lastSlashSuggestions.items,
        this.getAutocompleteMaxVisible(),
        effectivePaddingX,
      );
      if (selectedIndex !== null) {
        const enhanced = renderSlashSuggestionMenu({
          items: this.lastSlashSuggestions.items,
          prefix: this.lastSlashSuggestions.prefix,
          selectedIndex,
          maxVisible: this.getAutocompleteMaxVisible(),
          width: safeWidth,
          paddingX: effectivePaddingX,
          theme: this.screenTheme,
        });
        lines.splice(bottomBorderIdx + 1, rawMenuLines.length, ...enhanced.lines);
        this.slashMenuStartRow = bottomBorderIdx + 1;
        this.slashMenuRowMap = enhanced.rowToVisibleOffset;
      }
    }

    return lines;
  }

  override handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (this.historySearch.isActive()) {
      return { handled: true, focus: true };
    }
    if (
      this.slashMenuRowMap !== null &&
      event.y >= this.slashMenuStartRow &&
      event.y < this.slashMenuStartRow + this.slashMenuRowMap.length
    ) {
      const offset = this.slashMenuRowMap[event.y - this.slashMenuStartRow];
      if (offset === undefined) {
        return { handled: true, focus: true };
      }
      return super.handleMouse({
        ...event,
        y: this.slashMenuStartRow + offset,
      });
    }
    return super.handleMouse(event);
  }

  override handleInput(data: string): void {
    // Sanitize bracketed pastes directly (search owns its own bracketed paste buffer).
    if (this.historySearch.isActive()) {
      if (this.historySearch.isBracketedPasting() || data.includes(PASTE_START)) {
        this.resetPasteGuard();
        this.applyHistorySearchInput(data);
        return;
      }
    } else if (this.pasteSanitizing || data.includes(PASTE_START)) {
      this.resetPasteGuard();
      this.handleSanitizedPasteInput(data);
      return;
    }

    const inHistorySearch = this.historySearch.isActive();

    // Guard against unbracketed multiline/tabbed pastes triggering accidental accept or submit.
    const guard = this.pasteGuard.process(data);
    if (guard.kind === "defer") {
      this.capturePendingDeferredEnter();
      return;
    }
    this.pendingDeferredEnter = null;

    if (inHistorySearch) {
      switch (guard.kind) {
        case "ignore":
          return;
        case "newline":
        case "tab":
          this.historySearch.insertFoldedSpace();
          return;
        case "paste": {
          if (/^[\r\n\t ]/.test(guard.text)) {
            this.historySearch.insertFoldedSpace();
          }
          const clean = sanitizeSingleLine(guard.text);
          if (clean.length > 0) this.applyHistorySearchInput(clean);
          return;
        }
        case "newline-then-input":
          this.historySearch.insertFoldedSpace();
          if (guard.data !== "\n" && guard.data !== "\t") {
            this.applyHistorySearchInput(guard.data);
          }
          return;
        case "passthrough":
          this.applyHistorySearchInput(data);
          return;
      }
    }

    switch (guard.kind) {
      case "ignore":
        return;
      case "paste":
        this.resetRecall();
        super.handleInput(`${PASTE_START}${guard.text}${PASTE_END}`);
        return;
      case "newline":
        this.dismissAutocomplete();
        this.resetRecall();
        super.handleInput("\n");
        return;
      case "tab":
        this.dismissAutocomplete();
        this.resetRecall();
        super.handleInput(`${PASTE_START}  ${PASTE_END}`);
        return;
      case "newline-then-input":
        this.dismissAutocomplete();
        this.resetRecall();
        super.handleInput("\n");
        if (guard.data === "\t") {
          super.handleInput(`${PASTE_START}  ${PASTE_END}`);
        } else {
          this.handleNormalInput(guard.data);
        }
        return;
      case "passthrough":
        this.handleNormalInput(data);
        return;
    }
  }

  /** Restore draft saved before Alt+Up recall, if any. */
  getSavedDraftBeforeRecall(): string | null {
    return this.savedDraftBeforeRecall;
  }

  private resetPasteGuard(): void {
    this.pendingDeferredEnter = null;
    this.pasteGuard.reset();
  }

  private capturePendingDeferredEnter(): void {
    const cursor = this.getCursor();
    this.pendingDeferredEnter = {
      inHistorySearch: this.historySearch.isActive(),
      mounted: this.tui.children.includes(this),
      text: this.getText(),
      cursorLine: cursor.line,
      cursorCol: cursor.col,
      searchQuery: this.historySearch.getQuery(),
      searchSelectedIndex: this.historySearch.getSelectedIndex(),
    };
  }

  private flushDeferredEnter(): void {
    const pending = this.pendingDeferredEnter;
    this.pendingDeferredEnter = null;
    if (pending === null || !this.focused || isTuiStopped(this.tui)) return;
    if (pending.mounted && !this.tui.children.includes(this)) return;
    if (this.historySearch.isActive() !== pending.inHistorySearch) return;
    if (pending.inHistorySearch) {
      if (
        this.historySearch.getQuery() !== pending.searchQuery ||
        this.historySearch.getSelectedIndex() !== pending.searchSelectedIndex
      ) {
        return;
      }
      this.applyHistorySearchInput("\r");
      this.tui.requestRender();
      return;
    }
    if (this.disableSubmit) return;
    const cursor = this.getCursor();
    if (
      this.getText() !== pending.text ||
      cursor.line !== pending.cursorLine ||
      cursor.col !== pending.cursorCol
    ) {
      return;
    }
    if (this.recallCursor !== -1) {
      this.savedDraftBeforeRecall = null;
      this.recallCursor = -1;
    }
    super.handleInput("\r");
    this.tui.requestRender();
  }

  private applyHistorySearchInput(data: string): void {
    const action = this.historySearch.handleInput(data);
    if (action.kind === "accept") {
      this.resetPasteGuard();
      this.resetRecall();
      super.setText(sanitizeMultiline(action.entry));
    } else if (action.kind === "cancel") {
      this.resetPasteGuard();
    }
  }

  private handleNormalInput(data: string): void {
    // Ctrl+R -> Codex-inspired reverse incremental history search.
    if (matchesKey(data, "ctrl+r")) {
      this.resetPasteGuard();
      this.dismissAutocomplete();
      this.historySearch.open(this.promptHistory, false);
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
    const safeWidth = Math.max(1, Math.floor(Number.isFinite(width) ? width : 1));
    const frame = SPINNER_FRAMES[this.frameIndex % SPINNER_FRAMES.length] ?? "⠋";
    const defaultLabel =
      this.activity.status === "compacting"
        ? this.copy.activityCompacting
        : this.activity.status === "connecting"
          ? this.copy.activityConnecting
          : this.copy.activityRunning;
    const customLabel = this.activity.label ? sanitizeSingleLine(this.activity.label).trim() : "";
    const label = customLabel || defaultLabel;
    const cleanDetail = this.activity.detail ? sanitizeSingleLine(this.activity.detail) : "";
    const elapsedText = formatActivityElapsed(this.activity.startedAtMs);
    const hintText = this.activity.interruptible !== false ? this.copy.activityInterruptHint : "";

    const elapsedW = visibleWidth(elapsedText);
    const elapsedSlotW = elapsedW > 0 ? Math.max(ELAPSED_SLOT_WIDTH, elapsedW) : 0;
    const elapsedStyled =
      elapsedW > 0 ? `${" ".repeat(elapsedSlotW - elapsedW)}${this.theme.dim(elapsedText)}` : "";
    const hintW = visibleWidth(hintText);
    const hintStyled = hintW > 0 ? this.theme.dim(hintText) : "";

    let rightStyled = "";
    let rightWidth = 0;
    const fitsRight = (w: number): boolean =>
      w > 0 && safeWidth - w - ACTIVITY_GAP_WIDTH >= MIN_ACTIVITY_LEFT_WIDTH;

    if (elapsedSlotW > 0 && hintW > 0 && fitsRight(elapsedSlotW + ACTIVITY_GAP_WIDTH + hintW)) {
      rightStyled = `${elapsedStyled}${ACTIVITY_GAP}${hintStyled}`;
      rightWidth = elapsedSlotW + ACTIVITY_GAP_WIDTH + hintW;
    } else if (hintW > 0 && fitsRight(hintW)) {
      rightStyled = hintStyled;
      rightWidth = hintW;
    } else if (elapsedSlotW > 0 && fitsRight(elapsedSlotW)) {
      rightStyled = elapsedStyled;
      rightWidth = elapsedSlotW;
    }

    const leftBudget = rightWidth > 0 ? safeWidth - rightWidth - ACTIVITY_GAP_WIDTH : safeWidth;
    const prefixW = visibleWidth(frame) + 1;
    const base =
      leftBudget > prefixW
        ? `${this.theme.accent(frame)} ${this.theme.bold(truncatePlain(label, leftBudget - prefixW))}`
        : truncatePlain(`${frame} ${label}`, leftBudget);
    const baseW = visibleWidth(base);

    let leftStyled = base;
    let leftWidth = baseW;
    const detailBudget = leftBudget - baseW - ACTIVITY_GAP_WIDTH;
    if (cleanDetail && detailBudget >= MIN_ACTIVITY_DETAIL_WIDTH) {
      const clipped = truncatePlain(cleanDetail, detailBudget);
      leftStyled = `${base}${ACTIVITY_GAP}${this.theme.dim(clipped)}`;
      leftWidth = baseW + ACTIVITY_GAP_WIDTH + visibleWidth(clipped);
    }

    if (rightWidth === 0) {
      return [leftStyled];
    }
    const pad = " ".repeat(Math.max(ACTIVITY_GAP_WIDTH, safeWidth - leftWidth - rightWidth));
    return [`${leftStyled}${pad}${rightStyled}`];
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
