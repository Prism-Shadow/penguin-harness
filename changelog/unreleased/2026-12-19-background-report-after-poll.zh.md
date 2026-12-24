# 轮询已看到结束时不再重复回报

- **Date:** 2026-12-19
- **Type:** fix
- **Scope:** `core`, `docs`
- **PR:** [#2323](https://github.com/Prism-Shadow/penguin-harness/pull/2323)

[English](2026-12-19-background-report-after-poll.md)

修复了后台工作的结局被送达两次的问题。用 `run_in_background` 启动的命令在 `input_command` 轮询期间退出，或后台子 Agent 的一轮在 `input_subagent` 轮询期间结束时，模型会先从调用结果里看到结局，随后又收到一条 `[background_task_done]` 消息。现在只有轮询结果这一次送达；同一项工作有几个轮询同时在等，或者工作在轮询之前刚刚结束、报告还在等下一轮时，也是如此。轮询在结束之前就返回、被转入后台或被中断时，报告照常送达。

子 Agent 刚结束一轮就接到下一轮时，两轮不再混淆：调用只返回它等的那一轮，不会混入另一轮的内容；另一轮的报告不受影响，以它自己的 Prompt 为名。此前某一轮可能被报告两次，或者完全不报告。
