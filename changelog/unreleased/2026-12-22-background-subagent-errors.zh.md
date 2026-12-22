# 记录后台子 Agent 的失败

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `library/platform`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[English](2026-12-22-background-subagent-errors.md)

- 子 Agent 在后台运行时，模型请求失败、工具失败和压缩失败现在会记为错误，归属于该子 Agent 自己的 Agent 与 Session。此前只有父 Agent 仍在等待其结果的子 Agent，失败才会被记录。
