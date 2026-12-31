/**
 * Opens one connection to an MCP server and reads its tools.
 *
 * Two protocol families are in use: the `initialize` handshake, and revision 2026-07-28, which
 * has none. A server is first asked the way every server so far expects, since one that ignores
 * what comes before `initialize` would use up its whole connect budget. Only one that answers
 * and refuses is asked the new way: a local server in the same process, see `StdioTransport`.
 */
import { Client } from "@modelcontextprotocol/client";
import type { Tool, Transport } from "@modelcontextprotocol/client";
import { VERSION } from "../../internal/version.js";
import { initializeRefused } from "./errors.js";
import { StdioTransport, type OpenedTransport } from "./transport.js";

export interface McpConnection {
  client: Client;
  transport: Transport;
  /** As of the connect, or of the server's last `tools/list_changed`. */
  tools: Tool[];
  /** How many calls are on their way over it. */
  calls: number;
}

export interface OpenConnectionOptions {
  createTransport(): OpenedTransport;
  /** One budget covers handshake and discovery (ms): the SDK's own timeout is per request. */
  timeoutMs: number;
  signal: AbortSignal;
}

export async function openConnection(options: OpenConnectionOptions): Promise<McpConnection> {
  const { createTransport, timeoutMs, signal } = options;
  const deadline = performance.now() + timeoutMs;
  const request = () => ({
    timeout: Math.max(1, Math.ceil(deadline - performance.now())),
    signal,
  });

  const attempt = async (
    { transport, stderrTail }: OpenedTransport,
    mode: "legacy" | "auto",
  ): Promise<McpConnection> => {
    const client = new Client(
      { name: "penguin-harness", version: VERSION },
      {
        versionNegotiation: { mode },
        // A tool that asks for input fails with a reason; nobody could answer.
        inputRequired: { autoFulfill: false },
        // The SDK reads the list again; one that can't be read leaves the one we have.
        listChanged: {
          tools: {
            onChanged: (_err, tools) => void (connection.tools = tools ?? connection.tools),
          },
        },
      },
    );
    const connection: McpConnection = { client, transport, tools: [], calls: 0 };
    // The SDK would hold the connect until the server confirms the subscription to its list
    // changes, and one that never does would not connect at all.
    const listen = client.listen.bind(client);
    client.listen = async (...args) => void listen(...args).catch(() => {}) as never;
    try {
      await client.connect(transport, request());
      connection.tools = (await client.listTools(undefined, request())).tools;
      return connection;
    } catch (err) {
      await client.close().catch(() => {});
      await transport.close().catch(() => {});
      const tail = stderrTail();
      if (tail !== "" && !signal.aborted && err instanceof Error) {
        err.message = `${err.message}; server stderr: ${tail}`;
      }
      throw err;
    }
  };

  const first = createTransport();
  const local = first.transport instanceof StdioTransport ? first.transport : null;
  let refused: unknown;
  try {
    if (local) local.held = true;
    return await attempt(first, "legacy");
  } catch (err) {
    refused = err;
  } finally {
    if (local) local.held = false;
  }
  if (signal.aborted || !initializeRefused(refused)) {
    await first.transport.close().catch(() => {});
    throw refused;
  }
  return await attempt(local ? first : createTransport(), "auto").catch(() => {
    // Not a matter of the revision, then: the first answer is the one that says what is wrong.
    throw refused;
  });
}
