import {
  Container,
  stripTerminalSequences,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
  type Component,
} from "@earendil-works/pi-tui";
import type { ScreenCopy } from "./copy.js";
import { styleDiffLine } from "./diff.js";
import { TranscriptMarkdown } from "./markdown/renderer.js";
import { sanitizeMultiline, sanitizeSingleLine } from "./sanitize.js";
import { shadeSurfaceLine, type ScreenTheme } from "./theme.js";
import {
  classifyReadOnlyTool,
  ToolGroupComponent,
  type ReadOnlyToolClassification,
  type ToolGroupMember,
} from "./tool-group.js";
import {
  boundToolLines,
  formatToolHeader,
  normalizeToolName,
  summarizeToolOutput,
  type BoundedToolOutput,
  type CollapsedToolSummary,
  type ToolHeaderParts,
} from "./tool-summary.js";
import type {
  AssistantTranscriptItem,
  NoticeTranscriptItem,
  ScreenLocale,
  SessionBanner,
  ToolTranscriptItem,
  TranscriptItem,
  UserTranscriptItem,
} from "./types.js";
import { renderCompactBanner, renderWelcomeBanner } from "./welcome.js";

export interface TranscriptRenderOptions {
  readonly theme: ScreenTheme;
  readonly copy: ScreenCopy;
  readonly toolsExpanded: boolean;
  readonly thinkingVisible: boolean;
  readonly toolCollapseHead: number;
  readonly toolCollapseTail: number;
  readonly maxExpandedToolLines: number;
  readonly maxStoredToolLines: number;
}

function padPrefixWrapStyled(
  plainText: string,
  width: number,
  firstPrefix: string,
  contPrefix: string,
  styleLine: (line: string) => string,
): string[] {
  const safeWidth = Math.max(1, width);
  const firstW = visibleWidth(firstPrefix);
  const contW = visibleWidth(contPrefix);
  const prefixW = Math.max(firstW, contW);
  if (prefixW >= safeWidth) {
    const combined = `${firstPrefix}${styleLine(plainText.replace(/\n+/g, " "))}`;
    return [truncateToWidth(combined, safeWidth, "…")];
  }
  const innerWidth = Math.max(1, safeWidth - prefixW);
  const wrapped = wrapTextWithAnsi(plainText, innerWidth);
  if (wrapped.length === 0) {
    return [truncateToWidth(firstPrefix.trimEnd(), safeWidth, "…")];
  }
  return wrapped.map((part, idx) => {
    if (idx > 0 && part.length === 0) return "";
    const prefix = idx === 0 ? firstPrefix : contPrefix;
    const styled = part.length > 0 ? styleLine(part) : "";
    const row = `${prefix}${styled}`;
    return visibleWidth(row) <= safeWidth ? row : truncateToWidth(row, safeWidth, "…");
  });
}

function padPrefixWrapAnsi(
  styledText: string,
  width: number,
  firstPrefix: string,
  contPrefix: string,
): string[] {
  const safeWidth = Math.max(1, width);
  const firstW = visibleWidth(firstPrefix);
  const contW = visibleWidth(contPrefix);
  const prefixW = Math.max(firstW, contW);
  if (prefixW >= safeWidth) {
    return [truncateToWidth(`${firstPrefix}${styledText}`, safeWidth, "…")];
  }
  const innerWidth = Math.max(1, safeWidth - prefixW);
  const wrapped = wrapTextWithAnsi(styledText, innerWidth);
  if (wrapped.length === 0) {
    return [truncateToWidth(firstPrefix.trimEnd(), safeWidth, "…")];
  }
  return wrapped.map((part, idx) => {
    const row = `${idx === 0 ? firstPrefix : contPrefix}${part}`;
    return visibleWidth(row) <= safeWidth ? row : truncateToWidth(row, safeWidth, "…");
  });
}

/**
 * Penguin identity banner at the top of the transcript viewport.
 *
 * Shows the full pixel-art welcome and discoverable startup guide while the transcript has no
 * conversation turns yet (`compact === false`), then shrinks cleanly to a one-line identity
 * banner (`compact === true`) once an actual conversation starts, preserving tight 80x24 layout.
 */
export class BannerComponent implements Component {
  private banner: SessionBanner | null;
  private theme: ScreenTheme;
  private copy: ScreenCopy;
  private compact: boolean;
  private cachedWidth = -1;
  private cachedLines: readonly string[] | null = null;

  constructor(banner: SessionBanner | null, theme: ScreenTheme, copy: ScreenCopy, compact = false) {
    this.banner = banner;
    this.theme = theme;
    this.copy = copy;
    this.compact = compact;
  }

  update(banner: SessionBanner | null, copy: ScreenCopy): void {
    if (this.banner === banner && this.copy === copy) return;
    this.banner = banner;
    this.copy = copy;
    this.cachedLines = null;
  }

  setCompact(compact: boolean): void {
    if (this.compact === compact) return;
    this.compact = compact;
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
    if (this.banner === null) {
      this.cachedLines = [];
      return this.cachedLines;
    }

    const lines = this.compact
      ? renderCompactBanner(this.banner, width, this.theme, this.copy)
      : renderWelcomeBanner(this.banner, width, this.theme, this.copy);
    this.cachedLines = lines;
    return lines;
  }
}

/** Cached user message item (`›` prompt block or `»` mid-run steering message). */
class UserMessageComponent implements Component {
  private item: UserTranscriptItem;
  private theme: ScreenTheme;
  private copy: ScreenCopy;
  private trailingGap = true;
  private cachedWidth = -1;
  private cachedLines: readonly string[] | null = null;

  constructor(item: UserTranscriptItem, theme: ScreenTheme, copy: ScreenCopy) {
    this.item = item;
    this.theme = theme;
    this.copy = copy;
  }

  update(item: UserTranscriptItem, copy: ScreenCopy): void {
    if (
      this.copy === copy &&
      this.item.text === item.text &&
      this.item.steering === item.steering &&
      this.item.timestamp === item.timestamp
    ) {
      return;
    }
    this.item = item;
    this.copy = copy;
    this.cachedLines = null;
  }

  setTrailingGap(gap: boolean): void {
    if (this.trailingGap === gap) return;
    this.trailingGap = gap;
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
    const safeWidth = Math.max(1, width);
    const gutterX = safeWidth >= 6 ? 1 : 0;
    const leftGutter = gutterX > 0 ? " ".repeat(gutterX) : "";
    const contentWidth = Math.max(1, safeWidth - gutterX);
    const clean = sanitizeMultiline(this.item.text).replace(/(?:\n[ \t]*)+$/, "");
    const prefix = this.item.steering
      ? `${leftGutter}${this.theme.userMarker("»")} ${this.theme.accent(`${this.copy.steerLabel}:`)} `
      : `${leftGutter}${this.theme.userMarker("›")} `;
    const cont = `${leftGutter}  `;
    const bodyLines = padPrefixWrapStyled(clean, contentWidth, prefix, cont, (line) =>
      this.theme.userText(line),
    );
    const cleanTimestamp = this.item.timestamp ? sanitizeSingleLine(this.item.timestamp) : "";
    if (cleanTimestamp && bodyLines.length > 0) {
      const firstLine = bodyLines[0]!;
      const usedW = visibleWidth(firstLine);
      const tsW = visibleWidth(cleanTimestamp);
      if (usedW + 2 + tsW <= contentWidth) {
        bodyLines[0] = `${firstLine}${" ".repeat(contentWidth - usedW - tsW)}${this.theme.dim(cleanTimestamp)}`;
      }
    }
    const lines = bodyLines.map((row) => shadeSurfaceLine(row, safeWidth, this.theme));
    if (this.trailingGap) {
      lines.push("");
    }
    this.cachedLines = lines;
    return lines;
  }
}

/** Cached assistant message item with semantic Markdown and hidden-by-default Ctrl+T thinking. */
class AssistantMessageComponent implements Component {
  private item: AssistantTranscriptItem;
  private theme: ScreenTheme;
  private copy: ScreenCopy;
  private thinkingVisible: boolean;
  private trailingGap = true;
  private markdown: TranscriptMarkdown;
  private lastSanitizedText: string;
  private cachedWidth = -1;
  private cachedLines: readonly string[] | null = null;

  constructor(
    item: AssistantTranscriptItem,
    theme: ScreenTheme,
    copy: ScreenCopy,
    thinkingVisible: boolean,
  ) {
    this.item = item;
    this.theme = theme;
    this.copy = copy;
    this.thinkingVisible = thinkingVisible;
    this.lastSanitizedText = sanitizeMultiline(item.text).replace(/^(?:[ \t]*\n)+/, "");
    this.markdown = new TranscriptMarkdown(this.lastSanitizedText, theme, item.streaming === true);
  }

  isVisible(thinkingVisible: boolean): boolean {
    if (this.lastSanitizedText.trim().length > 0 || this.item.streaming === true) {
      return true;
    }
    if (!thinkingVisible) return false;
    return Boolean(this.item.thinkingStreaming) || Boolean(this.item.thinking?.trim().length);
  }

  update(item: AssistantTranscriptItem, copy: ScreenCopy, thinkingVisible: boolean): void {
    const textChanged = this.item.text !== item.text;
    const thinkingChanged = this.item.thinking !== item.thinking;
    const thinkingStreamingChanged = this.item.thinkingStreaming !== item.thinkingStreaming;
    const streamingChanged = this.item.streaming !== item.streaming;
    const copyChanged = this.copy !== copy;
    const visibilityChanged = this.thinkingVisible !== thinkingVisible;

    if (
      !textChanged &&
      !thinkingChanged &&
      !thinkingStreamingChanged &&
      !streamingChanged &&
      !copyChanged &&
      !visibilityChanged
    ) {
      return;
    }

    const wasHiddenAndStaysHidden = !this.thinkingVisible && !thinkingVisible;
    this.item = item;
    this.copy = copy;
    this.thinkingVisible = thinkingVisible;

    if (textChanged) {
      const nextClean = sanitizeMultiline(item.text).replace(/^(?:[ \t]*\n)+/, "");
      if (nextClean !== this.lastSanitizedText) {
        this.lastSanitizedText = nextClean;
        this.markdown.setText(nextClean, item.streaming === true);
      } else if (streamingChanged) {
        this.markdown.setStreaming(item.streaming === true);
      }
    } else if (streamingChanged) {
      this.markdown.setStreaming(item.streaming === true);
    }

    // Streaming thinking updates do not alter rendered lines while thinking stays hidden.
    if (wasHiddenAndStaysHidden && !textChanged && !streamingChanged && !copyChanged) {
      return;
    }
    this.cachedLines = null;
  }

  setTrailingGap(gap: boolean): void {
    if (this.trailingGap === gap) return;
    this.trailingGap = gap;
    this.cachedLines = null;
  }

  invalidate(): void {
    this.markdown.invalidate();
    this.cachedLines = null;
  }

  render(width: number): readonly string[] {
    if (this.cachedLines !== null && this.cachedWidth === width) {
      return this.cachedLines;
    }
    this.cachedWidth = width;
    const safeWidth = Math.max(1, width);
    const lines: string[] = [];

    if (this.thinkingVisible) {
      const rawThinking = this.item.thinking ? sanitizeMultiline(this.item.thinking).trimEnd() : "";
      if (rawThinking.length > 0 || this.item.thinkingStreaming) {
        const header = `${this.theme.thinking(this.copy.thinkingTitle)}  ${this.theme.dim(this.copy.thinkingHideHint)}`;
        lines.push(truncateToWidth(header, safeWidth, "…"));
        const thinkingLines = rawThinking.length > 0 ? rawThinking.split("\n") : [];
        const bodyWidth = Math.max(1, safeWidth - 2);
        for (const rawLine of thinkingLines) {
          if (rawLine.length === 0) {
            lines.push("");
            continue;
          }
          const wrapped = wrapTextWithAnsi(rawLine, bodyWidth);
          for (const part of wrapped) {
            const styled = part.length > 0 ? this.theme.thinking(part) : "";
            const row = `  ${styled}`;
            lines.push(visibleWidth(row) <= safeWidth ? row : truncateToWidth(row, safeWidth, "…"));
          }
        }
        if (this.lastSanitizedText.trim().length > 0) {
          lines.push("");
        }
      }
    }

    if (this.lastSanitizedText.trim().length > 0) {
      const mdLines = this.markdown.render(safeWidth);
      let start = 0;
      let end = mdLines.length;
      while (start < end && mdLines[start]!.trimEnd() === "") start += 1;
      while (end > start && mdLines[end - 1]!.trimEnd() === "") end -= 1;
      for (let i = start; i < end; i += 1) lines.push(mdLines[i]!);
    } else if (this.item.streaming && lines.length === 0) {
      const streamingLine = `${this.theme.accent("◦")} ${this.theme.dim(this.copy.assistantStreaming)}`;
      lines.push(truncateToWidth(streamingLine, safeWidth, "…"));
    }

    if (this.trailingGap && lines.length > 0 && lines[lines.length - 1]!.trimEnd() !== "") {
      lines.push("");
    }
    this.cachedLines = lines;
    return lines;
  }
}

function sameStringArray(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const COMMAND_TOOL_NAMES = new Set(["exec_command", "bash", "shell", "run_command"]);
const INLINE_EXPAND_HINT = "Ctrl+O";
const INLINE_EXPAND_HINT_SUFFIX = `  ${INLINE_EXPAND_HINT}`;

function conciseCommand(header: ToolHeaderParts): string {
  const raw = header.command ?? header.secondary;
  if (!raw) return "";
  const normalized = raw.replace(/\s+/g, " ").trim();
  return normalized.startsWith("$ ") ? normalized.slice(2).trim() : normalized;
}

function formatReadLineCount(count: number, locale: ScreenLocale, theme: ScreenTheme): string {
  if (locale === "zh") return theme.dim(`（${count} 行）`);
  return ` ${theme.dim(`(${count} ${count === 1 ? "line" : "lines"})`)}`;
}

/**
 * Cached tool call component.
 *
 * Collapsed view keeps successful calls ultra-compact (`✓ Read <path> (<N> lines)` with no
 * source previews, concise actual command without duplicated description, single high-contrast
 * test result row, and inline `Ctrl+O` affordance only when room — never separate hint rows).
 * Pressing Ctrl+O reveals the original bounded output verbatim.
 */
class ToolCallComponent implements Component {
  private item: ToolTranscriptItem;
  private opts: TranscriptRenderOptions;
  private bounded: BoundedToolOutput;
  private header: ToolHeaderParts;
  private collapsed: CollapsedToolSummary;
  private classification: ReadOnlyToolClassification | null;
  private version = 0;
  private trailingGap = true;
  private showExpandHint = false;
  private showCollapseHint = false;
  private cachedWidth = -1;
  private cachedLines: readonly string[] | null = null;

  constructor(item: ToolTranscriptItem, opts: TranscriptRenderOptions) {
    this.item = item;
    this.opts = opts;
    this.bounded = this.computeBounded(item, opts);
    this.header = formatToolHeader(item, opts.copy.locale);
    this.collapsed = summarizeToolOutput(item, this.bounded, opts.copy.locale, this.header.command);
    this.classification = classifyReadOnlyTool(item, this.collapsed.failed);
  }

  private computeBounded(
    item: ToolTranscriptItem,
    opts: TranscriptRenderOptions,
  ): BoundedToolOutput {
    const sourceLines =
      item.lines !== undefined
        ? item.lines
        : item.output !== undefined && item.output.length > 0
          ? item.output.split("\n")
          : [];
    return boundToolLines(
      sourceLines,
      opts.maxStoredToolLines,
      opts.toolCollapseHead,
      item.totalLines,
    );
  }

  update(item: ToolTranscriptItem, opts: TranscriptRenderOptions): void {
    const contentSame =
      this.item.name === item.name &&
      this.item.summary === item.summary &&
      this.item.origin === item.origin &&
      this.item.originKey === item.originKey &&
      this.item.status === item.status &&
      this.item.output === item.output &&
      sameStringArray(this.item.lines, item.lines) &&
      this.item.totalLines === item.totalLines &&
      this.item.isDiff === item.isDiff;
    const optsSame =
      this.opts.copy === opts.copy &&
      this.opts.toolsExpanded === opts.toolsExpanded &&
      this.opts.toolCollapseHead === opts.toolCollapseHead &&
      this.opts.toolCollapseTail === opts.toolCollapseTail &&
      this.opts.maxExpandedToolLines === opts.maxExpandedToolLines &&
      this.opts.maxStoredToolLines === opts.maxStoredToolLines;
    if (contentSame && optsSame) return;

    const outputChanged =
      this.item.output !== item.output ||
      !sameStringArray(this.item.lines, item.lines) ||
      this.item.totalLines !== item.totalLines ||
      this.opts.maxStoredToolLines !== opts.maxStoredToolLines ||
      this.opts.toolCollapseHead !== opts.toolCollapseHead;
    const headerChanged =
      this.item.name !== item.name ||
      this.item.summary !== item.summary ||
      this.opts.copy.locale !== opts.copy.locale;
    const originChanged =
      this.item.origin !== item.origin || this.item.originKey !== item.originKey;
    const summaryChanged =
      outputChanged ||
      headerChanged ||
      this.item.status !== item.status ||
      this.item.isDiff !== item.isDiff;

    this.item = item;
    this.opts = opts;
    if (!contentSame) {
      this.version += 1;
    }
    if (outputChanged) {
      this.bounded = this.computeBounded(item, opts);
    }
    if (headerChanged) {
      this.header = formatToolHeader(item, opts.copy.locale);
    }
    if (summaryChanged) {
      this.collapsed = summarizeToolOutput(
        item,
        this.bounded,
        opts.copy.locale,
        this.header.command,
      );
    }
    if (summaryChanged || originChanged) {
      this.classification = classifyReadOnlyTool(item, this.collapsed.failed);
    }
    this.cachedLines = null;
  }

  getVersion(): number {
    return this.version;
  }

  getReadOnlyClassification(): ReadOnlyToolClassification | null {
    return this.classification;
  }

  getOriginGroupKey(): string {
    if (this.item.originKey !== undefined && this.item.originKey.length > 0) {
      return `k:${this.item.originKey}`;
    }
    const displayOrigin =
      this.classification?.origin ?? (this.item.origin ? sanitizeSingleLine(this.item.origin) : "");
    return `o:${displayOrigin}`;
  }

  hasExpandableDetail(): boolean {
    return this.collapsed.hiddenLines > 0;
  }

  hasExpandedOutput(): boolean {
    return this.collapsed.hiddenLines > 0 && this.bounded.lines.length > 0;
  }

  fitsExpandHint(width: number): boolean {
    if (this.opts.toolsExpanded || this.collapsed.hiddenLines <= 0) return false;
    const safeWidth = Math.max(1, width);
    const { base } = this.buildHeaderParts();
    return visibleWidth(`${base}  ${this.opts.theme.dim(INLINE_EXPAND_HINT)}`) <= safeWidth;
  }

  setTrailingGap(gap: boolean): void {
    if (this.trailingGap === gap) return;
    this.trailingGap = gap;
    this.cachedLines = null;
  }

  setShowExpandHint(show: boolean): void {
    if (this.showExpandHint === show) return;
    this.showExpandHint = show;
    this.cachedLines = null;
  }

  setShowCollapseHint(show: boolean): void {
    if (this.showCollapseHint === show) return;
    this.showCollapseHint = show;
    this.cachedLines = null;
  }

  invalidate(): void {
    this.cachedLines = null;
  }

  private renderHeaderPrefix(theme: ScreenTheme): string {
    if (this.collapsed.failed) return theme.danger("✗");
    switch (this.item.status) {
      case "done":
        return theme.success("✓");
      case "running":
        return theme.accent("▸");
      case "approved":
        return theme.success("▸");
      case "pending":
      default:
        return theme.dim("◦");
    }
  }

  private renderHeaderStatusSuffix(copy: ScreenCopy, theme: ScreenTheme): string {
    const status = this.item.status;
    if (status === "denied" || status === "forbidden") {
      return `  ${theme.danger(copy.toolStatus(status))}`;
    }
    if (status === "error") {
      return this.collapsed.rows.length === 0 ? `  ${theme.danger(copy.toolStatus(status))}` : "";
    }
    if (status === "done") return "";
    if (status === "running") return `  ${theme.accent(copy.toolStatus(status))}`;
    if (status === "approved") return `  ${theme.success(copy.toolStatus(status))}`;
    return `  ${theme.dim(copy.toolStatus(status))}`;
  }

  private buildHeaderParts(): {
    readonly glyph: string;
    readonly body: string;
    readonly base: string;
  } {
    const { theme, copy } = this.opts;
    const toolName = normalizeToolName(this.item.name);
    const isSuccessful = this.item.status === "done" && !this.collapsed.failed;
    const isSuccessfulReadFile = isSuccessful && toolName === "read_file";
    const isSuccessfulCommand = isSuccessful && COMMAND_TOOL_NAMES.has(toolName);

    const glyph = this.renderHeaderPrefix(theme);
    const originPrefix = this.item.origin
      ? `${theme.dim(`[${sanitizeSingleLine(this.item.origin)}]`)} `
      : "";
    const primaryText =
      !this.opts.toolsExpanded && isSuccessfulCommand
        ? conciseCommand(this.header) || this.header.primary
        : this.header.primary;
    const secondaryPart =
      !this.opts.toolsExpanded && isSuccessfulCommand
        ? ""
        : this.header.secondary
          ? `  ${theme.dim(this.header.secondary)}`
          : "";
    const readCountPart =
      isSuccessfulReadFile && this.bounded.totalLines > 0
        ? formatReadLineCount(this.bounded.totalLines, copy.locale, theme)
        : "";
    const statusSuffix = this.renderHeaderStatusSuffix(copy, theme);
    const body = `${originPrefix}${primaryText}${secondaryPart}${readCountPart}${statusSuffix}`;
    return { glyph, body, base: `${glyph} ${body}` };
  }

  render(width: number): readonly string[] {
    if (this.cachedLines !== null && this.cachedWidth === width) {
      return this.cachedLines;
    }
    this.cachedWidth = width;
    const safeWidth = Math.max(1, width);
    const { theme, copy } = this.opts;
    const lines: string[] = [];

    const { glyph, body: headerBody, base: baseHeader } = this.buildHeaderParts();

    if (this.opts.toolsExpanded && visibleWidth(baseHeader) > safeWidth) {
      lines.push(...padPrefixWrapAnsi(headerBody, safeWidth, `${glyph} `, "  "));
    } else if (!this.opts.toolsExpanded && this.showExpandHint && this.collapsed.hiddenLines > 0) {
      const headerWithHint = `${baseHeader}  ${theme.dim(INLINE_EXPAND_HINT)}`;
      lines.push(
        visibleWidth(headerWithHint) <= safeWidth
          ? headerWithHint
          : truncateToWidth(baseHeader, safeWidth, "…"),
      );
    } else {
      lines.push(truncateToWidth(baseHeader, safeWidth, "…"));
    }

    const retained = this.bounded.lines;
    if (!this.opts.toolsExpanded) {
      for (const row of this.collapsed.rows) {
        const styled =
          row.tone === "diff"
            ? styleDiffLine(row.text, theme)
            : row.tone === "danger"
              ? theme.danger(row.text)
              : row.tone === "plain"
                ? row.text
                : theme.dim(row.text);
        lines.push(truncateToWidth(`  ${styled}`, safeWidth, "…"));
      }
    } else {
      if (retained.length > 0) {
        const diffMode = this.collapsed.diffMode;
        const bodyWidth = Math.max(1, safeWidth - 2);
        const pushBodyLine = (rawLine: string): void => {
          const styled = diffMode ? styleDiffLine(rawLine, theme) : theme.dim(rawLine);
          const wrapped = wrapTextWithAnsi(styled, bodyWidth);
          if (wrapped.length === 0) {
            lines.push("");
          } else {
            for (const part of wrapped) {
              const row = `  ${part}`;
              lines.push(
                visibleWidth(row) <= safeWidth ? row : truncateToWidth(row, safeWidth, "…"),
              );
            }
          }
        };

        const head = this.opts.toolCollapseHead;
        const tail = this.opts.toolCollapseTail;
        const total = this.bounded.totalLines;
        const maxExp = Math.max(head + tail + 2, this.opts.maxExpandedToolLines);

        if (retained.length <= maxExp && this.bounded.droppedMiddle === 0) {
          for (const line of retained) pushBodyLine(line);
        } else if (this.bounded.droppedMiddle > 0 && retained.length <= maxExp) {
          const splitAt = this.bounded.headCount;
          for (const line of retained.slice(0, splitAt)) pushBodyLine(line);
          lines.push(
            truncateToWidth(
              `  ${theme.dim(copy.toolOutputTruncated(this.bounded.droppedMiddle))}`,
              safeWidth,
              "…",
            ),
          );
          for (const line of retained.slice(splitAt)) pushBodyLine(line);
        } else {
          const shownHead = Math.max(head, Math.floor(maxExp / 2));
          const shownTail = Math.max(tail, maxExp - shownHead);
          const headSlice = retained.slice(0, shownHead);
          const tailSlice = retained.slice(retained.length - shownTail);
          const omitted = Math.max(1, total - headSlice.length - tailSlice.length);
          for (const line of headSlice) pushBodyLine(line);
          lines.push(
            truncateToWidth(`  ${theme.dim(copy.toolOutputTruncated(omitted))}`, safeWidth, "…"),
          );
          for (const line of tailSlice) pushBodyLine(line);
        }
      }
      if (this.showCollapseHint) {
        lines.push(truncateToWidth(`  ${theme.dim(copy.toolOutputCollapseHint)}`, safeWidth, "…"));
      }
    }

    if (this.trailingGap) {
      lines.push("");
    }
    this.cachedLines = lines;
    return lines;
  }
}

/** Cached system/lifecycle notice line in the transcript. */
class NoticeComponent implements Component {
  private item: NoticeTranscriptItem;
  private theme: ScreenTheme;
  private trailingGap = true;
  private cachedWidth = -1;
  private cachedLines: readonly string[] | null = null;

  constructor(item: NoticeTranscriptItem, theme: ScreenTheme) {
    this.item = item;
    this.theme = theme;
  }

  update(item: NoticeTranscriptItem): void {
    if (this.item.text === item.text && this.item.tone === item.tone) return;
    this.item = item;
    this.cachedLines = null;
  }

  setTrailingGap(gap: boolean): void {
    if (this.trailingGap === gap) return;
    this.trailingGap = gap;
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
    const safeWidth = Math.max(1, width);
    const clean = sanitizeMultiline(this.item.text);
    const styled = this.theme.tone(this.item.tone ?? "muted", clean);
    const lines = wrapTextWithAnsi(styled, safeWidth).map((line) =>
      visibleWidth(line) <= safeWidth ? line : truncateToWidth(line, safeWidth, "…"),
    );
    if (this.trailingGap) {
      lines.push("");
    }
    this.cachedLines = lines;
    return lines;
  }
}

type ToolItemEntry = {
  readonly kind: "tool";
  readonly component: ToolCallComponent;
  item: ToolTranscriptItem;
};

type ItemComponentEntry =
  | { readonly kind: "user"; readonly component: UserMessageComponent; item: UserTranscriptItem }
  | {
      readonly kind: "assistant";
      readonly component: AssistantMessageComponent;
      item: AssistantTranscriptItem;
    }
  | ToolItemEntry
  | { readonly kind: "notice"; readonly component: NoticeComponent; item: NoticeTranscriptItem };

type RenderedTranscriptNode =
  | { readonly kind: "user"; readonly component: UserMessageComponent }
  | { readonly kind: "assistant"; readonly component: AssistantMessageComponent }
  | { readonly kind: "tool"; readonly component: ToolCallComponent }
  | { readonly kind: "tool-group"; readonly component: ToolGroupComponent }
  | { readonly kind: "notice"; readonly component: NoticeComponent };

function isToolRenderNode(node: RenderedTranscriptNode): boolean {
  return node.kind === "tool" || node.kind === "tool-group";
}

/**
 * Transcript container with id-keyed reconciliation.
 *
 * Unchanged items retain their component instances and cached rendered line arrays by
 * identity, allowing `Container` and the full-screen transcript viewport to skip re-wrapping
 * and re-diffing settled transcript rows on every streaming tick.
 */
export class TranscriptView extends Container {
  private readonly bannerComponent: BannerComponent;
  private readonly entries = new Map<string, ItemComponentEntry>();
  private readonly toolGroups = new Map<string, ToolGroupComponent>();
  private order: string[] = [];
  private renderNodes: RenderedTranscriptNode[] = [];
  private expandHintsDirty = true;
  private lastExpandHintWidth = -1;
  private opts: TranscriptRenderOptions;

  private bannerRef: SessionBanner | null;

  constructor(banner: SessionBanner | null, opts: TranscriptRenderOptions) {
    super();
    this.opts = opts;
    this.bannerRef = banner;
    this.bannerComponent = new BannerComponent(banner, opts.theme, opts.copy);
    this.addChild(this.bannerComponent);
  }

  setBanner(banner: SessionBanner | null): void {
    this.bannerRef = banner;
    this.bannerComponent.update(banner, this.opts.copy);
  }

  setItems(items: readonly TranscriptItem[]): void {
    // O(n) deduplication keeping each id's latest occurrence at its latest position.
    const lastIndexById = new Map<string, number>();
    for (let i = 0; i < items.length; i += 1) {
      lastIndexById.set(items[i]!.id, i);
    }

    const nextOrder: string[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]!;
      if (lastIndexById.get(item.id) !== i) continue;
      nextOrder.push(item.id);
      this.reconcileEntry(item);
    }

    for (const id of [...this.entries.keys()]) {
      if (!lastIndexById.has(id)) {
        this.entries.delete(id);
      }
    }
    this.order = nextOrder;
    this.syncChildren();
  }

  upsertItem(item: TranscriptItem): void {
    const prev = this.entries.get(item.id);
    if (!prev) {
      this.reconcileEntry(item);
      this.order.push(item.id);
      this.syncChildren();
      return;
    }

    const prevKind = prev.kind;
    const prevAssistantVisible =
      prev.kind === "assistant" ? prev.component.isVisible(this.opts.thinkingVisible) : false;
    const prevToolVersion = prev.kind === "tool" ? prev.component.getVersion() : -1;
    const prevToolClass = prev.kind === "tool" ? prev.component.getReadOnlyClassification() : null;
    const prevToolExpandable = prev.kind === "tool" ? prev.component.hasExpandableDetail() : false;
    const prevToolExpandedOut = prev.kind === "tool" ? prev.component.hasExpandedOutput() : false;

    this.reconcileEntry(item);
    const next = this.entries.get(item.id);
    if (!next || next.kind !== prevKind) {
      this.syncChildren();
      return;
    }

    if (next.kind === "assistant") {
      const nowVisible = next.component.isVisible(this.opts.thinkingVisible);
      if (nowVisible !== prevAssistantVisible) {
        this.syncChildren();
      }
      return;
    }

    if (next.kind === "tool") {
      if (next.component.getVersion() === prevToolVersion) return;
      const nowClass = next.component.getReadOnlyClassification();
      const nowExpandable = next.component.hasExpandableDetail();
      const nowExpandedOut = next.component.hasExpandedOutput();
      if (
        prevToolClass === null &&
        nowClass === null &&
        prevToolExpandable === nowExpandable &&
        prevToolExpandedOut === nowExpandedOut
      ) {
        if (!this.opts.toolsExpanded && (prevToolExpandable || nowExpandable)) {
          this.expandHintsDirty = true;
        }
        return;
      }
      this.syncChildren();
    }
  }

  removeItem(id: string): void {
    if (!this.entries.delete(id)) return;
    this.order = this.order.filter((existing) => existing !== id);
    this.syncChildren();
  }

  clearItems(): void {
    this.entries.clear();
    this.toolGroups.clear();
    this.order = [];
    this.syncChildren();
  }

  updateRenderOptions(patch: Partial<Omit<TranscriptRenderOptions, "theme">>): void {
    const prev = this.opts;
    this.opts = { ...prev, ...patch };
    if (prev.copy !== this.opts.copy) {
      this.bannerComponent.update(this.bannerRef, this.opts.copy);
    }
    for (const entry of this.entries.values()) {
      switch (entry.kind) {
        case "user":
          if (prev.copy !== this.opts.copy) entry.component.update(entry.item, this.opts.copy);
          break;
        case "assistant":
          if (prev.copy !== this.opts.copy || prev.thinkingVisible !== this.opts.thinkingVisible) {
            entry.component.update(entry.item, this.opts.copy, this.opts.thinkingVisible);
          }
          break;
        case "tool":
          entry.component.update(entry.item, this.opts);
          break;
        case "notice":
          break;
      }
    }
    const needsSync =
      prev.copy !== this.opts.copy ||
      prev.toolsExpanded !== this.opts.toolsExpanded ||
      prev.thinkingVisible !== this.opts.thinkingVisible ||
      prev.toolCollapseHead !== this.opts.toolCollapseHead ||
      prev.toolCollapseTail !== this.opts.toolCollapseTail ||
      prev.maxExpandedToolLines !== this.opts.maxExpandedToolLines ||
      prev.maxStoredToolLines !== this.opts.maxStoredToolLines;
    if (needsSync) {
      this.syncChildren();
    }
  }

  private reconcileEntry(item: TranscriptItem): void {
    const existing = this.entries.get(item.id);
    if (existing && existing.kind === item.kind) {
      switch (existing.kind) {
        case "user":
          existing.item = item as UserTranscriptItem;
          existing.component.update(existing.item, this.opts.copy);
          return;
        case "assistant":
          existing.item = item as AssistantTranscriptItem;
          existing.component.update(existing.item, this.opts.copy, this.opts.thinkingVisible);
          return;
        case "tool":
          existing.item = item as ToolTranscriptItem;
          existing.component.update(existing.item, this.opts);
          return;
        case "notice":
          existing.item = item as NoticeTranscriptItem;
          existing.component.update(existing.item);
          return;
      }
    }

    // Create fresh component when id is new or kind changed.
    let created: ItemComponentEntry;
    switch (item.kind) {
      case "user":
        created = {
          kind: "user",
          item,
          component: new UserMessageComponent(item, this.opts.theme, this.opts.copy),
        };
        break;
      case "assistant":
        created = {
          kind: "assistant",
          item,
          component: new AssistantMessageComponent(
            item,
            this.opts.theme,
            this.opts.copy,
            this.opts.thinkingVisible,
          ),
        };
        break;
      case "tool":
        created = {
          kind: "tool",
          item,
          component: new ToolCallComponent(item, this.opts),
        };
        break;
      case "notice":
        created = {
          kind: "notice",
          item,
          component: new NoticeComponent(item, this.opts.theme),
        };
        break;
    }
    this.entries.set(item.id, created);
  }

  override invalidate(): void {
    this.expandHintsDirty = true;
    super.invalidate();
  }

  override render(width: number): readonly string[] {
    if (!this.opts.toolsExpanded && (this.expandHintsDirty || this.lastExpandHintWidth !== width)) {
      this.syncExpandHints(width);
      this.expandHintsDirty = false;
      this.lastExpandHintWidth = width;
    }
    return super.render(width);
  }

  private toolGroupRenderedHint(lines: readonly string[]): boolean {
    for (const line of lines) {
      if (stripTerminalSequences(line).endsWith(INLINE_EXPAND_HINT_SUFFIX)) {
        return true;
      }
    }
    return false;
  }

  private syncExpandHints(width: number): void {
    let expandHintShownInRun = false;
    for (const node of this.renderNodes) {
      if (node.kind === "tool-group") {
        if (expandHintShownInRun) {
          node.component.setShowExpandHint(false);
        } else {
          node.component.setShowExpandHint(true);
          if (this.toolGroupRenderedHint(node.component.render(width))) {
            expandHintShownInRun = true;
          }
        }
      } else if (node.kind === "tool") {
        if (!expandHintShownInRun && node.component.fitsExpandHint(width)) {
          node.component.setShowExpandHint(true);
          expandHintShownInRun = true;
        } else {
          node.component.setShowExpandHint(false);
        }
      } else {
        expandHintShownInRun = false;
      }
    }
  }

  private hasConversation(): boolean {
    for (const entry of this.entries.values()) {
      if (entry.kind === "user" || entry.kind === "assistant" || entry.kind === "tool") {
        return true;
      }
    }
    return false;
  }

  /**
   * Reconcile visible render nodes in O(n): aggregates adjacent same-origin successful
   * read/list/search tools while collapsed, expands raw tool calls verbatim under Ctrl+O,
   * deduplicates repeated Ctrl+O hints per contiguous tool run, and maintains tight vertical rhythm.
   */
  private syncChildren(): void {
    this.bannerComponent.setCompact(this.hasConversation());

    const renderNodes: RenderedTranscriptNode[] = [];
    const usedGroupKeys = new Set<string>();
    const pendingRun: ToolItemEntry[] = [];
    let pendingOrigin = "";

    const flushPendingRun = (): void => {
      if (pendingRun.length === 0) return;
      if (pendingRun.length === 1) {
        renderNodes.push({ kind: "tool", component: pendingRun[0]!.component });
      } else {
        const groupKey = pendingRun[0]!.item.id;
        const members: ToolGroupMember[] = pendingRun.map((entry) => ({
          id: entry.item.id,
          version: entry.component.getVersion(),
          classification: entry.component.getReadOnlyClassification()!,
        }));
        let group = this.toolGroups.get(groupKey);
        if (!group) {
          group = new ToolGroupComponent(members, this.opts.theme, this.opts.copy.locale);
          this.toolGroups.set(groupKey, group);
        } else {
          group.update(members, this.opts.copy.locale);
        }
        usedGroupKeys.add(groupKey);
        renderNodes.push({ kind: "tool-group", component: group });
      }
      pendingRun.length = 0;
      pendingOrigin = "";
    };

    for (const id of this.order) {
      const entry = this.entries.get(id);
      if (!entry) continue;
      if (entry.kind === "assistant" && !entry.component.isVisible(this.opts.thinkingVisible)) {
        entry.component.setTrailingGap(false);
        continue;
      }

      if (!this.opts.toolsExpanded && entry.kind === "tool") {
        const classification = entry.component.getReadOnlyClassification();
        if (classification !== null) {
          const originKey = entry.component.getOriginGroupKey();
          if (pendingRun.length > 0 && pendingOrigin !== originKey) {
            flushPendingRun();
          }
          if (pendingRun.length === 0) {
            pendingOrigin = originKey;
          }
          pendingRun.push(entry);
          continue;
        }
      }

      flushPendingRun();
      renderNodes.push(entry);
    }
    flushPendingRun();

    for (const key of [...this.toolGroups.keys()]) {
      if (!usedGroupKeys.has(key)) {
        this.toolGroups.delete(key);
      }
    }

    this.renderNodes = renderNodes;
    if (!this.opts.toolsExpanded) {
      for (const node of renderNodes) {
        if (node.kind === "tool") {
          node.component.setShowCollapseHint(false);
        }
      }
      this.expandHintsDirty = true;
    } else {
      this.expandHintsDirty = false;
      const collapsibleGroupIndices = new Set<number>();
      let runStart = -1;
      let runOriginKey = "";
      const flushExpandedGroup = (end: number): void => {
        if (runStart !== -1 && end - runStart >= 2) {
          for (let k = runStart; k < end; k += 1) collapsibleGroupIndices.add(k);
        }
        runStart = -1;
        runOriginKey = "";
      };
      for (let i = 0; i < renderNodes.length; i += 1) {
        const node = renderNodes[i]!;
        if (node.kind === "tool") {
          const classification = node.component.getReadOnlyClassification();
          if (classification !== null) {
            const originKey = node.component.getOriginGroupKey();
            if (runStart !== -1 && runOriginKey !== originKey) {
              flushExpandedGroup(i);
            }
            if (runStart === -1) {
              runStart = i;
              runOriginKey = originKey;
            }
            continue;
          }
        }
        flushExpandedGroup(i);
      }
      flushExpandedGroup(renderNodes.length);

      let collapseHintShownInRun = false;
      for (let i = renderNodes.length - 1; i >= 0; i -= 1) {
        const node = renderNodes[i]!;
        if (node.kind === "tool") {
          node.component.setShowExpandHint(false);
          if (
            !collapseHintShownInRun &&
            (node.component.hasExpandedOutput() || collapsibleGroupIndices.has(i))
          ) {
            node.component.setShowCollapseHint(true);
            collapseHintShownInRun = true;
          } else {
            node.component.setShowCollapseHint(false);
          }
        } else {
          collapseHintShownInRun = false;
        }
      }
    }

    const nextChildren: Component[] = [this.bannerComponent];
    for (let i = 0; i < renderNodes.length; i += 1) {
      const current = renderNodes[i]!;
      const next = renderNodes[i + 1];
      const compactNext =
        next !== undefined &&
        ((isToolRenderNode(current) && isToolRenderNode(next)) ||
          (current.kind === "notice" && next.kind === "notice"));
      current.component.setTrailingGap(!compactNext);
      nextChildren.push(current.component);
    }
    this.children = nextChildren;
  }
}
