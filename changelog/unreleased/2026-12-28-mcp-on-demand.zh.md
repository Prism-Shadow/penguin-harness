# 让模型按需搜索 MCP Server 的工具，不必全部带在请求里

- **Date:** 2026-12-28
- **Type:** feature
- **Scope:** `packages/core`, `library/session`, `library/agent`, `library/platform`, `packages/docs`
- **PR:** [#2573](https://github.com/Prism-Shadow/penguin-harness/pull/2573)

[English](2026-12-28-mcp-on-demand.md)

MCP Server 可以在 Agent 设置中设为**按需**，也可以在 `system_config.yaml` 里写 `exposure: on-demand`。此后它的工具定义不再进入请求，模型用 `mcp_search` 查找工具，用 `mcp_call` 运行。没有另行设置的 Server，无论新旧，都仍是直接提供。

## 细节

- 任何对话都不等待按需 Server。它在第一次被搜索或调用时才连接；之后的对话直接搜索记住的工具列表，不必连接。这份列表的有效期是 30 分钟，在其中没有搜到时会询问 Server 本身。
- 它的工具有变或中途断开时，发给模型的工具列表不变，提供商的提示词缓存因此一直有效。
- 调用按它指名的 Server 和工具审批。Web App 和 CLI 的审批都会显示这两者和该工具的参数。钩子看到的名称是 `mcp__<server>__<tool>`。以只读放行的调用，如果 Server 此后把该工具标为可写，就会被拒绝。
- `enabledTools` 和 `disabledTools` 可以限定任何 MCP Server 的可用工具，`description` 告诉模型按需 Server 的用途。
- 测试连接会报告该 Server 的工具定义在每次请求中占多少。
- 重新安装插件时，会保留在 Agent 上为其 MCP Server 做的决定：提供方式、较严的权限和工具列表。此前这些会被插件的条目覆盖。
