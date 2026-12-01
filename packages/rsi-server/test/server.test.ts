import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "../src/bin.js";
import { readServerLock } from "../src/lock.js";
import { startRsiServer } from "../src/server.js";
import { DEFAULT_CAPABILITIES } from "../src/service/validate.js";
import { AVAILABLE, recordsOf, snapshotPush } from "./helpers.js";

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "rsi-boot-"));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (dirs.length > 0) await rm(dirs.pop()!, { recursive: true, force: true });
});

function capture(): {
  io: { stdout: (line: string) => void; stderr: (line: string) => void };
  out: string[];
  err: string[];
} {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { stdout: (line) => out.push(line), stderr: (line) => err.push(line) }, out, err };
}

describe("startRsiServer", () => {
  it("serves healthz and traces.push on a real port, then releases the lock", async () => {
    const dataDir = await tempDir();
    const started = await startRsiServer({
      port: 0,
      dataDir,
      adminToken: "boot-admin",
      host: "127.0.0.1",
    });
    try {
      expect(started.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(readServerLock(dataDir)).toMatchObject({ pid: process.pid, port: started.port });

      const health = await fetch(`${started.url}/healthz`);
      expect(health.status).toBe(200);
      expect(await health.json()).toEqual({
        ok: true,
        service: "rsi-server",
        protocol_version: "v1",
      });

      const registered = await fetch(`${started.url}/admin/v1/sources`, {
        method: "POST",
        headers: { authorization: "Bearer boot-admin", "content-type": "application/json" },
        body: JSON.stringify({
          source_id: "src1",
          project_id: "p1",
          harness_type: "codex",
          capabilities: DEFAULT_CAPABILITIES,
          default_visibility: AVAILABLE,
        }),
      });
      expect(registered.status).toBe(201);
      const minted = await fetch(`${started.url}/admin/v1/sources/src1/tokens`, {
        method: "POST",
        headers: { authorization: "Bearer boot-admin", "content-type": "application/json" },
        body: JSON.stringify({ role: "ingest", name: "boot" }),
      });
      expect(minted.status).toBe(201);
      const secret = ((await minted.json()) as { secret: string }).secret;
      const pushed = await fetch(`${started.url}/v1/traces/push`, {
        method: "POST",
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: JSON.stringify(snapshotPush(recordsOf("boot"))),
      });
      expect(pushed.status).toBe(200);
      expect(await pushed.json()).toMatchObject({ accepted: "stored", stored_revision: 1 });

      await expect(startRsiServer({ port: 0, dataDir, adminToken: "boot-admin" })).rejects.toThrow(
        /already running/,
      );
    } finally {
      await started.close();
      await started.close();
    }
    expect(readServerLock(dataDir)).toBeNull();
    await expect(fetch(`${started.url}/healthz`)).rejects.toThrow();

    const again = await startRsiServer({ port: 0, dataDir, adminToken: "boot-admin" });
    try {
      expect((await fetch(`${again.url}/healthz`)).status).toBe(200);
    } finally {
      await again.close();
    }
  });
});

describe("cli", () => {
  it("prints a stable admin token and reports status from the lock", async () => {
    const dataDir = await tempDir();
    const previous = process.env.RSI_ADMIN_TOKEN;
    delete process.env.RSI_ADMIN_TOKEN;
    try {
      const first = capture();
      expect(await runCli(["token", "--data-dir", dataDir], first.io)).toBe(0);
      const second = capture();
      expect(await runCli(["token", "--data-dir", dataDir], second.io)).toBe(0);
      expect(first.out).toEqual(second.out);
      expect(first.out[0]).toMatch(/^[A-Za-z0-9_-]{43}$/);

      const down = capture();
      expect(await runCli(["status", "--data-dir", dataDir], down.io)).toBe(1);
      expect(JSON.parse(down.out[0]!)).toMatchObject({ running: false });

      const started = await startRsiServer({ port: 0, dataDir, adminToken: first.out[0] });
      try {
        const up = capture();
        expect(await runCli(["status", "--data-dir", dataDir], up.io)).toBe(0);
        expect(JSON.parse(up.out[0]!)).toMatchObject({
          running: true,
          pid: process.pid,
          port: started.port,
          host: "127.0.0.1",
        });
      } finally {
        await started.close();
      }

      const usage = capture();
      expect(await runCli(["nope"], usage.io)).toBe(1);
      expect(usage.err.join("\n")).toMatch(/usage:/);
    } finally {
      if (previous === undefined) delete process.env.RSI_ADMIN_TOKEN;
      else process.env.RSI_ADMIN_TOKEN = previous;
    }
  });
});
