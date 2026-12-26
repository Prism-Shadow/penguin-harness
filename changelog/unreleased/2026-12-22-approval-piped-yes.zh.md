# 没有终端时，只有明确的“是”才批准工具调用

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `cli`, `docs`

[English](2026-12-22-approval-piped-yes.md)

在审批提示处，除 `n` 或 `no` 以外的任何回答都会批准调用，输入是管道或文件时也一样。写给别处的一行，或者一个空行，都可能批准一条命令。现在输入不是终端时，只有 `y` 或 `yes` 才会批准，提示也显示为 `[y/N]`。

## 细节

- 适用于带 `--approve always-ask` 或 `--approve read-only` 的 `penguin run`，以及 `penguin chat`。
- 在终端里，直接回车仍表示批准。
