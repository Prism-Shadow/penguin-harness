# An Ascend distributed-training RSI example directory

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `examples`
- **PR:** [#2091](https://github.com/Prism-Shadow/penguin-harness/pull/2091)
- **Issue:** [#89](https://github.com/Prism-Shadow/penguin-harness-community/issues/89)

[中文版](2026-12-09-ascend-train-rsi-example.zh.md)

Added `examples/ascend-train-rsi/` with the retained R1–R4 patch modules, per-round RSI records and a step-time report for Qwen3.8-27B LoRA on a single node with 2 × Ascend 950PR. The run is one node with two devices and does not claim multi-node or fused-kernel results.

## What the directory holds

- `patches/` — the loader plus three retained monkeypatch modules, a pinned base, `apply.sh` and `restore.sh`.
- `rounds/` and `experience.jsonl` — one record per attempt, rejected and offline-probed rounds included.
- `report.md` — the diagnosis, retained changes, numerical-equivalence evidence and rejected directions.
- `assets/` — the fixed evaluator, the fixed training harness and the search contract.
- `logs/` — a representative subset of the run logs; raw profiler traces are not included.
