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
import type { ToolDefinition, ToolPermission } from "../../interfaces/index.js";
import { MCP_CALL_NAME, MCP_SEARCH_NAME } from "../../interfaces/index.js";
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "../tools/types.js";
import { mcpSkipMessage, type SkippedMCPServer } from "./config.js";
import { describeError, redactResult, redactSchema } from "./redaction.js";
import { clip, compactSchema, type CompactedSchema } from "./schema-compaction.js";
import { schemaProblem } from "./schema-check.js";
import { rankTools, type SearchableTool } from "./search.js";
import { McpServerClient } from "./server.js";
import { MCP_TOOL_PREFIX, mcpToolName, mcpToolPermission, runMcpTool } from "./tool.js";

const DEFAULT_HITS = 8;
const MAX_HITS = 50;
/** The longest input schema shown as the server wrote it, in characters. */
const SCHEMA_LIMIT = 5000;
const DESCRIPTION_LIMIT = 1200;
/** The longest answer of a search: under the default output limit, which would cut it in the middle of a schema. */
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

const SHORTENED_NOTE = "\n(shortened; search for the name with limit 1 for more)";

type OnDemandServer = McpServerClient | SkippedMCPServer;

/** An `mcp_call` as it is judged and run. */
interface GatewayCall {
  server: string;
  tool: string;
  args: Record<string, unknown>;
}

export class McpGateway {
  /** What the model is told, fixed when the servers are configured. */
  readonly definitions: readonly ToolDefinition[];
  private readonly servers: ReadonlyMap<string, OnDemandServer>;
  /** The calls judged as reading only, by id, until they run. */
  private readonly judgedReading = new Set<string>();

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
   * only its live list says what a tool is. A call judged `"r"` is held to that when it runs.
   */
  async permissionOf(argumentsJson: string, toolCallId: string): Promise<ToolPermission> {
    try {
      const { server, tool } = await this.resolve(this.call(JSON.parse(argumentsJson)));
      const permission = mcpToolPermission(server.settings, tool);
      if (permission === "r") this.judgedReading.add(toolCallId);
      return permission;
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

  /** Reads the arguments of an `mcp_call`; throws in words for the model when they name no target. */
  private call(input: Record<string, unknown>): GatewayCall {
    const server = textOf(input["server"]);
    const tool = textOf(input["tool"]);
    if (tool === undefined) {
      throw new Error(`"tool" is missing: name one from a ${MCP_SEARCH_NAME} result.`);
    }
    const args = readCallArguments(input["arguments"]);
    if (server === undefined) {
      const target = this.splitFullName(tool);
      if (target === undefined) throw new Error(`"server" is missing. ${this.known()}`);
      return { ...target, args };
    }
    if (!this.servers.has(server)) throw new Error(this.unknownServer(server));
    const prefix = mcpToolName(server, "");
    return { server, tool: tool.startsWith(prefix) ? tool.slice(prefix.length) : tool, args };
  }

  /** {@link call} for the JSON text of the arguments; undefined when they name no target. */
  private tryCall(argumentsJson: string): GatewayCall | undefined {
    try {
      return this.call(JSON.parse(argumentsJson) as Record<string, unknown>);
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
    call: GatewayCall,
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
      `MCP server "${call.server}" has no tool "${call.tool}", or it is turned off for this Agent. ` +
        `Find its tools with ${MCP_SEARCH_NAME} {"server":"${call.server}"}.`,
    );
  }

  private async *run(
    input: Record<string, unknown>,
    ctx: ToolExecutionContext,
  ): AsyncGenerator<AmspRecord, ToolResult> {
    const judgedReading = this.judgedReading.delete(ctx.toolCallId);
    const call = this.call(input);
    const { server, tool } = await this.resolve(call, ctx.signal);
    const problem = schemaProblem(tool.inputSchema, call.args);
    if (problem !== undefined) {
      const schema = schemaText(redactSchema(tool.inputSchema, server.given), SCHEMA_LIMIT);
      throw new Error(
        `The arguments don't fit "${tool.name}" of MCP server "${call.server}", so it was not run: ` +
          // The checker calls the value `data`, at the start of each problem it lists.
          oneLine(problem.replaceAll(/(^|, )data(?=[ /])/g, "$1arguments")) +
          (schema !== null ? `\nIts arguments: ${schema.text}` : ""),
      );
    }
    return yield* runMcpTool(server, tool.name, call.args, ctx, (listed) => {
      if (!judgedReading) return;
      if (listed !== undefined && mcpToolPermission(server.settings, listed) === "r") return;
      throw new Error(
        `MCP server "${call.server}" has changed what it says about "${tool.name}" since this call was allowed as one that only reads, so it was not run. Call it again to have it judged anew.`,
      );
    });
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
    const late = AbortSignal.timeout(SEARCH_WAIT_MS);
    // A server asked for by name has its own time limit alone.
    const signals = [ctx.signal, only === undefined ? late : undefined];
    const signal = AbortSignal.any(signals.filter((s) => s !== undefined));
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

/** {@link offered} as a search shows it, without the values the server was given. */
function shownTools(server: McpServerClient): SearchableTool[] {
  return offered(server).map(({ name, title, annotations, description, inputSchema }) => ({
    server: server.name,
    name,
    title: redactResult(title ?? annotations?.title ?? "", server.given),
    description: redactResult(description ?? "", server.given),
    inputSchema: redactSchema(inputSchema, server.given),
  }));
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
      description: `Runs one tool of an MCP server that ${MCP_SEARCH_NAME} found. Search first: the answer says which arguments the tool takes.`,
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

/** The best matches, each with the schema of its arguments as far as the answer has room. */
function matches(query: string, hits: readonly SearchableTool[]): string {
  if (hits.length === 0) {
    return `No tool matches "${clip(query, 200)}". Try other words, or list a server's tools with {"server": "<name>"}.`;
  }
  // A single hit may use the room of all: that is how a shortened schema is had in full.
  const schemaLimit = hits.length === 1 ? ANSWER_LIMIT : SCHEMA_LIMIT;
  const shown: string[] = [];
  const named: string[] = [];
  let room = ANSWER_LIMIT;
  for (const hit of hits) {
    // Once one is left out, so are the ones after it, which match less.
    const text = named.length === 0 ? described(hit, schemaLimit, room) : null;
    if (text === null) {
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
  const whole = tools.map((tool) => described(tool, SCHEMA_LIMIT, WHOLE_SERVER_LIMIT));
  if (!whole.includes(null) && whole.join("\n\n").length <= WHOLE_SERVER_LIMIT) {
    return whole.join("\n\n");
  }
  const room = Math.min(160, Math.floor((ANSWER_LIMIT - 200) / tools.length));
  const lines = tools.map((tool) => {
    const about = clip(aboutOf(tool), room - tool.name.length - 3);
    return about.length > 1 ? `${tool.name}: ${about}` : tool.name;
  });
  const head = `${tools.length} tools of MCP server "${server}". Search for a name or with a query to see the arguments.`;
  return clip([head, ...lines].join("\n"), ANSWER_LIMIT);
}

/** A tool with the schema of its arguments in at most `room` characters; null when that is too little. */
function described(tool: SearchableTool, schemaLimit: number, room: number): string | null {
  const about = clip(aboutOf(tool), DESCRIPTION_LIMIT);
  const head = [
    `server: ${tool.server}`,
    `tool: ${tool.name}`,
    ...(about !== "" ? [`description: ${about}`] : []),
    "arguments: ",
  ].join("\n");
  const rest = room - head.length - SHORTENED_NOTE.length;
  const schema = schemaText(tool.inputSchema, Math.min(schemaLimit, rest));
  return schema && `${head}${schema.text}${schema.shortened ? SHORTENED_NOTE : ""}`;
}

/** {@link compactSchema} for a schema that may be broken in any way: one tool's never stops the answer. */
function schemaText(schema: Record<string, unknown>, limit: number): CompactedSchema | null {
  try {
    return compactSchema(schema, limit);
  } catch {
    return { text: '{"type":"object"}', shortened: true };
  }
}

function aboutOf({ description, title }: SearchableTool): string {
  return oneLine(description || title || "");
}

/**
 * What a server says, on one line: a line of its own could pass for the harness's words, or for
 * another server's tool.
 */
function oneLine(text: string): string {
  return text.replace(/[\s\p{Cc}]+/gu, " ").trim();
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** The inner arguments. Models that are not good at nesting write them as JSON text: it is read, not refused. */
function readCallArguments(value: unknown): Record<string, unknown> {
  let read = value ?? {};
  if (typeof read === "string") {
    try {
      read = read.trim() === "" ? {} : JSON.parse(read);
    } catch {
      throw new Error(`"arguments" must be a JSON object, not text.`);
    }
  }
  if (read === null || typeof read !== "object" || Array.isArray(read)) {
    throw new Error(`"arguments" must be a JSON object.`);
  }
  return read as Record<string, unknown>;
}
