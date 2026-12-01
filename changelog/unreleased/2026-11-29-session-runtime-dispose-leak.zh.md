# 释放被空闲淘汰和世代替换的会话运行时资源

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `server`
- **PR:** [#1971](https://github.com/Prism-Shadow/penguin-harness/pull/1971)
- **Issue:** [#1970](https://github.com/Prism-Shadow/penguin-harness/issues/1970)

[English](2026-11-29-session-runtime-dispose-leak.md)

在空闲淘汰、Agent 或凭据变更触发的世代替换、未推进的模型切换清理以及与删除并发的加载中断路径中调用 `RuntimeSession` 的 `dispose()`，避免已连接的 stdio MCP 子进程、沙箱文件辅助进程和子代理句柄在服务端生命周期内持续泄漏。

## 细节

- 更新 `packages/server/src/runtime/session-manager.ts` 中的 `sweepIdle` 与 `dropUnmoved`，通过 `evictEntry` 释放被移除条目的运行时，并在 `evictingCleanups` 中跟踪尚未完成的清理 Promise，使并发执行的 `beginSessionDeletion`、`beginAgentDeletion`、`abortProject` 和 `shutdown` 在删除磁盘文件前等待清理结束。
- 更新 `packages/server/src/runtime/session-manager.ts` 中的 `ensureEntry`，按会话串行化并发加载，对被替换或在加载期间新占位的运行时执行退役或立即清理（在 `retired` 中保留清理 Promise 直至完成），并通过 `inflightLoads` 跟踪执行中的加载流程，使并发的凭据失效、删除或 `shutdown` 能正确使新运行时失效或等待其释放。
