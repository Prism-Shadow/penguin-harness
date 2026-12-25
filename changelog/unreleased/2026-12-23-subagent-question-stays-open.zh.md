# 子 Agent 转入后台后，它的审批问题保持打开

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `server`, `docs`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2399](https://github.com/Prism-Shadow/penguin-harness/pull/2399)

[English](2026-12-23-subagent-question-stays-open.md)

子 Agent 正在等待审批时，把它转入后台会立刻拒绝这个问题；父 Agent 等待约五分钟后也会这样。记录写的是“denied by user”，而刷新页面后问题又出现在那里。现在问题会一直打开，直到你回答；批准后命令照常执行。

## 细节

- 即使你在此期间更改了审批模式，它仍等待你的回答。新模式从下一次调用起生效。
- 问题只问一次，消息桥不再为它发送第二条通知。
- 父 Agent 的调用仍在五分钟后（或到达它自己的 `yield_time_ms` 时）返回，只有子 Agent 继续等待。
