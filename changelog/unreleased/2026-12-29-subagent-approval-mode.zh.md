# 子 Agent 的 Session 不会比派生它的 Session 更宽松

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `session`, `trace`, `platform`, `server`, `docs`

[English](2026-12-29-subagent-approval-mode.md)

子 Agent 的 Session 现在采用派生它的 Session 的审批模式，不论从哪里到达它：经由父 Session、直接向它发送 Task，或在它内部执行 `penguin run`。父 Session 之后更改模式，它也随之改变。

## 细节

- 规则沿整条链向上生效：子 Agent 的子 Agent 同时遵循它上面的两个 Session。
- 为子 Agent 的 Session 单独设置的更严格模式始终有效，由父 Session 运行时也一样。比父 Session 更宽松的模式会被拒绝，返回 `409` `approval_follows_parent`。
- 早期版本留下的子 Agent Session 同样遵循父 Session。首次打开这样的 Session 时，会在 Trace 中查找它的父 Session；找不到时，它在每次工具调用前都会询问，直到你为它设置模式。
