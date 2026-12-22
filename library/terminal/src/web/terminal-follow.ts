/**
 * The grid a terminal takes while its box is still moving.
 *
 * Under a drag the screen is refitted as it goes, and the shell is told once, when the box rests
 * (terminal-view.tsx): each size it hears of is a SIGWINCH and a prompt drawn again. So a drag can
 * end on the size it began with and the shell never hears of it, and nothing would put back what
 * the screen lost on the way. xterm wraps finished lines again and loses nothing by it, with two
 * exceptions: it cuts the line the cursor is on, and it drops the rows under the cursor as the
 * screen gets shorter. The grid therefore stops where either would lose text.
 *
 * A program that is drawing knows only the size the shell was told. In a narrower grid its lines
 * take more rows than it counts, and a progress bar that goes up to draw itself again leaves the
 * old one behind each time. So whatever is written is written at the size it was made for, and the
 * grid does not follow while a program draws (`followScreen`).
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

/** What is followed of an xterm. */
export interface Screen extends TerminalGrid {
  readonly buffer: { readonly active: IBuffer };
  resize(cols: number, rows: number): void;
}

/** A program is taken to be drawing until it has been quiet for this long. */
const DRAWING_MS = 250;

export interface FollowedScreen {
  /** Takes the grid towards `wanted`, as far as nothing is lost by it; true where it moved. */
  follow(wanted: TerminalGrid): boolean;
  /** Comes before anything is written: the screen is at the size that was made for. */
  beforeWrite(): void;
  /** The shell hears of the size the screen has now; true where that is another than before. */
  tell(): boolean;
}

export function followScreen(term: Screen, now = () => performance.now()): FollowedScreen {
  /** The size the shell knows. */
  let told: TerminalGrid = { cols: term.cols, rows: term.rows };
  let wroteAt = Number.NEGATIVE_INFINITY;
  /** It wrote while the grid was elsewhere, and may again: the box is not followed until it rests. */
  let waits = false;
  const isAt = ({ cols, rows }: TerminalGrid) => term.cols === cols && term.rows === rows;
  return {
    follow(wanted) {
      if (waits || now() - wroteAt < DRAWING_MS) return false;
      const next = followedGrid(term.buffer.active, term, wanted);
      if (isAt(next)) return false;
      term.resize(next.cols, next.rows);
      return true;
    },
    beforeWrite() {
      wroteAt = now();
      if (isAt(told)) return;
      term.resize(told.cols, told.rows);
      waits = true;
    },
    tell() {
      waits = false;
      if (isAt(told)) return false;
      told = { cols: term.cols, rows: term.rows };
      return true;
    },
  };
}
