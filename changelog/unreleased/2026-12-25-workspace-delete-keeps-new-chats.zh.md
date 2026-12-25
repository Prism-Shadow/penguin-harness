# 删除工作区时，期间新来的对话会保留

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`, `server`, `session`, `workspace`, `docs`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2484](https://github.com/Prism-Shadow/penguin-harness/pull/2484)

[English](2026-12-25-workspace-delete-keeps-new-chats.md)

「删除工作区」只归档确认框里统计过的对话。以前确认框打开期间新来的对话（例如定时任务启动的）会被一起归档，而且没有任何提示。现在它会保留，工作区随它一起保留，之后的提示会说明。确认框里的数字由工作区所在的服务器当场统计。已连接的机器版本太旧、不能统计时，仍会归档该工作区的全部对话。
