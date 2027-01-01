/**
 * McpServerClient — one configured MCP server over the life of a Session: whether it is
 * connected, the tools it offers now, and calls to them.
 *
 * It connects when somebody first needs it, and everybody who asks meanwhile waits for the same
 * attempt. A server that goes away — its process ends, its stream breaks, it forgets the
 * session — is connected again by the next call or the next context, never in the background.
 *
 * A call that was sent is not sent again, since the server may have acted on it. The one
 * exception is a request the server certainly did not run (see `wasNotRun`).
 */
import { InsufficientScopeError, SseError } from "@modelcontextprotocol/client";
import type { CallToolResult, Client, Tool } from "@modelcontextprotocol/client";
import { raceAbort } from "../../internal/race-abort.js";
import type { McpAuthResolver, McpServerAuth } from "./auth.js";
import { sendsAuthorization, type ResolvedMCPServer } from "./config.js";
import { openConnection, type McpConnection } from "./connection.js";
import {
  asksForInput,
  connectionClosed,
  refusedSession,
  wantsSignIn,
  wasNotRun,
} from "./errors.js";
import { describeError, redact, redactError, vaultValues, type GivenValue } from "./redaction.js";
import { createTransport, type McpSpawnOptions } from "./transport.js";

/**
 * Largest delay setTimeout can represent (~24.8 days): used as the SDK per-request timeout
 * so it never fires before Environment's own tool timeout, which is the single authority
 * (it aborts the shared signal; a larger value would overflow to an immediate fire).
 */
const MAX_SDK_TIMEOUT_MS = 2_147_483_647;

export interface McpServerHost {
  spawn: McpSpawnOptions;
  /** Absent = the host offers no sign-in. */
  auth?: McpAuthResolver;
  warn(message: string): void;
}

/** Why a server is not connected, in words that hold none of the values it was given. */
export class McpConnectError extends Error {
  override name = "McpConnectError";
  constructor(
    message: string,
    readonly code: "connect_failed" | "mcp_sign_in_required",
  ) {
    super(message);
  }
}

export class McpServerClient {
  private live: McpConnection | null = null;
  private attempt: Promise<McpConnection> | null = null;
  /** Every client not closed yet. One whose session the server forgot closes after its last call. */
  private readonly open = new Set<Client>();
  private readonly ended = new AbortController();
  private vault: readonly GivenValue[];
  /** The sign-in the server is used with, and every access token it was sent. */
  private auth: McpServerAuth | null = null;
  private readonly tokens = new Set<string>();

  constructor(
    /** The entry as the running context configures it. */
    public settings: ResolvedMCPServer,
    vault: Readonly<Record<string, string>>,
    private readonly host: McpServerHost,
  ) {
    this.vault = vaultValues(settings.vaultKeys ?? [], vault);
  }

  /** The vault values and access tokens the server was given, for cleaning its answers. */
  get given(): readonly GivenValue[] {
    return [
      ...this.vault,
      ...[...this.tokens].map((value) => ({ value, shown: "[access token]" })),
    ];
  }

  get name(): string {
    return this.settings.name;
  }

  get connected(): boolean {
    return this.live !== null;
  }

  /** The tools the connected server offers now, in its order, without those the entry turns off. */
  get tools(): readonly Tool[] {
    const off = this.settings.disabledTools ?? [];
    return (this.live?.tools ?? []).filter((tool) => !off.includes(tool.name));
  }

  /**
   * Takes over the entry of a new context, or answers false when it reaches another server: its
   * transport differs, vault values included. A permission, a limit or a timeout is read at the
   * next use and closes nothing.
   */
  configure(server: ResolvedMCPServer, vault: Readonly<Record<string, string>>): boolean {
    if (JSON.stringify(server.transport) !== JSON.stringify(this.settings.transport)) return false;
    this.settings = server;
    this.vault = vaultValues(server.vaultKeys ?? [], vault);
    this.followSignIn();
    return true;
  }

  /**
   * Gives up a connection that was opened under another sign-in than the server has now: the next
   * use connects anew, and what the earlier account was offered is not shown to this one.
   */
  private followSignIn(): void {
    if (this.attempt !== null) return;
    const auth = this.askAuth();
    if (auth?.identity === this.auth?.identity) return;
    this.auth = auth;
    const before = this.live;
    this.live = null;
    if (before !== null) this.closeIfDone(before);
  }

  private askAuth(): McpServerAuth | null {
    const { name, transport, issuer } = this.settings;
    if (this.host.auth === undefined || transport.kind === "stdio") return null;
    if (sendsAuthorization(transport.headers)) return null;
    const auth = this.host.auth({
      name,
      url: transport.url,
      ...(issuer !== undefined ? { issuer } : {}),
    });
    return {
      identity: auth.identity,
      token: async () => {
        const token = await auth.token();
        if (token !== undefined) this.tokens.add(token);
        return token;
      },
      onUnauthorized: (refused) => auth.onUnauthorized(refused),
      onInsufficientScope: (scope) => auth.onInsufficientScope(scope),
    };
  }

  /**
   * Connects unless connected. Rejects with an {@link McpConnectError}, or with the signal's
   * reason: that gives up the waiting alone, and whoever asks next finds the attempt further on.
   */
  async connect(signal?: AbortSignal): Promise<McpConnection> {
    signal?.throwIfAborted();
    this.followSignIn();
    if (this.live) return this.live;
    this.attempt ??= this.begin().finally(() => (this.attempt = null));
    const connected = await raceAbort(this.attempt, signal);
    if (connected === "aborted") throw signal!.reason;
    return connected.value;
  }

  private async begin(): Promise<McpConnection> {
    const { signal } = this.ended;
    let connection: McpConnection;
    try {
      signal.throwIfAborted();
      connection = await openConnection({
        timeoutMs: this.settings.connectTimeoutMs,
        signal,
        createTransport: () => createTransport(this.settings, this.host.spawn, this.auth),
      });
    } catch (err) {
      throw this.connectError(err);
    }
    const { client } = connection;
    client.onclose = () => {
      this.open.delete(client);
      if (this.live !== connection) return;
      this.live = null;
      this.host.warn(
        `MCP server "${this.name}" closed its connection; it is connected again when it is next used.`,
      );
    };
    client.onerror = (error) => {
      // The stream of the legacy transport is its session: once it breaks, the server answers
      // to nobody, whatever a reconnected stream says.
      if (error instanceof SseError) void client.close().catch(() => {});
    };
    this.open.add(client);
    this.live = connection;
    return connection;
  }

  private connectError(err: unknown): McpConnectError {
    const detail = redact(describeError(this.lacksScope(err) ?? err), this.given);
    const { transport } = this.settings;
    // An entry with a credential of its own is refused for that one: a sign-in wouldn't help.
    if (
      !wantsSignIn(err) ||
      (transport.kind !== "stdio" && sendsAuthorization(transport.headers))
    ) {
      return new McpConnectError(detail, "connect_failed");
    }
    return new McpConnectError(
      this.auth !== null ? detail : `requires a sign-in, which this host does not offer: ${detail}`,
      "mcp_sign_in_required",
    );
  }

  /** Tells the host which access the sign-in lacks, and says so; undefined for any other failure. */
  private lacksScope(err: unknown): Error | undefined {
    if (!(err instanceof InsufficientScopeError)) return undefined;
    const { requiredScope } = err;
    this.auth?.onInsufficientScope(requiredScope);
    return new Error(
      `The sign-in to MCP server "${this.name}" lacks a permission this needs${requiredScope !== undefined ? ` (${requiredScope})` : ""}. The Project owner can grant it in the Agent's settings.`,
    );
  }

  /**
   * Calls a tool, connecting first when the server is away. Rejects with the signal's error on
   * an abort, otherwise with a message for the model that holds none of the given values.
   * `accept` sees the tool as the connection lists it right before each sending, a second one
   * over a new connection included, and throws to keep the call back.
   */
  async call(
    tool: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
    accept?: (tool: Tool | undefined) => void,
  ): Promise<CallToolResult> {
    const connection = await this.connectForCall(signal);
    try {
      return await this.send(connection, tool, args, signal, accept);
    } catch (err) {
      const { sessionId } = connection.transport;
      const again = signal?.aborted !== true && wasNotRun(err, sessionId);
      const gone = again || refusedSession(err, sessionId);
      if (gone && this.live === connection) this.live = null;
      this.closeIfDone(connection);
      if (!again) throw this.callError(err, signal);
    }
    const next = await this.connectForCall(signal);
    return await this.send(next, tool, args, signal, accept).catch((err: unknown) => {
      throw this.callError(err, signal);
    });
  }

  /** {@link connect} for a call: the reason of a failure says that the tool was not run. */
  async connectForCall(signal?: AbortSignal): Promise<McpConnection> {
    try {
      return await this.connect(signal);
    } catch (err) {
      if (!(err instanceof McpConnectError)) throw err;
      throw new Error(
        `MCP server "${this.name}" is unavailable, so the tool was not run: ${err.message}`,
      );
    }
  }

  private closeIfDone(connection: McpConnection): void {
    if (this.live === connection || connection.calls > 0) return;
    void connection.client.close().catch(() => {});
  }

  private async send(
    connection: McpConnection,
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal | undefined,
    accept: ((tool: Tool | undefined) => void) | undefined,
  ): Promise<CallToolResult> {
    const tool = connection.tools.find((listed) => listed.name === name);
    accept?.(tool);
    connection.calls += 1;
    try {
      return await connection.client.callTool(
        { name, arguments: args },
        {
          // A call whose HTTP answer breaks off waits for it, too: https://github.com/modelcontextprotocol/typescript-sdk/issues/2739
          timeout: MAX_SDK_TIMEOUT_MS,
          ...(signal ? { signal } : {}),
          // Without the output schema the SDK returns every result: it would throw away one that
          // breaks the schema, although the tool has run.
          ...(tool ? { toolDefinition: { ...tool, outputSchema: undefined } } : {}),
        },
      );
    } finally {
      connection.calls -= 1;
      this.closeIfDone(connection);
    }
  }

  private callError(err: unknown, signal: AbortSignal | undefined): unknown {
    if (signal?.aborted) return redactError(err, this.given);
    if (connectionClosed(err)) {
      return new Error(
        `MCP server "${this.name}" closed its connection during the call. The call was not sent again: it may have taken effect.`,
      );
    }
    if (asksForInput(err)) {
      return new Error(
        "This tool asks for input during the call, from the user or the model (MCP elicitation or sampling), which PenguinHarness doesn't support. The call was not completed.",
      );
    }
    if (wantsSignIn(err)) return this.connectError(err);
    return redactError(this.lacksScope(err) ?? err, this.given);
  }

  /** Ends everything for good: child process, calls on their way, an attempt to connect. Idempotent. */
  async close(): Promise<void> {
    this.ended.abort();
    this.live = null;
    await Promise.all([...this.open].map((client) => client.close()));
  }
}
