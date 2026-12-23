"""The three primitives: sample, evaluate, update — pure over their ports.

Mirrors the TypeScript SDK's behavior exactly: ordered concurrency pools, complete-matrix
evaluation, and the deterministic gate with its reason strings.
"""

import asyncio
import math

from .canonical import benchmark_content_sha256, evaluation_id, proof_sha256, state_sha256
from .copy import copy_metrics
from .rng import mulberry32

DEFAULT_CONCURRENCY = 4
MAX_CONCURRENCY = 8


async def run_pool(tasks, concurrency: int = DEFAULT_CONCURRENCY) -> list:
    cap = max(1, min(MAX_CONCURRENCY, int(concurrency)))
    results = [None] * len(tasks)
    semaphore = asyncio.Semaphore(cap)

    async def worker(index):
        async with semaphore:
            results[index] = await tasks[index]()

    await asyncio.gather(*(worker(i) for i in range(len(tasks))))
    return results


async def sample(
    tree,
    mutation,
    bank,
    seed: int,
    round: int,
    parent_version=None,
    count: int = 1,
    concurrency: int = DEFAULT_CONCURRENCY,
    history=None,
) -> list:
    parent = tree.get(parent_version if parent_version is not None else tree.current()["version"])
    count = max(1, int(count))
    rng = mulberry32(seed)
    seeds = [int(rng() * 4294967296) for _ in range(count)]
    lessons = bank.list()
    history = list(history) if history is not None else []

    async def propose(draw):
        return await mutation.propose(
            {
                "parent": {
                    "agent_state_version": parent["agent_state_version"],
                    # A copy, so an in-place edit by the mutation port cannot corrupt the parent.
                    "files": dict(parent["files"]),
                },
                # Copies per proposal, so an in-place edit — even one followed by a throw —
                # cannot rewrite the bank's entries for later proposals or readers.
                "lessons": [dict(entry) for entry in lessons],
                # Each proposal gets its own version and deep-copied metrics; diagnostics such
                # as failed_runs never cross into the mutation port, and an in-place edit by
                # one proposal cannot reach the caller's baseline or a sibling proposal.
                "history": [
                    {
                        "agent_state_version": h["agent_state_version"],
                        "metrics": copy_metrics(h["metrics"]) if h["metrics"] is not None else None,
                    }
                    for h in history
                ],
                "seed": draw,
                "round": round,
            }
        )

    proposals = await run_pool([lambda d=d: propose(d) for d in seeds], concurrency)
    return [tree.commit(parent["version"], files, "round %d" % round) for files in proposals]


def _sum(values):
    # Left-to-right accumulation, exactly the TypeScript reduce: Python 3.12+ sum()
    # uses Neumaier compensation and would produce different floats (and digests).
    total = 0.0
    for value in values:
        total += value
    return total


def _stddev(values, mean):
    return math.sqrt(_sum((v - mean) ** 2 for v in values) / len(values))


async def evaluate(
    benchmark,
    candidate,
    rollout,
    evaluator,
    runs_per_case: int = 2,
    concurrency: int = DEFAULT_CONCURRENCY,
    bundle_sha256: str = "absent",
) -> dict:
    runs = runs_per_case
    # JS numbers do not distinguish 2.0 from 2; normalize so records and digests match.
    if isinstance(runs, float) and math.isfinite(runs) and runs.is_integer():
        runs = int(runs)
    # Capture the candidate once at entry: every cell evaluates this same snapshot, so a
    # caller editing its candidate after the first run cannot mix scoring or seal a stale hash.
    agent_state_version = candidate["agent_state_version"]
    files = dict(candidate["files"])
    # Capture the benchmark once at entry, before any callback or digest: the id and an ordered
    # copy of every case (id, prompt and any other field the digest hashes) are detached from the
    # caller, so a mid-run edit to a prompt, a case id or the array cannot mix scoring under the
    # digest sealed here. Every later read uses this snapshot, never the caller.
    benchmark = {
        "id": benchmark["id"],
        "status": benchmark["status"],
        "cases": [dict(c) for c in benchmark["cases"]],
    }
    benchmark_sha = benchmark_content_sha256(benchmark)
    base = {
        "evaluation_id": None,
        "benchmark_id": benchmark["id"],
        "benchmark_content_sha256": benchmark_sha,
        "agent_state_version": agent_state_version,
        # Sealed before any cell runs: the record names the snapshot it was asked to evaluate.
        "agent_state_sha256": state_sha256(files),
        "bundle_sha256": bundle_sha256,
        "runs_per_case": runs,
        "metrics": None,
        "per_case": [],
        "failed_runs": [],
    }
    ids = [c["id"] for c in benchmark["cases"]]
    if (
        not benchmark["cases"]
        or len(set(ids)) != len(ids)
        or any(not c["id"] or not c["prompt"] for c in benchmark["cases"])
    ):
        return {**base, "failure_code": "benchmark_invalid"}
    if (
        isinstance(runs, bool)
        or not isinstance(runs, (int, float))
        or not math.isfinite(runs)
        or int(runs) != runs
        or runs < 1
    ):
        return {**base, "failure_code": "invalid_request"}

    cells = [(case, run_index) for case in benchmark["cases"] for run_index in range(runs)]

    async def cell(case, run_index):
        try:
            result = await rollout.run(
                {
                    # A copy per cell, so an in-place edit by the rollout port — even one
                    # that throws — cannot change the candidate snapshot the tree holds.
                    "files": dict(files),
                    "agent_state_version": agent_state_version,
                    # Only id and prompt cross the boundary: extra fields a caller
                    # attached to a case (a rubric, say) never reach the rollout port.
                    "case": {"id": case["id"], "prompt": case["prompt"]},
                    "run_index": run_index,
                }
            )
            judged = await evaluator.judge(
                {
                    "case_id": case["id"],
                    "prompt": case["prompt"],
                    "output": result["output"],
                    "run_index": run_index,
                }
            )
            score = judged["score"]
            # bool is an int subclass, so reject it before math.isfinite (True would pass).
            if isinstance(score, bool):
                raise ValueError("judge score out of range: %s" % ("true" if score else "false"))
            if not math.isfinite(score) or score < 0 or score > 100:
                raise ValueError("judge score out of range: %s" % score)
            return {"kind": "scored", "case_id": case["id"], "run_index": run_index, "score": score, "rollout": result}
        except Exception as error:  # noqa: BLE001 - a failed cell voids the matrix, never raises
            return {
                "kind": "failed",
                "failed": {
                    "case_id": case["id"],
                    "run_index": run_index,
                    "failure_code": "evaluation_failed",
                    "reason": str(error),
                },
            }

    outcomes = await run_pool([lambda c=c, r=r: cell(c, r) for c, r in cells], concurrency)
    failed_runs = [o["failed"] for o in outcomes if o["kind"] == "failed"]
    if failed_runs:
        return {**base, "failure_code": "evaluation_failed", "failed_runs": failed_runs}
    scored = [o for o in outcomes if o["kind"] == "scored"]
    per_case = []
    for case in benchmark["cases"]:
        scores = [
            o["score"]
            for o in sorted(
                (o for o in scored if o["case_id"] == case["id"]),
                key=lambda o: o["run_index"],
            )
        ]
        mean = _sum(scores) / len(scores)
        per_case.append(
            {
                "case_id": case["id"],
                "scores": scores,
                "mean": mean,
                "stddev": _stddev(scores, mean),
                "min": min(scores),
                "max": max(scores),
            }
        )
    metrics = {
        "score": _sum(c["mean"] for c in per_case) / len(per_case),
        "cost_usd": _sum(o["rollout"]["cost_usd"] for o in scored),
        "duration_ms": _sum(o["rollout"]["duration_ms"] for o in scored),
        "tokens": {
            "input": _sum(o["rollout"]["tokens"]["input"] for o in scored),
            "output": _sum(o["rollout"]["tokens"]["output"] for o in scored),
        },
    }
    record_id = evaluation_id(benchmark_sha, bundle_sha256, agent_state_version, runs, metrics)
    return {**base, "evaluation_id": record_id, "metrics": metrics, "per_case": per_case, "failure_code": None}


def _complete_override(override) -> bool:
    return bool(
        override
        and override.get("approved_by")
        and override.get("approved_at")
        and override.get("reason")
        and isinstance(override.get("acknowledged_regressions"), list)
    )


def _record_version(agent_state_version):
    if not isinstance(agent_state_version, str):
        return None
    if not agent_state_version.startswith("v"):
        return None
    digits = agent_state_version[1:]
    if not digits or not digits.isascii() or not digits.isdigit():
        return None
    return int(digits)


async def update(
    tree,
    benchmark,
    baseline,
    challenger,
    runtime,
    gate_policy: str = "score_strict",
    override=None,
) -> dict:
    challenger_version = _record_version(challenger["agent_state_version"])
    if challenger_version is None or not tree.has(challenger_version):
        return {"approved": False, "proof": None, "regressions": [], "reasons": ["unknown_version"]}
    if tree.get(challenger_version)["status"] == "rejected":
        return {"approved": False, "proof": None, "regressions": [], "reasons": ["version_rejected"]}

    # A record must describe this tree's candidate, not a same-numbered version elsewhere:
    # the state hash binds it to the exact file snapshot the tree holds. A foreign record
    # is refused without touching the tree — the candidate itself is not implicated.
    for record in (baseline, challenger):
        version = _record_version(record["agent_state_version"])
        if (
            version is None
            or not tree.has(version)
            or record.get("agent_state_sha256") != state_sha256(tree.get(version)["files"])
        ):
            return {"approved": False, "proof": None, "regressions": [], "reasons": ["candidate_mismatch"]}

    def refuse(reasons, regressions=None):
        # The root is never rejected: it is the fallback every retreat depends on.
        if challenger_version != 1 and tree.get(challenger_version)["status"] != "rejected":
            tree.reject(challenger_version, "; ".join(reasons))
        return {"approved": False, "proof": None, "regressions": regressions or [], "reasons": reasons}

    reasons = []
    # A record that declares a failed evaluation or carries failed runs is void, even if
    # someone attached metrics to it: the matrix was never complete.
    if any(
        not record["metrics"]
        or record.get("failure_code") is not None
        or not isinstance(record.get("failed_runs"), list)
        or bool(record["failed_runs"])
        for record in (baseline, challenger)
    ):
        reasons.append("incomplete_matrix")
    if baseline["benchmark_content_sha256"] != challenger["benchmark_content_sha256"]:
        reasons.append("benchmark_mismatch")
    if benchmark["status"] != "published":
        reasons.append("benchmark_not_published")
    if benchmark_content_sha256(benchmark) != baseline["benchmark_content_sha256"]:
        reasons.append("benchmark_mismatch")
    if (
        baseline["runs_per_case"] != challenger["runs_per_case"]
        or baseline["runs_per_case"] < 2
        or challenger["runs_per_case"] < 2
    ):
        reasons.append("runs_asymmetry")
    if reasons:
        return refuse(reasons)

    b = baseline["metrics"]
    c = challenger["metrics"]
    for record in (baseline, challenger):
        recomputed = evaluation_id(
            record["benchmark_content_sha256"],
            record["bundle_sha256"],
            record["agent_state_version"],
            record["runs_per_case"],
            record["metrics"],
        )
        if recomputed != record["evaluation_id"]:
            reasons.append("evaluation_id_mismatch")
    if reasons:
        return refuse(reasons)

    # The evaluation ID seals the metrics, not the per-case evidence: a record with
    # intact metrics but missing, duplicated or short per_case entries must not pass.
    expected_ids = [c["id"] for c in benchmark["cases"]]
    for record in (baseline, challenger):
        ids = [entry["case_id"] for entry in record["per_case"]]
        if (
            len(ids) != len(expected_ids)
            or len(set(ids)) != len(ids)
            or any(case_id not in ids for case_id in expected_ids)
            or any(
                not isinstance(entry.get("scores"), list)
                or len(entry["scores"]) != record["runs_per_case"]
                for entry in record["per_case"]
            )
        ):
            return refuse(["incomplete_evidence"])

    # Every individual run must be a finite score in 0–100 before its mean is trusted:
    # a record with an out-of-range score is void whatever its means say.
    for record in (baseline, challenger):
        for entry in record["per_case"]:
            if any(
                isinstance(score, bool)
                or not isinstance(score, (int, float))
                or score < 0
                or score > 100
                or not math.isfinite(score)
                for score in entry["scores"]
            ):
                return refuse(["invalid_score"])

    # Nor may the evidence contradict the metrics: every per-case mean and the overall
    # score are recomputed from the individual runs, in benchmark order, left to right.
    for record in (baseline, challenger):
        by_id = {entry["case_id"]: entry for entry in record["per_case"]}
        for entry in record["per_case"]:
            mean = _sum(entry["scores"]) / len(entry["scores"])
            if mean != entry["mean"]:
                return refuse(["inconsistent_evidence"])
        score = _sum(by_id[case_id]["mean"] for case_id in expected_ids) / len(expected_ids)
        if score != record["metrics"]["score"]:
            return refuse(["inconsistent_evidence"])

    challenger_cases = {entry["case_id"]: entry for entry in challenger["per_case"]}
    regressions = []
    for entry in baseline["per_case"]:
        other = challenger_cases.get(entry["case_id"])
        if other is not None and other["mean"] < entry["mean"]:
            regressions.append(
                {
                    "case_id": entry["case_id"],
                    "baseline_score": entry["mean"],
                    "candidate_score": other["mean"],
                }
            )
    delta = {
        "score": c["score"] - b["score"],
        "cost_usd": c["cost_usd"] - b["cost_usd"],
        "duration_ms": c["duration_ms"] - b["duration_ms"],
    }
    tokens_regress = c["tokens"]["input"] > b["tokens"]["input"] or c["tokens"]["output"] > b["tokens"]["output"]
    tokens_improve = c["tokens"]["input"] < b["tokens"]["input"] or c["tokens"]["output"] < b["tokens"]["output"]
    metric_regresses = delta["score"] < 0 or delta["cost_usd"] > 0 or delta["duration_ms"] > 0 or tokens_regress
    metric_improves = delta["score"] > 0 or delta["cost_usd"] < 0 or delta["duration_ms"] < 0 or tokens_improve
    pareto_improved = not metric_regresses and metric_improves

    if override is not None:
        if not _complete_override(override):
            return refuse(["override_incomplete"], regressions)
        # An override speaks for the regressions it acknowledges; unlisted ones are not waived.
        acknowledged = set(override["acknowledged_regressions"])
        if any(r["case_id"] not in acknowledged for r in regressions):
            return refuse(["override_unacknowledged"], regressions)
        decision = "override_by_user"
    elif gate_policy == "score_strict":
        if delta["score"] <= 0:
            reasons.append("score_did_not_improve")
        if regressions:
            reasons.append("per_case_regressions")
        decision = "approved" if not reasons else "rejected"
    else:
        if not pareto_improved:
            reasons.append("not_pareto_improved")
        if regressions:
            reasons.append("per_case_regressions")
        decision = "approved" if not reasons else "rejected"
    if decision == "rejected":
        return refuse(reasons, regressions)

    def side(record):
        return {
            "evaluation_id": record["evaluation_id"],
            "agent_state_version": record["agent_state_version"],
            "benchmark_content_sha256": record["benchmark_content_sha256"],
            "bundle_sha256": record["bundle_sha256"],
            "metrics": record["metrics"],
            "runs_per_case": record["runs_per_case"],
        }

    unsigned = {
        "proof_version": "1",
        "benchmark_id": benchmark["id"],
        "benchmark_content_sha256": baseline["benchmark_content_sha256"],
        "benchmark_status": "published",
        "comparison_basis": "same_model_same_runs",
        "runtime": runtime,
        "baseline": side(baseline),
        "candidate": side(challenger),
        "delta": delta,
        "gate_policy": gate_policy,
        "pareto_improved": pareto_improved,
        "regressions": regressions,
        "gate_decision": decision,
        "override": override if decision == "override_by_user" else None,
    }
    proof = {**unsigned, "proof_sha256": proof_sha256(unsigned)}
    # Promotion happens only after the proof is fully constructed and serialized: a runtime
    # that fails JCS throws here, leaving current/effective/evaluations/rollback untouched and
    # the approval retryable.
    tree._promote(challenger_version)
    return {"approved": True, "proof": proof, "regressions": regressions, "reasons": []}