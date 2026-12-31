# 未指定审批模式的 Session 采用 Project 的设置

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `server`, `cli`, `docs`

[English](2026-12-22-session-approval-pin.md)

创建请求不带审批模式时，即使 Project 的新对话默认值设了别的模式，Session 也会以默认沙盒预设的询问模式或 `allow-all` 开始。现在服务器先取 Project 的 `[default_chat].approval_mode`，再取沙盒打开时预设的询问模式，最后才是 `allow-all`。

## 细节

- 请求里指定的模式仍然优先。
- 不带 `--approve` 的 `penguin run` 与 `penguin chat` 采用 Project 的模式。脚本若要在这样的 Project 里不经询问地运行，需传 `--approve allow-all`。
- 组织会话、定时任务和工作台会话的开始方式不变；Agent API 与插件任务的会话自行指定模式，也不变。
- Project 配置无法读取时不再创建 Session，而不是创建一个没有应用该模式的 Session。
- 在 Agent 内部运行 `penguin run` 与 `penguin chat` 时，读不到调用方 Session 就会改用普通默认值。现在新 Session 会在每次工具调用前询问，除非 `--approve` 指定了模式，或服务器上没有这个调用方 Session。
