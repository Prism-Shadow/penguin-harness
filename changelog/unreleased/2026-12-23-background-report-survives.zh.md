# 修改模型设置后，后台工作的报告仍会送达

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2419](https://github.com/Prism-Shadow/penguin-harness/pull/2419)

[English](2026-12-23-background-report-survives.md)

保存 Project 的模型设置后，Session 会在下一条消息时重新加载。如果该 Session 的后台命令或子 Agent 在此之后才结束，它的 `[background_task_done]` 消息就会丢失，模型无从得知这项工作如何结束。现在，这条消息会送达。

## 细节

- 被替换的运行时会保留到它的报告送达为止，之后在下一次空闲清理时释放。
- 在 Session 重新加载期间结束的工作同样会报告。
- 等待最终回答的 Agent API 调用方也会等待这样的报告。
- 如果 Session 的模型已被删除，而切换到另一个模型又被拒绝，Session 会保留原来的运行时，连同它的工作和报告。此前，两者都会随被拒绝的切换一起丢失。
