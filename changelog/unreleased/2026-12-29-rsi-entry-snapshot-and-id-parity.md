# Preserve RSI entry snapshots across awaits and align invalid task ID handling

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `rsi`
- **PR:** [#2327](https://github.com/Prism-Shadow/penguin-harness/pull/2327)
- **Issue:** Community [#95](https://github.com/Prism-Shadow/penguin-harness-community/issues/95)

[中文版](2026-12-29-rsi-entry-snapshot-and-id-parity.zh.md)

The TypeScript SDK stopped re-reading `options` properties after `await` in `evaluate`, `sample`, `oproSearch`, and `reflexionLoop`. Deleting `opts.benchmark` (or other options fields) after invoking `evaluate(opts)` no longer turns a valid run into `benchmark_invalid` or causes `update` to roll back a promoted challenger.

The Python SDK’s `evaluate` validated case shapes and string `id`/`prompt` fields before checking duplicate case IDs with a set. Unhashable task IDs such as `[]` or `{}` now return a structured `benchmark_invalid` record matching the TypeScript SDK instead of raising `TypeError`.
