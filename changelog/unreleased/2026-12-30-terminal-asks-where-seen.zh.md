# 终端在你看得到的地方询问，并指出是哪条规则在询问

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `cli`, `session`

[English](2026-12-30-terminal-asks-where-seen.md)

把 `penguin run` 或 `penguin session input` 的输出重定向到文件时，审批问题以前也会写进文件。现在，调用和问题会显示在终端上：在 stdout 与 stderr 中仍连着终端的那一个；两者都被重定向时（`2>&1 | tee log`），则直接显示在终端。如果哪里都看不到问题，运行会以错误 `approval_no_terminal` 停止。

## 细节

- 动作为 `ask` 的命令策略规则在任何审批模式下都要由人批准。没有终端时，错误曾建议用 `--approve` 指定模式，但这不起作用。现在错误会指出是哪条规则、在哪里修改。
- 使用 `--approve allow-all`，或 Project 从不询问时，`penguin run` 和从管道开始的新 `penguin chat` 曾把输入的下一行当作这类调用的回答。现在它们会在这里停止，与审批模式会询问时一样。使用 `--approve always-ask` 或 `read-only` 时，回答仍从输入中读取。
- 新 Session 会询问、又没有用 `--approve` 指定模式时，`penguin run --background` 和 `--timeout 0` 不会启动任何东西。现在，模式来自调用方 Session 时也一样；以前这样的运行会启动，然后一直等待回答。
- 在已有的 Session 中，运行被停止时的错误会说明：用 `--approve` 指定的模式会保留下来。
