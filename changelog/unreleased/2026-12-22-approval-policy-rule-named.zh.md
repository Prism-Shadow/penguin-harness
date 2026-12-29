# CLI 会指出是哪条命令策略规则停下了运行

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `cli`, `session`, `docs`

[English](2026-12-22-approval-policy-rule-named.md)

动作为 `ask` 的命令策略规则在任何审批模式下都要由人批准。没有终端时，CLI 停止运行并建议用 `--approve` 指定模式，但这不起作用。现在错误会指出是哪条规则、在哪里修改。

## 细节

- `penguin run --approve allow-all` 遇到这样的调用也会停止。之前它把输入的下一行当作回答。
- 从管道开始的新 `penguin chat` 也会在这里停止，除非用 `--approve` 指定了会询问的模式。
- `penguin session input` 的提示相同。
- 这样停止的运行不再多说一句“回答来得太晚”，因为并没有人回答。
