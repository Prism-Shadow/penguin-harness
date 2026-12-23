"""Package-internal deep copies for values crossing a public boundary.

A candidate's file map, an evaluation's metrics (with nested tokens), per-case scores and
failed runs are detached, so editing a returned, exported or restored value cannot reach the
tree's internal state or another caller's copy. Mirrors src/copy.ts; not part of the public API.
"""


def copy_metrics(metrics: dict) -> dict:
    out = dict(metrics)
    out["tokens"] = dict(metrics["tokens"])
    return out


def copy_candidate(candidate: dict) -> dict:
    out = dict(candidate)
    out["files"] = dict(candidate["files"])
    return out


def copy_record(record: dict) -> dict:
    out = dict(record)
    out["metrics"] = copy_metrics(record["metrics"]) if record["metrics"] is not None else None
    out["per_case"] = [{**entry, "scores": list(entry["scores"])} for entry in record["per_case"]]
    out["failed_runs"] = [dict(failed) for failed in record["failed_runs"]]
    return out