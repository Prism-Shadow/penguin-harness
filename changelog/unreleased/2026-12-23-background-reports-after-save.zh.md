# 保存设置后，后台工作的结果仍会送达

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `platform`, `session`
- **PR:** [#2423](https://github.com/Prism-Shadow/penguin-harness/pull/2423)

[English](2026-12-23-background-reports-after-save.md)

- 保存设置之后才结束的后台工作，现在与平时一样会通知主 Agent 一次：子 Agent 完成、失败或被停止，以及后台命令结束。此前，如果 Session 在此期间已按新设置运行或打开过，通知就会丢失，主 Agent 可能一直等待。受影响的操作有：保存模型或 Provider 设置、修改 Project 的配置文件、Provider 密钥自动刷新、切换钩子开关、重置 Agent 设置，以及安装或移除插件、钩子或 MCP 服务器。
- 主 Agent 空闲时，由这类通知启动的 Task 现在使用此后保存的设置，例如新的 API 密钥。
- `penguin run`、`session input` 以及等待最终答案的 Agent API 调用方，现在也会等待保存之前启动的后台工作。
