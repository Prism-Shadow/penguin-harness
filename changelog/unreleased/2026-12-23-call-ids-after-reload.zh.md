# 工具调用不再得到此前被停止的调用的 id

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2399](https://github.com/Prism-Shadow/penguin-harness/pull/2399)

[English](2026-12-23-call-ids-after-reload.md)

一些模型（例如 Gemini）把函数名用作工具调用的 id，PenguinHarness 会给重复的 id 加上编号。但重启之后，或者被停止的子 Agent 收到新消息时，停在审批问题上的那次调用没有被计入。下一次调用会得到相同的 id，迟到的“允许”本来针对旧调用，却可能执行新调用。现在每一次有记录的调用都会计入。
