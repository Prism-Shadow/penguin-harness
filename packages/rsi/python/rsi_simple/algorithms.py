"""OPRO-style search and a Reflexion-style lesson loop, pure over the ports."""

from copy import deepcopy

from .copy import copy_metrics, copy_record
from .primitives import (
    DEFAULT_CONCURRENCY,
    _is_integer,
    _is_non_negative_int,
    _is_positive_int,
    evaluate,
    sample,
    update,
)
from .rng import mulberry32


def _validate_common_options(rounds, runs_per_case, concurrency, gate_policy):
    if not _is_integer(runs_per_case):
        raise ValueError("runs_per_case must be an integer")
    if not _is_non_negative_int(rounds):
        raise ValueError("rounds must be a non-negative integer")
    if not _is_positive_int(concurrency):
        raise ValueError("concurrency must be a positive integer")
    if gate_policy not in ("score_strict", "pareto"):
        raise ValueError("gate_policy must be 'score_strict' or 'pareto'")


async def opro_search(
    tree,
    bank,
    benchmark,
    mutation,
    rollout,
    evaluator,
    runtime,
    rounds: int = 3,
    candidates_per_round: int = 2,
    runs_per_case: int = 2,
    concurrency: int = DEFAULT_CONCURRENCY,
    seed: int = 1,
    gate_policy: str = "score_strict",
) -> dict:
    _validate_common_options(rounds, runs_per_case, concurrency, gate_policy)
    if not _is_positive_int(candidates_per_round):
        raise ValueError("candidates_per_round must be a positive integer")
    rng = mulberry32(seed)
    total_rounds = int(rounds)
    count = int(candidates_per_round)
    runs = int(runs_per_case)
    conc = int(concurrency)
    benchmark_snapshot = deepcopy(benchmark)
    runtime_snapshot = deepcopy(runtime)

    def draw():
        return int(rng() * 4294967296)

    history = []
    best = tree.current()
    best_eval = await evaluate(benchmark_snapshot, best, rollout, evaluator, runs, conc)
    tree.attach_evaluation(best_eval)
    history.append({"agent_state_version": best["agent_state_version"], "metrics": best_eval["metrics"]})
    baseline = best_eval

    round_reports = []
    for round_number in range(1, total_rounds + 1):
        candidates = await sample(
            tree,
            mutation,
            bank,
            seed=draw(),
            round=round_number,
            parent_version=best["version"],
            count=count,
            concurrency=conc,
            history=history,
        )
        entries = []
        for candidate in candidates:
            evaluation = await evaluate(benchmark_snapshot, candidate, rollout, evaluator, runs, conc)
            tree.attach_evaluation(evaluation)
            history.append(
                {"agent_state_version": candidate["agent_state_version"], "metrics": evaluation["metrics"]}
            )
            result = await update(tree, benchmark_snapshot, best_eval, evaluation, runtime_snapshot, gate_policy)
            entries.append(
                {
                    "version": candidate["version"],
                    "evaluation": evaluation,
                    "approved": result["approved"],
                    "reasons": result["reasons"],
                }
            )
            if result["approved"]:
                best = candidate
                best_eval = evaluation
        round_reports.append({"round": round_number, "candidates": entries})
    return {
        "algorithm": "opro",
        "seed": seed,
        "baseline": baseline,
        "rounds": round_reports,
        "best_version": best["version"],
        "best_metrics": copy_metrics(best_eval["metrics"]) if best_eval["metrics"] is not None else None,
    }


async def reflexion_loop(
    tree,
    bank,
    benchmark,
    mutation,
    reflector,
    rollout,
    evaluator,
    runtime,
    rounds: int = 3,
    runs_per_case: int = 2,
    concurrency: int = DEFAULT_CONCURRENCY,
    seed: int = 1,
    gate_policy: str = "score_strict",
) -> dict:
    _validate_common_options(rounds, runs_per_case, concurrency, gate_policy)
    rng = mulberry32(seed)
    total_rounds = int(rounds)
    runs = int(runs_per_case)
    conc = int(concurrency)
    benchmark_snapshot = deepcopy(benchmark)
    runtime_snapshot = deepcopy(runtime)

    def draw():
        return int(rng() * 4294967296)

    current = tree.current()
    current_eval = await evaluate(benchmark_snapshot, current, rollout, evaluator, runs, conc)
    tree.attach_evaluation(current_eval)
    baseline = current_eval

    round_reports = []
    for round_number in range(1, total_rounds + 1):
        # A void evaluation's failed_runs carry raw judge diagnostics: they stay with the host, never the lesson path.
        reflection_seed = draw()
        lesson = None
        if current_eval["metrics"] is not None:
            lesson = await reflector.reflect(
                {
                    "agent_state_version": current["agent_state_version"],
                    # A deep copy: an in-place edit or a throw by the reflector cannot reach
                    # the evaluation the loop holds, the tree's attached record, or a later round.
                    "evaluation": copy_record(current_eval),
                    "lessons": bank.list(),
                    "seed": reflection_seed,
                    "round": round_number,
                }
            )
            await bank.append(
                {
                    "text": lesson,
                    "agent_state_version": current["agent_state_version"],
                    "benchmark_id": benchmark_snapshot["id"],
                }
            )
        candidates = await sample(
            tree,
            mutation,
            bank,
            seed=draw(),
            round=round_number,
            parent_version=current["version"],
            count=1,
            concurrency=conc,
            history=[
                {"agent_state_version": current["agent_state_version"], "metrics": current_eval["metrics"]}
            ],
        )
        candidate = candidates[0]
        evaluation = await evaluate(benchmark_snapshot, candidate, rollout, evaluator, runs, conc)
        tree.attach_evaluation(evaluation)
        result = await update(tree, benchmark_snapshot, current_eval, evaluation, runtime_snapshot, gate_policy)
        round_report = {"round": round_number}
        if lesson is not None:
            round_report["lesson"] = lesson
        round_report["candidates"] = [
            {
                "version": candidate["version"],
                "evaluation": evaluation,
                "approved": result["approved"],
                "reasons": result["reasons"],
            }
        ]
        round_reports.append(round_report)
        if result["approved"]:
            current = candidate
            current_eval = evaluation
    return {
        "algorithm": "reflexion",
        "seed": seed,
        "baseline": baseline,
        "rounds": round_reports,
        "best_version": current["version"],
        "best_metrics": copy_metrics(current_eval["metrics"]) if current_eval["metrics"] is not None else None,
    }
