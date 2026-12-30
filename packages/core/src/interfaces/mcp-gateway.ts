/**
 * The names of the two tools that reach on-demand MCP servers, and how an `mcp_call` reads on
 * screen: what a person sees, and approves, is the server and tool it names, not the tool that
 * carries it. The CLI and the Web App both read a call here.
 */

export const MCP_SEARCH_NAME = "mcp_search";
export const MCP_CALL_NAME = "mcp_call";

/** An `mcp_call` for a reader. */
export interface McpCallText {
  /** `server / tool`. */
  target: string;
  /** The tool's own arguments as JSON text. */
  argumentsText: string;
}

/**
 * Reads the arguments of an `mcp_call` as the call itself does; null until they are complete, and
 * for a call that names no tool.
 */
export function readMcpCall(argumentsJson: string): McpCallText | null {
  let call: Record<string, unknown> | null;
  try {
    call = JSON.parse(argumentsJson) as Record<string, unknown> | null;
  } catch {
    return null;
  }
  const { server: serverField, tool: toolField, arguments: args = {} } = call ?? {};
  const server = typeof serverField === "string" ? serverField.trim() : "";
  const tool = typeof toolField === "string" ? toolField.trim() : "";
  // Without a server the tool may be a full name.
  if (tool === "" || (server === "" && !tool.startsWith("mcp__"))) return null;
  const prefix = `mcp__${server}__`;
  const name = tool.startsWith(prefix) ? tool.slice(prefix.length) : tool;
  return {
    target: server === "" ? tool : `${server} / ${name}`,
    // Some models write the arguments as text that holds JSON.
    argumentsText: typeof args === "string" ? args : JSON.stringify(args),
  };
}
