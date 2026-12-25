/**
 * What a waiting tool call will do, in the parts its approval card draws: core reads the call the
 * way its tools do and makes every character of it visible (`readToolRequest`, `visibleLines`);
 * this gives the parts their words: the question over the card, and a built-in tool's arguments
 * under names a person reads. A tool the app does not know keeps its arguments' own names.
 *
 * An edit is one change, not two texts. It stays two where the change would not say it all: nothing
 * differs between them, or one of them is given twice.
 *
 * Every argument is there and whole. A command, and any text of several lines or a long one,
 * stands in a box of its own; the rest beside its name.
 */
import {
  hiddenCount,
  isFetchedUrl,
  readToolRequest,
  visibleLines,
  visibleText,
} from "@prismshadow/penguin-core/interfaces";
import type { OutsidePath, ToolRequest, VisibleLine } from "@prismshadow/penguin-core/interfaces";
import { S } from "./strings";
import { toolDisplayName } from "./tool-alias";

/** From here on a text of one line gets a box: beside its name it would wrap over several rows. */
const LONG_TEXT = 80;

/**
 * How many rows a box shows before it scrolls: a command, or a box that stands alone, has the room;
 * several share it, so that a card as a rule shows its start and its buttons at once.
 */
const ROWS = { alone: 16, shared: 8 };

/** The tools whose call is about one file. */
const FILE_TOOLS = new Set(["read_file", "edit_file", "write_file"]);

/** The model's own words get a box from here on, some three rows of the card. */
const LONG_SAID = { lines: 3, characters: 240 };

/** A change of more lines than this is shown as its two texts, each drawn as far as it is read. */
const LONG_EDIT = 1000;

/** The arguments that hold what a file has or gets: long by nature, and read by their start. */
const FILE_CONTENT: Readonly<Record<string, readonly string[]>> = {
  edit_file: ["old_string", "new_string"],
  write_file: ["content"],
};

/** One argument of the call, whole. */
export interface RequestPart {
  /** The argument's name: in words for a built-in tool's, else its own. */
  label: string;
  lines: readonly VisibleLine[];
  /** Drawn in a box under its name (a command, a text of several lines), not beside it. */
  boxed: boolean;
  /** The rows of that box. */
  rows: number;
  /** The command the call runs, or the file it is about: it leads, and the question names it. */
  lead: boolean;
  /** The command the call runs. */
  command: boolean;
  /** A command or a path: laid out left to right, character by character. */
  code: boolean;
  /** A file's content: its start and how much follows are enough to decide by. */
  sample: boolean;
}

/** The parts of an approval card that show the call itself. */
export interface ShownRequest {
  /** The question over the card, and in it the name of the file the call is about. */
  question: { before: string; name: VisibleLine | null; after: string };
  /** What an edit takes out and puts in. */
  edit: { before: string; after: string } | null;
  /** Every argument of the call, what matters most first. */
  parts: RequestPart[];
  /** What the model says about the call: its word, not what runs. */
  said: readonly VisibleLine[] | null;
  /** Whether that is long, and stands in a box. */
  saidBoxed: boolean;
  /** The places its paths lead to outside the Session's workspace; `moved`: only since it was
   * allowed; `named`: the very path the card shows already. */
  outside: { path: string; moved: boolean; named: boolean }[];
  /** The names it gives more than once, separated by commas; empty for none. */
  repeated: string;
  /** How many characters are drawn as marks because nobody would have seen them. */
  hidden: number;
}

/** The call of `tool` as sent, with the paths the server says lead outside the workspace. */
export function shownRequest(
  tool: string,
  argsJson: string,
  outside: readonly OutsidePath[] = [],
): ShownRequest {
  const request = readToolRequest(tool, argsJson);
  const value = (name: string) => request.fields.find((field) => field.name === name)?.value;
  const known = Object.hasOwn(S.chat.toolAliases, tool);
  const words = known ? S.chat.approvalArguments : {};
  const file = FILE_TOOLS.has(tool) ? value("file_path") : undefined;
  let parts: RequestPart[] =
    request.raw !== null
      ? [
          {
            label: S.chat.approvalRaw,
            lines: visibleLines(request.raw),
            boxed: true,
            rows: ROWS.alone,
            lead: false,
            command: false,
            code: false,
            sample: false,
          },
        ]
      : request.fields.map(({ name, kind, value }): RequestPart => {
          const lines = visibleLines(
            known && kind === "value" && Object.hasOwn(S.chat.approvalAnswers, value)
              ? S.chat.approvalAnswers[value]!
              : value,
          );
          return {
            label: Object.hasOwn(words, name) ? words[name]! : visibleText(name),
            lines,
            boxed:
              value !== "" &&
              (kind === "command" ||
                lines.length > 1 ||
                (kind !== "path" && value.length > LONG_TEXT)),
            rows: ROWS.alone,
            lead: kind === "command" || (file !== undefined && name === "file_path"),
            command: kind === "command",
            code: kind === "command" || kind === "path",
            sample: FILE_CONTENT[tool]?.includes(name) === true,
          };
        });
  const said = request.said?.trim() ? visibleLines(request.said.trim()) : null;
  let hidden = said === null ? 0 : hiddenCount(said);
  for (const { name } of request.fields) hidden += hiddenCount(visibleLines(name));
  for (const part of parts) hidden += hiddenCount(part.lines);
  const edit = tool === "edit_file" ? editOf(request) : null;
  if (edit !== null) {
    const { fields } = request;
    parts = parts.filter((_, i) => !["old_string", "new_string"].includes(fields[i]!.name));
  }
  if (parts.filter((part) => part.boxed).length > 1) {
    for (const part of parts) if (!part.command) part.rows = ROWS.shared;
  }
  return {
    question: questionOf(tool, file, value("kill") === "true" || value("abort") === "true"),
    edit,
    parts,
    said,
    saidBoxed:
      said !== null &&
      (said.length > LONG_SAID.lines || request.said!.length > LONG_SAID.characters),
    outside: outside.map(({ argument, path, moved }) => ({
      path: visibleText(path),
      moved: moved === true,
      named: value(argument) === path,
    })),
    repeated: request.repeated.map(visibleText).join(", "),
    hidden,
  };
}

/** The question over the card: what the call would do, in the person's terms. */
function questionOf(
  tool: string,
  file: string | undefined,
  ends: boolean,
): ShownRequest["question"] {
  const ask = S.chat.approvalAsk;
  const plain = (text: string) => ({ before: text, name: null, after: "" });
  if (file !== undefined && file.trim() !== "" && !file.includes("\n")) {
    const [before, after] = ask.file[tool]!;
    // An address is asked about whole, a path by its last name: the card shows both in full under it.
    const name = isFetchedUrl(tool, file)
      ? file
      : (file.split(/[\\/]/).findLast((at) => at !== "") ?? file);
    return { before, name: visibleLines(name)[0]!, after };
  }
  if (ends && Object.hasOwn(ask.ends, tool)) return plain(ask.ends[tool]!);
  if (Object.hasOwn(ask.tool, tool)) return plain(ask.tool[tool]!);
  return plain(ask.other(visibleText(toolDisplayName(tool, true) || S.chat.unknownTool)));
}

/** The change an edit makes, where a change says all of it. */
function editOf({ fields, repeated }: ToolRequest): ShownRequest["edit"] {
  const text = (name: string) =>
    fields.find((field) => field.name === name && field.kind === "text");
  const before = text("old_string")?.value;
  const after = text("new_string")?.value;
  if (before === undefined || after === undefined || before === after) return null;
  if (repeated.includes("old_string") || repeated.includes("new_string")) return null;
  if (before.split("\n").length + after.split("\n").length > LONG_EDIT) return null;
  return { before, after };
}
