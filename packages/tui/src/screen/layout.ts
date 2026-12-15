import {
  Container,
  ScrollView,
  TuiAltScreen,
  VStack,
  isFocusable,
  type Component,
  type ScrollViewScrollToOptions,
  type Terminal,
  type TuiMouseEvent,
  type TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import {
  captureTranscriptAnchor,
  isStickyPromptSource,
  isStickySuppressedAtEnd,
  resolveStickyViewportState,
  resolveTranscriptAnchor,
  type StickyPromptLayoutIndex,
  type StickyPromptMatch,
  type StickyPromptSource,
  type TranscriptAnchor,
} from "./sticky-prompt.js";

interface DockedLayoutCache {
  readonly width: number;
  readonly targetRows: number;
  readonly children: readonly Component[];
  readonly parts: readonly (readonly string[])[];
  readonly lines: readonly string[];
}

function normalizeWidth(width: number): number {
  if (!Number.isFinite(width)) return 1;
  return Math.max(1, Math.floor(width));
}

function resolveViewportRows(rows: number): number {
  if (!Number.isFinite(rows) || rows <= 0) return 0;
  return Math.floor(rows);
}

function sameLines(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const MIN_SINGLE_HISTORY_ROWS = 4;
const MIN_TEXT_HISTORY_ROWS = 6;

function computeMinHistoryRows(terminalRows: number): number {
  const rows = Math.max(1, resolveViewportRows(terminalRows));
  return rows >= MIN_TEXT_HISTORY_ROWS ? 2 : rows >= MIN_SINGLE_HISTORY_ROWS ? 1 : 0;
}

function mapContainerScrollTop(
  container: Container,
  oldScrollTop: number,
  oldWidth: number,
  newWidth: number,
): number {
  let oldY = 0;
  let newY = 0;
  for (const child of container.children) {
    const oldHeight = child.render(oldWidth).length;
    const newHeight = child.render(newWidth).length;
    if (oldScrollTop < oldY + oldHeight) {
      const offset = oldScrollTop - oldY;
      const mappedOffset =
        offset <= 0 || oldHeight <= 1 || newHeight <= 1
          ? 0
          : Math.min(newHeight - 1, Math.floor((offset * newHeight) / oldHeight));
      return newY + mappedOffset;
    }
    oldY += oldHeight;
    newY += newHeight;
  }
  return newY;
}

/**
 * Single-row sticky prompt preview pinned above the transcript `ScrollView`.
 *
 * Lives outside `scrollContentLines` so transcript search never duplicates hits on it,
 * and absorbs press/click gestures so mouse selection never starts on or copies it while
 * letting wheel events and upward transcript drag-selection pass through cleanly.
 */
class StickyPromptLeaf implements Component {
  private readonly source: StickyPromptSource;
  private readonly match: StickyPromptMatch;
  private cachedWidth: number;
  private cachedLine: string;

  constructor(source: StickyPromptSource, match: StickyPromptMatch, width: number, line: string) {
    this.source = source;
    this.match = match;
    this.cachedWidth = width;
    this.cachedLine = line;
  }

  invalidate(): void {
    this.cachedWidth = -1;
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (event.type === "press" || event.type === "click") {
      return { handled: true, render: false };
    }
    return undefined;
  }

  render(width: number): readonly string[] {
    const safeWidth = normalizeWidth(width);
    if (this.cachedWidth !== safeWidth) {
      this.cachedWidth = safeWidth;
      this.cachedLine = this.source.renderStickyPromptLine(this.match, safeWidth);
    }
    return [this.cachedLine];
  }
}

class ReflowScrollView extends ScrollView {
  private readonly transcript: Component;
  private readonly getTerminalColumns: () => number;
  private readonly isStickyTranscript: boolean;
  private lastWidth: number | undefined;
  private anchor: TranscriptAnchor | null = null;
  private stickySuppressed = false;
  private anchorDirty = false;
  private externalScrollHappened = false;
  private applyingInternalScroll = false;
  private pendingTarget: { readonly scrollTop: number; readonly disableFollow: boolean } | null =
    null;
  private onExternalScroll: (() => void) | undefined;

  constructor(
    transcript: Component,
    getTerminalColumns: () => number,
    isStickyTranscript: boolean,
    onExternalScroll?: () => void,
  ) {
    super(transcript, {
      primary: true,
      follow: "end",
      scrollbar: "hidden",
    });
    this.transcript = transcript;
    this.getTerminalColumns = getTerminalColumns;
    this.isStickyTranscript = isStickyTranscript;
    this.onExternalScroll = onExternalScroll;
  }

  getAnchor(): TranscriptAnchor | null {
    return this.anchor;
  }

  setAnchor(anchor: TranscriptAnchor | null): void {
    this.anchor = anchor;
  }

  isStickySuppressed(): boolean {
    return this.stickySuppressed;
  }

  setStickySuppressed(suppressed: boolean): void {
    this.stickySuppressed = suppressed;
  }

  resetAnchor(): void {
    this.anchor = null;
    this.stickySuppressed = false;
    this.anchorDirty = false;
    this.externalScrollHappened = false;
    this.pendingTarget = null;
  }

  consumeAnchorDirty(): boolean {
    const dirty = this.anchorDirty;
    this.anchorDirty = false;
    return dirty;
  }

  consumeExternalScrollHappened(): boolean {
    const happened = this.externalScrollHappened;
    this.externalScrollHappened = false;
    return happened;
  }

  setPendingScrollTop(scrollTop: number, disableFollow: boolean): void {
    this.pendingTarget = { scrollTop, disableFollow };
  }

  clearPendingScrollTop(): void {
    this.pendingTarget = null;
  }

  override scrollBy(lines: number): number {
    const remaining = super.scrollBy(lines);
    this.anchorDirty = true;
    this.stickySuppressed = false;
    if (this.isFollowingEnd) {
      this.anchor = null;
    }
    return remaining;
  }

  override scrollToStart(): void {
    super.scrollToStart();
    this.anchorDirty = true;
    this.stickySuppressed = false;
  }

  override scrollToEnd(): void {
    super.scrollToEnd();
    this.anchor = null;
    this.stickySuppressed = false;
    this.anchorDirty = false;
    this.pendingTarget = null;
  }

  override scrollTo(scrollTop: number, options?: ScrollViewScrollToOptions): void {
    super.scrollTo(scrollTop, options);
    if (!this.applyingInternalScroll) {
      this.anchorDirty = true;
      this.externalScrollHappened = true;
      this.stickySuppressed = false;
      if (this.isFollowingEnd) {
        this.anchor = null;
      }
      this.onExternalScroll?.();
    }
  }

  private scrollToInternal(scrollTop: number, disableFollow: boolean): void {
    this.applyingInternalScroll = true;
    try {
      super.scrollTo(scrollTop, { disableFollow });
    } finally {
      this.applyingInternalScroll = false;
    }
  }

  override updateLayout(
    contentHeight: number,
    viewportHeight: number,
    requestRender: () => void,
  ): void {
    const width = this.getContentWidth(normalizeWidth(this.getTerminalColumns()));
    const prevWidth = this.lastWidth;
    this.lastWidth = width;

    const pending = this.pendingTarget;
    this.pendingTarget = null;
    if (pending !== null) {
      let suppressRender = true;
      super.updateLayout(contentHeight, viewportHeight, () => {
        if (!suppressRender) requestRender();
      });
      this.scrollToInternal(pending.scrollTop, pending.disableFollow);
      suppressRender = false;
      return;
    }

    const safeContentHeight = Math.max(0, Math.floor(contentHeight));
    const safeViewportHeight = Math.max(0, Math.floor(viewportHeight));
    const oldScrollTop = this.scrollTop;

    if (
      !this.isStickyTranscript &&
      prevWidth !== undefined &&
      prevWidth !== width &&
      !this.isFollowingEnd &&
      oldScrollTop > 0 &&
      safeContentHeight > safeViewportHeight &&
      this.transcript instanceof Container &&
      this.transcript.children.length > 0
    ) {
      const mapped = mapContainerScrollTop(this.transcript, oldScrollTop, prevWidth, width);
      let suppressRender = true;
      super.updateLayout(contentHeight, viewportHeight, () => {
        if (!suppressRender) requestRender();
      });
      this.scrollToInternal(mapped, true);
      suppressRender = false;
      return;
    }

    super.updateLayout(contentHeight, viewportHeight, requestRender);
  }
}

/**
 * Vertical container holding an optional single-line `StickyPromptLeaf` above the primary
 * transcript `ReflowScrollView`. Swaps `StickyPromptLeaf` identity only when the formatted
 * sticky preview changes so pi-tui's `renderCache` stays hot during pure scrolling.
 */
class HistoryPane extends VStack {
  readonly scrollView: ReflowScrollView;
  private stickyLeaf: StickyPromptLeaf | null = null;
  private stickySource: StickyPromptSource | null = null;
  private stickyMatch: StickyPromptMatch | null = null;
  private stickyLine: string | null = null;
  private stickyWidth = -1;

  constructor(scrollView: ReflowScrollView) {
    super([{ component: scrollView, basis: 0, grow: 1, minSize: 0 }]);
    this.scrollView = scrollView;
  }

  override invalidate(): void {
    this.stickySource = null;
    this.stickyMatch = null;
    super.invalidate();
  }

  hasSticky(): boolean {
    return this.stickyLeaf !== null;
  }

  setSticky(source: StickyPromptSource, match: StickyPromptMatch | null, width: number): boolean {
    if (match === null) {
      if (this.stickyLeaf === null) return false;
      this.stickyLeaf = null;
      this.stickySource = null;
      this.stickyMatch = null;
      this.stickyLine = null;
      this.stickyWidth = -1;
      this.rebuildChildren();
      return true;
    }

    const safeWidth = normalizeWidth(width);
    if (
      this.stickyLeaf !== null &&
      this.stickySource === source &&
      this.stickyWidth === safeWidth &&
      this.stickyMatch !== null &&
      !match.steering &&
      !this.stickyMatch.steering &&
      this.stickyMatch.turnId === match.turnId &&
      this.stickyMatch.previewText === match.previewText
    ) {
      return false;
    }

    const line = source.renderStickyPromptLine(match, safeWidth);
    if (this.stickyLeaf !== null && this.stickyLine === line && this.stickyWidth === safeWidth) {
      this.stickySource = source;
      this.stickyMatch = match;
      return false;
    }

    this.stickyLeaf = new StickyPromptLeaf(source, match, safeWidth, line);
    this.stickySource = source;
    this.stickyMatch = match;
    this.stickyLine = line;
    this.stickyWidth = safeWidth;
    this.rebuildChildren();
    return true;
  }

  clearSticky(): void {
    if (this.stickyLeaf === null) return;
    this.stickyLeaf = null;
    this.stickySource = null;
    this.stickyMatch = null;
    this.stickyLine = null;
    this.stickyWidth = -1;
    this.rebuildChildren();
  }

  private rebuildChildren(): void {
    super.clear();
    if (this.stickyLeaf !== null) {
      super.addChild(this.stickyLeaf, { basis: 1, shrink: 0 });
    }
    super.addChild(this.scrollView, { basis: 0, grow: 1, minSize: 0 });
  }
}

class FullscreenStack extends VStack {
  updateRowConstraints(terminalRows: number): void {
    const rows = Math.max(1, resolveViewportRows(terminalRows));
    const minHistoryRows = computeMinHistoryRows(rows);
    const maxFocusableRows = Math.max(1, rows - minHistoryRows);
    const first = this.entries[0];
    if (first !== undefined) {
      first.minSize = minHistoryRows;
    }
    for (let i = 1; i < this.entries.length; i += 1) {
      const entry = this.entries[i]!;
      if (isFocusable(entry.component)) {
        entry.maxSize = maxFocusableRows;
      }
    }
  }
}

/**
 * Alternate-screen fullscreen TUI layout with a persistent primary transcript `ScrollView`
 * (and optional single-line sticky prompt header) above fixed bottom dock siblings.
 *
 * Treats `children[0]` as the scrollable transcript and `children.slice(1)` as the bottom
 * dock. Live fullscreen rendering mounts a `VStack` layout root so the history pane takes
 * remaining height while focusable dock controls resist shrinking ahead of non-focusable
 * chrome.
 *
 * `render(width)` remains a full logical padded document snapshot for `getRenderedLines()`
 * and unmounted diagnostic tests without affecting live alternate-screen frames.
 */
export class FullscreenLayout extends TuiAltScreen {
  private cachedLayout: DockedLayoutCache | undefined;
  private transcriptComponent: Component | undefined;
  private transcriptScrollView: ReflowScrollView | undefined;
  private historyPane: HistoryPane | undefined;
  private layoutStack: FullscreenStack | undefined;
  private lastFollowingEnd: boolean | undefined;
  private lastRenderWidth: number | undefined;
  private lastRenderRows: number | undefined;
  private lastHistoryHeight: number | undefined;
  private lastStickyIndex: StickyPromptLayoutIndex | undefined;
  private inDoRender = false;

  constructor(terminal: Terminal, showHardwareCursor = false) {
    super(terminal, showHardwareCursor, undefined, {
      mouse: true,
      wheelScrollLines: "auto",
      copyOnSelect: false,
    });
  }

  override addChild(component: Component): void {
    this.cachedLayout = undefined;
    super.addChild(component);
    this.syncLayoutRoot();
  }

  override removeChild(component: Component): void {
    this.cachedLayout = undefined;
    super.removeChild(component);
    this.syncLayoutRoot();
  }

  override clear(): void {
    this.cachedLayout = undefined;
    super.clear();
    this.syncLayoutRoot();
  }

  override invalidate(): void {
    this.cachedLayout = undefined;
    this.lastHistoryHeight = undefined;
    super.invalidate();
  }

  public override get viewportTop(): number {
    return this.transcriptScrollView?.scrollTop ?? super.viewportTop;
  }

  /**
   * Read follow state from the persistent transcript scroll view directly.
   * `pi-tui`'s `resetRenderState()` clears `currentLayout` on forced redraws (`renderNow(true)`),
   * which would otherwise fall back to `true` and hide the composer top label while scroll is parked.
   */
  public override get isFollowingOutput(): boolean {
    return this.transcriptScrollView?.isFollowingEnd ?? super.isFollowingOutput;
  }

  /** Reset active text selection, sticky header, and anchor, and re-enable follow-end. */
  resetHistoryView(): void {
    this.resetTextSelection();
    this.transcriptScrollView?.resetAnchor();
    this.transcriptScrollView?.scrollToEnd();
    this.historyPane?.clearSticky();
    this.requestRender();
  }

  override render(width: number): readonly string[] {
    if (this.children.length === 0) {
      this.cachedLayout = undefined;
      return [];
    }

    const safeWidth = normalizeWidth(width);
    const targetRows = resolveViewportRows(this.terminal.rows);
    const parts = this.children.map((child) => child.render(safeWidth));

    const prev = this.cachedLayout;
    if (
      prev !== undefined &&
      prev.width === safeWidth &&
      prev.targetRows === targetRows &&
      prev.children.length === this.children.length &&
      this.children.every(
        (child, index) =>
          child === prev.children[index] && sameLines(parts[index]!, prev.parts[index]!),
      )
    ) {
      return prev.lines;
    }

    const topLines = parts[0]!;
    let bottomLineCount = 0;
    for (let i = 1; i < parts.length; i += 1) {
      bottomLineCount += parts[i]!.length;
    }

    const spacerCount =
      bottomLineCount > 0 ? Math.max(0, targetRows - topLines.length - bottomLineCount) : 0;

    const lines: string[] = [];
    for (const line of topLines) {
      lines.push(line);
    }
    for (let i = 0; i < spacerCount; i += 1) {
      lines.push("");
    }
    for (let i = 1; i < parts.length; i += 1) {
      for (const line of parts[i]!) {
        lines.push(line);
      }
    }

    this.cachedLayout = {
      width: safeWidth,
      targetRows,
      children: [...this.children],
      parts,
      lines,
    };
    return lines;
  }

  protected override doRender(): void {
    const width = normalizeWidth(this.terminal.columns);
    const rows = Math.max(1, resolveViewportRows(this.terminal.rows));
    this.layoutStack?.updateRowConstraints(rows);

    const stickySource = isStickyPromptSource(this.transcriptComponent)
      ? this.transcriptComponent
      : undefined;
    const scrollView = this.transcriptScrollView;
    const historyPane = this.historyPane;

    if (stickySource !== undefined && scrollView !== undefined && historyPane !== undefined) {
      const resized =
        (this.lastRenderWidth !== undefined && this.lastRenderWidth !== width) ||
        (this.lastRenderRows !== undefined && this.lastRenderRows !== rows);
      const needsDockMeasure =
        this.contentChanged || resized || this.lastHistoryHeight === undefined;
      const historyHeight = needsDockMeasure
        ? this.measureAvailableHistoryHeight(width, rows)
        : this.lastHistoryHeight!;
      this.syncStickyAndAnchor(
        stickySource,
        scrollView,
        historyPane,
        width,
        historyHeight,
        resized,
      );
      this.lastHistoryHeight = historyHeight;
    }

    const followingEnd = scrollView?.isFollowingEnd ?? true;
    if (this.lastFollowingEnd !== undefined && followingEnd !== this.lastFollowingEnd) {
      this.contentChanged = true;
    }
    this.lastFollowingEnd = followingEnd;
    this.lastRenderWidth = width;
    this.lastRenderRows = rows;

    this.inDoRender = true;
    try {
      super.doRender();
    } finally {
      this.inDoRender = false;
    }

    if (scrollView !== undefined) {
      if (historyPane !== undefined) {
        this.lastHistoryHeight = scrollView.viewportHeight + (historyPane.hasSticky() ? 1 : 0);
      }
      if (
        stickySource !== undefined &&
        this.lastStickyIndex !== undefined &&
        scrollView.consumeExternalScrollHappened()
      ) {
        scrollView.consumeAnchorDirty();
        if (scrollView.isFollowingEnd) {
          scrollView.setAnchor(null);
          scrollView.setStickySuppressed(false);
        } else {
          scrollView.setAnchor(captureTranscriptAnchor(this.lastStickyIndex, scrollView.scrollTop));
        }
      }
      if (scrollView.isFollowingEnd !== followingEnd) {
        this.requestRender();
      }
    }
  }

  private measureAvailableHistoryHeight(width: number, terminalRows: number): number {
    const minHistoryRows = computeMinHistoryRows(terminalRows);
    const maxFocusableRows = Math.max(1, terminalRows - minHistoryRows);
    let dockHeight = 0;
    for (let i = 1; i < this.children.length; i += 1) {
      const child = this.children[i]!;
      const rawHeight = child.render(width).length;
      dockHeight += isFocusable(child) ? Math.min(rawHeight, maxFocusableRows) : rawHeight;
    }
    return Math.max(minHistoryRows, terminalRows - dockHeight);
  }

  private syncStickyAndAnchor(
    source: StickyPromptSource,
    scrollView: ReflowScrollView,
    historyPane: HistoryPane,
    width: number,
    historyHeight: number,
    resized: boolean,
  ): void {
    const contentWidth = scrollView.getContentWidth(width);
    const index = source.getStickyPromptLayout(contentWidth);
    this.lastStickyIndex = index;

    const followingEnd = scrollView.isFollowingEnd;
    const wasAnchorDirty = scrollView.consumeAnchorDirty();
    scrollView.consumeExternalScrollHappened();

    let suppressSticky =
      !followingEnd && !wasAnchorDirty && !resized && scrollView.isStickySuppressed();
    let desiredTop = scrollView.scrollTop;
    if (!followingEnd && !wasAnchorDirty) {
      const existingAnchor = scrollView.getAnchor();
      if (existingAnchor !== null) {
        const resolved = resolveTranscriptAnchor(index, existingAnchor);
        if (resolved !== null) {
          desiredTop = resolved;
        } else {
          suppressSticky = false;
        }
      } else {
        suppressSticky = false;
      }
    }

    const state = resolveStickyViewportState(
      index,
      historyHeight,
      desiredTop,
      followingEnd,
      width,
      suppressSticky,
    );
    historyPane.setSticky(source, state.match, width);

    const fitsWithoutScroll = index.totalRows <= state.bodyHeight;
    if (fitsWithoutScroll) {
      scrollView.clearPendingScrollTop();
      scrollView.setAnchor(null);
      scrollView.setStickySuppressed(false);
      if (!followingEnd) {
        scrollView.scrollToEnd();
      }
      return;
    }

    if (!followingEnd) {
      scrollView.setPendingScrollTop(state.scrollTop, true);
      if (wasAnchorDirty || scrollView.getAnchor() === null || state.scrollTop !== desiredTop) {
        scrollView.setAnchor(captureTranscriptAnchor(index, state.scrollTop));
      }
      scrollView.setStickySuppressed(
        (suppressSticky && state.scrollTop === desiredTop) ||
          isStickySuppressedAtEnd(index, historyHeight, desiredTop, width),
      );
      return;
    }

    scrollView.setAnchor(null);
    scrollView.setStickySuppressed(false);
    scrollView.clearPendingScrollTop();
  }

  private handleExternalScroll(): void {
    if (!this.inDoRender) return;
    if (
      !isStickyPromptSource(this.transcriptComponent) ||
      this.transcriptScrollView === undefined ||
      this.historyPane === undefined ||
      this.lastStickyIndex === undefined ||
      this.lastHistoryHeight === undefined ||
      this.lastRenderWidth === undefined
    ) {
      return;
    }

    const scrollView = this.transcriptScrollView;
    const state = resolveStickyViewportState(
      this.lastStickyIndex,
      this.lastHistoryHeight,
      scrollView.scrollTop,
      scrollView.isFollowingEnd,
      this.lastRenderWidth,
    );
    scrollView.setStickySuppressed(
      !scrollView.isFollowingEnd &&
        isStickySuppressedAtEnd(
          this.lastStickyIndex,
          this.lastHistoryHeight,
          scrollView.scrollTop,
          this.lastRenderWidth,
        ),
    );
    const stickyChanged = this.historyPane.setSticky(
      this.transcriptComponent,
      state.match,
      this.lastRenderWidth,
    );
    if (state.scrollTop !== scrollView.scrollTop) {
      scrollView.setPendingScrollTop(state.scrollTop, !scrollView.isFollowingEnd);
    }
    if (stickyChanged) {
      this.requestRender();
    }
  }

  private syncLayoutRoot(): void {
    const transcript = this.children[0];
    if (transcript === undefined) {
      this.layoutStack = undefined;
      this.lastHistoryHeight = undefined;
      this.setLayoutRoot(undefined);
      return;
    }

    const stickyCapable = isStickyPromptSource(transcript);
    if (this.transcriptComponent !== transcript || this.transcriptScrollView === undefined) {
      this.transcriptComponent = transcript;
      this.transcriptScrollView = new ReflowScrollView(
        transcript,
        () => this.terminal.columns,
        stickyCapable,
        stickyCapable ? () => this.handleExternalScroll() : undefined,
      );
      this.historyPane = stickyCapable ? new HistoryPane(this.transcriptScrollView) : undefined;
      this.lastStickyIndex = undefined;
      this.lastHistoryHeight = undefined;
    }

    const topEntry = this.historyPane ?? this.transcriptScrollView;
    const stack = new FullscreenStack([
      { component: topEntry, basis: 0, grow: 1, minSize: 0 },
      ...this.children.slice(1).map((component) => ({
        component,
        shrink: isFocusable(component) ? 0 : 1,
      })),
    ]);
    stack.updateRowConstraints(this.terminal.rows);
    this.layoutStack = stack;
    this.lastHistoryHeight = undefined;
    this.setLayoutRoot(stack);
  }
}
