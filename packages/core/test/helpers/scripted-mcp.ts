/**
 * An MCP server over HTTP that answers from a script, for what a well-behaved server library
 * won't do: forget a session, refuse a request, break its stream. It speaks the
 * `initialize` handshake unless `answer` says otherwise, and serves both Streamable HTTP
 * (`/mcp`) and the older HTTP+SSE transport (`/sse`).
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface ScriptedRequest {
  method: string;
  params: Record<string, unknown>;
  headers: IncomingMessage["headers"];
}

/** A JSON-RPC result; or a function that writes the whole HTTP answer itself. */
export type ScriptedAnswer =
  Record<string, unknown> | ((res: ServerResponse, id: unknown) => void) | undefined;

export class ScriptedMcp {
  /** Every request that arrived, notifications included. */
  readonly seen: ScriptedRequest[] = [];
  /** Answers a request ahead of the default; undefined leaves it to the default. */
  answer: (request: ScriptedRequest) => ScriptedAnswer = () => undefined;
  tools: Record<string, unknown>[] = [];
  private sessions = 0;
  private readonly server: Server;
  private stream: ServerResponse | null = null;
  /** The event streams that Streamable HTTP clients hold open. */
  readonly streams = new Set<ServerResponse>();

  constructor() {
    this.server = createServer((req, res) => this.handle(req, res));
  }

  async listen(): Promise<void> {
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
  }
  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }
  reset(): void {
    this.seen.length = 0;
    this.answer = () => undefined;
    this.tools = [{ name: "act", description: "Acts.", inputSchema: { type: "object" } }];
  }
  get url(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/mcp`;
  }
  count(method: string): number {
    return this.seen.filter((request) => request.method === method).length;
  }
  /** Cuts the event stream of the HTTP+SSE transport. */
  breakStream(): void {
    this.stream?.destroy();
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    if (req.method === "GET" && req.url === "/sse") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("event: endpoint\ndata: /sse\n\n");
      this.stream = res;
      return;
    }
    if (req.method === "GET") {
      res.writeHead(200, { "content-type": "text/event-stream" }).write(": open\n\n");
      this.streams.add(res);
      res.on("close", () => this.streams.delete(res));
      return;
    }
    if (req.method !== "POST") return void res.writeHead(405).end();
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => (raw += chunk));
    req.on("end", () => {
      const {
        id,
        method,
        params = {},
      } = JSON.parse(raw) as {
        id?: unknown;
        method: string;
        params?: Record<string, unknown>;
      };
      const request = { method, params, headers: req.headers };
      this.seen.push(request);
      const answer = this.answer(request) ?? this.usual(method, res);
      if (typeof answer === "function") return answer(res, id);
      if (answer === undefined) return void res.writeHead(202).end();
      const message = JSON.stringify({ jsonrpc: "2.0", id, result: answer });
      if (req.url === "/sse") {
        res.writeHead(202).end();
        this.stream?.write(`data: ${message}\n\n`);
        return;
      }
      res.writeHead(200, { "content-type": "application/json" }).end(message);
    });
  }

  private usual(method: string, res: ServerResponse): ScriptedAnswer {
    if (method === "initialize") {
      res.setHeader("mcp-session-id", `s${(this.sessions += 1)}`);
      return {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "scripted", version: "1.0.0" },
      };
    }
    // The question of revision 2026-07-28, which comes before any session.
    if (method === "server/discover") return refuse(400, {}, "Server not initialized");
    if (method === "tools/list") return { tools: this.tools };
    if (method === "tools/call") return { content: [{ type: "text", text: "acted" }] };
    return undefined;
  }
}

/** An answer with a status of its own. */
export function refuse(status: number, headers: Record<string, string> = {}, body = "refused") {
  return (res: ServerResponse): void => void res.writeHead(status, headers).end(body);
}
