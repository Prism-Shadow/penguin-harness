# 终端里的审批只接受 y 或 n

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `packages/cli`, `library/session`
- **PR:** [#2592](https://github.com/Prism-Shadow/penguin-harness/pull/2592), [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521)

[English](2026-12-30-chat-typed-text-approves.md)

在 `penguin chat` 里输入下一条消息时，如果恰好有工具调用请求审批，按下回车不再会批准这次调用。在 `penguin chat`、`penguin run` 和 `penguin session input` 中，只有 `y` 或 `yes` 批准，只有 `n` 或 `no` 拒绝；直接回车两者都不是，提示改为 `[y/n]`。

在对话中，其他任何一行或粘贴的内容都会作为消息发给运行中的 Task，然后再次询问；调用显示不到半秒就开始输入的一行也是如此，无论内容是什么：对一次调用的回答连按两遍，不会落到下一次调用。另外两个命令会再次询问，并丢弃在终端里这么早输入的内容；来自管道的行仍然是回答。

运行结束，或者这次调用已在别处得到回答时，询问会自动关闭，正在输入的内容会保留。subagent 的询问在运行结束后仍会保留，因为它还在等待回答。
