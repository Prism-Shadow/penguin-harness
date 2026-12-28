/**
 * What a tool call will do, read the way the tools read it, for a person who has to say yes or no.
 *
 * Every argument the call carries is here, whole and in the order it was sent, whichever tool it
 * names: a plugin's or an MCP server's tool is unknown to this module and loses nothing. For the
 * built-in tools it knows what matters first (the command, the path) and which argument is only
 * the model's own account of the call. The arguments are parsed as the environment parses them, so
 * what is shown is what runs. A name the call gives twice is told as well: parsing keeps its last
 * value, and no honest call needs two.
 */

/** How an argument reads: a command and a path are exact to the character, text is prose or code. */
export type RequestFieldKind = "command" | "path" | "text" | "value";

/** One argument of a call. */
export interface RequestField {
  /** The argument's own name, as sent. */
  name: string;
  kind: RequestFieldKind;
  /** A string as it is; anything else as JSON. */
  value: string;
}

/** A call as a person reads it before deciding. */
export interface ToolRequest {
  /** The arguments, what matters most first. Empty when the call has none. */
  fields: RequestField[];
  /** What the model says the call is for, when the tool has such an argument: its word, not what runs. */
  said: string | null;
  /** The arguments as sent, when they are no JSON object and so cannot be told apart; else null. */
  raw: string | null;
  /** The names the call gives more than once in one object: only the last value counts, and is shown. */
  repeated: string[];
}

const FILE_TOOLS = new Set(["read_file", "edit_file", "write_file"]);

/** The built-in tools with a `description` argument; anywhere else that name is an ordinary argument. */
const DESCRIBED_TOOLS = new Set([
  ...FILE_TOOLS,
  "exec_command",
  "input_command",
  "run_subagent",
  "input_subagent",
]);

/** The argument each built-in tool acts on, and those it needs to be understood, in reading order. */
const FIRST: Readonly<Record<string, readonly string[]>> = {
  read_file: ["file_path"],
  edit_file: ["file_path", "old_string", "new_string"],
  write_file: ["file_path", "content"],
  input_command: ["process_id", "chars"],
  run_subagent: ["prompt"],
  input_subagent: ["subagent_id", "prompt"],
};

/**
 * The argument names that carry the shell text, in the order the tool reads them: `cmd`, the
 * schema's name, then `command`, accepted as an alias. Models trained on harnesses whose
 * shell tool takes `command` emit that name even while reading a schema that says `cmd`, and
 * a call rejected for it tends to be re-issued unchanged — the model believes it followed
 * the schema — so one session can spend most of its calls on the same mistake. The schema
 * itself keeps naming `cmd` alone. Every reader of the shell text goes through this list:
 * the command policy screens exactly the text the tool runs (internal/command-policy.ts),
 * and the request a person approves (below) reads the same one.
 */
export const EXEC_COMMAND_TEXT_ARGUMENTS: readonly string[] = ["cmd", "command"];

/** The arguments of the built-in tools that name a place on disk. */
export function pathArguments(tool: string): readonly string[] {
  if (tool === "exec_command") return ["workdir"];
  return FILE_TOOLS.has(tool) ? ["file_path"] : [];
}

/**
 * Whether `value` is an http(s) address to `tool`: only read_file fetches one. Every other tool
 * reads the same text as a name on disk, where `https://../x` leads one folder up.
 */
export function isFetchedUrl(tool: string, value: string): boolean {
  return tool === "read_file" && isHttpUrl(value);
}

/** Whether a source is an http(s) URL: the only kind of source that is never a local path. */
export function isHttpUrl(source: string): boolean {
  return /^https?:\/\//i.test(source);
}

/** The arguments as an object, or null when they are none (the call then fails or runs without). */
function parseArguments(argsJson: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(argsJson);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** The names an object of `json`, which parses, gives more than once, at any depth. */
function repeatedNames(json: string): string[] {
  const repeated = new Set<string>();
  /** The names seen in each open object; an open array has none. */
  const open: (Set<string> | null)[] = [];
  for (let at = 0; at < json.length; at++) {
    const char = json[at];
    if (char === "{") open.push(new Set());
    else if (char === "[") open.push(null);
    else if (char === "}" || char === "]") open.pop();
    if (char !== '"') continue;
    const start = at;
    for (at++; json[at] !== '"'; at++) if (json[at] === "\\") at++;
    let next = at + 1;
    while (/\s/.test(json[next] ?? "")) next++;
    // A string with a colon after it is a name; the same one can be written in two ways ("a", "\u0061").
    if (json[next] !== ":") continue;
    const name = JSON.parse(json.slice(start, at + 1)) as string;
    const names = open.at(-1)!;
    if (names.has(name)) repeated.add(name);
    names.add(name);
  }
  return [...repeated];
}

/** Reads the call of `tool` with the arguments it was sent. */
export function readToolRequest(tool: string, argsJson: string): ToolRequest {
  if (argsJson.trim() === "") return { fields: [], said: null, raw: null, repeated: [] };
  const args = parseArguments(argsJson);
  if (args === null) return { fields: [], said: null, raw: argsJson, repeated: [] };
  const paths = pathArguments(tool);
  const command =
    tool === "exec_command"
      ? EXEC_COMMAND_TEXT_ARGUMENTS.find((name) => typeof args[name] === "string")
      : undefined;
  const said =
    DESCRIBED_TOOLS.has(tool) && typeof args["description"] === "string"
      ? args["description"]
      : null;
  const first = command !== undefined ? [command] : (FIRST[tool] ?? []);
  const rank = (name: string): number => {
    const at = first.indexOf(name);
    return at === -1 ? first.length : at;
  };
  const fields = Object.entries(args)
    .filter(([name]) => said === null || name !== "description")
    .map(([name, value]): RequestField => {
      if (typeof value !== "string") {
        return { name, kind: "value", value: JSON.stringify(value, null, 2) };
      }
      if (name === command) return { name, kind: "command", value };
      return { name, kind: paths.includes(name) ? "path" : "text", value };
    })
    .sort((a, b) => rank(a.name) - rank(b.name));
  return { fields, said, raw: null, repeated: repeatedNames(argsJson) };
}

/** Where a path argument really leads, when that is outside the Session's workspace or could not be checked. */
export interface OutsidePath {
  /** The argument that names it. */
  argument: string;
  /** The absolute path it leads to, links followed. */
  path: string;
  /** The person allowed the call before the path led here, so it is asked again. */
  moved?: true;
  /** The disk did not answer in time: `path` is the place as named, and may lead anywhere. */
  unchecked?: true;
}
