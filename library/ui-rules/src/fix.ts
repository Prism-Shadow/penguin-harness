/** Applies the changes that need no judgement: the edits a finding carries, and nothing else. */
import type { Finding, ScanFile } from "./types.js";

export interface FixedFile extends ScanFile {
  /** Findings settled in this file. */
  readonly fixed: number;
}

/** The files that change, with their new text; a finding without an edit is left as it is. */
export function applyFixes(files: readonly ScanFile[], findings: readonly Finding[]): FixedFile[] {
  return files.flatMap((file) => {
    const settled = findings.filter(
      (f) => f.path === file.path && f.edits !== undefined && f.edits.length > 0,
    );
    const edits = settled.flatMap((f) => f.edits!).sort((a, b) => a.at - b.at);
    let text = "";
    let from = 0;
    for (const edit of edits) {
      if (edit.at < from) continue;
      text += file.text.slice(from, edit.at) + edit.text;
      from = edit.end;
    }
    text += file.text.slice(from);
    return text === file.text ? [] : [{ path: file.path, text, fixed: settled.length }];
  });
}
