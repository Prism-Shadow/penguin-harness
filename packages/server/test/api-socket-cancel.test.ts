/**
 * A cancel frame for a one-shot call aborts that call's Request (socket/serve.ts).
 *
 * The web client sends one when it gives up on a call at its answer timeout (api/socket.ts),
 * and this abort is what reaches the route: the machine proxy drops its forward on it
 * (machines/proxy.ts, pinned in machines-proxy.test.ts). Without it a silent machine's route
 * kept every given-up call's forward open. The socket is a stand-in with the `ws` surface
 * serveApiSocket uses; the route is a fetch that never answers and records its Request.
 */
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { serveApiSocket } from "../src/socket/serve.js";

class StandInSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  readonly sent: string[] = [];
  send(data: string) {
    this.sent.push(data);
  }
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

describe("a cancel frame for a one-shot call", () => {
  it("aborts the Request the route is working on, and nothing is answered for it", async () => {
    const ws = new StandInSocket();
    const requests: Request[] = [];
    serveApiSocket(ws as unknown as WebSocket, {
      sessionIsLive: () => true,
      fetch: (request) => {
        requests.push(request);
        return new Promise<Response>((resolve) => {
          // Like the proxy: answers only once the caller has gone.
          request.signal.addEventListener("abort", () =>
            resolve(Response.json({ error: { code: "cancelled" } }, { status: 499 })),
          );
        });
      },
      // This suite's calls are one-shot: a stream call's transport is api-socket.test.ts's.
      fetchStream: () => {
        throw new Error("no stream call is made here");
      },
      origin: "http://localhost:7364",
      log: () => undefined,
    });
    ws.frame({
      id: 3,
      call: { method: "GET", path: "/server/m1/api/projects/p/agents/a/sessions" },
    });
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]!.signal.aborted).toBe(false);

    ws.frame({ id: 3, cancel: true });
    await new Promise((r) => setTimeout(r, 0));
    expect(requests[0]!.signal.aborted).toBe(true);
    // The client already gave the call up: no answer frame follows the cancel.
    expect(ws.sent.filter((s) => (JSON.parse(s) as { id?: number }).id === 3)).toEqual([]);
    // And the id is free again (a reused in-flight id would close the socket).
    ws.frame({ id: 3, call: { method: "GET", path: "/api/me" } });
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    expect(ws.readyState).toBe(1);
    ws.close();
  });

  it("drops a read cancelled before its turn came", async () => {
    const ws = new StandInSocket();
    const paths: string[] = [];
    serveApiSocket(ws as unknown as WebSocket, {
      sessionIsLive: () => true,
      fetch: async (request) => {
        paths.push(new URL(request.url).pathname);
        return Response.json({});
      },
      fetchStream: () => {
        throw new Error("no stream call is made here");
      },
      origin: "http://localhost:7364",
      log: () => undefined,
    });
    ws.frame({ id: 4, call: { method: "GET", path: "/api/dropped" } });
    ws.frame({ id: 4, cancel: true });
    ws.frame({ id: 5, call: { method: "GET", path: "/api/me" } });
    await vi.waitFor(() => expect(ws.sent).toHaveLength(1));
    expect(paths).toEqual(["/api/me"]);
    expect((JSON.parse(ws.sent[0]!) as { id?: number }).id).toBe(5);
    ws.close();
  });

  it("carries out a write that arrived, though the socket ended before its turn", async () => {
    const ws = new StandInSocket();
    const seen: Array<{ call: string; body: string; aborted: boolean }> = [];
    serveApiSocket(ws as unknown as WebSocket, {
      sessionIsLive: () => true,
      fetch: async (request) => {
        const call = `${request.method} ${new URL(request.url).pathname}`;
        seen.push({ call, body: await request.text(), aborted: request.signal.aborted });
        return Response.json({});
      },
      fetchStream: () => {
        throw new Error("no stream call is made here");
      },
      origin: "http://localhost:7364",
      log: () => undefined,
    });
    for (let id = 1; id <= 5; id++) ws.frame({ id, call: { method: "GET", path: "/api/me" } });
    const body = { drafts: { s1: { text: "typed" } } };
    ws.frame({ id: 6, call: { method: "PATCH", path: "/api/me/drafts", body } });
    ws.close();
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    const saved = { call: "PATCH /api/me/drafts", body: JSON.stringify(body), aborted: false };
    expect(seen).toEqual([saved]);
  });

  it("carries out a write cancelled before its turn, and answers nothing", async () => {
    const ws = new StandInSocket();
    let answer!: (response: Response) => void;
    const answered = new Promise<Response>((resolve) => (answer = resolve));
    const route = vi.fn(async (_request: Request) => answered);
    serveApiSocket(ws as unknown as WebSocket, {
      sessionIsLive: () => true,
      fetch: route,
      fetchStream: () => {
        throw new Error("no stream call is made here");
      },
      origin: "http://localhost:7364",
      log: () => undefined,
    });
    ws.frame({ id: 1, call: { method: "POST", path: "/api/things", body: {} } });
    ws.frame({ id: 1, cancel: true });
    await vi.waitFor(() => expect(route).toHaveBeenCalledTimes(1));
    expect(route.mock.calls[0]![0].signal.aborted).toBe(false);
    answer(Response.json({}));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(ws.sent).toEqual([]);
  });
});
