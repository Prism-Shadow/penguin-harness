# 保存设置后，后台工作照常进行

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `platform`, `session`, `task-manager`
- **PR:** [#2423](https://github.com/Prism-Shadow/penguin-harness/pull/2423)

[English](2026-12-23-background-work-after-save.md)

保存设置时仍在后台运行的子 Agent 和命令，现在会继续归所属的 Session 管理。此前，Session 只要按新设置运行或打开过，就会失去与它们的联系。受影响的操作有：保存模型或 Provider 设置、修改 Project 的配置文件、Provider 密钥自动刷新、切换钩子开关、重置 Agent 设置，以及安装或移除插件、钩子或 MCP 服务器。

- 这类工作结束时，主 Agent 会收到一次通知：子 Agent 完成、失败或被停止，以及后台命令结束。此前通知会丢失，主 Agent 可能一直等待。
- 主 Agent 空闲时，由这类通知启动的 Task 现在使用此后保存的设置，例如新的 API 密钥。子 Agent 的下一轮也是如此，包括主 Agent 在同一次调用中停止子 Agent 并给出新提示词的情况。
- 仍在运行的命令会留在 Session 的进程列表中，Session 的后台标记也会保留。你可以在列表中停止它，Agent 也可以用 `input_command` 读取、应答和结束它。此前，它会从列表中消失，继续在后台运行而无人可见。
- 仍在工作的子 Agent 可以照常请求审批。此前，这类请求无人收到，子 Agent 会一直等待。
- `penguin run`、`session input` 以及等待最终答案的 Agent API 调用方，现在也会等待保存之前启动的后台工作，以及刚被你停止的后台命令的结束通知。
- 在任务管理器中终止 Session，现在也会终止保存之前启动的命令。被它停止的命令不会再让该 Session 重新开始运行。
- 当 Session 的模型已被移除、你改选其他模型而切换失败时，仍在运行的工作会继续。待 Session 重新有可用的模型后，它的结束通知才会送达。
- 嵌入方更换 Session 的 Environment 时，可以用 `EnvironmentInterface` 新增的可选成员 `handOver` 和 `takeOver` 交接后台工作。`killBackgroundCommand` 新增 `quiet` 选项，用于不需要报告结束的命令。

以下两种情况下，工作仍会结束：

- 子 Agent 留下的仍在运行的命令（例如开发服务器），会在该子 Agent 完成并被释放时结束，与此前一致。保存设置后，在它结束之前，已完成的子 Agent 的页面可能不再列出该命令。保存设置后，如果主 Agent 在同一次调用中停止子 Agent 并给出新提示词，该子 Agent 仍在运行的命令也会结束，子 Agent 不会收到通知。
- 热更新到本版本后，首次保存设置会结束更新时已在运行的后台工作，每个 Session 仅一次：命令结束时没有通知，子 Agent 则报告为已停止。更新后启动的工作不受影响，按上文所述继续。
