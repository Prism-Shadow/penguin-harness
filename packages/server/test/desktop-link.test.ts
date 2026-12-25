/**
 * The desktop link's handshake, `GET /api/desktop/link`, over a real listening server — an
 * Upgrade is nothing app.request() can exercise. The runtime's websocket seam is attached as
 * index.ts attaches it, handed the app's DesktopLink.
 *
 * - No credential is 401, and a browser's session — even the admin's — is 403: only the session
 *   the shell minted (`via = desktop`) may stand in for the desktop app.
 * - A `desktop` session opens the link: the window's commands arrive on the socket as JSON
 *   frames, and what the shell sends is what the window reads; an unreadable frame is dropped
 *   without taking the link down.
 * - When the shell's socket closes, the relay answers 503 `shell_unreachable` again.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serve } from "@hono/node-server";
import type { Server as HttpServer } from "node:http";
import { WebSocket } from "ws";
import { attachTerminalWebSocket } from "@prismshadow/penguin-library-terminal/ws";
import { DESKTOP_LINK_PATH } from "../src/api/types.js";
import type {
  DesktopUpdateStatus,
  DesktopUpdateStatusResponse,
  ErrorBody,
} from "../src/api/types.js";
import { apiClient, createTestApp, desktopLoginCookie, loginAdmin, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const STATUS: DesktopUpdateStatus = { appVersion: "0.2.3", seq: 1, state: "idle" };

let t: TestApp;
let port: number;
let server: ReturnType<typeof serve>;

beforeAll(async () => {
  t = await createTestApp();
  await new Promise<void>((resolve) => {
    server = serve({ fetch: t.app.fetch, hostname: "127.0.0.1", port: 0 }, (info) => {
      port = info.port;
      resolve();
    });
  });
  attachTerminalWebSocket(server as unknown as HttpServer, {
    hmr: t.deps.hmr,
    authService: t.deps.authService,
    desktopLink: t.boot.desktopLink,
    log: () => undefined,
  });
});

afterAll(async () => {
  (server as unknown as HttpServer).closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await t.cleanup();
});

/** Opens the link as the shell does (no Origin: it is not a page), or the status it was refused with. */
async function link(cookie?: string): Promise<{ ws: WebSocket } | { refused: number }> {
  // The canonical App host: 127.0.0.1 is the preview host, where /api answers 401.
  const ws = new WebSocket(`ws://127.0.0.1:${port}${DESKTOP_LINK_PATH}`, {
    headers: { host: `localhost:${port}`, ...(cookie === undefined ? {} : { cookie }) },
  });
  ws.on("error", () => undefined);
  const outcome = await new Promise<"open" | number>((resolve) => {
    ws.once("open", () => resolve("open"));
    ws.once("unexpected-response", (_req, res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    ws.once("error", () => resolve(0));
  });
  return outcome === "open" ? { ws } : { refused: outcome };
}

describe("GET /api/desktop/link", () => {
  it("refuses a caller with no session, and a browser's admin session", async () => {
    expect(await link()).toEqual({ refused: 401 });
    expect(await link((await loginAdmin(t.app)).cookie)).toEqual({ refused: 403 });
    expect(t.boot.desktopLink.connected()).toBe(false);
  });

  it("links the shell's desktop session, carries frames both ways, and lets go when it closes", async () => {
    const cookie = desktopLoginCookie(t);
    const window = apiClient(t.app, cookie);
    const opened = await link(cookie);
    if (!("ws" in opened)) throw new Error(`the link was refused: ${opened.refused}`);
    const { ws } = opened;
    try {
      await waitFor(() => t.boot.desktopLink.connected());

      // The window's command reaches the shell as one JSON frame.
      const frame = new Promise<unknown>((resolve) =>
        ws.once("message", (data) => resolve(JSON.parse(data.toString()))),
      );
      expect((await window.post("/api/desktop/update/check", {})).status).toBe(202);
      expect(await frame).toEqual({ type: "desktop-updater-command", action: "check" });

      // Garbage first: dropped, and the link keeps carrying what follows.
      ws.send("not json");
      ws.send(JSON.stringify({ type: "desktop-updater-status", status: STATUS }));
      await waitFor(() => t.boot.desktop.getUpdateStatus() !== null);
      const read = await window.get("/api/desktop/update");
      expect(((await read.json()) as DesktopUpdateStatusResponse).status).toEqual(STATUS);
    } finally {
      ws.close();
    }

    await waitFor(() => !t.boot.desktopLink.connected());
    const res = await window.post("/api/desktop/update/check", {});
    expect(res.status).toBe(503);
    expect(((await res.json()) as ErrorBody).error.code).toBe("shell_unreachable");
  });
});
