/**
 * McpToolProvider — connects the configured MCP Servers and bridges their tools into
 * Environment as BuiltinTool instances.
 *
 * Naming: every MCP tool is exposed to the LLM as `mcp__<server>__<tool>`, which keeps the
 * flat tool namespace collision-free (builtin names never carry the prefix, and the server
 * name — validated to a safe alphabet — separates servers from each other).
 *
 * Lifecycle: each server has a client of its own (server.ts) that connects when first needed.
 * `Environment.listTools()` runs a connect phase for every configured server without a live
 * connection; they connect in parallel, each bounded by its `connectTimeoutMs`. A server that
 * fails to connect (or an invalid config entry) is reported as a stderr warning and skipped —
 * MCP problems never break Session creation, matching Environment's stance on unrecognized
 * builtin tool names. A server the Agent's vault cannot set up (a `${KEY}` it references is
 * missing) or that needs an OAuth sign-in nobody can do is never contacted: every phase reports
 * it as a failed result carrying its reason, without a transport ever being built.
 *
 * The list the model is given holds for one model context: a server that goes away and comes
 * back, or announces other tools, changes nothing in it, since a changed list would cost the
 * provider's cache of the whole conversation. When a compaction opens the next context,
 * `reconfigure` keeps every connection to a server whose transport — vault values included — is
 * unchanged, closes the others, and the next phase connects what is not connected and takes the
 * tools each server offers by then.
 *
 * On-demand servers stand apart from all of this: no phase connects or reports them, and their
 * tools never join the list. While the configuration has one, the list starts with the two tools
 * of gateway.ts, which connect such a server when it is first searched or called.
 *
 * What a server answers — a result, an error, the reason of a failed connect — carries the
 * values it was given as their `${KEY}` references (redaction.ts).
 *
 * Execution: a call goes to `client.callTool` with the Environment-merged abort signal; the
 * per-tool `timeoutMs` (server entry override or Environment default) aborts it, which cancels
 * the in-flight request. result.ts says how the content of a result maps. Permission for the
 * frontend's read-only mode comes from the entry, else from the spec's `readOnlyHint`
 * annotation (`true` → `"r"`, anything else → `"rw"`: hints are untrusted, so the default is
 * the restrictive direction).
 * Docs: /docs/tools § "MCP servers".
 */
import type { McpServerConnectResult } from "@prismshadow/amsp/records";
import type {
  ApprovalTarget,
  MCPServerConfig,
  ToolDefinition,
  ToolPermission,
} from "../../interfaces/index.js";
import type { BuiltinTool } from "../tools/types.js";
import type { McpAuthResolver } from "./auth.js";
import type { McpCatalogStore } from "./catalog.js";
import { isOnDemand, mcpSkipMessage, resolveMCPServers, type SkippedMCPServer } from "./config.js";
import { MCP_CALL_NAME } from "../../interfaces/index.js";
import { McpGateway } from "./gateway.js";
import { describeError } from "./redaction.js";
import { McpConnectError, McpServerClient, type McpServerHost } from "./server.js";
import { MCP_TOOL_PREFIX, directTools } from "./tool.js";
import type { McpSpawnOptions } from "./transport.js";

export interface McpToolProviderOptions extends McpSpawnOptions {
  /**
   * The Agent's vault, read for the `${KEY}` references of the entries (see config.ts); a
   * reference it cannot fill skips that server as "needs setup". Absent = an empty vault.
   */
  vault?: Readonly<Record<string, string>>;
  /** Credentials of servers people sign in to (see auth.ts). Absent = an entry that declares `oauth` is skipped. */
  auth?: McpAuthResolver;
  /** What the host remembers of on-demand servers' tools (see catalog.ts). Absent = each is connected for the first search of it. */
  catalogs?: McpCatalogStore;
  /** Warning sink; defaults to a `[penguin]`-prefixed stderr line. */
  warn?: (message: string) => void;
}

/** A tool of the running context's list, and where it comes from. */
interface ListedTool {
  tool: BuiltinTool;
  target: ApprovalTarget;
}

export class McpToolProvider {
  /** The servers of the current model context, by name, in config order; the connected ones outlive a `reconfigure`. */
  private servers = new Map<string, McpServerClient>();
  /** The valid servers of the current model context that cannot connect yet (needs setup, sign-in): reported at every phase, never contacted. */
  private skipped: SkippedMCPServer[] = [];
  /** Every configured server's name, connectable or skipped, in config order: the order the phase results follow. */
  private order: string[] = [];
  private configWarnings: string[] = [];
  /** The way to the on-demand servers of the current model context; null when it has none. */
  private gateway: McpGateway | null = null;
  private readonly catalogs: McpCatalogStore | undefined;
  private readonly host: McpServerHost;
  /** Set by close(): a client made later is a closed one, since nobody would close it. */
  private closed = false;
  private readonly warned = new Set<string>();
  /** The connect phase of the current model context, once it began; every later listTools() answers from it. */
  private phase: { done: Promise<void>; abort: AbortController } | null = null;
  /** Whether that phase is still connecting, so that there is something to cancel. */
  private connecting = false;
  /** Full tool name (`mcp__server__tool`) → what the current model context was told it is. */
  private readonly byName = new Map<string, ListedTool>();
  /** LLM-facing definitions in stable server-config order. */
  private defs: ToolDefinition[] = [];
  /** Per-server outcomes of the latest connect phase (config order) — every server on the first phase, only the pending ones after a `reconfigure`; feeds the mcp_connect_end event. */
  private results: McpServerConnectResult[] = [];

  constructor(entries: MCPServerConfig[], options: McpToolProviderOptions = {}) {
    const { vault, warn, auth, catalogs, ...spawn } = options;
    this.catalogs = catalogs;
    this.host = {
      spawn,
      ...(auth !== undefined ? { auth } : {}),
      warn: warn ?? ((message) => process.stderr.write(`[penguin] ${message}\n`)),
      onTools: (server) => this.gateway?.remember(server),
    };
    this.configure(entries, vault ?? {});
  }

  /**
   * Connects the pending servers (once per phase) and returns the LLM-facing definitions: the
   * two gateway tools while a server is on demand, then every discovered MCP tool.
   */
  async listTools(): Promise<ToolDefinition[]> {
    await this.ensure();
    return [...(this.gateway?.definitions ?? []), ...this.defs];
  }

  /**
   * Configured direct servers without a live connection — never connected yet, failed on their
   * last phase, gone since, changed by `reconfigure`, or skipped (needs setup, sign-in): the
   * ones the next context's phase will contact or report. Empty while every one of them is
   * connected.
   */
  pendingServerNames(): string[] {
    return this.order.filter((name) => {
      const server = this.servers.get(name);
      return server === undefined || (!isOnDemand(server.settings) && !server.connected);
    });
  }

  /** Per-server outcomes of the latest connect phase; empty before it completed, and after a phase that had nothing to connect. */
  connectResults(): McpServerConnectResult[] {
    return this.results;
  }

  /** The client of a configured, connectable server: its live tools, its state, calls to it. */
  server(name: string): McpServerClient | undefined {
    return this.servers.get(name);
  }

  /**
   * Replaces the server list for a new model context, keeping what it can: a server reached
   * the same way keeps its live connection — no respawn — whatever else of its entry changed;
   * a removed or changed server is closed, and one without a connection connects on the next
   * listTools(), exactly like a first connect, bounded by its own connectTimeoutMs. A server
   * that failed last time or went away since is pending again, so a rotation retries it. Not
   * for use while a connect is in flight (the composition layer calls it between turns, after
   * the first run's connect completed).
   */
  reconfigure(entries: MCPServerConfig[], vault: Readonly<Record<string, string>> = {}): void {
    this.configure(entries, vault);
    this.phase = null;
    this.results = [];
    this.publish();
  }

  /** Resolves a server list against the vault into the connectable servers, the skipped ones and the config warnings, keeping config order across both. */
  private configure(entries: MCPServerConfig[], vault: Readonly<Record<string, string>>): void {
    const resolved = resolveMCPServers(entries, vault, { signIn: this.host.auth !== undefined });
    const before = this.servers;
    this.servers = new Map();
    for (const server of resolved.servers) {
      const kept = before.get(server.name);
      before.delete(server.name);
      kept?.configure(server, vault);
      const client = kept ?? new McpServerClient(server, vault, this.host);
      if (this.closed) void client.close();
      this.servers.set(server.name, client);
    }
    for (const gone of before.values()) void gone.close().catch(() => {});
    this.skipped = resolved.skipped.filter((server) => !isOnDemand(server));
    this.configWarnings = resolved.warnings;
    const rank = new Map<string, number>();
    entries.forEach((entry, index) => {
      if (typeof entry?.name === "string" && !rank.has(entry.name)) rank.set(entry.name, index);
    });
    this.order = [...this.servers.keys(), ...this.skipped.map((s) => s.name)].sort(
      (a, b) => rank.get(a)! - rank.get(b)!,
    );
    const onDemand = [
      ...[...this.servers.values()].filter((server) => isOnDemand(server.settings)),
      ...resolved.skipped.filter(isOnDemand),
    ].sort((a, b) => rank.get(a.name)! - rank.get(b.name)!);
    const direct = this.order.filter((name) => !onDemand.some((server) => server.name === name));
    this.gateway = onDemand.length > 0 ? new McpGateway(onDemand, direct, this.catalogs) : null;
  }

  /**
   * Resolves an executable wrapper by tool name; connects first if discovery has not
   * run yet (executeTool can arrive without a prior listTools on embedder-driven runs).
   * Non-MCP names resolve to undefined without triggering a connect. The arguments are read
   * for `mcp_call` alone, which runs under the limits of the server they name.
   */
  async resolveTool(name: string, argumentsJson = ""): Promise<BuiltinTool | undefined> {
    const gateway = this.gateway?.tool(name, argumentsJson);
    if (gateway !== undefined) return gateway;
    if (!name.startsWith(MCP_TOOL_PREFIX)) return undefined;
    await this.ensure();
    return this.byName.get(name)?.tool;
  }

  /** What to tell the model about a tool name nothing answers to; undefined when there is nothing to add. */
  unknownToolHint(name: string): string | undefined {
    return this.gateway?.directNameHint(name);
  }

  /** Permission of a discovered MCP tool or a gateway tool (undefined before discovery or for unknown names). */
  toolPermission(name: string): ToolPermission | undefined {
    return (
      this.byName.get(name)?.tool.definition.permission ??
      this.gateway?.tool(name, "{}")?.definition.permission
    );
  }

  /** The server and tool behind a full tool name (undefined before discovery or for unknown names). */
  toolTarget(name: string): ApprovalTarget | undefined {
    return this.byName.get(name)?.target;
  }

  /**
   * An `mcp_call` judged by what it runs: the permission of its target, read from the connected
   * server. Null for a call that is no `mcp_call`. With its id, the call is refused later should
   * the server have come to call the tool a writing one meanwhile.
   */
  gatewayCallFacts(
    name: string,
    argumentsJson: string,
    toolCallId?: string,
  ): Promise<{ permission: ToolPermission; target?: ApprovalTarget }> | null {
    const { gateway } = this;
    if (gateway === null || name !== MCP_CALL_NAME) return null;
    const target = gateway.target(argumentsJson);
    return gateway.permissionOf(argumentsJson, toolCallId).then((permission) => ({
      permission,
      ...(target !== undefined ? { target } : {}),
    }));
  }

  /** An `mcp_call` under the name and arguments of the tool it runs; undefined for any other call, and for one that names no tool. */
  asDirectCall(
    name: string,
    argumentsJson: string,
  ): { name: string; arguments: string } | undefined {
    return name === MCP_CALL_NAME ? this.gateway?.asDirectCall(argumentsJson) : undefined;
  }

  /** Closes every client (stdio child processes included), for good. Idempotent. */
  async close(): Promise<void> {
    this.closed = true;
    await Promise.allSettled([...this.servers.values()].map((server) => server.close()));
  }

  /** Fire-and-forget close for Environment's synchronous dispose(). */
  closeQuietly(): void {
    void this.close().catch(() => {});
  }

  private ensure(): Promise<void> {
    if (this.phase === null) {
      const abort = new AbortController();
      const pending = [...this.servers.values()].filter(
        (server) => !server.connected && !isOnDemand(server.settings),
      );
      this.connecting = true;
      this.phase = { abort, done: this.connectAll(pending, abort.signal) };
    }
    return this.phase.done;
  }

  /**
   * Cancels the in-flight connect phase (a user abort mid-connect). It gives up its own wait
   * alone: an attempt somebody else waits for goes on, one nobody waits for ends, and a server
   * already connected stays so. The next listTools() opens a phase for those still missing. A
   * no-op when no phase is in flight (an already-connected provider keeps its toolset).
   */
  cancelConnect(): void {
    if (this.phase === null || !this.connecting) return;
    const { abort } = this.phase;
    this.phase = null;
    this.connecting = false;
    this.results = [];
    abort.abort();
    this.publish();
  }

  private async connectAll(pending: McpServerClient[], signal: AbortSignal): Promise<void> {
    for (const warning of this.configWarnings) this.host.warn(warning);
    const outcomes = await Promise.all(pending.map((server) => this.connectOne(server, signal)));
    if (signal.aborted) throw new Error("MCP connect cancelled");
    this.connecting = false;
    this.publish();
    this.results = [
      ...outcomes.map((outcome) =>
        outcome.status === "completed"
          ? // What actually joined the toolset (duplicates and LLM-unusable names are
            // skipped), keeping the count consistent with tool_list_ready.
            { ...outcome, tools: this.toolCount(outcome.server) }
          : outcome,
      ),
      ...this.skipped.map((server) => this.skippedResult(server)),
    ].sort((a, b) => this.order.indexOf(a.server) - this.order.indexOf(b.server));
  }

  /** One server's outcome (status + wall time, feeding the mcp_connect_end event); a failure is also printed. */
  private async connectOne(
    server: McpServerClient,
    signal: AbortSignal,
  ): Promise<McpServerConnectResult> {
    const startedAt = performance.now();
    const result = {
      server: server.name,
      transport: server.settings.transport.kind,
    };
    const duration = () => ({ duration_ms: Math.round(performance.now() - startedAt) });
    try {
      await server.connect(signal);
      return { ...result, status: "completed", ...duration() };
    } catch (err) {
      if (signal.aborted) return { ...result, status: "aborted", ...duration() };
      const message = describeError(err);
      this.host.warn(`MCP server "${server.name}" unavailable: ${message}`);
      return {
        ...result,
        status: "fatal",
        ...duration(),
        error_code: err instanceof McpConnectError ? err.code : "connect_failed",
        error_message: message,
      };
    }
  }

  /** A skipped server is a failed result of every phase, with its reason — key names only — and no time spent: nothing was contacted. */
  private skippedResult({ name, transport, skip }: SkippedMCPServer): McpServerConnectResult {
    const message = mcpSkipMessage(skip);
    this.host.warn(`MCP server "${name}" skipped: ${message}`);
    return {
      server: name,
      transport,
      status: "fatal",
      duration_ms: 0,
      error_code: skip.reason === "needs_setup" ? "mcp_needs_setup" : "mcp_sign_in_required",
      error_message: message,
    };
  }

  private toolCount(server: string): number {
    return [...this.byName.values()].filter(({ target }) => target.server === server).length;
  }

  /** Takes the connected servers' tools as they are now into the model's list, in config order. */
  private publish(): void {
    this.byName.clear();
    this.defs = [];
    for (const server of this.servers.values()) {
      if (!server.connected || isOnDemand(server.settings)) continue;
      for (const { listed, tool } of directTools(server, (message) => this.warnOnce(message))) {
        this.byName.set(tool.name, { tool, target: { server: server.name, tool: listed.name } });
        const { name, description, parameters } = tool.definition;
        this.defs.push({
          name,
          description,
          ...(parameters !== undefined ? { parameters } : {}),
        });
      }
    }
  }

  /** The list is built at every context; what is wrong with a server's tools is said once. */
  private warnOnce(message: string): void {
    if (this.warned.has(message)) return;
    this.warned.add(message);
    this.host.warn(message);
  }
}
