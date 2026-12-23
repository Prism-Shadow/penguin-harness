# 调用关系图标出失败和已停止的 Agent

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `library/session`

[English](2026-12-23-call-graph-ends.md)

此前在 Agent 面板里，不再运行的 Agent 一律显示绿色对勾，即使它的请求被拒绝，或者是你停止了它。现在，失败的运行显示红色标记，已停止的运行显示停止标记，悬停提示和面板较矮时的列表里也写明状态。主 Agent 和每个子 Agent 各自显示自己的结果：子 Agent 失败时，已完成的主 Agent 仍显示对勾。Agent 再次运行后，标记随之消失。
