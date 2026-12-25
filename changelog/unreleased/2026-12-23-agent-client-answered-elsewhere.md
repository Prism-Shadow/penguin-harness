# The agent client goes on when a question is answered elsewhere

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `amsp`, `web`, `docs`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520)

[中文版](2026-12-23-agent-client-answered-elsewhere.zh.md)

When a run waits for approval, `AgentClient` hands the call to `onApproval`. If somebody answered in the Web App while the callback was still deciding, the client went on waiting for the callback and asked about no further call. In Try it on an Agent's API tab, the next call then had no buttons. The same happened when only the subagent that asked was stopped, and there its call kept its buttons. The client now goes on in both cases, the buttons go, and the callback's late answer is not sent.
