# Agent 列表还没读完时，对话框不再说「还没有 Agent」

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`, `agent`, `plugin`, `setting`

[English](2026-12-25-no-agent-before-read.md)

Agents 页、应用中心、模型库、定时任务和环境变量的「用 AI 创建」对话框，在 Agent 列表读完之前就说「当前 Project 还没有 Agent」，读取失败时也一直这样说。现在读取时这一行留空，读取失败时说明原因，并提供「重试」按钮。

插件市场中，插件详情在 Agent 回答之前就说「还没有智能体装有它」，现在会等到有结果再说。「用 AI 修复」和「让 Agent 帮忙配置」也会等列表读完，不再误报没有可用的 Agent。
