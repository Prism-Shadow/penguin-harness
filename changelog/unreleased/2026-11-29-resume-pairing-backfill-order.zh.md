# 会话恢复时将 tool_call_output 与配对回填占位按调用顺序置于用户文本之前

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `core`
- **PR:** [#1969](https://github.com/Prism-Shadow/penguin-harness/pull/1969)
- **Issue:** [#1968](https://github.com/Prism-Shadow/penguin-harness/issues/1968)

[English](2026-11-29-resume-pairing-backfill-order.md)

在 `resumeTrace` 中将已落盘的 `tool_call_output` 记录与内存合成的配对回填占位按已提交 `tool_call` 的声明顺序排在非 `tool_call_output` 用户消息之前，确保恢复后的 `carryOver` 与重建的 `history` 中所有 `tool_result` 块按 `tool_use` 调用顺序紧跟在上一轮 `assistant` 消息之后，并与 `ContextEngine` 进程内重发顺序保持一致。

## 细节

- 在 `packages/core/src/trace/resume.ts` 中新增 `orderTurnInput`，按 `committedCallIds` 顺序排列已落盘的 `tool_call_output` 记录与合成的回填占位并置于后续用户消息之前，同时用于末尾 `carryOver` 组装与后续已完成轮次的结构修复。
- 在 `packages/core/test/replay.test.ts` 中补充回归测试。
