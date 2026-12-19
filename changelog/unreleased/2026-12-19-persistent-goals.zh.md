# 持续目标

- **Date:** 2026-12-19
- **Type:** feature
- **Scope:** `plugins/goal`, `core`, `library/platform`, `web`, `docs`
- **PR:** [#2324](https://github.com/Prism-Shadow/penguin-harness/pull/2324)
- **Issue:** penguin-harness-community [#170](https://github.com/Prism-Shadow/penguin-harness-community/issues/170)

[English](2026-12-19-persistent-goals.md)

新增持续目标，作为目标模式的可选设置。持续目标在多次运行之间保持有效。只剩等待会回报的后台工作时，模型把目标设为 `resting`，在这些工作回报、用户发来消息或时长上限到期之前，目标不发任何模型请求。目标有效期间收到的消息会记进目标文件，并在每一轮复述。持续目标还可能以 `time_limited` 或 `cancelled` 结束；结束之后，它等待的工作不再回报。

目标 chip 增加了**持续**开关和时长上限；目标行会显示休眠中的目标在等什么、已用时间，以及一个休眠时也能用的停止按钮。`POST /tasks` 接受 `goal.persistent` 和 `goal.timeLimit`，`POST /api/sessions/:id/goal/stop` 用于停止目标。stop 钩子现在会通过 `background_work` 收到 Session 上正在运行的后台工作，宿主也可以让指定的后台工作不再回报。goal 插件钩子包的版本为 `2026.12.19.1`。
