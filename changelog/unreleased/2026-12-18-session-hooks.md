# Opt-in Codex-shaped session hooks

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `amsp`, `core`, `server`, `cli`, `docs`
- **PR:** [#2303](https://github.com/Prism-Shadow/penguin-harness/pull/2303)

[中文版](2026-12-18-session-hooks.zh.md)

Added opt-in Codex-shaped session hooks and Penguin lifecycle extensions while keeping existing hook packages unchanged.

## Details

- Kept new command hooks off by default, requiring explicit review and scoped content-hash grants before execution.
- Recorded model-visible tool output projections beside raw Trace outputs, reused on replay without re-running historical hooks.
