import { stripTerminalSequences } from "@earendil-works/pi-tui";

const SYNC_START = "\x1b[?2026h";
const SYNC_END = "\x1b[?2026l";
const ROW_START = /\x1b\[\d+;1H\x1b\[2K/g;
const CSI_SEQUENCE = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const TRAILING_CURSOR = /(?:\x1b\[[0-9;]*H|\x1b\[\?25[hl])+$/;

function extractFrameRows(frame: string): string[] {
  const rowStart = /\x1b\[\d+;1H\x1b\[2K/g;
  const rows: string[] = [];
  let contentStart = -1;
  let match: RegExpExecArray | null;
  while ((match = rowStart.exec(frame)) !== null) {
    if (contentStart !== -1) {
      rows.push(frame.slice(contentStart, match.index));
    }
    contentStart = match.index + match[0].length;
  }
  if (contentStart !== -1) {
    rows.push(frame.slice(contentStart).replace(TRAILING_CURSOR, ""));
  }
  return rows;
}

/**
 * Parse per-row CUP + erase markers emitted by pi-tui `TuiAltScreen.doRender()`.
 * Preserves ANSI color sequences, exact row count, and trailing spaces while ignoring
 * synchronized-output wrappers and final hardware-cursor positioning/visibility codes.
 */
export function fullscreenRows(raw: string): string[] {
  if (!raw.includes(SYNC_START)) {
    return extractFrameRows(raw.endsWith(SYNC_END) ? raw.slice(0, -SYNC_END.length) : raw);
  }
  let searchFrom = raw.length;
  while (searchFrom > 0) {
    const start = raw.lastIndexOf(SYNC_START, searchFrom - 1);
    if (start === -1) break;
    const bodyStart = start + SYNC_START.length;
    const end = raw.indexOf(SYNC_END, bodyStart);
    const frame = end === -1 ? raw.slice(bodyStart) : raw.slice(bodyStart, end);
    const rows = extractFrameRows(frame);
    if (rows.length > 0) return rows;
    searchFrom = start;
  }
  return [];
}

/**
 * Convert raw pi-tui fullscreen writes into plain text by turning per-row CUP + erase
 * markers into newlines and stripping remaining CSI and terminal escape sequences.
 */
export function fullscreenPlainText(raw: string): string {
  return stripTerminalSequences(raw.replace(ROW_START, "\n").replace(CSI_SEQUENCE, ""));
}
