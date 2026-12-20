# Each leaderboard reads its own experiments

- **Date:** 2026-11-30
- **Type:** fix
- **Scope:** `landing`
- **PR:** [#1986](https://github.com/Prism-Shadow/penguin-harness/pull/1986)

[中文版](2026-11-30-leaderboard-experiment-cache.zh.md)

Two leaderboards can use the same name for a baseline experiment. The site now reads the scores, task results and source link from each board's own experiment folder. A reference to a missing experiment reports an error even if another board contains an experiment with that name.
