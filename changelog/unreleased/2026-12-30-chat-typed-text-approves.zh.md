# 在终端的审批处输入消息，不再会批准调用

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `packages/cli`, `library/session`
- **PR:** [#2592](https://github.com/Prism-Shadow/penguin-harness/pull/2592), [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521)

[English](2026-12-30-chat-typed-text-approves.md)

在 `penguin chat` 里输入下一条消息时，如果恰好有工具调用请求审批，发出这条消息不再会批准这次调用：消息会发给运行中的 Task，对话再次询问。在 `penguin chat`、`penguin run` 和 `penguin session input` 中，只有 `y`、`yes` 或直接回车才会批准，询问出现后的 0.7 秒内任何输入都不会批准。

来自管道或文件的空行现在表示拒绝。用空行来批准的脚本需要改为发送 `y`。

运行结束，或者这次调用已在别处得到回答时，询问会自动关闭。
