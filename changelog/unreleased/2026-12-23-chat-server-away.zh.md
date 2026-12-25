# penguin chat 会等断开的服务器恢复

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `cli`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2420](https://github.com/Prism-Shadow/penguin-harness/pull/2420)

[English](2026-12-23-chat-server-away.md)

以前，`penguin chat` 正在显示一次运行时，如果服务器断开，同一条错误每秒会打印几百次，服务器恢复后也不停，按 Ctrl-C 也退不出来。现在它只提示一次连接断开，然后不断重试，间隔逐渐拉长，最长 10 秒。服务器恢复后它会提示一次，从断开的地方接着显示；如果运行已经结束，就回到提示符。服务器断开期间，第一次按 Ctrl-C 就会退出对话，并打印用来恢复它的命令。等待回答的审批问题会一直显示在这些提示的下方；如果服务器重启后这个问题已经不存在，对话会把它收回。对话停在提示符时服务器断开，恢复之后发出的消息也不再出错。
