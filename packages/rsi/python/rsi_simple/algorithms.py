"""OPRO-style search and a Reflexion-style lesson loop, pure over the ports."""

from .copy import copy_record
from .primitives import evaluate, sample, update
from .rng import mulberry32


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
    concurrency: int = 4,
    seed: int = 1,
    gate_policy: str = "score_strict",
) -> dict:
    rng = mulberry32(seed)

    def draw():
        return int(rng() * 4294967296)

    history = []
    best = tree.current()
    best_eval = await evaluate(benchmark, best, rollout, evaluator, runs_per_case, concurrency)
    tree.attach_evaluation(best_eval)
    history.append({"agent_state_version": best["agent_state_version"], "metrics": best_eval["metrics"]})
    baseline = best_eval

    round_reports = []
    for round_number in range(1, rounds + 1):
        candidates = await sample(
            tree,
            mutation,
            bank,
            seed=draw(),
            round=round_number,
            parent_version=best["version"],
            count=candidates_per_round,
            concurrency=concurrency,
            history=history,
        )
        entries = []
        for candidate in candidates:
            evaluation = await evaluate(benchmark, candidate, rollout, evaluator, runs_per_case, concurrency)
            tree.attach_evaluation(evaluation)
            history.append(
                {"agent_state_version": candidate["agent_state_version"], "metrics": evaluation["metrics"]}
            )
            result = await update(tree, benchmark, best_eval, evaluation, runtime, gate_policy)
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
        "best_metrics": best_eval["metrics"],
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
    concurrency: int = 4,
    seed: int = 1,
    gate_policy: str = "score_strict",
) -> dict:
    rng = mulberry32(seed)

    def draw():
        return int(rng() * 4294967296)

    current = tree.current()
    current_eval = await evaluate(benchmark, current, rollout, evaluator, runs_per_case, concurrency)
    tree.attach_evaluation(current_eval)
    baseline = current_eval

    round_reports = []
    for round_number in range(1, rounds + 1):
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
                    "benchmark_id": benchmark["id"],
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
            concurrency=concurrency,
            history=[
                {"agent_state_version": current["agent_state_version"], "metrics": current_eval["metrics"]}
            ],
        )
        candidate = candidates[0]
        evaluation = await evaluate(benchmark, candidate, rollout, evaluator, runs_per_case, concurrency)
        tree.attach_evaluation(evaluation)
        result = await update(tree, benchmark, current_eval, evaluation, runtime, gate_policy)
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
        "best_metrics": current_eval["metrics"],
    }