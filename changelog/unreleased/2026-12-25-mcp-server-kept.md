# An added MCP server stays when you add another one

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2489](https://github.com/Prism-Shadow/penguin-harness/pull/2489)

[中文版](2026-12-25-mcp-server-kept.zh.md)

On an Agent's Tools tab, an MCP server you add now stays in the list after you open another tab and come back. Before, it was missing from the list there, and adding, editing or removing another server then deleted it from the Agent. The same happened to the servers a plugin brings when you installed it on the Plugins tab, and an uninstalled plugin's server could come back.
