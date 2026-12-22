# 审批送达提问的那个子 Agent

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `server`, `web`, `cli`, `amsp`, `plugins`, `docs`

[English](2026-12-23-approval-names-subagent.md)

部分模型（例如 Gemini）用函数名作为工具调用的 id，所以两个子 Agent 常常以同一个 id 等待审批。这时后一个问题会把前一个拒绝掉，并记录为“denied by user”。现在两个问题都保持打开，回答会指明是给哪个子 Agent 的。

## 细节

- `POST /api/sessions/:sessionId/approvals/:toolCallId` 和 Agent API 的对应接口接受可选的 `origin`，取值与 `approval_request` 和审批列表给出的一致。Web App、CLI 和 `@prismshadow/amsp` 客户端都会发送它。
- `[]` 表示 Session 自己的调用。以该 id 请求过审批的调用方始终只有一个时，不带 `origin` 的回答仍然有效；出现第二个之后，返回 `409` `approval_ambiguous`，因此绝不会执行没有人批准过的调用。
- 多个问题以同一个 id 打开时，任务管理器也能结束该 Session；它里面等待审批的那一行只会拒绝对应的那个调用。
