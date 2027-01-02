# 其他 Session 也能在一次调用中让子 Agent 改道

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `library/platform`, `core`
- **PR:** [#2445](https://github.com/Prism-Shadow/penguin-harness/pull/2445)

[English](2026-12-23-redirect-another-sessions-subagent.md)

`input_subagent` 同时给出 `abort` 与 `prompt` 时，会中止子 Agent 当前这一轮，再以该 prompt 开始新的一轮。如果驱动该子 Agent 的是调用方以外的 Session，或者子 Agent 已作为独立的 Session 打开，此前当前这一轮会被中止，prompt 却被拒绝，报「The original run is still stopping」。现在调用会等被中止的一轮结束，随后执行 prompt，与父会话打断自己的子 Agent 时一致。

## 细节

- 等待没有时限；中止发起调用的 Task 会结束等待，此时 prompt 不再发送。
- 把该调用转入后台，不再丢掉其中的 prompt。
- 等待期间，如果调用方失去 Project 的访问权限，或者子 Agent 正在被删除，prompt 会被拒绝。
