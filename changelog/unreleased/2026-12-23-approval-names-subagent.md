# An approval answers only the question it was given for

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `server`, `web`, `cli`, `amsp`, `agent`, `plugins`, `docs`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2399](https://github.com/Prism-Shadow/penguin-harness/pull/2399)

[中文版](2026-12-23-approval-names-subagent.zh.md)

Some models, Gemini among them, use a function's name as the tool call's id, so two subagents often wait under the same id. The second question refused the first one, recorded as "denied by user". Both now stay open. Every question has its own `id`, and the answer names it, so an answer never runs another call.

## Details

- `approval_request`, `approval_closed` and the approvals lists carry the `id`; `POST …/approvals/:toolCallId` takes it. An answer without it works while only one question was ever asked under the call's id, and is refused with `409` `approval_ambiguous` after that.
- In the Task Manager, ending such a Session works, and the row of a waiting call denies that call alone.
