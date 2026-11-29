# 会话恢复时将 tool_call_output 与配对回填占位置于用户文本之前

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `core`
- **PR:** [#1969](https://github.com/Prism-Shadow/penguin-harness/pull/1969)
- **Issue:** [#1968](https://github.com/Prism-Shadow/penguin-harness/issues/1968)

[English](2026-11-29-resume-pairing-backfill-order.md)

在 `resumeTrace` 中将已落盘的 `tool_call_output` 记录与内存合成的配对回填占位统一排在非 `tool_call_output` 用户消息之前，确保恢复后的 `carryOver` 与重建的 `history` 中所有 `tool_result` 块紧跟在上一轮 `assistant` 的 `tool_use` 之后，并与 `ContextEngine` 进程内重发顺序保持一致。

## 细节

- 在 `packages/core/src/trace/resume.ts` 中新增 `orderTurnInput`（`[...toolOutputs, ...backfill, ...rest]`），同时用于末尾 `carryOver` 组装与后续已完成轮次的结构修复，避免未应答的后续用户消息夹在 `tool_result` 之前或中间。
- 在 `packages/core/test/replay.test.ts` 中补充回归测试。
