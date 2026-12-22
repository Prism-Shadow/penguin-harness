# An approval reaches the subagent that asked

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `server`, `web`, `cli`, `amsp`, `plugins`, `docs`

[中文版](2026-12-23-approval-names-subagent.zh.md)

Some models, Gemini among them, give a tool call the function's name as its id, so two subagents often wait for approval under the same id. The second question then refused the first one, which was recorded as "denied by user". Both now stay open, and an answer names the subagent it is for.

## Details

- `POST /api/sessions/:sessionId/approvals/:toolCallId` and the Agent API's counterpart take an optional `origin`, as `approval_request` and the approvals list give it. The Web App, the CLI and the `@prismshadow/amsp` client send it.
- `[]` names the Session's own call. An answer without `origin` still works while one single caller has asked under the id. After a second one has asked, it is refused with `409` `approval_ambiguous`, so it can never run a call that nobody allowed.
- Ending a Session in the Task Manager works with several questions open under one id, and its row for a waiting call denies that call alone.
