# stop 钩子可以请求稍后再问，并为子 Agent 指定 Workspace

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `core`, `library/platform`, `library/session`, `server`, `docs`
- **PR:** [#2540](https://github.com/Prism-Shadow/penguin-harness/pull/2540)

[English](2026-12-25-stop-hook-wake.md)

stop 钩子的回答新增两个可选字段。

`wake_after_s` 请 Session 在这么多秒之后、若仍空闲，就再问一次该钩子，届时 stdin 带 `"wake": true`。此前钩子只在 Task 结束时被咨询，等待后台工作的流程因此无法察觉“什么都不再发生”。回答 `continue` 开启一个 Task；其他回答不开启 Task、不请求模型，也不把 Session 标为活跃。用户消息或后台回报照旧开启 Task，并取代这次等待。等待时长限制在 10 秒到 1 小时之间；连续问满 20 次而期间没有别的事发生就不再问。这个请求存放在 Session 的草稿目录里，服务端重启后，再次打开该 Session 时会接着问。只取一个最终答案的调用方（如 `penguin run` 与 Agent API）在钩子还等着被问时也会继续等。

`subagent_workspace` 与 `continue` 一起给出，指定下一个 Task 的子 Agent 在哪个目录里工作。只接受 Session 草稿目录内已存在的目录，按真实路径判断；给出其他目录时，这个 `continue` 连同原因一起记录，但不执行。子 Agent 的沙盒策略、审批与权限不变，Agent 关于该 Session Workspace 的 Memory 也照常带上。

两个字段都不用的钩子，行为与此前相同。
