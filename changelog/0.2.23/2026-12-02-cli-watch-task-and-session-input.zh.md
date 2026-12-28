# CLI 任务监听如实报告失败的运行，`session input` 以一次请求投递

- **Date:** 2026-12-02
- **Type:** fix
- **Scope:** `cli`, `docs`
- **PR:** [#2027](https://github.com/Prism-Shadow/penguin-harness/pull/2027)
- **Issue:** [#2013](https://github.com/Prism-Shadow/penguin-harness/issues/2013)

[English](2026-12-02-cli-watch-task-and-session-input.md)

`penguin run` 与 `penguin session input -m` 不再把失败的运行报告为已完成；`penguin session input -m` 无论 Session 处于什么状态，都以一次请求投递消息。

## 细节

- `watchTask` 从主 Session 的记录读取 Task 的结局（`packages/cli/src/task-outcome.ts`）：`abort` 为中止；最后一条未 `completed` 且未计划重试的 `request_end` 或 `compaction_end` 为失败，附带其 `error_code` 与 `error_message`，除非之后又有请求继续；有 `task_begin` 而无 `task_end` 为 `internal` 失败。压缩区间内的请求不决定结局，其摘要文本也不再进入 `--json` 的 `text`。
- `penguin run` 与 `penguin session input -m` 在 Task 失败时以 1 退出，并在 `--json` 下输出 `"status": "failed"` 及 `error: { code, message }`。
- `penguin session input -m` 改为发送一次带 `steerIfBusy: true` 的 `POST /api/sessions/:id/tasks`，不再根据状态读取在 `/steer` 与 `/tasks` 之间选择。排在压缩或其他运行之后的消息会一直跟随到它自己启动的那次运行；仍在排队时按 Ctrl+C 会撤回这条消息（`DELETE /follow-ups/:id`），而不是中止前面的运行；从队列中撤回的消息（无论是按 Ctrl+C 还是由其他客户端撤回）报告 `aborted`。
- `penguin session input` 的轮询形式跳过压缩摘要。
- CLI 参考文档（`cli.en.md`、`cli.zh.md`）补充了失败状态、其退出码与投递规则。
