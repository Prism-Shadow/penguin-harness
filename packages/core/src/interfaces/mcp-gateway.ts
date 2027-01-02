/**
 * The names of the two tools that reach on-demand MCP servers, and the one reading of an
 * `mcp_call`: what a person sees, and approves, is what runs.
 */

export const MCP_SEARCH_NAME = "mcp_search";
export const MCP_CALL_NAME = "mcp_call";

/** An `mcp_call` taken apart. */
export interface McpCall {
  server: string;
  tool: string;
  args: Record<string, unknown>;
}

/** Reads the parsed arguments of an `mcp_call`; throws in words for the model when they can't be a call. */
export function parseMcpCall(input: unknown): McpCall {
  const fields = (input ?? {}) as Record<string, unknown>;
  const name = (key: string): string => {
    const value = fields[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
    throw new Error(`"${key}" is missing: name one from a ${MCP_SEARCH_NAME} result.`);
  };
  const tool = name("tool");
  const server = name("server");
  let args = fields["arguments"] ?? {};
  // Models that are not good at nesting write the arguments as JSON text: it is read, not refused.
  if (typeof args === "string") {
    try {
      args = args.trim() === "" ? {} : JSON.parse(args);
    } catch {
      throw new Error(`"arguments" must be a JSON object, not text.`);
    }
  }
  if (args === null || typeof args !== "object" || Array.isArray(args)) {
    throw new Error(`"arguments" must be a JSON object.`);
  }
  const prefix = `mcp__${server}__`;
  return {
    server,
    tool: tool.startsWith(prefix) ? tool.slice(prefix.length) : tool,
    args: args as Record<string, unknown>,
  };
}

/** An `mcp_call` for a reader. */
export interface McpCallText {
  /** `server / tool`. */
  target: string;
  /** The tool's own arguments as JSON text. */
  argumentsText: string;
}

/** The text of an `mcp_call`; null until its arguments are complete, and for a call that can't run. */
export function readMcpCall(argumentsJson: string): McpCallText | null {
  try {
    const { server, tool, args } = parseMcpCall(JSON.parse(argumentsJson));
    return {
      target: `${server} / ${tool}`,
      argumentsText: JSON.stringify(args),
    };
  } catch {
    return null;
  }
}
