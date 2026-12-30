# penguin chat 会等断开的服务器恢复

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `cli`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2420](https://github.com/Prism-Shadow/penguin-harness/pull/2420)

[English](2026-12-23-chat-server-away.md)

以前，`penguin chat` 正在显示一次运行时，如果服务器断开，同一条错误每秒会打印几百次，服务器恢复后也不停，按 Ctrl-C 也退不出来。现在它只提示一次连接断开，然后每 1.5 秒重试一次。如果只是连接中断，恢复后它接着显示这次运行；如果服务器重启过，运行已随之结束，对话回到提示符。提示断开之后，按 Ctrl-C 会退出对话，并打印用来恢复它的命令。

服务器断开时还没回答的审批问题会被收回。服务器恢复后如果仍在等待回答，对话会再问一次，之前输入的内容不会当作这次的回答。对话停在提示符时服务器断开，恢复之后发出的消息也不再出错。
