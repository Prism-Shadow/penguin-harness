# 未指定审批模式的 Session 采用 Project 的设置

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `server`, `web`, `cli`, `docs`
- **PR:** [#2417](https://github.com/Prism-Shadow/penguin-harness/pull/2417), [#2342](https://github.com/Prism-Shadow/penguin-harness/pull/2342)

[English](2026-12-22-project-approval-default.md)

创建请求不带审批模式时，即使 Project 的新对话默认值设了别的模式，Session 也会以默认沙盒预设的询问模式或 `allow-all` 开始。现在服务器先取 Project 的 `[default_chat].approval_mode`，再取沙盒打开时预设的询问模式，最后才是 `allow-all`。

## 细节

- 请求里指定的模式仍然优先。
- 一直开着的新对话页曾发送它打开时读到的模式。现在它会告诉服务器自己显示的是哪个默认值（创建请求的新字段 `shownApprovalMode`），服务器取它与当前默认值中更严格的一个，因此 Session 不会比页面所示更宽松。在其他机器上开始的对话，页面直接指定所显示的模式。
- 不带 `--approve` 的 `penguin run` 与 `penguin chat` 采用 Project 的模式。既没有 `--approve`、也没有终端可以询问时，`penguin run` 会在第一次需要审批的调用处停止，说明原因并退出 1；从管道开始新对话的 `penguin chat` 也一样。带 `--background` 或 `--timeout 0` 时，`penguin run` 不会启动。脚本若要在这样的 Project 里不经询问地运行，需传 `--approve allow-all`。
- 没有终端时，向会询问的 Session 发送 `penguin session input -m` 也会同样停止。如果消息只是插话，运行会继续，这次调用留待在 Web App 中作答。
- 组织会话、定时任务和工作台会话的开始方式不变；Agent API 与插件任务的会话自行指定模式，也不变。
- Project 配置无法读取时不再创建 Session，而不是创建一个没有应用该模式的 Session。
