import { readFile } from "node:fs/promises";

/**
 * Compare normalized Harbor trial records from two jobs. Each JSON file holds the
 * expected matrix and the trial rows, including the independent answer/evidence verdict.
 */
const METRICS = ["tool_output_bytes", "input_tokens", "requests", "duration_ms", "tool_calls"];
const identity = (row) => JSON.stringify([row.case_id, row.run]);

function index(rows) {
  const indexed = new Map();
  for (const row of rows) {
    const key = identity(row);
    const group = indexed.get(key) ?? [];
    group.push(row);
    indexed.set(key, group);
  }
  return indexed;
}

function compare(baseline, candidate) {
  for (const field of [
    "provider",
    "model_id",
    "thinking_level",
    "task_revision",
    "adapter_revision",
  ]) {
    if (typeof baseline[field] !== "string" || baseline[field] !== candidate[field]) {
      throw new Error(`Expected both jobs to declare the same ${field}.`);
    }
  }
  const expected = index(baseline.matrix);
  const candidateMatrix = index(candidate.matrix);
  const matricesMatch =
    expected.size === candidateMatrix.size &&
    [...expected].every(
      ([key, rows]) =>
        rows.length === 1 &&
        candidateMatrix.get(key)?.length === 1 &&
        rows[0].bucket === candidateMatrix.get(key)[0].bucket,
    );
  if (!matricesMatch || expected.size === 0)
    throw new Error("Expected the same nonempty trial matrix.");
  const before = index(baseline.trials);
  const after = index(candidate.trials);
  const issues = [];
  const pairs = [];
  const totals = new Map();
  for (const [side, rows] of [
    ["baseline", before],
    ["candidate", after],
  ]) {
    for (const key of rows.keys()) {
      if (!expected.has(key)) issues.push({ side, key: JSON.parse(key), code: "unexpected_trial" });
    }
  }
  for (const [key, [entry]] of expected) {
    const { case_id, run, bucket } = entry;
    const a = before.get(key) ?? [];
    const b = after.get(key) ?? [];
    const [left] = a;
    const [right] = b;
    const scoreDrop =
      a.length === 1 &&
      b.length === 1 &&
      Number.isFinite(left.score) &&
      Number.isFinite(right.score)
        ? left.score - right.score
        : null;
    if (scoreDrop > 0) {
      issues.push({
        case_id,
        run,
        bucket,
        code: "score_drop",
        baseline: left.score,
        candidate: right.score,
      });
    }
    let valid = true;
    for (const [side, rows] of [
      ["baseline", a],
      ["candidate", b],
    ]) {
      const row = rows[0];
      const code =
        rows.length === 0
          ? "missing"
          : rows.length > 1
            ? "duplicate"
            : row.status !== "completed"
              ? (row.failure_code ?? "failed")
              : row.answer_correct !== true || row.evidence_correct !== true
                ? "incorrect"
                : !row.session_id ||
                    !Number.isFinite(row.score) ||
                    METRICS.some((metric) => !Number.isFinite(row[metric]) || row[metric] < 0)
                  ? "incomplete_metrics"
                  : null;
      if (code !== null) {
        issues.push({
          case_id,
          run,
          side,
          code,
          session_ids: rows.map(({ session_id }) => session_id ?? null),
          traces: rows.map(({ trace }) => trace ?? null),
        });
        valid = false;
      }
    }
    if (!valid) continue;
    pairs.push({
      case_id,
      run,
      bucket,
      baseline_session_id: left.session_id,
      candidate_session_id: right.session_id,
      baseline_trace: left.trace ?? null,
      candidate_trace: right.trace ?? null,
      score_drop: scoreDrop,
    });
    if (scoreDrop > 0) continue;
    const total = totals.get(bucket) ?? { trials: 0, baseline: {}, candidate: {} };
    total.trials += 1;
    for (const metric of METRICS) {
      total.baseline[metric] = (total.baseline[metric] ?? 0) + left[metric];
      total.candidate[metric] = (total.candidate[metric] ?? 0) + right[metric];
    }
    totals.set(bucket, total);
  }
  const buckets = Object.fromEntries(
    [...new Set(baseline.matrix.map(({ bucket }) => bucket))].map((bucket) => {
      const total = totals.get(bucket);
      const expectedTrials = [...expected.values()].filter(
        ([entry]) => entry.bucket === bucket,
      ).length;
      const complete = total !== undefined && expectedTrials === total.trials;
      return [
        bucket,
        {
          expected_trials: expectedTrials,
          valid_trials: total?.trials ?? 0,
          ...(complete
            ? {
                baseline: total.baseline,
                candidate: total.candidate,
                input_token_reduction:
                  total.baseline.input_tokens === 0
                    ? null
                    : 1 - total.candidate.input_tokens / total.baseline.input_tokens,
              }
            : {}),
        },
      ];
    }),
  );
  return { pairs, buckets, issues };
}

const [baselinePath, candidatePath] = process.argv.slice(2);
if (!baselinePath || !candidatePath || process.argv.length !== 4) {
  process.stderr.write(
    "Usage: node scripts/bench/codemode-harbor-report.mjs baseline.json candidate.json\n",
  );
  process.exitCode = 2;
} else {
  try {
    const [baseline, candidate] = await Promise.all(
      [baselinePath, candidatePath].map(async (file) => JSON.parse(await readFile(file, "utf8"))),
    );
    const report = compare(baseline, candidate);
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
    if (report.issues.length > 0) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
  }
}
