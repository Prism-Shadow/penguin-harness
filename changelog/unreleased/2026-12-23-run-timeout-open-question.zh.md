# 即使自己的询问没有得到回答，`--timeout` 也会结束 `penguin run`

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `cli`, `docs`

[English](2026-12-23-run-timeout-open-question.md)

`penguin run --approve always-ask` 在自己的输入上询问。如果那里没有人回答，`--timeout` 不会结束命令；有人在 Web App 中作答后，运行结束也不会。现在，这两种情况都会结束命令，并让这次调用保持未决定。

## 细节

- `--timeout` 到时而询问仍未得到回答时，退出码为 3，命令会说明如何回答这次调用。
- `--json` 下，询问打印到 stderr，因此 stdout 只有 JSON 对象。过去它和对象在同一行，排在对象前面。
- 终端里的 `penguin session input` 也是如此。
