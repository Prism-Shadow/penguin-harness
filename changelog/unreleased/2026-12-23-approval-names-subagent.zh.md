# 审批只回答它所针对的问题

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `server`, `web`, `cli`, `amsp`, `agent`, `plugins`, `docs`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2399](https://github.com/Prism-Shadow/penguin-harness/pull/2399)

[English](2026-12-23-approval-names-subagent.md)

部分模型（例如 Gemini）用函数名作为工具调用的 id，所以两个子 Agent 常常以同一个 id 等待审批。这时后一个问题会把前一个拒绝掉，并记录为“denied by user”。现在两个问题都保持打开。每个问题都有自己的 id，回答会带上它，因此回答绝不会执行另一个调用。Agent 的 API 标签页中的“试一试”也是如此。

## 细节

- `approval_request`、`approval_closed` 和审批列表都带有问题的 `id`。`POST /api/sessions/:sessionId/approvals/:toolCallId` 和 Agent API 的对应接口在回答中接受它。Web App、CLI、幻灯片插件和 `@prismshadow/amsp` 客户端都会发送它。
- 以该调用的 id 只提过一个问题时，不带 `id` 的回答仍然有效；出现第二个之后，返回 `409` `approval_ambiguous`，问题保持打开。
- 多个问题以同一个 id 打开时，任务管理器也能结束该 Session；它里面等待审批的那一行只会拒绝对应的那个调用。
