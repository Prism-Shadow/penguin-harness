# An Ascend inference RSI example directory

- **Date:** 2026-11-19
- **Type:** feature
- **Scope:** `examples`
- **PR:** [#1627](https://github.com/Prism-Shadow/penguin-harness/pull/1627)
- **Issue:** [#88](https://github.com/Prism-Shadow/penguin-harness-community/issues/88)

[中文版](2026-11-19-ascend-inference-rsi-example.zh.md)

Added `examples/ascend-inference-rsi/` with the retained framework-level serving-mode patch, per-round RSI records and throughput/latency report for Qwen3.8-27B on a 2 × Ascend 950PR node. Serving used NPU 0 only; this is a partial result, not a multi-device scaling claim.

## What the directory holds

- `patches/` — the retained framework-level serving-mode patch, a pinned base commit, `apply.sh` and `restore.sh`.
- `rounds/` and `experience.jsonl` — one record per round, rejected rounds included.
- `report.md` — the throughput and latency report with the correctness and noise results.
- `assets/` — the fixed prompt set, the benchmark invocation and the evaluator entry point.
