"""The three primitives: sample, evaluate, update — pure over their ports.

Mirrors the TypeScript SDK's behavior exactly: ordered concurrency pools, complete-matrix
evaluation, and the deterministic gate with its reason strings.
"""

import asyncio
import math
from copy import deepcopy

from .canonical import benchmark_content_sha256, evaluation_id, proof_sha256, state_sha256
from .copy import copy_files, copy_metrics
from .rng import mulberry32

DEFAULT_CONCURRENCY = 4
MAX_CONCURRENCY = 8
MAX_SAFE_INTEGER = 9007199254740991


def _finite(value) -> bool:
    if type(value) not in (float, int):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:
        return False


def _is_integer(value) -> bool:
    if isinstance(value, bool):
        return False
    if isinstance(value, int):
        return True
    return isinstance(value, float) and math.isfinite(value) and value.is_integer()


def _is_positive_int(value) -> bool:
    return _is_integer(value) and value >= 1


def _is_non_negative_int(value) -> bool:
    return _is_integer(value) and value >= 0


def _is_safe_non_negative_int(value) -> bool:
    return _is_integer(value) and 0 <= value <= MAX_SAFE_INTEGER


def _is_non_negative_finite(value) -> bool:
    return _finite(value) and value >= 0


def _normalize_zero(value):
    return 0 if value == 0 else value


def _validate_rollout_result(raw):
    if not isinstance(raw, dict):
        raise ValueError("invalid rollout result: must be an object")
    output = raw.get("output")
    if not isinstance(output, str):
        raise ValueError("invalid rollout output: must be a string")
    cost_usd = raw.get("cost_usd")
    if not _is_non_negative_finite(cost_usd):
        raise ValueError("invalid rollout usage: cost_usd must be a non-negative finite number")
    duration_ms = raw.get("duration_ms")
    if not _is_non_negative_finite(duration_ms):
        raise ValueError("invalid rollout usage: duration_ms must be a non-negative finite number")
    tokens = raw.get("tokens")
    if not isinstance(tokens, dict):
        raise ValueError("invalid rollout usage: tokens must be an object")
    input_tokens = tokens.get("input")
    if not _is_safe_non_negative_int(input_tokens):
        raise ValueError("invalid rollout usage: tokens.input must be a safe non-negative integer")
    output_tokens = tokens.get("output")
    if not _is_safe_non_negative_int(output_tokens):
        raise ValueError("invalid rollout usage: tokens.output must be a safe non-negative integer")
    return output, {
        "cost_usd": _normalize_zero(cost_usd),
        "duration_ms": _normalize_zero(duration_ms),
        "tokens": {
            "input": int(input_tokens),
            "output": int(output_tokens),
        },
    }


def _valid_metrics_usage(metrics: dict) -> bool:
    tokens = metrics["tokens"]
    return (
        metrics["cost_usd"] >= 0
        and metrics["duration_ms"] >= 0
        and _is_safe_non_negative_int(tokens["input"])
        and _is_safe_non_negative_int(tokens["output"])
    )


def _valid_failed_runs(items, case_ids: set, runs_per_case: int) -> bool:
    if not items:
        return False
    seen = set()
    for item in items:
        if not isinstance(item, dict):
            return False
        case_id = item.get("case_id")
        run_index = item.get("run_index")
        if (
            not isinstance(case_id, str)
            or case_id not in case_ids
            or not _is_safe_non_negative_int(run_index)
            or run_index >= runs_per_case
            or item.get("failure_code") != "evaluation_failed"
            or not isinstance(item.get("reason"), str)
        ):
            return False
        cell = (case_id, int(run_index))
        if cell in seen:
            return False
        seen.add(cell)
    return True


async def run_pool(tasks, concurrency: int = DEFAULT_CONCURRENCY) -> list:
    if not _is_positive_int(concurrency):
        raise ValueError("concurrency must be a positive integer")
    cap = min(MAX_CONCURRENCY, int(concurrency))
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
    if not _is_positive_int(count):
        raise ValueError("count must be a positive integer")
    if not _is_positive_int(concurrency):
        raise ValueError("concurrency must be a positive integer")
    if not _is_non_negative_int(round):
        raise ValueError("round must be a non-negative integer")
    if parent_version is not None and not _is_positive_int(parent_version):
        raise ValueError("parent_version must be a positive integer")
    count = int(count)
    round_num = int(round)
    parent = tree.get(int(parent_version) if parent_version is not None else tree.current()["version"])
    rng = mulberry32(seed)
    seeds = [int(rng() * 4294967296) for _ in range(count)]
    lessons = bank.list()
    # Project before any port runs, then give each proposal its own copy.
    history = [
        {
            "agent_state_version": h["agent_state_version"],
            "metrics": copy_metrics(h["metrics"]) if h["metrics"] is not None else None,
        }
        for h in (history if history is not None else [])
    ]

    async def propose(draw):
        files = await mutation.propose(
            {
                "parent": {
                    "agent_state_version": parent["agent_state_version"],
                    # A copy, so an in-place edit by the mutation port cannot corrupt the parent.
                    "files": copy_files(parent["files"]),
                },
                # Copies per proposal, so an in-place edit — even one followed by a throw —
                # cannot rewrite the bank's entries for later proposals or readers.
                "lessons": [dict(entry) for entry in lessons],
                "history": deepcopy(history),
                "seed": draw,
                "round": round_num,
            }
        )
        return copy_files(files)

    proposals = await run_pool([lambda d=d: propose(d) for d in seeds], concurrency)
    return [tree.commit(parent["version"], files, "round %d" % round_num) for files in proposals]


def _sum(values):
    # Left-to-right accumulation, exactly the TypeScript reduce: Python 3.12+ sum()
    # uses Neumaier compensation and would produce different floats (and digests).
    total = 0.0
    for value in values:
        total += value
    return total


def _stddev(values, mean):
    # Use explicit IEEE-754 multiplication (diff * diff) rather than ** 2: CPython calls
    # libm pow(diff, 2.0), which can differ by 1 ULP from diff * diff and from V8.
    total = 0.0
    for value in values:
        diff = value - mean
        total += diff * diff
    return math.sqrt(total / len(values))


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
    files = copy_files(candidate["files"])
    # Capture the benchmark once at entry, before any callback or digest: the id and an ordered
    # copy of every case (id, prompt and any other field the digest hashes) are detached from the
    # caller, so a mid-run edit to a prompt, a case id or the array cannot mix scoring under the
    # digest sealed here. Every later read uses this snapshot, never the caller.
    raw_benchmark = benchmark
    benchmark_is_dict = isinstance(raw_benchmark, dict)
    raw_cases = raw_benchmark.get("cases") if benchmark_is_dict else None
    has_cases_list = isinstance(raw_cases, list)
    clone_failed = False
    cloned_cases = []
    raw_id = ""
    raw_status = "draft"
    if benchmark_is_dict:
        try:
            raw_id = deepcopy(raw_benchmark.get("id"))
            raw_status = deepcopy(raw_benchmark.get("status"))
        except Exception:  # noqa: BLE001 - non-cloneable fields return benchmark_invalid
            clone_failed = True
        if has_cases_list:
            try:
                cloned_cases = [deepcopy(c) for c in raw_cases]
            except Exception:  # noqa: BLE001 - non-cloneable cases return benchmark_invalid
                clone_failed = True
                cloned_cases = []
    benchmark = {
        "id": raw_id,
        "status": raw_status,
        "cases": cloned_cases,
    }
    benchmark_sha = ""
    if not clone_failed:
        try:
            benchmark_sha = benchmark_content_sha256(benchmark)
        except (ValueError, TypeError):
            benchmark_sha = ""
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
    if (
        clone_failed
        or not benchmark_is_dict
        or not isinstance(benchmark["id"], str)
        or not benchmark["id"]
        or not has_cases_list
        or not benchmark["cases"]
        or any(
            not isinstance(c, dict)
            or not isinstance(c.get("id"), str)
            or not c["id"]
            or not isinstance(c.get("prompt"), str)
            or not c["prompt"]
            for c in benchmark["cases"]
        )
        or len({c["id"] for c in benchmark["cases"]}) != len(benchmark["cases"])
        or not benchmark_sha
    ):
        return {**base, "failure_code": "benchmark_invalid"}
    if (
        not _is_positive_int(runs)
        or not _is_positive_int(concurrency)
        or not isinstance(bundle_sha256, str)
        or not bundle_sha256
    ):
        return {**base, "failure_code": "invalid_request"}

    cells = [(case, run_index) for case in benchmark["cases"] for run_index in range(runs)]

    async def cell(case, run_index):
        try:
            result = await rollout.run(
                {
                    # A copy per cell, so an in-place edit by the rollout port — even one
                    # that throws — cannot change the candidate snapshot the tree holds.
                    "files": copy_files(files),
                    "agent_state_version": agent_state_version,
                    # Only id and prompt cross the boundary: extra fields a caller
                    # attached to a case (a rubric, say) never reach the rollout port.
                    "case": {"id": case["id"], "prompt": case["prompt"]},
                    "run_index": run_index,
                }
            )
            # Snapshot and validate usage immediately on rollout return, before grading,
            # so negative values cannot cancel out and None/unknown cost is never treated as 0.
            output, usage = _validate_rollout_result(result)
            judged = await evaluator.judge(
                {
                    "case_id": case["id"],
                    "prompt": case["prompt"],
                    "output": output,
                    "run_index": run_index,
                }
            )
            if not isinstance(judged, dict):
                raise ValueError("judge result must be an object")
            score = judged.get("score")
            # bool is an int subclass, so reject it before math.isfinite (True would pass).
            if isinstance(score, bool):
                raise ValueError("judge score out of range: %s" % ("true" if score else "false"))
            if not _finite(score) or score < 0 or score > 100:
                raise ValueError("judge score out of range: %s" % score)
            return {
                "kind": "scored",
                "case_id": case["id"],
                "run_index": run_index,
                "score": _normalize_zero(score),
                "rollout": usage,
            }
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
            "input": sum((o["rollout"]["tokens"]["input"] for o in scored), 0),
            "output": sum((o["rollout"]["tokens"]["output"] for o in scored), 0),
        },
    }
    if not _complete_metrics(metrics) or not _valid_metrics_usage(metrics):
        return {
            **base,
            "failure_code": "evaluation_failed",
            "failed_runs": [
                {
                    "case_id": benchmark["cases"][0]["id"],
                    "run_index": 0,
                    "failure_code": "evaluation_failed",
                    "reason": "aggregated rollout usage overflowed finite bounds",
                }
            ],
        }
    record_id = evaluation_id(benchmark_sha, bundle_sha256, agent_state_version, runs, metrics)
    return {**base, "evaluation_id": record_id, "metrics": metrics, "per_case": per_case, "failure_code": None}


def _complete_override(override) -> bool:
    return bool(
        isinstance(override, dict)
        and all(isinstance(override.get(k), str) and override[k] for k in ("approved_by", "approved_at", "reason"))
        and isinstance(override.get("acknowledged_regressions"), list)
        and all(isinstance(key, str) for key in override["acknowledged_regressions"])
    )


def _record_version(agent_state_version):
    if not isinstance(agent_state_version, str):
        return None
    if not agent_state_version.startswith("v"):
        return None
    digits = agent_state_version[1:]
    if not digits or digits.startswith("0") or not digits.isascii() or not digits.isdigit():
        return None
    return int(digits)


def _complete_metrics(metrics):
    if not isinstance(metrics, dict) or not isinstance(metrics.get("tokens"), dict):
        return False
    return all(_finite(metrics.get(k)) for k in ("score", "cost_usd", "duration_ms")) and all(
        _finite(metrics["tokens"].get(k)) for k in ("input", "output")
    )


async def update(
    tree,
    benchmark,
    baseline,
    challenger,
    runtime,
    gate_policy: str = "score_strict",
    override=None,
) -> dict:
    def invalid(reason):
        return {"approved": False, "proof": None, "regressions": [], "reasons": [reason]}

    challenger_version = _record_version(challenger.get("agent_state_version")) if isinstance(challenger, dict) else None
    if challenger_version is None or not tree.has(challenger_version):
        return invalid("unknown_version")
    if tree.get(challenger_version)["status"] == "rejected":
        return invalid("version_rejected")

    if (
        gate_policy not in ("score_strict", "pareto")
        or not isinstance(runtime, dict)
        or not all(isinstance(runtime.get(k), str) and runtime[k] for k in ("provider", "model_id"))
    ):
        return invalid("invalid_request")
    if (
        not isinstance(benchmark, dict)
        or not isinstance(benchmark.get("id"), str)
        or not benchmark["id"]
        or not isinstance(benchmark.get("cases"), list)
        or not benchmark["cases"]
        or not all(
            isinstance(c, dict) and all(isinstance(c.get(k), str) and c[k] for k in ("id", "prompt"))
            for c in benchmark["cases"]
        )
        or len({c["id"] for c in benchmark["cases"]}) != len(benchmark["cases"])
    ):
        return invalid("benchmark_mismatch")

    # A record must describe this tree's candidate, not a same-numbered version elsewhere:
    # the state hash binds it to the exact file snapshot the tree holds. A foreign record
    # is refused without touching the tree — the candidate itself is not implicated.
    for record in (baseline, challenger):
        version = _record_version(record.get("agent_state_version")) if isinstance(record, dict) else None
        if (
            version is None
            or not tree.has(version)
            or record.get("agent_state_sha256") != state_sha256(tree.get(version)["files"])
        ):
            return invalid("candidate_mismatch")

    def refuse(reasons, regressions=None):
        # The root is never rejected: it is the fallback every retreat depends on.
        if challenger_version != 1 and tree.get(challenger_version)["status"] != "rejected":
            tree.reject(challenger_version, "; ".join(reasons))
        return {"approved": False, "proof": None, "regressions": regressions or [], "reasons": reasons}

    expected_ids = [c["id"] for c in benchmark["cases"]]
    expected_id_set = set(expected_ids)

    # Only a genuine evaluation_failed record with intact failed_runs evidence can
    # retire the challenger, and only after the other record passes every applicable
    # check. Non-evaluation failures (invalid_request, benchmark_invalid,
    # version_changed) and missing/corrupted failure evidence leave the tree unchanged.
    complete_records = []
    for record in (baseline, challenger):
        if (
            record.get("benchmark_id") != benchmark["id"]
            or record.get("benchmark_content_sha256") != baseline.get("benchmark_content_sha256")
        ):
            return invalid("benchmark_mismatch")
        runs = record.get("runs_per_case")
        if not _is_safe_non_negative_int(runs) or runs < 2 or runs != baseline["runs_per_case"]:
            return invalid("runs_asymmetry")
        if not isinstance(record.get("failed_runs"), list) or "failure_code" not in record:
            return invalid("incomplete_matrix")
        if record["failure_code"] is not None or record["failed_runs"]:
            if (
                record.get("metrics", False) is not None
                or record.get("evaluation_id", False) is not None
                or record["failure_code"] != "evaluation_failed"
                or not isinstance(record.get("per_case"), list)
                or len(record["per_case"]) != 0
                or not isinstance(record.get("bundle_sha256"), str)
                or not record["bundle_sha256"]
                or not _valid_failed_runs(record["failed_runs"], expected_id_set, int(runs))
            ):
                return invalid("incomplete_matrix")
            continue
        if not _complete_metrics(record.get("metrics")):
            return invalid("incomplete_matrix")
        if not _valid_metrics_usage(record["metrics"]):
            return invalid("invalid_usage")
        if (
            not isinstance(record.get("bundle_sha256"), str)
            or not record["bundle_sha256"]
            or not isinstance(record.get("evaluation_id"), str)
        ):
            return invalid("evaluation_id_mismatch")
        complete_records.append(record)
    try:
        benchmark_sha = benchmark_content_sha256(benchmark)
    except (ValueError, TypeError):
        return invalid("benchmark_mismatch")
    if benchmark_sha != baseline.get("benchmark_content_sha256"):
        return invalid("benchmark_mismatch")
    if benchmark.get("status") != "published":
        return invalid("benchmark_not_published")

    for record in complete_records:
        recomputed = evaluation_id(
            record["benchmark_content_sha256"],
            record["bundle_sha256"],
            record["agent_state_version"],
            record["runs_per_case"],
            record["metrics"],
        )
        if recomputed != record["evaluation_id"]:
            return invalid("evaluation_id_mismatch")

    # The evaluation ID seals the metrics, not the per-case evidence: a record with
    # intact metrics but missing, duplicated or short per_case entries must not pass.
    for record in complete_records:
        if not isinstance(record.get("per_case"), list) or any(
            not isinstance(entry, dict) or not isinstance(entry.get("case_id"), str)
            for entry in record["per_case"]
        ):
            return invalid("incomplete_evidence")
        ids = [entry["case_id"] for entry in record["per_case"]]
        if (
            len(ids) != len(expected_ids)
            or len(set(ids)) != len(ids)
            or any(case_id not in ids for case_id in expected_ids)
            or any(
                not isinstance(entry.get("scores"), list)
                or len(entry["scores"]) != record["runs_per_case"]
                or not all(_finite(entry.get(k)) for k in ("min", "max", "stddev"))
                for entry in record["per_case"]
            )
        ):
            return invalid("incomplete_evidence")

    # Every individual run must be a finite score in 0–100 before its mean is trusted:
    # a record with an out-of-range score is void whatever its means say.
    for record in complete_records:
        for entry in record["per_case"]:
            if any(not _finite(score) or score < 0 or score > 100 for score in entry["scores"]):
                return invalid("invalid_score")

    # Nor may the evidence contradict the metrics: every per-case mean, spread and the overall
    # score are recomputed from the individual runs, in benchmark order, left to right.
    for record in complete_records:
        by_id = {entry["case_id"]: entry for entry in record["per_case"]}
        for entry in record["per_case"]:
            mean = _sum(entry["scores"]) / len(entry["scores"])
            if (
                not _finite(entry.get("mean"))
                or mean != entry["mean"]
                or min(entry["scores"]) != entry["min"]
                or max(entry["scores"]) != entry["max"]
                or _stddev(entry["scores"], mean) != entry["stddev"]
            ):
                return invalid("inconsistent_evidence")
        score = _sum(by_id[case_id]["mean"] for case_id in expected_ids) / len(expected_ids)
        if score != record["metrics"]["score"]:
            return invalid("inconsistent_evidence")

    if len(complete_records) < 2:
        return refuse(["incomplete_matrix"])

    b = baseline["metrics"]
    c = challenger["metrics"]
    baseline_cases = {entry["case_id"]: entry for entry in baseline["per_case"]}
    challenger_cases = {entry["case_id"]: entry for entry in challenger["per_case"]}
    regressions = []
    for case_id in expected_ids:
        entry = baseline_cases[case_id]
        other = challenger_cases[case_id]
        if other["mean"] < entry["mean"]:
            regressions.append(
                {
                    "case_id": case_id,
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

    reasons = []
    if override is not None:
        if not _complete_override(override):
            return {**invalid("override_incomplete"), "regressions": regressions}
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
    # Own the nested metrics, runtime, override and regressions independently of
    # the input records and the regressions returned alongside the proof.
    proof = deepcopy(unsigned)
    proof["proof_sha256"] = proof_sha256(proof)
    # Promotion happens only after the proof is fully constructed and serialized: a runtime
    # that fails JCS throws here, leaving current/effective/evaluations/rollback untouched and
    # the approval retryable.
    tree._promote(challenger_version)
    return {"approved": True, "proof": proof, "regressions": regressions, "reasons": []}
