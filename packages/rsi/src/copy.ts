/**
 * Package-internal deep copies for the values that cross a public boundary. A candidate's
 * file map, an evaluation's metrics (with its nested tokens), per-case scores and failed
 * runs are all detached, so editing a returned, exported or restored value cannot reach the
 * tree's internal state or another caller's copy. Not re-exported from the package index.
 */
import type { Candidate, EvaluationRecord, Metrics } from "./types.js";

/** Copies a plain string-to-string file map without prototype pollution. */
export function copyFiles(files: Record<string, string>): Record<string, string> {
  if (typeof files !== "object" || files === null || Array.isArray(files)) {
    throw new TypeError("files must be an object mapping string paths to string contents");
  }
  const out: Record<string, string> = {};
  for (const key of Object.keys(files)) {
    const value = files[key];
    if (typeof value !== "string") {
      throw new TypeError(`file content for ${JSON.stringify(key)} must be a string`);
    }
    Object.defineProperty(out, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

export function copyMetrics(metrics: Metrics): Metrics {
  return { ...metrics, tokens: { ...metrics.tokens } };
}

export function copyCandidate(candidate: Candidate): Candidate {
  return { ...candidate, files: copyFiles(candidate.files) };
}

export function copyRecord(record: EvaluationRecord): EvaluationRecord {
  return {
    ...record,
    metrics: record.metrics === null ? null : copyMetrics(record.metrics),
    per_case: record.per_case.map((entry) => ({ ...entry, scores: [...entry.scores] })),
    failed_runs: record.failed_runs.map((failed) => ({ ...failed })),
  };
}
