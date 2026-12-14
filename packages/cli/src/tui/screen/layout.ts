import { TuiMainScreen, type Component } from "@earendil-works/pi-tui";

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
 * Main-screen TUI layout that keeps transcript history in native terminal scrollback while
 * docking bottom chrome (activity, queue, approval, editor, footer) to the bottom of the
 * viewport whenever total content is shorter than `terminal.rows`.
 *
 * Treats `children[0]` as the top scrollback transcript and `children.slice(1)` as the
 * bottom-docked chrome, inserting flexible empty rows strictly between them on render.
 * Each child renders at most once per frame, transcript items are never padded with fake
 * entries, and content at or beyond `terminal.rows` receives zero padding.
 */
export class BottomDockedTuiMainScreen extends TuiMainScreen {
  private cachedLayout: DockedLayoutCache | undefined;

  override clear(): void {
    this.cachedLayout = undefined;
    super.clear();
  }

  override removeChild(component: Component): void {
    this.cachedLayout = undefined;
    super.removeChild(component);
  }

  override invalidate(): void {
    this.cachedLayout = undefined;
    super.invalidate();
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
}
