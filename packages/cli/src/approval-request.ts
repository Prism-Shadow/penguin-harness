/**
 * What the terminal prints before it asks whether a tool call may run: the call itself, whole.
 *
 * The line above it (`[tool-653] exec_command <- $ …`) is a label: one line, cut when long, and
 * begun while the arguments were still arriving. What a person approves is printed here, for every
 * call, also when the label seems to say it already: every argument under its own name, as core
 * reads the call for its tools (`readToolRequest`). A text that needs more than one row stands
 * behind a gutter, with a number where a line of its own begins and none where the window only had
 * no more room: so one line cannot be taken for two, nor any of them for a line of this prompt.
 * Nothing is cut. A character that would not be seen, or that would act on the terminal, stands as
 * a mark (`<ESC>`, `<U+202E>`). What the model says about the call comes after it, named as its
 * word, and next to the question what a person has to know about a call of any length: where a path
 * leads outside the workspace, which names were given twice, how many marks there are, and how long the call is when the window
 * does not hold it.
 */
import { hiddenCount, readToolRequest, visibleLines, visibleText } from "@prismshadow/penguin-core";
import type {
  OutsidePath,
  RequestField,
  ToolCallPayload,
  VisibleLine,
} from "@prismshadow/penguin-core";
import type { Messages } from "@prismshadow/penguin-server/cli";
import type { Palette } from "./render.js";

export interface ApprovalRequestView {
  t: Messages;
  c: Palette;
  /** The paths the server says lead outside the workspace. */
  outside?: readonly OutsidePath[];
  /** The terminal's size; absent on a pipe, which has no window to run out of. */
  size?: { columns: number; rows: number };
}

/** The gutter of a row that goes on where the row above it ended: a number would call it a new line. */
const GOES_ON = "|";

/** The columns `char` takes at most: what is not plain Latin may take two, and a tab up to eight. */
function columnsOf(char: string): number {
  if (char === "\t") return 8;
  return char >= " " && char <= "~" ? 1 : 2;
}

/** `line` as what is printed: each character, or its mark, with the columns it takes at most. */
function* cells(line: VisibleLine, c: Palette): Generator<[shown: string, columns: number]> {
  for (const piece of line) {
    if (typeof piece === "string") {
      for (const char of piece) yield [char, columnsOf(char)];
    } else if (piece.hidden) {
      yield [`${c.magenta}<${piece.mark}>${c.reset}`, piece.mark.length + 2];
    } else {
      // The tab itself follows its arrow, for its width.
      const tab = piece.char === "\t" ? "\t" : "";
      yield [`${c.dim}${piece.mark}${c.reset}${tab}`, 2 + (tab === "" ? 0 : columnsOf(tab))];
    }
  }
}

/** The lines to print between the call's label and the question. */
export function approvalRequestLines(call: ToolCallPayload, view: ApprovalRequestView): string[] {
  const { t, c, outside = [], size } = view;
  // One column stays free: some terminals move on as soon as the last one is written.
  const width = size !== undefined && size.columns > 0 ? size.columns - 1 : Infinity;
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
  const repeated = request.repeated.map(visibleText).join(", ");

  const out: string[] = [];
  /**
   * Prints `line` behind `label`. A row the window has no more room for ends here, not at the
   * terminal's edge, and the next one opens with a gutter: what the model wrote never stands where
   * a line of this prompt would begin.
   */
  const print = (label: string, line: VisibleLine, colour = c.dim, indent = 2): void => {
    const gutter = `${GOES_ON.padStart(indent)} `;
    let row = "";
    let used = 0;
    const end = (): void => {
      out.push(row);
      row = `${c.dim}${gutter}${c.reset}`;
      used = gutter.length;
    };
    const put = (shown: string, columns: number): void => {
      if (used > gutter.length && used + columns > width) end();
      row += shown;
      used += columns;
    };
    row += colour;
    for (const char of label) put(char, columnsOf(char));
    row += c.reset;
    for (const [shown, columns] of cells(line, c)) put(shown, columns);
    end();
  };
  /** Prints a line of this prompt with nothing of the model's in it: the terminal may wrap it. */
  const say = (text: string, colour = c.dim): void => {
    out.push(`${colour}${text}${c.reset}`);
  };
  const fits = (label: string, line: VisibleLine): boolean => {
    let used = 0;
    for (const char of label) used += columnsOf(char);
    for (const [, columns] of cells(line, c)) used += columns;
    return used <= width;
  };

  if (fields.length === 0) say(t.approveNoArguments());
  for (const { name, value } of fields) {
    const lines = visibleLines(value);
    const named = `${visibleText(name)}:`;
    if (value === "") {
      print(`${named} ${t.approveEmpty()}`, []);
    } else if (lines.length === 1 && fits(`${named} `, lines[0]!)) {
      print(`${named} `, lines[0]!);
    } else {
      print(named, []);
      const digits = String(lines.length).length;
      lines.forEach((line, i) => {
        print(`${String(i + 1).padStart(digits)} | `, line, c.dim, digits + 2);
      });
    }
  }
  if (said !== null) {
    print(
      t.approveSaid(""),
      said.flatMap((line, i) => (i === 0 ? line : [" ", ...line])),
    );
  }
  // Next to the question, where they are in sight however long the call is.
  for (const { path, moved, unchecked } of outside) {
    const label = unchecked
      ? t.approveUnchecked("", moved === true)
      : moved
        ? t.approveMoved("")
        : t.approveOutside("");
    print(label, [visibleText(path)], c.magenta);
  }
  if (repeated !== "") print(t.approveRepeated(""), [repeated], c.magenta);
  if (hidden > 0) say(t.approveHidden(hidden), c.magenta);
  // The label above it and the question below it want a row each.
  if (size !== undefined && out.length > size.rows - 2) say(t.approveLong(out.length), "");
  // Whatever colour the stream left behind does not reach the call.
  out[0] = `${c.reset}${out[0]}`;
  return out;
}
