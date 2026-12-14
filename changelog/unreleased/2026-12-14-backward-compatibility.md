# Backward compatibility

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2207](https://github.com/Prism-Shadow/penguin-harness/pull/2207)
- **Issue:** [#2199](https://github.com/Prism-Shadow/penguin-harness/issues/2199)

[中文版](2026-12-14-backward-compatibility.zh.md)

## Machines on servers without the per-Session usage read

The chat header reads a conversation's cost from `usage/sessions/:sessionId` ([opening a conversation](2026-12-14-conversation-open-usage.md)), asked of the server that runs the Session. A connected machine whose server predates that route answers it 404. The Web App then takes the row out of the Agent's per-Session usage list, as it did before, so the header still shows the machine's cost. A 404 from this server itself is not retried that way.

Nothing to do. Updating the machine's server removes the extra request.

#### Lifetime

Kept until 1.0. Whoever prepares 1.0 removes the 404 branch and the `getUsage` call after it in `library/session/src/web/chat/session/session-usage-read.ts`, and the "predates the Session's own read" case in `library/session/src/web/test/session-usage-read.test.ts`.
