# 编排技能和文档改为描述现在的审批默认值

- **Date:** 2026-12-22
- **Type:** docs
- **Scope:** `agent-development`, `docs`, `cli`

[English](2026-12-22-orchestration-skill-approval.md)

`penguin-orchestration` 技能原来说：没有调用方 Session 时，新 Session 以 `allow-all` 开始；查询调用方失败时也一样；无人值守的 `always-ask` Session 会一直挂起。现在它描述 Project 的审批模式、查询失败后采用的更严格读法，以及会停止而不是等待的命令。

## 细节

- 技能不再建议传 `--approve allow-all`，而是让 Agent 在传入比自己更宽松的模式之前先问用户。
- 文档的工具页和 CLI 的 README 写明默认值是 Project 的默认审批模式，而不是 `allow-all`。
