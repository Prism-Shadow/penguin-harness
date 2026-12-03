import type { BenchmarkStore } from "../benchmarks/store.js";
import type { RsiRepo } from "../store/repo.js";
import type { ExperimentState } from "./engine.js";

/**
 * Gives experiments created before split snapshots existed their own copy of the benchmark's
 * current split, so later template edits cannot change an existing experiment's holdout.
 */
export async function backfillExperimentSplits(
  repo: RsiRepo,
  benchmarks: BenchmarkStore,
  at: string,
): Promise<number> {
  let count = 0;
  for (const row of repo.listExperiments()) {
    const state = row.state as Partial<ExperimentState>;
    if (state.split !== undefined) continue;
    try {
      const split = await benchmarks.readSplit(row.projectId, row.benchmarkId);
      state.split = split;
      row.state = state as unknown as Record<string, unknown>;
      row.updatedAt = at;
      row.etag = "";
      repo.upsertExperiment(row);
      count += 1;
    } catch {
      // A benchmark missing at boot is left for the next start rather than failing it.
    }
  }
  return count;
}
