# Extract the isolated eval cell into a shared package

- **Date:** 2026-12-03
- **Type:** refactor
- **Scope:** `rsi-eval-cell`, `rsi-adapter`, `rsi-server`

[中文版](2026-12-03-rsi-eval-cell-package.zh.md)

Extracted the isolated Codex evaluation cell, the process-tree helper and the `sha256Prefixed` digest helper into `@prismshadow/rsi-eval-cell`. The adapter re-exports them from its existing modules, and the L3 server depends on the shared package for the platform mirror runner. The cell's behavior tests moved with the code; the adapter keeps a re-export smoke test and its eval image configuration test. Adapter builds now resolve the shared package's `dist` at runtime like any workspace dependency; the repo build and the CI dependency chain build it first. No runtime behavior changed.
