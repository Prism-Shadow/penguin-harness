# Dispose Session runtimes the server drops without a deletion

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `server`, `library/platform`
- **PR:** [#1971](https://github.com/Prism-Shadow/penguin-harness/pull/1971)
- **Issue:** [#1970](https://github.com/Prism-Shadow/penguin-harness/issues/1970)

[中文版](2026-11-29-session-runtime-dispose-leak.zh.md)

The Session manager disposed a runtime it dropped for a reason other than a deletion, so the stdio MCP server processes and the sandbox helper it had started no longer outlived it.

## Details

- Covered four paths in `library/platform/src/session-manager.ts`: idle eviction (`sweepIdle`), a reload after an Agent config or credential change that replaced an idle runtime with no background work, a model switch that dropped a runtime it did not move, and a load that a Session or Agent deletion overtook.
- Kept each such disposal reachable until it settled: a Session, Agent or Project deletion and `shutdown` that began meanwhile waited for it, and `sessionInUse` / `agentInUse` reported the Session as in use.
- A replaced runtime whose background processes or subagents were still running stayed retired, as before, until that work ended.
