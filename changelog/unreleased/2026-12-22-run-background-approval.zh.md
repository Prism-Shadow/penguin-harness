# `penguin run --background` 不再启动无人能看到审批的运行

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `cli`, `session`, `docs`

[English](2026-12-22-run-background-approval.md)

不带 `--approve` 时，如果 Project 的默认审批模式会询问，`penguin run --background` 会打印 Session id 并退出 0，随后运行在第一次需要审批的调用处永远等待。现在它不启动任何东西，在错误里提到 `--approve`，并退出 1。

## 细节

- `--timeout 0` 也一样。
- 适用于模式为 `always-ask` 或 `read-only` 的新 Session，无论模式来自 Project 还是来自调用方 Session。
- 用 `--approve` 指定的模式照常使用，其调用在 Web App 中作答。
