# 切换模型被拒绝后，Session 的后台工作不再丢失

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`

[English](2026-12-23-refused-switch-keeps-work.md)

Session 的模型被删除后，可以切换到另一个模型。如果这次切换被拒绝（例如新模型没有响应），仍在该 Session 中运行的后台命令和子 Agent 会继续运行，却不再受控：Session 不再列出它们，无法将它们停止，它们的报告也会丢失。现在，Session 会保留这些工作，报告也会送达。
