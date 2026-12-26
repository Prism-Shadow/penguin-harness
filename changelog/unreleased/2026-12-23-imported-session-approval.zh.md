# 导入的 Trace 采用 Project 的审批模式

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `trace`, `server`

[English](2026-12-23-imported-session-approval.md)

以前由导入的 Trace 文件生成的 Session 一律以 `allow-all` 开始，即使该 Project 的新对话设为询问。现在它采用该 Project 新建 Session 时的模式，与[从 Trace 收录的 Session](2026-12-22-adopted-session-approval.zh.md) 一致。随 Agent 归档或备份恢复而来的对话也是如此。

## 细节

- Project 配置无法读取时，导入的 Session 在每次工具调用前询问。
- 子 Agent 的 Session 跟随派生它的 Session。
- 旧版本已导入的 Session 保持现有模式。
