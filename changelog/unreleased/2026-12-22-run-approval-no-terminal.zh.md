# 无人可问时，`penguin run` 停止而不是一直等待审批

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `cli`, `session`, `docs`

[English](2026-12-22-run-approval-no-terminal.md)

没有终端时，处于询问模式的运行可能永远等下去：输入是一直开着的管道时停在第一次调用，输入已经结束时停在第二次调用。现在，不带 `--approve` 的 `penguin run` 会在第一次需要审批的调用处停止服务器上的 Task，在错误中提到 `--approve`，并退出 1。

## 细节

- `--json` 下，最终对象为 `status: "aborted"`，并带代码为 `approval_no_terminal` 的 `error`。
- 给出 `--approve` 时，回答仍从输入中读取，脚本可以用管道传入。
- 在 `penguin run` 与 `penguin session input` 中，输入结束后，之后的每次调用也都会被拒绝。
