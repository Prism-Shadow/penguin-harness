/**
 * `penguin rsi` orchestration (commands/rsi-stack.ts): idempotent up, status, down with
 * injectable effects — no real rsi-server or rsi-adapter required.
 */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  realEffects,
  resolveRsiBinary,
  rsiDown,
  rsiStatus,
  rsiUp,
  type RsiStackEffects,
} from "../src/commands/rsi-stack.js";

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
      return new Response("ok", { status: 200 });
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
  const commands: unknown[] = [];
  const killed: unknown[] = [];
  let nextPid = 9000;

  const fx: RsiStackEffects = {
    fetch: over.fetchImpl ?? over.fetch ?? defaultFetch,
    spawnDetached: (req) => {
      spawns.push(req);
    },
    runCommand:
      over.runCommand ??
      (async (req) => {
        commands.push(req);
        return { code: 1, stderr: "codex not installed" };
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
    __commands: commands,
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
    expect(result.hooks?.status).toBe("failed");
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
      runCommand: async () => ({ code: 0, stderr: "" }),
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
    const fx = baseEffects(root, { isPidAlive: () => false });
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
        alive.delete(pid);
      },
      isPidAlive: (pid) => alive.has(pid),
    });
    const result = await rsiDown({ l3DataDir: l3Dir, l2StateDir: l2Dir }, fx);
    expect(result.ok).toBe(true);
    expect(killed.length).toBe(2);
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
      installHooks: false,
    };

    try {
      const first = await rsiUp(opts, realEffects);
      expect(first.ok).toBe(true);
      expect(first.l3.status).toBe("started");
      expect(first.l2.status).toBe("started");
      expect(first.active_skills).toBe(1);
      expect(fs.existsSync(handoffFile)).toBe(true);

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
  }, 30_000);
});
