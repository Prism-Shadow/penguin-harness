# 跨后续轮次与不同句柄形态收束后台子智能体状态

- **Date:** 2026-11-27
- **Type:** fix
- **Scope:** `core`, `library/session`, `library/platform`, `library/trace`
- **PR:** [#1958](https://github.com/Prism-Shadow/penguin-harness/pull/1958)
- **Issue:** [#1956](https://github.com/Prism-Shadow/penguin-harness/issues/1956)

[English](2026-11-27-subagent-cross-task-status.md)

完成通知或 `input_subagent` 续跑结果落在后续用户消息之后时，智能体面板将这些后台子智能体收束为已完成；`input_subagent` 也支持用带 `subagent-` 前缀的句柄寻址以后缀注册或在前台窗口内完成的子会话。

## 细节

- 调用图提取在已加载的整段消息流上扫描 `[background_task_done]` 通知与 `input_subagent` 状态说明，不再局限于派生该子智能体的单轮切片，并忽略 `run_subagent` 与 `input_subagent` 之外的工具输出。
- 调用图与 Trace 行索引的句柄匹配除 `run_in_background` 启动外，还覆盖了软超时转后台（含带审批提示的情形）、用户手动转后台以及前台窗口内空闲结束的子会话，并打通了 `subagent-` 前缀、8 位后缀与完整 Session ID。
- `SubagentSessionManager` 与服务端子智能体解析器支持将带 `subagent-` 前缀的句柄匹配到记录为 8 位后缀或未记录别名的所属子会话。
