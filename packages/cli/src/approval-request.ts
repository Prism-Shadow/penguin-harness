/**
 * A tool call at the terminal: printed whole, then the question whether it may run.
 *
 * The line above it (`[tool-653] exec_command <- $ …`) is a label, one line and cut when long. What
 * a person approves is printed here, every argument under its own name. A row that goes on where
 * the row above it ended starts with `|`, so that nothing the model wrote can be taken for a line
 * of this prompt. A character that would not be seen, or that would act on the terminal, stands as
 * a mark (`<ESC>`, `<U+202E>`).
 */
import type { WriteStream } from "node:tty";
import { readToolRequest, visibleText } from "@prismshadow/penguin-core";
import type { OutsidePath, ToolCallPayload, VisibleLine } from "@prismshadow/penguin-core";
import { promptApproval, terminalInput, terminalOutput } from "@prismshadow/penguin-server/cli";
import type { Messages } from "@prismshadow/penguin-server/cli";
import { paletteFor } from "./render.js";
import type { Palette } from "./render.js";
import type { ApprovalPrompt } from "./server-task.js";

/** The columns `text` takes at most: what is not plain Latin may take two each, a tab eight. */
const columnsOf = (text: string): number =>
  [...text].reduce(
    (sum, char) => sum + (char === "\t" ? 8 : char >= " " && char <= "~" ? 1 : 2),
    0,
  );

/** The rows between the call's label and the question. */
export function approvalRequestRows(
  call: ToolCallPayload,
  outside: OutsidePath | undefined,
  t: Messages,
  c: Palette,
  window: { columns?: number; rows?: number } = {},
): string[] {
  // One column stays free: some terminals move on as soon as the last one is written.
  const width = (window.columns || Infinity) - 1;
  const rows: string[] = [];
  /** Prints `line` behind `head`, words of this prompt's own; the text wraps here, not at the terminal's edge. */
  const print = (head: string, line: VisibleLine, indent = 2): void => {
    const gutter = `${"|".padStart(indent)} `;
    let row = `${c.dim}${head}${c.reset}`;
    let used = columnsOf(head);
    const pieces = line.flatMap((p): VisibleLine => (typeof p === "string" ? [...p] : [p]));
    for (const piece of pieces) {
      const isText = typeof piece === "string";
      const shown = isText ? piece : piece.hidden ? `<${piece.mark}>` : piece.mark;
      const columns = columnsOf(shown);
      if (used + columns > width && used > gutter.length) {
        rows.push(row);
        row = `${c.dim}${gutter}${c.reset}`;
        used = gutter.length;
      }
      row += isText ? shown : `${piece.hidden ? c.magenta : c.dim}${shown}${c.reset}`;
      used += columns;
    }
    rows.push(row);
  };
  /** A line of this prompt's own words, which the terminal may wrap. */
  const warn = (text: string): void => {
    rows.push(`${c.magenta}${text}${c.reset}`);
  };

  const { fields, said, repeated, hidden } = readToolRequest(call.name, call.arguments);
  if (fields.length === 0) print(t.approveNoArguments(), []);
  for (const { name, lines } of fields) {
    const label = `${name ?? t.approveRaw()}:`;
    if (lines.length === 1) {
      print("", [`${label} `, ...lines[0]!]);
      continue;
    }
    print("", [label]);
    const digits = String(lines.length).length;
    lines.forEach((line, i) => print(`${String(i + 1).padStart(digits)} | `, line, digits + 2));
  }
  for (const [i, line] of (said ?? []).entries()) print(i === 0 ? t.approveSaid() : "  | ", line);
  // Next to the question, where they are in sight however long the call is.
  if (outside !== undefined) {
    const { path, moved = false, unchecked } = outside;
    print(unchecked ? t.approveUnchecked(moved) : t.approveOutside(moved), [visibleText(path)]);
  }
  if (repeated.length > 0) print(t.approveRepeated(), [repeated.join(", ")]);
  if (hidden > 0) warn(t.approveHidden(hidden));
  if (rows.length + 2 > (window.rows || Infinity)) warn(t.approveLong(rows.length));
  return rows;
}

/** Prints the call where the question about it follows. */
export function showApprovalRequest(
  out: NodeJS.WritableStream & Partial<Pick<WriteStream, "columns" | "rows">>,
  call: ToolCallPayload,
  outside: OutsidePath | undefined,
  t: Messages,
): void {
  const c = paletteFor(out);
  const rows = approvalRequestRows(call, outside, t, c, out);
  out.write(`${c.reset}${rows.join("\n")}\n`);
}

/**
 * How `penguin run` and `penguin session input` ask. A person at the terminal is asked where they
 * see the call and the question, wherever `out` leads; when nothing the command can write to is a
 * terminal, nobody would see them, and the call is denied.
 */
export function askAtTerminal(out: NodeJS.WriteStream, t: Messages): ApprovalPrompt {
  return async ({ payload }, outside) => {
    const input = terminalInput();
    const asking = input.stream.isTTY ? terminalOutput(out) : { stream: out, release: () => {} };
    input.release();
    showApprovalRequest(asking?.stream ?? out, payload, outside, t);
    if (asking === null) return "deny";
    try {
      return await promptApproval({ t, output: asking.stream });
    } finally {
      asking.release();
    }
  };
}
