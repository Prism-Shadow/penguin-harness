/**
 * Opens one connection to an MCP server and reads its tools.
 *
 * Two protocol families are in use: the `initialize` handshake, and revision 2026-07-28, which
 * has none. A server is first asked the way every server so far expects; only one that answers
 * and refuses `initialize` is asked the new way. The other order would cost what works today: a
 * stdio server would be started twice at every connect, one that ignores what comes before
 * `initialize` would use up its whole connect budget, and one that holds a lock would find its
 * own first process in the way. What a server turned out to speak is remembered for the life of
 * this process, so later connects ask once.
 */
import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/client";
import type { DiscoverResult, Tool, Transport } from "@modelcontextprotocol/client";
import { VERSION } from "../../internal/version.js";
import { initializeRefused, mayPass } from "./errors.js";
import type { OpenedTransport } from "./transport.js";

/** Pages of `tools/list` read before the server is taken for one that never ends. */
const LIST_MAX_PAGES = 100;

/** Pause before the one retry of `tools/list` after an answer that may pass. */
const LIST_RETRY_DELAY_MS = 250;

/** Servers remembered as speaking revision 2026-07-28; the oldest leaves when it is full. */
const MODERN_LIMIT = 256;
const modern = new Map<string, DiscoverResult>();

export interface McpConnection {
  client: Client;
  transport: Transport;
  tools: Tool[];
  /** Whose it is: {@link OpenConnectionOptions.identity}. */
  identity: string;
}

export interface OpenConnectionOptions {
  /** What makes this the same server; hashed, since it can hold vault values. */
  identity: string;
  createTransport(): OpenedTransport;
  /** Called with every client before it connects, to attach handlers. */
  prepare(client: Client): void;
  /** One budget covers handshake and discovery (ms): the SDK's own timeout is per request. */
  timeoutMs: number;
  signal: AbortSignal;
}

export async function openConnection(options: OpenConnectionOptions): Promise<McpConnection> {
  const deadline = performance.now() + options.timeoutMs;
  const request = () => ({
    timeout: Math.max(1, Math.ceil(deadline - performance.now())),
    signal: options.signal,
  });

  type How = "initialize" | "discover" | { known: DiscoverResult };
  const attempt = async (how: How): Promise<McpConnection> => {
    const { transport, stderrTail } = options.createTransport();
    const client = new Client(
      { name: "penguin-harness", version: VERSION },
      {
        listMaxPages: LIST_MAX_PAGES,
        // A tool that asks for input fails with a reason; nobody could answer.
        inputRequired: { autoFulfill: false },
        ...(how === "discover" ? { versionNegotiation: { mode: "auto" as const } } : {}),
      },
    );
    options.prepare(client);
    try {
      await client.connect(transport, {
        ...request(),
        ...(typeof how === "object"
          ? { prior: { kind: "modern" as const, discover: how.known } }
          : {}),
      });
      const tools = await listTools(client, request);
      return { client, transport, tools, identity: options.identity };
    } catch (err) {
      await client.close().catch(() => {});
      await transport.close().catch(() => {});
      const tail = stderrTail();
      if (tail !== "" && !options.signal.aborted && err instanceof Error) {
        err.message = `${err.message}; server stderr: ${tail}`;
      }
      throw err;
    }
  };

  const key = createHash("sha256").update(options.identity).digest("hex");
  const known = modern.get(key);
  if (known) {
    try {
      return await attempt({ known });
    } catch {
      // Another server may answer at this address now: ask from the start.
      modern.delete(key);
      options.signal.throwIfAborted();
    }
  }
  try {
    return await attempt("initialize");
  } catch (refused) {
    if (options.signal.aborted || !initializeRefused(refused)) throw refused;
    let connection: McpConnection;
    try {
      connection = await attempt("discover");
    } catch {
      // Not a matter of the revision: the first answer is the one that says what is wrong.
      throw refused;
    }
    const discover = connection.client.getDiscoverResult();
    if (discover) {
      if (modern.size >= MODERN_LIMIT) modern.delete(modern.keys().next().value!);
      modern.set(key, discover);
    }
    return connection;
  }
}

/** The server's tools; asked once more after an answer that may pass, since a list changes nothing. */
export async function listTools(
  client: Client,
  request: () => { timeout: number; signal: AbortSignal },
): Promise<Tool[]> {
  const list = async () => {
    const { tools } = await client.listTools(undefined, { ...request(), cacheMode: "refresh" });
    return tools;
  };
  try {
    return await list();
  } catch (err) {
    if (!mayPass(err)) throw err;
    await new Promise((resolve) => setTimeout(resolve, LIST_RETRY_DELAY_MS));
    request().signal.throwIfAborted();
    return await list();
  }
}
