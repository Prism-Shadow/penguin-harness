# 无人可问时，`penguin session input` 结束而不是一直等待审批

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `cli`, `session`, `docs`

[English](2026-12-22-session-input-approval-no-terminal.md)

没有终端时，如果输入是一直开着的管道，`penguin session input -m` 可能在需要审批的调用处永远等下去。现在，它会在这次调用处报错并结束，与 `penguin run` 相同。

## 细节

- 由这条消息启动的运行会在服务器上停止，退出码为 1。错误中会提到 `penguin run --session <id> --approve <mode>`，供需要指定模式或用管道作答的脚本使用，并说明该 Session 此后会一直使用这个模式。不带 `--approve` 的 `penguin run --session` 给出同样的建议。
- 消息只是插话的运行会继续，这次调用保持未决定，留给关注该 Session 的人，退出码为 3。过去命令会替他们作答。
- `--json` 下，运行被停止时 `status` 为 `aborted`，错误代码为 `approval_no_terminal`；运行继续时 `status` 为 `running`，错误代码为 `approval_waiting`。
