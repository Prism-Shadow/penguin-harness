# 目标模式 stop hook 在压缩回退到交接说明完成时不再误判中止

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `plugins`, `core`
- **PR:** [#1967](https://github.com/Prism-Shadow/penguin-harness/pull/1967)
- **Issue:** [#1966](https://github.com/Prism-Shadow/penguin-harness/issues/1966)

[English](2026-11-29-goal-compaction-stop-reason.md)

修复了自动压缩内部的摘要请求失败、但 `ContextEngine` 已通过交接说明恢复完成（`compaction_end` 的 `status: "completed"`）时，目标模式的 `stop` hook 将进行中的目标误标为 `aborted` 的问题。

## 细节

- 更新 `plugins/goal/hooks/lib.mjs` 中的 `stopReasonOf`，识别 `compaction_begin`..`compaction_end` 区间，使摘要阶段的内部 `request_end` 由闭合的 `compaction_end` 状态决定，不再覆盖已完成的轮次；当压缩本身失败、被中断或未闭合时仍正常终止目标。
- 将 `plugins/goal/src/index.ts` 中 `goal.hooks` 的版本号更新为 `2026.11.29.1`，并在 `packages/core/test/goal-hooks.test.ts` 中补充回归测试。
