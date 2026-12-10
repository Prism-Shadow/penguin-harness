# 改为交接的上下文压缩不再结束目标

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `plugins`, `docs`
- **PR:** [#1967](https://github.com/Prism-Shadow/penguin-harness/pull/1967)
- **Issue:** [#1966](https://github.com/Prism-Shadow/penguin-harness/issues/1966)

[English](2026-11-29-goal-compaction-stop-reason.md)

一轮以上下文压缩收尾、压缩中的摘要请求失败但随后改为交接并完成时，目标模式的 stop 钩子此前会把进行中的目标以 `aborted` 结束。现在钩子按压缩的 `compaction_end` 判断这次压缩，压缩内部的请求不再决定这一轮的结束方式。失败、被停止或未闭合的压缩仍以 `aborted` 结束目标。

## 细节

- `plugins/goal/hooks/lib.mjs` 中的 `stopReasonOf` 跳过 `compaction_begin`…`compaction_end` 区间内的 `request_end`，以该区间的 `compaction_end` 作为本轮最后的结果；`goal.hooks` 版本为 `2026.11.29.1`。
- `packages/docs/content/goal-mode.{en,zh}.md` 说明压缩如何计入；测试见 `packages/core/test/goal-hooks.test.ts`。
