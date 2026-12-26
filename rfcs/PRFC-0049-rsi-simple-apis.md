# PRFC-0049 RSI Simple APIs

[中文版](PRFC-0049-rsi-simple-apis.zh.md)

- Feature Name: `rsi-simple-apis`
- Start Date: 2026-12-21
- Category: Harness / Agent
- Related: PRFC-0019 "RSI Toolkits", PRFC-0028 "RSI API" (draft)

## Summary
[summary]: #summary

The RSI Simple APIs are three primitives — `sample`, `evaluate`, `update` — over four host
ports, plus a candidate tree, an experience bank, and two reference algorithms (an
OPRO-style score-history search and a Reflexion-style lesson loop). They let a host build a
recursive self-improvement loop, in which the model stays fixed and the harness evolves,
without re-deriving the bookkeeping every loop needs: versioned candidates, complete
evaluation matrices, a deterministic promotion gate, and sealed verification proofs. The
APIs ship as a zero-dependency TypeScript package and a pure-stdlib Python SDK that share
one wire vocabulary and one set of frozen conformance vectors.

## Motivation
[motivation]: #motivation

PRFC-0019 defines the RSI toolkit contract — benchmarks, the verbatim `evaluation.md`
result, learning slots with monotonic versions — and deliberately defers the executor.
The PRFC-0028 draft proposes the Unified Evolution Protocol between a harness adapter and an evolution
platform, including the canonical hashes and the `VerificationProof` gate. What is missing
is the small, embeddable middle: the in-process primitives a Skill, a workbench handler, a
CLI command, or a research script calls to actually run a loop against its own harness.

Today every such loop re-implements the same bookkeeping, and re-implements it differently:
averages over incomplete run matrices, reused version numbers after a rollback, rubrics
leaking into the prompts that propose mutations, promotions decided by an unrecorded
judgement. Each of these silently corrupts the evidence that a self-improvement step really
improved anything. The Simple APIs make the correct bookkeeping the default and the cheap
path, in both languages the community writes harness tooling in.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

A host thinks in four ports and three verbs.

The ports are the host's harness seen from the loop: a **mutation** port proposes the next
candidate's files from a copy of the parent's files — an in-place edit cannot corrupt the
tree — the banked lessons and the score history; a
**rollout** port runs one benchmark case once under a copy of a candidate's files — an
in-place edit cannot corrupt the tree; an **evaluator**
port owns the rubric and grades an output; a **reflector** port turns an evaluation into one
lesson sentence. The host implements them against whatever it has — real Sessions and a
model endpoint, a subprocess, or a deterministic fake in a test.

The verbs are the loop's bookkeeping. **sample** proposes candidates and commits them as new
versions of the candidate tree. **evaluate** runs the full case-by-runs matrix and returns
an evaluation record: aggregated metrics, per-case spread, the `rsi-state-v1` hash of the
evaluated file set sealed before any cell runs, and a canonical evaluation ID —
or, if any cell is missing, a void record with a failure code. **update** compares a
challenger's record against a baseline's under a gate policy, and on approval rolls the tree
forward and seals a `VerificationProof`. A policy rejection retires that version.

```text
root v1 --sample--> v2 --evaluate--> record --update(approved)--> current = v2, proof
                    v3 --evaluate--> record --update(policy fails)----> v3 rejected, never reused
```

OPRO proposes several candidates from score history and can read existing lessons.
It compares each candidate with the best approved result so far. It never invokes the
reflector or adds a lesson. Reflexion reflects on a complete current evaluation, adds
the lesson to the bank and proposes one child per round. Both use the same ports for
sampling and grading. The strategy or host writes lessons. `update` moves the active
pointer on approval and does no file merging or bank writes.

The candidate tree and the bank persist as plain JSON, so a loop can pause, resume, and be
audited after the fact: every version, its parent, its rejection reason, its evaluation, the
set of gate-approved versions, and every lesson with the version and benchmark it was
learned from.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

**Wire vocabulary.** Metrics, evaluation records and proofs use the field names and
canonical-hash formulas of PRFC-0028: RFC 8785 JCS, domain-separated SHA-256 with NUL
separators, the `rsi-eval-v1` evaluation ID formula over the benchmark content hash, the
bundle hash (or `absent`), the agent-state version, the runs-per-case count and the JCS of
the metrics, and the `rsi-proof-v1` integrity hash over the proof without its own hash
field. The Simple APIs add three domains of their own: `rsi-state-v1` for a candidate's file
set, `rsi-experience-v1` for a lesson's content identity, and `rsi-benchmark-cases-v1` for
the benchmark content hash over the JCS of the benchmark's `{id, cases}`.
It is deliberately not PRFC-0028's `rsi-benchmark-v1`: that domain hashes a benchmark file
tree (`benchmark_config.toml` plus the case directories), while a Simple APIs benchmark is
an in-memory `{id, cases}` value with no file tree behind it. One domain must never name
two incompatible payloads, so the cases hash carries its own versioned name. Publication
status is metadata, not content, so publishing a benchmark never changes its hash.

**Scope of the proof.** A UEP adapter can recompute the evaluation IDs and integrity
hash of this subset using the draft formulas. It still needs independent evidence for
session coverage, the active connection and asset hashes before full verification.
A direct comparison omits the draft's time, evaluator and evaluation environment fields.
The host must ensure that both sides used the declared runtime and comparable conditions.

**Ownership.** Entry means the start of execution, which in Python occurs when the
coroutine runs. Callers own their inputs. Each operation captures the values it needs
before yielding or invoking a port. The tree and bank remain live.

- `sample` copies the parent, lessons and score history at entry. Each proposal gets
  separate inputs. The SDK copies each returned file map immediately and commits in
  proposal order only after all proposals succeed.
- `evaluate` captures the candidate version and files, benchmark ID, status and ordered
  cases at entry. It reads and validates each output, cost, duration and both token counts
  as soon as the rollout returns, before invoking the judge: `cost_usd` and `duration_ms`
  must be finite non-negative numbers, and both token counts must be safe non-negative
  integers (`0` to `2^53 - 1`, per rollout and after summation). Negative values, explicit
  `null`, booleans, non-finite numbers, missing fields, fractional token counts and values
  exceeding `2^53 - 1` fail that cell (or void on aggregation overflow) instead of
  canceling out, losing precision or coercing unknown cost to zero. Costs, durations and
  token counts are sums over all runs. Omitting the run count selects two. Explicit null
  is invalid.
- Ports may reuse a result or nested token buffer on a later serial call. Concurrent
  calls must keep each result stable until the SDK receives it. A value overwritten
  before the awaiting consumer resumes cannot be recovered.
- `update` uses one comparison throughout validation, decision, proof and promotion.
  TypeScript copies both records, benchmark, policy, runtime and override before its
  first await. Python performs the comparison without yielding. The returned proof owns
  its nested values independently of the inputs, tree and separate regression list.

**Trust and baseline selection.** The host protects the tree, records and association
between each evaluation and its file set. The state hash detects accidental substitution
of another tree's same-numbered version. Neither the v1 evaluation ID nor the subset proof
contains that state hash. A writer able to relabel the record can defeat the association.
Integrity verification alone cannot authenticate the archive or the reviewer.

The caller selects the baseline. An improvement against an older version can score
below the current version. Hosts requiring monotonic improvement must serialize changes
and compare against the current approved version.

**The gate.** An unknown or malformed challenger version returns `unknown_version`.
A withdrawn challenger returns `version_rejected`. Each record must name a version in
the tree and match its file hash or the gate returns `candidate_mismatch`.

Both records must match the published benchmark by ID and content hash, with equal
integer run counts of at least two. A complete matrix requires explicit
`failure_code: null`, an empty `failed_runs` list and finite metrics whose `cost_usd`
and `duration_ms` are non-negative and whose token counts are safe non-negative integers
(`0` to `2^53 - 1`; otherwise `invalid_usage`). A failed evaluation returns
`incomplete_matrix`. The gate recomputes both evaluation IDs. Since those IDs omit
per-case evidence, it also checks each case appears exactly once with one score per run
(`incomplete_evidence`). Scores must be finite numbers in 0–100 (`invalid_score`). Holes
and booleans cannot supply a score. The gate recomputes each case's numeric `mean`,
`min`, `max`, `stddev` and the overall score left to right in benchmark order
(`inconsistent_evidence`).

`score_strict` requires a positive score delta. `pareto` requires at least one strict
improvement and no worse score, cost, duration or token count. Both disallow per-case
regressions. A user override supplies approver, time, reason and acknowledged regressions.
It must name every regression it waives (`override_unacknowledged`), a stricter rule
than the draft's completeness check.

**Tree transitions.** Invalid comparison inputs and malformed evidence leave the tree
unchanged. A failed evaluation or a policy rejection retires the challenger and records
the reasons, except that the root can never be rejected. The gate seals the proof before
promotion and checks that the challenger remains eligible. Serialization failure leaves
the comparison retryable. Only approval can activate a new version.

`rollbackTo` / `rollback_to` can select the root or any previously approved version
that has not been rejected. Attaching an evaluation alone gives no rollback rights.
Rejecting the current version first locates the nearest approved ancestor still eligible,
then moves the pointer there. Restoring a trusted tree preserves these restrictions.

**Determinism.** Every random choice a loop makes comes from one seeded stream
(mulberry32, implemented bit-for-bit in both SDKs; a fractional seed truncates toward zero
like JavaScript's `ToUint32`). Metric aggregation accumulates left to right in both SDKs —
never through a language built-in that compensates rounding, such as Python 3.12+'s
`sum()`, whose Neumaier summation would seal different floats and therefore different
evaluation IDs. Proposals run in an ordered concurrency pool bounded by PRFC-0019's limits
(default 4, maximum 8), and versions are assigned in proposal order, not completion order,
so a seed names the same trajectory regardless of scheduling. The frozen conformance
vectors pin the canonical forms, the digests, the RNG stream, one full search trajectory —
report and tree included — a summation-parity record that fails under compensated
summation, and the gate, tree-restore and seed-truncation behavior outcomes; both SDKs
must reproduce all of them exactly.

**Rubric isolation by construction.** A benchmark case carries only an id and a prompt. The
rubric is whatever the evaluator port was built with; it is not a field any other port
receives. A mutation sees files, lessons and score history; a rollout sees files and the
case; neither can read what it is graded on, because the data never reaches it.

**Review and Trace.** The evaluator owns the rubric and performs anti-reward-hacking
review. A failed review must void the evaluation (failure code, null metrics and null
evaluation ID) or cause the host to reject the challenger before calling `update`.
The gate cannot detect a reviewer that silently accepts an invalid output.

When a rollout opens a Session, the host immediately saves its ID under
`(case_id, run_index)` in a separate map for this invocation of `evaluate`. Retain the map
alongside the evaluation even for repeated or concurrent calls on the same version.
Returning the optional `session_id` alone is insufficient. The record contains neither
that map nor the Trace. On partial failure `per_case` is empty. Enumerate all coordinates
from the original benchmark and run count, use `failed_runs` to identify failures and
look up each opened Session in that call's map to retrieve its Trace.

**Diagnostics stay with the host, out of the lesson path.** A void evaluation keeps its raw
judge diagnostics in `failed_runs[].reason` for the host to read from the record and the
tree. The Reflexion loop never reflects on a void evaluation: those diagnostics never reach
the reflector, the experience bank or the next proposal, so a failing judge cannot teach the
loop its own error text. A complete evaluation still reflects and banks its lesson normally.

## Invariants
[invariants]: #invariants

### Rubric isolation

> A mutation port and a rollout port never receive the rubric an evaluator port grades with; a benchmark case carries only its id and prompt.

The separation is structural, not a convention: the case type has no rubric field, and the
mutation and rollout inputs are built without one. If it breaks, a loop can propose mutations
that quote the rubric back at the grader, and every score it reports becomes meaningless as
evidence of improvement.

### Complete matrix or nothing

> An evaluation record carries metrics and an evaluation ID only when every case ran the full symmetric run count and every run produced valid usage and an in-range score; any missing or invalid cell voids both.

Averaging the cells that happened to succeed rewards candidates whose failures are hidden,
and the evaluation ID would fingerprint a number that was never measured. The void record
keeps the failed cells with their failure codes so a host can retry or diagnose, but it can
never pass the gate. Its raw diagnostics stay with the host: the Reflexion loop skips
reflection on a void evaluation, so they never reach the bank or the next proposal.

### Versions are never reused

> A candidate version number, once issued, is never issued again — not after a rejection, not after a rollback, not after a restore from persistence.

The version is the identity every evaluation record and proof cites. Reusing it would let a
record fingerprinted against one file set validate a different one, and the lineage would
lie about what descended from what. Persistence restores the high-water mark, not a free
list.

### The gate is deterministic and sealed

> An approval requires records bound to this tree's candidate snapshots, complete matrices with no failed runs and every run score finite and in 0–100, one published benchmark on both sides, symmetric runs of at least two, intact evaluation IDs, complete per-case evidence consistent with its individual runs on both sides, and the gate policy satisfied or a complete user override that acknowledges every regression it waives; every approval is sealed by a proof whose integrity hash covers all of its other fields.

The gate records why a challenger became current. The approved set persists with the
tree. A rejected version remains ineligible for rollback even if it once passed the gate.
A host can detect later edits to a proof by checking its digest against a trusted copy.

### One seed, one trajectory, both SDKs

> For a fixed seed and a fixed environment, both SDKs produce the same canonical digests and the same search trajectory, pinned by shared frozen vectors.

The dual SDK is one API in two languages, not two implementations that agree approximately.
If the vectors diverge, a proof sealed by one SDK fails verification in the other, and the
cross-language audit trail breaks.

## Drawbacks
[drawbacks]: #drawbacks

- The gate's `runs_per_case >= 2` floor doubles the cheapest honest evaluation. A host that
  wants a single-run smoke loop must use the primitives below `update` and accept that no
  proof can be sealed — the floor is deliberate, but it is a real cost.
- The proof subset is not the full PRFC-0028 proof. A platform that requires coverage
  domains cannot accept a Simple APIs proof unmodified; the subset is honest about what a
  direct rollout attests to, but it is a second proof shape to reason about.
- Two SDKs and a frozen vector file are a standing maintenance cost: every wire change must
  land in both languages and re-freeze the vectors in the same change.
- Copying each proposal and evaluation costs memory proportional to the data retained
  while the operation is in flight.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Routes in the main server.** Rejected: PRFC-0028 explicitly places evolution endpoints
  in standalone adapter/platform processes, not in the Penguin main server, and PRFC-0019
  defers the server-side executor. A pure package respects both decisions and stays
  embeddable in a Skill, a CLI command or a research script.
- **One SDK (TypeScript only).** Rejected: the community's evolution tooling is largely
  Python; a single-language API would force a subprocess bridge or a re-implementation with
  no shared conformance. The frozen vectors make the second SDK cheap to keep honest.
- **Algorithms inside the primitives.** Rejected: search strategy is the part hosts most
  want to replace. Keeping the primitives pure over ports and shipping the two algorithms
  as reference compositions lets a host swap strategy without forking the bookkeeping.
- **Averaging partial matrices with a coverage penalty.** Rejected: any average over an
  incomplete matrix is a number that was never measured, and a penalty term hides which
  cells failed. Voiding the record keeps the failure visible and the gate honest.

## Prior art
[prior-art]: #prior-art

- OPRO (Yang et al., 2023, "Large Language Models as Optimizers") shows that a score
  history in the meta-prompt is enough to drive useful optimization steps; the search
  algorithm here is that shape over the primitives, not a re-implementation of the paper's
  full setup.
- Reflexion (Shinn et al., 2023) banks verbal self-feedback between attempts; the lesson
  loop here is that shape with an append-only, content-deduplicated bank.
- PRFC-0019's learning slots and verbatim evaluation contract, and PRFC-0028's canonical
  hashes and eight-step proof gate, are the direct ancestors of the bookkeeping rules.
- Evolution-strategy frameworks (e.g. OpenAI's evolution strategies, quality-diversity
  archives) keep an archive of evaluated candidates; the candidate tree is the minimal
  versioned form of that archive, with lineage instead of a novelty metric.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- Whether the proof subset should grow a coverage section for rollouts through
  traced Sessions, or whether that belongs to the UEP
  adapter alone.
- Whether the gate should accept a sequential probability-ratio test over runs as an
  alternative to the fixed `runs_per_case >= 2` floor, and what that would mean for the
  evaluation ID formula.
- How a host should persist and resume a loop across process restarts in practice — the
  JSON forms exist, but the resume protocol (re-evaluate the current candidate or trust its
  record) is left to the host.

## Future possibilities
[future-possibilities]: #future-possibilities

- A workbench page that renders the candidate tree, the scoreboard and the proof trail from
  the persisted JSON, reusing the PRFC-0019 workbench host contract.
- Additional reference algorithms (bandit allocation of runs across candidates,
  quality-diversity archives) composed from the same primitives.
- A UEP adapter bridge that lifts a Simple APIs proof into the full PRFC-0028 shape when
  the rollouts ran through traced Sessions.
- Weight-level candidates: the file-set candidate type is deliberately narrow, but the tree
  and gate do not depend on what a version's payload is.

---

## Changes

### v1.0.0

- Initial version