import {
  stripTerminalSequences,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
  type Markdown,
  type Tokens,
} from "@earendil-works/pi-tui";
import type { ScreenTheme } from "../theme.js";
import { renderPiInlineCell } from "./inline.js";

const COLUMN_GAP = 2;
const COLUMN_GAP_STR = " ".repeat(COLUMN_GAP);
const MIN_SQUEEZED_COL_WIDTH = 6;
const NARROW_SQUEEZED_COL_WIDTH = 10;
const HEADER_WORD_CAP = 10;
const EXTREME_WRAP_LINES = 6;
const EXTREME_WRAP_COL_WIDTH = 14;

type TableAlign = "left" | "center" | "right" | null;

export interface RenderTableOptions {
  /** Whether the table is currently streaming (suppresses trailing empty ghost rows). */
  readonly streaming?: boolean;
}

function clipLine(line: string, width: number, colorEnabled: boolean): string {
  if (visibleWidth(line) <= width) {
    return colorEnabled ? line : stripTerminalSequences(line);
  }
  const clipped = truncateToWidth(line, width, "…");
  return colorEnabled ? clipped : stripTerminalSequences(clipped);
}

function maxLineWidth(text: string): number {
  let max = 0;
  for (const part of text.split("\n")) {
    max = Math.max(max, visibleWidth(part));
  }
  return max;
}

function longestShortHeaderWord(styledHeader: string): number {
  const plain = stripTerminalSequences(styledHeader).replace(/\n+/g, " ").trim();
  if (!plain) return 1;
  let longest = 1;
  for (const word of plain.split(/\s+/)) {
    const w = visibleWidth(word);
    if (w > longest) longest = w;
  }
  return Math.min(longest, HEADER_WORD_CAP);
}

function allocateColumnWidths(
  naturalWidths: readonly number[],
  availableForCells: number,
): number[] {
  const numCols = naturalWidths.length;
  const totalNatural = naturalWidths.reduce((sum, w) => sum + w, 0);
  if (totalNatural <= availableForCells) {
    return [...naturalWidths];
  }

  // Water-fill: preserve short columns at their natural width before shrinking wide columns.
  const widths = new Array<number>(numCols).fill(0);
  const fixed = new Array<boolean>(numCols).fill(false);
  let remainingWidth = availableForCells;
  let unfixedCount = numCols;

  let changed = true;
  while (changed && unfixedCount > 0) {
    changed = false;
    const fairShare = Math.floor(remainingWidth / unfixedCount);
    for (let i = 0; i < numCols; i += 1) {
      if (!fixed[i] && naturalWidths[i]! <= fairShare) {
        widths[i] = naturalWidths[i]!;
        fixed[i] = true;
        remainingWidth -= widths[i]!;
        unfixedCount -= 1;
        changed = true;
      }
    }
  }

  if (unfixedCount > 0) {
    let unfixedNaturalSum = 0;
    for (let i = 0; i < numCols; i += 1) {
      if (!fixed[i]) unfixedNaturalSum += naturalWidths[i]!;
    }
    const minReserve = unfixedCount;
    const distributable = Math.max(0, remainingWidth - minReserve);
    let assigned = 0;
    for (let i = 0; i < numCols; i += 1) {
      if (fixed[i]) continue;
      const share =
        unfixedNaturalSum > 0
          ? Math.floor((naturalWidths[i]! / unfixedNaturalSum) * distributable)
          : 0;
      const capped = Math.min(naturalWidths[i]!, 1 + share);
      widths[i] = capped;
      assigned += capped;
    }

    let leftover = remainingWidth - assigned;
    while (leftover > 0) {
      let bestIdx = -1;
      let bestDeficit = 0;
      for (let i = 0; i < numCols; i += 1) {
        if (fixed[i]) continue;
        const deficit = naturalWidths[i]! - widths[i]!;
        if (deficit > bestDeficit) {
          bestDeficit = deficit;
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break;
      widths[bestIdx] = widths[bestIdx]! + 1;
      leftover -= 1;
    }
  }

  return widths;
}

function isFragmentedGrid(
  columnWidths: readonly number[],
  naturalWidths: readonly number[],
  headerWordWidths: readonly number[],
): boolean {
  if (columnWidths.length < 2) return false;
  let squeezedNarrowCols = 0;

  for (let i = 0; i < columnWidths.length; i += 1) {
    const colW = columnWidths[i]!;
    const natW = naturalWidths[i]!;
    if (colW >= natW) continue;

    if (colW < MIN_SQUEEZED_COL_WIDTH) return true;
    const headerMin = Math.min(natW, headerWordWidths[i]!);
    if (colW < headerMin) return true;
    if (colW < NARROW_SQUEEZED_COL_WIDTH && natW >= colW * 3) return true;
    if (colW < NARROW_SQUEEZED_COL_WIDTH) squeezedNarrowCols += 1;
  }

  return squeezedNarrowCols >= 2;
}

function closeCellAnsi(fragment: string, colorEnabled: boolean): string {
  if (!colorEnabled) return stripTerminalSequences(fragment);
  if (!fragment.includes("\x1b")) return fragment;
  return `${fragment}\x1b[0m`;
}

function alignCellFragment(
  fragment: string,
  colWidth: number,
  align: TableAlign,
  isLastCol: boolean,
  colorEnabled: boolean,
): string {
  const safe = closeCellAnsi(fragment, colorEnabled);
  const w = visibleWidth(safe);
  const pad = Math.max(0, colWidth - w);
  if (pad === 0) return safe;

  if (align === "right") {
    return `${" ".repeat(pad)}${safe}`;
  }
  if (align === "center") {
    const left = Math.floor(pad / 2);
    const right = pad - left;
    return isLastCol
      ? `${" ".repeat(left)}${safe}`
      : `${" ".repeat(left)}${safe}${" ".repeat(right)}`;
  }
  return isLastCol ? safe : `${safe}${" ".repeat(pad)}`;
}

function wrapCell(text: string, colWidth: number, colorEnabled: boolean): string[] {
  const safeW = Math.max(1, colWidth);
  const wrapped = wrapTextWithAnsi(text, safeW);
  if (wrapped.length === 0) return [""];
  return wrapped.map((part) => (colorEnabled ? part : stripTerminalSequences(part)));
}

function boldHeaderFragment(fragment: string, theme: ScreenTheme): string {
  if (fragment.length === 0) return "";
  if (!theme.colorEnabled) return fragment;
  const restored = fragment.replace(/\x1b\[22m/g, "\x1b[1m");
  return theme.markdown.bold(restored);
}

function renderTableGrid(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  aligns: readonly TableAlign[],
  columnWidths: readonly number[],
  safeWidth: number,
  theme: ScreenTheme,
): { readonly lines: string[]; readonly extremeWrap: boolean } {
  const numCols = headers.length;
  const gapTotal = COLUMN_GAP * Math.max(0, numCols - 1);
  const tableWidth = Math.min(safeWidth, columnWidths.reduce((sum, w) => sum + w, 0) + gapTotal);
  const ruleLine = theme.markdown.hr("─".repeat(Math.max(1, tableWidth)));

  const headerWrapped = headers.map((cell, col) =>
    wrapCell(cell, columnWidths[col]!, theme.colorEnabled),
  );
  const headerLineCount = Math.max(1, ...headerWrapped.map((c) => c.length));

  const bodyWrapped = rows.map((row) => {
    const cells = row.map((cell, col) => wrapCell(cell, columnWidths[col]!, theme.colorEnabled));
    const lineCount = Math.max(1, ...cells.map((c) => c.length));
    return { cells, lineCount };
  });

  if (numCols >= 2) {
    for (const row of bodyWrapped) {
      for (let col = 0; col < numCols; col += 1) {
        if (
          row.cells[col]!.length >= EXTREME_WRAP_LINES &&
          columnWidths[col]! < EXTREME_WRAP_COL_WIDTH
        ) {
          return { lines: [], extremeWrap: true };
        }
      }
    }
  }

  const lines: string[] = [];

  for (let lineIdx = 0; lineIdx < headerLineCount; lineIdx += 1) {
    const parts: string[] = [];
    for (let col = 0; col < numCols; col += 1) {
      const raw = headerWrapped[col]![lineIdx] ?? "";
      const bolded = boldHeaderFragment(raw, theme);
      parts.push(
        alignCellFragment(
          bolded,
          columnWidths[col]!,
          aligns[col] ?? null,
          col === numCols - 1,
          theme.colorEnabled,
        ),
      );
    }
    lines.push(clipLine(parts.join(COLUMN_GAP_STR), safeWidth, theme.colorEnabled));
  }

  lines.push(ruleLine);

  const hasMultiLineRow = bodyWrapped.some((row) => row.lineCount > 1);
  for (let rowIdx = 0; rowIdx < bodyWrapped.length; rowIdx += 1) {
    const row = bodyWrapped[rowIdx]!;
    for (let lineIdx = 0; lineIdx < row.lineCount; lineIdx += 1) {
      const parts: string[] = [];
      for (let col = 0; col < numCols; col += 1) {
        const raw = row.cells[col]![lineIdx] ?? "";
        parts.push(
          alignCellFragment(
            raw,
            columnWidths[col]!,
            aligns[col] ?? null,
            col === numCols - 1,
            theme.colorEnabled,
          ),
        );
      }
      lines.push(clipLine(parts.join(COLUMN_GAP_STR), safeWidth, theme.colorEnabled));
    }
    if (hasMultiLineRow && rowIdx < bodyWrapped.length - 1) {
      lines.push(ruleLine);
    }
  }

  return { lines, extremeWrap: false };
}

function formatRecordLabel(styledHeader: string, theme: ScreenTheme): string {
  const singleLine = styledHeader.replace(/\n+/g, " ").trim();
  const plain = stripTerminalSequences(singleLine).trim();
  if (!plain) return "";
  if (singleLine.includes("\x1b")) {
    return `${singleLine}${theme.dim(":")}`;
  }
  return theme.dim(`${plain}:`);
}

function renderTableRecords(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  safeWidth: number,
  theme: ScreenTheme,
): string[] {
  const numCols = headers.length;
  const labels = headers.map((h) => formatRecordLabel(h, theme));

  if (rows.length === 0) {
    const headerSummary = headers
      .map((h) => h.replace(/\n+/g, " ").trim())
      .filter((h) => stripTerminalSequences(h).length > 0)
      .map((h) => theme.markdown.bold(h))
      .join("  ");
    if (!headerSummary) return [];
    const wrapped = wrapTextWithAnsi(headerSummary, safeWidth).map((line) =>
      clipLine(line, safeWidth, theme.colorEnabled),
    );
    const ruleWidth = Math.min(
      safeWidth,
      Math.max(1, ...wrapped.map((line) => visibleWidth(line))),
    );
    wrapped.push(theme.markdown.hr("─".repeat(ruleWidth)));
    return wrapped;
  }

  const recordBlocks: string[][] = [];
  let maxRenderedWidth = 0;

  for (const row of rows) {
    const block: string[] = [];
    for (let col = 0; col < numCols; col += 1) {
      const label = labels[col] ?? "";
      const value = row[col] ?? "";
      const labelPlain = stripTerminalSequences(label).trim();
      const valuePlain = stripTerminalSequences(value).trim();
      if (!labelPlain && !valuePlain) continue;

      if (!labelPlain) {
        for (const wrapped of wrapTextWithAnsi(value, safeWidth)) {
          const line = clipLine(
            closeCellAnsi(wrapped, theme.colorEnabled),
            safeWidth,
            theme.colorEnabled,
          );
          block.push(line);
          maxRenderedWidth = Math.max(maxRenderedWidth, visibleWidth(line));
        }
        continue;
      }

      if (!valuePlain) {
        for (const wrapped of wrapTextWithAnsi(label, safeWidth)) {
          const line = clipLine(
            closeCellAnsi(wrapped, theme.colorEnabled),
            safeWidth,
            theme.colorEnabled,
          );
          block.push(line);
          maxRenderedWidth = Math.max(maxRenderedWidth, visibleWidth(line));
        }
        continue;
      }

      const labelPrefix = `${label} `;
      const labelW = visibleWidth(labelPrefix);
      const valueSingleLine = !value.includes("\n");
      if (valueSingleLine && labelW + visibleWidth(value) <= safeWidth) {
        const line = clipLine(
          closeCellAnsi(`${labelPrefix}${value}`, theme.colorEnabled),
          safeWidth,
          theme.colorEnabled,
        );
        block.push(line);
        maxRenderedWidth = Math.max(maxRenderedWidth, visibleWidth(line));
        continue;
      }

      const canInlineWrap = labelW <= Math.floor(safeWidth * 0.45) && safeWidth - labelW >= 8;
      if (canInlineWrap) {
        const valueWidth = Math.max(1, safeWidth - labelW);
        const wrapped = wrapTextWithAnsi(value, valueWidth);
        for (let idx = 0; idx < wrapped.length; idx += 1) {
          const prefix = idx === 0 ? labelPrefix : "  ";
          const line = clipLine(
            closeCellAnsi(`${prefix}${wrapped[idx]!}`, theme.colorEnabled),
            safeWidth,
            theme.colorEnabled,
          );
          block.push(line);
          maxRenderedWidth = Math.max(maxRenderedWidth, visibleWidth(line));
        }
      } else {
        for (const wrappedLabel of wrapTextWithAnsi(label, safeWidth)) {
          const line = clipLine(
            closeCellAnsi(wrappedLabel, theme.colorEnabled),
            safeWidth,
            theme.colorEnabled,
          );
          block.push(line);
          maxRenderedWidth = Math.max(maxRenderedWidth, visibleWidth(line));
        }
        const indent = safeWidth >= 4 ? "  " : "";
        const bodyWidth = Math.max(1, safeWidth - indent.length);
        for (const wrappedVal of wrapTextWithAnsi(value, bodyWidth)) {
          const line = clipLine(
            closeCellAnsi(`${indent}${wrappedVal}`, theme.colorEnabled),
            safeWidth,
            theme.colorEnabled,
          );
          block.push(line);
          maxRenderedWidth = Math.max(maxRenderedWidth, visibleWidth(line));
        }
      }
    }
    if (block.length > 0) {
      recordBlocks.push(block);
    }
  }

  const ruleWidth = Math.min(safeWidth, Math.max(Math.min(safeWidth, 12), maxRenderedWidth));
  const divider = theme.markdown.hr("─".repeat(Math.max(1, ruleWidth)));
  const out: string[] = [];
  for (let i = 0; i < recordBlocks.length; i += 1) {
    if (i > 0) out.push(divider);
    for (const line of recordBlocks[i]!) out.push(line);
  }
  return out;
}

/**
 * Render a GFM Markdown table with low-contrast horizontal rules, natural column widths,
 * no outer box chrome, preserved links and inline styles, and labeled-record fallback
 * when a narrow viewport would fragment columns.
 */
export function renderMarkdownTable(
  token: Tokens.Table,
  width: number,
  theme: ScreenTheme,
  piMarkdown: Markdown,
  options?: RenderTableOptions,
): string[] {
  const numCols = token.header.length;
  if (numCols === 0) return [];
  const safeWidth = Math.max(1, width);

  let rawRows = token.rows;
  if (options?.streaming && rawRows.length > 0) {
    const lastRow = rawRows[rawRows.length - 1]!;
    if (lastRow.every((cell) => cell.text.trim().length === 0)) {
      rawRows = rawRows.slice(0, -1);
    }
  }

  const headers = token.header.map((cell) => renderPiInlineCell(piMarkdown, cell, theme));
  const rows = rawRows.map((row) =>
    Array.from({ length: numCols }, (_, col) => renderPiInlineCell(piMarkdown, row[col], theme)),
  );
  const aligns: TableAlign[] = Array.from(
    { length: numCols },
    (_, col) => token.align[col] ?? null,
  );

  const naturalWidths = new Array<number>(numCols).fill(1);
  const headerWordWidths = new Array<number>(numCols).fill(1);
  for (let col = 0; col < numCols; col += 1) {
    naturalWidths[col] = Math.max(1, maxLineWidth(headers[col]!));
    headerWordWidths[col] = longestShortHeaderWord(headers[col]!);
  }
  for (const row of rows) {
    for (let col = 0; col < numCols; col += 1) {
      naturalWidths[col] = Math.max(naturalWidths[col]!, maxLineWidth(row[col]!));
    }
  }

  const gapTotal = COLUMN_GAP * Math.max(0, numCols - 1);
  const availableForCells = safeWidth - gapTotal;
  if (numCols >= 2 && availableForCells < numCols) {
    return renderTableRecords(headers, rows, safeWidth, theme);
  }

  const columnWidths =
    numCols === 1
      ? [Math.min(naturalWidths[0]!, safeWidth)]
      : allocateColumnWidths(naturalWidths, availableForCells);

  if (isFragmentedGrid(columnWidths, naturalWidths, headerWordWidths)) {
    return renderTableRecords(headers, rows, safeWidth, theme);
  }

  const grid = renderTableGrid(headers, rows, aligns, columnWidths, safeWidth, theme);
  if (grid.extremeWrap) {
    return renderTableRecords(headers, rows, safeWidth, theme);
  }
  return grid.lines;
}
