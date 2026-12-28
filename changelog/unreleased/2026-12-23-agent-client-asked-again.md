# The AMSP client answers a call that is asked about again

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `amsp`, `docs`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2399](https://github.com/Prism-Shadow/penguin-harness/pull/2399)

[中文版](2026-12-23-agent-client-asked-again.zh.md)

The server asks about an allowed call again when one of its paths has come to lead outside the workspace. `AgentClient` answered each call once and left the second question alone, so the run waited until somebody answered it elsewhere. The client now hands every question to `onApproval`, and `outside` in its third argument names the paths and says which one the call is asked about again for.
