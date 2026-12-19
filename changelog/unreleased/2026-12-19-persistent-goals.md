# Persistent goals

- **Date:** 2026-12-19
- **Type:** feature
- **Scope:** `plugins/goal`, `core`, `library/platform`, `web`, `docs`
- **PR:** [#2324](https://github.com/Prism-Shadow/penguin-harness/pull/2324)
- **Issue:** penguin-harness-community [#170](https://github.com/Prism-Shadow/penguin-harness-community/issues/170)

[中文版](2026-12-19-persistent-goals.zh.md)

Added persistent goals, an opt-in setting on goal mode. A persistent goal stays live between runs. When all that is left is to wait for background work that will report, the model sets the goal to `resting`, and the goal makes no model request until that work reports, the user writes, or the goal's time limit passes. Messages sent while the goal is live are kept in the goal file and restated every round. A persistent goal can also end as `time_limited` or `cancelled`, and once it ends, the work it waited for no longer reports.

The goal chip has a **Persistent** switch and a time limit, and the goal line shows what a resting goal waits for, the time used, and a stop button that also works at rest. `POST /tasks` takes `goal.persistent` and `goal.timeLimit`, and `POST /api/sessions/:id/goal/stop` stops a goal. Stop hooks now receive the Session's running background work as `background_work`, and a host can stop named background work from reporting. The goal plugin's hook package version is `2026.12.19.1`.
