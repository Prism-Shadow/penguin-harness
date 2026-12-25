# 将工作区指令文件载入系统提示词

- **Date:** 2026-12-18
- **Type:** fix
- **Scope:** `core`, `docs`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2301](https://github.com/Prism-Shadow/penguin-harness/pull/2301)

[English](2026-12-18-workspace-agents-md.md)

在 Agent State 提示词后追加工作区指令文件，使子目录中的 Session 读取仓库指令，并更新了智能体文档。

## 细节

- 从最近的 Git 根目录（含 worktree）逐级查找到当前 Session 的 Workspace，不在 Git 仓库中时仅检查 Workspace 本身；每个目录最多载入一个文件，按 `AGENTS.override.md`、`AGENTS.md`、`CLAUDE.md` 的顺序取首个非空文件。
- 开启新的模型上下文时将载入的工作区指令累计上限设为 32 KiB，恢复未关闭的上下文时沿用 Trace 中已记录的提示词。
