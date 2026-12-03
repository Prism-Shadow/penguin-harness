# Trusted experiment drivers can be loaded at serve time

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-server`

[中文版](2026-12-03-rsi-driver-loader.zh.md)

`penguin-rsi-server serve` accepts `--experiment-drivers <module>` (or `RSI_EXPERIMENT_DRIVERS_MODULE`). The module exports `createExperimentDrivers(ctx)` returning `evaluateSide`, `diagnoseDefects`, and/or `proposeCandidate`; the context provides the repo, Benchmark store, adapter client, proof keys, data directory, and clock. A missing module or invalid export fails before listening. Without a module the stages stay fail-closed at 501, and `GET /console/v1/session` reflects the drivers actually loaded.
