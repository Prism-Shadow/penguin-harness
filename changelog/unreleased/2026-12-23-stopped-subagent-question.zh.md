# 停止运行时，子 Agent 的审批问题一并撤回

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `session`, `server`, `web`, `cli`, `docs`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2399](https://github.com/Prism-Shadow/penguin-harness/pull/2399)

[English](2026-12-23-stopped-subagent-question.md)

子 Agent 正在等待审批时停止运行，问题仍留在页面上，按钮也还能点，但批准后什么都不会执行。现在问题会随运行一起在所有页面关闭，迟到的回答返回 `404`。只停止子 Agent 时也一样；后台的子 Agent 会继续运行，它的问题也保留。

## 细节

- 新增服务器事件 `approval_closed`，指明是哪个问题。`ApproveFn` 会收到第三个参数 `signal`，提问的运行被停止时它会中止。
- 被停止的子 Agent 的步骤会立即显示「已停止」，失败的显示「运行失败」。此前在刷新页面之前一直显示「运行中」，之后又变成「运行完毕」。
