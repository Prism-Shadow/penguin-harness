# CLI 任务监听识别终态失败且 `session input` 改为原子投递

- **Date:** 2026-12-02
- **Type:** fix
- **Scope:** `cli`, `docs`
- **PR:** [#2027](https://github.com/Prism-Shadow/penguin-harness/pull/2027)
- **Issue:** [#2013](https://github.com/Prism-Shadow/penguin-harness/issues/2013)

[English](2026-12-02-cli-watch-task-and-session-input.md)

`penguin run` 与 `penguin session input -m` 现可在 Session 事件流上识别终态 LLM、上下文压缩及异常中断的 Task 失败，不再将其误报为完成；`penguin session input -m` 改为通过单次带 `steerIfBusy` 的原子请求投递消息，不再拆分为 `/steer` 与 `/tasks` 两次请求。

## 细节

- 更新 `watchTask` 跟踪 `compaction_begin..compaction_end` 区间（在中途接入与收到 `resync_required` 时从 `GET /api/sessions/:id/messages?live=run` 重建运行态，并在新分片 `session_meta` 边界重置），使压缩摘要内部发生但最终通过 `completed` Trace 交接说明恢复的 `request_end` 失败不会将所监听的 Task 判为失败，也不会把内部摘要草稿拼入 `--json` 的 `text`；`penguin session input` 轮询模式的 `latestAssistantText` 同样跳过压缩区间内的摘要文本。
- 将主 Session 上以 `fatal` `request_end`、重试耗尽的 `retryable` `request_end`（无 `retry_in_ms`）、`fatal` `compaction_end`、携带上游错误文本的旧版 `abort` 或未闭合的 `task_begin` 结束的 Task 标记为失败并附带 `{ code, message }`，同时将带错误码的中止事件（`user_abort`、`backoff_interrupted`、`compaction_interrupted`、`max_turns`）及 `aborted` 状态的 `request_end` / `compaction_end` 保持为已中止；`StreamRenderer` 也在 `session_meta` 与压缩边界释放未闭合的流式分片。
- 更新 `penguin run` 与等待模式的 `penguin session input -m`：终态失败时以退出码 `1` 结束，并在 `--json` 下输出 `"status": "failed"` 及 `error: { code, message }`（未达 `complete` 的 `--goal` 运行保留 `goal_finished` 结果作为 `status` 并附带 `error`）；在 `--json` 下跳过交互式审批提示，在 `--timeout` 到时脱离时释放本地未决审批提示，并按分段定时器避免超长超时触发 32 位 `setTimeout` 溢出。
- 将 `penguin session input -m` 切换为带 `steerIfBusy` 的 `POST /api/sessions/:id/tasks`（对旧服务端保留 `queueIfBusy` 与 `/steer` 回退），对照入队后游标的 `pendingFollowUps` 条目 ID 关联排队等待（排队期间按 Ctrl-C 仅在唯一匹配时撤回该排队项，既不中止前序运行，也不误删并发同文排队项），并在流订阅与 `SIGINT` 处理中跟随替换后的 Session ID。
- 同步更新中英文 CLI 参考文档中的 `failed` 状态、`error` 字段、退出码及 `session input` 排队与插话规则。
