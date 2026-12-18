# 将工作区指令文件载入系统提示词

- **Date:** 2026-12-18
- **Type:** fix
- **Scope:** `core`, `docs`

[English](2026-12-18-workspace-agents-md.md)

更新了系统提示词组装逻辑，开启新的模型上下文时保留 Agent State 提示词，并在末尾追加工作区指令文件。恢复未关闭的上下文时继续沿用 Trace 中已记录的提示词，同时在智能体文档中补充了这项行为说明与子目录示例。

## 细节

- 新增工作区指令查找逻辑，从最近的 Git 根目录（含 worktree）逐级查找到当前 Session 的 Workspace，不在 Git 仓库中时仅检查 Workspace 本身。
- 每个目录最多载入一个文件，按 `AGENTS.override.md`、`AGENTS.md`、`CLAUDE.md` 的顺序取首个非空文件，项目累计预算为 32 KiB。
- 开启新的模型上下文时保留 Agent State 提示词并追加载入的工作区指令，恢复未关闭的上下文时沿用 Trace 中已记录的提示词。
- 在 `packages/docs/content/agents.en.md` 和 `packages/docs/content/agents.zh.md` 中补充了查找范围、单目录文件优先级、32 KiB 预算、恢复行为和子目录示例。
