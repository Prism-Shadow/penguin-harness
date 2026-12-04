/**
 * `eval.run` dispatch: synchronous by default, a durable job when `async: true`.
 *
 * A job row is committed before the background run starts, so the caller can poll
 * `eval.job` immediately and still find the result after a restart. A bounded in-memory FIFO
 * starts at most `maxConcurrentJobs` runs and holds at most `maxQueuedJobs` behind them; a
 * caller over capacity is refused before a row exists. A job interrupted by a
 * restart cannot be resumed (its process is gone), so it is reported failed rather than left
 * `running` forever; its archived transcript and session id remain pullable when they exist.
 */
import { randomUUID } from "node:crypto";
import {
  RsiError,
  validateEvalRunRequest,
  type EvalJob,
  type EvalJobAccepted,
  type EvalRunResult,
} from "@prismshadow/rsi-protocol";
import type { AdapterDatabase } from "../../db.js";
import type { EvalJobRecord } from "../../queue/store.js";
import { runEvaluation, sweepEvalCells, type EvalBackend } from "./eval.js";

export interface EvalRunnerOptions {
  db: AdapterDatabase;
  sourceId: string;
  stateDir: string;
  /** null when no isolation backend is available: every run answers unsupported. */
  backend: EvalBackend | null;
  codexHomeSource?: string;
  spawnImpl?: typeof import("node:child_process").spawn;
  now?: () => Date;
  newJobId?: () => string;
  newRunId?: () => string;
  /** Awaited hook for tests: resolves when a background job settles. */
  onJobSettled?: (jobId: string) => void;
  /** How many asynchronous jobs may execute at once. Defaults to 2. */
  maxConcurrentJobs?: number;
  /** How many asynchronous jobs may wait behind the running ones. Defaults to 32. */
  maxQueuedJobs?: number;
}

export interface EvalRunner {
  run(body: unknown): Promise<EvalRunResult | EvalJobAccepted>;
  job(jobId: string): Promise<EvalJob>;
  /** Marks jobs this process never finished as failed. Call once at startup. */
  recover(): number;
}

const INTERRUPTED_ERROR = JSON.stringify({
  code: "source_unavailable",
  message: "The adapter restarted before the job finished.",
});

const DEFAULT_MAX_CONCURRENT_JOBS = 2;
const DEFAULT_MAX_QUEUED_JOBS = 32;

interface QueuedJob {
  jobId: string;
  request: ReturnType<typeof validateEvalRunRequest>;
}

function jobOf(row: EvalJobRecord): EvalJob {
  return {
    job_id: row.jobId,
    state: row.state,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    ...(row.resultJson === null ? {} : { result: JSON.parse(row.resultJson) as EvalJob["result"] }),
    ...(row.errorJson === null ? {} : { error: JSON.parse(row.errorJson) as EvalJob["error"] }),
  };
}

export function createEvalRunner(options: EvalRunnerOptions): EvalRunner {
  const now = options.now ?? (() => new Date());
  const newJobId = options.newJobId ?? randomUUID;
  const newRunId = options.newRunId ?? randomUUID;
  const backend = options.backend;
  const maxConcurrentJobs = options.maxConcurrentJobs ?? DEFAULT_MAX_CONCURRENT_JOBS;
  const maxQueuedJobs = options.maxQueuedJobs ?? DEFAULT_MAX_QUEUED_JOBS;
  /** Jobs that have a row but no execution slot yet, in arrival order. */
  const queuedJobs: QueuedJob[] = [];
  const activeJobs = new Set<string>();

  /** One place that assembles the run input, shared by the sync and async paths. */
  function launch(request: ReturnType<typeof validateEvalRunRequest>): Promise<EvalRunResult> {
    if (backend === null) {
      throw new RsiError("unsupported_capability", "No isolation backend is available.", {
        phase: "eval",
      });
    }
    return runEvaluation({
      stateDir: options.stateDir,
      request,
      backend,
      ...(options.codexHomeSource !== undefined
        ? { codexHomeSource: options.codexHomeSource }
        : {}),
      ...(options.spawnImpl !== undefined ? { spawnImpl: options.spawnImpl } : {}),
      newRunId,
    });
  }

  async function execute(
    jobId: string,
    request: ReturnType<typeof validateEvalRunRequest>,
  ): Promise<void> {
    const at = now().toISOString();
    options.db.queue.updateEvalJob(jobId, { state: "running", updatedAt: at });
    try {
      const result = await launch(request);
      options.db.queue.updateEvalJob(jobId, {
        state: result.status,
        sessionId: result.session_id,
        resultJson: JSON.stringify(result),
        updatedAt: now().toISOString(),
      });
    } catch (error) {
      const code = error instanceof RsiError ? error.code : "source_unavailable";
      const message =
        error instanceof RsiError ? error.message : "The evaluation failed unexpectedly.";
      options.db.queue.updateEvalJob(jobId, {
        state: "failed",
        errorJson: JSON.stringify({ code, message }),
        updatedAt: now().toISOString(),
      });
    } finally {
      options.onJobSettled?.(jobId);
    }
  }

  /** Starts queued jobs while a slot is free; each settle frees its slot and pumps again. */
  function pump(): void {
    while (activeJobs.size < maxConcurrentJobs && queuedJobs.length > 0) {
      const next = queuedJobs.shift()!;
      activeJobs.add(next.jobId);
      void execute(next.jobId, next.request).finally(() => {
        activeJobs.delete(next.jobId);
        pump();
      });
    }
  }

  return {
    async run(body) {
      if (backend === null) {
        throw new RsiError("unsupported_capability", "No isolation backend is available.", {
          phase: "eval",
        });
      }
      const request = validateEvalRunRequest(body);
      if (!request.async) return launch(request);

      if (activeJobs.size + queuedJobs.length >= maxConcurrentJobs + maxQueuedJobs) {
        throw new RsiError("source_unavailable", "Too many eval jobs are queued; retry later.", {
          phase: "eval",
          retryable: true,
        });
      }

      const jobId = newJobId();
      const at = now().toISOString();
      options.db.queue.createEvalJob({
        jobId,
        sourceId: options.sourceId,
        requestJson: JSON.stringify(request),
        state: "queued",
        sessionId: null,
        resultJson: null,
        errorJson: null,
        createdAt: at,
        updatedAt: at,
      });
      queuedJobs.push({ jobId, request });
      pump();
      return { job_id: jobId, state: "queued" };
    },

    async job(jobId) {
      const row = options.db.queue.getEvalJob(jobId);
      if (row === null || row.sourceId !== options.sourceId) {
        throw new RsiError("job_not_found", `No eval job ${JSON.stringify(jobId)}.`, {
          phase: "eval",
        });
      }
      return jobOf(row);
    },

    recover() {
      // No in-memory job survives the restart; the durable rows are settled just below.
      queuedJobs.length = 0;
      activeJobs.clear();
      const failed = options.db.queue.failInterruptedEvalJobs(
        options.sourceId,
        now().toISOString(),
        INTERRUPTED_ERROR,
      );
      // A killed process leaves its cell (including the credential copy) behind.
      sweepEvalCells(options.stateDir);
      return failed;
    },
  };
}
