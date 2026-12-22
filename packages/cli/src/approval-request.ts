/**
 * What the terminal prints before it asks whether a tool call may run: the call itself, whole.
 *
 * The line above it (`[tool-653] exec_command <- $ …`) is a label: one line, cut when long. What a
 * person approves is printed here: every argument under its own name, as core reads the call for
 * its tools (`readToolRequest`), a text of several lines with a number before each, so a line the
 * terminal wraps cannot be taken for two. Nothing is cut. A character that would not be seen, or
 * that would act on the terminal, stands as a mark (`<ESC>`, `<U+202E>`), counted under the call.
 * A path that leads outside the workspace says so, and what the model says about the call comes
 * last, named as its word. A call too long for the window says where it starts.
 *
 * When the label already is the whole call, nothing is printed twice.
 */
import {
  hiddenCount,
  readToolRequest,
  textLabel,
  visibleLines,
  visibleText,
} from "@prismshadow/penguin-core";
import type {
  OutsidePath,
  RequestField,
  ToolCallPayload,
  VisibleLine,
} from "@prismshadow/penguin-core";
import type { Messages } from "@prismshadow/penguin-server/cli";
import { shortenPath } from "./tool-render.js";
import type { Palette } from "./render.js";

export interface ApprovalRequestView {
  t: Messages;
  c: Palette;
  /** The paths the server says lead outside the workspace. */
  outside?: readonly OutsidePath[];
  /** The terminal's size; absent on a pipe, which has no window to run out of. */
  size?: { columns: number; rows: number };
}

/** One line as the terminal shows it: marks coloured, everything else as it is. */
function shown(line: VisibleLine, c: Palette): string {
  return line
    .map((piece) => {
      if (typeof piece === "string") return piece;
      if (piece.hidden) return `${c.magenta}<${piece.mark}>${c.reset}`;
      // The tab itself follows its arrow, for its width.
      return `${c.dim}${piece.mark}${c.reset}${piece.char === "\t" ? "\t" : ""}`;
    })
    .join("");
}

/** The columns `line` takes, near enough to tell whether a call fits the window. */
function columnsOf(line: string): number {
  let columns = 0;
  for (const char of line.replace(/\x1b\[\d+m/g, "")) {
    columns += char === "\t" ? 8 : char.codePointAt(0)! >= 0x2e80 ? 2 : 1;
  }
  return columns;
}

/** Whether the call's label (tool-render.ts) already shows the call to the character. */
function labelSaysAll(tool: string, fields: readonly RequestField[]): boolean {
  const [field] = fields;
  if (field === undefined || fields.length > 1 || textLabel(field.value) !== field.value) {
    return false;
  }
  if (field.kind === "command") return true;
  return tool === "read_file" && field.kind === "path" && shortenPath(field.value) === field.value;
}

/** The lines to print between the call's label and the question; none when the label says it all. */
export function approvalRequestLines(call: ToolCallPayload, view: ApprovalRequestView): string[] {
  const { t, c, outside = [], size } = view;
  const request = readToolRequest(call.name, call.arguments);
  const said = request.said?.trim() ? visibleLines(request.said.trim()) : null;
  const fields: RequestField[] =
    request.raw === null
      ? request.fields
      : [{ name: t.approveRaw(), kind: "text", value: request.raw }];
  const hidden =
    fields.reduce(
      (sum, f) => sum + hiddenCount(visibleLines(f.name)) + hiddenCount(visibleLines(f.value)),
      0,
    ) + (said === null ? 0 : hiddenCount(said));
  if (hidden === 0 && said === null && outside.length === 0 && labelSaysAll(call.name, fields)) {
    return [];
  }

  const label = (text: string): string => `${c.dim}${text}${c.reset}`;
  const out: string[] = [];
  if (fields.length === 0) out.push(label(t.approveNoArguments()));
  for (const { name, value } of fields) {
    const lines = visibleLines(value);
    const named = label(`${visibleText(name)}:`);
    if (value === "") {
      out.push(`${named} ${label(t.approveEmpty())}`);
    } else if (lines.length === 1) {
      out.push(`${named} ${shown(lines[0]!, c)}`);
    } else {
      out.push(named);
      const width = String(lines.length).length;
      lines.forEach((line, i) => {
        out.push(`${label(`${String(i + 1).padStart(width)} |`)} ${shown(line, c)}`);
      });
    }
    const leads = outside.find((o) => o.argument === name);
    if (leads !== undefined) {
      out.push(`${c.magenta}${t.approveOutside(visibleText(leads.path))}${c.reset}`);
    }
  }
  if (said !== null) {
    out.push(label(t.approveSaid(said.map((line) => shown(line, c)).join(" "))));
  }
  if (hidden > 0) out.push(`${c.magenta}${t.approveHidden(hidden)}${c.reset}`);
  if (size !== undefined && size.columns > 0) {
    const rows = out.reduce(
      (sum, line) => sum + Math.max(1, Math.ceil(columnsOf(line) / size.columns)),
      0,
    );
    // The label above it and the question below it want a row each.
    if (rows > size.rows - 2) out.push(t.approveLong(rows));
  }
  // Whatever colour the stream left behind does not reach the call.
  out[0] = `${c.reset}${out[0]}`;
  return out;
}
