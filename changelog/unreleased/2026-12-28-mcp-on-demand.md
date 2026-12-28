# Let the model search for an MCP server's tools instead of carrying them all

- **Date:** 2026-12-28
- **Type:** feature
- **Scope:** `packages/core`, `library/session`, `library/agent`, `library/platform`, `packages/docs`
- **PR:** [#2573](https://github.com/Prism-Shadow/penguin-harness/pull/2573)

[中文版](2026-12-28-mcp-on-demand.zh.md)

An MCP server can be set to **On demand** in the agent's settings, or with `exposure: on-demand` in `system_config.yaml`. The definitions of its tools then stay out of the requests. The model finds a tool with `mcp_search` and runs it with `mcp_call`. Existing and new servers are direct unless set otherwise.

## Details

- No conversation waits for an on-demand server. It connects when it is first searched or called, and later conversations search its remembered tool list without connecting. The list is good for 30 minutes; a search that finds nothing in it asks the server itself.
- Its tools changing, or the server going away, does not alter the tool list the model is sent, so the provider's prompt cache stays valid.
- A call is approved by the server and tool it names. The approval in the Web App and the CLI shows both, with the tool's arguments. Hooks see it as `mcp__<server>__<tool>`. A call allowed as read-only is refused if the server has since declared the tool a writing one.
- `enabledTools` and `disabledTools` narrow any MCP server to some of its tools, and `description` tells the model what an on-demand server is for.
- A connection test reports how much the server's tool definitions add to every request.
- Reinstalling a plugin keeps what was decided on the agent for its MCP servers: exposure, a stricter permission and the tool lists. Before, the plugin's entry replaced them.
