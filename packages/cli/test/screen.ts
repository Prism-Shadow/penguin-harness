/**
 * What a terminal shows of what was written to it, row by row: the printed text alone does not tell
 * where the cursor stood. It knows what readline draws with (cursor moves, clearing below) and
 * passes over colours and marks. A wide character counts as one column.
 */

const SEQUENCE =
  /\x1b\[([0-9;?]*)([@-~])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\([0-9A-Z]|\r\n|[^]/gu;

/** The rows a terminal `columns` wide shows, without their trailing blanks; the last holds the cursor. */
export function rowsOnScreen(printed: string, columns: number): string[] {
  const rows: string[][] = [[]];
  let row = 0;
  let column = 0;
  const down = (): void => {
    row += 1;
    if (row === rows.length) rows.push([]);
  };
  for (const [text, count = "", final] of printed.matchAll(SEQUENCE)) {
    const n = Number(count) || 1;
    if (final === "A") row = Math.max(0, row - n);
    else if (final === "B") for (let i = 0; i < n; i++) down();
    else if (final === "C") column = Math.min(columns - 1, column + n);
    else if (final === "D") column = Math.max(0, column - n);
    else if (final === "G") column = n - 1;
    else if (final === "J") {
      rows.length = row + 1;
      rows[row]!.length = Math.min(rows[row]!.length, column);
    } else if (final === "K") rows[row]!.length = Math.min(rows[row]!.length, column);
    else if (text === "\r") column = 0;
    else if (text === "\n" || text === "\r\n") {
      down();
      column = 0;
    } else if (!text.startsWith("\x1b")) {
      if (column === columns) {
        down();
        column = 0;
      }
      const cells = rows[row]!;
      while (cells.length < column) cells.push(" ");
      cells[column++] = text;
    }
  }
  return rows.slice(0, row + 1).map((cells) => cells.join("").trimEnd());
}
