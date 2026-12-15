import {
  Input,
  fuzzyFilter,
  matchesKey,
  sliceByColumn,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
  type Component,
  type Focusable,
} from "@earendil-works/pi-tui";
import type { ScreenCopy } from "./copy.js";
import { isCtrlC, isEscape, isHelpKey } from "./keys.js";
import { sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import type { HelpShortcut, PickerItem, PickerOptions } from "./types.js";

const PANEL_MAX_HEIGHT_PERCENT = 80;
const PANEL_BOTTOM_MARGIN = 1;
const HELP_CHROME_WITH_SPACERS = 6;
const HELP_CHROME_COMPACT = 4;
const HELP_SPACER_MIN_HEIGHT = 12;
const HELP_MIN_DESC_WIDTH = 16;
const PICKER_BASE_CHROME_NO_SEARCH = 4;
const MAX_WRAPPED_DETAIL_LINES = 3;
const MAX_DETAIL_WRAP_PROBES = 64;
const MAX_WIDTH_CACHE_ENTRIES = 8;
const MIN_OPTIONS_FOR_EXTRA_DETAIL = 4;
const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";
const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

interface PreparedPickerItem {
  readonly rawLabel: string;
  readonly descPlain: string;
  readonly detailPlain: string;
  readonly badgePlain: string;
  readonly leftWidth: number;
  readonly detailWidth: number;
}

interface PickerLayoutBudget {
  readonly subtitleLines: readonly string[];
  readonly listSlotCount: number;
  readonly visibleCount: number;
  readonly reserveScrollSlot: boolean;
  readonly showScroll: boolean;
  readonly detailSeparator: boolean;
  readonly detailSlotCount: number;
  readonly detailIndent: string;
  readonly detailWidth: number;
  readonly useSpacers: boolean;
}

/**
 * Resolve the vertical line budget available to a bottom-anchored full-width panel overlay.
 * Mirrors `BOTTOM_PANEL_OVERLAY_OPTIONS` (`maxHeight: "80%"`, `margin: { bottom: 1 }`)
 * in `screen/index.ts`, leaving one row below for the session footer.
 */
function resolvePanelMaxHeight(terminalRows: number): number {
  const rows = Math.max(1, Math.floor(terminalRows));
  const availHeight = Math.max(1, rows - PANEL_BOTTOM_MARGIN);
  const maxHeight = Math.floor((rows * PANEL_MAX_HEIGHT_PERCENT) / 100);
  return Math.max(1, Math.min(maxHeight, availHeight));
}

function horizontalRule(width: number, theme: ScreenTheme): string {
  return theme.borderActive("─".repeat(Math.max(1, width)));
}

function panelInset(width: number): { readonly inset: string; readonly innerWidth: number } {
  const inset = width >= 8 ? "  " : "";
  return { inset, innerWidth: Math.max(1, width - inset.length * 2) };
}

function truncateBounded(
  text: string,
  maxWidth: number,
  ellipsis: string,
  colorEnabled: boolean,
): string {
  if (maxWidth <= 0) return "";
  if (visibleWidth(text) <= maxWidth) return text;
  if (!colorEnabled) {
    const ellipsisWidth = visibleWidth(ellipsis);
    if (ellipsisWidth === 0) return sliceByColumn(text, 0, maxWidth, true);
    if (maxWidth <= ellipsisWidth) return sliceByColumn(ellipsis, 0, maxWidth, true);
    return `${sliceByColumn(text, 0, maxWidth - ellipsisWidth, true)}${ellipsis}`;
  }
  return truncateToWidth(text, maxWidth, ellipsis);
}

function clipMiddlePlain(text: string, maxWidth: number, ellipsis = "…"): string {
  if (visibleWidth(text) <= maxWidth) return text;
  const ellipsisWidth = visibleWidth(ellipsis);
  if (ellipsisWidth >= maxWidth) {
    return sliceByColumn(ellipsis, 0, maxWidth, true);
  }

  const budget = maxWidth - ellipsisWidth;
  const targetTail = Math.ceil(budget / 2);
  const segments = [...graphemeSegmenter.segment(text)];

  let tailStartSeg = segments.length;
  let tailWidth = 0;
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const w = visibleWidth(segments[i]!.segment);
    if (tailWidth + w > targetTail) break;
    tailWidth += w;
    tailStartSeg = i;
  }

  const headBudget = budget - tailWidth;
  let headEndSeg = 0;
  let headWidth = 0;
  for (let i = 0; i < tailStartSeg; i += 1) {
    const w = visibleWidth(segments[i]!.segment);
    if (headWidth + w > headBudget) break;
    headWidth += w;
    headEndSeg = i + 1;
  }

  let remaining = budget - headWidth - tailWidth;
  while (tailStartSeg > headEndSeg && remaining > 0) {
    const w = visibleWidth(segments[tailStartSeg - 1]!.segment);
    if (w > remaining) break;
    tailStartSeg -= 1;
    tailWidth += w;
    remaining -= w;
  }

  const headEndIdx = headEndSeg < segments.length ? segments[headEndSeg]!.index : text.length;
  const tailStartIdx = tailStartSeg < segments.length ? segments[tailStartSeg]!.index : text.length;
  return `${text.slice(0, headEndIdx)}${ellipsis}${text.slice(tailStartIdx)}`;
}

function panelLine(
  content: string,
  inset: string,
  innerWidth: number,
  colorEnabled = true,
): string {
  const clipped = truncateBounded(content, innerWidth, "…", colorEnabled);
  return `${inset}${clipped}`;
}

function wrapPlainLines(text: string, width: number, colorEnabled = true): string[] {
  if (text.length === 0) return [];
  const safeWidth = Math.max(1, width);
  return wrapTextWithAnsi(text, safeWidth).map((line) =>
    visibleWidth(line) > safeWidth ? truncateBounded(line, safeWidth, "", colorEnabled) : line,
  );
}

function capWrappedLines(
  lines: readonly string[],
  maxLines: number,
  width: number,
  colorEnabled = true,
): string[] {
  if (maxLines <= 0 || lines.length === 0) return [];
  if (lines.length <= maxLines) return [...lines];
  const kept = lines.slice(0, maxLines - 1);
  const remainder = lines.slice(maxLines - 1).join(" ");
  kept.push(truncateBounded(remainder, Math.max(1, width), "…", colorEnabled));
  return kept;
}

function splitLeftRight(
  leftStyled: string,
  rightStyled: string,
  innerWidth: number,
  colorEnabled = true,
): string {
  if (rightStyled.length === 0) return truncateBounded(leftStyled, innerWidth, "…", colorEnabled);
  const rightW = visibleWidth(rightStyled);
  if (rightW >= innerWidth) return truncateBounded(rightStyled, innerWidth, "…", colorEnabled);
  const maxLeftW = innerWidth - rightW - 2;
  if (maxLeftW <= 0) return truncateBounded(leftStyled, innerWidth, "…", colorEnabled);
  const leftClipped =
    visibleWidth(leftStyled) > maxLeftW
      ? truncateBounded(leftStyled, maxLeftW, "…", colorEnabled)
      : leftStyled;
  const leftW = visibleWidth(leftClipped);
  return `${leftClipped}${" ".repeat(Math.max(2, innerWidth - leftW - rightW))}${rightStyled}`;
}

function setBoundedCache<K, V>(cache: Map<K, V>, key: K, value: V): void {
  if (cache.size >= MAX_WIDTH_CACHE_ENTRIES && !cache.has(key)) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

/**
 * Generic filterable bottom-anchored picker panel (used for Ctrl+L model switching and host pickers).
 *
 * Renders full terminal width with simple top/bottom cyan dividers (no side walls or middle
 * borders), wrapped CJK-safe subtitles, live fuzzy filtering (English + CJK), Up/Down/PageUp/
 * PageDown navigation that skips disabled entries whenever actionable entries exist (while still
 * allowing inspection when every entry is disabled), Enter to confirm, Ctrl+S save-default when
 * enabled, Esc/Ctrl+C to cancel, sanitized pastes into the search field, and hardware cursor
 * positioning.
 */
export class PickerOverlay<T = string> implements Component, Focusable {
  readonly capturesViewportInput = true;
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
  private readonly getTerminalColumns: () => number;
  private readonly cleanSubtitle: string;
  private readonly itemMeta: ReadonlyMap<PickerItem<T>, PreparedPickerItem>;
  private readonly totalDescCount: number;
  private readonly maxDescLeftWidth: number;
  private readonly maxDetailPlainWidth: number;
  private readonly detailCandidates: readonly {
    readonly detailPlain: string;
    readonly detailWidth: number;
  }[];
  private readonly maxDetailLinesCache = new Map<number, number>();
  private readonly subtitleWrapCache = new Map<number, readonly string[]>();
  private lastRenderWidth: number | null = null;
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
    getTerminalColumns: () => number = () => 80,
  ) {
    this.options = options;
    this.theme = theme;
    this.copy = copy;
    this.searchable = options.searchable !== false;
    this.saveHint = options.saveHint ? sanitizeSingleLine(options.saveHint).trim() : "";
    this.cleanSubtitle = options.subtitle ? sanitizeSingleLine(options.subtitle) : "";
    this.maxVisible = Math.max(3, options.maxVisible ?? 10);
    this.onSelect = callbacks.onSelect;
    this.onCancel = callbacks.onCancel;
    this.getTerminalRows = getTerminalRows;
    this.getTerminalColumns = getTerminalColumns;
    this.filteredItems = options.items;

    const itemMeta = new Map<PickerItem<T>, PreparedPickerItem>();
    const currentWidth = visibleWidth(copy.pickerCurrent);
    const unavailableWidth = visibleWidth(copy.pickerUnavailable);
    let totalDescCount = 0;
    let maxDescLeftWidth = 0;
    let maxDetailPlainWidth = 0;
    const detailCandidates: Array<{ readonly detailPlain: string; readonly detailWidth: number }> =
      [];

    for (const item of options.items) {
      const rawLabel = sanitizeSingleLine(item.label);
      const descPlain = item.description ? sanitizeSingleLine(item.description) : "";
      const detailPlain = item.detail ? sanitizeSingleLine(item.detail) : "";
      const badgePlain = item.badge ? sanitizeSingleLine(item.badge) : "";

      let leftWidth = 0;
      if (descPlain.length > 0) {
        let tagWidth = 0;
        let tagCount = 0;
        if (item.current) {
          tagWidth += currentWidth;
          tagCount += 1;
        }
        if (badgePlain.length > 0) {
          tagWidth += visibleWidth(badgePlain);
          tagCount += 1;
        } else if (item.disabled) {
          tagWidth += unavailableWidth;
          tagCount += 1;
        }
        const tagPartWidth = tagCount > 0 ? 2 + tagWidth + (tagCount - 1) * 2 : 0;
        leftWidth = 2 + visibleWidth(rawLabel) + tagPartWidth;
        totalDescCount += 1;
        if (leftWidth > maxDescLeftWidth) maxDescLeftWidth = leftWidth;
      }

      const detailWidth = detailPlain.length > 0 ? visibleWidth(detailPlain) : 0;
      if (detailWidth > 0) {
        if (detailWidth > maxDetailPlainWidth) maxDetailPlainWidth = detailWidth;
        detailCandidates.push({ detailPlain, detailWidth });
      }

      itemMeta.set(item, {
        rawLabel,
        descPlain,
        detailPlain,
        badgePlain,
        leftWidth,
        detailWidth,
      });
    }

    if (detailCandidates.length > 1) {
      detailCandidates.sort((a, b) => b.detailWidth - a.detailWidth);
    }

    this.itemMeta = itemMeta;
    this.totalDescCount = totalDescCount;
    this.maxDescLeftWidth = maxDescLeftWidth;
    this.maxDetailPlainWidth = maxDetailPlainWidth;
    this.detailCandidates =
      detailCandidates.length > MAX_DETAIL_WRAP_PROBES
        ? detailCandidates.slice(0, MAX_DETAIL_WRAP_PROBES)
        : detailCandidates;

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
    const safeWidth = Math.max(1, Math.floor(width));
    this.lastRenderWidth = safeWidth;
    const { inset, innerWidth } = panelInset(safeWidth);
    const colorEnabled = this.theme.colorEnabled;
    const budget = this.resolveLayoutBudget(safeWidth);
    const lines: string[] = [];

    lines.push(horizontalRule(safeWidth, this.theme));

    const title = sanitizeSingleLine(this.options.title);
    const countText =
      !budget.showScroll && this.filteredItems.length > 0
        ? this.theme.dim(`${this.selectedIndex + 1}/${this.filteredItems.length}`)
        : "";
    lines.push(
      panelLine(
        splitLeftRight(this.theme.bold(title), countText, innerWidth, colorEnabled),
        inset,
        innerWidth,
        colorEnabled,
      ),
    );

    for (const subLine of budget.subtitleLines) {
      lines.push(panelLine(this.theme.dim(subLine), inset, innerWidth, colorEnabled));
    }

    if (this.searchInput) {
      const inputLines = this.searchInput.render(innerWidth);
      for (const inputLine of inputLines) {
        lines.push(
          visibleWidth(inputLine) <= innerWidth
            ? `${inset}${inputLine}`
            : panelLine(inputLine, inset, innerWidth, colorEnabled),
        );
      }
    }

    if (budget.useSpacers) {
      lines.push("");
    }

    if (this.options.items.length === 0) {
      const msg = sanitizeSingleLine(this.options.emptyMessage ?? this.copy.pickerEmpty);
      lines.push(panelLine(this.theme.dim(msg), inset, innerWidth, colorEnabled));
    } else if (this.filteredItems.length === 0) {
      lines.push(
        panelLine(this.theme.dim(this.copy.pickerNoMatch), inset, innerWidth, colorEnabled),
      );
      for (let i = 1; i < budget.listSlotCount; i += 1) {
        lines.push("");
      }
    } else {
      const { start, end } = this.visibleRange(budget.visibleCount);
      const alignedDescCol =
        this.totalDescCount >= 2
          ? Math.min(this.maxDescLeftWidth, Math.floor(innerWidth * 0.62))
          : 0;

      for (let i = start; i < end; i += 1) {
        const item = this.filteredItems[i]!;
        const meta = this.itemMeta.get(item);
        const selected = i === this.selectedIndex;
        const prefix = selected
          ? item.disabled
            ? this.theme.dim("› ")
            : this.theme.accentBold("› ")
          : "  ";
        const rawLabel = meta ? meta.rawLabel : sanitizeSingleLine(item.label);
        const label = item.disabled
          ? this.theme.dim(rawLabel)
          : selected
            ? this.theme.accentBold(rawLabel)
            : rawLabel;

        const tags: string[] = [];
        if (item.current) tags.push(this.theme.accent(this.copy.pickerCurrent));
        const cleanBadge = meta
          ? meta.badgePlain
          : item.badge
            ? sanitizeSingleLine(item.badge)
            : "";
        if (cleanBadge.length > 0) {
          tags.push(item.disabled ? this.theme.warning(cleanBadge) : this.theme.dim(cleanBadge));
        } else if (item.disabled) {
          tags.push(this.theme.warning(this.copy.pickerUnavailable));
        }
        const tagPart = tags.length > 0 ? `  ${tags.join("  ")}` : "";
        const leftStyled = `${prefix}${label}${tagPart}`;
        const descPlain = meta
          ? meta.descPlain
          : item.description
            ? sanitizeSingleLine(item.description)
            : "";

        let rowContent = leftStyled;
        if (descPlain.length > 0) {
          const leftWidth = meta ? meta.leftWidth : visibleWidth(leftStyled);
          const gapWidth = alignedDescCol > 0 ? Math.max(2, alignedDescCol - leftWidth + 2) : 2;
          const descMaxWidth = innerWidth - leftWidth - gapWidth;
          if (descMaxWidth > 0) {
            const descClipped = clipMiddlePlain(descPlain, descMaxWidth, "…");
            rowContent = `${leftStyled}${" ".repeat(gapWidth)}${this.theme.dim(descClipped)}`;
          }
        }
        lines.push(panelLine(rowContent, inset, innerWidth, colorEnabled));
      }

      const renderedCount = end - start;
      for (let i = renderedCount; i < budget.listSlotCount; i += 1) {
        lines.push("");
      }
    }

    if (budget.reserveScrollSlot) {
      if (budget.showScroll) {
        const { start, end } = this.visibleRange(budget.visibleCount);
        const upMark = start > 0 ? "↑ " : "";
        const downMark = end < this.filteredItems.length ? " ↓" : "";
        const scrollText = `  ${upMark}${this.selectedIndex + 1}/${this.filteredItems.length}${downMark}`;
        lines.push(panelLine(this.theme.dim(scrollText), inset, innerWidth, colorEnabled));
      } else {
        lines.push("");
      }
    }

    if (budget.detailSeparator) {
      lines.push("");
    }

    if (budget.detailSlotCount > 0) {
      const selectedItem =
        this.filteredItems.length > 0 ? this.filteredItems[this.selectedIndex] : undefined;
      const selectedDetail = selectedItem
        ? (this.itemMeta.get(selectedItem)?.detailPlain ??
          (selectedItem.detail ? sanitizeSingleLine(selectedItem.detail) : ""))
        : "";
      const detailLines =
        selectedDetail.length > 0
          ? capWrappedLines(
              wrapPlainLines(selectedDetail, budget.detailWidth, colorEnabled),
              budget.detailSlotCount,
              budget.detailWidth,
              colorEnabled,
            )
          : [];
      for (let i = 0; i < budget.detailSlotCount; i += 1) {
        const detailLine = detailLines[i];
        lines.push(
          detailLine !== undefined && detailLine.length > 0
            ? panelLine(
                `${budget.detailIndent}${this.theme.dim(detailLine)}`,
                inset,
                innerWidth,
                colorEnabled,
              )
            : "",
        );
      }
    }

    if (budget.useSpacers) {
      lines.push("");
    }

    lines.push(
      panelLine(
        this.renderFooterHints(innerWidth, budget.showScroll),
        inset,
        innerWidth,
        colorEnabled,
      ),
    );
    lines.push(horizontalRule(safeWidth, this.theme));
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
    const colorEnabled = this.theme.colorEnabled;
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
        return splitLeftRight(
          this.theme.dim(combined),
          this.theme.dim(extra),
          innerWidth,
          colorEnabled,
        );
      }
      if (visibleWidth(core) + 2 + visibleWidth(saveTip) <= innerWidth) {
        return splitLeftRight(
          this.theme.dim(core),
          this.theme.dim(saveTip),
          innerWidth,
          colorEnabled,
        );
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
      return splitLeftRight(this.theme.dim(core), this.theme.dim(extra), innerWidth, colorEnabled);
    }
    if (visibleWidth(core) <= innerWidth) {
      return this.theme.dim(core);
    }
    const compact = this.copy.locale === "zh" ? "Enter 选择  Esc 取消" : "Enter select  Esc cancel";
    return this.theme.dim(compact);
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

  private activeWidth(): number {
    return Math.max(1, Math.floor(this.lastRenderWidth ?? this.getTerminalColumns()));
  }

  private pageStep(): number {
    return this.resolveLayoutBudget(this.activeWidth()).listSlotCount;
  }

  private resolveWrappedSubtitle(innerWidth: number): readonly string[] {
    if (this.cleanSubtitle.length === 0) return [];
    const cached = this.subtitleWrapCache.get(innerWidth);
    if (cached !== undefined) return cached;
    const wrapped = wrapPlainLines(this.cleanSubtitle, innerWidth, this.theme.colorEnabled);
    setBoundedCache(this.subtitleWrapCache, innerWidth, wrapped);
    return wrapped;
  }

  private resolveMaxDetailLines(detailWidth: number): number {
    if (this.maxDetailPlainWidth === 0) return 0;
    if (this.maxDetailPlainWidth <= detailWidth) return 1;
    const cached = this.maxDetailLinesCache.get(detailWidth);
    if (cached !== undefined) return cached;

    let maxLines = 1;
    for (const candidate of this.detailCandidates) {
      if (candidate.detailWidth <= detailWidth) break;
      const wrappedCount = wrapPlainLines(candidate.detailPlain, detailWidth, false).length;
      if (wrappedCount > maxLines) {
        maxLines = Math.min(MAX_WRAPPED_DETAIL_LINES, wrappedCount);
        if (maxLines >= MAX_WRAPPED_DETAIL_LINES) break;
      }
    }

    setBoundedCache(this.maxDetailLinesCache, detailWidth, maxLines);
    return maxLines;
  }

  private resolveLayoutBudget(width: number): PickerLayoutBudget {
    const { innerWidth } = panelInset(width);
    const colorEnabled = this.theme.colorEnabled;
    const maxHeight = resolvePanelMaxHeight(this.getTerminalRows());
    const baseChrome = PICKER_BASE_CHROME_NO_SEARCH + (this.searchInput ? 1 : 0);

    const wrappedSubtitle = this.resolveWrappedSubtitle(innerWidth);
    const maxSubtitleLines = Math.max(0, maxHeight - (baseChrome + 1));
    const subtitleLines = capWrappedLines(
      wrappedSubtitle,
      maxSubtitleLines,
      innerWidth,
      colorEnabled,
    );

    const rawBodyBudget = Math.max(1, maxHeight - baseChrome - subtitleLines.length);
    const totalCount = this.options.items.length;
    const detailIndent = innerWidth >= 6 ? "  " : "";
    const detailWidth = Math.max(1, innerWidth - detailIndent.length);

    if (totalCount === 0) {
      return {
        subtitleLines,
        listSlotCount: 1,
        visibleCount: 1,
        reserveScrollSlot: false,
        showScroll: false,
        detailSeparator: false,
        detailSlotCount: 0,
        detailIndent,
        detailWidth,
        useSpacers: rawBodyBudget >= 3,
      };
    }

    const maxDetailLines = this.resolveMaxDetailLines(detailWidth);
    const minDetail = maxDetailLines > 0 ? 1 : 0;

    // Budget panel geometry from the full item set (never from selection or active filter)
    // so top dividers, search input, option rows, detail region, and hints never jump.
    if (totalCount <= this.maxVisible && totalCount + minDetail <= rawBodyBudget) {
      const detailSlotCount = Math.min(maxDetailLines, rawBodyBudget - totalCount);
      const remaining = rawBodyBudget - totalCount - detailSlotCount;
      const useSpacers = remaining >= 2;
      const detailSeparator = useSpacers && detailSlotCount > 0 && remaining >= 3;
      return {
        subtitleLines,
        listSlotCount: totalCount,
        visibleCount: this.maxVisible,
        reserveScrollSlot: false,
        showScroll: false,
        detailSeparator,
        detailSlotCount,
        detailIndent,
        detailWidth,
        useSpacers,
      };
    }

    // Scrollable or tight viewport: keep spacers only when at least 3 rows still remain visible.
    const minWithSpacers = Math.min(totalCount, 3) + minDetail + (totalCount > 1 ? 1 : 0) + 2;
    const useSpacers = rawBodyBudget >= minWithSpacers;
    const bodyBudget = rawBodyBudget - (useSpacers ? 2 : 0);
    const showDetail = maxDetailLines > 0 && bodyBudget >= 2;
    const baseDetailCount = showDetail ? 1 : 0;
    const canReserveScroll = totalCount > 1 && bodyBudget >= 2 + baseDetailCount;
    const scrollCount = canReserveScroll ? 1 : 0;
    const availForOptionsAndExtraDetail = Math.max(1, bodyBudget - baseDetailCount - scrollCount);
    const extraDetail =
      showDetail && maxDetailLines > 1
        ? Math.min(
            maxDetailLines - 1,
            Math.max(
              0,
              availForOptionsAndExtraDetail - Math.min(totalCount, MIN_OPTIONS_FOR_EXTRA_DETAIL),
            ),
          )
        : 0;
    const detailSlotCount = baseDetailCount + extraDetail;
    const visibleCount = Math.max(
      1,
      Math.min(this.maxVisible, availForOptionsAndExtraDetail - extraDetail),
    );
    const listSlotCount = Math.min(totalCount, visibleCount);
    const reserveScrollSlot = canReserveScroll && totalCount > listSlotCount;

    return {
      subtitleLines,
      listSlotCount,
      visibleCount,
      reserveScrollSlot,
      showScroll: reserveScrollSlot && this.filteredItems.length > listSlotCount,
      detailSeparator: false,
      detailSlotCount,
      detailIndent,
      detailWidth,
      useSpacers,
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

/** Keyboard shortcut and metrics reference bottom panel opened by F1 or `screen.openHelp()`. */
export class HelpOverlay implements Component {
  readonly capturesViewportInput = true;
  private readonly theme: ScreenTheme;
  private readonly copy: ScreenCopy;
  private readonly extraShortcuts: readonly HelpShortcut[];
  private readonly onClose: () => void;
  private readonly getTerminalRows: () => number;
  private readonly getTerminalColumns: () => number;
  private lastRenderWidth: number | null = null;
  private cachedWidth: number | null = null;
  private cachedSectionBlocks: readonly (readonly string[])[] | null = null;
  private scrollOffset = 0;

  constructor(
    theme: ScreenTheme,
    copy: ScreenCopy,
    extraShortcuts: readonly HelpShortcut[],
    onClose: () => void,
    getTerminalRows: () => number,
    getTerminalColumns: () => number = () => 80,
  ) {
    this.theme = theme;
    this.copy = copy;
    this.extraShortcuts = extraShortcuts;
    this.onClose = onClose;
    this.getTerminalRows = getTerminalRows;
    this.getTerminalColumns = getTerminalColumns;
  }

  invalidate(): void {
    this.cachedWidth = null;
    this.cachedSectionBlocks = null;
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
      this.scrollOffset = Math.min(maxOffset, Math.min(this.scrollOffset, maxOffset) + 1);
      return;
    }
    if (matchesKey(data, "pageUp")) {
      const { maxBodyLines, maxOffset } = this.layoutMetrics();
      this.scrollOffset = Math.max(0, Math.min(this.scrollOffset, maxOffset) - maxBodyLines);
      return;
    }
    if (matchesKey(data, "pageDown")) {
      const { maxBodyLines, maxOffset } = this.layoutMetrics();
      this.scrollOffset = Math.min(
        maxOffset,
        Math.min(this.scrollOffset, maxOffset) + maxBodyLines,
      );
      return;
    }
    if (matchesKey(data, "home")) {
      this.scrollOffset = 0;
      return;
    }
    if (matchesKey(data, "end")) {
      this.scrollOffset = Number.MAX_SAFE_INTEGER;
    }
  }

  private activeWidth(): number {
    return Math.max(1, Math.floor(this.lastRenderWidth ?? this.getTerminalColumns()));
  }

  private resolveSectionBlocks(width: number): readonly (readonly string[])[] {
    const safeWidth = Math.max(1, Math.floor(width));
    if (this.cachedWidth === safeWidth && this.cachedSectionBlocks !== null) {
      return this.cachedSectionBlocks;
    }

    const { innerWidth } = panelInset(safeWidth);
    const colorEnabled = this.theme.colorEnabled;
    const sections =
      this.extraShortcuts.length > 0
        ? [
            ...this.copy.helpSections,
            { title: this.copy.helpExtraSection, items: this.extraShortcuts },
          ]
        : this.copy.helpSections;

    const leadIndent = innerWidth >= 8 ? "  " : "";
    const maxKeyCol = Math.min(20, Math.max(10, Math.floor(innerWidth * 0.34)));
    let longestFittingKeyWidth = 0;
    for (const section of sections) {
      for (const item of section.items) {
        const w = visibleWidth(sanitizeSingleLine(item.keys));
        if (w <= maxKeyCol && w > longestFittingKeyWidth) {
          longestFittingKeyWidth = w;
        }
      }
    }
    const keyColWidth = Math.max(10, longestFittingKeyWidth);
    const prefixColWidth = leadIndent.length + keyColWidth + 2;
    const descColWidth = innerWidth - prefixColWidth;
    const descIndent = " ".repeat(prefixColWidth);
    const stackedDescIndent = innerWidth >= 8 ? `${leadIndent}  ` : leadIndent;
    const stackedKeyWidth = Math.max(1, innerWidth - leadIndent.length);
    const stackedDescWidth = Math.max(1, innerWidth - stackedDescIndent.length);

    const blocks: string[][] = [];
    for (const section of sections) {
      const block: string[] = [];
      const titlePlain = sanitizeSingleLine(section.title);
      const titleLines =
        titlePlain.length > 0 ? wrapPlainLines(titlePlain, innerWidth, colorEnabled) : [""];
      for (const titleLine of titleLines) {
        block.push(titleLine.length > 0 ? this.theme.bold(titleLine) : "");
      }
      for (const item of section.items) {
        const keyText = sanitizeSingleLine(item.keys);
        const descText = sanitizeSingleLine(item.description);
        const keyWidth = visibleWidth(keyText);
        if (descColWidth >= HELP_MIN_DESC_WIDTH && keyWidth <= keyColWidth) {
          if (descText.length === 0) {
            block.push(`${leadIndent}${this.theme.accent(keyText)}`);
          } else {
            const gap = " ".repeat(keyColWidth - keyWidth + 2);
            const wrappedDesc = wrapPlainLines(descText, descColWidth, colorEnabled);
            block.push(`${leadIndent}${this.theme.accent(keyText)}${gap}${wrappedDesc[0]!}`);
            for (let i = 1; i < wrappedDesc.length; i += 1) {
              block.push(`${descIndent}${wrappedDesc[i]!}`);
            }
          }
        } else {
          const wrappedKeys =
            keyText.length > 0 ? wrapPlainLines(keyText, stackedKeyWidth, colorEnabled) : [];
          for (const keyLine of wrappedKeys) {
            block.push(`${leadIndent}${this.theme.accent(keyLine)}`);
          }
          if (descText.length > 0) {
            const wrappedDesc = wrapPlainLines(descText, stackedDescWidth, colorEnabled);
            for (const descLine of wrappedDesc) {
              block.push(`${stackedDescIndent}${descLine}`);
            }
          }
        }
      }
      blocks.push(block);
    }

    this.cachedWidth = safeWidth;
    this.cachedSectionBlocks = blocks;
    return blocks;
  }

  private layoutMetrics(width: number = this.activeWidth()): {
    readonly sectionBlocks: readonly (readonly string[])[];
    readonly maxBodyLines: number;
    readonly useSeparators: boolean;
    readonly useSpacers: boolean;
    readonly maxOffset: number;
  } {
    const sectionBlocks = this.resolveSectionBlocks(width);
    const maxHeight = resolvePanelMaxHeight(this.getTerminalRows());
    const useSpacers = maxHeight >= HELP_SPACER_MIN_HEIGHT;
    const chromeLines = useSpacers ? HELP_CHROME_WITH_SPACERS : HELP_CHROME_COMPACT;
    const maxBodyLines = Math.max(1, maxHeight - chromeLines);
    const compactLines = sectionBlocks.reduce((sum, block) => sum + block.length, 0);
    const expandedLines = compactLines + Math.max(0, sectionBlocks.length - 1);
    // Drop blank section separators only when doing so avoids scrolling altogether.
    const useSeparators = expandedLines <= maxBodyLines || compactLines > maxBodyLines;
    const totalBodyLines = useSeparators ? expandedLines : compactLines;
    return {
      sectionBlocks,
      maxBodyLines,
      useSeparators,
      useSpacers,
      maxOffset: Math.max(0, totalBodyLines - maxBodyLines),
    };
  }

  render(width: number): readonly string[] {
    const safeWidth = Math.max(1, Math.floor(width));
    this.lastRenderWidth = safeWidth;
    const { inset, innerWidth } = panelInset(safeWidth);
    const colorEnabled = this.theme.colorEnabled;
    const { sectionBlocks, maxBodyLines, useSeparators, useSpacers, maxOffset } =
      this.layoutMetrics(safeWidth);

    const body: string[] = [];
    for (let s = 0; s < sectionBlocks.length; s += 1) {
      if (s > 0 && useSeparators) body.push("");
      for (const row of sectionBlocks[s]!) {
        body.push(row);
      }
    }

    this.scrollOffset = Math.max(0, Math.min(this.scrollOffset, maxOffset));
    const visibleBody = body.slice(this.scrollOffset, this.scrollOffset + maxBodyLines);

    const titlePlain = sanitizeSingleLine(this.copy.helpTitle);
    const subtitlePlain = sanitizeSingleLine(this.copy.helpSubtitle);
    const headerContent =
      visibleWidth(titlePlain) + 2 + visibleWidth(subtitlePlain) <= innerWidth
        ? splitLeftRight(
            this.theme.bold(titlePlain),
            this.theme.dim(subtitlePlain),
            innerWidth,
            colorEnabled,
          )
        : this.theme.bold(titlePlain);

    const lines: string[] = [
      horizontalRule(safeWidth, this.theme),
      panelLine(headerContent, inset, innerWidth, colorEnabled),
    ];

    if (useSpacers) {
      lines.push("");
    }

    for (const row of visibleBody) {
      lines.push(row.length === 0 ? "" : panelLine(row, inset, innerWidth, colorEnabled));
    }

    if (useSpacers) {
      lines.push("");
    }

    lines.push(
      panelLine(
        this.renderFooterHints(innerWidth, maxOffset > 0, visibleBody.length, body.length),
        inset,
        innerWidth,
        colorEnabled,
      ),
    );
    lines.push(horizontalRule(safeWidth, this.theme));
    return lines;
  }

  private renderFooterHints(
    innerWidth: number,
    scrollable: boolean,
    visibleCount: number,
    totalCount: number,
  ): string {
    const colorEnabled = this.theme.colorEnabled;
    if (!scrollable) {
      return this.theme.dim(this.copy.helpCloseHint);
    }
    const range = `${this.scrollOffset + 1}-${this.scrollOffset + visibleCount}/${totalCount}`;
    const scrollHint = this.copy.locale === "zh" ? "上下滚动" : "Up/Down scroll";
    const fullLeft = `${scrollHint}  ${this.copy.helpCloseHint}`;
    if (visibleWidth(fullLeft) + 2 + visibleWidth(range) <= innerWidth) {
      return splitLeftRight(
        this.theme.dim(fullLeft),
        this.theme.dim(range),
        innerWidth,
        colorEnabled,
      );
    }
    return splitLeftRight(
      this.theme.dim(this.copy.helpCloseHint),
      this.theme.dim(range),
      innerWidth,
      colorEnabled,
    );
  }
}
