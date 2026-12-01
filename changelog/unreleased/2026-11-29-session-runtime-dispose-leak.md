# Dispose evicted and superseded Session runtimes

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `server`
- **PR:** [#1971](https://github.com/Prism-Shadow/penguin-harness/pull/1971)
- **Issue:** [#1970](https://github.com/Prism-Shadow/penguin-harness/issues/1970)

[中文版](2026-11-29-session-runtime-dispose-leak.zh.md)

Disposed discarded `RuntimeSession` instances across idle eviction, Agent/credential generation replacement, unmoved model-switch cleanup, and loads aborted by a racing deletion so connected MCP stdio servers, sandboxed file helpers, and subagent handles are released instead of leaking for the server's lifetime.

## Details

- Updated `sweepIdle` and `dropUnmoved` in `packages/server/src/runtime/session-manager.ts` to dispose evicted entries through `evictEntry` and track in-flight cleanup promises in `evictingCleanups` so racing `beginSessionDeletion`, `beginAgentDeletion`, `abortProject`, and `shutdown` calls still await teardown before deleting files on disk.
- Updated `ensureEntry` in `packages/server/src/runtime/session-manager.ts` to serialize concurrent loads per Session, retire or dispose any runtime superseded or displaced mid-load (retaining active cleanup promises in `retired` until settled), and track in-flight loads in `inflightLoads` so a racing invalidation, deletion, or `shutdown` invalidates or disposes the newly created runtime cleanly.
