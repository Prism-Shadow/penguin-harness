# 给子 Agent 发消息不再阻塞，长时间等待可转入后台

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `core`, `ui`, `library/session`, `ui-gallery`, `docs`
- **PR:** [#2310](https://github.com/Prism-Shadow/penguin-harness/pull/2310)

[English](2026-12-18-background-subagent-wait.md)

- 带 `prompt` 的 `input_subagent` 调用在消息送达后立即返回：向运行中的子 Agent 插话、开始后续一轮、复活已释放的子 Agent，或中断并改道。结果会说明属于哪一种。这一轮结束时以 `[background_task_done]` 消息回报，期间子 Agent 的审批请求直接交给用户。`yield_time_ms` 现在只对 `prompt` 为空的轮询生效。
- `run_subagent` 的前台等待**默认由 5 分钟改为 1 分钟**（`yield_time_ms` 缺省值由 300000 改为 60000）。等待结束时仍在运行的子 Agent 与此前一样继续在后台运行。现在它完成时以 `[background_task_done]` 消息自动送达，无需轮询，审批请求直接交给用户。这与手动转入后台的处理方式相同。
- 等待中的 `input_subagent` 轮询和 `input_command` 轮询运行满 10 秒后，也会出现**转入后台执行**。等待随即结束，子 Agent 或进程继续运行，完成时以 `[background_task_done]` 消息送达。已经挂有完成回报的进程不会重复回报。
- 子 Agent 的一次运行成功完成时，父 Agent 会读到复用提示：相关的后续工作用 `input_subagent(subagent_id="…", prompt=...)` 交给同一个 Session，以保留它的对话历史和上下文。提示出现在窗口内跑完的 `run_subagent` 结果、看到运行完成的 `input_subagent` 轮询，以及 `[background_task_done]` 通知中。失败或停止的运行只显示它的 id。
- 聊天栏较窄时，工具行右端的操作或后台标记不再盖住工具名、用时和展开箭头：说明先让位，名称随后截断。组件库的流式输出页展示了这类行。
