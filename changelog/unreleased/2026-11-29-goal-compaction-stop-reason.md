# Goal mode stop hook ignores summarization failures when compaction completes via hand-off

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `plugins`, `core`, `docs`
- **PR:** [#1967](https://github.com/Prism-Shadow/penguin-harness/pull/1967)
- **Issue:** [#1966](https://github.com/Prism-Shadow/penguin-harness/issues/1966)

[中文版](2026-11-29-goal-compaction-stop-reason.zh.md)

Stopped Goal mode's `stop` hook from marking an active goal as `aborted` when a summarization request inside auto-compaction fails and `ContextEngine` recovers via a hand-off note (`compaction_end` with `status: "completed"`), or when an advisory Task-boundary compaction fails on a still-usable context.

## Details

- Passed the Task's `RunCutoff | null` verdict from `Session.run` through `StopHookInput` and `scriptStopHook` (and recorded a `user_abort` cutoff when `signal` aborted during a boundary hand-off before consulting stop hooks), and updated `stopReasonOf` in `plugins/goal/hooks/lib.mjs` to honor `cutoff` directly while tracking `compaction_begin`..`compaction_end` spans, shard `session_meta` resets, and unclosed `request_begin` / `compaction_begin` records in Trace-only mode.
- Bumped `goal.hooks` contribution version in `plugins/goal/src/index.ts` to `2026.11.29.1`, updated `packages/docs/content/goal-mode.{en,zh}.md`, and added regression tests in `packages/core/test/goal-hooks.test.ts`.
