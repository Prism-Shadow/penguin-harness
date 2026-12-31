# Let the model search for an MCP server's tools instead of carrying them all

- **Date:** 2026-12-28
- **Type:** feature
- **Scope:** `packages/core`, `library/session`, `library/agent`, `packages/cli`, `plugins/task-manager`, `packages/docs`
- **PR:** [#2573](https://github.com/Prism-Shadow/penguin-harness/pull/2573), [#2572](https://github.com/Prism-Shadow/penguin-harness/pull/2572)

[中文版](2026-12-28-mcp-on-demand.zh.md)

An MCP server can be set to **On demand** in the agent's settings, or with `exposure: on-demand` in `system_config.yaml`. The definitions of its tools then stay out of the requests. The model finds a tool with `mcp_search` and runs it with `mcp_call`. Existing and new servers are direct unless set otherwise.

## Details

- No conversation waits for an on-demand server. It connects when the conversation first searches or calls it. A search waits up to 10 seconds for a server that hangs, and names it beside the results of the others.
- Its tools changing, or the server going away, does not alter the tool list the model is sent, so the provider's prompt cache stays valid.
- A call is approved by the server and tool it names. The approval in the Web App and the CLI shows both, with the tool's arguments. Hooks see it as `mcp__<server>__<tool>`. A call allowed as read-only is refused if the server has since declared the tool a writing one.
- The CLI shows control characters in the line of a tool call, and in the file contents shown before an approval, as `\u001b`. Before, a command or a file's contents could send them to the terminal and rewrite what is to be approved.
- `disabledTools` takes tools of any MCP server away from the agent, and `description` tells the model what an on-demand server is for.
- A connection test reports how much the server's tool definitions add to every request.
- Reinstalling a plugin keeps what was decided on the agent for its MCP servers: exposure, a stricter permission and the disabled tools. Before, the plugin's entry replaced them.
