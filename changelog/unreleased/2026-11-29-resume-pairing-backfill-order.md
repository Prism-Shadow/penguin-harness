# Order tool_call_output and pairing backfill by call order ahead of user text on resume

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `core`
- **PR:** [#1969](https://github.com/Prism-Shadow/penguin-harness/pull/1969)
- **Issue:** [#1968](https://github.com/Prism-Shadow/penguin-harness/issues/1968)

[中文版](2026-11-29-resume-pairing-backfill-order.zh.md)

Ordered recovered `tool_call_output` records and synthesized pairing-backfill placeholders by committed `tool_call` declaration order ahead of non-`tool_call_output` user messages in `resumeTrace`, so resumed `carryOver` and reconstructed `history` keep all `tool_result` blocks in `tool_use` call order immediately after the preceding `assistant` turn.

## Details

- Added `orderTurnInput` in `packages/core/src/trace/resume.ts` to sort persisted `tool_call_output` records and synthesized backfill placeholders by committed `tool_call` declaration rank ahead of trailing user messages without rescanning answered historical calls, and applied it to both `carryOver` assembly and mid-Trace structural repair.
- Added regression tests in `packages/core/test/replay.test.ts`.
