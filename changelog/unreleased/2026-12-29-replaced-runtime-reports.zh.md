# Session 重新加载后，后台工作的报告不会丢失

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `platform`

[English](2026-12-29-replaced-runtime-reports.md)

修改 Project 的模型设置后，它的 Session 会重新加载，而后台工作仍在继续。过去这些工作如果在 Session 忙碌时结束，报告可能会丢失。现在 Agent 总能收到。

## 细节

- 从已删除的模型切换出去被拒绝时，Session 的后台工作仍属于它，并照常报告。
- 一次性运行也会等到这样的报告，再给出回答。
