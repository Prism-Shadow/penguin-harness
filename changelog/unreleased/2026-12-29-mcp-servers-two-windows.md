# Two windows no longer undo each other's MCP servers

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `packages/core`, `library/agent`, `library/mcp`, `library/plugin`, `packages/web`
- **PR:** [#2572](https://github.com/Prism-Shadow/penguin-harness/pull/2572)

[中文版](2026-12-29-mcp-servers-two-windows.zh.md)

With an agent's **Tools** tab open in two windows, adding, editing or removing an MCP server in one of them silently undid what the other had saved. Each action now changes only its own server, in the list as it is at that moment.

## Details

- If the server you edit was changed or removed elsewhere, the one you remove was changed, or the new name is taken by now, nothing is saved and the page says why. A change that the list holds already, such as one saved again because the first answer was lost, counts as saved.
- An agent is signed out of an MCP server only by the action that removes the server or changes its URL, not by a later edit of another one.
- The same holds for everything on the server that writes an agent's configuration: a plugin's install and uninstall, a reset, an import and an update of the defaults no longer undo a change that is saved at the same moment.
- A server that is added starts signed out, also under a name that was signed in before. Uninstalling a plugin from the whole server and importing over an agent end the sign-ins of the servers they remove.
- `PUT …/agents/:agentId/config` accepts `expected: {mcpServers}`, the list a change was made from, and answers 409 `mcp_servers_changed` if the file holds another one.
