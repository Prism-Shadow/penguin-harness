# A compaction is a work group like the run group, with its steps inside

- **Date:** 2026-12-08
- **Type:** feature
- **Scope:** `web`, `ui`
- **PR:** [#2080](https://github.com/Prism-Shadow/penguin-harness/pull/2080)

[中文版](2026-12-08-compaction-work-group.zh.md)

The conversation's compaction row is now a work group of the same level and form as the 运行中 / 运行完毕 ("Running" / "Done") group, drawn by the same component: one header and body for both, with the title as status, the step count, the duration, the chevron, the running mark and the failed state. Its header reads 压缩中 / 压缩完毕 ("Compacting" / "Compacted"), or 清空中 / 清空完毕 for a discard, followed by the step count when the compaction called tools, as in 「压缩完毕 · 1 步 9.2s」. The duration stays the compaction's begin-to-end time.

The thinking and tool calls of the compaction's own request sit directly in the group, as the run group's rows do. The 「工作」 ("Work") section that used to wrap its writes is gone, so a hand-off file it writes is one row beside its thinking. The summary is the group's last row, or the hand-off note when no full summary was written. The group opens and folds as the run group does, and the thinking display mode (standard, expanded, compact) applies to it too.

The gallery's harness conversation now has its model-switch compaction write a record to its hand-off folder, so the group shows a tool step.
