# A resumed turn sends its tool results first, in call order

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `core`
- **PR:** [#1969](https://github.com/Prism-Shadow/penguin-harness/pull/1969)
- **Issue:** [#1968](https://github.com/Prism-Shadow/penguin-harness/issues/1968)

[中文版](2026-11-29-resume-pairing-backfill-order.zh.md)

`resumeTrace` orders a turn's input the way the live engine sends it: the tool outputs on disk in the order the calls were made, then the placeholders for calls that have none, then user text. The carry-over used to put unanswered text ahead of a placeholder, which Anthropic's Messages API refuses with HTTP 400, and the rebuilt history kept outputs in the order the tools finished, so a resumed Session missed the prompt cache from the first parallel tool round on.

## Details

- `orderTurnInput` in `packages/core/src/trace/resume.ts` orders both the carry-over and each committed turn's rebuilt input.
- Tests: `packages/core/test/replay.test.ts` (carry-over and history order) and `packages/core/test/prompt-cache-lifecycle.test.ts` (a Session resumed after parallel tools finished out of order reads the whole prefix back).
