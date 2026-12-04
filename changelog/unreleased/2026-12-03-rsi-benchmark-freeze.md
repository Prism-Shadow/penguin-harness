# Re-importing a referenced Benchmark is refused

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

[中文版](2026-12-03-rsi-benchmark-freeze.zh.md)

Refused to replace an existing Benchmark when an experiment still references it: the console import route now returns `409 benchmark_in_use` instead of overwriting the stored directory. The check runs immediately before the staged directory replaces the stored one, and an unreferenced Benchmark can still be overwritten.

Stage runs and deploys now compare the stored Benchmark content hash with the experiment's snapshot. A Benchmark changed on disk after experiment creation returns `409 benchmark_drift` instead of being evaluated under the old identity.
