# 审批在别处得到回答后，Agent 客户端会继续工作

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `amsp`, `web`, `docs`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520)

[English](2026-12-23-agent-client-answered-elsewhere.md)

运行等待审批时，`AgentClient` 会把调用交给 `onApproval`。如果回调仍在决定时有人在 Web App 中作出了回答，客户端会继续等待回调，不再询问后面的调用。在 Agent 的 API 标签页中使用「试一试」时，后面的调用因此没有按钮。只停止提问的子 Agent 时也是如此，而且它的调用上仍留着按钮。现在，这两种情况下客户端都会继续，按钮会消失，回调迟到的回答不再发送。
