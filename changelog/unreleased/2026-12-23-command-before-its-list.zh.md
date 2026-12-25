# `/agent` 和 `/model` 会等列表读完

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `library/session`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2393](https://github.com/Prism-Shadow/penguin-harness/pull/2393)

[English](2026-12-23-command-before-its-list.md)

修复了刚打开会话就输入 `/agent` 或 `/model` 并按回车时，命令被当成消息发给模型，或误选了名称相近的技能的问题。现在命令会等列表读完，再自动打开它。读取失败时，命令所在的行会说明，再选一次就会重新读取。
