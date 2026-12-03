/**
 * Real-process L2 → L3 delivery:
 * - Given a Codex rollout and a hook spool event, the adapter daemon captures the session,
 *   delivers it to a separately spawned rsi-server, and the session becomes readable through
 *   `/console/v1/sessions`.
 */
import { execSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

const ROOT = path.resolve(process.cwd(), "../..");
const SERVER_BIN = path.resolve(process.cwd(), "dist", "bin.js");
const ADAPTER_BIN = path.resolve(ROOT, "packages", "rsi-adapter", "dist", "bin.js");

function build(filter: string): void {
  execSync(`pnpm --filter ${filter} build`, {
    cwd: ROOT,
    stdio: "ignore",
    timeout: 120_000,
  });
}

function waitForLine(child: ChildProcess, pattern: RegExp): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      output += chunk.toString("utf8");
      const match = pattern.exec(output);
      if (match !== null) resolve(match[1] ?? match[0]);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      output += chunk.toString("utf8");
    });
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code !== 0) reject(new Error(`process exited with ${code}: ${output}`));
    });
  });
}

async function waitForSession(
  l3Url: string,
  consoleToken: string,
  sourceId: string,
  sessionId: string,
): Promise<void> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const res = await fetch(`${l3Url}/console/v1/sessions?source_id=${sourceId}`, {
      headers: { authorization: `Bearer ${consoleToken}` },
    });
    if (res.status === 200) {
      const body = (await res.json()) as { sessions: Array<{ session_id: string }> };
      if (body.sessions.some((session) => session.session_id === sessionId)) return;
    }
    if (Date.now() > deadline) {
      throw new Error(`session ${sessionId} did not reach L3`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

describe("real-process adapter → server delivery", () => {
  const children: ChildProcess[] = [];
  const dirs: string[] = [];

  beforeAll(() => {
    build("@prismshadow/rsi-server");
    build("@prismshadow/rsi-adapter");
  }, 180_000);

  afterEach(async () => {
    while (children.length > 0) {
      const child = children.pop()!;
      child.kill("SIGTERM");
      await new Promise<void>((resolve) => {
        if (child.exitCode !== null) resolve();
        else child.once("exit", () => resolve());
      });
    }
    while (dirs.length > 0) {
      await rm(dirs.pop()!, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it("captures a Codex spool event and delivers it to the L3 session list", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "rsi-e2e-"));
    dirs.push(root);
    const codexHome = path.join(root, "codex");
    const day = path.join(codexHome, "sessions", "2026", "12", "02");
    mkdirSync(day, { recursive: true });
    writeFileSync(
      path.join(day, "rollout-s1.jsonl"),
      [
        JSON.stringify({
          timestamp: "2026-12-02T00:00:00.000Z",
          type: "session_meta",
          payload: {
            id: "sess-1",
            cwd: "/proj/a",
            timestamp: "2026-12-02T00:00:00.000Z",
            cli_version: "0.173.0",
          },
        }),
        JSON.stringify({
          timestamp: "2026-12-02T00:00:01.000Z",
          type: "event_msg",
          payload: { type: "user_message", message: "hello" },
        }),
        JSON.stringify({
          timestamp: "2026-12-02T00:00:02.000Z",
          type: "event_msg",
          payload: { type: "agent_message", message: "hi" },
        }),
      ].join("\n") + "\n",
      "utf8",
    );

    const serverData = path.join(root, "server-data");
    const server = spawn(
      process.execPath,
      [SERVER_BIN, "serve", "--host", "127.0.0.1", "--port", "0", "--data-dir", serverData],
      {
        env: { ...process.env, RSI_ADMIN_TOKEN: "" },
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      },
    );
    children.push(server);
    const l3Url = await waitForLine(server, /listening (http:\/\/\S+)/);
    expect(existsSync(path.join(serverData, "rsi.db"))).toBe(true);
    expect(existsSync(path.join(serverData, "blobs"))).toBe(true);
    expect(existsSync(path.join(serverData, "admin-token"))).toBe(true);
    expect(existsSync(path.join(serverData, "server.lock"))).toBe(true);
    const adminToken = readFileSync(path.join(serverData, "admin-token"), "utf8").trim();
    const health = await fetch(`${l3Url}/healthz`);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ ok: true });

    const admin = async (pathName: string, body: unknown) => {
      const res = await fetch(`${l3Url}${pathName}`, {
        method: "POST",
        headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(res.ok).toBe(true);
      return (await res.json()) as Record<string, any>;
    };
    await admin("/admin/v1/sources", {
      source_id: "src-e2e",
      project_id: "p1",
      harness_type: "codex",
      connection_modes: ["push"],
      access_level: "white_box",
      capabilities: {
        traces: { list: true, pull: true, push: true, source_replay: true },
        skills: {
          pull: true,
          push: true,
          rollback: true,
          needs_manual_approval: false,
          scopes: [],
          writable: true,
        },
        hooks: { install: true, events: ["Stop", "SessionEnd"] },
        eval: { run: false },
      },
    });
    const ingest = await admin("/admin/v1/sources/src-e2e/tokens", {
      role: "ingest",
      name: "e2e-ingest",
    });
    const consoleToken = (
      await admin("/admin/v1/console-tokens", { project_id: "p1", name: "e2e-wb" })
    ).secret as string;

    const stateDir = path.join(root, "adapter-state");
    const adapter = spawn(
      process.execPath,
      [
        ADAPTER_BIN,
        "serve",
        "--driver",
        "codex",
        "--codex-home",
        codexHome,
        "--state-dir",
        stateDir,
        "--source-id",
        "src-e2e",
        "--server-url",
        l3Url,
        "--port",
        "0",
      ],
      {
        env: {
          ...process.env,
          RSI_INGEST_TOKEN: ingest.secret as string,
          RSI_ADAPTER_CONNECTION_MODES: "push",
        },
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      },
    );
    children.push(adapter);
    await waitForLine(adapter, /http:\/\/\S+/);

    const ready = path.join(stateDir, "spool", "ready");
    mkdirSync(ready, { recursive: true });
    writeFileSync(
      path.join(ready, "evt-1.json"),
      JSON.stringify({
        event_id: "evt-1",
        hook_id: "hook-1",
        source_id: "src-e2e",
        session_id: "sess-1",
        observed_at: "2026-12-02T00:00:03.000Z",
        transcript_path: null,
        payload: {},
      }),
      "utf8",
    );

    await waitForSession(l3Url, consoleToken, "src-e2e", "sess-1");
    const detail = await fetch(`${l3Url}/console/v1/sessions/src-e2e/sess-1`, {
      headers: { authorization: `Bearer ${consoleToken}` },
    });
    expect(detail.status).toBe(200);
    const detailBody = (await detail.json()) as {
      session: { session_id: string; source_id: string; visibility: Record<string, string> };
      revision: { revision: number };
      records: unknown[];
    };
    expect(detailBody).toMatchObject({
      session: { session_id: "sess-1", source_id: "src-e2e" },
      revision: { revision: 1 },
    });
    expect(detailBody.records.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(detailBody.records)).toContain("hello");
    expect(detailBody.session.visibility.messages).toBe("available");
  }, 60_000);
});
