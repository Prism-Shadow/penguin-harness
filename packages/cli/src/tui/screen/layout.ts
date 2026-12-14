import {
  Container,
  ScrollView,
  TuiAltScreen,
  VStack,
  isFocusable,
  type Component,
  type Terminal,
} from "@earendil-works/pi-tui";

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

class ReflowScrollView extends ScrollView {
  private readonly transcript: Component;
  private readonly getTerminalColumns: () => number;
  private lastWidth: number | undefined;

  constructor(transcript: Component, getTerminalColumns: () => number) {
    super(transcript, {
      primary: true,
      follow: "end",
      scrollbar: "hidden",
    });
    this.transcript = transcript;
    this.getTerminalColumns = getTerminalColumns;
  }

  override updateLayout(
    contentHeight: number,
    viewportHeight: number,
    requestRender: () => void,
  ): void {
    const width = this.getContentWidth(normalizeWidth(this.getTerminalColumns()));
    const prevWidth = this.lastWidth;
    this.lastWidth = width;

    const safeContentHeight = Math.max(0, Math.floor(contentHeight));
    const safeViewportHeight = Math.max(0, Math.floor(viewportHeight));
    const oldScrollTop = this.scrollTop;

    if (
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
      this.scrollTo(mapped, { disableFollow: true });
      suppressRender = false;
      return;
    }

    super.updateLayout(contentHeight, viewportHeight, requestRender);
  }
}

class FullscreenStack extends VStack {
  updateRowConstraints(terminalRows: number): void {
    const rows = Math.max(1, resolveViewportRows(terminalRows));
    const minHistoryRows =
      rows >= MIN_TEXT_HISTORY_ROWS ? 2 : rows >= MIN_SINGLE_HISTORY_ROWS ? 1 : 0;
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
 * above fixed bottom dock siblings.
 *
 * Treats `children[0]` as the scrollable transcript and `children.slice(1)` as the bottom
 * dock. Live fullscreen rendering mounts a `VStack` layout root so the scroll view takes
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
  private layoutStack: FullscreenStack | undefined;
  private lastFollowingEnd: boolean | undefined;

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
    super.invalidate();
  }

  /**
   * Read follow state from the persistent transcript scroll view directly.
   * `pi-tui`'s `resetRenderState()` clears `currentLayout` on forced redraws (`renderNow(true)`),
   * which would otherwise fall back to `true` and hide the composer top label while scroll is parked.
   */
  public override get isFollowingOutput(): boolean {
    return this.transcriptScrollView?.isFollowingEnd ?? super.isFollowingOutput;
  }

  /** Reset active text selection and re-enable follow-end on conversation replacement. */
  resetHistoryView(): void {
    this.resetTextSelection();
    this.transcriptScrollView?.scrollToEnd();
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
    this.layoutStack?.updateRowConstraints(this.terminal.rows);
    const followingEnd = this.transcriptScrollView?.isFollowingEnd ?? true;
    if (this.lastFollowingEnd !== undefined && followingEnd !== this.lastFollowingEnd) {
      this.contentChanged = true;
    }
    this.lastFollowingEnd = followingEnd;
    super.doRender();
    if (
      this.transcriptScrollView !== undefined &&
      this.transcriptScrollView.isFollowingEnd !== followingEnd
    ) {
      this.requestRender();
    }
  }

  private syncLayoutRoot(): void {
    const transcript = this.children[0];
    if (transcript === undefined) {
      this.layoutStack = undefined;
      this.setLayoutRoot(undefined);
      return;
    }

    if (this.transcriptComponent !== transcript || this.transcriptScrollView === undefined) {
      this.transcriptComponent = transcript;
      this.transcriptScrollView = new ReflowScrollView(transcript, () => this.terminal.columns);
    }

    const scroll = this.transcriptScrollView;
    const stack = new FullscreenStack([
      { component: scroll, basis: 0, grow: 1, minSize: 0 },
      ...this.children.slice(1).map((component) => ({
        component,
        shrink: isFocusable(component) ? 0 : 1,
      })),
    ]);
    stack.updateRowConstraints(this.terminal.rows);
    this.layoutStack = stack;
    this.setLayoutRoot(stack);
  }
}
