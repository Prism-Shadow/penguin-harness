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
const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";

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
  return `${theme.borderActive("│")} ${clipped}${pad} ${theme.borderActive("│")}`;
}

function topBorder(width: number, theme: ScreenTheme): string {
  const inner = Math.max(0, width - 2);
  return theme.borderActive(`┌${"─".repeat(inner)}┐`);
}

function midRule(width: number, theme: ScreenTheme): string {
  const inner = Math.max(0, width - 2);
  return theme.borderActive(`├${"─".repeat(inner)}┤`);
}

function bottomBorder(width: number, theme: ScreenTheme): string {
  const inner = Math.max(0, width - 2);
  return theme.borderActive(`└${"─".repeat(inner)}┘`);
}

function splitLeftRight(leftStyled: string, rightStyled: string, innerWidth: number): string {
  if (rightStyled.length === 0) return leftStyled;
  const leftW = visibleWidth(leftStyled);
  const rightW = visibleWidth(rightStyled);
  if (leftW + 2 + rightW <= innerWidth) {
    return `${leftStyled}${" ".repeat(innerWidth - leftW - rightW)}${rightStyled}`;
  }
  return `${leftStyled}  ${rightStyled}`;
}

/**
 * Generic filterable picker overlay (used for Ctrl+L model switching and host pickers).
 *
 * Supports live fuzzy filtering (English + CJK), Up/Down/PageUp/PageDown navigation that skips
 * disabled entries whenever actionable entries exist (while still allowing inspection when every
 * entry is disabled), Enter to confirm, Esc/Ctrl+C to cancel, sanitized pastes into the search
 * field, and hardware cursor positioning.
 */
export class PickerOverlay<T = string> implements Component, Focusable {
  private _focused = false;
  private readonly options: PickerOptions<T>;
  private readonly theme: ScreenTheme;
  private readonly copy: ScreenCopy;
  private readonly searchable: boolean;
  private readonly saveHint: string;
  private readonly searchInput: Input | null;
  private filteredItems: readonly PickerItem<T>[];
  private selectedIndex = 0;
  private readonly maxVisible: number;
  private readonly onSelect: (item: PickerItem<T>) => void;
  private readonly onCancel: () => void;
  private readonly getTerminalRows: () => number;
  private pasteSanitizing = false;
  private pendingPasteChunk = "";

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
    this.saveHint = options.saveHint ? sanitizeSingleLine(options.saveHint).trim() : "";
    this.maxVisible = Math.max(3, options.maxVisible ?? 10);
    this.onSelect = callbacks.onSelect;
    this.onCancel = callbacks.onCancel;
    this.getTerminalRows = getTerminalRows;
    this.filteredItems = options.items;
    this.searchInput = this.searchable
      ? new Input({
          prompt: theme.accent("/ "),
          placeholder: sanitizeSingleLine(options.placeholder ?? copy.pickerSearchPlaceholder),
          placeholderStyle: (text) => theme.placeholder(text),
        })
      : null;

    this.selectedIndex = this.pickInitialIndex(options.initialSelectedId);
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
    if (this.searchInput && (this.pasteSanitizing || data.includes(PASTE_START))) {
      this.handleSanitizedSearchPaste(data);
      return;
    }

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
      const chosen = this.selectedActionableItem();
      if (chosen) {
        this.onSelect(chosen);
      }
      return;
    }

    if (matchesKey(data, "ctrl+s")) {
      const chosen = this.canSaveDefault() ? this.selectedActionableItem() : null;
      if (chosen) {
        this.onSelect({ ...chosen, saveDefault: true });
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
    const countText =
      this.options.items.length > 0
        ? this.theme.dim(`${this.filteredItems.length}/${this.options.items.length}`)
        : "";
    lines.push(
      frameLine(
        splitLeftRight(this.theme.bold(title), countText, innerWidth),
        innerWidth,
        this.theme,
      ),
    );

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

    let listShowsScroll = false;

    if (this.options.items.length === 0) {
      const msg = sanitizeSingleLine(this.options.emptyMessage ?? this.copy.pickerEmpty);
      lines.push(frameLine(this.theme.dim(msg), innerWidth, this.theme));
    } else if (this.filteredItems.length === 0) {
      lines.push(frameLine(this.theme.dim(this.copy.pickerNoMatch), innerWidth, this.theme));
    } else {
      const { visibleCount, showDetail, showScroll } = this.resolveListBudget(
        lines.length + PICKER_FOOTER_CHROME_LINES,
      );
      listShowsScroll = showScroll;
      const { start, end } = this.visibleRange(visibleCount);

      // Prepare visible rows first so descriptions align cleanly in a shared secondary column.
      const prepared: Array<{
        readonly item: PickerItem<T>;
        readonly selected: boolean;
        readonly leftStyled: string;
        readonly leftWidth: number;
        readonly descPlain: string;
      }> = [];
      let descRowCount = 0;
      let maxDescLeftWidth = 0;

      for (let i = start; i < end; i += 1) {
        const item = this.filteredItems[i]!;
        const selected = i === this.selectedIndex;
        const prefix = selected
          ? item.disabled
            ? this.theme.dim("› ")
            : this.theme.accentBold("› ")
          : "  ";
        const rawLabel = sanitizeSingleLine(item.label);
        const label = item.disabled
          ? this.theme.dim(rawLabel)
          : selected
            ? this.theme.accentBold(rawLabel)
            : rawLabel;

        const tags: string[] = [];
        if (item.current) tags.push(this.theme.accent(this.copy.pickerCurrent));
        if (item.badge) {
          const cleanBadge = sanitizeSingleLine(item.badge);
          tags.push(item.disabled ? this.theme.warning(cleanBadge) : this.theme.dim(cleanBadge));
        }
        if (item.disabled && !item.badge) {
          tags.push(this.theme.warning(this.copy.pickerUnavailable));
        }
        const tagPart = tags.length > 0 ? `  ${tags.join("  ")}` : "";
        const leftStyled = `${prefix}${label}${tagPart}`;
        const leftWidth = visibleWidth(leftStyled);
        const descPlain = item.description ? sanitizeSingleLine(item.description) : "";
        if (descPlain.length > 0) {
          descRowCount += 1;
          if (leftWidth > maxDescLeftWidth) maxDescLeftWidth = leftWidth;
        }
        prepared.push({ item, selected, leftStyled, leftWidth, descPlain });
      }

      const alignedDescCol =
        descRowCount >= 2 ? Math.min(maxDescLeftWidth, Math.floor(innerWidth * 0.62)) : 0;

      for (const row of prepared) {
        let rowContent = row.leftStyled;
        if (row.descPlain.length > 0) {
          const gapWidth = alignedDescCol > 0 ? Math.max(2, alignedDescCol - row.leftWidth + 2) : 2;
          rowContent = `${row.leftStyled}${" ".repeat(gapWidth)}${this.theme.dim(row.descPlain)}`;
        }
        lines.push(frameLine(rowContent, innerWidth, this.theme));

        if (row.selected && row.item.detail && showDetail) {
          lines.push(
            frameLine(
              `    ${this.theme.dim(sanitizeSingleLine(row.item.detail))}`,
              innerWidth,
              this.theme,
            ),
          );
        }
      }

      if (showScroll) {
        const upMark = start > 0 ? "↑ " : "";
        const downMark = end < this.filteredItems.length ? " ↓" : "";
        const scrollText = `${upMark}${this.selectedIndex + 1}/${this.filteredItems.length}${downMark}`;
        lines.push(frameLine(this.theme.dim(scrollText), innerWidth, this.theme));
      }
    }

    lines.push(midRule(safeWidth, this.theme));
    lines.push(
      frameLine(this.renderFooterHints(innerWidth, listShowsScroll), innerWidth, this.theme),
    );
    lines.push(bottomBorder(safeWidth, this.theme));
    return lines;
  }

  private selectedActionableItem(): PickerItem<T> | null {
    const chosen = this.filteredItems[this.selectedIndex];
    return chosen && !chosen.disabled ? chosen : null;
  }

  private canSaveDefault(): boolean {
    return this.saveHint.length > 0 && this.selectedActionableItem() !== null;
  }

  private formatSaveTip(): string {
    if (!this.canSaveDefault()) return "";
    return /^ctrl\+s\b/i.test(this.saveHint)
      ? this.saveHint.replace(/^ctrl\+s/i, "Ctrl+S")
      : `Ctrl+S ${this.saveHint}`;
  }

  private renderFooterHints(innerWidth: number, showScroll: boolean): string {
    const core = this.copy.pickerHints;
    const saveTip = this.formatSaveTip();
    const extra = showScroll
      ? "PgUp/PgDn"
      : this.searchable
        ? this.copy.locale === "zh"
          ? "输入筛选"
          : "Type to filter"
        : "";
    if (saveTip.length > 0) {
      const combined = `${core}   ${saveTip}`;
      if (extra.length > 0 && visibleWidth(combined) + 2 + visibleWidth(extra) <= innerWidth) {
        return splitLeftRight(this.theme.dim(combined), this.theme.dim(extra), innerWidth);
      }
      if (visibleWidth(core) + 2 + visibleWidth(saveTip) <= innerWidth) {
        return splitLeftRight(this.theme.dim(core), this.theme.dim(saveTip), innerWidth);
      }
      const compact =
        this.copy.locale === "zh"
          ? `Enter 选择  ${saveTip}  Esc 取消`
          : `Enter select  ${saveTip}  Esc cancel`;
      if (visibleWidth(compact) <= innerWidth) {
        return this.theme.dim(compact);
      }
      const short = `Enter  ${saveTip}  Esc`;
      if (visibleWidth(short) <= innerWidth) {
        return this.theme.dim(short);
      }
      return this.theme.dim(saveTip);
    }
    if (extra.length > 0 && visibleWidth(core) + 2 + visibleWidth(extra) <= innerWidth) {
      return splitLeftRight(this.theme.dim(core), this.theme.dim(extra), innerWidth);
    }
    return this.theme.dim(core);
  }

  private handleSanitizedSearchPaste(data: string): void {
    let remaining = data;
    if (!this.pasteSanitizing) {
      const startIdx = remaining.indexOf(PASTE_START);
      if (startIdx > 0) {
        this.handleInput(remaining.slice(0, startIdx));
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

    const clean = sanitizeSingleLine(rawContent);
    if (this.searchInput && clean.length > 0) {
      const before = this.searchInput.getValue();
      this.searchInput.handleInput(`${PASTE_START}${clean}${PASTE_END}`);
      const after = this.searchInput.getValue();
      if (after !== before) {
        this.applyFilter(after);
      }
    }
    if (trailing.length > 0) {
      this.handleInput(trailing);
    }
  }

  private hasActionableItems(): boolean {
    return this.filteredItems.some((item) => !item.disabled);
  }

  private pickInitialIndex(initialSelectedId?: string): number {
    if (this.filteredItems.length === 0) return 0;
    const anyActionable = this.hasActionableItems();
    if (initialSelectedId !== undefined) {
      const idx = this.filteredItems.findIndex((item) => item.id === initialSelectedId);
      if (idx >= 0 && (!anyActionable || !this.filteredItems[idx]!.disabled)) {
        return idx;
      }
    }
    const currentIdx = this.filteredItems.findIndex(
      (item) => item.current && (!anyActionable || !item.disabled),
    );
    if (currentIdx >= 0) return currentIdx;
    if (anyActionable) {
      const firstActionable = this.filteredItems.findIndex((item) => !item.disabled);
      if (firstActionable >= 0) return firstActionable;
    }
    return 0;
  }

  private moveSelection(delta: number): void {
    const count = this.filteredItems.length;
    if (count === 0) return;

    if (!this.hasActionableItems()) {
      // Every visible item is disabled: keep navigation working for inspection without looping.
      if (delta === -1) {
        this.selectedIndex = (this.selectedIndex - 1 + count) % count;
      } else if (delta === 1) {
        this.selectedIndex = (this.selectedIndex + 1) % count;
      } else {
        this.selectedIndex = Math.max(0, Math.min(count - 1, this.selectedIndex + delta));
      }
      return;
    }

    if (delta === -1 || delta === 1) {
      for (let step = 1; step <= count; step += 1) {
        const candidate = (this.selectedIndex + delta * step + count) % count;
        if (!this.filteredItems[candidate]!.disabled) {
          this.selectedIndex = candidate;
          return;
        }
      }
      return;
    }

    const target = Math.max(0, Math.min(count - 1, this.selectedIndex + delta));
    const dir = delta > 0 ? 1 : -1;
    for (let i = target; i >= 0 && i < count; i += dir) {
      if (!this.filteredItems[i]!.disabled) {
        this.selectedIndex = i;
        return;
      }
    }
    for (let i = target - dir; i >= 0 && i < count; i -= dir) {
      if (!this.filteredItems[i]!.disabled) {
        this.selectedIndex = i;
        return;
      }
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
    this.selectedIndex = this.pickInitialIndex();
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
      return;
    }
    if (matchesKey(data, "pageUp")) {
      const { maxBodyLines, maxOffset } = this.layoutMetrics();
      this.scrollOffset = Math.max(0, Math.min(this.scrollOffset, maxOffset) - maxBodyLines);
      return;
    }
    if (matchesKey(data, "pageDown")) {
      const { maxBodyLines, maxOffset } = this.layoutMetrics();
      this.scrollOffset = Math.min(maxOffset, this.scrollOffset + maxBodyLines);
      return;
    }
    if (matchesKey(data, "home")) {
      this.scrollOffset = 0;
      return;
    }
    if (matchesKey(data, "end")) {
      const { maxOffset } = this.layoutMetrics();
      this.scrollOffset = maxOffset;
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

    let longestKeyWidth = 0;
    for (const section of sections) {
      for (const item of section.items) {
        const w = visibleWidth(sanitizeSingleLine(item.keys));
        if (w > longestKeyWidth) longestKeyWidth = w;
      }
    }
    const maxKeyCol = Math.min(20, Math.max(10, Math.floor(innerWidth * 0.34)));
    const keyColWidth = Math.max(10, Math.min(maxKeyCol, longestKeyWidth));

    for (let s = 0; s < sections.length; s += 1) {
      const section = sections[s]!;
      if (s > 0 && useSeparators) body.push("");
      body.push(this.theme.bold(sanitizeSingleLine(section.title)));
      for (const item of section.items) {
        const keyText = sanitizeSingleLine(item.keys);
        const keyClipped = truncateToWidth(keyText, keyColWidth, "…");
        const gap = " ".repeat(Math.max(2, keyColWidth - visibleWidth(keyClipped) + 2));
        const desc = sanitizeSingleLine(item.description);
        body.push(`  ${this.theme.accent(keyClipped)}${gap}${desc}`);
      }
    }

    this.scrollOffset = Math.max(0, Math.min(this.scrollOffset, maxOffset));
    const visibleBody = body.slice(this.scrollOffset, this.scrollOffset + maxBodyLines);

    const lines: string[] = [
      topBorder(safeWidth, this.theme),
      frameLine(
        splitLeftRight(
          this.theme.bold(this.copy.helpTitle),
          this.theme.dim(this.copy.helpSubtitle),
          innerWidth,
        ),
        innerWidth,
        this.theme,
      ),
      midRule(safeWidth, this.theme),
    ];

    for (const row of visibleBody) {
      lines.push(frameLine(row, innerWidth, this.theme));
    }

    lines.push(midRule(safeWidth, this.theme));
    lines.push(
      frameLine(
        this.renderFooterHints(innerWidth, maxOffset > 0, visibleBody.length, body.length),
        innerWidth,
        this.theme,
      ),
    );
    lines.push(bottomBorder(safeWidth, this.theme));
    return lines;
  }

  private renderFooterHints(
    innerWidth: number,
    scrollable: boolean,
    visibleCount: number,
    totalCount: number,
  ): string {
    if (!scrollable) {
      return this.theme.dim(this.copy.helpCloseHint);
    }
    const range = `${this.scrollOffset + 1}-${this.scrollOffset + visibleCount}/${totalCount}`;
    const scrollHint = this.copy.locale === "zh" ? "上下滚动" : "Up/Down scroll";
    const fullLeft = `${scrollHint}  ${this.copy.helpCloseHint}`;
    if (visibleWidth(fullLeft) + 2 + visibleWidth(range) <= innerWidth) {
      return splitLeftRight(this.theme.dim(fullLeft), this.theme.dim(range), innerWidth);
    }
    return splitLeftRight(
      this.theme.dim(this.copy.helpCloseHint),
      this.theme.dim(range),
      innerWidth,
    );
  }
}
