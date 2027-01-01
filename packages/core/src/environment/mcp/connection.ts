/** Opens one connection to an MCP server and reads its tools. */
import {
  Client,
  StreamableHTTPClientTransport,
  UnsupportedProtocolVersionError,
} from "@modelcontextprotocol/client";
import type { Tool, Transport } from "@modelcontextprotocol/client";
import { VERSION } from "../../internal/version.js";
import type { OpenedTransport } from "./transport.js";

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
  const { transport, stderrTail } = createTransport();
  const client = new Client(
    { name: "penguin-harness", version: VERSION },
    {
      // Over HTTP a server is first asked for protocol revision 2026-07-28. A local server isn't:
      // the SDK would start it twice for that.
      versionNegotiation: {
        mode: transport instanceof StreamableHTTPClientTransport ? "auto" : "legacy",
      },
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

  const limit = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
  // The SDK's first question over HTTP hears no signal.
  const stop = () => void transport.close().catch(() => {});
  limit.addEventListener("abort", stop);
  const request = { timeout: timeoutMs, signal: limit };
  try {
    await client.connect(transport, request);
    connection.tools = (await client.listTools(undefined, request)).tools;
    return connection;
  } catch (err) {
    const late = limit.aborted && !signal.aborted;
    const failure = late ? new Error(`timed out after ${timeoutMs} ms`) : err;
    await client.close().catch(() => {});
    await transport.close().catch(() => {});
    if (signal.aborted || !(failure instanceof Error)) throw failure;
    if (failure instanceof UnsupportedProtocolVersionError) {
      failure.message = `the server speaks only MCP ${failure.supported.join(", ")}, which PenguinHarness supports over Streamable HTTP alone`;
    }
    const tail = stderrTail();
    if (tail !== "") failure.message += `; server stderr: ${tail}`;
    throw failure;
  } finally {
    limit.removeEventListener("abort", stop);
  }
}
