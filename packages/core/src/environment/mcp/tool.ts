/** One tool of an MCP server as Environment runs it, and the names and permissions tools go by. */
import type { Tool } from "@modelcontextprotocol/client";
import { partialToolCallOutput } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import type { ToolPermission } from "../../interfaces/index.js";
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "../tools/types.js";
import type { ResolvedMCPServer } from "./config.js";
import { renderCallToolResult } from "./result.js";
import type { McpServerClient } from "./server.js";

/** Prefix marking a tool as MCP-provided; the full form is `mcp__<server>__<tool>`. */
export const MCP_TOOL_PREFIX = "mcp__";

/** Builds the LLM-visible name of an MCP tool. */
export function mcpToolName(serverName: string, toolName: string): string {
  return `${MCP_TOOL_PREFIX}${serverName}__${toolName}`;
}

/**
 * What LLM APIs accept as a tool name (the strictest common contract: `[a-zA-Z0-9_-]`,
 * ≤128 chars). MCP itself does not restrict tool names — `slack.postMessage`-style names
 * exist in the wild — and ONE unusable name in the schema list would 400 every request of
 * the Session, so tools that don't fit are skipped with a warning (never block, matching
 * the module's warn-and-skip stance).
 */
const LLM_TOOL_NAME_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

/**
 * The permission of a tool: the entry's own wins over the annotation for every tool of the
 * server; without one, `readOnlyHint` is an untrusted hint and only an explicit true relaxes
 * to "r".
 */
export function mcpToolPermission(
  server: Pick<ResolvedMCPServer, "permission">,
  tool: Tool,
): ToolPermission {
  return server.permission ?? (tool.annotations?.readOnlyHint === true ? "r" : "rw");
}

/**
 * The tools of a server that join the model's tool list under a name of their own, in the
 * server's order. Those that cannot — a name no LLM accepts, a name listed twice — are left
 * out with a warning.
 */
export function directTools(
  server: McpServerClient,
  warn: (message: string) => void,
): BuiltinTool[] {
  const out = new Map<string, BuiltinTool>();
  const { timeoutMs, maxOutputLength } = server.settings;
  for (const tool of server.tools) {
    const name = mcpToolName(server.name, tool.name);
    if (!LLM_TOOL_NAME_PATTERN.test(name)) {
      warn(
        `MCP server "${server.name}" tool "${tool.name}" skipped: the prefixed name ` +
          `is not usable as an LLM tool name (allowed: letters, digits, _ and -, ≤128 chars total).`,
      );
      continue;
    }
    if (out.has(name)) {
      warn(`MCP server "${server.name}" listed tool "${tool.name}" twice; keeping the first.`);
      continue;
    }
    out.set(name, {
      name,
      definition: {
        name,
        description: server.withoutTokens(
          tool.description ?? tool.title ?? `MCP tool "${tool.name}" on server "${server.name}".`,
        ),
        parameters: JSON.parse(server.withoutTokens(JSON.stringify(tool.inputSchema))) as Record<
          string,
          unknown
        >,
        permission: mcpToolPermission(server.settings, tool),
        ...(timeoutMs !== undefined ? { timeoutMs } : {}),
        ...(maxOutputLength !== undefined ? { maxOutputLength } : {}),
      },
      execute: (args, ctx) => runMcpTool(server, tool.name, args, ctx),
    });
  }
  return [...out.values()];
}

/** Runs one call and streams its result the way Environment expects a tool to. */
export async function* runMcpTool(
  server: McpServerClient,
  toolName: string,
  args: Record<string, unknown>,
  ctx: Pick<ToolExecutionContext, "toolCallId" | "signal">,
): AsyncGenerator<AmspRecord, ToolResult> {
  const result = await server.call(toolName, args, ctx.signal);
  const { text: answered, images } = renderCallToolResult(result);
  const rendered = server.withoutTokens(answered);
  const failed = result.isError === true;
  const text =
    rendered === "" && failed && images.length === 0
      ? "[tool reported an error with no message]"
      : rendered;
  if (text !== "") {
    yield partialToolCallOutput({
      eventType: "delta",
      output: text,
      toolCallId: ctx.toolCallId,
    });
  }
  return {
    status: failed ? "fatal" : "completed",
    ...(images.length > 0 ? { images } : {}),
  };
}
