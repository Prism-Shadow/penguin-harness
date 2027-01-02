# Agent API 的运行与 `penguin run` 等到后台工作回报后才返回最终答案

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `core`, `amsp`, `server`, `cli`, `library/platform`, `library/session`, `library/project`, `library/agent`, `library/workbench`, `docs`
- **PR:** [#2315](https://github.com/Prism-Shadow/penguin-harness/pull/2315)

[English](2026-12-18-oneshot-waits-for-background.md)

- **Agent 留下后台工作时，Agent API 的运行会更晚结束。** Task 结束时，Agent 以 `run_in_background` 启动的命令或子智能体若还没有回报，运行保持打开：回报在同一条流上开启对话的下一个 Task，直到某个 Task 结束时已没有要回报的工作，才写出 `[DONE]`。`client.run()` 与 `stream()` 因此返回 Agent 的最终答案，而不是「构建还在运行」这样的状态说明。没有后台工作的运行与之前在同一时刻结束；Task 被中止或失败，运行仍立即结束。
- 从不回报的工作不会拖住运行：超过让位时间后转入后台的命令（例如开发服务器），以及用户在智能体面板里发起的子智能体轮次。
- 等待期间断开连接只结束等待：后台工作继续运行，其回报照常在对话里开启 Task。
- 运行等待后台回报期间调用 `POST /sessions/:sessionId/abort`（`run.abort()`、`client.abort()`），运行立即以已有的答案结束，不停止任何 Task 或后台工作：结果取最后一个 Task 的，即 `status: "completed"` 及其文本，中止请求答 `202`。工作的回报稍后在对话里开启一个不属于该运行的 Task。
- `@prismshadow/amsp` 的 `RunResult.text` 改为最后一个 Task 的文本，继续到回报 Task 的运行因此以该 Task 的文本作答。`status` 取最后一个 Task 的结局；`usage` 与 `requests` 仍计整个运行。
- 工作台的 `sessionResult` 与 `AgentTasks.status` 在对话不再欠着后台回报之前都答 `running`。
- 子智能体的一轮持续到它自己的后台工作回报为止，父级因此收到子智能体的答案，而不是它的状态说明。子智能体等待期间收到的插话成为它下一个 Task 的输入。
- **`penguin run` 与 `penguin session input` 在同样情形下也更晚退出。** 它们渲染回报开启的 Task，没有要回报的工作时才退出；退出码与 `--json` 的 `status`、`text` 取最后一个 Task。等待期间按 Ctrl-C 立即结束等待，以已有的答案返回，按该 Task 的结局退出，不停止任何工作。`--timeout` 与 `--background` 含义不变。连接早于本版本的服务器时，两个命令照旧在第一个 Task 结束时退出。
- Session 事件流（`GET /api/sessions/:sessionId/stream`）上 `idle` 状态的 `task_state` 事件新增可选字段 `quiescent`：后台工作还会回报时为 `false`，不再欠任何回报时为 `true`。最后一份欠着的工作不经回报就落定时，随后补发一条 `quiescent: true` 的 `idle` `task_state`。
