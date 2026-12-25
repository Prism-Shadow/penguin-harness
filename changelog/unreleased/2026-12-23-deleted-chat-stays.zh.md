# 对话在别处被删除后，正在输入的内容不再落进另一个对话

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `session`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2401](https://github.com/Prism-Shadow/penguin-harness/pull/2401)

[English](2026-12-23-deleted-chat-stays.md)

你正在看的对话如果在另一个窗口、另一台设备上被删除，或随它的 Agent 一起被删除，页面会留在原处，并写明「这个对话已被删除」。你已经输入的内容还在，可以复制，也可以用它新建对话。以前窗口会一声不响地跳到另一个对话，接着输入的内容就落在那里。

自己删除当前对话时，仍然会打开下一个对话，但它的输入框不再抢走键盘。服务器一时没有应答时，对话也会留在原处；从链接打开这样的对话，页面会说明情况，并可以重试。
