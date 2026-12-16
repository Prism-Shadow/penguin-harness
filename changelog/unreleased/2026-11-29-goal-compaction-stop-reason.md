# A compaction that hands off no longer ends a goal

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `plugins`, `docs`
- **PR:** [#1967](https://github.com/Prism-Shadow/penguin-harness/pull/1967)
- **Issue:** [#1966](https://github.com/Prism-Shadow/penguin-harness/issues/1966)

[中文版](2026-11-29-goal-compaction-stop-reason.zh.md)

Goal mode's stop hook ended an active goal as `aborted` when a round closed on a compaction whose summary request failed, although the compaction then handed off and completed. The hook now reads a compaction by its `compaction_end`: the requests inside it no longer decide how the round ended. A compaction that failed, was stopped or never closed still ends the goal as `aborted`.

## Details

- `stopReasonOf` in `plugins/goal/hooks/lib.mjs` skips `request_end` records inside a `compaction_begin`…`compaction_end` span and takes the span's `compaction_end` as the round's last outcome; the `goal.hooks` version is `2026.11.29.1`.
- `packages/docs/content/goal-mode.{en,zh}.md` say how a compaction counts; tests in `packages/core/test/goal-hooks.test.ts`.
