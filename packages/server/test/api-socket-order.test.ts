/**
 * In what order the calls of one packet start (socket/serve.ts).
 *
 * A page that opens a conversation sends the history and its smaller reads together, and the
 * socket hands their frames over in one go.
 *
 * - Given a stream call among one-shot calls, its route gets past every step that waits for no
 *   file or timer before the first one-shot route starts, although that one was sent first.
 * - The one-shot calls start in the order they were sent, each in its own turn of the event loop:
 *   what one leaves for the next turn runs before the one after it.
 *
 * The socket is a stand-in with the `ws` surface serveApiSocket uses; the routes are fetches.
 */
import { EventEmitter } from "node:events";
import { expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { serveApiSocket } from "../src/socket/serve.js";

class StandInSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  bufferedAmount = 0;
  send() {}
  ping() {}
  close() {
    this.readyState = 3;
    this.emit("close");
  }
  terminate() {
    this.close();
  }
  frame(frame: unknown) {
    this.emit("message", Buffer.from(JSON.stringify(frame)), false);
  }
}

it("starts the stream call first, and each other call in a turn of its own", async () => {
  const ws = new StandInSocket();
  const seen: string[] = [];
  serveApiSocket(ws as unknown as WebSocket, {
    sessionIsLive: () => true,
    fetch: async (request) => {
      const { pathname } = new URL(request.url);
      seen.push(pathname);
      setImmediate(() => seen.push(`${pathname} later`));
      return Response.json({});
    },
    fetchStream: async (_request, answer) => {
      for (let step = 0; step < 50; step++) await Promise.resolve();
      seen.push("history");
      answer.start(200, { "content-type": "text/event-stream" });
      answer.end("closed");
      return new Response(null);
    },
    origin: "http://localhost:7364",
    log: () => undefined,
  });
  const call = (id: number, path: string, accept?: string) =>
    ws.frame({
      id,
      call: { method: "GET", path, ...(accept !== undefined ? { headers: { accept } } : {}) },
    });
  call(1, "/api/first");
  call(2, "/api/sessions/s/history", "text/event-stream");
  call(3, "/api/second");
  await vi.waitFor(() => expect(seen).toHaveLength(5));
  expect(seen).toEqual([
    "history",
    "/api/first",
    "/api/first later",
    "/api/second",
    "/api/second later",
  ]);
  ws.close();
});
