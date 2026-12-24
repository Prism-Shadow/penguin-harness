# 同时启动几个子智能体时，不会再丢掉其中一个

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `core`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[English](2026-12-24-parallel-subagent-start.md)

- 一个会话最多容纳八个后台子智能体。一次启动几个而名额用完时，已登记但还没开始运行的子智能体曾被当作空闲而移除：该次调用以 `subagent session disposed` 失败，任务没有执行。现在登记与开始运行在同一步完成，子智能体不会再失去位置。
