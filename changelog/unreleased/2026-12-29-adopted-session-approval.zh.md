# 由 Trace 得来的 Session 以其 Project 的审批模式启动

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `session`, `trace`, `organization`, `server`

[English](2026-12-29-adopted-session-approval.md)

启动时，服务器会接管每个有 Trace 但在数据库中没有记录的 Session，例如复制数据目录之后。这样的 Session，以及由导入的 Trace 生成的 Session，现在采用其 Project 中新 Session 的初始模式：先取 Project 的 `[default_chat].approval_mode`，再取沙盒打开时默认预设的模式，最后是 `allow-all`。

## 细节

- 随 Agent 归档或恢复的备份一起到来的对话同样如此。
- Project 的配置无法读取时，该 Session 在每次工具调用前都会询问。
- 组织的 Session 被接管时先处于询问状态；公司模式认出它是某个工位或工单的 Session 后，它即采用组织自己的模式。附在工单上的个人对话保留原有模式。
- 早期版本接管或导入的 Session 保留现有的模式。
