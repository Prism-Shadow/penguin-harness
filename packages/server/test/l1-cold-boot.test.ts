/**
 * Phase 6 Acceptance Gate: Standalone L0 + L1 cold-boot verification.
 *
 * Proves three hard invariants:
 * 1. Independent `l1-ifaces.json` generated from ONLY L0 (`core`, `hmr`) + the 8 L1 packages
 *    (`db`, `events`, `net`, `scope`, `setting`, `auth`, `http`, `plugin-host`) + `l1-root.ts`
 *    contains ZERO references to any L2+ package;
 * 2. Real `checkTree` + `bootModules` + `Lifecycle.runStartup()` cold-boot creates ONLY the 7
 *    L1 SQLite tables (zero `machines`, `sessions`, `projects`, `org_caches`, etc.);
 * 3. Real HTTP server cold-boot exercises: admin init & login, `/api/events` (`EventHub` SSE),
 *    `Scope` VFS CRUD, `Settings` KV + `OutboundProxy` switch, live test plugin load + in-process
 *    `Reassembly` hot-reload, and graceful `shutdown`.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import type { IfaceTable, Manifest, ModuleDef } from "@prismshadow/penguin-core/kernel";
import type { Db } from "@prismshadow/penguin-library-db";
import { userChannelKey, type EventHub } from "@prismshadow/penguin-library-events";
import type { OutboundProxy, ProxySettings } from "@prismshadow/penguin-library-net/proxy";
import type { ScopeContainer, ScopeNodes } from "@prismshadow/penguin-library-scope";
import type { Settings } from "@prismshadow/penguin-library-setting/setting";
import type { Auth } from "@prismshadow/penguin-library-auth/auth";
import { SESSION_COOKIE, type AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { PluginHost, type LoadedPlugin } from "@prismshadow/penguin-library-plugin-host/host";
import type { Reassembly } from "@prismshadow/penguin-library-plugin-host/reassembly";
import { bootL1Server, type RunningL1Server } from "../src/l1/root.js";

const SERVER_DIR = fileURLToPath(new URL("..", import.meta.url));
const REPO_ROOT = path.resolve(SERVER_DIR, "..", "..");
const GEN_IFACES = path.join(REPO_ROOT, "scripts", "gen-ifaces.mjs");

const FORBIDDEN_PACKAGES = [
  "@prismshadow/penguin-library-peer#",
  "@penguinharness/ssh-fleet#",
  "@prismshadow/penguin-library-bootstrap#",
  "@prismshadow/penguin-library-project#",
  "@prismshadow/penguin-library-session#",
  "@prismshadow/penguin-library-agent#",
  "@prismshadow/penguin-library-agent-api#",
  "@prismshadow/penguin-library-workbench#",
  "@prismshadow/penguin-library-messaging#",
  "@prismshadow/penguin-library-organization#",
  "@prismshadow/penguin-library-trace#",
  "@prismshadow/penguin-library-model#",
  "@prismshadow/penguin-library-plugin#",
  "@prismshadow/penguin-library-platform#",
  "@prismshadow/penguin-library-observability#",
  "@prismshadow/penguin-library-terminal#",
  "@prismshadow/penguin-library-sandbox#",
  "@prismshadow/penguin-library-workspace#",
  "@prismshadow/penguin-library-docs#",
  "@prismshadow/penguin-library-benchmark#",
];

function makeL1ProbePlugin(): LoadedPlugin {
  const mod: ModuleDef = {
    manifest: {
      name: "TestL1ProbeRoutes",
      kind: "component",
      children: [],
      provides: {},
      requires: {
        auth: { iface: "@prismshadow/penguin-library-auth#Auth" },
        events: { iface: "@prismshadow/penguin-library-events#EventHub" },
        nodes: { iface: "@prismshadow/penguin-library-scope#ScopeNodes" },
        settings: { iface: "@prismshadow/penguin-library-setting#Settings" },
        proxy: { iface: "@prismshadow/penguin-library-net#OutboundProxy" },
      },
      contributes: {
        "HttpModule.routes": [
          { id: "l1.auth", prefix: "/api/auth", auth: "none", order: 10 },
          { id: "l1.events", prefix: "/api/events", auth: "user", order: 20 },
          { id: "l1.scope", prefix: "/api/l1/scope", auth: "user", order: 30 },
          { id: "l1.settings", prefix: "/api/l1/settings", auth: "user", order: 40 },
        ],
      },
    },
    create: ({ use }) => {
      const auth = use.auth as Auth;
      const events = use.events as EventHub;
      const nodes = use.nodes as ScopeNodes;
      const settings = use.settings as Settings;
      const proxy = use.proxy as OutboundProxy;

      const authApp = new Hono<AppEnv>();
      authApp.post("/login", async (c) => {
        const body = (await c.req.json()) as { userId?: string; password?: string };
        if (!body.userId || !body.password) {
          return c.json({ error: "userId and password required" }, 400);
        }
        const result = await auth.login(body.userId, body.password);
        const maxAge = Math.floor(auth.sessionTtlMs / 1000);
        c.header(
          "Set-Cookie",
          `${SESSION_COOKIE}=${result.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`,
        );
        return c.json({ user: result.user });
      });
      authApp.get("/me", (c) => {
        const cookie = c.req.header("cookie") ?? "";
        const match = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
        const verified = match ? auth.verifySessionCookie(match[1]!) : null;
        if (!verified) return c.json({ error: "unauthorized" }, 401);
        return c.json({ userId: verified.user.userId, isAdmin: verified.user.isAdmin });
      });

      const eventsApp = new Hono<AppEnv>();
      eventsApp.get("/", (c) => {
        const user = c.get("user");
        const topic = userChannelKey(user.userId);
        const encoder = new TextEncoder();
        let unsubscribe: (() => void) | null = null;
        const stream = new ReadableStream<Uint8Array>({
          start: (controller) => {
            controller.enqueue(
              encoder.encode(`event: hello\ndata: {"userId":${JSON.stringify(user.userId)}}\n\n`),
            );
            unsubscribe = events.subscribe(topic, (ev) => {
              const head = ev.event ? `event: ${ev.event}\n` : "";
              controller.enqueue(encoder.encode(`${head}data: ${ev.data}\n\n`));
            });
            c.req.raw.signal.addEventListener(
              "abort",
              () => {
                unsubscribe?.();
                unsubscribe = null;
                try {
                  controller.close();
                } catch {
                  // already closed
                }
              },
              { once: true },
            );
          },
          cancel: () => {
            unsubscribe?.();
            unsubscribe = null;
          },
        });
        return new Response(stream, {
          headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
          },
        });
      });

      const scopeApp = new Hono<AppEnv>();
      scopeApp.post("/ensure", async (c) => {
        const body = (await c.req.json()) as { containers: ScopeContainer[] };
        return c.json({ inode: nodes.ensure(body.containers) });
      });
      scopeApp.post("/resolve", async (c) => {
        const body = (await c.req.json()) as { containers: ScopeContainer[] };
        return c.json({ inode: nodes.walk(body.containers) });
      });
      scopeApp.post("/unlink", async (c) => {
        const body = (await c.req.json()) as { parentId: number; kind: string; slug: string };
        return c.json({ inode: nodes.unlink(body.parentId, body.kind, body.slug) });
      });

      const settingsApp = new Hono<AppEnv>();
      settingsApp.get("/kv/:key", (c) => {
        const key = c.req.param("key");
        return c.json({ key, value: settings.get(key) });
      });
      settingsApp.put("/kv/:key", async (c) => {
        const key = c.req.param("key");
        const body = (await c.req.json()) as { value: string };
        settings.set(key, body.value);
        return c.json({ key, value: settings.get(key) });
      });
      settingsApp.put("/proxy", async (c) => {
        const body = (await c.req.json()) as ProxySettings;
        settings.set("outbound_proxy", JSON.stringify(body));
        proxy.apply(body);
        return c.json({ ok: true, applied: body });
      });

      return {
        api: {},
        bind: {
          "l1.auth": authApp,
          "l1.events": eventsApp,
          "l1.scope": scopeApp,
          "l1.settings": settingsApp,
        },
      };
    },
  };
  return {
    specifier: "test-l1-probe",
    file: "/virtual/test-l1-probe/index.js",
    stamp: 1,
    modules: [mod],
    replaces: [],
    ifaces: { ifaces: {}, types: {} },
  };
}

function makeHelloPlugin(version: string): LoadedPlugin {
  const mod: ModuleDef = {
    manifest: {
      name: "TestHelloPlugin",
      kind: "component",
      children: [],
      provides: { TestHelloPlugin: "test-hello-plugin#TestHelloPlugin" },
      requires: {},
      contributes: {
        "HttpModule.routes": [
          { id: "test-hello.route", prefix: "/api/plugin-hello", auth: "none", order: 50 },
        ],
      },
    },
    create: () => {
      const app = new Hono<AppEnv>();
      app.get("/", (c) => c.json({ version }));
      return {
        api: { TestHelloPlugin: {} },
        bind: { "test-hello.route": app },
      };
    },
  };
  return {
    specifier: "test-hello-plugin",
    file: "/virtual/test-hello-plugin/index.js",
    stamp: version === "v1" ? 1 : 2,
    modules: [mod],
    replaces: [],
    ifaces: {
      ifaces: {
        "test-hello-plugin#TestHelloPlugin": { name: "TestHelloPlugin", methods: {}, slots: {} },
      },
      types: {},
    },
  };
}

describe("Phase 6: Standalone L0 + L1 cold-boot acceptance gate", () => {
  const tempDirs: string[] = [];
  let running: RunningL1Server | null = null;

  afterEach(async () => {
    if (running) {
      await running.close();
      running = null;
    }
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("generates a self-contained L1 ifaces.json with zero L2+ refs and passes full cold-boot E2E", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-l1-cold-boot-"));
    tempDirs.push(tmp);
    const ifacesOut = path.join(tmp, "l1-ifaces.json");

    // 1. Generate standalone L1 ifaces.json scanning ONLY L0 + 8 L1 packages + l1-root.ts
    execFileSync(
      process.execPath,
      [
        GEN_IFACES,
        "--project",
        "tsconfig.l1.json",
        "--sources",
        "src/l1",
        "--sources",
        "../core/src",
        "--sources",
        "../hmr/src",
        "--sources",
        "../../library/db/src",
        "--sources",
        "../../library/events/src",
        "--sources",
        "../../library/net/src",
        "--sources",
        "../../library/scope/src",
        "--sources",
        "../../library/setting/src",
        "--sources",
        "../../library/auth/src",
        "--sources",
        "../../library/http/src",
        "--sources",
        "../../library/plugin-host/src",
        "--exclude",
        "../../library/*/src/web/**",
        "--out",
        ifacesOut,
      ],
      { cwd: SERVER_DIR, stdio: "pipe" },
    );

    const rawJson = await fs.readFile(ifacesOut, "utf8");
    const parsed = JSON.parse(rawJson) as {
      ifaces: IfaceTable;
      types?: Record<string, unknown>;
      modules: Record<string, Manifest>;
    };

    // Assert zero L2+ references anywhere in the generated L1 table
    for (const forbidden of FORBIDDEN_PACKAGES) {
      expect(rawJson).not.toContain(forbidden);
    }
    expect(parsed.modules.L1Root).toBeDefined();

    // 2. Cold-boot real HTTP server with ONLY L0 + 8 L1 packages + v1 test plugin
    const appliedProxies: ProxySettings[] = [];
    let pluginVersion = "v1";
    const dataRoot = path.join(tmp, "data");

    running = await bootL1Server({
      root: dataRoot,
      ifaces: {
        ifaces: parsed.ifaces,
        types: (parsed.types ?? {}) as Record<string, never>,
      } as unknown as IfaceTable,
      manifests: parsed.modules,
      authOptions: {
        seedAdminPassword: "test-l1-password",
        authSessionTtlMs: 24 * 60 * 60 * 1000,
        authSessionRenewMs: 23 * 60 * 60 * 1000,
      },
      applyProxy: (settings) => {
        appliedProxies.push(settings);
      },
      pluginHost: () => {
        const host = new PluginHost();
        host.use(makeL1ProbePlugin());
        host.use(makeHelloPlugin(pluginVersion));
        return host;
      },
    });

    const baseUrl = running.endpoint.apiOrigin();
    expect(running.endpoint.port()).toBeGreaterThan(0);
    expect(baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

    // 3. Audit SQLite schema: ONLY the 7 L1 tables exist (zero business tables!)
    const db = running.tree.api<Db>("DbModule", "db");
    const tables = (
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .all() as { name: string }[]
    ).map((r) => r.name);
    expect(tables).toEqual([
      "auth_sessions",
      "schema_migrations",
      "scope_dentries",
      "scope_inodes",
      "server_settings",
      "ui_prefs",
      "users",
    ]);

    // 4. Admin login + authenticated identity check
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({ userId: "admin", password: "test-l1-password" }),
    });
    expect(loginRes.status).toBe(200);
    const setCookie = loginRes.headers.get("set-cookie");
    expect(setCookie).toContain("penguin_session=");
    const cookie = setCookie!.split(";")[0]!;

    const meRes = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookie } });
    expect(meRes.status).toBe(200);
    expect(await meRes.json()).toEqual({ userId: "admin", isAdmin: true });

    // 5. EventHub SSE over live HTTP (/api/events)
    const sseAbort = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/events`, {
      headers: { Cookie: cookie },
      signal: sseAbort.signal,
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get("content-type")).toContain("text/event-stream");
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    const firstChunk = decoder.decode((await reader.read()).value);
    expect(firstChunk).toContain("event: hello");

    running.events.publish(userChannelKey("admin"), { ok: true }, "l1_ping");
    const secondChunk = decoder.decode((await reader.read()).value);
    expect(secondChunk).toContain("event: l1_ping");
    expect(secondChunk).toContain('{"ok":true}');
    sseAbort.abort();

    // 6. Scope VFS CRUD over HTTP
    const ensureRes = await fetch(`${baseUrl}/api/l1/scope/ensure`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie, Origin: baseUrl },
      body: JSON.stringify({
        containers: [
          { kind: "tenant", id: "acme" },
          { kind: "workspace", id: "alpha" },
        ],
      }),
    });
    expect(ensureRes.status).toBe(200);
    const { inode } = (await ensureRes.json()) as { inode: { id: number; kind: string } };
    expect(inode.id).toBeGreaterThan(0);

    const resolveRes = await fetch(`${baseUrl}/api/l1/scope/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie, Origin: baseUrl },
      body: JSON.stringify({
        containers: [
          { kind: "tenant", id: "acme" },
          { kind: "workspace", id: "alpha" },
        ],
      }),
    });
    expect(((await resolveRes.json()) as { inode: { id: number } }).inode.id).toBe(inode.id);

    const tenantRes = await fetch(`${baseUrl}/api/l1/scope/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie, Origin: baseUrl },
      body: JSON.stringify({ containers: [{ kind: "tenant", id: "acme" }] }),
    });
    const tenantId = ((await tenantRes.json()) as { inode: { id: number } }).inode.id;
    const unlinkRes = await fetch(`${baseUrl}/api/l1/scope/unlink`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie, Origin: baseUrl },
      body: JSON.stringify({ parentId: tenantId, kind: "workspace", slug: "alpha" }),
    });
    expect(unlinkRes.status).toBe(200);

    const afterUnlinkRes = await fetch(`${baseUrl}/api/l1/scope/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie, Origin: baseUrl },
      body: JSON.stringify({
        containers: [
          { kind: "tenant", id: "acme" },
          { kind: "workspace", id: "alpha" },
        ],
      }),
    });
    expect(((await afterUnlinkRes.json()) as { inode: unknown }).inode).toBeNull();

    // 7. Settings KV + OutboundProxy switch over HTTP
    const setKvRes = await fetch(`${baseUrl}/api/l1/settings/kv/greeting`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: cookie, Origin: baseUrl },
      body: JSON.stringify({ value: "hello-l1" }),
    });
    expect(setKvRes.status).toBe(200);
    const getKvRes = await fetch(`${baseUrl}/api/l1/settings/kv/greeting`, {
      headers: { Cookie: cookie },
    });
    expect(await getKvRes.json()).toEqual({ key: "greeting", value: "hello-l1" });

    const proxyPayload: ProxySettings = {
      proxyForApp: true,
      proxyUrl: "http://127.0.0.1:7890",
    };
    const proxyRes = await fetch(`${baseUrl}/api/l1/settings/proxy`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: cookie, Origin: baseUrl },
      body: JSON.stringify(proxyPayload),
    });
    expect(proxyRes.status).toBe(200);
    expect(appliedProxies).toEqual([proxyPayload]);

    // 8. Minimal test plugin loaded (v1) + hot-reload via Reassembly (v2) on same live port
    const v1Res = await fetch(`${baseUrl}/api/plugin-hello`);
    expect(v1Res.status).toBe(200);
    expect(await v1Res.json()).toEqual({ version: "v1" });

    pluginVersion = "v2";
    const reassembly = running.tree.api<Reassembly>("AppReassembly", "reassembly");
    expect(await reassembly.reassemble()).toBe(true);

    const v2Res = await fetch(`${baseUrl}/api/plugin-hello`);
    expect(v2Res.status).toBe(200);
    expect(await v2Res.json()).toEqual({ version: "v2" });

    // 9. Graceful shutdown
    await running.close();
    running = null;
  }, 30_000);
});
