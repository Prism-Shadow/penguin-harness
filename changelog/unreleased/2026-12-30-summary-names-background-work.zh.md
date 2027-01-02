# 写过摘要后，Agent 仍知道后台在运行什么

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2598](https://github.com/Prism-Shadow/penguin-harness/pull/2598), [#2031](https://github.com/Prism-Shadow/penguin-harness/pull/2031)

[English](2026-12-30-summary-names-background-work.md)

此前，对话写满并写成摘要后，Agent 可能忘记仍在运行的开发服务器或子 Agent：其 id 是否保留，全看摘要有没有写到。现在，新上下文开头的文本会列出每个仍在运行的后台命令和子 Agent 及其 id，Agent 因此可以读取输出、发送输入或停止它。
