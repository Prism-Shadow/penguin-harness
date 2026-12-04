/**
 * `penguin rsi` orchestration (commands/rsi-stack.ts): idempotent up, status, down with
 * injectable effects — no real rsi-server or rsi-adapter required.
 */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerRsiCommand } from "../src/commands/rsi.js";
import {
  realEffects,
  resolveRsiBinary,
  rsiDown,
  rsiStatus,
  rsiUp,
  type RsiStackEffects,
  type RsiUpOptions,
} from "../src/commands/rsi-stack.js";
import type { Messages } from "@prismshadow/penguin-server/cli";

function healthzBodyForUrl(url: string): Record<string, unknown> | null {
  try {
    const port = Number(new URL(url).port || "80");
    if (port % 2 === 0) {
      return {
        ok: true,
        service: "rsi-adapter",
        harness_type: "codex",
        protocol_version: "v1",
      };
    }
    return { ok: true, service: "rsi-server", protocol_version: "v1" };
  } catch {
    return null;
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (addr === null || typeof addr === "string") {
        srv.close(() => reject(new Error("no ephemeral port")));
        return;
      }
      const { port } = addr;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function baseEffects(
  root: string,
  over: Partial<RsiStackEffects> & {
    fetchImpl?: RsiStackEffects["fetch"];
    files?: Record<string, string>;
  },
): RsiStackEffects {
  const files = new Map(Object.entries(over.files ?? {}));
  const l3Dir = path.join(root, "l3");
  const l2Dir = path.join(root, "l2");
  files.set(path.join(l3Dir, "admin-token"), "admin-secret\n");

  const defaultFetch: RsiStackEffects["fetch"] = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url.endsWith("/healthz") && method === "GET") {
      const body = healthzBodyForUrl(url);
      if (body === null) return new Response("bad url", { status: 500 });
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.endsWith("/v1/hooks") && method === "POST") {
      return new Response(JSON.stringify({ installed: true }), { status: 200 });
    }
    if (url.endsWith("/admin/v1/sources") && method === "POST") {
      return new Response(JSON.stringify({ source: { source_id: "codex-local" } }), {
        status: 200,
      });
    }
    if (url.includes("/admin/v1/sources/") && url.endsWith("/tokens") && method === "POST") {
      const role = String(init?.body ?? "").includes('"ingest"') ? "ingest" : "control";
      return new Response(JSON.stringify({ secret: `${role}-secret` }), { status: 201 });
    }
    if (url.endsWith("/admin/v1/console-tokens") && method === "POST") {
      return new Response(JSON.stringify({ secret: "console-secret" }), { status: 201 });
    }
    if (url.endsWith("/console/v1/session") && method === "GET") {
      return new Response(JSON.stringify({ proof_keys: [{ kid: "k1", public_key: "abc" }] }), {
        status: 200,
      });
    }
    if (url.includes("/console/v1/sources/") && url.endsWith("/health") && method === "GET") {
      return new Response(JSON.stringify({ active_skills: [{ name: "a" }] }), { status: 200 });
    }
    if (url.includes("/console/v1/sessions") && method === "GET") {
      return new Response(JSON.stringify({ total: 3, sessions: [] }), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  };

  let nowMs = 0;
  const spawns: unknown[] = [];
  const killed: unknown[] = [];
  let nextPid = 9000;

  const fx: RsiStackEffects = {
    fetch: over.fetchImpl ?? over.fetch ?? defaultFetch,
    spawnDetached:
      over.spawnDetached ??
      (async (req) => {
        spawns.push(req);
        return { ok: true };
      }),
    killPid: (pid, signal) => {
      killed.push([pid, signal]);
    },
    isPidAlive: over.isPidAlive ?? (() => false),
    sleep: async (ms) => {
      nowMs += ms;
    },
    now: () => new Date(nowMs),
    resolveBinary: () => ({ command: "node", prefixArgs: ["/fake/bin.js"] }),
    env: { ...process.env },
    homedir: () => root,
    platform: over.platform ?? "linux",
    readTextFile: async (filePath) => {
      if (files.has(filePath)) return files.get(filePath)!;
      try {
        return await fs.promises.readFile(filePath, "utf8");
      } catch {
        return null;
      }
    },
    writeFileAtomic: async (filePath, content) => {
      files.set(filePath, content);
      await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
      await fs.promises.writeFile(filePath, content, { mode: 0o600 });
    },
    mkdir: async (dir) => {
      await fs.promises.mkdir(dir, { recursive: true });
    },
    ...over,
  };

  Object.assign(fx, {
    __spawns: spawns,
    __killed: killed,
    __setPidAlive: (pid: number, alive: boolean) => {
      fx.isPidAlive = (p) => (p === pid ? alive : false);
    },
    __nextPid: () => nextPid++,
  });

  return fx;
}

describe("resolveRsiBinary", () => {
  const priorServer = process.env.PENGUIN_RSI_SERVER_BIN;
  afterEach(() => {
    if (priorServer === undefined) delete process.env.PENGUIN_RSI_SERVER_BIN;
    else process.env.PENGUIN_RSI_SERVER_BIN = priorServer;
  });

  it("uses PENGUIN_RSI_SERVER_BIN when set", () => {
    process.env.PENGUIN_RSI_SERVER_BIN = "/custom/penguin-rsi-server";
    expect(resolveRsiBinary("server")).toEqual({
      command: "/custom/penguin-rsi-server",
      prefixArgs: [],
    });
  });
});

describe("rsiUp", () => {
  let root: string;
  beforeEach(() => {
    root = tempDir("penguin-rsi-up-");
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("registers the source with harness_type, pull+push modes, and L2 endpoint_url", async () => {
    const l3Dir = path.join(root, "l3");
    const l2Dir = path.join(root, "l2");
    const sourceBodies: Record<string, unknown>[] = [];
    const inner = baseEffects(root, {});
    const fx: RsiStackEffects = {
      ...inner,
      fetch: async (input, init) => {
        if (String(input).endsWith("/admin/v1/sources") && init?.method === "POST") {
          sourceBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        }
        return inner.fetch(input, init);
      },
    };
    const result = await rsiUp(
      {
        driver: "codex",
        l3Port: 17373,
        l2Port: 17374,
        l3DataDir: l3Dir,
        l2StateDir: l2Dir,
        handoffFile: path.join(l3Dir, "workbench-handoff.json"),
        installHooks: false,
      },
      fx,
    );
    expect(result.ok).toBe(true);
    expect(sourceBodies.length).toBeGreaterThanOrEqual(2);
    expect(sourceBodies.at(-1)).toMatchObject({
      source_id: "codex-local",
      project_id: "default_project",
      harness_type: "codex",
      access_level: "black_box",
      connection_modes: ["push", "pull"],
      endpoint_url: "http://127.0.0.1:17374",
      control_token: "control-secret",
    });
  });

  it("converges when L3 and L2 are already healthy", async () => {
    const l3Dir = path.join(root, "l3");
    const l2Dir = path.join(root, "l2");
    const fx = baseEffects(root, {});
    const result = await rsiUp(
      {
        l3DataDir: l3Dir,
        l2StateDir: l2Dir,
        handoffFile: path.join(l3Dir, "workbench-handoff.json"),
        installHooks: true,
      },
      fx,
    );
    expect(result.ok).toBe(true);
    expect(result.l3.status).toBe("already_running");
    expect(result.l2.status).toBe("already_running");
    expect(result.hooks?.status).toBe("installed");
    expect(result.active_skills).toBe(1);
    const handoffRaw = await fx.readTextFile(path.join(l3Dir, "workbench-handoff.json"));
    expect(handoffRaw).toContain("console-secret");
    expect(handoffRaw).not.toContain("admin-secret");
    expect(handoffRaw).not.toContain("ingest-secret");
    const creds = await fx.readTextFile(path.join(l2Dir, "local-credentials.json"));
    expect(creds).toContain("ingest-secret");
    expect(creds).toContain("control-secret");
  });

  it("reuses a valid handoff and does not include secrets in the result", async () => {
    const l3Dir = path.join(root, "l3");
    const l2Dir = path.join(root, "l2");
    const handoffPath = path.join(l3Dir, "workbench-handoff.json");
    const existingHandoff = {
      version: 1,
      l3_url: "http://127.0.0.1:7373",
      console_token: "existing-console",
      project_id: "default_project",
      agent_id: null,
      source_id: "codex-local",
      driver: "codex",
      updated_at: "2026-01-01T00:00:00.000Z",
    };
    let consoleMinted = 0;
    const inner = baseEffects(root, {
      files: {
        [path.join(l3Dir, "admin-token")]: "admin-secret\n",
        [handoffPath]: `${JSON.stringify(existingHandoff)}\n`,
        [path.join(l2Dir, "local-credentials.json")]: JSON.stringify({
          version: 1,
          source_id: "codex-local",
          ingest_token: "ingest-secret",
          control_token: "control-secret",
          updated_at: "2026-01-01T00:00:00.000Z",
        }),
      },
    });
    const fx: RsiStackEffects = {
      ...inner,
      fetch: async (input, init) => {
        if (String(input).endsWith("/admin/v1/console-tokens")) consoleMinted += 1;
        return inner.fetch(input, init);
      },
    };
    const result = await rsiUp(
      {
        l3DataDir: l3Dir,
        l2StateDir: l2Dir,
        handoffFile: handoffPath,
        installHooks: false,
      },
      fx,
    );
    expect(result.ok).toBe(true);
    expect(consoleMinted).toBe(0);
    expect(JSON.stringify(result)).not.toContain("existing-console");
  });

  it("spawns L3 and L2 with serve args and L2 token env when stack is down", async () => {
    const l3Dir = path.join(root, "l3");
    const l2Dir = path.join(root, "l2");
    let l3Healthy = false;
    let l2Healthy = false;
    const inner = baseEffects(root, {});
    const fx: RsiStackEffects = {
      ...inner,
      fetch: async (input, init) => {
        const url = String(input);
        if (url.endsWith("/healthz") && (init?.method ?? "GET") === "GET") {
          const port = Number(new URL(url).port);
          if (port === 18373) {
            return new Response(
              JSON.stringify({ ok: true, service: "rsi-server", protocol_version: "v1" }),
              {
                status: l3Healthy ? 200 : 503,
                headers: { "content-type": "application/json" },
              },
            );
          }
          if (port === 18374) {
            return new Response(
              JSON.stringify({
                ok: true,
                service: "rsi-adapter",
                harness_type: "codex",
                protocol_version: "v1",
              }),
              { status: l2Healthy ? 200 : 503, headers: { "content-type": "application/json" } },
            );
          }
        }
        return inner.fetch(input, init);
      },
      spawnDetached: async (req) => {
        (inner as unknown as { __spawns: unknown[] }).__spawns.push(req);
        if (req.args.includes(l3Dir)) l3Healthy = true;
        if (req.args.includes(l2Dir)) l2Healthy = true;
        return { ok: true };
      },
    };
    const result = await rsiUp(
      {
        l3Port: 18373,
        l2Port: 18374,
        l3DataDir: l3Dir,
        l2StateDir: l2Dir,
        handoffFile: path.join(l3Dir, "workbench-handoff.json"),
        installHooks: false,
      },
      fx,
    );
    expect(result.ok).toBe(true);
    const spawns = (fx as unknown as { __spawns: { args: string[]; env: NodeJS.ProcessEnv }[] })
      .__spawns;
    expect(spawns.length).toBe(2);
    expect(spawns[0]?.args).toEqual(
      expect.arrayContaining(["serve", "--port", "18373", "--data-dir", l3Dir]),
    );
    const l2Spawn = spawns[1]!;
    expect(l2Spawn.args).toEqual(
      expect.arrayContaining([
        "serve",
        "--driver",
        "codex",
        "--port",
        "18374",
        "--state-dir",
        l2Dir,
        "--server-url",
        "http://127.0.0.1:18373",
      ]),
    );
    expect(l2Spawn.env.RSI_INGEST_TOKEN).toBe("ingest-secret");
    expect(l2Spawn.env.RSI_CONTROL_TOKEN).toBe("control-secret");
  });

  it("uses RSI_ADMIN_TOKEN when admin-token file is absent", async () => {
    const l3Dir = path.join(root, "l3");
    const l2Dir = path.join(root, "l2");
    const inner = baseEffects(root, {});
    const readWithoutAdmin = async (filePath: string) => {
      if (filePath.endsWith("admin-token")) return null;
      return inner.readTextFile(filePath);
    };
    const fx: RsiStackEffects = {
      ...inner,
      env: { ...process.env, RSI_ADMIN_TOKEN: "env-admin" },
      readTextFile: readWithoutAdmin,
    };
    const result = await rsiUp(
      {
        l3DataDir: l3Dir,
        l2StateDir: l2Dir,
        handoffFile: path.join(l3Dir, "workbench-handoff.json"),
        installHooks: false,
      },
      fx,
    );
    expect(result.ok).toBe(true);
  });

  it("returns l2 not_started when admin token is missing", async () => {
    const l3Dir = path.join(root, "l3");
    const l2Dir = path.join(root, "l2");
    const inner = baseEffects(root, {});
    const fx: RsiStackEffects = {
      ...inner,
      env: { ...process.env },
      readTextFile: async (filePath) => {
        if (filePath.endsWith("admin-token")) return null;
        return inner.readTextFile(filePath);
      },
    };
    delete fx.env.RSI_ADMIN_TOKEN;
    const result = await rsiUp(
      {
        l3DataDir: l3Dir,
        l2StateDir: l2Dir,
        handoffFile: path.join(l3Dir, "workbench-handoff.json"),
        installHooks: false,
      },
      fx,
    );
    expect(result.ok).toBe(false);
    expect(result.l2.status).toBe("not_started");
  });

  it("fails fast when spawn returns ENOENT without waiting on health", async () => {
    const l3Dir = path.join(root, "l3");
    const l2Dir = path.join(root, "l2");
    let slept = 0;
    const fx = baseEffects(root, {
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.endsWith("/healthz")) {
          return new Response("down", { status: 503 });
        }
        return new Response("not found", { status: 404 });
      },
      spawnDetached: async () => ({ ok: false, error: "spawn ENOENT" }),
      sleep: async (ms) => {
        slept += ms;
      },
    });
    const result = await rsiUp(
      {
        l3DataDir: l3Dir,
        l2StateDir: l2Dir,
        handoffFile: path.join(l3Dir, "handoff.json"),
        installHooks: false,
      },
      fx,
    );
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("ENOENT");
    expect(slept).toBe(0);
  });

  it("rejects a non-rsi-server process on the L3 port", async () => {
    const l3Dir = path.join(root, "l3");
    const l2Dir = path.join(root, "l2");
    const fx = baseEffects(root, {
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.endsWith("/healthz") && (init?.method ?? "GET") === "GET") {
          return new Response(
            JSON.stringify({ ok: true, service: "other-app", protocol_version: "v1" }),
            {
              status: 200,
              headers: { "content-type": "application/json" },
            },
          );
        }
        return new Response("not found", { status: 404 });
      },
    });
    const result = await rsiUp(
      {
        l3Port: 19373,
        l2Port: 19374,
        l3DataDir: l3Dir,
        l2StateDir: l2Dir,
        handoffFile: path.join(l3Dir, "handoff.json"),
        installHooks: false,
      },
      fx,
    );
    expect(result.ok).toBe(false);
    expect(result.l2.status).toBe("not_started");
    expect(result.detail).toContain("expected rsi-server");
  });
});

describe("registerRsiCommand", () => {
  it("parses --no-install-hooks for rsi up", async () => {
    const rsiStack = await import("../src/commands/rsi-stack.js");
    const spy = vi.spyOn(rsiStack, "rsiUp").mockResolvedValue({
      ok: true,
      l3_url: "http://127.0.0.1:7373",
      l2_url: "http://127.0.0.1:7374",
      project_id: "default_project",
      source_id: "codex-local",
      agent_id: null,
      driver: "codex",
      handoff_file: "/tmp/handoff.json",
      l3: { status: "already_running", healthy: true },
      l2: { status: "already_running", healthy: true },
    });
    const rsi = new Command("rsi");
    registerRsiCommand(rsi, {} as Messages);
    await rsi.parseAsync(["up", "--no-install-hooks", "--json"], { from: "user" });
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ installHooks: false } satisfies Partial<RsiUpOptions>),
      rsiStack.realEffects,
    );
    spy.mockRestore();
  });
});

describe("rsiStatus", () => {
  let root: string;
  beforeEach(() => {
    root = tempDir("penguin-rsi-status-");
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("reports health and session count when handoff is valid", async () => {
    const l3Dir = path.join(root, "l3");
    const l2Dir = path.join(root, "l2");
    const handoffPath = path.join(l3Dir, "workbench-handoff.json");
    const fx = baseEffects(root, {
      files: {
        [path.join(l3Dir, "admin-token")]: "admin-secret\n",
        [handoffPath]: JSON.stringify({
          version: 1,
          l3_url: "http://127.0.0.1:7373",
          console_token: "console-secret",
          project_id: "default_project",
          agent_id: null,
          source_id: "codex-local",
          driver: "codex",
          updated_at: "2026-01-01T00:00:00.000Z",
        }),
      },
    });
    const status = await rsiStatus(
      { l3DataDir: l3Dir, l2StateDir: l2Dir, handoffFile: handoffPath },
      fx,
    );
    expect(status.l3.healthy).toBe(true);
    expect(status.l2.healthy).toBe(true);
    expect(status.handoff.valid).toBe(true);
    expect(status.active_skills).toBe(1);
    expect(status.session_count).toBe(3);
  });

  it("does not report a dead lock PID as the running pid", async () => {
    const l3Dir = path.join(root, "l3");
    const l2Dir = path.join(root, "l2");
    const fx = baseEffects(root, {
      files: {
        [path.join(l3Dir, "server.lock")]: JSON.stringify({
          pid: 999,
          port: 7373,
          host: "127.0.0.1",
          startedAt: "",
        }),
        [path.join(l2Dir, "adapter.lock")]: "1001\n",
      },
      isPidAlive: () => false,
    });
    const status = await rsiStatus(
      { l3DataDir: l3Dir, l2StateDir: l2Dir, handoffFile: path.join(l3Dir, "h.json") },
      fx,
    );
    expect(status.l3.pid).toBeNull();
    expect(status.l2.pid).toBeNull();
    expect(status.l3.healthy).toBe(true);
  });
});

describe("rsiDown", () => {
  let root: string;
  beforeEach(() => {
    root = tempDir("penguin-rsi-down-");
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("is idempotent when nothing is running", async () => {
    const fx = baseEffects(root, {
      isPidAlive: () => false,
      fetchImpl: async (input, init) => {
        if (String(input).endsWith("/healthz")) {
          return new Response("down", { status: 503 });
        }
        return new Response("not found", { status: 404 });
      },
    });
    expect(
      await rsiDown({ l3DataDir: path.join(root, "l3"), l2StateDir: path.join(root, "l2") }, fx),
    ).toEqual({
      ok: true,
      l2_stopped: true,
      l3_stopped: true,
    });
  });

  it("signals live pids from lock files", async () => {
    const l3Dir = path.join(root, "l3");
    const l2Dir = path.join(root, "l2");
    await fs.promises.mkdir(l3Dir, { recursive: true });
    await fs.promises.mkdir(l2Dir, { recursive: true });
    await fs.promises.writeFile(
      path.join(l3Dir, "server.lock"),
      JSON.stringify({ pid: 42, port: 7373, host: "127.0.0.1", startedAt: "" }),
    );
    await fs.promises.writeFile(path.join(l2Dir, "adapter.lock"), "84\n");
    const killed: unknown[] = [];
    let alive = new Set([42, 84]);
    const fx = baseEffects(root, {
      killPid: (pid, signal) => {
        killed.push([pid, signal]);
        if (pid < 0) alive.delete(-pid);
        else alive.delete(pid);
      },
      isPidAlive: (pid) => alive.has(pid),
      fetchImpl: async (input, init) => {
        if (String(input).endsWith("/healthz")) {
          return new Response("down", { status: 503 });
        }
        return new Response("not found", { status: 404 });
      },
    });
    const result = await rsiDown({ l3DataDir: l3Dir, l2StateDir: l2Dir }, fx);
    expect(result.ok).toBe(true);
    expect(killed.length).toBe(2);
  });

  it("returns ok false when L3 stays healthy without a lock file", async () => {
    const l3Dir = path.join(root, "l3");
    const l2Dir = path.join(root, "l2");
    const fx = baseEffects(root, { isPidAlive: () => false });
    const result = await rsiDown({ l3DataDir: l3Dir, l2StateDir: l2Dir }, fx);
    expect(result.ok).toBe(false);
    expect(result.l3_stopped).toBe(false);
    expect(result.detail).toContain("rsi-server still healthy");
  });

  it("signals the process group on posix", async () => {
    const l3Dir = path.join(root, "l3");
    const killed: unknown[] = [];
    let l3Alive = true;
    const fx = baseEffects(root, {
      platform: "linux",
      files: {
        [path.join(l3Dir, "server.lock")]: JSON.stringify({
          pid: 55,
          port: 7373,
          host: "127.0.0.1",
          startedAt: "",
        }),
      },
      isPidAlive: (pid) => pid === 55 && l3Alive,
      killPid: (pid, signal) => {
        killed.push([pid, signal]);
        if (pid === 55 || pid === -55) l3Alive = false;
      },
      fetchImpl: async (input, init) => {
        if (String(input).endsWith("/healthz")) {
          return new Response("gone", { status: 503 });
        }
        return new Response("not found", { status: 404 });
      },
    });
    await rsiDown({ l3DataDir: l3Dir, l2StateDir: path.join(root, "l2") }, fx);
    expect(killed).toContainEqual([-55, "SIGTERM"]);
  });
});

const builtServer = resolveRsiBinary("server");
const builtAdapter = resolveRsiBinary("adapter");
const hasBuiltBins =
  builtServer.prefixArgs.length === 1 &&
  builtAdapter.prefixArgs.length === 1 &&
  fs.existsSync(builtServer.prefixArgs[0]!) &&
  fs.existsSync(builtAdapter.prefixArgs[0]!);

describe.skipIf(!hasBuiltBins)("rsiUp / rsiStatus / rsiDown real-process roundtrip", () => {
  it("starts real L3 + L2 processes, writes valid handoff, reports installed Codex skills, is idempotent, and stops cleanly", async () => {
    const dir = tempDir("penguin-rsi-real-");
    const l3DataDir = path.join(dir, "l3");
    const l2StateDir = path.join(dir, "l2");
    const codexHome = path.join(dir, "codex-home");
    const handoffFile = path.join(l3DataDir, "workbench-handoff.json");
    const skillDir = path.join(codexHome, "skills", "demo-skill");
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(
      path.join(skillDir, "SKILL.md"),
      "---\nname: demo-skill\ndescription: Demo skill\n---\n# Demo\n",
      "utf8",
    );

    const l3Port = await freePort();
    const l2Port = await freePort();
    const opts = {
      driver: "codex" as const,
      projectId: "default_project",
      sourceId: "codex-real-test",
      l3Port,
      l2Port,
      l3DataDir,
      l2StateDir,
      codexHome,
      handoffFile,
      installHooks: true,
    };

    try {
      const first = await rsiUp(opts, realEffects);
      expect(first.ok).toBe(true);
      expect(["started", "already_running"]).toContain(first.l3.status);
      expect(["started", "already_running"]).toContain(first.l2.status);
      expect(first.hooks?.status).toBe("installed");
      expect(first.active_skills).toBe(1);
      expect(fs.existsSync(handoffFile)).toBe(true);
      expect(fs.existsSync(path.join(codexHome, "hooks.json"))).toBe(true);

      const handoff = JSON.parse(fs.readFileSync(handoffFile, "utf8")) as {
        l3_url: string;
        console_token: string;
      };
      expect(handoff.l3_url).toBe(`http://127.0.0.1:${l3Port}`);
      expect(handoff.console_token).toMatch(/^rsi_con_/);

      // Idempotent second run reuses both running processes and existing console token.
      const second = await rsiUp(opts, realEffects);
      expect(second.ok).toBe(true);
      expect(second.l3.status).toBe("already_running");
      expect(second.l2.status).toBe("already_running");
      const handoffAfter = JSON.parse(fs.readFileSync(handoffFile, "utf8")) as {
        console_token: string;
      };
      expect(handoffAfter.console_token).toBe(handoff.console_token);

      const status = await rsiStatus(opts, realEffects);
      expect(status.l3.healthy).toBe(true);
      expect(status.l2.healthy).toBe(true);
      expect(status.handoff.valid).toBe(true);
      expect(status.active_skills).toBe(1);
    } finally {
      const stopped = await rsiDown(opts, realEffects);
      expect(stopped.ok).toBe(true);
      await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 15, retryDelay: 100 });
    }
  }, 90_000);
});
