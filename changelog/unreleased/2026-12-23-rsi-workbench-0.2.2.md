# The Self-Evolution Workbench shows every finished run's score

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `server`, `cli`, `desktop`, `web`
- **PR:** [#2412](https://github.com/Prism-Shadow/penguin-harness/pull/2412)

[中文版](2026-12-23-rsi-workbench-0.2.2.zh.md)

The built-in Self-Evolution Workbench is now [`rsi-workbench` 0.2.2](https://github.com/Prism-Shadow/penguin-harness-rsi-platform/releases/tag/v0.2.2). A score recorded while a Benchmark's page or the list is open appears there within five seconds; before, an open page could miss a finished run until it was opened again.

## Details

- A task whose conversation is idle while its background commands or subagents still work reads as running, not done.
- An Agent that already has the workbench keeps its copy until you update it in the Agent's plugin list. Updating leaves its Benchmarks and scores as they are.
- The browser spec for "make an Agent better" no longer opens the Benchmark again before it reads the score.
