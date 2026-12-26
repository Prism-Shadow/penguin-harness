# 思考等级迁移不再覆盖它读不懂的 `default_chat`

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2334](https://github.com/Prism-Shadow/penguin-harness/pull/2334)

[English](2026-12-22-thinking-migration-keeps-default-chat.md)

从 0.2.22 或更早版本升级后第一次启动时，如果 `default_chat` 不是表，例如 `default_chat = "always-ask"`、一个日期或 `[[default_chat]]`，思考等级迁移会写入一个新的 `[default_chat]` 块把它覆盖掉。其中的审批模式就此丢失，没有任何提示，新 Session 以 `allow-all` 开始。现在迁移保留这样的值不动，Project 的其余部分照常迁移。

## 细节

- 之前已被覆盖的 Project 保留新的块，请在 Project 设置里重新设定审批模式。
