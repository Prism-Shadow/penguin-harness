# 恢复后的轮次先发工具结果，并按调用顺序排列

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `core`
- **PR:** [#1969](https://github.com/Prism-Shadow/penguin-harness/pull/1969)
- **Issue:** [#1968](https://github.com/Prism-Shadow/penguin-harness/issues/1968)

[English](2026-11-29-resume-pairing-backfill-order.md)

`resumeTrace` 按运行中的引擎的发送顺序排列一轮的输入：先是已落盘的工具输出（按调用顺序），再是没有输出的调用的占位，最后是用户文本。此前补发内容会把未应答的文本排在占位之前，Anthropic Messages API 会以 HTTP 400 拒绝；重建的历史则按工具完成的先后保留输出，恢复后的 Session 从第一次并行工具调用起就无法命中 Prompt 缓存。

## 细节

- `packages/core/src/trace/resume.ts` 中的 `orderTurnInput` 同时用于补发内容与每个已提交轮次的重建输入。
- 测试：`packages/core/test/replay.test.ts`（补发与历史的顺序）与 `packages/core/test/prompt-cache-lifecycle.test.ts`（并行工具乱序完成后恢复的 Session 能读回完整前缀）。
