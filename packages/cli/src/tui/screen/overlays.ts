import {
  Input,
  fuzzyFilter,
  matchesKey,
  truncateToWidth,
  visibleWidth,
  type Component,
  type Focusable,
} from "@earendil-works/pi-tui";
import type { ScreenCopy } from "./copy.js";
import { isCtrlC, isEscape, isHelpKey } from "./keys.js";
import { sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import type { HelpShortcut, PickerItem, PickerOptions } from "./types.js";

const MODAL_MAX_HEIGHT_PERCENT = 80;
const MODAL_VERTICAL_MARGIN = 2;
const HELP_CHROME_LINES = 6;
const PICKER_FOOTER_CHROME_LINES = 3;

/**
 * Resolve the vertical line budget available to a centered modal overlay.
 * Mirrors `MODAL_OVERLAY_OPTIONS` (`maxHeight: "80%"`, `margin: 1`) in `screen/index.ts`.
 */
function resolveModalMaxHeight(terminalRows: number): number {
  const rows = Math.max(1, Math.floor(terminalRows));
  const availHeight = Math.max(1, rows - MODAL_VERTICAL_MARGIN);
  const maxHeight = Math.floor((rows * MODAL_MAX_HEIGHT_PERCENT) / 100);
  return Math.max(1, Math.min(maxHeight, availHeight));
}

function frameLine(content: string, innerWidth: number, theme: ScreenTheme): string {
  const clipped = truncateToWidth(content, innerWidth, "…");
  const pad = " ".repeat(Math.max(0, innerWidth - visibleWidth(clipped)));
  return `${theme.border("│")} ${clipped}${pad} ${theme.border("│")}`;
}

function topBorder(width: number, theme: ScreenTheme): string {
  const inner = Math.max(0, width - 2);
  return theme.border(`┌${"─".repeat(inner)}┐`);
}

function midRule(width: number, theme: ScreenTheme): string {
  const inner = Math.max(0, width - 2);
  return theme.border(`├${"─".repeat(inner)}┤`);
}

function bottomBorder(width: number, theme: ScreenTheme): string {
  const inner = Math.max(0, width - 2);
  return theme.border(`└${"─".repeat(inner)}┘`);
}

/**
 * Generic filterable picker overlay (used for Ctrl+L model switching and host pickers).
 *
 * Supports live fuzzy filtering (English + CJK), Up/Down/PageUp/PageDown navigation,
 * Enter to confirm, Esc/Ctrl+C to cancel, and hardware cursor positioning on its search input.
 */
export class PickerOverlay<T = string> implements Component, Focusable {
  private _focused = false;
  private readonly options: PickerOptions<T>;
  private readonly theme: ScreenTheme;
  private readonly copy: ScreenCopy;
  private readonly searchable: boolean;
  private readonly searchInput: Input | null;
  private filteredItems: readonly PickerItem<T>[];
  private selectedIndex = 0;
  private readonly maxVisible: number;
  private readonly onSelect: (item: PickerItem<T>) => void;
  private readonly onCancel: () => void;
  private readonly getTerminalRows: () => number;

  constructor(
    options: PickerOptions<T>,
    theme: ScreenTheme,
    copy: ScreenCopy,
    callbacks: {
      readonly onSelect: (item: PickerItem<T>) => void;
      readonly onCancel: () => void;
    },
    getTerminalRows: () => number,
  ) {
    this.options = options;
    this.theme = theme;
    this.copy = copy;
    this.searchable = options.searchable !== false;
    this.maxVisible = Math.max(3, options.maxVisible ?? 10);
    this.onSelect = callbacks.onSelect;
    this.onCancel = callbacks.onCancel;
    this.getTerminalRows = getTerminalRows;
    this.filteredItems = options.items;
    this.searchInput = this.searchable
      ? new Input({
          prompt: "/ ",
          placeholder: sanitizeSingleLine(options.placeholder ?? copy.pickerSearchPlaceholder),
          placeholderStyle: (text) => theme.dim(text),
        })
      : null;

    if (options.initialSelectedId !== undefined) {
      const idx = this.filteredItems.findIndex((item) => item.id === options.initialSelectedId);
      if (idx >= 0) this.selectedIndex = idx;
    } else {
      const currentIdx = this.filteredItems.findIndex((item) => item.current);
      if (currentIdx >= 0) this.selectedIndex = currentIdx;
    }
  }

  get focused(): boolean {
    return this._focused;
  }

  set focused(value: boolean) {
    this._focused = value;
    if (this.searchInput) this.searchInput.focused = value;
  }

  invalidate(): void {
    this.searchInput?.invalidate();
  }

  handleInput(data: string): void {
    if (isEscape(data) || isCtrlC(data)) {
      this.onCancel();
      return;
    }

    if (matchesKey(data, "up") || (!this.searchable && data === "k")) {
      this.moveSelection(-1);
      return;
    }

    if (matchesKey(data, "down") || (!this.searchable && data === "j")) {
      this.moveSelection(1);
      return;
    }

    if (matchesKey(data, "pageUp")) {
      this.moveSelection(-this.pageStep());
      return;
    }

    if (matchesKey(data, "pageDown")) {
      this.moveSelection(this.pageStep());
      return;
    }

    if (matchesKey(data, "enter")) {
      const chosen = this.filteredItems[this.selectedIndex];
      if (chosen && !chosen.disabled) {
        this.onSelect(chosen);
      }
      return;
    }

    if (this.searchInput) {
      const before = this.searchInput.getValue();
      this.searchInput.handleInput(data);
      const after = this.searchInput.getValue();
      if (after !== before) {
        this.applyFilter(after);
      }
    }
  }

  render(width: number): readonly string[] {
    const safeWidth = Math.max(12, width);
    const innerWidth = Math.max(1, safeWidth - 4);
    const lines: string[] = [];

    lines.push(topBorder(safeWidth, this.theme));

    const title = sanitizeSingleLine(this.options.title);
    const count =
      this.options.items.length > 0
        ? `  ${this.theme.dim(`${this.filteredItems.length}/${this.options.items.length}`)}`
        : "";
    lines.push(frameLine(`${this.theme.bold(title)}${count}`, innerWidth, this.theme));

    if (this.options.subtitle) {
      lines.push(
        frameLine(
          this.theme.dim(sanitizeSingleLine(this.options.subtitle)),
          innerWidth,
          this.theme,
        ),
      );
    }

    if (this.searchInput) {
      lines.push(midRule(safeWidth, this.theme));
      const inputLines = this.searchInput.render(innerWidth);
      for (const inputLine of inputLines) {
        lines.push(frameLine(inputLine, innerWidth, this.theme));
      }
    }

    lines.push(midRule(safeWidth, this.theme));

    if (this.options.items.length === 0) {
      const msg = sanitizeSingleLine(this.options.emptyMessage ?? this.copy.pickerEmpty);
      lines.push(frameLine(this.theme.dim(msg), innerWidth, this.theme));
    } else if (this.filteredItems.length === 0) {
      lines.push(frameLine(this.theme.dim(this.copy.pickerNoMatch), innerWidth, this.theme));
    } else {
      const { visibleCount, showDetail, showScroll } = this.resolveListBudget(
        lines.length + PICKER_FOOTER_CHROME_LINES,
      );
      const { start, end } = this.visibleRange(visibleCount);
      for (let i = start; i < end; i += 1) {
        const item = this.filteredItems[i]!;
        const selected = i === this.selectedIndex;
        const prefix = selected ? this.theme.accentBold("› ") : "  ";
        const rawLabel = sanitizeSingleLine(item.label);
        const label = item.disabled
          ? this.theme.dim(rawLabel)
          : selected
            ? this.theme.bold(rawLabel)
            : rawLabel;

        const tags: string[] = [];
        if (item.current) tags.push(this.theme.accent(this.copy.pickerCurrent));
        if (item.badge) tags.push(this.theme.dim(sanitizeSingleLine(item.badge)));
        if (item.disabled && !item.badge)
          tags.push(this.theme.warning(this.copy.pickerUnavailable));
        const tagPart = tags.length > 0 ? `  ${tags.join("  ")}` : "";
        const descPart = item.description
          ? `  ${this.theme.dim(sanitizeSingleLine(item.description))}`
          : "";
        lines.push(frameLine(`${prefix}${label}${tagPart}${descPart}`, innerWidth, this.theme));

        if (selected && item.detail && showDetail) {
          lines.push(
            frameLine(
              `    ${this.theme.dim(sanitizeSingleLine(item.detail))}`,
              innerWidth,
              this.theme,
            ),
          );
        }
      }

      if (showScroll) {
        const scrollText = `${this.selectedIndex + 1}/${this.filteredItems.length}`;
        lines.push(frameLine(this.theme.dim(scrollText), innerWidth, this.theme));
      }
    }

    lines.push(midRule(safeWidth, this.theme));
    lines.push(frameLine(this.theme.dim(this.copy.pickerHints), innerWidth, this.theme));
    lines.push(bottomBorder(safeWidth, this.theme));
    return lines;
  }

  private moveSelection(delta: number): void {
    const count = this.filteredItems.length;
    if (count === 0) return;
    if (delta === -1) {
      this.selectedIndex = (this.selectedIndex - 1 + count) % count;
    } else if (delta === 1) {
      this.selectedIndex = (this.selectedIndex + 1) % count;
    } else {
      this.selectedIndex = Math.max(0, Math.min(count - 1, this.selectedIndex + delta));
    }
  }

  private applyFilter(rawQuery: string): void {
    const query = sanitizeSingleLine(rawQuery);
    if (query.length === 0) {
      this.filteredItems = this.options.items;
    } else {
      this.filteredItems = fuzzyFilter([...this.options.items], query, (item) => {
        const parts = [item.label, item.description ?? "", item.detail ?? "", item.badge ?? ""];
        if (item.keywords) parts.push(...item.keywords);
        return parts.join(" ");
      });
    }
    this.selectedIndex = 0;
  }

  private pageStep(): number {
    const headerLines = 3 + (this.options.subtitle ? 1 : 0) + (this.searchInput ? 2 : 0);
    return this.resolveListBudget(headerLines + PICKER_FOOTER_CHROME_LINES).visibleCount;
  }

  private resolveListBudget(fixedChrome: number): {
    readonly visibleCount: number;
    readonly showDetail: boolean;
    readonly showScroll: boolean;
  } {
    const count = this.filteredItems.length;
    const hasDetail = Boolean(this.filteredItems[this.selectedIndex]?.detail);
    const bodyBudget = resolveModalMaxHeight(this.getTerminalRows()) - fixedChrome;
    const showDetail = hasDetail && bodyBudget >= 2;
    const detailLines = showDetail ? 1 : 0;

    if (count <= this.maxVisible && count + detailLines <= bodyBudget) {
      return {
        visibleCount: this.maxVisible,
        showDetail,
        showScroll: false,
      };
    }

    const showScroll = count > 1 && bodyBudget >= 2 + detailLines;
    const scrollLines = showScroll ? 1 : 0;
    const visibleCount = Math.max(
      1,
      Math.min(this.maxVisible, bodyBudget - detailLines - scrollLines),
    );
    return {
      visibleCount,
      showDetail,
      showScroll: showScroll && count > visibleCount,
    };
  }

  private visibleRange(visibleCount: number): { start: number; end: number } {
    const count = this.filteredItems.length;
    if (count <= visibleCount) return { start: 0, end: count };
    const half = Math.floor(visibleCount / 2);
    const start = Math.max(0, Math.min(this.selectedIndex - half, count - visibleCount));
    return { start, end: start + visibleCount };
  }
}

/** Keyboard shortcut reference overlay opened by F1 or `screen.openHelp()`. */
export class HelpOverlay implements Component {
  private readonly theme: ScreenTheme;
  private readonly copy: ScreenCopy;
  private readonly extraShortcuts: readonly HelpShortcut[];
  private readonly onClose: () => void;
  private readonly getTerminalRows: () => number;
  private scrollOffset = 0;

  constructor(
    theme: ScreenTheme,
    copy: ScreenCopy,
    extraShortcuts: readonly HelpShortcut[],
    onClose: () => void,
    getTerminalRows: () => number,
  ) {
    this.theme = theme;
    this.copy = copy;
    this.extraShortcuts = extraShortcuts;
    this.onClose = onClose;
    this.getTerminalRows = getTerminalRows;
  }

  invalidate(): void {
    // Rebuilt directly on render.
  }

  handleInput(data: string): void {
    if (
      isEscape(data) ||
      isCtrlC(data) ||
      isHelpKey(data) ||
      matchesKey(data, "enter") ||
      data === "q"
    ) {
      this.onClose();
      return;
    }
    if (matchesKey(data, "up") || data === "k") {
      const { maxOffset } = this.layoutMetrics();
      this.scrollOffset = Math.max(0, Math.min(this.scrollOffset, maxOffset) - 1);
      return;
    }
    if (matchesKey(data, "down") || data === "j") {
      const { maxOffset } = this.layoutMetrics();
      this.scrollOffset = Math.min(maxOffset, this.scrollOffset + 1);
    }
  }

  private layoutMetrics(): {
    readonly sections: readonly {
      readonly title: string;
      readonly items: readonly HelpShortcut[];
    }[];
    readonly maxBodyLines: number;
    readonly useSeparators: boolean;
    readonly maxOffset: number;
  } {
    const sections =
      this.extraShortcuts.length > 0
        ? [
            ...this.copy.helpSections,
            { title: this.copy.helpExtraSection, items: this.extraShortcuts },
          ]
        : this.copy.helpSections;
    const maxBodyLines = Math.max(
      1,
      resolveModalMaxHeight(this.getTerminalRows()) - HELP_CHROME_LINES,
    );
    const compactLines = sections.reduce((sum, section) => sum + 1 + section.items.length, 0);
    const expandedLines = compactLines + Math.max(0, sections.length - 1);
    // Drop blank section separators only when doing so avoids scrolling altogether.
    const useSeparators = expandedLines <= maxBodyLines || compactLines > maxBodyLines;
    const totalBodyLines = useSeparators ? expandedLines : compactLines;
    return {
      sections,
      maxBodyLines,
      useSeparators,
      maxOffset: Math.max(0, totalBodyLines - maxBodyLines),
    };
  }

  render(width: number): readonly string[] {
    const safeWidth = Math.max(20, width);
    const innerWidth = Math.max(1, safeWidth - 4);
    const body: string[] = [];
    const { sections, maxBodyLines, useSeparators, maxOffset } = this.layoutMetrics();

    const keyColWidth = Math.min(18, Math.max(12, Math.floor(innerWidth * 0.28)));
    for (let s = 0; s < sections.length; s += 1) {
      const section = sections[s]!;
      if (s > 0 && useSeparators) body.push("");
      body.push(this.theme.bold(sanitizeSingleLine(section.title)));
      for (const item of section.items) {
        const keyText = sanitizeSingleLine(item.keys);
        const keyClipped = truncateToWidth(keyText, keyColWidth, "…");
        const gap = " ".repeat(Math.max(2, keyColWidth - visibleWidth(keyClipped) + 2));
        const desc = sanitizeSingleLine(item.description);
        body.push(`${this.theme.accent(keyClipped)}${gap}${desc}`);
      }
    }

    this.scrollOffset = Math.max(0, Math.min(this.scrollOffset, maxOffset));
    const visibleBody = body.slice(this.scrollOffset, this.scrollOffset + maxBodyLines);

    const lines: string[] = [
      topBorder(safeWidth, this.theme),
      frameLine(
        `${this.theme.bold(this.copy.helpTitle)}  ${this.theme.dim(this.copy.helpSubtitle)}`,
        innerWidth,
        this.theme,
      ),
      midRule(safeWidth, this.theme),
    ];

    for (const row of visibleBody) {
      lines.push(frameLine(row, innerWidth, this.theme));
    }

    lines.push(midRule(safeWidth, this.theme));
    const scrollSuffix =
      maxOffset > 0
        ? `  ${this.scrollOffset + 1}-${this.scrollOffset + visibleBody.length}/${body.length}`
        : "";
    lines.push(
      frameLine(
        this.theme.dim(`${this.copy.helpCloseHint}${scrollSuffix}`),
        innerWidth,
        this.theme,
      ),
    );
    lines.push(bottomBorder(safeWidth, this.theme));
    return lines;
  }
}
