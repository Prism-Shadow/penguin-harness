import type { RsiRepo } from "../store/repo.js";
import type { RsiExperimentRunRow } from "../store/types.js";
import { AUTO_STAGE_ORDER, type ExperimentState } from "./engine.js";

function isStageSlot(value: string): value is (typeof AUTO_STAGE_ORDER)[number] {
  return (AUTO_STAGE_ORDER as readonly string[]).includes(value);
}

/**
 * Fails every run left queued/running by a previous process, marks its experiment and stage
 * failed, and appends a terminal `run.failed` event so SSE replay ends instead of hanging.
 */
export function recoverInterruptedRuns(
  repo: RsiRepo,
  at: string,
  code: string,
  message: string,
): number {
  const runs = repo.listInterruptedExperimentRuns();
  const byExperiment = new Map<string, RsiExperimentRunRow[]>();
  for (const run of runs) {
    const group = byExperiment.get(run.expId) ?? [];
    group.push(run);
    byExperiment.set(run.expId, group);
  }

  for (const [expId, expRuns] of byExperiment) {
    const exp = repo.getExperiment(expId);
    if (exp !== null) {
      const state = exp.state as Partial<ExperimentState>;
      for (const run of expRuns) {
        const round = state.rounds?.[String(run.round)];
        if (round === undefined) continue;
        if (isStageSlot(run.stage)) {
          round.stages[run.stage] = { status: "failed", updated_at: at, error: message };
        } else {
          for (const [name, stage] of Object.entries(round.stages)) {
            if (stage.status === "running") {
              round.stages[name as (typeof AUTO_STAGE_ORDER)[number]] = {
                status: "failed",
                updated_at: at,
                error: message,
              };
            }
          }
        }
        round.status = "failed";
      }
      exp.status = "failed";
      exp.updatedAt = at;
      // Overview responses derive the ETag from live state; clear the persisted copy.
      exp.etag = "";
      repo.upsertExperiment(exp);
    }

    for (const run of expRuns) {
      run.status = "failed";
      run.error = { code, message };
      run.events.push({
        seq: run.events.length + 1,
        event: "run.failed",
        ts: at,
        data: {
          run_id: run.runId,
          exp_id: run.expId,
          round: run.round,
          stage: run.stage,
          code,
          message,
        },
      });
      run.updatedAt = at;
      repo.upsertExperimentRun(run);
    }
  }
  return runs.length;
}
