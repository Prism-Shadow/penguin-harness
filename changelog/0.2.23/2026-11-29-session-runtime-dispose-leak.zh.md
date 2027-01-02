# 释放服务端在删除之外丢弃的会话运行时

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `server`, `library/platform`
- **PR:** [#1971](https://github.com/Prism-Shadow/penguin-harness/pull/1971)
- **Issue:** [#1970](https://github.com/Prism-Shadow/penguin-harness/issues/1970)

[English](2026-11-29-session-runtime-dispose-leak.md)

会话管理器在删除以外的原因丢弃运行时时，会对其调用释放，它启动的 stdio MCP 服务进程与沙箱辅助进程不再残留。

## 细节

- 覆盖 `library/platform/src/session-manager.ts` 中的四条路径：空闲淘汰（`sweepIdle`）、Agent 配置或凭据变更后重新加载替换掉没有后台任务的空闲运行时、模型切换未推进而丢弃的运行时，以及被会话或 Agent 删除抢先的加载。
- 每次这类释放在完成前都保持可追踪：期间开始的会话、Agent、Project 删除与 `shutdown` 会等待它结束，`sessionInUse` / `agentInUse` 也将该会话视为使用中。
- 被替换但仍有后台进程或子 Agent 在运行的运行时，仍与此前一样保留为退役状态，直到这些任务结束。
