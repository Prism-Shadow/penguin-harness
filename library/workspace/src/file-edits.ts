/**
 * Several edits of one file as the one change they come to: a line edited twice is one changed
 * line, and what was put back is none. Worked out from the hunks the editing tools reported, with
 * no copy of the file, so a line of it is known only where an edit showed it.
 */
import { buildLineDiffHunks, DIFF_CONTEXT_LINES, renderHunk } from "@prismshadow/penguin-core";
import type { DiffHunk } from "@prismshadow/penguin-core";

interface Line {
  /** Null while no edit has shown it. */
  text: string | null;
  /** Its number before the first edit; null for a line an edit added. */
  old: number | null;
}

interface Row {
  sign: " " | "-" | "+";
  text: string | null;
}

/** The rows that turn `before` into `after`. */
function changedRows(before: readonly string[], after: readonly string[]): Row[] {
  const row = (line: string) => ({ sign: line[0] as Row["sign"], text: line.slice(1) });
  const text = (lines: readonly string[]) => lines.map((line) => `${line}\n`).join("");
  const diff = buildLineDiffHunks(text(before), text(after));
  if (diff.kind === "too-large") {
    return [...before.map((line) => row(`-${line}`)), ...after.map((line) => row(`+${line}`))];
  }
  const rows: Row[] = [];
  let at = 0;
  const same = (end: number) => {
    for (; at < end; at++) rows.push(row(` ${before[at]!}`));
  };
  for (const hunk of diff.kind === "hunks" ? diff.hunks : []) {
    same(hunk.oldStart - 1);
    rows.push(...hunk.lines.map(row));
    at += hunk.oldCount;
  }
  same(before.length);
  return rows;
}

const HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

export function parseHunks(patch: string): DiffHunk[] {
  const hunks: DiffHunk[] = [];
  for (const line of patch.split("\n")) {
    const header = HEADER.exec(line);
    if (header !== null) {
      const [oldStart, oldCount, newStart, newCount] = header
        .slice(1)
        .map((n) => (n === undefined ? 1 : Number(n))) as [number, number, number, number];
      hunks.push({
        // The header of an empty side names the line before it.
        oldStart: oldCount === 0 ? oldStart + 1 : oldStart,
        oldCount,
        newStart: newCount === 0 ? newStart + 1 : newStart,
        newCount,
        lines: [],
      });
    } else if (/^[ +-]/.test(line)) {
      hunks.at(-1)?.lines.push(line);
    }
  }
  return hunks;
}

export class FileEdits {
  private lines: Line[] = [];
  private removed = new Map<number, string>();
  /** How many of the file's first lines `lines` was started from. */
  private known = 0;

  /** `created`: there was no file before the first edit, so no line but those the edits add. */
  constructor(private readonly created: boolean) {}

  /** False, and nothing applied, when the file is not as the last edit left it. */
  apply(hunks: readonly DiffHunk[]): boolean {
    const lines = [...this.lines];
    const removed = new Map(this.removed);
    let { known } = this;
    const reach = (length: number) => {
      while (!this.created && lines.length < length) lines.push({ text: null, old: ++known });
      return lines.length >= length;
    };
    for (const hunk of hunks) {
      let at = hunk.newStart - 1;
      for (const row of hunk.lines) {
        const text = row.slice(1);
        if (row.startsWith("+")) {
          if (!reach(at)) return false;
          lines.splice(at++, 0, { text, old: null });
          continue;
        }
        if (!reach(at + 1)) return false;
        const line = lines[at]!;
        if (line.text !== null && line.text !== text) return false;
        if (row.startsWith(" ")) {
          lines[at++] = { ...line, text };
        } else {
          lines.splice(at, 1);
          if (line.old !== null) removed.set(line.old, text);
        }
      }
    }
    this.lines = lines;
    this.removed = removed;
    this.known = known;
    return true;
  }

  /** From the file before the first edit to the file after the last. */
  private hunks(): DiffHunk[] {
    const rows = this.rows();
    const shown = new Set<number>();
    rows.forEach(({ sign }, i) => {
      if (sign === " ") return;
      shown.add(i);
      for (const step of [-1, 1]) {
        for (let n = 1; n <= DIFF_CONTEXT_LINES; n++) {
          const near = rows[i + step * n];
          if (near === undefined || near.text === null) break;
          shown.add(i + step * n);
        }
      }
    });
    const hunks: DiffHunk[] = [];
    let oldLine = 1;
    let newLine = 1;
    rows.forEach(({ sign, text }, i) => {
      if (shown.has(i)) {
        if (!shown.has(i - 1)) {
          hunks.push({ oldStart: oldLine, oldCount: 0, newStart: newLine, newCount: 0, lines: [] });
        }
        const hunk = hunks.at(-1)!;
        hunk.lines.push(`${sign}${text}`);
        if (sign !== "+") hunk.oldCount++;
        if (sign !== "-") hunk.newCount++;
      }
      if (sign !== "+") oldLine++;
      if (sign !== "-") newLine++;
    });
    return hunks;
  }

  /** The unified hunks of what the edits come to; empty when that is nothing. */
  patch(): string {
    return this.hunks()
      .map((hunk) => `${renderHunk(hunk)}\n`)
      .join("");
  }

  private rows(): Row[] {
    const rows: Row[] = [];
    let before: string[] = [];
    let after: string[] = [];
    const flush = () => {
      rows.push(...changedRows(before, after));
      before = [];
      after = [];
    };
    let old = 1;
    /** Takes up the removed lines before this one. */
    const upTo = (line: number) => {
      for (; old < line; old++) before.push(this.removed.get(old)!);
    };
    for (const line of this.lines) {
      if (line.old === null) {
        after.push(line.text!);
        continue;
      }
      upTo(line.old);
      flush();
      rows.push({ sign: " ", text: line.text });
      old++;
    }
    upTo(this.known + 1);
    flush();
    return rows;
  }
}
