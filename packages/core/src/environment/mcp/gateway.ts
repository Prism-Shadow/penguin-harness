/**
 * The two tools through which the model reaches on-demand servers: `mcp_search` finds tools and
 * returns the schemas of their arguments, `mcp_call` runs one.
 *
 * Their definitions are made from the configuration alone and hold for one model context, so no
 * server that connects, goes away or changes its tools alters the model's tool list: the provider
 * keeps its cache of the conversation. The model learns what a server offers from the answer of a
 * search instead.
 *
 * A sign-in or a sign-out counts from the next search or call: neither changes the definitions, and
 * what an account was offered is not shown to the next one.
 *
 * A call is judged by the server and tool it names, never as `mcp_call`: {@link McpGateway.call}
 * reads the arguments the one way that hooks, the approval and the execution all go by.
 */
import type { AmspRecord } from "@prismshadow/amsp/records";
import { partialToolCallOutput } from "@prismshadow/amsp/records";
import type { Tool } from "@modelcontextprotocol/client";
import type { ApprovalTarget, ToolDefinition, ToolPermission } from "../../interfaces/index.js";
import { MCP_CALL_NAME, MCP_SEARCH_NAME } from "../../interfaces/index.js";
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "../tools/types.js";
import {
  catalogOf,
  MCP_CATALOG_MAX_AGE_MS,
  type McpCatalogStore,
  type McpCatalogTool,
} from "./catalog.js";
import {
  mcpSkipMessage,
  toolEnabled,
  type ResolvedMCPServer,
  type SkippedMCPServer,
} from "./config.js";
import { describeError } from "./redaction.js";
import { rosterText } from "./roster.js";
import { clip, compactSchema, type CompactedSchema } from "./schema-compaction.js";
import { schemaProblem } from "./schema-check.js";
import { nearNames, rankTools } from "./search.js";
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

const SHORTENED_NOTE = "\n(shortened; search for the name with limit 1 for more)";

/** How long a search waits for servers nothing is known about, and how many it starts at a time. */
const SEARCH_WAIT_MS = 30_000;
const CONNECTS_AT_ONCE = 4;
/**
 * A server that took longer than this to fail is left out of searches that don't name it for a
 * while: otherwise every search waits for it again.
 */
const SLOW_FAILURE_MS = 2000;
const FAILURE_REST_MS = 60_000;

type OnDemandServer = McpServerClient | SkippedMCPServer;

/** An `mcp_call` as it is judged and run. */
interface GatewayCall {
  server: string;
  tool: string;
  args: Record<string, unknown>;
}

interface Hit extends McpCatalogTool {
  server: string;
}

/** What a search has to go by. */
interface Gathered {
  tools: Hit[];
  /** A line for each server without tools to show, and for each whose remembered ones couldn't be checked. */
  missing: string[];
  unchecked: string[];
  /** Some tools are remembered ones that nobody has compared with their server in this context. */
  remembered: boolean;
}

export class McpGateway {
  /** What the model is told, fixed when the servers are configured. */
  readonly definitions: readonly ToolDefinition[];
  private readonly servers: ReadonlyMap<string, OnDemandServer>;
  private readonly slow = new Map<string, { until: number; reason: string }>();
  /** When this context last read a server's own list, and why it could not, by server. */
  private readonly readAt = new Map<string, number>();
  private readonly unreached = new Map<string, string>();
  /** By server, the one-line names its tools were shown under and the real ones behind each. */
  private readonly shownNames = new Map<string, Map<string, Set<string>>>();
  /** The calls judged as reading only, by id, until they run. */
  private readonly harmless = new Set<string>();

  /**
   * `servers` are the on-demand ones in config order, those that cannot connect yet included;
   * `direct` are the names of the others, for telling the model where a tool really is.
   */
  constructor(
    servers: readonly OnDemandServer[],
    private readonly direct: readonly string[],
    private readonly catalogs: McpCatalogStore | undefined,
  ) {
    this.servers = new Map(servers.map((server) => [server.name, server]));
    this.definitions = definitionsFor(
      servers.map((server) => {
        const { name, description } = settingsOf(server);
        return { name, ...(description !== undefined ? { description } : {}) };
      }),
    );
  }

  /** Remembers what a server offers, for the searches of every Session of the Agent. */
  remember(server: McpServerClient): void {
    if (!this.servers.has(server.name)) return;
    this.readAt.set(server.name, Date.now());
    this.unreached.delete(server.name);
    try {
      this.catalogs?.write(server.name, server.fingerprint, liveCatalog(server));
    } catch {
      // The host's memory is a convenience: the server itself is connected.
    }
  }

  /**
   * The permission of a call; `"rw"` for one that names no tool there is. Connects the server:
   * only its live list says what a tool is. A call with an id is held to the answer when it runs.
   */
  async permissionOf(argumentsJson: string, toolCallId?: string): Promise<ToolPermission> {
    let permission: ToolPermission = "rw";
    try {
      const { server, tool } = await this.resolve(this.call(parseArguments(argumentsJson)));
      permission = mcpToolPermission(server.settings, tool);
    } catch {
      // Nobody vouches for it.
    }
    if (toolCallId !== undefined) {
      if (permission === "r") this.harmless.add(toolCallId);
      else this.harmless.delete(toolCallId);
    }
    return permission;
  }

  /** The target of a call; undefined when its arguments name none. */
  target(argumentsJson: string): ApprovalTarget | undefined {
    try {
      const { server, tool } = this.call(parseArguments(argumentsJson));
      return { server, tool };
    } catch {
      return undefined;
    }
  }

  /** The call as it would have been made directly, for whoever judges tools by their names. */
  asDirectCall(argumentsJson: string): { name: string; arguments: string } | undefined {
    try {
      const { server, tool, args } = this.call(parseArguments(argumentsJson));
      return { name: mcpToolName(server, tool), arguments: JSON.stringify(args) };
    } catch {
      return undefined;
    }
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
    const target = this.servers.get(this.target(argumentsJson)?.server ?? "");
    const { timeoutMs, maxOutputLength } =
      target instanceof McpServerClient ? target.settings : ({} as McpServerClient["settings"]);
    return {
      name,
      definition: {
        ...definition,
        permission: "rw",
        ...(timeoutMs !== undefined ? { timeoutMs } : {}),
        ...(maxOutputLength !== undefined ? { maxOutputLength } : {}),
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

  /** Has a server used as whoever is signed in to it now; what failed or was read before says nothing about that. */
  private followSignIn(server: McpServerClient): void {
    if (!server.followCredential()) return;
    this.slow.delete(server.name);
    this.unreached.delete(server.name);
    this.readAt.delete(server.name);
  }

  // --- calls ----------------------------------------------------------------------------------

  /** Reads the arguments of an `mcp_call`; throws in words for the model when they name no target. */
  private call(input: Record<string, unknown>): GatewayCall {
    const server = textOf(input["server"]);
    const tool = textOf(input["tool"]);
    if (tool === undefined) {
      throw new Error(`"tool" is missing: name one from a ${MCP_SEARCH_NAME} result.`);
    }
    const target = this.readTarget(server, tool);
    const fitting = this.namesShownAs(target);
    return {
      server: target.server,
      tool: fitting.length === 1 ? fitting[0]! : target.tool,
      args: readCallArguments(input["arguments"]),
    };
  }

  /**
   * The tools of a server that were shown under the name a call uses: that very one if there is
   * one. Goes by what this context has shown and not by the live list, so that hooks, which come
   * before the connect, judge the tool that runs.
   */
  private namesShownAs({ server, tool }: ApprovalTarget): string[] {
    const names = this.shownNames.get(server)?.get(oneLine(tool));
    return names === undefined || names.has(tool) ? [tool] : [...names];
  }

  /** Notes the names of a server's tools before they are shown (see {@link oneLine}). */
  private noteNames(server: string, tools: readonly { name: string }[]): void {
    const names = new Map<string, Set<string>>();
    for (const { name } of tools) {
      const line = oneLine(name);
      names.set(line, (names.get(line) ?? new Set()).add(name));
    }
    this.shownNames.set(server, names);
  }

  private readTarget(server: string | undefined, tool: string): ApprovalTarget {
    if (server === undefined) {
      const target = this.splitFullName(tool);
      if (target !== undefined) return target;
      throw new Error(`"server" is missing. ${this.known()}`);
    }
    if (!this.servers.has(server)) throw new Error(this.unknownServer(server));
    const prefix = mcpToolName(server, "");
    return { server, tool: tool.startsWith(prefix) ? tool.slice(prefix.length) : tool };
  }

  /** `mcp__server__tool` taken apart. A server name may hold `__` too, so the longest one that fits wins. */
  private splitFullName(name: string): ApprovalTarget | undefined {
    const server = [...this.servers.keys()]
      .filter((candidate) => name.startsWith(mcpToolName(candidate, "")))
      .sort((a, b) => b.length - a.length)[0];
    if (server === undefined) return undefined;
    const tool = name.slice(mcpToolName(server, "").length);
    return tool === "" ? undefined : { server, tool };
  }

  /** Connects the server of a call and finds the tool in its live list; throws in words for the model. */
  private async resolve(
    { server: name, tool: toolName }: ApprovalTarget,
    signal?: AbortSignal,
  ): Promise<{ server: McpServerClient; tool: Tool }> {
    const server = this.servers.get(name)!;
    if (!(server instanceof McpServerClient)) {
      throw new Error(
        `MCP server "${name}" is unavailable, so the tool was not run: ${mcpSkipMessage(server.skip)}`,
      );
    }
    this.followSignIn(server);
    const fitting = this.namesShownAs({ server: name, tool: toolName });
    if (fitting.length > 1) {
      throw new Error(
        `"${toolName}" fits ${fitting.length} tools of MCP server "${name}", so none was run. Use the exact name: ${fitting.map((fit) => JSON.stringify(fit)).join(" or ")}.`,
      );
    }
    if (!toolEnabled(server.settings, toolName)) {
      throw new Error(`Tool "${toolName}" of MCP server "${name}" is turned off for this Agent.`);
    }
    try {
      await server.connect(signal);
    } catch (err) {
      if (signal?.aborted) throw err;
      throw new Error(
        `MCP server "${name}" is unavailable, so the tool was not run: ${describeError(err)}`,
      );
    }
    const tool = server.tools.find((candidate) => candidate.name === toolName);
    if (tool !== undefined) return { server, tool };
    const enabled = server.tools.filter((t) => toolEnabled(server.settings, t.name));
    this.noteNames(name, enabled);
    const near = nearNames(
      toolName,
      enabled.map((t) => oneLine(t.name)),
    );
    throw new Error(
      `MCP server "${name}" has no tool "${toolName}". ` +
        (near.length > 0
          ? `Close names: ${near.join(", ")}. ${MCP_SEARCH_NAME} shows their arguments.`
          : `Find its tools with ${MCP_SEARCH_NAME} {"server":"${name}"}.`),
    );
  }

  private async *run(
    input: Record<string, unknown>,
    ctx: ToolExecutionContext,
  ): AsyncGenerator<AmspRecord, ToolResult> {
    const harmless = this.harmless.delete(ctx.toolCallId);
    const call = this.call(input);
    const { server, tool } = await this.resolve(call, ctx.signal);
    const problem = schemaProblem(tool.inputSchema, call.args);
    if (problem !== undefined) {
      const schema = schemaText(server.schemaWithoutGiven(tool.inputSchema), SCHEMA_LIMIT);
      throw new Error(
        `The arguments don't fit "${tool.name}" of MCP server "${call.server}", so it was not run: ` +
          // The checker calls the value `data`, at the start of each problem it lists.
          oneLine(problem.replaceAll(/(^|, )data(?=[ /])/g, "$1arguments")) +
          (schema !== null ? `\nIts arguments: ${schema.text}` : ""),
      );
    }
    return yield* runMcpTool(server, tool.name, call.args, ctx, (listed) => {
      if (!harmless) return;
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
    const limit = hitLimit(input["limit"]);
    const find = (tools: Hit[]) =>
      query === undefined ? tools : rankTools(query, tools, limit ?? DEFAULT_HITS);
    // What is remembered may be behind: a list of all is made from the server itself, and so is
    // the answer that there is nothing.
    const deadline = Date.now() + SEARCH_WAIT_MS;
    let gathered = await this.gather(only, query === undefined, deadline, ctx.signal);
    let hits = find(gathered.tools);
    if (hits.length === 0 && gathered.remembered) {
      gathered = await this.gather(only, true, deadline, ctx.signal);
      hits = find(gathered.tools);
    }
    const { tools, missing, unchecked } = gathered;
    for (const server of new Set(tools.map((tool) => tool.server))) {
      this.noteNames(
        server,
        tools.filter((tool) => tool.server === server),
      );
    }
    const answer =
      query === undefined ? listing(only!, hits, limit ?? MAX_HITS * 10) : matches(query, hits);
    const parts = [
      ...(tools.length > 0 || missing.length === 0 ? [answer] : []),
      ...(missing.length > 0 ? [`Not searched:\n${missing.join("\n")}`] : []),
      ...(unchecked.length > 0
        ? [`Remembered from earlier, since the server can't be asked now:\n${unchecked.join("\n")}`]
        : []),
    ];
    yield partialToolCallOutput({
      eventType: "delta",
      output: parts.join("\n\n"),
      toolCallId: ctx.toolCallId,
    });
    // One server asked for and not reached is a failed search; of several, the others answered.
    return { status: tools.length === 0 && missing.length > 0 ? "fatal" : "completed" };
  }

  /**
   * The tools of one server or of all. With `current`, a server whose tools are only remembered
   * is connected as well, once in a context. Servers nobody named are waited for until `deadline`.
   */
  private async gather(
    only: string | undefined,
    current: boolean,
    deadline: number,
    signal: AbortSignal | undefined,
  ): Promise<Gathered> {
    const names = only !== undefined ? [only] : [...this.servers.keys()];
    const found = new Map<string, McpCatalogTool[]>();
    const reasons = new Map<string, string>();
    const wanted: McpServerClient[] = [];
    let remembered = false;
    for (const name of names) {
      const server = this.servers.get(name)!;
      if (!(server instanceof McpServerClient)) {
        reasons.set(name, mcpSkipMessage(server.skip));
        continue;
      }
      this.followSignIn(server);
      const catalog = this.knownCatalog(server);
      if (catalog !== undefined) {
        found.set(name, catalog);
        if (server.connected || this.readAt.has(name)) continue;
        const unreached = this.unreached.get(name);
        if (unreached !== undefined) {
          reasons.set(name, unreached);
          continue;
        }
        remembered = true;
        if (!current) continue;
      }
      const slow = this.slow.get(name);
      if (only === undefined && slow !== undefined && slow.until > Date.now()) {
        reasons.set(name, slow.reason);
      } else wanted.push(server);
    }
    const until = only === undefined ? deadline : undefined;
    await this.connectAll(wanted, until, signal, (server, reason) => {
      if (reason === undefined) found.set(server.name, liveCatalog(server));
      else reasons.set(server.name, reason);
    });
    const lines = (known: boolean) =>
      names
        .filter((name) => reasons.has(name) && found.has(name) === known)
        .map((name) => `- ${name}: ${clip(oneLine(reasons.get(name)!), 500)}`);
    return {
      tools: names.flatMap((name) => {
        const settings = settingsOf(this.servers.get(name)!);
        return (found.get(name) ?? [])
          .filter((tool) => toolEnabled(settings, tool.name))
          .map((tool) => ({ ...tool, server: name }));
      }),
      missing: lines(false),
      unchecked: lines(true),
      remembered,
    };
  }

  /** What is known of a server without connecting it: its own list while connected, else the host's memory, else the last list this Session saw. */
  private knownCatalog(server: McpServerClient): McpCatalogTool[] | undefined {
    if (server.connected) return liveCatalog(server);
    try {
      const remembered = this.catalogs?.read(server.name, server.fingerprint);
      if (remembered !== undefined && remembered.length > 0) return remembered;
    } catch {
      // As in `remember`.
    }
    const age = Date.now() - (this.readAt.get(server.name) ?? 0);
    return server.tools.length > 0 && age < MCP_CATALOG_MAX_AGE_MS
      ? liveCatalog(server)
      : undefined;
  }

  /**
   * Connects servers, a few at a time, and reports each. With a `deadline` it stops waiting then;
   * the attempts under way go on, each within its own limit, and serve the next search, which
   * doesn't wait for them again.
   */
  private async connectAll(
    servers: readonly McpServerClient[],
    deadline: number | undefined,
    signal: AbortSignal | undefined,
    report: (server: McpServerClient, failure?: string) => void,
  ): Promise<void> {
    if (servers.length === 0) return;
    const queue = [...servers];
    const open = new Set(servers);
    const started = new Map<McpServerClient, number>();
    let over = false;
    const settle = (server: McpServerClient, failure?: string) => {
      if (!over && open.delete(server)) report(server, failure);
    };
    const connectNext = async (): Promise<void> => {
      for (let server = queue.shift(); server !== undefined && !over; server = queue.shift()) {
        const startedAt = Date.now();
        started.set(server, startedAt);
        try {
          await server.connect(signal);
          this.slow.delete(server.name);
          settle(server);
        } catch (err) {
          if (signal?.aborted) return;
          const reason = describeError(err);
          this.unreached.set(server.name, reason);
          if (Date.now() - startedAt > SLOW_FAILURE_MS) {
            this.slow.set(server.name, { until: Date.now() + FAILURE_REST_MS, reason });
          }
          settle(server, reason);
        }
      }
    };
    const all = Promise.all(
      Array.from({ length: Math.min(CONNECTS_AT_ONCE, queue.length) }, connectNext),
    );
    let timer: NodeJS.Timeout | undefined;
    const wait = new Promise<void>((resolve) => {
      if (deadline !== undefined) timer = setTimeout(resolve, Math.max(0, deadline - Date.now()));
    });
    try {
      await Promise.race([all, wait]);
    } finally {
      clearTimeout(timer);
    }
    signal?.throwIfAborted();
    for (const server of [...open]) {
      const reason = `still connecting; search again, or name it in "server" to wait for it`;
      const startedAt = started.get(server);
      if (startedAt !== undefined) {
        this.unreached.set(server.name, reason);
        this.slow.set(server.name, { until: startedAt + server.settings.connectTimeoutMs, reason });
      }
      settle(server, reason);
    }
    over = true;
  }

  // --- words ----------------------------------------------------------------------------------

  private known(): string {
    return `Servers: ${clip([...this.servers.keys()].join(", "), 1000)}.`;
  }

  private unknownServer(name: string): string {
    return this.direct.includes(name)
      ? `The tools of MCP server "${name}" are in your tool list: call ${MCP_TOOL_PREFIX}${name}__<tool> directly.`
      : `There is no MCP server "${name}". ${this.known()}`;
  }
}

function settingsOf(
  server: OnDemandServer,
): Pick<ResolvedMCPServer, "name" | "description" | "enabledTools" | "disabledTools"> {
  return server instanceof McpServerClient ? server.settings : server;
}

function liveCatalog(server: McpServerClient): McpCatalogTool[] {
  return catalogOf(server.tools, server);
}

function definitionsFor(
  servers: readonly { name: string; description?: string }[],
): ToolDefinition[] {
  return [
    {
      name: MCP_SEARCH_NAME,
      description:
        `Finds tools of the MCP servers below, which are not in your tool list. The answer names matching tools and the arguments each takes; run one with ${MCP_CALL_NAME}. ` +
        "Search when the task concerns one of these servers, and before you say that something can't be done.\n" +
        `Servers:\n${rosterText(servers)}`,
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
            description: `The most tools to return, ${DEFAULT_HITS} by default.`,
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
function matches(query: string, hits: readonly Hit[]): string {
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
      named.push(`${hit.server} / ${oneLine(hit.name)}`);
      continue;
    }
    shown.push(text);
    room -= text.length + 2;
  }
  return [
    ...shown,
    ...(named.length > 0
      ? [
          `Also matching, left out for length (search for the name to see one): ${clip(named.join(", "), 2000)}`,
        ]
      : []),
  ].join("\n\n");
}

/** A server's tools: whole when they are few, else by name and first words. */
function listing(server: string, tools: readonly Hit[], limit: number): string {
  if (tools.length === 0) return `MCP server "${server}" offers no tools.`;
  const some = tools.slice(0, limit);
  const whole = some.map((tool) => described(tool, SCHEMA_LIMIT, ANSWER_LIMIT) ?? "");
  const left = tools.length - some.length;
  const more = left > 0 ? [`and ${left} more`] : [];
  if (whole.every((text) => text !== "") && whole.join("\n\n").length <= WHOLE_SERVER_LIMIT) {
    return [...whole, ...more].join("\n\n");
  }
  // The names come first, the descriptions share what room is left.
  const names = some.reduce((sum, tool) => sum + tool.name.length + 3, 0);
  const each = Math.min(120, Math.floor((ANSWER_LIMIT - 200 - names) / some.length));
  const lines = some.map(({ name, title, description }) => {
    const about = clip(oneLine(description ?? title ?? ""), each);
    return about.length > 1 ? `${oneLine(name)}: ${about}` : oneLine(name);
  });
  return clip(
    [
      `${tools.length} tools of MCP server "${server}". Search for a name or with a query to see the arguments.`,
      ...lines,
      ...more,
    ].join("\n"),
    ANSWER_LIMIT,
  );
}

/** A tool with the schema of its arguments in at most `room` characters; null when that is too little. */
function described(tool: Hit, schemaLimit: number, room: number): string | null {
  const about = clip(oneLine(tool.description ?? tool.title ?? ""), DESCRIPTION_LIMIT);
  const head = [
    `server: ${tool.server}`,
    `tool: ${oneLine(tool.name)}`,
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

/**
 * What a server says, on one line: a line of its own could pass for the harness's words, or for
 * another server's tool.
 */
function oneLine(text: string): string {
  return text.replace(/[\s\p{Cc}]+/gu, " ").trim();
}

/** The JSON text of a call's arguments as Environment reads it. */
function parseArguments(json: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(json);
  return parsed !== null && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function hitLimit(value: unknown): number | undefined {
  const count = Number(value ?? Number.NaN);
  return Number.isFinite(count) ? Math.min(MAX_HITS, Math.max(1, Math.floor(count))) : undefined;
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
