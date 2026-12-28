/**
 * McpServerClient — one configured MCP server over the life of a Session: whether it is
 * connected, the tools it offers now, and calls to them.
 *
 * It connects when somebody first needs it. Everybody who asks meanwhile waits for the same
 * attempt; it is given up only when the last of them is. A server that goes away — its process
 * ends, its stream breaks, it forgets the session — is connected again by the next call or the
 * next context, never in the background.
 *
 * A call that was sent is not sent again, since the server may have acted on it. The one
 * exception is a request the server certainly did not run (see `wasNotRun`), and that only while
 * the same person is signed in.
 *
 * A connection belongs to the credential it was opened with. Before each use, and with each
 * request, the host is asked who is signed in; when that is somebody else, or nobody any more, the
 * connection sends nothing more, its tools are forgotten and the next one is opened anew.
 */
import { createHash } from "node:crypto";
import { SdkErrorCode, SdkError, SseError } from "@modelcontextprotocol/client";
import type { CallToolResult, Client, Tool } from "@modelcontextprotocol/client";
import {
  SIGN_IN_CHANGED,
  type McpAuthChallenge,
  type McpAuthResolver,
  type McpServerAuth,
} from "./auth.js";
import type { ResolvedMCPServer } from "./config.js";
import { listTools, openConnection, type McpConnection } from "./connection.js";
import {
  connectionClosed,
  explainCallError,
  refusedSession,
  signInChanged,
  wantsSignIn,
  wasNotRun,
} from "./errors.js";
import {
  describeError,
  redact,
  redactError,
  redactResult,
  redactSchema,
  vaultValues,
  type GivenValue,
} from "./redaction.js";
import { createTransport, type McpSpawnOptions } from "./transport.js";

/**
 * Largest delay setTimeout can represent (~24.8 days): used as the SDK per-request timeout
 * so it never fires before Environment's own tool timeout, which is the single authority
 * (it aborts the shared signal; a larger value would overflow to an immediate fire).
 */
const MAX_SDK_TIMEOUT_MS = 2_147_483_647;

/** Budget of reading the tool list again after the server said it changed (ms). */
const REFRESH_TIMEOUT_MS = 30_000;

export interface McpServerHost {
  spawn: McpSpawnOptions;
  /** See {@link McpAuthResolver}; absent = no server can sign in. */
  auth?: McpAuthResolver;
  warn(message: string): void;
  /** The server's tools were read, at a connect or because it announced others. */
  onTools?(server: McpServerClient): void;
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

/** A connect in progress and how many wait for it. */
interface Attempt {
  promise: Promise<McpConnection>;
  abort: AbortController;
  waiting: number;
}

export class McpServerClient {
  private server: ResolvedMCPServer;
  private auth: McpServerAuth | null = null;
  private identity: string;
  private vault: GivenValue[] = [];
  /** Access tokens this connection was handed, so an answer that repeats one is cleaned of it. */
  private readonly tokens = new Set<string>();
  private live: McpConnection | null = null;
  /** Calls on their way, by the connection they were sent over; one taken out of use closes when its last has settled. */
  private readonly running = new Map<McpConnection, number>();
  /** Connections out of use that still carry calls. */
  private readonly retired = new Set<McpConnection>();
  private attempt: Attempt | null = null;
  private catalog: readonly Tool[] = [];
  /** The connection whose tool list is being read again, and whether it changed once more meanwhile. */
  private refreshing: { connection: McpConnection; again: boolean } | null = null;
  private refused: McpAuthChallenge | null = null;
  /** Why a connection was lost, where that is known. */
  private readonly losses = new WeakMap<McpConnection, string>();
  private closed = false;

  constructor(
    server: ResolvedMCPServer,
    vault: Readonly<Record<string, string>>,
    private readonly host: McpServerHost,
  ) {
    this.server = server;
    this.identity = this.adopt(server, vault);
  }

  get name(): string {
    return this.server.name;
  }

  /** The entry as the running context configures it. */
  get settings(): ResolvedMCPServer {
    return this.server;
  }

  get connected(): boolean {
    return this.live !== null;
  }

  /**
   * The tools the server offers now, in its order: as of the last connect or the last
   * `tools/list_changed`. Kept while the server is away; empty before the first connect.
   */
  get tools(): readonly Tool[] {
    return this.catalog;
  }

  /** The identity of the connection as a hash: it holds the values the server is given. */
  get fingerprint(): string {
    return createHash("sha256").update(this.identity).digest("hex");
  }

  /** The server's last refusal of the credential, until a connect or a call goes through. */
  get challenge(): McpAuthChallenge | null {
    return this.refused;
  }

  /**
   * Applies the entry of a new context. The connection stays while the server is the same one
   * — its transport and its credential; a permission, a limit or a timeout is read at the next
   * use and closes nothing.
   */
  configure(server: ResolvedMCPServer, vault: Readonly<Record<string, string>>): void {
    const identity = this.adopt(server, vault);
    if (identity === this.identity) return;
    this.identity = identity;
    this.catalog = [];
    this.tokens.clear();
    this.disconnect();
  }

  /**
   * Goes over to the credential the server has now, where somebody signed in or out since it was
   * last used; true when it is another one. What the server said to the old one is
   * forgotten, and the next use connects anew. Calls on their way keep their connection, but it
   * gets no token any more: one whose result has to be fetched with another request fails.
   */
  followCredential(): boolean {
    const auth = this.resolveAuth(this.server);
    const identity = identityOf(this.server, auth);
    if (identity === this.identity) return false;
    this.auth = auth;
    this.identity = identity;
    this.catalog = [];
    if (this.live !== null) this.retire(this.live);
    return true;
  }

  /** Takes over an entry's settings and answers the identity of its connection. */
  private adopt(server: ResolvedMCPServer, vault: Readonly<Record<string, string>>): string {
    this.server = server;
    this.vault = vaultValues(server.vaultKeys ?? [], vault);
    this.auth = this.resolveAuth(server);
    return identityOf(server, this.auth);
  }

  /** What the host answers for the server now. */
  private askAuth(server: ResolvedMCPServer): McpServerAuth | null {
    if (server.transport.kind === "stdio" || sendsAuthorization(server)) return null;
    const { name, issuer, transport } = server;
    const asked = { name, url: transport.url, ...(issuer !== undefined ? { issuer } : {}) };
    return this.host.auth?.(asked) ?? null;
  }

  private resolveAuth(server: ResolvedMCPServer): McpServerAuth | null {
    const auth = this.askAuth(server);
    if (auth === null) return null;
    const identity = identityOf(server, auth);
    const stillThis = () => {
      if (this.holds(identity)) return;
      const error = new Error("the sign-in to the server changed");
      throw Object.assign(error, { code: SIGN_IN_CHANGED });
    };
    return {
      ...(auth.identity !== undefined ? { identity: auth.identity } : {}),
      token: async () => {
        const token = await auth.token();
        if (token !== undefined) this.tokens.add(token);
        stillThis();
        return token;
      },
      onUnauthorized: async (challenge, refused) => {
        stillThis();
        await auth.onUnauthorized(challenge, refused);
        stillThis();
      },
      onInsufficientScope: (challenge) => {
        if (this.holds(identity)) auth.onInsufficientScope?.(challenge);
      },
      secrets: () => auth.secrets?.() ?? [],
    };
  }

  /** Whether a connection of this identity would still be opened as the same one. */
  private holds(identity: string): boolean {
    return identityOf(this.server, this.askAuth(this.server)) === identity;
  }

  /** A description from the server, without the values it was given. */
  withoutGiven(text: string): string {
    return redactResult(text, this.given());
  }

  /** A tool's input schema, its descriptions without the values the server was given (see {@link redactSchema}). */
  schemaWithoutGiven<T>(schema: T): T {
    return redactSchema(schema, this.given());
  }

  /**
   * Leaves out a tool that has a sign-in secret where nothing can replace it: in its name, or in
   * a value its arguments are checked against.
   */
  private withoutLeaks(tools: readonly Tool[]): readonly Tool[] {
    const secrets = this.signInSecrets();
    if (secrets.length === 0) return tools;
    return tools.filter((tool) => {
      const kept = JSON.stringify([tool.name, redactSchema(tool.inputSchema, secrets)]);
      return redactResult(kept, secrets) === kept;
    });
  }

  /** What the server was given, for cleaning its answers. */
  private given(): GivenValue[] {
    return [...this.vault, ...this.signInSecrets()];
  }

  private signInSecrets(): GivenValue[] {
    const tokens = [...this.tokens].map((value) => ({ value, shown: "[access token]" }));
    const others = (this.auth?.secrets?.() ?? [])
      .filter((value) => !this.tokens.has(value))
      .map((value) => ({ value, shown: "[sign-in secret]" }));
    return [...tokens, ...others];
  }

  /**
   * Connects unless connected, together with everybody else who is waiting for it. Rejects
   * with an {@link McpConnectError}, or with the signal's reason when `signal` gives up.
   */
  async connect(signal?: AbortSignal): Promise<void> {
    await this.connection(signal);
  }

  private connection(signal?: AbortSignal): Promise<McpConnection> {
    if (this.closed) return Promise.reject(new Error(`MCP server "${this.name}" is closed`));
    if (signal?.aborted) return Promise.reject(signal.reason);
    this.followCredential();
    if (this.live) return Promise.resolve(this.live);
    const attempt = (this.attempt ??= this.begin());
    attempt.waiting += 1;
    return new Promise((resolve, reject) => {
      const giveUp = () => {
        attempt.waiting -= 1;
        if (attempt.waiting === 0) this.abandon(attempt);
        reject(signal!.reason);
      };
      signal?.addEventListener("abort", giveUp, { once: true });
      attempt.promise
        .finally(() => signal?.removeEventListener("abort", giveUp))
        .then(resolve, reject);
    });
  }

  private begin(): Attempt {
    const abort = new AbortController();
    const attempt: Attempt = { promise: this.open(abort.signal), abort, waiting: 0 };
    const done = () => {
      if (this.attempt === attempt) this.attempt = null;
    };
    attempt.promise.then(done, done);
    return attempt;
  }

  private abandon(attempt: Attempt): void {
    if (this.attempt === attempt) this.attempt = null;
    attempt.abort.abort();
  }

  private async open(signal: AbortSignal): Promise<McpConnection> {
    this.followCredential();
    const { server, auth, identity } = this;
    // Written by the handlers below, which run while and after the connection opens.
    const seen: { client?: Client; open?: McpConnection; oversize?: Error } = {};
    let closedEarly = false;
    let changedEarly = false;
    let connection: McpConnection;
    this.refused = null;
    try {
      connection = await openConnection({
        identity,
        timeoutMs: server.connectTimeoutMs,
        signal,
        createTransport: () =>
          createTransport(server, {
            ...this.host.spawn,
            ...(auth !== null ? { auth } : {}),
            onChallenge: (challenge) => {
              this.refused = challenge;
            },
            onOversize: (error) => {
              seen.oversize = error;
              void seen.client?.close().catch(() => {});
            },
          }),
        prepare: (client) => {
          seen.client = client;
          closedEarly = false;
          client.onclose = () => {
            if (seen.client !== client) return;
            if (seen.open) this.lost(seen.open, seen.oversize?.message);
            else closedEarly = true;
          };
          client.onerror = (error) => {
            if (/ReadBuffer exceeded/.test(error.message)) seen.oversize = error;
            // The stream of the legacy transport is its session: once it breaks, the server
            // answers to nobody, whatever a reconnected stream says.
            if (error instanceof SseError && seen.open) void client.close().catch(() => {});
          };
          client.setNotificationHandler("notifications/tools/list_changed", () => {
            if (seen.open) this.refresh(seen.open);
            else changedEarly = true;
          });
        },
      });
    } catch (err) {
      if (signal.aborted) throw err;
      if (!this.holds(identity)) return this.open(signal);
      throw this.connectError(err);
    }
    if (!signal.aborted && !this.closed && !this.holds(identity)) {
      // Signed in or out meanwhile: this connection is of no use any more.
      await connection.client.close().catch(() => {});
      return this.open(signal);
    }
    if (signal.aborted || this.closed || closedEarly) {
      await connection.client.close().catch(() => {});
      signal.throwIfAborted();
      throw this.connectError(new Error("the server closed the connection"));
    }
    this.refused = null;
    this.catalog = this.withoutLeaks(connection.tools);
    this.live = connection;
    seen.open = connection;
    this.host.onTools?.(this);
    if (changedEarly) this.refresh(connection);
    this.follow(connection);
    return connection;
  }

  private connectError(err: unknown): McpConnectError {
    const detail = redact(describeError(err), this.given());
    // An entry with a credential of its own is refused for that one: a sign-in wouldn't help.
    if (!wantsSignIn(err) || sendsAuthorization(this.server)) {
      return new McpConnectError(detail, "connect_failed");
    }
    const support = this.host.auth ? "" : ", which this version does not support yet";
    return new McpConnectError(`requires a sign-in${support}: ${detail}`, "mcp_sign_in_required");
  }

  /** Asks a server of revision 2026-07-28 to announce changes of its tool list; older ones do unasked. */
  private follow({ client }: McpConnection): void {
    if (client.getProtocolEra() !== "modern") return;
    if (client.getServerCapabilities()?.tools?.listChanged !== true) return;
    // In the background and at the server's leisure: without it the list is as of the connect.
    client.listen({ toolsListChanged: true }).catch(() => {});
  }

  /** Reads the tool list again, one reading at a time: changes that arrive meanwhile share the next one. */
  private refresh(connection: McpConnection): void {
    if (this.refreshing?.connection === connection) {
      this.refreshing.again = true;
      return;
    }
    const reading = { connection, again: false };
    this.refreshing = reading;
    void (async () => {
      do {
        reading.again = false;
        const tools = await listTools(connection.client, () => ({
          timeout: REFRESH_TIMEOUT_MS,
          signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
        }));
        if (this.live !== connection || !this.holds(connection.identity)) break;
        this.catalog = this.withoutLeaks(tools);
        this.host.onTools?.(this);
      } while (reading.again && this.live === connection);
    })()
      // A list that can't be read leaves the one we have.
      .catch(() => {})
      .finally(() => {
        if (this.refreshing === reading) this.refreshing = null;
      });
  }

  /** The connection ended without us ending it. */
  private lost(connection: McpConnection, reason: string | undefined): void {
    if (reason !== undefined) this.losses.set(connection, reason);
    if (this.live !== connection) return;
    this.live = null;
    this.host.warn(
      `MCP server "${this.name}" closed its connection${this.whyLost(connection)}; it is connected again when it is next used.`,
    );
  }

  /** The reason of a loss as it follows the words "closed its connection". */
  private whyLost(connection: McpConnection): string {
    const reason = this.losses.get(connection);
    return reason !== undefined ? ` (${reason})` : "";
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
  ): Promise<{ result: CallToolResult; tool: Tool | undefined; given: GivenValue[] }> {
    const connection = await this.connectForCall(signal);
    let sent;
    try {
      sent = await this.send(connection, tool, args, signal, accept);
    } catch (err) {
      const { sessionId } = connection.transport;
      const isRefused = signInChanged(err) || wantsSignIn(err) || wasNotRun(err, sessionId);
      if (!signal?.aborted && isRefused && !this.holds(connection.identity)) {
        this.retire(connection);
        throw new Error(
          `The sign-in to MCP server "${this.name}" changed during the call, so it was not sent again. It may have taken effect: check before you repeat it.`,
        );
      }
      if (signal?.aborted || !wasNotRun(err, sessionId)) {
        if (refusedSession(err, sessionId)) this.retire(connection);
        throw this.callError(err, connection, signal);
      }
      this.retire(connection);
      const next = await this.connectForCall(signal);
      sent = await this.send(next, tool, args, signal, accept).catch((again: unknown) => {
        throw this.callError(again, next, signal);
      });
    }
    this.refused = null;
    return { ...sent, given: this.given() };
  }

  private async connectForCall(signal: AbortSignal | undefined): Promise<McpConnection> {
    try {
      return await this.connection(signal);
    } catch (err) {
      if (!(err instanceof McpConnectError)) throw err;
      throw new McpConnectError(
        `MCP server "${this.name}" is unavailable, so the tool was not run: ${err.message}`,
        err.code,
      );
    }
  }

  private async send(
    connection: McpConnection,
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal | undefined,
    accept: ((tool: Tool | undefined) => void) | undefined,
  ): Promise<{ result: CallToolResult; tool: Tool | undefined }> {
    const tool = this.catalog.find((candidate) => candidate.name === name);
    accept?.(tool);
    // Without the output schema the SDK returns every result: it would throw away one that
    // breaks it (see result.ts, which checks it).
    let definition: Tool | undefined;
    if (tool !== undefined) {
      const { outputSchema: _checkedByUs, ...rest } = tool;
      definition = rest;
    }
    this.running.set(connection, (this.running.get(connection) ?? 0) + 1);
    try {
      const result = await connection.client.callTool(
        { name, arguments: args },
        {
          timeout: MAX_SDK_TIMEOUT_MS,
          ...(signal ? { signal } : {}),
          ...(definition !== undefined ? { toolDefinition: definition } : {}),
        },
      );
      return { result, tool };
    } finally {
      this.settled(connection);
    }
  }

  private callError(
    err: unknown,
    connection: McpConnection,
    signal: AbortSignal | undefined,
  ): unknown {
    if (signal?.aborted) return redactError(err, this.given());
    if (connectionClosed(err)) {
      return new SdkError(
        SdkErrorCode.ConnectionClosed,
        `MCP server "${this.name}" closed its connection during the call${this.whyLost(connection)}. The call was not sent again: it may have taken effect.`,
      );
    }
    if (wantsSignIn(err)) return this.connectError(err);
    const explained = explainCallError(err);
    return explained !== undefined ? new Error(explained) : redactError(err, this.given());
  }

  /** Takes a connection out of use: the next call opens another, and those on their way keep this one. */
  private retire(connection: McpConnection): void {
    if (this.live === connection) this.live = null;
    if (this.running.has(connection)) this.retired.add(connection);
    else void connection.client.close().catch(() => {});
  }

  private settled(connection: McpConnection): void {
    const left = this.running.get(connection)! - 1;
    if (left > 0) return void this.running.set(connection, left);
    this.running.delete(connection);
    if (this.retired.delete(connection)) void connection.client.close().catch(() => {});
  }

  /** Every open connection, none of them in use any more. */
  private release(): McpConnection[] {
    if (this.attempt) this.abandon(this.attempt);
    const open = [...this.retired, ...(this.live ? [this.live] : [])];
    this.retired.clear();
    this.live = null;
    return open;
  }

  /** Ends the connection or the attempt at one, and the calls on their way with it; the next use connects anew. */
  disconnect(): void {
    for (const { client } of this.release()) void client.close().catch(() => {});
  }

  /** Ends everything for good, child process included. Idempotent. */
  async close(): Promise<void> {
    this.closed = true;
    await Promise.all(this.release().map(({ client }) => client.close()));
  }
}

/** What makes a connection this one: how the server is reached, and as whom. */
function identityOf(server: ResolvedMCPServer, auth: McpServerAuth | null): string {
  return JSON.stringify([server.transport, auth?.identity ?? null]);
}

/** Whether the entry sends an `Authorization` header of its own; then nobody signs in for it. */
function sendsAuthorization(server: ResolvedMCPServer): boolean {
  const { transport } = server;
  if (transport.kind === "stdio") return false;
  return Object.keys(transport.headers ?? {}).some((key) => key.toLowerCase() === "authorization");
}
