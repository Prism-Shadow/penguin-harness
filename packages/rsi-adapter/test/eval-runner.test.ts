/**
 * Eval dispatch: synchronous results and durable asynchronous jobs.
 *
 * - Without a backend every request is unsupported (501), sync or async.
 * - A synchronous request waits and returns the result directly.
 * - An async request returns `{ job_id, state: "queued" }` immediately, the job settles in the
 *   background, and a later query returns the stored result.
 * - An unknown job is `job_not_found`; a restart marks unfinished jobs failed instead of leaving
 *   them running forever.
 * - Async jobs run at most maxConcurrentJobs at a time and queue at most maxQueuedJobs; a caller
 *   over capacity is refused 503 before a row exists.
 * - Invalid requests are refused before any job row exists.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { RsiError } from "@prismshadow/rsi-protocol";
import { openAdapterDatabase, type AdapterDatabase } from "../src/db.js";
import { createEvalRunner, type EvalRunner } from "../src/drivers/codex/eval-runner.js";
import { fixtureBackend } from "./helpers/eval-fixture.js";

const dirs: string[] = [];
const openDbs: AdapterDatabase[] = [];

afterEach(() => {
  for (const db of openDbs.splice(0)) db.close();
  for (const dir of dirs.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // A Windows handle may linger for a moment; the temp directory is disposable.
    }
  }
});

function setup(overrides: Partial<Parameters<typeof createEvalRunner>[0]> = {}): {
  runner: EvalRunner;
  db: AdapterDatabase;
  settled: Promise<void>;
} {
  const dir = mkdtempSync(path.join(os.tmpdir(), "rsi-eval-runner-"));
  dirs.push(dir);
  const db = openAdapterDatabase(dir);
  openDbs.push(db);
  let resolveSettled: () => void = () => undefined;
  const settled = new Promise<void>((resolve) => {
    resolveSettled = resolve;
  });
  const runner = createEvalRunner({
    db,
    sourceId: "src-1",
    stateDir: dir,
    backend: fixtureBackend(),
    newJobId: (() => {
      let n = 0;
      return () => `job-${++n}`;
    })(),
    onJobSettled: () => resolveSettled(),
    ...overrides,
  });
  return { runner, db, settled };
}

const base = { case_id: "case-1", prompt: "Fix it." };

describe("eval runner", () => {
  it("answers unsupported without a backend", async () => {
    const { runner } = setup({ backend: null });
    await expect(runner.run(base)).rejects.toMatchObject({
      code: "unsupported_capability",
      status: 501,
    });
    await expect(runner.run({ ...base, async: true })).rejects.toMatchObject({
      code: "unsupported_capability",
    });
  });

  it("returns a synchronous result", async () => {
    const { runner } = setup();
    const result = await runner.run(base);
    expect(result).toMatchObject({ status: "completed", session_id: "thr_mock" });
  });

  it("accepts an async request and settles the job in the background", async () => {
    const { runner, db, settled } = setup();
    const accepted = await runner.run({ ...base, async: true });
    expect(accepted).toEqual({ job_id: "job-1", state: "queued" });

    const queued = await runner.job("job-1");
    expect(["queued", "running", "completed"]).toContain(queued.state);

    await settled;
    const done = await runner.job("job-1");
    expect(done.state).toBe("completed");
    expect(done.result).toMatchObject({ status: "completed", session_id: "thr_mock" });
    expect(db.queue.getEvalJob("job-1")?.sessionId).toBe("thr_mock");
  });

  it("bounds async jobs by concurrency and queue capacity", async () => {
    const waiters = new Map<string, () => void>();
    const done = new Map<string, Promise<void>>();
    const waitFor = (jobId: string): Promise<void> => {
      let promise = done.get(jobId);
      if (promise === undefined) {
        promise = new Promise<void>((resolve) => waiters.set(jobId, resolve));
        done.set(jobId, promise);
      }
      return promise;
    };
    const firstDone = waitFor("job-1");
    const secondDone = waitFor("job-2");
    const { runner } = setup({
      backend: fixtureBackend("sleep", { MOCK_EVAL_SLEEP_MS: "500" }),
      maxConcurrentJobs: 1,
      maxQueuedJobs: 1,
      onJobSettled: (jobId) => waiters.get(jobId)?.(),
    });

    const first = await runner.run({ ...base, async: true });
    const second = await runner.run({ ...base, async: true });
    expect(first).toMatchObject({ job_id: "job-1", state: "queued" });
    expect(second).toMatchObject({ job_id: "job-2", state: "queued" });
    await expect(runner.run({ ...base, async: true })).rejects.toMatchObject({
      code: "source_unavailable",
      status: 503,
      retryable: true,
    });
    await expect(runner.job("job-3")).rejects.toMatchObject({ code: "job_not_found" });

    // The first job owns the only slot; the second waits in memory and in its row.
    expect((await runner.job("job-1")).state).toBe("running");
    expect((await runner.job("job-2")).state).toBe("queued");

    await firstDone;
    await secondDone;
    expect((await runner.job("job-1")).state).toBe("completed");
    expect((await runner.job("job-2")).state).toBe("completed");
  }, 15_000);

  it("records a failed run as a failed job with its error", async () => {
    const { runner, settled } = setup({ backend: fixtureBackend("no-thread") });
    await runner.run({ ...base, async: true });
    await settled;
    const job = await runner.job("job-1");
    expect(job.state).toBe("failed");
    expect(job.error?.code).toBe("source_unavailable");
  });

  it("refuses an unknown job", async () => {
    const { runner } = setup();
    await expect(runner.job("missing")).rejects.toMatchObject({
      code: "job_not_found",
      status: 404,
    });
  });

  it("refuses an invalid request before creating a job row", async () => {
    const { runner } = setup();
    await expect(runner.run({ case_id: "../x", prompt: "p", async: true })).rejects.toBeInstanceOf(
      RsiError,
    );
    await expect(runner.job("job-1")).rejects.toMatchObject({ code: "job_not_found" });
  });

  it("marks jobs a restart interrupted as failed", async () => {
    const { runner, db } = setup();
    db.queue.createEvalJob({
      jobId: "job-old",
      sourceId: "src-1",
      requestJson: "{}",
      state: "running",
      sessionId: null,
      resultJson: null,
      errorJson: null,
      createdAt: "2026-12-02T10:00:00.000Z",
      updatedAt: "2026-12-02T10:00:00.000Z",
    });
    expect(runner.recover()).toBe(1);
    const job = await runner.job("job-old");
    expect(job.state).toBe("failed");
    expect(job.error?.code).toBe("source_unavailable");
  });
});
