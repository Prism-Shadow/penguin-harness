/**
 * The grid a terminal takes while its box is still moving.
 *
 * Under a drag the screen is refitted as it goes, and the shell is told once, when the box rests
 * (terminal-view.tsx): each size it hears of is a SIGWINCH and a prompt drawn again. So a drag can
 * end on the size it began with and the shell never hears of it, and nothing would put back what
 * the screen lost on the way. xterm wraps finished lines again and loses nothing by it, with two
 * exceptions: it cuts the line the cursor is on, and it drops the rows under the cursor as the
 * screen gets shorter. The grid therefore stops where either would lose text.
 */
import type { IBuffer } from "@xterm/xterm";

export interface TerminalGrid {
  cols: number;
  rows: number;
}

/**
 * How far `grid` may go towards `wanted` without losing anything. It stays put while the reader
 * is up in the scrollback, where xterm would move the lines away from under them, and for a
 * full-screen program, whose screen only it can lay out.
 */
export function followedGrid(
  buffer: IBuffer,
  grid: TerminalGrid,
  wanted: TerminalGrid,
): TerminalGrid {
  if (buffer.type === "alternate" || buffer.viewportY !== buffer.baseY) {
    return { cols: grid.cols, rows: grid.rows };
  }
  const cursor = buffer.baseY + buffer.cursorY;
  const text = (y: number): number => {
    const line = buffer.getLine(y);
    if (line === undefined) return 0;
    let end = line.length;
    // A wide character's second half has no text of its own and width 0.
    while (
      end > 0 &&
      line.getCell(end - 1)?.getChars() === "" &&
      line.getCell(end - 1)?.getWidth() !== 0
    )
      end--;
    return end;
  };
  let { cols, rows } = wanted;
  if (cols < grid.cols) {
    let first = cursor;
    while (first > 0 && buffer.getLine(first)?.isWrapped) first--;
    // The cursor's own cell counts, past the end of the text as it usually is.
    let widest = buffer.cursorX + 1;
    for (let y = first; y === first || buffer.getLine(y)?.isWrapped; y++)
      widest = Math.max(widest, text(y));
    cols = Math.min(grid.cols, Math.max(cols, widest));
  }
  if (rows < grid.rows) {
    for (let y = buffer.length - 1; y > cursor; y--) if (text(y) > 0) rows = grid.rows;
  }
  return { cols, rows };
}
