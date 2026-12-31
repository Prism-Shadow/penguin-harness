# 添加的 MCP Server 不再丢失

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2489](https://github.com/Prism-Shadow/penguin-harness/pull/2489)

[English](2026-12-25-mcp-server-kept.md)

在 Agent 的「工具」标签页添加 MCP Server 后，切换到其他标签页再回来，它现在仍在列表中。此前它会从列表中消失，这时再添加、编辑或删除另一个 Server，会把它从 Agent 中删掉。在「插件」标签页安装插件时，插件自带的 Server 也会这样丢失；卸载插件后，它的 Server 又可能重新出现。
