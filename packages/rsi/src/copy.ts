/**
 * Package-internal deep copies for the values that cross a public boundary. A candidate's
 * file map, an evaluation's metrics (with its nested tokens), per-case scores and failed
 * runs are all detached, so editing a returned, exported or restored value cannot reach the
 * tree's internal state or another caller's copy. Not re-exported from the package index.
 */
import type { Candidate, EvaluationRecord, Metrics } from "./types.js";

export function copyMetrics(metrics: Metrics): Metrics {
  return { ...metrics, tokens: { ...metrics.tokens } };
}

export function copyCandidate(candidate: Candidate): Candidate {
  return { ...candidate, files: { ...candidate.files } };
}

export function copyRecord(record: EvaluationRecord): EvaluationRecord {
  return {
    ...record,
    metrics: record.metrics === null ? null : copyMetrics(record.metrics),
    per_case: record.per_case.map((entry) => ({ ...entry, scores: [...entry.scores] })),
    failed_runs: record.failed_runs.map((failed) => ({ ...failed })),
  };
}
