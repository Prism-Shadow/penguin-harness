# 审批只回答它所针对的问题

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `server`, `web`, `cli`, `amsp`, `agent`, `plugins`, `docs`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2399](https://github.com/Prism-Shadow/penguin-harness/pull/2399)

[English](2026-12-23-approval-names-subagent.md)

部分模型（例如 Gemini）用函数名作为工具调用的 id，所以两个子 Agent 常常以同一个 id 等待审批。后一个问题会把前一个拒绝掉，并记录为“denied by user”。现在两个问题都保持打开。每个问题都有自己的 `id`，回答会带上它，因此回答绝不会执行另一个调用。

## 细节

- `approval_request`、`approval_closed` 和审批列表都带有这个 `id`，`POST …/approvals/:toolCallId` 接受它。以该调用的 id 只提过一个问题时，不带 `id` 的回答仍然有效；之后返回 `409` `approval_ambiguous`。
- 任务管理器能够结束这样的 Session，等待审批的那一行只会拒绝对应的那个调用。
