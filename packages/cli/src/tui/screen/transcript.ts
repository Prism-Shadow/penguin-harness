import {
  Container,
  Markdown,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
  type Component,
} from "@earendil-works/pi-tui";
import type { ScreenCopy } from "./copy.js";
import { isDiffContent, styleDiffLine } from "./diff.js";
import { sanitizeLines, sanitizeMultiline, sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import type {
  AssistantTranscriptItem,
  NoticeTranscriptItem,
  SessionBanner,
  ToolRunStatus,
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

function padPrefixWrap(
  text: string,
  width: number,
  firstPrefix: string,
  contPrefix: string,
): string[] {
  const firstW = visibleWidth(firstPrefix);
  const contW = visibleWidth(contPrefix);
  const innerWidth = Math.max(1, width - Math.max(firstW, contW));
  const wrapped = wrapTextWithAnsi(text, innerWidth);
  if (wrapped.length === 0) return [firstPrefix.trimEnd()];
  return wrapped.map((line, idx) => `${idx === 0 ? firstPrefix : contPrefix}${line}`);
}

/** Session banner at the top of the main-screen scrollback. */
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
    const title = this.copy.bannerTitle(
      b.version !== undefined ? sanitizeSingleLine(b.version) : undefined,
    );
    const sessionSuffix = b.sessionId ? `  ${this.theme.dim(sanitizeSingleLine(b.sessionId))}` : "";
    lines.push(truncateToWidth(`${this.theme.accentBold(title)}${sessionSuffix}`, safeWidth, "…"));

    const pairs: Array<[string, string]> = [[this.copy.bannerAgent, sanitizeSingleLine(b.agent)]];
    if (b.model) pairs.push([this.copy.bannerModel, sanitizeSingleLine(b.model)]);
    if (b.workspace) {
      const ws = sanitizeSingleLine(b.workspace);
      const tagged = b.remote ? `${ws} (${this.copy.bannerRemoteTag})` : ws;
      pairs.push([this.copy.bannerWorkspace, tagged]);
    }
    if (b.connection) pairs.push([this.copy.bannerConnection, sanitizeSingleLine(b.connection)]);

    for (const [label, value] of pairs) {
      const row = `${this.theme.dim(`${label}:`)} ${value}`;
      lines.push(truncateToWidth(row, safeWidth, "…"));
    }

    if (b.notices && b.notices.length > 0) {
      for (const notice of b.notices) {
        const clean = sanitizeMultiline(notice.text);
        if (!clean) continue;
        const styled = this.theme.tone(notice.tone ?? "warning", clean);
        for (const wrapped of wrapTextWithAnsi(styled, safeWidth)) {
          lines.push(wrapped);
        }
      }
    }

    lines.push(this.theme.border("─".repeat(safeWidth)));
    lines.push("");
    this.cachedLines = lines;
    return lines;
  }
}

/** Cached user message item (prompt or mid-run steering message). */
class UserMessageComponent implements Component {
  private item: UserTranscriptItem;
  private theme: ScreenTheme;
  private copy: ScreenCopy;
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
      ? `${this.theme.accent("»")} ${this.theme.dim(`${this.copy.steerLabel}:`)} `
      : `${this.theme.accentBold("›")} `;
    const cont = "  ";
    const lines = padPrefixWrap(clean, safeWidth, prefix, cont);
    lines.push("");
    this.cachedLines = lines;
    return lines;
  }
}

/** Cached assistant message item with Markdown body and Ctrl+T collapsible thinking. */
class AssistantMessageComponent implements Component {
  private item: AssistantTranscriptItem;
  private theme: ScreenTheme;
  private copy: ScreenCopy;
  private thinkingVisible: boolean;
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

  update(item: AssistantTranscriptItem, copy: ScreenCopy, thinkingVisible: boolean): void {
    const textChanged = this.item.text !== item.text;
    const thinkingChanged = this.item.thinking !== item.thinking;
    const flagsChanged =
      this.item.streaming !== item.streaming ||
      this.item.thinkingStreaming !== item.thinkingStreaming ||
      this.copy !== copy ||
      this.thinkingVisible !== thinkingVisible;
    if (!textChanged && !thinkingChanged && !flagsChanged) return;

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

    const rawThinking = this.item.thinking ? sanitizeMultiline(this.item.thinking).trimEnd() : "";
    if (rawThinking.length > 0 || this.item.thinkingStreaming) {
      const thinkingLines = rawThinking.length > 0 ? rawThinking.split("\n") : [];
      if (!this.thinkingVisible) {
        const label =
          this.item.thinkingStreaming && thinkingLines.length === 0
            ? this.copy.thinkingStreaming
            : this.copy.thinkingCollapsed(Math.max(1, thinkingLines.length));
        lines.push(truncateToWidth(this.theme.dim(label), safeWidth, "…"));
      } else {
        const header = `${this.theme.dim(this.copy.thinkingTitle)}  ${this.theme.dim(this.copy.thinkingHideHint)}`;
        lines.push(truncateToWidth(header, safeWidth, "…"));
        const bodyWidth = Math.max(1, safeWidth - 2);
        for (const rawLine of thinkingLines) {
          const styled = this.theme.italic(this.theme.dim(rawLine));
          const wrapped = wrapTextWithAnsi(styled, bodyWidth);
          if (wrapped.length === 0) {
            lines.push("");
          } else {
            for (const part of wrapped) lines.push(`  ${part}`);
          }
        }
      }
      if (this.lastSanitizedText.trim().length > 0) {
        lines.push("");
      }
    }

    if (this.lastSanitizedText.trim().length > 0) {
      const mdLines = this.markdown.render(safeWidth);
      for (const line of mdLines) lines.push(line);
    } else if (this.item.streaming && lines.length === 0) {
      lines.push(truncateToWidth(this.theme.dim(this.copy.assistantStreaming), safeWidth, "…"));
    }

    if (lines.length > 0 && lines[lines.length - 1] !== "") {
      lines.push("");
    }
    this.cachedLines = lines;
    return lines;
  }
}

interface BoundedToolOutput {
  readonly lines: readonly string[];
  readonly totalLines: number;
  readonly droppedMiddle: number;
  readonly headCount: number;
}

/**
 * Bound retained tool output lines so massive logs never exhaust memory while keeping
 * both the leading head lines and the trailing tail lines accurate.
 */
function boundToolLines(
  rawLines: readonly string[],
  maxStoredLines: number,
  collapseHead: number,
  declaredTotalLines?: number,
): BoundedToolOutput {
  const sanitized = sanitizeLines(rawLines);
  // Drop a single trailing empty line produced by a terminal newline.
  const trimmed =
    sanitized.length > 0 && sanitized[sanitized.length - 1] === ""
      ? sanitized.slice(0, -1)
      : sanitized;
  const effectiveTotal = Math.max(trimmed.length, declaredTotalLines ?? trimmed.length);
  const cap = Math.max(collapseHead + 2, maxStoredLines);
  if (trimmed.length <= cap) {
    return {
      lines: trimmed,
      totalLines: effectiveTotal,
      droppedMiddle: Math.max(0, effectiveTotal - trimmed.length),
      headCount: Math.min(collapseHead, trimmed.length),
    };
  }
  const headCount = Math.min(collapseHead, Math.max(1, cap - 1));
  const tailCount = cap - headCount;
  const kept = [...trimmed.slice(0, headCount), ...trimmed.slice(trimmed.length - tailCount)];
  const dropped = effectiveTotal - kept.length;
  return {
    lines: kept,
    totalLines: effectiveTotal,
    droppedMiddle: Math.max(0, dropped),
    headCount,
  };
}

function statusBadge(status: ToolRunStatus, copy: ScreenCopy, theme: ScreenTheme): string {
  const label = copy.toolStatus(status);
  switch (status) {
    case "approved":
    case "done":
      return theme.success(label);
    case "denied":
    case "forbidden":
    case "error":
      return theme.danger(label);
    case "running":
      return theme.accent(label);
    case "pending":
    default:
      return theme.dim(label);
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

/** Cached tool call component with diff-aware, bounded, Ctrl+O collapsible output. */
class ToolCallComponent implements Component {
  private item: ToolTranscriptItem;
  private opts: TranscriptRenderOptions;
  private bounded: BoundedToolOutput;
  private cachedWidth = -1;
  private cachedLines: readonly string[] | null = null;

  constructor(item: ToolTranscriptItem, opts: TranscriptRenderOptions) {
    this.item = item;
    this.opts = opts;
    this.bounded = this.computeBounded(item, opts);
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

    this.item = item;
    this.opts = opts;
    if (outputChanged) {
      this.bounded = this.computeBounded(item, opts);
    }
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
    const { theme, copy } = this.opts;
    const lines: string[] = [];

    const originPrefix = this.item.origin
      ? `${theme.dim(`[${sanitizeSingleLine(this.item.origin)}]`)} `
      : "";
    const toolName = theme.accent(sanitizeSingleLine(this.item.name));
    const summaryText = this.item.summary ? ` ${sanitizeSingleLine(this.item.summary)}` : "";
    const statusText = `  ${statusBadge(this.item.status, copy, theme)}`;
    lines.push(
      truncateToWidth(`${originPrefix}${toolName}${summaryText}${statusText}`, safeWidth, "…"),
    );

    const retained = this.bounded.lines;
    if (retained.length > 0) {
      const diffMode = isDiffContent(retained, {
        toolName: this.item.name,
        explicit: this.item.isDiff,
      });
      const bodyWidth = Math.max(1, safeWidth - 2);
      const pushBodyLine = (rawLine: string): void => {
        const styled = diffMode ? styleDiffLine(rawLine, theme) : theme.dim(rawLine);
        const wrapped = wrapTextWithAnsi(styled, bodyWidth);
        if (wrapped.length === 0) {
          lines.push("");
        } else {
          for (const part of wrapped) lines.push(`  ${part}`);
        }
      };

      const head = this.opts.toolCollapseHead;
      const tail = this.opts.toolCollapseTail;
      const total = this.bounded.totalLines;

      if (!this.opts.toolsExpanded && total > head + tail + 1) {
        const headSlice = retained.slice(0, head);
        const tailSlice = retained.slice(Math.max(headSlice.length, retained.length - tail));
        const hidden = Math.max(2, total - headSlice.length - tailSlice.length);
        for (const line of headSlice) pushBodyLine(line);
        lines.push(
          truncateToWidth(`  ${theme.dim(copy.toolOutputElided(hidden))}`, safeWidth, "…"),
        );
        for (const line of tailSlice) pushBodyLine(line);
      } else {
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
        if (this.opts.toolsExpanded && total > head + tail + 1) {
          lines.push(
            truncateToWidth(`  ${theme.dim(copy.toolOutputCollapseHint)}`, safeWidth, "…"),
          );
        }
      }
    }

    lines.push("");
    this.cachedLines = lines;
    return lines;
  }
}

/** Cached system/lifecycle notice line in the transcript. */
class NoticeComponent implements Component {
  private item: NoticeTranscriptItem;
  private theme: ScreenTheme;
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
    const lines = wrapTextWithAnsi(styled, safeWidth);
    lines.push("");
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
      this.bannerComponent.update(
        // BannerComponent keeps its banner ref; refresh copy by invalidating if needed.
        this.bannerRef,
        this.opts.copy,
      );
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

  private syncChildren(): void {
    const next: Component[] = [this.bannerComponent];
    for (const id of this.order) {
      const entry = this.entries.get(id);
      if (entry) next.push(entry.component);
    }
    this.children = next;
  }
}
