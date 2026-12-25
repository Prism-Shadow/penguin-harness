# An approval answers only the question it was given for

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `server`, `web`, `cli`, `amsp`, `agent`, `plugins`, `docs`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2399](https://github.com/Prism-Shadow/penguin-harness/pull/2399)

[中文版](2026-12-23-approval-names-subagent.zh.md)

Some models, Gemini among them, give a tool call the function's name as its id, so two subagents often wait for approval under the same id. The second question then refused the first one, which was recorded as "denied by user". Both now stay open. Every question has an id of its own, and its answer names it, so an answer never runs another call. The same holds in **Try it** on an Agent's API tab.

## Details

- `approval_request`, `approval_closed` and the approvals list carry the question's `id`. `POST /api/sessions/:sessionId/approvals/:toolCallId` and the Agent API's counterpart take it in the answer. The Web App, the CLI, the slides plugin and the `@prismshadow/amsp` client send it.
- An answer without `id` still works while only one question was ever asked under the call's id. After a second one, it is refused with `409` `approval_ambiguous`, and the question stays open.
- Ending a Session in the Task Manager works with several questions open under one id, and its row for a waiting call denies that call alone.
