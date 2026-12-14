import {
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
  private transcriptScrollView: ScrollView | undefined;

  constructor(terminal: Terminal, showHardwareCursor = false, jumpLabel?: () => string) {
    super(terminal, showHardwareCursor, undefined, {
      mouse: true,
      wheelScrollLines: "auto",
      ...(jumpLabel === undefined ? {} : { scrollToEndIndicator: jumpLabel }),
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

  private syncLayoutRoot(): void {
    const transcript = this.children[0];
    if (transcript === undefined) {
      this.setLayoutRoot(undefined);
      return;
    }

    if (this.transcriptComponent !== transcript || this.transcriptScrollView === undefined) {
      this.transcriptComponent = transcript;
      this.transcriptScrollView = new ScrollView(transcript, {
        primary: true,
        follow: "end",
        scrollbar: "hidden",
      });
    }

    const scroll = this.transcriptScrollView;
    this.setLayoutRoot(
      new VStack([
        { component: scroll, basis: 0, grow: 1, minSize: 0 },
        ...this.children.slice(1).map((component) => ({
          component,
          shrink: isFocusable(component) ? 0 : 1,
        })),
      ]),
    );
  }
}
