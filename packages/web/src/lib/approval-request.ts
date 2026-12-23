/**
 * What a waiting tool call will do, in the parts its approval card draws: core reads the call the
 * way its tools do and makes every character of it visible (`readToolRequest`, `visibleLines`);
 * this gives the parts their words.
 *
 * Every argument is there and whole. A command, and any text of several lines or a long one,
 * stands in a box of its own; the rest beside its name.
 */
import {
  hiddenCount,
  readToolRequest,
  visibleLines,
  visibleText,
} from "@prismshadow/penguin-core/interfaces";
import type { OutsidePath, VisibleLine } from "@prismshadow/penguin-core/interfaces";
import { S } from "./strings";

/** From here on a text of one line gets a box: beside its name it would wrap over several rows. */
const LONG_TEXT = 80;

/**
 * How many rows a box shows before it scrolls: a command, or a box that stands alone, has the room;
 * several share it, so that a card as a rule shows its start and its buttons at once.
 */
const ROWS = { alone: 16, shared: 8 };

/** The model's own words get a box from here on, some three rows of the card. */
const LONG_SAID = { lines: 3, characters: 240 };

/** The arguments that hold what a file has or gets: long by nature, and read by their start. */
const FILE_CONTENT: Readonly<Record<string, readonly string[]>> = {
  edit_file: ["old_string", "new_string"],
  write_file: ["content"],
};

/** One argument of the call, whole. */
export interface RequestPart {
  /** The argument's own name. */
  label: string;
  lines: readonly VisibleLine[];
  /** Drawn in a box under its name (a command, a text of several lines), not beside it. */
  boxed: boolean;
  /** The rows of that box. */
  rows: number;
  /** The command the call runs: it leads, and needs no name over it. */
  command: boolean;
  /** A command or a path: laid out left to right, character by character. */
  code: boolean;
  /** A file's content: its start and how much follows are enough to decide by. */
  sample: boolean;
}

/** The parts of an approval card that show the call itself. */
export interface ShownRequest {
  /** Every argument of the call, what matters most first. */
  parts: RequestPart[];
  /** What the model says about the call: its word, not what runs. */
  said: readonly VisibleLine[] | null;
  /** Whether that is long, and stands in a box. */
  saidBoxed: boolean;
  /** The places its paths lead to outside the Session's workspace; `moved`: only since it was allowed. */
  outside: { path: string; moved: boolean }[];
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
  const parts: RequestPart[] =
    request.raw !== null
      ? [
          {
            label: S.chat.approvalRaw,
            lines: visibleLines(request.raw),
            boxed: true,
            rows: ROWS.alone,
            command: false,
            code: false,
            sample: false,
          },
        ]
      : request.fields.map(({ name, kind, value }): RequestPart => {
          const lines = visibleLines(value);
          return {
            label: visibleText(name),
            lines,
            boxed:
              value !== "" &&
              (kind === "command" ||
                lines.length > 1 ||
                (kind !== "path" && value.length > LONG_TEXT)),
            rows: ROWS.alone,
            command: kind === "command",
            code: kind === "command" || kind === "path",
            sample: FILE_CONTENT[tool]?.includes(name) === true,
          };
        });
  if (parts.filter((part) => part.boxed).length > 1) {
    for (const part of parts) if (!part.command) part.rows = ROWS.shared;
  }
  const said = request.said?.trim() ? visibleLines(request.said.trim()) : null;
  let hidden = said === null ? 0 : hiddenCount(said);
  for (const { name } of request.fields) hidden += hiddenCount(visibleLines(name));
  for (const part of parts) hidden += hiddenCount(part.lines);
  return {
    parts,
    said,
    saidBoxed:
      said !== null &&
      (said.length > LONG_SAID.lines || request.said!.length > LONG_SAID.characters),
    outside: outside.map(({ path, moved }) => ({ path: visibleText(path), moved: moved === true })),
    repeated: request.repeated.map(visibleText).join(", "),
    hidden,
  };
}
