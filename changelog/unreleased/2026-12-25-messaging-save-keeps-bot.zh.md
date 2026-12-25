# 保存回复选项不再重启正在运行的机器人

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `messaging`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2486](https://github.com/Prism-Shadow/penguin-harness/pull/2486)

[English](2026-12-25-messaging-save-keeps-bot.md)

远程控制开启时，以前每次保存都会断开机器人再重新连接，只改了回复选项也一样。现在只有凭证变化才会重启机器人。回复选项和以前一样，从下一条回复开始生效。
