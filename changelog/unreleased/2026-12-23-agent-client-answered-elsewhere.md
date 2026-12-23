# The agent client goes on when a question is answered elsewhere

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `amsp`, `web`, `docs`

[中文版](2026-12-23-agent-client-answered-elsewhere.zh.md)

When a run waits for approval, `AgentClient` hands the call to `onApproval`. If somebody answered in the Web App while the callback was still deciding, the client went on waiting for the callback and asked about no further call. In Try it on an Agent's API tab, the next call then had no buttons. The client now goes on as soon as the decision arrives, and does not send the callback's late answer.
