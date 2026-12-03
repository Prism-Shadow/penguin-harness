# Eval 结果携带 Agent 最终输出

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `rsi-protocol`, `rsi-adapter`

[English](2026-12-03-rsi-eval-final-output.md)

`EvalRunResult` 现在可以携带 Agent 的 `final_output`，从 cell 运行后的 Codex `item.completed` / `event_msg` agent 消息中提取。L3 实验驱动无需重新读取隔离 cell 即可评分或诊断。
