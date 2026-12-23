# 停止子 Agent 后主 Agent 会得知，子 Agent 保持自己的思考等级

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `platform`, `trace`, `session`, `task-manager`, `docs`
- **PR:** [#2416](https://github.com/Prism-Shadow/penguin-harness/pull/2416)

[English](2026-12-23-subagent-stop-and-level.md)

- 主 Agent 正在等待某个子 Agent 的结果时，如果您停止了这个子 Agent，主 Agent 现在会得知 “stopped by the user”，与停止后台命令时一样：Task 正在运行就在其中送达，Session 空闲就启动一个新 Task。此前它不会得知，可能一直等待不会到来的结果。主 Agent 只会得知一次：正在等待这个子 Agent 的调用会在结果中说明，不再另发通知。由另一个 Session 停止时同样如此，内容为 “stopped by another Session”。
- 停止的消息尚未送达而服务器重启时，只要 Trace 能确定是用户停止的，重启后的说法与此相同。Trace 无法区分停止和重启时，仍会说明是两者之一。
- 在您把主 Agent 对子 Agent 的等待转入后台、或主 Agent 向它发送消息的同一瞬间，如果子 Agent 恰好结束，现在只通知一次，不再通知两次。
- 主 Agent 自己停止子 Agent 时仍不发送通知；子 Agent 尚未完全停下而服务器重启时也是如此。在任务管理器中终止 Session 时，不会为了报告随之停止的子 Agent 而重新启动它。
- 已释放的子 Agent，或服务器重启后的子 Agent，现在会沿用上一次请求的思考等级，或您此后在面板中为它选定的等级。此前它会改用所属 Agent 配置的等级。如果期间更换了模型，则采用新模型与该等级对应的等级。升级到 0.2.23 之前就有的子 Agent 例外：那次升级为它们存下了所属 Agent 的等级，因此它们仍使用该等级，除非您另行选定。
