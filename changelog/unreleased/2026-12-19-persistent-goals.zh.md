# 持续目标

- **Date:** 2026-12-19
- **Type:** feature
- **Scope:** `plugins/goal`, `core`, `library/platform`, `web`, `docs`
- **PR:** [#2324](https://github.com/Prism-Shadow/penguin-harness/pull/2324)
- **Issue:** penguin-harness-community [#170](https://github.com/Prism-Shadow/penguin-harness-community/issues/170)

[English](2026-12-19-persistent-goals.md)

新增持续目标，作为目标模式的可选设置。持续目标在多次运行之间保持有效。只剩等待后台工作时，模型把目标设为 `resting`，在其中某项工作结束、用户发来消息或时长上限到期之前，目标不发任何模型请求。目标有效期间收到的消息会原样保存，并在每一轮复述；上下文在一轮中途被压缩时，还会再复述一次。时长或 Token 上限在目标的下一步生效：正在运行的 Task 会被告知收尾，继续往下做则会被中断。此后不再开始任何新的工作，与审批模式无关：已经在运行的命令和子 Agent 可以做完并回报，新的会被拒绝。持续目标还可能以 `time_limited` 或 `cancelled` 结束。结束之后，它启动的后台工作不再回报；目标之前就有的工作照常回报。

目标 chip 增加了**持续**开关和时长上限。目标行会显示休眠中的目标在等什么、已用时间，以及一个休眠时也能用的停止按钮；目标结束后，目标行会一直显示结束方式，直到用户发出下一条消息。`POST /tasks` 接受 `goal.persistent` 和 `goal.timeLimit`，`POST /api/sessions/:id/goal/stop` 用于停止目标，持续目标通过 `goal_state` 事件推送状态。持续目标要求 goal 插件钩子包的版本不低于 `2027.01.01.1`；Agent 上装的是旧版本时，启动会以 `409 goal_plugin_outdated` 拒绝。

传给 `Session.run` 的 `preToolUse` 现在先于已安装的钩子被询问，以前会被忽略。stop 钩子现在会通过 `background_work` 收到 Session 上正在运行的后台工作，宿主也可以让所有后台工作在结束时都回报，或按回报从什么时候起被欠下来收回它们。持续目标存活期间，超出前台等待窗口的命令和被用户停止的子 Agent 轮次也会回报；其他时候两者仍然没有回报。正在被停止的命令，在进程真正结束之前仍算作会回报的工作。这份列表用模型为调用写的说明来称呼每项工作。子 Agent 的完成回报改用它被要求做的事来称呼它，不再用 Prompt 开头的 `Caller agent:` 那一行。服务商拒绝某一轮、这一轮换到新上下文重发时，已在排队的插话和通知会随它一起送出，以前要等到再下一轮。
