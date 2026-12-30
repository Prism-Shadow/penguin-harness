# Saved prompts, an Agent's MCP servers and command rules survive a slow read

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `library/session`, `library/agent`, `library/project`, `web`
- **PR:** [#2088](https://github.com/Prism-Shadow/penguin-harness/pull/2088)

[中文版](2026-12-30-late-reads-elsewhere.zh.md)

Three pages that read again when you come back could take an answer from before your last save, as the Models page did. A saved prompt or an MCP server was then missing, and the next save removed it for good. A command rule's switch showed its old position again, though the server had the new one. An answer asked for before a save is now dropped there too.
