# Agent API callers can choose a workspace for each new Session

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `server`, `amsp`, `library/agent-api`, `docs`
- **PR:** [#2332](https://github.com/Prism-Shadow/penguin-harness/pull/2332)
- **Issue:** [#2314](https://github.com/Prism-Shadow/penguin-harness/issues/2314)

[中文版](2026-12-22-agent-api-workspace.zh.md)

Added an optional `workspace` to `POST /agents/:projectId/:agentId/runs` and to `client.run()` and `client.stream()` in `@prismshadow/amsp`. Two conversations with the same agent can now work in separate Git worktrees.

## Details

- The server checked the absolute path against the API tab's workspace rules and recorded the resolved directory in `session_meta`. Omitting the field kept the configured default or created a temporary directory when none was set.
- The Session kept its directory across runs. Sending `workspace` with `session_id` or to `POST /sessions/:sessionId/tasks` returned HTTP 400 before work started.
