# 审批送达提问的那个子 Agent

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `server`, `web`, `cli`, `amsp`, `docs`

[English](2026-12-23-approval-names-subagent.md)

部分模型（例如 Gemini）用函数名作为工具调用的 id，所以两个子 Agent 常常以同一个 id 等待审批。这时后一个问题会把前一个拒绝掉，并记录为“denied by user”。现在两个问题都保持打开，回答会指明是给哪个子 Agent 的。

## 细节

- `POST /api/sessions/:sessionId/approvals/:toolCallId` 和 Agent API 的对应接口接受可选的 `origin`，取值与 `approval_request` 和审批列表给出的一致。Web App、CLI 和 `@prismshadow/amsp` 客户端都会发送它。
- 不带 `origin` 的回答仍适用于 Session 自己的调用，以及只有一个子 Agent 在等待的情况。多个子 Agent 以同一个 id 等待时，返回 `409` `approval_ambiguous`，不会执行其中任何一个。
