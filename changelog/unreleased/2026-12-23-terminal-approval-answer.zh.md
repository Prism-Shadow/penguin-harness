# 在终端中，只有明确的“是”才会批准工具调用

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `cli`, `project`, `docs`

[English](2026-12-23-terminal-approval-answer.md)

在 `penguin run`、`penguin session input` 与 `penguin chat` 的审批提示处，过去除 `n` 和 `no` 以外的任何回答都会批准调用。现在 `y`、`yes`、`是`、`批准` 表示批准，`n`、`no`、`否`、`不`、`拒绝`、`不批准` 表示拒绝。在终端中，其他任何回答都不会执行调用：终端会说明没有看懂，然后再问一次；直接回车仍表示批准，与提示中的 `[Y/n]` 一致。

## 细节

- 提示出现之前输入的内容不再被当作回答。`penguin run` 与 `penguin session input` 会丢弃它。`penguin chat` 仍把它当作原本要发的消息，尚未发送的消息会在作答后回到输入行。
- 粘贴的多行文本同样不算回答，不论其中写了什么。在 `penguin chat` 中，粘贴的任何内容都不算回答：文字会留作一条消息，回答问题之后按回车发送。回答没有看懂之后，提示写作 `[y/n]`，直接回车不算回答。
- 有这样一条消息在等待时，对话中的提示写作 `[y/n]`，直接回车不算回答。没有停顿、接着输入的内容也归入这条消息：先输入 `wh`，提示出现，再输入 `y` 并回车，不会批准任何调用。
- 输入是管道或文件时，每一行回答一次提示，只有明确的肯定才会批准。过去一次送入多行时，只会读取第一行。过去脚本送入 `ok` 或空行会批准调用，现在会被拒绝。输入结束时，这次以及之后的每次调用都会被拒绝；过去 `penguin chat` 会让调用一直悬而未决，`penguin run` 则从第二次起一直等下去。写入方不关闭的管道也不再使命令无法结束。
- 直接回车的含义由一个值决定，即 `library/session/src/cli/approval-answer.ts` 中的 `BARE_ENTER`，提示中显示的按键也由它生成。`approvalAnswer` 与 `confirmed` 取代了 `parseApprovalAnswer`。
- `penguin chat` 退出时与 `penguin config` 中的 `[y/N]` 确认也接受中文的“是”。
