# Trace 中开头相同的轮次可以区分

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `trace`

[English](2026-12-29-equal-rounds-told-apart.md)

Trace 中有几轮以同一行开头时，现在各以第一处不同的那一行命名。例如，评估 Agent 的各轮会显示各自的 `case_id`。

## 细节

- 被服务器停止打断的一轮以它的最后一条消息为结束，到下次启动之间的时间不再计入运行时间。
