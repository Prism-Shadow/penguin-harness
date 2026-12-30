# 终端里的审批只接受 y 或 n

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `packages/cli`, `library/session`

[English](2026-12-30-chat-typed-text-approves.md)

在 `penguin chat` 里输入下一条消息时，如果恰好有工具调用请求审批，按下回车不再会批准这次调用。`y` 或 `yes` 批准，`n` 或 `no` 拒绝；其他任何一行都会作为消息发给运行中的 Task，然后再次询问。

审批出现前已经在输入的消息会留在屏幕上。无论内容是什么，回车都只是把它发出，之后才询问。在询问处粘贴的内容也会作为消息保留，此前会被丢弃。

在 `penguin chat` 和 `penguin run` 中，直接回车都不再表示批准，提示改为 `[y/n]`。在 `penguin run` 中，输入其他内容会再次询问。
