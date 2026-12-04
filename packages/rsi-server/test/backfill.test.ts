/**
 * Split backfill for experiments created before per-experiment snapshots:
 * - Given an experiment without a split and an existing Benchmark, backfill copies the current
 *   benchmark split into the experiment state once.
 * - Given a missing Benchmark, backfill leaves the experiment untouched and does not fail.
 */
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BenchmarkStore } from "../src/benchmarks/store.js";
import { openRsiDatabase } from "../src/db.js";
import { backfillExperimentSplits } from "../src/experiments/backfill.js";
import { RsiRepo } from "../src/store/repo.js";
import type { RsiExperimentRow } from "../src/store/types.js";
import { source } from "./helpers.js";

const AT = "2026-12-03T00:00:00.000Z";

function experiment(expId: string, benchmarkId: string): RsiExperimentRow {
  return {
    expId,
    projectId: "p1",
    sourceId: "src-1",
    agentId: null,
    benchmarkId,
    benchmarkContentSha256: "a".repeat(64),
    skillName: "helper",
    evalEnvironment: "target_harness",
    runsPerCase: 2,
    runtime: { provider: "custom", model_id: "model", thinking: "medium" },
    gatePolicy: "score_strict",
    splitLocked: false,
    currentRound: 1,
    status: "created",
    state: { rounds: {} },
    etag: "",
    createdAt: AT,
    updatedAt: AT,
  };
}

describe("experiment split backfill", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    while (dirs.length > 0) await rm(dirs.pop()!, { recursive: true, force: true });
  });

  it("copies an existing benchmark split into an experiment exactly once", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "rsi-backfill-"));
    dirs.push(dir);
    const db = openRsiDatabase(":memory:");
    try {
      const repo = new RsiRepo(db);
      const benchmarks = new BenchmarkStore(dir);
      await benchmarks.importBenchmark(
        "p1",
        {
          format: "official",
          benchmark_id: "bench-1",
          files: [
            {
              rel_path: "benchmark_config.toml",
              content: 'id = "bench-1"\ntitle = "Bench"\nstatus = "published"\nruns = 2\n',
            },
            { rel_path: "CASE-001-a/statement/README.md", content: "A\n" },
            { rel_path: "CASE-002-b/statement/README.md", content: "B\n" },
          ],
        },
        AT,
        () => false,
      );
      repo.upsertSource(source("src-1", "p1"));
      repo.upsertExperiment(experiment("exp-1", "bench-1"));

      expect(await backfillExperimentSplits(repo, benchmarks, AT)).toBe(1);
      expect(await backfillExperimentSplits(repo, benchmarks, AT)).toBe(0);
      const state = repo.getExperiment("exp-1")!.state as {
        split: { diagnostic: string[]; holdout: string[] };
      };
      expect(state.split).toMatchObject({
        diagnostic: ["CASE-001-a"],
        holdout: ["CASE-002-b"],
      });
    } finally {
      db.close();
    }
  });

  it("leaves an experiment whose benchmark is missing untouched", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "rsi-backfill-"));
    dirs.push(dir);
    const db = openRsiDatabase(":memory:");
    try {
      const repo = new RsiRepo(db);
      const benchmarks = new BenchmarkStore(dir);
      repo.upsertSource(source("src-1", "p1"));
      repo.upsertExperiment(experiment("exp-missing", "bench-missing"));

      expect(await backfillExperimentSplits(repo, benchmarks, AT)).toBe(0);
      expect((repo.getExperiment("exp-missing")!.state as Record<string, unknown>).split).toBe(
        undefined,
      );
    } finally {
      db.close();
    }
  });
});
