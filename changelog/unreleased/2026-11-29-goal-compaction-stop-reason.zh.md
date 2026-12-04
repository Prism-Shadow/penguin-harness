# 目标模式 stop hook 在压缩回退到交接说明完成时不再误判中止

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `plugins`, `core`, `docs`
- **PR:** [#1967](https://github.com/Prism-Shadow/penguin-harness/pull/1967)
- **Issue:** [#1966](https://github.com/Prism-Shadow/penguin-harness/issues/1966)

[English](2026-11-29-goal-compaction-stop-reason.md)

修复了自动压缩内部的摘要请求失败但 `ContextEngine` 已通过交接说明恢复完成（`compaction_end` 的 `status: "completed"`），或 Task 边界处的提示性压缩失败而旧上下文仍可用时，目标模式的 `stop` hook 将进行中的目标误标为 `aborted` 的问题。

## 细节

- 从 `Session.run` 经 `StopHookInput` 与 `scriptStopHook` 向 `stop` hook 传递 Task 的 `RunCutoff | null` 结论（并在边界交接期间 `signal` 已中止时先记录 `user_abort` 再调用 stop hook），同时更新 `plugins/goal/hooks/lib.mjs` 中的 `stopReasonOf`：优先依据 `cutoff` 判定结果，并在仅提供 Trace 的模式下跟踪 `compaction_begin`..`compaction_end` 区间、跨分片 `session_meta` 重置及未闭合的 `request_begin` / `compaction_begin` 记录。
- 将 `plugins/goal/src/index.ts` 中 `goal.hooks` 的版本号更新为 `2026.11.29.1`，同步更新 `packages/docs/content/goal-mode.{en,zh}.md`，并在 `packages/core/test/goal-hooks.test.ts` 中补充回归测试。
