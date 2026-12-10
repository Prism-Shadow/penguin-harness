# A failing nightly run opens or updates a GitHub issue

- **Date:** 2026-12-09
- **Type:** process
- **Scope:** `ci`
- **PR:** [#2109](https://github.com/Prism-Shadow/penguin-harness/pull/2109)

[中文版](2026-12-09-nightly-failure-issue.zh.md)

The nightly workflow gained a `report` job that files each scheduled run on the issue tracker (`scripts/nightly-report.mjs`). A failing run opens one issue labelled `nightly-failure`, titled `Nightly failed: Nightly — <date>`, listing the run, the commit, each failed job with its OS and conclusion, and the first error lines of its log. While that issue is open, every later failing run adds a comment to it instead of opening another, and the next fully green run comments that `main` passes again on its commit and closes it.

A job that never got a hosted runner (the macOS "not acquired by Runner" capacity shortage) is listed apart as runner capacity and never counted as a failure: a run whose only problem is capacity opens no issue and closes none, and leaves a one-line note on an open one. A run cancelled by hand or by concurrency reports nothing. The job alone is granted `issues: write`; a `workflow_dispatch` with `report_run_id` exercises it against a past run, titling its issue `[test] …` and printing instead of writing unless `report_dry_run` is false.
