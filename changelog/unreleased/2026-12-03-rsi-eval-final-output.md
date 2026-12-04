# Eval results carry the agent's final output

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-protocol`, `rsi-adapter`

[中文版](2026-12-03-rsi-eval-final-output.zh.md)

`EvalRunResult` can now carry the agent's `final_output`, extracted from Codex `item.completed` / `event_msg` agent messages after a cell run. L3 experiment drivers can score or diagnose an evaluation without re-reading the isolated cell.
