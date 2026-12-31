# The agent client goes on when a question is answered elsewhere

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `amsp`, `web`, `docs`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520)

[中文版](2026-12-23-agent-client-answered-elsewhere.zh.md)

When a run waited for approval and somebody answered in the Web App, or the subagent that asked was stopped, `AgentClient` went on waiting for its own `onApproval` callback and asked about no further call. It now goes on, and the callback's late answer is not sent. **Try it** on an Agent's API tab, which uses the client, no longer leaves a call without buttons or a stopped call with them.

A call that the server asks about again, because its path has come to lead outside the Workspace, is handed to `onApproval` again. `outside` in the third argument says where the path leads.
