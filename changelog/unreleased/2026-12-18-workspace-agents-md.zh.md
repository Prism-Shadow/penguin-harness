# 将工作区指令文件载入系统提示词

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `core`, `docs`
- **PR:** [#2301](https://github.com/Prism-Shadow/penguin-harness/pull/2301), [#2617](https://github.com/Prism-Shadow/penguin-harness/pull/2617)

[English](2026-12-18-workspace-agents-md.md)

新对话会在 Agent 的提示词之后加上仓库自己的指令。从最近的 Git 根目录（worktree 也算）逐级到 Session 的 Workspace，每个目录取 `AGENTS.override.md`、`AGENTS.md`、`CLAUDE.md` 中第一个非空文件；不在 Git 仓库中时只看 Workspace。合计上限 32 KiB。恢复未关闭的上下文时，沿用 Trace 中记录的提示词。
