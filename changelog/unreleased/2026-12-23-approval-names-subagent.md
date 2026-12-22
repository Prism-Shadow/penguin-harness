# An approval reaches the subagent that asked

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `server`, `web`, `cli`, `amsp`, `docs`

[中文版](2026-12-23-approval-names-subagent.zh.md)

Some models, Gemini among them, give a tool call the function's name as its id, so two subagents often wait for approval under the same id. The second question then refused the first one, which was recorded as "denied by user". Both now stay open, and an answer names the subagent it is for.

## Details

- `POST /api/sessions/:sessionId/approvals/:toolCallId` and the Agent API's counterpart take an optional `origin`, as `approval_request` and the approvals list give it. The Web App, the CLI and the `@prismshadow/amsp` client send it.
- An answer without `origin` still works for the Session's own call and for a single subagent. When several subagents wait under the id, it is refused with `409` `approval_ambiguous` instead of running one of them.
