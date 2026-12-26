# 从 Trace 收录的 Session 采用 Project 的审批模式

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `server`

[English](2026-12-22-adopted-session-approval.md)

服务器启动时会收录所有有 Trace、但数据库里没有记录的 Session，例如复制了数据目录或丢失了数据库之后。以前收录的 Session 一律以 `allow-all` 开始。现在它采用该 Project 新建 Session 时的模式：先取 Project 的 `[default_chat].approval_mode`，再取沙盒打开时默认预设的询问模式，最后才是 `allow-all`。

## 细节

- 组织的 Session 收录时先询问，公司模式认出它是工位或工单的 Session 后，立即采用组织自己的审批模式。Trace 不记录这个模式：以前设为 `deny-all` 的组织，找回的工位会以 `allow-all` 运行。挂在工单上的个人对话保持自己的模式。
- 子 Agent 的 Session 跟随派生它的 Session。
- Project 配置无法读取时，收录的 Session 在每次工具调用前询问。
- 旧版本已收录的 Session 保持现有模式。
