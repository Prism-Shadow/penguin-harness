# Executable six-scenario Codex adapter verification loop

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-adapter`

[中文版](2026-12-03-rsi-verify-codex-loop.zh.md)

`packages/rsi-adapter/scripts/verify-codex-loop.ts` now runs all six PRFC-0028 sign-off scenarios against a live adapter and optional L3 mirror, including trace arbitration and pins, visibility gaps, signed skill write-back with rollback, and async eval jobs. The runner is exported for Vitest and guarded so CLI execution stays unchanged when the module is imported.