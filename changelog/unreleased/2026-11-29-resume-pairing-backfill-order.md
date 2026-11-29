# Order tool_call_output and pairing backfill ahead of user text on resume

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `core`
- **PR:** [#1969](https://github.com/Prism-Shadow/penguin-harness/pull/1969)
- **Issue:** [#1968](https://github.com/Prism-Shadow/penguin-harness/issues/1968)

[中文版](2026-11-29-resume-pairing-backfill-order.zh.md)

Ordered persisted `tool_call_output` records and synthesized pairing-backfill placeholders ahead of non-`tool_call_output` user messages in `resumeTrace` so resumed `carryOver` and reconstructed `history` keep all `tool_result` blocks immediately after the preceding `assistant` `tool_use` turn and match `ContextEngine`'s in-process resend order.

## Details

- Added `orderTurnInput` in `packages/core/src/trace/resume.ts` (`[...toolOutputs, ...backfill, ...rest]`) and applied it to both `carryOver` assembly and mid-Trace structural repair when a subsequent turn left unanswered follow-up user messages alongside an unpaired `tool_call`.
- Added regression tests in `packages/core/test/replay.test.ts`.
