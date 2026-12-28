# 两个窗口不再互相撤销 MCP Server 的改动

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `packages/core`, `library/agent`, `library/mcp`, `library/plugin`, `packages/web`
- **PR:** [#2572](https://github.com/Prism-Shadow/penguin-harness/pull/2572)

[English](2026-12-29-mcp-servers-two-windows.md)

在两个窗口中打开同一个 Agent 的**工具**标签页时，在其中一个窗口添加、编辑或删除 MCP Server，会悄悄撤销另一个窗口已保存的改动。现在每次操作只改动它自己的 Server，并以当时的列表为准。

## 详情

- 如果正在编辑的 Server 已在别处修改或删除、正在删除的 Server 已在别处修改，或新名称已被占用，则不会保存，页面会说明原因。列表中已有的改动视为已保存，例如第一次保存的响应丢失后再次保存。
- 只有删除 Server 或修改其 URL 的那次操作才会让 Agent 退出登录，之后编辑其他 Server 不会。
- 服务器上所有写入 Agent 配置的操作都是如此：插件的安装与卸载、重置、导入，以及默认配置的更新，不再撤销同一时刻保存的改动。
- 新添加的 Server 从未登录状态开始，即使同名的 Server 以前登录过。从整台服务器卸载插件，或导入并覆盖 Agent 时，被删除的 Server 会退出登录。
- `PUT …/agents/:agentId/config` 接受 `expected: {mcpServers}`，即改动所依据的列表；如果文件中已是另一份列表，返回 409 `mcp_servers_changed`。
