# `penguin run --background` 不再启动无人能看到审批的运行

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `cli`, `session`, `docs`

[English](2026-12-22-run-background-approval.md)

不带 `--approve` 时，如果 Project 的默认审批模式会询问，`penguin run --background` 会打印 Session id 并退出 0，随后运行在第一次需要审批的调用处永远等待。现在它不启动任何东西，在错误里提到 `--approve`，并退出 1。

## 细节

- `--timeout 0` 也一样；新 Session 的模式来自调用方 Session 时也一样。带 `--json` 时，拒绝信息也会打印到 stdout，代码为 `approval_no_terminal`。
- `penguin run` 和 `penguin session input` 离开一个正在等待审批的 Task 时退出 3，而不是 0，例如 `--timeout` 到时，或向运行中的 Session 发送消息之后。它们会写明用哪条命令查看问题并回答：`penguin chat --resume <session_id>`。带 `--json` 时，`pendingApprovals` 是正在等待的调用数，`error.code` 是 `approval_waiting`。
- 如果 Session 会询问，但还没有调用在等待，则退出 0，在 stderr 上打印同一条命令，`--json` 中有 `mayWaitForApproval: true`。带 `--approve always-ask` 的 `--background`，以及用 `--session` 指定的既有 Session，都属于这种情况。
- 不带 `-m` 的 `penguin session input` 在它等待的 Task 被审批卡住时会立即说明，`penguin session ls` 把这样的 Session 显示为「等待审批」。
