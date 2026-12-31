# 无法读取调用方的审批模式时，Agent 启动的 Session 会先询问

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `cli`, `server`

[English](2026-12-30-caller-mode-unreadable.md)

Agent 运行 `penguin run` 或 `penguin chat` 时，新 Session 沿用该 Agent 所在 Session 的审批模式。以前，如果服务器当时读不出那个 Session，新 Session 会得到 Project 的默认模式。现在新 Session 会在每次工具调用前询问（`always-ask`），警告里也会写明。

仍可用 `--approve` 指定模式。服务器上没有这个调用方 Session 时（已删除，或属于另一台服务器），与以前一样使用 Project 的默认模式。
