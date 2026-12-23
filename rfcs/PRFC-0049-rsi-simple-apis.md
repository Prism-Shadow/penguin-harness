# PRFC-0049 RSI Simple APIs

[中文版](PRFC-0049-rsi-simple-apis.zh.md)

- Feature Name: `rsi-simple-apis`
- Start Date: 2026-12-21
- Category: Harness / Agent
- Related: PRFC-0019 "RSI Toolkits", PRFC-0028 "RSI API"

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
PRFC-0028 defines the Unified Evolution Protocol between a harness adapter and an evolution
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
forward and seals a `VerificationProof`; on refusal it rejects the challenger's version.

```text
root v1 --sample--> v2 --evaluate--> record --update(approved)--> current = v2, proof
                    v3 --evaluate--> record --update(refused)----> v3 rejected, never reused
```

A complete loop is then a few lines: evaluate the current candidate, reflect a lesson into
the bank, sample a child that reads the bank, evaluate it, update. The two reference
algorithms package exactly this shape — the OPRO-style search proposes several candidates
per round from the score history, the Reflexion loop proposes one child per round from a
fresh lesson — and a host can replace them with its own strategy without touching the
primitives.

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

**The proof is a subset.** A direct rollout has no session-coverage domains, no adapter
connection and no skill bundles, so the proof the Simple APIs seal carries the identity,
metrics, delta, gate policy, regressions, decision and override of PRFC-0028's proof without
the coverage and asset sections. Its integrity hash and gate vocabulary are unchanged, so a
UEP adapter can verify the subset with the same steps that apply; the sections a direct
rollout cannot attest to are simply absent rather than fabricated.

**The gate.** `update` first resolves the challenger's `agent_state_version` against the
tree: an unknown or malformed version refuses with `unknown_version`, an already-rejected
version with `version_rejected`, neither touching the tree. Both records must then belong
to this tree: each must name a version the tree holds and carry the state hash of exactly
that version's files, or the gate refuses with `candidate_mismatch` — again without
touching the tree, since a record evaluated against another tree's same-numbered candidate
does not implicate the candidate it names here. Then it checks, in order: both
records complete — no failure code and no failed runs, or the gate refuses with
`incomplete_matrix`; one benchmark content hash on both sides, matching the published
benchmark passed in; symmetric `runs_per_case >= 2`; both evaluation IDs intact under
recomputation; complete per-case evidence on both sides — every benchmark case present
exactly once, one score per run — or the gate refuses with `incomplete_evidence`, since
the evaluation ID seals the metrics, not the evidence. Every individual run score must
then be finite and within 0–100, or the gate refuses with `invalid_score`. The evidence
must also agree with the metrics it summarizes: every per-case mean and the overall score
are recomputed from the individual runs, in benchmark order and left to right, and a
record that contradicts its own runs refuses with `inconsistent_evidence`. Then the
policy: `score_strict` requires a positive score delta and no
per-case regression; `pareto` requires no comparable metric to regress and at least one to
strictly improve, again with no per-case regression; a complete user override (approver,
time, reason, acknowledged regressions) decides instead of the policy. The override is
stricter than PRFC-0028's completeness-only rule by design: it must acknowledge every
per-case regression it waives, or the gate refuses with `override_unacknowledged` — an
override speaks only for the regressions it names. Approval rolls the tree's current
pointer to the challenger and seals the proof; refusal marks the challenger's version
rejected with the reasons, except the root, which is never rejected — even when it is no
longer current — as it is the fallback every retreat depends on. A rejection validates its
retreat before mutating the tree, so
it can never leave the tree without a current version. Promotion is internal to that approval path: neither SDK
exposes a public method that moves the current pointer, so no candidate becomes current
without passing the gate.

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

**Review and trace stay with the host.** Community #95 asks that evaluation pair benchmark
judges with anti-reward-hacking reviewers and surface execution traces. The Simple APIs
keep both in the ports, not in the primitives: the rollout port drives the real Session
and therefore owns the execution Trace, and the evaluator port owns the rubric and the
anti-cheat review of each output. The Trace is not copied into the evaluation record. The
rollout reports the Session it ran (`session_id`), and the host keeps a mapping from each
evaluation cell — a `(case_id, run_index)` coordinate within one evaluation — to that
Session; the caller resolves a cell from the record's `per_case` or `failed_runs` and reads
the Trace from the host. The mapping is built fresh for each `evaluate` call, so repeated or
concurrent evaluations of a candidate never cross-number, and a failed run that already
opened a Session stays resolvable because the rollout records it before the judge runs. Both
SDKs ship a runnable example and a regression test for this resolution, and the server
end-to-end test reads real Session traces back through the host's trace service. A review
that fails must void the record (failure code, null metrics and evaluation ID) or reject the
challenger's version before `update` runs; either way the gate refuses, so a failed review
can never promote a candidate. The proof seals what was measured, not whether it was
honestly earned — honesty is the reviewer's judgement, expressed through the records it
allows to exist.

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

> An evaluation record carries metrics and an evaluation ID only when every case ran the full symmetric run count and every run produced an in-range score; any missing cell voids both.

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

The gate is the only path that promotes a challenger to current, and the proof is the
auditable record of why it moved. A rollback only retreats the pointer to the root or to a
version the gate previously approved — a complete evaluation alone never qualifies a
candidate — and the approved set persists with the tree, so a restore cannot widen it. If
the gate were advisory or the proof mutable, a loop could promote a regression and still
present a clean history.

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
- `@prismshadow/rsi` is a new npm package. npm trusted publishing (OIDC) can only be
  configured for a package that already exists, so the very first publish needs a human
  maintainer to publish once and then enable trusted publishing; CI cannot bootstrap a
  never-published package on its own.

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

- Whether the proof subset should grow a coverage section once the Simple APIs can roll out
  through traced Sessions rather than direct calls, or whether that belongs to the UEP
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