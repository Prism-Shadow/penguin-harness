# Dispose evicted and superseded Session runtimes

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `server`
- **PR:** [#1971](https://github.com/Prism-Shadow/penguin-harness/pull/1971)
- **Issue:** [#1970](https://github.com/Prism-Shadow/penguin-harness/issues/1970)

[中文版](2026-11-29-session-runtime-dispose-leak.zh.md)

Disposed discarded `RuntimeSession` instances across idle eviction, Agent/credential generation replacement, unmoved model-switch cleanup, and loads aborted by a racing deletion so connected MCP stdio servers, sandboxed file helpers, and subagent handles are released instead of leaking for the server's lifetime.

## Details

- Updated `sweepIdle` and `tryDropStranded` in `packages/server/src/runtime/session-manager.ts` to dispose evicted entries through `evictEntry`, pin entries across awaited task-launch hooks, and track in-flight cleanup promises in `evictingCleanups` across racing `beginSessionDeletion`, `beginAgentDeletion`, `beginProjectDeletion` / `abortProject`, and `shutdown` calls.
- Updated `ensureEntry` and `adopt` in `packages/server/src/runtime/session-manager.ts` to serialize concurrent loads per Session (joining self-healed ID aliases), retire or dispose superseded runtimes without touching identical or live residents on validation errors, guard stale background callbacks by runtime identity, and hold hosted-child parent references weakly across HMR handover.
