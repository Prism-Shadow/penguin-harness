import {
  Container,
  Markdown,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
  type Component,
} from "@earendil-works/pi-tui";
import type { ScreenCopy } from "./copy.js";
import { styleDiffLine } from "./diff.js";
import { sanitizeMultiline, sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import {
  boundToolLines,
  formatToolHeader,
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

function isDefaultAgent(agent: string): boolean {
  const normalized = agent.trim().toLowerCase();
  return normalized.length === 0 || normalized === "default" || normalized === "default_agent";
}

const GIT_DESCRIBE_SUFFIX_RE = /(?:-\d+-g[0-9a-f]{4,})?(?:-dirty)?$/i;

function shortenBannerVersion(version: string | undefined): string {
  if (version === undefined) return "";
  const clean = sanitizeSingleLine(version);
  if (!clean) return "";
  return clean.replace(GIT_DESCRIBE_SUFFIX_RE, "") || clean;
}

function renderBannerTitle(
  version: string | undefined,
  theme: ScreenTheme,
  copy: ScreenCopy,
): string {
  const cleanVersion = shortenBannerVersion(version);
  const title = copy.bannerTitle(cleanVersion || undefined);
  const baseTitle = copy.bannerTitle(undefined);
  if (cleanVersion && title.startsWith(`${baseTitle} `)) {
    const suffix = title.slice(baseTitle.length + 1);
    return `${theme.accentBold(baseTitle)} ${theme.dim(suffix)}`;
  }
  return theme.accentBold(title);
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
 * Compact one-line Penguin identity banner at the top of main-screen scrollback.
 *
 * Omits default agent, session id, local server URL, model, workspace, and divider chrome
 * (model and workspace live in the footer). Retains remote warning, custom agent names,
 * and explicit startup notices (such as missing-key warnings).
 */
export class BannerComponent implements Component {
  private banner: SessionBanner | null;
  private theme: ScreenTheme;
  private copy: ScreenCopy;
  private cachedWidth = -1;
  private cachedLines: readonly string[] | null = null;

  constructor(banner: SessionBanner | null, theme: ScreenTheme, copy: ScreenCopy) {
    this.banner = banner;
    this.theme = theme;
    this.copy = copy;
  }

  update(banner: SessionBanner | null, copy: ScreenCopy): void {
    if (this.banner === banner && this.copy === copy) return;
    this.banner = banner;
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
    if (this.banner === null) {
      this.cachedLines = [];
      return this.cachedLines;
    }

    const safeWidth = Math.max(1, width);
    const b = this.banner;
    const lines: string[] = [];

    const segments: string[] = [renderBannerTitle(b.version, this.theme, this.copy)];
    const cleanAgent = sanitizeSingleLine(b.agent);
    const hasCustomAgent = !isDefaultAgent(cleanAgent);
    const remoteConnection = b.remote && b.connection ? sanitizeSingleLine(b.connection) : "";

    if (b.remote) {
      if (hasCustomAgent) {
        segments.push(this.theme.warning(this.copy.bannerRemoteTag));
        segments.push(`${this.theme.dim(this.copy.bannerAgent)} ${cleanAgent}`);
        if (remoteConnection) {
          segments.push(this.theme.warning(remoteConnection));
        }
      } else {
        const remoteLabel = remoteConnection
          ? `${this.copy.bannerRemoteTag} ${remoteConnection}`
          : this.copy.bannerRemoteTag;
        segments.push(this.theme.warning(remoteLabel));
      }
    } else if (hasCustomAgent) {
      segments.push(`${this.theme.dim(this.copy.bannerAgent)} ${cleanAgent}`);
    }

    lines.push(truncateToWidth(segments.join("  "), safeWidth, "…"));

    if (b.notices && b.notices.length > 0) {
      for (const notice of b.notices) {
        const clean = sanitizeMultiline(notice.text);
        if (!clean) continue;
        const styled = this.theme.tone(notice.tone ?? "warning", clean);
        for (const wrapped of wrapTextWithAnsi(styled, safeWidth)) {
          lines.push(
            visibleWidth(wrapped) <= safeWidth ? wrapped : truncateToWidth(wrapped, safeWidth, "…"),
          );
        }
      }
    }

    lines.push("");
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
    const clean = sanitizeMultiline(this.item.text);
    const prefix = this.item.steering
      ? `${this.theme.userMarker("»")} ${this.theme.accent(`${this.copy.steerLabel}:`)} `
      : `${this.theme.userMarker("›")} `;
    const cont = "  ";
    const lines = padPrefixWrapStyled(clean, safeWidth, prefix, cont, (line) =>
      this.theme.userText(line),
    );
    if (this.trailingGap) {
      lines.push("");
    }
    this.cachedLines = lines;
    return lines;
  }
}

/** Cached assistant message item with high-contrast Markdown and hidden-by-default Ctrl+T thinking. */
class AssistantMessageComponent implements Component {
  private item: AssistantTranscriptItem;
  private theme: ScreenTheme;
  private copy: ScreenCopy;
  private thinkingVisible: boolean;
  private trailingGap = true;
  private markdown: Markdown;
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
    this.lastSanitizedText = sanitizeMultiline(item.text);
    this.markdown = new Markdown(this.lastSanitizedText, 0, 0, theme.markdown);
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
      const nextClean = sanitizeMultiline(item.text);
      if (nextClean !== this.lastSanitizedText) {
        this.lastSanitizedText = nextClean;
        this.markdown.setText(nextClean);
      }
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
        const header = `${this.theme.dim(this.copy.thinkingTitle)}  ${this.theme.dim(this.copy.thinkingHideHint)}`;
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
      for (const line of mdLines) lines.push(line);
    } else if (this.item.streaming && lines.length === 0) {
      lines.push(truncateToWidth(this.theme.dim(this.copy.assistantStreaming), safeWidth, "…"));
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

function normalizeToolName(name: string): string {
  return sanitizeSingleLine(name).toLowerCase();
}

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
  private trailingGap = true;
  private cachedWidth = -1;
  private cachedLines: readonly string[] | null = null;

  constructor(item: ToolTranscriptItem, opts: TranscriptRenderOptions) {
    this.item = item;
    this.opts = opts;
    this.bounded = this.computeBounded(item, opts);
    this.header = formatToolHeader(item, opts.copy.locale);
    this.collapsed = summarizeToolOutput(item, this.bounded, opts.copy.locale, this.header.command);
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
    const summaryChanged =
      outputChanged ||
      headerChanged ||
      this.item.status !== item.status ||
      this.item.isDiff !== item.isDiff;

    this.item = item;
    this.opts = opts;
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

  render(width: number): readonly string[] {
    if (this.cachedLines !== null && this.cachedWidth === width) {
      return this.cachedLines;
    }
    this.cachedWidth = width;
    const safeWidth = Math.max(1, width);
    const { theme, copy } = this.opts;
    const lines: string[] = [];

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
    const headerBody = `${originPrefix}${primaryText}${secondaryPart}${readCountPart}${statusSuffix}`;
    const baseHeader = `${glyph} ${headerBody}`;

    if (this.opts.toolsExpanded && visibleWidth(baseHeader) > safeWidth) {
      lines.push(...padPrefixWrapAnsi(headerBody, safeWidth, `${glyph} `, "  "));
    } else if (!this.opts.toolsExpanded && this.collapsed.hiddenLines > 0) {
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
    } else if (retained.length > 0) {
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
            lines.push(visibleWidth(row) <= safeWidth ? row : truncateToWidth(row, safeWidth, "…"));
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
      if (this.collapsed.hiddenLines > 0) {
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

type ItemComponentEntry =
  | { readonly kind: "user"; readonly component: UserMessageComponent; item: UserTranscriptItem }
  | {
      readonly kind: "assistant";
      readonly component: AssistantMessageComponent;
      item: AssistantTranscriptItem;
    }
  | { readonly kind: "tool"; readonly component: ToolCallComponent; item: ToolTranscriptItem }
  | { readonly kind: "notice"; readonly component: NoticeComponent; item: NoticeTranscriptItem };

/**
 * Main-screen transcript container with id-keyed reconciliation.
 *
 * Unchanged items retain their component instances and cached rendered line arrays by
 * identity, allowing `Container` and `TuiMainScreen` to skip re-wrapping and re-diffing
 * settled scrollback rows on every streaming tick.
 */
export class TranscriptView extends Container {
  private readonly bannerComponent: BannerComponent;
  private readonly entries = new Map<string, ItemComponentEntry>();
  private order: string[] = [];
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
    const nextIds = new Set<string>();
    const nextOrder: string[] = [];

    for (const item of items) {
      if (nextIds.has(item.id)) {
        // Deduplicate by keeping the latest occurrence for the same id.
        const existingIdx = nextOrder.indexOf(item.id);
        if (existingIdx !== -1) nextOrder.splice(existingIdx, 1);
      }
      nextIds.add(item.id);
      nextOrder.push(item.id);
      this.reconcileEntry(item);
    }

    for (const id of [...this.entries.keys()]) {
      if (!nextIds.has(id)) {
        this.entries.delete(id);
      }
    }
    this.order = nextOrder;
    this.syncChildren();
  }

  upsertItem(item: TranscriptItem): void {
    const existed = this.entries.has(item.id);
    this.reconcileEntry(item);
    if (!existed) {
      this.order.push(item.id);
      this.syncChildren();
    } else {
      this.syncSpacing();
    }
  }

  removeItem(id: string): void {
    if (!this.entries.delete(id)) return;
    this.order = this.order.filter((existing) => existing !== id);
    this.syncChildren();
  }

  clearItems(): void {
    this.entries.clear();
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
    if (prev.thinkingVisible !== this.opts.thinkingVisible) {
      this.syncSpacing();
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
    if (existing) this.syncChildren();
  }

  /**
   * Keep vertical rhythm compact and intentional: consecutive tool calls (or consecutive notices)
   * stack tightly without redundant blank rows, while distinct turns and blocks stay clearly separated.
   */
  private syncSpacing(): void {
    const visible: ItemComponentEntry[] = [];
    for (const id of this.order) {
      const entry = this.entries.get(id);
      if (!entry) continue;
      if (entry.kind === "assistant" && !entry.component.isVisible(this.opts.thinkingVisible)) {
        entry.component.setTrailingGap(false);
        continue;
      }
      visible.push(entry);
    }

    for (let i = 0; i < visible.length; i += 1) {
      const current = visible[i]!;
      const next = visible[i + 1];
      const compactNext =
        next !== undefined &&
        ((current.kind === "tool" && next.kind === "tool") ||
          (current.kind === "notice" && next.kind === "notice"));
      current.component.setTrailingGap(!compactNext);
    }
  }

  private syncChildren(): void {
    this.syncSpacing();
    const next: Component[] = [this.bannerComponent];
    for (const id of this.order) {
      const entry = this.entries.get(id);
      if (entry) next.push(entry.component);
    }
    this.children = next;
  }
}
