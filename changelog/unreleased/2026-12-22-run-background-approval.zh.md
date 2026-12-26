# `penguin run --background` 不再启动无人能看到审批的运行

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `cli`, `session`, `docs`

[English](2026-12-22-run-background-approval.md)

不带 `--approve` 时，如果 Project 的默认审批模式会询问，`penguin run --background` 会打印 Session id 并退出 0，随后运行在第一次需要审批的调用处永远等待。现在它不启动任何东西，在错误里提到 `--approve`，并退出 1。

## 细节

- `--timeout 0` 也一样；新 Session 的模式来自调用方 Session 时也一样。带 `--json` 时，拒绝信息也会打印到 stdout，代码为 `approval_no_terminal`。
- 不带 `-m` 的 `penguin session input` 在它等待的 Task 被审批卡住时会立即说明，`penguin session ls` 把这样的 Session 显示为「等待审批」。
