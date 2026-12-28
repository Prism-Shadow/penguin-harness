/**
 * The names of the two tools that reach on-demand MCP servers, and how an `mcp_call` reads on
 * screen: what a person sees, and approves, is the server and tool it names, not the tool that
 * carries it. The CLI and the Web App both read a call here, also while its arguments stream.
 */

export const MCP_SEARCH_NAME = "mcp_search";
export const MCP_CALL_NAME = "mcp_call";

/** An `mcp_call` for a reader. */
export interface McpCallText {
  /** `server / tool`. */
  target: string;
  /** The tool's own arguments as JSON text, as far as they arrived. */
  argumentsText: string;
}

/**
 * Reads the arguments of an `mcp_call`, cut off anywhere; null until the names are complete.
 *
 * Only the fields of the outer object count: a tool may well have an argument called `server`,
 * and taking that for the target would show a person another call than the one they approve.
 */
export function readMcpCall(argumentsJson: string): McpCallText | null {
  const fields = outerFields(argumentsJson);
  const tool = stringValue(fields.get("tool"));
  if (!tool) return null;
  const server = stringValue(fields.get("server"));
  // Without a server the tool may be a full name; while more is to come, its server may be too.
  if (!server && !tool.startsWith("mcp__")) return null;
  const prefix = `mcp__${server}__`;
  const args = fields.get("arguments");
  return {
    target: !server
      ? tool
      : `${server} / ${tool.startsWith(prefix) ? tool.slice(prefix.length) : tool}`,
    // Some models write the arguments as text that holds JSON.
    argumentsText: stringValue(args) ?? args?.text ?? "",
  };
}

interface Field {
  /** The value's JSON text. */
  text: string;
  complete: boolean;
}

function stringValue(field: Field | undefined): string | undefined {
  if (field === undefined || !field.complete || !field.text.startsWith('"')) return undefined;
  try {
    return (JSON.parse(field.text) as string).trim();
  } catch {
    return undefined;
  }
}

/** The fields of a JSON object that may be cut off; of two with the same name the last, as JSON.parse has it. */
function outerFields(json: string): Map<string, Field> {
  const fields = new Map<string, Field>();
  let at = json.indexOf("{") + 1;
  while (at > 0 && at < json.length) {
    at = skip(json, at, /[\s,]/);
    const keyEnd = endOfValue(json, at);
    const key = stringValue({ text: json.slice(at, keyEnd), complete: keyEnd < json.length });
    const start = skip(json, skip(json, keyEnd, /\s/) + 1, /\s/);
    if (key === undefined || start >= json.length) break;
    const end = endOfValue(json, start);
    fields.set(key, { text: json.slice(start, end).trimEnd(), complete: end < json.length });
    at = end;
  }
  return fields;
}

function skip(json: string, from: number, over: RegExp): number {
  let at = from;
  while (at < json.length && over.test(json[at]!)) at += 1;
  return at;
}

/** Where the value that starts at `from` ends: before the comma, colon or bracket that follows it. */
function endOfValue(json: string, from: number): number {
  let depth = 0;
  let quoted = false;
  for (let at = from; at < json.length; at += 1) {
    const char = json[at]!;
    if (quoted) {
      if (char === "\\") at += 1;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === "{" || char === "[") depth += 1;
    else if (depth === 0 && /[,:}\]]/.test(char)) return at;
    else if (char === "}" || char === "]") depth -= 1;
  }
  return json.length;
}
