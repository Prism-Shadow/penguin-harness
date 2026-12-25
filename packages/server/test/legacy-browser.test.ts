/**
 * What the runtime still does for the agent browser by name (hmr/legacy-browser.ts), against a
 * platform pushed before the generic seams: a stand-in generation whose HTTP surface names no
 * own-origin groups and serves no WebSocket endpoints, and whose browser module provides only the
 * gate the runtime used to look up by name.
 *
 * The pairing route's origin:
 * - The runtime's check in front of the seam lets a cross-origin write to the extension's pairing
 *   route through to the platform, and still refuses every other cross-origin write.
 *
 * The extension's socket, through the runtime's seam:
 * - A paired extension calling from its own origin is upgraded on `penguin-browser.1` and handed
 *   to the gate; frames flow both ways.
 * - A web page's origin is refused 403, an unknown or malformed token 401, and the gate is never
 *   handed the socket.
 * - A generation with no browser is refused 503.
 * - An upgrade to any other path is not the fallback's to take.
 *
 * The HTTP surface's group rename (ApiModule → HttpCoreModule, the split into thin domain
 * modules), read from both sides:
 * - An installed runtime — not pushable — still asks `ApiModule` / `Http` of every generation:
 *   this platform's tree answers under that name too (http/api-module-compat.ts), so an upgrade
 *   pushed onto such a runtime keeps its contributed WebSocket endpoints.
 * - A runtime of this build restores a generation pushed before the split, whose tree names the
 *   surface `ApiModule` only: the runtime's two lookups (the upgrade seam's and createApp's
 *   own-origin one) fall back to it, instead of losing the socket or the pairing route's
 *   exemption mid-restore.
 */
import http from "node:http";
import type { IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import type { ModuleTree } from "@prismshadow/penguin-core/kernel";
import { createApp } from "../src/app.js";
import type { ServerBoot } from "../src/app.js";
import { legacyExtensionUpgrade } from "../src/hmr/legacy-browser.js";
import type { LegacyExtensionGate, LegacyExtensionSocket } from "../src/hmr/legacy-browser.js";
import type { ServerHmrHost } from "../src/hmr/platform.js";
import { attachUpgradeSeam, platformUpgradeDeps } from "../src/hmr/upgrade-seam.js";
import type { UpgradeSurface } from "../src/hmr/upgrade-seam.js";
import { createTestApp, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const FOREIGN = "https://elsewhere.example";
/** The origin the PenguinHarness Browser extension calls from (its pinned id). */
const EXTENSION = "chrome-extension://dodgfhpcbmkjfcbgnoidablfgjjhhmgp";
const TOKEN = "t".repeat(43);

describe("the pairing route's origin on an older platform", () => {
  let t: TestApp;
  let runtime: ReturnType<typeof createApp>;
  beforeAll(async () => {
    t = await createTestApp();
    const tree = t.boot.tree;
    // Its HTTP surface predates `Http.ownOrigin`; whatever the runtime lets through is echoed.
    const older = {
      api: <T>(module: string, alias: string): T =>
        module === "HttpCoreModule" && alias === "Http" ? ({} as T) : tree.api<T>(module, alias),
    } as unknown as ModuleTree;
    const control = {
      current: async () => ({
        api: {
          http: async (request: Request) =>
            Response.json({ reached: new URL(request.url).pathname }),
        },
      }),
    } as unknown as ServerBoot["control"];
    runtime = createApp({ ...t.boot, tree: older, control });
  });
  afterAll(async () => {
    await t.cleanup();
  });

  const crossOrigin = (path: string) =>
    runtime.request(path, {
      method: "POST",
      headers: { origin: FOREIGN, "content-type": "application/json" },
      body: "{}",
    });

  it("lets a cross-origin write to the pairing route through, and refuses the others", async () => {
    const pair = await crossOrigin("/api/builtin-browser/extension/pair");
    expect(pair.status).toBe(200);
    expect(await pair.json()).toEqual({ reached: "/api/builtin-browser/extension/pair" });

    const other = await crossOrigin("/api/builtin-browser/extension/pairings");
    expect(other.status).toBe(403);
    expect(((await other.json()) as { error: { code: string } }).error.code).toBe(
      "cross_origin_write",
    );
  });
});

describe("the extension's socket on an older platform", () => {
  /** What the older platform's gate was handed, and what came in over each socket. */
  let connected: LegacyExtensionSocket[] = [];
  const received: string[] = [];
  const gate: LegacyExtensionGate = {
    admit: (token) => (token === TOKEN ? "ok" : "unknown"),
    connect: (_token, socket) => {
      connected.push(socket);
      socket.onMessage((text) => received.push(text));
      socket.send("hello");
    },
  };
  let withBrowser = true;
  const tree = {
    has: (module: string) => withBrowser && module === "BuiltinBrowserModule",
    api: () => gate,
  };
  const hmr = { ensure: async () => ({ api: { business: () => tree } }) };

  let server: http.Server;
  let port: number;
  beforeAll(async () => {
    const legacy = legacyExtensionUpgrade(hmr as unknown as ServerHmrHost, () => {});
    server = http.createServer((_req, res) => res.writeHead(404).end());
    attachUpgradeSeam(server, {
      // That generation's HTTP surface serves no endpoints.
      current: async () => ({}),
      reserved: () => false,
      fallback: (request: IncomingMessage, socket: Duplex, head: Buffer) => {
        if (legacy(request, socket, head)) return true;
        socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return true;
      },
      log: () => {},
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterEach(() => {
    connected = [];
    withBrowser = true;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  type Outcome = { ws: WebSocket; first: string } | { status: number };
  const open = (path: string, protocols: string[], origin = EXTENSION) =>
    new Promise<Outcome>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, protocols, { origin });
      ws.on("error", () => {});
      ws.once("message", (data) => resolve({ ws, first: String(data) }));
      ws.on("unexpected-response", (_req, res) => resolve({ status: res.statusCode ?? 0 }));
      ws.on("close", () => reject(new Error(`${path}: closed without an answer`)));
    });
  const SOCKET = "/api/builtin-browser/extension/ws";

  it("upgrades a paired extension from its own origin and hands it to the gate", async () => {
    const got = await open(SOCKET, ["penguin-browser.1", `token.${TOKEN}`]);
    if (!("ws" in got)) throw new Error(`refused ${got.status}`);
    expect(got.first).toBe("hello");
    expect(got.ws.protocol).toBe("penguin-browser.1");
    got.ws.send("hello back");
    await waitFor(() => received.includes("hello back"));
    got.ws.terminate();
  });

  it("refuses a web page's origin 403 and an unknown or malformed token 401, before the gate", async () => {
    expect(await open(SOCKET, ["penguin-browser.1", `token.${TOKEN}`], FOREIGN)).toEqual({
      status: 403,
    });
    expect(await open(SOCKET, ["penguin-browser.1", `token.${"u".repeat(43)}`])).toEqual({
      status: 401,
    });
    expect(await open(SOCKET, ["penguin-browser.1", "token.short"])).toEqual({ status: 401 });
    expect(connected).toEqual([]);
  });

  it("refuses 503 on a generation with no browser", async () => {
    withBrowser = false;
    expect(await open(SOCKET, ["penguin-browser.1", `token.${TOKEN}`])).toEqual({ status: 503 });
  });

  it("does not take an upgrade to another path", async () => {
    expect(await open("/api/elsewhere/ws", ["penguin-browser.1", `token.${TOKEN}`])).toEqual({
      status: 404,
    });
    expect(connected).toEqual([]);
  });
});

describe("the HTTP surface's name across the rename", () => {
  it("answers an installed runtime's ApiModule/Http lookup with the real surface", async () => {
    // The old runtime's upgrade seam reads `ApiModule` / `Http` of every generation; the
    // alias module forwards to HttpCoreModule's, so the endpoints a push carries stay
    // reachable from it.
    const t = await createTestApp();
    try {
      const surface = t.boot.tree.api<UpgradeSurface>("ApiModule", "Http");
      expect(typeof surface.upgrade).toBe("function");
      // The same object the current name resolves to, not a second assembly.
      expect(surface.upgrade).toBe(
        t.boot.tree.api<UpgradeSurface>("HttpCoreModule", "Http").upgrade,
      );
    } finally {
      await t.cleanup();
    }
  });

  it("seam: falls back to ApiModule/Http for a generation restored from before the split", async () => {
    // A generation whose HTTP surface predates the rename: `ApiModule` only. The seam's
    // lookup takes it after HttpCoreModule misses, so the restored platform keeps serving
    // its contributed WebSocket endpoints through the runtime.
    const t = await createTestApp();
    try {
      const tree = t.boot.tree;
      const older = {
        api: <T>(module: string, alias: string): T =>
          module === "HttpCoreModule"
            ? ((() => {
                throw new Error(`no api '${alias}' on module '${module}'`);
              })() as T)
            : tree.api<T>(module, alias),
      } as unknown as ModuleTree;
      const hmr = { ensure: async () => ({ api: { business: () => older } }) };
      const deps = platformUpgradeDeps(hmr as unknown as ServerHmrHost, () => {});
      const surface = await deps.current();
      expect(typeof surface?.upgrade).toBe("function");
      expect(surface?.upgrade).toBe(tree.api<UpgradeSurface>("ApiModule", "Http").upgrade);
    } finally {
      await t.cleanup();
    }
  });

  it("seam: answers null for a generation with neither name", async () => {
    const hmr = { ensure: async () => ({ api: { business: () => ({ api: () => undefined }) } }) };
    const deps = platformUpgradeDeps(hmr as unknown as ServerHmrHost, () => {});
    expect(await deps.current()).toBeNull();
  });

  it("ownOrigin: a restored pre-split generation keeps the runtime's copy working", async () => {
    // createApp resolves the surface per request; the pre-split generation names it
    // `ApiModule` only, and the fallback keeps it resolved (and the pairing route's
    // exemption from the same-origin write check with it) instead of the resolver throwing
    // out of the fallback's try. The restored generation's own surface stands in for the
    // real one: its own-origin rule exempts exactly the pairing route, as the pre-seam
    // platform's own-origin groups did.
    const t = await createTestApp();
    try {
      const tree = t.boot.tree;
      const older = {
        api: <T>(module: string, alias: string): T => {
          if (module === "HttpCoreModule") {
            throw new Error(`no api '${alias}' on module '${module}'`);
          }
          if (module === "ApiModule") {
            return {
              ownOrigin: (path: string) =>
                path.replace(/\/+$/, "") === "/api/builtin-browser/extension/pair",
            } as T;
          }
          return tree.api<T>(module, alias);
        },
      } as unknown as ModuleTree;
      const control = {
        current: async () => ({
          api: {
            http: async (request: Request) =>
              Response.json({ reached: new URL(request.url).pathname }),
          },
        }),
      } as unknown as ServerBoot["control"];
      const runtime = createApp({ ...t.boot, tree: older, control });

      const FOREIGN = "https://elsewhere.example";
      const crossOrigin = (path: string) =>
        runtime.request(path, {
          method: "POST",
          headers: { origin: FOREIGN, "content-type": "application/json" },
          body: "{}",
        });
      const pair = await crossOrigin("/api/builtin-browser/extension/pair");
      expect(pair.status).toBe(200);
      expect(await pair.json()).toEqual({ reached: "/api/builtin-browser/extension/pair" });
      // Every other cross-origin write is still refused: the fallback did not widen the rule.
      const other = await crossOrigin("/api/builtin-browser/extension/pairings");
      expect(other.status).toBe(403);
    } finally {
      await t.cleanup();
    }
  });

  it("ownOrigin: the resolver keeps the last surface across a swap window", async () => {
    // Both names missing (a tree mid-dispose) resolves to nothing new: the current() wrapper
    // keeps the last one, and a pre-boot throw lands on the runtime's legacy path rule. The
    // stub refuses only the two surface names — the App's other resolvers (the error log, the
    // settings store, access, auth) read the real tree, as createApp's construction does.
    const t = await createTestApp();
    try {
      const tree = t.boot.tree;
      const older = {
        api: <T>(module: string, alias: string): T =>
          module === "HttpCoreModule" || module === "ApiModule"
            ? ((() => {
                throw new Error(`no api '${alias}' on module '${module}'`);
              })() as T)
            : tree.api<T>(module, alias),
      } as unknown as ModuleTree;
      const control = {
        current: async () => ({
          api: {
            http: async (request: Request) =>
              Response.json({ reached: new URL(request.url).pathname }),
          },
        }),
      } as unknown as ServerBoot["control"];
      const runtime = createApp({ ...t.boot, tree: older, control });
      // The pairing route is exempt by the legacy path rule, whatever the surface says.
      const pair = await runtime.request("/api/builtin-browser/extension/pair", {
        method: "POST",
        headers: { origin: "https://elsewhere.example", "content-type": "application/json" },
        body: "{}",
      });
      expect(pair.status).toBe(200);
    } finally {
      await t.cleanup();
    }
  });
});
