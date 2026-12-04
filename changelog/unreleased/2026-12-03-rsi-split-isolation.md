# Experiment splits are isolated per experiment

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

[中文版](2026-12-03-rsi-split-isolation.zh.md)

Experiment splits are now stored in each experiment's state; the benchmark-level split is only the initial template. `PATCH /split`, the Stage 1 split lock, and deploy serialize per experiment. A split must contain at least one case on each side, a one-case Benchmark is refused at experiment creation, and stage runs no longer fall back to the full case set when a split side is empty.
