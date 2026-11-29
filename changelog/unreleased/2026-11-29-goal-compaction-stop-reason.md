# Goal mode stop hook ignores summarization failures when compaction completes via hand-off

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `plugins`, `core`
- **PR:** [#1967](https://github.com/Prism-Shadow/penguin-harness/pull/1967)
- **Issue:** [#1966](https://github.com/Prism-Shadow/penguin-harness/issues/1966)

[中文版](2026-11-29-goal-compaction-stop-reason.zh.md)

Stopped Goal mode's `stop` hook from marking an active goal as `aborted` when a summarization request inside auto-compaction fails and `ContextEngine` recovers via a hand-off note (`compaction_end` with `status: "completed"`).

## Details

- Updated `stopReasonOf` in `plugins/goal/hooks/lib.mjs` to track `compaction_begin`..`compaction_end` spans so internal summarization `request_end` records are governed by the closing `compaction_end` outcome rather than overriding the completed round, while still treating a failed, aborted, or unclosed compaction span as fatal.
- Bumped `goal.hooks` contribution version in `plugins/goal/src/index.ts` to `2026.11.29.1` and added regression tests in `packages/core/test/goal-hooks.test.ts`.
