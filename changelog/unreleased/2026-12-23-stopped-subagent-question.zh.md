# 停止运行时，子 Agent 的审批问题一并撤回

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `session`, `server`, `web`, `cli`, `docs`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2399](https://github.com/Prism-Shadow/penguin-harness/pull/2399)

[English](2026-12-23-stopped-subagent-question.md)

子 Agent 正在等待审批时停止运行，问题仍留在屏幕上，按钮也还能点，但批准后什么都不会执行。现在问题会随运行一起在所有页面和终端里关闭，迟到的回答返回 `404`。

## 细节

- 只停止子 Agent 时也一样。后台的子 Agent 不会随父 Agent 停止，所以它的问题保留。
- 新增服务器事件 `approval_closed`，指明是哪次调用。运行停在自己的问题上时被停止，也会发送它。
- 对子 Agent 的调用，`ApproveFn` 会收到 `context.signal`。问题不再需要回答时它会中止，宿主可以据此撤回问题。
- 子 Agent 的步骤会立即显示「已停止」。此前一直显示「运行中」并继续计时，刷新页面后又变成「运行完毕」。运行失败的子 Agent 在这里显示「运行失败」。
