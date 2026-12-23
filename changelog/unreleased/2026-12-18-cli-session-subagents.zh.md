# `penguin session subagents` 显示会话的子会话是否在运行

- **Date:** 2026-12-18
- **Type:** feat
- **Scope:** `cli`, `core`, `library/session`, `docs`
- **PR:** [#2317](https://github.com/Prism-Shadow/penguin-harness/pull/2317)

[English](2026-12-18-cli-session-subagents.md)

新增命令 `penguin session subagents [session_id]`：列出一个 Session 的子会话（新派生的在前），每项给出 `subagent_id`、Agent、标题、运行中或空闲，以及最近一个 Task 的开始与结束时间。子会话从不出现在 `penguin session ls` 中，此前 Agent 只能从父会话那一行的 `backgroundTasks` 看到一个计数。在 Session 内可以省略 id，命令即列出调用它的 Session 自己的子会话，Agent 由此能在 shell 里确认自己的子会话是否还在运行。`--running` 只留运行中的，`--json` 输出各行并带上子会话的完整 Session id。运行态以服务器为准：与智能体面板同一条规则，读自子会话自己的 Trace。

默认系统提示词的 `# Tool use` 一节新增一句，指引 Agent 用 `penguin session subagents` 查看哪些子会话仍在运行。内核版本仍为 2026-12-18；基于 2026-12-18 首版提示词创建、且未改动过提示词的 Agent 会更新到新提示词。
