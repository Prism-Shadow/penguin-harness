# Two windows no longer undo each other's MCP servers

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `library/agent`, `library/mcp`, `library/plugin`, `packages/web`
- **PR:** [#2572](https://github.com/Prism-Shadow/penguin-harness/pull/2572)

[中文版](2026-12-29-mcp-servers-two-windows.zh.md)

With an agent's **Tools** tab open in two windows, adding, editing or removing an MCP server in one of them silently undid what the other had saved. Each action now changes only its own server, in the list as it is at that moment.

## Details

- If the server you edit or remove was changed or removed elsewhere, or the new name is taken by now, nothing is saved and the page says why.
- An agent is signed out of an MCP server only by the action that removes the server or changes its URL, not by a later edit of another one.
- `PUT …/agents/:agentId/config` accepts `expected: {mcpServers}`, the list a change was made from, and answers 409 `mcp_servers_changed` if the file holds another one.
