# 审批在别处得到回答后，Agent 客户端会继续工作

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `amsp`, `web`, `docs`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520)

[English](2026-12-23-agent-client-answered-elsewhere.md)

运行等待审批时，如果有人在 Web App 中作出回答，或者提问的子 Agent 被停止，`AgentClient` 会继续等待自己的 `onApproval` 回调，不再询问后面的调用。现在客户端会继续，回调迟到的回答不再发送。Agent 的 API 标签页中的**试一试**使用这个客户端，它不再出现没有按钮的调用，也不再给已停止的调用留着按钮。

调用的路径在获准之后变为指向 Workspace 之外时，服务器会再次询问，客户端现在会把它再次交给 `onApproval`。第三个参数中的 `outside` 写明路径指向哪里。
