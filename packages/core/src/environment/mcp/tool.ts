/** One tool of an MCP server as Environment runs it, and the names and permissions tools go by. */
import type { Tool } from "@modelcontextprotocol/client";
import { partialToolCallOutput } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import type { ToolPermission } from "../../interfaces/index.js";
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "../tools/types.js";
import { toolEnabled, type ResolvedMCPServer } from "./config.js";
import { projectToolResult } from "./result.js";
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
 * server's order, without those its entry turns off. Those that cannot — a name no LLM accepts,
 * a name listed twice — are left out with a warning.
 */
export function directTools(
  server: McpServerClient,
  warn: (message: string) => void,
): { listed: Tool; tool: BuiltinTool }[] {
  const out: { listed: Tool; tool: BuiltinTool }[] = [];
  const seen = new Set<string>();
  for (const tool of server.tools) {
    if (!toolEnabled(server.settings, tool.name)) continue;
    const name = mcpToolName(server.name, tool.name);
    if (!LLM_TOOL_NAME_PATTERN.test(name)) {
      warn(
        `MCP server "${server.name}" tool "${tool.name}" skipped: the prefixed name ` +
          `is not usable as an LLM tool name (allowed: letters, digits, _ and -, ≤128 chars total).`,
      );
      continue;
    }
    if (seen.has(name)) {
      warn(`MCP server "${server.name}" listed tool "${tool.name}" twice; keeping the first.`);
      continue;
    }
    seen.add(name);
    const { timeoutMs, maxOutputLength } = server.settings;
    const told = tool.description ?? tool.title;
    out.push({
      listed: tool,
      tool: {
        name,
        definition: {
          name,
          description:
            told !== undefined
              ? server.withoutGiven(told)
              : `MCP tool "${tool.name}" on server "${server.name}".`,
          parameters: server.schemaWithoutGiven(tool.inputSchema) as Record<string, unknown>,
          permission: mcpToolPermission(server.settings, tool),
          ...(timeoutMs !== undefined ? { timeoutMs } : {}),
          ...(maxOutputLength !== undefined ? { maxOutputLength } : {}),
        },
        execute: (args, ctx) => runMcpTool(server, tool.name, args, ctx),
      },
    });
  }
  return out;
}

/** Runs one call and streams its result the way Environment expects a tool to; `accept` as in {@link McpServerClient.call}. */
export async function* runMcpTool(
  server: McpServerClient,
  toolName: string,
  args: Record<string, unknown>,
  ctx: Pick<ToolExecutionContext, "toolCallId" | "signal">,
  accept?: (tool: Tool | undefined) => void,
): AsyncGenerator<AmspRecord, ToolResult> {
  // Asked again here: this is the one way to the server, whatever list the call was made from.
  if (!toolEnabled(server.settings, toolName)) {
    throw new Error(
      `Tool "${toolName}" of MCP server "${server.name}" is turned off for this Agent.`,
    );
  }
  const { result, tool, given } = await server.call(toolName, args, ctx.signal, accept);
  const { text, images, failed, note } = projectToolResult(result, tool, given);
  // The note is part of the output, and so of its length limit, whose cut keeps the end.
  const output = [text, note].filter((part) => part !== undefined && part !== "").join("\n");
  if (output !== "") {
    yield partialToolCallOutput({ eventType: "delta", output, toolCallId: ctx.toolCallId });
  }
  return {
    status: failed ? "fatal" : "completed",
    ...(images.length > 0 ? { images } : {}),
  };
}
