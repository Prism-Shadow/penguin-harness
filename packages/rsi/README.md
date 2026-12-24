# @prismshadow/rsi

RSI Simple APIs: the three primitives a self-improving harness loop is built from —
`sample`, `evaluate`, `update` — plus the candidate tree, the experience bank, and two
algorithms over them (OPRO-style search and a Reflexion-style lesson loop). Pure TypeScript,
no runtime dependencies, Node 24 and browsers. A Python SDK with the same wire behavior
lives in [`python/`](python/).

The model stays fixed; the harness evolves. A host implements four ports — `MutationPort`,
`RolloutPort`, `EvaluatorPort`, `ReflectorPort` — against its own harness, and the primitives
do the bookkeeping:

```ts
import { CandidateTree, ExperienceBank, oproSearch } from "@prismshadow/rsi";

const tree = new CandidateTree({ "AGENTS.md": "You are a helpful agent." });
const bank = new ExperienceBank();
const report = await oproSearch({
  tree,
  bank,
  benchmark, // { id, status: "published", cases: [{ id, prompt }] }
  mutation, // proposes new files from lessons + score history; never sees a rubric
  rollout, // runs one case under a candidate's files
  evaluator, // owns the rubric; grades an output 0–100
  runtime: { provider: "custom", model_id: "claude-4-8" },
  seed: 7,
});
```

Design rules the package holds:

- **Rubric isolation.** A `BenchmarkCase` carries only a prompt. The rubric lives inside the
  `EvaluatorPort`; mutation and rollout never receive it.
- **Complete matrices only.** `evaluate` runs every case `runs_per_case` times. Any missing
  cell voids the record: `metrics` and `evaluation_id` come back `null` with a `failure_code`,
  never a partial average (PRFC-0019). An integer-valued `runs_per_case` such as `2.0`
  normalizes to `2` in both SDKs (the evaluation ID spells it `2`); explicit null, boolean, fractional and
  non-finite values are rejected.
- **Versions are never reused.** The candidate tree hands out monotonic versions; a rejected
  or rolled-back version stays in the tree and its number is never issued again.
- **The gate is deterministic.** `update` checks complete matrices, one published benchmark
  on both sides, symmetric `runs_per_case >= 2`, intact evaluation IDs, then `score_strict`
  or `pareto` — or a complete user override that acknowledges every regression it waives.
  Refusals carry structured reasons (`unknown_version`, `version_rejected`,
  `override_unacknowledged`, ...). Approval rolls the tree forward and seals a
  `VerificationProof`. The proof is constructed and serialized before promotion, so a runtime
  that fails canonicalization throws without moving `current`/`effective`/evaluations and the
  approval stays retryable.
- **Diagnostics stay with the host.** A void evaluation's `failed_runs[].reason` carries the
  raw judge diagnostic for the host to read. The Reflexion loop never reflects on a void
  evaluation, so that diagnostic never reaches the reflector, the bank or the next proposal;
  a complete evaluation still banks its lesson normally.
- **References are detached at every boundary.** `evaluate` captures the candidate's version
  and files and the benchmark's id and ordered cases once at entry, before any async yield,
  callback or digest, so editing the caller's candidate or benchmark mid-run — a prompt, a case
  id, the benchmark id, or adding, removing or reordering cases — cannot mix scoring under the
  sealed digest or wrongly promote. The tree's `get`, `current`, `commit`, `lineage`, `best`, `evaluationOf`,
  `toJSON` and `fromJSON` hand back deep copies (nested files, scores, metrics and tokens
  included); editing a returned, exported or restored value never reaches internal state, and
  rollback still matches the original files and score. `sample` gives each proposal its own
  version and deep-copied metrics — `failed_runs` and other diagnostics never cross into the
  mutation port — and the reflector receives a deep-copied evaluation it may edit or throw on
  without affecting the loop. The bank identities a lesson on `text`, `agent_state_version`
  and `benchmark_id` alone, so re-appending a full entry (which carries an `id`) deduplicates.

## Reusing port results

At entry, `sample` copies the history and gives each proposal its own copy. It saves
each file map as soon as the proposal returns. Before calling the judge, `evaluate`
captures the output, cost, duration and both token counts for that run. Sequential calls
can reuse buffers, including the nested `tokens` object. Keep concurrent results separate
until the SDK has read each one.

TypeScript snapshots both records, benchmark, policy, runtime and override before the first await.
`update` compares against the supplied baseline, which may differ from the active version.
Protect stored records and their association with the original file sets. The v1 evaluation
ID and proof omit the file hash. Malformed evidence leaves the tree unchanged. A sealed
proof owns its metrics, runtime, override and regressions.

## Finding the trace for a run

The primitives never copy a Trace into the evaluation record. The `RolloutPort` drives the
real Session and may return its `session_id`; the host records which `(case_id, run_index)`
cell opened which Session, and the caller resolves a cell back to its trace through that
mapping. Build the mapping fresh for each `evaluate` call — one rollout factory per call — so
repeated or concurrent evaluations of a candidate never cross-number. A failed run that
already opened a Session stays resolvable, because the rollout records the mapping before the
judge runs. [`examples/trace-mapping.mjs`](examples/trace-mapping.mjs) shows the pattern end to
end (a complete matrix, a failed run, concurrent and duplicate calls); after
`pnpm --filter @prismshadow/rsi build`, run it with
`node packages/rsi/examples/trace-mapping.mjs`. The server end-to-end test resolves real
Session traces the same way.

Evaluation records, metrics and proofs use the field names and canonical-hash formulas of
the PRFC-0028 draft (UEP): RFC 8785 JCS, domain-separated SHA-256 (`rsi-eval-v1`, `rsi-proof-v1`, plus
`rsi-benchmark-cases-v1`, `rsi-state-v1`, `rsi-experience-v1`). `rsi-benchmark-cases-v1` is
deliberately distinct from PRFC-0028's `rsi-benchmark-v1`, which hashes a benchmark file
tree; this package hashes the JCS of `{id, cases}`, and one domain must never name two
incompatible payloads. The proof is the subset a direct rollout can attest to — it carries
no session-coverage domains. The frozen cross-SDK test vectors in
[`test/vectors.json`](test/vectors.json) pin the hashes, one full OPRO trajectory, a
compensated-sum divergence record and the gate/tree/seed behavior outcomes for both SDKs.

Apache-2.0.