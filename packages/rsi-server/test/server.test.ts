/**
 * Server boot, experiment recovery, and CLI:
 * - startRsiServer serves healthz and traces.push on a real port and releases the lock on close.
 * - Given stale queued/running runs, boot fails each run, marks its experiment and active stage
 *   failed, appends a terminal run.failed event, and SSE replay ends there while completed runs
 *   stay untouched.
 * - The CLI prints a stable admin token and reports lock status.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "../src/bin.js";
import { openRsiDatabase } from "../src/db.js";
import { readServerLock } from "../src/lock.js";
import { startRsiServer } from "../src/server.js";
import { DEFAULT_CAPABILITIES } from "../src/service/validate.js";
import { RsiRepo } from "../src/store/repo.js";
import type { RsiExperimentRunRow } from "../src/store/types.js";
import { AVAILABLE, admin, recordsOf, snapshotPush, source } from "./helpers.js";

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

describe("experiment run recovery on start", () => {
  it("fails stale queued/running experiment runs at boot and clears active_run", async () => {
    const dataDir = await tempDir();
    const at = "2026-11-30T00:00:00.000Z";
    const seeded = openRsiDatabase(path.join(dataDir, "rsi.db"));
    try {
      const repo = new RsiRepo(seeded);
      repo.upsertSource(source("src-stale", "p1"));
      repo.upsertExperiment({
        expId: "exp-stale",
        projectId: "p1",
        sourceId: "src-stale",
        agentId: null,
        benchmarkId: "bench-stale",
        benchmarkContentSha256: "a".repeat(64),
        skillName: "stale-helper",
        evalEnvironment: "target_harness",
        runsPerCase: 2,
        runtime: { provider: "custom", model_id: "stale-model", thinking: "medium" },
        gatePolicy: "score_strict",
        splitLocked: false,
        currentRound: 1,
        status: "running",
        state: {
          rounds: {
            "1": {
              round: 1,
              status: "diagnose_eval_done",
              stages: {
                diagnose_eval: { status: "completed" },
                diagnose: { status: "pending" },
                propose: { status: "pending" },
                holdout_eval: { status: "pending" },
              },
            },
          },
        },
        etag: "",
        createdAt: at,
        updatedAt: at,
      });
      const run = (runId: string, status: string, stage = "auto"): RsiExperimentRunRow => ({
        runId,
        expId: "exp-stale",
        projectId: "p1",
        round: 1,
        stage,
        status,
        events: [],
        result: null,
        error: null,
        createdAt: at,
        updatedAt: at,
      });
      repo.upsertExperimentRun(run("run-stale-queued", "queued"));
      repo.upsertExperimentRun(run("run-stale-running", "running"));
      repo.upsertExperimentRun(run("run-stale-stage", "running", "diagnose_eval"));
      repo.upsertExperimentRun(run("run-stale-completed", "completed"));
    } finally {
      seeded.close();
    }

    const started = await startRsiServer({
      port: 0,
      dataDir,
      adminToken: "stale-admin",
      host: "127.0.0.1",
    });
    try {
      const check = openRsiDatabase(path.join(dataDir, "rsi.db"));
      try {
        const repo = new RsiRepo(check);
        for (const runId of ["run-stale-queued", "run-stale-running", "run-stale-stage"]) {
          const recovered = repo.getExperimentRun(runId);
          expect(recovered?.status).toBe("failed");
          expect(recovered?.error).toMatchObject({ code: "server_restarted" });
          expect(recovered?.events.at(-1)).toMatchObject({
            event: "run.failed",
            data: expect.objectContaining({ code: "server_restarted" }),
          });
        }
        expect(repo.getExperiment("exp-stale")?.status).toBe("failed");
        expect(repo.getExperimentRun("run-stale-completed")).toMatchObject({
          status: "completed",
          error: null,
        });
      } finally {
        check.close();
      }

      const tokenRes = await admin(
        started.app,
        "/admin/v1/console-tokens",
        { method: "POST", body: JSON.stringify({ project_id: "p1", name: "stale-console" }) },
        "stale-admin",
      );
      expect(tokenRes.status).toBe(201);
      const token = ((await tokenRes.json()) as { secret: string }).secret;

      const importRes = await started.app.request("/console/v1/benchmarks/import", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          format: "official",
          benchmark_id: "bench-stale",
          files: [
            {
              rel_path: "benchmark_config.toml",
              content:
                'id = "bench-stale"\ntitle = "Stale Bench"\nstatus = "published"\nruns = 2\n',
            },
            { rel_path: "CASE-001-a/statement/README.md", content: "Task A\n" },
          ],
        }),
      });
      expect(importRes.status).toBe(201);

      const ovRes = await started.app.request("/console/v1/experiments/exp-stale", {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(ovRes.status).toBe(200);
      const ovJson = (await ovRes.json()) as {
        experiment: {
          active_run: unknown;
          status: string;
          rounds: Array<{
            round: number;
            status: string;
            stages: Record<string, { status: string }>;
          }>;
        };
      };
      expect(ovJson.experiment.active_run).toBeNull();
      expect(ovJson.experiment.status).toBe("failed");
      const round = ovJson.experiment.rounds.find((r) => r.round === 1);
      expect(round?.status).toBe("failed");
      expect(round?.stages.diagnose_eval?.status).toBe("failed");

      const eventRes = await started.app.request("/console/v1/runs/run-stale-queued/events", {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(eventRes.status).toBe(200);
      expect(await eventRes.text()).toContain("event: run.failed");
    } finally {
      await started.close();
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
