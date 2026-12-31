# 在终端的审批处输入消息，不再会批准调用

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `packages/cli`, `library/session`
- **PR:** [#2592](https://github.com/Prism-Shadow/penguin-harness/pull/2592), [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521)

[English](2026-12-30-chat-typed-text-approves.md)

在 `penguin chat` 里输入下一条消息时，如果恰好有工具调用请求审批，发出这条消息不再会批准这次调用。在 `penguin chat`、`penguin run` 和 `penguin session input` 中，`y`、`yes` 或直接回车批准，`n` 或 `no` 拒绝。询问出现后的 0.7 秒内任何输入都不会批准，因此回答上一次调用或发出消息的那次回车，不会批准下一次调用。

在对话中，其他任何一行或粘贴的内容都会作为消息发给运行中的 Task，然后再次询问；审批出现前已经在输入的消息，无论内容是什么，回车都先把它发出。另外两个命令会再次询问，并丢弃询问出现前输入的内容。

来自管道或文件时没有人看到询问，空行现在表示拒绝；在 `penguin run` 和 `penguin session input` 中，除 `y` 和 `yes` 之外的任何一行也是拒绝。用空行来批准的脚本需要改为发送 `y`。

运行结束，或者这次调用已在别处得到回答时，询问会自动关闭，正在输入的内容会保留。subagent 的询问在运行结束后仍会保留，因为它还在等待回答。
