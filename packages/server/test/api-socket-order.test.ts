/**
 * In what order the calls of one packet start (socket/serve.ts).
 *
 * A page that opens a conversation sends the history and its smaller reads together, and the
 * socket hands their frames over in one go.
 *
 * - A stream's route gets past every step that waits for no file or timer before the first plain
 *   read starts, although that one was sent first. The reads start in the order they were sent,
 *   each in a turn of the event loop of its own.
 * - A write starts as it arrives: the page that saves a draft as it closes ends its socket right
 *   behind the call.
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

it("starts a write at once, then the stream, then each read in a turn of its own", async () => {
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
  const call = (id: number, path: string, rest: object = {}) =>
    ws.frame({ id, call: { method: "GET", path, ...rest } });
  call(1, "/api/first");
  call(2, "/api/sessions/s/history", { headers: { accept: "text/event-stream" } });
  call(3, "/api/second");
  call(4, "/api/me/drafts", { method: "PATCH", body: {} });
  expect(seen).toEqual(["/api/me/drafts"]);
  await vi.waitFor(() => expect(seen).toHaveLength(7));
  expect(seen.filter((step) => !step.startsWith("/api/me/drafts"))).toEqual([
    "history",
    "/api/first",
    "/api/first later",
    "/api/second",
    "/api/second later",
  ]);
  ws.close();
});
