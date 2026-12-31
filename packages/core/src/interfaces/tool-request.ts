/**
 * A tool call as a person reads it before allowing it: every argument, whole and in the order it
 * was sent, whichever tool it is for. The arguments are parsed as the environment parses them, so
 * what is shown is what runs.
 */
import { visibleLines, visibleText } from "./visible-text.js";
import type { VisibleLine } from "./visible-text.js";

export interface RequestField {
  /** The argument's name; null for arguments that are no JSON object, shown as they were sent. */
  name: string | null;
  lines: VisibleLine[];
  /** A command or a path, whose characters keep their order from left to right in any script. */
  code: boolean;
}

export interface ToolRequest {
  fields: RequestField[];
  /** The model's own account of the call: its word, not what runs. */
  said: VisibleLine[] | null;
  /** The names the call gives more than once in one object: only the last value counts, and is shown. */
  repeated: string[];
  /** How many characters are shown as marks because nobody would have seen them. */
  hidden: number;
}

/** Where the path of a call leads, when that is outside the Session's workspace or not known. */
export interface OutsidePath {
  /** The absolute path, links followed. */
  path: string;
  /** The person allowed the call before the path led here, so it is asked again. */
  moved?: true;
  /** The disk did not answer in time: `path` is the place as named, and may lead anywhere. */
  unchecked?: true;
}

/** The built-in tools with a `description` argument; anywhere else that name is an ordinary argument. */
const DESCRIBED_TOOLS =
  /^(read_file|edit_file|write_file|exec_command|input_command|run_subagent|input_subagent)$/;
const CODE_ARGUMENTS = /^(cmd|command|workdir|file_path)$/;

/** The names an object of `json`, which parses, gives more than once, at any depth. */
function repeatedNames(json: string): string[] {
  const repeated = new Set<string>();
  /** The names seen in each open object or array, the innermost last. */
  const open: Set<string>[] = [];
  for (const [token, colon] of json.matchAll(/"[^"\\]*(?:\\.[^"\\]*)*"(\s*:)?|[{}[\]]/g)) {
    if (token === "{" || token === "[") open.push(new Set());
    else if (token === "}" || token === "]") open.pop();
    else if (colon !== undefined) {
      // Parsed, for one name can be written in two ways ("a", "\u0061").
      const name = JSON.parse(token.slice(0, -colon.length)) as string;
      const names = open.at(-1)!;
      if (names.has(name)) repeated.add(name);
      names.add(name);
    }
  }
  return [...repeated];
}

/** The arguments as an object, or null when they are none. */
export function parseToolArguments(argsJson: string): Record<string, unknown> | null {
  try {
    const args: unknown = JSON.parse(argsJson.trim() || "{}");
    return args !== null && typeof args === "object" && !Array.isArray(args)
      ? (args as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Reads the call of `tool` with the arguments it was sent. */
export function readToolRequest(tool: string, argsJson: string): ToolRequest {
  const args = parseToolArguments(argsJson);
  const { description } = args ?? {};
  const described = DESCRIBED_TOOLS.test(tool) && typeof description === "string";
  const said = described && description.trim() !== "" ? visibleLines(description.trim()) : null;
  const fields = Object.entries(args ?? { "": argsJson })
    .filter(([name]) => !(described && name === "description"))
    .map(([name, value]) => ({
      name: args === null ? null : visibleText(name),
      lines: visibleLines(typeof value === "string" ? value : JSON.stringify(value, null, 2)),
      code: CODE_ARGUMENTS.test(name),
    }));
  const names = visibleLines(Object.keys(args ?? {}).join(" "));
  const shown = [names, said ?? [], ...fields.map((field) => field.lines)].flat(2);
  return {
    fields,
    said,
    repeated: args === null ? [] : repeatedNames(argsJson).map(visibleText),
    hidden: shown.filter((piece) => typeof piece !== "string" && piece.hidden).length,
  };
}
