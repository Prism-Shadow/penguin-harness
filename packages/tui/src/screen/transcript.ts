import {
  Container,
  stripTerminalSequences,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
  type Component,
  type TuiMouseEvent,
} from "@earendil-works/pi-tui";
import type { ToolCallMetrics } from "@prismshadow/penguin-cli-runtime/transcript";
import type { ScreenCopy } from "./copy.js";
import type { HighlightBudget } from "./markdown/highlight.js";
import { TranscriptMarkdown } from "./markdown/renderer.js";
import { sanitizeMultiline, sanitizeSingleLine } from "./sanitize.js";
import {
  computeContentRowBounds,
  formatStickyPromptLine,
  sanitizeStickyPromptPreview,
  type StickyPromptBlock,
  type StickyPromptLayoutIndex,
  type StickyPromptMatch,
  type StickyPromptRecord,
  type StickyPromptSource,
} from "./sticky-prompt.js";
import {
  closeOpenAnsiAtLineEnd,
  shadeSurfaceLine,
  type ScreenTheme,
  type ToolSurfaceTone,
} from "./theme.js";
import {
  classifyReadOnlyTool,
  ToolGroupComponent,
  type ReadOnlyToolClassification,
  type ToolGroupMember,
} from "./tool-group.js";
import { ToolHighlightCachePool } from "./tool-highlight-cache.js";
import {
  createToolHighlightPalette,
  highlightBashCommand,
  highlightCollapsedToolRow,
  highlightToolHeaderParts,
  type ToolHighlightPalette,
  type ToolOutputHighlightContext,
} from "./tool-highlight.js";
import { sanitizeAndRedactSingleLine } from "./tool-redact.js";
import {
  renderInlineToolStats,
  renderToolStats,
  renderToolStatsWithHint,
  type InlineToolStats,
} from "./tool-stats.js";
import {
  ACTIVE_METRIC_PHASES,
  COLLAPSED_COMMAND_MAX_ROWS,
  COLLAPSED_PREVIEW_MAX_VISUAL_ROWS,
  FAILED_METRIC_PHASES,
  extractCommandDescription,
  extractCommandText,
  formatCollapsedPreview,
  formatCommandExpandHint,
  formatFallbackToolStatus,
  formatOmissionLine,
  hasCollapsedPreviewOverflow,
  hasToolSurfaceShading,
  isCommandHeaderTruncated,
  normalizeStatsRow,
  resolveToolSurfaceTone,
  shadeToolSurfaceBlock,
  toolSurfaceInnerWidth,
  toolSurfaceInset,
  wrapCommandHeader,
} from "./tool-surface.js";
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

export interface TranscriptViewHooks {
  readonly requestRender?: () => void;
  readonly onLiveToolsEmpty?: () => void;
  readonly createFrameBudget?: () => HighlightBudget;
  readonly maxBudgetRetries?: number;
}

const DEFAULT_MAX_BUDGET_RETRIES = 8;
const MAX_BUDGET_RETRY_STALLS = 2;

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

  update(banner: SessionBanner | null, copy: ScreenCopy): boolean {
    if (this.banner === banner && this.copy === copy) return false;
    this.banner = banner;
    this.copy = copy;
    this.cachedLines = null;
    return true;
  }

  setCompact(compact: boolean): boolean {
    if (this.compact === compact) return false;
    this.compact = compact;
    this.cachedLines = null;
    return true;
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
  private cachedPreview: string | null = null;
  private cachedWidth = -1;
  private cachedLines: readonly string[] | null = null;

  constructor(item: UserTranscriptItem, theme: ScreenTheme, copy: ScreenCopy) {
    this.item = item;
    this.theme = theme;
    this.copy = copy;
  }

  update(item: UserTranscriptItem, copy: ScreenCopy): boolean {
    if (
      this.copy === copy &&
      this.item.text === item.text &&
      this.item.steering === item.steering &&
      this.item.timestamp === item.timestamp
    ) {
      return false;
    }
    if (this.item.text !== item.text) {
      this.cachedPreview = null;
    }
    this.item = item;
    this.copy = copy;
    this.cachedLines = null;
    return true;
  }

  getPromptPreview(): string {
    if (this.cachedPreview === null) {
      this.cachedPreview = sanitizeStickyPromptPreview(this.item.text);
    }
    return this.cachedPreview;
  }

  isSteering(): boolean {
    return this.item.steering === true;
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

const VISIBLE_THINKING_CHAR_RE = /[^\s\p{Cf}\p{Mn}\p{Me}]/u;

function sanitizeThinkingText(text: string | undefined): string {
  if (!text) return "";
  const clean = sanitizeMultiline(text)
    .replace(/^(?:[ \t]*\n)+/, "")
    .trimEnd();
  return VISIBLE_THINKING_CHAR_RE.test(clean) ? clean : "";
}

function clipThinkingLine(line: string, maxWidth: number, colorEnabled: boolean): string {
  if (visibleWidth(line) <= maxWidth) {
    return colorEnabled ? closeOpenAnsiAtLineEnd(line) : stripTerminalSequences(line);
  }
  const clipped = truncateToWidth(line, maxWidth, "…");
  return colorEnabled ? closeOpenAnsiAtLineEnd(clipped) : stripTerminalSequences(clipped);
}

/** Cached assistant message item with semantic Markdown and Ctrl+T collapsible thinking. */
class AssistantMessageComponent implements Component {
  private item: AssistantTranscriptItem;
  private theme: ScreenTheme;
  private copy: ScreenCopy;
  private thinkingVisible: boolean;
  private showThinkingHideHint = false;
  private trailingGap = true;
  private markdown: TranscriptMarkdown;
  private lastSanitizedText: string;
  private lastSanitizedThinking: string;
  private cachedWidth = -1;
  private cachedLines: readonly string[] | null = null;
  private cachedThinkingWidth = -1;
  private cachedThinkingText: string | null = null;
  private cachedThinkingBody: readonly string[] | null = null;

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
    this.lastSanitizedThinking = sanitizeThinkingText(item.thinking);
    this.markdown = new TranscriptMarkdown(this.lastSanitizedText, theme, item.streaming === true);
  }

  hasRenderableThinking(): boolean {
    return this.lastSanitizedThinking.length > 0;
  }

  setShowThinkingHideHint(show: boolean): void {
    if (this.showThinkingHideHint === show) return;
    this.showThinkingHideHint = show;
    this.cachedLines = null;
  }

  isVisible(thinkingVisible: boolean): boolean {
    if (this.lastSanitizedText.trim().length > 0 || this.item.streaming === true) {
      return true;
    }
    if (!thinkingVisible) return false;
    return this.hasRenderableThinking();
  }

  update(item: AssistantTranscriptItem, copy: ScreenCopy, thinkingVisible: boolean): boolean {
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
      return false;
    }

    const wasHiddenAndStaysHidden = !this.thinkingVisible && !thinkingVisible;
    this.item = item;
    this.copy = copy;
    this.thinkingVisible = thinkingVisible;

    let sanitizedThinkingChanged = false;
    if (thinkingChanged) {
      const nextThinking = sanitizeThinkingText(item.thinking);
      if (nextThinking !== this.lastSanitizedThinking) {
        this.lastSanitizedThinking = nextThinking;
        sanitizedThinkingChanged = true;
        this.clearThinkingBodyCache();
      }
    }
    if (!thinkingVisible) {
      this.clearThinkingBodyCache();
    }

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

    // Hidden thinking updates and empty/whitespace-only thinking state changes do not alter lines.
    if (
      !textChanged &&
      !streamingChanged &&
      !copyChanged &&
      !visibilityChanged &&
      (wasHiddenAndStaysHidden || !sanitizedThinkingChanged)
    ) {
      return false;
    }
    this.cachedLines = null;
    return true;
  }

  setTrailingGap(gap: boolean): void {
    if (this.trailingGap === gap) return;
    this.trailingGap = gap;
    this.cachedLines = null;
  }

  private clearThinkingBodyCache(): void {
    this.cachedThinkingWidth = -1;
    this.cachedThinkingText = null;
    this.cachedThinkingBody = null;
  }

  private renderThinkingBody(safeWidth: number): readonly string[] {
    if (
      this.cachedThinkingBody !== null &&
      this.cachedThinkingWidth === safeWidth &&
      this.cachedThinkingText === this.lastSanitizedThinking
    ) {
      return this.cachedThinkingBody;
    }

    const indent = safeWidth >= 4 ? "  " : "";
    const bodyWidth = Math.max(1, safeWidth - indent.length);
    const body: string[] = [];
    let prevBlank = false;
    for (const rawLine of this.lastSanitizedThinking.split("\n")) {
      const trimmedLine = rawLine.trimEnd();
      if (trimmedLine.length === 0) {
        if (!prevBlank) {
          body.push("");
          prevBlank = true;
        }
        continue;
      }
      prevBlank = false;
      const wrapped = wrapTextWithAnsi(trimmedLine, bodyWidth);
      for (const part of wrapped) {
        const cleanPart = part.trimEnd();
        if (cleanPart.length === 0) continue;
        const row = `${indent}${this.theme.thinking(cleanPart)}`;
        body.push(clipThinkingLine(row, safeWidth, this.theme.colorEnabled));
      }
    }

    this.cachedThinkingWidth = safeWidth;
    this.cachedThinkingText = this.lastSanitizedThinking;
    this.cachedThinkingBody = body;
    return body;
  }

  invalidate(): void {
    this.markdown.invalidate();
    this.cachedLines = null;
    this.clearThinkingBodyCache();
  }

  render(width: number): readonly string[] {
    if (this.cachedLines !== null && this.cachedWidth === width) {
      return this.cachedLines;
    }
    this.cachedWidth = width;
    const safeWidth = Math.max(1, width);
    const lines: string[] = [];

    if (this.thinkingVisible && this.hasRenderableThinking()) {
      const styleHeader = this.theme.thinkingHeader ?? this.theme.dim;
      const title = this.copy.thinkingTitle;
      const hint = this.copy.thinkingHideHint;
      const showHint =
        this.showThinkingHideHint && visibleWidth(title) + 2 + visibleWidth(hint) <= safeWidth;
      const header = showHint
        ? `${styleHeader(title)}  ${this.theme.dim(hint)}`
        : styleHeader(title);
      lines.push(clipThinkingLine(header, safeWidth, this.theme.colorEnabled));

      for (const row of this.renderThinkingBody(safeWidth)) {
        lines.push(row);
      }

      if (this.lastSanitizedText.trim().length > 0) {
        lines.push("");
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

const NON_SHELL_VERB_RE =
  /^(Read|Edit|Write|List|Search|Input|Subagent|Run command|读取|编辑|写入|列出|搜索|输入|子 Agent|运行命令)(?=\s|$)/;

function boldNonShellVerb(primary: string, theme: ScreenTheme): string {
  if (!theme.colorEnabled || primary.length === 0 || primary.startsWith("\x1b[")) return primary;
  const verbMatch = NON_SHELL_VERB_RE.exec(primary);
  if (verbMatch) {
    const verb = verbMatch[1]!;
    return `${theme.bold(verb)}${primary.slice(verb.length)}`;
  }
  const splitIdx = primary.search(/[\s(]/);
  if (splitIdx <= 0) return theme.bold(primary);
  return `${theme.bold(primary.slice(0, splitIdx))}${primary.slice(splitIdx)}`;
}

function formatReadLineCount(count: number, locale: ScreenLocale, theme: ScreenTheme): string {
  if (locale === "zh") return theme.dim(`（${count} 行）`);
  return ` ${theme.dim(`(${count} ${count === 1 ? "line" : "lines"})`)}`;
}

interface ToolHighlightFrameHost {
  readonly pool: ToolHighlightCachePool;
  run<T>(fn: (budget: HighlightBudget) => T): T;
}

function sameMetricsValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) return false;
  const oa = a as Record<string, unknown>;
  const ob = b as Record<string, unknown>;
  const keys = Object.keys(oa);
  return (
    keys.length === Object.keys(ob).length && keys.every((k) => sameMetricsValue(oa[k], ob[k]))
  );
}

function sameToolOutcome(a: ToolCallMetrics | undefined, b: ToolCallMetrics | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    FAILED_METRIC_PHASES.has(a.phase) === FAILED_METRIC_PHASES.has(b.phase) &&
    ACTIVE_METRIC_PHASES.has(a.phase) === ACTIVE_METRIC_PHASES.has(b.phase) &&
    Boolean(a.approvalPending) === Boolean(b.approvalPending) &&
    Boolean(a.isLive) === Boolean(b.isLive) &&
    Boolean(a.subagent?.running) === Boolean(b.subagent?.running) &&
    a.category === b.category &&
    a.command?.exitCode === b.command?.exitCode &&
    a.command?.signal === b.command?.signal &&
    a.command?.background === b.command?.background &&
    sameMetricsValue(a.result, b.result)
  );
}

const INLINE_METRICS_MIN_GAP = 2;

/**
 * Cached Pi-style tool call surface component.
 *
 * Renders full-width soft status-tinted cards (pending / ok / error) with 1-space inset,
 * prominent `$ command` headers for shell calls, clear bold verb + target for non-shell tools,
 * compact right-aligned metrics on the first line when the collapsed single-line header fits
 * (with fallback stats row when long, multiline, expanded, or narrow), and left-aligned output
 * capped to 5 visual rows collapsed with localized omission + Ctrl+O hint above the preview.
 */
class ToolCallComponent implements Component {
  private item: ToolTranscriptItem;
  private opts: TranscriptRenderOptions;
  private readonly highlightHost: ToolHighlightFrameHost;
  private palette: ToolHighlightPalette;
  private bounded: BoundedToolOutput;
  private header: ToolHeaderParts;
  private metrics: ToolCallMetrics | undefined;
  private collapsed: CollapsedToolSummary;
  private highlightContext: ToolOutputHighlightContext;
  private classification: ReadOnlyToolClassification | null;
  private version = 0;
  private trailingGap = true;
  private showExpandHint = false;
  private showCollapseHint = false;
  private cachedWidth = -1;
  private cachedLines: readonly string[] | null = null;
  private cachedStatsWidth = -1;
  private cachedStatsLine: string | null = null;
  private cachedInlineMetrics: InlineToolStats | null | undefined = undefined;
  private cachedInlineMode = false;
  private wrappedMemoWidth = -1;
  private wrappedMemoTone: ToolSurfaceTone | null = null;
  private wrappedMemoTheme: ScreenTheme | null = null;
  private wrappedLineMemo = new Map<string, readonly string[]>();
  private lastBudgetDegradedCount = 0;
  private lastExpandedHasOutput = false;
  private lastExpandedOutputWidth = -1;
  private lastExpandedFrame: {
    readonly width: number;
    readonly shadedBody: readonly string[];
    readonly hasOutputSection: boolean;
    readonly tone: ToolSurfaceTone;
  } | null = null;

  constructor(
    item: ToolTranscriptItem,
    opts: TranscriptRenderOptions,
    highlightHost: ToolHighlightFrameHost,
  ) {
    this.item = item;
    this.opts = opts;
    this.highlightHost = highlightHost;
    this.palette = createToolHighlightPalette(opts.theme);
    this.bounded = this.computeBounded(item, opts);
    this.header = formatToolHeader(item, opts.copy.locale);
    this.metrics = item.metrics ?? item.getMetrics?.();
    this.collapsed = this.summarize(item, this.metrics);
    this.highlightContext = this.buildHighlightContext();
    this.classification = classifyReadOnlyTool(item, this.collapsed.failed);
  }

  private summarize(
    item: ToolTranscriptItem,
    metrics: ToolCallMetrics | undefined,
  ): CollapsedToolSummary {
    const withMetrics =
      item.metrics === metrics ? item : { ...item, ...(metrics !== undefined ? { metrics } : {}) };
    return summarizeToolOutput(
      withMetrics,
      this.bounded,
      this.opts.copy.locale,
      this.header.command,
    );
  }

  private buildHighlightContext(): ToolOutputHighlightContext {
    return {
      toolName: this.item.name,
      ...(this.item.summary ? { summary: sanitizeAndRedactSingleLine(this.item.summary) } : {}),
      ...(this.header.command !== undefined ? { command: this.header.command } : {}),
      diffMode: this.collapsed.diffMode,
      preSanitized: true,
    };
  }

  private computeBounded(
    item: ToolTranscriptItem,
    opts: TranscriptRenderOptions,
  ): BoundedToolOutput {
    const sourceLines =
      item.lines !== undefined
        ? item.lines
        : item.output !== undefined && item.output.length > 0
          ? [item.output]
          : [];
    return boundToolLines(
      sourceLines,
      opts.maxStoredToolLines,
      opts.toolCollapseHead,
      item.totalLines,
      undefined,
      item.headLines,
    );
  }

  update(item: ToolTranscriptItem, opts: TranscriptRenderOptions): boolean {
    const nextMetrics = item.metrics ?? item.getMetrics?.();
    const contentSame =
      this.item.name === item.name &&
      this.item.summary === item.summary &&
      this.item.command === item.command &&
      this.item.description === item.description &&
      this.item.origin === item.origin &&
      this.item.originKey === item.originKey &&
      this.item.status === item.status &&
      this.item.output === item.output &&
      sameStringArray(this.item.lines, item.lines) &&
      this.item.totalLines === item.totalLines &&
      this.item.headLines === item.headLines &&
      this.item.isDiff === item.isDiff &&
      sameMetricsValue(this.metrics, nextMetrics) &&
      Boolean(this.item.getMetrics) === Boolean(item.getMetrics);
    const optsSame =
      this.opts.theme === opts.theme &&
      this.opts.copy === opts.copy &&
      this.opts.toolsExpanded === opts.toolsExpanded &&
      this.opts.toolCollapseHead === opts.toolCollapseHead &&
      this.opts.toolCollapseTail === opts.toolCollapseTail &&
      this.opts.maxExpandedToolLines === opts.maxExpandedToolLines &&
      this.opts.maxStoredToolLines === opts.maxStoredToolLines;
    if (contentSame && optsSame) {
      this.item = item;
      return false;
    }

    const outputChanged =
      this.item.output !== item.output ||
      !sameStringArray(this.item.lines, item.lines) ||
      this.item.totalLines !== item.totalLines ||
      this.item.headLines !== item.headLines ||
      this.opts.maxStoredToolLines !== opts.maxStoredToolLines ||
      this.opts.toolCollapseHead !== opts.toolCollapseHead;
    const headerChanged =
      this.item.name !== item.name ||
      this.item.summary !== item.summary ||
      this.item.command !== item.command ||
      this.item.description !== item.description ||
      this.opts.copy.locale !== opts.copy.locale;
    const originChanged =
      this.item.origin !== item.origin || this.item.originKey !== item.originKey;
    const outcomeChanged =
      (this.metrics === undefined) !== (nextMetrics === undefined) ||
      !sameToolOutcome(this.metrics, nextMetrics);
    const summaryChanged =
      outputChanged ||
      headerChanged ||
      this.item.status !== item.status ||
      this.item.isDiff !== item.isDiff ||
      outcomeChanged;

    if (this.opts.theme !== opts.theme) {
      this.palette = createToolHighlightPalette(opts.theme);
      this.clearWrappedMemo();
    }
    if (!opts.toolsExpanded && this.wrappedLineMemo.size > 0) {
      this.clearWrappedMemo();
    }
    this.item = item;
    this.opts = opts;
    this.metrics = nextMetrics;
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
      this.collapsed = this.summarize(item, nextMetrics);
    }
    if (headerChanged || summaryChanged) {
      this.highlightContext = this.buildHighlightContext();
    }
    if (summaryChanged || originChanged) {
      this.classification = classifyReadOnlyTool(item, this.collapsed.failed);
    }
    this.cachedStatsLine = null;
    this.cachedInlineMetrics = undefined;
    this.cachedInlineMode = false;
    this.cachedLines = null;
    this.lastBudgetDegradedCount = 0;
    this.lastExpandedFrame = null;
    this.lastExpandedOutputWidth = -1;
    return true;
  }

  isLive(): boolean {
    const m = this.metrics;
    return (
      this.item.getMetrics !== undefined &&
      (m === undefined ||
        m.isLive ||
        m.subagent?.running === true ||
        ACTIVE_METRIC_PHASES.has(m.phase))
    );
  }

  refreshLive(width: number): boolean {
    const sampler = this.item.getMetrics;
    if (!sampler) return false;
    const next = sampler();
    if (next === undefined) return false;
    const safeWidth = Math.max(1, width);
    const outcomeChanged = this.metrics === undefined || !sameToolOutcome(this.metrics, next);
    let metricsChanged = true;

    if (this.cachedLines !== null && this.cachedWidth === width) {
      if (this.cachedInlineMode) {
        const nextInline = renderInlineToolStats(next, this.opts.theme, this.opts.copy.locale);
        metricsChanged =
          this.cachedInlineMetrics === undefined ||
          this.cachedInlineMetrics?.styled !== nextInline?.styled ||
          this.cachedInlineMetrics?.reservedWidth !== nextInline?.reservedWidth;
        this.cachedInlineMetrics = nextInline;
        this.cachedStatsLine = null;
      } else {
        const innerWidth = toolSurfaceInnerWidth(safeWidth);
        const nextStats = normalizeStatsRow(
          renderToolStats(next, innerWidth + 2, this.opts.theme, this.opts.copy.locale),
        );
        metricsChanged = this.cachedStatsWidth !== safeWidth || this.cachedStatsLine !== nextStats;
        this.cachedStatsWidth = safeWidth;
        this.cachedStatsLine = nextStats;
        this.cachedInlineMetrics = undefined;
      }
    } else {
      this.cachedStatsLine = null;
      this.cachedInlineMetrics = undefined;
      this.cachedInlineMode = false;
    }

    this.metrics = next;
    if (outcomeChanged) {
      this.collapsed = this.summarize(this.item, next);
      this.highlightContext = this.buildHighlightContext();
      this.classification = classifyReadOnlyTool(this.item, this.collapsed.failed);
    }
    if (
      !metricsChanged &&
      !outcomeChanged &&
      this.cachedLines !== null &&
      this.cachedWidth === width
    ) {
      return false;
    }
    this.cachedLines = null;
    this.lastBudgetDegradedCount = 0;
    this.lastExpandedFrame = null;
    this.lastExpandedOutputWidth = -1;
    return true;
  }

  getBudgetDegradedCount(): number {
    return this.lastBudgetDegradedCount;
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
      this.classification?.origin ??
      (this.item.origin ? sanitizeAndRedactSingleLine(this.item.origin) : "");
    return `o:${displayOrigin}`;
  }

  hasExpandableDetail(width?: number): boolean {
    if (this.collapsed.hiddenLines > 0) return true;
    if (extractCommandDescription(this.header).length > 0) return true;
    if (width !== undefined) {
      const innerWidth = toolSurfaceInnerWidth(Math.max(1, width));
      const command = extractCommandText(this.header);
      if (command !== undefined && isCommandHeaderTruncated(command, innerWidth)) return true;
      if (hasCollapsedPreviewOverflow(this.collapsed.rows, innerWidth)) return true;
    }
    return false;
  }

  hasExpandedOutput(width: number): boolean {
    const safeWidth = Math.max(1, width);
    if (this.lastExpandedOutputWidth === safeWidth) {
      return this.lastExpandedHasOutput;
    }
    if (this.collapsed.hiddenLines > 0 && this.bounded.lines.length > 0) return true;
    if (extractCommandDescription(this.header).length > 0) return true;
    const innerWidth = toolSurfaceInnerWidth(safeWidth);
    const command = extractCommandText(this.header);
    if (command !== undefined && isCommandHeaderTruncated(command, innerWidth)) return true;
    if (
      this.bounded.lines.length > 0 &&
      hasCollapsedPreviewOverflow(this.collapsed.rows, innerWidth)
    ) {
      return true;
    }
    return false;
  }

  getRenderedExpandedOutput(width: number): boolean | undefined {
    const safeWidth = Math.max(1, width);
    return this.lastExpandedOutputWidth === safeWidth ? this.lastExpandedHasOutput : undefined;
  }

  willRenderExpandHint(width: number): boolean {
    if (this.opts.toolsExpanded) return false;
    const innerWidth = toolSurfaceInnerWidth(Math.max(1, width));
    const command = extractCommandText(this.header);
    if (command !== undefined && isCommandHeaderTruncated(command, innerWidth)) {
      return true;
    }
    if (this.collapsed.rows.length > 0) {
      return (
        this.collapsed.hiddenLines > 0 ||
        hasCollapsedPreviewOverflow(this.collapsed.rows, innerWidth)
      );
    }
    return false;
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

  reapplyCollapseHint(show: boolean, width: number): readonly string[] | null {
    if (this.showCollapseHint === show) return null;
    this.showCollapseHint = show;
    this.cachedLines = null;
    const safeWidth = Math.max(1, width);
    if (this.opts.toolsExpanded && this.lastExpandedFrame?.width === safeWidth) {
      this.cachedWidth = width;
      return this.finalizeExpandedRender(
        this.lastExpandedFrame.shadedBody,
        this.lastExpandedFrame.hasOutputSection,
        safeWidth,
        toolSurfaceInnerWidth(safeWidth),
        this.lastExpandedFrame.tone,
        this.lastBudgetDegradedCount,
      );
    }
    return this.render(width);
  }

  private clearWrappedMemo(): void {
    this.wrappedLineMemo.clear();
    this.wrappedMemoWidth = -1;
    this.wrappedMemoTone = null;
    this.wrappedMemoTheme = null;
  }

  invalidate(): void {
    this.cachedStatsLine = null;
    this.cachedInlineMetrics = undefined;
    this.cachedInlineMode = false;
    this.cachedLines = null;
    this.lastBudgetDegradedCount = 0;
    this.lastExpandedFrame = null;
    this.lastExpandedOutputWidth = -1;
  }

  private renderCommandHeader(
    command: string,
    innerWidth: number,
  ): {
    readonly rows: readonly string[];
    readonly truncated: boolean;
    readonly wouldTruncateCollapsed: boolean;
    readonly fitsSingleLine: boolean;
    readonly budgetDegraded: boolean;
  } {
    const { theme } = this.opts;
    let styledCommand = command;
    let budgetDegraded = false;
    if (this.palette.colorEnabled) {
      const res = this.highlightHost.run((budget) =>
        highlightBashCommand(command, this.palette, { budget, preSanitized: true }),
      );
      styledCommand = res.line;
      budgetDegraded = res.budgetDegraded;
    }

    const wrapped = wrapCommandHeader(
      styledCommand,
      `${theme.bold("$")} `,
      innerWidth,
      !this.opts.toolsExpanded,
    );
    const wouldTruncateCollapsed =
      this.opts.toolsExpanded &&
      (innerWidth <= 2
        ? visibleWidth(command) > Math.max(0, innerWidth - 2)
        : wrapped.lines.length > COLLAPSED_COMMAND_MAX_ROWS);
    const rows = [...wrapped.lines];

    const origin = this.item.origin ? sanitizeAndRedactSingleLine(this.item.origin) : "";
    const desc = this.opts.toolsExpanded ? extractCommandDescription(this.header) : "";
    const metaText = origin && desc ? `[${origin}]  ${desc}` : origin ? `[${origin}]` : desc;
    if (metaText) {
      if (this.opts.toolsExpanded && visibleWidth(metaText) > innerWidth) {
        const metaWrapped = wrapTextWithAnsi(metaText, innerWidth);
        for (const part of metaWrapped) {
          rows.push(truncateToWidth(theme.dim(part), innerWidth, "…"));
        }
      } else {
        rows.push(truncateToWidth(theme.dim(metaText), innerWidth, "…"));
      }
    }

    return {
      rows,
      truncated: wrapped.truncated,
      wouldTruncateCollapsed,
      fitsSingleLine: !wrapped.truncated && rows.length === 1,
      budgetDegraded,
    };
  }

  private renderNonShellHeader(innerWidth: number): {
    readonly rows: readonly string[];
    readonly fitsSingleLine: boolean;
    readonly firstLineWidth: number;
    readonly budgetDegraded: boolean;
  } {
    const { theme, copy } = this.opts;
    const toolName = normalizeToolName(this.item.name);
    const isSuccessful = this.item.status === "done" && !this.collapsed.failed;
    const isSuccessfulReadFile = isSuccessful && toolName === "read_file";

    let primaryText = this.header.primary;
    let secondaryPart = this.header.secondary ? `  ${theme.dim(this.header.secondary)}` : "";
    let budgetDegraded = false;
    if (this.palette.colorEnabled) {
      const styled = this.highlightHost.run((budget) =>
        highlightToolHeaderParts(this.header, this.item, this.palette, {
          budget,
          preSanitized: true,
        }),
      );
      primaryText = styled.primary;
      secondaryPart = styled.secondary ? `  ${styled.secondary}` : "";
      budgetDegraded = styled.budgetDegraded;
    }

    const originPrefix = this.item.origin
      ? `${theme.dim(`[${sanitizeAndRedactSingleLine(this.item.origin)}]`)} `
      : "";
    const readCountPart =
      this.metrics === undefined && isSuccessfulReadFile && this.bounded.totalLines > 0
        ? formatReadLineCount(this.bounded.totalLines, copy.locale, theme)
        : "";
    const headerLine = `${originPrefix}${boldNonShellVerb(primaryText, theme)}${secondaryPart}${readCountPart}`;
    const headerWidth = visibleWidth(headerLine);

    if (this.opts.toolsExpanded && headerWidth > innerWidth) {
      return {
        rows: padPrefixWrapAnsi(headerLine, innerWidth, "", "  "),
        fitsSingleLine: false,
        firstLineWidth: innerWidth,
        budgetDegraded,
      };
    }
    if (headerWidth <= innerWidth) {
      return {
        rows: [headerLine],
        fitsSingleLine: true,
        firstLineWidth: headerWidth,
        budgetDegraded,
      };
    }
    return {
      rows: [truncateToWidth(headerLine, innerWidth, "…")],
      fitsSingleLine: false,
      firstLineWidth: innerWidth,
      budgetDegraded,
    };
  }

  render(width: number): readonly string[] {
    if (this.cachedLines !== null && this.cachedWidth === width) {
      return this.cachedLines;
    }
    this.cachedWidth = width;
    const safeWidth = Math.max(1, width);
    const innerWidth = toolSurfaceInnerWidth(safeWidth);
    const { theme, copy } = this.opts;
    const tone = resolveToolSurfaceTone(this.item, this.metrics, this.collapsed.failed);
    const innerRows: string[] = [];
    let shadedLines: string[] | null = null;

    const command = extractCommandText(this.header);
    let commandTruncated = false;
    let commandWouldTruncateCollapsed = false;
    let headerFitsSingleLine = false;
    let headerFirstLineWidth = -1;
    let budgetDegradedCount = 0;

    if (command !== undefined) {
      const cmdHeader = this.renderCommandHeader(command, innerWidth);
      innerRows.push(...cmdHeader.rows);
      commandTruncated = cmdHeader.truncated;
      commandWouldTruncateCollapsed = cmdHeader.wouldTruncateCollapsed;
      headerFitsSingleLine = cmdHeader.fitsSingleLine;
      if (cmdHeader.budgetDegraded) budgetDegradedCount += 1;
    } else {
      const nonShell = this.renderNonShellHeader(innerWidth);
      innerRows.push(...nonShell.rows);
      headerFitsSingleLine = nonShell.fitsSingleLine;
      headerFirstLineWidth = nonShell.firstLineWidth;
      if (nonShell.budgetDegraded) budgetDegradedCount += 1;
    }

    let inlinedMetrics = false;
    if (
      !this.opts.toolsExpanded &&
      headerFitsSingleLine &&
      innerRows.length === 1 &&
      this.metrics !== undefined
    ) {
      const inlineMetrics = this.renderInlineMetrics();
      if (inlineMetrics !== null) {
        const firstRow = innerRows[0]!;
        const headerW = headerFirstLineWidth >= 0 ? headerFirstLineWidth : visibleWidth(firstRow);
        if (headerW + INLINE_METRICS_MIN_GAP + inlineMetrics.reservedWidth <= innerWidth) {
          const gap = innerWidth - headerW - inlineMetrics.width;
          const safeHeader = theme.colorEnabled ? closeOpenAnsiAtLineEnd(firstRow) : firstRow;
          innerRows[0] = `${safeHeader}${" ".repeat(gap)}${inlineMetrics.styled}`;
          inlinedMetrics = true;
        }
      }
    }
    this.cachedInlineMode = inlinedMetrics;

    const retained = this.bounded.lines;

    if (!this.opts.toolsExpanded) {
      this.lastExpandedFrame = null;
      this.lastExpandedOutputWidth = -1;
      if (this.wrappedLineMemo.size > 0) {
        this.clearWrappedMemo();
      }
      if (this.collapsed.rows.length > 0) {
        const preview = this.palette.colorEnabled
          ? this.highlightHost.run((budget) =>
              formatCollapsedPreview(
                this.collapsed.rows,
                (row, boundedText) => {
                  const res = highlightCollapsedToolRow(
                    boundedText === row.text ? row : { ...row, text: boundedText },
                    this.palette,
                    this.highlightContext,
                    { budget, preSanitized: true },
                  );
                  if (res.budgetDegraded) budgetDegradedCount += 1;
                  return res.line;
                },
                innerWidth,
                this.collapsed.failed,
              ),
            )
          : formatCollapsedPreview(
              this.collapsed.rows,
              (_row, boundedText) => boundedText,
              innerWidth,
              this.collapsed.failed,
            );

        if (preview.lines.length > 0) {
          const hasOmission = this.collapsed.hiddenLines > 0 || preview.overflow;
          if (hasOmission) {
            const toolName = normalizeToolName(this.item.name);
            const isShellTail =
              !this.collapsed.failed &&
              !this.collapsed.diffMode &&
              !preview.overflow &&
              (command !== undefined ||
                toolName === "exec_command" ||
                toolName === "bash" ||
                toolName === "shell" ||
                toolName === "run_command") &&
              (this.item.status === "running" || this.item.status === "done");
            innerRows.push(
              formatOmissionLine(
                isShellTail ? this.collapsed.hiddenLines : null,
                this.showExpandHint,
                copy.locale,
                innerWidth,
                theme,
              ),
            );
          }
          innerRows.push(...preview.lines);
          if (!hasOmission && commandTruncated && this.showExpandHint) {
            innerRows.push(formatCommandExpandHint(copy.locale, innerWidth, theme));
          }
        } else if (commandTruncated && this.showExpandHint) {
          innerRows.push(formatCommandExpandHint(copy.locale, innerWidth, theme));
        }
      } else if (commandTruncated && this.showExpandHint) {
        innerRows.push(formatCommandExpandHint(copy.locale, innerWidth, theme));
      }
    } else {
      let hasOutputSection = false;
      let expandedHasOutput =
        (this.collapsed.hiddenLines > 0 && retained.length > 0) ||
        extractCommandDescription(this.header).length > 0 ||
        commandWouldTruncateCollapsed;
      if (retained.length === 0) {
        if (this.wrappedLineMemo.size > 0) {
          this.clearWrappedMemo();
        }
        shadedLines = shadeToolSurfaceBlock(innerRows, safeWidth, tone, theme);
      } else {
        innerRows.push("");
        hasOutputSection = true;
        const inset = toolSurfaceInset(safeWidth);
        const padLeft = inset > 0 ? " ".repeat(inset) : "";
        const shadeInnerRow = (row: string): string =>
          theme.toolSurface.shadeRow(tone, row.length === 0 ? "" : `${padLeft}${row}`, safeWidth);
        const outLines = shadeToolSurfaceBlock(innerRows, safeWidth, tone, theme);
        const bodyWidth = innerWidth;
        const head = this.opts.toolCollapseHead;
        const tail = this.opts.toolCollapseTail;
        const total = this.bounded.totalLines;
        const maxExp = Math.max(head + tail + 2, this.opts.maxExpandedToolLines);
        const maxMemoEntries = Math.min(2_048, Math.max(64, maxExp + tail));
        const prevMemo =
          this.wrappedMemoWidth === safeWidth &&
          this.wrappedMemoTone === tone &&
          this.wrappedMemoTheme === theme
            ? this.wrappedLineMemo
            : null;
        const nextMemo = new Map<string, readonly string[]>();
        const plainWrapCounts =
          !expandedHasOutput && this.collapsed.rows.length > 0 ? new Map<string, number>() : null;
        const cache = this.highlightHost.pool.get(this.item.id);
        const pushWindow = (start: number, end: number): void => {
          const runWin = (budget?: HighlightBudget) =>
            cache.highlightVisibleWindow(
              retained,
              { start, end },
              this.highlightContext,
              this.palette,
              budget,
            );
          const res = this.palette.colorEnabled ? this.highlightHost.run(runWin) : runWin();
          budgetDegradedCount += res.stats.budgetDegradedCount;
          for (let lineIdx = 0; lineIdx < res.lines.length; lineIdx += 1) {
            const styled = res.lines[lineIdx]!;
            let rows = prevMemo?.get(styled);
            let inNext = false;
            if (rows === undefined) {
              rows = nextMemo.get(styled);
              if (rows !== undefined) {
                inNext = true;
              } else {
                const wrapped = wrapTextWithAnsi(styled, bodyWidth);
                if (wrapped.length === 0) {
                  rows = [shadeInnerRow("")];
                } else {
                  const built = new Array<string>(wrapped.length);
                  for (let i = 0; i < wrapped.length; i += 1) {
                    const row = wrapped[i]!;
                    const fitted =
                      visibleWidth(row) <= bodyWidth ? row : truncateToWidth(row, bodyWidth, "…");
                    built[i] = shadeInnerRow(fitted);
                  }
                  rows = built;
                }
              }
            }
            if (!inNext && nextMemo.size < maxMemoEntries) {
              nextMemo.set(styled, rows);
            }
            if (plainWrapCounts !== null) {
              const plain = retained[start + lineIdx];
              if (plain !== undefined && !plainWrapCounts.has(plain)) {
                plainWrapCounts.set(plain, rows.length);
              }
            }
            for (let i = 0; i < rows.length; i += 1) {
              outLines.push(rows[i]!);
            }
          }
        };

        if (retained.length <= maxExp && this.bounded.droppedMiddle === 0) {
          pushWindow(0, retained.length);
        } else if (this.bounded.droppedMiddle > 0 && retained.length <= maxExp) {
          const splitAt = this.bounded.headCount;
          pushWindow(0, splitAt);
          outLines.push(
            shadeInnerRow(
              truncateToWidth(
                theme.dim(copy.toolOutputTruncated(this.bounded.droppedMiddle)),
                innerWidth,
                "…",
              ),
            ),
          );
          pushWindow(splitAt, retained.length);
        } else {
          const shownHead = Math.max(head, Math.floor(maxExp / 2));
          const shownTail = Math.max(tail, maxExp - shownHead);
          const tailStart = retained.length - shownTail;
          const omitted = Math.max(1, total - shownHead - shownTail);
          pushWindow(0, shownHead);
          outLines.push(
            shadeInnerRow(
              truncateToWidth(theme.dim(copy.toolOutputTruncated(omitted)), innerWidth, "…"),
            ),
          );
          pushWindow(tailStart, retained.length);
        }

        if (plainWrapCounts !== null) {
          const maxCharsPerRow = Math.max(
            256,
            innerWidth * (COLLAPSED_PREVIEW_MAX_VISUAL_ROWS + 2),
          );
          let visualRows = 0;
          for (const row of this.collapsed.rows) {
            if (row.text.length > maxCharsPerRow) {
              visualRows = COLLAPSED_PREVIEW_MAX_VISUAL_ROWS + 1;
            } else {
              const known = plainWrapCounts.get(row.text);
              if (known !== undefined) {
                visualRows += known;
              } else if (visibleWidth(row.text) <= innerWidth) {
                visualRows += 1;
              } else {
                visualRows += Math.max(1, wrapTextWithAnsi(row.text, innerWidth).length);
              }
            }
            if (visualRows > COLLAPSED_PREVIEW_MAX_VISUAL_ROWS) {
              expandedHasOutput = true;
              break;
            }
          }
        }

        this.wrappedMemoWidth = safeWidth;
        this.wrappedMemoTone = tone;
        this.wrappedMemoTheme = theme;
        this.wrappedLineMemo = nextMemo;
        shadedLines = outLines;
      }

      this.lastExpandedHasOutput = expandedHasOutput;
      this.lastExpandedOutputWidth = safeWidth;
      this.lastExpandedFrame = {
        width: safeWidth,
        shadedBody: shadedLines,
        hasOutputSection,
        tone,
      };
      return this.finalizeExpandedRender(
        shadedLines,
        hasOutputSection,
        safeWidth,
        innerWidth,
        tone,
        budgetDegradedCount,
      );
    }

    if (!inlinedMetrics) {
      const statsRow = this.renderStatsLine(safeWidth);
      const fallbackStatus =
        statsRow.length === 0
          ? formatFallbackToolStatus(this.item.status, this.collapsed.failed, copy, theme)
          : "";
      const footerRow =
        statsRow.length > 0
          ? statsRow
          : fallbackStatus.length > 0
            ? truncateToWidth(fallbackStatus, innerWidth, "…")
            : "";
      if (footerRow.length > 0) {
        innerRows.push(footerRow);
      }
    }

    return this.finalizeToolLines(
      shadeToolSurfaceBlock(innerRows, safeWidth, tone, theme),
      safeWidth,
      tone,
      budgetDegradedCount,
    );
  }

  private finalizeExpandedRender(
    shadedBody: readonly string[],
    hasOutputSection: boolean,
    safeWidth: number,
    innerWidth: number,
    tone: ToolSurfaceTone,
    budgetDegradedCount: number,
  ): readonly string[] {
    const { theme, copy } = this.opts;
    const statsRow = this.renderStatsLine(safeWidth);
    const fallbackStatus =
      statsRow.length === 0
        ? formatFallbackToolStatus(this.item.status, this.collapsed.failed, copy, theme)
        : "";
    const footerRow =
      statsRow.length > 0
        ? statsRow
        : fallbackStatus.length > 0
          ? truncateToWidth(fallbackStatus, innerWidth, "…")
          : "";
    const collapseHint = this.showCollapseHint ? theme.dim(copy.toolOutputCollapseHint) : "";

    const footerTarget: string[] = [];
    if (footerRow.length > 0 && collapseHint.length > 0) {
      if (hasOutputSection) footerTarget.push("");
      const inlineWithHint =
        this.metrics !== undefined && statsRow.length > 0
          ? renderToolStatsWithHint(
              this.metrics,
              copy.toolOutputCollapseHint,
              innerWidth + 2,
              theme,
              copy.locale,
            )
          : null;
      if (inlineWithHint !== null) {
        footerTarget.push(normalizeStatsRow(inlineWithHint));
      } else {
        const combined =
          statsRow.length === 0 ? `${footerRow}${theme.dim(" | ")}${collapseHint}` : "";
        if (combined.length > 0 && visibleWidth(combined) <= innerWidth) {
          footerTarget.push(combined);
        } else {
          footerTarget.push(truncateToWidth(collapseHint, innerWidth, "…"));
          footerTarget.push(footerRow);
        }
      }
    } else if (footerRow.length > 0) {
      if (hasOutputSection) footerTarget.push("");
      footerTarget.push(footerRow);
    } else if (collapseHint.length > 0) {
      if (hasOutputSection) footerTarget.push("");
      footerTarget.push(truncateToWidth(collapseHint, innerWidth, "…"));
    }

    const lines =
      footerTarget.length > 0
        ? [...shadedBody, ...shadeToolSurfaceBlock(footerTarget, safeWidth, tone, theme)]
        : shadedBody.slice();
    return this.finalizeToolLines(lines, safeWidth, tone, budgetDegradedCount);
  }

  private finalizeToolLines(
    lines: string[],
    safeWidth: number,
    tone: ToolSurfaceTone,
    budgetDegradedCount: number,
  ): readonly string[] {
    const { theme } = this.opts;
    if (
      lines.length > 0 &&
      hasToolSurfaceShading(theme) &&
      extractCommandText(this.header) !== undefined
    ) {
      const padRow = theme.toolSurface.shadeRow(tone, "", safeWidth);
      lines.unshift(padRow);
      lines.push(padRow);
    }
    if (this.trailingGap) {
      lines.push("");
    }
    this.lastBudgetDegradedCount = budgetDegradedCount;
    this.cachedLines = budgetDegradedCount > 0 ? null : lines;
    return lines;
  }

  private renderInlineMetrics(): InlineToolStats | null {
    if (this.cachedInlineMetrics !== undefined) {
      return this.cachedInlineMetrics;
    }
    const next =
      this.metrics !== undefined
        ? renderInlineToolStats(this.metrics, this.opts.theme, this.opts.copy.locale)
        : null;
    this.cachedInlineMetrics = next;
    return next;
  }

  private renderStatsLine(safeWidth: number): string {
    if (this.cachedStatsLine !== null && this.cachedStatsWidth === safeWidth) {
      return this.cachedStatsLine;
    }
    const innerWidth = toolSurfaceInnerWidth(safeWidth);
    const line =
      this.metrics !== undefined
        ? normalizeStatsRow(
            renderToolStats(this.metrics, innerWidth + 2, this.opts.theme, this.opts.copy.locale),
          )
        : "";
    this.cachedStatsWidth = safeWidth;
    this.cachedStatsLine = line;
    return line;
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

  update(item: NoticeTranscriptItem): boolean {
    if (this.item.text === item.text && this.item.tone === item.tone) return false;
    this.item = item;
    this.cachedLines = null;
    return true;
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
  | { readonly kind: "user"; readonly id: string; readonly component: UserMessageComponent }
  | {
      readonly kind: "assistant";
      readonly id: string;
      readonly component: AssistantMessageComponent;
    }
  | { readonly kind: "tool"; readonly id: string; readonly component: ToolCallComponent }
  | {
      readonly kind: "tool-group";
      readonly id: string;
      readonly memberIds: readonly string[];
      readonly component: ToolGroupComponent;
    }
  | { readonly kind: "notice"; readonly id: string; readonly component: NoticeComponent };

interface TranscriptRenderSnapshot {
  readonly width: number;
  readonly version: number;
  readonly lines: readonly string[];
  readonly index: StickyPromptLayoutIndex;
  readonly budgetDegraded: boolean;
  readonly budgetDegradedCount: number;
  readonly degradedChildIndices: readonly number[];
  readonly retryExhausted: boolean;
  renderedOnce: boolean;
}

/**
 * Transcript container with id-keyed reconciliation.
 *
 * Unchanged items retain their component instances and cached rendered line arrays by
 * identity, allowing `Container` and the full-screen transcript viewport to skip re-wrapping
 * and re-diffing settled transcript rows on every streaming tick.
 */
export class TranscriptView extends Container implements StickyPromptSource {
  private readonly bannerComponent: BannerComponent;
  private readonly entries = new Map<string, ItemComponentEntry>();
  private readonly liveTools = new Set<ToolCallComponent>();
  private readonly toolGroups = new Map<string, ToolGroupComponent>();
  private readonly toolHighlightPool = new ToolHighlightCachePool();
  private readonly requestRenderHook: (() => void) | undefined;
  private readonly onLiveToolsEmptyHook: (() => void) | undefined;
  private readonly createFrameBudgetHook: (() => HighlightBudget) | undefined;
  private readonly maxBudgetRetries: number;
  private activeToolHighlightBudget: HighlightBudget | null = null;
  private toolHighlightSpentMs = 0;
  private toolHighlightSliceStartMs = 0;
  private budgetRetryCount = 0;
  private budgetStallCount = 0;
  private readonly toolHighlightHost: ToolHighlightFrameHost = {
    pool: this.toolHighlightPool,
    run: (fn) => {
      if (this.activeToolHighlightBudget?.exhausted) {
        return fn(this.activeToolHighlightBudget);
      }
      const sliceStart = performance.now();
      this.toolHighlightSliceStartMs = sliceStart;
      this.activeToolHighlightBudget ??=
        this.createFrameBudgetHook?.() ??
        this.toolHighlightPool.createFrameBudget(
          undefined,
          () =>
            this.toolHighlightSpentMs +
            Math.max(0, performance.now() - this.toolHighlightSliceStartMs),
        );
      try {
        return fn(this.activeToolHighlightBudget);
      } finally {
        this.toolHighlightSpentMs += Math.max(0, performance.now() - sliceStart);
      }
    },
  };
  private order: string[] = [];
  private renderNodes: RenderedTranscriptNode[] = [];
  private expandHintsDirty = true;
  private lastExpandHintWidth = -1;
  private collapseHintsDirty = true;
  private lastCollapseHintWidth = -1;
  private tailPrevExpandedOutput: boolean | null = null;
  private version = 0;
  private tailDirty = false;
  private snapshot: TranscriptRenderSnapshot | null = null;
  private opts: TranscriptRenderOptions;

  private bannerRef: SessionBanner | null;

  constructor(
    banner: SessionBanner | null,
    opts: TranscriptRenderOptions,
    hooks?: TranscriptViewHooks,
  ) {
    super();
    this.opts = opts;
    this.bannerRef = banner;
    this.requestRenderHook = hooks?.requestRender;
    this.onLiveToolsEmptyHook = hooks?.onLiveToolsEmpty;
    this.createFrameBudgetHook = hooks?.createFrameBudget;
    this.maxBudgetRetries = Math.max(
      0,
      Math.floor(hooks?.maxBudgetRetries ?? DEFAULT_MAX_BUDGET_RETRIES),
    );
    this.bannerComponent = new BannerComponent(banner, opts.theme, opts.copy);
    super.addChild(this.bannerComponent);
  }

  private markAllDirty(): void {
    if (this.tailPrevExpandedOutput !== null) {
      this.collapseHintsDirty = true;
      this.tailPrevExpandedOutput = null;
    }
    this.version += 1;
    this.tailDirty = false;
  }

  private markTailDirty(): void {
    const canKeepTailOnly =
      this.snapshot !== null &&
      (this.snapshot.version === this.version || this.tailDirty) &&
      this.children.length === this.snapshot.index.blocks.length &&
      this.children.length > 0 &&
      !this.expandHintsDirty &&
      !this.collapseHintsDirty;
    this.version += 1;
    this.tailDirty = canKeepTailOnly;
    if (!canKeepTailOnly && this.tailPrevExpandedOutput !== null) {
      this.collapseHintsDirty = true;
      this.tailPrevExpandedOutput = null;
    }
  }

  override addChild(component: Component): void {
    super.addChild(component);
    this.markAllDirty();
  }

  override removeChild(component: Component): void {
    super.removeChild(component);
    this.markAllDirty();
  }

  override clear(): void {
    super.clear();
    this.markAllDirty();
  }

  setBanner(banner: SessionBanner | null): void {
    this.bannerRef = banner;
    if (this.bannerComponent.update(banner, this.opts.copy)) {
      this.markAllDirty();
    }
  }

  setItems(items: readonly TranscriptItem[]): void {
    // O(n) deduplication keeping each id's latest occurrence at its latest position.
    const lastIndexById = new Map<string, number>();
    for (let i = 0; i < items.length; i += 1) {
      lastIndexById.set(items[i]!.id, i);
    }

    const deduped: TranscriptItem[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]!;
      if (lastIndexById.get(item.id) !== i) continue;
      deduped.push(item);
    }

    let sameOrder = deduped.length === this.order.length && this.entries.size === this.order.length;
    if (sameOrder) {
      for (let i = 0; i < deduped.length; i += 1) {
        const id = deduped[i]!.id;
        if (id !== this.order[i] || !this.entries.has(id)) {
          sameOrder = false;
          break;
        }
      }
    }

    if (sameOrder) {
      if (deduped.length === 0) return;

      const lastIndex = deduped.length - 1;
      let prefixChanged = false;
      for (let i = 0; i < lastIndex; i += 1) {
        if (this.reconcileEntry(deduped[i]!)) {
          prefixChanged = true;
        }
      }

      if (!prefixChanged) {
        this.upsertItem(deduped[lastIndex]!);
        return;
      }

      this.reconcileEntry(deduped[lastIndex]!);
      this.syncChildren();
      return;
    }

    const nextOrder: string[] = [];
    for (let i = 0; i < deduped.length; i += 1) {
      const item = deduped[i]!;
      nextOrder.push(item.id);
      this.reconcileEntry(item);
    }

    for (const [id, entry] of [...this.entries.entries()]) {
      if (!lastIndexById.has(id)) {
        if (entry.kind === "tool") this.liveTools.delete(entry.component);
        this.entries.delete(id);
        this.toolHighlightPool.delete(id);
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
    const prevAssistantHasThinking =
      prev.kind === "assistant" ? prev.component.hasRenderableThinking() : false;
    const prevToolVersion = prev.kind === "tool" ? prev.component.getVersion() : -1;
    const prevToolClass = prev.kind === "tool" ? prev.component.getReadOnlyClassification() : null;
    const prevToolExpandable = prev.kind === "tool" ? prev.component.hasExpandableDetail() : false;
    const prevTailExpandedOutput =
      prev.kind === "tool" &&
      this.opts.toolsExpanded &&
      this.lastCollapseHintWidth > 0 &&
      this.children[this.children.length - 1] === prev.component
        ? prev.component.getRenderedExpandedOutput(this.lastCollapseHintWidth)
        : undefined;
    const checkExpandHint = !this.opts.toolsExpanded && this.lastExpandHintWidth > 0;
    const prevToolExpandHint =
      prev.kind === "tool" && checkExpandHint
        ? prev.component.willRenderExpandHint(this.lastExpandHintWidth)
        : false;

    const changed = this.reconcileEntry(item);
    const next = this.entries.get(item.id);
    if (!next || next.kind !== prevKind) {
      this.syncChildren();
      return;
    }

    if (next.kind === "assistant") {
      const nowVisible = next.component.isVisible(this.opts.thinkingVisible);
      const nowHasThinking = next.component.hasRenderableThinking();
      if (
        nowVisible !== prevAssistantVisible ||
        (this.opts.thinkingVisible && nowHasThinking !== prevAssistantHasThinking)
      ) {
        this.syncChildren();
        return;
      }
      if (!changed) return;
      if (this.children[this.children.length - 1] === next.component) {
        this.markTailDirty();
      } else {
        this.markAllDirty();
      }
      return;
    }

    if (next.kind === "tool") {
      if (next.component.getVersion() === prevToolVersion) return;
      const nowClass = next.component.getReadOnlyClassification();
      const nowExpandable = next.component.hasExpandableDetail();
      if (prevToolClass === null && nowClass === null && prevToolExpandable === nowExpandable) {
        if (
          checkExpandHint &&
          next.component.willRenderExpandHint(this.lastExpandHintWidth) !== prevToolExpandHint
        ) {
          this.expandHintsDirty = true;
          this.markAllDirty();
          return;
        }
        if (this.children[this.children.length - 1] === next.component) {
          if (this.opts.toolsExpanded) {
            if (this.tailPrevExpandedOutput === null && prevTailExpandedOutput !== undefined) {
              this.tailPrevExpandedOutput = prevTailExpandedOutput;
            }
            if (this.tailPrevExpandedOutput === null) {
              this.collapseHintsDirty = true;
              this.markAllDirty();
              return;
            }
          }
          this.markTailDirty();
        } else {
          if (this.opts.toolsExpanded) {
            this.collapseHintsDirty = true;
          }
          this.markAllDirty();
        }
        return;
      }
      this.syncChildren();
      return;
    }

    if (!changed) return;
    if (this.children[this.children.length - 1] === next.component) {
      this.markTailDirty();
    } else {
      this.markAllDirty();
    }
  }

  removeItem(id: string): void {
    const existing = this.entries.get(id);
    if (!existing) return;
    if (existing.kind === "tool") this.liveTools.delete(existing.component);
    this.entries.delete(id);
    this.toolHighlightPool.delete(id);
    this.order = this.order.filter((existingId) => existingId !== id);
    this.syncChildren();
  }

  clearItems(): void {
    this.entries.clear();
    this.liveTools.clear();
    this.toolGroups.clear();
    this.toolHighlightPool.clear();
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
          this.syncLiveTool(entry.component);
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

  private reconcileEntry(item: TranscriptItem): boolean {
    const existing = this.entries.get(item.id);
    if (existing && existing.kind === item.kind) {
      switch (existing.kind) {
        case "user":
          existing.item = item as UserTranscriptItem;
          return existing.component.update(existing.item, this.opts.copy);
        case "assistant":
          existing.item = item as AssistantTranscriptItem;
          return existing.component.update(
            existing.item,
            this.opts.copy,
            this.opts.thinkingVisible,
          );
        case "tool": {
          existing.item = item as ToolTranscriptItem;
          const updated = existing.component.update(existing.item, this.opts);
          this.syncLiveTool(existing.component);
          return updated;
        }
        case "notice":
          existing.item = item as NoticeTranscriptItem;
          return existing.component.update(existing.item);
      }
    }

    if (existing && existing.kind === "tool") {
      this.liveTools.delete(existing.component);
      this.toolHighlightPool.delete(item.id);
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
          component: new ToolCallComponent(item, this.opts, this.toolHighlightHost),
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
    if (created.kind === "tool") this.syncLiveTool(created.component);
    return true;
  }

  hasLiveTools(): boolean {
    return this.liveTools.size > 0;
  }

  private syncLiveTool(component: ToolCallComponent): void {
    if (component.isLive()) this.liveTools.add(component);
    else this.liveTools.delete(component);
  }

  private refreshLiveTools(width: number): void {
    if (this.liveTools.size === 0) return;
    let changedCount = 0;
    let singleChanged: ToolCallComponent | null = null;
    let structureChanged = false;
    let expandHintsChanged = false;
    const checkExpandHint =
      !this.opts.toolsExpanded &&
      this.lastExpandHintWidth > 0 &&
      this.lastExpandHintWidth === width;
    for (const tool of [...this.liveTools]) {
      const prevClass = tool.getReadOnlyClassification();
      const prevExpandable = tool.hasExpandableDetail(width);
      const prevExpandHint = checkExpandHint
        ? tool.willRenderExpandHint(this.lastExpandHintWidth)
        : false;
      const changed = tool.refreshLive(width);
      if (!tool.isLive()) this.liveTools.delete(tool);
      if (!changed) continue;
      changedCount += 1;
      singleChanged = tool;
      if (
        prevClass !== tool.getReadOnlyClassification() ||
        prevExpandable !== tool.hasExpandableDetail(width)
      ) {
        structureChanged = true;
      } else if (
        checkExpandHint &&
        prevExpandHint !== tool.willRenderExpandHint(this.lastExpandHintWidth)
      ) {
        expandHintsChanged = true;
      }
    }
    if (this.liveTools.size === 0) {
      this.onLiveToolsEmptyHook?.();
    }
    if (changedCount === 0) return;
    if (structureChanged) {
      this.syncChildren();
    } else if (expandHintsChanged) {
      this.expandHintsDirty = true;
      this.markAllDirty();
    } else if (
      changedCount === 1 &&
      singleChanged !== null &&
      this.children[this.children.length - 1] === singleChanged
    ) {
      this.markTailDirty();
    } else {
      this.markAllDirty();
    }
  }

  override invalidate(): void {
    this.expandHintsDirty = true;
    this.collapseHintsDirty = true;
    this.markAllDirty();
    super.invalidate();
  }

  override handleMouse(event: TuiMouseEvent): ReturnType<Container["handleMouse"]> {
    if (event.y < 0 || event.y >= event.height) return undefined;
    const snap = this.ensureSnapshot(event.width, false);
    const blocks = snap.index.blocks;
    let low = 0;
    let high = blocks.length;
    while (low < high) {
      const mid = low + Math.floor((high - low) / 2);
      if (blocks[mid]!.endRow <= event.y) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    const block = blocks[low];
    const child = this.children[low];
    if (!block || !child || event.y < block.startRow || event.y >= block.endRow) {
      return undefined;
    }
    if (typeof child.handleMouse !== "function") {
      return undefined;
    }
    return super.handleMouse(event);
  }

  getStickyPromptLayout(width: number): StickyPromptLayoutIndex {
    return this.ensureSnapshot(width, false).index;
  }

  renderStickyPromptLine(match: StickyPromptMatch, width: number): string {
    return formatStickyPromptLine(match, width, this.opts.theme, this.opts.copy);
  }

  override render(width: number): readonly string[] {
    return this.ensureSnapshot(width, true).lines;
  }

  private resetBudgetRetryState(): void {
    this.budgetRetryCount = 0;
    this.budgetStallCount = 0;
  }

  private scheduleBudgetRetry(snap: TranscriptRenderSnapshot): void {
    if (!snap.budgetDegraded || snap.retryExhausted) return;
    if (
      this.budgetRetryCount >= this.maxBudgetRetries ||
      this.budgetStallCount >= MAX_BUDGET_RETRY_STALLS
    ) {
      return;
    }
    this.requestRenderHook?.();
  }

  private ensureSnapshot(width: number, forRender: boolean): TranscriptRenderSnapshot {
    const safeWidth = Math.max(1, Math.floor(Number.isFinite(width) ? width : 1));
    this.refreshLiveTools(safeWidth);
    const hintsNeedSync =
      !this.opts.toolsExpanded && (this.expandHintsDirty || this.lastExpandHintWidth !== safeWidth);
    const collapseHintsNeedSync =
      this.opts.toolsExpanded &&
      (this.collapseHintsDirty || this.lastCollapseHintWidth !== safeWidth);
    const matchesCurrent =
      !hintsNeedSync &&
      !collapseHintsNeedSync &&
      this.snapshot !== null &&
      this.snapshot.width === safeWidth &&
      this.snapshot.version === this.version;

    if (matchesCurrent) {
      const snap = this.snapshot!;
      if (!snap.budgetDegraded || snap.retryExhausted || !forRender) {
        return snap;
      }
      if (!snap.renderedOnce) {
        snap.renderedOnce = true;
        this.scheduleBudgetRetry(snap);
        return snap;
      }
      try {
        this.snapshot = this.retryDegradedSnapshot(snap, safeWidth);
        this.scheduleBudgetRetry(this.snapshot);
        return this.snapshot;
      } finally {
        this.activeToolHighlightBudget = null;
        this.toolHighlightSpentMs = 0;
      }
    }

    if (hintsNeedSync) {
      this.syncExpandHints(safeWidth);
      this.expandHintsDirty = false;
      this.lastExpandHintWidth = safeWidth;
      this.tailDirty = false;
    }
    if (collapseHintsNeedSync) {
      this.tailDirty = false;
      this.tailPrevExpandedOutput = null;
    }

    this.resetBudgetRetryState();
    try {
      if (
        this.tailDirty &&
        this.snapshot !== null &&
        this.snapshot.width === safeWidth &&
        this.children.length === this.snapshot.index.blocks.length &&
        this.children.length > 0
      ) {
        this.snapshot = this.rebuildTailSnapshot(this.snapshot, safeWidth, forRender);
        this.tailDirty = false;
      } else {
        this.tailDirty = false;
        this.tailPrevExpandedOutput = null;
        this.snapshot = this.buildFullSnapshot(safeWidth, forRender, collapseHintsNeedSync);
        if (collapseHintsNeedSync) {
          this.collapseHintsDirty = false;
          this.lastCollapseHintWidth = safeWidth;
        }
      }
      if (forRender) {
        this.scheduleBudgetRetry(this.snapshot);
      }
      return this.snapshot;
    } finally {
      this.activeToolHighlightBudget = null;
      this.toolHighlightSpentMs = 0;
    }
  }

  private finalizeRetrySnapshot(
    prev: TranscriptRenderSnapshot,
    next: TranscriptRenderSnapshot,
  ): TranscriptRenderSnapshot {
    if (!next.budgetDegraded) {
      this.resetBudgetRetryState();
      return next;
    }
    this.budgetRetryCount += 1;
    if (next.budgetDegradedCount >= prev.budgetDegradedCount) {
      this.budgetStallCount += 1;
    } else {
      this.budgetStallCount = 0;
    }
    const retryExhausted =
      this.budgetRetryCount >= this.maxBudgetRetries ||
      this.budgetStallCount >= MAX_BUDGET_RETRY_STALLS;
    return retryExhausted ? { ...next, retryExhausted: true } : next;
  }

  private retryDegradedSnapshot(
    prev: TranscriptRenderSnapshot,
    width: number,
  ): TranscriptRenderSnapshot {
    let nextLines: string[] | null = null;
    const degradedChildIndices: number[] = [];
    let budgetDegradedCount = 0;

    for (const childIdx of prev.degradedChildIndices) {
      const child = this.children[childIdx];
      const prevBlock = prev.index.blocks[childIdx];
      if (!child || !prevBlock) {
        return this.finalizeRetrySnapshot(prev, this.buildFullSnapshot(width, true));
      }
      const part = child.render(width);
      const childDegradedCount =
        child instanceof ToolCallComponent ? child.getBudgetDegradedCount() : 0;
      if (childDegradedCount > 0) {
        degradedChildIndices.push(childIdx);
        budgetDegradedCount += childDegradedCount;
      }
      if (part.length !== prevBlock.endRow - prevBlock.startRow) {
        return this.finalizeRetrySnapshot(prev, this.buildFullSnapshot(width, true));
      }
      let changed = false;
      for (let i = 0; i < part.length; i += 1) {
        if (prev.lines[prevBlock.startRow + i] !== part[i]) {
          changed = true;
          break;
        }
      }
      if (changed) {
        nextLines ??= prev.lines.slice();
        for (let i = 0; i < part.length; i += 1) {
          nextLines[prevBlock.startRow + i] = part[i]!;
        }
      }
    }

    const budgetDegraded = degradedChildIndices.length > 0;
    return this.finalizeRetrySnapshot(prev, {
      width,
      version: this.version,
      lines: nextLines ?? prev.lines,
      index: prev.index,
      budgetDegraded,
      budgetDegradedCount,
      degradedChildIndices,
      retryExhausted: false,
      renderedOnce: true,
    });
  }

  private rebuildTailSnapshot(
    prev: TranscriptRenderSnapshot,
    width: number,
    renderedOnce: boolean,
  ): TranscriptRenderSnapshot {
    const lastIdx = this.children.length - 1;
    const prevBlock = prev.index.blocks[lastIdx]!;
    const degradedChildIndices = prev.retryExhausted
      ? []
      : prev.degradedChildIndices.filter((idx) => idx < lastIdx);
    let budgetDegradedCount = 0;
    for (const idx of degradedChildIndices) {
      const child = this.children[idx];
      if (child instanceof ToolCallComponent) {
        budgetDegradedCount += child.getBudgetDegradedCount();
      }
    }
    const lastChild = this.children[lastIdx]!;
    const tailLines = lastChild.render(width);
    const tailDegradedCount =
      lastChild instanceof ToolCallComponent ? lastChild.getBudgetDegradedCount() : 0;
    const prevTailExpanded = this.tailPrevExpandedOutput;
    this.tailPrevExpandedOutput = null;
    if (
      this.opts.toolsExpanded &&
      prevTailExpanded !== null &&
      lastChild instanceof ToolCallComponent &&
      lastChild.getRenderedExpandedOutput(width) !== prevTailExpanded
    ) {
      const rebuilt = this.buildFullSnapshot(width, renderedOnce, true, {
        childIdx: lastIdx,
        lines: tailLines,
        degradedCount: tailDegradedCount,
      });
      this.collapseHintsDirty = false;
      this.lastCollapseHintWidth = width;
      return rebuilt;
    }
    if (tailDegradedCount > 0) {
      degradedChildIndices.push(lastIdx);
      budgetDegradedCount += tailDegradedCount;
    }

    const nextLines = prev.lines.slice(0, prevBlock.startRow);
    for (const line of tailLines) {
      nextLines.push(line);
    }

    const endRow = prevBlock.startRow + tailLines.length;
    const bounds = computeContentRowBounds(tailLines, prevBlock.startRow);
    const nextBlock: StickyPromptBlock = {
      ...prevBlock,
      endRow,
      contentStartRow: bounds.contentStartRow,
      contentEndRow: bounds.contentEndRow,
    };

    const nextBlocks = prev.index.blocks.slice();
    nextBlocks[lastIdx] = nextBlock;

    let nextPrompts: readonly StickyPromptRecord[] = prev.index.prompts;
    if (nextBlock.promptIndex >= 0) {
      const prevPrompt = prev.index.prompts[nextBlock.promptIndex]!;
      const updatedPrompts = prev.index.prompts.slice();
      if (nextBlock.kind === "user") {
        const node = this.renderNodes[lastIdx - 1];
        const previewText =
          node && node.kind === "user" ? node.component.getPromptPreview() : prevPrompt.previewText;
        const steering =
          node && node.kind === "user" ? node.component.isSteering() : prevPrompt.steering;
        updatedPrompts[nextBlock.promptIndex] = {
          ...prevPrompt,
          previewText,
          steering,
          contentEndRow: bounds.contentEndRow,
          turnEndRow: endRow,
        };
      } else {
        updatedPrompts[nextBlock.promptIndex] = {
          ...prevPrompt,
          turnEndRow: endRow,
        };
      }
      nextPrompts = updatedPrompts;
    }

    const budgetDegraded = degradedChildIndices.length > 0;
    return {
      width,
      version: this.version,
      lines: nextLines,
      index: {
        width,
        version: this.version,
        totalRows: nextLines.length,
        blocks: nextBlocks,
        prompts: nextPrompts,
        blockIndexByKey: prev.index.blockIndexByKey,
        blockIndexByMemberId: prev.index.blockIndexByMemberId,
        promptIndexById: prev.index.promptIndexById,
      },
      budgetDegraded,
      budgetDegradedCount,
      degradedChildIndices,
      retryExhausted: budgetDegraded && this.maxBudgetRetries === 0,
      renderedOnce,
    };
  }

  private buildFullSnapshot(
    width: number,
    renderedOnce: boolean,
    reconcileCollapseHints = false,
    preRenderedTail?: {
      readonly childIdx: number;
      readonly lines: readonly string[];
      readonly degradedCount: number;
    },
  ): TranscriptRenderSnapshot {
    const parts = new Array<readonly string[]>(this.children.length);
    const degradedCounts = new Array<number>(this.children.length);
    for (let childIdx = 0; childIdx < this.children.length; childIdx += 1) {
      if (preRenderedTail !== undefined && childIdx === preRenderedTail.childIdx) {
        parts[childIdx] = preRenderedTail.lines;
        degradedCounts[childIdx] = preRenderedTail.degradedCount;
        continue;
      }
      const child = this.children[childIdx]!;
      parts[childIdx] = child.render(width);
      degradedCounts[childIdx] =
        child instanceof ToolCallComponent ? child.getBudgetDegradedCount() : 0;
    }

    if (reconcileCollapseHints) {
      this.syncCollapseHints(width, parts, degradedCounts);
    }

    const lines: string[] = [];
    const blocks: StickyPromptBlock[] = [];
    const prompts: StickyPromptRecord[] = [];
    const blockIndexByKey = new Map<string, number>();
    const blockIndexByMemberId = new Map<string, number>();
    const promptIndexById = new Map<string, number>();
    const degradedChildIndices: number[] = [];
    let budgetDegradedCount = 0;

    let currentTurnId: string | null = null;
    let currentPromptIndex = -1;

    for (let childIdx = 0; childIdx < this.children.length; childIdx += 1) {
      const child = this.children[childIdx]!;
      const part = parts[childIdx]!;
      const childDegradedCount = degradedCounts[childIdx]!;
      if (childDegradedCount > 0) {
        degradedChildIndices.push(childIdx);
        budgetDegradedCount += childDegradedCount;
      }
      const startRow = lines.length;
      for (const line of part) {
        lines.push(line);
      }
      const endRow = lines.length;
      const bounds = computeContentRowBounds(part, startRow);

      if (child === this.bannerComponent) {
        const blockIdx = blocks.length;
        blocks.push({
          blockKey: "banner",
          itemId: null,
          kind: "banner",
          turnId: null,
          promptIndex: -1,
          startRow,
          endRow,
          contentStartRow: bounds.contentStartRow,
          contentEndRow: bounds.contentEndRow,
        });
        blockIndexByKey.set("banner", blockIdx);
        continue;
      }

      const node = this.renderNodes[childIdx - 1];
      if (!node || node.component !== child) {
        const blockKey = `extra:${childIdx}`;
        const blockIdx = blocks.length;
        blocks.push({
          blockKey,
          itemId: null,
          kind: "notice",
          turnId: currentTurnId,
          promptIndex: currentPromptIndex,
          startRow,
          endRow,
          contentStartRow: bounds.contentStartRow,
          contentEndRow: bounds.contentEndRow,
        });
        blockIndexByKey.set(blockKey, blockIdx);
        if (currentPromptIndex >= 0) {
          prompts[currentPromptIndex] = {
            ...prompts[currentPromptIndex]!,
            turnEndRow: endRow,
          };
        }
        continue;
      }

      if (node.kind === "user") {
        currentTurnId = node.id;
        currentPromptIndex = prompts.length;
        prompts.push({
          id: node.id,
          previewText: node.component.getPromptPreview(),
          steering: node.component.isSteering(),
          startRow,
          contentEndRow: bounds.contentEndRow,
          turnStartRow: startRow,
          turnEndRow: endRow,
        });
        promptIndexById.set(node.id, currentPromptIndex);
      } else if (currentPromptIndex >= 0) {
        prompts[currentPromptIndex] = {
          ...prompts[currentPromptIndex]!,
          turnEndRow: endRow,
        };
      }

      const blockIdx = blocks.length;
      const blockKey = node.kind === "tool-group" ? `tool-group:${node.id}` : `item:${node.id}`;
      blocks.push({
        blockKey,
        itemId: node.id,
        ...(node.kind === "tool-group" ? { memberIds: node.memberIds } : {}),
        kind: node.kind,
        turnId: currentTurnId,
        promptIndex: currentPromptIndex,
        startRow,
        endRow,
        contentStartRow: bounds.contentStartRow,
        contentEndRow: bounds.contentEndRow,
      });
      blockIndexByKey.set(blockKey, blockIdx);
      if (node.kind === "tool-group") {
        for (const memberId of node.memberIds) {
          blockIndexByMemberId.set(memberId, blockIdx);
        }
      } else {
        blockIndexByMemberId.set(node.id, blockIdx);
      }
    }

    const budgetDegraded = degradedChildIndices.length > 0;
    return {
      width,
      version: this.version,
      lines,
      index: {
        width,
        version: this.version,
        totalRows: lines.length,
        blocks,
        prompts,
        blockIndexByKey,
        blockIndexByMemberId,
        promptIndexById,
      },
      budgetDegraded,
      budgetDegradedCount,
      degradedChildIndices,
      retryExhausted: budgetDegraded && this.maxBudgetRetries === 0,
      renderedOnce,
    };
  }

  private syncExpandHints(width: number): void {
    let expandHintShownInRun = false;
    for (const node of this.renderNodes) {
      if (node.kind === "tool-group") {
        if (expandHintShownInRun) {
          node.component.setShowExpandHint(false);
        } else {
          node.component.setShowExpandHint(true);
          if (node.component.didRenderExpandHint(width)) {
            expandHintShownInRun = true;
          }
        }
      } else if (node.kind === "tool") {
        if (!expandHintShownInRun && node.component.willRenderExpandHint(width)) {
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

  private syncCollapseHints(
    width: number,
    parts: (readonly string[])[],
    degradedCounts: number[],
  ): void {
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
    for (let i = 0; i < this.renderNodes.length; i += 1) {
      const node = this.renderNodes[i]!;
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
    flushExpandedGroup(this.renderNodes.length);

    let collapseHintShownInRun = false;
    for (let i = this.renderNodes.length - 1; i >= 0; i -= 1) {
      const node = this.renderNodes[i]!;
      if (node.kind === "tool") {
        node.component.setShowExpandHint(false);
        const desired =
          !collapseHintShownInRun &&
          (collapsibleGroupIndices.has(i) || node.component.hasExpandedOutput(width));
        if (desired) {
          collapseHintShownInRun = true;
        }
        const updated = node.component.reapplyCollapseHint(desired, width);
        if (updated !== null) {
          const childIdx =
            this.children[i + 1] === node.component ? i + 1 : this.children.indexOf(node.component);
          if (childIdx >= 0) {
            parts[childIdx] = updated;
            degradedCounts[childIdx] = node.component.getBudgetDegradedCount();
          }
        }
      } else {
        collapseHintShownInRun = false;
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
        renderNodes.push({
          kind: "tool",
          id: pendingRun[0]!.item.id,
          component: pendingRun[0]!.component,
        });
      } else {
        const groupKey = pendingRun[0]!.item.id;
        const memberIds = pendingRun.map((entry) => entry.item.id);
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
        renderNodes.push({ kind: "tool-group", id: groupKey, memberIds, component: group });
      }
      pendingRun.length = 0;
      pendingOrigin = "";
    };

    for (const id of this.order) {
      const entry = this.entries.get(id);
      if (!entry) continue;
      if (entry.kind === "assistant" && !entry.component.isVisible(this.opts.thinkingVisible)) {
        entry.component.setTrailingGap(false);
        entry.component.setShowThinkingHideHint(false);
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
      switch (entry.kind) {
        case "user":
          renderNodes.push({ kind: "user", id: entry.item.id, component: entry.component });
          break;
        case "assistant":
          renderNodes.push({ kind: "assistant", id: entry.item.id, component: entry.component });
          break;
        case "tool":
          renderNodes.push({ kind: "tool", id: entry.item.id, component: entry.component });
          break;
        case "notice":
          renderNodes.push({ kind: "notice", id: entry.item.id, component: entry.component });
          break;
      }
    }
    flushPendingRun();

    for (const key of [...this.toolGroups.keys()]) {
      if (!usedGroupKeys.has(key)) {
        this.toolGroups.delete(key);
      }
    }

    this.renderNodes = renderNodes;
    let lastThinkingIdx = -1;
    if (this.opts.thinkingVisible) {
      for (let i = renderNodes.length - 1; i >= 0; i -= 1) {
        const node = renderNodes[i]!;
        if (node.kind === "assistant" && node.component.hasRenderableThinking()) {
          lastThinkingIdx = i;
          break;
        }
      }
    }
    for (let i = 0; i < renderNodes.length; i += 1) {
      const node = renderNodes[i]!;
      if (node.kind === "assistant") {
        node.component.setShowThinkingHideHint(i === lastThinkingIdx);
      }
    }
    if (!this.opts.toolsExpanded) {
      for (const node of renderNodes) {
        if (node.kind === "tool") {
          node.component.setShowCollapseHint(false);
        }
      }
      this.expandHintsDirty = true;
      this.collapseHintsDirty = false;
    } else {
      for (const node of renderNodes) {
        if (node.kind === "tool") {
          node.component.setShowExpandHint(false);
        }
      }
      this.expandHintsDirty = false;
      this.collapseHintsDirty = true;
    }

    const nextChildren: Component[] = [this.bannerComponent];
    for (let i = 0; i < renderNodes.length; i += 1) {
      const current = renderNodes[i]!;
      const next = renderNodes[i + 1];
      const compactNext = next !== undefined && current.kind === "notice" && next.kind === "notice";
      current.component.setTrailingGap(!compactNext);
      nextChildren.push(current.component);
    }
    this.children = nextChildren;
    this.markAllDirty();
  }
}
