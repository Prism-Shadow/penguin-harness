# 服务端重启后，后台子 Agent 仍会回报结果

- **Date:** 2026-12-18
- **Type:** fix
- **Scope:** `amsp`, `core`, `library/trace`, `library/platform`, `library/session`, `web`, `cli`
- **PR:** [#2312](https://github.com/Prism-Shadow/penguin-harness/pull/2312)

[English](2026-12-18-subagent-restart-recovery.md)

子 Agent 现在只靠 Trace 即可完整恢复。此前服务端重启会丢掉后台子 Agent 的完成回报：子 Agent 还在运行，或回报尚在内存中等待投递，父 Agent 因此一直等下去，智能体徽标也一直显示运行中。现在父 Session 重新装载时，先从自己的 Trace 读出它仍认为在运行的子 Agent，再对其中已不在运行的，按子 Agent 自己的 Trace 补发最后一轮的结果：跑完的带上回答；被中断的注明已中断、尚未送达的插话已丢失，并说明可用 `input_subagent` 续跑。回报在送达时写入 Trace，因此不会重复投递。重启前拿到的 `subagent_id` 重启后仍指向同一个子 Session。

Session 是否在运行现在只由其 Trace 判定：最后一条 `task_begin` 之后没有 `task_end` 或 `abort` 即在运行。规则是 `@prismshadow/amsp` 中的一个函数 `taskRunState`。对话中的子 Agent 条、智能体面板与调用拓扑图按页面上子 Agent 自己的记录判定，实时与重载后一致；页面没有其记录的子 Agent 取 `GET /api/sessions/:sessionId/subagents` 的结果，其条目新增按同一规则得出的 `running`、`taskBeganAt` 与 `lastTaskEnd`，以及父 Agent 模型拿到的原样 `subagent_id`（`subagentId`）。父对话此前的描述与服务端内存中的列表都不再参与判定。进程被强杀、没有留下任何闭合记录的 Task，会在服务端下次装载该 Session、列出其子 Agent 或读取其历史时闭合：服务端追加一条原因为 `server_shutdown` 的中止记录和一条 `task_end`，只写一次。此后该子 Agent 显示为已结束，补发回报写明服务器重启。运行中的进程里开始的 Task 现在也一律闭合：抛出异常的 Task 在异常传出前写一条携带异常信息的中止记录与它的 `task_end`，主会话与子 Agent 相同，因此运行失败的子 Agent 立即显示为已结束，不再一直显示运行中直到下次重启。

服务端关闭（重启、更新或停止）时被中止的运行——无论主会话还是子 Agent——现在以独立的中止原因 `server_shutdown` 记入 Trace，对话中显示为「[已中断]：服务器重启」，不再显示「用户中断」；这类子 Agent 的补发回报也写明是服务器重启。新错误码是对 AMSP `ErrorCode` 列表的追加：Web App 与 CLI 遇到不认识的中止原因一律显示为普通中断：保留其错误说明，不再显示原始错误码。此前写下的 Trace 保持原样，早先因重启中止的运行仍显示「用户中断」。
