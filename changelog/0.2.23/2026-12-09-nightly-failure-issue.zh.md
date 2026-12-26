# 每晚检查失败时自动开 issue 或在原 issue 下更新

- **Date:** 2026-12-09
- **Type:** process
- **Scope:** `ci`
- **PR:** [#2109](https://github.com/Prism-Shadow/penguin-harness/pull/2109)

[English](2026-12-09-nightly-failure-issue.md)

每晚的定时工作流新增 `report` 任务，把每次定时运行的结果记到 issue 上（`scripts/nightly-report.mjs`）。运行失败时开一个带 `nightly-failure` 标签、标题为 `Nightly failed: Nightly — <日期>` 的 issue，列出这次运行、所测提交、每个失败任务及其操作系统和结论，以及该任务日志中最先出现的错误行。该 issue 未关闭期间，之后每次失败只在其下追加评论，不再另开；下一次全部通过的运行会评论 `main` 已在对应提交上恢复通过，并关闭它。

始终没有分到托管 Runner 的任务（macOS 的 “not acquired by Runner” 容量不足）单列为 Runner 容量问题，不算失败：只有容量问题的运行既不开也不关 issue，只在已开的 issue 下留一行说明。手动或因并发被取消的运行不做任何报告。只有这个任务被授予 `issues: write`；带 `report_run_id` 的 `workflow_dispatch` 可针对某次历史运行试跑它，所开 issue 标题带 `[test]` 前缀，且除非 `report_dry_run` 设为 false，否则只打印、不写入。
