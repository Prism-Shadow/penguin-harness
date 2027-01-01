/**
 * The two tools through which the model reaches on-demand servers: `mcp_search` finds tools and
 * returns the schemas of their arguments, `mcp_call` runs one.
 *
 * Their definitions are made from the configuration alone and hold for one model context, so no
 * server that connects, goes away or changes its tools alters the model's tool list: the provider
 * keeps its cache of the conversation. The model learns what a server offers from the answer of a
 * search instead.
 *
 * A call is judged by the server and tool it names, never as `mcp_call`: {@link McpGateway.call}
 * reads the arguments the one way that hooks, the approval and the execution all go by.
 */
import type { AmspRecord } from "@prismshadow/amsp/records";
import { partialToolCallOutput } from "@prismshadow/amsp/records";
import type { Tool } from "@modelcontextprotocol/client";
import type { McpCall, ToolDefinition, ToolPermission } from "../../interfaces/index.js";
import { MCP_CALL_NAME, MCP_SEARCH_NAME, parseMcpCall } from "../../interfaces/index.js";
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "../tools/types.js";
import { mcpSkipMessage, oneLine, type SkippedMCPServer } from "./config.js";
import { describeError } from "./redaction.js";
import { rankTools, type SearchableTool } from "./search.js";
import { McpServerClient } from "./server.js";
import { MCP_TOOL_PREFIX, mcpToolName, mcpToolPermission, runMcpTool } from "./tool.js";

const DEFAULT_HITS = 8;
const MAX_HITS = 50;
const DESCRIPTION_LIMIT = 1200;
/** The room of a search's answer: under the default output limit, which would cut it in the middle of a schema. */
const ANSWER_LIMIT = 15_000;
/** A server whose tools fit this is listed with all their schemas. */
const WHOLE_SERVER_LIMIT = 6000;
/** The longest line of a server in the description of `mcp_search`, and of all of them together. */
const SERVER_LINE_LIMIT = 250;
const SERVER_LIST_LIMIT = 4096;
/**
 * How long a search of all servers waits for one that doesn't connect. The attempt goes on within
 * the server's own limit, and serves a later search.
 */
const SEARCH_WAIT_MS = 10_000;

type OnDemandServer = McpServerClient | SkippedMCPServer;

export class McpGateway {
  /** What the model is told, fixed when the servers are configured. */
  readonly definitions: readonly ToolDefinition[];
  private readonly servers: ReadonlyMap<string, OnDemandServer>;

  /**
   * `servers` are the on-demand ones in config order, those that cannot connect yet included;
   * `direct` are the names of the others, for telling the model where a tool really is.
   */
  constructor(
    servers: readonly OnDemandServer[],
    private readonly direct: readonly string[],
  ) {
    this.servers = new Map(servers.map((server) => [server.name, server]));
    this.definitions = definitionsFor(servers);
  }

  /**
   * The permission of a call; `"rw"` for one that names no tool there is. Connects the server:
   * only its live list says what a tool is.
   */
  async permissionOf(argumentsJson: string): Promise<ToolPermission> {
    try {
      const { server, tool } = await this.resolve(this.call(JSON.parse(argumentsJson)));
      return mcpToolPermission(server.settings, tool);
    } catch {
      return "rw";
    }
  }

  /** The call as it would have been made directly, for whoever judges tools by their names. */
  asDirectCall(argumentsJson: string): { name: string; arguments: string } | undefined {
    const call = this.tryCall(argumentsJson);
    if (call === undefined) return undefined;
    return { name: mcpToolName(call.server, call.tool), arguments: JSON.stringify(call.args) };
  }

  /** One of the two tools as Environment runs it, a call under the limits of the server it goes to. */
  tool(name: string, argumentsJson: string): BuiltinTool | undefined {
    const definition = this.definitions.find((candidate) => candidate.name === name);
    if (definition === undefined) return undefined;
    if (name === MCP_SEARCH_NAME) {
      return {
        name,
        definition: { ...definition, permission: "r" },
        execute: (args, ctx) => this.search(args, ctx),
      };
    }
    const target = this.servers.get(this.tryCall(argumentsJson)?.server ?? "");
    const limits = target instanceof McpServerClient ? target.settings : undefined;
    return {
      name,
      definition: {
        ...definition,
        permission: "rw",
        ...(limits?.timeoutMs !== undefined ? { timeoutMs: limits.timeoutMs } : {}),
        ...(limits?.maxOutputLength !== undefined
          ? { maxOutputLength: limits.maxOutputLength }
          : {}),
      },
      execute: (args, ctx) => this.run(args, ctx),
    };
  }

  /** What to answer a call of an on-demand tool by its direct name; undefined for any other name. */
  directNameHint(name: string): string | undefined {
    const target = this.splitFullName(name);
    if (target === undefined) return undefined;
    return (
      `Tool "${name}" is not in the tool list: its server is reached on demand. ` +
      `Call ${MCP_CALL_NAME} with ${JSON.stringify({ ...target, arguments: {} })} and put the arguments of this call into "arguments".`
    );
  }

  // --- calls ----------------------------------------------------------------------------------

  /** {@link parseMcpCall} for a server that is on demand here; throws in words for the model. */
  private call(input: unknown): McpCall {
    const call = parseMcpCall(input);
    if (!this.servers.has(call.server)) throw new Error(this.unknownServer(call.server));
    return call;
  }

  /** {@link call} for the JSON text of the arguments; undefined when they name no target. */
  private tryCall(argumentsJson: string): McpCall | undefined {
    try {
      return this.call(JSON.parse(argumentsJson));
    } catch {
      return undefined;
    }
  }

  /** `mcp__server__tool` taken apart. A server name may hold `__` too, so the longest one that fits wins. */
  private splitFullName(name: string): { server: string; tool: string } | undefined {
    const server = [...this.servers.keys()]
      .filter((candidate) => name.startsWith(mcpToolName(candidate, "")))
      .sort((a, b) => b.length - a.length)[0];
    if (server === undefined) return undefined;
    const tool = name.slice(mcpToolName(server, "").length);
    return tool === "" ? undefined : { server, tool };
  }

  /** Connects the server of a call and finds the tool in its live list; throws in words for the model. */
  private async resolve(
    call: McpCall,
    signal?: AbortSignal,
  ): Promise<{ server: McpServerClient; tool: Tool }> {
    const server = this.servers.get(call.server)!;
    if (!(server instanceof McpServerClient)) {
      throw new Error(
        `MCP server "${call.server}" is unavailable, so the tool was not run: ${mcpSkipMessage(server.skip)}`,
      );
    }
    await server.connectForCall(signal);
    const tool = offered(server).find((candidate) => candidate.name === call.tool);
    if (tool !== undefined) return { server, tool };
    throw new Error(
      `MCP server "${call.server}" has no tool "${call.tool}". ` +
        `Find its tools with ${MCP_SEARCH_NAME} {"server":"${call.server}"}.`,
    );
  }

  private async *run(
    input: Record<string, unknown>,
    ctx: ToolExecutionContext,
  ): AsyncGenerator<AmspRecord, ToolResult> {
    const call = this.call(input);
    const { server, tool } = await this.resolve(call, ctx.signal);
    return yield* runMcpTool(server, tool.name, call.args, ctx);
  }

  // --- searches -------------------------------------------------------------------------------

  private async *search(
    input: Record<string, unknown>,
    ctx: ToolExecutionContext,
  ): AsyncGenerator<AmspRecord, ToolResult> {
    const query = textOf(input["query"]);
    const only = textOf(input["server"]);
    if (only !== undefined && !this.servers.has(only)) throw new Error(this.unknownServer(only));
    if (query === undefined && only === undefined) {
      throw new Error(`Give a "query", a "server" or both. ${this.known()}`);
    }
    // A server asked for by name has its own time limit alone.
    const signals = only === undefined ? [AbortSignal.timeout(SEARCH_WAIT_MS)] : [];
    if (ctx.signal !== undefined) signals.push(ctx.signal);
    const signal = AbortSignal.any(signals);
    const asked = [...this.servers.values()].filter(
      ({ name }) => only === undefined || name === only,
    );
    const found = await Promise.all(
      asked.map(async (server): Promise<SearchableTool[] | string> => {
        if (!(server instanceof McpServerClient)) return mcpSkipMessage(server.skip);
        try {
          await server.connect(signal);
          return shownTools(server);
        } catch (err) {
          ctx.signal?.throwIfAborted();
          return signal.aborted
            ? 'still connecting; search again, or name it in "server" to wait for it'
            : describeError(err);
        }
      }),
    );
    const tools = found.flatMap((result) => (typeof result === "string" ? [] : result));
    const missing = found.flatMap((result, i) =>
      typeof result === "string" ? `- ${asked[i]!.name}: ${clip(oneLine(result), 500)}` : [],
    );
    const limit = Math.floor(Number(input["limit"])) || DEFAULT_HITS;
    const answer =
      query === undefined
        ? listing(only!, tools)
        : matches(query, rankTools(query, tools, Math.min(MAX_HITS, Math.max(1, limit))));
    const parts = [
      ...(tools.length > 0 || missing.length === 0 ? [answer] : []),
      ...(missing.length > 0 ? [`Not searched:\n${missing.join("\n")}`] : []),
    ];
    yield partialToolCallOutput({
      eventType: "delta",
      output: parts.join("\n\n"),
      toolCallId: ctx.toolCallId,
    });
    // One server asked for and not reached is a failed search; of several, the others answered.
    return { status: tools.length === 0 && missing.length > 0 ? "fatal" : "completed" };
  }

  private known(): string {
    return `Servers: ${clip([...this.servers.keys()].join(", "), 1000)}.`;
  }

  private unknownServer(name: string): string {
    return this.direct.includes(name)
      ? `The tools of MCP server "${name}" are in your tool list: call ${MCP_TOOL_PREFIX}${name}__<tool> directly.`
      : `There is no MCP server "${name}". ${this.known()}`;
  }
}

/**
 * The tools of a server that can be found and called. A name of several lines could pass for the
 * harness's words or another server's tool, so such a tool is left out.
 */
function offered(server: McpServerClient): Tool[] {
  return server.tools.filter(({ name }) => name === oneLine(name));
}

/** {@link offered} as a search reads it. */
function shownTools(server: McpServerClient): SearchableTool[] {
  const shown = offered(server).map(({ name, title, annotations, description, inputSchema }) => ({
    server: server.name,
    name,
    title: title ?? annotations?.title ?? "",
    description: description ?? "",
    inputSchema,
  }));
  return JSON.parse(server.withoutTokens(JSON.stringify(shown))) as SearchableTool[];
}

function definitionsFor(servers: readonly OnDemandServer[]): ToolDefinition[] {
  // Many servers share the room evenly; a name is never cut.
  const room = Math.min(SERVER_LINE_LIMIT, Math.floor(SERVER_LIST_LIMIT / servers.length));
  const lines = servers.map((server) => {
    const { name, description } = server instanceof McpServerClient ? server.settings : server;
    const about = clip(description ?? "", room - name.length - 4);
    return about.length > 1 ? `- ${name}: ${about}` : `- ${name}`;
  });
  return [
    {
      name: MCP_SEARCH_NAME,
      description:
        `Finds tools of the MCP servers below, which are not in your tool list. The answer names matching tools and the arguments each takes; run one with ${MCP_CALL_NAME}. ` +
        "Search when the task concerns one of these servers, and before you say that something can't be done.\n" +
        `Servers:\n${lines.join("\n")}`,
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description:
              "What the tool should do, in a few words, or its name. Most tools are described in English.",
          },
          server: {
            type: "string",
            description: "Search only this server. Without a query, all its tools are listed.",
          },
          limit: {
            type: "integer",
            minimum: 1,
            maximum: MAX_HITS,
            description: `The most matches to return, ${DEFAULT_HITS} by default.`,
          },
        },
      },
    },
    {
      name: MCP_CALL_NAME,
      description: `Runs one tool of an MCP server that ${MCP_SEARCH_NAME} found. Search first: the answer says which arguments the tool takes. If a call fails because of its arguments, search for the tool's name again.`,
      parameters: {
        type: "object",
        properties: {
          server: { type: "string", description: `The server, as ${MCP_SEARCH_NAME} names it.` },
          tool: { type: "string", description: `The tool, as ${MCP_SEARCH_NAME} names it.` },
          arguments: {
            type: "object",
            description: "The tool's own arguments, by the schema from the search.",
            additionalProperties: true,
          },
        },
        required: ["server", "tool", "arguments"],
      },
    },
  ];
}

/** The best matches with the schemas of their arguments while there is room, then the names of the rest. */
function matches(query: string, hits: readonly SearchableTool[]): string {
  if (hits.length === 0) {
    return `No tool matches "${clip(query, 200)}". Try other words, or list a server's tools with {"server": "<name>"}.`;
  }
  const shown: string[] = [];
  const named: string[] = [];
  let room = ANSWER_LIMIT;
  for (const hit of hits) {
    const text = described(hit);
    // Once one is left out, so are the ones after it, which match less. The best one never is.
    if (named.length > 0 || (shown.length > 0 && text.length > room)) {
      named.push(`${hit.server} / ${hit.name}`);
      continue;
    }
    shown.push(text);
    room -= text.length + 2;
  }
  if (named.length > 0) {
    shown.push(
      `Also matching, left out for length (search for the name to see one): ${clip(named.join(", "), 2000)}`,
    );
  }
  return shown.join("\n\n");
}

/** A server's tools: whole when they are few, else by name and first words. */
function listing(server: string, tools: readonly SearchableTool[]): string {
  if (tools.length === 0) return `MCP server "${server}" offers no tools.`;
  const whole = tools.map(described).join("\n\n");
  if (whole.length <= WHOLE_SERVER_LIMIT) return whole;
  const room = Math.min(160, Math.floor((ANSWER_LIMIT - 200) / tools.length));
  const lines = tools.map((tool) => {
    const about = clip(aboutOf(tool), room - tool.name.length - 3);
    return about.length > 1 ? `${tool.name}: ${about}` : tool.name;
  });
  const head = `${tools.length} tools of MCP server "${server}". Search for a name or with a query to see the arguments.`;
  return clip([head, ...lines].join("\n"), ANSWER_LIMIT);
}

/** A tool with the schema of its arguments. */
function described(tool: SearchableTool): string {
  const about = clip(aboutOf(tool), DESCRIPTION_LIMIT);
  return [
    `server: ${tool.server}`,
    `tool: ${tool.name}`,
    ...(about !== "" ? [`description: ${about}`] : []),
    `arguments: ${JSON.stringify(tool.inputSchema)}`,
  ].join("\n");
}

/** What a server says stands on one line: a line of its own could pass for another server's tool. */
function aboutOf({ description, title }: SearchableTool): string {
  return oneLine(description || title || "");
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** `text` cut to `length` characters, the ellipsis included, never through a surrogate pair. */
function clip(text: string, length: number): string {
  if (text.length <= length) return text;
  return `${text
    .slice(0, Math.max(0, length - 1))
    .replace(/[\uD800-\uDBFF]$/, "")
    .trimEnd()}…`;
}
