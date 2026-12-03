# 在 CodeMode 中读取文件并预览改动

- **Date:** 2026-12-03
- **Type:** feature
- **Scope:** `core`, `server`, `amsp`, `web`, `cli`

[English](2026-12-03-codemode-session-reads.md)

为 Agent Session 增加了可手动启用的 CodeMode 读取工具。每次读取都遵循当前 Session 的工具策略。对话接收脚本返回的结果，Trace 记录执行的开始和结束。

脚本准备文件改动后，Web App 在一张审批卡中展示文件路径和完整 diff。批准后应用这批改动。如果目标文件在预览后发生变化，需要重新生成计划。

Agent 也可以在当前前台工具调用中运行 `penguin codemode --file <path>`，或者用 `penguin codemode -` 从标准输入提交脚本。
