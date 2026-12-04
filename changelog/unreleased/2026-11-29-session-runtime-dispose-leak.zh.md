# 释放被空闲淘汰和世代替换的会话运行时资源

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `server`
- **PR:** [#1971](https://github.com/Prism-Shadow/penguin-harness/pull/1971)
- **Issue:** [#1970](https://github.com/Prism-Shadow/penguin-harness/issues/1970)

[English](2026-11-29-session-runtime-dispose-leak.md)

在空闲淘汰、Agent 或凭据变更触发的世代替换、未推进的模型切换清理以及与删除并发的加载中断路径中调用 `RuntimeSession` 的 `dispose()`，避免已连接的 stdio MCP 子进程、沙箱文件辅助进程和子代理句柄在服务端生命周期内持续泄漏。

## 细节

- 更新 `packages/server/src/runtime/session-manager.ts` 中的 `sweepIdle` 与 `tryDropStranded`，通过 `evictEntry` 释放被移除条目的运行时，在等待任务启动钩子期间固定活跃条目，并在 `evictingCleanups` 中跟踪尚未完成的清理 Promise 以供并发的 `beginSessionDeletion`、`beginAgentDeletion`、`beginProjectDeletion` / `abortProject` 和 `shutdown` 汇聚等待。
- 更新 `packages/server/src/runtime/session-manager.ts` 中的 `ensureEntry` 与 `adopt`，按会话串行化并发加载（合并自愈 ID 别名锁链），对被替换的运行时执行退役或释放而不误伤相同实例或校验报错时的在线条目，按运行时身份过滤陈旧后台回调，并在 HMR 交接时对托管子会话的父条目改用弱引用。
