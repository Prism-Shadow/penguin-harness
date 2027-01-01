# 用户可以在回复里运行命令

- **Date:** 2027-01-01
- **Type:** feat
- **Scope:** `packages/core`, `library/terminal`, `library/session`, `library/platform`, `library/machine`, `packages/web-plugin`, `packages/web`, `packages/docs`
- **PR:** [#2634](https://github.com/Prism-Shadow/penguin-harness/pull/2634)

[English](2027-01-01-reply-terminal.md)

- **Web App。** 绘制回复的插件会得到一个终端（`ReplyBodyProps.terminal`），用户可以在其中亲自运行命令，例如登录某个服务。命令在 Agent 自己的命令所处的环境里运行：同一台机器、目录、Vault、代理设置与沙箱。沙箱无法保存登录信息时，会在输入之前告诉用户。刷新页面或换一台设备后仍能找到它，停靠栏的终端列表不列出它。
- **只有用户能启动。** 启动需要用户的点击和已登录的会话。含不可见字符的命令被拒绝，已归档的对话不运行命令。用户的输入与命令的输出都不进入对话、Trace 与日志。
- **API。** `POST` 与 `GET /api/terminals/commands`；SDK 中的 `Environment.commandLaunch(cmd)`。
- **机器上的终端。** `/server/:machineId/api/terminals…` 不再接受本机 API token，与本服务器的终端一致。
