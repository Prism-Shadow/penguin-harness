/**
 * The API socket (socket/serve.ts), over a real listening server — an Upgrade is nothing
 * app.request() can exercise. It arrives through the runtime's websocket seam at its own
 * route, `apiSocketPath()` (terminal/ws.ts, socket/ref.ts), so the seam is attached exactly
 * as index.ts attaches it. What is pinned: the handshake's gate (cookie, origin), that a call
 * answers exactly as its HTTP twin and is addressed to the origin the socket was opened on,
 * which paths never ride the socket, that a stream endpoint arrives as frames and a cancel
 * releases it, that a malformed frame closes the socket rather than being guessed at, and that
 * a socket whose login was revoked is closed on its next call or beat.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { serve } from "@hono/node-server";
import type { Server as HttpServer } from "node:http";
import { WebSocket } from "ws";
import { apiClient, createTestApp, loginAdmin, loginUser, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { attachTerminalWebSocket } from "@prismshadow/penguin-library-terminal/ws";
import { apiSocketPath } from "../src/api/types.js";
import { HEARTBEAT_MS } from "../src/socket/serve.js";

let t: TestApp;
let port: number;
let server: ReturnType<typeof serve>;
let cookie: string;

beforeAll(async () => {
  t = await createTestApp();
  cookie = (await loginAdmin(t.app)).cookie;
  await new Promise<void>((resolve) => {
    server = serve({ fetch: t.app.fetch, hostname: "127.0.0.1", port: 0 }, (info) => {
      port = info.port;
      resolve();
    });
  });
  attachTerminalWebSocket(server as unknown as HttpServer, {
    hmr: t.deps.hmr,
    authService: t.deps.authService,
    log: () => undefined,
  });
});

afterAll(async () => {
  (server as unknown as HttpServer).closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await t.cleanup();
});

type Frame = Record<string, unknown>;

/** An open socket with a frame queue, or the HTTP status the handshake was refused with. */
async function open(
  headers: Record<string, string>,
  path: string = apiSocketPath(),
  at: number = port,
): Promise<
  | {
      ws: WebSocket;
      next: () => Promise<Frame>;
      closed: () => Promise<{ code: number; reason: string }>;
    }
  | { refused: number }
> {
  // Canonical App host, as a browser targets it: 127.0.0.1 is the preview host, where /api
  // answers 401 over HTTP and therefore over the socket too.
  const ws = new WebSocket(`ws://127.0.0.1:${at}${path}`, {
    headers: { host: `localhost:${at}`, ...headers },
  });
  const queue: Frame[] = [];
  const waiters: ((f: Frame) => void)[] = [];
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let closedWith: { code: number; reason: string } | null = null;
  const closeWaiters: ((c: { code: number; reason: string }) => void)[] = [];
  ws.on("message", (data) => {
    const frame = JSON.parse(data.toString()) as Frame;
    const w = waiters.shift();
    if (w) w(frame);
    else queue.push(frame);
  });
  ws.on("close", (code, reason) => {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    closedWith = { code, reason: reason.toString() };
    for (const w of closeWaiters.splice(0)) w(closedWith);
  });
  const outcome = await new Promise<"open" | number>((resolve) => {
    ws.once("open", () => resolve("open"));
    ws.once("unexpected-response", (_req, res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    ws.once("error", () => resolve(0));
  });
  if (outcome !== "open") return { refused: outcome };
  return {
    ws,
    next: () =>
      new Promise<Frame>((resolve, reject) => {
        const q = queue.shift();
        if (q) return resolve(q);
        const timer = setTimeout(() => reject(new Error("no frame within 5s")), 5000);
        timers.add(timer);
        waiters.push((f) => {
          clearTimeout(timer);
          timers.delete(timer);
          resolve(f);
        });
      }),
    closed: () =>
      new Promise((resolve) => {
        if (closedWith) return resolve(closedWith);
        closeWaiters.push(resolve);
      }),
  };
}

const send = (ws: WebSocket, frame: Frame) => ws.send(JSON.stringify(frame));

describe("handshake", () => {
  it("refuses without a credential", async () => {
    expect(await open({})).toEqual({ refused: 401 });
  });

  it("refuses a page from another origin even with the cookie", async () => {
    expect(await open({ cookie, origin: "http://evil.example" })).toEqual({ refused: 403 });
  });

  it("accepts the session cookie from the page's own origin", async () => {
    const s = await open({ cookie, origin: `http://localhost:${port}` });
    expect("ws" in s).toBe(true);
    if ("ws" in s) s.ws.close();
  });

  it("is its own route: no terminal id opens it", async () => {
    // The socket answers as whoever the cookie is, so there is no id to forge — and the
    // terminal namespace does not reach it any more.
    expect(await open({ cookie }, "/api/terminals/api-socket@admin/stream")).toEqual({
      refused: 404,
    });
  });
});

describe("calls", () => {
  it("answers a call exactly as HTTP answers the same request", async () => {
    const viaHttp = await t.app.request("/api/me", { headers: { cookie } });
    const expected = await viaHttp.json();
    const s = await open({ cookie });
    if (!("ws" in s)) throw new Error("handshake refused");
    send(s.ws, { id: 1, call: { method: "GET", path: "/api/me" } });
    const frame = await s.next();
    expect(frame.id).toBe(1);
    expect(frame.status).toBe(200);
    expect(frame.body).toEqual(expected);
    expect(typeof (frame.headers as Record<string, string>).date).toBe("string");
    s.ws.close();
  });

  it("addresses calls to the origin the page opened the socket on, port included", async () => {
    // A route that builds a URL back to the App reads it off the request: a key-authorization
    // flow started over the socket must send the provider's redirect to the page's host and
    // port, not to a port-less `http://localhost`.
    const s = await open({ cookie, origin: `http://localhost:${port}` });
    if (!("ws" in s)) throw new Error("handshake refused");
    send(s.ws, {
      id: 1,
      call: {
        method: "POST",
        path: "/api/projects/default_project/model-oauth/start",
        body: { provider: "tokendance" },
      },
    });
    const frame = await s.next();
    expect(frame.status).toBe(200);
    const started = frame.body as { authorizeUrl: string; mode: string };
    expect(started.mode).toBe("callback");
    const callback = new URL(new URL(started.authorizeUrl).searchParams.get("callback_url") ?? "");
    expect(callback.origin).toBe(`http://localhost:${port}`);
    expect(callback.pathname).toBe("/api/projects/default_project/model-oauth/callback");
    s.ws.close();
  });

  it("carries the endpoint's own error shape", async () => {
    const s = await open({ cookie });
    if (!("ws" in s)) throw new Error("handshake refused");
    send(s.ws, { id: 5, call: { method: "GET", path: "/api/projects/nope/agents" } });
    const frame = await s.next();
    expect(frame.status).toBe(404);
    expect((frame.body as { error: { code: string } }).error.code).toBeTypeOf("string");
    s.ws.close();
  });

  it("answers runtime-owned paths 421 — those are made over HTTP — and non-API paths 404", async () => {
    const s = await open({ cookie });
    if (!("ws" in s)) throw new Error("handshake refused");
    send(s.ws, { id: 1, call: { method: "GET", path: "/api/hmr/status" } });
    const hmr = await s.next();
    expect(hmr.status).toBe(421);
    expect((hmr.body as { error: { code: string } }).error.code).toBe("not_on_socket");
    send(s.ws, { id: 2, call: { method: "POST", path: "/api/auth/logout", body: {} } });
    expect((await s.next()).status).toBe(421);
    send(s.ws, { id: 3, call: { method: "GET", path: apiSocketPath() } });
    expect((await s.next()).status).toBe(404);
    send(s.ws, { id: 4, call: { method: "GET", path: "/penguin-logo.svg" } });
    expect((await s.next()).status).toBe(404);
    s.ws.close();
  });

  it("answers 421 for paths whose answer turns on the kind of session, which the handshake does not carry", async () => {
    const s = await open({ cookie });
    if (!("ws" in s)) throw new Error("handshake refused");
    const paths: [string, string][] = [
      ["PUT", "/api/me/password"],
      ["GET", "/api/desktop/update/status"],
      ["POST", "/api/projects/default_project/dirs/access"],
      ["POST", "/api/sessions/s1/files/reveal?path=a.txt"],
    ];
    for (const [i, [method, path]] of paths.entries()) {
      send(s.ws, { id: i + 1, call: { method, path, body: {} } });
      const frame = await s.next();
      expect(frame.status, path).toBe(421);
      expect((frame.body as { error: { code: string } }).error.code).toBe("not_on_socket");
    }
    s.ws.close();
  });

  it("closes on a malformed frame rather than guessing", async () => {
    const s = await open({ cookie });
    if (!("ws" in s)) throw new Error("handshake refused");
    s.ws.send("not json");
    expect((await s.closed()).code).toBe(1002);
  });

  it("closes on a reused id", async () => {
    const s = await open({ cookie });
    if (!("ws" in s)) throw new Error("handshake refused");
    // The stream call as the client makes it: marked by the accept header it always sends.
    send(s.ws, {
      id: 1,
      call: { method: "GET", path: "/api/events", headers: { accept: "text/event-stream" } },
    });
    expect((await s.next()).stream).toBe(true);
    send(s.ws, { id: 1, call: { method: "GET", path: "/api/me" } });
    expect((await s.closed()).code).toBe(1002);
  });
});

describe("a revoked login", () => {
  // HTTP refuses the cookie the moment its login is gone; the socket it opened carries the same
  // routes, so it is closed too — on its next call, or at the latest on its next beat.
  it.each(["call", "beat"] as const)(
    "closes its socket on the next %s, and a fresh sign-in connects again",
    async (trigger) => {
      const userId = `revoked_${trigger}`;
      const old = await provisionUser(t.app, userId);
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      const s = await open({ cookie: old.cookie });
      if (!("ws" in s)) throw new Error("handshake refused");
      try {
        send(s.ws, { id: 1, call: { method: "GET", path: "/api/me" } });
        expect(await s.next()).toMatchObject({ id: 1, status: 200 });
        const reset = await apiClient(t.app, cookie).post(`/api/admin/users/${userId}/password`, {
          password: "new-password-456",
        });
        expect(reset.status).toBe(204);
        if (trigger === "call") send(s.ws, { id: 2, call: { method: "GET", path: "/api/me" } });
        else await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
        expect((await s.closed()).code).toBe(1008);
      } finally {
        vi.useRealTimers();
        s.ws.close();
      }
      const fresh = await loginUser(t.app, userId, "new-password-456");
      const again = await open({ cookie: fresh.cookie });
      if (!("ws" in again)) throw new Error("fresh sign-in refused");
      send(again.ws, { id: 1, call: { method: "GET", path: "/api/me" } });
      expect(await again.next()).toMatchObject({ id: 1, status: 200 });
      again.ws.close();
    },
  );
});

describe("streams", () => {
  it("closes an expired login's live socket on the heartbeat without renewing it", async () => {
    const userId = "expired_heartbeat";
    const login = await provisionUser(t.app, userId);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const s = await open({ cookie: login.cookie });
    if (!("ws" in s)) throw new Error("handshake refused");
    try {
      send(s.ws, {
        id: 1,
        call: { method: "GET", path: "/api/events", headers: { accept: "text/event-stream" } },
      });
      expect(await s.next()).toMatchObject({ stream: true, status: 200 });
      expect((await s.next()).event).toBe("server_event");
      t.deps.db
        .prepare("UPDATE auth_sessions SET expires_at = ? WHERE user_id = ?")
        .run("2000-01-01T00:00:00.000Z", userId);
      await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
      expect((await s.closed()).code).toBe(1008);
      expect(t.deps.channels.get(`user:${userId}`).subscriberCount).toBe(0);
      expect((await apiClient(t.app, login.cookie).get("/api/me")).status).toBe(401);
    } finally {
      vi.useRealTimers();
      s.ws.close();
    }
  });

  it.each(["call", "subscribe"] as const)(
    "rejects a fresh %s on an old socket after an admin password reset",
    async (action) => {
      const userId = `revoked_stream_${action}`;
      const old = await provisionUser(t.app, userId);
      const s = await open({ cookie: old.cookie });
      if (!("ws" in s)) throw new Error("handshake refused");
      try {
        send(s.ws, { id: 1, call: { method: "GET", path: "/api/me" } });
        expect(await s.next()).toMatchObject({ id: 1, status: 200 });
        expect(
          (
            await apiClient(t.app, cookie).post(`/api/admin/users/${userId}/password`, {
              password: "new-password-456",
            })
          ).status,
        ).toBe(204);
        expect((await apiClient(t.app, old.cookie).get("/api/me")).status).toBe(401);
        send(s.ws, {
          id: 2,
          call: {
            method: "GET",
            path: action === "call" ? "/api/me" : "/api/events",
            ...(action === "subscribe" ? { headers: { accept: "text/event-stream" } } : {}),
          },
        });
        const answer = await Promise.race([
          s.next().then((frame) => ({ status: frame.status })),
          s.closed().then((close) => ({ status: close.code === 1008 ? 401 : close.code })),
        ]);
        expect(answer.status).toBe(401);
        const fresh = await loginUser(t.app, userId, "new-password-456");
        const replacement = await open({ cookie: fresh.cookie });
        if (!("ws" in replacement)) throw new Error("fresh login refused");
        send(replacement.ws, { id: 1, call: { method: "GET", path: "/api/me" } });
        expect(await replacement.next()).toMatchObject({ status: 200 });
        replacement.ws.close();
      } finally {
        s.ws.close();
      }
    },
  );

  it("frames a text/event-stream endpoint per event and ends on cancel", async () => {
    const s = await open({ cookie });
    if (!("ws" in s)) throw new Error("handshake refused");
    send(s.ws, {
      id: 7,
      call: { method: "GET", path: "/api/events", headers: { accept: "text/event-stream" } },
    });
    const start = await s.next();
    expect(start).toMatchObject({ id: 7, status: 200, stream: true });
    const hello = await s.next();
    expect(hello).toMatchObject({ id: 7, event: "server_event" });
    expect(JSON.parse(hello.data as string)).toEqual({ type: "hello" });
    expect(typeof hello.eventId).toBe("string");
    // Cancel releases the subscription silently; a fresh call on the same socket works.
    try {
      send(s.ws, { id: 7, cancel: true });
      send(s.ws, {
        id: 8,
        call: { method: "GET", path: "/api/events", headers: { accept: "text/event-stream" } },
      });
      // The endpoint's initial ping may already be queued before the cancel was received.
      // Cancellation cannot retract a frame sent for the old call; match the new call by id.
      let frame = await s.next();
      while (frame.id === 7) {
        expect(frame.event).toBe("ping");
        frame = await s.next();
      }
      expect(frame).toMatchObject({ id: 8, stream: true });
    } finally {
      s.ws.close();
    }
  });

  it("passes last-event-id through so the endpoint replays or asks to resync", async () => {
    const s = await open({ cookie });
    if (!("ws" in s)) throw new Error("handshake refused");
    send(s.ws, {
      id: 1,
      call: {
        method: "GET",
        path: "/api/events",
        headers: { accept: "text/event-stream", "last-event-id": "0-999999" },
      },
    });
    expect(await s.next()).toMatchObject({ id: 1, stream: true });
    const first = await s.next();
    expect(first.event).toBe("server_event");
    expect(JSON.parse(first.data as string).type).toBe("resync_required");
    s.ws.close();
  });
});

describe("the handshake across a swap window", () => {
  /** The window poisons an App's tree for good, so each test stands up its own listener. */
  interface OwnListener {
    t: TestApp;
    cookie: string;
    server: ReturnType<typeof serve>;
    port: number;
  }
  const ownListener = async (deps: (t: TestApp) => TerminalWebSocketDeps): Promise<OwnListener> => {
    const t = await createTestApp();
    const cookie = (await loginAdmin(t.app)).cookie;
    let bound = 0;
    const server = await new Promise<ReturnType<typeof serve>>((resolve) => {
      const s = serve({ fetch: t.app.fetch, hostname: "127.0.0.1", port: 0 }, (info) => {
        bound = info.port;
        resolve(s);
      });
    });
    attachTerminalWebSocket(server as unknown as HttpServer, deps(t));
    return { t, cookie, server, port: bound };
  };
  const stopListener = async (own: OwnListener): Promise<void> => {
    (own.server as unknown as HttpServer).closeAllConnections();
    await new Promise<void>((resolve) => own.server.close(() => resolve()));
    await own.t.cleanup();
  };

  it("a handshake during a disposed window is authenticated by the captured generation", async () => {
    const own = await ownListener((t) => ({
      hmr: t.deps.hmr,
      // The production resolution, per handshake: the App of the moment's auth service —
      // a disposed tree throws out of this read.
      get authService() {
        return t.boot.tree.api<Auth>("IdentityModule", "Auth");
      },
      log: () => undefined,
    }));
    try {
      // The window between one generation's dispose and the next generation's first
      // answer, as a push's handshakes live it: the platform's tree is disposed, and
      // the read above throws from here on.
      const platform = await own.t.deps.hmr.ensure();
      platform.dispose();
      expect(() => own.t.boot.tree.api<Auth>("IdentityModule", "Auth")).toThrow();

      // The reconnect a client makes the moment its socket drops — landing in the
      // window. It is authenticated by the captured generation, and it opens: before
      // the capture, this very handshake's throw escaped the upgrade listener and
      // took the process down.
      const s = await open(
        { cookie: own.cookie, origin: `http://localhost:${own.port}` },
        apiSocketPath(),
        own.port,
      );
      expect("ws" in s).toBe(true);
      if ("ws" in s) s.ws.close();
    } finally {
      await stopListener(own);
    }
  });

  it("a handshake with no captured generation yet is refused as a 503", async () => {
    const own = await ownListener((t) => ({
      hmr: t.deps.hmr,
      // A generation with no auth face to offer (a bare kernel): the read never
      // resolves, so there is nothing captured to fall back to either.
      get authService(): Auth {
        throw new Error("no api 'Auth' on module 'IdentityModule'");
      },
      log: () => undefined,
    }));
    try {
      const s = await open(
        { cookie: own.cookie, origin: `http://localhost:${own.port}` },
        apiSocketPath(),
        own.port,
      );
      expect(s).toEqual({ refused: 503 });
    } finally {
      await stopListener(own);
    }
  });
});
